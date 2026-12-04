/**
 * WineRate & MicroBartender Engine
 * Exact port of winerate.java (v1.1, ©1999 Octavian Micro Development Inc.)
 * plus Cellar Log CRUD and MicroBartender Stocking Calculator (smb.dat / post-sc.txt).
 */

export const CHOICES = Object.freeze([
  'Bad',
  'Poor',
  'Okay',
  'Good',
  'Excellent',
]);

export const DEFAULT_CHOICE_INDEX = 2; // "Okay" in winerate.java newChoice()
export const MAX_CHOICE_INDEX = 4; // "Excellent"
export const MAX_RAW_SCORE = 80; // Sum of (4 * weight) across all 12 criteria

/**
 * Exact 12 sensory criteria in winerate.java UI order (gridy 0..11)
 * with exact executable weights from Calculate() lines 377-413.
 */
export const CRITERIA = Object.freeze([
  {
    id: 'appearance',
    legacyField: 'c1',
    category: 'Visual',
    label: 'Appearance',
    weight: 1,
    maxRaw: 4,
    guidance:
      'Examine the surface of the wine—it should be slightly concave. Swirl to observe the "legs"; bright and clear scores well while cloudiness scores poorly.',
  },
  {
    id: 'color',
    legacyField: 'c2',
    category: 'Visual',
    label: 'Color',
    weight: 2,
    maxRaw: 8,
    guidance:
      'Evaluate tint and depth appropriate for varietal and age. Older wines deepen: whites move toward gold, reds toward garnet and brick brown.',
  },
  {
    id: 'aroma',
    legacyField: 'c3',
    category: 'Olfactory',
    label: 'Aroma',
    weight: 2,
    maxRaw: 8,
    guidance:
      'The primary fruity smell of the grape. Fresh, expressive varietal character scores high; muted or absent fruit scores poorly.',
  },
  {
    id: 'bouquet',
    legacyField: 'c4',
    category: 'Olfactory',
    label: 'Bouquet',
    weight: 2,
    maxRaw: 8,
    guidance:
      'The layered fragrance developed through fermentation and aging. Complex, pleasant, and lasting nuances earn top marks.',
  },
  {
    id: 'intensity',
    legacyField: 'c5',
    category: 'Olfactory',
    label: 'Intensity',
    weight: 2,
    maxRaw: 8,
    guidance:
      'Does the nose immediately engage your senses in a positive way? Expressive lift scores high; offensive or corked odors score Bad.',
  },
  {
    id: 'astringency',
    legacyField: 'c6',
    category: 'Tactile',
    label: 'Astringency',
    weight: 2,
    maxRaw: 8,
    guidance:
      'The measure of tannin on the palate. Red wines should feel silky rather than watery or harsh; whites should have minimal roughness.',
  },
  {
    id: 'body',
    legacyField: 'c7',
    category: 'Tactile',
    label: 'Body',
    weight: 1,
    maxRaw: 4,
    guidance:
      'Assess weight and texture on the tongue. Smooth, velvety mouthfeel balanced with sugar and alcohol earns high marks; gritty texture scores poorly.',
  },
  {
    id: 'acidity',
    legacyField: 'c10',
    category: 'Taste',
    label: 'Acidity',
    weight: 1,
    maxRaw: 4,
    guidance:
      'Balance of crispness versus volatile vinegar notes. Crisp, food-friendly balance scores high; sharp vinegary acidity lowers the score.',
  },
  {
    id: 'bitterness',
    legacyField: 'c11',
    category: 'Taste',
    label: 'Bitterness',
    weight: 1,
    maxRaw: 4,
    guidance:
      'Evaluate the finish. A clean, harmonious finish without harsh bitter or sour aftertaste receives strong marks.',
  },
  {
    id: 'sweetness',
    legacyField: 'c12',
    category: 'Taste',
    label: 'Sweetness',
    weight: 1,
    maxRaw: 4,
    guidance:
      'Judge residual sugar appropriateness for the wine style—dry reds should finish dry, whereas ice and dessert wines shine with lush sweetness.',
  },
  {
    id: 'flavor',
    legacyField: 'c8',
    category: 'Flavor',
    label: 'Flavor',
    weight: 2, // Exact executable multiplier in winerate.java line 399
    maxRaw: 8,
    guidance:
      'The unified retronasal harmony of smell and taste. A layered, memorable flavor that lingers gracefully scores highest.',
  },
  {
    id: 'impression',
    legacyField: 'c9',
    category: 'Impression',
    label: 'Impression',
    weight: 3, // Exact executable multiplier in winerate.java line 402
    maxRaw: 12,
    guidance:
      'Your purely subjective overall judgment. If the glass brings genuine pleasure and you want another pour, reward it.',
  },
]);

