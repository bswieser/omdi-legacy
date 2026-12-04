import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EQ_CONSTANTS,
  PGSCValue,
  decomposePGSC,
  composePGSC,
  formatPGSC,
  parsePGSC,
  parseEqFilename,
  parseBazarIni,
  serializeBazarIni,
  parseEqDate,
  parseBazarLog,
  analyzeSalesLog,
  mergeTraderLists,
  computeArbitrageDiff,
  createSampleWorkspace,
} from '../web/engine.js';

test('PGSCValue round-trips, base-10 conversion, and legacy edge cases', () => {
  assert.equal(parsePGSC('1p'), 1000);
  assert.equal(parsePGSC('1g'), 100);
  assert.equal(parsePGSC('1s'), 10);
  assert.equal(parsePGSC('1c'), 1);

  assert.equal(parsePGSC('250p'), 250000);
  assert.equal(parsePGSC(' 12p 5g 3s 4c '), 12534);
  assert.equal(parsePGSC('50000'), 50000);
  assert.equal(parsePGSC(''), 0);

  // Exact PGSCValue.IntegerToPGSCString behavior
  assert.equal(PGSCValue.IntegerToPGSCString(0), '');
  assert.equal(formatPGSC(0, { showZero: true }), '0c');
  assert.equal(PGSCValue.IntegerToPGSCString(50000), '50p');
  assert.equal(PGSCValue.IntegerToPGSCString(12534), '12p5g3s4c');
  assert.equal(PGSCValue.IntegerToPGSCString(50050), '50p5s');

  // Round-trip across varied values
  for (const val of [0, 1, 9, 10, 99, 100, 999, 1000, 1234, 50000, 42500000]) {
    const str = PGSCValue.IntegerToPGSCString(val);
    assert.equal(PGSCValue.PGSCToInt(str), val, `Round-trip failed for ${val} ("${str}")`);
  }

  // Invalid trailing characters throw (matching Java NumberFormatException)
  assert.throws(() => parsePGSC('25pXYZ'), RangeError);
  assert.throws(() => parsePGSC('abc'), RangeError);

  // Arithmetic & decompose/compose
  const v1 = new PGSCValue('10p5g');
  const v2 = new PGSCValue('2p5g');
  assert.equal(v1.add(v2).toString(), '13p');
  assert.equal(v1.subtract(v2).toString(), '8p');
  assert.equal(v1.multiply(2).toString(), '21p');
  assert.equal(v1.divide(2).toString(), '5p2g5s');
  assert.deepEqual(decomposePGSC(12345), { sign: 1, p: 12, g: 3, s: 4, c: 5 });
  assert.equal(composePGSC({ p: 12, g: 3, s: 4, c: 5 }), 12345);
});

test('EverQuest filename parser distinguishes BZR_<player>_<server>.ini and bzrlog_<server>_<player>.txt', () => {
  const bzr = parseEqFilename('BZR_Kaelen_Veeshan.ini');
  assert.equal(bzr.type, 'trader');
  assert.equal(bzr.player, 'Kaelen');
  assert.equal(bzr.server, 'Veeshan');

  const log = parseEqFilename('bzrlog_Veeshan_Kaelen.txt');
  assert.equal(log.type, 'log');
  assert.equal(log.server, 'Veeshan');
  assert.equal(log.player, 'Kaelen');
});

test('BZR_*.ini parse and serialize round-trip matches BazarTableModel.java', () => {
  const ini = `[ItemToSell]
Wok=50000
Spell: Chilling Embrace=250000
Fungus Covered Scale Tunic=42500000
`;
  const parsed = parseBazarIni(ini, parseEqFilename('BZR_Kaelen_Veeshan.ini'));
  assert.equal(parsed.section, EQ_CONSTANTS.BAZ_SECTION);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.items.length, 3);
  assert.deepEqual(parsed.items[0], { item: 'Wok', copper: 50000 });
  assert.deepEqual(parsed.items[1], { item: 'Spell: Chilling Embrace', copper: 250000 });

  const out = serializeBazarIni(parsed.items);
  assert.equal(out, ini);

  // Empty item names are omitted on store (BazarTableModel.java line 197)
  const withEmpty = [...parsed.items, { item: '   ', copper: 999 }];
  assert.equal(serializeBazarIni(withEmpty), ini);
});

