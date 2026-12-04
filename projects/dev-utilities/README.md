# OMDI Developer Utilities & Codec Workbench

A zero-dependency Python 3 + JavaScript ES Module suite and interactive web workbench modernizing five Octavian Micro Development Inc. & Solium legacy toolkits:

1. **Solium Stock-Option Vesting Calculator** (`VEST`, `PERF`, `SALE` LIFO prior-period adjustments, verified against all 6 original `.test` fixtures)
2. **Genealogy Tree Studio** (Balanced n-ary partner network: 3-slot standard / 6-slot Diamond, auto-placement, swap, sales & referral reports)
3. **Crypto & Legacy Codecs** (Pure 64-bit DES ECB/CBC cipher, `KeyUtil` salted 11-char key codec, OMDI `UUCoder`, and Sun `.au` 8-bit µ-law audio synthesizer/decoder)
4. **Core Parsers & Utilities** (`DateParser` → `YYYYMMDDHHMMSS`, 9-state `XMLReader`/`XMLWriter`/`XMLUtil`, 16-byte `GUID`, 8×5 DFA `NumberScanner`, `StringUtil`)
5. **SQLTest Portfolio Explorer** (Zero-dependency SQLite schema inspector, safe read-only query runner, and modern/legacy HTML Portfolio Exporter pre-seeded with 23 authentic 1991–1999 OMDI consulting projects)

## Directory Layout

```text
D:\legacy\projects\dev-utilities\
├── SPEC.md                       # Detailed algorithmic & wire-format specification
├── README.md                     # This guide
├── data\solium_fixtures\         # All 6 verbatim legacy Solium .test files
├── python\
│   ├── omdi_utils\               # Python package & JSON CLI (`py -m omdi_utils`)
│   │   ├── vestcalc.py
│   │   ├── genealogy.py
│   │   ├── codecs.py
│   │   ├── parsers.py
│   │   ├── sql_inspector.py
│   │   └── __main__.py
│   └── tests\test_dev_utilities.py
├── web\                          # Interactive browser workbench
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── utils_engine.js           # Zero-dep ES module engine
└── tests\utils_engine.test.mjs   # Node.js unit test suite
```

## Quick Start

### 1. Interactive Web Workbench
Serve `D:\legacy` over a local static server (required for ES modules) and open `/projects/dev-utilities/web/index.html`:
```powershell
py -m http.server 8080 -d D:\legacy
# Open http://localhost:8080/projects/dev-utilities/web/index.html
```

### 2. Python JSON CLI
```powershell
$env:PYTHONPATH="D:\legacy\projects\dev-utilities\python"

# Solium VestCalc on fixture 3
py -m omdi_utils vestcalc --file D:\legacy\projects\dev-utilities\data\solium_fixtures\input3.test

# Genealogy aggregate sales report
py -m omdi_utils genealogy --report sales --partner 100

# 64-bit DES NIST test vector
py -m omdi_utils des encrypt --key-hex 133457799BBCDFF1 --hex-input 0123456789ABCDEF --no-pad

# KeyUtil salted 11-char key pack & unpack
py -m omdi_utils keyutil make --salt z9 --text OmDi1998

# OMDI UUCoder
py -m omdi_utils uu encode --text "Hello from 1997 OMDI!"

# Sun .au 8-bit mu-law tone generator
py -m omdi_utils ulaw --freq 440 --duration 0.5 --waveform sine --output tone.au

# Multi-format DateParser & State-Machine XMLReader
py -m omdi_utils date "2004-12-08 6:01:02 pm"
py -m omdi_utils xml --text '<abc><a>x</a><a>y</a><b c="z"/></abc>' --resolve "abc.a[1]"

# 16-byte GUID & DFA NumberScanner
py -m omdi_utils guid --ip 192.168.0.14
py -m omdi_utils scanner "123.456 789 -42 1.5e-2 abc"

# SQLTest schema, query & HTML portfolio dump
py -m omdi_utils sql schema
py -m omdi_utils sql query --query "SELECT id, name, start_date FROM project_conf ORDER BY start_date"
py -m omdi_utils sql dump --output portfolio.html
```

### 3. Running Tests
```powershell
# Python test suite (17 test methods covering all 5 subsystems + CLI)
py -m unittest discover -s D:\legacy\projects\dev-utilities\python\tests -v

# JavaScript syntax check & Node test suite
node --check D:\legacy\projects\dev-utilities\web\utils_engine.js
node --check D:\legacy\projects\dev-utilities\web\app.js
node --test D:\legacy\projects\dev-utilities\tests\utils_engine.test.mjs
```
