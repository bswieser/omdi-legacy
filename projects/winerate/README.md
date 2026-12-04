# WineRate & MicroBartender

A modernized web application rebuilding **Octavian Micro Development's 1999 `winerate.java` Applet** and **1997 MicroBartender Stocking Calculator & `smb.dat` Ingredient Taxonomy** as a zero-dependency ES-module sommelier suite.

## Features

1. **Wine Rating Calculator (Exact 1999 Algorithm)**
   - Preserves all **12 sensory criteria**, exact choice labels (`Bad`, `Poor`, `Okay`, `Good`, `Excellent`), and exact `winerate.java` point weights totaling `80` raw points scaled to `0–100` (`Math.floor(acc * 100 / 80)`).
   - Live SVG **0–100 Score Dial**, **6-Axis Sensory Radar Chart** (*Visual, Olfactory, Tactile, Taste, Flavor, Impression*), and authentic 1997 `winerate.html` tasting tips for every criterion.
   - Vintage, winery, varietal, region, style, price, and tasting note metadata with one-click saving to the Cellar Log.

2. **Tasting Cellar & Side-by-Side Comparison**
   - Preloaded benchmark tastings plus full CRUD persisted in `localStorage`.
   - Overlay **two wines** on a comparative 6-axis SVG radar chart with axis-by-axis deltas.
   - Instant search, style/tier filtering, and **CSV / JSON export** (plus JSON import).

3. **MicroBartender Event Stocking Calculator & Ingredient Explorer**
   - Real-time beer/cider, red/white/sparkling wine, core spirits/liqueurs, soda/juice mixers, ice, and garnish planner grounded in `post-sc.txt`.
   - Interactive searchable explorer of the complete **121-node ingredient tree decoded from `smb.dat`**.

## Running Locally

Open [`web/index.html`](web/index.html) via any local static server (required for ES modules), for example:

```bash
# From D:\legacy
npx serve .
# Then open http://localhost:3000/projects/winerate/web/index.html
```

## Running Tests

Requires Node.js v18+ (verified on Node v22.16):

```bash
node --test D:\legacy\projects\winerate\tests\winerate.test.mjs
node --check D:\legacy\projects\winerate\web\engine.js
node --check D:\legacy\projects\winerate\web\app.js
```

## Legacy Provenance

- `D:\legacy\turf\WineRate\winerate.java` — Original 1999 Java 1.1 AWT applet
- `D:\legacy\turf\WineRate\winerate.html` — Original 1997 tasting guide
- `D:\legacy\turf\octavian\cgi-ubin-data\smb.dat` — Binary MicroBartender ingredient tree
- `D:\legacy\turf\octavian\cgi-ubin-data\post-sc.txt` — Original event stocking guidance notes
