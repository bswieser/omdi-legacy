/**
 * JWorld Domination — Interactive HTML5 Canvas Hex Renderer & Tactical Command UI
 */
import {
  FACTIONS,
  JWorldEngine,
  TERRAIN,
  UNIT_TYPES,
  UNIT_TYPE_LIST,
  hexDistance,
  hexKey,
  hexNeighbors,
} from './engine.js';

const SPRITE_DIR = './assets/sprites/';
const ALL_SPRITES = [
  'grass.gif',
  'water.gif',
  'trees.gif',
  'mountains.gif',
  'city.gif',
  'infantry.gif',
  'artillery.gif',
  'missile.gif',
  'plane.gif',
  'destroyer.gif',
  'transport.gif',
  'sub.gif',
  'carrier.gif',
  'warship.gif',
];

const sprites = new Map();
function preloadSprites(onLoad) {
  for (const file of ALL_SPRITES) {
    const img = new Image();
    img.onload = onLoad;
    img.src = SPRITE_DIR + file;
    sprites.set(file, img);
  }
}

function getSprite(file) {
  const img = sprites.get(file);
  if (img && img.complete && img.naturalWidth > 0) return img;
  return null;
}

// Tactical WebAudio cues
class CommandAudio {
  constructor() {
    this.ctx = null;
  }
  play(freq, dur = 0.09, type = 'triangle', slide = null) {
    if (typeof window === 'undefined') return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!this.ctx) this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, now + dur);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

// DOM Refs
const hexCanvas = document.getElementById('hexCanvas');
const ctx = hexCanvas.getContext('2d');
const miniCanvas = document.getElementById('minimapCanvas');
const mctx = miniCanvas.getContext('2d');

const presetSelect = document.getElementById('presetSelect');
const factionSelect = document.getElementById('factionSelect');
const zoomSelect = document.getElementById('zoomSelect');
const btnFog = document.getElementById('btnFog');
const btnAutoTick = document.getElementById('btnAutoTick');
const btnEndTurn = document.getElementById('btnEndTurn');
const btnNewMap = document.getElementById('btnNewMap');

const hudTurn = document.getElementById('hudTurn');
const hudCities = document.getElementById('hudCities');
const hudUnits = document.getElementById('hudUnits');
const hudReady = document.getElementById('hudReady');
const hudHint = document.getElementById('hudHint');

const factionBar = document.getElementById('factionBar');
const newsFeed = document.getElementById('newsFeed');
const unitLegend = document.getElementById('unitLegend');
const tileInspector = document.getElementById('tileInspector');
const cityInspector = document.getElementById('cityInspector');

const victoryOverlay = document.getElementById('victoryOverlay');
const victoryTitle = document.getElementById('victoryTitle');
const victorySubtitle = document.getElementById('victorySubtitle');
const btnVictoryNew = document.getElementById('btnVictoryNew');
const btnVictoryClose = document.getElementById('btnVictoryClose');

// Native pixel-perfect isometric hex sprite geometry (from 19x11 base GIF tiles):
//   Row 0:  .....#########.....  (x = 5..13, 9px flat top)
//   Row 5:  ###################  (x = 0..18, 19px wide)
//   Row 10: .....#########.....  (x = 5..13, 9px flat bottom)
// Adjacent tiles share the exact 1px black border at STEP_X=13, STEP_Y=10, STAGGER_Y=5.
// Taller sprites (trees 14px, mountains 17px, city 18px) bottom-align to the 11px hex base.
const TILE_W = 19;
const TILE_H = 11;
const STEP_X = 13;
const STEP_Y = 10;
const STAGGER_Y = 5;
const TOP_OVERHANG = 7; // city.gif is 18px tall -> 7px above 11px hex base
const MARGIN_X = 12;
const MARGIN_Y = 10;

let pixelScale = Number(zoomSelect?.value) || 3;

const audio = new CommandAudio();
let engine = null;
let campaignSeed = 1999;
let selectedHex = null; // { col, row }
let selectedUnitId = null;
let unloadMode = false;
let reachableMap = new Map();
let attackableIds = new Set();
let autoTickEnabled = false;
let autoTickHandle = null;
let flashHex = null; // { col, row, color, until }

function hexToTileRect(col, row) {
  const s = pixelScale;
  const left = MARGIN_X + col * STEP_X * s;
  const top = MARGIN_Y + (TOP_OVERHANG + row * STEP_Y + (col & 1 ? STAGGER_Y : 0)) * s;
  const width = TILE_W * s;
  const height = TILE_H * s;
  return { left, top, width, height, cx: left + width / 2, cy: top + height / 2 };
}

