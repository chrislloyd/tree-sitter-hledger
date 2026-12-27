#!/usr/bin/env node

// Differential fuzzer: compares the journal grammar with hledger itself.
//
//   node src/diff-fuzz.js --corpus            check the corpus as it stands
//   node src/diff-fuzz.js [--count N] [--seed N] [--mutate DIR|FILE]... [--verbose]
//   ... --format csv|timedot|timeclock        another grammar (journal is the default)
//
// Needs hledger 2 on the PATH, or in $HLEDGER. Each case is one small file.
// Half are generated from the syntax in hledger's manual, half are mutations
// of real journals (the grammar's own corpus, plus any --mutate files). The
// other formats have mutations only, and only errors are compared.
//
// It reports three things:
//   missed   hledger reads it, the grammar shows an error. Always a bug.
//   differs  both read it, but disagree on a date, account, comment... A bug.
//   lenient  hledger has a syntax error, the grammar doesn't mind. Usually fine
//            for an editor. Only counted, unless --verbose.

const { execFile, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { CorpusParser } = require("./corpus-parser");
const { parseErrors } = require("./parse-errors");

const HLEDGER = process.env.HLEDGER || "hledger";
const ROOT = path.join(__dirname, "..");
const TREE_SITTER = path.join(ROOT, "node_modules/.bin/tree-sitter");

// -- Random choices, repeatable from a seed

let state = 1;
function random() {
  // mulberry32
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (n) => Math.floor(random() * n);
const pick = (xs) => xs[int(xs.length)];
const maybe = (p, f) => (random() < p ? f() : "");
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// -- Generators

const blanks = () => pick(["  ", "  ", "    ", "\t\t", " \t", "          "]);
const gap = () => pick(["", " ", " ", "  "]);

function date() {
  const sep = pick(["-", "-", "/", "."]);
  const pad = random() < 0.7 ? 2 : 1;
  const two = (n) => String(n).padStart(pad, "0");
  return [2020 + int(8), two(1 + int(12)), two(1 + int(28))].join(sep);
}
const isoDate = () => `20${20 + int(8)}-0${1 + int(9)}-${10 + int(18)}`;

const WORDS = [
  "assets", "bank", "food", "R&D", "401(k)", "Q1", "2026", "Trader", "Joe's", "&", "-", "/", "50%", "AT&T",
  "café", "食費", "Наличные", "me@home", "a=b", "C#", "(old)", "[x]", "x,y", "$", "$5", "5", "+1", "~", "|", "\"q\"",
  "*", "!", ";", "1.5", "@", "=", "#tag", "{x}y", "a;b", "<b>", "\\", "^", "`", "'", "?", "..", "a_b",
];
const START = ["assets", "expenses", "a", "R&D", "Q1", "2026", "食", "é", "$cash", "#x", "'x", "\"x", "@x", "=x", "%", "~x", "-x", "+x", "1", "{y", "<", "a)", "b]"];

function accountName() {
  let s = pick(START);
  for (let i = int(5); i > 0; i--) s += pick([" ", " ", ":", "", "\u00a0"]) + pick(WORDS);
  // no empty parts, and not mistakable for a lot subaccount
  s = s.replace(/:+/g, ":").replace(/ +/g, " ").replace(/[: ]+$/, "");
  return s.replace(/:\{/g, ":").replace(/(^|:) *(?=:|$)/g, "");
}

function posting() {
  const r = random();
  if (r < 0.1) return `(${accountName()})`;
  if (r < 0.15) return `(${accountName()}`;
  if (r < 0.2) return `(${pick(["a", "b c"])}) ${pick(["x", "y (z", "$5"])}`;
  return accountName();
}

const SYMBOLS = ["$", "€", "£", "EUR", "USD", "kr", "zł", "₩", "h", "US$", "руб", "元", "\"VT 1\"", "\"green apples\"", "km/h", "e", "E", "%"];
const digits = (n) => times(n, () => int(10)).join("");

function number() {
  const n = String(1 + int(999));
  switch (int(9)) {
    case 0: return `${n}.${digits(2)}`;
    case 1: return `${n},${digits(2)}`;
    case 2: return `${n},${digits(3)},${digits(3)}.${digits(2)}`;
    case 3: return `${n}.${digits(3)}.${digits(3)},${digits(2)}`;
    case 4: { const m = pick([" ", "'", "_", "\u00a0", "\u202f", "\u2009"]); return `${n}${m}${digits(3)}${m}${digits(3)}${maybe(0.5, () => pick([".", ","]) + digits(2))}`; }
    case 5: return `${n}${pick([".", ","])}`;
    case 6: return `${pick([".", ","])}${digits(2)}`;
    case 7: return `${n}${pick(["e", "E"])}${pick(["", "-", "+"])}${int(4)}`;
    default: return n;
  }
}
const sign = () => maybe(0.25, () => pick(["-", "+"]) + pick(["", "", " ", "  "]));

function simpleAmount(symbol = pick(SYMBOLS)) {
  const r = random();
  if (r < 0.15) return sign() + number();
  if (r < 0.6) return sign() + symbol + pick(["", "", " "]) + sign() + number().replace(/[eE]/, "e");
  return `${sign()}${number()}${/^[eE%]/.test(symbol) ? " " : pick(["", " ", " "])}${symbol}`;
}

function expression(symbol, depth = 0) {
  const plain = () => String(1 + int(9));
  const term = () => (depth < 2 && random() < 0.3 ? `${maybe(0.2, () => "-")}(${gap()}${expression(symbol, depth + 1)}${gap()})` : simpleAmount(symbol));
  switch (int(4)) {
    case 0: return `${term()} ${pick(["+", "-"])}${gap()}${term()}`;
    case 1: return `${term()} ${pick(["*", "/"])}${gap()}${plain()}`;
    case 2: return `${plain()}${gap()}*${gap()}${term()}`;
    default: return `${term()} + ${term()} - ${term()}`;
  }
}

function amount() {
  const symbol = pick(SYMBOLS);
  let s = random() < 0.2 ? expression(symbol) : simpleAmount(symbol);
  const notes = [];
  if (random() < 0.15) notes.push(`${pick(["@", "@@", "(@)", "(@@)"])}${gap()}${random() < 0.2 ? expression("$") : simpleAmount("$")}`);
  if (random() < 0.1) {
    notes.push(pick([
      () => `{${gap()}$${int(99)}${gap()}}`,
      () => "{}",
      () => `{{$${int(99)}}}`,
      () => `{${isoDate()}, "lot ${int(9)}", $${int(99)}}`,
      () => `{${isoDate()}, $${int(99)}}`,
      () => `{${isoDate()}}`,
      () => `{"a, b", $${int(99)}}`,
      () => `[${isoDate()}] (note ${int(9)})`,
      () => `{$5} [${isoDate()}] (a "b")`,
      () => `((market(x)))`.replace("(x)", ""),
    ])());
  }
  if (random() < 0.3) notes.reverse();
  for (const n of notes) s += pick([" ", "  "]) + n;
  return s;
}

const TEXT = ["shop", "R&D", "#1", "(x", "a=b", "50%", "* star", "| note", "食", "\"q\"", "~", "2026-01-01", "@home", "[z]", "$5", "/", "'"];
const text = () => times(1 + int(4), () => pick(TEXT)).join(pick([" ", " ", "  "])).trim();
const comment = () => `;${pick(["", " "])}${pick(["note", "tag:value, b:", "a ; b", "date:2026-01-02", "[2026-01-03]", "", "# x", "* y"])}`;
const trailing = () => maybe(0.15, () => pick([" ", "  ", "\t"]));

function postingLines(auto = false) {
  const lines = times(1 + int(3), () => {
    let s = pick(["  ", "    ", " ", "\t"]) + maybe(0.1, () => pick(["* ", "! ", "*", "!"])) + posting();
    const mult = auto && random() < 0.5;
    if (mult) s += `${blanks()}*${simpleAmount()}`;
    else if (random() < 0.9) s += blanks() + amount();
    if (random() < 0.1) s += `${/  $/.test(s) ? "" : "  "}${pick(["=", "==", "=*", "==*"])}${gap()}${simpleAmount()}${maybe(0.1, () => " @ $1")}`;
    if (random() < 0.2) s += `${blanks()}${comment()}`;
    return s + trailing() + maybe(0.15, () => `\n    ${comment()}`);
  });
  return lines.join("\n");
}

function transaction() {
  const head = date() + maybe(0.1, () => `=${date()}`) + maybe(0.3, () => pick([" *", " !", "  * "])) +
    maybe(0.2, () => ` (${pick(["", "123", "a b", "#;"])})`) + maybe(0.8, () => ` ${text().replace(/^[(*!]/, "x")}`) + maybe(0.2, () => ` ${comment()}`) + trailing();
  return `${head}\n${maybe(0.1, () => `  ${comment()}\n`)}${postingLines()}\n  zz`;
}

const PERIODS = [
  "monthly", "Monthly", "weekly from 2026-01-01", "every 2 weeks", "every 15th day of month", "every 2nd Thursday of month", "monthly from 2026-01 to 2026-06",
  "2026", "from 2026/1/1", "every jan 5th", "yearly in 2026", "daily to 2027", "2026Q1", "every weekday", "every tue", "every 5th day of month from 2026-02",
  "2026-01-05", "monthly in 2026..2027", "from 2026-01-01 to 2026-02-01", "quarterly", "biweekly", "every quarter", "2026-03-01..2026-04-01", "bimonthly", "next month",
];
const periodic = () => `~ ${pick(PERIODS)}${maybe(0.6, () => `  ${maybe(0.2, () => "* ")}${text().replace(/^[(*!]/, "x")}`)}${maybe(0.2, () => ` ${comment()}`)}\n${postingLines()}\n  zz`;
const auto = () => `=${gap()}${pick(["expenses:food", "expenses:food amt:>5", "^income", "'a b'", "acct:x or desc:y"])}${maybe(0.2, () => ` ${comment()}`)}\n${postingLines(true)}`;

const DIRECTIVES = [
  () => `account ${accountName().replace(/;/g, "")}${maybe(0.3, () => `  ${comment()}`)}${maybe(0.2, () => "\n  ; type:A")}${maybe(0.1, () => "\n  alias chk x")}${maybe(0.1, () => "\n  note foo")}`,
  () => `commodity ${pick(["$", "EUR", "\"VT 1\"", "\"\"", "kr"])}${maybe(0.3, () => ` ${comment()}`)}`,
  () => `commodity ${pick(["$1,000.00", "1.000,00 EUR", "1 000.00 kr", "1000. AAAA", "1.0000 \"AAAA 2023\"", "INR 9,99,99,999.00", "1_000. X"])}${maybe(0.3, () => `  ${comment()}`)}`,
  () => `commodity INR\n  format INR 1,00,000.00${maybe(0.5, () => "\n  other thing")}`,
  () => `P ${date()}${maybe(0.3, () => pick([" 00:00:00", " 12:30"]))} ${pick(["EUR", "$", "\"VT 1\"", "kr"])} ${simpleAmount("$")}${maybe(0.2, () => ` ${comment()}`)}`,
  () => `payee ${pick(["Whole Foods", "\"a b\"", "\"\"", "R&D #1", "x"])}${maybe(0.3, () => ` ${comment()}`)}`,
  () => `tag ${pick(["foo", "foo-bar", "食", "a;b"])}${maybe(0.3, () => ` ${comment()}`)}`,
  () => pick(["decimal-mark .", "decimal-mark ,", "Y2026", "Y 2026", "year 2026"]),
  () => `D ${pick(["$1,000.00", "1.000,00 EUR", "1000."])}`,
  () => pick(["alias a=b", "alias a b = c:d", "alias /^x(.*)/ = \\1", "end aliases", "alias a = b ; c"]),
  () => pick(["apply account x\nend apply account", "apply account a b:c\nend apply account", "apply year 2026\n1/2 x\nend apply year", "apply tag x\nend apply tag", "apply fixed X 1\nend apply fixed"]),
  () => `assert ${pick(["none", "some"])}${pick(["", " daily", " monthly to this month"])}${pick(["", "  type:A balance:<0", "  desc:'a b' amt:>5"])}${maybe(0.3, () => `  ${comment()}`)}`,
  () => "assert none monthly  zzz\n  skip 2026-05   ; moving\n  skip 2026-03-04..2026-03-08",
  () => pick(["comment\nanything = @ (\n   \n  x\nend comment", "comment  \nend comment ", "comment\nunclosed"]),
  () => pick(["; c", "# c", "* c", "  ; c", "  # c", ";", "   ", "\t"]),
  () => pick(["bucket x", "A x", "capture a b", "check x", "define x=1", "expr x", "eval x", "value x", "python\n  x = 1\n\n  y", "--flag x", "N $", "C 1.00 Kb = 1024 b", "end tag"]),
];
const directive = () => maybe(0.05, () => pick(["!", "@"])) + pick(DIRECTIVES)().replace(/^[;#* \t]/, (c) => c);

const ITEMS = [transaction, transaction, transaction, transaction, periodic, auto, directive, directive];
function generate() {
  const s = times(1 + int(3), () => pick(ITEMS)()).join(pick(["\n\n", "\n\n", "\n", "\n   \n"]));
  return s + pick(["\n", "\n", "\n", "", "\n\n"]);
}

const BITS = [" ", "  ", "\n", "\t", ";", "#", "*", "!", "(", ")", "[", "]", "{", "}", "@", "=", "-", "+", "/", ",", ".", "$", "5", "a", "\"", "'", "~", ":", "|", "é", "\r\n"];
function mutate(source) {
  let s = source;
  for (let i = 1 + int(2); i > 0; i--) {
    const at = int(s.length + 1);
    switch (int(4)) {
      case 0: s = s.slice(0, at) + pick(BITS) + s.slice(at); break;
      case 1: s = s.slice(0, at) + s.slice(at + 1 + int(3)); break;
      case 2: s = s.slice(0, at) + pick(BITS) + s.slice(at + 1); break;
      default: { const lines = s.split("\n"); const l = int(lines.length); lines.splice(l, int(2), pick(lines)); s = lines.join("\n"); }
    }
  }
  return s;
}

// -- hledger's reading

const EXTENSIONS = { journal: /\.(journal|j|hledger|ledger)$/, csv: /\.rules$/, timedot: /\.timedot$/, timeclock: /\.timeclock$/ };

function runHledger(file, format) {
  if (format === "csv") return checkRules(file);
  return new Promise((resolve) => {
    execFile(HLEDGER, ["-n", "-I", "--ignore-lots", "-f", `${format}:${file}`, "print", "-O", "json"], { maxBuffer: 1 << 26, timeout: 20000 }, (err, stdout, stderr) => {
      // Known gap: brackets in a currency symbol without quotes, as in 5 a)
      if (!err && /"acommodity": "[^"]*[()[\]]/.test(stdout)) return resolve({ ok: false, syntax: false });
      if (!err) return resolve({ ok: true, txns: JSON.parse(stdout).map(summariseJson) });
      resolve({ ok: false, syntax: isSyntaxError(stderr), message: stderr });
    });
  });
}

// A rules file is read before the data. Its errors give a position in it.
function checkRules(file) {
  const data = path.join(path.dirname(file), "data.csv");
  if (!fs.existsSync(data)) fs.writeFileSync(data, "2026-01-01,a,5\n");
  return new Promise((resolve) => {
    execFile(HLEDGER, ["-n", "-f", data, "--rules", file, "print"], { timeout: 20000 }, (err, stdout, stderr) => {
      const syntax = !!err && /^(hledger: Error: )?\S*:\d+:\d+/m.test(stderr);
      resolve({ ok: !syntax, syntax, txns: [], message: stderr });
    });
  });
}

// Errors about meaning rather than syntax come after the whole file is read,
// or are about a value: the grammar isn't expected to notice them.
function isSyntaxError(message) {
  return /^(unexpected|expecting) /m.test(message);
}

const squash = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean).join("\n");

function summariseJson(t) {
  return {
    date: t.tdate,
    status: t.tstatus,
    code: t.tcode,
    description: t.tdescription.trim(),
    comment: squash(t.tcomment),
    postings: t.tpostings.map((p) => ({
      account: p.paccount,
      kind: p.ptype || p.preal,
      status: p.pstatus,
      assertion: !!p.pbalanceassertion,
      comment: squash(p.pcomment),
    })),
  };
}

// -- The grammar's reading, from the CLI's parse output

function parseTrees(files, format, extra) {
  const list = path.join(path.dirname(files[0]), "paths.txt");
  fs.writeFileSync(list, files.join("\n"));
  const { stdout, stderr } = spawnSync(TREE_SITTER, ["parse", ...extra, "--paths", list], { cwd: path.join(ROOT, format), maxBuffer: 1 << 30, encoding: "utf8" });
  const trees = stdout.split(/^(?=\((?:source_file|ERROR) \[0, |\(source_file)/m).filter((t) => t.startsWith("("));
  if (trees.length !== files.length) throw new Error(`parsed ${trees.length} of ${files.length} files\n${stderr}`);
  return trees.map(readTree);
}

function readTree(output) {
  const root = { type: "root", children: [] };
  const stack = [root];
  for (const m of output.matchAll(/\((MISSING )?("[^"]*"|[\w]+)(?: \[(\d+), (\d+)\] - \[(\d+), (\d+)\])|\)/g)) {
    if (m[0] === ")") { if (stack.length > 1) stack.pop(); continue; }
    const node = { type: m[1] ? "MISSING" : m[2], from: [+m[3], +m[4]], to: [+m[5], +m[6]], children: [] };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  return root.children[0];
}

function summariseTree(root, source) {
  const lines = source.split("\n").map((l) => Buffer.from(l));
  const textOf = (n) => (n.from[0] === n.to[0] ? lines[n.from[0]].subarray(n.from[1], n.to[1]).toString().trim() : "");
  const has = (n, type) => n.children.find((c) => c.type === type);
  const get = (n, type) => { const c = has(n, type); return c ? textOf(c) : ""; };
  const status = (n) => ({ "*": "Cleared", "!": "Pending" })[get(n, "status")] || "Unmarked";
  const note = (c) => textOf(c).replace(/^;/, "").trim();

  return root.children.filter((n) => n.type === "transaction" && has(n, "date")).map((t) => {
    const out = { date: get(t, "date"), status: status(t), code: get(t, "code").slice(1, -1), description: get(t, "description").trim(), comments: [], postings: [] };
    let current = out;
    for (const c of t.children) {
      if (c.type === "comment") current.comments.push(note(c));
      if (c.type === "posting") {
        const a = has(c, "account");
        const line = lines[c.from[0]];
        const before = line.subarray(0, a.from[1]).toString().trim().slice(-1);
        const after = line.subarray(a.to[1]).toString().trim()[0];
        current = {
          account: textOf(a),
          kind: before === "(" && after === ")" ? "VirtualPosting" : before === "[" && after === "]" ? "BalancedVirtualPosting" : "RealPosting",
          status: status(c),
          assertion: !!has(c, "balance_assertion"),
          comments: has(c, "comment") ? [note(has(c, "comment"))] : [],
        };
        out.postings.push(current);
      }
    }
    const finish = ({ comments, postings, ...rest }) => ({ ...rest, comment: squash(comments.join("\n")) });
    return { ...finish(out), postings: out.postings.map(finish) };
  });
}

// hledger's account names have single spaces, and simple dates
const sameName = (s) => {
  // hledger strips nested brackets too, as in [([(a)])]
  while (/^(\(.*\)|\[.*\])$/.test(s)) s = s.slice(1, -1);
  return s.replace(/\s/g, " ").trim();
};
function normalise(t) {
  // without a year, hledger fills one in
  const day = t.date.split(/[-/.]/).map(Number).slice(-2).join("-");
  return JSON.stringify({ ...t, date: day, postings: t.postings.map((p) => ({ ...p, account: sameName(p.account) })) });
}

function firstDifference(theirs, ours) {
  if (theirs.length !== ours.length) return `hledger has ${theirs.length} transactions, the grammar ${ours.length}`;
  // print sorts by date, keeping file order within a day
  const key = (t) => t.date.split(/[-/.]/).map((n) => n.padStart(4, "0")).join("");
  if (ours.some((t) => t.date.split(/[-/.]/).length < 3)) return null; // unknown order
  const sorted = ours.map((t, i) => [key(t), i, t]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map((x) => x[2]);
  for (let i = 0; i < theirs.length; i++) {
    const a = normalise(theirs[i]);
    const b = normalise(sorted[i]);
    if (a !== b) return `hledger: ${a}\n  grammar: ${b}`;
  }
  return null;
}

// -- Main

function seedsFrom(where, format) {
  const files = fs.statSync(where).isDirectory() ? fs.readdirSync(where).map((f) => path.join(where, f)) : [where];
  return files.filter((f) => EXTENSIONS[format].test(f)).map((f) => fs.readFileSync(f, "utf8")).filter((s) => s.length < 4000);
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
  const count = +option("--count", 1000);
  const seed = +option("--seed", Date.now() % 1e6);
  const format = option("--format", "journal");
  const verbose = args.includes("--verbose");
  const cliOptions = option("--config", null) ? ["--config-path", option("--config")] : [];
  state = seed;

  const version = spawnSync(HLEDGER, ["--version"], { encoding: "utf8" });
  if (version.error || !/^hledger [2-9]/.test(version.stdout)) throw new Error("needs hledger 2, on the PATH or in $HLEDGER");

  const corpus = path.join(ROOT, format, "test/corpus");
  const seeds = args.flatMap((a, i) => (a === "--mutate" ? seedsFrom(args[i + 1], format) : []));
  for (const f of fs.readdirSync(corpus).filter((f) => f.endsWith(".txt"))) {
    const parser = new CorpusParser();
    parser.parseFile(path.join(corpus, f));
    seeds.push(...parser.tests.map((t) => t.input));
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hledger-fuzz-"));
  const asIs = args.includes("--corpus");
  const cases = times(asIs ? seeds.length : count, (i) => {
    const source = asIs ? `${seeds[i]}\n` : i % 2 || format !== "journal" ? mutate(pick(seeds)) : generate();
    const file = path.join(dir, `${i}${{ journal: ".journal", csv: ".rules" }[format] || `.${format}`}`);
    fs.writeFileSync(file, source);
    return { source, file };
  });

  const trees = parseTrees(cases.map((c) => c.file), format, cliOptions);
  const errors = parseErrors(cases.map((c) => c.source), format);
  let next = 0;
  await Promise.all(times(Math.max(2, os.cpus().length), async () => {
    while (next < cases.length) { const c = cases[next++]; c.hledger = await runHledger(c.file, format); }
  }));

  const found = { missed: [], differs: [], lenient: [] };
  let read = 0;
  cases.forEach((c, i) => {
    const error = errors[i];
    if (!c.hledger.ok && c.hledger.syntax) { if (!error) found.lenient.push([c, c.hledger.message]); return; }
    if (c.hledger.ok) read++;
    if (error) {
      // an error about a value may still be about syntax: only trust a clean read
      if (c.hledger.ok) found.missed.push([c, ""]);
      return;
    }
    // aliases and parent accounts change the names hledger shows, and lots
    // make it split postings
    if (format === "journal" && c.hledger.ok && !/lots:|:{|^[!@]?(alias|apply|include|account.*\n?.*alias)|^\s+alias|alias:/m.test(c.source)) {
      const d = firstDifference(c.hledger.txns, summariseTree(trees[i], c.source));
      if (d) found.differs.push([c, d]);
    }
  });

  for (const kind of ["missed", "differs", ...(verbose ? ["lenient"] : [])]) {
    for (const [c, why] of found[kind].slice(0, verbose ? 1000 : 15)) console.log(`--- ${kind}\n${c.source}\n${why ? `  ${why}\n` : ""}`);
  }
  console.log(`${asIs ? "corpus" : `seed ${seed}`}: ${cases.length} cases, hledger read ${read}. missed ${found.missed.length}, differs ${found.differs.length}, lenient ${found.lenient.length}`);
  fs.rmSync(dir, { recursive: true });
  process.exit(found.missed.length + found.differs.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
