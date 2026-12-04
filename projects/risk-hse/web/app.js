import { DEFAULT_TEMPLATES } from './default_data.js';
import {
  SUBSCRIPTION_LIMITS,
  generateUid,
  validateAccessUsername,
  createEmptyMatrix,
  cloneMatrix,
  validateMatrix,
  canAddCalculator,
  canDeleteMatrix,
  canEditMatrix,
  browseMatrices,
  lookupHeatMap,
  evaluateAssessment,
  closeAssessment,
  matrixToXML,
  xmlToMatrix,
  assessmentToXML,
  matrixToJSON,
  jsonToMatrix,
  encodeShareHash,
  decodeShareHash,
  assessmentsToCSV,
  generateIncidentId,
  validateIncident,
  evaluateAlbertaOHS,
  parseLSD,
  validateLSD,
  formatLSD,
  sectionToGridPos,
  lsdToGridPos,
  lsdToApproxLatLon,
  approxLatLonToLSD,
  parseNTS,
  validateNTS,
  formatNTS,
  parsePLS,
  validatePLS,
  formatPLS,
  dmsToDecimal,
  decimalToDMS,
  parseLatLon,
  validateLatLon,
  formatLatLon
} from './risk_engine.js';

const STORAGE_KEY = 'wrssi_its7_workbench_state_v1';

// ============================================================================
// STATE & PERSISTENCE
// ============================================================================

function buildDefaultState() {
  const tpl = JSON.parse(JSON.stringify(DEFAULT_TEMPLATES));
  return {
    profile: {
      username: 'bwieser',
      realName: 'Bernie Wieser',
      email: 'bwieser@wrssi.example',
      title: 'Principal HSE & Sustainability Lead',
      company: 'Wild Rose Sustainability Services Inc.',
      tier: 'corporate',
      isSuperuser: false,
      allowedUsers: ['hse_lead', 'plant_ops_ab', 'field_auditor']
    },
    matrices: tpl.matrices,
    assessments: tpl.sampleAssessments,
    incidents: tpl.sampleIncidents,
    selectedMatrixUid: tpl.matrices[0].uid,
    selectedAssessmentId: tpl.sampleAssessments[0]?.id || null,
    selectedIncidentId: tpl.sampleIncidents[0]?.id || null
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildDefaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.matrices) || parsed.matrices.length === 0) {
      return buildDefaultState();
    }
    return parsed;
  } catch {
    return buildDefaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not persist state to localStorage:', err);
  }
}

let state = loadState();

// UI transient state
const ui = {
  activeTab: 'matrices',
  matrixEditing: false,
  matrixDraft: null,
  matrixSearch: '',
  matrixBrowseMode: 'name',
  matrixIndustryFilter: '',
  selectedCellInfo: null,

  runnerMatrixUid: 'wrssi-boiler-feed-water-quality',
  runnerName: '',
  runnerNotes: '',
  runnerResponse: 'MITIGATE',
  runnerMitigation: '',
  runnerLikelihood: '2',
  runnerCriteria: {},

  logSearch: '',
  logFilterMatrix: '',
  logFilterStatus: '',
  logFilterExposure: '',

  incidentSearch: '',
  incidentDraft: null,
  rcTypeId: 1,
  rcSubtype: 'Substandard Acts',

  // Coordinate workbench state
  lsdRaw: '100/04-12-052-24W4/00',
  ntsRaw: 'd-094-G/094-A-01',
  plsRaw: 'NW NE Sec 14 T4N R67W 6PM Weld CO',
  latLonRaw: `51° 02' 42.5" N, 114° 04' 18.2" W`,
  xmlModalMode: 'xml'
};

// ============================================================================
// UTILITIES
// ============================================================================

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exposureBadgeStyle(code, matrix = null) {
  let color = '#64748b';
  if (matrix) {
    const exp = (matrix.exposureLevels || []).find((e) => e.code === code);
    if (exp && exp.color) color = exp.color;
  } else {
    if (code === '(L)') color = '#22c55e';
    else if (code === '(M)') color = '#eab308';
    else if (code === '(H)') color = '#f97316';
    else if (code === '(E)') color = '#ef4444';
  }
  const textColor = color === '#eab308' || color === '#facc15' ? '#422006' : '#ffffff';
  return `background:${color};color:${textColor};`;
}

function formatDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

function getMatrix(uid) {
  return state.matrices.find((m) => m.uid === uid) || state.matrices[0];
}

function syncRunnerToMatrix(matrixUid, presetBoiler = false) {
  const m = getMatrix(matrixUid);
  ui.runnerMatrixUid = m.uid;
  ui.runnerLikelihood = m.likelihoodLevels[Math.min(1, m.likelihoodLevels.length - 1)]?.code || m.likelihoodLevels[0].code;
  ui.runnerCriteria = {};
  const midIdx = Math.floor(m.impactLevels.length / 2);
  const defaultCode = m.impactLevels[midIdx]?.code || m.impactLevels[0].code;
  for (const c of m.impactCriteria) {
    ui.runnerCriteria[c.id] = defaultCode;
  }
  if (presetBoiler && m.uid === 'wrssi-boiler-feed-water-quality') {
    ui.runnerName = 'Monthly Boiler Feed-Water Quality Assessment';
    ui.runnerNotes = 'Collected at central water treatment / collection intake via WRSSI QR workflow.';
    ui.runnerMitigation = 'Adjust clarification, softening, and deaeration dosing per external treatment SOP.';
    ui.runnerLikelihood = '2'; // Monthly
    ui.runnerCriteria = {
      feed_water_license: 'C',
      well_tank_level: 'D',
      recycled: 'D',
      turbidity_tds: 'B',
      ph: 'D',
      alkalinity: 'C',
      oxygen_aeration: 'C',
      hardness: 'B'
    };
  }
}

// ============================================================================
// HEADER, KPI RIBBON & TAB SWITCHING
// ============================================================================

function renderChrome() {
  document.getElementById('profileLabel').textContent =
    `${state.profile.username}${state.profile.isSuperuser ? ' (SU)' : ''}`;
  document.getElementById('tierBadge').textContent = state.profile.tier;

  document.getElementById('countMatrices').textContent = state.matrices.length;
  document.getElementById('countAssessments').textContent = state.assessments.length;
  document.getElementById('countIncidents').textContent = state.incidents.length;

  const publicCount = state.matrices.filter((m) => m.visibility === 'public').length;
  const privateCount = state.matrices.length - publicCount;
  const openAsm = state.assessments.filter((a) => a.status !== 'closed').length;
  const highExtAsm = state.assessments.filter((a) => a.overallExposureCode === '(H)' || a.overallExposureCode === '(E)').length;
  const reportableInc = state.incidents.filter((inc) => evaluateAlbertaOHS(inc).reportable).length;
  const openActions = state.incidents.reduce(
    (acc, inc) => acc + (inc.actionItems || []).filter((ai) => !ai.completionDate).length,
    0
  );

  document.getElementById('kpiRibbon').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Risk Matrices</div>
      <div class="kpi-value">${state.matrices.length}</div>
      <div class="kpi-sub">${publicCount} public WRSSI · ${privateCount} private</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Logged Assessments</div>
      <div class="kpi-value">${state.assessments.length}</div>
      <div class="kpi-sub">${openAsm} open · ${highExtAsm} High/Extreme</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">ITS7 HSE Incidents</div>
      <div class="kpi-value">${state.incidents.length}</div>
      <div class="kpi-sub">${reportableInc} Alberta OHS reportable</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Open Action Items</div>
      <div class="kpi-value">${openActions}</div>
      <div class="kpi-sub">Tracked across ITS7 investigations</div>
    </div>
  `;
}

function switchTab(tab) {
  ui.activeTab = tab;
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.view-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `view-${tab}`);
  });
  if (tab === 'matrices') renderMatricesView();
  if (tab === 'assessments') renderAssessmentsView();
  if (tab === 'incidents') renderIncidentsView();
  if (tab === 'locations') renderLocationsView();
}

// ============================================================================
// VIEW 1: RISK MATRIX DESIGNER & HEAT MAP
// ============================================================================

function populateIndustryFilter() {
  const sel = document.getElementById('matrixIndustryFilter');
  const existing = new Set([...DEFAULT_TEMPLATES.industries, ...state.matrices.map((m) => m.industry).filter(Boolean)]);
  sel.innerHTML = `<option value="">All Industries (${state.matrices.length})</option>` +
    [...existing].sort().map((ind) => `<option value="${escHtml(ind)}"${ui.matrixIndustryFilter === ind ? ' selected' : ''}>${escHtml(ind)}</option>`).join('');
}

function renderMatrixLibrary() {
  populateIndustryFilter();
  const groups = browseMatrices(state.matrices, {
    mode: ui.matrixBrowseMode,
    query: ui.matrixSearch,
    industry: ui.matrixIndustryFilter
  });

  const listEl = document.getElementById('matrixLibraryList');
  if (groups.length === 0) {
    listEl.innerHTML = `<div class="muted">No calculators match your filter.</div>`;
    return;
  }

  listEl.innerHTML = groups
    .map(
      (g) => `
    <div class="matrix-list-group">
      <div class="matrix-list-group-title">${escHtml(g.group)} (${g.items.length})</div>
      ${g.items
        .map(
          (m) => `
        <div class="matrix-item ${m.uid === state.selectedMatrixUid ? 'active' : ''}" data-select-matrix="${escHtml(m.uid)}">
          <div class="matrix-item-name">${escHtml(m.name)}</div>
          <div class="matrix-item-meta">
            <span>${escHtml(m.industry || 'General')}</span>
            <span class="badge ${m.visibility === 'public' ? 'badge-public' : 'badge-private'}">${escHtml(m.visibility)}</span>
          </div>
          <div class="muted" style="font-size:11px;margin-top:2px;">
            ${m.impactCriteria.length} criteria · ${m.likelihoodLevels.length}×${m.impactLevels.length} grid
            ${m.sourceId ? ` · cloned` : ''}
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `
    )
    .join('');

  listEl.querySelectorAll('[data-select-matrix]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedMatrixUid = el.dataset.selectMatrix;
      ui.matrixEditing = false;
      ui.matrixDraft = null;
      ui.selectedCellInfo = null;
      saveState();
      renderMatricesView();
    });
  });
}

