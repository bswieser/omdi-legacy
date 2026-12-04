import {
  DESCipher,
  DateParser,
  GUID,
  GenealogyTree,
  KeyUtil,
  NumberScanner,
  PortfolioDB,
  SOLIUM_FIXTURES,
  SunAudioCodec,
  UUCoder,
  VestCalc,
  XMLReader,
  XMLUtil,
  XMLWriter,
  bytesToHex,
  hexToBytes,
} from "./utils_engine.js";

const $ = (id) => document.getElementById(id);

// =============================================================================
// Tab Navigation
// =============================================================================
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// =============================================================================
// TAB 1: SOLIUM VESTCALC
// =============================================================================
const vcPreset = $("vc-preset");
const vcInput = $("vc-input");
const vcAsof = $("vc-asof");
const vcMarket = $("vc-market");
const vcTableBody = $("vc-results-table").querySelector("tbody");
const vcCsvOut = $("vc-csv-out");
const vcError = $("vc-error");
const vcBadge = $("vc-match-badge");

for (const [key, meta] of Object.entries(SOLIUM_FIXTURES)) {
  const opt = document.createElement("option");
  opt.value = key;
  opt.textContent = `${key} — ${meta.label}`;
  vcPreset.appendChild(opt);
}

function loadSoliumFixture(name) {
  const fx = SOLIUM_FIXTURES[name];
  if (!fx) return;
  vcInput.value = fx.text;
  const lines = fx.text.trim().split(/\r?\n/);
  const footer = lines[lines.length - 1].split(",");
  vcAsof.value = footer[0].trim();
  vcMarket.value = footer[1].trim();
  runVestCalc();
}

function syncFooterFromInputs() {
  const lines = vcInput.value.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2) {
    lines[lines.length - 1] = `${vcAsof.value},${Number(vcMarket.value).toFixed(2)}`;
    vcInput.value = lines.join("\n");
  }
}

function runVestCalc() {
  vcError.classList.add("hidden");
  try {
    const vc = VestCalc.parse(vcInput.value);
    const results = vc.calculate();
    const csv = vc.calculateCsv();
    vcTableBody.innerHTML = results
      .map((r) => {
        const total = (r.vestedGain + r.saleGain).toFixed(2);
        return `<tr>
          <td><strong>${r.uid}</strong></td>
          <td class="num">${r.vestedFormatted}</td>
          <td class="num">${r.saleFormatted}</td>
          <td class="num"><strong>${total}</strong></td>
        </tr>`;
      })
      .join("");
    vcCsvOut.textContent = csv;

    const currentPreset = SOLIUM_FIXTURES[vcPreset.value];
    if (currentPreset && vcInput.value.trim() === currentPreset.text.trim()) {
      const ok = csv === currentPreset.expected;
      vcBadge.textContent = ok ? "EXACT FIXTURE MATCH" : "MISMATCH";
      vcBadge.className = `badge ${ok ? "ok" : "err"}`;
    } else {
      vcBadge.textContent = `${results.length} Employee${results.length === 1 ? "" : "s"}`;
      vcBadge.className = "badge";
    }
  } catch (err) {
    vcError.textContent = err.message;
    vcError.classList.remove("hidden");
    vcBadge.textContent = "Error";
    vcBadge.className = "badge err";
  }
}

vcPreset.addEventListener("change", () => loadSoliumFixture(vcPreset.value));
$("vc-run").addEventListener("click", runVestCalc);
vcAsof.addEventListener("change", () => { syncFooterFromInputs(); runVestCalc(); });
vcMarket.addEventListener("change", () => { syncFooterFromInputs(); runVestCalc(); });

$("vc-add-ev").addEventListener("click", () => {
  const type = $("vc-ev-type").value;
  const uid = $("vc-ev-uid").value.trim() || "001B";
  const date = $("vc-ev-date").value.trim() || "20130601";
  const a1 = $("vc-ev-arg1").value.trim() || "100";
  const a2 = $("vc-ev-arg2").value.trim() || "0.50";
  const row = type === "PERF" ? `PERF,${uid},${date},${a1}` : `${type},${uid},${date},${a1},${a2}`;
  const lines = vcInput.value.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return;
  const count = Number.parseInt(lines[0], 10) || 0;
  lines[0] = String(count + 1);
  lines.splice(lines.length - 1, 0, row);
  vcInput.value = lines.join("\n");
  runVestCalc();
});

