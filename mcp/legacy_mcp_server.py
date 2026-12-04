#!/usr/bin/env python3
"""Dual-mode MCP Server (Stdio + Streamable HTTP) for the D:\\legacy OMDI & KINETQL Suite.

Compatible with Python 3.8+ (including Ubuntu 16.04 /opt/python38) and Python 3.14.
Zero third-party MCP SDK dependency — implements JSON-RPC 2.0 and MCP 2025-03-26 directly.

Usage:
    # Local stdio MCP server (for Antigravity, Claude, Cursor, VS Code)
    py mcp/legacy_mcp_server.py

    # Remote Streamable HTTP MCP server (behind Apache ProxyPass /legacy/mcp)
    py mcp/legacy_mcp_server.py --http --host 127.0.0.1 --port 8085
"""

import argparse
import functools
import http.server
import json
import os
import socketserver
import sys
import time
import traceback
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent

# Make all 4 modernized Python packages importable
for _pkg_rel in (
    "projects/kinetql/python",
    "projects/chem-thermo/python",
    "projects/numerical-imaging/python",
    "projects/dev-utilities/python",
):
    _p = str(ROOT_DIR / _pkg_rel)
    if _p not in sys.path:
        sys.path.insert(0, _p)

SERVER_INFO = {
    "name": "omdi-legacy-toolkit",
    "version": "1.0.0",
}
PROTOCOL_VERSION = "2025-03-26"
START_TIME = time.time()


# ---------------------------------------------------------------------------
# Tool Catalog & Handlers
# ---------------------------------------------------------------------------