function buildHeatMapHtml(matrix, { editable = false, highlights = new Map() } = {}) {
  const impLevels = matrix.impactLevels;
  const likLevels = matrix.likelihoodLevels;
  const expByCode = new Map(matrix.exposureLevels.map((e) => [e.code, e]));

  return `
    <div class="heatmap-wrap">
      <table class="heatmap-table">
        <thead>
          <tr>
            <th class="row-hdr">Likelihood &#8595; / Impact &#8594;</th>
            ${impLevels
              .map(
                (imp) => `<th><div>${escHtml(imp.code)}</div><div style="font-weight:500;font-size:10.5px;">${escHtml(imp.label)}</div></th>`
              )
              .join('')}
          </tr>
        </thead>
        <tbody>
          ${likLevels
            .map(
              (lik) => `
            <tr>
              <th class="row-hdr">
                <div><strong>${escHtml(lik.code)}</strong> — ${escHtml(lik.label)}</div>
                <div style="font-weight:400;font-size:10.5px;color:#64748b;">${escHtml(lik.frequency || lik.probability)}</div>
              </th>
              ${impLevels
                .map((imp) => {
                  const expCode = (matrix.heatMap[lik.code] || {})[imp.code] || '';
                  const exp = expByCode.get(expCode);
                  const bg = exp ? exp.color : '#cbd5e1';
                  const fg = bg === '#eab308' || bg === '#facc15' ? '#422006' : '#ffffff';
                  const key = `${lik.code}|${imp.code}`;
                  const markers = highlights.get(key) || [];
                  const hlClass = markers.length > 0 ? ' highlight' : '';
                  const editClass = editable ? ' editing' : '';
                  return `
                    <td class="heatmap-cell${hlClass}${editClass}"
                        style="background:${bg};color:${fg};"
                        data-hm-lik="${escHtml(lik.code)}"
                        data-hm-imp="${escHtml(imp.code)}"
                        title="${editable ? 'Click to cycle exposure tier' : `${lik.label} × ${imp.label} = ${exp ? exp.name : expCode}`}">
                      ${markers.length > 0 ? `<span class="heatmap-marker">${markers.length}×</span>` : ''}
                      ${escHtml(expCode)}
                      <span class="cell-sub">${escHtml(exp ? exp.name : '')}</span>
                    </td>
                  `;
                })
                .join('')}
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderMatrixDetail() {
  const pane = document.getElementById('matrixDetailPane');
  const matrix = ui.matrixEditing && ui.matrixDraft ? ui.matrixDraft : getMatrix(state.selectedMatrixUid);
  if (!matrix) {
    pane.innerHTML = `<div class="card"><div class="card-body">Select or create a risk matrix.</div></div>`;
    return;
  }

  const relatedAsmCount = state.assessments.filter((a) => a.matrixUid === matrix.uid).length;
  const editCheck = canEditMatrix(matrix, {
    isSuperuser: state.profile.isSuperuser,
    existingAssessmentsCount: relatedAsmCount
  });
  const delCheck = canDeleteMatrix(matrix, { isSuperuser: state.profile.isSuperuser });

  const validation = validateMatrix(matrix);

  pane.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${escHtml(matrix.name)}</h2>
          <div class="muted">
            UID: <code>${escHtml(matrix.uid)}</code> ·
            <span class="badge ${matrix.visibility === 'public' ? 'badge-public' : 'badge-private'}">${escHtml(matrix.visibility)}</span>
            · ${escHtml(matrix.industry || 'General')}
            ${matrix.source ? ` · Source: <em>${escHtml(matrix.source)}</em>` : ''}
            ${matrix.sourceId ? ` · Cloned from <code>${escHtml(matrix.sourceId)}</code>` : ''}
          </div>
        </div>
        <div class="btn-group">
          ${
            ui.matrixEditing
              ? `
            <button type="button" class="btn btn-primary btn-sm" id="btnSaveMatrixEdit">Save Changes</button>
            <button type="button" class="btn btn-sm" id="btnCancelMatrixEdit">Cancel</button>
          `
              : `
            <button type="button" class="btn btn-primary btn-sm" id="btnRunThisMatrix">Run Assessment (UC7)</button>
            <button type="button" class="btn btn-sm" id="btnCloneMatrix">Clone (UC3B)</button>
            <button type="button" class="btn btn-sm" id="btnEditMatrix" ${editCheck.allowed ? '' : 'disabled'} title="${escHtml(editCheck.reason || 'Edit this calculator')}">Edit (UC6)</button>
            <button type="button" class="btn btn-sm" id="btnShareMatrix">Share URI (UC9)</button>
            <button type="button" class="btn btn-sm" id="btnXmlJsonMatrix">XML / JSON (UC10)</button>
            <button type="button" class="btn btn-danger btn-sm" id="btnDeleteMatrix" title="${escHtml(delCheck.reason)}">Delete (UC5)</button>
          `
          }
        </div>
      </div>

      <div class="card-body">
        ${!editCheck.allowed && !ui.matrixEditing ? `<div class="callout info">${escHtml(editCheck.reason)}</div>` : ''}
        ${ui.matrixEditing && editCheck.integrityWarning ? `<div class="callout warn">${escHtml(editCheck.reason)}</div>` : ''}
        ${!validation.valid ? `<div class="callout danger"><strong>Validation issues:</strong> ${escHtml(validation.errors.join(' · '))}</div>` : ''}

        ${
          ui.matrixEditing
            ? `
          <div class="form-grid mb-3">
            <div class="form-field">
              <label>Calculator Name</label>
              <input type="text" id="edMatrixName" value="${escHtml(matrix.name)}" />
            </div>
            <div class="form-field">
              <label>Industry</label>
              <input type="text" id="edMatrixIndustry" list="industryOptions" value="${escHtml(matrix.industry || '')}" />
              <datalist id="industryOptions">
                ${DEFAULT_TEMPLATES.industries.map((i) => `<option value="${escHtml(i)}"></option>`).join('')}
              </datalist>
            </div>
            <div class="form-field">
              <label>Visibility (UC3A)</label>
              <select id="edMatrixVisibility">
                <option value="private"${matrix.visibility === 'private' ? ' selected' : ''}>Private (editable copy)</option>
                <option value="public"${matrix.visibility === 'public' ? ' selected' : ''}>Public (released to WRSSI domain)</option>
              </select>
            </div>
            <div class="form-field">
              <label>Regulatory / Reference Source</label>
              <input type="text" id="edMatrixSource" value="${escHtml(matrix.source || '')}" />
            </div>
            <div class="form-field full">
              <label>Description</label>
              <textarea id="edMatrixDesc">${escHtml(matrix.description || '')}</textarea>
            </div>
          </div>
        `
            : `
          <p style="margin-top:0;color:var(--text-muted);">${escHtml(matrix.description || 'No description provided.')}</p>
          ${matrix.scenarioNotes ? `<div class="callout">${escHtml(matrix.scenarioNotes)}</div>` : ''}
          ${matrix.transportVariantNote ? `<div class="callout info"><strong>Transport Variant Reference:</strong> ${escHtml(matrix.transportVariantNote)}</div>` : ''}
        `
        }

        <div class="flex-between mb-2">
          <h3 class="card-title">Impact &#215; Likelihood Heat Map</h3>
          <span class="muted">${ui.matrixEditing ? 'Click any heat map cell to cycle its Exposure code.' : 'Click any cell to inspect its exposure tier and recommended action.'}</span>
        </div>
        ${buildHeatMapHtml(matrix, { editable: ui.matrixEditing })}
        ${
          ui.selectedCellInfo
            ? `<div class="callout mt-2">
                <strong>Cell (${escHtml(ui.selectedCellInfo.lik.code)} &#215; ${escHtml(ui.selectedCellInfo.imp.code)}):</strong>
                ${escHtml(ui.selectedCellInfo.lik.label)} &#215; ${escHtml(ui.selectedCellInfo.imp.label)} &#8594;
                <span class="badge" style="${exposureBadgeStyle(ui.selectedCellInfo.expCode, matrix)}">${escHtml(ui.selectedCellInfo.expCode)} ${escHtml(ui.selectedCellInfo.exp?.name || '')}</span>
                — ${escHtml(ui.selectedCellInfo.exp?.action || '')}
              </div>`
            : ''
        }

        <h3 class="card-title mt-3 mb-2">Exposure Tiers &amp; Actions</h3>
        <div class="exposure-grid">
          ${matrix.exposureLevels
            .map(
              (exp, idx) => `
            <div class="exposure-card" style="border-top-color:${escHtml(exp.color)};">
              <div class="flex-between mb-2">
                <span class="badge" style="${exposureBadgeStyle(exp.code, matrix)}">${escHtml(exp.code)} ${escHtml(exp.name)}</span>
                <span class="muted">Rank ${exp.rank}</span>
              </div>
              ${
                ui.matrixEditing
                  ? `
                <input type="text" data-ed-exp-name="${idx}" value="${escHtml(exp.name)}" class="mb-2" placeholder="Name" />
                <textarea data-ed-exp-action="${idx}" style="min-height:54px;">${escHtml(exp.action || '')}</textarea>
              `
                  : `<div style="font-size:12.5px;color:var(--text-muted);">${escHtml(exp.action || '—')}</div>`
              }
            </div>
          `
            )
            .join('')}
        </div>

        <div class="flex-between mt-3 mb-2">
          <h3 class="card-title">Impact Criteria Table (${matrix.impactCriteria.length} Criteria &#215; ${matrix.impactLevels.length} Levels)</h3>
          ${
            ui.matrixEditing
              ? `<button type="button" class="btn btn-sm" id="btnAddCriterion">+ Add Criterion Column</button>`
              : ''
          }
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Impact Level</th>
                ${matrix.impactCriteria
                  .map(
                    (c, ci) => `
                  <th>
                    ${
                      ui.matrixEditing
                        ? `<div style="display:flex;gap:4px;align-items:center;">
                             <input type="text" data-ed-crit-name="${ci}" value="${escHtml(c.name)}" style="min-width:110px;" />
                             ${matrix.impactCriteria.length > 1 ? `<button type="button" class="btn btn-danger btn-sm" data-del-crit="${ci}" title="Remove criterion">&#215;</button>` : ''}
                           </div>`
                        : `${escHtml(c.name)}${c.category ? `<div style="font-weight:400;font-size:10px;text-transform:none;">${escHtml(c.category)}</div>` : ''}`
                    }
                  </th>
                `
                  )
                  .join('')}
              </tr>
            </thead>
            <tbody>
              ${matrix.impactLevels
                .map(
                  (lvl, li) => `
                <tr>
                  <td><strong>${escHtml(lvl.code)}</strong></td>
                  <td>
                    ${
                      ui.matrixEditing
                        ? `<input type="text" data-ed-imp-label="${li}" value="${escHtml(lvl.label)}" style="min-width:120px;" />`
                        : escHtml(lvl.label)
                    }
                  </td>
                  ${matrix.impactCriteria
                    .map(
                      (c) => `
                    <td>
                      ${
                        ui.matrixEditing
                          ? `<input type="text" data-ed-imp-desc="${li}|${escHtml(c.id)}" value="${escHtml((lvl.descriptions || {})[c.id] || '')}" style="min-width:140px;" />`
                          : escHtml((lvl.descriptions || {})[c.id] || '—')
                      }
                    </td>
                  `
                    )
                    .join('')}
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <h3 class="card-title mt-3 mb-2">Likelihood Scale Table</h3>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:70px;">Code</th>
                <th style="width:170px;">Label</th>
                <th>Probability</th>
                <th>Frequency</th>
              </tr>
            </thead>
            <tbody>
              ${matrix.likelihoodLevels
                .map(
                  (lik, li) => `
                <tr>
                  <td><strong>${escHtml(lik.code)}</strong></td>
                  <td>${ui.matrixEditing ? `<input type="text" data-ed-lik-label="${li}" value="${escHtml(lik.label)}" />` : escHtml(lik.label)}</td>
                  <td>${ui.matrixEditing ? `<input type="text" data-ed-lik-prob="${li}" value="${escHtml(lik.probability || '')}" />` : escHtml(lik.probability || '—')}</td>
                  <td>${ui.matrixEditing ? `<input type="text" data-ed-lik-freq="${li}" value="${escHtml(lik.frequency || '')}" />` : escHtml(lik.frequency || '—')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Wire heat map cell interactions
  pane.querySelectorAll('.heatmap-cell').forEach((cell) => {
    cell.addEventListener('click', () => {
      const lCode = cell.dataset.hmLik;
      const iCode = cell.dataset.hmImp;
      if (ui.matrixEditing && ui.matrixDraft) {
        const codes = ui.matrixDraft.exposureLevels.map((e) => e.code);
        const cur = (ui.matrixDraft.heatMap[lCode] || {})[iCode];
        const next = codes[(codes.indexOf(cur) + 1) % codes.length];
        if (!ui.matrixDraft.heatMap[lCode]) ui.matrixDraft.heatMap[lCode] = {};
        ui.matrixDraft.heatMap[lCode][iCode] = next;
        renderMatrixDetail();
      } else {
        const lik = matrix.likelihoodLevels.find((l) => l.code === lCode);
        const imp = matrix.impactLevels.find((i) => i.code === iCode);
        const hm = lookupHeatMap(matrix, lCode, iCode);
        ui.selectedCellInfo = { lik, imp, expCode: hm?.exposureCode, exp: hm?.exposure };
        renderMatrixDetail();
      }
    });
  });

  if (!ui.matrixEditing) {
    document.getElementById('btnRunThisMatrix')?.addEventListener('click', () => {
      syncRunnerToMatrix(matrix.uid, matrix.uid === 'wrssi-boiler-feed-water-quality');
      switchTab('assessments');
    });

    document.getElementById('btnCloneMatrix')?.addEventListener('click', () => {
      const privateCount = state.matrices.filter((m) => m.visibility === 'private').length;
      const cap = canAddCalculator(privateCount, state.profile.tier);
      if (!cap.allowed) {
        showToast(cap.reason);
        return;
      }
      const copy = cloneMatrix(matrix, { author: state.profile.username });
      state.matrices.push(copy);
      state.selectedMatrixUid = copy.uid;
      saveState();
      renderChrome();
      renderMatricesView();
      showToast(`Cloned "${matrix.name}" as private copy (sourceId tracked).`);
    });

    document.getElementById('btnEditMatrix')?.addEventListener('click', () => {
      ui.matrixDraft = JSON.parse(JSON.stringify(matrix));
      ui.matrixEditing = true;
      renderMatrixDetail();
    });

    document.getElementById('btnShareMatrix')?.addEventListener('click', () => openShareModal(matrix));
    document.getElementById('btnXmlJsonMatrix')?.addEventListener('click', () => openXmlJsonModal(matrix));

    document.getElementById('btnDeleteMatrix')?.addEventListener('click', () => {
      if (state.matrices.length <= 1) {
        showToast('At least one matrix must remain in the library.');
        return;
      }
      const check = canDeleteMatrix(matrix, { isSuperuser: state.profile.isSuperuser });
      if (!confirm(`${check.reason}\n\nProceed with "${matrix.name}"?`)) return;
      state.matrices = state.matrices.filter((m) => m.uid !== matrix.uid);
      state.selectedMatrixUid = state.matrices[0].uid;
      saveState();
      renderChrome();
      renderMatricesView();
      showToast(check.action === 'remove_from_list' ? 'Removed public calculator from your personal list (UC5).' : 'Calculator deleted.');
    });
  } else {
    // Live-bind draft edits
    const syncDraftInputs = () => {
      const d = ui.matrixDraft;
      d.name = document.getElementById('edMatrixName').value;
      d.industry = document.getElementById('edMatrixIndustry').value;
      d.visibility = document.getElementById('edMatrixVisibility').value;
      d.source = document.getElementById('edMatrixSource').value;
      d.description = document.getElementById('edMatrixDesc').value;

      pane.querySelectorAll('[data-ed-exp-name]').forEach((el) => {
        d.exposureLevels[Number(el.dataset.edExpName)].name = el.value;
      });
      pane.querySelectorAll('[data-ed-exp-action]').forEach((el) => {
        d.exposureLevels[Number(el.dataset.edExpAction)].action = el.value;
      });
      pane.querySelectorAll('[data-ed-crit-name]').forEach((el) => {
        d.impactCriteria[Number(el.dataset.edCritName)].name = el.value;
      });
      pane.querySelectorAll('[data-ed-imp-label]').forEach((el) => {
        d.impactLevels[Number(el.dataset.edImpLabel)].label = el.value;
      });
      pane.querySelectorAll('[data-ed-imp-desc]').forEach((el) => {
        const [li, cid] = el.dataset.edImpDesc.split('|');
        const lvl = d.impactLevels[Number(li)];
        if (!lvl.descriptions) lvl.descriptions = {};
        lvl.descriptions[cid] = el.value;
      });
      pane.querySelectorAll('[data-ed-lik-label]').forEach((el) => {
        d.likelihoodLevels[Number(el.dataset.edLikLabel)].label = el.value;
      });
      pane.querySelectorAll('[data-ed-lik-prob]').forEach((el) => {
        d.likelihoodLevels[Number(el.dataset.edLikProb)].probability = el.value;
      });
      pane.querySelectorAll('[data-ed-lik-freq]').forEach((el) => {
        d.likelihoodLevels[Number(el.dataset.edLikFreq)].frequency = el.value;
      });
    };

    document.getElementById('btnAddCriterion')?.addEventListener('click', () => {
      syncDraftInputs();
      const id = `crit_${Date.now().toString(36)}`;
      ui.matrixDraft.impactCriteria.push({ id, name: 'New Criterion', category: 'Custom' });
      for (const lvl of ui.matrixDraft.impactLevels) {
        if (!lvl.descriptions) lvl.descriptions = {};
        lvl.descriptions[id] = '';
      }
      renderMatrixDetail();
    });

    pane.querySelectorAll('[data-del-crit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncDraftInputs();
        const idx = Number(btn.dataset.delCrit);
        const [removed] = ui.matrixDraft.impactCriteria.splice(idx, 1);
        for (const lvl of ui.matrixDraft.impactLevels) {
          if (lvl.descriptions && removed) delete lvl.descriptions[removed.id];
        }
        renderMatrixDetail();
      });
    });

    document.getElementById('btnCancelMatrixEdit')?.addEventListener('click', () => {
      ui.matrixEditing = false;
      ui.matrixDraft = null;
      renderMatrixDetail();
    });

    document.getElementById('btnSaveMatrixEdit')?.addEventListener('click', () => {
      syncDraftInputs();
      const check = validateMatrix(ui.matrixDraft);
      if (!check.valid) {
        showToast(`Cannot save: ${check.errors[0]}`);
        renderMatrixDetail();
        return;
      }
      if (ui.matrixDraft.visibility === 'public' && matrix.visibility !== 'public') {
        if (!confirm('UC3A Confirmation: Publishing a calculator makes it public domain under WRSSI Terms of Use. Continue?')) {
          return;
        }
      }
      ui.matrixDraft.updatedAt = new Date().toISOString();
      const idx = state.matrices.findIndex((m) => m.uid === ui.matrixDraft.uid);
      if (idx >= 0) state.matrices[idx] = ui.matrixDraft;
      ui.matrixEditing = false;
      ui.matrixDraft = null;
      saveState();
      renderChrome();
      renderMatricesView();
      showToast('Risk matrix saved.');
    });
  }
}

function renderMatricesView() {
  renderMatrixLibrary();
  renderMatrixDetail();
}

// ============================================================================
// VIEW 2: ASSESSMENT RUNNER & LOG (UC7 / UC8)
// ============================================================================

function renderAssessmentsView() {
  const m = getMatrix(ui.runnerMatrixUid);
  // Ensure every criterion in active matrix has a selection
  const defaultImp = m.impactLevels[Math.floor(m.impactLevels.length / 2)]?.code || m.impactLevels[0].code;
  for (const c of m.impactCriteria) {
    if (!ui.runnerCriteria[c.id] || !m.impactLevels.some((l) => l.code === ui.runnerCriteria[c.id])) {
      ui.runnerCriteria[c.id] = defaultImp;
    }
  }
  if (!m.likelihoodLevels.some((l) => l.code === ui.runnerLikelihood)) {
    ui.runnerLikelihood = m.likelihoodLevels[0].code;
  }

  // Preset Bar
  const presetBar = document.getElementById('assessmentPresetBar');
  presetBar.innerHTML = `
    <button type="button" class="btn btn-primary btn-sm" id="btnPresetBoiler">Load Boiler Feed-Water Check</button>
    <select id="runnerMatrixSelect" style="width:auto;min-width:240px;">
      ${state.matrices.map((x) => `<option value="${escHtml(x.uid)}"${x.uid === m.uid ? ' selected' : ''}>${escHtml(x.name)}</option>`).join('')}
    </select>
  `;
  document.getElementById('btnPresetBoiler').addEventListener('click', () => {
    syncRunnerToMatrix('wrssi-boiler-feed-water-quality', true);
    renderAssessmentsView();
    showToast('Loaded WRSSI Boiler Feed-Water Quality 8-parameter scenario.');
  });
  document.getElementById('runnerMatrixSelect').addEventListener('change', (e) => {
    syncRunnerToMatrix(e.target.value, false);
    renderAssessmentsView();
  });

  const evalRes = evaluateAssessment(m, {
    likelihoodCode: ui.runnerLikelihood,
    criteriaSelections: ui.runnerCriteria
  });

  // Build HeatMap highlight markers
  const hmHighlights = new Map();
  for (const item of evalRes.perCriterion) {
    const key = `${ui.runnerLikelihood}|${item.impactCode}`;
    if (!hmHighlights.has(key)) hmHighlights.set(key, []);
    hmHighlights.get(key).push(item.criterionName);
  }

  const body = document.getElementById('assessmentRunnerBody');
  body.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <div>
        <div class="form-grid mb-3">
          <div class="form-field">
            <label for="runAsmName">Assessment Name (UC7)</label>
            <input type="text" id="runAsmName" value="${escHtml(ui.runnerName)}" placeholder="e.g. Monthly Boiler Feed-Water Check" />
          </div>
          <div class="form-field">
            <label for="runAsmResponse">PMBOK Risk Response</label>
            <select id="runAsmResponse">
              ${DEFAULT_TEMPLATES.pmbokResponses
                .map((r) => `<option value="${r.code}"${ui.runnerResponse === r.code ? ' selected' : ''}>${escHtml(r.label)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field full">
            <label for="runAsmNotes">Assessment Notes &amp; Field Observations</label>
            <textarea id="runAsmNotes" placeholder="Measurements, seasonal factors, equipment context...">${escHtml(ui.runnerNotes)}</textarea>
          </div>
          <div class="form-field full">
            <label for="runAsmMitigation">Mitigation / External Treatment Controls</label>
            <input type="text" id="runAsmMitigation" value="${escHtml(ui.runnerMitigation)}" placeholder="Controls, treatment adjustments, or owner actions..." />
          </div>
        </div>

        <h3 class="card-title mb-2">1. Select Likelihood / Frequency</h3>
        <div class="level-pills mb-3">
          ${m.likelihoodLevels
            .map(
              (lik) => `
            <button type="button" class="level-pill ${lik.code === ui.runnerLikelihood ? 'selected' : ''}" data-pick-lik="${escHtml(lik.code)}">
              <div class="level-pill-code">${escHtml(lik.code)} — ${escHtml(lik.label)}</div>
              <div class="level-pill-desc">${escHtml(lik.frequency || lik.probability)}</div>
            </button>
          `
            )
            .join('')}
        </div>

        <h3 class="card-title mb-2">2. Score Impact Criteria (${m.impactCriteria.length} Parameters)</h3>
        ${m.impactCriteria
          .map((c) => {
            const picked = evalRes.perCriterion.find((p) => p.criterionId === c.id);
            return `
            <div class="criterion-picker-row">
              <div class="criterion-picker-head">
                <div>
                  <strong>${escHtml(c.name)}</strong>
                  ${c.category ? `<span class="muted"> · ${escHtml(c.category)}</span>` : ''}
                </div>
                ${
                  picked
                    ? `<span class="badge" style="${exposureBadgeStyle(picked.exposureCode, m)}">${escHtml(picked.exposureCode)} ${escHtml(picked.exposureName)}</span>`
                    : ''
                }
              </div>
              <div class="level-pills">
                ${m.impactLevels
                  .map(
                    (lvl) => `
                  <button type="button"
                          class="level-pill ${ui.runnerCriteria[c.id] === lvl.code ? 'selected' : ''}"
                          data-pick-crit="${escHtml(c.id)}"
                          data-pick-imp="${escHtml(lvl.code)}">
                    <div class="level-pill-code">${escHtml(lvl.code)} · ${escHtml(lvl.label)}</div>
                    <div class="level-pill-desc">${escHtml((lvl.descriptions || {})[c.id] || '—')}</div>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>
          `;
          })
          .join('')}
      </div>

      <div>
        <div class="card" style="border-top:5px solid ${escHtml(evalRes.overallExposure?.color || '#0d9488')};">
          <div class="card-body">
            <div class="flex-between mb-2">
              <div>
                <div class="kpi-label">Computed Maximum Risk Exposure</div>
                <div style="font-size:24px;font-weight:800;margin-top:2px;">
                  <span class="badge" style="font-size:15px;padding:5px 12px;${exposureBadgeStyle(evalRes.overallExposureCode, m)}">
                    ${escHtml(evalRes.overallExposureCode)} ${escHtml(evalRes.overallExposure?.name || '')}
                  </span>
                </div>
              </div>
              <div style="text-align:right;">
                <div class="kpi-label">Composite Score</div>
                <div style="font-size:20px;font-weight:800;">${evalRes.numericScore} <span class="muted">/ ${evalRes.maxPossibleScore}</span></div>
              </div>
            </div>
            <div class="callout mt-2">
              <strong>Required Action:</strong> ${escHtml(evalRes.overallExposure?.action || 'Review exposure table.')}
            </div>
            <div class="muted mb-2">
              <strong>Driving Criterion(s):</strong> ${escHtml(evalRes.drivingCriteria.join(', '))}<br />
              <strong>Likelihood:</strong> ${escHtml(evalRes.likelihoodLevel.code)} (${escHtml(evalRes.likelihoodLevel.label)}) ·
              <strong>Max Impact:</strong> ${escHtml(evalRes.overallImpactCode)} (${escHtml(evalRes.overallImpactLabel)})
            </div>
            ${
              evalRes.recommendedTreatments.length > 0
                ? `<div class="callout warn mt-2">
                     <strong>Recommended Boiler External Treatments:</strong><br/>
                     ${evalRes.recommendedTreatments.map((t) => `<span class="badge badge-open" style="margin:2px;">${escHtml(t)}</span>`).join(' ')}
                   </div>`
                : ''
            }
            <div class="mt-3">
              <h4 class="card-title mb-2" style="font-size:13px;">Live Heat Map Position</h4>
              ${buildHeatMapHtml(m, { editable: false, highlights: hmHighlights })}
            </div>
            <div class="mt-3 flex-between">
              <span class="muted">Assessor: <strong>${escHtml(state.profile.username)}</strong></span>
              <button type="button" class="btn btn-primary" id="btnRecordAssessment">Record Assessment to Audit Log</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Bind runner events
  const bindInput = (id, key) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      ui[key] = e.target.value;
    });
  };
  bindInput('runAsmName', 'runnerName');
  bindInput('runAsmNotes', 'runnerNotes');
  bindInput('runAsmMitigation', 'runnerMitigation');
  document.getElementById('runAsmResponse')?.addEventListener('change', (e) => {
    ui.runnerResponse = e.target.value;
  });

  body.querySelectorAll('[data-pick-lik]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.runnerLikelihood = btn.dataset.pickLik;
      renderAssessmentsView();
    });
  });

  body.querySelectorAll('[data-pick-crit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.runnerCriteria[btn.dataset.pickCrit] = btn.dataset.pickImp;
      renderAssessmentsView();
    });
  });

  document.getElementById('btnRecordAssessment')?.addEventListener('click', () => {
    const name = (ui.runnerName || '').trim() || `${m.name} — ${new Date().toISOString().slice(0, 10)}`;
    const record = {
      id: `ASM-${new Date().getFullYear()}-${String(state.assessments.length + 1).padStart(3, '0')}`,
      matrixUid: m.uid,
      matrixName: m.name,
      name,
      assessor: state.profile.username,
      notes: ui.runnerNotes.trim(),
      responseStrategy: ui.runnerResponse,
      mitigation: ui.runnerMitigation.trim(),
      likelihoodCode: ui.runnerLikelihood,
      criteriaSelections: { ...ui.runnerCriteria },
      overallImpactCode: evalRes.overallImpactCode,
      overallExposureCode: evalRes.overallExposureCode,
      status: 'open',
      createdAt: new Date().toISOString(),
      closedAt: null
    };
    state.assessments.unshift(record);
    state.selectedAssessmentId = record.id;
    ui.runnerName = '';
    ui.runnerNotes = '';
    ui.runnerMitigation = '';
    saveState();
    renderChrome();
    renderAssessmentsView();
    showToast(`Assessment ${record.id} logged with exposure ${record.overallExposureCode}.`);
  });

  renderAssessmentLog();
}

