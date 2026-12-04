import { loadEngineFromFetch, DIM_KEYS } from './engine.js';

let engine = null;
let selectedElementZ = 26; // Fe
let activeFamily = null;
let selectedCompoundId = 76; // water
let activeVpFilter = '';

const FAMILY_LABELS = {
  alkali_metal: 'Alkali Metal',
  alkali_earth_metal: 'Alkaline Earth',
  transition_metal: 'Transition Metal',
  lanthanide: 'Lanthanide',
  actinide: 'Actinide',
  chalcogen: 'Chalcogen',
  halogen: 'Halogen',
  noble_gas: 'Noble Gas',
  none: 'Main Group / Nonmetal',
};

function fmt(val, digits = 4) {
  if (val == null || Number.isNaN(val)) return '—';
  const a = Math.abs(val);
  if (a === 0) return '0';
  if (a >= 1e6 || (a > 0 && a < 1e-3)) return val.toExponential(digits);
  return Number(val.toPrecision(digits + 2)).toString();
}

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

// =========================================================================
// SVG Chart Helper
// =========================================================================
function renderLineChart(container, { series, xLabel, yLabel, xMin, xMax, yMin, yMax, logY = false, markers = [], vLines = [], hLines = [] }) {
  const W = 540, H = 250;
  const pad = { top: 18, right: 20, bottom: 40, left: 66 };
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;

  const yMapVal = (y) => (logY ? Math.log10(Math.max(y, 1e-30)) : y);
  const yLo = yMapVal(yMin);
  const yHi = yMapVal(yMax);
  const ySpan = yHi - yLo || 1;
  const xSpan = xMax - xMin || 1;

  const sx = (x) => pad.left + ((x - xMin) / xSpan) * pw;
  const sy = (y) => pad.top + ph - ((yMapVal(y) - yLo) / ySpan) * ph;

  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const gx = pad.left + frac * pw;
    const xv = xMin + frac * xSpan;
    grid += `<line x1="${gx.toFixed(1)}" y1="${pad.top}" x2="${gx.toFixed(1)}" y2="${pad.top + ph}" stroke="#243252" stroke-dasharray="2,3" />`;
    grid += `<text x="${gx.toFixed(1)}" y="${H - 22}" fill="#8ea0c2" font-size="10" text-anchor="middle" font-family="monospace">${fmt(xv, 3)}</text>`;

    const gy = pad.top + ph - frac * ph;
    const yv = logY ? Math.pow(10, yLo + frac * ySpan) : yMin + frac * (yMax - yMin);
    grid += `<line x1="${pad.left}" y1="${gy.toFixed(1)}" x2="${pad.left + pw}" y2="${gy.toFixed(1)}" stroke="#243252" stroke-dasharray="2,3" />`;
    grid += `<text x="${pad.left - 8}" y="${(gy + 3).toFixed(1)}" fill="#8ea0c2" font-size="10" text-anchor="end" font-family="monospace">${fmt(yv, 2)}</text>`;
  }

  let extras = '';
  for (const vl of vLines) {
    if (vl.x >= xMin && vl.x <= xMax) {
      const gx = sx(vl.x);
      extras += `<line x1="${gx.toFixed(1)}" y1="${pad.top}" x2="${gx.toFixed(1)}" y2="${pad.top + ph}" stroke="${vl.color || '#fbbf24'}" stroke-dasharray="4,3" stroke-width="1.3" />`;
      if (vl.label) {
        extras += `<text x="${(gx + 4).toFixed(1)}" y="${pad.top + 12}" fill="${vl.color || '#fbbf24'}" font-size="10" font-family="monospace">${esc(vl.label)}</text>`;
      }
    }
  }
  for (const hl of hLines) {
    if (hl.y >= yMin && hl.y <= yMax) {
      const gy = sy(hl.y);
      extras += `<line x1="${pad.left}" y1="${gy.toFixed(1)}" x2="${pad.left + pw}" y2="${gy.toFixed(1)}" stroke="${hl.color || '#94a3b8'}" stroke-dasharray="4,3" stroke-width="1.2" />`;
      if (hl.label) {
        extras += `<text x="${pad.left + pw - 4}" y="${(gy - 4).toFixed(1)}" fill="${hl.color || '#94a3b8'}" font-size="10" text-anchor="end" font-family="monospace">${esc(hl.label)}</text>`;
      }
    }
  }

  let paths = '';
  for (const s of series) {
    if (!s.points.length) continue;
    let d = '';
    let started = false;
    for (const pt of s.points) {
      if (pt.y == null || !Number.isFinite(pt.y) || (logY && pt.y <= 0)) {
        started = false;
        continue;
      }
      const px = sx(pt.x);
      const py = Math.max(pad.top, Math.min(pad.top + ph, sy(pt.y)));
      d += `${started ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)} `;
      started = true;
    }
    if (d) {
      paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} />`;
    }
  }

  let dots = '';
  for (const m of markers) {
    if (m.y == null || !Number.isFinite(m.y) || (logY && m.y <= 0)) continue;
    const mx = sx(m.x);
    const my = Math.max(pad.top, Math.min(pad.top + ph, sy(m.y)));
    dots += `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="5" fill="${m.color}" stroke="#0b1020" stroke-width="1.5" />`;
  }

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
      <rect x="${pad.left}" y="${pad.top}" width="${pw}" height="${ph}" fill="#0e1528" rx="4" />
      ${grid}
      ${extras}
      ${paths}
      ${dots}
      <text x="${pad.left + pw / 2}" y="${H - 5}" fill="#cbd5e1" font-size="11" text-anchor="middle">${esc(xLabel)}</text>
      <text x="14" y="${pad.top + ph / 2}" fill="#cbd5e1" font-size="11" text-anchor="middle" transform="rotate(-90 14 ${pad.top + ph / 2})">${esc(yLabel)}</text>
    </svg>`;
}

