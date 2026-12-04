/**
 * BazEQ Engine — EverQuest Bazaar Price & Log Utility
 * Exact modernization of PGSCValue.java, BazarTableModel.java,
 * LogTableModel.java, EqConstants.java, and Bazeq.java (© 2003 B. Wieser).
 */

export const EQ_CONSTANTS = Object.freeze({
  BAZ_PREFIX: 'BZR',
  BAZ_SECTION: '[ItemToSell]',
  LOG_PREFIX: 'bzrlog',
  LOG_DATE_FORMAT: 'EEE MMM dd HH:mm:ss yyyy',
  LOG_BROWSE: 'browsing',
  LOG_PURCHASE: 'purchased',
  COPPER_PER_SILVER: 10,
  COPPER_PER_GOLD: 100,
  COPPER_PER_PLATINUM: 1000,
});

const MONTH_MAP = Object.freeze({
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
});

/**
 * Decompose copper integer into { sign, p, g, s, c }.
 */
export function decomposePGSC(copper) {
  const n = Math.trunc(Number(copper));
  if (!Number.isFinite(n)) throw new RangeError(`Invalid copper value: ${copper}`);
  const sign = n < 0 ? -1 : 1;
  let rem = Math.abs(n);
  const c = rem % 10;
  rem = Math.trunc(rem / 10);
  const s = rem % 10;
  rem = Math.trunc(rem / 10);
  const g = rem % 10;
  const p = Math.trunc(rem / 10);
  return { sign, p, g, s, c };
}

/**
 * Compose { p, g, s, c } into integer copper: 1p = 10g = 100s = 1000c.
 */
export function composePGSC({ p = 0, g = 0, s = 0, c = 0 } = {}) {
  const pp = Math.trunc(Number(p) || 0);
  const gp = Math.trunc(Number(g) || 0);
  const sp = Math.trunc(Number(s) || 0);
  const cp = Math.trunc(Number(c) || 0);
  return pp * 1000 + gp * 100 + sp * 10 + cp;
}

/**
 * Exact port of PGSCValue.IntegerToPGSCString(int i).
 * Omits zero denominations; returns "" for 0 unless { showZero: true } is passed.
 */
export function formatPGSC(copper, { showZero = false, spaced = false, showPlus = false } = {}) {
  const n = Math.trunc(Number(copper));
  if (!Number.isFinite(n)) throw new RangeError(`Invalid copper value: ${copper}`);
  if (n === 0) return showZero ? '0c' : '';

  const { sign, p, g, s, c } = decomposePGSC(n);
  const parts = [];
  if (p !== 0) parts.push(`${p}p`);
  if (g !== 0) parts.push(`${g}g`);
  if (s !== 0) parts.push(`${s}s`);
  if (c !== 0) parts.push(`${c}c`);

  const prefix = sign < 0 ? '-' : showPlus ? '+' : '';
  return prefix + parts.join(spaced ? ' ' : '');
}

/**
 * Exact port of PGSCValue.PGSCToInt(String s), supporting:
 * - "<x>p<x>g<x>s<x>c" with optional spaces (and case-insensitive unit letters)
 * - Raw copper integer string (e.g. "50000")
 * - Empty string "" -> 0 (exact legacy round-trip)
 * - Optional leading "-" for negative deltas
 */
