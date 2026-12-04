# JSnakes — Technical Specification

> Modernized HTML5 Canvas & ES Module port of **JSnakes! v0.6b1** (1998) by Bernie Wieser (Octavian Micro Development Inc.).  
> Grounded in legacy sources under `D:\legacy\turf\omdi\JSnakes\` and `D:\legacy\turf\octavian\jsnake\jstech.html`.

---

## 1. Overview & Architecture

Original JSnakes (1998) was a Java 1.1 client/server TCP multiplayer garden-snake arcade game supporting up to **8 simultaneous players** across 11 ASCII-defined maps and two swappable 16×16 GIF sprite themes (**Classic Garden** and **Tron Cycles**).

This modernized version preserves the exact grid encoding, map file grammar, segment geometry tables, Evil Happy bounce physics, scoring rules, and original 16×16 GIF sprite sets inside a zero-dependency ES module simulation (`web/engine.js`) paired with an interactive HTML5 Canvas frontend (`web/index.html`, `web/app.js`, `web/styles.css`) and local human/AI multiplayer.

---

## 2. The Cast (8 Snakes)

Defined in `Server/SnakeGame.java` (`SnakeNames[]`) and `octavian/jsnake/jsnake.html`:

| Slot (1–8) | Base Tile Hex | Name | Accent Color | Sprite Prefix |
| :---: | :---: | :--- | :--- | :--- |
| 1 | `0x10` | **Blue** | `#3b82f6` | `s1*.gif` |
| 2 | `0x20` | **Red** | `#ef4444` | `s2*.gif` |
| 3 | `0x30` | **Mojo** | `#22c55e` | `s3*.gif` |
| 4 | `0x40` | **Pinky** | `#ec4899` | `s4*.gif` |
| 5 | `0x50` | **Sky** | `#38bdf8` | `s5*.gif` |
| 6 | `0x60` | **Goldy** | `#eab308` | `s6*.gif` |
| 7 | `0x70` | **Sunny** | `#fb923c` | `s7*.gif` |
| 8 | `0x80` | **Hanky** (*Mr. Hanky*) | `#a16207` | `s8*.gif` |
| Dead | `0x90` | *(Dead Snake)* | `#94a3b8` | `dead*.gif` |

---

## 3. Binary Tile Encoding (`GameGrid`)

The grid maintains two `rows × cols` byte layers: `bgMap` (static background grass/floor tiles) and `fgMap` (dynamic foreground entities).

| Hex Range | Meaning | Classic GIF (`images/`) | Tron Cycles GIF (`cycles/`) |
| :--- | :--- | :--- | :--- |
| `0x00–0x03` | Grass / Floor variants (weighted distribution) | `grass1.gif`–`grass4.gif` | `bg1.gif`–`bg4.gif` |
| `0x04–0x07` | Rock / Wall obstacles (weighted distribution) | `rock1.gif`–`rock4.gif` | `wall1.gif`–`wall4.gif` |
| `0x08` | Lime (+2 tail growth delay) | `lime.gif` | `pp1.gif` |
| `0x09` | Cherries (+4 tail growth delay) | `cherries.gif` | `pp2.gif` |
| `0x0A` | Plum (+6 tail growth delay) | `plum.gif` | `pp3.gif` |
| `0x0B` | Apple (+8 tail growth delay) | `apple.gif` | `pp4.gif` |
| `0x0C–0x0F` | Evil Happy / Killer drone (4 animation frames) | `happy1.gif`–`happy4.gif` | `kill1.gif`–`kill4.gif` |
| `0x10–0x8F` | Live Snakes 1–8 (`(id << 4) + seg`) | `s{id}{seg+1}.gif` | `s{id}{seg+1}.gif` |
| `0x90–0x9F` | Dead Snake (`0x90 + seg`) | `dead{seg+1}.gif` | `dead{seg+1}.gif` |

### Segment Sub-indices (`seg`, 0x0–0xD)

Matches `GameGrid.java` and `JSnakeClient.cfg` (`SNAKE{id}{seg+1}`):

- **Heads (`0–3`)**: `0` = North (`s*1`), `1` = West (`s*2`), `2` = East (`s*3`), `3` = South (`s*4`)
- **Bends (`4–7`)**: `4` = bottom-right (`s*5`), `5` = bottom-left (`s*6`), `6` = top-right (`s*7`), `7` = top-left (`s*8`)
- **Straight Joints (`8–9`)**: `8` = horizontal (`s*9`), `9` = vertical (`s*10`)
- **Tails (`0xA–0xD`)**: `0xA` = North (`s*11`), `0xB` = West (`s*12`), `0xC` = East (`s*13`), `0xD` = South (`s*14`)

### Direction & Transition Tables

Directions are 1-indexed (`NORTH=1, EAST=2, WEST=3, SOUTH=4`) so opposing directions satisfy `oldDir === 5 - newDir`, and negative direction bytes encode snake death on the wire.

- `directionToHead`: `[0, 2, 1, 3]`
- `directionToTail`: `[0xA, 0xC, 0xB, 0xD]`
- `directionToFrames[curDir-1][newDir-1]`: maps `(curDir, newDir)` to body segment (`4..9`, `0` invalid reverse)
- `turnToDirection[curDir-1][turn-1]`: relative left (`1`) / right (`2`) steering
- `segmentDirToDir[seg-4][curDir-1]`: lets tails (and death-grey traversal) follow body bends without storing a separate coordinate deque

