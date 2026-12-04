/**
 * JSnakes! Browser Frontend (Canvas Renderer, Legacy GIF Loader, WebAudio SFX, Input)
 */
import {
  B_APPLE,
  B_CHERRIES,
  B_DEAD,
  B_LIME,
  B_PLUM,
  B_ROCK,
  EAST,
  JSnakesEngine,
  NORTH,
  SNAKE_ROSTER,
  SOUTH,
  TURN_LEFT,
  TURN_RIGHT,
  WEST,
  parseMapText,
} from './engine.js';
import { BUNDLED_MAPS } from './maps-data.js';

const THEME_CONFIG = {
  classic: {
    dir: './assets/images/',
    grass: ['grass1.gif', 'grass2.gif', 'grass3.gif', 'grass4.gif'],
    rock: ['rock1.gif', 'rock2.gif', 'rock3.gif', 'rock4.gif'],
    fruit: ['lime.gif', 'cherries.gif', 'plum.gif', 'apple.gif'],
    happy: ['happy1.gif', 'happy2.gif', 'happy3.gif', 'happy4.gif'],
  },
  cycles: {
    dir: './assets/cycles/',
    grass: ['bg1.gif', 'bg2.gif', 'bg3.gif', 'bg4.gif'],
    rock: ['wall1.gif', 'wall2.gif', 'wall3.gif', 'wall4.gif'],
    fruit: ['pp1.gif', 'pp2.gif', 'pp3.gif', 'pp4.gif'],
    happy: ['kill1.gif', 'kill2.gif', 'kill3.gif', 'kill4.gif'],
  },
};

class RetroAudio {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration, type = 'square', gainPeak = 0.08, slideTo = null) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playEvent(ev) {
    if (!this.enabled) return;
    switch (ev.type) {
      case 'eat':
        this.tone(520, 0.08, 'triangle', 0.09, 780);
        break;
      case 'apple':
        this.tone(523, 0.09, 'square', 0.07, 659);
        setTimeout(() => this.tone(784, 0.14, 'square', 0.07, 1046), 70);
        break;
      case 'die':
      case 'coil_bonk':
        this.tone(220, 0.18, 'sawtooth', 0.09, 70);
        break;
      case 'happy_kill':
        this.tone(420, 0.12, 'sawtooth', 0.08, 120);
        setTimeout(() => this.tone(180, 0.16, 'square', 0.08, 60), 90);
        break;
      case 'exit_bonus':
        this.tone(587, 0.09, 'triangle', 0.09, 880);
        setTimeout(() => this.tone(880, 0.18, 'triangle', 0.09, 1174), 85);
        break;
      case 'exit_penalty':
        this.tone(260, 0.22, 'sawtooth', 0.07, 150);
        break;
      case 'round_end':
        this.tone(440, 0.1, 'triangle', 0.08);
        setTimeout(() => this.tone(554, 0.1, 'triangle', 0.08), 100);
        setTimeout(() => this.tone(659, 0.2, 'triangle', 0.09), 200);
        break;
    }
  }
}

class SpriteBank {
  constructor() {
    this.cache = new Map();
    this.theme = 'classic';
    this.onLoadCallback = null;
  }

  loadTheme(themeName, onReady) {
    this.theme = themeName;
    this.onLoadCallback = onReady;
    const cfg = THEME_CONFIG[themeName];
    if (!cfg) return;

    const files = [
      ...cfg.grass,
      ...cfg.rock,
      ...cfg.fruit,
      ...cfg.happy,
    ];
    for (let s = 1; s <= 8; s++) {
      for (let seg = 1; seg <= 14; seg++) {
        files.push(`s${s}${seg}.gif`);
      }
    }
    for (let seg = 1; seg <= 14; seg++) {
      files.push(`dead${seg}.gif`);
    }

    for (const file of files) {
      const key = `${themeName}/${file}`;
      if (this.cache.has(key)) continue;
      const img = new Image();
      img.onload = () => {
        if (this.onLoadCallback) this.onLoadCallback();
      };
      img.src = cfg.dir + file;
      this.cache.set(key, img);
    }
  }