// =========================================================================
// Tab 1: Periodic Table & Molar Mass
// =========================================================================
function initElementsTab() {
  const legend = document.getElementById('family-legend');
  legend.innerHTML = Object.entries(FAMILY_LABELS)
    .map(([key, label]) => `<button class="fam-pill fam-${key}" data-fam="${key}">${label}</button>`)
    .join('');

  legend.addEventListener('click', (e) => {
    const btn = e.target.closest('.fam-pill');
    if (!btn) return;
    const fam = btn.dataset.fam;
    activeFamily = activeFamily === fam ? null : fam;
    legend.querySelectorAll('.fam-pill').forEach((b) => b.classList.toggle('active', b.dataset.fam === activeFamily));
    renderPeriodicGrid();
  });

  document.getElementById('elem-search').addEventListener('input', renderPeriodicGrid);

  renderPeriodicGrid();
  renderElementDetail(selectedElementZ);

  // Formula calculator
  const fIn = document.getElementById('formula-input');
  const pIn = document.getElementById('formula-part-input');
  fIn.addEventListener('input', updateMolarMass);
  pIn.addEventListener('input', updateMolarMass);

  document.getElementById('formula-presets').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    fIn.value = chip.dataset.formula;
    pIn.value = chip.dataset.part || '';
    updateMolarMass();
  });

  updateMolarMass();
}

function getElementGridPosition(el) {
  // Lanthanides (57..71) go on row 9, cols 4..18; Actinides (89..103) go on row 10, cols 4..18
  if (el.z >= 57 && el.z <= 71) return { row: 9, col: 4 + (el.z - 57) };
  if (el.z >= 89 && el.z <= 103) return { row: 10, col: 4 + (el.z - 89) };
  return { row: el.period, col: el.group };
}

function renderPeriodicGrid() {
  const grid = document.getElementById('periodic-grid');
  const q = document.getElementById('elem-search').value.trim().toLowerCase();

  let html = '';
  for (const el of engine.elements) {
    const { row, col } = getElementGridPosition(el);
    const matchFam = !activeFamily || el.family === activeFamily;
    const matchQ = !q || el.symbol.toLowerCase().includes(q) || el.name.toLowerCase().includes(q) || String(el.z) === q;
    const dimmed = !(matchFam && matchQ);
    const sel = el.z === selectedElementZ ? ' selected' : '';
    html += `
      <div class="el-tile fam-${el.family}${sel}${dimmed ? ' dimmed' : ''}"
           data-z="${el.z}"
           style="grid-row:${row};grid-column:${col}"
           title="${el.z} ${el.name} (${el.mass} u)">
        <span class="el-z">${el.z}</span>
        <span class="el-sym">${esc(el.symbol)}</span>
        <span class="el-mass">${el.mass.toFixed(el.mass < 10 ? 3 : 1)}</span>
      </div>`;
  }
  html += `<div class="pt-spacer" style="grid-row:8"></div>`;
  html += `<div class="pt-fblock-label" style="grid-row:9">57&ndash;71 Lanthanides</div>`;
  html += `<div class="pt-fblock-label" style="grid-row:10">89&ndash;103 Actinides</div>`;
  grid.innerHTML = html;

  grid.querySelectorAll('.el-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      selectedElementZ = Number(tile.dataset.z);
      renderPeriodicGrid();
      renderElementDetail(selectedElementZ);
    });
  });
}