---

## 4. `.map` File Format

From `Server/GameMap.java` and `jstech.html`:

- Naming convention: `<level>-<rows>x<cols>.map`
- `#` starts a line comment.
- Header directives (case-insensitive):
  - `LIMES <count> [probability%]`
  - `CHERRIES <count> [probability%]`
  - `PLUMS <count> [probability%]`
  - `APPLES <count> [probability%]`
  - `HAPPY <count> [probability%]`
- Grid block:
  - `BEGIN "<Map Name>"`
  - `rows` quoted ASCII lines of length `cols`
  - `END`
- Map tokens:
  - `' '` — open grass
  - `'*'` — rock/wall obstacle
  - `'1'..'8'` — snake spawn positions (must lie on a border; initial direction points inward, tail initializes 2 cells offscreen behind head)
  - `'L'`, `'C'`, `'P'`, `'A'` — fixed fruit placements
  - `'H'` — fixed Evil Happy placement
- Random placement (`GameMap.Place`): for each item `0..count-1`, if `rand(0..99) < prob`, probe up to 256 random interior tiles `(1..cols-2, 1..rows-2)` for `' '`.

### Included Legacy Maps (11)

1. `1-25x25.map` — **Arena** (25×25, includes fixed Happy)
2. `2-25x25.map` — **Cross** (25×25)
3. `3-25x25.map` — **Open Box** (25×25)
4. `4-25x25.map` — **Box Cross** (25×25)
5. `5-25x25.map` — **Slots** (25×25)
6. `6-25x25.map` — **The X** (25×25, fixed fruit)
7. `7-25x25.map` — **Narrow** (25×25, fixed fruit)
8. `8-25x25.map` — **Hole** (25×25, fixed fruit)
9. `9-25x25.map` — **Grids** (25×25)
10. `10-25x25.map` — **Wild** (25×25)
11. `1-35x35.map` — **WIERD** (35×35)

---

## 5. Deterministic Tick Loop & Rules

Default server cycle was `250 ms` (4 ticks/s), configurable down to `100–125 ms`.

Each deterministic tick executes in strict order:

1. **Input & AI Steering**: Validate player cardinal/relative turn requests (`validNewDirection`) and run lookahead AI for bot snakes.
2. **Tail Advance (`applyTail`)**:
   - If `tail.delay > 0`, decrement `delay` (snake grows without erasing tail).
   - Otherwise erase previous on-grid tail cell, step tail forward, follow `segmentDirToDir`, and draw new tail sprite.
   - If the snake's head has already exited the garden (`heads[i] === null`), each tail segment sliding out awards **+1 point** (`SnakeGame.java`).
   - Once the tail steps offscreen, `tails[i] = null`.
3. **Head Advance (`applyHead`)**:
   - Replace current head tile with connecting bend/straight segment (`directionToFrames`).
   - Step head forward.
   - **Offscreen exit**: Snake leaves the garden (`heads[i] = null`).
     - If `fruitCount > 0`: **−5 points** early-exit penalty.
     - Else if `firstSnake === 0`: set `firstSnake = snakeId` and award **+10 points** first-exit bonus.
   - **Fruit consumption**: Add tail delay (`+2` Lime, `+4` Cherries, `+6` Plum, `+8` Apple) and decrement `fruitCount`.
   - **Collision**: Hitting a rock, another snake, own body, or a dead snake kills the snake (`killSnakeDead`), converting all its segments to `0x90..0x9D` grey dead tiles (which remain as obstacles for the rest of the round). If the fatal tile belongs to another living snake, that snake earns a **+5 point coil-bonk bonus**.
4. **Evil Happy Advance (`applyHappy`)**:
   - Happies float above the foreground layer and move diagonally (`1=NE, 2=SE, 3=NW, 4=SW`) using the 32-entry 5-neighbor reflection lookup tables (`dNEtab`, `dSEtab`, `dSWtab`, `dNWtab`).
   - *Historical Bug Fix*: `GameGrid.java:538` had a swapped coordinate typo `pack(..., y, x+1, ...)` in the SE reflection branch; this implementation corrects it to `x+1, y`.
   - Happies pass over grass and fruit, bounce off rocks/bodies/dead snakes/borders, and **instantly kill** any snake whose head occupies their destination cell.
5. **Round End**: When every active snake has either died or fully exited (`heads[i] === null && tails[i] === null`), the round concludes and the highest-scoring snake wins.

---

## 6. Legacy TCP Protocol (`SnakeCommand.java`)

For archival reference, the 1998 server/client wire protocol used signed command bytes over TCP port `2000`:

| Byte | Constant | Payload |
| :---: | :--- | :--- |
| `-1` | `MESSAGE` | Gazebo chat / command (`go`, `..version`, `..tickle`, `..credits`) |
| `-2` | `GAME_START` | `seed (i16)`, `playerMask (u8)`, `scores[8] (8×i16)`, `level`, `levels`, `rows`, `cols`, `mapBytes` |
| `-3` | `GAME_WAIT` | `countdownSeconds (u8)` |
| `-4` | `GAME_MOVE` | Server: `tick (u8)`, `moveCount (u8)`, `moveCount × (snakeId, dirOrNegDeathDir)`. Client: `playerIdx`, `dir (1..4) or turn (5..6)` |
| `-5` | `GAME_END` | `playerMask (u8)`, `finalScores[8] (8×i16)` |
| `-6` | `DISCONNECT` | Graceful disconnect |
