/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// hledger's CSV rules files. Tracks hledger-lib/Hledger/Read/RulesReader.hs
// in hledger 2.

const POSTING_FIELD = /(account|amount|balance|comment|currency)[1-9]\d?|amount([1-9]\d?)?-(in|out)/;

module.exports = grammar({
  name: "hledger_csv",

  extras: () => [/[ \t]+/],

  externals: ($) => [$._indent, $._eol, $._error_sentinel],

  rules: {
    source_file: ($) =>
      repeat(choice(
        $.directive,
        $.field_list,
        $.assignment,
        $.conditional_block,
        $.conditional_table,
        $.each_row_block,
        $.comment_line,
        $._newline,
      )),

    // -- Rules about the file

    directive: ($) =>
      seq(
        choice(
          "source", "archive", "dedup", "encoding", "date-format",
          "decimal-mark", "separator", "skip", "timezone", "newest-first",
          "intra-day-reversed", "balance-type", "include",
        ),
        optional(":"),
        optional($.value),
        $._eol,
      ),

    field_list: ($) => seq("fields", optional(":"), $.value, $._eol),

    // -- Rules about hledger's fields

    assignment: ($) =>
      seq($.field, optional(":"), optional($.value), $._eol),

    field: () =>
      token(choice(
        POSTING_FIELD,
        "account", // in an each row block
        "amount", "balance", "code", "comment", "currency", "date", "date2",
        "description", "status", "end", "merge",
      )),

    // -- Conditions

    // if MATCHER, or if and matchers on the lines below, then indented rules
    conditional_block: ($) =>
      prec.right(seq(
        "if",
        optional($.matcher),
        $._eol,
        repeat(choice(seq($.matcher, $._eol), $.comment_line, $._newline)),
        $._body_line,
        repeat(choice($._body_line, $.comment_line, $._newline)),
      )),

    // &, && and ! combine it with the matcher above
    matcher: ($) =>
      choice(
        seq(choice("&", "&&", "!", seq(choice("&", "&&"), "!")), $.pattern),
        $.pattern,
      ),
    pattern: () => token(prec(-1, /[^\s&!][^\r\n]*/)),

    _body_line: ($) =>
      seq($._indent, choice(
        $.assignment,
        alias($._skip_assignment, $.assignment),
        $.comment_line,
      )),
    _skip_assignment: ($) =>
      seq(alias("skip", $.field), optional(":"), optional($.value), $._eol),

    // ifs|FIELD|FIELD..., then rows up to a blank line. Plain if works too,
    // when the delimiter comes straight after it.
    conditional_table: ($) =>
      prec.right(seq(
        $._table_start,
        $.table_header,
        $._eol,
        repeat1(seq(optional($._indent), choice(seq($.table_row, $._eol), $.comment_line))),
      )),
    _table_start: () =>
      choice(
        alias(token(prec(1, /ifs[ \t]*[^\sA-Za-z0-9]/)), "ifs"),
        alias(token(prec(1, /if[^\sA-Za-z0-9]/)), "if"),
      ),
    table_header: () => token(/[^\s][^\r\n]*/),
    table_row: () => token(prec(1, /[^\s;#][^\r\n]*/)),

    // each row, then indented rules for the postings made from each record
    each_row_block: ($) =>
      prec.right(seq(
        alias(token(/each[ \t]+row/), "each row"),
        $._eol,
        repeat(choice(
          seq($._indent, choice(
            $.assignment,
            $.comment_line,
            seq("posting", $._eol),
            seq("if", optional($.matcher), $._eol),
            seq($._table_start, $.table_header, $._eol),
            // matchers and table rows
            seq($.pattern, $._eol),
            seq(choice("&", "&&", "!", seq(choice("&", "&&"), "!")), $.pattern, $._eol),
          )),
          $.comment_line,
          $._newline,
        )),
      )),

    // -- Values

    // Text with references to CSV fields and match groups
    value: ($) =>
      repeat1(choice($.reference, $.expression, $._text)),
    // %name, %1, %"a name", %(name), and \1 for a match group
    reference: () =>
      token(choice(
        /%[A-Za-z0-9_][^\s,;#~%{}()"'<>=:\\\/]*/,
        /%"[^"\r\n]*"/,
        /%\([^)\r\n]*\)/,
        /\\\d+/,
      )),
    // %{...}, with hledger 2's functions
    expression: () => token(/%\{([^}"\r\n]|"[^"\r\n]*")*\}/),
    _text: () => token(prec(-1, choice(/[^\s%\\][^%\\\r\n]*/, /[%\\]/))),

    // -- The rest

    comment_line: ($) => seq(token(/[;#][^\r\n]*/), $._eol),
    _newline: () => /\r?\n/,
  },
});