function renderAssessmentLog() {
  const matFilter = document.getElementById('logFilterMatrix');
  matFilter.innerHTML =
    `<option value="">All Calculators</option>` +
    state.matrices.map((m) => `<option value="${escHtml(m.uid)}"${ui.logFilterMatrix === m.uid ? ' selected' : ''}>${escHtml(m.name)}</option>`).join('');

  const q = ui.logSearch.trim().toLowerCase();
  const filtered = state.assessments.filter((a) => {
    if (ui.logFilterMatrix && a.matrixUid !== ui.logFilterMatrix) return false;
    if (ui.logFilterStatus && a.status !== ui.logFilterStatus) return false;
    if (ui.logFilterExposure && a.overallExposureCode !== ui.logFilterExposure) return false;
    if (!q) return true;
    return (
      a.id.toLowerCase().includes(q) ||
      (a.name || '').toLowerCase().includes(q) ||
      (a.assessor || '').toLowerCase().includes(q) ||
      (a.notes || '').toLowerCase().includes(q)
    );
  });

  const tableEl = document.getElementById('assessmentLogTable');
  if (filtered.length === 0) {
    tableEl.innerHTML = `<div class="muted">No assessments match your filter criteria.</div>`;
    document.getElementById('assessmentLogDetail').innerHTML = '';
    return;
  }

  tableEl.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>ID</th>
          <th>Date Entered</th>
          <th>Date Closed</th>
          <th>Assessor</th>
          <th>Calculator</th>
          <th>Assessment Name</th>
          <th>Exposure</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${filtered
          .map(
            (a) => `
          <tr class="clickable ${a.id === state.selectedAssessmentId ? 'selected-row' : ''}" data-select-asm="${escHtml(a.id)}">
            <td><code>${escHtml(a.id)}</code></td>
            <td>${escHtml(formatDateShort(a.createdAt))}</td>
            <td>${escHtml(formatDateShort(a.closedAt))}</td>
            <td>${escHtml(a.assessor)}</td>
            <td>${escHtml(a.matrixName || a.matrixUid)}</td>
            <td><strong>${escHtml(a.name)}</strong></td>
            <td><span class="badge" style="${exposureBadgeStyle(a.overallExposureCode)}">${escHtml(a.overallExposureCode)}</span></td>
            <td><span class="badge ${a.status === 'closed' ? 'badge-closed' : 'badge-open'}">${escHtml(a.status)}</span></td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;

  tableEl.querySelectorAll('[data-select-asm]').forEach((row) => {
    row.addEventListener('click', () => {
      state.selectedAssessmentId = row.dataset.selectAsm;
      renderAssessmentLog();
    });
  });

  const sel = filtered.find((a) => a.id === state.selectedAssessmentId) || filtered[0];
  const detailEl = document.getElementById('assessmentLogDetail');
  if (!sel) {
    detailEl.innerHTML = '';
    return;
  }

  const mat = state.matrices.find((m) => m.uid === sel.matrixUid);
  detailEl.innerHTML = `
    <div class="card" style="margin-bottom:0;background:var(--surface-alt);">
      <div class="card-header">
        <div>
          <strong>${escHtml(sel.id)} — ${escHtml(sel.name)}</strong>
          <span class="badge ${sel.status === 'closed' ? 'badge-closed' : 'badge-open'}" style="margin-left:8px;">${escHtml(sel.status)}</span>
        </div>
        <div class="btn-group">
          ${sel.status !== 'closed' ? `<button type="button" class="btn btn-primary btn-sm" id="btnCloseAsm">Close Assessment (UC8)</button>` : ''}
          <button type="button" class="btn btn-sm" id="btnExportAsmXml">Download XML</button>
          <button type="button" class="btn btn-danger btn-sm" id="btnDeleteAsm">Delete</button>
        </div>
      </div>
      <div class="card-body">
        <div class="grid-2">
          <div>
            <div><strong>Calculator:</strong> ${escHtml(sel.matrixName || sel.matrixUid)}</div>
            <div><strong>Assessor:</strong> ${escHtml(sel.assessor)} · <strong>Response:</strong> ${escHtml(sel.responseStrategy || 'MITIGATE')}</div>
            <div class="mt-2"><strong>Notes:</strong> ${escHtml(sel.notes || '—')}</div>
            <div class="mt-2"><strong>Mitigation / Controls:</strong> ${escHtml(sel.mitigation || '—')}</div>
          </div>
          <div>
            <strong>Selected Criteria (Likelihood: ${escHtml(sel.likelihoodCode)}):</strong>
            <div class="mt-2" style="display:flex;flex-wrap:wrap;gap:6px;">
              ${Object.entries(sel.criteriaSelections || {})
                .map(([cid, code]) => {
                  const critName = mat?.impactCriteria.find((c) => c.id === cid)?.name || cid;
                  return `<span class="badge badge-closed">${escHtml(critName)}: <strong>${escHtml(code)}</strong></span>`;
                })
                .join('')}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btnCloseAsm')?.addEventListener('click', () => {
    const idx = state.assessments.findIndex((a) => a.id === sel.id);
    if (idx >= 0) {
      state.assessments[idx] = closeAssessment(state.assessments[idx]);
      saveState();
      renderChrome();
      renderAssessmentLog();
      showToast(`Assessment ${sel.id} marked closed.`);
    }
  });

  document.getElementById('btnExportAsmXml')?.addEventListener('click', () => {
    downloadFile(`${sel.id}.xml`, assessmentToXML(sel), 'application/xml;charset=utf-8');
  });

  document.getElementById('btnDeleteAsm')?.addEventListener('click', () => {
    if (!confirm(`Delete assessment ${sel.id}?`)) return;
    state.assessments = state.assessments.filter((a) => a.id !== sel.id);
    state.selectedAssessmentId = state.assessments[0]?.id || null;
    saveState();
    renderChrome();
    renderAssessmentLog();
    showToast(`Assessment ${sel.id} deleted.`);
  });
}

