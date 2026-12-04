import {
  COMP_TYPE_NAMES,
  CompType,
  cloneTableau,
  computeKineticEquilibriumOverlay,
  getPreset,
  parseCompType,
  solveEquilibrium,
  solveKinetics,
  sweep1D,
} from "./solver.js";

const PALETTE = [
  "#2dd4bf", "#38bdf8", "#f59e0b", "#f472b6", "#a78bfa",
  "#4ade80", "#fb7185", "#facc15", "#60a5fa", "#34d399",
  "#c084fc", "#fb923c", "#94a3b8", "#e879f9", "#22d3ee",
];

const state = {
  presetKey: "hg_cl_cysteine",
  tableau: getPreset("hg_cl_cysteine"),
  activeTab: "speciation",
  barScale: "log",
  eqResult: null,
  sweepResult: null,
  kinResult: null,
  kinEqOverlay: null,
  sweepHidden: new Set(),
  kinHidden: new Set(),
};

// DOM references
const els = {
  presetSelect: document.getElementById("presetSelect"),
  presetDesc: document.getElementById("presetDesc"),
  btnSolve: document.getElementById("btnSolve"),
  btnExport: document.getElementById("btnExport"),
  btnReset: document.getElementById("btnReset"),
  btnAddSpecies: document.getElementById("btnAddSpecies"),
  btnAddComp: document.getElementById("btnAddComp"),
  btnAddKinPair: document.getElementById("btnAddKinPair"),
  phBar: document.getElementById("phBar"),
  phSlider: document.getElementById("phSlider"),
  phValue: document.getElementById("phValue"),
  errorBanner: document.getElementById("errorBanner"),
  tableauTable: document.getElementById("tableauTable"),
  eqDiagStrip: document.getElementById("eqDiagStrip"),
  barChartSvg: document.getElementById("barChartSvg"),
  barTooltip: document.getElementById("barTooltip"),
  eqResultsTable: document.getElementById("eqResultsTable"),
  sweepComp: document.getElementById("sweepComp"),
  sweepMode: document.getElementById("sweepMode"),
  sweepStart: document.getElementById("sweepStart"),
  sweepStop: document.getElementById("sweepStop"),
  sweepPoints: document.getElementById("sweepPoints"),
  sweepLogY: document.getElementById("sweepLogY"),
  btnRunSweep: document.getElementById("btnRunSweep"),
  sweepDiagStrip: document.getElementById("sweepDiagStrip"),
  sweepChartSvg: document.getElementById("sweepChartSvg"),
  sweepTooltip: document.getElementById("sweepTooltip"),
  sweepLegend: document.getElementById("sweepLegend"),
  kinNoRxnBanner: document.getElementById("kinNoRxnBanner"),
  btnLoadKinPreset: document.getElementById("btnLoadKinPreset"),
  kinTStart: document.getElementById("kinTStart"),
  kinTEnd: document.getElementById("kinTEnd"),
  kinNOut: document.getElementById("kinNOut"),
  kinSzck: document.getElementById("kinSzck"),
  kinLogY: document.getElementById("kinLogY"),
  kinEqOverlay: document.getElementById("kinEqOverlay"),
  btnRunKin: document.getElementById("btnRunKin"),
  kinDiagStrip: document.getElementById("kinDiagStrip"),
  kinChartSvg: document.getElementById("kinChartSvg"),
  kinTooltip: document.getElementById("kinTooltip"),
  kinLegend: document.getElementById("kinLegend"),
};

function fmtSci(v, digits = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e-2 && abs < 1e4) return Number(v.toPrecision(digits + 1)).toString();
  return v.toExponential(digits);
}

function fmtNumInput(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "";
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e-3 && abs < 1e4) return String(v);
  return v.toExponential(2);
}

