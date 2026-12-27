; Directives
[
  "account" "alias" "apply account" "apply year" "assert" "commodity" "D"
  "decimal-mark" "end" "end aliases" "end apply" "end apply account"
  "end apply year" "end comment" "format" "include" "none" "P" "payee" "skip"
  "some" "tag" "Y" "year"
] @keyword
(filepath) @string.special
(tag_name) @attribute
(payee) @string

; Entries
(date) @number
(time) @number
(year) @number
(interval) @keyword
(query) @string
"~" @keyword
(status) @keyword
(code) @string
(description) @string
(account) @property

; Amounts
(amount) @number
(commodity) @type
(cost_spec) @operator
(cost_spec (amount) @number)
(balance_assertion) @operator
(balance_assertion (amount) @number)
(cost_basis) @operator
(cost_basis (amount) @number)
(cost_basis (date) @number)
(lot_label) @string
(lot_date) @operator
(lot_date (date) @number)
(lot_note) @string
(valuation) @comment

[ "(" ")" "[" "]" "{" "}" "{{" "}}" ] @punctuation.bracket

; Comments
[ (comment) (comment_line) (comment_block) ] @comment
