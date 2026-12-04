/**
 * JWorld Domination — Hex-Map Strategy Engine (ES Module)
 * Implements Bernie Wieser's 1999 JWorld Domination specification.
 */

export const TERRAIN = {
  grass: { id: 'grass', name: 'Grass', sprite: 'grass.gif', defBonus: 0, h: 11 },
  water: { id: 'water', name: 'Water', sprite: 'water.gif', defBonus: 0, h: 11 },
  trees: { id: 'trees', name: 'Trees', sprite: 'trees.gif', defBonus: 0.25, h: 14 },
  mountains: { id: 'mountains', name: 'Mountains', sprite: 'mountains.gif', defBonus: 0.35, h: 17 },
  city: { id: 'city', name: 'City', sprite: 'city.gif', defBonus: 0.35, h: 18 },
};

export const UNIT_TYPES = {
  infantry: {
    id: 'infantry',
    name: 'Infantry',
    domain: 'land',
    sprite: 'infantry.gif',
    maxHp: 10,
    atk: 4,
    def: 4,
    move: 2,
    maxFuel: null,
    cost: 2,
    vision: 2,
    attackRange: 1,
    canCapture: true,
    desc: 'Base land unit. Captures cities & moves freely in trees.',
  },
  artillery: {
    id: 'artillery',
    name: 'Armoured',
    domain: 'land',
    sprite: 'artillery.gif',
    maxHp: 12,
    atk: 7,
    def: 5,
    move: 3,
    maxFuel: null,
    cost: 3,
    vision: 2,
    attackRange: 1,
    canCapture: false,
    slowInTrees: true,
    desc: 'Fast armoured tanks on grass, slowed in trees. Strong vs infantry.',
  },
  missile: {
    id: 'missile',
    name: 'Cruise Missile',
    domain: 'air',
    sprite: 'missile.gif',
    maxHp: 6,
    atk: 14,
    def: 1,
    move: 4,
    maxFuel: 8,
    cost: 3,
    vision: 2,
    attackRange: 1,
    oneShot: true,
    desc: 'Single-use devastating aerial strike. Refuels at cities & carriers.',
  },
  plane: {
    id: 'plane',
    name: 'Aircraft',
    domain: 'air',
    sprite: 'plane.gif',
    maxHp: 10,
    atk: 6,
    def: 4,
    move: 5,
    maxFuel: 12,
    cost: 4,
    vision: 4,
    attackRange: 1,
    spotsSub: true,
    desc: 'Long-range fighter/recon. Spots submarines; refuels at cities & carriers.',
  },
  destroyer: {
    id: 'destroyer',
    name: 'Destroyer',
    domain: 'naval',
    sprite: 'destroyer.gif',
    maxHp: 12,
    atk: 6,
    def: 5,
    move: 4,
    maxFuel: 20,
    cost: 4,
    vision: 3,
    attackRange: 1,
    spotsSub: true,
    desc: 'Fast anti-submarine escort. Spots & counters hidden submarines.',
  },
  transport: {
    id: 'transport',
    name: 'Transport',
    domain: 'naval',
    sprite: 'transport.gif',
    maxHp: 10,
    atk: 2,
    def: 3,
    move: 3,
    maxFuel: 24,
    cost: 3,
    vision: 2,
    attackRange: 1,
    capacity: 2,
    desc: 'Carries up to 2 land units across water to invade distant shores.',
  },
  sub: {
    id: 'sub',
    name: 'Submarine',
    domain: 'naval',
    sprite: 'sub.gif',
    maxHp: 10,
    atk: 8,
    def: 4,
    move: 3,
    maxFuel: 22,
    cost: 4,
    vision: 3,
    attackRange: 1,
    stealth: true,
    desc: 'Stealth naval hunter. Hidden unless adjacent or spotted; deadly vs capital ships.',
  },
  carrier: {
    id: 'carrier',
    name: 'Carrier',
    domain: 'naval',
    sprite: 'carrier.gif',
    maxHp: 16,
    atk: 3,
    def: 7,
    move: 2,
    maxFuel: 28,
    cost: 6,
    vision: 3,
    attackRange: 1,
    refuelsAir: true,
    desc: 'Mobile airfield. Extends range & refuels adjacent planes and missiles.',
  },
  warship: {
    id: 'warship',
    name: 'Warship',
    domain: 'naval',
    sprite: 'warship.gif',
    maxHp: 18,
    atk: 10,
    def: 8,
    move: 3,
    maxFuel: 24,
    cost: 6,
    vision: 3,
    attackRange: 2,
    desc: 'Heavy battleship. Pounds both sea targets & coastal land positions (range 2).',
  },
};

export const UNIT_TYPE_LIST = Object.values(UNIT_TYPES);

export const FACTIONS = [
  { id: 0, name: 'Neutral', color: '#94a3b8', dark: '#475569', isAI: false },
  { id: 1, name: 'Azure Alliance', color: '#38bdf8', dark: '#0369a1', isAI: false },
  { id: 2, name: 'Crimson Empire', color: '#f43f5e', dark: '#9f1239', isAI: true },
  { id: 3, name: 'Emerald Syndicate', color: '#22c55e', dark: '#15803d', isAI: true },
];

export const MAP_PRESETS = [
  { id: 'archipelago', name: 'Archipelago', cols: 20, rows: 14, desc: 'Island chains built for naval, carrier & amphibious warfare.' },
  { id: 'continents', name: 'Twin Continents', cols: 22, rows: 14, desc: 'Two vast mainlands divided by an ocean & contested central isles.' },
  { id: 'strait', name: 'The Strait', cols: 20, rows: 14, desc: 'Mountain-ringed chokepoint strait with high-stakes coastal fortresses.' },
];

/**
 * Deterministic Mulberry32 PRNG.
 */
