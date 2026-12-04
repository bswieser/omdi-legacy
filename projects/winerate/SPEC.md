# WineRate & MicroBartender — Technical Specification

> Modernization of **WineRate v1.1** (`D:\legacy\turf\WineRate\winerate.java`, `winerate.html`, © 1997–1999 Octavian Micro Development Inc.) and the **MicroBartender Stocking Calculator & Ingredient Taxonomy** (`D:\legacy\turf\octavian\cgi-ubin-data\smb.dat`, `pre-sc.txt`, `post-sc.txt`).

---

## 1. Legacy Source Audit

### 1.1 WineRate Java Applet (`winerate.java`, 421 lines)

The 1999 AWT applet `winerate extends Applet` presents 12 `java.awt.Choice` dropdowns arranged in a 3-column `GridBagLayout` (`Category | Criterion | Choice`), followed by a read-only `SCORE` `TextField` and copyright banner `v1.1 (C)1999 Octavian Micro Development Inc.`.

#### Rating Scale (`newChoice()`, lines 44–54)

Every criterion uses the identical 5-point ordinal scale, defaulting to index `2` (`"Okay"`):

| Index | Label | Percentage of Criterion Max |
|---:|---|---:|
| `0` | `Bad` | 0% |
| `1` | `Poor` | 25% |
| `2` | `Okay` *(default)* | 50% |
| `3` | `Good` | 75% |
| `4` | `Excellent` | 100% |

#### Exact 12 Sensory Criteria & Weights (`Calculate()`, lines 372–419)

| UI Row | Field | Category | Criterion | Legacy Weight (Code) | Max Raw Points (`4 × w`) | Share of 80 | Notes from `winerate.html` / `winerate.java` |
|---:|---|---|---|---:|---:|---:|---|
| 0 | `c1` | **Visual** | `appearance` | `1` | `4` | 5.0% | Concave surface, clarity, "legs" on glass; cloudy scores poorly |
| 1 | `c2` | **Visual** | `color` | `2` | `8` | 10.0% | Tint and depth appropriate to varietal & age (whites gold, reds brick/brown) |
| 2 | `c3` | **Olfactory** | `aroma` | `2` | `8` | 10.0% | Primary fruity / grape scent |
| 3 | `c4` | **Olfactory** | `bouquet` | `2` | `8` | 10.0% | Secondary & tertiary aging complexity, lasting fragrance |
| 4 | `c5` | **Olfactory** | `intensity` | `2` | `8` | 10.0% | Immediate positive sensory impact; off-odors score badly |
| 5 | `c6` | **Tactile** | `astringency` | `2` | `8` | 10.0% | Tannin structure — silky vs. watery in reds, smooth in whites |
| 6 | `c7` | **Tactile** | `body` | `1` | `4` | 5.0% | Texture/mouthfeel (velvet vs. gritty), sugar/alcohol legs |
| 7 | `c10` | **Taste** | `acidity` | `1` | `4` | 5.0% | Freshness vs. vinegary spoilage |
| 8 | `c11` | **Taste** | `bitterness` | `1` | `4` | 5.0% | Clean finish free from harsh bitter/sour edge |
| 9 | `c12` | **Taste** | `sweetness` | `1` | `4` | 5.0% | Residual sugar appropriate to wine style (dry red vs. dessert white) |
| 10 | `c8` | **Flavor** | `flavor` | `2`\* | `8` | 10.0% | Retronasal mix of smell and taste; lingering memorability |
| 11 | `c9` | **Impression** | `impression` | `3`\* | `12` | 15.0% | Purely subjective overall appreciation |
| — | — | **TOTAL** | **12 criteria** | **Σw = 20** | **80** | **100.0%** | `score = floor((acc * 100) / 80)` |

> **\*Legacy Source Fidelity Note (lines 398–403):** In `winerate.java`, the inline comments read `//c8 flavor 3` and `//c9 impression 2`, while the executable bytecode multiplies `c8 * 2` and `c9 * 3`. The total weight sum remains `20` (`maxRaw = 80`) either way. This modernization preserves the **exact executable weights** (`flavor = 2`, `impression = 3`) so that every combination of inputs produces the identical integer score as the compiled 1999 applet.

