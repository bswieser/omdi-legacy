import {
  CHOICES,
  CRITERIA,
  CATEGORIES,
  SMB_TAXONOMY,
  CellarStore,
  createDefaultRatings,
  calculateWineScore,
  calculateBarStocking,
  searchTaxonomy,
} from './engine.js';

const cellar = new CellarStore({
  storage: typeof window !== 'undefined' ? window.localStorage : null,
  seedSamples: true,
});

let currentRatings = createDefaultRatings();
let editingId = null;

// --- Toast helper ---
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// --- Tabs ---
function initTabs() {
  const buttons = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      panels.forEach((p) => {
        p.classList.toggle('active', p.id === `tab-${target}`);
      });
      if (target === 'cellar') {
        renderCellar();
        renderComparison();
      }
    });
  });
}

// --- SVG Score Dial ---
function renderScoreDial(score, tierCode) {
  const host = document.getElementById('score-dial');
  const r = 64;
  const cx = 77.5;
  const cy = 77.5;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - score / 100);
  const strokeColor =
    score >= 90 ? '#e3b566' : score >= 75 ? '#c93860' : score >= 50 ? '#b26b82' : '#d95562';

  host.innerHTML = `
    <svg width="155" height="155" viewBox="0 0 155 155" aria-label="Wine score ${score} out of 100">
      <defs>
        <linearGradient id="dialGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#c93860" />
          <stop offset="100%" stop-color="${strokeColor}" />
        </linearGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="rgba(17,10,13,0.75)" stroke="rgba(244,231,207,0.12)" stroke-width="10" />
      <circle
        cx="${cx}" cy="${cy}" r="${r}"
        fill="none"
        stroke="url(#dialGrad)"
        stroke-width="10"
        stroke-linecap="round"
        stroke-dasharray="${circumference.toFixed(2)}"
        stroke-dashoffset="${offset.toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
      />
    </svg>
    <div class="dial-center">
      <div class="dial-number">${score}</div>
      <div class="dial-max">of 100</div>
    </div>
  `;

  const badge = document.getElementById('tier-badge');
  badge.className = `tier-badge tier-${tierCode}`;
}