// ============================================================================
// VIEW 3: ITS7 HSE INCIDENT & ROOT-CAUSE LOGGER
// ============================================================================

function ensureIncidentDraft() {
  if (ui.incidentDraft) return ui.incidentDraft;
  const existing = state.incidents.find((i) => i.id === state.selectedIncidentId);
  if (existing) {
    ui.incidentDraft = JSON.parse(JSON.stringify(existing));
  } else {
    ui.incidentDraft = createBlankIncident();
  }
  return ui.incidentDraft;
}

function createBlankIncident() {
  const year = new Date().getFullYear();
  const nextSeq = state.incidents.length + 1;
  return {
    id: generateIncidentId(year, nextSeq),
    occurredAt: new Date().toISOString().slice(0, 16),
    title: '',
    description: '',
    locationType: 'LSD',
    locationRaw: '100/04-12-052-24W4/00',
    locationFormatted: '100/04-12-052-24W4/00',
    reportingPerson: { type: 'Employee', name: state.profile.realName || state.profile.username, company: state.profile.company || 'WRSSI' },
    affectedPerson: { type: 'Employee', name: '', company: state.profile.company || 'WRSSI' },
    supervisor: '',
    coordinator: state.profile.realName || state.profile.username,
    classifications: [],
    subtypes: [],
    details: {
      spilledVolumeM3: 0,
      recoveredVolumeM3: 0,
      uncontained: false,
      sourGas: false,
      daysLost: 0,
      hospitalized: false,
      lineContact: false,
      policeReportRequired: false
    },
    rootCauses: [],
    actionItems: [],
    status: 'open',
    createdAt: new Date().toISOString(),
    closedAt: null
  };
}

function validateIncidentLocation(type, raw) {
  if (!raw || !raw.trim()) return { valid: true, formatted: '' };
  if (type === 'LSD') return validateLSD(raw);
  if (type === 'NTS') return validateNTS(raw);
  if (type === 'PLS') return validatePLS(raw);
  if (type === 'LAT_LON') {
    const r = validateLatLon(raw);
    return { valid: r.valid, errors: r.errors, formatted: r.formattedDMS };
  }
  return { valid: true, formatted: raw.trim() };
}

function renderIncidentsView() {
  const q = ui.incidentSearch.trim().toLowerCase();
  const list = state.incidents.filter((inc) => {
    if (!q) return true;
    return (
      inc.id.toLowerCase().includes(q) ||
      (inc.title || '').toLowerCase().includes(q) ||
      (inc.locationFormatted || inc.locationRaw || '').toLowerCase().includes(q)
    );
  });

  const listPane = document.getElementById('incidentListPane');
  listPane.innerHTML =
    list.length === 0
      ? `<div class="muted">No incidents logged.</div>`
      : list
          .map((inc) => {
            const ohs = evaluateAlbertaOHS(inc);
            return `
          <div class="matrix-item ${inc.id === state.selectedIncidentId ? 'active' : ''}" data-select-inc="${escHtml(inc.id)}">
            <div class="flex-between">
              <code style="font-size:11.5px;font-weight:700;">#${escHtml(inc.id)}</code>
              <span class="badge ${ohs.reportable ? 'badge-reportable' : 'badge-recordable'}">
                ${ohs.reportable ? 'AB Reportable' : 'Recordable'}
              </span>
            </div>
            <div class="matrix-item-name mt-2">${escHtml(inc.title || 'Untitled Incident')}</div>
            <div class="matrix-item-meta">
              <span>${escHtml(inc.locationFormatted || inc.locationRaw || 'No location')}</span>
              <span class="badge ${inc.status === 'closed' ? 'badge-closed' : 'badge-open'}">${escHtml(inc.status)}</span>
            </div>
          </div>
        `;
          })
          .join('');

  listPane.querySelectorAll('[data-select-inc]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedIncidentId = el.dataset.selectInc;
      ui.incidentDraft = null;
      renderIncidentsView();
    });
  });

  renderIncidentEditor();
}