function sizeCanvasToMap() {
  if (!engine) return;
  const s = pixelScale;
  const nativeW = (engine.cols - 1) * STEP_X + TILE_W;
  const nativeH = TOP_OVERHANG + (engine.rows - 1) * STEP_Y + STAGGER_Y + TILE_H;
  hexCanvas.width = MARGIN_X * 2 + nativeW * s;
  hexCanvas.height = MARGIN_Y * 2 + nativeH * s;
}

function pixelToHex(px, py) {
  const s = pixelScale;
  let best = null;
  let bestScore = Infinity;
  for (let r = 0; r < engine.rows; r++) {
    for (let c = 0; c < engine.cols; c++) {
      const { left, top } = hexToTileRect(c, r);
      const lx = (px - left) / s - 9.0; // native center x = 9.0 (0..18)
      const ly = (py - top) / s - 5.0;  // native center y = 5.0 (0..10)
      // Exact 19x11 isometric hex interior test: |ly| <= 5.5 and |lx| + |ly| <= 9.5
      if (Math.abs(ly) <= 5.5 && Math.abs(lx) + Math.abs(ly) <= 9.5) {
        const score = lx * lx + (ly * 1.6) * (ly * 1.6);
        if (score < bestScore) {
          bestScore = score;
          best = { col: c, row: r };
        }
      }
    }
  }
  return best;
}

/**
 * Traces the exact 19x11 sprite hex outline (for fog masks & tactical overlays only —
 * terrain tiles are rendered directly as pixel-perfect GIF sprites).
 */
function drawSpriteHexPath(context, left, top, inset = 0) {
  const s = pixelScale;
  const x0 = left + inset;
  const x1 = left + 5 * s + inset * 0.5;
  const x2 = left + 14 * s - inset * 0.5;
  const x3 = left + TILE_W * s - inset;
  const y0 = top + inset;
  const ym = top + (TILE_H * s) / 2;
  const y1 = top + TILE_H * s - inset;

  context.beginPath();
  context.moveTo(x1, y0);
  context.lineTo(x2, y0);
  context.lineTo(x3, ym);
  context.lineTo(x2, y1);
  context.lineTo(x1, y1);
  context.lineTo(x0, ym);
  context.closePath();
}

function buildLegend() {
  unitLegend.innerHTML = '';
  for (const u of UNIT_TYPE_LIST) {
    const div = document.createElement('div');
    div.className = 'legend-chip';
    div.title = `${u.name} (${u.domain}) — Atk ${u.atk} / Def ${u.def} / Move ${u.move} / Cost ${u.cost}t. ${u.desc}`;
    div.innerHTML = `
      <img src="${SPRITE_DIR}${u.sprite}" alt="${u.name}" />
      <span><strong>${u.name}</strong><br/><small>${u.atk}/${u.def} · M${u.move}</small></span>
    `;
    unitLegend.appendChild(div);
  }
}

function startNewCampaign({ newSeed = true } = {}) {
  if (newSeed) {
    campaignSeed = ((campaignSeed * 1664525 + 1013904223) >>> 0) || 1999;
  }
  engine = new JWorldEngine({
    preset: presetSelect.value,
    factionCount: Number(factionSelect.value) || 2,
    fogEnabled: btnFog.classList.contains('active'),
    seed: campaignSeed,
  });

  selectedHex = null;
  selectedUnitId = null;
  unloadMode = false;
  reachableMap = new Map();
  attackableIds = new Set();
  victoryOverlay.classList.add('hidden');

  sizeCanvasToMap();

  // Auto-select player's first city so production inspector is immediately informative
  const homeCity = [...engine.cities.values()].find((c) => c.owner === 1);
  if (homeCity) selectedHex = { col: homeCity.col, row: homeCity.row };

  renderAll();
}

function refreshSelectionOverlays() {
  reachableMap = new Map();
  attackableIds = new Set();
  if (!selectedUnitId || !engine) return;

  const u = engine.units.get(selectedUnitId);
  if (!u || u.owner !== 1 || u.loadedOn) {
    selectedUnitId = null;
    unloadMode = false;
    return;
  }
  reachableMap = engine.getReachableHexes(u);
  for (const tgt of engine.getAttackableTargets(u)) {
    attackableIds.add(hexKey(tgt.col, tgt.row));
  }
}