function renderElementDetail(z) {
  const el = engine.getElement(z);
  document.getElementById('el-detail-title').textContent = `${el.z} — ${el.name.charAt(0).toUpperCase() + el.name.slice(1)} (${el.symbol})`;
  document.getElementById('el-detail-family').textContent = FAMILY_LABELS[el.family] || el.family;

  const props = [
    ['Atomic Mass', `${el.mass} u`],
    ['Period / Group', `P${el.period} / G${el.group}`],
    ['State (298 K)', el.state],
    ['Metal Class', el.metal_class],
    ['Electron Config', el.electron_config],
    ['Electronegativity', el.electronegativity ?? '—'],
    ['1st Ionization', el.ionization_ev != null ? `${el.ionization_ev} eV` : '—'],
    ['Density', el.density_kg_m3 != null ? `${el.density_kg_m3} kg/m³` : '—'],
    ['Melting Point', el.melting_point_k != null ? `${el.melting_point_k} K` : '—'],
    ['Boiling Point', el.boiling_point_k != null ? `${el.boiling_point_k} K` : '—'],
    ['Atomic Radius', el.atomic_radius_pm != null ? `${el.atomic_radius_pm} pm` : '—'],
    ['Covalent Radius', el.covalent_radius_pm != null ? `${el.covalent_radius_pm} pm` : '—'],
    ['ΔH Fusion', el.heat_of_fusion_kj_mol != null ? `${el.heat_of_fusion_kj_mol} kJ/mol` : '—'],
    ['ΔH Vaporization', el.heat_of_vaporization_kj_mol != null ? `${el.heat_of_vaporization_kj_mol} kJ/mol` : '—'],
    ['Specific Heat', el.specific_heat_j_kg_k != null ? `${el.specific_heat_j_kg_k} J/(kg·K)` : '—'],
    ['Crystal', el.crystal_structure.replaceAll('_', ' ')],
    ['Oxidation States', el.oxidation_states.length ? el.oxidation_states.join(', ') : '—'],
    ['Simple Ions', el.simple_ions.length ? el.simple_ions.map((v) => (v > 0 ? `+${v}` : String(v))).join(', ') : '—'],
  ];

  document.getElementById('el-detail-body').innerHTML = `<div class="prop-grid">${props
    .map(([k, v]) => `<div class="prop-box"><div class="prop-k">${k}</div><div class="prop-v">${esc(v)}</div></div>`)
    .join('')}</div>`;

  const isoBox = document.getElementById('el-isotopes');
  if (!el.isotopes.length) {
    isoBox.innerHTML = `<p class="muted small">No naturally occurring stable isotopes recorded in OMDIElem.</p>`;
  } else {
    isoBox.innerHTML = el.isotopes
      .map(
        (iso) => `
        <div class="bar-row">
          <span><sup>${iso.mass_number}</sup>${esc(el.symbol)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(1.5, iso.abundance_pct)}%"></div></div>
          <span style="text-align:right">${iso.abundance_pct.toFixed(3)}%</span>
        </div>`
      )
      .join('');
  }
}

function updateMolarMass() {
  const formula = document.getElementById('formula-input').value.trim();
  const part = document.getElementById('formula-part-input').value.trim();
  const out = document.getElementById('mass-result');
  if (!formula) {
    out.innerHTML = '';
    return;
  }
  try {
    const res = engine.molarMass(formula);
    let fracHtml = '';
    if (part) {
      try {
        const mf = engine.massFraction(part, formula);
        fracHtml = `<div class="small" style="margin-top:0.45rem;color:#38bdf8">Mass fraction (${esc(part)} / ${esc(formula)}): <strong>${mf.mass_pct.toFixed(3)}%</strong> (${mf.mass_fraction.toFixed(5)})</div>`;
      } catch (err) {
        fracHtml = `<div class="small" style="margin-top:0.45rem;color:#f87171">Part formula error: ${esc(err.message)}</div>`;
      }
    }
    const bars = res.breakdown
      .sort((a, b) => b.mass_pct - a.mass_pct)
      .map(
        (b) => `
        <div class="bar-row">
          <span>${esc(b.symbol)} &times;${b.count}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(1.5, b.mass_pct)}%"></div></div>
          <span style="text-align:right">${b.mass_pct.toFixed(2)}%</span>
        </div>`
      )
      .join('');

    out.innerHTML = `
      <div class="result-banner">
        <div class="result-big">${res.molar_mass.toFixed(4)} g/mol</div>
        <div class="small muted">Molecular mass: ${res.mass_kg_per_molecule.toExponential(5)} kg</div>
        ${fracHtml}
      </div>
      <div class="sub-section">
        <h4>Elemental Mass Composition</h4>
        ${bars}
      </div>`;
  } catch (err) {
    out.innerHTML = `<div class="result-banner error">${esc(err.message)}</div>`;
  }
}

