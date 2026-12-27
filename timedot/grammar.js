/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Tracks hledger-lib/Hledger/Read/TimedotReader.hs in hledger 2.
// Account names and org heading stars are told apart in src/scanner.c.

module.exports = grammar({
  name: "hledger_timedot",

  extras: () => [/[ \t]+/],

  externals: ($) => [$.account, $._date_stars, $._entry_stars, $._eol, $._error_sentinel],

  rules: {
    // Before the first date line, there can only be comments
    source_file: ($) =>
      seq(
        repeat(choice(alias($._preamble_line, $.comment_line), $._newline)),
        repeat($.day),
      ),

    day: ($) =>
      seq($.date_header, repeat(choice($.entry, $.comment_line, $._newline))),

    date_header: ($) =>
      seq(
        optional($._date_stars),
        $.date,
        optional($.description),
        optional($.comment),
        $._eol,
      ),

    date: () => token(prec(1, /(\d+[-\/.])?\d{1,2}[-\/.]\d{1,2}/)),

    description: () => token(prec(-1, /[^\r\n;]+/)),

    entry: ($) =>
      seq(
        optional($._entry_stars),
        $.account,
        optional($.quantity),
        optional($.comment),
        $._eol,
      ),

    quantity: () =>
      token(choice(
        // dots, each a quarter of an hour; spaces between them are ignored
        /\.([ ]*\.)*/,
        // letters: a quarter hour each, tagged with the letter
        /\p{L}([ \t]*\p{L})*/u,
        // a number, with an optional unit
        /([+-] *)?(\d+([.,'_ ]\d+)*[.,]?|[.,]\d+)([eE][+-]?\d+)?(s|mo|m|h|d|w|y)?/,
      )),

    comment: () => token(/;[^\r\n]*/),
    comment_line: ($) => seq(token(/[;#][^\r\n]*/), $._eol),
    _preamble_line: ($) => seq(token(/[;#*][^\r\n]*/), $._eol),
    _newline: () => /\r?\n/,
  },
});