  get(file) {
    const img = this.cache.get(`${this.theme}/${file}`);
    if (img && img.complete && img.naturalWidth > 0) return img;
    return null;
  }

  getGrass(idx) {
    return this.get(THEME_CONFIG[this.theme].grass[idx & 3]);
  }
  getRock(idx) {
    return this.get(THEME_CONFIG[this.theme].rock[idx & 3]);
  }
  getFruit(idx) {
    return this.get(THEME_CONFIG[this.theme].fruit[idx & 3]);
  }
  getHappy(idx) {
    return this.get(THEME_CONFIG[this.theme].happy[idx & 3]);
  }
  getSnake(snakeId, seg) {
    if (seg < 0 || seg > 13) return null;
    if (snakeId === 0) return this.get(`dead${seg + 1}.gif`);
    return this.get(`s${snakeId}${seg + 1}.gif`);
  }
}

// DOM References
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const mapSelect = document.getElementById('mapSelect');
const modeSelect = document.getElementById('modeSelect');
const botCountRange = document.getElementById('botCountRange');
const botCountLabel = document.getElementById('botCountLabel');
const speedSelect = document.getElementById('speedSelect');
const happySelect = document.getElementById('happySelect');
const btnThemeClassic = document.getElementById('btnThemeClassic');
const btnThemeCycles = document.getElementById('btnThemeCycles');
const btnAudio = document.getElementById('btnAudio');
const btnPause = document.getElementById('btnPause');
const btnRestart = document.getElementById('btnRestart');
const btnNewMatch = document.getElementById('btnNewMatch');
const hudMapName = document.getElementById('hudMapName');
const hudFruit = document.getElementById('hudFruit');
const hudHappies = document.getElementById('hudHappies');
const hudTick = document.getElementById('hudTick');
const hudPhase = document.getElementById('hudPhase');
const scoreboardList = document.getElementById('scoreboardList');
const eventLog = document.getElementById('eventLog');
const overlayBanner = document.getElementById('overlayBanner');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySubtitle = document.getElementById('overlaySubtitle');
const btnOverlayRestart = document.getElementById('btnOverlayRestart');
const btnOverlayNext = document.getElementById('btnOverlayNext');

// Application State
const audio = new RetroAudio();
const sprites = new SpriteBank();
let mapsCatalog = BUNDLED_MAPS;
let engine = null;
let cumulativeScores = new Int32Array(8);
let paused = false;
let timerHandle = null;
let tilePx = 24;
let roundSeed = Date.now() & 0xffff;

async function loadCatalog() {
  try {
    const res = await fetch('./assets/maps/maps.json');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json) && json.length > 0) {
        mapsCatalog = json;
      }
    }
  } catch {
    // Fallback cleanly to bundled maps when opened via file://
  }

  mapSelect.innerHTML = '';
  mapsCatalog.forEach((m, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `${m.order}. ${m.name} (${m.cols}×${m.rows})`;
    mapSelect.appendChild(opt);
  });
}

function getActiveAndHumanSnakes() {
  const mode = modeSelect.value;
  const botCount = Number(botCountRange.value);
  let humanSnakes = [];
  let total = botCount;

  if (mode === '1p') {
    humanSnakes = [1];
    total = Math.min(8, 1 + botCount);
  } else if (mode === '2p') {
    humanSnakes = [1, 2];
    total = Math.min(8, 2 + botCount);
  } else {
    humanSnakes = [];
    total = Math.min(8, Math.max(2, botCount + 1));
  }

  const activeSnakes = [];
  for (let id = 1; id <= total; id++) activeSnakes.push(id);
  return { activeSnakes, humanSnakes };
}

