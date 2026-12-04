/**
 * JSnakes! Core Game Engine (ES Module)
 * Faithful modernization of Bernie Wieser's 1998 Java GameGrid, GameMap & SnakeGame.
 */

export const NORTH = 1;
export const EAST = 2;
export const WEST = 3;
export const SOUTH = 4;

export const TURN_LEFT = 1;
export const TURN_RIGHT = 2;

export const B_GRASS = 0x00;
export const B_ROCK = 0x04;
export const B_FRUIT = 0x08;
export const B_LIME = 0x08;
export const B_CHERRIES = 0x09;
export const B_PLUM = 0x0a;
export const B_APPLE = 0x0b;
export const B_HAPPY = 0x0c;
export const B_DEAD = 0x90;

export const FRUIT_DELAY = {
  [B_LIME]: 2,
  [B_CHERRIES]: 4,
  [B_PLUM]: 6,
  [B_APPLE]: 8,
};

export const FRUIT_NAMES = {
  [B_LIME]: 'Lime',
  [B_CHERRIES]: 'Cherries',
  [B_PLUM]: 'Plum',
  [B_APPLE]: 'Apple',
};

export const SNAKE_ROSTER = [
  { id: 1, name: 'Blue', color: '#3b82f6', bg: 'rgba(59,130,246,0.16)' },
  { id: 2, name: 'Red', color: '#ef4444', bg: 'rgba(239,68,68,0.16)' },
  { id: 3, name: 'Mojo', color: '#22c55e', bg: 'rgba(34,197,94,0.16)' },
  { id: 4, name: 'Pinky', color: '#ec4899', bg: 'rgba(236,72,153,0.16)' },
  { id: 5, name: 'Sky', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' },
  { id: 6, name: 'Goldy', color: '#eab308', bg: 'rgba(234,179,8,0.16)' },
  { id: 7, name: 'Sunny', color: '#fb923c', bg: 'rgba(251,146,60,0.16)' },
  { id: 8, name: 'Hanky', color: '#c084fc', bg: 'rgba(192,132,252,0.16)' },
];

// Exact segment lookup tables from Common/GameGrid.java
const DTF_MAP = [
  /* N */ [0x9, 0x4, 0x5, 0x0],
  /* E */ [0x7, 0x8, 0x0, 0x5],
  /* W */ [0x6, 0x0, 0x8, 0x4],
  /* S */ [0x0, 0x6, 0x7, 0x9],
];

const DTH_MAP = [0, 2, 1, 3];
const DTT_MAP = [0xa, 0xc, 0xb, 0xd];

const TTD_MAP = [
  /* N */ [WEST, EAST],
  /* E */ [NORTH, SOUTH],
  /* W */ [SOUTH, NORTH],
  /* S */ [EAST, WEST],
];

const DS_MAP = [
  [EAST, 0, SOUTH, 0],
  [WEST, SOUTH, 0, 0],
  [0, 0, NORTH, EAST],
  [0, NORTH, 0, WEST],
  [0, EAST, WEST, 0],
  [NORTH, 0, 0, SOUTH],
];

// Exact 5-neighbor reflection lookup tables for Evil Happy diagonal motion
const D_NE_TAB = [1, 4, 1, 2, 1, 3, 4, 4, 1, 2, 1, 2, 1, 4, 4, 4, 1, 3, 1, 4, 3, 3, 4, 4, 1, 1, 1, 4, 1, 4, 4, 4];
const D_SE_TAB = [2, 3, 2, 1, 2, 4, 3, 3, 2, 1, 2, 1, 2, 3, 3, 3, 2, 4, 2, 3, 4, 4, 3, 3, 2, 2, 2, 3, 2, 3, 3, 3];
const D_SW_TAB = [4, 1, 4, 3, 4, 2, 1, 1, 4, 3, 4, 3, 4, 1, 1, 1, 4, 2, 4, 1, 2, 2, 1, 1, 4, 4, 4, 1, 4, 1, 1, 1];
const D_NW_TAB = [3, 2, 3, 4, 3, 1, 2, 2, 3, 4, 3, 4, 3, 2, 2, 2, 3, 1, 3, 2, 1, 1, 2, 2, 3, 3, 3, 2, 3, 2, 2, 2];

export const DIR_DELTA = {
  [NORTH]: { dx: 0, dy: -1 },
  [EAST]: { dx: 1, dy: 0 },
  [WEST]: { dx: -1, dy: 0 },
  [SOUTH]: { dx: 0, dy: 1 },
};

export const HAPPY_DELTA = {
  1: { dx: 1, dy: -1 }, // NE
  2: { dx: 1, dy: 1 },  // SE
  3: { dx: -1, dy: -1 }, // NW
  4: { dx: -1, dy: 1 }, // SW
};

export function directionToFrames(curDir, newDir) {
  return DTF_MAP[curDir - 1][newDir - 1];
}

export function directionToHead(curDir) {
  return DTH_MAP[curDir - 1];
}

export function directionToTail(curDir) {
  return DTT_MAP[curDir - 1];
}

export function turnToDirection(curDir, turn) {
  return TTD_MAP[curDir - 1][turn - 1];
}

export function segmentDirToDir(curSeg, curDir) {
  if (curSeg < 4 || curSeg > 9) return 0;
  return DS_MAP[curSeg - 4][curDir - 1];
}

export function validNewDirection(oldd, newd) {
  return newd >= 1 && newd <= 4 && newd !== oldd && oldd !== 5 - newd;
}

/**
 * Deterministic Mulberry32 PRNG.
 */
export function createRng(seed = 1998) {
  let a = (seed >>> 0) || 1;
  return {
    next() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    nextInt(max) {
      return Math.floor(this.next() * max);
    },
  };
}

/**
 * Parse a legacy JSnakes ASCII `.map` file.
 */
export function parseMapText(rawText) {
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const config = {
    name: 'Untitled',
    limes: { count: 0, prob: 100 },
    cherries: { count: 0, prob: 100 },
    plums: { count: 0, prob: 100 },
    apples: { count: 0, prob: 100 },
    happy: { count: 0, prob: 100 },
  };
  const gridLines = [];
  let inGrid = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (inGrid) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (/^end\b/i.test(trimmed)) {
        inGrid = false;
        break;
      }
      const match = rawLine.match(/"([^"]*)"/);
      if (!match) {
        throw new Error(`Expected quoted map row at line ${i + 1}: ${rawLine}`);
      }
      gridLines.push(match[1]);
      continue;
    }

    // Strip # comments outside quotes
    const noComment = rawLine.replace(/#.*$/, '').trim();
    if (!noComment) continue;

    const beginMatch = noComment.match(/^begin\s+"([^"]+)"/i);
    if (beginMatch) {
      config.name = beginMatch[1];
      inGrid = true;
      continue;
    }

    const parts = noComment.split(/\s+/);
    const key = parts[0].toLowerCase();
    if (key in config && key !== 'name') {
      const count = Number.parseInt(parts[1], 10);
      const prob = parts.length >= 3 ? Number.parseInt(parts[2], 10) : 100;
      if (Number.isNaN(count) || Number.isNaN(prob)) {
        throw new Error(`Invalid numeric directive at line ${i + 1}: ${rawLine}`);
      }
      config[key] = { count, prob };
    }
  }

  if (gridLines.length === 0) {
    throw new Error('Map contains no grid rows between BEGIN and END');
  }

  const rows = gridLines.length;
  const cols = gridLines[0].length;
  const spawns = {};
  const fixedFruits = [];
  const fixedHappies = [];

  for (let r = 0; r < rows; r++) {
    if (gridLines[r].length !== cols) {
      throw new Error(`Row ${r} has length ${gridLines[r].length}, expected ${cols}`);
    }
    for (let c = 0; c < cols; c++) {
      const ch = gridLines[r][c];
      if (ch >= '1' && ch <= '8') {
        spawns[Number(ch)] = { x: c, y: r };
      } else if (ch === 'L' || ch === 'C' || ch === 'P' || ch === 'A') {
        fixedFruits.push({ type: ch, x: c, y: r });
      } else if (ch === 'H') {
        fixedHappies.push({ x: c, y: r });
      } else if (ch !== ' ' && ch !== '*') {
        throw new Error(`Unknown map token '${ch}' at (${c},${r})`);
      }
    }
  }

  return {
    name: config.name,
    rows,
    cols,
    config,
    gridLines,
    spawns,
    fixedFruits,
    fixedHappies,
  };
}

