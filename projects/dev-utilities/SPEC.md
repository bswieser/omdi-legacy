# Technical Specification — OMDI Developer Utilities & Codec Suite

## 1. Overview

`dev-utilities` modernizes five foundational legacy codebases authored by Bernie Wieser (Octavian Micro Development Inc. & Solium, 1997–2015) into dual-runtime, zero-dependency **Python 3 (`omdi_utils`)** and **JavaScript ES Module (`utils_engine.js`)** implementations plus an interactive browser **Developer Utilities & Codec Workbench**.

All five subsystems preserve exact legacy algorithms, bit-level wire formats, lookup tables, and regression test vectors.

---

## 2. Subsystem 1 — Solium Stock-Option Vesting Calculator (`vestcalc`)

**Legacy Sources:** `Work/Solium/src/{VestCalc,Adjust,DatedItem,Vest,Perf,Sale}.java`, `test/TestIt.java`, `test/input{1,1b,2,2b,3,3b}.test`.

### Input Grammar
```text
<N>
VEST,<uid>,<YYYYMMDD>,<shares:int>,<strike_price:decimal>
PERF,<uid>,<YYYYMMDD>,<multiplier:decimal>
SALE,<uid>,<YYYYMMDD>,<shares:int>,<sale_price:decimal>
...
<as_of_date:YYYYMMDD>,<market_price:decimal>
```

### Evaluation Semantics
1. Group events by `uid`, preserving input order; emit output sorted lexicographically by `uid`.
2. Initialize `tvest = 0.00`, `tsale = 0.00` (arbitrary precision `Decimal`, output formatted `#0.00` with `ROUND_HALF_UP`).
3. Process each event with `item.date <= as_of_date`:
   - **`VEST`**: `gain = max(0, market_price - strike_price)`; `tvest += gain * shares`.
   - **`PERF`**: `tvest *= multiplier` (scales accumulated vested value at the bonus settlement point).
   - **`SALE`**: Prior-period LIFO adjustment (`Adjust`): walk backward from `cursor - 1`:
     - Any non-`VEST` encountered raises `"unsure of settlement rules"`.
     - For each `VEST` grant `v`, compute `gain = max(0, sale_price - v.strike_price)` and `backout = max(0, market_price - v.strike_price)`.
     - Consume `min(v.shares, remaining)` shares, accumulating `sale_gain += gain * qty` and `adjustment += backout * qty`.
     - If `remaining > 0` after exhausting prior vests, raise `"can't sell more than you own"`.
     - Update `tvest -= adjustment`, `tsale += sale_gain`.

### Reference Test Vectors (`data/solium_fixtures/`)
| Fixture | As-Of Date | Market Price | Expected CSV Output |
| :--- | :--- | :--- | :--- |
| `input1.test` | `20140101` | `1.00` | `001B,1300.00,0.00` / `002B,1325.00,0.00` / `003B,500.00,0.00` |
| `input1b.test` | `20120615` | `1.00` | `001B,550.00,0.00` / `002B,825.00,0.00` / `003B,0.00,0.00` |
| `input2.test` | `20140101` | `1.00` | `001B,825.00,0.00` / `002B,825.00,0.00` / `003B,550.00,0.00` |
| `input2b.test` | `20130101` | `1.00` | `001B,550.00,0.00` / `002B,550.00,0.00` / `003B,550.00,0.00` |
| `input3.test` | `20140101` | `1.00` | `001B,412.50,275.00` / `002B,825.00,0.00` |
| `input3b.test` | `20130101` | `1.00` | `001B,275.00,275.00` / `002B,550.00,0.00` |

Boundary unit tests from `TestIt.java`:
- `TestAdjustAtBound`: 500@0.25 + 500@0.50, SALE 500@0.75, market=1.00 → `backout=250.00`, `saleGain=125.00`.
- `TestAdjustOverBound`: 500@0.25 + 500@0.50, SALE 750@0.75, market=1.00 → `backout=437.50`, `saleGain=250.00`.

---

## 3. Subsystem 2 — Balanced n-ary Partner Genealogy Tree (`genealogy`)

**Legacy Sources:** `omdi/genedit/{TreeNode,TreeIterator,GeneologyFactory,Report,AggregateSalesReport,ReferralsReport}.java`, `example.htm`, `dbmod.sql`.

- **Branch Limits:** Standard partners accept up to **3** direct children; Diamond partners (`is_diamond=True`) accept up to **6** direct children.
- **Balanced Auto-Placement (`add_child_auto` / `calculate_free`):**
  1. If the target anchor node has an open slot (`len(children) < branch_limit`), attach directly.
  2. Otherwise, BFS-search the subtree minimizing `(depth, len(node.children))` to select the shallowest node with capacity and fewest existing children, keeping all levels evenly populated.
- **Swap & Locking:** `swap(id_a, id_b)` exchanges partner identities/records in place while enforcing:
  - Neither node is locked (`locked=True` / legacy `isFixed`).
  - Both resulting slots satisfy `len(children) <= new_branch_limit`.
- **Reports:**
  - `aggregate_sales_report(partner_id, from_period, to_period)`: sums personal + downline sales by month and overall.
  - `referrals_report(sponsor_id)`: lists all placed and unplaced partners sponsored by `sponsor_id` with `bonus_paid` status.

---

## 4. Subsystem 3 — Cryptography & Legacy Codecs (`codecs`)

