# JSnakes! (Modernized HTML5 Edition)

A faithful browser modernization of **JSnakes! (1998)** by Bernie Wieser (Octavian Micro Development Inc.), preserving all **11 original ASCII `.map` arenas**, both original 16×16 GIF sprite packs (**Classic Garden** & **Tron Cycles**), the 8 named snakes (**Blue, Red, Mojo, Pinky, Sky, Goldy, Sunny, Hanky**), Evil Happies, and authentic fruit-growth/garden-exit scoring.

## Features

- **All 11 Original Legacy Maps**: Arena, Cross, Open Box, Box Cross, Slots, The X, Narrow, Hole, Grids, Wild (25×25), plus WIERD (35×35).
- **Dual Legacy Sprite Themes**: Instant live toggle between **Classic JSnakes** (`web/assets/images/`) and **Tron Cycles** (`web/assets/cycles/`) using the real 1998 GIF sprites with crisp pixel-art rendering and canvas fallback.
- **Flexible Game Modes**:
  - **1P vs AI Bots** (1–7 lookahead AI snakes)
  - **Local 2P + AI Bots** (P1: WASD / Z-X turn, P2: Arrow Keys)
  - **AI Spectator / Demo** (watch up to 8 bots battle!)
- **Authentic Mechanics**: Limes (+2), Cherries (+4), Plums (+6), Apples (+8), roaming diagonal-bouncing Evil Happies, grey dead-snake corpses, +1/segment exit scoring, +10 first-out bonus, −5 early-exit penalty, and +5 coil-bonk bonus.
- **Arcade Polish**: WebAudio retro synthesized SFX toggle, adjustable game speed (Slow / Classic 250ms / Fast / Turbo), live scoreboard & event feed, pause/restart, and touch/mouse D-pad.

## Running Locally

Serve the repository root (or `web/`) with any static HTTP server:

```bash
npx serve D:\legacy
# Then open http://localhost:3000/projects/jsnakes/web/index.html
```

## Running Tests

Requires Node.js v20+ (tested on Node v22.16):

```bash
node --test D:\legacy\projects\jsnakes\tests\jsnakes.test.mjs
```

## Project Layout

```text
jsnakes/
├── README.md
├── SPEC.md
├── tests/
│   └── jsnakes.test.mjs        # Node built-in test suite
└── web/
    ├── index.html              # Arcade UI & Canvas viewport
    ├── styles.css              # Retro-modern styling
    ├── engine.js               # Pure ES module simulation + map parser + AI
    ├── maps-data.js            # Bundled copy of all 11 maps for zero-fetch fallback
    ├── app.js                  # Canvas renderer, sprite loader, audio, input
    └── assets/
        ├── maps/               # 11 original .map files + maps.json index
        ├── images/             # 142 Classic JSnakes 16x16 GIF sprites
        └── cycles/             # 142 Tron Cycles 16x16 GIF sprites
```

See [SPEC.md](./SPEC.md) for the complete technical reference derived from the legacy Java source.