function getUnloadableHexes(transport) {
  const out = new Set();
  if (!transport || transport.type !== 'transport' || transport.cargo.length === 0) return out;
  for (const nb of hexNeighbors(transport.col, transport.row, engine.cols, engine.rows, engine.wrapX)) {
    const t = engine.getTile(nb.col, nb.row)?.terrain;
    if ((t === 'grass' || t === 'trees' || t === 'city') && !engine.getUnitsAt(nb.col, nb.row).some((u) => u.owner !== transport.owner)) {
      out.add(hexKey(nb.col, nb.row));
    }
  }
  return out;
}

function renderHexMap() {
  if (!engine) return;
  ctx.clearRect(0, 0, hexCanvas.width, hexCanvas.height);
  ctx.imageSmoothingEnabled = false;

  const s = pixelScale;
  const visibleSet = engine.fogEnabled ? engine.getVisibleHexSet(1) : null;
  const exploredSet = engine.fogEnabled ? engine.explored.get(1) : null;
  const selectedUnit = selectedUnitId ? engine.units.get(selectedUnitId) : null;
  const unloadSet = unloadMode && selectedUnit ? getUnloadableHexes(selectedUnit) : new Set();

  // Pass 1: Pixel-perfect legacy terrain GIF sprites in strict top-to-bottom painter's order
  // (even columns sit at y = r*10, odd columns sit at y = r*10 + 5, so taller trees/mountains/cities
  // overlap tiles behind them cleanly with zero artificial outer hexes).
  for (let r = 0; r < engine.rows; r++) {
    for (let parity = 0; parity < 2; parity++) {
      for (let c = parity; c < engine.cols; c += 2) {
        const tile = engine.getTile(c, r);
        const { left, top, width, height } = hexToTileRect(c, r);
        const k = hexKey(c, r);

        const isVisible = !engine.fogEnabled || visibleSet.has(k);
        const isExplored = !engine.fogEnabled || exploredSet.has(k);

        if (!isExplored) {
          drawSpriteHexPath(ctx, left, top, 0);
          ctx.fillStyle = '#060c18';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
          ctx.lineWidth = 1;
          ctx.stroke();
          continue;
        }

        const tMeta = TERRAIN[tile.terrain];
        const sprite = getSprite(tMeta.sprite);
        if (sprite) {
          // Bottom-align taller sprites (trees 14px, mountains 17px, city 18px) to the 11px hex base
          const sw = sprite.naturalWidth * s;
          const sh = sprite.naturalHeight * s;
          const dy = top + height - sh;
          ctx.drawImage(sprite, left, dy, sw, sh);
        } else {
          // Fallback only while GIFs are still loading
          drawSpriteHexPath(ctx, left, top, 0);
          ctx.fillStyle =
            tile.terrain === 'water'
              ? '#339999'
              : tile.terrain === 'trees'
                ? '#2d6a36'
                : tile.terrain === 'mountains'
                  ? '#64748b'
                  : tile.terrain === 'city'
                    ? '#94a3b8'
                    : '#ccff66';
          ctx.fill();
          ctx.strokeStyle = '#000';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Fog shroud for explored-but-not-currently-visible tiles
        if (!isVisible) {
          drawSpriteHexPath(ctx, left, top, 0);
          ctx.fillStyle = 'rgba(5, 11, 22, 0.55)';
          ctx.fill();
        }
      }
    }
  }

  // Pass 1b: City faction ownership ring, pennant flag & name caption
  for (const city of engine.cities.values()) {
    const k = hexKey(city.col, city.row);
    if (engine.fogEnabled && !exploredSet.has(k)) continue;
    const { left, top, cx, height } = hexToTileRect(city.col, city.row);
    const fac = FACTIONS[city.owner] || FACTIONS[0];

    drawSpriteHexPath(ctx, left, top, Math.max(1, s * 0.65));
    ctx.strokeStyle = fac.color;
    ctx.lineWidth = Math.max(1.5, s * 0.7);
    ctx.stroke();

    // Small crisp faction flag above city skyline
    const flagX = Math.round(left + 13 * s);
    const flagY = Math.round(top - 6 * s);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(flagX, flagY, Math.max(1, Math.round(s * 0.5)), Math.round(5 * s));
    ctx.fillStyle = fac.color;
    ctx.fillRect(flagX + Math.max(1, Math.round(s * 0.5)), flagY, Math.round(3 * s), Math.round(2.2 * s));

    // City label tucked cleanly at bottom of tile
    ctx.font = `700 ${Math.max(8, Math.round(3.1 * s))}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    const labelY = Math.round(top + height - Math.max(2, s * 0.7));
    ctx.fillStyle = 'rgba(6, 12, 24, 0.9)';
    ctx.fillText(city.name, cx + 1, labelY + 1);
    ctx.fillStyle = fac.color;
    ctx.fillText(city.name, cx, labelY);
  }

  // Pass 2: Tactical Overlays (Reachable, Unloadable, Attackable & Selected) snapped to exact 19x11 hex
  for (const step of reachableMap.values()) {
    const { left, top } = hexToTileRect(step.col, step.row);
    drawSpriteHexPath(ctx, left, top, s * 0.45);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.30)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.5, s * 0.6);
    ctx.stroke();
  }

  for (const k of unloadSet) {
    const [c, r] = k.split(',').map(Number);
    const { left, top } = hexToTileRect(c, r);
    drawSpriteHexPath(ctx, left, top, s * 0.45);
    ctx.fillStyle = 'rgba(34, 197, 94, 0.34)';
    ctx.fill();
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = Math.max(1.8, s * 0.7);
    ctx.stroke();
  }

  for (const k of attackableIds) {
    const [c, r] = k.split(',').map(Number);
    const { left, top } = hexToTileRect(c, r);
    drawSpriteHexPath(ctx, left, top, s * 0.45);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.36)';
    ctx.fill();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = Math.max(2, s * 0.8);
    ctx.stroke();
  }

  // Pass 3: Units — each legacy unit GIF is already a 19x11 hex tile, snapped pixel-for-pixel onto the grid
  const unitsByHex = new Map();
  for (const u of engine.units.values()) {
    if (u.loadedOn) continue;
    if (!engine.isUnitVisibleTo(u, 1)) continue;
    const k = hexKey(u.col, u.row);
    if (!unitsByHex.has(k)) unitsByHex.set(k, []);
    unitsByHex.get(k).push(u);
  }

  for (const [, stack] of unitsByHex.entries()) {
    stack.sort((a, b) => {
      if (a.id === selectedUnitId) return 1;
      if (b.id === selectedUnitId) return -1;
      if (a.owner === 1 && b.owner !== 1) return 1;
      return 0;
    });
    const unit = stack[stack.length - 1];
    const spec = UNIT_TYPES[unit.type];
    const fac = FACTIONS[unit.owner];
    const { left, top, width, height, cx } = hexToTileRect(unit.col, unit.row);

    ctx.save();
    if (unit.owner === 1 && unit.movesLeft === 0 && unit.hasAttacked) {
      ctx.globalAlpha = 0.75;
    }

    const uSprite = getSprite(spec.sprite);
    if (uSprite) {
      ctx.drawImage(uSprite, left, top, uSprite.naturalWidth * s, uSprite.naturalHeight * s);
    } else {
      ctx.fillStyle = fac.color;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(spec.name.slice(0, 3).toUpperCase(), cx, top + height * 0.65);
    }

    // Crisp faction color hex rim inset inside the shared 1px black sprite border
    drawSpriteHexPath(ctx, left, top, Math.max(1, s * 0.65));
    ctx.strokeStyle = unit.id === selectedUnitId ? '#facc15' : fac.color;
    ctx.lineWidth = unit.id === selectedUnitId ? Math.max(2, s * 0.85) : Math.max(1.4, s * 0.55);
    ctx.stroke();

    // Compact HP & Fuel micro-bars tucked neatly along the 9px flat bottom edge of the hex
    const barW = Math.round(9 * s);
    const barX = Math.round(left + 5 * s);
    const hpY = Math.round(top + height - Math.max(3, s * 1.15));
    const barH = Math.max(2, Math.round(s * 0.85));
    const hpRatio = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = 'rgba(6, 12, 24, 0.85)';
    ctx.fillRect(barX, hpY, barW, barH);
    ctx.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#eab308' : '#ef4444';
    ctx.fillRect(barX, hpY, Math.max(1, Math.round(barW * hpRatio)), barH);

    if (unit.fuel !== null) {
      const fRatio = Math.max(0, unit.fuel / unit.maxFuel);
      const fY = hpY - Math.max(2, Math.round(s * 0.65));
      ctx.fillStyle = 'rgba(6, 12, 24, 0.85)';
      ctx.fillRect(barX, fY, barW, Math.max(1.5, Math.round(s * 0.5)));
      ctx.fillStyle = fRatio <= 0.3 ? '#f97316' : '#38bdf8';
      ctx.fillRect(barX, fY, Math.max(1, Math.round(barW * fRatio)), Math.max(1.5, Math.round(s * 0.5)));
    }

    // Ready-to-act indicator pip (top-left flat edge)
    if (unit.owner === 1 && (unit.movesLeft > 0 || (!unit.hasAttacked && engine.getAttackableTargets(unit).length > 0))) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(left + 5.5 * s, top + 2.2 * s, Math.max(2, s * 0.85), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#061220';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Stack count or transport cargo badge (top-right flat edge)
    if (stack.length > 1 || unit.cargo.length > 0) {
      const isStack = stack.length > 1;
      const bx = left + 13.5 * s;
      const by = top + 2.2 * s;
      const br = Math.max(4.5, s * 1.9);
      ctx.fillStyle = isStack ? '#facc15' : '#22c55e';
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#061220';
      ctx.font = `bold ${Math.max(8, Math.round(2.8 * s))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(isStack ? String(stack.length) : `+${unit.cargo.length}`, bx, by + Math.max(2.5, s * 0.9));
    }

    ctx.restore();
  }

  // Selected hex highlight ring (drawn after units so selection is always unmistakable)
  if (selectedHex) {
    const { left, top } = hexToTileRect(selectedHex.col, selectedHex.row);
    drawSpriteHexPath(ctx, left, top, 0.5);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(2, s * 0.85);
    ctx.stroke();
  }

  // Combat flash ring
  if (flashHex && Date.now() < flashHex.until) {
    const { left, top } = hexToTileRect(flashHex.col, flashHex.row);
    drawSpriteHexPath(ctx, left, top, 0.5);
    ctx.strokeStyle = flashHex.color;
    ctx.lineWidth = Math.max(3, s * 1.2);
    ctx.stroke();
  }
}

function renderMinimap() {
  if (!engine) return;
  const cw = miniCanvas.width / engine.cols;
  const ch = miniCanvas.height / engine.rows;
  const visibleSet = engine.fogEnabled ? engine.getVisibleHexSet(1) : null;
  const exploredSet = engine.fogEnabled ? engine.explored.get(1) : null;

  mctx.clearRect(0, 0, miniCanvas.width, miniCanvas.height);

  for (let r = 0; r < engine.rows; r++) {
    for (let c = 0; c < engine.cols; c++) {
      const k = hexKey(c, r);
      if (engine.fogEnabled && !exploredSet.has(k)) {
        mctx.fillStyle = '#060c18';
        mctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
        continue;
      }
      const t = engine.getTile(c, r).terrain;
      mctx.fillStyle =
        t === 'water'
          ? '#0c3559'
          : t === 'trees'
            ? '#1d4d2c'
            : t === 'mountains'
              ? '#64748b'
              : t === 'city'
                ? '#e2e8f0'
                : '#2d6a36';
      mctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);

      if (engine.fogEnabled && !visibleSet.has(k)) {
        mctx.fillStyle = 'rgba(5,11,22,0.45)';
        mctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
      }
    }
  }

  for (const city of engine.cities.values()) {
    if (engine.fogEnabled && !exploredSet.has(hexKey(city.col, city.row))) continue;
    mctx.fillStyle = FACTIONS[city.owner].color;
    mctx.fillRect(city.col * cw + 1, city.row * ch + 1, Math.max(4, cw - 2), Math.max(4, ch - 2));
  }

  for (const u of engine.units.values()) {
    if (u.loadedOn || !engine.isUnitVisibleTo(u, 1)) continue;
    mctx.fillStyle = FACTIONS[u.owner].color;
    mctx.beginPath();
    mctx.arc(u.col * cw + cw / 2, u.row * ch + ch / 2, 2.5, 0, Math.PI * 2);
    mctx.fill();
  }
}