function startRound({ resetScores = false, nextSeed = true } = {}) {
  if (resetScores) {
    cumulativeScores = new Int32Array(8);
  }
  if (nextSeed) {
    roundSeed = ((roundSeed * 1664525 + 1013904223) >>> 0) || 1998;
  }

  const mapEntry = mapsCatalog[Number(mapSelect.value) || 0];
  const parsed = parseMapText(mapEntry.raw);
  const { activeSnakes, humanSnakes } = getActiveAndHumanSnakes();

  engine = new JSnakesEngine(parsed, {
    seed: roundSeed,
    activeSnakes,
    humanSnakes,
    extraHappies: Number(happySelect.value) || 0,
    cumulativeScores,
  });

  tilePx = engine.cols >= 35 ? 18 : 24;
  canvas.width = engine.cols * tilePx;
  canvas.height = engine.rows * tilePx;

  paused = false;
  btnPause.textContent = '⏸ Pause';
  overlayBanner.classList.add('hidden');

  render();
  updateHud();
  scheduleLoop();
}

function scheduleLoop() {
  if (timerHandle) clearInterval(timerHandle);
  const ms = Number(speedSelect.value) || 210;
  timerHandle = setInterval(() => {
    if (paused || !engine || engine.roundOver) return;
    const newEvents = engine.step();
    for (const ev of newEvents) {
      audio.playEvent(ev);
    }
    cumulativeScores = new Int32Array(engine.totalScores);
    render();
    updateHud();

    if (engine.roundOver) {
      showRoundOver();
    }
  }, ms);
}

function showRoundOver() {
  const board = engine.getScoreboard();
  const winner = engine.winnerId ? SNAKE_ROSTER[engine.winnerId - 1] : null;
  overlayTitle.textContent = winner ? `${winner.name} Wins the Round!` : 'Round Over';
  const top = board[0];
  overlaySubtitle.textContent = top
    ? `Leader: ${top.name} (${top.totalScore} total pts · ${top.roundScore >= 0 ? '+' : ''}${top.roundScore} this round)`
    : 'All snakes finished.';
  overlayBanner.classList.remove('hidden');
}