// =========================================================================
// Tab 2: Pure Components & Thermo Explorer
// =========================================================================
function initPureTab() {
  document.getElementById('comp-search').addEventListener('input', renderCompoundList);
  document.getElementById('vp-filter-row').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    activeVpFilter = chip.dataset.vpeqn;
    document.querySelectorAll('#vp-filter-row .chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderCompoundList();
  });

  const slider = document.getElementById('pure-temp-slider');
  const numIn = document.getElementById('pure-temp-num');
  slider.addEventListener('input', () => {
    numIn.value = slider.value;
    updatePureState(Number(slider.value));
  });
  numIn.addEventListener('input', () => {
    const v = Number(numIn.value);
    if (Number.isFinite(v) && v > 0) {
      slider.value = String(v);
      updatePureState(v);
    }
  });
  document.getElementById('vp-log-toggle').addEventListener('change', () => {
    updatePureState(Number(numIn.value));
  });

  document.getElementById('send-to-eos-btn').addEventListener('click', () => {
    const comp = engine.getCompound(selectedCompoundId);
    document.getElementById('eos-compound').value = String(comp.id);
    const tDef = comp.Tb ? Math.round(comp.Tb * 1.1) : Math.round((comp.Tc || 300) * 0.8);
    document.getElementById('eos-temp').value = String(tDef);
    document.getElementById('eos-temp-unit').value = 'K';
    const pKpa = comp.Pc ? Math.round((comp.Pc / 1e3) * 0.25) : 1000;
    document.getElementById('eos-press').value = String(Math.max(10, pKpa));
    document.getElementById('eos-press-unit').value = 'kPa';
    switchTab('eos');
    updateEOS();
  });

  renderCompoundList();
  selectCompound(selectedCompoundId);
}

function renderCompoundList() {
  const q = document.getElementById('comp-search').value.trim();
  const list = engine.searchCompounds(q, { limit: 618, vpEqn: activeVpFilter || null });
  document.getElementById('comp-count').textContent = `Showing ${list.length} of ${engine.compounds.length} compounds`;
  const box = document.getElementById('comp-list');
  box.innerHTML = list
    .slice(0, 200)
    .map(
      (c) => `
      <div class="comp-item${c.id === selectedCompoundId ? ' active' : ''}" data-id="${c.id}">
        <span>${esc(c.name)}</span>
        <span class="comp-item-form">${esc(c.formula)}</span>
      </div>`
    )
    .join('');

  box.querySelectorAll('.comp-item').forEach((item) => {
    item.addEventListener('click', () => {
      selectedCompoundId = Number(item.dataset.id);
      renderCompoundList();
      selectCompound(selectedCompoundId);
    });
  });
}

function selectCompound(id) {
  const c = engine.getCompound(id);
  document.getElementById('comp-name').textContent = c.name;
  document.getElementById('comp-formula').textContent = `${c.formula}  •  ID #${c.id}`;
  document.getElementById('comp-vp-badge').textContent = c.vp_eqn ? `VP: ${c.vp_eqn.toUpperCase()}` : 'VP: none';

  const props = [
    ['Molar Mass', `${fmt(c.mass, 4)} g/mol`],
    ['Critical Tc', c.Tc != null ? `${c.Tc} K` : '—'],
    ['Critical Pc', c.Pc != null ? `${(c.Pc / 1e5).toFixed(2)} bar` : '—'],
    ['Critical Vc', c.Vc != null ? `${(c.Vc * 1e6).toFixed(1)} cm³/mol` : '—'],
    ['Critical Zc', c.Zc != null ? c.Zc.toFixed(4) : '—'],
    ['Acentric ω', c.omega != null ? c.omega.toFixed(4) : '—'],
    ['Boiling Tb', c.Tb != null ? `${c.Tb} K` : '—'],
    ['Freezing Tfp', c.Tfp != null ? `${c.Tfp} K` : '—'],
    ['Dipole Moment', c.dipm != null ? `${c.dipm} D` : '—'],
    ['Liquid Density', c.lden != null ? `${c.lden} kg/m³` : '—'],
    ['Density Ref T', c.tden != null ? `${c.tden} K` : '—'],
    ['VP Range', c.vp_tmin && c.vp_tmax ? `${c.vp_tmin}–${c.vp_tmax} K` : '—'],
  ];

  document.getElementById('comp-props').innerHTML = props
    .map(([k, v]) => `<div class="prop-box"><div class="prop-k">${k}</div><div class="prop-v">${esc(v)}</div></div>`)
    .join('');

  const coefLines = [];
  if (c.vp_coefs) coefLines.push(`VP (${c.vp_eqn}): [${c.vp_coefs.map((x) => fmt(x, 4)).join(', ')}]`);
  if (c.cp_coefs) coefLines.push(`Cp° [A,B,C,D]: [${c.cp_coefs.map((x) => fmt(x, 4)).join(', ')}]`);
  document.getElementById('comp-coefs').innerHTML = coefLines.map((l) => `<div>${esc(l)}</div>`).join('');

  const tMin = c.vp_tmin || (c.Tfp ? Math.max(50, c.Tfp) : 200);
  const tMax = c.vp_tmax || (c.Tc ? c.Tc * 0.99 : 600);
  const tDefault = c.Tb && c.Tb >= tMin && c.Tb <= tMax ? c.Tb : Math.round((tMin + tMax) / 2);

  const slider = document.getElementById('pure-temp-slider');
  const numIn = document.getElementById('pure-temp-num');
  slider.min = String(Math.floor(tMin));
  slider.max = String(Math.ceil(tMax));
  slider.step = '0.5';
  slider.value = String(tDefault);
  numIn.value = String(tDefault);

  updatePureState(tDefault);
}