function renderIncidentEditor() {
  const inc = ensureIncidentDraft();
  const ohs = evaluateAlbertaOHS(inc);
  const locCheck = validateIncidentLocation(inc.locationType, inc.locationRaw);
  const agencyMap = new Map(DEFAULT_TEMPLATES.albertaOHS.agencies.map((a) => [a.id, a]));
  const taxEntry = DEFAULT_TEMPLATES.rootCauseTaxonomy.find((t) => t.typeId === Number(ui.rcTypeId)) || DEFAULT_TEMPLATES.rootCauseTaxonomy[0];
  const subtypeObj = taxEntry.hasSubtype
    ? taxEntry.subtypes.find((s) => s.label === ui.rcSubtype) || taxEntry.subtypes[0]
    : null;
  const causeOptions = taxEntry.hasSubtype ? subtypeObj.causes : taxEntry.causes;

  const pane = document.getElementById('incidentEditorPane');
  pane.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">ITS7 Incident #${escHtml(inc.id)}</h2>
          <span class="muted">EnCana ITS7 Incident, Alberta OHS Reportability, Root-Cause Matrix &amp; Action Items</span>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-primary btn-sm" id="btnSaveIncident">Save Incident</button>
          ${inc.status !== 'closed' ? `<button type="button" class="btn btn-sm" id="btnCloseIncident">Close Incident</button>` : ''}
          <button type="button" class="btn btn-sm" id="btnExportIncidentJson">Export JSON</button>
        </div>
      </div>
      <div class="card-body">
        <!-- ALBERTA OHS LIVE ADVISOR -->
        <div class="callout ${ohs.reportable ? 'danger' : 'warn'}">
          <div class="flex-between">
            <strong>Alberta OHS Advisory: ${escHtml(ohs.classification)}</strong>
            <div>
              ${ohs.agencies
                .map((aid) => `<span class="badge badge-reportable" style="margin-left:4px;">${escHtml(agencyMap.get(aid)?.name || aid)}</span>`)
                .join('')}
            </div>
          </div>
          <div class="mt-2">${escHtml(ohs.guidance)}</div>
          ${
            ohs.triggers.length > 0
              ? `<ul style="margin:6px 0 0 18px;padding:0;font-size:12.5px;">${ohs.triggers.map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul>`
              : ''
          }
        </div>

        <!-- GENERAL SECTION -->
        <h3 class="card-title mb-2">1. General Information (Where / When / What / Who)</h3>
        <div class="form-grid mb-3">
          <div class="form-field" style="grid-column:span 2;">
            <label>Incident Title</label>
            <input type="text" id="incTitle" value="${escHtml(inc.title)}" placeholder="Concise operational summary..." />
          </div>
          <div class="form-field">
            <label>Occurred Date &amp; Time</label>
            <input type="datetime-local" id="incOccurredAt" value="${escHtml(inc.occurredAt || '')}" />
          </div>
          <div class="form-field">
            <label>Location Format</label>
            <select id="incLocType">
              <option value="LSD"${inc.locationType === 'LSD' ? ' selected' : ''}>LSD (Western Canada DLS/UWI)</option>
              <option value="NTS"${inc.locationType === 'NTS' ? ' selected' : ''}>NTS (Canadian Topographic)</option>
              <option value="PLS"${inc.locationType === 'PLS' ? ' selected' : ''}>PLS (US Township/Range)</option>
              <option value="LAT_LON"${inc.locationType === 'LAT_LON' ? ' selected' : ''}>LAT_LON (DMS / Decimal)</option>
              <option value="OTHER"${inc.locationType === 'OTHER' ? ' selected' : ''}>OTHER (Free-text site)</option>
            </select>
          </div>
          <div class="form-field" style="grid-column:span 2;">
            <label>
              Location Coordinate
              ${
                inc.locationRaw
                  ? `<span class="badge ${locCheck.valid ? 'badge-valid' : 'badge-invalid'}" style="margin-left:6px;">${locCheck.valid ? 'Valid ' + inc.locationType : 'Invalid'}</span>`
                  : ''
              }
            </label>
            <div style="display:flex;gap:6px;">
              <input type="text" id="incLocRaw" value="${escHtml(inc.locationRaw || '')}" placeholder="e.g. 100/04-12-052-24W4/00" />
              <button type="button" class="btn btn-sm" id="btnOpenInCoordTool" style="white-space:nowrap;">Verify in Tool</button>
            </div>
            ${!locCheck.valid ? `<span style="color:#b91c1c;font-size:11.5px;">${escHtml((locCheck.errors || []).join(' '))}</span>` : ''}
          </div>
          <div class="form-field full">
            <label>Incident Description</label>
            <textarea id="incDesc" placeholder="Sequence of events, immediate containment, equipment involved...">${escHtml(inc.description || '')}</textarea>
          </div>
          <div class="form-field">
            <label>Person Reporting (${escHtml(inc.reportingPerson?.type || 'Employee')})</label>
            <input type="text" id="incRepName" value="${escHtml(inc.reportingPerson?.name || '')}" />
          </div>
          <div class="form-field">
            <label>Reporting Company</label>
            <input type="text" id="incRepCo" value="${escHtml(inc.reportingPerson?.company || '')}" />
          </div>
          <div class="form-field">
            <label>Supervisor</label>
            <input type="text" id="incSupervisor" value="${escHtml(inc.supervisor || '')}" />
          </div>
          <div class="form-field">
            <label>HSE Coordinator</label>
            <input type="text" id="incCoordinator" value="${escHtml(inc.coordinator || '')}" />
          </div>
        </div>

        <!-- 15 ITS7 CLASSIFICATIONS -->
        <h3 class="card-title mb-2">2. ITS7 Incident Classifications (15 Categories — classifications.xml)</h3>
        <div class="its7-grid mb-3">
          ${DEFAULT_TEMPLATES.its7Classifications
            .map((cls) => {
              const checked = inc.classifications.map(String).includes(String(cls.id));
              return `
              <div class="its7-class-card ${checked ? 'checked' : ''}">
                <label class="its7-class-label">
                  <input type="checkbox" data-its7-class="${escHtml(cls.id)}" ${checked ? 'checked' : ''} style="width:auto;" />
                  <span>#${escHtml(cls.id)} ${escHtml(cls.label)}</span>
                </label>
                ${
                  cls.subtypes.length > 0 && checked
                    ? `<div class="its7-subtypes">
                        ${cls.subtypes
                          .map((st) => {
                            const stOn = inc.subtypes.map(String).includes(String(st.id));
                            return `<button type="button" class="its7-subtype-chip ${stOn ? 'checked' : ''}" data-its7-sub="${escHtml(st.id)}" data-its7-parent="${escHtml(cls.id)}">${escHtml(st.label)}</button>`;
                          })
                          .join('')}
                      </div>`
                    : cls.subtypes.length > 0
                      ? `<div class="muted" style="font-size:11px;margin-top:3px;">${cls.subtypes.length} subtypes</div>`
                      : ''
                }
              </div>
            `;
            })
            .join('')}
        </div>

        <!-- CONTEXTUAL REGULATORY TRIGGERS -->
        <div class="form-grid mb-3" style="background:var(--surface-alt);padding:12px;border-radius:var(--radius-sm);border:1px solid var(--border);">
          <div class="form-field">
            <label>Days Lost (Injury/Illness)</label>
            <input type="number" min="0" id="incDaysLost" value="${Number(inc.details?.daysLost || 0)}" />
          </div>
          <div class="form-field">
            <label>Spilled Volume (m&#179;)</label>
            <input type="number" min="0" step="0.1" id="incSpillVol" value="${Number(inc.details?.spilledVolumeM3 || 0)}" />
          </div>
          <div class="form-field">
            <label>Regulatory Flags</label>
            <div style="display:flex;flex-wrap:wrap;gap:10px;padding-top:5px;font-size:12px;">
              <label style="text-transform:none;font-weight:600;display:inline-flex;gap:4px;align-items:center;">
                <input type="checkbox" id="incFlagUncontained" ${inc.details?.uncontained ? 'checked' : ''} style="width:auto;" /> Uncontained Spill
              </label>
              <label style="text-transform:none;font-weight:600;display:inline-flex;gap:4px;align-items:center;">
                <input type="checkbox" id="incFlagSour" ${inc.details?.sourGas ? 'checked' : ''} style="width:auto;" /> Sour Gas (H2S)
              </label>
              <label style="text-transform:none;font-weight:600;display:inline-flex;gap:4px;align-items:center;">
                <input type="checkbox" id="incFlagHosp" ${inc.details?.hospitalized ? 'checked' : ''} style="width:auto;" /> Hospital Admission
              </label>
              <label style="text-transform:none;font-weight:600;display:inline-flex;gap:4px;align-items:center;">
                <input type="checkbox" id="incFlagLine" ${inc.details?.lineContact ? 'checked' : ''} style="width:auto;" /> Line Contact
              </label>
              <label style="text-transform:none;font-weight:600;display:inline-flex;gap:4px;align-items:center;">
                <input type="checkbox" id="incFlagPolice" ${inc.details?.policeReportRequired ? 'checked' : ''} style="width:auto;" /> Police Report Reqd
              </label>
            </div>
          </div>
        </div>

        <!-- ROOT CAUSE MATRIX (ITS7 analysis.jsp) -->
        <h3 class="card-title mb-2">3. Structured Root-Cause Matrix (Direct / Indirect / Systemic)</h3>
        <div class="form-grid mb-2" style="align-items:end;">
          <div class="form-field">
            <label>Cause Type</label>
            <select id="rcTypeSelect">
              ${DEFAULT_TEMPLATES.rootCauseTaxonomy
                .map((t) => `<option value="${t.typeId}"${Number(ui.rcTypeId) === t.typeId ? ' selected' : ''}>${escHtml(t.type)}</option>`)
                .join('')}
            </select>
          </div>
          ${
            taxEntry.hasSubtype
              ? `<div class="form-field">
                  <label>Subtype</label>
                  <select id="rcSubtypeSelect">
                    ${taxEntry.subtypes.map((s) => `<option value="${escHtml(s.label)}"${s.label === subtypeObj.label ? ' selected' : ''}>${escHtml(s.label)}</option>`).join('')}
                  </select>
                </div>`
              : `<div class="form-field"><label>Subtype</label><input type="text" disabled value="(Systemic — top-level)" /></div>`
          }
          <div class="form-field">
            <label>Root Cause</label>
            <select id="rcCauseSelect">
              ${causeOptions.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <button type="button" class="btn btn-dark" id="btnAddRootCause">+ Add Root Cause</button>
          </div>
        </div>
        <div class="data-table-wrap mb-3">
          <table class="data-table">
            <thead>
              <tr><th>Type</th><th>Subtype</th><th>Cause</th><th style="width:70px;"></th></tr>
            </thead>
            <tbody>
              ${
                inc.rootCauses.length === 0
                  ? `<tr><td colspan="4" class="muted">No root causes assigned yet.</td></tr>`
                  : inc.rootCauses
                      .map(
                        (rc, idx) => `
                      <tr>
                        <td><strong>${escHtml(rc.type)}</strong></td>
                        <td>${escHtml(rc.subtype || '—')}</td>
                        <td>${escHtml(rc.cause)}</td>
                        <td><button type="button" class="btn btn-danger btn-sm" data-del-rc="${idx}">Remove</button></td>
                      </tr>
                    `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>

        <!-- CORRECTIVE ACTION ITEMS (ITS7 actionitems.jsp) -->
        <h3 class="card-title mb-2">4. Corrective Action Items Tracker</h3>
        <div class="form-grid mb-2" style="align-items:end;">
          <div class="form-field" style="grid-column:span 2;">
            <label>Action Description</label>
            <input type="text" id="aiDesc" placeholder="Corrective / preventive action..." />
          </div>
          <div class="form-field">
            <label>Person Responsible</label>
            <input type="text" id="aiResp" placeholder="Owner name" />
          </div>
          <div class="form-field">
            <label>Priority</label>
            <select id="aiPrio">
              ${DEFAULT_TEMPLATES.actionItemPriorities.map((p) => `<option value="${p.id}">${escHtml(p.label)} (${p.slaDays}d SLA)</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Target Date</label>
            <input type="date" id="aiTarget" value="${new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)}" />
          </div>
          <div class="form-field">
            <button type="button" class="btn btn-dark" id="btnAddActionItem">+ Add Action</button>
          </div>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Responsible</th>
                <th>Priority</th>
                <th>Target Date</th>
                <th>Completion</th>
                <th style="width:130px;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                inc.actionItems.length === 0
                  ? `<tr><td colspan="6" class="muted">No corrective action items logged.</td></tr>`
                  : inc.actionItems
                      .map((ai, idx) => {
                        const prio = DEFAULT_TEMPLATES.actionItemPriorities.find((p) => p.id === Number(ai.priorityId))?.label || 'Medium';
                        return `
                        <tr>
                          <td>${escHtml(ai.description)}</td>
                          <td>${escHtml(ai.responsible || 'Unassigned')}</td>
                          <td><span class="badge ${ai.priorityId == 1 ? 'badge-reportable' : ai.priorityId == 2 ? 'badge-recordable' : 'badge-closed'}">${escHtml(prio)}</span></td>
                          <td>${escHtml(ai.targetDate || '—')}</td>
                          <td>${ai.completionDate ? `<span class="badge badge-valid">${escHtml(ai.completionDate)}</span>` : '<span class="badge badge-open">Open</span>'}</td>
                          <td>
                            <div class="btn-group">
                              ${!ai.completionDate ? `<button type="button" class="btn btn-sm" data-complete-ai="${idx}">Complete</button>` : ''}
                              <button type="button" class="btn btn-danger btn-sm" data-del-ai="${idx}">&#215;</button>
                            </div>
                          </td>
                        </tr>
                      `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Sync general inputs into draft
  const captureFields = () => {
    inc.title = document.getElementById('incTitle').value;
    inc.occurredAt = document.getElementById('incOccurredAt').value;
    inc.locationType = document.getElementById('incLocType').value;
    inc.locationRaw = document.getElementById('incLocRaw').value;
    const lc = validateIncidentLocation(inc.locationType, inc.locationRaw);
    inc.locationFormatted = lc.valid && lc.formatted ? lc.formatted : inc.locationRaw;
    inc.description = document.getElementById('incDesc').value;
    inc.reportingPerson = {
      type: 'Employee',
      name: document.getElementById('incRepName').value,
      company: document.getElementById('incRepCo').value
    };
    inc.supervisor = document.getElementById('incSupervisor').value;
    inc.coordinator = document.getElementById('incCoordinator').value;
    inc.details = {
      ...inc.details,
      daysLost: Number(document.getElementById('incDaysLost').value || 0),
      spilledVolumeM3: Number(document.getElementById('incSpillVol').value || 0),
      uncontained: document.getElementById('incFlagUncontained').checked,
      sourGas: document.getElementById('incFlagSour').checked,
      hospitalized: document.getElementById('incFlagHosp').checked,
      lineContact: document.getElementById('incFlagLine').checked,
      policeReportRequired: document.getElementById('incFlagPolice').checked
    };
  };

  ['incLocType', 'incLocRaw', 'incDaysLost', 'incSpillVol', 'incFlagUncontained', 'incFlagSour', 'incFlagHosp', 'incFlagLine', 'incFlagPolice'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      captureFields();
      renderIncidentEditor();
    });
  });

  document.getElementById('btnOpenInCoordTool')?.addEventListener('click', () => {
    captureFields();
    if (inc.locationType === 'LSD') ui.lsdRaw = inc.locationRaw;
    if (inc.locationType === 'NTS') ui.ntsRaw = inc.locationRaw;
    if (inc.locationType === 'PLS') ui.plsRaw = inc.locationRaw;
    if (inc.locationType === 'LAT_LON') ui.latLonRaw = inc.locationRaw;
    switchTab('locations');
  });

  // Classifications checkboxes
  pane.querySelectorAll('[data-its7-class]').forEach((cb) => {
    cb.addEventListener('change', () => {
      captureFields();
      const cid = cb.dataset.its7Class;
      if (cb.checked) {
        if (!inc.classifications.includes(cid)) inc.classifications.push(cid);
      } else {
        inc.classifications = inc.classifications.filter((x) => String(x) !== cid);
        const clsObj = DEFAULT_TEMPLATES.its7Classifications.find((c) => String(c.id) === cid);
        const stIds = new Set((clsObj?.subtypes || []).map((s) => String(s.id)));
        inc.subtypes = inc.subtypes.filter((s) => !stIds.has(String(s)));
      }
      renderIncidentEditor();
    });
  });

  pane.querySelectorAll('[data-its7-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      captureFields();
      const sid = btn.dataset.its7Sub;
      if (inc.subtypes.includes(sid)) {
        inc.subtypes = inc.subtypes.filter((x) => String(x) !== sid);
      } else {
        inc.subtypes.push(sid);
      }
      renderIncidentEditor();
    });
  });

  // Root cause selector
  document.getElementById('rcTypeSelect')?.addEventListener('change', (e) => {
    captureFields();
    ui.rcTypeId = Number(e.target.value);
    const t = DEFAULT_TEMPLATES.rootCauseTaxonomy.find((x) => x.typeId === ui.rcTypeId);
    ui.rcSubtype = t?.subtypes[0]?.label || '';
    renderIncidentEditor();
  });
  document.getElementById('rcSubtypeSelect')?.addEventListener('change', (e) => {
    captureFields();
    ui.rcSubtype = e.target.value;
    renderIncidentEditor();
  });
  document.getElementById('btnAddRootCause')?.addEventListener('click', () => {
    captureFields();
    const causeVal = document.getElementById('rcCauseSelect').value;
    inc.rootCauses.push({
      typeId: taxEntry.typeId,
      type: taxEntry.type,
      subtype: taxEntry.hasSubtype ? subtypeObj.label : null,
      cause: causeVal
    });
    renderIncidentEditor();
  });
  pane.querySelectorAll('[data-del-rc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      captureFields();
      inc.rootCauses.splice(Number(btn.dataset.delRc), 1);
      renderIncidentEditor();
    });
  });

  // Action items
  document.getElementById('btnAddActionItem')?.addEventListener('click', () => {
    captureFields();
    const desc = document.getElementById('aiDesc').value.trim();
    if (!desc) {
      showToast('Enter an action item description.');
      return;
    }
    inc.actionItems.push({
      id: `AI-${Date.now().toString(36).slice(-4).toUpperCase()}`,
      description: desc,
      responsible: document.getElementById('aiResp').value.trim(),
      priorityId: Number(document.getElementById('aiPrio').value),
      targetDate: document.getElementById('aiTarget').value,
      completionDate: ''
    });
    renderIncidentEditor();
  });
  pane.querySelectorAll('[data-complete-ai]').forEach((btn) => {
    btn.addEventListener('click', () => {
      captureFields();
      inc.actionItems[Number(btn.dataset.completeAi)].completionDate = new Date().toISOString().slice(0, 10);
      renderIncidentEditor();
    });
  });
  pane.querySelectorAll('[data-del-ai]').forEach((btn) => {
    btn.addEventListener('click', () => {
      captureFields();
      inc.actionItems.splice(Number(btn.dataset.delAi), 1);
      renderIncidentEditor();
    });
  });

  // Save / Close / Export incident
  document.getElementById('btnSaveIncident')?.addEventListener('click', () => {
    captureFields();
    const v = validateIncident(inc, DEFAULT_TEMPLATES.its7Classifications);
    if (!v.valid) {
      showToast(v.errors[0]);
      return;
    }
    const idx = state.incidents.findIndex((x) => x.id === inc.id);
    if (idx >= 0) state.incidents[idx] = JSON.parse(JSON.stringify(inc));
    else state.incidents.unshift(JSON.parse(JSON.stringify(inc)));
    state.selectedIncidentId = inc.id;
    saveState();
    renderChrome();
    renderIncidentsView();
    showToast(`Incident #${inc.id} saved.`);
  });

  document.getElementById('btnCloseIncident')?.addEventListener('click', () => {
    captureFields();
    inc.status = 'closed';
    inc.closedAt = new Date().toISOString();
    const idx = state.incidents.findIndex((x) => x.id === inc.id);
    if (idx >= 0) state.incidents[idx] = JSON.parse(JSON.stringify(inc));
    else state.incidents.unshift(JSON.parse(JSON.stringify(inc)));
    saveState();
    renderChrome();
    renderIncidentsView();
    showToast(`Incident #${inc.id} closed.`);
  });

  document.getElementById('btnExportIncidentJson')?.addEventListener('click', () => {
    captureFields();
    const payload = { ...inc, albertaOHS: evaluateAlbertaOHS(inc) };
    downloadFile(`ITS7-${inc.id}.json`, JSON.stringify(payload, null, 2), 'application/json');
  });
}

// ============================================================================
// VIEW 4: OILFIELD LOCATION COORDINATE TOOL
// ============================================================================

function renderDlsSvg(secNum, lsdNum) {
  const secPos = sectionToGridPos(secNum);
  const lsdPos = lsdToGridPos(lsdNum);

  const buildGrid = (n, activeRow, activeCol, numFn, size = 168) => {
    const cell = size / n;
    let rects = '';
    for (let rFromTop = 0; rFromTop < n; rFromTop++) {
      const rowFromSouth = n - 1 - rFromTop;
      for (let col = 0; col < n; col++) {
        const num = numFn(rowFromSouth, col);
        const active = rowFromSouth === activeRow && col === activeCol;
        const fill = active ? '#0d9488' : '#f8fafc';
        const fg = active ? '#ffffff' : '#334155';
        rects += `
          <rect x="${col * cell}" y="${rFromTop * cell}" width="${cell}" height="${cell}" fill="${fill}" stroke="#cbd5e1" stroke-width="1" />
          <text x="${col * cell + cell / 2}" y="${rFromTop * cell + cell / 2 + 4}" text-anchor="middle" font-size="${n === 6 ? 10 : 11}" font-weight="${active ? 800 : 600}" fill="${fg}">${num}</text>
        `;
      }
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="border:1.5px solid #0c2329;border-radius:4px;">${rects}</svg>`;
  };

  const secNumAt = (r, c) => (r % 2 === 0 ? r * 6 + (5 - c) + 1 : r * 6 + c + 1);
  const lsdNumAt = (r, c) => (r % 2 === 0 ? r * 4 + (3 - c) + 1 : r * 4 + c + 1);

  return `
    <div class="dls-diagrams">
      <div class="dls-diagram-box">
        ${buildGrid(6, secPos.rowFromSouth, secPos.colFromWest, secNumAt, 162)}
        <div class="mt-2"><strong>Township 6&#215;6 Sections</strong> (Sec ${secNum})</div>
      </div>
      <div class="dls-diagram-box">
        ${buildGrid(4, lsdPos.rowFromSouth, lsdPos.colFromWest, lsdNumAt, 162)}
        <div class="mt-2"><strong>Section 4&#215;4 LSDs</strong> (LSD ${lsdNum})</div>
      </div>
    </div>
  `;
}

function renderLocationsView() {
  const presets = [
    { label: 'Calgary Foothills (W5 LSD)', type: 'LSD', val: '100/01-15-024-01W5/00' },
    { label: 'Edmonton / Leduc (W4 LSD)', type: 'LSD', val: '100/04-12-052-24W4/00' },
    { label: 'Primrose Steam Plant (W4 LSD)', type: 'LSD', val: '100/08-22-067-04W4/00' },
    { label: 'NE BC Montney (NTS)', type: 'NTS', val: 'd-094-G/094-A-01' },
    { label: 'Weld County CO (US PLS)', type: 'PLS', val: 'NW NE Sec 14 T4N R67W 6PM Weld CO' },
    { label: 'Calgary DMS Lat/Lon', type: 'LATLON', val: `51° 02' 42.5" N, 114° 04' 18.2" W` }
  ];

  const bar = document.getElementById('coordPresetBar');
  bar.innerHTML = presets
    .map((p, idx) => `<button type="button" class="preset-chip" data-coord-preset="${idx}">${escHtml(p.label)}</button>`)
    .join('');
  bar.querySelectorAll('[data-coord-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = presets[Number(btn.dataset.coordPreset)];
      if (p.type === 'LSD') ui.lsdRaw = p.val;
      if (p.type === 'NTS') ui.ntsRaw = p.val;
      if (p.type === 'PLS') ui.plsRaw = p.val;
      if (p.type === 'LATLON') ui.latLonRaw = p.val;
      renderLocationsView();
    });
  });

  // Evaluate all 4 coordinate systems
  const lsdVal = validateLSD(ui.lsdRaw);
  const lsdParts = lsdVal.normalized || { loc: '', lsd: '', sec: '', twp: '', rng: '', mer: '', es: '' };
  const lsdGeo = lsdVal.valid ? lsdToApproxLatLon(lsdParts) : null;

  const ntsVal = validateNTS(ui.ntsRaw);
  const ntsParts = ntsVal.normalized || { nts1: '', nts2: '', nts3: '', nts4: '', nts5: '', nts6: '' };

  const plsVal = validatePLS(ui.plsRaw);
  const plsParts = plsVal.normalized || { pls1: '', pls2: '', pls3: '', pls4: '', pls5: '', pls6: '', pls7: '', pls8: '' };

  const llVal = validateLatLon(ui.latLonRaw);
  let revLsd = null;
  if (llVal.valid) {
    try {
      revLsd = approxLatLonToLSD(llVal.normalized.latDecimal, llVal.normalized.lonDecimal);
    } catch {
      revLsd = null;
    }
  }

  const wb = document.getElementById('coordWorkbench');
  wb.innerHTML = `
    <!-- 1. LSD (WESTERN CANADIAN DLS / UWI) -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">1. Western Canadian LSD / UWI (DLS)</h3>
        <span class="badge ${lsdVal.valid ? 'badge-valid' : 'badge-invalid'}">${lsdVal.valid ? 'Valid DLS' : 'Invalid'}</span>
      </div>
      <div class="card-body">
        <div class="form-field mb-2">
          <label>Quick Parse String (UWI or Short LSD)</label>
          <input type="text" id="coordLsdInput" value="${escHtml(ui.lsdRaw)}" placeholder="100/04-12-052-24W4/00" />
        </div>
        <div class="coord-fields-row mb-2">
          <div class="coord-field-mini"><label>LOC (3)</label><input type="text" id="lsd_loc" value="${escHtml(lsdParts.loc)}" maxlength="3" /></div>
          <div class="coord-field-mini"><label>LSD (01-16)</label><input type="text" id="lsd_lsd" value="${escHtml(lsdParts.lsd)}" maxlength="2" /></div>
          <div class="coord-field-mini"><label>SEC (01-36)</label><input type="text" id="lsd_sec" value="${escHtml(lsdParts.sec)}" maxlength="2" /></div>
          <div class="coord-field-mini"><label>TWP (001-126)</label><input type="text" id="lsd_twp" value="${escHtml(lsdParts.twp)}" maxlength="3" /></div>
          <div class="coord-field-mini"><label>RNG (01-34)</label><input type="text" id="lsd_rng" value="${escHtml(lsdParts.rng)}" maxlength="2" /></div>
          <div class="coord-field-mini"><label>W/ MER (1-6)</label><input type="text" id="lsd_mer" value="${escHtml(lsdParts.mer)}" maxlength="1" /></div>
          <div class="coord-field-mini"><label>ES (2)</label><input type="text" id="lsd_es" value="${escHtml(lsdParts.es)}" maxlength="2" /></div>
        </div>
        ${
          lsdVal.valid
            ? `
          <div class="mono-box">UWI Standard:  ${escHtml(formatLSD(lsdParts, 'uwi'))}
Short DLS:     ${escHtml(formatLSD(lsdParts, 'short'))}
ITS7 Legacy:   ${escHtml(formatLSD(lsdParts, 'its7'))}
Approx WGS84:  ${lsdGeo.lat}° N, ${Math.abs(lsdGeo.lon)}° W  (${lsdGeo.lat}, ${lsdGeo.lon})</div>
          <div class="muted mt-2">${escHtml(lsdGeo.approxNote)}</div>
          ${renderDlsSvg(Number(lsdParts.sec), Number(lsdParts.lsd))}
          <div class="mt-2">
            <button type="button" class="btn btn-sm" id="btnSendLsdToLatLon">Send Centroid &#8594; Lat/Lon Panel</button>
            <button type="button" class="btn btn-sm" data-copy-to-incident="LSD|${escHtml(formatLSD(lsdParts, 'uwi'))}">Use in Active Incident</button>
          </div>
        `
            : `<div class="callout danger">${escHtml(lsdVal.errors.join(' · '))}</div>`
        }
      </div>
    </div>

    <!-- 2. LATLON (DMS <-> DECIMAL) -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">2. Lat / Lon Converter (DMS &#8596; Decimal)</h3>
        <span class="badge ${llVal.valid ? 'badge-valid' : 'badge-invalid'}">${llVal.valid ? 'Valid WGS84' : 'Invalid'}</span>
      </div>
      <div class="card-body">
        <div class="form-field mb-2">
          <label>Input (Decimal or DMS)</label>
          <input type="text" id="coordLlInput" value="${escHtml(ui.latLonRaw)}" placeholder="51.0451, -114.0717 or 51° 02' 42.5&quot; N, 114° 04' 18.2&quot; W" />
        </div>
        ${
          llVal.valid
            ? `
          <div class="coord-fields-row mb-2">
            <div class="coord-field-mini"><label>Lat Deg</label><input type="number" id="ll_latD" value="${llVal.normalized.latitude.degrees}" /></div>
            <div class="coord-field-mini"><label>Lat Min</label><input type="number" id="ll_latM" value="${llVal.normalized.latitude.minutes}" /></div>
            <div class="coord-field-mini"><label>Lat Sec</label><input type="number" step="0.01" id="ll_latS" value="${llVal.normalized.latitude.seconds}" /></div>
            <div class="coord-field-mini"><label>N/S</label>
              <select id="ll_latH"><option value="N"${llVal.normalized.latitude.hemisphere === 'N' ? ' selected' : ''}>N</option><option value="S"${llVal.normalized.latitude.hemisphere === 'S' ? ' selected' : ''}>S</option></select>
            </div>
          </div>
          <div class="coord-fields-row mb-2">
            <div class="coord-field-mini"><label>Lon Deg</label><input type="number" id="ll_lonD" value="${llVal.normalized.longitude.degrees}" /></div>
            <div class="coord-field-mini"><label>Lon Min</label><input type="number" id="ll_lonM" value="${llVal.normalized.longitude.minutes}" /></div>
            <div class="coord-field-mini"><label>Lon Sec</label><input type="number" step="0.01" id="ll_lonS" value="${llVal.normalized.longitude.seconds}" /></div>
            <div class="coord-field-mini"><label>E/W</label>
              <select id="ll_lonH"><option value="W"${llVal.normalized.longitude.hemisphere === 'W' ? ' selected' : ''}>W</option><option value="E"${llVal.normalized.longitude.hemisphere === 'E' ? ' selected' : ''}>E</option></select>
            </div>
          </div>
          <div class="mono-box">DMS:     ${escHtml(llVal.formattedDMS)}
Decimal: ${escHtml(llVal.formattedDecimal)}
${revLsd ? `Approx DLS/LSD: ${escHtml(formatLSD(revLsd, 'uwi'))}` : 'Approx DLS/LSD: (outside Western Canada DLS bounds)'}</div>
          <div class="mt-2 btn-group">
            ${revLsd ? `<button type="button" class="btn btn-sm" id="btnSendLatLonToLsd">Load Approx LSD &#8594; LSD Panel</button>` : ''}
            <button type="button" class="btn btn-sm" data-copy-to-incident="LAT_LON|${escHtml(llVal.formattedDMS)}">Use in Active Incident</button>
          </div>
        `
            : `<div class="callout danger">${escHtml(llVal.errors.join(' · '))}</div>`
        }
      </div>
    </div>

    <!-- 3. CANADIAN NTS (ITS7 NTS1..NTS6) -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">3. Canadian NTS Grid (BC / Northern)</h3>
        <span class="badge ${ntsVal.valid ? 'badge-valid' : 'badge-invalid'}">${ntsVal.valid ? 'Valid NTS' : 'Invalid'}</span>
      </div>
      <div class="card-body">
        <div class="form-field mb-2">
          <label>NTS String (Quarter-Unit-Block / Series-Area-Sheet)</label>
          <input type="text" id="coordNtsInput" value="${escHtml(ui.ntsRaw)}" placeholder="d-094-G/094-A-01" />
        </div>
        <div class="coord-fields-row mb-2">
          <div class="coord-field-mini"><label>NTS1 (a-d)</label><input type="text" id="nts_1" value="${escHtml(ntsParts.nts1)}" maxlength="1" /></div>
          <div class="coord-field-mini"><label>NTS2 (001-100)</label><input type="text" id="nts_2" value="${escHtml(ntsParts.nts2)}" maxlength="3" /></div>
          <div class="coord-field-mini"><label>NTS3 (A-L)</label><input type="text" id="nts_3" value="${escHtml(ntsParts.nts3)}" maxlength="1" /></div>
          <div class="coord-field-mini"><label>NTS4 (001-117)</label><input type="text" id="nts_4" value="${escHtml(ntsParts.nts4)}" maxlength="3" /></div>
          <div class="coord-field-mini"><label>NTS5 (A-P)</label><input type="text" id="nts_5" value="${escHtml(ntsParts.nts5)}" maxlength="1" /></div>
          <div class="coord-field-mini"><label>NTS6 (01-16)</label><input type="text" id="nts_6" value="${escHtml(ntsParts.nts6)}" maxlength="2" /></div>
        </div>
        ${
          ntsVal.valid
            ? `
          <div class="mono-box">Standard Slash: ${escHtml(formatNTS(ntsParts, 'slash'))}
ITS7 Dash Form: ${escHtml(formatNTS(ntsParts, 'its7'))}</div>
          <div class="mt-2">
            <button type="button" class="btn btn-sm" data-copy-to-incident="NTS|${escHtml(formatNTS(ntsParts, 'slash'))}">Use in Active Incident</button>
          </div>
        `
            : `<div class="callout danger">${escHtml(ntsVal.errors.join(' · '))}</div>`
        }
      </div>
    </div>

    <!-- 4. US PLS (ITS7 PLS1..PLS8) -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">4. US PLS (Public Land Survey System)</h3>
        <span class="badge ${plsVal.valid ? 'badge-valid' : 'badge-invalid'}">${plsVal.valid ? 'Valid PLS' : 'Invalid'}</span>
      </div>
      <div class="card-body">
        <div class="form-field mb-2">
          <label>PLS String (QQ Q Sec Twp Rng Meridian County State)</label>
          <input type="text" id="coordPlsInput" value="${escHtml(ui.plsRaw)}" placeholder="NW NE Sec 14 T4N R67W 6PM Weld CO" />
        </div>
        <div class="coord-fields-row mb-2">
          <div class="coord-field-mini"><label>PLS1 (QQ)</label><input type="text" id="pls_1" value="${escHtml(plsParts.pls1)}" /></div>
          <div class="coord-field-mini"><label>PLS2 (Q)</label><input type="text" id="pls_2" value="${escHtml(plsParts.pls2)}" /></div>
          <div class="coord-field-mini"><label>PLS3 (Sec)</label><input type="text" id="pls_3" value="${escHtml(plsParts.pls3)}" /></div>
          <div class="coord-field-mini"><label>PLS4 (Twp)</label><input type="text" id="pls_4" value="${escHtml(plsParts.pls4)}" /></div>
          <div class="coord-field-mini"><label>PLS5 (Rng)</label><input type="text" id="pls_5" value="${escHtml(plsParts.pls5)}" /></div>
          <div class="coord-field-mini"><label>PLS6 (Mer)</label><input type="text" id="pls_6" value="${escHtml(plsParts.pls6)}" /></div>
          <div class="coord-field-mini"><label>PLS7 (County)</label><input type="text" id="pls_7" value="${escHtml(plsParts.pls7)}" /></div>
          <div class="coord-field-mini"><label>PLS8 (State)</label><input type="text" id="pls_8" value="${escHtml(plsParts.pls8)}" maxlength="2" /></div>
        </div>
        ${
          plsVal.valid
            ? `
          <div class="mono-box">Normalized PLS: ${escHtml(formatPLS(plsParts))}</div>
          <div class="mt-2">
            <button type="button" class="btn btn-sm" data-copy-to-incident="PLS|${escHtml(formatPLS(plsParts))}">Use in Active Incident</button>
          </div>
        `
            : `<div class="callout danger">${escHtml(plsVal.errors.join(' · '))}</div>`
        }
      </div>
    </div>
  `;

  // Wire LSD inputs
  document.getElementById('coordLsdInput')?.addEventListener('change', (e) => {
    ui.lsdRaw = e.target.value;
    renderLocationsView();
  });
  ['lsd_loc', 'lsd_lsd', 'lsd_sec', 'lsd_twp', 'lsd_rng', 'lsd_mer', 'lsd_es'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      const obj = {
        loc: document.getElementById('lsd_loc').value,
        lsd: document.getElementById('lsd_lsd').value,
        sec: document.getElementById('lsd_sec').value,
        twp: document.getElementById('lsd_twp').value,
        rng: document.getElementById('lsd_rng').value,
        mer: document.getElementById('lsd_mer').value,
        es: document.getElementById('lsd_es').value
      };
      ui.lsdRaw = formatLSD(obj, 'uwi');
      renderLocationsView();
    });
  });
  document.getElementById('btnSendLsdToLatLon')?.addEventListener('click', () => {
    if (lsdGeo) {
      ui.latLonRaw = `${lsdGeo.lat}, ${lsdGeo.lon}`;
      renderLocationsView();
      showToast('Copied approximate DLS centroid to Lat/Lon panel.');
    }
  });

  // Wire Lat/Lon inputs
  document.getElementById('coordLlInput')?.addEventListener('change', (e) => {
    ui.latLonRaw = e.target.value;
    renderLocationsView();
  });
  ['ll_latD', 'll_latM', 'll_latS', 'll_latH', 'll_lonD', 'll_lonM', 'll_lonS', 'll_lonH'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      try {
        const lat = dmsToDecimal({
          degrees: document.getElementById('ll_latD').value,
          minutes: document.getElementById('ll_latM').value,
          seconds: document.getElementById('ll_latS').value,
          hemisphere: document.getElementById('ll_latH').value
        });
        const lon = dmsToDecimal({
          degrees: document.getElementById('ll_lonD').value,
          minutes: document.getElementById('ll_lonM').value,
          seconds: document.getElementById('ll_lonS').value,
          hemisphere: document.getElementById('ll_lonH').value
        });
        ui.latLonRaw = formatLatLon(parseLatLon({ lat, lon }), 'dms');
        renderLocationsView();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
  document.getElementById('btnSendLatLonToLsd')?.addEventListener('click', () => {
    if (revLsd) {
      ui.lsdRaw = formatLSD(revLsd, 'uwi');
      renderLocationsView();
      showToast('Loaded approximate Western Canadian LSD from Lat/Lon.');
    }
  });

  // Wire NTS inputs
  document.getElementById('coordNtsInput')?.addEventListener('change', (e) => {
    ui.ntsRaw = e.target.value;
    renderLocationsView();
  });
  ['nts_1', 'nts_2', 'nts_3', 'nts_4', 'nts_5', 'nts_6'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      ui.ntsRaw = formatNTS(
        {
          nts1: document.getElementById('nts_1').value,
          nts2: document.getElementById('nts_2').value,
          nts3: document.getElementById('nts_3').value,
          nts4: document.getElementById('nts_4').value,
          nts5: document.getElementById('nts_5').value,
          nts6: document.getElementById('nts_6').value
        },
        'slash'
      );
      renderLocationsView();
    });
  });

  // Wire PLS inputs
  document.getElementById('coordPlsInput')?.addEventListener('change', (e) => {
    ui.plsRaw = e.target.value;
    renderLocationsView();
  });
  ['pls_1', 'pls_2', 'pls_3', 'pls_4', 'pls_5', 'pls_6', 'pls_7', 'pls_8'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      ui.plsRaw = formatPLS({
        pls1: document.getElementById('pls_1').value,
        pls2: document.getElementById('pls_2').value,
        pls3: document.getElementById('pls_3').value,
        pls4: document.getElementById('pls_4').value,
        pls5: document.getElementById('pls_5').value,
        pls6: document.getElementById('pls_6').value,
        pls7: document.getElementById('pls_7').value,
        pls8: document.getElementById('pls_8').value
      });
      renderLocationsView();
    });
  });

  // Copy to active incident
  wb.querySelectorAll('[data-copy-to-incident]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [type, val] = btn.dataset.copyToIncident.split('|');
      const inc = ensureIncidentDraft();
      inc.locationType = type;
      inc.locationRaw = val;
      inc.locationFormatted = val;
      switchTab('incidents');
      showToast(`Applied ${type} location "${val}" to Incident #${inc.id}.`);
    });
  });
}

