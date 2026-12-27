#include "tree_sitter/parser.h"

// The parts of the journal format that depend on how many blanks follow a
// word, on indentation, or on the end of the file.
enum TokenType {
  ACCOUNT_NAME,
  VIRTUAL_ACCOUNT_NAME,
  BRACKETED_ACCOUNT_NAME,
  VIRTUAL_START,
  BRACKETED_START,
  INDENT,
  EOL,
  PERIOD,
  ASSERT_PERIOD,
  ERROR_SENTINEL,
};

static bool is_eol(TSLexer *lexer) {
  return lexer->lookahead == '\n' || lexer->lookahead == '\r' || lexer->eof(lexer);
}

// Any space but a newline, as Unicode has it
static bool is_blank_char(int32_t c) {
  return c == ' ' || c == '\t' || c == 0x0b || c == 0x0c || c == 0xa0 || c == 0x1680 ||
         (c >= 0x2000 && c <= 0x200a) || c == 0x202f || c == 0x205f || c == 0x3000;
}

static bool is_blank(TSLexer *lexer) { return is_blank_char(lexer->lookahead); }

static void advance(TSLexer *lexer) { lexer->advance(lexer, false); }
static void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

// Read hledger's "single-spaced text": up to two blanks, or the end of the
// line, or the stop character. Marks its end.
static void scan_single_spaced(TSLexer *lexer, int32_t stop) {
  while (!is_eol(lexer) && lexer->lookahead != stop) {
    if (is_blank(lexer)) {
      advance(lexer);
      if (is_blank(lexer) || is_eol(lexer)) break;
      continue;
    }
    advance(lexer);
    lexer->mark_end(lexer);
  }
}

// Read the name inside a virtual posting's brackets: single-spaced text, less
// the closing bracket that ends it.
static bool scan_virtual_name(TSLexer *lexer) {
  bool found = false;
  while (!is_eol(lexer)) {
    int32_t c = lexer->lookahead;
    if (is_blank(lexer)) {
      advance(lexer);
      if (is_blank(lexer) || is_eol(lexer)) break;
      continue;
    }
    if (c == ')' || c == ']') {
      lexer->mark_end(lexer);
      advance(lexer);
      if (is_eol(lexer)) return found;
      if (is_blank(lexer)) {
        advance(lexer);
        if (is_blank(lexer) || is_eol(lexer)) return found;
      }
      continue;
    }
    found = true;
    advance(lexer);
    lexer->mark_end(lexer);
  }
  return found;
}

void *tree_sitter_hledger_external_scanner_create(void) { return NULL; }

void tree_sitter_hledger_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_hledger_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_hledger_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_hledger_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid) {
  (void)payload;

  // During error recovery everything is valid. Offer only line ends then.
  bool recovering = valid[ERROR_SENTINEL];

  if (valid[INDENT] && !recovering) {
    // Blanks at the start of a line, with something after them
    if (!is_blank(lexer)) return false;
    while (is_blank(lexer)) advance(lexer);
    if (is_eol(lexer)) return false;
    lexer->result_symbol = INDENT;
    return true;
  }

  unsigned blanks = 0;
  while (is_blank(lexer)) {
    skip(lexer);
    blanks++;
  }

  if (valid[EOL] && is_eol(lexer)) {
    if (recovering && lexer->eof(lexer)) return false;
    if (lexer->lookahead == '\r') advance(lexer);
    if (lexer->lookahead == '\n') advance(lexer);
    lexer->mark_end(lexer);
    lexer->result_symbol = EOL;
    return true;
  }

  if (recovering || is_eol(lexer) || lexer->lookahead == ';') return false;

  if (valid[PERIOD] || (valid[ASSERT_PERIOD] && blanks == 1)) {
    scan_single_spaced(lexer, ';');
    lexer->result_symbol = valid[PERIOD] ? PERIOD : ASSERT_PERIOD;
    return true;
  }

  if (valid[VIRTUAL_ACCOUNT_NAME]) {
    lexer->result_symbol = VIRTUAL_ACCOUNT_NAME;
    return scan_virtual_name(lexer);
  }

  if (valid[BRACKETED_ACCOUNT_NAME]) {
    scan_single_spaced(lexer, 0);
    lexer->result_symbol = BRACKETED_ACCOUNT_NAME;
    return true;
  }

  int32_t open = lexer->lookahead;

  if (valid[VIRTUAL_START] && (open == '(' || open == '[')) {
    // It's a virtual posting if the closing bracket ends the name. Either way
    // this token is empty; it only says which kind of name follows.
    lexer->mark_end(lexer);
    int32_t close = open == '(' ? ')' : ']';
    int32_t last = 0;
    advance(lexer);
    while (!is_eol(lexer)) {
      if (is_blank(lexer)) {
        advance(lexer);
        if (is_blank(lexer) || is_eol(lexer)) break;
        continue;
      }
      last = lexer->lookahead;
      advance(lexer);
    }
    lexer->result_symbol = last == close ? VIRTUAL_START : BRACKETED_START;
    return true;
  }

  // In a posting, a status comes before the name. In an account directive,
  // hledger doesn't take brackets.
  bool posting = valid[VIRTUAL_START];
  bool other = posting ? open == '*' || open == '!' : open == '(' || open == '[';
  if (valid[ACCOUNT_NAME] && !other) {
    scan_single_spaced(lexer, 0);
    lexer->result_symbol = ACCOUNT_NAME;
    return true;
  }

  return false;
}