function weightedIndex(rng, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  let pick = rng.nextInt(total);
  for (let i = 0; i < weights.length; i++) {
    if (pick < weights[i]) return i;
    pick -= weights[i];
  }
  return weights.length - 1;
}

/**
 * Main JSnakes Simulation Engine
 */
export class JSnakesEngine {
  /**
   * @param {object} parsedMap Result of parseMapText()
   * @param {object} options
   * @param {number} [options.seed=1998]
   * @param {number[]} [options.activeSnakes=[1,2,3,4]] 1-based snake IDs (1..8)
   * @param {number[]} [options.humanSnakes=[1]] 1-based snake IDs controlled by humans
   * @param {number} [options.extraHappies=0] Optional bonus Evil Happies
   * @param {number[]} [options.cumulativeScores] Carry-over scores across rounds
   */
  constructor(parsedMap, options = {}) {
    this.map = parsedMap;
    this.rows = parsedMap.rows;
    this.cols = parsedMap.cols;
    this.seed = options.seed ?? 1998;
    this.rng = createRng(this.seed);

    const availableIds = Object.keys(parsedMap.spawns)
      .map(Number)
      .sort((a, b) => a - b);
    const requested = options.activeSnakes ?? availableIds;
    this.activeIds = requested.filter((id) => parsedMap.spawns[id]);
    this.activeMask = 0;
    for (const id of this.activeIds) {
      this.activeMask |= 1 << (id - 1);
    }

    this.humanSet = new Set(options.humanSnakes ?? [1]);
    this.extraHappies = options.extraHappies ?? 0;

    this.bgMap = new Uint8Array(this.rows * this.cols);
    this.fgMap = new Uint8Array(this.rows * this.cols);

    this.heads = new Array(8).fill(null);
    this.tails = new Array(8).fill(null);
    this.happies = [];
    this.pendingDirs = new Array(8).fill(0);

    this.roundScores = new Int32Array(8);
    this.totalScores = new Int32Array(8);
    if (options.cumulativeScores) {
      for (let i = 0; i < 8; i++) this.totalScores[i] = options.cumulativeScores[i] || 0;
    }
    this.lengths = new Int32Array(8);
    this.fruitsEaten = new Int32Array(8);
    this.kills = new Int32Array(8);
    this.status = new Array(8).fill('inactive'); // 'inactive' | 'alive' | 'exiting' | 'exited' | 'dead'

    this.fruitCount = 0;
    this.initialFruitCount = 0;
    this.firstSnake = 0;
    this.tickCount = 0;
    this.roundOver = false;
    this.winnerId = 0;
    this.events = [];

    this._initGrid();
  }