function updateUI() {
  if (!engine) return;
  const stats = engine.getFactionStats();
  const p1 = stats.find((s) => s.id === 1) || { cities: 0, units: 0 };
  const readyUnits = [...engine.units.values()].filter(
    (u) => u.owner === 1 && !u.loadedOn && (u.movesLeft > 0 || (!u.hasAttacked && engine.getAttackableTargets(u).length > 0))
  );

  hudTurn.textContent = String(engine.turn);
  hudCities.textContent = `${p1.cities} / ${engine.cities.size}`;
  hudUnits.textContent = String(p1.units);
  hudReady.textContent = String(readyUnits.length);

  // Faction scoreboard
  factionBar.innerHTML = '';
  for (const s of stats) {
    const row = document.createElement('div');
    row.className = 'faction-row';
    row.style.borderLeftColor = s.color;
    row.innerHTML = `
      <strong>${s.name}</strong>
      <span>🏙 ${s.cities} · ⚔ ${s.units}</span>
    `;
    factionBar.appendChild(row);
  }

  // News feed
  newsFeed.innerHTML = '';
  for (const item of engine.news.slice(-12).reverse()) {
    const div = document.createElement('div');
    div.className = `news-item ${item.kind}`;
    div.textContent = `[T${item.turn}] ${item.text}`;
    newsFeed.appendChild(div);
  }

  renderInspectors();

  if (engine.winner) {
    const winFac = FACTIONS[engine.winner];
    victoryTitle.textContent = engine.winner === 1 ? 'Victory — World Dominated!' : `${winFac.name} Dominates!`;
    victorySubtitle.textContent = `${winFac.name} conquered the globe on Turn ${engine.turn}.`;
    victoryOverlay.classList.remove('hidden');
    stopAutoTick();
  }
}

