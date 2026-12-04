"""
Periodic table database (105 elements + 287 natural isotopes) and chemical
formula molar-mass parser (modernized from OMDIElem / MassCalc / EParser.cpp).
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Any

from .data_loader import load_elements

AMU_KG = 1.6605402e-27

# Common hydrogen isotope symbols used in chemical formulas (e.g. D2O in RPP)
SPECIAL_ISOTOPE_SYMBOLS: dict[str, dict[str, Any]] = {
    "D": {"z": 1, "symbol": "D", "name": "deuterium", "mass": 2.014102},
    "T": {"z": 1, "symbol": "T", "name": "tritium", "mass": 3.016049},
}


@lru_cache(maxsize=1)
def _element_index() -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], dict[str, dict[str, Any]], dict[int, dict[str, Any]]]:
    data = load_elements()
    elems = data["elements"]
    by_symbol = {e["symbol"]: e for e in elems}
    by_name = {e["name"].lower(): e for e in elems}
    by_z = {e["z"]: e for e in elems}
    return elems, by_symbol, by_name, by_z


def get_element(query: int | str) -> dict[str, Any]:
    """Look up an element by atomic number Z, symbol (e.g. 'Fe'), or name (e.g. 'iron')."""
    elems, by_symbol, by_name, by_z = _element_index()
    if isinstance(query, int):
        if query in by_z:
            return by_z[query]
        raise KeyError(f"Element atomic number out of range (1..105): {query}")

    q = str(query).strip()
    if not q:
        raise KeyError("Empty element query")
    if q.isdigit():
        z = int(q)
        if z in by_z:
            return by_z[z]
        raise KeyError(f"Element atomic number out of range (1..105): {z}")

    # Exact symbol match first
    if q in by_symbol:
        return by_symbol[q]
    # Case-insensitive symbol match
    q_low = q.lower()
    for sym, elem in by_symbol.items():
        if sym.lower() == q_low:
            return elem
    # Name match
    if q_low in by_name:
        return by_name[q_low]

    raise KeyError(f"Unknown element: {query!r}")


def list_elements(
    *,
    family: str | None = None,
    metal_class: str | None = None,
    state: str | None = None,
    period: int | None = None,
    group: int | None = None,
) -> list[dict[str, Any]]:
    """Filter the 105 elements by family, metal_class, standard state, period, or IUPAC group."""
    elems, _, _, _ = _element_index()
    out = elems
    if family is not None:
        f_low = family.strip().lower().replace(" ", "_")
        out = [e for e in out if e["family"].lower() == f_low]
    if metal_class is not None:
        m_low = metal_class.strip().lower()
        out = [e for e in out if e["metal_class"].lower() == m_low]
    if state is not None:
        s_low = state.strip().lower()
        out = [e for e in out if e["state"].lower() == s_low]
    if period is not None:
        out = [e for e in out if e["period"] == period]
    if group is not None:
        out = [e for e in out if e["group"] == group]
    return list(out)


def get_isotopes(query: int | str) -> list[dict[str, Any]]:
    """Return natural isotope abundance records for an element."""
    elem = get_element(query)
    return list(elem["isotopes"])


_TOKEN_RE = re.compile(
    r"""
    (?P<space>\s+)
    | (?P<sep>[.·•+])
    | (?P<open>[(\[{])
    | (?P<close>[)\]}])
    | (?P<num>\d+)
    | (?P<elem>[A-Z][a-z]?)
    | (?P<bad>.)
    """,
    re.VERBOSE,
)

_MATCHING_CLOSE = {"(": ")", "[": "]", "{": "}"}


def _parse_group(tokens: list[tuple[str, str]], pos: int, expected_close: str | None = None) -> tuple[dict[str, float], int]:
    counts: dict[str, float] = {}
    n = len(tokens)

    while pos < n:
        kind, val = tokens[pos]
        if kind == "sep":
            if expected_close is not None:
                raise ValueError(f"Unexpected hydrate separator {val!r} inside group")
            break
        if kind == "close":
            if expected_close is None or val != expected_close:
                raise ValueError(f"Unmatched closing bracket {val!r}")
            return counts, pos + 1
        if kind == "open":
            sub_counts, pos = _parse_group(tokens, pos + 1, _MATCHING_CLOSE[val])
            mult = 1.0
            if pos < n and tokens[pos][0] == "num":
                mult = float(tokens[pos][1])
                pos += 1
            for sym, cnt in sub_counts.items():
                counts[sym] = counts.get(sym, 0.0) + cnt * mult
        elif kind == "elem":
            pos += 1
            mult = 1.0
            if pos < n and tokens[pos][0] == "num":
                mult = float(tokens[pos][1])
                pos += 1
            counts[val] = counts.get(val, 0.0) + mult
        elif kind == "num":
            raise ValueError(f"Unexpected standalone number {val!r} in formula")
        else:
            raise ValueError(f"Invalid character {val!r} in chemical formula")

    if expected_close is not None:
        raise ValueError(f"Unclosed group; expected {expected_close!r}")
    return counts, pos


def parse_formula(formula: str) -> dict[str, float]:
    """
    Parse a chemical formula into a mapping of element symbol -> stoichiometric count.

    Supports:
      - Standard formulas: H2O, C6H12O6, Fe2O3
      - Nested parentheses/brackets: Ca3(PO4)2, K3[Fe(CN)6], Al2(SO4)3
      - Hydrates / adducts: CuSO4.5H2O, Na2CO3·10H2O, CuSO4+5H2O
      - Leading stoichiometric coefficients: 2H2O, 5H2O
      - Deuterium (D) and Tritium (T): D2O
    """
    if not formula or not formula.strip():
        raise ValueError("Empty chemical formula")

    _, by_symbol, _, _ = _element_index()
    tokens: list[tuple[str, str]] = []
    for m in _TOKEN_RE.finditer(formula):
        kind = m.lastgroup
        assert kind is not None
        if kind == "space":
            continue
        if kind == "bad":
            raise ValueError(f"Invalid character {m.group()!r} in formula {formula!r}")
        tokens.append((kind, m.group()))

    if not tokens:
        raise ValueError("Empty chemical formula")

    total: dict[str, float] = {}
    pos = 0
    n = len(tokens)
    while pos < n:
        lead_mult = 1.0
        if tokens[pos][0] == "num":
            lead_mult = float(tokens[pos][1])
            pos += 1
            if pos >= n or tokens[pos][0] == "sep":
                raise ValueError(f"Stoichiometric coefficient {lead_mult} not followed by a formula")

        seg_counts, pos = _parse_group(tokens, pos, expected_close=None)
        if not seg_counts:
            raise ValueError(f"Empty segment in formula {formula!r}")

        for sym, cnt in seg_counts.items():
            if sym not in by_symbol and sym not in SPECIAL_ISOTOPE_SYMBOLS:
                raise ValueError(f"Unknown element symbol {sym!r} in formula {formula!r}")
            total[sym] = total.get(sym, 0.0) + cnt * lead_mult

        if pos < n and tokens[pos][0] == "sep":
            pos += 1
            if pos >= n:
                raise ValueError(f"Trailing separator in formula {formula!r}")

    # Convert exact integer floats to int for clean serialization
    cleaned: dict[str, float] = {}
    for sym, cnt in total.items():
        cleaned[sym] = int(cnt) if cnt == int(cnt) else round(cnt, 6)
    return cleaned


def molar_mass(formula: str) -> dict[str, Any]:
    """Calculate molar mass (g/mol), molecular mass (kg), and elemental mass breakdown."""
    _, by_symbol, _, _ = _element_index()
    counts = parse_formula(formula)

    total_mass = 0.0
    raw_items: list[dict[str, Any]] = []
    for sym, cnt in counts.items():
        info = by_symbol[sym] if sym in by_symbol else SPECIAL_ISOTOPE_SYMBOLS[sym]
        subtotal = info["mass"] * cnt
        total_mass += subtotal
        raw_items.append({
            "symbol": sym,
            "name": info["name"],
            "z": info["z"],
            "count": cnt,
            "atomic_mass": info["mass"],
            "subtotal": round(subtotal, 6),
        })

    breakdown = []
    for item in raw_items:
        pct = (item["subtotal"] / total_mass * 100.0) if total_mass > 0 else 0.0
        breakdown.append({**item, "mass_pct": round(pct, 4)})

    return {
        "formula": formula.strip(),
        "molar_mass": round(total_mass, 6),
        "unit": "g/mol",
        "mass_kg_per_molecule": total_mass * AMU_KG,
        "counts": counts,
        "breakdown": breakdown,
    }


def mass_fraction(part_formula: str, whole_formula: str) -> dict[str, Any]:
    """Calculate the mass fraction of sub-formula B in whole formula A (legacy MassCalc B/A)."""
    part = molar_mass(part_formula)
    whole = molar_mass(whole_formula)
    frac = part["molar_mass"] / whole["molar_mass"] if whole["molar_mass"] > 0 else 0.0
    return {
        "part_formula": part["formula"],
        "whole_formula": whole["formula"],
        "part_mass": part["molar_mass"],
        "whole_mass": whole["molar_mass"],
        "mass_fraction": round(frac, 6),
        "mass_pct": round(frac * 100.0, 4),
    }