// --- SVG 6-Axis Sensory Radar Chart ---
function buildRadarSVG(seriesList, size = 300) {
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.34;
  const axes = CATEGORIES;
  const count = axes.length;

  const angleFor = (idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / count;
  const pointFor = (idx, pct) => {
    const a = angleFor(idx);
    const r = (pct / 100) * maxR;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };

  const rings = [25, 50, 75, 100]
    .map((pct) => {
      const pts = axes.map((_, i) => pointFor(i, pct).map((n) => n.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(244,231,207,${pct === 100 ? '0.24' : '0.11'})" stroke-width="1" />`;
    })
    .join('');

  const spokes = axes
    .map((axis, i) => {
      const [x2, y2] = pointFor(i, 100);
      const [lx, ly] = pointFor(i, 124);
      const anchor = Math.abs(lx - cx) < 10 ? 'middle' : lx > cx ? 'start' : 'end';
      return `
        <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(244,231,207,0.16)" stroke-width="1" />
        <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" fill="#f4e7cf" font-size="11" font-family="Georgia, serif">${axis.label}</text>
      `;
    })
    .join('');

  const polygons = seriesList
    .map((series) => {
      const pts = axes
        .map((axis, i) => {
          const found = series.categoryScores.find((c) => c.id === axis.id);
          const pct = found ? found.percent : 0;
          return pointFor(i, pct);
        });
      const ptStr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      const dots = pts
        .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${series.stroke}" stroke="#110a0d" stroke-width="1.2" />`)
        .join('');
      return `
        <polygon points="${ptStr}" fill="${series.fill}" stroke="${series.stroke}" stroke-width="2.2" />
        ${dots}
      `;
    })
    .join('');

  return `
    <svg class="radar-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="6-Axis Sensory Radar Chart">
      ${rings}
      ${spokes}
      ${polygons}
    </svg>
  `;
}

// --- Calculator Rendering ---
function renderCriteriaControls() {
  const container = document.getElementById('criteria-container');
  container.innerHTML = '';

  for (const cat of CATEGORIES) {
    const block = document.createElement('div');
    block.className = 'category-block';
    block.dataset.category = cat.id;

    const head = document.createElement('div');
    head.className = 'category-head';
    head.innerHTML = `
      <div class="category-name">
        ${cat.label}
        <span class="category-step">“${cat.subtitle}”</span>
      </div>
      <span class="category-pill" id="cat-pill-${cat.id}">0 / ${cat.maxRaw} pts</span>
    `;
    block.appendChild(head);

    const catCriteria = CRITERIA.filter((c) => c.category === cat.id);
    for (const c of catCriteria) {
      const row = document.createElement('div');
      row.className = 'criterion-row';
      const activeIdx = currentRatings[c.id];

      row.innerHTML = `
        <div class="criterion-top">
          <div class="criterion-label-wrap">
            <span class="criterion-label">${c.label}</span>
            <span class="weight-badge" title="Legacy ${c.legacyField} weight">×${c.weight}</span>
          </div>
          <span class="criterion-pts" id="pts-${c.id}">${activeIdx * c.weight} / ${c.maxRaw}</span>
        </div>
        <div class="choice-pills" role="radiogroup" aria-label="${c.label}">
          ${CHOICES.map(
            (label, idx) => `
              <button
                type="button"
                class="choice-pill ${idx === activeIdx ? 'active' : ''}"
                data-criterion="${c.id}"
                data-index="${idx}"
                aria-pressed="${idx === activeIdx}"
              >${label}</button>
            `
          ).join('')}
        </div>
        <p class="criterion-tip">${c.guidance}</p>
      `;

      block.appendChild(row);
    }
    container.appendChild(block);
  }

  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-pill');
    if (!btn) return;
    const criterionId = btn.dataset.criterion;
    const idx = Number(btn.dataset.index);
    currentRatings[criterionId] = idx;
    syncCalculatorUI();
  });
}

function syncCalculatorUI() {
  const result = calculateWineScore(currentRatings);

  // Sync pill states & per-criterion point badges
  for (const item of result.breakdown) {
    const ptsEl = document.getElementById(`pts-${item.id}`);
    if (ptsEl) ptsEl.textContent = `${item.points} / ${item.maxPoints}`;
    const buttons = document.querySelectorAll(`.choice-pill[data-criterion="${item.id}"]`);
    buttons.forEach((b) => {
      const active = Number(b.dataset.index) === item.choiceIndex;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  // Sync category pills
  for (const cat of result.categoryScores) {
    const pill = document.getElementById(`cat-pill-${cat.id}`);
    if (pill) pill.textContent = `${cat.raw} / ${cat.maxRaw} pts (${cat.percent}%)`;
  }

  // Dial, tier, formula
  renderScoreDial(result.score, result.tier.code);
  document.getElementById('tier-badge').textContent = result.tier.name;
  document.getElementById('tier-desc').textContent = result.tier.description;
  document.getElementById('score-formula').textContent =
    `raw ${result.rawScore} / ${result.maxRawScore} → floor(${result.rawScore}×100/80) = ${result.score}`;

  // Radar & mini bars
  document.getElementById('calc-radar').innerHTML = buildRadarSVG([
    {
      name: 'Current',
      categoryScores: result.categoryScores,
      fill: 'rgba(201, 56, 96, 0.34)',
      stroke: '#e66d8d',
    },
  ]);

  document.getElementById('calc-axis-bars').innerHTML = result.categoryScores
    .map(
      (cat) => `
      <div class="axis-bar-item">
        <div class="axis-bar-head">
          <span>${cat.label}</span>
          <span>${cat.percent}%</span>
        </div>
        <div class="axis-bar-track">
          <div class="axis-bar-fill" style="width:${cat.percent}%"></div>
        </div>
      </div>
    `
    )
    .join('');
}

function clearWineForm() {
  editingId = null;
  document.getElementById('wine-id').value = '';
  document.getElementById('wine-form').reset();
  document.getElementById('editing-indicator').textContent = 'New Tasting';
  document.getElementById('btn-save-cellar').textContent = 'Save to Cellar Log';
}

function loadEntryIntoCalculator(entry) {
  editingId = entry.id;
  currentRatings = { ...entry.ratings };
  document.getElementById('wine-id').value = entry.id;
  document.getElementById('wine-name').value = entry.name || '';
  document.getElementById('wine-winery').value = entry.winery || '';
  document.getElementById('wine-vintage').value = entry.vintage || '';
  document.getElementById('wine-varietal').value = entry.varietal || '';
  document.getElementById('wine-style').value = entry.style || 'Red';
  document.getElementById('wine-region').value = entry.region || '';
  document.getElementById('wine-price').value = entry.price || '';
  document.getElementById('wine-notes').value = entry.notes || '';
  document.getElementById('editing-indicator').textContent = `Editing: ${entry.name}`;
  document.getElementById('btn-save-cellar').textContent = 'Update Tasting';
  syncCalculatorUI();
  document.querySelector('.tab-btn[data-tab="calculator"]').click();
  showToast(`Loaded "${entry.name}" into calculator`);
}

function initCalculatorActions() {
  document.getElementById('btn-reset-okay').addEventListener('click', () => {
    currentRatings = createDefaultRatings(2);
    syncCalculatorUI();
    showToast('Reset all 12 criteria to Okay (score 50)');
  });

  document.getElementById('btn-set-excellent').addEventListener('click', () => {
    currentRatings = createDefaultRatings(4);
    syncCalculatorUI();
    showToast('Set all 12 criteria to Excellent (score 100)');
  });

  document.getElementById('btn-clear-form').addEventListener('click', () => {
    clearWineForm();
    currentRatings = createDefaultRatings(2);
    syncCalculatorUI();
  });

  document.getElementById('wine-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('wine-name').value.trim(),
      winery: document.getElementById('wine-winery').value.trim(),
      vintage: document.getElementById('wine-vintage').value ? Number(document.getElementById('wine-vintage').value) : null,
      varietal: document.getElementById('wine-varietal').value.trim(),
      style: document.getElementById('wine-style').value,
      region: document.getElementById('wine-region').value.trim(),
      price: document.getElementById('wine-price').value.trim(),
      notes: document.getElementById('wine-notes').value.trim(),
      ratings: { ...currentRatings },
    };

    if (!payload.name) {
      showToast('Please enter a wine name first.');
      return;
    }

    if (editingId) {
      const updated = cellar.update(editingId, payload);
      showToast(`Updated "${updated.name}" (${updated.score}/100)`);
    } else {
      const saved = cellar.add(payload);
      showToast(`Saved "${saved.name}" (${saved.score}/100) to Cellar Log`);
    }
    clearWineForm();
    renderCellar();
    renderComparison();
  });
}

// --- Cellar & Comparison ---
function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCellar() {
  const query = document.getElementById('cellar-search').value;
  const style = document.getElementById('cellar-style-filter').value;
  const sortBy = document.getElementById('cellar-sort').value;
  const items = cellar.list({ query, style, sortBy });

  document.getElementById('cellar-count').textContent = `${items.length} of ${cellar.entries.length} tastings shown`;
  const listEl = document.getElementById('cellar-list');

  if (items.length === 0) {
    listEl.innerHTML = `<p style="color:var(--text-muted); text-align:center; padding:2rem 1rem;">No matching tastings found. Rate a wine or clear filters.</p>`;
    return;
  }

  listEl.innerHTML = items
    .map(
      (w) => `
      <article class="wine-card" data-id="${escapeHTML(w.id)}">
        <div class="wine-score-chip">
          <strong>${w.score}</strong>
          <span>${escapeHTML(w.tier.split(' ')[0])}</span>
        </div>
        <div>
          <div class="wine-title-row">
            <h3 class="wine-name">${escapeHTML(w.name)} ${w.vintage ? `(${w.vintage})` : ''}</h3>
            <span class="category-pill">${escapeHTML(w.style)}${w.price ? ` · ${escapeHTML(w.price)}` : ''}</span>
          </div>
          <div class="wine-meta">
            ${[w.winery, w.varietal, w.region, w.tastedAt].filter(Boolean).map(escapeHTML).join(' · ')}
          </div>
          ${w.notes ? `<p class="wine-notes">${escapeHTML(w.notes)}</p>` : ''}
          <div class="btn-row" style="margin-top:0.4rem;">
            <button type="button" class="btn btn-sm" data-action="edit" data-id="${escapeHTML(w.id)}">Edit / Rate</button>
            <button type="button" class="btn btn-sm" data-action="compare-a" data-id="${escapeHTML(w.id)}">Set Wine A</button>
            <button type="button" class="btn btn-sm" data-action="compare-b" data-id="${escapeHTML(w.id)}">Set Wine B</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${escapeHTML(w.id)}">Delete</button>
          </div>
        </div>
      </article>
    `
    )
    .join('');

  populateCompareSelects();
}

function populateCompareSelects() {
  const selA = document.getElementById('compare-a');
  const selB = document.getElementById('compare-b');
  const prevA = selA.value;
  const prevB = selB.value;

  const opts = cellar.entries
    .map((w) => `<option value="${escapeHTML(w.id)}">${escapeHTML(w.name)}${w.vintage ? ` (${w.vintage})` : ''} — ${w.score}</option>`)
    .join('');

  selA.innerHTML = opts;
  selB.innerHTML = opts;

  if (cellar.entries.some((w) => w.id === prevA)) {
    selA.value = prevA;
  } else if (cellar.entries[0]) {
    selA.value = cellar.entries[0].id;
  }

  if (cellar.entries.some((w) => w.id === prevB)) {
    selB.value = prevB;
  } else if (cellar.entries[1]) {
    selB.value = cellar.entries[1].id;
  } else if (cellar.entries[0]) {
    selB.value = cellar.entries[0].id;
  }
}

function renderComparison() {
  const idA = document.getElementById('compare-a').value;
  const idB = document.getElementById('compare-b').value;
  const wineA = cellar.getById(idA);
  const wineB = cellar.getById(idB);

  const legendEl = document.getElementById('compare-legend');
  const radarEl = document.getElementById('compare-radar');
  const tbody = document.getElementById('compare-table-body');

  if (!wineA || !wineB) {
    legendEl.innerHTML = '';
    radarEl.innerHTML = '<p style="color:var(--text-muted); font-size:0.85rem;">Add at least one wine to compare.</p>';
    tbody.innerHTML = '';
    return;
  }

  const evalA = calculateWineScore(wineA.ratings);
  const evalB = calculateWineScore(wineB.ratings);

  legendEl.innerHTML = `
    <span><i class="legend-dot" style="background:#e66d8d"></i>${escapeHTML(wineA.name)} (${evalA.score})</span>
    <span><i class="legend-dot" style="background:#e3b566"></i>${escapeHTML(wineB.name)} (${evalB.score})</span>
  `;

  radarEl.innerHTML = buildRadarSVG([
    {
      name: wineA.name,
      categoryScores: evalA.categoryScores,
      fill: 'rgba(201, 56, 96, 0.30)',
      stroke: '#e66d8d',
    },
    {
      name: wineB.name,
      categoryScores: evalB.categoryScores,
      fill: 'rgba(217, 167, 92, 0.24)',
      stroke: '#e3b566',
    },
  ]);

  const rows = evalA.categoryScores.map((catA, idx) => {
    const catB = evalB.categoryScores[idx];
    const diff = catA.percent - catB.percent;
    const cls = diff > 0 ? 'delta-pos' : diff < 0 ? 'delta-neg' : 'delta-zero';
    const sign = diff > 0 ? '+' : '';
    return `
      <tr>
        <td>${catA.label}</td>
        <td class="num">${catA.percent}%</td>
        <td class="num">${catB.percent}%</td>
        <td class="num ${cls}">${sign}${diff}%</td>
      </tr>
    `;
  });

  const totalDiff = evalA.score - evalB.score;
  const totalCls = totalDiff > 0 ? 'delta-pos' : totalDiff < 0 ? 'delta-neg' : 'delta-zero';
  rows.push(`
    <tr style="font-weight:700; background:rgba(217,167,92,0.08);">
      <td>Overall Score</td>
      <td class="num">${evalA.score}</td>
      <td class="num">${evalB.score}</td>
      <td class="num ${totalCls}">${totalDiff > 0 ? '+' : ''}${totalDiff}</td>
    </tr>
  `);

  tbody.innerHTML = rows.join('');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function initCellarActions() {
  document.getElementById('cellar-search').addEventListener('input', renderCellar);
  document.getElementById('cellar-style-filter').addEventListener('change', renderCellar);
  document.getElementById('cellar-sort').addEventListener('change', renderCellar);
  document.getElementById('compare-a').addEventListener('change', renderComparison);
  document.getElementById('compare-b').addEventListener('change', renderComparison);

  document.getElementById('cellar-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const entry = cellar.getById(id);
    if (!entry) return;

    if (action === 'edit') {
      loadEntryIntoCalculator(entry);
    } else if (action === 'compare-a') {
      document.getElementById('compare-a').value = id;
      renderComparison();
      showToast(`Wine A set to "${entry.name}"`);
    } else if (action === 'compare-b') {
      document.getElementById('compare-b').value = id;
      renderComparison();
      showToast(`Wine B set to "${entry.name}"`);
    } else if (action === 'delete') {
      cellar.remove(id);
      renderCellar();
      renderComparison();
      showToast(`Deleted "${entry.name}"`);
    }
  });

  document.getElementById('btn-export-csv').addEventListener('click', () => {
    downloadFile('winerate-cellar.csv', cellar.exportCSV(), 'text/csv;charset=utf-8');
    showToast('Exported cellar to winerate-cellar.csv');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    downloadFile('winerate-cellar.json', cellar.exportJSON(), 'application/json');
    showToast('Exported cellar to winerate-cellar.json');
  });

  document.getElementById('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = cellar.importJSON(text, { merge: true });
      renderCellar();
      renderComparison();
      showToast(`Imported JSON — ${count} total tastings in cellar`);
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    }
    e.target.value = '';
  });

  document.getElementById('btn-reset-samples').addEventListener('click', () => {
    cellar.resetToSamples();
    renderCellar();
    renderComparison();
    showToast('Restored benchmark sample cellar');
  });
}

