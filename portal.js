// Octavian & Legacy Modernization Portal Controller

const state = {
  catalog: null,
  theme: "ALL",
  stack: "ALL",
  query: "",
};

const el = {
  stats: document.getElementById("statsRow"),
  themePills: document.getElementById("themePills"),
  stackPills: document.getElementById("stackPills"),
  search: document.getElementById("searchInput"),
  grid: document.getElementById("projectGrid"),
  skillsGrid: document.getElementById("skillsGrid"),
  warnBanner: document.getElementById("warnBanner"),
  modalBackdrop: document.getElementById("docModalBackdrop"),
  modalTitle: document.getElementById("docModalTitle"),
  modalBody: document.getElementById("docModalBody"),
  modalRawLink: document.getElementById("docModalRawLink"),
  modalClose: document.getElementById("docModalClose"),
  mcpStatusPill: document.getElementById("mcpStatusPill"),
  mcpRemoteSnippet: document.getElementById("mcpRemoteSnippet"),
  btnCopyRemoteMcp: document.getElementById("btnCopyRemoteMcp"),
  mcpSampleSelect: document.getElementById("mcpSampleSelect"),
  btnRunMcpTest: document.getElementById("btnRunMcpTest"),
  mcpTestOutput: document.getElementById("mcpTestOutput"),
};

const MCP_SAMPLES = {
  tools_list: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  molar_mass: {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "chem_molar_mass", arguments: { formula: "CuSO4.5H2O" } },
  },
  kinetql_equil: {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "kinetql_equil", arguments: { preset: "carbonate_ph", pH: 7.0 } },
  },
  tbs_eos: {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "chem_tbs_eos", arguments: { compound: "Water", T: 450, P_mpa: 0.5 } },
  },
  simplex: {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "math_simplex", arguments: { c: [3, 5], A: [[1, 0], [0, 2], [3, 2]], b: [4, 12, 18] } },
  },
  vestcalc: {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { name: "util_vestcalc", arguments: { fixture: "input1" } },
  },
};

function getMcpBaseUrl() {
  if (location.protocol === "http:" || location.protocol === "https:") {
    return new URL("mcp", location.href).href.replace(/\/+$/, "");
  }
  return "https://www.endofaroad.com/legacy/mcp";
}