function renderInspectors() {
  if (!selectedHex || !engine) {
    tileInspector.innerHTML = '<p class="muted">Select any hex on the map to inspect terrain, garrison, fuel, and combat specs.</p>';
    cityInspector.innerHTML = '<p class="muted">Click an Azure Alliance city to assign its production queue.</p>';
    return;
  }

  const { col, row } = selectedHex;
  const tile = engine.getTile(col, row);
  const tMeta = TERRAIN[tile.terrain];
  const unitsHere = engine.getUnitsAt(col, row).filter((u) => engine.isUnitVisibleTo(u, 1));
  const city = engine.getCity(col, row);

  let html = `
    <div class="insp-card">
      <div class="insp-head">
        <img src="${SPRITE_DIR}${tMeta.sprite}" alt="${tMeta.name}" />
        <div>
          <strong>${city ? `${city.name} (${city.coastal ? 'Seaside City' : 'Inland City'})` : tMeta.name}</strong><br/>
          <small class="muted">Hex (${col}, ${row}) · Def +${Math.round(tMeta.defBonus * 100)}%</small>
        </div>
      </div>
    </div>
  `;

  for (const u of unitsHere) {
    const spec = UNIT_TYPES[u.type];
    const fac = FACTIONS[u.owner];
    const isSel = u.id === selectedUnitId;
    html += `
      <div class="insp-card" style="border-color:${isSel ? '#facc15' : fac.color}">
        <div class="insp-head">
          <img src="${SPRITE_DIR}${spec.sprite}" alt="${spec.name}" />
          <div>
            <strong style="color:${fac.color}">${spec.name}</strong> <small>(${fac.name})</small><br/>
            <small class="muted">${spec.desc}</small>
          </div>
        </div>
        <div class="stat-grid">
          <div class="stat-box"><span>HP</span><strong>${u.hp}/${u.maxHp}</strong></div>
          <div class="stat-box"><span>Moves</span><strong>${u.movesLeft}/${u.maxMoves}</strong></div>
          <div class="stat-box"><span>Atk/Def</span><strong>${spec.atk}/${spec.def}</strong></div>
          <div class="stat-box"><span>Fuel</span><strong>${u.fuel === null ? '∞' : `${u.fuel}/${u.maxFuel}`}</strong></div>
          <div class="stat-box"><span>Range</span><strong>${spec.attackRange}</strong></div>
          <div class="stat-box"><span>Domain</span><strong>${spec.domain}</strong></div>
        </div>
        ${
          u.owner === 1 && unitsHere.length > 1 && !isSel
            ? `<button class="action-btn" data-select-unit="${u.id}" type="button">Select ${spec.name}</button>`
            : ''
        }
        ${
          u.owner === 1 && u.type === 'transport' && u.cargo.length > 0
            ? `<button class="action-btn ${unloadMode ? 'active' : ''}" id="btnToggleUnload" type="button">⚓ ${unloadMode ? 'Cancel Unload' : `Unload Cargo (${u.cargo.length})`}</button>`
            : ''
        }
      </div>
    `;
  }

  tileInspector.innerHTML = html;

  tileInspector.querySelectorAll('[data-select-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedUnitId = Number(btn.dataset.selectUnit);
      unloadMode = false;
      renderAll();
    });
  });

  const btnUnload = tileInspector.querySelector('#btnToggleUnload');
  if (btnUnload) {
    btnUnload.addEventListener('click', () => {
      unloadMode = !unloadMode;
      hudHint.textContent = unloadMode
        ? 'Click a green adjacent coastal hex to unload troops.'
        : 'Click a cyan hex to move or red hex to attack.';
      renderAll();
    });
  }

  // City Production Inspector
  if (city && city.owner === 1) {
    const curSpec = UNIT_TYPES[city.producing] || UNIT_TYPES.infantry;
    let cHtml = `
      <div class="insp-card">
        <strong>${city.name}</strong>
        <small class="muted">${city.coastal ? '⚓ Seaside Port — All 9 Units Available' : '⛰ Inland City — Land & Air Only'}</small>
        <div>Producing: <strong>${curSpec.name}</strong> (${city.progress}/${curSpec.cost} turns)</div>
      </div>
      <div class="prod-grid">
    `;
    for (const u of UNIT_TYPE_LIST) {
      const locked = u.domain === 'naval' && !city.coastal;
      const active = city.producing === u.id;
      cHtml += `
        <button class="prod-btn ${active ? 'active' : ''}" data-prod="${u.id}" ${locked ? 'disabled' : ''} type="button">
          <img src="${SPRITE_DIR}${u.sprite}" alt="${u.name}" />
          <div>
            <strong>${u.name}</strong><br/>
            <small class="muted">${u.domain.toUpperCase()} · A${u.atk}/D${u.def}/M${u.move}</small>
          </div>
          <span><strong>${u.cost}t</strong></span>
        </button>
      `;
    }
    cHtml += '</div>';
    cityInspector.innerHTML = cHtml;

    cityInspector.querySelectorAll('[data-prod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        engine.setCityProduction(city.col, city.row, btn.dataset.prod, 1);
        audio.play(520, 0.06, 'triangle');
        renderAll();
      });
    });
  } else if (city) {
    const ownerName = FACTIONS[city.owner]?.name || 'Neutral';
    cityInspector.innerHTML = `<p class="muted"><strong>${city.name}</strong> is held by ${ownerName}. Capture it with Infantry to command its production!</p>`;
  } else {
    cityInspector.innerHTML = '<p class="muted">Click an Azure Alliance city to assign its production queue (seaside cities unlock Naval vessels).</p>';
  }
}