  _initGrid() {
    // 1. Copy ASCII map into mutable char array and place probabilistic items
    const chars = new Array(this.rows * this.cols);
    for (let r = 0; r < this.rows; r++) {
      const line = this.map.gridLines[r];
      for (let c = 0; c < this.cols; c++) {
        chars[r * this.cols + c] = line[c];
      }
    }

    const place = (ch, count, prob) => {
      for (let i = 0; i < count; i++) {
        if (this.rng.nextInt(100) < prob) {
          for (let probe = 0; probe < 256; probe++) {
            const x = 1 + this.rng.nextInt(Math.max(1, this.cols - 2));
            const y = 1 + this.rng.nextInt(Math.max(1, this.rows - 2));
            const idx = y * this.cols + x;
            if (chars[idx] === ' ') {
              chars[idx] = ch;
              break;
            }
          }
        }
      }
    };

    const cfg = this.map.config;
    place('L', cfg.limes.count, cfg.limes.prob);
    place('C', cfg.cherries.count, cfg.cherries.prob);
    place('P', cfg.plums.count, cfg.plums.prob);
    place('A', cfg.apples.count, cfg.apples.prob);
    place('H', cfg.happy.count + this.extraHappies, cfg.happy.count > 0 ? cfg.happy.prob : 100);

    // 2. Populate bgMap, fgMap, snakes, and happies (matching GameGrid constructor)
    const grassWeights = [60, 20, 15, 5];
    const rockWeights = [40, 30, 20, 10];

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        this.bgMap[idx] = B_GRASS + weightedIndex(this.rng, grassWeights);
        const ch = chars[idx];
        switch (ch) {
          case ' ':
            this.fgMap[idx] = 0;
            break;
          case '*':
            this.fgMap[idx] = B_ROCK + weightedIndex(this.rng, rockWeights);
            break;
          case 'L':
            this.fgMap[idx] = B_LIME;
            this.fruitCount++;
            break;
          case 'C':
            this.fgMap[idx] = B_CHERRIES;
            this.fruitCount++;
            break;
          case 'P':
            this.fgMap[idx] = B_PLUM;
            this.fruitCount++;
            break;
          case 'A':
            this.fgMap[idx] = B_APPLE;
            this.fruitCount++;
            break;
          case 'H':
            this.fgMap[idx] = 0;
            this.happies.push({
              frame: 0,
              x: c,
              y: r,
              direction: 1 + this.rng.nextInt(4),
            });
            break;
          default: {
            if (ch >= '1' && ch <= '8') {
              const actor = Number(ch);
              const pIdx = actor - 1;
              if ((this.activeMask & (1 << pIdx)) === 0) {
                this.fgMap[idx] = 0;
                break;
              }
              let dir;
              let c2 = c;
              let r2 = r;
              if (c === 0) {
                dir = EAST;
                c2 = -2;
              } else if (c === this.cols - 1) {
                dir = WEST;
                c2 = this.cols + 1;
              } else if (r === 0) {
                dir = SOUTH;
                r2 = -2;
              } else if (r === this.rows - 1) {
                dir = NORTH;
                r2 = this.rows + 1;
              } else {
                // Interior fallback spawn (not standard, face east)
                dir = EAST;
                c2 = c - 2;
              }
              this.heads[pIdx] = {
                whom: actor,
                x: c,
                y: r,
                direction: dir,
                newDirection: dir,
              };
              this.tails[pIdx] = {
                whom: actor,
                x: c2,
                y: r2,
                direction: dir,
                delay: 0,
              };
              this.lengths[pIdx] = 3;
              this.status[pIdx] = 'alive';
              this.fgMap[idx] = actor * 0x10 + directionToHead(dir);
            }
            break;
          }
        }
      }
    }
    this.initialFruitCount = this.fruitCount;
  }

  xyToIndex(x, y) {
    return y * this.cols + x;
  }

  isOffscreen(x, y) {
    return x < 0 || y < 0 || x >= this.cols || y >= this.rows;
  }

  getFg(x, y) {
    if (this.isOffscreen(x, y)) return B_ROCK;
    return this.fgMap[y * this.cols + x];
  }

  setFg(val, x, y) {
    if (!this.isOffscreen(x, y)) {
      this.fgMap[y * this.cols + x] = val;
    }
  }

  getBg(x, y) {
    if (this.isOffscreen(x, y)) return 0;
    return this.bgMap[y * this.cols + x];
  }

  /**
   * Queue a cardinal direction (1..4) for snakeId (1..8).
   */
  setDirection(snakeId, dir) {
    const idx = snakeId - 1;
    const h = this.heads[idx];
    if (!h) return false;
    if (validNewDirection(h.direction, dir)) {
      this.pendingDirs[idx] = dir;
      return true;
    }
    return false;
  }

  /**
   * Queue a relative turn (TURN_LEFT=1, TURN_RIGHT=2) for snakeId (1..8).
   */
  turnSnake(snakeId, turn) {
    const idx = snakeId - 1;
    const h = this.heads[idx];
    if (!h) return false;
    const baseDir = this.pendingDirs[idx] || h.direction;
    const nextDir = turnToDirection(baseDir, turn);
    return this.setDirection(snakeId, nextDir);
  }

  _addScore(idx, delta) {
    this.roundScores[idx] += delta;
    this.totalScores[idx] += delta;
  }

  _killSnakeDead(idx, reason = 'collision', killerIdx = -1) {
    const t = this.tails[idx];
    const h = this.heads[idx];
    if (!t && !h) return;

    this.tails[idx] = null;
    this.heads[idx] = null;
    this.status[idx] = 'dead';

    const snakeBase = (idx + 1) * 0x10;

    if (t) {
      let cx = t.x;
      let cy = t.y;
      let cdir = t.direction;

      // Advance tail onto the grid if it started offscreen during first 2 ticks
      let steps = 0;
      while (this.isOffscreen(cx, cy) && steps < 4) {
        const d = DIR_DELTA[cdir];
        cx += d.dx;
        cy += d.dy;
        steps++;
      }

      if (!this.isOffscreen(cx, cy)) {
        const curTile = this.getFg(cx, cy);
        const curSeg = curTile - snakeBase;
        if (curSeg >= 0 && curSeg <= 0xd) {
          this.setFg(B_DEAD + curSeg, cx, cy);
          if (curSeg >= 4 && curSeg <= 9) {
            cdir = segmentDirToDir(curSeg, cdir);
          }
        }
      }

      let safety = this.rows * this.cols;
      while (cdir >= 1 && safety-- > 0) {
        const d = DIR_DELTA[cdir];
        cx += d.dx;
        cy += d.dy;
        if (this.isOffscreen(cx, cy)) break;
        const seg = this.getFg(cx, cy) - snakeBase;
        if (seg < 0 || seg > 0xd) break;
        this.setFg(B_DEAD + seg, cx, cy);
        if (seg >= 0 && seg <= 3) break; // reached head
        cdir = segmentDirToDir(seg, cdir);
      }
    }

    // Defensive sweep in case any stray segment of this snake remains on fgMap
    for (let i = 0; i < this.fgMap.length; i++) {
      const v = this.fgMap[i];
      if (v >= snakeBase && v <= snakeBase + 0xf) {
        this.fgMap[i] = B_DEAD + (v & 0xf);
      }
    }

    if (killerIdx >= 0 && killerIdx !== idx && this.status[killerIdx] === 'alive') {
      this.kills[killerIdx] += 1;
      this._addScore(killerIdx, 5);
      this.events.push({
        type: 'coil_bonk',
        tick: this.tickCount,
        victimId: idx + 1,
        killerId: killerIdx + 1,
        text: `${SNAKE_ROSTER[idx].name} bonked on ${SNAKE_ROSTER[killerIdx].name}'s coils (+5)`,
      });
    } else {
      this.events.push({
        type: reason === 'happy' ? 'happy_kill' : 'die',
        tick: this.tickCount,
        snakeId: idx + 1,
        text:
          reason === 'happy'
            ? `${SNAKE_ROSTER[idx].name} was zapped by Evil Happy!`
            : `${SNAKE_ROSTER[idx].name} crashed!`,
      });
    }
  }

  _applyTail(t) {
    const oldx = t.x;
    const oldy = t.y;
    const snakeBase = t.whom * 0x10;
    const wasOff = this.isOffscreen(oldx, oldy);

    if (t.delay > 0) {
      t.delay -= 1;
      return false;
    }

    const d = DIR_DELTA[t.direction];
    t.x += d.dx;
    t.y += d.dy;

    let leftStage = false;
    if (!wasOff) {
      this.setFg(0, oldx, oldy);
      leftStage = true;
    }

    if (!this.isOffscreen(t.x, t.y)) {
      const seg = this.getFg(t.x, t.y) - snakeBase;
      if (seg >= 4 && seg <= 9) {
        const nextDir = segmentDirToDir(seg, t.direction);
        if (nextDir >= 1) t.direction = nextDir;
      }
      this.setFg(snakeBase + directionToTail(t.direction), t.x, t.y);
      leftStage = false;
    }

    return leftStage;
  }

  _applyHead(h) {
    const idx = h.whom - 1;
    const snakeBase = h.whom * 0x10;

    // Paint body segment at previous head position
    this.setFg(snakeBase + directionToFrames(h.direction, h.newDirection), h.x, h.y);

    const d = DIR_DELTA[h.newDirection];
    h.x += d.dx;
    h.y += d.dy;
    h.direction = h.newDirection;

    // Offscreen exit
    if (this.isOffscreen(h.x, h.y)) {
      this.heads[idx] = null;
      this.status[idx] = 'exiting';
      this._addScore(idx, 1); // +1 for head segment leaving garden
      if (this.fruitCount > 0) {
        this._addScore(idx, -5);
        this.events.push({
          type: 'exit_penalty',
          tick: this.tickCount,
          snakeId: h.whom,
          text: `${SNAKE_ROSTER[idx].name} left early (−5)`,
        });
      } else if (this.firstSnake === 0) {
        this.firstSnake = h.whom;
        this._addScore(idx, 10);
        this.events.push({
          type: 'exit_bonus',
          tick: this.tickCount,
          snakeId: h.whom,
          text: `${SNAKE_ROSTER[idx].name} escaped first! (+10)`,
        });
      } else {
        this.events.push({
          type: 'exit',
          tick: this.tickCount,
          snakeId: h.whom,
          text: `${SNAKE_ROSTER[idx].name} escaped the garden`,
        });
      }
      return true;
    }

    // Check if stepping directly onto an Evil Happy
    for (const happy of this.happies) {
      if (happy.x === h.x && happy.y === h.y) {
        this._killSnakeDead(idx, 'happy');
        return false;
      }
    }

    const tile = this.getFg(h.x, h.y);
    if (tile >= B_GRASS && tile <= 3) {
      // Open grass
    } else if (tile >= B_LIME && tile <= B_APPLE) {
      const delay = FRUIT_DELAY[tile];
      this.tails[idx].delay += delay;
      this.lengths[idx] += delay;
      this.fruitsEaten[idx] += 1;
      this.fruitCount = Math.max(0, this.fruitCount - 1);
      this.events.push({
        type: tile === B_APPLE ? 'apple' : 'eat',
        tick: this.tickCount,
        snakeId: h.whom,
        fruit: FRUIT_NAMES[tile],
        growth: delay,
        text: `${SNAKE_ROSTER[idx].name} ate ${FRUIT_NAMES[tile]} (+${delay})`,
      });
    } else {
      // Collision with rock, snake, or dead snake
      let killerIdx = -1;
      if (tile >= 0x10 && tile < 0x90) {
        killerIdx = (tile >> 4) - 1;
      }
      this._killSnakeDead(idx, 'collision', killerIdx);
      return false;
    }

    this.setFg(snakeBase + directionToHead(h.direction), h.x, h.y);
    return false;
  }

  _happyPassableBit(x, y) {
    if (this.isOffscreen(x, y)) return 1;
    const b = this.getFg(x, y);
    if ((b >= 0 && b <= 3) || (b >= B_LIME && b <= B_APPLE)) return 0;
    if (b >= 0x10 && b < 0x90 && (b & 0xf) <= 3) return 0; // snake heads are passable (& lethal!)
    return 1;
  }

  _packHappy(x1, y1, x2, y2, x3, y3, x4, y4, x5, y5) {
    return (
      this._happyPassableBit(x1, y1) |
      (this._happyPassableBit(x2, y2) << 1) |
      (this._happyPassableBit(x3, y3) << 2) |
      (this._happyPassableBit(x4, y4) << 3) |
      (this._happyPassableBit(x5, y5) << 4)
    );
  }

  _applyHappy(h) {
    const x = h.x;
    const y = h.y;
    switch (h.direction) {
      case 1: // NE
        h.direction = D_NE_TAB[this._packHappy(x + 1, y - 1, x, y - 1, x + 1, y, x - 1, y - 1, x + 1, y + 1)];
        break;
      case 2: // SE (fixed legacy typo: x+1, y instead of y, x+1)
        h.direction = D_SE_TAB[this._packHappy(x + 1, y + 1, x, y + 1, x + 1, y, x - 1, y + 1, x + 1, y - 1)];
        break;
      case 3: // NW
        h.direction = D_NW_TAB[this._packHappy(x - 1, y - 1, x, y - 1, x - 1, y, x + 1, y - 1, x - 1, y + 1)];
        break;
      case 4: // SW
        h.direction = D_SW_TAB[this._packHappy(x - 1, y + 1, x, y + 1, x - 1, y, x + 1, y + 1, x - 1, y - 1)];
        break;
    }

    const delta = HAPPY_DELTA[h.direction];
    const nx = x + delta.dx;
    const ny = y + delta.dy;
    h.frame = (h.frame + 1) & 3;

    if (this.isOffscreen(nx, ny)) return false;

    const b = this.getFg(nx, ny);
    if ((b >= 0 && b <= 3) || (b >= B_LIME && b <= B_APPLE)) {
      h.x = nx;
      h.y = ny;
      return true;
    }
    if (b >= 0x10 && b < 0x90 && (b & 0xf) <= 3) {
      const victimIdx = (b >> 4) - 1;
      h.x = nx;
      h.y = ny;
      this._killSnakeDead(victimIdx, 'happy');
      return true;
    }

    // Blocked on all sides — stay put this tick
    return false;
  }

  /**
   * Advance the game simulation by one deterministic tick.
   * Returns events generated on this tick.
   */
  step() {
    if (this.roundOver) return [];

    this.tickCount += 1;
    const tickEventsStart = this.events.length;

    // 1. Apply human queued turns & compute AI steering
    for (let i = 0; i < 8; i++) {
      const h = this.heads[i];
      if (!h) continue;
      const snakeId = i + 1;
      if (this.humanSet.has(snakeId)) {
        if (this.pendingDirs[i] && validNewDirection(h.direction, this.pendingDirs[i])) {
          h.newDirection = this.pendingDirs[i];
        } else {
          h.newDirection = h.direction;
        }
        this.pendingDirs[i] = 0;
      } else {
        h.newDirection = computeBotDirection(this, i);
      }
    }

    // 2. Move tails first (exact SnakeGame.java order)
    let activeTails = 0;
    for (let i = 0; i < 8; i++) {
      const tail = this.tails[i];
      if (tail) {
        activeTails++;
        if (this._applyTail(tail)) {
          if (this.heads[i] === null) {
            this._addScore(i, 1); // final tail segment leaving garden
          }
          this.tails[i] = null;
          if (this.status[i] === 'exiting') {
            this.status[i] = 'exited';
          }
          activeTails--;
        } else if (this.heads[i] === null) {
          // Exiting snake scores +1 for each segment sliding out of the garden
          this._addScore(i, 1);
        }
      }
    }

    if (activeTails === 0) {
      this._finishRound();
      return this.events.slice(tickEventsStart);
    }

    // 3. Move heads
    for (let i = 0; i < 8; i++) {
      const h = this.heads[i];
      if (h) {
        this._applyHead(h);
      }
    }

    // 4. Move Evil Happies
    for (const happy of this.happies) {
      this._applyHappy(happy);
    }

    // 5. Check if any snake is still alive or exiting
    const stillActive = this.tails.some((t) => t !== null) || this.heads.some((h) => h !== null);
    if (!stillActive) {
      this._finishRound();
    }

    return this.events.slice(tickEventsStart);
  }

  _finishRound() {
    if (this.roundOver) return;
    this.roundOver = true;

    let bestId = 0;
    let bestScore = -Infinity;
    let bestLen = -1;
    for (const id of this.activeIds) {
      const idx = id - 1;
      const sc = this.roundScores[idx];
      const len = this.lengths[idx];
      if (sc > bestScore || (sc === bestScore && len > bestLen)) {
        bestScore = sc;
        bestLen = len;
        bestId = id;
      }
    }
    this.winnerId = bestId;
    const winnerName = bestId ? SNAKE_ROSTER[bestId - 1].name : 'No one';
    this.events.push({
      type: 'round_end',
      tick: this.tickCount,
      winnerId: bestId,
      text: `Round Over! Winner: ${winnerName} (${bestScore} pts)`,
    });
  }

  /**
   * Snapshot summary for HUD / Scoreboard.
   */
  getScoreboard() {
    return this.activeIds
      .map((id) => {
        const idx = id - 1;
        return {
          id,
          name: SNAKE_ROSTER[idx].name,
          color: SNAKE_ROSTER[idx].color,
          bg: SNAKE_ROSTER[idx].bg,
          isHuman: this.humanSet.has(id),
          status: this.status[idx],
          roundScore: this.roundScores[idx],
          totalScore: this.totalScores[idx],
          length: this.lengths[idx],
          fruits: this.fruitsEaten[idx],
          kills: this.kills[idx],
        };
      })
      .sort((a, b) => b.totalScore - a.totalScore || b.roundScore - a.roundScore || b.length - a.length);
  }
}