#### Scoring Formula

$$\text{acc} = \sum_{k=1}^{12} \text{index}_k \cdot w_k \in [0, 80]$$

$$\text{score} = \left\lfloor \frac{\text{acc} \times 100}{80} \right\rfloor \in [0, 100]$$

- **Minimum score** (all `Bad`, index `0`): `acc = 0` → `score = 0`
- **Default score** (all `Okay`, index `2`): `acc = 40` → `score = 50`
- **Maximum score** (all `Excellent`, index `4`): `acc = 80` → `score = 100`
- **Step resolution**: each single raw point changes `acc * 100 / 80` by `1.25`, truncated toward zero identically to Java integer division.

#### Category Sub-Scores (6 Sensory Axes)

For the modernized 6-axis sensory radar chart, each category is normalized to `0–100%`:

| Axis | Criteria Included | Raw Max | Weight Share |
|---|---|---:|---:|
| **Visual** | `appearance` (1), `color` (2) | 12 | 15% |
| **Olfactory** | `aroma` (2), `bouquet` (2), `intensity` (2) | 24 | 30% |
| **Tactile** | `astringency` (2), `body` (1) | 12 | 15% |
| **Taste** | `acidity` (1), `bitterness` (1), `sweetness` (1) | 12 | 15% |
| **Flavor** | `flavor` (2) | 8 | 10% |
| **Impression** | `impression` (3) | 12 | 15% |

#### Quality Tiers (0–100 Scale)

| Range | Tier | Badge Color | Interpretation |
|---:|---|---|---|
| `95–100` | Classic | Gold | Extraordinary benchmark vintage |
| `90–94` | Outstanding | Rose Gold | Superior character and complexity |
| `85–89` | Very Good | Burgundy | Notable quality, well-balanced |
| `80–84` | Good | Plum | Solid, enjoyable, cleanly made |
| `70–79` | Above Average | Amber | Pleasant everyday drinking |
| `50–69` | Average | Slate | Acceptable table wine (default all-Okay = 50) |
| `25–49` | Below Average | Rust | Noticeable sensory flaws |
| `0–24` | Poor | Crimson | Spoiled, faulty, or undrinkable |

---

### 1.2 MicroBartender Stocking Calculator & Ingredient Data (`smb.dat`, `post-sc.txt`)

- **`smb.dat` (1,521 bytes)**: A binary prefix-length-encoded hierarchical ingredient tree:
  - Record layout: `[uint8 nameLen][ASCII name][uint8 0x00][uint8 childCount]` followed recursively by `childCount` children.
  - Root node `ingredients` contains **11 top-level categories**: `beer`, `bitters`, `cider`, `grenadine`, `juice`, `liqueur`, `liquor`, `sauce`, `soda pop`, `sour mix`, and `wine`, spanning **121 ingredient/brand nodes** (including classics like `Angostura`, `Strongbow`, `Kahlua`, `Chambord`, `Frangelico`, `Midori`, `Cointreau`, `Grand Marnier`, `Bailey's Original Irish Cream`, `Tanqueray`, `Wild Turkey`, `Glenlivet`, `Jolt`, `Dubonnet`, `ice` wine, etc.).
- **`post-sc.txt`**: Original 1997 MicroBartender event stocking guidance covering Beer (variety of ales/light/imports/cider), Wine (red/white regional & 50-50 split, room-temp vs. chilled, dry over sweet, champagne for special occasions), Liquors/Liqueurs (core well: vodka, white rum, whiskey, gin, tequila; coffee & cream liqueurs), Pop/Juice (copious supply for highballs & non-drinkers), and Other Items (citrus wedges, celery/carrot for Caesars, grenadine, lime cordial, Tabasco, bitters, punch for >4 guests).

#### Modernized Bar Stocking Model

