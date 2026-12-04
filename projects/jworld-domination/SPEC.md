# JWorld Domination — Technical Specification

> Modernized HTML5 Canvas Hex-Map Strategy Prototype based on Bernie Wieser's **JWorld Domination** design document (`D:\legacy\turf\octavian\jwd\jwd.html`, © 1999 Octavian Micro Development Inc.).

---

## 1. Overview & Heritage

JWorld Domination (JWD) was conceived in 1999 as the follow-up to *JSnakes!*, envisioned as a multi-faction hex-grid world-conquest strategy game featuring land, sea, and air warfare, wrapping worlds, optional darkness (fog of war), city production schedules, fuel range, and stealth submarines.

While only the design document and the **15 original pixel-art GIF sprites** survived in the legacy archive, this modernized implementation turns the full specification into a complete playable HTML5 hex-map conquest engine (`web/engine.js`) with an interactive command interface (`web/index.html`, `web/app.js`, `web/styles.css`) and automated unit tests (`tests/jwd.test.mjs`).

---

## 2. Hex Grid Geometry

- **Orientation**: Flat-topped hexagons with 6 cardinal directions matching `jwd.html`: **N, NE, SE, S, SW, NW**.
- **Coordinate System**: `odd-q` vertical offset coordinates `(col, row)` with exact cube-coordinate conversion `(x, y, z)` where `x = col`, `z = row - ((col - (col & 1)) >> 1)`, `y = -x - z`.
- **World Wrapping**: Horizontal east-west wraparound (`col mod cols`) enables continuous global navigation (*"you can sail around the world"*). Vertical poles clamp to `[0, rows - 1]`.
- **Distance & Pathfinding**: Exact cube-metric shortest distance across the horizontal seam + Dijkstra pathfinding respecting unit domain constraints and terrain movement costs.

---

## 3. Terrain Types (5 Original Sprites)

All base hex sprites are `19×11` pixel art; elevated terrain (`trees`, `mountains`, `city`) protrudes upward and is bottom-aligned on the hex footprint.

| Terrain | Sprite | Size | Passability & Cost | Defense Bonus | Special |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **Grass** | `grass.gif` | 19×11 | Land (1), Air (1) | +0% | Open ground |
| **Water** | `water.gif` | 19×11 | Naval (1), Air (1) | +0% | Open sea |
| **Trees** | `trees.gif` | 19×14 | Infantry (1), Armoured (2), Air (1) | +25% | Slows Armoured; obscures enemy airborne spotting |
| **Mountains** | `mountains.gif` | 19×17 | Air only (1) | — | Impassable to Land & Naval |
| **City** | `city.gif` | 19×18 | Land (1), Air (1), Naval (1 if seaside) | +35% | Produces units, repairs (+3 HP/turn), refuels units; seaside cities build naval units |

---

## 4. Unit Roster (9 Original Sprites)

| Class | Domain | Sprite | HP | Atk | Def | Move | Range | Cost (Turns) | Special Capabilities |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Infantry** | Land | `infantry.gif` | 10 | 4 | 4 | 2 | ∞ | 2 | Captures cities; unobstructed in Trees; loadable on Transport |
| **Artillery (Armoured)** | Land | `artillery.gif` | 12 | 7 | 5 | 3 | ∞ | 3 | Fast on Grass, slowed (cost 2) in Trees; strong vs Infantry |
| **Cruise Missile** | Air | `missile.gif` | 6 | 14 | 1 | 4 | 8 | 3 | Single-use high-damage strike; flies over Mountains/Water; refuels at City/Carrier |
| **Aircraft (Plane)** | Air | `plane.gif` | 10 | 6 | 4 | 5 | 12 | 4 | Long-range recon & strike; detects Stealth Submarines; refuels at City/Carrier |
| **Destroyer** | Naval | `destroyer.gif` | 12 | 6 | 5 | 4 | 20 | 4 | Anti-submarine specialist (1.8× vs Sub); detects Stealth Submarines |
| **Troop Transport** | Naval | `transport.gif` | 10 | 2 | 3 | 3 | 24 | 3 | Carries up to 2 Land units across water and unloads onto adjacent coast |
| **Submarine** | Naval | `sub.gif` | 10 | 8 | 4 | 3 | 22 | 4 | Stealth (hidden unless adjacent or spotted by Destroyer/Plane); 1.7× vs Capital Ships |
| **Aircraft Carrier** | Naval | `carrier.gif` | 16 | 3 | 7 | 2 | 28 | 6 | Mobile airfield: refuels friendly Planes & Missiles on same/adjacent hexes |
| **Warship** | Naval | `warship.gif` | 18 | 10 | 8 | 3 | 24 | 6 | Heavy naval & shore bombardment (`attackRange = 2`) against sea & land hexes |

*(Plus `jworld.gif` `246×162`, the original title emblem displayed in the Command HUD.)*

---

## 5. Combat, Fuel, Repair & Production

### Combat Resolution Matrix
- Damage scales from `attacker.atk * matchupMultiplier * (attacker.hp / attacker.maxHp)` tempered by defender's `def * (1 + terrainDefBonus)`.
- Key matchup multipliers:
  - `destroyer → sub`: **1.8×**
  - `sub → warship / carrier / transport`: **1.7×**
  - `missile → any`: **1.6×** (missile is expended on impact)
  - `plane → artillery / infantry / transport`: **1.35×**
  - `artillery → infantry`: **1.4×**
  - `warship → coastal land / naval`: **1.25×** (no land counterfire at range 2)
- Surviving defenders counterattack at 65% strength when within their own attack range and domain.

### City Capture & Production
- Moving an **Infantry** unit onto a neutral or undefended enemy city captures it immediately (or upon defeating the city's sole defender in melee).
- Each owned city increments its production meter by `+1` each turn and spawns the queued unit on completion (resetting progress to 0).
- Coastal (seaside) cities—those adjacent to at least one `water` hex—can produce all 9 unit types; inland cities produce Land & Air units.

### Fuel & Repair
- Airborne (`plane`, `missile`) and Naval units consume 1 fuel per hex moved.
- Starting a turn in (or adjacent to, for Carriers refuelling Air) a friendly City/Carrier restores full fuel.
- Units running out of fuel (`fuel <= 0`) away from a refuelling base are lost (matching *"When you run out of fuel, you die"*).
- Damaged units starting their turn inside a friendly city repair **+3 HP** (up to `maxHp`).

### Fog of War ("Darkness")
- Optional Darkness mode separates hexes into **Unexplored**, **Explored (Shroud)**, and **Visible** based on friendly unit vision radii and owned cities.
- Enemy `sub` units are invisible outside adjacent hexes unless within range of a friendly `destroyer` or `plane`.
- Enemy land units in `trees` are obscured from distant `plane` vision unless adjacent.

---

## 6. Map Presets & Victory Conditions

Three deterministic presets (seedable):
1. **Archipelago** (`20×14`): Island chains demanding amphibious transports, destroyers, carriers, and air strikes.
2. **Twin Continents** (`22×14`): East & West mainlands separated by an oceanic theater with strategic central islands.
3. **The Strait** (`20×14`): Narrow contested sea strait flanked by mountain passes and forested flanks.

**Victory**: Control **all cities** on the map, or **eliminate all enemy units and cities**.