TOOLS = [
    {
        "name": "kinetql_presets",
        "description": "List built-in KINETQL / JAVEQUIL aquatic chemistry tableau presets (e.g. 14-species Hg-Cl-cysteine, carbonate pH, Fe(OH)3 precipitation, metal-ligand kinetics).",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "kinetql_equil",
        "description": "Solve aquatic chemical equilibrium speciation using Morel & Hering global log-space Newton-Raphson with JAVEQUIL solid-phase saturation switching.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "preset": {
                    "type": "string",
                    "description": "Preset name: hg_cl_cysteine, carbonate_ph, fe_oh_precipitation, or metal_ligand_kinetics",
                },
                "pH": {
                    "type": "number",
                    "description": "Optional pH override for fixed H+ component",
                },
                "tableau": {
                    "type": "object",
                    "description": "Optional custom Tableau dict (components, species) instead of preset",
                },
            },
        },
    },
    {
        "name": "kinetql_sweep",
        "description": "Run a 1D titration or component concentration sweep (PlotEquil) over an aquatic chemistry tableau.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "preset": {"type": "string", "default": "carbonate_ph"},
                "component": {"type": "string", "description": "Component name to sweep (e.g. 'H+' or 'Cl-')", "default": "H+"},
                "start": {"type": "number", "description": "Start log10 concentration (e.g. -2 for pH 2)", "default": -2.0},
                "stop": {"type": "number", "description": "Stop log10 concentration (e.g. -12 for pH 12)", "default": -12.0},
                "points": {"type": "integer", "default": 21},
            },
        },
    },
    {
        "name": "kinetql_kinetics",
        "description": "Simulate coupled kinetic + fast-equilibrium aquatic speciation using Crank-Nicolson / Bulirsch-Stoer integration.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "preset": {"type": "string", "default": "metal_ligand_kinetics"},
                "t_end": {"type": "number", "default": 10.0},
                "n_out": {"type": "integer", "default": 25},
            },
        },
    },
    {
        "name": "chem_element",
        "description": "Query the 105-element OMDI periodic table (atomic properties & natural isotopes) by symbol, name, or atomic number.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Element symbol (e.g. 'Fe', 'Hg'), name (e.g. 'Gold'), or atomic number (e.g. '79')"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "chem_molar_mass",
        "description": "Parse a chemical formula (supporting nested parentheses and hydrates like CuSO4.5H2O) and compute molar mass (g/mol) and elemental mass fractions.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "formula": {"type": "string", "description": "Chemical formula, e.g. 'H2SO4', 'Ca(OH)2', 'CuSO4.5H2O'"},
            },
            "required": ["formula"],
        },
    },
    {
        "name": "chem_compound",
        "description": "Search the 618 Reid-Prausnitz-Poling pure-component database and optionally evaluate vapor pressure (bar), ideal-gas Cp (J/mol/K), and enthalpy of vaporization (J/mol) at temperature T (K).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Compound name or formula (e.g. 'Water', 'Methane', 'Ethanol', 'Benzene')"},
                "T": {"type": "number", "description": "Optional temperature in Kelvin for vapor pressure, Cp, and deltaHv"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "chem_tbs_eos",
        "description": "Compute Trebble-Bishnoi-Salim (TBS) 4-parameter cubic Equation of State compressibility factors Z (vapor, liquid, spurious) for any of the 618 RPP compounds.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "compound": {"type": "string", "description": "Compound name (e.g. 'Water', 'Methane', 'Propane')"},
                "T": {"type": "number", "description": "Temperature in Kelvin"},
                "P_pa": {"type": "number", "description": "Pressure in Pascals (Pa). Alternatively pass P_mpa in MPa."},
                "P_mpa": {"type": "number", "description": "Pressure in MPa (converted to Pa automatically)."},
            },
            "required": ["compound", "T"],
        },
    },
    {
        "name": "chem_units_eval",
        "description": "Convert values between compound SI/non-SI engineering units (7 SI base dimensions + affine temperature scales) OR evaluate a [unit]-annotated expression.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "value": {"type": "number", "description": "Numeric value to convert (used with from_unit & to_unit)"},
                "from_unit": {"type": "string", "description": "Source unit string (e.g. 'kPa', 'degC', 'BTU/h')"},
                "to_unit": {"type": "string", "description": "Target unit string (e.g. 'psi', 'K', 'W')"},
                "expression": {"type": "string", "description": "Optional [unit] expression, e.g. '100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])'"},
            },
        },
    },
    {
        "name": "math_simplex",
        "description": "Solve a linear program (maximize or minimize c^T x subject to A x (<=, >=, =) b, x >= 0) using two-phase Simplex.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "c": {"type": "array", "items": {"type": "number"}, "description": "Objective coefficients"},
                "A": {"type": "array", "items": {"type": "array", "items": {"type": "number"}}, "description": "Constraint matrix"},
                "b": {"type": "array", "items": {"type": "number"}, "description": "RHS bounds"},
                "senses": {"type": "array", "items": {"type": "string"}, "description": "Optional list of '<=', '>=', '=' per row (defaults to '<=')"},
                "sense": {"type": "string", "enum": ["max", "min"], "default": "max"},
            },
            "required": ["c", "A", "b"],
        },
    },
    {
        "name": "math_matrix",
        "description": "Perform real or complex matrix operations (multiply, power, rref, inverse, det, transpose).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "op": {"type": "string", "enum": ["multiply", "power", "rref", "inverse", "det", "transpose"]},
                "A": {"type": "array", "description": "2D matrix A"},
                "B": {"type": "array", "description": "2D matrix B (for multiply)"},
                "n": {"type": "integer", "description": "Integer exponent (for power)"},
            },
            "required": ["op", "A"],
        },
    },
    {
        "name": "math_calculus",
        "description": "Run numerical interpolation/calculus routines: cubic spline evaluation, polynomial fit, Romberg integration, or Brent root finding.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "op": {"type": "string", "enum": ["spline", "polyfit", "romberg", "brent"]},
                "x": {"type": "array", "items": {"type": "number"}},
                "y": {"type": "array", "items": {"type": "number"}},
                "x_eval": {"type": "array", "items": {"type": "number"}},
                "degree": {"type": "integer", "default": 2},
                "expr": {"type": "string", "description": "Math expression in x for romberg/brent (e.g. 'sin(x)', 'x**3 - x - 2')"},
                "a": {"type": "number"},
                "b": {"type": "number"},
            },
            "required": ["op"],
        },
    },
    {
        "name": "util_vestcalc",
        "description": "Run the Solium stock-option VestCalc engine (VEST, PERF multiplier, SALE events with exact Decimal arithmetic and LIFO backout).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "input_text": {"type": "string", "description": "Raw Solium input text (N, N lines of VEST/PERF/SALE, then targetDate,marketPrice)"},
                "fixture": {"type": "string", "description": "Optional built-in fixture name: input1, input1b, input2, input2b, input3, input3b"},
            },
        },
    },
    {
        "name": "util_codecs_parse",
        "description": "Run OMDI developer utilities: DES encrypt/decrypt, KeyUtil salted key codec, UUCoder, multi-format DateParser, XMLReader, or 16-byte GUID.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "tool": {"type": "string", "enum": ["des_encrypt", "des_decrypt", "keyutil_make", "keyutil_break", "uuencode", "uudecode", "parse_date", "parse_xml", "guid"]},
                "input": {"type": "string"},
                "key": {"type": "string", "description": "8-char or 16-hex-char DES key"},
                "salt": {"type": "string", "description": "2-char salt for keyutil_make"},
            },
            "required": ["tool"],
        },
    },
]