export function parsePGSC(input) {
  if (input instanceof PGSCValue) return input.intValue();
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new RangeError(`Invalid PGSC number: ${input}`);
    return Math.trunc(input);
  }
  if (typeof input !== 'string') {
    throw new RangeError(`Unsupported PGSC input: ${input}`);
  }

  let s = input.trim();
  if (s.length === 0) return 0;

  let sign = 1;
  if (s.startsWith('-')) {
    sign = -1;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  const lower = s.toLowerCase();
  const parseStrictInt = (raw) => {
    const t = raw.trim();
    if (!/^\d+$/.test(t)) {
      throw new RangeError(`Malformed PGSC component: "${raw}" in "${input}"`);
    }
    return Number.parseInt(t, 10);
  };

  let pp = 0;
  let gp = 0;
  let sp = 0;
  let cp = 0;
  let rem = lower;

  const pIdx = rem.indexOf('p');
  if (pIdx !== -1) {
    pp = parseStrictInt(rem.slice(0, pIdx));
    rem = rem.slice(pIdx + 1).trim();
  }

  const gIdx = rem.indexOf('g');
  if (gIdx !== -1) {
    gp = parseStrictInt(rem.slice(0, gIdx));
    rem = rem.slice(gIdx + 1).trim();
  }

  const sIdx = rem.indexOf('s');
  if (sIdx !== -1) {
    sp = parseStrictInt(rem.slice(0, sIdx));
    rem = rem.slice(sIdx + 1).trim();
  }

  const cIdx = rem.indexOf('c');
  if (cIdx !== -1) {
    cp = parseStrictInt(rem.slice(0, cIdx));
    rem = rem.slice(cIdx + 1).trim();
  }

  if (rem.length !== 0) {
    if (pIdx === -1 && gIdx === -1 && sIdx === -1 && cIdx === -1) {
      return sign * parseStrictInt(rem);
    }
    throw new RangeError(`Unexpected trailing PGSC characters: "${rem}" in "${input}"`);
  }

  return sign * (pp * 1000 + gp * 100 + sp * 10 + cp);
}

/**
 * Value class mirroring PGSCValue.java with arithmetic helpers.
 */
export class PGSCValue {
  constructor(value = 0) {
    this.value = parsePGSC(value);
  }

  intValue() {
    return this.value;
  }

  toString() {
    return formatPGSC(this.value);
  }

  toDisplayString(opts = {}) {
    return formatPGSC(this.value, { showZero: true, ...opts });
  }

  decompose() {
    return decomposePGSC(this.value);
  }

  add(other) {
    return new PGSCValue(this.value + parsePGSC(other));
  }

  subtract(other) {
    return new PGSCValue(this.value - parsePGSC(other));
  }

  multiply(factor) {
    const f = Number(factor);
    if (!Number.isFinite(f)) throw new RangeError(`Invalid multiplier: ${factor}`);
    return new PGSCValue(Math.trunc(this.value * f));
  }

  divide(divisor) {
    const d = Number(divisor);
    if (!Number.isFinite(d) || d === 0) throw new RangeError(`Invalid divisor: ${divisor}`);
    return new PGSCValue(Math.trunc(this.value / d));
  }

  static IntegerToPGSCString(i) {
    return formatPGSC(i);
  }

  static PGSCToInt(s) {
    return parsePGSC(s);
  }
}

/**
 * Parse EverQuest Bazaar filename according to Bazeq.java & EqFilter.java:
 * - BZR_<player>_<server>.ini
 * - bzrlog_<server>_<player>.txt
 */
export function parseEqFilename(filename) {
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const bzrMatch = /^BZR_([^_]+)_([^.]+)\.ini$/i.exec(base);
  if (bzrMatch) {
    return {
      type: 'trader',
      filename: base,
      player: bzrMatch[1],
      server: bzrMatch[2],
    };
  }
  const logMatch = /^bzrlog_([^_]+)_([^.]+)\.txt$/i.exec(base);
  if (logMatch) {
    return {
      type: 'log',
      filename: base,
      server: logMatch[1],
      player: logMatch[2],
    };
  }
  return {
    type: 'unknown',
    filename: base,
    server: 'Unknown',
    player: base.replace(/\.[^.]+$/, '') || 'Trader',
  };
}

/**
 * Parse BZR_<player>_<server>.ini matching BazarTableModel.load().
 */