Given `guests` ($G \ge 1$), `durationHours` ($H \ge 1$), `pace` (`light` | `moderate` | `festive`), `shares` (`{ beer, wine, spirits }` normalized to 100%), `nonDrinkerPct`, `redWhiteSplit`, and `includeSparkling`:

1. **Alcoholic drinks per drinking guest**:
   - Base consumption model: 2 drinks in hour 1 + pace rate for subsequent hours (`light`: 0.75/hr, `moderate`: 1.0/hr, `festive`: 1.35/hr), multiplied by drinking guests $G_{\text{alc}} = G \cdot (1 - \text{nonDrinkerPct}/100)$.
2. **Container conversions**:
   - **Beer / Cider**: 1 drink = 1 bottle/can (355 mL); cases of 24 (`ceil(drinks / 24)`).
   - **Wine**: 5 pours per 750 mL bottle (`ceil(drinks / 5)`), split into red & white per `redWhiteSplit` (default 50/50 per `post-sc.txt`), plus optional sparkling toast (`ceil(guests / 6)` bottles of 750 mL).
   - **Spirits & Liqueurs**: 16 standard 1.5 oz pours per 750 mL bottle (`ceil(drinks / 16)`), allocated across the MicroBartender core well (vodka, white rum, whiskey, gin, tequila) + optional coffee/cream liqueurs.
   - **Mixers (Soda Pop & Juice)**: 1.5 mixer servings per spirit drink + 1.5 non-alcoholic drinks/hr per non-drinker + 0.5/hr per drinker; 1 L bottle ≈ 6 servings.
   - **Ice**: `1.5 lb` (0.68 kg) per guest for chilling + glassware (`+0.25 lb/guest` per hour beyond 3 hours); bags of 10 lb.
   - **Garnish & Bar Staples**: Citrus wedges (lemons/limes/oranges), bitters, grenadine, lime cordial, Tabasco, and punch recommendation when $G > 4$ (matching `post-sc.txt`).

---

## 2. Architecture & File Layout

```
D:\legacy\projects\winerate\
├── SPEC.md                 # This specification
├── README.md               # Quickstart & usage guide
├── web/
│   ├── index.html          # 3-tab Sommelier & MicroBartender UI
│   ├── styles.css          # Burgundy & cream-accent dark sommelier theme
│   ├── engine.js           # Pure ES module: scoring, cellar CRUD, CSV/JSON, stocking & taxonomy
│   └── app.js              # Interactive UI controller & SVG 6-axis radar chart renderer
└── tests/
    └── winerate.test.mjs   # Node built-in test suite (`node --test`)
```

## 3. Core Engine API (`web/engine.js`)

- `CHOICES`: `['Bad', 'Poor', 'Okay', 'Good', 'Excellent']`
- `CRITERIA`: Ordered array of the 12 exact `winerate.java` criteria (`id`, `legacyField`, `category`, `label`, `weight`, `maxRaw`, `guidance`).
- `CATEGORIES`: Ordered array of the 6 sensory axes (`Visual`, `Olfactory`, `Tactile`, `Taste`, `Flavor`, `Impression`) with raw maxima (`12, 24, 12, 12, 8, 12`).
- `createDefaultRatings()`: Returns all 12 criteria initialized to `2` (`Okay`).
- `calculateWineScore(ratings)`: Computes exact legacy `rawScore` (`0–80`), `score` (`Math.floor(rawScore * 100 / 80)`), `exactPercent`, `tier`, `categoryScores` (`0–100` per axis), and per-criterion breakdown.
- `getQualityTier(score)`: Maps `0–100` to sommelier tier metadata.
- `CellarStore`: In-memory + pluggable storage (`localStorage`) CRUD for tasting reviews, preloaded sample cellar, search/filter, JSON import/export, and RFC-4180 CSV export.
- `SMB_TAXONOMY`: Exact decoded 11-category ingredient hierarchy from `smb.dat` plus search/flatten helpers.
- `calculateBarStocking(options)`: Computes drink totals, bottles, cases, red/white wine split, spirit well allocation, mixers, ice, garnishes, and contextual `post-sc.txt` bar notes.