// --- MicroBartender Stocking Calculator & Taxonomy ---
let lastStockingPlan = null;

function readStockingInputs() {
  return {
    guests: Number(document.getElementById('st-guests').value),
    durationHours: Number(document.getElementById('st-hours').value),
    pace: document.getElementById('st-pace').value,
    beerPct: Number(document.getElementById('st-beer').value),
    winePct: Number(document.getElementById('st-wine').value),
    spiritsPct: Number(document.getElementById('st-spirits').value),
    redWineShare: Number(document.getElementById('st-red-split').value),
    nonDrinkerPct: Number(document.getElementById('st-nondrinker').value),
    includeSparkling: document.getElementById('st-sparkling').checked,
    martiniCrowd: document.getElementById('st-martini').checked,
  };
}

function renderStocking() {
  const inputs = readStockingInputs();
  const plan = calculateBarStocking(inputs);
  lastStockingPlan = plan;

  document.getElementById('st-guests-val').textContent = `${plan.inputs.guests} guests (${plan.inputs.drinkingGuests} drinking)`;
  document.getElementById('st-hours-val').textContent = `${plan.inputs.durationHours} hours`;
  document.getElementById('st-beer-val').textContent = `${plan.inputs.shares.beer}%`;
  document.getElementById('st-wine-val').textContent = `${plan.inputs.shares.wine}%`;
  document.getElementById('st-spirits-val').textContent = `${plan.inputs.shares.spirits}%`;
  document.getElementById('st-red-split-val').textContent =
    `${plan.inputs.redWineShare}% Red / ${100 - plan.inputs.redWineShare}% White`;
  document.getElementById('st-nondrinker-val').textContent = `${inputs.nonDrinkerPct}% (${plan.inputs.nonDrinkingGuests})`;

  document.getElementById('stock-summary-sub').textContent =
    `${plan.inputs.guests} guests · ${plan.inputs.durationHours}h · ${plan.inputs.paceLabel} · ~${plan.totals.totalAlcoholicDrinks} alcoholic drinks`;

  document.getElementById('stock-kpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Beer &amp; Cider</div>
      <div class="kpi-value">${plan.beer.bottles}</div>
      <div class="kpi-sub">${plan.beer.cases24} case(s) of 24${plan.beer.suggestedCiderBottles ? ` · ~${plan.beer.suggestedCiderBottles} cider` : ''}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Wine (750 mL)</div>
      <div class="kpi-value">${plan.wine.bottlesTotal + plan.wine.sparklingBottles}</div>
      <div class="kpi-sub">${plan.wine.redBottles} red · ${plan.wine.whiteBottles} white${plan.wine.sparklingBottles ? ` · ${plan.wine.sparklingBottles} sparkling` : ''}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Spirits (750 mL)</div>
      <div class="kpi-value">${plan.spirits.bottles750ml}</div>
      <div class="kpi-sub">${plan.spirits.drinks} pours (1.5 oz)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Mixers (Soda/Juice)</div>
      <div class="kpi-value">${plan.mixers.totalLiters} L</div>
      <div class="kpi-sub">${plan.mixers.sodaLiters}L soda · ${plan.mixers.juiceLiters}L juice</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Ice Needed</div>
      <div class="kpi-value">${plan.ice.lbs} lb</div>
      <div class="kpi-sub">${plan.ice.bags10Lb} × 10 lb bags (${plan.ice.kg} kg)</div>
    </div>
  `;

  document.getElementById('stock-details').innerHTML = `
    <div class="mini-panel">
      <h4>Core Spirits &amp; Liqueurs</h4>
      <ul>
        ${
          plan.spirits.breakdown.length > 0
            ? plan.spirits.breakdown.map((s) => `<li><strong>${s.bottles}×</strong> ${escapeHTML(s.name)} (750 mL)</li>`).join('')
            : '<li>No base spirits selected (0% spirits share).</li>'
        }
        ${plan.spirits.liqueursRecommended.map((l) => `<li><em>Recommended:</em> ${escapeHTML(l)}</li>`).join('')}
      </ul>
    </div>
    <div class="mini-panel">
      <h4>Garnishes &amp; Bar Staples</h4>
      <ul>
        ${plan.garnishes.map((g) => `<li>${escapeHTML(g)}</li>`).join('')}
      </ul>
    </div>
    <div class="mini-panel" style="grid-column: 1 / -1;">
      <h4>MicroBartender Host Notes (post-sc.txt)</h4>
      <ul>
        ${plan.notes.map((n) => `<li>${escapeHTML(n)}</li>`).join('')}
      </ul>
    </div>
  `;
}

function initTaxonomyExplorer() {
  const catSel = document.getElementById('tax-category');
  const categories = SMB_TAXONOMY.children.map((c) => c.name);
  catSel.innerHTML =
    `<option value="ALL">All 11 Categories</option>` +
    categories.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');

  const renderTax = () => {
    const q = document.getElementById('tax-search').value;
    const cat = catSel.value;
    const items = searchTaxonomy(q, cat);
    document.getElementById('taxonomy-count').textContent =
      `Showing ${items.length} authentic MicroBartender entries decoded from smb.dat`;
    document.getElementById('taxonomy-grid').innerHTML = items
      .map(
        (it) => `
        <div class="tax-item">
          <div class="tax-name">${escapeHTML(it.name)}</div>
          <div class="tax-path">${escapeHTML(it.path.join(' › '))}</div>
        </div>
      `
      )
      .join('');
  };

  document.getElementById('tax-search').addEventListener('input', renderTax);
  catSel.addEventListener('change', renderTax);
  renderTax();
}

function initStockingActions() {
  const ids = [
    'st-guests',
    'st-hours',
    'st-pace',
    'st-beer',
    'st-wine',
    'st-spirits',
    'st-red-split',
    'st-nondrinker',
    'st-sparkling',
    'st-martini',
  ];
  for (const id of ids) {
    const el = document.getElementById(id);
    el.addEventListener('input', renderStocking);
    el.addEventListener('change', renderStocking);
  }

  document.getElementById('btn-copy-stock').addEventListener('click', async () => {
    if (!lastStockingPlan) return;
    const p = lastStockingPlan;
    const lines = [
      `MicroBartender Bar Stocking Plan (${p.inputs.guests} guests, ${p.inputs.durationHours}h, ${p.inputs.paceLabel})`,
      `- Beer & Cider: ${p.beer.bottles} bottles (${p.beer.cases24} cases of 24)`,
      `- Wine: ${p.wine.bottlesTotal} bottles (${p.wine.redBottles} red, ${p.wine.whiteBottles} white)${p.wine.sparklingBottles ? ` + ${p.wine.sparklingBottles} sparkling` : ''}`,
      `- Spirits: ${p.spirits.bottles750ml} bottles (${p.spirits.breakdown.map((s) => `${s.bottles} ${s.name}`).join(', ') || 'none'})`,
      `- Mixers: ${p.mixers.totalLiters} L (${p.mixers.sodaLiters}L soda, ${p.mixers.juiceLiters}L juice)`,
      `- Ice: ${p.ice.lbs} lb (${p.ice.bags10Lb} × 10 lb bags)`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      showToast('Copied shopping list to clipboard');
    } catch {
      downloadFile('bar-stocking-plan.txt', lines, 'text/plain');
      showToast('Downloaded bar-stocking-plan.txt');
    }
  });
}

// --- Bootstrap ---
initTabs();
renderCriteriaControls();
syncCalculatorUI();
initCalculatorActions();
renderCellar();
renderComparison();
initCellarActions();
renderStocking();
initStockingActions();
initTaxonomyExplorer();