export function parseBazarIni(text, meta = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const items = [];
  const errors = [];
  let section = EQ_CONSTANTS.BAZ_SECTION;

  for (let lineNum = 0; lineNum < lines.length; lineNum++) {
    const raw = lines[lineNum].trim();
    if (!raw) continue;
    if (raw.startsWith('[')) {
      section = raw;
      continue;
    }
    const eqIdx = raw.indexOf('=');
    if (eqIdx <= 0) {
      errors.push({ line: lineNum + 1, raw, reason: 'Missing "=" delimiter' });
      continue;
    }
    const item = raw.slice(0, eqIdx).trim();
    const priceStr = raw.slice(eqIdx + 1).trim();
    try {
      const copper = parsePGSC(priceStr);
      items.push({ item, copper });
    } catch (err) {
      errors.push({ line: lineNum + 1, raw, reason: err.message });
    }
  }

  return {
    player: meta.player || 'Trader',
    server: meta.server || 'Veeshan',
    filename:
      meta.filename ||
      `${EQ_CONSTANTS.BAZ_PREFIX}_${meta.player || 'Trader'}_${meta.server || 'Veeshan'}.ini`,
    section,
    items,
    errors,
  };
}

/**
 * Serialize trader price list into exact BZR_<player>_<server>.ini format
 * matching BazarTableModel.store() (lines 182-209).
 */
export function serializeBazarIni(items, { lineEnding = '\n' } = {}) {
  const lines = [EQ_CONSTANTS.BAZ_SECTION];
  for (const row of items || []) {
    const name = String(row.item ?? '').trim();
    if (!name) continue;
    const copper = row.copper instanceof PGSCValue ? row.copper.intValue() : parsePGSC(row.copper ?? 0);
    lines.push(`${name}=${Math.max(0, Math.trunc(copper))}`);
  }
  return lines.join(lineEnding) + lineEnding;
}

/**
 * Parse EverQuest log timestamp: "EEE MMM dd HH:mm:ss yyyy"
 * e.g. "Sun Sep 14 15:24:09 2003"
 */
export function parseEqDate(dateStr) {
  const m = /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(
    String(dateStr || '').trim()
  );
  if (!m) return null;
  const month = MONTH_MAP[m[1]];
  if (month === undefined) return null;
  const day = Number.parseInt(m[2], 10);
  const hour = Number.parseInt(m[3], 10);
  const minute = Number.parseInt(m[4], 10);
  const second = Number.parseInt(m[5], 10);
  const year = Number.parseInt(m[6], 10);
  return new Date(Date.UTC(year, month, day, hour, minute, second));
}