export const CATEGORIES = Object.freeze([
  { id: 'Visual', label: 'Visual', subtitle: 'Look at It', maxRaw: 12, weightShare: 15 },
  { id: 'Olfactory', label: 'Olfactory', subtitle: 'Smell It', maxRaw: 24, weightShare: 30 },
  { id: 'Tactile', label: 'Tactile', subtitle: 'Touch It', maxRaw: 12, weightShare: 15 },
  { id: 'Taste', label: 'Taste', subtitle: 'Taste It', maxRaw: 12, weightShare: 15 },
  { id: 'Flavor', label: 'Flavor', subtitle: 'Think About It', maxRaw: 8, weightShare: 10 },
  { id: 'Impression', label: 'Impression', subtitle: 'Judge It', maxRaw: 12, weightShare: 15 },
]);

export const QUALITY_TIERS = Object.freeze([
  { min: 95, max: 100, name: 'Classic', code: 'classic', description: 'Extraordinary benchmark vintage' },
  { min: 90, max: 94, name: 'Outstanding', code: 'outstanding', description: 'Superior character & complexity' },
  { min: 85, max: 89, name: 'Very Good', code: 'very-good', description: 'Notable poise & varietal finesse' },
  { min: 80, max: 84, name: 'Good', code: 'good', description: 'Solid, enjoyable, cleanly crafted' },
  { min: 70, max: 79, name: 'Above Average', code: 'above-average', description: 'Pleasant everyday table companion' },
  { min: 50, max: 69, name: 'Average', code: 'average', description: 'Acceptable, uncomplicated pouring' },
  { min: 25, max: 49, name: 'Below Average', code: 'below-average', description: 'Noticeable sensory imbalances' },
  { min: 0, max: 24, name: 'Poor', code: 'poor', description: 'Faulty, oxidized, or spoiled' },
]);

export function createDefaultRatings(choiceIndex = DEFAULT_CHOICE_INDEX) {
  const clamped = clampChoiceIndex(choiceIndex);
  const ratings = {};
  for (const c of CRITERIA) {
    ratings[c.id] = clamped;
  }
  return ratings;
}

export function clampChoiceIndex(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULT_CHOICE_INDEX;
  const i = Math.round(n);
  return Math.max(0, Math.min(MAX_CHOICE_INDEX, i));
}

export function getQualityTier(score) {
  const s = Math.max(0, Math.min(100, Math.floor(Number(score) || 0)));
  return QUALITY_TIERS.find((t) => s >= t.min && s <= t.max) || QUALITY_TIERS[QUALITY_TIERS.length - 1];
}

/**
 * Exact scoring engine matching winerate.java Calculate().
 * Accepts an object keyed by criterion id (e.g. { appearance: 4, color: 3, ... })
 * or legacy field name (e.g. { c1: 4, c2: 3, ... }).
 */
export function calculateWineScore(ratings = {}) {
  let rawScore = 0;
  const normalizedRatings = {};
  const breakdown = [];
  const categoryAccum = {};

  for (const cat of CATEGORIES) {
    categoryAccum[cat.id] = { raw: 0, maxRaw: cat.maxRaw };
  }

  for (const criterion of CRITERIA) {
    const rawInput =
      ratings[criterion.id] !== undefined
        ? ratings[criterion.id]
        : ratings[criterion.legacyField] !== undefined
          ? ratings[criterion.legacyField]
          : DEFAULT_CHOICE_INDEX;

    const index = clampChoiceIndex(rawInput);
    const points = index * criterion.weight;
    rawScore += points;
    normalizedRatings[criterion.id] = index;
    categoryAccum[criterion.category].raw += points;

    breakdown.push({
      id: criterion.id,
      legacyField: criterion.legacyField,
      category: criterion.category,
      label: criterion.label,
      choiceIndex: index,
      choiceLabel: CHOICES[index],
      weight: criterion.weight,
      points,
      maxPoints: criterion.maxRaw,
    });
  }

  // Exact integer division from winerate.java line 417: acc * 100 / 80
  const score = Math.floor((rawScore * 100) / MAX_RAW_SCORE);
  const exactPercent = Number(((rawScore * 100) / MAX_RAW_SCORE).toFixed(2));

  const categoryScores = CATEGORIES.map((cat) => {
    const acc = categoryAccum[cat.id];
    const percent = Math.round((acc.raw / acc.maxRaw) * 100);
    return {
      id: cat.id,
      label: cat.label,
      subtitle: cat.subtitle,
      raw: acc.raw,
      maxRaw: acc.maxRaw,
      percent,
      weightShare: cat.weightShare,
    };
  });

  return {
    rawScore,
    maxRawScore: MAX_RAW_SCORE,
    score,
    exactPercent,
    tier: getQualityTier(score),
    ratings: normalizedRatings,
    categoryScores,
    breakdown,
  };
}

