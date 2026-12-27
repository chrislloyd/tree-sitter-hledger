# tree-sitter-hledger

[Tree Sitter](http://tree-sitter.github.io) grammars for [hledger](https://hledger.org/) 2: its journal format, CSV rules files, timedot and timeclock.

## Features

The journal grammar supports:

### Core Features ✅
- **Transactions** with dates, status, codes, and descriptions
- **Postings** with accounts and amounts
- **Virtual postings** (parentheses and brackets)
- **Balance assertions** and assignments (`=`, `==`, `=*` and `==*`)
- **Amount expressions** (`$50.20 + $16.54`, `($92 + $15) / 3`)
- **Lots** (`{2026-01-15, "label", $50}`, and Ledger's `{$50} [DATE] (NOTE)`)
- **Assert rules** (`assert none daily  type:A balance:<0`)
- **Auto postings**
- **Costs** (`@` and `@@`)
- **Comments** (`;`, or `#` and `*` on a line of their own)
- **Directives** (account, commodity, include, alias, payee, tag, P, decimal-mark)
- **Periodic transactions** (with `~` and intervals)
- **Multi-format number parsing** (1,234.56, 1.234,56, scientific notation)
- **Unicode support** for accounts and commodities
- **Syntax highlighting** via Tree-sitter queries

### Advanced Support
- Multiple date formats (YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD)
- Currency symbols and quoted commodities
- Complex amount formatting with thousands separators
- Account names with Unicode characters

## Motivation

While working with hledger files, I've found the editor integration to be subpar. `ledger-mode` is great, but is even more restrictive to non-technical folks than ledger already is. Many of the integrations for other editors are also subpar. For instance [mariosangiorgio/vscode-ledger](https://github.com/mariosangiorgio/vscode-ledger) (no longer maintained) and [mhansen/hledger-vscode](https://github.com/mhansen/hledger-vscode) still use incomplete `tmLanguage` syntaxes.

Eventually, I would like to use this to create a `hledger` autoformatter.

## Roadmap

Future enhancements to consider:

- [ ] Tags and posting dates inside comments
- [ ] Error recovery improvements

## Installation & Usage

### As a Tree-sitter Grammar

This parser can be used with any editor that supports Tree-sitter grammars (Neovim, Emacs, VS Code with extensions, etc.).

### Development

```bash
# Install dependencies
npm install

# Generate parser from grammar
npm run build

# Run tests
npm run test
```

### File Support

The grammar recognizes these file extensions:
- `.journal`
- `.j`
- `.hledger`
- `.ledger`

### Testing

The test suite consists of two types of tests:

#### Manual Test Corpus
Hand-written tests in `test/corpus/` covering:
- Basic transactions and postings
- Virtual postings and balance assertions
- Unicode accounts and commodities
- Number formatting variations
- Directives and comments
- Periodic transactions
- Error cases

#### Generated Tests from hledger
The project includes a test extraction system that pulls real-world test cases from the official hledger repository:

```bash
# Update hledger submodule to latest version
git submodule update --remote hledger

# Extract test cases from hledger's test suite and updates assertions
npm run codegen
```

The extraction process:
- Scans 600+ test files from hledger's test suite
- Extracts journal content from shelltest format
- Generates `extracted_from_hledger.txt` for each grammar, with the trees the grammar gives now

So those tests only show what changed, not what's right. To find out what's right, ask hledger:

```bash
# Compare every corpus example with hledger's own reading of it
npm run check

# The same, for random journals and mutations of real ones
npm run fuzz -- --count 5000
```

Both need hledger 2 on the `PATH`, or in `$HLEDGER`.

Known gap: a currency symbol with brackets in it has to be in double quotes.

#### Running Tests

```bash
# Run all tests (manual + any generated)
npm test

# Run tests for specific corpus file
npx tree-sitter test --corpus test/corpus/basic.txt
```