function renderAll() {
  refreshSelectionOverlays();
  renderHexMap();
  renderMinimap();
  updateUI();
}

function triggerFlash(col, row, color) {
  flashHex = { col, row, color, until: Date.now() + 260 };
  setTimeout(() => renderHexMap(), 280);
}

// Canvas Click Handler
hexCanvas.addEventListener('click', (e) => {
  if (!engine) return;
  const rect = hexCanvas.getBoundingClientRect();
  const scaleX = hexCanvas.width / rect.width;
  const scaleY = hexCanvas.height / rect.height;
  const px = (e.clientX - rect.left) * scaleX;
  const py = (e.clientY - rect.top) * scaleY;

  const hit = pixelToHex(px, py);
  if (!hit) return;

  const k = hexKey(hit.col, hit.row);
  const selUnit = selectedUnitId ? engine.units.get(selectedUnitId) : null;

  // 1. Unload transport cargo if in unload mode
  if (selUnit && unloadMode) {
    const res = engine.unloadTransport(selUnit.id, hit.col, hit.row);
    if (res.ok) {
      audio.play(600, 0.08, 'triangle', 760);
      unloadMode = false;
      selectedHex = { col: hit.col, row: hit.row };
      selectedUnitId = res.unloaded.id;
      hudHint.textContent = `Unloaded ${UNIT_TYPES[res.unloaded.type].name}!`;
      renderAll();
      return;
    }
    unloadMode = false;
  }

  // 2. Attack highlighted enemy unit
  if (selUnit && attackableIds.has(k)) {
    const enemy = engine.getUnitsAt(hit.col, hit.row).find((u) => u.owner !== 1);
    if (enemy) {
      const res = engine.attackUnit(selUnit.id, enemy.id);
      if (res.ok) {
        audio.play(res.defenderDestroyed ? 160 : 240, 0.14, 'sawtooth', 80);
        triggerFlash(hit.col, hit.row, '#f43f5e');
        hudHint.textContent = res.capturedCity
          ? `Captured ${res.capturedCity.name}!`
          : `Dealt ${res.dmgToDef} damage${res.defenderDestroyed ? ' — Enemy destroyed!' : ''}.`;
        if (res.attackerDestroyed) selectedUnitId = null;
        selectedHex = { col: hit.col, row: hit.row };
        renderAll();
        return;
      }
    }
  }

  // 3. Move selected friendly unit to reachable hex
  if (selUnit && reachableMap.has(k)) {
    const res = engine.moveUnit(selUnit.id, hit.col, hit.row);
    if (res.ok) {
      audio.play(res.capturedCity ? 660 : 420, 0.08, 'triangle', res.capturedCity ? 990 : 500);
      selectedHex = { col: hit.col, row: hit.row };
      if (res.embarked) {
        const transport = engine.getUnitsAt(hit.col, hit.row).find((u) => u.type === 'transport' && u.owner === 1);
        selectedUnitId = transport ? transport.id : null;
        hudHint.textContent = 'Troops embarked onto Transport!';
      } else if (res.capturedCity) {
        hudHint.textContent = `Captured ${res.capturedCity.name}!`;
      } else {
        hudHint.textContent = 'Unit moved.';
      }
      renderAll();
      return;
    }
  }

  // 4. Select hex & friendly unit (cycle stack if clicking same hex)
  selectedHex = hit;
  unloadMode = false;
  const friendlyUnits = engine.getUnitsAt(hit.col, hit.row).filter((u) => u.owner === 1);
  if (friendlyUnits.length > 0) {
    const curIdx = friendlyUnits.findIndex((u) => u.id === selectedUnitId);
    const nextUnit = friendlyUnits[(curIdx + 1) % friendlyUnits.length];
    selectedUnitId = nextUnit.id;
    hudHint.textContent = `${UNIT_TYPES[nextUnit.type].name} selected — click cyan hex to move or red target to attack.`;
  } else {
    selectedUnitId = null;
    const city = engine.getCity(hit.col, hit.row);
    hudHint.textContent = city
      ? `${city.name} inspected.`
      : `${TERRAIN[engine.getTile(hit.col, hit.row).terrain].name} (${hit.col}, ${hit.row}).`;
  }
  renderAll();
});

