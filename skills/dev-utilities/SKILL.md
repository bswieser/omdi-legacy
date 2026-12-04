---
name: dev-utilities
description: Run Solium stock-option vesting calculations, balanced n-ary partner genealogy placement & reports, educational 64-bit DES/KeyUtil/UUCoder/Sun .au mu-law codecs, multi-format DateParser, state-machine XML parsing, 16-byte GUIDs, DFA NumberScanner, and SQLite consulting portfolio queries via the `omdi_utils` Python CLI.
---

# OMDI Developer Utilities & Codecs Agent Skill

Use this skill whenever a task requires stock-option vesting schedules (`VEST`/`PERF`/`SALE` LIFO adjustments), balanced n-ary partner trees (3/6 Diamond branch limits), legacy 64-bit DES or `KeyUtil` salted keys, OMDI uuencoding, Sun `.au` 8-bit µ-law audio synthesis/decoding, multi-format `YYYYMMDDHHMMSS` date parsing, lightweight XML path resolution, 16-byte OMDI GUIDs, DFA number scanning, or SQLite schema inspection and HTML portfolio generation.

## Package & Reference Locations

- Python package & CLI: `D:\legacy\projects\dev-utilities\python\omdi_utils`
- Solium reference fixtures: `D:\legacy\projects\dev-utilities\data\solium_fixtures\input{1,1b,2,2b,3,3b}.test`
- Web ES module engine: `D:\legacy\projects\dev-utilities\web\utils_engine.js`
- Specification: `D:\legacy\projects\dev-utilities\SPEC.md`

## CLI Invocation Pattern

Set `PYTHONPATH=D:\legacy\projects\dev-utilities\python` and invoke `py -m omdi_utils <subcommand> ...`. All subcommands emit structured JSON to `stdout`.

### 1. Solium Stock-Option Vesting Calculator (`vestcalc`)
```powershell
$env:PYTHONPATH="D:\legacy\projects\dev-utilities\python"
py -m omdi_utils vestcalc --file D:\legacy\projects\dev-utilities\data\solium_fixtures\input3.test
py -m omdi_utils vestcalc --as-of 20140101 --market-price 1.00 --events '[{"type":"VEST","uid":"001B","date":20120102,"shares":1000,"strike_price":0.45},{"type":"SALE","uid":"001B","date":20120402,"shares":500,"sale_price":1.00},{"type":"PERF","uid":"001B","date":20130102,"multiplier":1.5}]'
```

### 2. Balanced n-ary Genealogy Tree & Reports (`genealogy`)
```powershell
py -m omdi_utils genealogy --report tree
py -m omdi_utils genealogy --add "106:Diana:diamond" --add "107:Evan:false:101" --report sales --partner 100
py -m omdi_utils genealogy --swap 101 102 --report referrals --partner 100
```

### 3. 64-Bit DES Block Cipher (`des` — educational)
```powershell
# Raw 64-bit NIST/FIPS block vector (no padding)
py -m omdi_utils des encrypt --key-hex 133457799BBCDFF1 --hex-input 0123456789ABCDEF --no-pad
# CBC text encryption & decryption with PKCS#7 padding
py -m omdi_utils des encrypt --mode CBC --key OMDI1998 --iv 12345678 --text "Hello OMDI"
py -m omdi_utils des decrypt --mode CBC --key OMDI1998 --iv 12345678 --hex-input "<CIPHERTEXT_HEX>"
```

### 4. Salted 11-Char KeyUtil (`keyutil`)
```powershell
py -m omdi_utils keyutil make --salt z9 --text OmDi1998
py -m omdi_utils keyutil break --alpha "<11_CHAR_ALPHA>"
py -m omdi_utils keyutil salt
```

### 5. OMDI UUCoder (`uu`)
```powershell
py -m omdi_utils uu encode --text "this is a test of many mangoes"
py -m omdi_utils uu decode --text "<UUENCODED_LINES>"
```

### 6. Sun `.au` 8-Bit µ-Law Audio (`ulaw`)
```powershell
py -m omdi_utils ulaw --freq 440 --duration 0.5 --waveform sine --output tone.au
py -m omdi_utils ulaw --decode tone.au
```

### 7. Multi-Format DateParser (`date`)
```powershell
py -m omdi_utils date "5-MAR-1968"
py -m omdi_utils date "2004-12-08 6:01:02 pm"
py -m omdi_utils date "6:01:02 pm" --mode time
```

### 8. State-Machine XMLReader & Path Resolver (`xml`)
```powershell
py -m omdi_utils xml --text '<abc><a>x</a><a>y</a><b c="z"/></abc>' --resolve "abc.a[1]"
py -m omdi_utils xml --text '<abc><b c="z"/></abc>' --resolve "abc.b#c"
```

### 9. 16-Byte GUID & DFA NumberScanner (`guid`, `scanner`)
```powershell
py -m omdi_utils guid --ip 192.168.0.14 --count 2
py -m omdi_utils guid --decode "<32_HEX_GUID>"
py -m omdi_utils scanner "123.456 789 -42 +3.5e-2 abc"
py -m omdi_utils scanner "42" --pad 8 --pad-char 0 --pad-dir left
```

### 10. SQLTest Schema Inspector, Safe Query & Portfolio Dumper (`sql`)
```powershell
py -m omdi_utils sql schema
py -m omdi_utils sql query --query "SELECT id, name, start_date, stop_date FROM project_conf ORDER BY start_date"
py -m omdi_utils sql dump --output portfolio.html
py -m omdi_utils sql dump --legacy --output projectdump.htm
```

## Python Library Import Example

```python
import sys
sys.path.insert(0, r"D:\legacy\projects\dev-utilities\python")

from omdi_utils import VestCalc, GenealogyTree, DESCipher, KeyUtil, UUCoder, SunAudioCodec, DateParser, XMLReader, XMLUtil, GUID, SQLInspector
```