// ============================================================================
// MODALS: XML/JSON (UC10), SHARE URI (UC9), PROFILE/ACCESS (UC1/UC2)
// ============================================================================

function openModal(id) {
  document.getElementById(id).classList.add('open');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function openXmlJsonModal(matrix) {
  const responseUri = `${window.location.origin}${window.location.pathname}#assess=${encodeURIComponent(matrix.uid)}`;
  const xmlStr = matrixToXML(matrix, { username: state.profile.username, responseUri });
  const jsonStr = matrixToJSON(matrix);

  const renderBody = () => {
    const body = document.getElementById('xmlModalBody');
    const footer = document.getElementById('xmlModalFooter');
    body.innerHTML = `
      <div class="btn-group mb-3">
        <button type="button" class="btn btn-sm ${ui.xmlModalMode === 'xml' ? 'btn-primary' : ''}" id="tabModalXml">Export XML (UC10)</button>
        <button type="button" class="btn btn-sm ${ui.xmlModalMode === 'json' ? 'btn-primary' : ''}" id="tabModalJson">Export JSON</button>
        <button type="button" class="btn btn-sm ${ui.xmlModalMode === 'import' ? 'btn-primary' : ''}" id="tabModalImport">Import XML or JSON</button>
      </div>
      ${
        ui.xmlModalMode === 'xml'
          ? `
        <p class="muted" style="margin-top:0;">Stateless WRSSI UC10 REST XML representation including <code>&lt;service username responseUri /&gt;</code>, Impact, Likelihood, Exposure, and Heat Map tables.</p>
        <textarea class="code-textarea" id="xmlExportBox" readonly>${escHtml(xmlStr)}</textarea>
      `
          : ui.xmlModalMode === 'json'
            ? `
        <p class="muted" style="margin-top:0;">Canonical JSON representation of <strong>${escHtml(matrix.name)}</strong>.</p>
        <textarea class="code-textarea" id="jsonExportBox" readonly>${escHtml(jsonStr)}</textarea>
      `
            : `
        <p class="muted" style="margin-top:0;">Paste a WRSSI <code>&lt;riskCalculator&gt;</code> XML document or JSON matrix definition below to import into your library.</p>
        <textarea class="code-textarea" id="importPayloadBox" placeholder="Paste XML or JSON here..."></textarea>
      `
      }
    `;

    footer.innerHTML =
      ui.xmlModalMode === 'import'
        ? `<button type="button" class="btn btn-primary" id="btnDoImport">Validate &amp; Import Matrix</button>`
        : `
        <button type="button" class="btn" id="btnCopyCode">Copy to Clipboard</button>
        <button type="button" class="btn btn-primary" id="btnDownloadCode">Download ${ui.xmlModalMode.toUpperCase()}</button>
      `;

    document.getElementById('tabModalXml').onclick = () => { ui.xmlModalMode = 'xml'; renderBody(); };
    document.getElementById('tabModalJson').onclick = () => { ui.xmlModalMode = 'json'; renderBody(); };
    document.getElementById('tabModalImport').onclick = () => { ui.xmlModalMode = 'import'; renderBody(); };

    document.getElementById('btnCopyCode')?.addEventListener('click', () => {
      const text = ui.xmlModalMode === 'xml' ? xmlStr : jsonStr;
      navigator.clipboard?.writeText(text).then(() => showToast('Copied to clipboard.'));
    });

    document.getElementById('btnDownloadCode')?.addEventListener('click', () => {
      if (ui.xmlModalMode === 'xml') {
        downloadFile(`${matrix.uid}.xml`, xmlStr, 'application/xml;charset=utf-8');
      } else {
        downloadFile(`${matrix.uid}.json`, jsonStr, 'application/json;charset=utf-8');
      }
    });

    document.getElementById('btnDoImport')?.addEventListener('click', () => {
      const raw = document.getElementById('importPayloadBox').value.trim();
      if (!raw) return showToast('Paste XML or JSON first.');
      try {
        const imported = raw.startsWith('<') ? xmlToMatrix(raw) : jsonToMatrix(raw);
        const check = validateMatrix(imported);
        if (!check.valid) throw new Error(check.errors.join('; '));
        // Ensure unique UID if colliding with an existing matrix
        if (state.matrices.some((m) => m.uid === imported.uid)) {
          imported.sourceId = imported.uid;
          imported.uid = generateUid('imp');
          imported.name = `${imported.name} (Imported)`;
          imported.visibility = 'private';
        }
        state.matrices.push(imported);
        state.selectedMatrixUid = imported.uid;
        saveState();
        closeModal('modalXmlJson');
        renderChrome();
        renderMatricesView();
        showToast(`Imported "${imported.name}" successfully.`);
      } catch (err) {
        showToast(`Import error: ${err.message}`);
      }
    });
  };

  renderBody();
  openModal('modalXmlJson');
}

function openShareModal(matrix) {
  const hash = encodeShareHash(matrix);
  const baseUrl = window.location.href.split('#')[0];
  const shareUrl = `${baseUrl}#share=${hash}`;

  document.getElementById('shareModalBody').innerHTML = `
    <div class="callout info">
      <strong>UC9 Shareable Calculator URI:</strong> Opening this URL decodes the full stateless calculator definition and launches Assessment mode directly — no server state required.
    </div>
    <div class="form-field mb-3">
      <label>Shareable URL (Base64URL-encoded Matrix)</label>
      <textarea id="shareUrlBox" readonly style="font-family:var(--font-mono);font-size:11.5px;min-height:90px;">${escHtml(shareUrl)}</textarea>
    </div>
    <div class="btn-group mb-3">
      <button type="button" class="btn btn-primary btn-sm" id="btnCopyShareUrl">Copy Share URI</button>
      <button type="button" class="btn btn-sm" id="btnTestShareUrl">Test Loading Shared Link</button>
    </div>
    <div class="form-field">
      <label>UC10 Stateless Service Reference (Mobile / Offline Cache)</label>
      <div class="mono-box">GET  /api/calculators/${escHtml(matrix.uid)}.xml?username=${encodeURIComponent(state.profile.username)}
POST /api/assessments/${escHtml(matrix.uid)}  (Content-Type: application/xml)</div>
    </div>
  `;

  document.getElementById('btnCopyShareUrl').onclick = () => {
    navigator.clipboard?.writeText(shareUrl).then(() => showToast('Share URI copied to clipboard.'));
  };
  document.getElementById('btnTestShareUrl').onclick = () => {
    window.location.hash = `share=${hash}`;
    closeModal('modalShare');
    handleShareHash();
  };
  openModal('modalShare');
}

function openProfileModal() {
  const p = state.profile;
  const renderProfileBody = () => {
    const limits = SUBSCRIPTION_LIMITS[p.tier] || SUBSCRIPTION_LIMITS.free;
    document.getElementById('profileModalBody').innerHTML = `
      <div class="form-grid mb-3">
        <div class="form-field">
          <label>Username (Public — UC1)</label>
          <input type="text" id="profUser" value="${escHtml(p.username)}" />
        </div>
        <div class="form-field">
          <label>Real Name (Private)</label>
          <input type="text" id="profReal" value="${escHtml(p.realName)}" />
        </div>
        <div class="form-field">
          <label>Email (Private)</label>
          <input type="text" id="profEmail" value="${escHtml(p.email)}" />
        </div>
        <div class="form-field">
          <label>Company</label>
          <input type="text" id="profCompany" value="${escHtml(p.company)}" />
        </div>
        <div class="form-field">
          <label>Subscription Tier (UC1)</label>
          <select id="profTier">
            <option value="free"${p.tier === 'free' ? ' selected' : ''}>Free (max 3 private calculators)</option>
            <option value="individual"${p.tier === 'individual' ? ' selected' : ''}>Individual ($50/yr — unlimited)</option>
            <option value="corporate"${p.tier === 'corporate' ? ' selected' : ''}>Corporate ($300/yr — unlimited + groups)</option>
          </select>
        </div>
        <div class="form-field">
          <label>Governance Role (UC5 / UC6)</label>
          <label style="text-transform:none;font-weight:600;display:flex;gap:6px;align-items:center;padding-top:8px;">
            <input type="checkbox" id="profSuper" ${p.isSuperuser ? 'checked' : ''} style="width:auto;" />
            Superuser (may edit/delete public calculators)
          </label>
        </div>
      </div>

      <div class="callout info">
        Active Tier Limit: <strong>${limits.maxCalculators === Infinity ? 'Unlimited' : limits.maxCalculators}</strong> private calculators.
      </div>

      <h4 class="card-title mb-2" style="font-size:13.5px;">Private Calculator Access List (UC2 — max 100 UTF-8 chars)</h4>
      <div style="display:flex;gap:6px;" class="mb-2">
        <input type="text" id="newAllowedUser" placeholder="Enter external assessor username (max 100 UTF-8 bytes)..." />
        <button type="button" class="btn btn-dark btn-sm" id="btnAddAllowedUser">Add</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${(p.allowedUsers || [])
          .map(
            (u, idx) => `
          <span class="badge badge-closed" style="padding:4px 9px;">
            ${escHtml(u)}
            <button type="button" data-del-allowed="${idx}" style="border:none;background:none;cursor:pointer;font-weight:800;color:#b91c1c;">&#215;</button>
          </span>
        `
          )
          .join('')}
      </div>
    `;

    document.getElementById('btnAddAllowedUser').onclick = () => {
      const val = document.getElementById('newAllowedUser').value;
      const check = validateAccessUsername(val);
      if (!check.valid) return showToast(check.error);
      if (!p.allowedUsers.includes(check.normalized)) p.allowedUsers.push(check.normalized);
      renderProfileBody();
    };
    document.querySelectorAll('[data-del-allowed]').forEach((btn) => {
      btn.onclick = () => {
        p.allowedUsers.splice(Number(btn.dataset.delAllowed), 1);
        renderProfileBody();
      };
    });
  };

  renderProfileBody();
  openModal('modalProfile');
}

// ============================================================================
// URL HASH SHARING (UC9) & GLOBAL WIRING
// ============================================================================

function handleShareHash() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#share=')) return;
  try {
    const sharedMatrix = decodeShareHash(hash);
    const existing = state.matrices.find((m) => m.uid === sharedMatrix.uid);
    if (!existing) {
      state.matrices.push(sharedMatrix);
      saveState();
      renderChrome();
    }
    syncRunnerToMatrix(sharedMatrix.uid, false);
    switchTab('assessments');
    showToast(`Loaded shared calculator "${sharedMatrix.name}" into Assessment Runner (UC9).`);
  } catch (err) {
    showToast(`Invalid share URL: ${err.message}`);
  }
}

