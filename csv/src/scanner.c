#include "tree_sitter/parser.h"

enum TokenType { INDENT, EOL, ERROR_SENTINEL };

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

void *tree_sitter_hledger_csv_external_scanner_create(void) { return NULL; }

void tree_sitter_hledger_csv_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_hledger_csv_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_hledger_csv_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_hledger_csv_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid) {
  (void)payload;
  bool recovering = valid[ERROR_SENTINEL];

  if (valid[INDENT] && !recovering) {
    // Blanks at the start of a line, with something after them
    if (!is_blank(lexer)) return false;
    while (is_blank(lexer)) advance(lexer);
    if (is_eol(lexer)) return false;
    lexer->result_symbol = INDENT;
    return true;
  }

  while (is_blank(lexer)) skip(lexer);

  if (valid[EOL] && is_eol(lexer)) {
    if (recovering && lexer->eof(lexer)) return false;
    lexer->result_symbol = EOL;
    return scan_eol(lexer);
  }

  return false;
}
