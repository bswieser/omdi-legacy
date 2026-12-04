# OMDI & KINETQL Legacy Toolkit — MCP Server

`legacy_mcp_server.py` is a zero-dependency **Model Context Protocol (MCP `2025-03-26`)** server that wraps the 4 modernized Python scientific & engineering libraries (`kinetql`, `omdi_chem`, `omdi_math`, `omdi_utils`) and exposes **14 typed tools** plus **5 documentation/catalog resources**.

It runs in **two transport modes** from the exact same Python entrypoint:

1. **Streamable HTTP (Remote / Apache Reverse Proxy)** — live at `https://www.endofaroad.com/legacy/mcp`
2. **Stdio (Local Agent Subprocess)** — zero web server required on your own workstation

---

## 1. Connecting an MCP Client

### Option A — Remote Streamable HTTP (Hosted on `endofaroad.com`)
Add to your MCP host's `mcp_config.json` (Antigravity, Claude, Cursor, VS Code):
```json
{
  "mcpServers": {
    "omdi-legacy-remote": {
      "url": "https://www.endofaroad.com/legacy/mcp"
    }
  }
}
```

### Option B — Local Stdio (No Web Server Needed)
```json
{
  "mcpServers": {
    "omdi-legacy-local": {
      "command": "py",
      "args": ["D:\\legacy\\mcp\\legacy_mcp_server.py"]
    }
  }
}
```

---

## 2. Exposed MCP Tools (14)

| Tool Name | Library | Description |
| :--- | :--- | :--- |
| `kinetql_presets` | `kinetql` | List built-in aquatic chemistry presets (`hg_cl_cysteine`, `carbonate_ph`, `fe_oh_precipitation`, `metal_ligand_kinetics`) |
| `kinetql_equil` | `kinetql` | Solve Morel & Hering global log-space equilibrium speciation with JAVEQUIL solid-phase saturation switching |
| `kinetql_sweep` | `kinetql` | 1D titration / component concentration sweep (`PlotEquil`) |
| `kinetql_kinetics` | `kinetql` | Coupled Crank-Nicolson / Bulirsch-Stoer kinetic speciation |
| `chem_element` | `omdi_chem` | Query the 105-element periodic table + 287 natural isotopes |
| `chem_molar_mass` | `omdi_chem` | Parse nested/hydrate chemical formulas (`CuSO4.5H2O`) -> molar mass & elemental composition |
| `chem_compound` | `omdi_chem` | Search 618 RPP compounds & evaluate vapor pressure, ideal-gas $C_p$, and $\Delta H_v$ at $T$ (K) |
| `chem_tbs_eos` | `omdi_chem` | Compute Trebble-Bishnoi-Salim cubic EOS compressibility factors $Z$ (vapor, liquid, spurious) |
| `chem_units_eval` | `omdi_chem` | Convert compound SI/non-SI units or evaluate `[unit]` expressions |
| `math_simplex` | `omdi_math` | Two-phase Simplex Linear Programming solver |
| `math_matrix` | `omdi_math` | Real & complex matrix operations (`multiply`, `power`, `rref`, `inverse`, `det`, `transpose`) |
| `math_calculus` | `omdi_math` | Cubic splines, `polyfit`, Romberg integration, and Brent root finding |
| `util_vestcalc` | `omdi_utils` | Solium stock-option `VestCalc` (`VEST`, `PERF`, `SALE`) with exact `Decimal` math |
| `util_codecs_parse` | `omdi_utils` | 16-round DES, salted `KeyUtil`, `UUCoder`, `DateParser`, 9-state `XMLReader`, and `GUID` |

### Exposed MCP Resources (5)
- `legacy://catalog/projects.json` — Full modernized project catalog & metadata
- `legacy://skills/kinetql/SKILL.md`
- `legacy://skills/chem-thermo/SKILL.md`
- `legacy://skills/numerical-imaging/SKILL.md`
- `legacy://skills/dev-utilities/SKILL.md`

---

## 3. Direct HTTP / `curl` Examples

### Health Check
```bash
curl -s https://www.endofaroad.com/legacy/mcp/health
```

### Initialize & List Tools
```bash
curl -s -X POST https://www.endofaroad.com/legacy/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

### Call a Tool (`chem_molar_mass`)
```bash
curl -s -X POST https://www.endofaroad.com/legacy/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"chem_molar_mass","arguments":{"formula":"CuSO4.5H2O"}}}'
```

---

## 4. Server & Apache Architecture (VM Deployment)

- **Static Portal & 9 Demos:** Served directly by Apache from `/var/www/html/legacy/`
- **MCP Backend Service:** Managed by `systemd` (`legacy-mcp.service`) running `/opt/legacy-mcp/.venv/bin/python /opt/legacy-mcp/mcp/legacy_mcp_server.py --http --host 127.0.0.1 --port 8085`
- **Apache Reverse Proxy:** `ProxyPass /legacy/mcp http://127.0.0.1:8085/mcp` (configured in both `endofaroad.conf` `:443` and `000-default.conf` `:80`)
