const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TREE_SITTER = path.join(ROOT, "node_modules/.bin/tree-sitter");
const FENCE = "|||parse-errors";

// Which of these sources does a grammar have trouble with? Returns booleans.
//
// "tree-sitter parse" stays quiet about a missing token when the token is a
// hidden one. "tree-sitter test" doesn't, so this runs the sources as tests
// that expect an error, and sees which of them pass.
function parseErrors(sources, format) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "parse-errors-"));
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "tree-sitter.json"), "utf8"));
  const grammar = config.grammars.find((g) => g.path === format);
  fs.writeFileSync(path.join(dir, "tree-sitter.json"), JSON.stringify({ ...config, grammars: [{ name: grammar.name, scope: grammar.scope, path: "." }] }));
  for (const f of ["src", "grammar.js"]) fs.symlinkSync(path.join(ROOT, format, f), path.join(dir, f));
  fs.mkdirSync(path.join(dir, "test/corpus"), { recursive: true });
  const equals = "=".repeat(20) + FENCE;
  const tests = sources.map((s, i) => `${equals}\ncase ${i}\n:error\n${equals}\n${s}\n${"-".repeat(20)}${FENCE}\n\n(source_file)\n`);
  fs.writeFileSync(path.join(dir, "test/corpus/cases.txt"), tests.join("\n"));

  const { stdout } = spawnSync(TREE_SITTER, ["test", "--overview-only"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
  fs.rmSync(dir, { recursive: true });
  const errors = new Array(sources.length);
  for (const m of stdout.replace(/\x1b\[[0-9;]*m/g, "").matchAll(/(✓|✗) case (\d+)/g)) errors[+m[2]] = m[1] === "✓";
  const seen = errors.filter((e) => e !== undefined).length;
  if (seen !== sources.length) throw new Error(`tested ${seen} of ${sources.length} sources`);
  return errors;
}

module.exports = { parseErrors };