const PURCHASE_REGEX =
  /^\[([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\]\s+(\S+)\s+purchased\s+(\d+)\s+(.+?)\s+for\s+\(\s*([^)]+?)\s*\)\.?\s*$/;

const BROWSE_REGEX =
  /^\[([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\]\s+(\S+)\s+is\s+browsing\s+your\s+wares\.?\s*$/i;

/**
 * Parse bzrlog_<server>_<player>.txt matching LogTableModel.load()
 * plus browse tracking anticipated by EqConstants.LOG_BROWSE.
 */
export function parseBazarLog(text, meta = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const sales = [];
  const browses = [];
  const errors = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;

    const pMatch = PURCHASE_REGEX.exec(raw);
    if (pMatch) {
      const [, dateStr, buyer, qtyStr, itemRaw, totalStr] = pMatch;
      const date = parseEqDate(dateStr);
      const qty = Number.parseInt(qtyStr, 10);
      if (!date || !Number.isFinite(qty) || qty <= 0) {
        errors.push({ line: i + 1, raw, reason: 'Invalid date or quantity' });
        continue;
      }
      try {
        const totalCopper = parsePGSC(totalStr);
        const unitCopper = Math.trunc(totalCopper / qty); // exact LogTableModel.java line 159
        sales.push({
          date,
          dateText: dateStr,
          dayKey: date.toISOString().slice(0, 10),
          buyer,
          item: itemRaw.trim(),
          qty,
          unitCopper,
          totalCopper,
        });
      } catch (err) {
        errors.push({ line: i + 1, raw, reason: err.message });
      }
      continue;
    }

    const bMatch = BROWSE_REGEX.exec(raw);
    if (bMatch) {
      const [, dateStr, browser] = bMatch;
      const date = parseEqDate(dateStr);
      if (date) {
        browses.push({
          date,
          dateText: dateStr,
          dayKey: date.toISOString().slice(0, 10),
          player: browser,
        });
      }
      continue;
    }

    if (raw.includes(EQ_CONSTANTS.LOG_PURCHASE)) {
      errors.push({ line: i + 1, raw, reason: 'Could not parse purchase line' });
    }
  }

  return {
    server: meta.server || 'Veeshan',
    player: meta.player || 'Trader',
    filename:
      meta.filename ||
      `${EQ_CONSTANTS.LOG_PREFIX}_${meta.server || 'Veeshan'}_${meta.player || 'Trader'}.txt`,
    sales,
    browses,
    errors,
  };
}

/**
 * Compute revenue, item breakdown, buyer leaderboard, timeline, and browse conversion metrics.
 */
export function analyzeSalesLog(parsedLog) {
  const sales = parsedLog?.sales || [];
  const browses = parsedLog?.browses || [];

  let totalRevenueCopper = 0;
  let totalUnitsSold = 0;
  const itemMap = new Map();
  const buyerMap = new Map();
  const dayMap = new Map();

  for (const s of sales) {
    totalRevenueCopper += s.totalCopper;
    totalUnitsSold += s.qty;

    const itemStat = itemMap.get(s.item) || {
      item: s.item,
      units: 0,
      transactions: 0,
      revenueCopper: 0,
      minUnitCopper: s.unitCopper,
      maxUnitCopper: s.unitCopper,
    };
    itemStat.units += s.qty;
    itemStat.transactions += 1;
    itemStat.revenueCopper += s.totalCopper;
    itemStat.minUnitCopper = Math.min(itemStat.minUnitCopper, s.unitCopper);
    itemStat.maxUnitCopper = Math.max(itemStat.maxUnitCopper, s.unitCopper);
    itemMap.set(s.item, itemStat);

    const buyerStat = buyerMap.get(s.buyer) || {
      buyer: s.buyer,
      transactions: 0,
      units: 0,
      spentCopper: 0,
    };
    buyerStat.transactions += 1;
    buyerStat.units += s.qty;
    buyerStat.spentCopper += s.totalCopper;
    buyerMap.set(s.buyer, buyerStat);

    const dayStat = dayMap.get(s.dayKey) || {
      day: s.dayKey,
      transactions: 0,
      units: 0,
      revenueCopper: 0,
    };
    dayStat.transactions += 1;
    dayStat.units += s.qty;
    dayStat.revenueCopper += s.totalCopper;
    dayMap.set(s.dayKey, dayStat);
  }

  const topItems = [...itemMap.values()]
    .map((it) => ({
      ...it,
      avgUnitCopper: it.units > 0 ? Math.trunc(it.revenueCopper / it.units) : 0,
    }))
    .sort((a, b) => b.revenueCopper - a.revenueCopper || b.units - a.units);

  const topBuyers = [...buyerMap.values()].sort(
    (a, b) => b.spentCopper - a.spentCopper || b.transactions - a.transactions
  );

  const timeline = [...dayMap.values()].sort((a, b) => a.day.localeCompare(b.day));

  const uniqueBrowsers = new Set(browses.map((b) => b.player));
  const uniqueBuyers = new Set(sales.map((s) => s.buyer));
  const conversionPct =
    uniqueBrowsers.size > 0
      ? Number(((uniqueBuyers.size / uniqueBrowsers.size) * 100).toFixed(1))
      : null;

  return {
    transactionCount: sales.length,
    totalUnitsSold,
    totalRevenueCopper,
    avgSaleCopper: sales.length > 0 ? Math.trunc(totalRevenueCopper / sales.length) : 0,
    uniqueBuyers: uniqueBuyers.size,
    browseCount: browses.length,
    uniqueBrowsers: uniqueBrowsers.size,
    conversionPct,
    topItems,
    topBuyers,
    timeline,
  };
}

/**
 * Multi-trader price merge mirroring Bazeq.java mergeAll() (lines 491-535).
 * Default strategy 'highest' matches exact legacy behavior: omit <= 0 values,
 * retain highest non-zero copper price for each item across all traders.
 */
export function mergeTraderLists(traders, { strategy = 'highest' } = {}) {
  const bucket = new Map();

  for (const trader of traders || []) {
    const label = `${trader.player}@${trader.server}`;
    for (const row of trader.items || []) {
      const name = String(row.item || '').trim();
      const copper = Math.trunc(Number(row.copper) || 0);
      if (!name || copper <= 0) continue; // Legacy Bazeq line 517: dont put zero values
      const list = bucket.get(name) || [];
      list.push({ copper, traderId: trader.id, label });
      bucket.set(name, list);
    }
  }

  const merged = [];
  for (const [item, entries] of bucket.entries()) {
    let chosen;
    if (strategy === 'lowest') {
      chosen = Math.min(...entries.map((e) => e.copper));
    } else if (strategy === 'average') {
      chosen = Math.trunc(entries.reduce((s, e) => s + e.copper, 0) / entries.length);
    } else {
      chosen = Math.max(...entries.map((e) => e.copper));
    }
    merged.push({
      item,
      copper: chosen,
      sourceCount: entries.length,
    });
  }

  merged.sort((a, b) => a.item.localeCompare(b.item));
  return merged;
}

/**
 * Cross-trader arbitrage & price diff calculator.
 * Finds items priced by 2+ traders and reports min, max, spread, and spread %.
 */
export function computeArbitrageDiff(traders) {
  const byItem = new Map();

  for (const trader of traders || []) {
    const label = `${trader.player} (${trader.server})`;
    for (const row of trader.items || []) {
      const name = String(row.item || '').trim();
      const copper = Math.trunc(Number(row.copper) || 0);
      if (!name || copper <= 0) continue;
      const list = byItem.get(name) || [];
      list.push({ traderId: trader.id, label, copper });
      byItem.set(name, list);
    }
  }

  const diffs = [];
  for (const [item, quotes] of byItem.entries()) {
    if (quotes.length < 2) continue;
    const sorted = [...quotes].sort((a, b) => a.copper - b.copper);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    const spreadCopper = high.copper - low.copper;
    const spreadPct = low.copper > 0 ? Number(((spreadCopper / low.copper) * 100).toFixed(1)) : 0;
    diffs.push({
      item,
      low,
      high,
      spreadCopper,
      spreadPct,
      quoteCount: quotes.length,
      quotes: sorted,
    });
  }

  diffs.sort((a, b) => b.spreadCopper - a.spreadCopper || a.item.localeCompare(b.item));
  return diffs;
}

/**
 * Preloaded authentic EverQuest sample traders & bazaar logs.
 */
export function createSampleWorkspace() {
  const kaelenIni = `[ItemToSell]
Fungus Covered Scale Tunic=42500000
Cloak of Flames=34000000
Spell: Chilling Embrace=250000
Spell: Clarity II=850000
Wok=50000
Black Sapphire Electrum Earring=420000
Crystalline Silk Thread=15000
Bone Chips=2500
Mana Battery - Class Four=1200000
Journeyman's Walking Stick=3750000
Velium Fire Wedding Ring=680000
`;

  const thornIni = `[ItemToSell]
Fungus Covered Scale Tunic=46000000
Cloak of Flames=31500000
Spell: Chilling Embrace=275000
Spell: Clarity II=780000
Wok=45000
Black Sapphire Electrum Earring=420000
Crystalline Silk Thread=22000
Flowing Black Silk Sash=4800000
Robe of the Oracle=1950000
Velium Fire Wedding Ring=720000
`;

  const kaelenLog = `[Sun Sep 14 14:58:12 2003] Slithe is browsing your wares.
[Sun Sep 14 15:24:09 2003] Slithe purchased 1 Spell: Chilling Embrace for ( 250p).
[Sun Sep 14 15:41:33 2003] Elowen is browsing your wares.
[Sun Sep 14 15:42:10 2003] Elowen purchased 4 Crystalline Silk Thread for ( 60p).
[Sun Sep 14 16:09:44 2003] Grimgor is browsing your wares.
[Sun Sep 14 17:15:02 2003] Krixis is browsing your wares.
[Sun Sep 14 17:16:19 2003] Krixis purchased 2 Black Sapphire Electrum Earring for ( 840p).
[Mon Sep 15 09:12:55 2003] Lyria is browsing your wares.
[Mon Sep 15 09:14:04 2003] Lyria purchased 1 Spell: Clarity II for ( 850p).
[Mon Sep 15 11:30:22 2003] Borin is browsing your wares.
[Mon Sep 15 11:31:08 2003] Borin purchased 20 Bone Chips for ( 50p).
[Mon Sep 15 18:45:19 2003] Vaelor is browsing your wares.
[Mon Sep 15 18:47:01 2003] Vaelor purchased 1 Journeyman's Walking Stick for ( 3750p).
[Tue Sep 16 12:04:41 2003] Elowen is browsing your wares.
[Tue Sep 16 12:05:17 2003] Elowen purchased 2 Velium Fire Wedding Ring for ( 1360p).
[Tue Sep 16 14:22:08 2003] Thrax is browsing your wares.
[Tue Sep 16 19:10:50 2003] Slithe is browsing your wares.
[Tue Sep 16 19:11:32 2003] Slithe purchased 1 Mana Battery - Class Four for ( 1200p).
[Wed Sep 17 10:18:11 2003] Morwen is browsing your wares.
[Wed Sep 17 10:19:45 2003] Morwen purchased 1 Wok for ( 50p).
[Wed Sep 17 20:03:29 2003] Vaelor is browsing your wares.
[Wed Sep 17 20:05:12 2003] Vaelor purchased 1 Cloak of Flames for ( 34000p).
[Thu Sep 18 16:40:00 2003] Aldric is browsing your wares.
[Thu Sep 18 16:41:28 2003] Aldric purchased 1 Fungus Covered Scale Tunic for ( 42500p).
`;

  const thornLog = `[Sun Sep 14 13:10:05 2003] Nyxara is browsing your wares.
[Sun Sep 14 13:11:44 2003] Nyxara purchased 1 Flowing Black Silk Sash for ( 4800p).
[Mon Sep 15 16:02:18 2003] Darian is browsing your wares.
[Mon Sep 15 16:03:50 2003] Darian purchased 1 Robe of the Oracle for ( 1950p).
[Tue Sep 16 18:22:11 2003] Nyxara is browsing your wares.
[Tue Sep 16 18:23:05 2003] Nyxara purchased 1 Spell: Clarity II for ( 780p).
[Wed Sep 17 14:40:12 2003] Fenrik is browsing your wares.
[Wed Sep 17 14:41:55 2003] Fenrik purchased 5 Crystalline Silk Thread for ( 110p).
[Thu Sep 18 11:08:20 2003] Solara is browsing your wares.
[Thu Sep 18 11:09:42 2003] Solara purchased 1 Cloak of Flames for ( 31500p).
`;

  const kaelenMeta = parseEqFilename('BZR_Kaelen_Veeshan.ini');
  const thornMeta = parseEqFilename('BZR_Thorn_Tunare.ini');

  const kaelenTrader = {
    id: 'Veeshan:Kaelen',
    ...parseBazarIni(kaelenIni, kaelenMeta),
    dirty: false,
  };
  const thornTrader = {
    id: 'Tunare:Thorn',
    ...parseBazarIni(thornIni, thornMeta),
    dirty: false,
  };

  const kaelenParsedLog = {
    id: 'Veeshan:Kaelen',
    ...parseBazarLog(kaelenLog, parseEqFilename('bzrlog_Veeshan_Kaelen.txt')),
  };
  const thornParsedLog = {
    id: 'Tunare:Thorn',
    ...parseBazarLog(thornLog, parseEqFilename('bzrlog_Tunare_Thorn.txt')),
  };

  return {
    traders: [kaelenTrader, thornTrader],
    logs: [kaelenParsedLog, thornParsedLog],
  };
}
