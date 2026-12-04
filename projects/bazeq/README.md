# BazEQ — EverQuest Bazaar Price & Log Utility

A modernized web edition of **Bazeq** (© 2003 B. Wieser / Octavian Micro Development Inc.), porting the original Java Swing EverQuest Bazaar trader manager into a self-contained browser utility with zero dependencies.

## Features

1. **Interactive Trader Price Table (`BZR_<player>_<server>.ini`)**
   - Preloaded realistic EverQuest traders (`BZR_Kaelen_Veeshan.ini` and `BZR_Thorn_Tunare.ini`) plus **drag-and-drop** loading for your own real `BZR_*.ini` and `bzrlog_*.txt` files.
   - Inline editing for item names and PGSC prices (`250p`, `12p5g`, or raw copper `50000`), add/delete rows, copy selected items to clipboard/another trader, and **export exact `[ItemToSell]` `.ini` files**.

2. **Multi-Trader Merge & Arbitrage Diff**
   - Faithful port of legacy `Bazeq.mergeAll()` (unify to highest non-zero price), plus `lowest` and `average` pricing strategies.
   - Side-by-side cross-trader **Arbitrage & Price Spread** table highlighting price discrepancies across servers/characters.

3. **Sales Log Analytics (`bzrlog_<server>_<player>.txt`)**
   - Parses authentic EverQuest Bazaar logs (`[EEE MMM dd HH:mm:ss yyyy] <buyer> purchased <qty> <item> for (<total>).`) as well as browse events (`is browsing your wares.`).
   - Revenue KPIs, **Top Items by Revenue**, **Top Buyers**, **SVG Daily Sales Timeline**, and one-click **"Copy Price to Trader"** (matching legacy `LogPanel.doCopy()`).

4. **Standalone PGSC Currency Converter**
   - Instant bi-directional conversion between Platinum / Gold / Silver / Copper (`1p = 10g = 100s = 1000c`), canonical PGSC shorthand (`125p4g2s5c`), raw `.ini` copper integers, and quick arithmetic (`+`, `−`, `×`, `÷`).

## Running Locally

Serve `D:\legacy` with any static HTTP server (required for ES modules):

```bash
npx serve D:\legacy
# Open http://localhost:3000/projects/bazeq/web/index.html
```

## Running Tests

Verified on Node.js v22.16:

```bash
node --test D:\legacy\projects\bazeq\tests\bazeq.test.mjs
node --check D:\legacy\projects\bazeq\web\engine.js
node --check D:\legacy\projects\bazeq\web\app.js
```

## Legacy Provenance

- `D:\legacy\turf\omdi\Bazeq\Bazeq.java`
- `D:\legacy\turf\omdi\Bazeq\PGSCValue.java`
- `D:\legacy\turf\omdi\Bazeq\BazarTableModel.java`
- `D:\legacy\turf\omdi\Bazeq\LogTableModel.java`
- `D:\legacy\turf\omdi\Bazeq\EqConstants.java`