function render() {
  if (!engine) return;
  ctx.imageSmoothingEnabled = false;
  const isCycles = sprites.theme === 'cycles';

  // 1. Background & Foreground grid
  for (let y = 0; y < engine.rows; y++) {
    for (let x = 0; x < engine.cols; x++) {
      const px = x * tilePx;
      const py = y * tilePx;

      // Draw background grass / grid tile
      const bgVal = engine.getBg(x, y);
      const bgImg = sprites.getGrass(bgVal);
      if (bgImg) {
        ctx.drawImage(bgImg, px, py, tilePx, tilePx);
      } else {
        ctx.fillStyle = isCycles ? ((x + y) % 2 ? '#071124' : '#09152b') : ((x + y) % 2 ? '#1c4420' : '#183b1c');
        ctx.fillRect(px, py, tilePx, tilePx);
      }

      // Subtle border gate hint when all fruit is gone!
      if (
        engine.fruitCount === 0 &&
        (x === 0 || y === 0 || x === engine.cols - 1 || y === engine.rows - 1) &&
        engine.getFg(x, y) < B_ROCK
      ) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
        ctx.fillRect(px, py, tilePx, tilePx);
      }

      // Draw foreground entity
      const fg = engine.getFg(x, y);
      if (fg < 4) continue;

      if (fg < 8) {
        const rockImg = sprites.getRock(fg - B_ROCK);
        if (rockImg) {
          ctx.drawImage(rockImg, px, py, tilePx, tilePx);
        } else {
          ctx.fillStyle = isCycles ? '#1d4ed8' : '#64748b';
          ctx.fillRect(px + 1, py + 1, tilePx - 2, tilePx - 2);
        }
      } else if (fg < 0x0c) {
        const fruitImg = sprites.getFruit(fg - B_LIME);
        if (fruitImg) {
          ctx.drawImage(fruitImg, px, py, tilePx, tilePx);
        } else {
          const fallbackColors = ['#84cc16', '#ef4444', '#a855f7', '#f97316'];
          ctx.fillStyle = fallbackColors[fg - B_LIME];
          ctx.beginPath();
          ctx.arc(px + tilePx / 2, py + tilePx / 2, tilePx * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (fg >= 0x10 && fg < 0x90) {
        const snakeId = fg >> 4;
        const seg = fg & 0xf;
        const sImg = sprites.getSnake(snakeId, seg);
        if (sImg) {
          ctx.drawImage(sImg, px, py, tilePx, tilePx);
        } else {
          ctx.fillStyle = SNAKE_ROSTER[snakeId - 1].color;
          ctx.fillRect(px + 2, py + 2, tilePx - 4, tilePx - 4);
        }
      } else if (fg >= B_DEAD) {
        const seg = fg & 0xf;
        const dImg = sprites.getSnake(0, seg);
        if (dImg) {
          ctx.drawImage(dImg, px, py, tilePx, tilePx);
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(px + 2, py + 2, tilePx - 4, tilePx - 4);
        }
      }
    }
  }

  // 2. Floating Evil Happies on top
  for (const happy of engine.happies) {
    const px = happy.x * tilePx;
    const py = happy.y * tilePx;
    const hImg = sprites.getHappy(happy.frame);
    if (hImg) {
      ctx.drawImage(hImg, px, py, tilePx, tilePx);
    } else {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(px + tilePx / 2, py + tilePx / 2, tilePx * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function updateHud() {
  if (!engine) return;
  hudMapName.textContent = engine.map.name;
  hudFruit.textContent = `${engine.fruitCount} / ${engine.initialFruitCount}`;
  hudHappies.textContent = String(engine.happies.length);
  hudTick.textContent = String(engine.tickCount);

  if (engine.roundOver) {
    hudPhase.textContent = 'Round Complete';
    hudPhase.classList.remove('exit-now');
  } else if (engine.fruitCount === 0) {
    hudPhase.textContent = '🚪 All Fruit Gone — Exit Garden!';
    hudPhase.classList.add('exit-now');
  } else {
    hudPhase.textContent = '🍎 Eat Fruit & Trap Rivals';
    hudPhase.classList.remove('exit-now');
  }

  // Scoreboard
  const board = engine.getScoreboard();
  scoreboardList.innerHTML = '';
  for (const row of board) {
    const el = document.createElement('div');
    el.className = `score-row ${row.status === 'dead' ? 'dead' : ''}`;

    const statusBadge =
      row.status === 'dead'
        ? '<span class="badge dead">Dead</span>'
        : row.status === 'exited' || row.status === 'exiting'
          ? '<span class="badge exited">Exited</span>'
          : row.isHuman
            ? `<span class="badge human">P${row.id}</span>`
            : '<span class="badge bot">AI</span>';

    el.innerHTML = `
      <span class="score-dot" style="background:${row.color}"></span>
      <div class="score-meta">
        <div class="score-name">${row.name} ${statusBadge}</div>
        <div class="score-sub">Len ${row.length} · 🍎 ${row.fruits}${row.kills ? ` · 💀 ${row.kills}` : ''}</div>
      </div>
      <div class="score-pts">
        <strong>${row.totalScore}</strong>
        <span>${row.roundScore >= 0 ? '+' : ''}${row.roundScore} rnd</span>
      </div>
    `;
    scoreboardList.appendChild(el);
  }

  // Recent Garden Log
  const recent = engine.events.slice(-14).reverse();
  eventLog.innerHTML = '';
  if (recent.length === 0) {
    eventLog.innerHTML = '<div class="event-item">Arena started. Slither forth!</div>';
  } else {
    for (const ev of recent) {
      const div = document.createElement('div');
      const cls =
        ev.type === 'die' || ev.type === 'happy_kill' || ev.type === 'exit_penalty'
          ? 'bad'
          : ev.type === 'apple' || ev.type === 'exit_bonus' || ev.type === 'coil_bonk' || ev.type === 'round_end'
            ? 'bonus'
            : 'good';
      div.className = `event-item ${cls}`;
      div.textContent = `[t${ev.tick}] ${ev.text}`;
      eventLog.appendChild(div);
    }
  }
}

function setTheme(themeName) {
  document.documentElement.dataset.theme = themeName;
  btnThemeClassic.classList.toggle('active', themeName === 'classic');
  btnThemeCycles.classList.toggle('active', themeName === 'cycles');
  sprites.loadTheme(themeName, () => render());
  render();
}

function togglePause() {
  if (!engine || engine.roundOver) return;
  paused = !paused;
  btnPause.textContent = paused ? '▶ Resume' : '⏸ Pause';
}

// Keyboard Controls (preserving JSnakes defaults + Local 2P)
window.addEventListener('keydown', (e) => {
  if (!engine) return;
  const key = e.key;
  const lower = key.toLowerCase();

  if (key === ' ' || lower === 'p') {
    e.preventDefault();
    togglePause();
    return;
  }
  if (lower === 'r') {
    e.preventDefault();
    startRound();
    return;
  }

  const mode = modeSelect.value;

  // Player 1 (Blue): WASD + Z/X relative turns (+ Arrows when in 1P mode)
  if (engine.humanSet.has(1)) {
    if (lower === 'w') { e.preventDefault(); engine.setDirection(1, NORTH); }
    else if (lower === 'd') { e.preventDefault(); engine.setDirection(1, EAST); }
    else if (lower === 'a') { e.preventDefault(); engine.setDirection(1, WEST); }
    else if (lower === 's') { e.preventDefault(); engine.setDirection(1, SOUTH); }
    else if (lower === 'z') { e.preventDefault(); engine.turnSnake(1, TURN_LEFT); }
    else if (lower === 'x') { e.preventDefault(); engine.turnSnake(1, TURN_RIGHT); }
  }

  // Arrow keys: P2 in 2P mode, P1 in 1P mode
  const arrowTarget = mode === '2p' ? 2 : 1;
  if (engine.humanSet.has(arrowTarget)) {
    if (key === 'ArrowUp') { e.preventDefault(); engine.setDirection(arrowTarget, NORTH); }
    else if (key === 'ArrowRight') { e.preventDefault(); engine.setDirection(arrowTarget, EAST); }
    else if (key === 'ArrowLeft') { e.preventDefault(); engine.setDirection(arrowTarget, WEST); }
    else if (key === 'ArrowDown') { e.preventDefault(); engine.setDirection(arrowTarget, SOUTH); }
  }
});

// Touch / Mouse D-Pad
document.querySelectorAll('.dpad-btn[data-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (engine && engine.humanSet.has(1)) {
      engine.setDirection(1, Number(btn.dataset.dir));
    }
  });
});

document.querySelectorAll('.dpad-btn[data-turn]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (engine && engine.humanSet.has(1)) {
      engine.turnSnake(1, Number(btn.dataset.turn));
    }
  });
});