$("vc-verify-all").addEventListener("click", () => {
  const box = $("vc-suite-box");
  const out = $("vc-suite-results");
  box.classList.remove("hidden");
  out.innerHTML = Object.entries(SOLIUM_FIXTURES)
    .map(([name, meta]) => {
      const actual = VestCalc.parse(meta.text).calculateCsv();
      const pass = actual === meta.expected;
      return `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border);font-size:0.8rem">
        <span><code>${name}</code> &mdash; ${meta.label}</span>
        <span class="badge ${pass ? "ok" : "err"}">${pass ? "PASS" : "FAIL"}</span>
      </div>`;
    })
    .join("");
});

loadSoliumFixture("input3.test");
vcPreset.value = "input3.test";

// =============================================================================
// TAB 2: GENEALOGY TREE STUDIO
// =============================================================================
let genTree = GenealogyTree.sampleTree();
let selectedPartnerId = "100";

function computeTreeLayout(root) {
  const levels = [];
  for (const { node, depth } of root.iterBfs()) {
    while (levels.length <= depth) levels.push([]);
    levels[depth].push(node);
  }
  const positions = new Map();
  const width = 840;
  const levelH = Math.min(108, 340 / Math.max(1, levels.length));
  levels.forEach((lvl, d) => {
    const gap = width / (lvl.length + 1);
    lvl.forEach((node, i) => {
      positions.set(node.userId, { x: gap * (i + 1), y: 48 + d * levelH, depth: d });
    });
  });
  return positions;
}

function renderGenealogy() {
  const svg = $("gen-svg");
  const positions = computeTreeLayout(genTree.root);
  const allNodes = genTree.root.iterBfs().map((x) => x.node);

  // Edges
  let markup = "";
  for (const node of allNodes) {
    if (node.parent) {
      const pPos = positions.get(node.parent.userId);
      const cPos = positions.get(node.userId);
      const midY = (pPos.y + cPos.y) / 2;
      markup += `<path d="M ${pPos.x} ${pPos.y + 24} C ${pPos.x} ${midY}, ${cPos.x} ${midY}, ${cPos.x} ${cPos.y - 24}" fill="none" stroke="#385080" stroke-width="2"/>`;
    }
  }

  // Nodes
  for (const node of allNodes) {
    const { x, y } = positions.get(node.userId);
    const isSel = node.userId === selectedPartnerId;
    const stroke = isSel ? "#38bdf8" : node.data.isDiamond ? "#a78bfa" : "#334155";
    const fill = isSel ? "#172b4d" : node.data.isDiamond ? "#1f1938" : "#121d36";
    const badge = `${node.children.length}/${node.branchLimit}`;
    const lockTag = node.data.locked ? " [L]" : "";
    const star = node.data.isDiamond ? "★ " : "";
    markup += `
      <g class="tree-node" data-uid="${node.userId}" transform="translate(${x - 54}, ${y - 24})">
        <rect width="108" height="48" rx="9" fill="${fill}" stroke="${stroke}" stroke-width="${isSel ? 2.5 : 1.5}"/>
        <text x="54" y="19" text-anchor="middle" fill="#e6edf7" font-size="12" font-weight="700">${star}${node.data.name}${lockTag}</text>
        <text x="54" y="36" text-anchor="middle" fill="#93a4c3" font-size="10" font-family="monospace">#${node.userId} &middot; ${badge}</text>
      </g>`;
  }
  svg.innerHTML = markup;
  svg.querySelectorAll(".tree-node").forEach((el) => {
    el.addEventListener("click", () => {
      selectedPartnerId = el.dataset.uid;
      renderGenealogy();
    });
  });

  // Populate dropdowns
  const opts = allNodes
    .map((n) => `<option value="${n.userId}">#${n.userId} ${n.data.name} (${n.children.length}/${n.branchLimit})</option>`)
    .join("");
  $("gen-parent-select").innerHTML = `<option value="">Auto-Balance from Root</option>${opts}`;
  $("gen-swap-a").innerHTML = opts;
  $("gen-swap-b").innerHTML = opts;
  if (allNodes.length >= 2) {
    $("gen-swap-a").value = allNodes[1].userId;
    $("gen-swap-b").value = allNodes[Math.min(2, allNodes.length - 1)].userId;
  }

  // Unplaced partners queue
  const unp = $("gen-unplaced-list");
  if (genTree.unplaced.length === 0) {
    unp.innerHTML = `<span class="muted-note">No unplaced partners in queue.</span>`;
  } else {
    unp.innerHTML = genTree.unplaced
      .map(
        (u) =>
          `<button class="chip" data-place-uid="${u.userId}">+ Place #${u.userId} ${u.name} (ref #${u.referredBy || "-"})</button>`
      )
      .join("");
    unp.querySelectorAll("[data-place-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const uid = btn.dataset.placeUid;
        const idx = genTree.unplaced.findIndex((u) => u.userId === uid);
        if (idx >= 0) {
          const p = genTree.unplaced.splice(idx, 1)[0];
          genTree.addPartner(p, null, true);
          selectedPartnerId = p.userId;
          renderGenealogy();
        }
      });
    });
  }

  renderPartnerInspector();
}

