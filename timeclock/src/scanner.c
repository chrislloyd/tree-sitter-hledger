#include "tree_sitter/parser.h"

enum TokenType { ACCOUNT, EOL, ERROR_SENTINEL };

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

void *tree_sitter_hledger_timeclock_external_scanner_create(void) { return NULL; }

void tree_sitter_hledger_timeclock_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_hledger_timeclock_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_hledger_timeclock_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_hledger_timeclock_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid) {
  (void)payload;
  bool recovering = valid[ERROR_SENTINEL];
  while (is_blank(lexer)) skip(lexer);

  if (valid[EOL] && is_eol(lexer)) {
    if (recovering && lexer->eof(lexer)) return false;
    lexer->result_symbol = EOL;
    return scan_eol(lexer);
  }

  if (valid[ACCOUNT] && !recovering && !is_eol(lexer) && lexer->lookahead != ';') {
    lexer->result_symbol = ACCOUNT;
    return scan_account(lexer);
  }

  return false;
}