test('bzrlog_*.txt parsing matches LogTableModel.java format & unit price division', () => {
  // Exact line from LogTableModel.java line 104 comment + multi-qty + browse line
  const logText = `[Sun Sep 14 15:20:01 2003] Slithe is browsing your wares.
[Sun Sep 14 15:24:09 2003] Slithe purchased 1 Spell: Chilling Embrace for ( 250p).
[Sun Sep 14 15:30:00 2003] Elowen purchased 4 Crystalline Silk Thread for ( 60p 2g).
`;

  const d = parseEqDate('Sun Sep 14 15:24:09 2003');
  assert.ok(d instanceof Date);
  assert.equal(d.getUTCFullYear(), 2003);
  assert.equal(d.getUTCMonth(), 8); // September = 8
  assert.equal(d.getUTCDate(), 14);

  const parsed = parseBazarLog(logText, parseEqFilename('bzrlog_Veeshan_Kaelen.txt'));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.browses.length, 1);
  assert.equal(parsed.browses[0].player, 'Slithe');
  assert.equal(parsed.sales.length, 2);

  assert.equal(parsed.sales[0].buyer, 'Slithe');
  assert.equal(parsed.sales[0].qty, 1);
  assert.equal(parsed.sales[0].item, 'Spell: Chilling Embrace');
  assert.equal(parsed.sales[0].totalCopper, 250000);
  assert.equal(parsed.sales[0].unitCopper, 250000);

  // 60p 2g = 60200 copper / 4 = 15050 copper (15p5s)
  assert.equal(parsed.sales[1].buyer, 'Elowen');
  assert.equal(parsed.sales[1].qty, 4);
  assert.equal(parsed.sales[1].totalCopper, 60200);
  assert.equal(parsed.sales[1].unitCopper, 15050);

  const stats = analyzeSalesLog(parsed);
  assert.equal(stats.transactionCount, 2);
  assert.equal(stats.totalUnitsSold, 5);
  assert.equal(stats.totalRevenueCopper, 310200);
  assert.equal(stats.topItems[0].item, 'Spell: Chilling Embrace');
  assert.equal(stats.topBuyers[0].buyer, 'Slithe');
});

test('multi-trader mergeAll() logic and cross-trader arbitrage diff', () => {
  const traders = [
    {
      id: 'Veeshan:Kaelen',
      player: 'Kaelen',
      server: 'Veeshan',
      items: [
        { item: 'Wok', copper: 50000 },
        { item: 'Cloak of Flames', copper: 34000000 },
        { item: 'Zero Price Junk', copper: 0 },
      ],
    },
    {
      id: 'Tunare:Thorn',
      player: 'Thorn',
      server: 'Tunare',
      items: [
        { item: 'Wok', copper: 40000 },
        { item: 'Cloak of Flames', copper: 38000000 },
        { item: 'Robe of the Oracle', copper: 1950000 },
      ],
    },
  ];

  // Legacy mergeAll() keeps highest non-zero price and omits 0-copper items
  const highest = mergeTraderLists(traders, { strategy: 'highest' });
  assert.equal(highest.length, 3);
  assert.equal(highest.find((i) => i.item === 'Zero Price Junk'), undefined);
  assert.equal(highest.find((i) => i.item === 'Wok').copper, 50000);
  assert.equal(highest.find((i) => i.item === 'Cloak of Flames').copper, 38000000);

  const lowest = mergeTraderLists(traders, { strategy: 'lowest' });
  assert.equal(lowest.find((i) => i.item === 'Wok').copper, 40000);
  assert.equal(lowest.find((i) => i.item === 'Cloak of Flames').copper, 34000000);

  const average = mergeTraderLists(traders, { strategy: 'average' });
  assert.equal(average.find((i) => i.item === 'Wok').copper, 45000);

  // Arbitrage diffs ranked by spread descending
  const diffs = computeArbitrageDiff(traders);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0].item, 'Cloak of Flames');
  assert.equal(diffs[0].spreadCopper, 4000000);
  assert.equal(diffs[1].item, 'Wok');
  assert.equal(diffs[1].spreadCopper, 10000);
  assert.equal(diffs[1].spreadPct, 25);
});

test('sample workspace preloads valid EverQuest traders and logs', () => {
  const ws = createSampleWorkspace();
  assert.equal(ws.traders.length, 2);
  assert.equal(ws.logs.length, 2);
  assert.ok(ws.traders[0].items.length >= 10);
  assert.ok(ws.logs[0].sales.length >= 10);
  assert.equal(ws.logs[0].errors.length, 0);
  assert.equal(ws.logs[1].errors.length, 0);
});
