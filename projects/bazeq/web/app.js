import {
  PGSCValue,
  decomposePGSC,
  composePGSC,
  formatPGSC,
  parsePGSC,
  parseEqFilename,
  parseBazarIni,
  serializeBazarIni,
  parseBazarLog,
  analyzeSalesLog,
  mergeTraderLists,
  computeArbitrageDiff,
  createSampleWorkspace,
} from './engine.js';

let workspace = createSampleWorkspace();
let activeTraderId = workspace.traders[0]?.id || null;
let activeLogId = workspace.logs[0]?.id || null;
let clipboardRows = [];
let selectedIndices = new Set();

// --- Helpers ---
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPGSCHtml(copper, { showZero = true, showPlus = false } = {}) {
  const n = Math.trunc(Number(copper) || 0);
  if (n === 0) {
    return showZero ? `<span class="pgsc"><span class="coin-c">0c</span></span>` : '';
  }
  const { sign, p, g, s, c } = decomposePGSC(n);
  const parts = [];
  if (p) parts.push(`<span class="coin-p">${p.toLocaleString()}p</span>`);
  if (g) parts.push(`<span class="coin-g">${g}g</span>`);
  if (s) parts.push(`<span class="coin-s">${s}s</span>`);
  if (c) parts.push(`<span class="coin-c">${c}c</span>`);
  const prefix = sign < 0 ? '<span>−</span>' : showPlus ? '<span>+</span>' : '';
  return `<span class="pgsc">${prefix}${parts.join('')}</span>`;
}

function getActiveTrader() {
  return workspace.traders.find((t) => t.id === activeTraderId) || workspace.traders[0] || null;
}

function getActiveLog() {
  return workspace.logs.find((l) => l.id === activeLogId) || workspace.logs[0] || null;
}

function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
      panels.forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
      if (target === 'merge') renderMergeAndArbitrage();
      if (target === 'logs') renderLogs();
    });
  });
}

// --- Drag & Drop / File Upload ---
async function handleLoadedFiles(fileList) {
  let loadedTraders = 0;
  let loadedLogs = 0;

  for (const file of fileList) {
    const text = await file.text();
    const meta = parseEqFilename(file.name);
    const isLog =
      meta.type === 'log' ||
      (meta.type === 'unknown' && /purchased\s+\d+\s+.+\s+for\s+\(/i.test(text));

    if (isLog) {
      const parsed = parseBazarLog(text, meta);
      const id = `${parsed.server}:${parsed.player}`;
      const record = { id, ...parsed };
      const existingIdx = workspace.logs.findIndex((l) => l.id === id);
      if (existingIdx >= 0) workspace.logs[existingIdx] = record;
      else workspace.logs.push(record);
      activeLogId = id;
      loadedLogs++;
    } else {
      const parsed = parseBazarIni(text, meta);
      const id = `${parsed.server}:${parsed.player}`;
      const record = { id, ...parsed, dirty: false };
      const existingIdx = workspace.traders.findIndex((t) => t.id === id);
      if (existingIdx >= 0) workspace.traders[existingIdx] = record;
      else workspace.traders.push(record);
      activeTraderId = id;
      loadedTraders++;
    }
  }

  selectedIndices.clear();
  renderTraderSelect();
  renderTraderTable();
  renderMergeAndArbitrage();
  renderLogSelect();
  renderLogs();

  if (loadedLogs > 0 && loadedTraders === 0) {
    document.querySelector('.tab-btn[data-tab="logs"]').click();
  }
  showToast(`Loaded ${loadedTraders} trader .ini file(s) and ${loadedLogs} bazaar log(s)`);
}

function initFileLoader() {
  const dropzone = document.getElementById('file-dropzone');
  const input = document.getElementById('file-input');

  input.addEventListener('change', (e) => {
    if (e.target.files?.length) handleLoadedFiles(e.target.files);
    e.target.value = '';
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer?.files?.length) handleLoadedFiles(e.dataTransfer.files);
  });

  document.getElementById('btn-reset-demo').addEventListener('click', () => {
    workspace = createSampleWorkspace();
    activeTraderId = workspace.traders[0].id;
    activeLogId = workspace.logs[0].id;
    selectedIndices.clear();
    renderTraderSelect();
    renderTraderTable();
    renderMergeAndArbitrage();
    renderLogSelect();
    renderLogs();
    showToast('Restored Kaelen (Veeshan) & Thorn (Tunare) sample data');
  });
}