def _safe_math_func(expr):
    import math as _m
    allowed = {k: getattr(_m, k) for k in dir(_m) if not k.startswith("_")}
    allowed["abs"] = abs
    code = compile(expr, "<expr>", "eval")
    for name in code.co_names:
        if name != "x" and name not in allowed:
            raise ValueError("Disallowed identifier in expression: {}".format(name))
    def f(x):
        env = dict(allowed)
        env["x"] = float(x)
        return float(eval(code, {"__builtins__": {}}, env))
    return f


def _json_safe(obj):
    if isinstance(obj, dict):
        return {str(k): _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    if isinstance(obj, complex):
        return {"re": obj.real, "im": obj.imag}
    if hasattr(obj, "tolist"):
        return _json_safe(obj.tolist())
    if hasattr(obj, "item") and callable(obj.item):
        return obj.item()
    return obj


def call_tool(name, args):
    args = args or {}

    if name == "kinetql_presets":
        from kinetql.tableau import list_presets
        return {"presets": list_presets()}

    if name == "kinetql_equil":
        from kinetql.tableau import get_preset, Tableau
        from kinetql.equilibrium import solve_equilibrium
        if "tableau" in args and args["tableau"]:
            tab = Tableau.from_dict(args["tableau"])
        else:
            tab = get_preset(args.get("preset", "hg_cl_cysteine"))
        if "pH" in args and args["pH"] is not None:
            ph = float(args["pH"])
            for comp in tab.components:
                if comp.name in ("H+", "H"):
                    comp.log_fixed = -ph
                    comp.fixed_conc = 10.0 ** (-ph)
        res = solve_equilibrium(tab)
        return _json_safe(res.to_dict())

    if name == "kinetql_sweep":
        from kinetql.tableau import get_preset
        from kinetql.sweep import sweep_1d
        tab = get_preset(args.get("preset", "carbonate_ph"))
        comp = args.get("component", "H+")
        start = float(args.get("start", 2.0))
        stop = float(args.get("stop", 12.0))
        points = max(2, min(101, int(args.get("points", 21))))
        mode = args.get("mode", "pX" if start >= 0 and stop >= 0 else "logC")
        res = sweep_1d(tab, comp, mode=mode, start=start, stop=stop, points=points)
        return _json_safe(res.to_dict())

    if name == "kinetql_kinetics":
        from kinetql.tableau import get_preset
        from kinetql.kinetics import solve_kinetics
        tab = get_preset(args.get("preset", "metal_ligand_kinetics"))
        t_end = float(args.get("t_end", 10.0))
        n_out = max(5, min(200, int(args.get("n_out", 25))))
        res = solve_kinetics(tab, t_end=t_end, n_out=n_out)
        return _json_safe(res.to_dict())

    if name == "chem_element":
        from omdi_chem.elements import get_element
        q = args["query"]
        if str(q).isdigit():
            q = int(q)
        return _json_safe(get_element(q))

    if name == "chem_molar_mass":
        from omdi_chem.elements import molar_mass
        return _json_safe(molar_mass(args["formula"]))

    if name == "chem_compound":
        from omdi_chem.pure import get_compound, search_compounds, vapor_pressure, heat_capacity, enthalpy_vaporization
        q = args["query"]
        try:
            comp = get_compound(q)
        except Exception:
            matches = search_compounds(q)
            if not matches:
                raise ValueError("Compound not found: {}".format(q))
            comp = matches[0]
        out = {"compound": comp}
        if "T" in args and args["T"] is not None:
            T = float(args["T"])
            evals = {"T_K": T}
            for label, fn in (("vapor_pressure", vapor_pressure), ("heat_capacity", heat_capacity), ("enthalpy_vaporization", enthalpy_vaporization)):
                try:
                    evals[label] = fn(comp["name"], T)
                except Exception as exc:
                    evals[label] = {"error": str(exc)}
            out["evaluated"] = evals
        return _json_safe(out)

    if name == "chem_tbs_eos":
        from omdi_chem.pure import tbs_z_factors
        if "P_pa" in args and args["P_pa"] is not None:
            p_pa = float(args["P_pa"])
        elif "P_mpa" in args and args["P_mpa"] is not None:
            p_pa = float(args["P_mpa"]) * 1e6
        elif "P" in args and args["P"] is not None:
            p_pa = float(args["P"]) * 1e6
        else:
            raise ValueError("Provide P_pa (Pa) or P_mpa (MPa)")
        return _json_safe(tbs_z_factors(args["compound"], float(args["T"]), p_pa))

    if name == "chem_units_eval":
        from omdi_chem.units import convert, decompose_to_si
        from omdi_chem.expr import evaluate
        if args.get("expression"):
            return _json_safe(evaluate(args["expression"]))
        val = float(args["value"])
        f_u = args["from_unit"]
        t_u = args["to_unit"]
        res = convert(val, f_u, t_u)
        return _json_safe({
            "input": val,
            "from": f_u,
            "to": t_u,
            "result": res,
            "si_decomposition": decompose_to_si(f_u),
        })

    if name == "math_simplex":
        from omdi_math.simplex import solve_simplex
        c = args["c"]
        A = args["A"]
        b = args["b"]
        senses = args.get("senses") or ["<="] * len(b)
        le_c, ge_c, eq_c = [], [], []
        for row, rhs, s in zip(A, b, senses):
            if s in ("<=", "<", "le"):
                le_c.append((row, rhs))
            elif s in (">=", ">", "ge"):
                ge_c.append((row, rhs))
            elif s in ("=", "==", "eq"):
                eq_c.append((row, rhs))
            else:
                raise ValueError("Unsupported constraint sense: {}".format(s))
        maximize = args.get("sense", "max") != "min"
        res = solve_simplex(c, le_constraints=le_c, ge_constraints=ge_c, eq_constraints=eq_c, maximize=maximize)
        return _json_safe(res if isinstance(res, dict) else res.__dict__)

    if name == "math_matrix":
        from omdi_math.matrix import (
            mat_multiply,
            mat_power,
            mat_rref,
            mat_inverse,
            mat_determinant,
            mat_transpose,
        )
        op = args["op"]
        A = args["A"]
        if op == "multiply":
            return {"result": _json_safe(mat_multiply(A, args["B"]))}
        if op == "power":
            return {"result": _json_safe(mat_power(A, int(args.get("n", 2))))}
        if op == "rref":
            return {"result": _json_safe(mat_rref(A))}
        if op == "inverse":
            return {"result": _json_safe(mat_inverse(A))}
        if op == "det":
            return {"result": _json_safe(mat_determinant(A))}
        if op == "transpose":
            return {"result": _json_safe(mat_transpose(A))}
        raise ValueError("Unsupported matrix op: {}".format(op))

    if name == "math_calculus":
        op = args["op"]
        if op == "spline":
            from omdi_math.interpolation import cubic_spline_interpolate
            return {"y_eval": _json_safe(cubic_spline_interpolate(args["x"], args["y"], args["x_eval"]))}
        if op == "polyfit":
            from omdi_math.calculus import polyfit
            return _json_safe(polyfit(args["x"], args["y"], int(args.get("degree", 2))))
        if op == "romberg":
            from omdi_math.calculus import romberg
            f = _safe_math_func(args["expr"])
            val = romberg(f, float(args["a"]), float(args["b"]))
            return {"integral": _json_safe(val)}
        if op == "brent":
            from omdi_math.calculus import zbrent
            f = _safe_math_func(args["expr"])
            root = zbrent(f, float(args["a"]), float(args["b"]))
            return {"root": _json_safe(root)}
        raise ValueError("Unsupported calculus op: {}".format(op))

    if name == "util_vestcalc":
        from omdi_utils.vestcalc import VestCalc
        if args.get("fixture"):
            fx = args["fixture"].replace(".test", "")
            p = ROOT_DIR / "projects" / "dev-utilities" / "data" / "solium_fixtures" / "{}.test".format(fx)
            text = p.read_text(encoding="utf-8")
        else:
            text = args.get("input_text", "")
        vc = VestCalc.from_text(text)
        return _json_safe(vc.to_dict())

    if name == "util_codecs_parse":
        from omdi_utils.codecs import DESCipher, KeyUtil, UUCoder
        from omdi_utils.parsers import DateParser, XMLReader, GUID
        tool = args["tool"]
        inp = args.get("input", "")
        if tool == "des_encrypt":
            key_s = args.get("key", "01234567")
            key_b = bytes.fromhex(key_s) if len(key_s) == 16 else key_s.encode("utf-8")[:8].ljust(8, b"\0")
            ct = DESCipher(key_b).encrypt_ecb(inp.encode("utf-8"))
            return {"ciphertext_hex": ct.hex()}
        if tool == "des_decrypt":
            key_s = args.get("key", "01234567")
            key_b = bytes.fromhex(key_s) if len(key_s) == 16 else key_s.encode("utf-8")[:8].ljust(8, b"\0")
            pt = DESCipher(key_b).decrypt_ecb(bytes.fromhex(inp))
            return {"plaintext": pt.decode("utf-8", errors="replace")}
        if tool == "keyutil_make":
            salt = args.get("salt", "AB")
            raw = KeyUtil.make_key(salt, inp)
            return {"key_hex": raw.hex(), "alpha": KeyUtil.key_to_alpha(raw)}
        if tool == "keyutil_break":
            raw = KeyUtil.alpha_to_key(inp)
            return KeyUtil.break_key(raw)
        if tool == "uuencode":
            return {"encoded": UUCoder.encode(inp.encode("utf-8"))}
        if tool == "uudecode":
            return {"decoded": UUCoder.decode(inp).decode("utf-8", errors="replace")}
        if tool == "parse_date":
            return DateParser.parse_with_details(inp)
        if tool == "parse_xml":
            return XMLReader.parse(inp).to_dict()
        if tool == "guid":
            g = GUID.generate()
            return {"guid": g.to_string()}
        raise ValueError("Unsupported utility tool: {}".format(tool))

    raise KeyError("Unknown tool: {}".format(name))


# ---------------------------------------------------------------------------
# MCP Resources (Skills & Catalog)
# ---------------------------------------------------------------------------

def list_resources():
    resources = [
        {
            "uri": "legacy://catalog/projects.json",
            "name": "Legacy Modernization Project Catalog",
            "mimeType": "application/json",
            "description": "Metadata, themes, specs, and demos for all 9 modernized legacy projects.",
        }
    ]
    skills_dir = ROOT_DIR / "skills"
    if skills_dir.is_dir():
        for smd in sorted(skills_dir.glob("*/SKILL.md")):
            sname = smd.parent.name
            resources.append({
                "uri": "legacy://skills/{}/SKILL.md".format(sname),
                "name": "Skill: {}".format(sname),
                "mimeType": "text/markdown",
                "description": "Procedural agent runbook for {}".format(sname),
            })
    return resources


def read_resource(uri):
    if uri == "legacy://catalog/projects.json":
        text = (ROOT_DIR / "projects.json").read_text(encoding="utf-8")
        return [{"uri": uri, "mimeType": "application/json", "text": text}]
    if uri.startswith("legacy://skills/") and uri.endswith("/SKILL.md"):
        sname = uri[len("legacy://skills/"):-len("/SKILL.md")]
        if "/" in sname or ".." in sname:
            raise ValueError("Invalid skill URI")
        p = ROOT_DIR / "skills" / sname / "SKILL.md"
        if not p.is_file():
            raise FileNotFoundError(uri)
        return [{"uri": uri, "mimeType": "text/markdown", "text": p.read_text(encoding="utf-8")}]
    raise FileNotFoundError("Unknown resource URI: {}".format(uri))


# ---------------------------------------------------------------------------
# JSON-RPC 2.0 / MCP Dispatcher
# ---------------------------------------------------------------------------

def handle_jsonrpc(msg):
    if not isinstance(msg, dict):
        return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}

    req_id = msg.get("id")
    method = msg.get("method", "")
    params = msg.get("params") or {}

    # Notifications have no id and expect no response
    if method.startswith("notifications/"):
        return None

    try:
        if method == "initialize":
            result = {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"subscribe": False, "listChanged": False},
                },
                "serverInfo": SERVER_INFO,
            }
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call":
            tname = params.get("name")
            targs = params.get("arguments") or {}
            try:
                payload = call_tool(tname, targs)
                result = {
                    "content": [{"type": "text", "text": json.dumps(payload, indent=2)}],
                    "structuredContent": payload if isinstance(payload, dict) else {"result": payload},
                    "isError": False,
                }
            except Exception as exc:
                result = {
                    "content": [{"type": "text", "text": json.dumps({"error": str(exc)})}],
                    "isError": True,
                }
        elif method == "resources/list":
            result = {"resources": list_resources()}
        elif method == "resources/read":
            result = {"contents": read_resource(params.get("uri", ""))}
        else:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": "Method not found: {}".format(method)},
            }

        return {"jsonrpc": "2.0", "id": req_id, "result": result}
    except Exception as exc:
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32603, "message": str(exc), "data": traceback.format_exc(limit=4)},
        }