function showError(msg) {
  if (!msg) {
    els.errorBanner.style.display = "none";
    els.errorBanner.textContent = "";
  } else {
    els.errorBanner.style.display = "block";
    els.errorBanner.textContent = msg;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function loadPreset(key, switchTab = false) {
  state.presetKey = key;
  state.tableau = getPreset(key);
  state.sweepHidden.clear();
  state.kinHidden.clear();
  els.presetSelect.value = key;
  els.presetDesc.textContent = state.tableau.description || "";

  syncSweepControlsFromPreset();
  syncKinControlsFromPreset();

  if (switchTab) {
    if (key === "metal_ligand_kinetics") activateTab("kinetics");
    else if (key === "fe_oh_precipitation") activateTab("sweep");
  }

  solveAndRenderAll();
}

function syncSweepControlsFromPreset() {
  const comps = state.tableau.components;
  els.sweepComp.innerHTML = comps
    .map((c, idx) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`)
    .join("");
  const def = state.tableau.default_sweep;
  if (def) {
    els.sweepComp.value = def.component;
    els.sweepMode.value = def.mode || "pX";
    els.sweepStart.value = def.start;
    els.sweepStop.value = def.stop;
    els.sweepPoints.value = def.points || 51;
  }
}

function syncKinControlsFromPreset() {
  const dk = state.tableau.default_kinetics;
  if (dk) {
    els.kinTStart.value = dk.t_start ?? 0;
    els.kinTEnd.value = dk.t_end ?? 200;
    els.kinNOut.value = dk.n_out ?? 81;
    els.kinSzck.value = dk.szck ?? 0.5;
  }
}

function updatePhBar() {
  const hIdx = state.tableau.components.findIndex((c) => c.name.trim() === "H+");
  if (hIdx >= 0 && parseCompType(state.tableau.components[hIdx].comp_type) === CompType.FIXED) {
    const cVal = Number(state.tableau.components[hIdx].c_fixed);
    if (cVal > 0) {
      const ph = -Math.log10(cVal);
      els.phBar.style.display = "flex";
      els.phSlider.value = Math.min(13.5, Math.max(1, ph)).toFixed(2);
      els.phValue.textContent = ph.toFixed(2);
      return;
    }
  }
  els.phBar.style.display = "none";
}

function renderTableauGrid() {
  const tab = state.tableau;
  const nComp = tab.components.length;
  const res = state.eqResult;

  let html = "<thead><tr>";
  html += `<th style="text-align:left; min-width:100px;">Species</th>`;
  html += `<th>logK</th>`;
  for (let j = 0; j < nComp; j++) {
    html += `<th><input class="cell-input cell-comp" data-comp-name="${j}" value="${escapeHtml(tab.components[j].name)}" /></th>`;
  }
  html += `<th>rnPair</th><th></th></tr></thead><tbody>`;

  for (let i = 0; i < tab.species.length; i++) {
    const sp = tab.species[i];
    const isKin = Number(sp.rn_pair ?? 0) !== 0;
    html += `<tr class="${isKin ? "row-kin" : ""}">`;
    html += `<td><input class="cell-input cell-name" data-sp-name="${i}" value="${escapeHtml(sp.name)}" /></td>`;
    html += `<td><input class="cell-input" data-sp-logk="${i}" value="${sp.log_k === null || sp.log_k === undefined ? "" : sp.log_k}" /></td>`;
    for (let j = 0; j < nComp; j++) {
      const sv = sp.stoich[j] ?? 0;
      html += `<td><input class="cell-input cell-stoich ${sv !== 0 ? "nonzero" : ""}" data-stoich="${i},${j}" value="${sv}" /></td>`;
    }
    html += `<td><input class="cell-input cell-stoich" data-sp-rnpair="${i}" value="${sp.rn_pair ?? 0}" /></td>`;
    html += `<td><button class="btn btn-danger" data-del-sp="${i}" title="Remove species">&times;</button></td>`;
    html += `</tr>`;
  }

  // Footer: totC
  html += `<tr class="row-footer"><td colspan="2" class="row-label">totC (M)</td>`;
  for (let j = 0; j < nComp; j++) {
    html += `<td><input class="cell-input" data-comp-totc="${j}" value="${fmtNumInput(tab.components[j].tot_c)}" /></td>`;
  }
  html += `<td colspan="2"></td></tr>`;

  // Footer: c_fixed / c_max
  html += `<tr class="row-footer"><td colspan="2" class="row-label">C<sub>fix</sub> / C<sub>max</sub></td>`;
  for (let j = 0; j < nComp; j++) {
    html += `<td><input class="cell-input" data-comp-cfix="${j}" value="${fmtNumInput(tab.components[j].c_fixed)}" placeholder="auto" /></td>`;
  }
  html += `<td colspan="2"></td></tr>`;

  // Footer: Component Type
  html += `<tr class="row-footer"><td colspan="2" class="row-label">Type</td>`;
  for (let j = 0; j < nComp; j++) {
    const t = parseCompType(tab.components[j].comp_type);
    html += `<td><select class="cell-select" data-comp-type="${j}">
      <option value="0" ${t === 0 ? "selected" : ""}>0: TOTC</option>
      <option value="1" ${t === 1 ? "selected" : ""}>1: UNDERSAT</option>
      <option value="2" ${t === 2 ? "selected" : ""}>2: SATURATED</option>
      <option value="3" ${t === 3 ? "selected" : ""}>3: FIXED</option>
    </select></td>`;
  }
  html += `<td colspan="2"></td></tr>`;

  // Solved free [X] and phase status rows
  if (res) {
    html += `<tr class="row-solved"><td colspan="2" class="row-label" style="text-align:right; padding-right:10px; font-family:var(--sans);">Solved [X]</td>`;
    for (let j = 0; j < nComp; j++) {
      html += `<td>${fmtSci(res.comp_free[j], 2)}</td>`;
    }
    html += `<td colspan="2"></td></tr>`;

    html += `<tr class="row-solved"><td colspan="2" class="row-label" style="text-align:right; padding-right:10px; font-family:var(--sans);">Phase / Solid</td>`;
    for (let j = 0; j < nComp; j++) {
      const ft = res.comp_types_final[j];
      const cls = ft === 2 ? "phase-sat" : ft === 1 ? "phase-under" : ft === 3 ? "phase-fixed" : "phase-totc";
      const solid = res.solid_precip[j];
      html += `<td><span class="phase-badge ${cls}">${COMP_TYPE_NAMES[ft]}</span>${solid > 0 ? `<div style="color:var(--amber); margin-top:2px;">${fmtSci(solid, 2)} M</div>` : ""}</td>`;
    }
    html += `<td colspan="2"></td></tr>`;
  }

  html += "</tbody>";
  els.tableauTable.innerHTML = html;
  updatePhBar();
}

function bindTableauEvents() {
  els.tableauTable.addEventListener("change", (e) => {
    const t = e.target;
    const tab = state.tableau;

    if (t.dataset.compName !== undefined) {
      const j = Number(t.dataset.compName);
      tab.components[j].name = t.value.trim() || `C${j + 1}`;
      syncSweepControlsFromPreset();
    } else if (t.dataset.spName !== undefined) {
      tab.species[Number(t.dataset.spName)].name = t.value.trim() || "Sp";
    } else if (t.dataset.spLogk !== undefined) {
      const v = t.value.trim();
      tab.species[Number(t.dataset.spLogk)].log_k = v === "" ? null : Number(v);
    } else if (t.dataset.stoich !== undefined) {
      const [i, j] = t.dataset.stoich.split(",").map(Number);
      tab.species[i].stoich[j] = Number(t.value) || 0;
    } else if (t.dataset.spRnpair !== undefined) {
      tab.species[Number(t.dataset.spRnpair)].rn_pair = parseInt(t.value, 10) || 0;
    } else if (t.dataset.compTotc !== undefined) {
      tab.components[Number(t.dataset.compTotc)].tot_c = Number(t.value) || 0;
    } else if (t.dataset.compCfix !== undefined) {
      const v = t.value.trim();
      tab.components[Number(t.dataset.compCfix)].c_fixed = v === "" ? null : Number(v);
    } else if (t.dataset.compType !== undefined) {
      const j = Number(t.dataset.compType);
      const nt = parseInt(t.value, 10);
      tab.components[j].comp_type = nt;
      if ((nt === CompType.FIXED || nt === CompType.UNDERSATURATED || nt === CompType.SATURATED) && !(tab.components[j].c_fixed > 0)) {
        tab.components[j].c_fixed = nt === CompType.FIXED ? 1e-7 : 1.0;
      }
    }
    solveAndRenderAll();
  });

  els.tableauTable.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-del-sp]");
    if (!btn) return;
    const idx = Number(btn.dataset.delSp);
    if (state.tableau.species.length <= 1) return;
    state.tableau.species.splice(idx, 1);
    solveAndRenderAll();
  });
}

// ============================================================================
// Single-Point Speciation View
// ============================================================================

function renderSpeciation() {
  const res = state.eqResult;
  if (!res) return;

  const solidEntries = res.comp_names
    .map((name, j) => ({ name, solid: res.solid_precip[j], sat: res.saturation_ratio[j], type: res.comp_types_final[j] }))
    .filter((x) => x.solid > 0 || x.type === CompType.UNDERSATURATED || x.type === CompType.SATURATED);

  let pills = `
    <div class="diag-pill ${res.converged ? "ok" : "err"}">
      <span class="k">Status</span><span class="v">${res.converged ? "Converged" : "Not Converged"}</span>
    </div>
    <div class="diag-pill">
      <span class="k">MB Residual</span><span class="v">${fmtSci(res.mass_balance_residual, 2)}</span>
    </div>
    <div class="diag-pill">
      <span class="k">MA Residual</span><span class="v">${fmtSci(res.mass_action_residual, 2)}</span>
    </div>
    <div class="diag-pill">
      <span class="k">Iterations</span><span class="v">${res.iterations}</span>
    </div>`;

  if (res.phase_switches > 0) {
    pills += `<div class="diag-pill warn"><span class="k">Phase Switches</span><span class="v">${res.phase_switches}</span></div>`;
  }
  for (const s of solidEntries) {
    if (s.solid > 0) {
      pills += `<div class="diag-pill warn"><span class="k">${escapeHtml(s.name)} Precip</span><span class="v">${fmtSci(s.solid, 3)} M</span></div>`;
    } else if (s.sat !== null) {
      pills += `<div class="diag-pill ok"><span class="k">${escapeHtml(s.name)} &Omega;</span><span class="v">${fmtSci(s.sat, 3)} (undersat)</span></div>`;
    }
  }
  els.eqDiagStrip.innerHTML = pills;

  renderBarChart(res);

  // Results table
  let tbl = `<thead><tr>
    <th>Species</th><th>Conc (M)</th><th>log₁₀[C]</th><th>pC</th>
  </tr></thead><tbody>`;
  for (let i = 0; i < res.species_names.length; i++) {
    const c = res.species_conc[i];
    const lg = res.species_log10[i];
    const color = PALETTE[i % PALETTE.length];
    tbl += `<tr>
      <td><span class="tooltip-swatch" style="background:${color}"></span>${escapeHtml(res.species_names[i])}</td>
      <td>${fmtSci(c, 4)}</td>
      <td>${lg === null ? "—" : lg.toFixed(3)}</td>
      <td>${lg === null ? "—" : (-lg).toFixed(3)}</td>
    </tr>`;
  }
  for (let j = 0; j < res.comp_names.length; j++) {
    if (res.solid_precip[j] > 0) {
      const s = res.solid_precip[j];
      tbl += `<tr style="background:rgba(245,158,11,0.08);">
        <td><span class="tooltip-swatch" style="background:var(--amber)"></span>${escapeHtml(res.comp_names[j])} (precipitated)</td>
        <td style="color:var(--amber);">${fmtSci(s, 4)}</td>
        <td>${Math.log10(s).toFixed(3)}</td>
        <td>${(-Math.log10(s)).toFixed(3)}</td>
      </tr>`;
    }
  }
  tbl += "</tbody>";
  els.eqResultsTable.innerHTML = tbl;
}

function renderBarChart(res) {
  const svg = els.barChartSvg;
  const isLog = state.barScale === "log";
  const items = res.species_names.map((name, i) => ({
    name,
    conc: res.species_conc[i],
    log10: res.species_log10[i],
    color: PALETTE[i % PALETTE.length],
  }));
  for (let j = 0; j < res.comp_names.length; j++) {
    if (res.solid_precip[j] > 0) {
      items.push({
        name: `${res.comp_names[j]} (solid)`,
        conc: res.solid_precip[j],
        log10: Math.log10(res.solid_precip[j]),
        color: "#f59e0b",
      });
    }
  }

  const W = 680;
  const rowH = 22;
  const pad = { top: 20, right: 86, bottom: 32, left: 108 };
  const H = Math.max(240, pad.top + pad.bottom + items.length * rowH);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  let minVal, maxVal;
  if (isLog) {
    const valid = items.map((x) => x.log10).filter((v) => v !== null && v > -30);
    maxVal = valid.length ? Math.ceil(Math.max(...valid) + 0.5) : 0;
    minVal = valid.length ? Math.max(-20, Math.floor(Math.min(...valid) - 1)) : -16;
    if (maxVal <= minVal) maxVal = minVal + 4;
  } else {
    minVal = 0;
    maxVal = Math.max(...items.map((x) => x.conc), 1e-12) * 1.08;
  }

  const xOf = (val) => pad.left + ((val - minVal) / (maxVal - minVal)) * plotW;

  let out = "";
  // Gridlines
  const nTicks = isLog ? Math.min(8, Math.max(4, maxVal - minVal)) : 5;
  for (let t = 0; t <= nTicks; t++) {
    const v = minVal + ((maxVal - minVal) * t) / nTicks;
    const x = xOf(v);
    out += `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="#1d2c3d" stroke-width="1" />`;
    const lbl = isLog ? v.toFixed(0) : fmtSci(v, 1);
    out += `<text x="${x}" y="${pad.top + plotH + 16}" fill="#7c93ad" font-size="10.5" text-anchor="middle" font-family="monospace">${lbl}</text>`;
  }
  out += `<text x="${pad.left + plotW / 2}" y="${H - 4}" fill="#8fa6bf" font-size="11" text-anchor="middle">${isLog ? "log₁₀ Concentration (M)" : "Concentration (M)"}</text>`;

  // Bars
  items.forEach((item, idx) => {
    const y = pad.top + idx * rowH + 3;
    const barH = rowH - 6;
    const rawVal = isLog ? (item.log10 === null ? minVal : Math.max(minVal, item.log10)) : item.conc;
    const w = Math.max(1.5, xOf(rawVal) - pad.left);

    out += `<text x="${pad.left - 8}" y="${y + barH - 3}" fill="#d6e4f2" font-size="11.5" text-anchor="end">${escapeHtml(item.name)}</text>`;
    out += `<rect x="${pad.left}" y="${y}" width="${w}" height="${barH}" rx="3" fill="${item.color}" fill-opacity="0.85" />`;
    out += `<text x="${pad.left + w + 6}" y="${y + barH - 3}" fill="#9ab0c7" font-size="10.5" font-family="monospace">${fmtSci(item.conc, 2)}</text>`;
  });

  svg.innerHTML = out;
}

// ============================================================================
// Multi-Curve SVG Plotter (Shared by Titration Sweep & Kinetics)
// ============================================================================

function renderMultiCurveSvg({
  svg,
  tooltip,
  legendEl,
  xVals,
  xLabel,
  series, // [{ name, values, color, dashed? }]
  hiddenSet,
  isLogY,
  shadedRanges = [], // [{ x0, x1, label }]
  eqOverlayMap = null, // Map<name, conc>
  onToggleSeries,
}) {
  const W = 680;
  const H = 360;
  const pad = { top: 22, right: 24, bottom: 42, left: 62 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const visible = series.filter((s) => !hiddenSet.has(s.name));
  const xMin = Math.min(...xVals);
  const xMax = Math.max(...xVals);

  let yMin, yMax;
  if (isLogY) {
    const logs = [];
    for (const s of visible) {
      for (const v of s.values) {
        if (v > 1e-25 && Number.isFinite(v)) logs.push(Math.log10(v));
      }
      if (eqOverlayMap && eqOverlayMap.has(s.name)) {
        const ev = eqOverlayMap.get(s.name);
        if (ev > 1e-25) logs.push(Math.log10(ev));
      }
    }
    if (logs.length) {
      yMax = Math.ceil(Math.max(...logs) + 0.5);
      yMin = Math.max(yMax - 12, Math.floor(Math.min(...logs) - 0.5));
    } else {
      yMin = -12;
      yMax = 0;
    }
    if (yMax <= yMin) yMax = yMin + 4;
  } else {
    yMin = 0;
    let mx = 0;
    for (const s of visible) {
      for (const v of s.values) if (Number.isFinite(v) && v > mx) mx = v;
      if (eqOverlayMap && eqOverlayMap.has(s.name)) mx = Math.max(mx, eqOverlayMap.get(s.name));
    }
    yMax = mx > 0 ? mx * 1.08 : 1;
  }

  const xOf = (x) => pad.left + ((x - xMin) / Math.max(xMax - xMin, 1e-12)) * plotW;
  const yOfVal = (v) => {
    const yv = isLogY ? (v > 0 ? Math.log10(v) : yMin - 5) : v;
    const clamped = Math.max(yMin, Math.min(yMax, yv));
    return pad.top + plotH - ((clamped - yMin) / (yMax - yMin)) * plotH;
  };

  let out = `<defs><clipPath id="${svg.id}-clip"><rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" /></clipPath></defs>`;

  // Shaded saturation zones
  for (const sh of shadedRanges) {
    const sx0 = xOf(sh.x0);
    const sx1 = xOf(sh.x1);
    out += `<rect x="${sx0}" y="${pad.top}" width="${Math.max(1, sx1 - sx0)}" height="${plotH}" fill="rgba(245,158,11,0.09)" />`;
    out += `<text x="${(sx0 + sx1) / 2}" y="${pad.top + 13}" fill="#f59e0b" font-size="10.5" text-anchor="middle" font-weight="600">${escapeHtml(sh.label)}</text>`;
  }

  // Grid & axes
  const nx = 6;
  for (let i = 0; i <= nx; i++) {
    const xv = xMin + ((xMax - xMin) * i) / nx;
    const x = xOf(xv);
    out += `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="#1c2b3b" stroke-width="1" />`;
    out += `<text x="${x}" y="${pad.top + plotH + 16}" fill="#7c93ad" font-size="10.5" text-anchor="middle" font-family="monospace">${Number(xv.toPrecision(3))}</text>`;
  }
  const ny = 6;
  for (let i = 0; i <= ny; i++) {
    const yv = yMin + ((yMax - yMin) * i) / ny;
    const y = pad.top + plotH - (i / ny) * plotH;
    out += `<line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="#1c2b3b" stroke-width="1" />`;
    const lbl = isLogY ? yv.toFixed(1) : fmtSci(yv, 1);
    out += `<text x="${pad.left - 8}" y="${y + 3.5}" fill="#7c93ad" font-size="10.5" text-anchor="end" font-family="monospace">${lbl}</text>`;
  }
  out += `<rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="none" stroke="#2c4159" stroke-width="1" />`;
  out += `<text x="${pad.left + plotW / 2}" y="${H - 6}" fill="#9ab0c7" font-size="11.5" text-anchor="middle">${escapeHtml(xLabel)}</text>`;
  out += `<text x="15" y="${pad.top + plotH / 2}" fill="#9ab0c7" font-size="11.5" text-anchor="middle" transform="rotate(-90 15 ${pad.top + plotH / 2})">${isLogY ? "log₁₀ Concentration (M)" : "Concentration (M)"}</text>`;

  // Equilibrium overlay asymptotes
  out += `<g clip-path="url(#${svg.id}-clip)">`;
  if (eqOverlayMap) {
    for (const s of visible) {
      if (!eqOverlayMap.has(s.name)) continue;
      const ev = eqOverlayMap.get(s.name);
      if (isLogY && !(ev > Math.pow(10, yMin))) continue;
      const y = yOfVal(ev);
      out += `<line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="${s.color}" stroke-opacity="0.55" stroke-width="1.3" stroke-dasharray="5 4" />`;
    }
  }

  // Curves
  for (const s of visible) {
    let d = "";
    let penDown = false;
    for (let k = 0; k < xVals.length; k++) {
      const v = s.values[k];
      if (!Number.isFinite(v) || (isLogY && v <= 0)) {
        penDown = false;
        continue;
      }
      const x = xOf(xVals[k]);
      const y = yOfVal(v);
      d += `${penDown ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
      penDown = true;
    }
    if (d) {
      out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 2.2 : 2}" ${s.dashed ? 'stroke-dasharray="6 3"' : ""} />`;
    }
  }
  out += `</g>`;

  // Crosshair placeholder
  out += `<line class="crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3" style="display:none;" />`;
  out += `<rect class="hover-zone" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;" />`;
  svg.innerHTML = out;

  // Interactive hover crosshair
  const hoverZone = svg.querySelector(".hover-zone");
  const crosshair = svg.querySelector(".crosshair");
  hoverZone.onmousemove = (evt) => {
    const rect = svg.getBoundingClientRect();
    const scaleX = W / rect.width;
    const mx = (evt.clientX - rect.left) * scaleX;
    const frac = Math.max(0, Math.min(1, (mx - pad.left) / plotW));
    const xTarget = xMin + frac * (xMax - xMin);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let k = 0; k < xVals.length; k++) {
      const dist = Math.abs(xVals[k] - xTarget);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = k;
      }
    }
    const cx = xOf(xVals[bestIdx]);
    crosshair.setAttribute("x1", cx);
    crosshair.setAttribute("x2", cx);
    crosshair.style.display = "block";

    const rows = visible
      .map((s) => ({ name: s.name, color: s.color, val: s.values[bestIdx] }))
      .sort((a, b) => b.val - a.val)
      .slice(0, 10);

    tooltip.innerHTML =
      `<div class="tooltip-title">${escapeHtml(xLabel)} = ${Number(xVals[bestIdx].toPrecision(4))}</div>` +
      rows
        .map(
          (r) =>
            `<div class="tooltip-row"><span><span class="tooltip-swatch" style="background:${r.color}"></span>${escapeHtml(r.name)}</span><span>${fmtSci(r.val, 2)}</span></div>`
        )
        .join("");

    tooltip.style.display = "block";
    const px = evt.clientX - rect.left;
    const py = evt.clientY - rect.top;
    const tipX = px > rect.width * 0.62 ? px - tooltip.offsetWidth - 14 : px + 14;
    tooltip.style.left = `${Math.max(8, tipX)}px`;
    tooltip.style.top = `${Math.max(8, Math.min(rect.height - tooltip.offsetHeight - 8, py - 16))}px`;
  };
  hoverZone.onmouseleave = () => {
    crosshair.style.display = "none";
    tooltip.style.display = "none";
  };

  // Interactive legend pills
  legendEl.innerHTML = series
    .map((s) => {
      const hid = hiddenSet.has(s.name);
      return `<button class="legend-pill ${hid ? "hidden" : ""}" data-legend="${escapeHtml(s.name)}">
        <span class="legend-swatch" style="background:${s.color}"></span>${escapeHtml(s.name)}
      </button>`;
    })
    .join("");
  legendEl.querySelectorAll("[data-legend]").forEach((btn) => {
    btn.onclick = () => onToggleSeries(btn.dataset.legend);
  });
}

// ============================================================================
// Sweep View
// ============================================================================

function runAndRenderSweep() {
  try {
    const comp = els.sweepComp.value || state.tableau.components[0].name;
    const mode = els.sweepMode.value;
    const start = Number(els.sweepStart.value);
    const stop = Number(els.sweepStop.value);
    const points = Math.max(5, Math.min(201, parseInt(els.sweepPoints.value, 10) || 51));

    const sw = sweep1D(state.tableau, { component: comp, mode, start, stop, points });
    state.sweepResult = sw;

    const xLabel = mode === "pX" && comp === "H+" ? "pH" : `${mode}(${comp})`;
    const series = sw.species_names.map((name, i) => ({
      name,
      values: sw.species_conc.map((row) => row[i]),
      color: PALETTE[i % PALETTE.length],
    }));

    // Add solid precipitate curves & shaded saturated zones if any solid forms
    const shaded = [];
    for (let j = 0; j < sw.comp_names.length; j++) {
      const solidVals = sw.solid_precip.map((row) => row[j]);
      if (solidVals.some((v) => v > 0)) {
        series.push({
          name: `${sw.comp_names[j]} (solid)`,
          values: solidVals,
          color: "#f59e0b",
          dashed: true,
        });
        let inZone = false;
        let x0 = 0;
        for (let p = 0; p < sw.axis_values.length; p++) {
          const isSat = sw.comp_types_final[p][j] === CompType.SATURATED;
          if (isSat && !inZone) {
            inZone = true;
            x0 = sw.axis_values[p];
          } else if (!isSat && inZone) {
            shaded.push({ x0, x1: sw.axis_values[p - 1], label: `${sw.comp_names[j]} saturated` });
            inZone = false;
          }
        }
        if (inZone) {
          shaded.push({ x0, x1: sw.axis_values[sw.axis_values.length - 1], label: `${sw.comp_names[j]} saturated` });
        }
      }
    }

    els.sweepDiagStrip.innerHTML = `
      <div class="diag-pill ${sw.all_converged ? "ok" : "err"}"><span class="k">Grid</span><span class="v">${sw.axis_values.length} pts (${sw.all_converged ? "all converged" : "some failed"})</span></div>
      <div class="diag-pill"><span class="k">Max MB Residual</span><span class="v">${fmtSci(sw.max_mass_balance_residual, 2)}</span></div>
      ${shaded.length ? `<div class="diag-pill warn"><span class="k">Precipitation Zone</span><span class="v">${shaded.map((s) => `${s.x0.toFixed(1)}–${s.x1.toFixed(1)}`).join(", ")}</span></div>` : ""}
    `;

    renderMultiCurveSvg({
      svg: els.sweepChartSvg,
      tooltip: els.sweepTooltip,
      legendEl: els.sweepLegend,
      xVals: sw.axis_values,
      xLabel,
      series,
      hiddenSet: state.sweepHidden,
      isLogY: els.sweepLogY.checked,
      shadedRanges: shaded,
      onToggleSeries: (name) => {
        if (state.sweepHidden.has(name)) state.sweepHidden.delete(name);
        else state.sweepHidden.add(name);
        runAndRenderSweep();
      },
    });
  } catch (err) {
    showError(`Sweep error: ${err.message}`);
  }
}

// ============================================================================
// Kinetic Simulation View
// ============================================================================

function runAndRenderKinetics() {
  const hasKin = state.tableau.species.some((s) => Number(s.rn_pair ?? 0) !== 0);
  els.kinNoRxnBanner.style.display = hasKin ? "none" : "flex";

  try {
    const tStart = Number(els.kinTStart.value) || 0;
    const tEnd = Math.max(tStart + 1e-6, Number(els.kinTEnd.value) || 200);
    const nOut = Math.max(10, Math.min(250, parseInt(els.kinNOut.value, 10) || 81));
    const szckVal = Number(els.kinSzck.value);
    const szck = szckVal > 0 ? szckVal : null;

    const kin = solveKinetics(state.tableau, { tStart, tEnd, nOut, eps: 1e-8, szck });
    state.kinResult = kin;

    let eqMap = null;
    if (els.kinEqOverlay.checked && hasKin) {
      const eqTarget = computeKineticEquilibriumOverlay(state.tableau, tEnd);
      state.kinEqOverlay = eqTarget;
      eqMap = new Map(eqTarget.species_names.map((n, i) => [n, eqTarget.species_conc[i]]));
    } else {
      state.kinEqOverlay = null;
    }

    // Hide H+ and OH- by default if not already customized, when major reactants are smaller
    const series = kin.species_names.map((name, i) => ({
      name,
      values: kin.species_conc.map((row) => row[i]),
      color: PALETTE[i % PALETTE.length],
    }));

    let eqDistStr = "";
    if (eqMap) {
      const last = kin.species_conc[kin.species_conc.length - 1];
      let maxRel = 0;
      for (let i = 0; i < kin.species_names.length; i++) {
        const eqV = eqMap.get(kin.species_names[i]);
        if (eqV > 1e-12) maxRel = Math.max(maxRel, Math.abs(last[i] - eqV) / eqV);
      }
      eqDistStr = `<div class="diag-pill"><span class="k">Final &Delta; vs Eq</span><span class="v">${(maxRel * 100).toFixed(2)}%</span></div>`;
    }

    els.kinDiagStrip.innerHTML = `
      <div class="diag-pill ${kin.converged ? "ok" : "err"}"><span class="k">Integrator</span><span class="v">${kin.converged ? "Crank-Nicolson + BS OK" : "Stopped Early"}</span></div>
      <div class="diag-pill"><span class="k">Steps</span><span class="v">${kin.steps_accepted} ok / ${kin.steps_rejected} rej</span></div>
      ${eqDistStr}
    `;

    renderMultiCurveSvg({
      svg: els.kinChartSvg,
      tooltip: els.kinTooltip,
      legendEl: els.kinLegend,
      xVals: kin.times,
      xLabel: "Time (s)",
      series,
      hiddenSet: state.kinHidden,
      isLogY: els.kinLogY.checked,
      eqOverlayMap: eqMap,
      onToggleSeries: (name) => {
        if (state.kinHidden.has(name)) state.kinHidden.delete(name);
        else state.kinHidden.add(name);
        runAndRenderKinetics();
      },
    });
  } catch (err) {
    showError(`Kinetics error: ${err.message}`);
  }
}

// ============================================================================
// Orchestration, Tabs, Export
// ============================================================================

function solveAndRenderAll() {
  showError("");
  try {
    state.eqResult = solveEquilibrium(state.tableau, { tol: 1e-12 });
    renderTableauGrid();
    renderSpeciation();
    if (state.activeTab === "sweep") runAndRenderSweep();
    if (state.activeTab === "kinetics") runAndRenderKinetics();
  } catch (err) {
    renderTableauGrid();
    showError(err.message);
  }
}

function activateTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-view").forEach((v) => {
    v.classList.toggle("hidden-view", v.id !== `view-${tabName}`);
  });
  if (tabName === "sweep") runAndRenderSweep();
  if (tabName === "kinetics") runAndRenderKinetics();
}