// --- Tab 1: Trader Price Table ---
function renderTraderSelect() {
  const sel = document.getElementById('trader-select');
  sel.innerHTML = workspace.traders
    .map(
      (t) =>
        `<option value="${escapeHTML(t.id)}">${escapeHTML(t.player)} — ${escapeHTML(t.server)} (${t.items.length})${t.dirty ? ' *' : ''}</option>`
    )
    .join('');
  if (activeTraderId) sel.value = activeTraderId;
}

function renderTraderTable() {
  const trader = getActiveTrader();
  if (!trader) return;

  const sub = document.getElementById('trader-file-subtitle');
  sub.innerHTML = `${escapeHTML(trader.filename)} ${trader.dirty ? '<span class="badge badge-dirty">Unsaved changes</span>' : '<span class="badge">Synced</span>'}`;

  const totalCopper = trader.items.reduce((s, r) => s + (r.copper || 0), 0);
  const priced = trader.items.filter((r) => r.copper > 0);
  const avgCopper = priced.length ? Math.trunc(totalCopper / priced.length) : 0;
  const highest = priced.reduce((best, r) => (!best || r.copper > best.copper ? r : best), null);

  document.getElementById('trader-kpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Listed Items</div>
      <div class="kpi-value">${trader.items.length}</div>
      <div class="kpi-sub">${priced.length} priced &gt; 0c</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Catalog Value</div>
      <div class="kpi-value">${renderPGSCHtml(totalCopper)}</div>
      <div class="kpi-sub">${totalCopper.toLocaleString()} copper</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Average Asking Price</div>
      <div class="kpi-value">${renderPGSCHtml(avgCopper)}</div>
      <div class="kpi-sub">across ${priced.length} items</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Highest Ticket Item</div>
      <div class="kpi-value" style="font-size:1.1rem;">${highest ? escapeHTML(highest.item) : '—'}</div>
      <div class="kpi-sub">${highest ? formatPGSC(highest.copper, { showZero: true }) : '0c'}</div>
    </div>
  `;

  const query = document.getElementById('trader-search').value.trim().toLowerCase();
  const sortBy = document.getElementById('trader-sort').value;

  const indexed = trader.items
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => !query || row.item.toLowerCase().includes(query));

  if (sortBy === 'price-desc') {
    indexed.sort((a, b) => b.row.copper - a.row.copper || a.row.item.localeCompare(b.row.item));
  } else if (sortBy === 'price-asc') {
    indexed.sort((a, b) => a.row.copper - b.row.copper || a.row.item.localeCompare(b.row.item));
  } else {
    indexed.sort((a, b) => a.row.item.localeCompare(b.row.item));
  }

  const tbody = document.getElementById('trader-tbody');
  if (indexed.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:1.5rem;">No items match your filter. Click "+ Add Item" to add a ware.</td></tr>`;
  } else {
    tbody.innerHTML = indexed
      .map(
        ({ row, idx }) => `
        <tr data-idx="${idx}">
          <td><input type="checkbox" class="row-check" data-idx="${idx}" ${selectedIndices.has(idx) ? 'checked' : ''} /></td>
          <td>
            <input type="text" class="inline-edit item-edit" data-idx="${idx}" value="${escapeHTML(row.item)}" placeholder="Item name" />
          </td>
          <td class="num">
            <input type="text" class="inline-edit price-edit" data-idx="${idx}" value="${escapeHTML(formatPGSC(row.copper, { showZero: true }))}" title="Enter PGSC (e.g. 250p5g) or raw copper" />
          </td>
          <td class="num">${renderPGSCHtml(row.copper)}</td>
          <td class="num" style="color:var(--text-muted);">${row.copper.toLocaleString()}</td>
          <td>
            <button type="button" class="btn btn-sm btn-danger" data-delete-idx="${idx}">Remove</button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  document.getElementById('clip-count').textContent = String(clipboardRows.length);
  renderTraderSelect();
}

function initTraderActions() {
  document.getElementById('trader-select').addEventListener('change', (e) => {
    activeTraderId = e.target.value;
    selectedIndices.clear();
    renderTraderTable();
  });

  document.getElementById('trader-search').addEventListener('input', renderTraderTable);
  document.getElementById('trader-sort').addEventListener('change', renderTraderTable);

  document.getElementById('trader-select-all').addEventListener('change', (e) => {
    const trader = getActiveTrader();
    if (!trader) return;
    selectedIndices.clear();
    if (e.target.checked) {
      trader.items.forEach((_, idx) => selectedIndices.add(idx));
    }
    renderTraderTable();
  });

  const tbody = document.getElementById('trader-tbody');
  tbody.addEventListener('change', (e) => {
    const trader = getActiveTrader();
    if (!trader) return;

    if (e.target.classList.contains('row-check')) {
      const idx = Number(e.target.dataset.idx);
      if (e.target.checked) selectedIndices.add(idx);
      else selectedIndices.delete(idx);
      return;
    }

    if (e.target.classList.contains('item-edit')) {
      const idx = Number(e.target.dataset.idx);
      trader.items[idx].item = e.target.value.trim();
      trader.dirty = true;
      renderTraderTable();
      return;
    }

    if (e.target.classList.contains('price-edit')) {
      const idx = Number(e.target.dataset.idx);
      try {
        const copper = Math.max(0, parsePGSC(e.target.value));
        trader.items[idx].copper = copper;
        trader.dirty = true;
        e.target.classList.remove('invalid');
        renderTraderTable();
      } catch {
        e.target.classList.add('invalid');
        showToast(`Invalid PGSC price: "${e.target.value}" (try e.g. 250p, 12p5g, or 50000)`);
      }
    }
  });

  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-delete-idx]');
    if (!btn) return;
    const trader = getActiveTrader();
    if (!trader) return;
    const idx = Number(btn.dataset.deleteIdx);
    const removed = trader.items.splice(idx, 1)[0];
    trader.dirty = true;
    selectedIndices.clear();
    renderTraderTable();
    showToast(`Removed "${removed?.item || 'item'}"`);
  });

  document.getElementById('btn-add-item').addEventListener('click', () => {
    const trader = getActiveTrader();
    if (!trader) return;
    trader.items.unshift({ item: 'New Bazaar Item', copper: 10000 });
    trader.dirty = true;
    selectedIndices.clear();
    renderTraderTable();
    showToast('Added new item row (10p default)');
  });

  document.getElementById('btn-copy-selected').addEventListener('click', () => {
    const trader = getActiveTrader();
    if (!trader) return;
    const picks = [...selectedIndices]
      .sort((a, b) => a - b)
      .map((i) => trader.items[i])
      .filter(Boolean)
      .map((r) => ({ item: r.item, copper: r.copper }));
    if (picks.length === 0) {
      showToast('Select one or more rows first.');
      return;
    }
    clipboardRows = picks;
    document.getElementById('clip-count').textContent = String(clipboardRows.length);
    showToast(`Copied ${picks.length} item(s) to BazEQ clipboard`);
  });

  document.getElementById('btn-paste-clipboard').addEventListener('click', () => {
    const trader = getActiveTrader();
    if (!trader || clipboardRows.length === 0) {
      showToast('Clipboard is empty. Copy rows from a trader or sales log first.');
      return;
    }
    let updated = 0;
    let added = 0;
    for (const row of clipboardRows) {
      const existing = trader.items.find((r) => r.item.toLowerCase() === row.item.toLowerCase());
      if (existing) {
        existing.copper = row.copper;
        updated++;
      } else {
        trader.items.push({ item: row.item, copper: row.copper });
        added++;
      }
    }
    trader.dirty = true;
    renderTraderTable();
    showToast(`Pasted into ${trader.player}: ${added} added, ${updated} updated`);
  });

  document.getElementById('btn-delete-selected').addEventListener('click', () => {
    const trader = getActiveTrader();
    if (!trader || selectedIndices.size === 0) {
      showToast('No rows selected.');
      return;
    }
    const count = selectedIndices.size;
    trader.items = trader.items.filter((_, idx) => !selectedIndices.has(idx));
    selectedIndices.clear();
    trader.dirty = true;
    renderTraderTable();
    showToast(`Deleted ${count} selected row(s)`);
  });

  document.getElementById('btn-new-trader').addEventListener('click', () => {
    const name = window.prompt('Trader character name (e.g. Alistair):', 'Alistair');
    if (!name || !name.trim()) return;
    const server = window.prompt('EverQuest server name (e.g. CazicThule):', 'Veeshan');
    if (!server || !server.trim()) return;
    const cleanPlayer = name.trim().replace(/\s+/g, '');
    const cleanServer = server.trim().replace(/\s+/g, '');
    const id = `${cleanServer}:${cleanPlayer}`;
    if (workspace.traders.some((t) => t.id === id)) {
      activeTraderId = id;
      renderTraderTable();
      showToast(`Switched to existing trader ${cleanPlayer} (${cleanServer})`);
      return;
    }
    workspace.traders.push({
      id,
      player: cleanPlayer,
      server: cleanServer,
      filename: `BZR_${cleanPlayer}_${cleanServer}.ini`,
      section: '[ItemToSell]',
      items: [],
      errors: [],
      dirty: true,
    });
    activeTraderId = id;
    selectedIndices.clear();
    renderTraderTable();
    showToast(`Created BZR_${cleanPlayer}_${cleanServer}.ini`);
  });

  document.getElementById('btn-export-ini').addEventListener('click', () => {
    const trader = getActiveTrader();
    if (!trader) return;
    const content = serializeBazarIni(trader.items);
    trader.dirty = false;
    downloadFile(trader.filename, content);
    renderTraderTable();
    showToast(`Exported ${trader.filename}`);
  });
}

// --- Tab 2: Merge & Arbitrage ---
function renderMergeAndArbitrage() {
  const diffs = computeArbitrageDiff(workspace.traders);
  const arbBody = document.getElementById('arbitrage-tbody');

  if (diffs.length === 0) {
    arbBody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:1.5rem;">Need overlapping items across 2+ traders to calculate arbitrage spreads.</td></tr>`;
  } else {
    arbBody.innerHTML = diffs
      .map(
        (d) => `
        <tr>
          <td><strong>${escapeHTML(d.item)}</strong></td>
          <td>
            ${renderPGSCHtml(d.low.copper)}
            <div style="font-size:0.74rem; color:var(--text-muted);">${escapeHTML(d.low.label)}</div>
          </td>
          <td>
            ${renderPGSCHtml(d.high.copper)}
            <div style="font-size:0.74rem; color:var(--text-muted);">${escapeHTML(d.high.label)}</div>
          </td>
          <td class="num">
            ${d.spreadCopper > 0 ? `<span class="badge badge-spread">+${formatPGSC(d.spreadCopper, { showZero: true })} (${d.spreadPct}%)</span>` : '<span style="color:var(--text-dim);">Parity</span>'}
          </td>
        </tr>
      `
      )
      .join('');
  }

  const strategy = document.getElementById('merge-strategy').value;
  const merged = mergeTraderLists(workspace.traders, { strategy });
  const mergeBody = document.getElementById('merge-tbody');

  mergeBody.innerHTML = merged
    .map(
      (m) => `
      <tr>
        <td>${escapeHTML(m.item)}</td>
        <td class="num">${m.sourceCount}</td>
        <td class="num">${renderPGSCHtml(m.copper)}</td>
        <td class="num" style="color:var(--text-muted);">${m.copper.toLocaleString()}</td>
      </tr>
    `
    )
    .join('');
}

function initMergeActions() {
  document.getElementById('merge-strategy').addEventListener('change', renderMergeAndArbitrage);

  document.getElementById('btn-apply-merge').addEventListener('click', () => {
    const strategy = document.getElementById('merge-strategy').value;
    const merged = mergeTraderLists(workspace.traders, { strategy });
    for (const trader of workspace.traders) {
      trader.items = merged.map((m) => ({ item: m.item, copper: m.copper }));
      trader.dirty = true;
    }
    renderTraderTable();
    renderMergeAndArbitrage();
    showToast(`Applied ${strategy} merge (${merged.length} items) across all ${workspace.traders.length} traders`);
  });

  document.getElementById('btn-export-merged').addEventListener('click', () => {
    const strategy = document.getElementById('merge-strategy').value;
    const merged = mergeTraderLists(workspace.traders, { strategy });
    downloadFile(`BZR_Merged_${strategy}.ini`, serializeBazarIni(merged));
    showToast(`Exported BZR_Merged_${strategy}.ini`);
  });
}

// --- Tab 3: Sales Log Analytics ---
function renderLogSelect() {
  const sel = document.getElementById('log-select');
  sel.innerHTML = workspace.logs
    .map(
      (l) =>
        `<option value="${escapeHTML(l.id)}">${escapeHTML(l.player)} — ${escapeHTML(l.server)} (${l.sales.length} sales)</option>`
    )
    .join('');
  if (activeLogId) sel.value = activeLogId;
}

function renderTimelineSVG(timeline) {
  if (!timeline.length) {
    return '<p style="color:var(--text-muted); font-size:0.85rem;">No dated sales found in log.</p>';
  }
  const w = 720;
  const h = 190;
  const padL = 62;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxRev = Math.max(...timeline.map((d) => d.revenueCopper), 1);

  const barStep = plotW / timeline.length;
  const barW = Math.min(54, Math.max(18, barStep * 0.56));

  const grid = [0, 0.5, 1]
    .map((f) => {
      const y = padT + plotH * (1 - f);
      const val = Math.trunc(maxRev * f);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="rgba(243,230,200,0.12)" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#aba092" font-size="10" font-family="Consolas, monospace">${formatPGSC(val, { showZero: true })}</text>
      `;
    })
    .join('');

  const bars = timeline
    .map((d, i) => {
      const cx = padL + barStep * i + barStep / 2;
      const bh = Math.max(3, (d.revenueCopper / maxRev) * plotH);
      const x = cx - barW / 2;
      const y = padT + plotH - bh;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="url(#goldBar)" />
          <text x="${cx.toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="#f3e6c8" font-size="10" font-family="Consolas, monospace">${formatPGSC(d.revenueCopper, { showZero: true })}</text>
          <text x="${cx.toFixed(1)}" y="${h - 12}" text-anchor="middle" fill="#aba092" font-size="10" font-family="Consolas, monospace">${d.day.slice(5)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily Bazaar Revenue Chart">
      <defs>
        <linearGradient id="goldBar" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f0c975" />
          <stop offset="100%" stop-color="#9c7429" />
        </linearGradient>
      </defs>
      ${grid}
      ${bars}
    </svg>
  `;
}

function renderLogs() {
  const log = getActiveLog();
  if (!log) return;

  document.getElementById('log-file-subtitle').textContent = log.filename;
  const stats = analyzeSalesLog(log);

  document.getElementById('log-kpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Revenue</div>
      <div class="kpi-value">${renderPGSCHtml(stats.totalRevenueCopper)}</div>
      <div class="kpi-sub">${stats.totalRevenueCopper.toLocaleString()} copper</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Sales &amp; Units</div>
      <div class="kpi-value">${stats.transactionCount}</div>
      <div class="kpi-sub">${stats.totalUnitsSold} total units sold</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Average Order</div>
      <div class="kpi-value">${renderPGSCHtml(stats.avgSaleCopper)}</div>
      <div class="kpi-sub">${stats.uniqueBuyers} unique buyers</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Browse Conversion</div>
      <div class="kpi-value">${stats.conversionPct !== null ? `${stats.conversionPct}%` : '—'}</div>
      <div class="kpi-sub">${stats.browseCount} browses (${stats.uniqueBrowsers} shoppers)</div>
    </div>
  `;

  document.getElementById('log-timeline-chart').innerHTML = renderTimelineSVG(stats.timeline);

  document.getElementById('log-top-items').innerHTML = stats.topItems
    .slice(0, 8)
    .map(
      (it) => `
      <tr>
        <td>${escapeHTML(it.item)}</td>
        <td class="num">${it.units}</td>
        <td class="num">${renderPGSCHtml(it.avgUnitCopper)}</td>
        <td class="num">${renderPGSCHtml(it.revenueCopper)}</td>
      </tr>
    `
    )
    .join('');

  document.getElementById('log-top-buyers').innerHTML = stats.topBuyers
    .slice(0, 8)
    .map(
      (b) => `
      <tr>
        <td><strong>${escapeHTML(b.buyer)}</strong></td>
        <td class="num">${b.transactions}</td>
        <td class="num">${b.units}</td>
        <td class="num">${renderPGSCHtml(b.spentCopper)}</td>
      </tr>
    `
    )
    .join('');

  const q = document.getElementById('log-search').value.trim().toLowerCase();
  const filtered = log.sales.filter(
    (s) => !q || s.buyer.toLowerCase().includes(q) || s.item.toLowerCase().includes(q)
  );

  document.getElementById('log-tbody').innerHTML = filtered
    .map(
      (s, idx) => `
      <tr>
        <td style="font-family:var(--font-mono); font-size:0.78rem; color:var(--text-muted);">${escapeHTML(s.dateText)}</td>
        <td><strong>${escapeHTML(s.buyer)}</strong></td>
        <td>${escapeHTML(s.item)}</td>
        <td class="num">${renderPGSCHtml(s.unitCopper)}</td>
        <td class="num">${s.qty}</td>
        <td class="num">${renderPGSCHtml(s.totalCopper)}</td>
        <td>
          <button type="button" class="btn btn-sm" data-send-sale="${idx}">Send → Trader</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function initLogActions() {
  document.getElementById('log-select').addEventListener('change', (e) => {
    activeLogId = e.target.value;
    renderLogs();
  });
  document.getElementById('log-search').addEventListener('input', renderLogs);

  document.getElementById('log-tbody').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-send-sale]');
    if (!btn) return;
    const log = getActiveLog();
    const q = document.getElementById('log-search').value.trim().toLowerCase();
    const filtered = log.sales.filter(
      (s) => !q || s.buyer.toLowerCase().includes(q) || s.item.toLowerCase().includes(q)
    );
    const sale = filtered[Number(btn.dataset.sendSale)];
    const trader = getActiveTrader();
    if (!sale || !trader) return;

    const existing = trader.items.find((r) => r.item.toLowerCase() === sale.item.toLowerCase());
    if (existing) existing.copper = sale.unitCopper;
    else trader.items.unshift({ item: sale.item, copper: sale.unitCopper });
    trader.dirty = true;
    renderTraderTable();
    showToast(`Copied "${sale.item}" (${formatPGSC(sale.unitCopper, { showZero: true })}) → ${trader.player}`);
  });
}

// --- Tab 4: Standalone PGSC Converter ---
function syncConverterFromCopper(copper, source) {
  const safe = Math.max(0, Math.trunc(Number(copper) || 0));
  const { p, g, s, c } = decomposePGSC(safe);

  if (source !== 'str') {
    document.getElementById('conv-pgsc-str').value = formatPGSC(safe, { showZero: true });
  }
  if (source !== 'copper') {
    document.getElementById('conv-copper').value = String(safe);
  }
  if (source !== 'parts') {
    document.getElementById('conv-p').value = String(p);
    document.getElementById('conv-g').value = String(g);
    document.getElementById('conv-s').value = String(s);
    document.getElementById('conv-c').value = String(c);
  }

  const legacyStr = formatPGSC(safe);
  document.getElementById('conv-summary').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Formatted Display</div>
      <div class="kpi-value">${renderPGSCHtml(safe)}</div>
      <div class="kpi-sub">PGSCValue.toString() → "${escapeHTML(legacyStr)}"</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Platinum Equivalent</div>
      <div class="kpi-value">${(safe / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 })}p</div>
      <div class="kpi-sub">1p = 1,000 copper</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gold Equivalent</div>
      <div class="kpi-value">${(safe / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}g</div>
      <div class="kpi-sub">1g = 100 copper</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">BZR_*.ini Value</div>
      <div class="kpi-value">${safe.toLocaleString()}</div>
      <div class="kpi-sub">ItemName=${safe}</div>
    </div>
  `;
}

function updateArith() {
  const aRaw = document.getElementById('arith-a').value;
  const bRaw = document.getElementById('arith-b').value;
  const op = document.getElementById('arith-op').value;
  const out = document.getElementById('arith-out');

  try {
    const a = new PGSCValue(aRaw);
    let res;
    if (op === 'add') res = a.add(bRaw);
    else if (op === 'sub') res = a.subtract(bRaw);
    else if (op === 'mul') res = a.multiply(Number(bRaw));
    else res = a.divide(Number(bRaw));

    out.innerHTML = `${renderPGSCHtml(res.intValue())} <span style="color:var(--text-muted); font-size:0.8rem;">(${res.intValue().toLocaleString()}c)</span>`;
  } catch (err) {
    out.textContent = `Error: ${err.message}`;
  }
}

function initConverter() {
  const strEl = document.getElementById('conv-pgsc-str');
  const copEl = document.getElementById('conv-copper');
  const partIds = ['conv-p', 'conv-g', 'conv-s', 'conv-c'];

  strEl.addEventListener('input', () => {
    try {
      const c = parsePGSC(strEl.value);
      strEl.classList.remove('invalid');
      syncConverterFromCopper(c, 'str');
    } catch {
      strEl.classList.add('invalid');
    }
  });

  copEl.addEventListener('input', () => {
    syncConverterFromCopper(Number(copEl.value) || 0, 'copper');
  });

  for (const id of partIds) {
    document.getElementById(id).addEventListener('input', () => {
      const total = composePGSC({
        p: Number(document.getElementById('conv-p').value) || 0,
        g: Number(document.getElementById('conv-g').value) || 0,
        s: Number(document.getElementById('conv-s').value) || 0,
        c: Number(document.getElementById('conv-c').value) || 0,
      });
      syncConverterFromCopper(total, 'parts');
    });
  }

  document.querySelectorAll('button[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      syncConverterFromCopper(parsePGSC(btn.dataset.preset), 'preset');
    });
  });

  ['arith-a', 'arith-b', 'arith-op'].forEach((id) => {
    document.getElementById(id).addEventListener('input', updateArith);
    document.getElementById(id).addEventListener('change', updateArith);
  });

  syncConverterFromCopper(125425, 'init');
  updateArith();
}

// --- Bootstrap ---
initTabs();
initFileLoader();
renderTraderSelect();
renderTraderTable();
initTraderActions();
renderMergeAndArbitrage();
initMergeActions();
renderLogSelect();
renderLogs();
initLogActions();
initConverter();