function updatePureState(T) {
  const c = engine.getCompound(selectedCompoundId);
  document.getElementById('pure-temp-c').textContent = `(${(T - 273.15).toFixed(2)} °C)`;

  let vpRes = null, cpRes = null, hvRes = null;
  try { vpRes = engine.vaporPressure(c, T); } catch {}
  try { cpRes = engine.heatCapacity(c, T); } catch {}
  try { hvRes = engine.enthalpyVaporization(c, T); } catch {}

  document.getElementById('pure-kpis').innerHTML = `
    <div class="kpi-box">
      <div class="prop-k">Vapor Pressure P<sub>vp</sub></div>
      <div class="prop-v">${vpRes ? `${fmt(vpRes.P_kpa, 4)} kPa` : 'N/A'}</div>
      <div class="small muted">${vpRes ? `${fmt(vpRes.P_bar, 4)} bar &middot; ${fmt(vpRes.P_atm, 4)} atm` : 'No VP correlation'}</div>
    </div>
    <div class="kpi-box">
      <div class="prop-k">Ideal-Gas C<sub>p</sub>&deg;(T)</div>
      <div class="prop-v">${cpRes ? `${cpRes.Cp_j_mol_k.toFixed(3)} J/(mol·K)` : 'N/A'}</div>
      <div class="small muted">${cpRes ? `${(cpRes.Cp_j_mol_k / 4.184).toFixed(3)} cal/(mol·K)` : 'No Cp data'}</div>
    </div>
    <div class="kpi-box">
      <div class="prop-k">Pitzer &Delta;H<sub>v</sub>(T)</div>
      <div class="prop-v">${hvRes ? `${hvRes.deltaHv_kj_mol.toFixed(3)} kJ/mol` : 'N/A'}</div>
      <div class="small muted">${hvRes ? `T<sub>r</sub> = ${hvRes.Tr.toFixed(4)} ${hvRes.in_recommended_range ? '(in 0.6–1.0)' : '(extrapolated)'}` : 'Supercritical / N/A'}</div>
    </div>`;

  // VP Plot
  const vpBox = document.getElementById('vp-chart');
  if (c.vp_eqn && c.vp_coefs) {
    const tMin = c.vp_tmin || Math.max(50, (c.Tc || 400) * 0.45);
    const tMax = Math.min(c.vp_tmax || (c.Tc || 600), c.Tc || 9999);
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const ti = tMin + (i / 60) * (tMax - tMin);
      try {
        const p = engine.vaporPressure(c, ti).P_kpa;
        if (Number.isFinite(p) && p > 0) pts.push({ x: ti, y: p });
      } catch {}
    }
    if (pts.length > 1) {
      const ys = pts.map((p) => p.y);
      const logY = document.getElementById('vp-log-toggle').checked;
      renderLineChart(vpBox, {
        series: [{ points: pts, color: '#38bdf8' }],
        xLabel: 'Temperature T (K)',
        yLabel: logY ? 'Pvp (kPa, log)' : 'Pvp (kPa)',
        xMin: tMin,
        xMax: tMax,
        yMin: Math.min(...ys),
        yMax: Math.max(...ys),
        logY,
        vLines: c.Tb ? [{ x: c.Tb, color: '#fbbf24', label: `Tb=${c.Tb}K` }] : [],
        hLines: [{ y: 101.325, color: '#64748b', label: '1 atm' }],
        markers: vpRes ? [{ x: T, y: vpRes.P_kpa, color: '#34d399' }] : [],
      });
    } else {
      vpBox.innerHTML = '<p class="muted small">Insufficient valid points to plot vapor pressure.</p>';
    }
  } else {
    vpBox.innerHTML = '<p class="muted small">No vapor pressure correlation available for this compound.</p>';
  }

  // Cp Plot
  const cpBox = document.getElementById('cp-chart');
  if (c.cp_coefs) {
    const tLo = Math.min(200, T);
    const tHi = Math.max(1000, T);
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const ti = tLo + (i / 60) * (tHi - tLo);
      pts.push({ x: ti, y: engine.heatCapacity(c, ti).Cp_j_mol_k });
    }
    const ys = pts.map((p) => p.y);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    renderLineChart(cpBox, {
      series: [{ points: pts, color: '#a78bfa' }],
      xLabel: 'Temperature T (K)',
      yLabel: 'Cp° (J/mol·K)',
      xMin: tLo,
      xMax: tHi,
      yMin: yMin === yMax ? yMin * 0.9 : yMin * 0.95,
      yMax: yMin === yMax ? yMax * 1.1 : yMax * 1.05,
      logY: false,
      markers: cpRes ? [{ x: T, y: cpRes.Cp_j_mol_k, color: '#34d399' }] : [],
    });
  } else {
    cpBox.innerHTML = '<p class="muted small">No ideal-gas heat capacity coefficients for this compound.</p>';
  }
}