function init() {
  // Navigation tabs
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Modal close buttons
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) bg.classList.remove('open');
    });
  });

  // Top bar actions
  document.getElementById('btnOpenProfile').addEventListener('click', openProfileModal);
  document.getElementById('btnSaveProfile').addEventListener('click', () => {
    state.profile.username = document.getElementById('profUser').value.trim() || 'user';
    state.profile.realName = document.getElementById('profReal').value.trim();
    state.profile.email = document.getElementById('profEmail').value.trim();
    state.profile.company = document.getElementById('profCompany').value.trim();
    state.profile.tier = document.getElementById('profTier').value;
    state.profile.isSuperuser = document.getElementById('profSuper').checked;
    saveState();
    closeModal('modalProfile');
    renderChrome();
    renderMatricesView();
    showToast('Profile and access list saved.');
  });

  document.getElementById('btnResetDefaults').addEventListener('click', () => {
    if (!confirm('Reset all matrices, assessments, and ITS7 incidents back to the legacy WRSSI/ITS7 defaults?')) return;
    localStorage.removeItem(STORAGE_KEY);
    state = buildDefaultState();
    ui.matrixEditing = false;
    ui.matrixDraft = null;
    ui.incidentDraft = null;
    syncRunnerToMatrix('wrssi-boiler-feed-water-quality', true);
    renderChrome();
    switchTab(ui.activeTab);
    showToast('Workspace reset to WRSSI / ITS7 defaults.');
  });

  // Matrix Library controls
  document.getElementById('btnNewMatrix').addEventListener('click', () => {
    const privateCount = state.matrices.filter((m) => m.visibility === 'private').length;
    const cap = canAddCalculator(privateCount, state.profile.tier);
    if (!cap.allowed) return showToast(cap.reason);
    const fresh = createEmptyMatrix({
      name: `Custom HSE Matrix ${state.matrices.length + 1}`,
      author: state.profile.username
    });
    state.matrices.push(fresh);
    state.selectedMatrixUid = fresh.uid;
    ui.matrixDraft = JSON.parse(JSON.stringify(fresh));
    ui.matrixEditing = true;
    saveState();
    renderChrome();
    renderMatricesView();
    showToast('Created new private risk matrix (UC3A).');
  });

  document.getElementById('matrixSearch').addEventListener('input', (e) => {
    ui.matrixSearch = e.target.value;
    renderMatrixLibrary();
  });
  document.getElementById('matrixBrowseMode').addEventListener('change', (e) => {
    ui.matrixBrowseMode = e.target.value;
    renderMatrixLibrary();
  });
  document.getElementById('matrixIndustryFilter').addEventListener('change', (e) => {
    ui.matrixIndustryFilter = e.target.value;
    renderMatrixLibrary();
  });

  // Assessment Log filters & export
  document.getElementById('logSearch').addEventListener('input', (e) => {
    ui.logSearch = e.target.value;
    renderAssessmentLog();
  });
  document.getElementById('logFilterMatrix').addEventListener('change', (e) => {
    ui.logFilterMatrix = e.target.value;
    renderAssessmentLog();
  });
  document.getElementById('logFilterStatus').addEventListener('change', (e) => {
    ui.logFilterStatus = e.target.value;
    renderAssessmentLog();
  });
  document.getElementById('logFilterExposure').addEventListener('change', (e) => {
    ui.logFilterExposure = e.target.value;
    renderAssessmentLog();
  });
  document.getElementById('btnExportLogCSV').addEventListener('click', () => {
    downloadFile('wrssi-assessments.csv', assessmentsToCSV(state.assessments), 'text/csv;charset=utf-8');
  });
  document.getElementById('btnExportLogJSON').addEventListener('click', () => {
    downloadFile('wrssi-assessments.json', JSON.stringify(state.assessments, null, 2), 'application/json');
  });

  // Incident sidebar controls
  document.getElementById('incidentSearch').addEventListener('input', (e) => {
    ui.incidentSearch = e.target.value;
    renderIncidentsView();
  });
  document.getElementById('btnNewIncident').addEventListener('click', () => {
    ui.incidentDraft = createBlankIncident();
    state.selectedIncidentId = null;
    renderIncidentsView();
    showToast(`Drafting new ITS7 Incident #${ui.incidentDraft.id}.`);
  });

  syncRunnerToMatrix('wrssi-boiler-feed-water-quality', true);
  renderChrome();
  renderMatricesView();

  window.addEventListener('hashchange', handleShareHash);
  handleShareHash();
}

init();
