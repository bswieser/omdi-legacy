import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHOICES,
  CRITERIA,
  CATEGORIES,
  MAX_RAW_SCORE,
  SMB_TAXONOMY,
  CellarStore,
  createDefaultRatings,
  calculateWineScore,
  getQualityTier,
  flattenTaxonomy,
  searchTaxonomy,
  calculateBarStocking,
} from '../web/engine.js';

test('exact 12 criteria, choice labels, and total raw max match winerate.java', () => {
  assert.deepEqual(CHOICES, ['Bad', 'Poor', 'Okay', 'Good', 'Excellent']);
  assert.equal(CRITERIA.length, 12);
  assert.equal(CATEGORIES.length, 6);

  const totalWeight = CRITERIA.reduce((sum, c) => sum + c.weight, 0);
  const totalMaxRaw = CRITERIA.reduce((sum, c) => sum + c.maxRaw, 0);
  assert.equal(totalWeight, 20);
  assert.equal(totalMaxRaw, 80);
  assert.equal(MAX_RAW_SCORE, 80);

  // Verify exact legacy field weights from winerate.java Calculate()
  const expectedWeights = {
    c1: 1,  // appearance
    c2: 2,  // color
    c3: 2,  // aroma
    c4: 2,  // bouquet
    c5: 2,  // intensity
    c6: 2,  // astringency
    c7: 1,  // body
    c8: 2,  // flavor (line 399: * 2)
    c9: 3,  // impression (line 402: * 3)
    c10: 1, // acidity
    c11: 1, // bitterness
    c12: 1, // sweetness
  };
  for (const c of CRITERIA) {
    assert.equal(c.weight, expectedWeights[c.legacyField], `Mismatch on ${c.legacyField} (${c.id})`);
  }
});

test('scoring bounds: all Bad = 0, all Okay = 50, all Excellent = 100', () => {
  const minRes = calculateWineScore(createDefaultRatings(0));
  assert.equal(minRes.rawScore, 0);
  assert.equal(minRes.score, 0);
  assert.equal(minRes.tier.name, 'Poor');

  const defaultRes = calculateWineScore(createDefaultRatings(2));
  assert.equal(defaultRes.rawScore, 40);
  assert.equal(defaultRes.score, 50);
  assert.equal(defaultRes.tier.name, 'Average');

  const maxRes = calculateWineScore(createDefaultRatings(4));
  assert.equal(maxRes.rawScore, 80);
  assert.equal(maxRes.score, 100);
  assert.equal(maxRes.tier.name, 'Classic');
});

test('exact integer truncation matches Java acc * 100 / 80', () => {
  // Set only appearance (c1, weight 1) to Poor (1) -> acc = 1 -> floor(100/80) = 1
  const r1 = { ...createDefaultRatings(0), appearance: 1 };
  const res1 = calculateWineScore(r1);
  assert.equal(res1.rawScore, 1);
  assert.equal(res1.score, 1);
  assert.equal(res1.exactPercent, 1.25);

  // Set only impression (c9, weight 3) to Good (3) using legacy field keys -> acc = 9 -> floor(900/80) = 11
  const legacyZero = Object.fromEntries(CRITERIA.map((c) => [c.legacyField, 0]));
  const r2 = { ...legacyZero, c9: 3 };
  const res2 = calculateWineScore(r2);
  assert.equal(res2.rawScore, 9);
  assert.equal(res2.score, 11);

  // All Excellent except acidity (weight 1) = Good (3) -> acc = 79 -> floor(7900/80) = 98
  const r3 = { ...createDefaultRatings(4), acidity: 3 };
  const res3 = calculateWineScore(r3);
  assert.equal(res3.rawScore, 79);
  assert.equal(res3.score, 98);
});

test('category normalization produces exact 0-100 percentages across 6 axes', () => {
  const ratings = {
    appearance: 4, // 4/4
    color: 2,      // 4/8 -> Visual = 8/12 = 67%
    aroma: 4,      // 8/8
    bouquet: 4,    // 8/8
    intensity: 4,  // 8/8 -> Olfactory = 24/24 = 100%
    astringency: 0,// 0/8
    body: 0,       // 0/4 -> Tactile = 0/12 = 0%
    acidity: 2,    // 2/4
    bitterness: 2, // 2/4
    sweetness: 2,  // 2/4 -> Taste = 6/12 = 50%
    flavor: 3,     // 6/8 -> Flavor = 75%
    impression: 1, // 3/12 -> Impression = 25%
  };
  const res = calculateWineScore(ratings);
  const byId = Object.fromEntries(res.categoryScores.map((c) => [c.id, c]));

  assert.equal(byId.Visual.raw, 8);
  assert.equal(byId.Visual.maxRaw, 12);
  assert.equal(byId.Visual.percent, 67);
  assert.equal(byId.Olfactory.percent, 100);
  assert.equal(byId.Tactile.percent, 0);
  assert.equal(byId.Taste.percent, 50);
  assert.equal(byId.Flavor.percent, 75);
  assert.equal(byId.Impression.percent, 25);

  // Sum of category raw maxima equals 80
  const catMaxSum = res.categoryScores.reduce((s, c) => s + c.maxRaw, 0);
  assert.equal(catMaxSum, 80);
});