/**
 * Sample preloaded tastings for the Cellar Log & Radar Comparison.
 */
export function createSampleTastings() {
  const samples = [
    {
      id: 'sample-bordeaux-2016',
      name: 'Château Léoville Barton',
      winery: 'Château Léoville Barton',
      vintage: 2016,
      varietal: 'Cabernet Sauvignon Blend',
      region: 'Saint-Julien, Bordeaux',
      style: 'Red',
      price: '$118',
      tastedAt: '2025-11-14',
      notes:
        'Deep garnet core, cassis and cedar bouquet, velvety graphite tannins, and a remarkably long mineral finish.',
      ratings: {
        appearance: 4,
        color: 4,
        aroma: 4,
        bouquet: 4,
        intensity: 4,
        astringency: 4,
        body: 4,
        acidity: 3,
        bitterness: 4,
        sweetness: 4,
        flavor: 4,
        impression: 4,
      },
    },
    {
      id: 'sample-niagara-icewine',
      name: 'Inniskillin Vidal Icewine',
      winery: 'Inniskillin',
      vintage: 2021,
      varietal: 'Vidal Blanc',
      region: 'Niagara Peninsula, Ontario',
      style: 'Dessert',
      price: '$65',
      tastedAt: '2025-12-24',
      notes:
        'Luminous amber-gold with syrupy legs, apricot nectar and honeyed lychee aroma balanced by bright winter acidity.',
      ratings: {
        appearance: 4,
        color: 4,
        aroma: 4,
        bouquet: 3,
        intensity: 4,
        astringency: 3,
        body: 4,
        acidity: 4,
        bitterness: 4,
        sweetness: 4,
        flavor: 4,
        impression: 4,
      },
    },
    {
      id: 'sample-willamette-pinot',
      name: 'Domaine Drouhin Laurène',
      winery: 'Domaine Drouhin',
      vintage: 2021,
      varietal: 'Pinot Noir',
      region: 'Dundee Hills, Oregon',
      style: 'Red',
      price: '$78',
      tastedAt: '2026-01-19',
      notes:
        'Translucent ruby, fragrant wild strawberry and forest floor, silky palate with delicate spice and poised acidity.',
      ratings: {
        appearance: 4,
        color: 3,
        aroma: 4,
        bouquet: 3,
        intensity: 3,
        astringency: 4,
        body: 3,
        acidity: 4,
        bitterness: 3,
        sweetness: 3,
        flavor: 4,
        impression: 4,
      },
    },
    {
      id: 'sample-chablis-1er',
      name: 'William Fèvre Vaillons 1er Cru',
      winery: 'Domaine William Fèvre',
      vintage: 2022,
      varietal: 'Chardonnay',
      region: 'Chablis, Burgundy',
      style: 'White',
      price: '$54',
      tastedAt: '2026-02-08',
      notes:
        'Pale lemon-green clarity, crushed oyster shell and green apple aroma, taut saline finish with clean precision.',
      ratings: {
        appearance: 4,
        color: 4,
        aroma: 3,
        bouquet: 3,
        intensity: 3,
        astringency: 3,
        body: 3,
        acidity: 4,
        bitterness: 3,
        sweetness: 4,
        flavor: 3,
        impression: 3,
      },
    },
    {
      id: 'sample-table-red',
      name: 'House Bistro Table Rouge',
      winery: 'Vignobles du Midi',
      vintage: 2023,
      varietal: 'Grenache / Syrah',
      region: 'Languedoc, France',
      style: 'Red',
      price: '$14',
      tastedAt: '2026-02-22',
      notes:
        'Straightforward cherry fruit, light-medium frame, slightly rustic grip on the finish—serviceable weeknight pour.',
      ratings: {
        appearance: 3,
        color: 2,
        aroma: 2,
        bouquet: 2,
        intensity: 2,
        astringency: 2,
        body: 2,
        acidity: 2,
        bitterness: 2,
        sweetness: 3,
        flavor: 2,
        impression: 2,
      },
    },
  ];

  return samples.map((entry) => {
    const evalResult = calculateWineScore(entry.ratings);
    return {
      ...entry,
      ratings: evalResult.ratings,
      score: evalResult.score,
      rawScore: evalResult.rawScore,
      tier: evalResult.tier.name,
    };
  });
}

