# BazEQ — EverQuest Bazaar Price & Log Utility Specification

> Modernization of **Bazeq** (`D:\legacy\turf\omdi\Bazeq\`, © 2003 B. Wieser / Octavian Micro Development Inc.), a Java Swing desktop utility for managing EverQuest Bazaar trader price lists (`BZR_*.ini`) and analyzing Bazaar transaction logs (`bzrlog_*.txt`).

---

## 1. Legacy Source Audit

| Legacy File | Purpose | Modernized Equivalent |
|---|---|---|
| `PGSCValue.java` | Base-10 Platinum/Gold/Silver/Copper currency value object (`1p = 10g = 100s = 1000c`), parsing `<x>p<x>g<x>s<x>c` or raw copper integer, formatting omitting zero denominations | `PGSCValue`, `parsePGSC()`, `formatPGSC()`, `decomposePGSC()`, arithmetic helpers in `web/engine.js` |
| `EqConstants.java` | Filename prefixes (`BZR`, `bzrlog`), section header `[ItemToSell]`, log date format `EEE MMM dd HH:mm:ss yyyy`, keywords `browsing` & `purchased` | `EQ_CONSTANTS` & filename parser `parseEqFilename()` in `web/engine.js` |
| `EqFilter.java` | Accepts EverQuest directory files starting with `BZR` or `bzrlog` | File drop / picker classifier in `web/engine.js` & `web/app.js` |
| `EqServer.java` / `EqPlayer.java` | Two-level hierarchy: Server → Player → `{ BazarTableModel, LogTableModel }` | Trader & Log Workspace store organized by `(server, player)` |
| `BazarTableModel.java` | Loads/stores `BZR_<player>_<server>.ini` with `[ItemToSell]` section and `ItemName=copperInt` rows; tracks dirty state; add/edit/remove rows | `parseBazarIni()`, `serializeBazarIni()`, interactive Trader Price Table |
| `LogTableModel.java` | Parses `bzrlog_<server>_<player>.txt` purchase lines into 6 read-only columns (`Date`, `Player`, `Item`, `Price`, `Qty`, `Total`), computing unit price via `total / qty` | `parseBazarLog()`, `analyzeSalesLog()` with purchase + browse parsing, revenue/item/buyer analytics, SVG timeline |
| `Bazeq.java` | Swing frame with tabbed Server → Player → Trader/Log views, copy/paste rows from Log or Trader into Trader, and `mergeAll()` unifying all traders to the highest non-zero price per item | Full web workspace with Copy/Merge across traders, Arbitrage Diff viewer, and `.ini` export |

---

## 2. Exact File Formats & Parsing Rules

### 2.1 EverQuest PGSC Currency (`PGSCValue.java`)

EverQuest stores prices in **copper** as a base-10 integer:

$$1\text{p} = 10\text{g} = 100\text{s} = 1000\text{c}$$

$$\text{copper} = 1000p + 100g + 10s + c$$

#### Formatting (`IntegerToPGSCString`)
- Given copper integer $i \ge 0$:
  - $c = i \bmod 10$
  - $s = \lfloor i / 10 \rfloor \bmod 10$
  - $g = \lfloor i / 100 \rfloor \bmod 10$
  - $p = \lfloor i / 1000 \rfloor$
- Zero components are omitted (`250000` → `"250p"`, `1234` → `"1p2g3s4c"`, `50050` → `"50p5s"`).
- **Zero edge case**: Legacy `IntegerToPGSCString(0)` returns `""` (empty string). Our `formatPGSC(0)` preserves `""` by default for exact legacy compatibility and supports `{ showZero: true }` → `"0c"` for display labels, plus signed formatting for arbitrage diffs (e.g. `"-15p"` or `"+25p5g"`).

#### Parsing (`PGSCToInt`)
- Accepts strings containing optional ordered tokens `<n>p`, `<n>g`, `<n>s`, `<n>c` (case-insensitive in modern mode, optional whitespace between tokens, e.g. `"250p"`, `" 12p 5g "`, `"1p2g3s4c"`).
- If none of `p`/`g`/`s`/`c` appear and the trimmed string is non-empty, parses as a raw integer copper value (e.g. `"50000"` → `50000` = `50p`).
- Empty string `""` parses to `0` (exact round-trip with `IntegerToPGSCString(0)`).
- Trailing unexpected characters or malformed numbers throw a `RangeError` (mirroring Java `NumberFormatException`).

---

### 2.2 Trader Price List (`BZR_<player>_<server>.ini`)

- **Filename**: `BZR_<player>_<server>.ini` *(player first, server second — matching `Bazeq.java` lines 45–47 and `BazarTableModel.java` lines 150–152)*.
- **Format**:
  ```ini
  [ItemToSell]
  Wok=50000
  Spell: Chilling Embrace=250000
  Fungus Covered Scale Tunic=45000000
  ```
- **Load rules**:
  - Lines starting with `[` (section headers) and blank lines are ignored.
  - Each `key=value` splits on the **first** `=` (`indexOf('=')`).
  - Values are parsed as integer copper (and also accept PGSC notation if hand-edited).
- **Store rules**:
  - Writes `[ItemToSell]` on line 1, followed by `<item>=<copperInt>` for every non-empty item name.

---

### 2.3 Bazaar Transaction Log (`bzrlog_<server>_<player>.txt`)

- **Filename**: `bzrlog_<server>_<player>.txt` *(server first, player second — opposite order from `BZR_`, matching `Bazeq.java` lines 48–50 and `LogTableModel.java` lines 94–96)*.
- **Timestamp format**: `[EEE MMM dd HH:mm:ss yyyy]` (e.g. `[Sun Sep 14 15:24:09 2003]`).
- **Purchase line pattern**:
  ```
  [Sun Sep 14 15:24:09 2003] Slithe purchased 1 Spell: Chilling Embrace for ( 250p).
  ```
  Regex:
  ```
  /^\[([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\]\s+(\S+)\s+purchased\s+(\d+)\s+(.+?)\s+for\s+\(\s*([^)]+?)\s*\)\.?\s*$/
  ```
  - Computes `unitCopper = Math.trunc(totalCopper / qty)` identically to `LogTableModel.java` line 159.
- **Browse line pattern** *(anticipated in `EqConstants.java` line 22 & `LogTableModel.java` line 106)*:
  ```
  [Sun Sep 14 15:20:01 2003] Slithe is browsing your wares.
  ```
  Captured separately to compute browser traffic and shopper-to-buyer conversion metrics.

---

### 2.4 Multi-Trader Merge & Arbitrage Diff (`Bazeq.java` `mergeAll()`)

- Legacy `mergeAll()` (lines 491–535) iterates every server and player's `BazarTableModel`, collects all items with `copper > 0`, and resolves duplicates by keeping the **highest** price (`rowPrice > existingPrice`), then writes the unified list back to every trader.
- Modernized `mergeTraderLists(traders, { strategy })` supports:
  - `'highest'` *(exact legacy `mergeAll()` behavior)*
  - `'lowest'` *(undercutting / competitive pricing)*
  - `'average'` *(market midpoint)*
- `computeArbitrageDiff(traders)` identifies items listed across ≥2 traders and computes `minPrice`, `maxPrice`, `spread`, `spreadPct`, cheapest trader, and most expensive trader.

---

## 3. Architecture & File Layout

```
D:\legacy\projects\bazeq\
├── SPEC.md                 # This specification
├── README.md               # Quickstart & usage guide
├── web/
│   ├── index.html          # Classic fantasy-parchment/gold-accent dark Bazaar suite
│   ├── styles.css          # Dark Norrath obsidian + antique gold & parchment palette
│   ├── engine.js           # Pure ES module: PGSCValue, BZR INI, bzrlog parser, analytics & merge
│   └── app.js              # Interactive Trader Table, Log Analytics, Drag-and-Drop & PGSC Converter
└── tests/
    └── bazeq.test.mjs      # Node built-in test suite (`node --test`)
```