### 4.1 64-Bit DES Block Cipher (`DESCipher`)
**Legacy Source:** `omdi/OMDISecurity/DES.java`.
- Standard 16-round Feistel network over 64-bit blocks with 56-bit effective key (`InitialTr`, `FinalTr`, `etr` E-expansion, `ptr` P-box, 8 S-boxes `S1..S8`, `KeyTr1` PC-1, `KeyTr2` PC-2, and 16 left-shift rotation counts `rots`).
- Supports raw 8-byte block operations plus **ECB** and **CBC** modes with **PKCS#7** padding.
- Verified against NIST/FIPS 81 test vectors (e.g., key `133457799BBCDFF1`, plaintext `0123456789ABCDEF` → ciphertext `85E813540F0AB405`).
- *Security Note:* DES is provided strictly for educational and legacy interoperability purposes.

### 4.2 Salted Key Codec (`KeyUtil`)
**Legacy Source:** `omdi/OMDISecurity/KeyUtil.java`.
- 64-character alphabet: `abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./` (indices `0..63`).
- `make_key(salt[2], text[8]) -> key[8]`: packs 10 × 6-bit indices (60 bits) + 4-bit additive checksum `(sum(indices) & 0xF)` into 64 bits (8 bytes).
- `break_key(key[8]) -> (salt[2], text[8])`: unpacks and validates the 4-bit checksum.
- `key_to_alpha(key[8]) -> str[11]` / `alpha_to_key(str[11]) -> key[8]`: converts the 8-byte key to/from an 11-character printable string.

### 4.3 OMDI UUCoder (`UUCoder`)
**Legacy Source:** `omdi/OMDINet/uucode.java`.
- Frames binary input into 45-byte lines prefixed with encoded length and terminated by `` "`\n" ``.
- Uses OMDI's exact 64-character table (`0x60..0x7A`, `0x3B..0x3F`, `0x40..0x5F`) avoiding spaces (`0x20`).
- Decoder computes `((ord(c) | 0x80) - 0x20) & 0x3F`, making it compatible with both OMDI `UUCoder` and classic POSIX uuencode lines; modern unsigned byte masking ensures lossless 0x00–0xFF binary round-trips.

### 4.4 Sun `.au` 8-bit µ-law Audio Codec (`SunAudioCodec`)
**Legacy Sources:** `octavian/jsnake/snd2sun Folder/sound2sun.c`, `sunaudio.h`.
- Exact 256-entry `UTAB_LINEAR8_TO_MULAW` lookup table mapping 8-bit unsigned linear PCM (`0x80` silence → `0xFF`) to Sun 8-bit µ-law.
- Exact 28-byte big-endian `SNDSoundStruct` header (`magic=".snd"`, `dataLocation=28`, `dataSize`, `dataFormat=1`, `samplingRate=8000`, `channelCount=1`, `info=b"\xa9BW\x00"`).
- Supports nearest-neighbor sample-rate conversion (e.g., 22050 Hz Mac `snd` → 8000 Hz Sun `.au`), G.711 µ-law decoding to PCM8/float32, and built-in waveform synthesis (`sine`, `square`, `triangle`, `sawtooth`, `chirp`).

---

## 5. Subsystem 4 — Core Utilities & Parsers (`parsers`)

- **`DateParser`** (`Work/XYPlot/src/com/octavian/util/DateParser.java`): Multi-format tokenizer (`MM/DD/YYYY`, `YYYY/MM/DD`, `DD-MMM-YYYY`, 24-hour and 12-hour `am`/`pm` times) returning `YYYYMMDDHHMMSS` integers + ISO-8601 formatting. Verified against all 12 assertions in `DateParserTest.java`.
- **`XMLReader` / `XMLWriter` / `XMLUtil`** (`com/octavian/xml/*`): 9-state hand-rolled character state machine supporting nested tags, quoted & unquoted attributes, self-closing tags, comments `<!-- ... -->`, and dot/index/hash path resolution (`abc.a[1]`, `abc.b#c`). Verified against `XMLTest.java`.
- **`GUID` & `Memory`** (`omdi2/Java/OmdiUtil/{GUID,Memory}.java`): 16-byte network-byte-order identifier (`IPv4[4] || epoch_ms[8] || counter[4]`) serialized to 32-char uppercase hex with full round-trip decoding.
- **`NumberScanner`** (`NumberScanner.java`): 8×5 state-transition DFA classifying `INT`, `DOUBLE`, and `NOT_A_NUMBER` (with legacy whitespace-loop and token-substring bugs fixed).
- **`StringUtil`** (`StringUtil.java`): `PAD_LEFT (-1)`, `PAD_CENTER (0)`, `PAD_RIGHT (1)`.

---

## 6. Subsystem 5 — SQLTest Schema Inspector & Portfolio Dumper (`sql_inspector`)

**Legacy Sources:** `omdi/SQLTest/{SQLTest,SQLQuery,ProjectEditor,ProjectDump}.java`, `projectdump.htm`.

- Zero-dependency SQLite schema mirroring the authentic 9-table consulting portfolio (`client_conf`, `scope_conf`, `project_conf`, `technology_conf`, `technology_xref`, `resource_conf`, `resource_xref`, `responsibility_conf`, `responsibility_xref`), pre-seeded with all 23 authentic Octavian Micro Development Inc. projects from `projectdump.htm` (1991–1999).
- Read-only query guard blocks DDL/DML statements (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, etc.) and multi-statement injection.
- Exports both modern responsive HTML portfolios (`dump_portfolio_html`) and exact legacy `<B>Project: </B>...` markup (`dump_portfolio_legacy_html`).