function doEndTurn() {
  if (!engine || engine.winner) return;
  engine.endTurn();
  audio.play(360, 0.08, 'triangle', 480);
  unloadMode = false;
  renderAll();
}

function stopAutoTick() {
  autoTickEnabled = false;
  if (autoTickHandle) clearInterval(autoTickHandle);
  autoTickHandle = null;
  btnAutoTick.classList.remove('active');
  btnAutoTick.textContent = '⏱ Auto-Tick: Off';
}

function toggleAutoTick() {
  if (autoTickEnabled) {
    stopAutoTick();
  } else {
    autoTickEnabled = true;
    btnAutoTick.classList.add('active');
    btnAutoTick.textContent = '⏱ Auto-Tick: On';
    autoTickHandle = setInterval(() => {
      if (!engine || engine.winner) {
        stopAutoTick();
        return;
      }
      doEndTurn();
    }, 2200);
  }
}

// Controls & Shortcuts
btnEndTurn.addEventListener('click', doEndTurn);
btnAutoTick.addEventListener('click', toggleAutoTick);
btnNewMap.addEventListener('click', () => {
  stopAutoTick();
  startNewCampaign({ newSeed: true });
});
presetSelect.addEventListener('change', () => {
  stopAutoTick();
  startNewCampaign({ newSeed: true });
});
factionSelect.addEventListener('change', () => {
  stopAutoTick();
  startNewCampaign({ newSeed: true });
});
if (zoomSelect) {
  zoomSelect.addEventListener('change', () => {
    pixelScale = Number(zoomSelect.value) || 3;
    sizeCanvasToMap();
    renderHexMap();
  });
}
btnFog.addEventListener('click', () => {
  const active = btnFog.classList.toggle('active');
  btnFog.textContent = active ? '🌫 Fog: On' : '🌫 Fog: Off';
  if (engine) {
    engine.fogEnabled = active;
    engine.updateFog(1);
    renderAll();
  }
});
btnVictoryNew.addEventListener('click', () => startNewCampaign({ newSeed: true }));
btnVictoryClose.addEventListener('click', () => victoryOverlay.classList.add('hidden'));

window.addEventListener('keydown', (e) => {
  if (!engine) return;
  if (e.key === ' ') {
    e.preventDefault();
    doEndTurn();
  } else if (e.key === 'Tab') {
    e.preventDefault();
    const ready = [...engine.units.values()].filter((u) => u.owner === 1 && !u.loadedOn && u.movesLeft > 0);
    if (ready.length > 0) {
      const idx = ready.findIndex((u) => u.id === selectedUnitId);
      const next = ready[(idx + 1) % ready.length];
      selectedUnitId = next.id;
      selectedHex = { col: next.col, row: next.row };
      unloadMode = false;
      renderAll();
    }
  }
});

// Boot
buildLegend();
preloadSprites(() => {
  if (engine) renderHexMap();
});
startNewCampaign({ newSeed: false });