// =========================================================================
// Tab 3: TBS Cubic EOS Z-Factor
// =========================================================================
function initEOSTab() {
  const sel = document.getElementById('eos-compound');
  sel.innerHTML = engine.compounds
    .filter((c) => c.Tc && c.Pc && c.Vc && c.mass && c.omega != null)
    .map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.formula)})</option>`)
    .join('');
  sel.value = String(engine.getCompound('propane').id);

  ['eos-compound', 'eos-temp', 'eos-temp-unit', 'eos-press', 'eos-press-unit', 'eos-sweep-max'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateEOS);
    document.getElementById(id).addEventListener('change', updateEOS);
  });

  document.getElementById('eos-presets').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const comp = engine.getCompound(chip.dataset.comp);
    sel.value = String(comp.id);
    document.getElementById('eos-temp').value = chip.dataset.t;
    document.getElementById('eos-temp-unit').value = 'K';
    document.getElementById('eos-press').value = chip.dataset.p;
    document.getElementById('eos-press-unit').value = 'kPa';
    updateEOS();
  });

  updateEOS();
}

function updateEOS() {
  const compId = Number(document.getElementById('eos-compound').value);
  const tVal = Number(document.getElementById('eos-temp').value);
  const tUnit = document.getElementById('eos-temp-unit').value;
  const pVal = Number(document.getElementById('eos-press').value);
  const pUnit = document.getElementById('eos-press-unit').value;
  const maxPr = Math.max(0.5, Number(document.getElementById('eos-sweep-max').value) || 2.2);

  const comp = engine.getCompound(compId);
  document.getElementById('eos-crit-strip').textContent =
    `${comp.name} (${comp.formula})  |  Tc = ${comp.Tc} K  |  Pc = ${(comp.Pc / 1e3).toFixed(1)} kPa  |  Vc = ${(comp.Vc * 1e6).toFixed(1)} cm³/mol  |  M = ${comp.mass.toFixed(3)} g/mol  |  ω = ${comp.omega.toFixed(4)}`;

  const out = document.getElementById('eos-results');
  const chartBox = document.getElementById('eos-chart');

  try {
    const tK = tUnit === 'K' ? tVal : engine.convert(tVal, tUnit, 'K');
    const pPa = pUnit === 'Pa' ? pVal : engine.convert(pVal, pUnit, 'Pa');
    document.getElementById('eos-plot-t').textContent = `${tK.toFixed(2)} K (Tr = ${(tK / comp.Tc).toFixed(3)})`;

    const res = engine.tbsZFactors(comp, tK, pPa);
    document.getElementById('eos-phase-badge').textContent = res.phase;

    const rootRows = res.roots
      .map(
        (r, i) => `
        <div class="prop-box">
          <div class="prop-k">Root Z<sub>${i + 1}</sub></div>
          <div class="prop-v">${r.re.toFixed(6)}${Math.abs(r.im) > 1e-6 ? ` ${r.im >= 0 ? '+' : '-'} ${Math.abs(r.im).toFixed(5)}i` : ''}</div>
        </div>`
      )
      .join('');

    out.innerHTML = `
      <div class="kpi-row">
        <div class="kpi-box">
          <div class="prop-k">Vapor Z<sub>V</sub></div>
          <div class="prop-v" style="color:#38bdf8">${res.Z_vapor != null ? res.Z_vapor.toFixed(6) : '—'}</div>
          <div class="small muted">${res.V_vapor_m3_mol != null ? `V = ${(res.V_vapor_m3_mol * 1e6).toFixed(2)} cm³/mol` : ''}</div>
        </div>
        <div class="kpi-box">
          <div class="prop-k">Liquid Z<sub>L</sub></div>
          <div class="prop-v" style="color:#34d399">${res.Z_liquid != null ? res.Z_liquid.toFixed(6) : '—'}</div>
          <div class="small muted">${res.V_liquid_m3_mol != null ? `V = ${(res.V_liquid_m3_mol * 1e6).toFixed(2)} cm³/mol` : ''}</div>
        </div>
        <div class="kpi-box">
          <div class="prop-k">Spurious Z<sub>M</sub></div>
          <div class="prop-v" style="color:#fbbf24">${res.Z_spurious != null ? res.Z_spurious.toFixed(6) : '—'}</div>
          <div class="small muted">P<sub>r</sub> = ${res.Pr.toFixed(4)} &middot; T<sub>r</sub> = ${res.Tr.toFixed(4)}</div>
        </div>
      </div>
      <h4>All 3 Analytical Cardano Roots</h4>
      <div class="prop-grid">${rootRows}</div>
      <h4>Dimensionless Cubic Coefficients (Z³ + &beta;Z² + &gamma;Z + &delta; = 0)</h4>
      <div class="prop-grid">
        <div class="prop-box"><div class="prop-k">&beta; = C - 1</div><div class="prop-v">${fmt(res.eos_params.beta, 4)}</div></div>
        <div class="prop-box"><div class="prop-k">&gamma;</div><div class="prop-v">${fmt(res.eos_params.gamma, 4)}</div></div>
        <div class="prop-box"><div class="prop-k">&delta;</div><div class="prop-v">${fmt(res.eos_params.delta, 4)}</div></div>
        <div class="prop-box"><div class="prop-k">A / B</div><div class="prop-v">${fmt(res.eos_params.A, 3)} / ${fmt(res.eos_params.B, 3)}</div></div>
      </div>`;

    // Sweep P from 0.02*Pc to maxPr*Pc
    const pMinKpa = Math.max(1, (comp.Pc / 1e3) * 0.02);
    const pMaxKpa = Math.max(pPa / 1e3 * 1.1, (comp.Pc / 1e3) * maxPr);
    const vapPts = [], liqPts = [], spuPts = [];
    const N = 90;
    let zMax = 1.05;
    for (let i = 0; i <= N; i++) {
      const pk = pMinKpa + (i / N) * (pMaxKpa - pMinKpa);
      try {
        const s = engine.tbsZFactors(comp, tK, pk * 1e3);
        vapPts.push({ x: pk, y: s.Z_vapor });
        liqPts.push({ x: pk, y: s.Z_liquid });
        spuPts.push({ x: pk, y: s.Z_spurious });
        for (const v of [s.Z_vapor, s.Z_liquid]) {
          if (v != null && v > zMax) zMax = v * 1.05;
        }
      } catch {
        vapPts.push({ x: pk, y: null });
        liqPts.push({ x: pk, y: null });
        spuPts.push({ x: pk, y: null });
      }
    }

    const markers = [];
    if (res.Z_vapor != null) markers.push({ x: pPa / 1e3, y: res.Z_vapor, color: '#38bdf8' });
    if (res.Z_liquid != null) markers.push({ x: pPa / 1e3, y: res.Z_liquid, color: '#34d399' });

    renderLineChart(chartBox, {
      series: [
        { points: vapPts, color: '#38bdf8', width: 2.4 },
        { points: liqPts, color: '#34d399', width: 2.4 },
        { points: spuPts, color: '#fbbf24', width: 1.5, dash: '4,3' },
      ],
      xLabel: 'Pressure P (kPa)',
      yLabel: 'Compressibility Factor Z',
      xMin: pMinKpa,
      xMax: pMaxKpa,
      yMin: 0,
      yMax: Math.min(zMax, 2.5),
      logY: false,
      vLines: [{ x: comp.Pc / 1e3, color: '#f472b6', label: `Pc=${(comp.Pc / 1e3).toFixed(0)}kPa` }],
      hLines: [{ y: 1.0, color: '#64748b', label: 'Ideal Gas Z=1' }],
      markers,
    });
  } catch (err) {
    out.innerHTML = `<div class="result-banner error">${esc(err.message)}</div>`;
    chartBox.innerHTML = '';
  }
}

// =========================================================================
// Tab 4: Dimensional Unit Converter & Expression Lab
// =========================================================================
function initUnitsTab() {
  ['conv-val', 'conv-from', 'conv-to'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateConversion);
  });
  document.getElementById('conv-swap').addEventListener('click', () => {
    const f = document.getElementById('conv-from');
    const t = document.getElementById('conv-to');
    [f.value, t.value] = [t.value, f.value];
    updateConversion();
  });
  document.getElementById('unit-presets').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.getElementById('conv-val').value = chip.dataset.val;
    document.getElementById('conv-from').value = chip.dataset.from;
    document.getElementById('conv-to').value = chip.dataset.to;
    updateConversion();
  });

  ['expr-input', 'expr-to-unit'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateExpression);
  });
  document.getElementById('expr-presets').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.getElementById('expr-input').value = chip.dataset.expr;
    document.getElementById('expr-to-unit').value = '';
    updateExpression();
  });

  document.getElementById('unit-search').addEventListener('input', renderUnitCatalog);
  document.getElementById('unit-catalog-count').textContent = String(engine.units.length);

  updateConversion();
  updateExpression();
  renderUnitCatalog();
}

function updateConversion() {
  const val = Number(document.getElementById('conv-val').value);
  const fromU = document.getElementById('conv-from').value.trim();
  const toU = document.getElementById('conv-to').value.trim();
  const out = document.getElementById('conv-output');
  const decBox = document.getElementById('unit-decomp');

  try {
    const res = engine.convert(val, fromU, toU);
    out.className = 'result-banner';
    out.innerHTML = `<div class="result-big">${fmt(res, 6)} ${esc(toU)}</div>
      <div class="small muted">${val} ${esc(fromU)} = ${res} ${esc(toU)}</div>`;

    const isTemp = ['C', 'F', 'R', 'K', '°C', '°F', '°R', 'degC', 'degF', 'degR'].includes(fromU) &&
      ['C', 'F', 'R', 'K', '°C', '°F', '°R', 'degC', 'degF', 'degR'].includes(toU);
    const dec = engine.decomposeToSI(fromU, { temperatureShorthand: isTemp });
    decBox.innerHTML = `
      <div class="prop-grid">
        <div class="prop-box"><div class="prop-k">Base SI Form</div><div class="prop-v">${esc(dec.si_unit)}</div></div>
        <div class="prop-box"><div class="prop-k">Quantity Class</div><div class="prop-v">${esc(dec.quantity || 'composite')}</div></div>
        <div class="prop-box"><div class="prop-k">OMDI UnitId (32-bit)</div><div class="prop-v">${esc(dec.unit_id_hex)}</div></div>
        <div class="prop-box"><div class="prop-k">Factor to SI</div><div class="prop-v">${fmt(dec.factor_to_si, 5)}${dec.offset_to_si ? ` (+${dec.offset_to_si.toFixed(2)})` : ''}</div></div>
      </div>
      <div class="dim-chips">
        ${DIM_KEYS.map((k) => {
          const v = dec.dims[k];
          return `<span class="dim-chip${v !== 0 ? ' nonzero' : ''}">${k}: ${v}</span>`;
        }).join('')}
      </div>`;
  } catch (err) {
    out.className = 'result-banner error';
    out.textContent = err.message;
    try {
      const dec = engine.decomposeToSI(fromU);
      decBox.innerHTML = `<div class="small muted">Source SI form: <code>${esc(dec.si_unit)}</code> (${esc(dec.unit_id_hex)})</div>`;
    } catch {
      decBox.innerHTML = '';
    }
  }
}

function updateExpression() {
  const expr = document.getElementById('expr-input').value.trim();
  const toUnit = document.getElementById('expr-to-unit').value.trim() || null;
  const out = document.getElementById('expr-output');
  if (!expr) {
    out.className = 'result-banner';
    out.textContent = 'Enter an expression above.';
    return;
  }
  try {
    const res = engine.evaluate(expr, { toUnit });
    out.className = 'result-banner';
    out.innerHTML = `
      <div class="result-big">${fmt(res.value, 6)} ${esc(res.unit === '1' ? '(dimensionless)' : res.unit)}</div>
      <div class="small muted" style="margin-top:0.3rem">
        SI: <strong>${fmt(res.si_value, 6)} ${esc(res.si_unit)}</strong>
        ${res.quantity ? `&middot; Quantity: <strong>${esc(res.quantity)}</strong>` : ''}
        &middot; UnitId: <code>0x${res.unit_id.toString(16).toUpperCase().padStart(8, '0')}</code>
      </div>`;
  } catch (err) {
    out.className = 'result-banner error';
    out.textContent = err.message;
  }
}

function renderUnitCatalog() {
  const q = document.getElementById('unit-search').value.trim().toLowerCase();
  const list = engine.units.filter(
    (u) =>
      !q ||
      u.symbol.toLowerCase().includes(q) ||
      u.name.toLowerCase().includes(q) ||
      u.category.toLowerCase().includes(q) ||
      (u.aliases || []).some((a) => a.toLowerCase().includes(q))
  );
  const box = document.getElementById('unit-catalog');
  box.innerHTML = list
    .map(
      (u) => `
      <div class="unit-card" data-sym="${esc(u.symbol)}" title="Click to put in From Unit">
        <div class="unit-card-top"><span>${esc(u.symbol)}</span><span class="unit-card-cat">${esc(u.category)}</span></div>
        <div class="small">${esc(u.name)}</div>
        <div class="small muted mono">&times;${fmt(u.to_si_factor, 4)} SI${u.prefixable ? ' · prefixable' : ''}</div>
      </div>`
    )
    .join('');

  box.querySelectorAll('.unit-card').forEach((card) => {
    card.addEventListener('click', () => {
      document.getElementById('conv-from').value = card.dataset.sym;
      updateConversion();
    });
  });
}

// =========================================================================
// Navigation & Bootstrap
// =========================================================================
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

async function boot() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  try {
    engine = await loadEngineFromFetch('../data');
    document.getElementById('dataset-stats').textContent =
      `${engine.compounds.length} compounds · ${engine.elements.length} elements · ${engine.units.length} units`;
    initElementsTab();
    initPureTab();
    initEOSTab();
    initUnitsTab();
  } catch (err) {
    document.getElementById('dataset-stats').textContent = `Load error: ${err.message}`;
    console.error(err);
  }
}

boot();
