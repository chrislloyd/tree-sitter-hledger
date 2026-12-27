/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Tracks hledger 2's own parsers, in hledger-lib/Hledger/Read/JournalReader.hs
// and Common.hs. Anything that depends on how many blanks follow a word
// (account names, period expressions) lives in src/scanner.c.

const WHITESPACE = /[ \t]+/;

// An unquoted commodity symbol: hledger's isNonsimpleCommodityChar, inverted.
// A closing parenthesis is left out too, and some characters at the start,
// since those can mean something else there.
const LEFT_SYMBOL = /[^\s\d\-+.@*;"{}=(),][^\s\d\-+.@*;"{}=)]*/;
const RIGHT_SYMBOL = /[^\s\d\-+.@*;"{}=(),\/\[][^\s\d\-+.@*;"{}=)]*/;

// Digit group marks: . , ' _ and various spaces.
const GROUP_MARK = /[.,'_ \u00a0\u2002\u2003\u2005\u2008\u2009\u202f\u205f]/;

module.exports = grammar({
  name: "hledger",

  extras: () => [WHITESPACE],

  externals: ($) => [
    $.account_name,
    $._virtual_account_name,
    $._bracketed_account_name,
    $._virtual_start,
    $._bracketed_start,
    $._indent,
    $._eol,
    $._period,
    $._assert_period,
    $._error_sentinel,
  ],

  rules: {
    source_file: ($) =>
      repeat(choice(
        $.transaction,
        $.auto_posting_rule,
        $.directive,
        $.comment_block,
        $.comment_line,
        $._ignored_line,
        $._python_block,
        $._newline,
      )),

    // -- Transactions

    transaction: ($) =>
      prec.right(seq(
        choice(
          seq($.date, optional(seq(token.immediate("="), $.date))),
          seq("~", $.interval), // periodic
        ),
        optional($.status),
        optional($.code),
        optional($.description),
        optional($.comment),
        $._eol,
        repeat($._posting_line),
      )),

    // = QUERY, followed by postings
    auto_posting_rule: ($) =>
      prec.right(seq(
        "=",
        optional($.query),
        optional($.comment),
        $._eol,
        repeat($._posting_line),
      )),

    _posting_line: ($) =>
      seq($._indent, choice($.posting, seq($.comment, $._eol))),

    query: () => token(prec(-1, /[^\s;][^\r\n;]*/)),

    // The text of a period expression, up to two blanks or a comment
    interval: ($) => $._period,

    status: () => choice("*", "!"),

    code: () => token(seq("(", /[^)\r\n]*/, ")")),

    // Low precedence, so that status and code are matched first
    description: () => token(prec(-1, /[^\r\n;]+/)),

    posting: ($) =>
      seq(
        optional($.status),
        choice(
          $.account,
          // (virtual) and [balanced virtual] postings
          seq($._virtual_start, choice(
            seq("(", alias($._virtual_account, $.account), ")"),
            seq("[", alias($._virtual_account, $.account), "]"),
          )),
          // an ordinary account that only starts with a bracket
          seq($._bracketed_start, alias($._bracketed_account, $.account)),
        ),
        optional(choice(
          seq($.amount, repeat($._annotation)),
          // multiplier, in auto posting rules
          seq("*", alias($._simple_amount, $.amount), repeat($._annotation)),
        )),
        optional($.balance_assertion),
        optional($.comment),
        $._eol,
      ),

    account: ($) => $.account_name,
    _virtual_account: ($) => alias($._virtual_account_name, $.account_name),
    _bracketed_account: ($) => alias($._bracketed_account_name, $.account_name),

    // -- Amounts

    // A posting amount or cost can be an arithmetic expression (hledger 2)
    amount: ($) => $._sum,

    _sum: ($) =>
      choice($._product, prec.left(1, seq($._sum, choice("+", "-"), $._product))),
    _product: ($) =>
      choice($._factor, prec.left(2, seq($._product, choice("*", "/"), $._factor))),
    _factor: ($) =>
      choice($._simple_amount, seq(optional($._sign), "(", $._sum, ")")),

    _simple_amount: ($) =>
      seq(
        optional($._sign),
        choice(
          seq($._left_symbol, optional($._sign), $._number), // $100, EUR -5
          seq($._number, optional($._right_symbol)), // 100 USD, 0.5h, 42
        ),
      ),

    _sign: () => choice("-", "+"),

    commodity: ($) => $._left_symbol,
    _left_symbol: ($) => choice(token(LEFT_SYMBOL), $._quoted_symbol),
    _right_symbol: ($) => choice(token(RIGHT_SYMBOL), $._quoted_symbol),
    _quoted_symbol: () => token(/"[^";\r\n]*"/),

    _number: () =>
      token(seq(
        choice(
          seq(/\d+/, repeat(seq(GROUP_MARK, /\d+/)), optional(/[.,]/)),
          seq(/[.,]/, /\d+/),
        ),
        optional(seq(/[eE]/, optional(seq(/[+-]/, / */)), /\d+/)),
      )),

    // What can follow an amount, in any order
    _annotation: ($) =>
      choice($.cost_spec, $.cost_basis, $.lot_date, $.lot_note, $.valuation),

    // @ UNIT, @@ TOTAL, and Ledger's (@) and (@@)
    cost_spec: ($) => seq(choice("@", "@@", "(@)", "(@@)"), $.amount),

    // {DATE, "LABEL", COST}, all parts optional; doubled braces for a total
    cost_basis: ($) =>
      seq(
        choice("{", "{{"),
        optional(choice(
          seq(
            $._lot_day,
            optional(seq(",", $.lot_label)),
            optional(seq(",", $._lot_cost)),
          ),
          seq($.lot_label, optional(seq(",", $._lot_cost))),
          $._lot_cost,
        )),
        choice("}", "}}"),
      ),
    _lot_day: ($) => alias(token(/\d{4}-\d{1,2}-\d{1,2}/), $.date),
    _lot_cost: ($) => alias($._simple_amount, $.amount),
    lot_label: () => token(prec(1, /"[^"\r\n]*"/)),

    // Ledger-style [DATE], (NOTE) and ((VALUE)), after an amount
    lot_date: ($) => seq("[", $.date, "]"),
    lot_note: () => token(/\([^)@\r\n(][^)\r\n]*\)|\(\)/),
    valuation: () => token(/\(\([^)\r\n]*\)\)/),

    balance_assertion: ($) =>
      seq(
        choice("=", "==", "=*", "==*"),
        alias($._simple_amount, $.amount),
        optional($.cost_spec),
      ),

    // -- Directives

    directive: ($) =>
      prec.right(seq(
        optional(choice("!", "@")),
        choice(
          $._account_directive,
          $._commodity_directive,
          $._assert_directive,
          $._line_directive,
        ),
      )),

    _account_directive: ($) =>
      prec.right(seq(
        "account",
        $.account,
        optional($.comment),
        $._eol,
        repeat(seq($._indent, choice(
          seq($.comment, $._eol),
          seq(alias(token(prec(1, /alias[ \t]/)), "alias"), alias($._rest_of_line, $.account), $._eol),
          seq($._rest_of_line, $._eol),
        ))),
      )),

    _commodity_directive: ($) =>
      prec.right(seq(
        "commodity",
        choice($.commodity, alias($._simple_amount, $.amount)),
        optional($.comment),
        $._eol,
        repeat(seq($._indent, choice(
          seq($.comment, $._eol),
          seq(
            alias(token(prec(1, /format[ \t]/)), "format"),
            alias($._simple_amount, $.amount),
            optional($.comment),
            $._eol,
          ),
          seq($._rest_of_line, $._eol),
        ))),
      )),

    // assert none|some[ PERIOD][  QUERY], with optional skip lines (hledger 2)
    _assert_directive: ($) =>
      prec.right(seq(
        "assert",
        choice("none", "some"),
        optional(alias($._assert_interval, $.interval)),
        optional($.query),
        optional($.comment),
        $._eol,
        repeat(seq($._indent, choice(
          seq($.comment, $._eol),
          seq("skip", $.interval, optional($.comment), $._eol),
        ))),
      )),
    _assert_interval: ($) => $._assert_period,

    _line_directive: ($) =>
      prec.right(seq(
        choice(
          seq("P", $.date, optional($.time), $.commodity, alias($._simple_amount, $.amount), repeat($._annotation), optional($._rest_of_line)),
          seq("decimal-mark", field("mark", choice(".", ",")), optional($._rest_of_line)),
          seq("payee", field("payee", alias($._payee, $.payee))),
          seq("tag", $.tag_name),
          seq("include", $.filepath),
          seq("D", alias($._simple_amount, $.amount), optional($._rest_of_line)),
          seq(choice("Y", "year"), $.year, optional($._rest_of_line)),
          seq(alias(token(/apply[ \t]+year/), "apply year"), $.year, optional($._rest_of_line)),
          seq(alias(token(/apply[ \t]+account/), "apply account"), $.account),
          alias(token(/end[ \t]+apply[ \t]+account/), "end apply account"),
          alias(token(/end[ \t]+apply[ \t]+year/), "end apply year"),
          seq(alias(token(/end[ \t]+aliases/), "end aliases"), optional($._rest_of_line)),
          // Ledger's; hledger wants the kind of block named
          alias(token(/end[ \t]+apply/), "end apply"),
          "end",
          seq("alias", $._rest_of_line),
        ),
        optional($.comment),
        $._eol,
        repeat($._subdirective),
      )),

    year: () => /\d+/,
    time: () => token(/\d\d:\d\d(:\d\d)?([+-]\d{4})?/),
    tag_name: () => token(prec(-1, /[^\s]+/)),
    _payee: () => token(prec(-1, choice(/"[^"\r\n]*"/, /[^\s;][^\r\n;]*/))),
    filepath: () => token(prec(-1, /[^\s;]+([ \t]+[^\s;]+)*/)),

    _subdirective: ($) =>
      seq($._indent, choice($.comment, $._rest_of_line), $._eol),

    // -- Comments and ignored lines

    comment_block: ($) =>
      prec.right(seq(
        token(prec(1, /comment[ \t]*\r?\n/)),
        repeat(choice(token(prec(2, /[^\r\n]+/)), $._newline)),
        optional(seq(alias(token(prec(3, /end comment[ \t]*/)), "end comment"), $._eol)),
      )),

    // On a line of its own, a comment can start with ; # or *
    comment_line: ($) => seq(token(/[;#*%|][^\r\n]*/), $._eol),
    // After something else, or indented under it, only with ;
    comment: () => token(/;[^\r\n]*/),

    // Directives hledger accepts and ignores, for Ledger compatibility
    _ignored_line: ($) =>
      prec.right(seq(
        optional(choice("!", "@")),
        $._ignored_keyword,
        optional($._rest_of_line),
        $._eol,
        repeat($._subdirective),
      )),
    _ignored_keyword: () => token(choice(
      /[io] +/, // embedded timeclock entries
      "apply fixed", "apply tag", "bucket",
      /A /, /C /, "capture", "check", "define",
      "end apply fixed", "end apply tag", "end tag",
      "expr", /N /, "value", "eval", "test",
      "--",
    )),

    // Runs over blank lines, for as long as lines are indented
    _python_block: ($) =>
      prec.right(seq(
        optional(choice("!", "@")),
        "python",
        optional($._rest_of_line),
        $._eol,
        repeat(choice($._subdirective, $._newline)),
      )),

    _rest_of_line: () => token(prec(-2, /[^\s][^\r\n]*/)),

    // -- Dates

    date: ($) =>
      choice(
        seq($._year, "/", $._month, "/", $._day),
        seq($._year, "-", $._month, "-", $._day),
        seq($._year, ".", $._month, ".", $._day),
        // without a year, when a default year is set
        seq($._month, "/", $._day),
        seq($._month, "-", $._day),
        seq($._month, ".", $._day),
      ),
    _year: () => token(prec(1, /\d\d\d\d\d*/)),
    _month: () => /\d+/,
    _day: () => /\d+/,

    _newline: () => /\r?\n/,
  },
});
