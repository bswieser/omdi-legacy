# JWorld Domination (Modernized HTML5 Hex Strategy)

A playable HTML5 Canvas hex-map world-conquest strategy game realizing Bernie Wieser's **1999 JWorld Domination** design specification using all **15 original legacy GIF sprites**.

## Features

- **All 15 Original Legacy GIF Sprites**: Crisp pixel-art rendering of `jworld.gif`, 5 terrain types (`grass`, `water`, `trees`, `mountains`, `city`), and all 9 unit classes (`infantry`, `artillery`, `missile`, `plane`, `destroyer`, `transport`, `sub`, `carrier`, `warship`) with faction color badges, HP bars, and fuel pips.
- **Flat-Topped Wrapping Hex Grid**: True 6-direction (`N, NE, SE, S, SW, NW`) hex geometry with east-west world wraparound and shortest-path terrain routing.
- **Combined-Arms Warfare**:
  - Land conquest (`Infantry` city capture + `Artillery` armoured breakthroughs)
  - Naval supremacy (`Destroyer` anti-sub, stealth `Submarine`, `Troop Transport` cargo embark/disembark, `Aircraft Carrier` mobile refueling, `Warship` 2-hex bombardment)
  - Air power (`Plane` recon & sub spotting, single-use `Cruise Missile` strikes)
- **City Production Inspector**: Click any owned city to switch production queues (coastal cities unlock all 5 naval ship classes).
- **Turn-Based + Auto-Tick Real-Time Mode**: Step turns manually against the AI commander or toggle Auto-Tick for continuous real-time strategy pacing, plus optional **Fog of War (Darkness)**.
- **3 Strategic Map Presets**: Archipelago, Twin Continents, and The Strait, with interactive global overview minimap and unit legend.

## Running Locally

Serve the repository root (or `web/`) with any static HTTP server:

```bash
npx serve D:\legacy
# Then open http://localhost:3000/projects/jworld-domination/web/index.html
```

## Running Tests

Requires Node.js v20+ (tested on Node v22.16):

```bash
node --test D:\legacy\projects\jworld-domination\tests\jwd.test.mjs
```

## Project Layout

```text
jworld-domination/
├── README.md
├── SPEC.md
├── tests/
│   └── jwd.test.mjs            # Node built-in test suite
└── web/
    ├── index.html              # Tactical Command UI
    ├── styles.css              # Dark command-room styling
    ├── engine.js               # Pure ES module hex grid, combat, cities, fog, AI
    ├── app.js                  # HTML5 Canvas hex renderer, minimap, input, audio
    └── assets/
        └── sprites/            # All 15 original 1999 JWD GIF sprites
```

See [SPEC.md](./SPEC.md) for the complete ruleset and combat tables.
