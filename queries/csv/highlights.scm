; Rules about the file
[
  "archive" "balance-type" "date-format" "decimal-mark" "dedup" "encoding"
  "fields" "include" "intra-day-reversed" "newest-first" "separator" "skip"
  "source" "timezone"
] @keyword

; Conditions
[ "if" "ifs" "&" "&&" "!" "each row" "posting" ] @keyword
(pattern) @string.regex
(table_header) @property
(table_row) @string

; hledger's fields, and what goes in them
(field) @property
(value) @string
(reference) @variable
(expression) @function

(comment_line) @comment