function renderPartnerInspector() {
  const node = genTree.find(selectedPartnerId) || genTree.root;
  selectedPartnerId = node.userId;
  const sales = genTree.aggregateSalesReport(node.userId);
  const refs = genTree.referralsReport(node.userId);

  $("gen-inspector").innerHTML = `
    <div class="kv-grid" style="margin-top:0">
      <div class="kv-box"><div class="k">Partner</div><div class="v">#${node.userId} ${node.data.name}</div></div>
      <div class="kv-box"><div class="k">Tier / Capacity</div><div class="v">${node.data.isDiamond ? "Diamond (6)" : "Standard (3)"} &middot; ${node.children.length}/${node.branchLimit}</div></div>
      <div class="kv-box"><div class="k">Downline Size</div><div class="v">${sales.downlineCount} members</div></div>
      <div class="kv-box"><div class="k">Aggregate Sales</div><div class="v">$${sales.totalSales.toLocaleString()}</div></div>
    </div>
    <div class="subcard">
      <h3>Aggregate Sales Report (Monthly)</h3>
      <table class="data-table">
        <thead><tr><th>Period</th><th class="num">Subtree Total</th></tr></thead>
        <tbody>
          ${sales.monthly.map((m) => `<tr><td>${m.period}</td><td class="num">$${m.total.toFixed(2)}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>
    <div class="subcard">
      <h3>Referrals Sponsored by #${node.userId} (${refs.referralCount})</h3>
      ${
        refs.referrals.length === 0
          ? `<p class="muted-note">No referrals sponsored yet.</p>`
          : `<table class="data-table">
              <thead><tr><th>ID</th><th>Name</th><th>Status</th><th class="num">Sales</th></tr></thead>
              <tbody>
                ${refs.referrals
                  .map(
                    (r) =>
                      `<tr><td>#${r.userId}</td><td>${r.name}</td><td>${r.placed ? `Placed (d=${r.depth})` : "Unplaced"}</td><td class="num">$${r.personalSales.toFixed(0)}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
      }
    </div>`;
}

$("gen-add-btn").addEventListener("click", () => {
  $("gen-error").classList.add("hidden");
  try {
    const uid = $("gen-new-id").value.trim();
    const name = $("gen-new-name").value.trim() || uid;
    const isDiamond = $("gen-new-diamond").checked;
    const parentId = $("gen-parent-select").value || null;
    const amt = Number.parseFloat($("gen-new-sales").value) || 0;
    genTree.addPartner(
      {
        userId: uid,
        name,
        isDiamond,
        referredBy: selectedPartnerId,
        sales: amt > 0 ? [{ period: "2025-02", amount: amt }] : [],
      },
      parentId,
      true
    );
    selectedPartnerId = uid;
    const nextNum = (Number.parseInt(uid, 10) || 106) + 1;
    $("gen-new-id").value = String(nextNum);
    renderGenealogy();
  } catch (err) {
    $("gen-error").textContent = err.message;
    $("gen-error").classList.remove("hidden");
  }
});

$("gen-swap-btn").addEventListener("click", () => {
  $("gen-error").classList.add("hidden");
  try {
    genTree.swap($("gen-swap-a").value, $("gen-swap-b").value);
    renderGenealogy();
  } catch (err) {
    $("gen-error").textContent = err.message;
    $("gen-error").classList.remove("hidden");
  }
});

$("gen-lock-btn").addEventListener("click", () => {
  const node = genTree.find(selectedPartnerId);
  if (node) {
    node.data.locked = !node.data.locked;
    renderGenealogy();
  }
});

$("gen-reset").addEventListener("click", () => {
  genTree = GenealogyTree.sampleTree();
  selectedPartnerId = "100";
  $("gen-error").classList.add("hidden");
  renderGenealogy();
});

renderGenealogy();

// =============================================================================
// TAB 3: CRYPTO & ENCODERS
// =============================================================================
function parseKeyOrIv(str) {
  const trimmed = str.trim();
  if (/^[0-9a-fA-F]{16}$/.test(trimmed)) return hexToBytes(trimmed);
  const bytes = new TextEncoder().encode(trimmed);
  if (bytes.length !== 8) throw new Error("Key/IV must be 8 ASCII chars or 16 hex chars");
  return bytes;
}

$("des-nist-btn").addEventListener("click", () => {
  $("des-mode").value = "ECB";
  $("des-format").value = "hex";
  $("des-key").value = "133457799BBCDFF1";
  $("des-plain").value = "0123456789ABCDEF";
  $("des-enc-btn").click();
});

$("des-enc-btn").addEventListener("click", () => {
  try {
    const key = parseKeyOrIv($("des-key").value);
    const mode = $("des-mode").value;
    const iv = mode === "CBC" ? parseKeyOrIv($("des-iv").value) : null;
    const isHex = $("des-format").value === "hex";
    const pt = isHex ? hexToBytes($("des-plain").value) : new TextEncoder().encode($("des-plain").value);
    const ct = new DESCipher(key).encrypt(pt, { mode, iv, pad: !isHex });
    $("des-cipher").value = bytesToHex(ct);
    $("des-status").textContent = `Encrypted ${pt.length} bytes -> ${ct.length} bytes (${mode})`;
  } catch (err) {
    $("des-status").textContent = `Error: ${err.message}`;
  }
});

$("des-dec-btn").addEventListener("click", () => {
  try {
    const key = parseKeyOrIv($("des-key").value);
    const mode = $("des-mode").value;
    const iv = mode === "CBC" ? parseKeyOrIv($("des-iv").value) : null;
    const isHex = $("des-format").value === "hex";
    const ct = hexToBytes($("des-cipher").value);
    const pt = new DESCipher(key).decrypt(ct, { mode, iv, unpad: !isHex });
    $("des-plain").value = isHex ? bytesToHex(pt) : new TextDecoder().decode(pt);
    $("des-status").textContent = `Decrypted ${ct.length} bytes -> ${pt.length} bytes (${mode})`;
  } catch (err) {
    $("des-status").textContent = `Error: ${err.message}`;
  }
});

// KeyUtil
function runKeyUtilPack() {
  const st = $("ku-status");
  try {
    const key = KeyUtil.makeKey($("ku-salt").value, $("ku-text").value);
    $("ku-hex").value = bytesToHex(key);
    $("ku-alpha").value = KeyUtil.keyToAlpha(key);
    st.textContent = "Packed cleanly with valid 4-bit checksum.";
    st.className = "alert ok";
  } catch (err) {
    st.textContent = err.message;
    st.className = "alert error";
  }
}

$("ku-pack-btn").addEventListener("click", runKeyUtilPack);
$("ku-salt-btn").addEventListener("click", () => {
  $("ku-salt").value = KeyUtil.makeSalt();
  runKeyUtilPack();
});
$("ku-unpack-btn").addEventListener("click", () => {
  const st = $("ku-status");
  try {
    const alpha = $("ku-alpha").value.trim();
    const key = alpha.length === 11 ? KeyUtil.alphaToKey(alpha) : hexToBytes($("ku-hex").value);
    const { salt, text } = KeyUtil.breakKey(key);
    $("ku-salt").value = salt;
    $("ku-text").value = text;
    $("ku-hex").value = bytesToHex(key);
    $("ku-alpha").value = KeyUtil.keyToAlpha(key);
    st.textContent = `Checksum VALID -> salt="${salt}", text="${text}"`;
    st.className = "alert ok";
  } catch (err) {
    st.textContent = err.message;
    st.className = "alert error";
  }
});

// UUCoder
function runUuEncode() {
  const raw = new TextEncoder().encode($("uu-plain").value);
  $("uu-encoded").value = UUCoder.encode(raw);
  $("uu-status").textContent = `Encoded ${raw.length} bytes into ${$("uu-encoded").value.split("\n").length - 1} lines.`;
}
$("uu-enc-btn").addEventListener("click", runUuEncode);
$("uu-dec-btn").addEventListener("click", () => {
  try {
    const dec = UUCoder.decode($("uu-encoded").value);
    $("uu-plain").value = new TextDecoder().decode(dec);
    $("uu-status").textContent = `Decoded ${dec.length} bytes cleanly.`;
  } catch (err) {
    $("uu-status").textContent = `Decode error: ${err.message}`;
  }
});

// Sun .au mu-law Synthesizer
let lastAuBytes = null;
function renderSunAudio() {
  const freqHz = Number($("au-freq").value);
  const durationS = Number($("au-dur").value);
  const waveform = $("au-wave").value;
  $("au-freq-val").textContent = String(freqHz);
  $("au-dur-val").textContent = durationS.toFixed(1);

  lastAuBytes = SunAudioCodec.synthesizeToneAu({ freqHz, durationS, waveform, sampleRate: 8000 });
  const info = SunAudioCodec.decodeAu(lastAuBytes);
  $("au-header-out").textContent =
    `Header (28B): ${bytesToHex(lastAuBytes.subarray(0, 28))}\n` +
    `Magic: "${info.magic}" | Format: ${info.dataFormat} (MULAW_8) | Rate: ${info.sampleRate} Hz | Payload: ${info.dataSize} B (${info.durationS.toFixed(2)}s)`;

  // Draw waveform oscilloscope
  const canvas = $("au-canvas");
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#080d1a";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#1e293b";
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  const samples = info.floatSamples;
  const windowSamples = Math.min(samples.length, 320);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < windowSamples; i++) {
    const x = (i / Math.max(1, windowSamples - 1)) * w;
    const y = h / 2 - samples[i] * (h * 0.42);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

["au-freq", "au-dur", "au-wave"].forEach((id) => $(id).addEventListener("input", renderSunAudio));

$("au-play-btn").addEventListener("click", () => {
  if (!lastAuBytes) renderSunAudio();
  const info = SunAudioCodec.decodeAu(lastAuBytes);
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const buf = ctx.createBuffer(1, info.floatSamples.length, info.sampleRate);
  buf.copyToChannel(info.floatSamples, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
});

$("au-download-btn").addEventListener("click", () => {
  if (!lastAuBytes) renderSunAudio();
  const blob = new Blob([lastAuBytes], { type: "audio/basic" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `omdi_${$("au-wave").value}_${$("au-freq").value}hz.au`;
  a.click();
  URL.revokeObjectURL(url);
});

$("des-enc-btn").click();
runKeyUtilPack();
runUuEncode();
renderSunAudio();

// =============================================================================
// TAB 4: DATE, XML & GUID PARSERS
// =============================================================================
const dpSamples = [
  "5-MAR-1968",
  "3/5/1968",
  "1968/03/05",
  "2004-12-08 1am",
  "2004-12-08 12:01am",
  "2004-12-08 6:01:02 pm",
  "2004-12-08 13:30:15",
];
$("dp-presets").innerHTML = dpSamples.map((s) => `<button class="chip" data-dp="${s}">${s}</button>`).join("");
$("dp-presets").querySelectorAll("[data-dp]").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("dp-input").value = btn.dataset.dp;
    runDateParser();
  });
});

function runDateParser() {
  try {
    const val = DateParser.parse($("dp-input").value);
    const iso = DateParser.toIso(val);
    $("dp-output").innerHTML = `
      <div class="kv-box"><div class="k">Long Date</div><div class="v">${val}</div></div>
      <div class="kv-box"><div class="k">ISO-8601</div><div class="v">${iso}</div></div>
      <div class="kv-box"><div class="k">Status</div><div class="v" style="color:#86efac">VALID</div></div>`;
  } catch (err) {
    $("dp-output").innerHTML = `<div class="alert error" style="grid-column:1/-1">${err.message}</div>`;
  }
}
$("dp-run").addEventListener("click", runDateParser);
runDateParser();

// GUID
function showGuid(g) {
  const d = g.decode();
  $("guid-hex").value = d.hex;
  $("guid-output").innerHTML = `
    <div class="kv-box"><div class="k">IPv4 (Bytes 0..3)</div><div class="v">${d.ip}</div></div>
    <div class="kv-box"><div class="k">Epoch ms (Bytes 4..11)</div><div class="v">${d.timestampMs}</div></div>
    <div class="kv-box"><div class="k">UTC ISO</div><div class="v">${d.isoUtc || "n/a"}</div></div>
    <div class="kv-box"><div class="k">Counter (Bytes 12..15)</div><div class="v">${d.counter}</div></div>`;
}
$("guid-gen-btn").addEventListener("click", () => {
  try {
    showGuid(GUID.generate({ ip: $("guid-ip").value.trim() || "127.0.0.1" }));
  } catch (err) {
    $("guid-output").innerHTML = `<div class="alert error" style="grid-column:1/-1">${err.message}</div>`;
  }
});
$("guid-dec-btn").addEventListener("click", () => {
  try {
    showGuid(GUID.fromString($("guid-hex").value));
  } catch (err) {
    $("guid-output").innerHTML = `<div class="alert error" style="grid-column:1/-1">${err.message}</div>`;
  }
});
$("guid-gen-btn").click();

// NumberScanner
function runNumberScanner() {
  const tokens = new NumberScanner($("ns-input").value).scanAll();
  $("ns-output").innerHTML = tokens
    .map((t) => `<span class="chip kind-${t.kind}">${t.token} &rarr; ${t.kind}${t.value !== null ? ` (${t.value})` : ""}</span>`)
    .join("");
}
$("ns-run").addEventListener("click", runNumberScanner);
runNumberScanner();

// XMLReader
function renderXmlTreeHtml(elem, depth = 0) {
  if (elem.tag === null) return elem.elements.map((c) => renderXmlTreeHtml(c, depth)).join("");
  const pad = "&nbsp;".repeat(depth * 3);
  const attrs = Array.from(elem.attributes.values())
    .map((a) => ` <span class="xml-attr">${a.name}="${a.value ?? ""}"</span>`)
    .join("");
  const data = elem.data ? ` <span class="xml-data">"${elem.data}"</span>` : "";
  const kids = elem.elements.map((c) => renderXmlTreeHtml(c, depth + 1)).join("");
  return `<div>${pad}&lt;<span class="xml-tag">${elem.tag}</span>${attrs}&gt;${data}</div>${kids}`;
}

function runXml() {
  const reader = new XMLReader($("xml-input").value);
  const root = reader.parse();
  $("xml-pretty-out").textContent = XMLWriter.writePretty(root);
  $("xml-tree-out").innerHTML = renderXmlTreeHtml(root);
  const path = $("xml-path").value.trim();
  const res = path ? XMLUtil.resolve(root, path) : null;
  let resolvedStr = "null (not found)";
  if (res) {
    if ("tag" in res) resolvedStr = `XMLElement <${res.tag}> data=${JSON.stringify(res.data)} (${res.elements.length} children)`;
    else resolvedStr = `XMLAttribute ${res.name}="${res.value}"`;
  }
  $("xml-resolve-out").innerHTML = `<h3>Path Resolution &amp; Comments</h3>
    <div style="font-family:var(--mono);font-size:0.8rem"><strong>${path}:</strong> ${resolvedStr}</div>
    <div class="muted-note">Comments extracted: ${reader.comments.length ? reader.comments.join(" | ") : "none"}</div>`;
}
$("xml-run").addEventListener("click", runXml);
runXml();

// =============================================================================
// TAB 5: SQLTEST PORTFOLIO EXPLORER
// =============================================================================
const portfolioDb = new PortfolioDB();
let currentDumpMode = "modern";

const sqlPresets = [
  { label: "All Projects", sql: "SELECT id, name, client, start_date, stop_date, scope FROM project_conf ORDER BY start_date ASC" },
  { label: "Large Scope", sql: "SELECT id, name, client, start_date FROM project_conf WHERE scope = 'large' ORDER BY start_date ASC" },
  { label: "Open Projects", sql: "SELECT id, name, client, start_date, stop_date FROM project_conf WHERE stop_date = 'OPEN'" },
  { label: "Top Technologies", sql: "SELECT keyword, projects FROM technology_conf ORDER BY projects DESC LIMIT 12" },
  { label: "Clients Summary", sql: "SELECT name, projects FROM client_conf ORDER BY projects DESC" },
];

function renderSqlTablesBar() {
  const tables = portfolioDb.getNormalizedTables();
  $("sql-tables").innerHTML = Object.entries(tables)
    .map(([name, rows]) => `<button class="chip" data-tbl="${name}">${name} (${rows.length})</button>`)
    .join("");
  $("sql-tables").querySelectorAll("[data-tbl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("sql-query-input").value = `SELECT * FROM ${btn.dataset.tbl} LIMIT 50`;
      runSqlQuery();
    });
  });
}

$("sql-presets").innerHTML = sqlPresets
  .map((p, i) => `<button class="chip" data-preset="${i}">${p.label}</button>`)
  .join("");
$("sql-presets").querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("sql-query-input").value = sqlPresets[Number(btn.dataset.preset)].sql;
    runSqlQuery();
  });
});

function runSqlQuery() {
  $("sql-error").classList.add("hidden");
  try {
    const res = portfolioDb.queryTable($("sql-query-input").value);
    const thead = $("sql-results-table").querySelector("thead");
    const tbody = $("sql-results-table").querySelector("tbody");
    thead.innerHTML = `<tr>${res.columns.map((c) => `<th>${c}</th>`).join("")}</tr>`;
    tbody.innerHTML = res.rows
      .map(
        (r) =>
          `<tr>${r
            .map((v) => `<td class="${typeof v === "number" ? "num" : ""}">${v === null ? "<em>NULL</em>" : v}</td>`)
            .join("")}</tr>`
      )
      .join("");
  } catch (err) {
    $("sql-error").textContent = err.message;
    $("sql-error").classList.remove("hidden");
  }
}

function refreshPortfolioPreview(mode = "modern") {
  currentDumpMode = mode;
  const html = portfolioDb.dumpPortfolioHtml({ legacy: mode === "legacy" });
  $("sql-dump-frame").srcdoc = html;
  $("sql-dump-title").textContent =
    mode === "legacy" ? "Legacy `projectdump.htm` Output Preview" : "Modern Responsive Portfolio HTML Preview";
}

$("sql-exec-btn").addEventListener("click", runSqlQuery);
$("sql-preview-modern").addEventListener("click", () => refreshPortfolioPreview("modern"));
$("sql-preview-legacy").addEventListener("click", () => refreshPortfolioPreview("legacy"));
$("sql-download-html").addEventListener("click", () => {
  const html = portfolioDb.dumpPortfolioHtml({ legacy: currentDumpMode === "legacy" });
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = currentDumpMode === "legacy" ? "projectdump.htm" : "omdi_portfolio.html";
  a.click();
  URL.revokeObjectURL(url);
});

renderSqlTablesBar();
runSqlQuery();
refreshPortfolioPreview("modern");