# ---------------------------------------------------------------------------
# Transport 1: Stdio (newline-delimited JSON-RPC)
# ---------------------------------------------------------------------------

def run_stdio():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            resp = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
            continue

        if isinstance(msg, list):
            resps = [r for r in (handle_jsonrpc(m) for m in msg) if r is not None]
            if resps:
                sys.stdout.write(json.dumps(resps) + "\n")
                sys.stdout.flush()
        else:
            resp = handle_jsonrpc(msg)
            if resp is not None:
                sys.stdout.write(json.dumps(resp) + "\n")
                sys.stdout.flush()


# ---------------------------------------------------------------------------
# Transport 2: Streamable HTTP (behind Apache ProxyPass /legacy/mcp)
# ---------------------------------------------------------------------------

class MCPHTTPHandler(http.server.BaseHTTPRequestHandler):
    api_key = None

    def log_message(self, fmt, *args):
        sys.stderr.write("[mcp-http] {} - {}\n".format(self.address_string(), fmt % args))

    def _send_json(self, status, payload):
        body = json.dumps(payload, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _check_auth(self):
        if not self.api_key:
            return True
        auth = self.headers.get("Authorization", "")
        if auth == "Bearer {}".format(self.api_key):
            return True
        self._send_json(401, {"error": "Unauthorized: missing or invalid Bearer token"})
        return False

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0].rstrip("/")
        if path.endswith("/health"):
            self._send_json(200, {
                "status": "ok",
                "server": SERVER_INFO,
                "protocolVersion": PROTOCOL_VERSION,
                "transport": "streamable-http",
                "toolsCount": len(TOOLS),
                "resourcesCount": len(list_resources()),
                "pythonVersion": sys.version.split()[0],
                "uptimeSeconds": round(time.time() - START_TIME, 1),
            })
            return
        self._send_json(200, {
            "service": "OMDI & KINETQL Legacy Toolkit MCP Server",
            "protocolVersion": PROTOCOL_VERSION,
            "transport": "MCP Streamable HTTP (POST JSON-RPC 2.0 to this endpoint)",
            "healthEndpoint": "health",
            "tools": [t["name"] for t in TOOLS],
            "resources": [r["uri"] for r in list_resources()],
        })

    def do_POST(self):
        if not self._check_auth():
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > 2 * 1024 * 1024:
            self._send_json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Content-Length"}})
            return

        raw = self.rfile.read(length)
        try:
            msg = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
            return

        if isinstance(msg, list):
            resps = [r for r in (handle_jsonrpc(m) for m in msg) if r is not None]
            if not resps:
                self.send_response(202)
                self.end_headers()
                return
            self._send_json(200, resps)
            return

        resp = handle_jsonrpc(msg)
        if resp is None:
            self.send_response(202)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            return
        self._send_json(200, resp)


class ThreadingMCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def run_http(host, port, api_key=None):
    handler = type("BoundMCPHandler", (MCPHTTPHandler,), {"api_key": api_key})
    httpd = ThreadingMCPServer((host, port), handler)
    sys.stderr.write("[mcp-http] Listening on http://{}:{}/mcp ({} tools, Python {})\n".format(
        host, port, len(TOOLS), sys.version.split()[0]
    ))
    sys.stderr.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


def main():
    parser = argparse.ArgumentParser(description="OMDI & KINETQL Legacy Toolkit MCP Server")
    parser.add_argument("--http", action="store_true", help="Run as Streamable HTTP server instead of stdio")
    parser.add_argument("--host", default="127.0.0.1", help="HTTP bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8085, help="HTTP bind port (default: 8085)")
    parser.add_argument("--api-key", default=os.environ.get("MCP_API_KEY"), help="Optional Bearer token for HTTP mode")
    args = parser.parse_args()

    if args.http:
        run_http(args.host, args.port, api_key=args.api_key)
    else:
        run_stdio()


if __name__ == "__main__":
    main()