document.getElementById('dpadPause').addEventListener('click', togglePause);

// UI Events
btnThemeClassic.addEventListener('click', () => setTheme('classic'));
btnThemeCycles.addEventListener('click', () => setTheme('cycles'));

btnAudio.addEventListener('click', () => {
  audio.enabled = !audio.enabled;
  btnAudio.classList.toggle('active', audio.enabled);
  btnAudio.textContent = audio.enabled ? '🔊 SFX On' : '🔇 SFX Off';
});

btnPause.addEventListener('click', togglePause);
btnRestart.addEventListener('click', () => startRound());
btnNewMatch.addEventListener('click', () => startRound({ resetScores: true }));
btnOverlayRestart.addEventListener('click', () => startRound());
btnOverlayNext.addEventListener('click', () => {
  const nextIdx = (Number(mapSelect.value) + 1) % mapsCatalog.length;
  mapSelect.value = String(nextIdx);
  startRound();
});

mapSelect.addEventListener('change', () => startRound());
modeSelect.addEventListener('change', () => {
  const maxBots = modeSelect.value === '2p' ? 6 : 7;
  botCountRange.max = String(maxBots);
  if (Number(botCountRange.value) > maxBots) {
    botCountRange.value = String(maxBots);
    botCountLabel.textContent = botCountRange.value;
  }
  startRound({ resetScores: true });
});
botCountRange.addEventListener('input', () => {
  botCountLabel.textContent = botCountRange.value;
});
botCountRange.addEventListener('change', () => startRound({ resetScores: true }));
speedSelect.addEventListener('change', () => scheduleLoop());
happySelect.addEventListener('change', () => startRound());

// Boot
await loadCatalog();
setTheme('classic');
startRound({ resetScores: true });
