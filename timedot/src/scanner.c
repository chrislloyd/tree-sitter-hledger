#include "tree_sitter/parser.h"

enum TokenType { ACCOUNT, DATE_STARS, ENTRY_STARS, EOL, ERROR_SENTINEL };

static bool is_eol(TSLexer *lexer) {
  return lexer->lookahead == '\n' || lexer->lookahead == '\r' || lexer->eof(lexer);
}

static bool is_blank(TSLexer *lexer) {
  return lexer->lookahead == ' ' || lexer->lookahead == '\t' || lexer->lookahead == 0xa0;
}

static void advance(TSLexer *lexer) { lexer->advance(lexer, false); }
static void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

static bool scan_eol(TSLexer *lexer) {
  if (lexer->lookahead == '\r') advance(lexer);
  if (lexer->lookahead == '\n') advance(lexer);
  lexer->mark_end(lexer);
  return true;
}

static bool is_digit(int32_t c) { return c >= '0' && c <= '9'; }
static bool is_date_mark(int32_t c) { return c == '-' || c == '/' || c == '.'; }

// Read a number, stopping at 999
static int scan_digits(TSLexer *lexer, int *count) {
  int n = 0;
  *count = 0;
  while (is_digit(lexer->lookahead)) {
    if (n < 999) n = n * 10 + (lexer->lookahead - '0');
    (*count)++;
    advance(lexer);
  }
  return n;
}

// Does a date come next? hledger takes a line as a date line if it starts with
// three numbers, or two that make a month and day. Reads as far as it needs to.
static bool scan_date_like(TSLexer *lexer) {
  int count;
  int month = scan_digits(lexer, &count);
  if (!count || !is_date_mark(lexer->lookahead)) return false;
  bool short_first = count < 4;
  advance(lexer);
  int day = scan_digits(lexer, &count);
  if (!count) return false;
  if (is_date_mark(lexer->lookahead)) {
    advance(lexer);
    if (is_digit(lexer->lookahead)) return true;
  }
  return short_first && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

// An account name runs until two blanks, a semicolon, or the end of the line
static bool scan_account(TSLexer *lexer) {
  while (!is_eol(lexer) && lexer->lookahead != ';') {
    bool blank = is_blank(lexer);
    advance(lexer);
    if (!blank) lexer->mark_end(lexer);
    else if (is_blank(lexer)) break;
  }
  return true;
}

void *tree_sitter_hledger_timedot_external_scanner_create(void) { return NULL; }

void tree_sitter_hledger_timedot_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_hledger_timedot_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_hledger_timedot_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_hledger_timedot_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid) {
  (void)payload;
  bool recovering = valid[ERROR_SENTINEL];
  while (is_blank(lexer)) skip(lexer);

  if (valid[EOL] && is_eol(lexer)) {
    if (recovering && lexer->eof(lexer)) return false;
    lexer->result_symbol = EOL;
    return scan_eol(lexer);
  }

  if (recovering || is_eol(lexer)) return false;

  if (valid[DATE_STARS] && lexer->lookahead == '*') {
    while (lexer->lookahead == '*') advance(lexer);
    lexer->mark_end(lexer);
    if (!is_blank(lexer)) {
      // no space, so not a heading, but an odd account name
      if (!valid[ACCOUNT]) return false;
      lexer->result_symbol = ACCOUNT;
      return scan_account(lexer);
    }
    while (is_blank(lexer)) advance(lexer);
    bool date = scan_date_like(lexer);
    if (!date && !valid[ENTRY_STARS]) return false;
    lexer->result_symbol = date ? DATE_STARS : ENTRY_STARS;
    return true;
  }

  int32_t c = lexer->lookahead;
  if (valid[ACCOUNT] && c != ';' && c != '#') {
    lexer->mark_end(lexer);
    if (is_digit(c) && scan_date_like(lexer)) return false;
    lexer->result_symbol = ACCOUNT;
    // a number that wasn't a date is the start of the name
    lexer->mark_end(lexer);
    return scan_account(lexer);
  }

  return false;
}