export function createRng(seed = 1999) {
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

// ============================================================================
// Flat-topped Odd-Q Hex Math (6 directions: N, NE, SE, S, SW, NW)
// ============================================================================

export const HEX_DIRS_EVEN = [
  { name: 'N', dc: 0, dr: -1 },
  { name: 'NE', dc: 1, dr: -1 },
  { name: 'SE', dc: 1, dr: 0 },
  { name: 'S', dc: 0, dr: 1 },
  { name: 'SW', dc: -1, dr: 0 },
  { name: 'NW', dc: -1, dr: -1 },
];

export const HEX_DIRS_ODD = [
  { name: 'N', dc: 0, dr: -1 },
  { name: 'NE', dc: 1, dr: 0 },
  { name: 'SE', dc: 1, dr: 1 },
  { name: 'S', dc: 0, dr: 1 },
  { name: 'SW', dc: -1, dr: 1 },
  { name: 'NW', dc: -1, dr: 0 },
];

export function wrapCol(col, cols) {
  return ((col % cols) + cols) % cols;
}

export function offsetToCube(col, row) {
  const x = col;
  const z = row - ((col - (col & 1)) >> 1);
  const y = -x - z;
  return { x, y, z };
}

export function cubeDistance(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
}

export function hexDistance(a, b, cols = 0, wrapX = false) {
  const ca = offsetToCube(a.col, a.row);
  let best = cubeDistance(ca, offsetToCube(b.col, b.row));
  if (wrapX && cols > 0) {
    // Compare shifted copies across the wraparound seam (preserving odd/even column parity when cols is even)
    const dLeft = cubeDistance(ca, offsetToCube(b.col - cols, b.row));
    const dRight = cubeDistance(ca, offsetToCube(b.col + cols, b.row));
    if (dLeft < best) best = dLeft;
    if (dRight < best) best = dRight;
  }
  return best;
}

export function hexNeighbors(col, row, cols, rows, wrapX = true) {
  const dirs = (col & 1) === 0 ? HEX_DIRS_EVEN : HEX_DIRS_ODD;
  const out = [];
  for (const d of dirs) {
    let nc = col + d.dc;
    const nr = row + d.dr;
    if (nr < 0 || nr >= rows) continue;
    if (nc < 0 || nc >= cols) {
      if (!wrapX) continue;
      nc = wrapCol(nc, cols);
    }
    out.push({ col: nc, row: nr, dir: d.name });
  }
  return out;
}

export function hexKey(col, row) {
  return `${col},${row}`;
}

/**
 * Combat matchup multiplier (attackerType -> defenderType).
 */
export function getMatchupMultiplier(attackerType, defenderType) {
  if (attackerType === 'missile') return 1.65;
  if (attackerType === 'destroyer' && defenderType === 'sub') return 1.85;
  if (attackerType === 'sub' && (defenderType === 'warship' || defenderType === 'carrier' || defenderType === 'transport')) {
    return 1.7;
  }
  if (attackerType === 'sub' && defenderType === 'destroyer') return 0.7;
  if (attackerType === 'artillery' && defenderType === 'infantry') return 1.4;
  if (attackerType === 'plane' && (defenderType === 'artillery' || defenderType === 'infantry' || defenderType === 'transport')) {
    return 1.35;
  }
  if (attackerType === 'plane' && defenderType === 'sub') return 1.25;
  if (attackerType === 'warship') return 1.25;
  if (attackerType === 'infantry' && defenderType === 'artillery') return 0.85;
  return 1.0;
}

// ============================================================================
// Main Strategy Engine
// ============================================================================

export class JWorldEngine {
  /**
   * @param {object} options
   * @param {'archipelago'|'continents'|'strait'} [options.preset='archipelago']
   * @param {number} [options.seed=1999]
   * @param {number} [options.factionCount=2] 2 or 3 active factions (1=Human, 2..3=AI)
   * @param {boolean} [options.wrapX=true]
   * @param {boolean} [options.fogEnabled=false]
   */
  constructor(options = {}) {
    this.presetId = options.preset ?? 'archipelago';
    const presetMeta = MAP_PRESETS.find((p) => p.id === this.presetId) || MAP_PRESETS[0];
    this.cols = options.cols ?? presetMeta.cols;
    this.rows = options.rows ?? presetMeta.rows;
    this.wrapX = options.wrapX ?? true;
    this.fogEnabled = options.fogEnabled ?? false;
    this.seed = options.seed ?? 1999;
    this.rng = createRng(this.seed);

    this.activeFactions = options.factionCount === 3 ? [1, 2, 3] : [1, 2];
    this.turn = 1;
    this.currentFaction = 1;
    this.nextUnitId = 1;
    this.winner = 0; // 0 = ongoing, factionId = winner
    this.news = [];

    this.tiles = []; // row-major: tiles[row * cols + col] = { col, row, terrain }
    this.cities = new Map(); // hexKey -> { col, row, name, owner, coastal, producing, progress }
    this.units = new Map(); // unitId -> unit object
    this.explored = new Map(); // factionId -> Set<hexKey>
    for (const f of this.activeFactions) {
      this.explored.set(f, new Set());
    }

    if (!options.emptyMap) {
      this._generatePresetMap(this.presetId);
    } else {
      this._initEmptyGrid('grass');
    }

    this.updateFog(1);
    this.pushNews('War Room initialized. Capture all cities or eliminate rival forces!');
  }

  _initEmptyGrid(defaultTerrain = 'water') {
    this.tiles = new Array(this.rows * this.cols);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this.tiles[r * this.cols + c] = { col: c, row: r, terrain: defaultTerrain };
      }
    }
  }

  getTile(col, row) {
    if (row < 0 || row >= this.rows) return null;
    const c = this.wrapX ? wrapCol(col, this.cols) : col;
    if (c < 0 || c >= this.cols) return null;
    return this.tiles[row * this.cols + c];
  }

  setTerrain(col, row, terrain) {
    const t = this.getTile(col, row);
    if (t) t.terrain = terrain;
  }

  getCity(col, row) {
    const c = this.wrapX ? wrapCol(col, this.cols) : col;
    return this.cities.get(hexKey(c, row)) || null;
  }

  getUnitsAt(col, row) {
    const c = this.wrapX ? wrapCol(col, this.cols) : col;
    const out = [];
    for (const u of this.units.values()) {
      if (!u.loadedOn && u.col === c && u.row === row) out.push(u);
    }
    return out;
  }

  getUnitAt(col, row, preferredFaction = null) {
    const list = this.getUnitsAt(col, row);
    if (list.length === 0) return null;
    if (preferredFaction !== null) {
      const match = list.find((u) => u.owner === preferredFaction);
      if (match) return match;
    }
    return list[0];
  }

  pushNews(text, kind = 'info') {
    this.news.push({ turn: this.turn, text, kind });
    if (this.news.length > 60) this.news.shift();
  }

  isCoastal(col, row) {
    const nbs = hexNeighbors(col, row, this.cols, this.rows, this.wrapX);
    return nbs.some((nb) => this.getTile(nb.col, nb.row)?.terrain === 'water');
  }

  addCity(col, row, owner = 0, name = null) {
    const c = this.wrapX ? wrapCol(col, this.cols) : col;
    this.setTerrain(c, row, 'city');
    const coastal = this.isCoastal(c, row);
    const cityNames = [
      'Octavia', 'Port Wieser', 'Calgary Bay', 'Bucky Prime', 'Ironhaven',
      'Coral Reach', 'Valhalla', 'Nova Strait', 'Aegis', 'Redoubt',
      'Solstice', 'Bastion', 'Trident', 'Highwatch', 'Vanguard', 'Meridian',
    ];
    const city = {
      col: c,
      row,
      owner,
      coastal,
      name: name || cityNames[this.cities.size % cityNames.length],
      producing: 'infantry',
      progress: 0,
    };
    this.cities.set(hexKey(c, row), city);
    return city;
  }

  spawnUnit(typeId, owner, col, row) {
    const spec = UNIT_TYPES[typeId];
    if (!spec) throw new Error(`Unknown unit type: ${typeId}`);
    const c = this.wrapX ? wrapCol(col, this.cols) : col;
    const unit = {
      id: this.nextUnitId++,
      type: typeId,
      owner,
      col: c,
      row,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      movesLeft: spec.move,
      maxMoves: spec.move,
      fuel: spec.maxFuel,
      maxFuel: spec.maxFuel,
      hasAttacked: false,
      cargo: [], // unitIds carried by transport
      loadedOn: null, // transport unitId if embarked
    };
    this.units.set(unit.id, unit);
    return unit;
  }

  _generatePresetMap(preset) {
    this._initEmptyGrid('water');

    const paintBlob = (cx, cy, radius, terrain = 'grass') => {
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const d = hexDistance({ col: cx, row: cy }, { col: c, row: r }, this.cols, this.wrapX);
          if (d <= radius - 1 || (d === radius && this.rng.next() < 0.55)) {
            const cur = this.getTile(c, r);
            if (cur && cur.terrain !== 'city') {
              cur.terrain = terrain;
            }
          }
        }
      }
    };

    if (preset === 'archipelago') {
      paintBlob(3, 3, 3, 'grass');
      paintBlob(16, 10, 3, 'grass');
      paintBlob(10, 6, 2, 'grass');
      paintBlob(15, 3, 2, 'grass');
      paintBlob(4, 10, 2, 'grass');
      paintBlob(10, 11, 2, 'grass');
      paintBlob(9, 2, 2, 'grass');
    } else if (preset === 'continents') {
      // West continent
      for (let r = 2; r <= 11; r++) {
        for (let c = 1; c <= 7; c++) {
          if (c === 1 && (r === 2 || r === 11)) continue;
          if (c === 7 && (r === 2 || r === 6 || r === 11)) continue;
          this.setTerrain(c, r, 'grass');
        }
      }
      // East continent
      for (let r = 2; r <= 11; r++) {
        for (let c = 14; c <= 20; c++) {
          if (c === 14 && (r === 2 || r === 7 || r === 11)) continue;
          if (c === 20 && (r === 2 || r === 11)) continue;
          this.setTerrain(c, r, 'grass');
        }
      }
      // Central strategic islands
      paintBlob(10, 4, 1, 'grass');
      paintBlob(11, 9, 1, 'grass');
    } else {
      // The Strait
      for (let r = 1; r <= 12; r++) {
        for (let c = 1; c <= 18; c++) {
          const inChannel = (c === 9 || c === 10) || (r >= 5 && r <= 8 && c >= 7 && c <= 12);
          if (!inChannel) {
            this.setTerrain(c, r, 'grass');
          }
        }
      }
      // Central fortress island in the strait
      this.setTerrain(9, 6, 'grass');
      this.setTerrain(10, 7, 'grass');
      this.setTerrain(10, 6, 'grass');
      // Open sea lanes north and south
      for (let c = 0; c < this.cols; c++) {
        this.setTerrain(c, 0, 'water');
        this.setTerrain(c, this.rows - 1, 'water');
      }
    }

    // Scatter trees and mountains on grass
    for (const tile of this.tiles) {
      if (tile.terrain !== 'grass') continue;
      const roll = this.rng.next();
      if (roll < 0.22) tile.terrain = 'trees';
      else if (roll < 0.31) tile.terrain = 'mountains';
    }

    // Place starting & neutral cities
    const citySpots =
      preset === 'archipelago'
        ? [
            { col: 3, row: 3, owner: 1, name: 'Azure Port' },
            { col: 16, row: 10, owner: 2, name: 'Crimson Haven' },
            { col: 15, row: 3, owner: this.activeFactions.includes(3) ? 3 : 0, name: 'Emerald Atoll' },
            { col: 10, row: 6, owner: 0, name: 'Central Citadel' },
            { col: 4, row: 10, owner: 0, name: 'Southwatch' },
            { col: 10, row: 11, owner: 0, name: 'Coral Bay' },
            { col: 9, row: 2, owner: 0, name: 'Northwind' },
          ]
        : preset === 'continents'
          ? [
              { col: 3, row: 4, owner: 1, name: 'West Capital' },
              { col: 5, row: 9, owner: 1, name: 'Port Octavia' },
              { col: 18, row: 9, owner: 2, name: 'East Citadel' },
              { col: 16, row: 4, owner: 2, name: 'Red Harbor' },
              { col: 10, row: 4, owner: 0, name: 'North Isle' },
              { col: 11, row: 9, owner: this.activeFactions.includes(3) ? 3 : 0, name: 'South Isle' },
              { col: 3, row: 10, owner: 0, name: 'Timberford' },
              { col: 18, row: 3, owner: 0, name: 'Ironcliff' },
            ]
          : [
              { col: 3, row: 3, owner: 1, name: 'West Bastion' },
              { col: 16, row: 10, owner: 2, name: 'East Bastion' },
              { col: 16, row: 3, owner: this.activeFactions.includes(3) ? 3 : 0, name: 'North Fortress' },
              { col: 3, row: 10, owner: 0, name: 'South Harbor' },
              { col: 10, row: 6, owner: 0, name: 'Strait Gate' },
              { col: 6, row: 6, owner: 0, name: 'West Pier' },
              { col: 13, row: 7, owner: 0, name: 'East Pier' },
            ];

    for (const spot of citySpots) {
      // Ensure at least one coastal hex near starting capitals on archipelago/continents
      this.setTerrain(spot.col, spot.row, 'grass');
      const nbs = hexNeighbors(spot.col, spot.row, this.cols, this.rows, this.wrapX);
      // Clear mountains immediately adjacent to city so units aren't boxed in
      for (const nb of nbs) {
        const nt = this.getTile(nb.col, nb.row);
        if (nt && nt.terrain === 'mountains') nt.terrain = 'grass';
      }
      // Guarantee capital is seaside by making one neighbor water if none is water
      if (!nbs.some((nb) => this.getTile(nb.col, nb.row)?.terrain === 'water') && nbs.length > 0) {
        this.setTerrain(nbs[0].col, nbs[0].row, 'water');
      }
      this.addCity(spot.col, spot.row, spot.owner, spot.name);
    }

    // Spawn initial combined-arms forces for each active faction
    for (const fId of this.activeFactions) {
      const cap = [...this.cities.values()].find((c) => c.owner === fId);
      if (!cap) continue;
      this.spawnUnit('infantry', fId, cap.col, cap.row);

      const nbs = hexNeighbors(cap.col, cap.row, this.cols, this.rows, this.wrapX);
      const landNb = nbs.find((nb) => {
        const t = this.getTile(nb.col, nb.row)?.terrain;
        return t === 'grass' || t === 'trees';
      });
      if (landNb) {
        this.spawnUnit('artillery', fId, landNb.col, landNb.row);
      }
      const waterNbs = nbs.filter((nb) => this.getTile(nb.col, nb.row)?.terrain === 'water');
      if (waterNbs[0]) {
        this.spawnUnit('destroyer', fId, waterNbs[0].col, waterNbs[0].row);
      }
      if (waterNbs[1]) {
        this.spawnUnit('transport', fId, waterNbs[1].col, waterNbs[1].row);
      } else if (waterNbs[0]) {
        // Place plane at capital for immediate recon
        this.spawnUnit('plane', fId, cap.col, cap.row);
      }
    }
  }

  /**
   * Movement cost for a given unit entering (col, row), or Infinity if impassable.
   */
  getMoveCost(unit, col, row, ignoreUnits = false) {
    const tile = this.getTile(col, row);
    if (!tile) return Infinity;
    const spec = UNIT_TYPES[unit.type];
    const t = tile.terrain;

    // Check enemy units occupying destination
    if (!ignoreUnits) {
      const occupants = this.getUnitsAt(col, row);
      const hasEnemy = occupants.some((u) => u.owner !== unit.owner);
      if (hasEnemy) return Infinity;

      // Prevent stacking two non-carrier/non-transport same-domain combat units unless in a city
      if (t !== 'city' && occupants.length > 0) {
        const friendlyTransport = occupants.find(
          (u) => u.owner === unit.owner && u.type === 'transport' && u.cargo.length < UNIT_TYPES.transport.capacity
        );
        const friendlyCarrier = occupants.find((u) => u.owner === unit.owner && u.type === 'carrier');
        if (spec.domain === 'land' && friendlyTransport) {
          return 1; // Embark onto friendly transport!
        }
        if (spec.domain === 'air' && friendlyCarrier) {
          return 1; // Land/hover over friendly carrier
        }
        // Allow air over naval/land, disallow same-domain collision outside cities
        if (occupants.some((u) => UNIT_TYPES[u.type].domain === spec.domain)) {
          return Infinity;
        }
      }
    }

    if (spec.domain === 'air') {
      return 1; // Air flies over grass, water, trees, mountains, cities
    }

    if (spec.domain === 'land') {
      if (t === 'water' || t === 'mountains') {
        // Check if a friendly transport with space is in water!
        if (t === 'water' && !ignoreUnits) {
          const tr = this.getUnitsAt(col, row).find(
            (u) => u.owner === unit.owner && u.type === 'transport' && u.cargo.length < UNIT_TYPES.transport.capacity
          );
          if (tr) return 1;
        }
        return Infinity;
      }
      if (t === 'trees' && spec.slowInTrees) return 2;
      return 1;
    }

    if (spec.domain === 'naval') {
      if (t === 'water') return 1;
      if (t === 'city') {
        const city = this.getCity(col, row);
        if (city && city.coastal && city.owner === unit.owner) return 1;
      }
      return Infinity;
    }

    return Infinity;
  }

  /**
   * Compute all reachable hexes for a unit given its remaining moves & fuel.
   * Returns Map<hexKey, { col, row, cost, prevKey }>
   */
  getReachableHexes(unit) {
    const reached = new Map();
    if (!unit || unit.movesLeft <= 0 || unit.loadedOn) return reached;

    const maxBudget = unit.fuel !== null ? Math.min(unit.movesLeft, unit.fuel) : unit.movesLeft;
    const startKey = hexKey(unit.col, unit.row);
    const dist = new Map([[startKey, 0]]);
    const queue = [{ col: unit.col, row: unit.row, cost: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      const curKey = hexKey(cur.col, cur.row);
      if (cur.cost > (dist.get(curKey) ?? Infinity)) continue;

      for (const nb of hexNeighbors(cur.col, cur.row, this.cols, this.rows, this.wrapX)) {
        const stepCost = this.getMoveCost(unit, nb.col, nb.row, false);
        if (!Number.isFinite(stepCost)) continue;
        const nextCost = cur.cost + stepCost;
        if (nextCost > maxBudget) continue;

        const nbKey = hexKey(nb.col, nb.row);
        if (nextCost < (dist.get(nbKey) ?? Infinity)) {
          dist.set(nbKey, nextCost);
          reached.set(nbKey, { col: nb.col, row: nb.row, cost: nextCost, prevKey: curKey });
          queue.push({ col: nb.col, row: nb.row, cost: nextCost });
        }
      }
    }
    return reached;
  }

  /**
   * Find attackable enemy units from unit's current position.
   */
  getAttackableTargets(unit) {
    if (!unit || unit.hasAttacked || unit.loadedOn) return [];
    const spec = UNIT_TYPES[unit.type];
    const targets = [];

    for (const other of this.units.values()) {
      if (other.owner === unit.owner || other.loadedOn) continue;
      const dist = hexDistance(unit, other, this.cols, this.wrapX);
      if (dist < 1 || dist > spec.attackRange) continue;

      // Domain targeting constraints
      const otherSpec = UNIT_TYPES[other.type];
      if (spec.domain === 'land' && otherSpec.domain === 'naval' && this.getTile(other.col, other.row)?.terrain === 'water') {
        continue; // Infantry/tanks cannot melee ships at sea
      }
      if (unit.type === 'sub' && otherSpec.domain !== 'naval') {
        continue; // Submarines engage naval targets
      }
      if ((unit.type === 'destroyer' || unit.type === 'transport' || unit.type === 'carrier') && otherSpec.domain === 'land') {
        continue; // Only warships bombard land positions!
      }
      if (!this.isUnitVisibleTo(other, unit.owner)) continue;

      targets.push(other);
    }
    return targets;
  }

  /**
   * Move a unit to a reachable hex (handles embarking, city capture, fuel & fog).
   */
  moveUnit(unitId, destCol, destRow) {
    const unit = this.units.get(unitId);
    if (!unit || this.winner) return { ok: false, reason: 'Invalid unit' };

    const c = this.wrapX ? wrapCol(destCol, this.cols) : destCol;
    const reachable = this.getReachableHexes(unit);
    const step = reachable.get(hexKey(c, destRow));
    if (!step) return { ok: false, reason: 'Destination not reachable' };

    // Check embarkation onto friendly transport
    const spec = UNIT_TYPES[unit.type];
    if (spec.domain === 'land' && this.getTile(c, destRow)?.terrain === 'water') {
      const transport = this.getUnitsAt(c, destRow).find(
        (u) => u.owner === unit.owner && u.type === 'transport' && u.cargo.length < UNIT_TYPES.transport.capacity
      );
      if (transport) {
        unit.col = c;
        unit.row = destRow;
        unit.movesLeft = 0;
        unit.loadedOn = transport.id;
        transport.cargo.push(unit.id);
        this.pushNews(`${FACTIONS[unit.owner].name} embarked ${spec.name} onto Transport.`);
        this.updateFog(unit.owner);
        return { ok: true, embarked: true, cost: step.cost };
      }
    }

    unit.col = c;
    unit.row = destRow;
    unit.movesLeft = Math.max(0, unit.movesLeft - step.cost);
    if (unit.fuel !== null) {
      unit.fuel = Math.max(0, unit.fuel - step.cost);
    }

    // Move embarked cargo along with transport
    if (unit.cargo.length > 0) {
      for (const cid of unit.cargo) {
        const passenger = this.units.get(cid);
        if (passenger) {
          passenger.col = c;
          passenger.row = destRow;
        }
      }
    }

    // Refuel immediately if entering friendly city or carrier
    this._tryRefuelUnit(unit);

    // City capture check (Infantry captures neutral/enemy cities)
    let capturedCity = null;
    const city = this.getCity(c, destRow);
    if (city && city.owner !== unit.owner && spec.canCapture) {
      const enemyDefenders = this.getUnitsAt(c, destRow).filter((u) => u.owner !== unit.owner);
      if (enemyDefenders.length === 0) {
        const oldOwner = FACTIONS[city.owner]?.name || 'Neutral';
        city.owner = unit.owner;
        city.progress = 0;
        city.producing = 'infantry';
        capturedCity = city;
        this.pushNews(`${FACTIONS[unit.owner].name} captured ${city.name} from ${oldOwner}!`, 'capture');
      }
    }

    this.updateFog(unit.owner);
    this.checkVictory();
    return { ok: true, cost: step.cost, capturedCity };
  }

  /**
   * Unload carried land units from a Transport onto an adjacent grass/trees/city hex.
   */
  unloadTransport(transportId, destCol, destRow) {
    const transport = this.units.get(transportId);
    if (!transport || transport.type !== 'transport' || transport.cargo.length === 0) {
      return { ok: false, reason: 'No cargo to unload' };
    }
    const c = this.wrapX ? wrapCol(destCol, this.cols) : destCol;
    if (hexDistance(transport, { col: c, row: destRow }, this.cols, this.wrapX) !== 1) {
      return { ok: false, reason: 'Must unload to adjacent hex' };
    }
    const tile = this.getTile(c, destRow);
    if (!tile || (tile.terrain !== 'grass' && tile.terrain !== 'trees' && tile.terrain !== 'city')) {
      return { ok: false, reason: 'Cannot unload onto water or mountains' };
    }
    if (this.getUnitsAt(c, destRow).some((u) => u.owner !== transport.owner)) {
      return { ok: false, reason: 'Landing zone occupied by enemy' };
    }

    const passengerId = transport.cargo.shift();
    const passenger = this.units.get(passengerId);
    if (!passenger) return { ok: false, reason: 'Missing passenger' };

    passenger.loadedOn = null;
    passenger.col = c;
    passenger.row = destRow;
    passenger.movesLeft = Math.max(0, passenger.maxMoves - 1);

    const city = this.getCity(c, destRow);
    if (city && city.owner !== passenger.owner && UNIT_TYPES[passenger.type].canCapture) {
      city.owner = passenger.owner;
      city.progress = 0;
      this.pushNews(`${FACTIONS[passenger.owner].name} landed & captured ${city.name}!`, 'capture');
    }

    this.updateFog(transport.owner);
    this.checkVictory();
    return { ok: true, unloaded: passenger };
  }

  /**
   * Resolve combat between attacker and defender.
   */
  attackUnit(attackerId, defenderId) {
    const atk = this.units.get(attackerId);
    const def = this.units.get(defenderId);
    if (!atk || !def || atk.owner === def.owner || atk.hasAttacked || this.winner) {
      return { ok: false, reason: 'Invalid attack' };
    }

    const validTargets = this.getAttackableTargets(atk);
    if (!validTargets.some((t) => t.id === def.id)) {
      return { ok: false, reason: 'Target out of range or invalid domain' };
    }

    const atkSpec = UNIT_TYPES[atk.type];
    const defSpec = UNIT_TYPES[def.type];
    const defTile = this.getTile(def.col, def.row);
    const defTerrainBonus = TERRAIN[defTile.terrain]?.defBonus || 0;

    const mult = getMatchupMultiplier(atk.type, def.type);
    const atkStrength = atkSpec.atk * mult * (0.6 + 0.4 * (atk.hp / atk.maxHp));
    const defMitigation = 1 + defTerrainBonus + defSpec.def * 0.06;
    const variance = 0.88 + this.rng.next() * 0.24;
    const dmgToDef = Math.max(1, Math.round((atkStrength * 1.45 * variance) / defMitigation));

    def.hp = Math.max(0, def.hp - dmgToDef);
    atk.hasAttacked = true;
    atk.movesLeft = 0;

    let dmgToAtk = 0;
    let attackerDestroyed = false;
    let defenderDestroyed = def.hp <= 0;

    // Cruise missile is single-use
    if (atkSpec.oneShot) {
      atk.hp = 0;
      attackerDestroyed = true;
    } else if (!defenderDestroyed) {
      // Counterfire if defender is in range & can engage attacker's domain
      const dist = hexDistance(atk, def, this.cols, this.wrapX);
      const canCounter =
        dist <= defSpec.attackRange &&
        !(defSpec.domain === 'land' && atkSpec.domain === 'naval') &&
        !(def.type === 'sub' && atkSpec.domain !== 'naval');

      if (canCounter) {
        const counterMult = getMatchupMultiplier(def.type, atk.type);
        const atkTile = this.getTile(atk.col, atk.row);
        const atkTerrainBonus = TERRAIN[atkTile.terrain]?.defBonus || 0;
        const rawCounter = defSpec.atk * counterMult * (0.5 + 0.5 * (def.hp / def.maxHp));
        dmgToAtk = Math.max(1, Math.round((rawCounter * 0.9) / (1 + atkTerrainBonus + atkSpec.def * 0.07)));
        atk.hp = Math.max(0, atk.hp - dmgToAtk);
        if (atk.hp <= 0) attackerDestroyed = true;
      }
    }

    const defCol = def.col;
    const defRow = def.row;

    if (defenderDestroyed) {
      this._removeUnit(def.id);
    }
    if (attackerDestroyed) {
      this._removeUnit(atk.id);
    }

    // Advance into captured city if melee infantry cleared its last defender
    let capturedCity = null;
    if (defenderDestroyed && !attackerDestroyed && atkSpec.canCapture && hexDistance(atk, { col: defCol, row: defRow }, this.cols, this.wrapX) === 1) {
      const city = this.getCity(defCol, defRow);
      if (city && city.owner !== atk.owner && this.getUnitsAt(defCol, defRow).filter((u) => u.owner !== atk.owner).length === 0) {
        atk.col = defCol;
        atk.row = defRow;
        city.owner = atk.owner;
        city.progress = 0;
        city.producing = 'infantry';
        capturedCity = city;
        this.pushNews(`${FACTIONS[atk.owner].name} stormed & captured ${city.name}!`, 'capture');
      }
    }

    this.pushNews(
      `${FACTIONS[atk.owner].name} ${atkSpec.name} dealt ${dmgToDef} dmg to ${FACTIONS[def.owner].name} ${defSpec.name}` +
        (defenderDestroyed ? ' (DESTROYED!)' : dmgToAtk ? ` (took ${dmgToAtk})` : ''),
      defenderDestroyed ? 'combat-kill' : 'combat'
    );

    this.updateFog(atk.owner);
    this.checkVictory();
    return {
      ok: true,
      dmgToDef,
      dmgToAtk,
      defenderDestroyed,
      attackerDestroyed,
      capturedCity,
    };
  }

  _removeUnit(unitId) {
    const u = this.units.get(unitId);
    if (!u) return;
    // If a transport sinks, its cargo sinks with it!
    for (const cid of u.cargo) {
      this.units.delete(cid);
    }
    this.units.delete(unitId);
  }

  setCityProduction(col, row, unitTypeId, factionId = null) {
    const city = this.getCity(col, row);
    const spec = UNIT_TYPES[unitTypeId];
    if (!city || !spec) return false;
    if (factionId !== null && city.owner !== factionId) return false;
    if (spec.domain === 'naval' && !city.coastal) return false;

    if (city.producing !== unitTypeId) {
      city.producing = unitTypeId;
      city.progress = 0;
    }
    return true;
  }

  _tryRefuelUnit(unit) {
    if (unit.fuel === null) return false;
    const spec = UNIT_TYPES[unit.type];
    const city = this.getCity(unit.col, unit.row);
    if (city && city.owner === unit.owner) {
      unit.fuel = unit.maxFuel;
      return true;
    }
    if (spec.domain === 'air') {
      // Friendly carrier on same hex or adjacent hex refuels planes & missiles
      for (const other of this.units.values()) {
        if (other.owner === unit.owner && other.type === 'carrier') {
          if (hexDistance(unit, other, this.cols, this.wrapX) <= 1) {
            unit.fuel = unit.maxFuel;
            return true;
          }
        }
      }
    }
    if (spec.domain === 'naval') {
      // Friendly coastal city adjacent or same hex refuels ships
      for (const nb of hexNeighbors(unit.col, unit.row, this.cols, this.rows, this.wrapX)) {
        const nbCity = this.getCity(nb.col, nb.row);
        if (nbCity && nbCity.owner === unit.owner && nbCity.coastal) {
          unit.fuel = unit.maxFuel;
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Process start-of-turn refresh for a faction: city production, unit repair, fuel check, movement reset.
   */
  _beginFactionTurn(factionId) {
    const toRemove = [];
    for (const unit of this.units.values()) {
      if (unit.owner !== factionId) continue;
      const spec = UNIT_TYPES[unit.type];
      unit.movesLeft = spec.move;
      unit.hasAttacked = false;

      // Refuel or check out-of-fuel crash/sink
      const refueled = this._tryRefuelUnit(unit);
      if (unit.fuel !== null && !refueled && unit.fuel <= 0) {
        toRemove.push(unit);
        continue;
      }

      // Repair in friendly city (+3 HP/turn)
      const city = this.getCity(unit.col, unit.row);
      if (city && city.owner === factionId && unit.hp < unit.maxHp) {
        unit.hp = Math.min(unit.maxHp, unit.hp + 3);
      }
    }

    for (const lost of toRemove) {
      this._removeUnit(lost.id);
      this.pushNews(`${FACTIONS[factionId].name} ${UNIT_TYPES[lost.type].name} ran out of fuel and was lost!`, 'warn');
    }

    // Advance city production
    for (const city of this.cities.values()) {
      if (city.owner !== factionId) continue;
      const spec = UNIT_TYPES[city.producing] || UNIT_TYPES.infantry;
      city.progress += 1;
      if (city.progress >= spec.cost) {
        let spawnCol = city.col;
        let spawnRow = city.row;
        // Naval units spawn on adjacent water if available, else coastal city dock
        if (spec.domain === 'naval') {
          const waterNb = hexNeighbors(city.col, city.row, this.cols, this.rows, this.wrapX).find(
            (nb) => this.getTile(nb.col, nb.row)?.terrain === 'water' && this.getUnitsAt(nb.col, nb.row).length === 0
          );
          if (waterNb) {
            spawnCol = waterNb.col;
            spawnRow = waterNb.row;
          }
        }
        this.spawnUnit(spec.id, factionId, spawnCol, spawnRow);
        city.progress = 0;
        this.pushNews(`${city.name} completed ${spec.name} for ${FACTIONS[factionId].name}.`);
      }
    }

    this.updateFog(factionId);
  }

  /**
   * Fog of War & Stealth visibility computation.
   */
  getVisibleHexSet(factionId) {
    const visible = new Set();
    for (const city of this.cities.values()) {
      if (city.owner !== factionId) continue;
      this._markVisionCircle(visible, city.col, city.row, 2);
    }
    for (const unit of this.units.values()) {
      if (unit.owner !== factionId || unit.loadedOn) continue;
      const spec = UNIT_TYPES[unit.type];
      this._markVisionCircle(visible, unit.col, unit.row, spec.vision);
    }
    return visible;
  }

  _markVisionCircle(set, col, row, radius) {
    for (let r = Math.max(0, row - radius); r <= Math.min(this.rows - 1, row + radius); r++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const c = this.wrapX ? wrapCol(col + dc, this.cols) : col + dc;
        if (c < 0 || c >= this.cols) continue;
        if (hexDistance({ col, row }, { col: c, row: r }, this.cols, this.wrapX) <= radius) {
          set.add(hexKey(c, r));
        }
      }
    }
  }

  updateFog(factionId) {
    const exp = this.explored.get(factionId);
    if (!exp) return;
    const vis = this.getVisibleHexSet(factionId);
    for (const k of vis) exp.add(k);
  }

  isUnitVisibleTo(unit, viewerFaction) {
    if (unit.owner === viewerFaction) return true;
    const spec = UNIT_TYPES[unit.type];

    // Stealth submarines require adjacent unit OR destroyer/plane within vision
    if (spec.stealth) {
      for (const other of this.units.values()) {
        if (other.owner !== viewerFaction || other.loadedOn) continue;
        const d = hexDistance(unit, other, this.cols, this.wrapX);
        if (d <= 1) return true;
        const oSpec = UNIT_TYPES[other.type];
        if (oSpec.spotsSub && d <= oSpec.vision) return true;
      }
      return false;
    }

    if (!this.fogEnabled) return true;

    const tile = this.getTile(unit.col, unit.row);
    // Trees obscure land units from distant airborne planes (unless within 1 hex or spotted by land/city)
    for (const city of this.cities.values()) {
      if (city.owner === viewerFaction && hexDistance(unit, city, this.cols, this.wrapX) <= 2) return true;
    }
    for (const other of this.units.values()) {
      if (other.owner !== viewerFaction || other.loadedOn) continue;
      const oSpec = UNIT_TYPES[other.type];
      const d = hexDistance(unit, other, this.cols, this.wrapX);
      if (d > oSpec.vision) continue;
      if (tile?.terrain === 'trees' && oSpec.domain === 'air' && d > 1) continue;
      return true;
    }
    return false;
  }

  /**
   * End current player's turn, run AI factions, and advance to next turn.
   */
  endTurn() {
    if (this.winner) return { winner: this.winner };

    for (const fId of this.activeFactions) {
      if (fId === 1) continue; // human faction
      this._beginFactionTurn(fId);
      this.runAITurn(fId);
      this.checkVictory();
      if (this.winner) return { winner: this.winner };
    }

    this.turn += 1;
    this._beginFactionTurn(1);
    this.checkVictory();
    return { turn: this.turn, winner: this.winner };
  }

  /**
   * AI Commander for faction `factionId`.
   */
  runAITurn(factionId) {
    if (this.winner) return;

    // 1. Choose smart city production
    const ownedUnits = [...this.units.values()].filter((u) => u.owner === factionId);
    const infCount = ownedUnits.filter((u) => u.type === 'infantry').length;
    const navalCount = ownedUnits.filter((u) => UNIT_TYPES[u.type].domain === 'naval').length;
    const airCount = ownedUnits.filter((u) => UNIT_TYPES[u.type].domain === 'air').length;

    for (const city of this.cities.values()) {
      if (city.owner !== factionId) continue;
      if (city.progress === 0) {
        if (infCount < 3) {
          city.producing = 'infantry';
        } else if (city.coastal && navalCount < 3) {
          const navalPool = ['destroyer', 'sub', 'warship', 'carrier', 'transport'];
          city.producing = navalPool[this.rng.nextInt(navalPool.length)];
        } else if (airCount < 2) {
          city.producing = this.rng.next() < 0.65 ? 'plane' : 'missile';
        } else {
          city.producing = this.rng.next() < 0.5 ? 'artillery' : 'infantry';
        }
      }
    }

    // 2. Act with each unit belonging to factionId
    const unitIds = [...this.units.values()].filter((u) => u.owner === factionId && !u.loadedOn).map((u) => u.id);
    for (const uid of unitIds) {
      const unit = this.units.get(uid);
      if (!unit || unit.loadedOn) continue;
      const spec = UNIT_TYPES[unit.type];

      // Attack if a juicy target is already in range
      const immediateTargets = this.getAttackableTargets(unit);
      if (immediateTargets.length > 0) {
        immediateTargets.sort((a, b) => a.hp - b.hp);
        this.attackUnit(unit.id, immediateTargets[0].id);
        continue;
      }

      // Otherwise choose best reachable hex toward nearest objective
      const reachable = this.getReachableHexes(unit);
      if (reachable.size === 0) continue;

      // Low fuel? Return to friendly city/carrier!
      const needFuel = unit.fuel !== null && unit.fuel <= Math.ceil(unit.maxFuel * 0.45);
      const goals = [];

      if (needFuel) {
        for (const c of this.cities.values()) {
          if (c.owner === factionId && (spec.domain !== 'naval' || c.coastal)) {
            goals.push({ col: c.col, row: c.row, weight: 50 });
          }
        }
        if (spec.domain === 'air') {
          for (const u of this.units.values()) {
            if (u.owner === factionId && u.type === 'carrier') {
              goals.push({ col: u.col, row: u.row, weight: 45 });
            }
          }
        }
      } else {
        if (spec.canCapture) {
          for (const c of this.cities.values()) {
            if (c.owner !== factionId) {
              goals.push({ col: c.col, row: c.row, weight: c.owner === 0 ? 40 : 35 });
            }
          }
        }
        for (const other of this.units.values()) {
          if (other.owner !== factionId && !other.loadedOn) {
            goals.push({ col: other.col, row: other.row, weight: 25 });
          }
        }
      }

      if (goals.length === 0) continue;

      let bestStep = null;
      let bestScore = -Infinity;
      for (const cand of reachable.values()) {
        // Immediate city capture is top priority for infantry!
        const city = this.getCity(cand.col, cand.row);
        if (city && city.owner !== factionId && spec.canCapture) {
          bestStep = cand;
          break;
        }
        let score = -Infinity;
        for (const g of goals) {
          const d = hexDistance(cand, g, this.cols, this.wrapX);
          const s = g.weight - d * 4;
          if (s > score) score = s;
        }
        // Slight preference for trees defense for infantry
        const t = this.getTile(cand.col, cand.row)?.terrain;
        if (spec.domain === 'land' && t === 'trees' && !spec.slowInTrees) score += 2;

        if (score > bestScore) {
          bestScore = score;
          bestStep = cand;
        }
      }

      if (bestStep) {
        this.moveUnit(unit.id, bestStep.col, bestStep.row);
        // Check if an enemy is now in range after moving
        const afterTargets = this.getAttackableTargets(unit);
        if (afterTargets.length > 0 && !unit.hasAttacked) {
          afterTargets.sort((a, b) => a.hp - b.hp);
          this.attackUnit(unit.id, afterTargets[0].id);
        }
      }
    }
  }

  /**
   * Check global victory conditions.
   */
  checkVictory() {
    if (this.winner) return this.winner;

    const totalCities = this.cities.size;
    const stats = this.getFactionStats();
    const aliveFactions = stats.filter((s) => s.cities > 0 || s.units > 0);

    for (const s of stats) {
      if (totalCities > 0 && s.cities === totalCities) {
        this.winner = s.id;
        this.pushNews(`🏆 ${s.name} captured all cities and achieved World Domination!`, 'victory');
        return this.winner;
      }
    }

    if (aliveFactions.length === 1) {
      this.winner = aliveFactions[0].id;
      this.pushNews(`🏆 ${aliveFactions[0].name} eliminated all rivals and achieved World Domination!`, 'victory');
      return this.winner;
    }

    return 0;
  }

  getFactionStats() {
    return this.activeFactions.map((id) => {
      let cities = 0;
      for (const c of this.cities.values()) if (c.owner === id) cities++;
      let units = 0;
      for (const u of this.units.values()) if (u.owner === id) units++;
      return {
        id,
        name: FACTIONS[id].name,
        color: FACTIONS[id].color,
        cities,
        units,
      };
    });
  }
}
