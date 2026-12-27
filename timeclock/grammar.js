/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Tracks hledger-lib/Hledger/Read/TimeclockReader.hs in hledger 2.

module.exports = grammar({
  name: "hledger_timeclock",

  extras: () => [/[ \t]+/],

  externals: ($) => [$.account, $._eol, $._error_sentinel],

  rules: {
    source_file: ($) =>
      repeat(choice($.clock_in, $.clock_out, $.other_entry, $.comment_line, $._newline)),

    // i DATETIME ACCOUNT[  DESCRIPTION][; COMMENT]
    // (the account can be left out with --old-timeclock)
    clock_in: ($) =>
      seq("i", $.datetime, optional(seq($.account, optional($.description))), optional($.comment), $._eol),

    // o DATETIME[ ACCOUNT][; COMMENT]
    clock_out: ($) =>
      seq("o", $.datetime, optional($.account), optional($.comment), $._eol),

    // Emacs' timeclock has these too. hledger reads and ignores them.
    other_entry: ($) =>
      seq(choice("b", "h", "O"), $.datetime, optional($.comment), $._eol),

    datetime: () =>
      token(/(\d+[-\/.])?\d{1,2}[-\/.]\d{1,2}[ \t]+\d\d:\d\d(:\d\d)?([+-]\d{4})?/),

    description: () => token(prec(-1, /[^\s;][^\r\n;]*/)),

    comment: () => token(/;[^\r\n]*/),
    comment_line: ($) => seq(token(/[;#*][^\r\n]*/), $._eol),
    _newline: () => /\r?\n/,
  },
});