/**
 * Cellar Log CRUD store with optional localStorage persistence and CSV/JSON export.
 */
export class CellarStore {
  constructor({ storage = null, storageKey = 'winerate_cellar_v1', seedSamples = true } = {}) {
    this.storage = storage;
    this.storageKey = storageKey;
    this.entries = [];
    this.load(seedSamples);
  }

  load(seedSamples = true) {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.entries = parsed.map((item) => this.#normalizeEntry(item));
            return;
          }
        }
      } catch {
        // Fall through to defaults on malformed storage data
      }
    }
    this.entries = seedSamples ? createSampleTastings() : [];
    this.persist();
  }

  persist() {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.entries));
    } catch {
      // Ignore quota errors in restricted environments
    }
  }

  #normalizeEntry(input) {
    const evalResult = calculateWineScore(input.ratings || createDefaultRatings());
    return {
      id: String(input.id || `wine-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
      name: String(input.name || 'Untitled Wine').trim(),
      winery: String(input.winery || '').trim(),
      vintage: input.vintage ? Number(input.vintage) : null,
      varietal: String(input.varietal || '').trim(),
      region: String(input.region || '').trim(),
      style: String(input.style || 'Red').trim(),
      price: String(input.price || '').trim(),
      tastedAt: String(input.tastedAt || new Date().toISOString().slice(0, 10)),
      notes: String(input.notes || '').trim(),
      ratings: evalResult.ratings,
      score: evalResult.score,
      rawScore: evalResult.rawScore,
      tier: evalResult.tier.name,
    };
  }

  list({ query = '', style = 'ALL', minScore = 0, sortBy = 'score-desc' } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const filtered = this.entries.filter((e) => {
      if (style && style !== 'ALL' && e.style.toLowerCase() !== style.toLowerCase()) return false;
      if (e.score < Number(minScore || 0)) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.winery.toLowerCase().includes(q) ||
        e.varietal.toLowerCase().includes(q) ||
        e.region.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q) ||
        String(e.vintage || '').includes(q)
      );
    });

    const sorted = [...filtered];
    switch (sortBy) {
      case 'score-asc':
        sorted.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
        break;
      case 'date-desc':
        sorted.sort((a, b) => b.tastedAt.localeCompare(a.tastedAt));
        break;
      case 'name-asc':
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case 'score-desc':
      default:
        sorted.sort((a, b) => b.score - a.score || b.tastedAt.localeCompare(a.tastedAt));
        break;
    }
    return sorted;
  }

  getById(id) {
    return this.entries.find((e) => e.id === id) || null;
  }

  add(entry) {
    const normalized = this.#normalizeEntry(entry);
    this.entries.unshift(normalized);
    this.persist();
    return normalized;
  }

  update(id, patch) {
    const idx = this.entries.findIndex((e) => e.id === id);
    if (idx === -1) return null;
    const merged = this.#normalizeEntry({ ...this.entries[idx], ...patch, id });
    this.entries[idx] = merged;
    this.persist();
    return merged;
  }

  remove(id) {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    if (this.entries.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  resetToSamples() {
    this.entries = createSampleTastings();
    this.persist();
    return this.entries;
  }

  exportJSON() {
    return JSON.stringify(
      {
        format: 'winerate-cellar-v1',
        exportedAt: new Date().toISOString(),
        entries: this.entries,
      },
      null,
      2
    );
  }

  importJSON(jsonText, { merge = true } = {}) {
    const parsed = JSON.parse(jsonText);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.entries) ? parsed.entries : null;
    if (!items) throw new Error('Invalid WineRate cellar JSON format.');
    const normalized = items.map((item) => this.#normalizeEntry(item));
    if (merge) {
      const existingIds = new Set(this.entries.map((e) => e.id));
      for (const entry of normalized) {
        if (existingIds.has(entry.id)) {
          this.update(entry.id, entry);
        } else {
          this.entries.push(entry);
        }
      }
    } else {
      this.entries = normalized;
    }
    this.persist();
    return this.entries.length;
  }

  exportCSV() {
    const headers = [
      'ID',
      'Name',
      'Winery',
      'Vintage',
      'Varietal',
      'Region',
      'Style',
      'Price',
      'TastedAt',
      'Score',
      'RawScore',
      'Tier',
      ...CRITERIA.map((c) => c.label),
      'Notes',
    ];
    const escapeCell = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [headers.map(escapeCell).join(',')];
    for (const e of this.entries) {
      const row = [
        e.id,
        e.name,
        e.winery,
        e.vintage ?? '',
        e.varietal,
        e.region,
        e.style,
        e.price,
        e.tastedAt,
        e.score,
        e.rawScore,
        e.tier,
        ...CRITERIA.map((c) => CHOICES[e.ratings[c.id] ?? DEFAULT_CHOICE_INDEX]),
        e.notes,
      ];
      rows.push(row.map(escapeCell).join(','));
    }
    return rows.join('\n');
  }
}

/**
 * Exact MicroBartender Ingredient Taxonomy decoded from legacy binary `smb.dat` (1,521 bytes).
 */
export const SMB_TAXONOMY = Object.freeze({
  name: 'ingredients',
  children: [
    {
      name: 'beer',
      children: [{ name: 'ale' }, { name: 'draught' }, { name: 'pilsner' }, { name: 'stout' }],
    },
    {
      name: 'bitters',
      children: [{ name: 'Angostura' }],
    },
    {
      name: 'cider',
      children: [
        { name: 'apple', children: [{ name: 'Strongbow' }] },
        { name: 'peach' },
        { name: 'pear' },
      ],
    },
    {
      name: 'grenadine',
      children: [],
    },
    {
      name: 'juice',
      children: [
        { name: 'apple' },
        { name: 'carrot' },
        { name: 'cranberry' },
        { name: 'grape' },
        { name: 'grapefruit' },
        { name: 'lemon' },
        { name: 'lime' },
        { name: 'orange' },
        { name: 'pineapple' },
        { name: 'tomato' },
      ],
    },
    {
      name: 'liqueur',
      children: [
        { name: 'absinthe' },
        { name: 'amaretto' },
        { name: 'Amer Picon' },
        { name: 'anisette', children: [{ name: 'Ouzo' }, { name: 'Pernod' }, { name: 'Sambuca' }] },
        { name: 'Benedictine' },
        { name: 'Campari' },
        { name: 'Chartreuse' },
        { name: 'chocolate', children: [{ name: 'creme de cacao' }] },
        { name: 'coconut', children: [{ name: 'Cocoribe' }] },
        {
          name: 'coffee',
          children: [{ name: 'Coco Lopez' }, { name: 'Kahlua' }, { name: 'Tia Maria' }],
        },
        { name: 'creme de bananes' },
        { name: 'creme de cassis' },
        { name: 'creme de framboise', children: [{ name: 'Chambord' }] },
        { name: 'fraise' },
        { name: 'Galliano' },
        {
          name: 'hazelnut',
          children: [{ name: 'creme de noyaux' }, { name: 'Frangelico' }],
        },
        { name: 'Kummel' },
        { name: 'maraschino' },
        { name: 'melon', children: [{ name: 'Midori' }] },
        { name: 'mint', children: [{ name: 'Vandermint' }] },
        {
          name: 'orange',
          children: [
            { name: 'curacao', children: [{ name: 'blue' }] },
            { name: 'triple sec', children: [{ name: 'Cointreau' }, { name: 'Grand Marnier' }] },
          ],
        },
        { name: 'sloe gin' },
        {
          name: 'violet',
          children: [{ name: 'Creme Yvette' }, { name: 'Parfait Amour' }],
        },
        {
          name: 'whiskey',
          children: [
            { name: "Bailey's Original Irish Cream" },
            { name: 'Drambuie' },
            { name: 'Glayva' },
            { name: 'Irish Mist' },
            { name: 'Southern Comfort' },
            { name: 'Yukon Jack' },
          ],
        },
      ],
    },
    {
      name: 'liquor',
      children: [
        {
          name: 'brandy',
          children: [{ name: 'Apple Jack' }, { name: 'Armagnac' }, { name: 'Cognac' }],
        },
        { name: 'gin', children: [{ name: 'Tanqueray' }] },
        { name: 'neutral spirits', children: [{ name: 'Everclear' }] },
        {
          name: 'rum',
          children: [{ name: 'Bacardi' }, { name: "Captain Morgan's" }],
        },
        {
          name: 'schnapps',
          children: [{ name: 'Peachtree' }, { name: 'peppermint' }, { name: 'plum' }],
        },
        { name: 'tequila' },
        {
          name: 'vodka',
          children: [{ name: 'Smirnoff' }, { name: 'Stolichnaya' }],
        },
        {
          name: 'whiskey',
          children: [
            { name: 'Bourbon', children: [{ name: 'Wild Turkey' }] },
            { name: 'Rye', children: [{ name: 'Jack Daniels' }, { name: "Seagram's 7" }] },
            { name: 'Scotch', children: [{ name: 'Glenlivet' }] },
          ],
        },
      ],
    },
    {
      name: 'sauce',
      children: [{ name: 'Tabasco' }, { name: 'Worcestershire' }],
    },
    {
      name: 'soda pop',
      children: [
        {
          name: 'cola',
          children: [
            { name: 'Coca-Cola' },
            { name: 'Coke', children: [{ name: 'Cherry' }] },
            { name: 'Jolt' },
            { name: 'Pepsi' },
          ],
        },
        { name: 'cream' },
        { name: 'Dr. Pepper' },
        { name: 'ginger ale' },
        { name: 'grape' },
        {
          name: 'lemon-lime',
          children: [{ name: '7 up' }, { name: 'Sprite' }],
        },
        { name: 'Mountain Dew' },
        { name: 'orange' },
        { name: 'root beer' },
        { name: 'tonic' },
      ],
    },
    {
      name: 'sour mix',
      children: [],
    },
    {
      name: 'wine',
      children: [
        { name: 'appetizer', children: [{ name: 'Dubonnet' }] },
        { name: 'champagne' },
        { name: 'dessert', children: [{ name: 'ice' }, { name: 'optima' }] },
        {
          name: 'fortified',
          children: [{ name: 'port' }, { name: 'sherry' }, { name: 'vermouth' }],
        },
        { name: 'red' },
        { name: 'white' },
      ],
    },
  ],
});

/**
 * Flatten the smb.dat ingredient tree into searchable path records.
 */
export function flattenTaxonomy(node = SMB_TAXONOMY, ancestors = []) {
  const results = [];
  const children = node.children || [];
  if (ancestors.length > 0) {
    results.push({
      name: node.name,
      category: ancestors[0],
      path: [...ancestors, node.name],
      depth: ancestors.length,
      isLeaf: children.length === 0,
    });
  }
  const nextAncestors = node.name === 'ingredients' && ancestors.length === 0 ? [] : [...ancestors, node.name];
  for (const child of children) {
    results.push(...flattenTaxonomy(child, nextAncestors));
  }
  return results;
}

export function searchTaxonomy(query = '', category = 'ALL') {
  const flat = flattenTaxonomy();
  const q = String(query || '').trim().toLowerCase();
  return flat.filter((item) => {
    if (category && category !== 'ALL' && item.category !== category) return false;
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || item.path.join(' ').toLowerCase().includes(q);
  });
}

const PACE_RATES = {
  light: { firstHour: 1.5, perAdditionalHour: 0.75, label: 'Light / Daytime' },
  moderate: { firstHour: 2.0, perAdditionalHour: 1.0, label: 'Moderate / Standard' },
  festive: { firstHour: 2.5, perAdditionalHour: 1.35, label: 'Festive / Celebration' },
};

/**
 * MicroBartender Event Bar Stocking Calculator
 * Inspired by octavian/mb stokcalc & post-sc.txt guidance.
 */
export function calculateBarStocking({
  guests = 25,
  durationHours = 4,
  pace = 'moderate',
  beerPct = 40,
  winePct = 35,
  spiritsPct = 25,
  redWineShare = 50,
  nonDrinkerPct = 15,
  includeSparkling = false,
  martiniCrowd = false,
} = {}) {
  const safeGuests = Math.max(1, Math.min(5000, Math.round(Number(guests) || 1)));
  const safeHours = Math.max(1, Math.min(24, Number(durationHours) || 1));
  const safeNonDrinkerPct = Math.max(0, Math.min(100, Number(nonDrinkerPct) || 0));
  const safeRedShare = Math.max(0, Math.min(100, Number(redWineShare) || 50));
  const paceCfg = PACE_RATES[pace] || PACE_RATES.moderate;

  const rawSum = Math.max(0, Number(beerPct) || 0) + Math.max(0, Number(winePct) || 0) + Math.max(0, Number(spiritsPct) || 0);
  const normBeer = rawSum > 0 ? Math.max(0, Number(beerPct) || 0) / rawSum : 0.4;
  const normWine = rawSum > 0 ? Math.max(0, Number(winePct) || 0) / rawSum : 0.35;
  const normSpirits = rawSum > 0 ? Math.max(0, Number(spiritsPct) || 0) / rawSum : 0.25;

  const drinkingGuests = Math.round(safeGuests * (1 - safeNonDrinkerPct / 100));
  const nonDrinkingGuests = safeGuests - drinkingGuests;

  const drinksPerDrinker = paceCfg.firstHour + Math.max(0, safeHours - 1) * paceCfg.perAdditionalHour;
  const totalAlcoholicDrinks = Math.ceil(drinkingGuests * drinksPerDrinker);

  const beerDrinks = Math.round(totalAlcoholicDrinks * normBeer);
  const wineDrinks = Math.round(totalAlcoholicDrinks * normWine);
  const spiritDrinks = Math.max(0, totalAlcoholicDrinks - beerDrinks - wineDrinks);

  // Beer & Cider (355 mL bottles/cans, 24 per case)
  const beerBottles = beerDrinks;
  const beerCases24 = beerBottles > 0 ? Math.ceil(beerBottles / 24) : 0;
  const ciderBottles = beerBottles >= 12 ? Math.max(2, Math.round(beerBottles * 0.12)) : 0;

  // Wine (5 x 5oz pours per 750 mL bottle; 12 bottles per case)
  const wineBottlesTotal = wineDrinks > 0 ? Math.ceil(wineDrinks / 5) : 0;
  const redWineBottles = Math.round((wineBottlesTotal * safeRedShare) / 100);
  const whiteWineBottles = wineBottlesTotal - redWineBottles;
  const sparklingBottles = includeSparkling ? Math.ceil(safeGuests / 6) : 0;

  // Spirits (16 x 1.5oz pours per 750 mL bottle)
  const spiritBottlesTotal = spiritDrinks > 0 ? Math.ceil(spiritDrinks / 16) : 0;
  const spiritBreakdown = [];
  if (spiritBottlesTotal > 0) {
    // Core well from post-sc.txt: vodka, white rum, whiskey, gin, tequila
    const weights = martiniCrowd
      ? [
          { name: 'Vodka', share: 0.28 },
          { name: 'Gin', share: 0.26 },
          { name: 'Whiskey (Rye/Bourbon)', share: 0.2 },
          { name: 'White Rum', share: 0.16 },
          { name: 'Tequila', share: 0.1 },
        ]
      : [
          { name: 'Vodka', share: 0.3 },
          { name: 'White Rum', share: 0.22 },
          { name: 'Whiskey (Rye/Bourbon)', share: 0.24 },
          { name: 'Gin', share: 0.14 },
          { name: 'Tequila', share: 0.1 },
        ];
    let remaining = spiritBottlesTotal;
    for (let i = 0; i < weights.length; i++) {
      const bottles =
        i === weights.length - 1
          ? Math.max(0, remaining)
          : Math.min(remaining, Math.max(spiritBottlesTotal >= weights.length ? 1 : 0, Math.round(spiritBottlesTotal * weights[i].share)));
      remaining -= bottles;
      if (bottles > 0) {
        spiritBreakdown.push({ name: weights[i].name, bottles });
      }
    }
    // Allocate any residual to Vodka
    if (remaining > 0 && spiritBreakdown.length > 0) {
      spiritBreakdown[0].bottles += remaining;
    }
  }

  const liqueursRecommended = [];
  if (spiritBottlesTotal >= 1) {
    liqueursRecommended.push("Coffee Liqueur (Kahlua / Tia Maria)");
    liqueursRecommended.push("Cream Liqueur (Bailey's Irish Cream)");
  }
  if (martiniCrowd) {
    liqueursRecommended.unshift('Dry Vermouth (for Martinis)');
  }

  // Mixers (soda pop & juices, 1L bottles ≈ 6 servings)
  const nonAlcServings = Math.ceil(nonDrinkingGuests * safeHours * 1.5 + drinkingGuests * safeHours * 0.5);
  const mixerServings = Math.ceil(spiritDrinks * 1.5) + nonAlcServings;
  const mixerLiters = Math.max(2, Math.ceil(mixerServings / 6));
  const sodaLiters = Math.ceil(mixerLiters * 0.65);
  const juiceLiters = Math.max(1, mixerLiters - sodaLiters);

  // Ice (1.5 lb per guest + 0.25 lb/guest for each hour over 3)
  const iceLbsPerGuest = 1.5 + Math.max(0, safeHours - 3) * 0.25;
  const iceLbs = Math.ceil(safeGuests * iceLbsPerGuest);
  const iceKg = Number((iceLbs * 0.4536).toFixed(1));
  const iceBags10Lb = Math.ceil(iceLbs / 10);

  // Garnish & bar staples (post-sc.txt)
  const citrusCount = Math.max(2, Math.ceil(safeGuests / 6));
  const garnishes = [
    `${citrusCount} lemons & ${citrusCount} limes (pre-cut wedges, refrigerated)`,
    `${Math.max(1, Math.ceil(citrusCount / 2))} oranges for wedges & twists`,
    'Angostura bitters, grenadine, lime cordial & Tabasco sauce',
  ];
  if (safeGuests >= 10) {
    garnishes.push('Celery or carrot sticks (for Caesars / Bloody Marys)');
  }

  const notes = [];
  if (safeGuests > 4) {
    notes.push(
      'Event exceeds 4 guests: consider preparing a feature punch right before guests arrive (MicroBartender post-sc.txt).'
    );
  }
  if (wineBottlesTotal > 0) {
    notes.push(
      'Serve whites chilled and reds at cellar/room temperature; dry wines are more versatile and economical than sweet.'
    );
  }
  if (beerBottles > 0) {
    notes.push(
      'Stock a balanced beer assortment—regular lagers/pilsners alongside a few dark ales, light beers, imports, and cider.'
    );
  }
  if (martiniCrowd) {
    notes.push('Martini crowd selected: extra gin and dry vermouth added to the core spirit well.');
  }

  return {
    inputs: {
      guests: safeGuests,
      durationHours: safeHours,
      pace,
      paceLabel: paceCfg.label,
      drinkingGuests,
      nonDrinkingGuests,
      shares: {
        beer: Math.round(normBeer * 100),
        wine: Math.round(normWine * 100),
        spirits: Math.round(normSpirits * 100),
      },
      redWineShare: safeRedShare,
    },
    totals: {
      totalAlcoholicDrinks,
      nonAlcServings,
      drinksPerDrinker: Number(drinksPerDrinker.toFixed(2)),
    },
    beer: {
      drinks: beerDrinks,
      bottles: beerBottles,
      cases24: beerCases24,
      suggestedCiderBottles: ciderBottles,
    },
    wine: {
      drinks: wineDrinks,
      bottlesTotal: wineBottlesTotal,
      redBottles: redWineBottles,
      whiteBottles: whiteWineBottles,
      sparklingBottles,
      cases12: wineBottlesTotal > 0 ? Math.ceil((wineBottlesTotal + sparklingBottles) / 12) : sparklingBottles > 0 ? 1 : 0,
    },
    spirits: {
      drinks: spiritDrinks,
      bottles750ml: spiritBottlesTotal,
      breakdown: spiritBreakdown,
      liqueursRecommended,
    },
    mixers: {
      totalServings: mixerServings,
      totalLiters: mixerLiters,
      sodaLiters,
      juiceLiters,
    },
    ice: {
      lbs: iceLbs,
      kg: iceKg,
      bags10Lb: iceBags10Lb,
    },
    garnishes,
    notes,
  };
}