/**
 * Lookahead AI bot steering.
 * - Avoids rocks, bodies, dead snakes, Evil Happies, and enemy head collisions
 * - Flood-fills reachable open cells to avoid trapping itself
 * - Seeks high-value fruit while fruit remains
 * - Rushes nearest open border gate once all fruit is eaten!
 */
export function computeBotDirection(engine, idx) {
  const h = engine.heads[idx];
  if (!h) return NORTH;

  const candidates = [h.direction, turnToDirection(h.direction, TURN_LEFT), turnToDirection(h.direction, TURN_RIGHT)];

  const isBorderCell = (x, y) => x === 0 || y === 0 || x === engine.cols - 1 || y === engine.rows - 1;

  // Gather targets: fruits if fruitCount > 0, else open border exit gates
  const targets = [];
  if (engine.fruitCount > 0) {
    for (let y = 0; y < engine.rows; y++) {
      for (let x = 0; x < engine.cols; x++) {
        const t = engine.getFg(x, y);
        if (t >= B_LIME && t <= B_APPLE) {
          targets.push({ x, y, weight: FRUIT_DELAY[t] * 1.4 });
        }
      }
    }
  } else {
    for (let x = 0; x < engine.cols; x++) {
      if (isSafeForBot(engine, x, 0, false)) targets.push({ x, y: 0, weight: 16 });
      if (isSafeForBot(engine, x, engine.rows - 1, false)) targets.push({ x, y: engine.rows - 1, weight: 16 });
    }
    for (let y = 1; y < engine.rows - 1; y++) {
      if (isSafeForBot(engine, 0, y, false)) targets.push({ x: 0, y, weight: 16 });
      if (isSafeForBot(engine, engine.cols - 1, y, false)) targets.push({ x: engine.cols - 1, y, weight: 16 });
    }
  }

  // Compute threatened cells (Evil Happies & other snake heads)
  const dangerSet = new Set();
  for (const happy of engine.happies) {
    dangerSet.add(`${happy.x},${happy.y}`);
    for (const d of Object.values(HAPPY_DELTA)) {
      dangerSet.add(`${happy.x + d.dx},${happy.y + d.dy}`);
    }
  }
  const enemyHeadDanger = new Set();
  for (let i = 0; i < 8; i++) {
    if (i === idx || !engine.heads[i]) continue;
    const eh = engine.heads[i];
    for (const d of Object.values(DIR_DELTA)) {
      enemyHeadDanger.add(`${eh.x + d.dx},${eh.y + d.dy}`);
    }
  }

  let bestDir = h.direction;
  let bestScore = -Infinity;

  for (const dir of candidates) {
    const { dx, dy } = DIR_DELTA[dir];
    const nx = h.x + dx;
    const ny = h.y + dy;

    // Offscreen exit evaluation
    if (engine.isOffscreen(nx, ny)) {
      const score = engine.fruitCount === 0 ? 5000 : -450;
      if (score > bestScore) {
        bestScore = score;
        bestDir = dir;
      }
      continue;
    }

    if (!isSafeForBot(engine, nx, ny, false)) {
      const score = -10000;
      if (score > bestScore) {
        bestScore = score;
        bestDir = dir;
      }
      continue;
    }

    let score = 0;
    const tile = engine.getFg(nx, ny);
    const key = `${nx},${ny}`;

    // When all fruit is gone, stepping into an open border gate is immediately winning!
    if (engine.fruitCount === 0 && isBorderCell(nx, ny)) {
      score += 2400;
    } else {
      // Immediate fruit bonus
      if (tile >= B_LIME && tile <= B_APPLE) {
        score += 140 + FRUIT_DELAY[tile] * 18;
      }

      // Danger avoidance
      if (dangerSet.has(key)) score -= 650;
      if (enemyHeadDanger.has(key)) score -= 180;

      // Bounded BFS open space check (up to 36 cells) to avoid dead-ends
      const openSpace = floodFillArea(engine, nx, ny, 36);
      score += openSpace * 7;
      if (openSpace < 6) score -= (6 - openSpace) * 65;

      // Shortest BFS distance to nearest goal (with Manhattan fallback)
      const bfsDist = shortestDistToTargets(engine, nx, ny, targets);
      if (bfsDist < Infinity) {
        score += (engine.fruitCount === 0 ? 500 : 220) - bfsDist * 14;
      } else if (targets.length > 0) {
        let bestTargetVal = -Infinity;
        for (const tgt of targets) {
          const dist = Math.abs(tgt.x - nx) + Math.abs(tgt.y - ny);
          const val = tgt.weight * 8 - dist * 5;
          if (val > bestTargetVal) bestTargetVal = val;
        }
        score += bestTargetVal;
      }
    }

    // Slight preference to continue straight to avoid jitter
    if (dir === h.direction) score += 3;

    // Tiny deterministic tie-breaker
    score += engine.rng.next() * 1.5;

    if (score > bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }

  return bestDir;
}

function shortestDistToTargets(engine, startX, startY, targets) {
  if (targets.length === 0) return Infinity;
  const targetMask = new Uint8Array(engine.rows * engine.cols);
  for (const t of targets) {
    if (!engine.isOffscreen(t.x, t.y)) {
      targetMask[t.y * engine.cols + t.x] = 1;
    }
  }
  const startIdx = startY * engine.cols + startX;
  if (targetMask[startIdx]) return 0;

  const visited = new Uint8Array(engine.rows * engine.cols);
  const qx = new Int16Array(engine.rows * engine.cols);
  const qy = new Int16Array(engine.rows * engine.cols);
  const qd = new Int16Array(engine.rows * engine.cols);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  qx[tail] = startX;
  qy[tail] = startY;
  qd[tail] = 0;
  tail++;

  while (head < tail) {
    const cx = qx[head];
    const cy = qy[head];
    const cd = qd[head];
    head++;
    if (cd >= 45) continue;

    const dirs = [
      [cx, cy - 1],
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
    ];
    for (const [nx, ny] of dirs) {
      if (engine.isOffscreen(nx, ny)) continue;
      const nIdx = ny * engine.cols + nx;
      if (visited[nIdx]) continue;
      if (!isSafeForBot(engine, nx, ny, false)) continue;
      if (targetMask[nIdx]) return cd + 1;
      visited[nIdx] = 1;
      qx[tail] = nx;
      qy[tail] = ny;
      qd[tail] = cd + 1;
      tail++;
    }
  }
  return Infinity;
}

function isSafeForBot(engine, x, y, allowSnake) {
  if (engine.isOffscreen(x, y)) return false;
  const tile = engine.getFg(x, y);
  if ((tile >= 0 && tile <= 3) || (tile >= B_LIME && tile <= B_APPLE)) return true;
  if (allowSnake && tile >= 0x10 && tile < 0x90) return true;
  return false;
}

function floodFillArea(engine, startX, startY, limit) {
  const visited = new Uint8Array(engine.rows * engine.cols);
  const queue = [[startX, startY]];
  visited[startY * engine.cols + startX] = 1;
  let count = 0;

  while (queue.length > 0 && count < limit) {
    const [cx, cy] = queue.shift();
    count++;
    const neighbors = [
      [cx, cy - 1],
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (engine.isOffscreen(nx, ny)) continue;
      const idx = ny * engine.cols + nx;
      if (visited[idx]) continue;
      if (!isSafeForBot(engine, nx, ny, false)) continue;
      visited[idx] = 1;
      queue.push([nx, ny]);
    }
  }
  return count;
}
