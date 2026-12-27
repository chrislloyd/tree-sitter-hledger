#include "tree_sitter/parser.h"

enum TokenType {
  ACCOUNT_NAME,
};

static bool is_blank(int32_t c) { return c == ' ' || c == '\t'; }

static bool is_eol(int32_t c) { return c == 0 || c == '\n' || c == '\r'; }

// Characters that begin something other than an account: a comment, or the
// bracket of a virtual posting.
static bool can_start_account(int32_t c) {
  return !is_eol(c) && !is_blank(c) && c != ';' && c != '(' && c != '[' &&
         c != ')' && c != ']' && c != '*' && c != '!';
}

void *tree_sitter_hledger_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_hledger_external_scanner_destroy(void *payload) {
}

unsigned tree_sitter_hledger_external_scanner_serialize(void *payload, char *buffer) {
  return 0;
}

void tree_sitter_hledger_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
}

bool tree_sitter_hledger_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid_symbols
) {
  if (!valid_symbols[ACCOUNT_NAME]) {
    return false;
  }

  if (!can_start_account(lexer->lookahead)) {
    return false;
  }

  // hledger's rule: an account name runs until two or more blanks, or the end
  // of the line. A single blank, and anything after it, is part of the name.
  // An unmatched closing bracket at the end of a word closes a virtual posting.
  int depth = 0;
  while (!is_eol(lexer->lookahead)) {
    int32_t c = lexer->lookahead;

    if (is_blank(c)) {
      lexer->advance(lexer, false);
      if (is_blank(lexer->lookahead) || is_eol(lexer->lookahead)) break;
      continue;
    }

    if (c == '(' || c == '[') depth++;
    lexer->advance(lexer, false);
    if (c == ')' || c == ']') {
      if (depth > 0) {
        depth--;
      } else if (is_blank(lexer->lookahead) || is_eol(lexer->lookahead)) {
        break;
      }
    }
    lexer->mark_end(lexer);
  }

  lexer->result_symbol = ACCOUNT_NAME;
  return true;
}