async function initMcpWidget() {
  if (!el.mcpRemoteSnippet) return;
  const mcpUrl = getMcpBaseUrl();
  const cfgText = JSON.stringify(
    {
      mcpServers: {
        "omdi-legacy": {
          url: mcpUrl,
        },
      },
    },
    null,
    2
  );
  el.mcpRemoteSnippet.textContent = cfgText;

  if (el.btnCopyRemoteMcp) {
    el.btnCopyRemoteMcp.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(cfgText);
        const prev = el.btnCopyRemoteMcp.textContent;
        el.btnCopyRemoteMcp.textContent = "Copied!";
        setTimeout(() => (el.btnCopyRemoteMcp.textContent = prev), 1200);
      } catch {
        // ignore clipboard denial
      }
    });
  }

  if (el.btnRunMcpTest) {
    el.btnRunMcpTest.addEventListener("click", async () => {
      const key = el.mcpSampleSelect.value;
      const body = MCP_SAMPLES[key] || MCP_SAMPLES.tools_list;
      el.mcpTestOutput.textContent = "Calling " + mcpUrl + " ...";
      try {
        const res = await fetch("mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const text = await res.text();
        try {
          const parsed = JSON.parse(text);
          // Unwrap MCP tool content JSON nicely when available
          if (parsed.result && parsed.result.structuredContent) {
            el.mcpTestOutput.textContent = JSON.stringify(parsed.result.structuredContent, null, 2);
          } else if (parsed.result && parsed.result.tools) {
            el.mcpTestOutput.textContent = JSON.stringify(
              parsed.result.tools.map((t) => ({ name: t.name, description: t.description })),
              null,
              2
            );
          } else {
            el.mcpTestOutput.textContent = JSON.stringify(parsed, null, 2);
          }
        } catch {
          el.mcpTestOutput.textContent = text;
        }
      } catch (err) {
        el.mcpTestOutput.textContent =
          "MCP endpoint unreachable (" + err.message + "). On a local static server, run:\n" +
          "  py mcp/legacy_mcp_server.py --http --port 8085";
      }
    });
  }

  try {
    const res = await fetch("mcp/health");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const h = await res.json();
    el.mcpStatusPill.className = "mcp-status live";
    el.mcpStatusPill.textContent = `● Live · ${h.toolsCount} Tools · Python ${h.pythonVersion}`;
  } catch {
    el.mcpStatusPill.className = "mcp-status offline";
    el.mcpStatusPill.textContent = "○ Static Mode (MCP HTTP not active on this host)";
  }
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderInlineMarkdown(line) {
  let out = escapeHtml(line);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return out;
}

function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let inCode = false;
  let codeLines = [];
  let inList = false;
  let listTag = "ul";
  let inTable = false;

  const closeList = () => {
    if (inList) {
      html.push(`</${listTag}>`);
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push("</tbody></table>");
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim().startsWith("```")) {
      closeList();
      closeTable();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(raw);
      continue;
    }

    const trimmed = raw.trim();
    if (!trimmed) {
      closeList();
      closeTable();
      continue;
    }

    // Tables
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      closeList();
      const cells = trimmed.slice(1, -1).split("|").map((c) => c.trim());
      const next = (lines[i + 1] || "").trim();
      if (!inTable && next.startsWith("|") && /^[\|\s:-]+$/.test(next)) {
        html.push("<table><thead><tr>" + cells.map((c) => `<th>${renderInlineMarkdown(c)}</th>`).join("") + "</tr></thead><tbody>");
        inTable = true;
        i++; // skip separator row
      } else if (inTable) {
        html.push("<tr>" + cells.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join("") + "</tr>");
      }
      continue;
    } else {
      closeTable();
    }

    // Headings
    const hMatch = raw.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      closeList();
      const level = hMatch[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(hMatch[2])}</h${level}>`);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      closeList();
      html.push("<hr>");
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      closeList();
      html.push(`<blockquote>${renderInlineMarkdown(trimmed.replace(/^>\s?/, ""))}</blockquote>`);
      continue;
    }

    // Lists
    const ulMatch = raw.match(/^\s*[-*]\s+(.*)$/);
    const olMatch = raw.match(/^\s*\d+\.\s+(.*)$/);
    if (ulMatch || olMatch) {
      const targetTag = olMatch ? "ol" : "ul";
      if (!inList || listTag !== targetTag) {
        closeList();
        listTag = targetTag;
        html.push(`<${listTag}>`);
        inList = true;
      }
      html.push(`<li>${renderInlineMarkdown((ulMatch || olMatch)[1])}</li>`);
      continue;
    } else {
      closeList();
    }

    html.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  closeTable();
  if (inCode) {
    html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  return html.join("\n");
}

async function openDocModal(url, title) {
  el.modalTitle.textContent = title || url;
  el.modalRawLink.href = url;
  el.modalBody.innerHTML = "<p>Loading document…</p>";
  el.modalBackdrop.classList.add("open");
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    el.modalBody.innerHTML = renderMarkdown(text);
  } catch (err) {
    el.modalBody.innerHTML = `
      <p>Unable to fetch <code>${escapeHtml(url)}</code> (${escapeHtml(err.message)}).</p>
      <p>Run <code>py serve.py</code> from <code>D:\\legacy</code> and open <code>http://127.0.0.1:8000/index.html</code> so browser fetch works cleanly.</p>
    `;
  }
}

function closeDocModal() {
  el.modalBackdrop.classList.remove("open");
}

function renderStats(catalog) {
  const projects = catalog.projects;
  const themes = catalog.themes;
  const skills = projects.filter((p) => p.skillUrl).length;
  const pyCount = projects.filter((p) => p.pythonPath).length;
  const stats = [
    { val: String(projects.length), label: "Modernized Projects" },
    { val: String(themes.length), label: "Thematic Categories" },
    { val: `${projects.length} Demos`, label: "Polished HTML5 / JS Apps" },
    { val: `${pyCount} Pkgs / ${skills} Skills`, label: "Python Modules & Agent Skills" },
    { val: `${catalog.archiveStats.preservedSourceAndDataFiles.toLocaleString()}`, label: "Legacy Source/Data Files in turf\\" },
    { val: `${catalog.archiveStats.removedBinaryMB} MB`, label: "Obsolete Binaries Removed" },
  ];
  el.stats.innerHTML = stats
    .map((s) => `<div class="stat-card"><div class="stat-val">${escapeHtml(s.val)}</div><div class="stat-label">${escapeHtml(s.label)}</div></div>`)
    .join("");
}

function renderFilters(catalog) {
  const themeCounts = new Map();
  for (const p of catalog.projects) {
    themeCounts.set(p.theme, (themeCounts.get(p.theme) || 0) + 1);
  }

  const themeButtons = [
    `<button class="pill ${state.theme === "ALL" ? "active" : ""}" data-theme="ALL">All Themes (${catalog.projects.length})</button>`,
    ...catalog.themes.map(
      (t) =>
        `<button class="pill ${state.theme === t.id ? "active" : ""}" data-theme="${escapeHtml(t.id)}" title="${escapeHtml(t.description)}">` +
        `<span class="theme-dot" style="background:${escapeHtml(t.color)}"></span>${escapeHtml(t.id)} (${themeCounts.get(t.id) || 0})</button>`
    ),
  ];
  el.themePills.innerHTML = `<span class="pill-label">Theme</span>` + themeButtons.join("");

  const stacks = ["ALL", "HTML/JS Demo", "Python Package", "Agent Skill"];
  el.stackPills.innerHTML =
    `<span class="pill-label">Stack</span>` +
    stacks
      .map(
        (s) =>
          `<button class="pill ${state.stack === s ? "active" : ""}" data-stack="${escapeHtml(s)}">${
            s === "ALL" ? "All Stacks" : escapeHtml(s)
          }</button>`
      )
      .join("");
}

function renderProjects(catalog) {
  const q = state.query.trim().toLowerCase();
  const filtered = catalog.projects.filter((p) => {
    if (state.theme !== "ALL" && p.theme !== state.theme) return false;
    if (state.stack !== "ALL" && !p.stack.includes(state.stack)) return false;
    if (q) {
      const hay = [p.id, p.name, p.tagline, p.theme, ...p.stack, ...p.highlights, ...p.legacySources].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    el.grid.innerHTML = `<div class="empty-state">No projects match the current filter. Try clearing the search or selecting "All Themes".</div>`;
    return;
  }

  el.grid.innerHTML = filtered
    .map((p) => {
      const stackHtml = p.stack
        .map((s) => {
          const cls = s.includes("Python") ? "py" : s.includes("Skill") ? "skill" : "";
          return `<span class="stack-badge ${cls}">${escapeHtml(s)}</span>`;
        })
        .join("");

      const highlightsHtml = p.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("");
      const cliHtml = p.cliExample
        ? `<div class="cli-snippet"><code>${escapeHtml(p.cliExample)}</code><button class="copy-btn" data-copy="${escapeHtml(p.cliExample)}">Copy</button></div>`
        : "";

      const skillBtn = p.skillUrl
        ? `<button class="btn" data-doc="${escapeHtml(p.skillUrl)}" data-title="${escapeHtml(p.name)} — SKILL.md">SKILL.md</button>`
        : "";

      return `
        <article class="card" style="--card-accent:${escapeHtml(p.accent)}">
          <div class="card-meta">
            <span class="theme-badge"><span class="theme-dot" style="background:${escapeHtml(p.accent)}"></span>${escapeHtml(p.theme)}</span>
            <span class="era-badge">${escapeHtml(p.era)}</span>
          </div>
          <div>
            <h2>${escapeHtml(p.name)}</h2>
            <p class="tagline">${escapeHtml(p.tagline)}</p>
          </div>
          <div class="stack-badges">${stackHtml}</div>
          <ul class="highlights">${highlightsHtml}</ul>
          <div class="provenance"><strong>Legacy Origin:</strong> ${escapeHtml(p.legacySources.join(" · "))}</div>
          ${cliHtml}
          <div class="card-actions">
            <a class="btn btn-primary" href="${escapeHtml(p.demoUrl)}">Launch Demo ↗</a>
            <button class="btn" data-doc="${escapeHtml(p.specUrl)}" data-title="${escapeHtml(p.name)} — SPEC.md">SPEC.md</button>
            <button class="btn" data-doc="${escapeHtml(p.readmeUrl)}" data-title="${escapeHtml(p.name)} — README.md">README.md</button>
            ${skillBtn}
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSkills(catalog) {
  const skilled = catalog.projects.filter((p) => p.skillUrl);
  el.skillsGrid.innerHTML = skilled
    .map(
      (p) => `
      <div class="skill-card">
        <h3>skills/${escapeHtml(p.id)}/SKILL.md</h3>
        <p>${escapeHtml(p.tagline)}</p>
        <div class="cli-snippet"><code>${escapeHtml(p.cliExample)}</code><button class="copy-btn" data-copy="${escapeHtml(p.cliExample)}">Copy</button></div>
        <div style="margin-top:auto;padding-top:0.35rem;display:flex;gap:0.5rem;">
          <button class="btn" data-doc="${escapeHtml(p.skillUrl)}" data-title="skills/${escapeHtml(p.id)}/SKILL.md">Inspect Skill</button>
          <a class="btn" href="${escapeHtml(p.demoUrl)}">Web Demo</a>
        </div>
      </div>
    `
    )
    .join("");
}

function wireEvents() {
  el.themePills.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-theme]");
    if (!btn) return;
    state.theme = btn.dataset.theme;
    renderFilters(state.catalog);
    renderProjects(state.catalog);
  });

  el.stackPills.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-stack]");
    if (!btn) return;
    state.stack = btn.dataset.stack;
    renderFilters(state.catalog);
    renderProjects(state.catalog);
  });

  el.search.addEventListener("input", () => {
    state.query = el.search.value;
    renderProjects(state.catalog);
  });

  document.addEventListener("click", async (e) => {
    const docBtn = e.target.closest("[data-doc]");
    if (docBtn) {
      openDocModal(docBtn.dataset.doc, docBtn.dataset.title);
      return;
    }
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      try {
        await navigator.clipboard.writeText(copyBtn.dataset.copy);
        const prev = copyBtn.textContent;
        copyBtn.textContent = "Copied!";
        setTimeout(() => (copyBtn.textContent = prev), 1200);
      } catch {
        // ignore clipboard denial
      }
    }
  });

  el.modalClose.addEventListener("click", closeDocModal);
  el.modalBackdrop.addEventListener("click", (e) => {
    if (e.target === el.modalBackdrop) closeDocModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDocModal();
  });
}

async function init() {
  wireEvents();
  initMcpWidget();
  if (location.protocol === "file:") {
    el.warnBanner.classList.add("show");
  }
  try {
    const res = await fetch("projects.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.catalog = await res.json();
    renderStats(state.catalog);
    renderFilters(state.catalog);
    renderProjects(state.catalog);
    renderSkills(state.catalog);
  } catch (err) {
    el.warnBanner.classList.add("show");
    el.grid.innerHTML = `<div class="empty-state">Could not load <code>projects.json</code> (${escapeHtml(err.message)}). Launch <code>py serve.py</code> from <code>D:\\legacy</code> and visit <code>http://127.0.0.1:8000/index.html</code>.</div>`;
  }
}

init();