test('quality tiers cover full 0-100 domain', () => {
  assert.equal(getQualityTier(100).name, 'Classic');
  assert.equal(getQualityTier(92).name, 'Outstanding');
  assert.equal(getQualityTier(87).name, 'Very Good');
  assert.equal(getQualityTier(81).name, 'Good');
  assert.equal(getQualityTier(74).name, 'Above Average');
  assert.equal(getQualityTier(50).name, 'Average');
  assert.equal(getQualityTier(35).name, 'Below Average');
  assert.equal(getQualityTier(0).name, 'Poor');
});

test('CellarStore CRUD, persistence, search, CSV, and JSON round-trip', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  const store = new CellarStore({ storage: mockStorage, seedSamples: true });
  assert.ok(store.entries.length >= 5);

  const added = store.add({
    name: 'Barolo Monfortino',
    winery: 'Giacomo Conterno',
    vintage: 2015,
    varietal: 'Nebbiolo',
    region: 'Piedmont',
    style: 'Red',
    notes: 'Tar, roses, "remarkable" depth',
    ratings: createDefaultRatings(4),
  });
  assert.equal(added.score, 100);
  assert.equal(store.getById(added.id).name, 'Barolo Monfortino');

  const updated = store.update(added.id, { ratings: createDefaultRatings(3) });
  assert.equal(updated.score, 75);

  const found = store.list({ query: 'Nebbiolo', style: 'Red' });
  assert.equal(found.length, 1);
  assert.equal(found[0].id, added.id);

  // CSV escaping check
  const csv = store.exportCSV();
  assert.ok(csv.includes('""remarkable""'));
  assert.ok(csv.startsWith('ID,Name,Winery,'));

  // JSON export & import into fresh store
  const json = store.exportJSON();
  const store2 = new CellarStore({ storage: null, seedSamples: false });
  const importedCount = store2.importJSON(json, { merge: false });
  assert.equal(importedCount, store.entries.length);

  assert.equal(store.remove(added.id), true);
  assert.equal(store.getById(added.id), null);
});

test('SMB_TAXONOMY decoded from smb.dat contains all 11 categories and authentic entries', () => {
  assert.equal(SMB_TAXONOMY.children.length, 11);
  const flat = flattenTaxonomy();
  assert.ok(flat.length >= 110);

  const whiskeyMatches = searchTaxonomy('Glenlivet', 'liquor');
  assert.equal(whiskeyMatches.length, 1);
  assert.deepEqual(whiskeyMatches[0].path, ['liquor', 'whiskey', 'Scotch', 'Glenlivet']);

  const iceWine = searchTaxonomy('ice', 'wine');
  assert.ok(iceWine.some((i) => i.path.join('/') === 'wine/dessert/ice'));
});

test('MicroBartender stocking calculator math & scaling', () => {
  const plan = calculateBarStocking({
    guests: 40,
    durationHours: 4,
    pace: 'moderate',
    beerPct: 40,
    winePct: 35,
    spiritsPct: 25,
    redWineShare: 50,
    nonDrinkerPct: 20,
    includeSparkling: true,
    martiniCrowd: true,
  });

  // 40 guests * 0.8 = 32 drinking guests; moderate 4h = 2 + 3*1 = 5 drinks/drinker = 160 total drinks
  assert.equal(plan.inputs.drinkingGuests, 32);
  assert.equal(plan.inputs.nonDrinkingGuests, 8);
  assert.equal(plan.totals.totalAlcoholicDrinks, 160);

  // 40% beer = 64 drinks -> ceil(64/24) = 3 cases
  assert.equal(plan.beer.drinks, 64);
  assert.equal(plan.beer.cases24, 3);

  // 35% wine = 56 drinks -> ceil(56/5) = 12 bottles (6 red, 6 white) + ceil(40/6) = 7 sparkling
  assert.equal(plan.wine.drinks, 56);
  assert.equal(plan.wine.bottlesTotal, 12);
  assert.equal(plan.wine.redBottles, 6);
  assert.equal(plan.wine.whiteBottles, 6);
  assert.equal(plan.wine.sparklingBottles, 7);

  // 25% spirits = 40 drinks -> ceil(40/16) = 3 bottles
  assert.equal(plan.spirits.drinks, 40);
  assert.equal(plan.spirits.bottles750ml, 3);
  assert.ok(plan.spirits.liqueursRecommended.some((l) => l.includes('Vermouth')));

  // Ice: 1.5 + (4-3)*0.25 = 1.75 lb/guest * 40 = 70 lb -> 7 bags
  assert.equal(plan.ice.lbs, 70);
  assert.equal(plan.ice.bags10Lb, 7);

  // Post-sc.txt punch note triggers for > 4 guests
  assert.ok(plan.notes.some((n) => n.toLowerCase().includes('punch')));
});