function exportJson() {
  const payload = {
    tableau: state.tableau,
    equilibrium: state.eqResult,
    sweep: state.sweepResult,
    kinetics: state.kinResult,
    kinetics_equilibrium_overlay: state.kinEqOverlay,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kinetql_${state.tableau.name || "export"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Wire top-level listeners
els.presetSelect.addEventListener("change", (e) => loadPreset(e.target.value, true));
els.btnSolve.addEventListener("click", solveAndRenderAll);
els.btnReset.addEventListener("click", () => loadPreset(state.presetKey, false));
els.btnExport.addEventListener("click", exportJson);

els.phSlider.addEventListener("input", () => {
  const ph = Number(els.phSlider.value);
  els.phValue.textContent = ph.toFixed(2);
  const hIdx = state.tableau.components.findIndex((c) => c.name.trim() === "H+");
  if (hIdx >= 0) {
    state.tableau.components[hIdx].comp_type = CompType.FIXED;
    state.tableau.components[hIdx].c_fixed = Math.pow(10, -ph);
    solveAndRenderAll();
  }
});

els.btnAddSpecies.addEventListener("click", () => {
  const n = state.tableau.components.length;
  state.tableau.species.push({
    name: `Sp${state.tableau.species.length + 1}`,
    stoich: new Array(n).fill(0).map((_, j) => (j === 0 ? 1 : 0)),
    log_k: 0.0,
    rn_pair: 0,
  });
  solveAndRenderAll();
});

els.btnAddComp.addEventListener("click", () => {
  const idx = state.tableau.components.length;
  const name = `X${idx + 1}`;
  state.tableau.components.push({ name, tot_c: 1e-6, comp_type: CompType.TOTC, c_fixed: null });
  for (const sp of state.tableau.species) sp.stoich.push(0);
  state.tableau.species.push({
    name,
    stoich: new Array(idx + 1).fill(0).map((_, j) => (j === idx ? 1 : 0)),
    log_k: 0.0,
    rn_pair: 0,
  });
  syncSweepControlsFromPreset();
  solveAndRenderAll();
});

els.btnAddKinPair.addEventListener("click", () => {
  const n = state.tableau.components.length;
  const existingMax = state.tableau.species.reduce((m, s) => Math.max(m, Math.abs(Number(s.rn_pair ?? 0))), 0);
  const nextId = existingMax + 1;
  const fwd = new Array(n).fill(0);
  const rev = new Array(n).fill(0);
  fwd[0] = 1;
  rev[Math.min(1, n - 1)] = 1;
  state.tableau.species.push(
    { name: `rxn${nextId}_fwd`, stoich: fwd, log_k: -2.0, rn_pair: nextId },
    { name: `rxn${nextId}_rev`, stoich: rev, log_k: -3.0, rn_pair: -nextId }
  );
  solveAndRenderAll();
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => activateTab(btn.dataset.tab));
});

document.querySelectorAll('input[name="barScale"]').forEach((r) => {
  r.addEventListener("change", () => {
    state.barScale = r.value;
    renderSpeciation();
  });
});

els.btnRunSweep.addEventListener("click", runAndRenderSweep);
els.sweepLogY.addEventListener("change", runAndRenderSweep);
els.btnRunKin.addEventListener("click", runAndRenderKinetics);
els.kinLogY.addEventListener("change", runAndRenderKinetics);
els.kinEqOverlay.addEventListener("change", runAndRenderKinetics);
els.btnLoadKinPreset.addEventListener("click", () => loadPreset("metal_ligand_kinetics", true));

bindTableauEvents();
loadPreset("hg_cl_cysteine", false);
