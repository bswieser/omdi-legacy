"""
Dimensional-analysis unit engine modernized from OMDIUnit
(UnitId.java, UnitManager.java, SIPrefix.java, omdiunit.cpp, unitdata.cpp).

Supports:
  - 7 SI base dimensions (L, M, T, I, Theta, N, J) + plane angle (rad)
  - Legacy 32-bit bit-packed UnitId encoding
  - Full compound unit expressions: kJ/(mol*K), kg*m^2/s^2, m*s^-1, Btu/(lbm*R)
  - All 20 SI prefixes (y..Y plus ASCII u for micro)
  - Affine temperature scale conversions (K, °C/C/degC, °F/F/degF, °R/R/degR)
    versus interval temperature conversions inside compound units
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from .data_loader import load_units

BASE_SI_SYMBOLS = ("m", "kg", "s", "A", "K", "mol", "cd", "rad")
UNIT_ID_SPEC = (
    ("L", 6, 0),
    ("M", 4, 6),
    ("T", 6, 10),
    ("I", 4, 16),
    ("Theta", 3, 20),
    ("N", 3, 23),
    ("J", 2, 26),
)

TEMP_DIM_TUPLE = (0, 0, 0, 0, 1, 0, 0, 0)
TEMP_SHORTHAND = {"C": "°C", "F": "°F", "R": "°R"}
TEMP_UNITS_EXPLICIT = {"K", "°C", "degC", "°F", "degF", "°R", "degR", "R"}


class UnitError(ValueError):
    """Raised when a unit expression cannot be parsed or is unknown."""


class UnitIncompatibilityError(UnitError):
    """Raised when attempting to convert or add dimensionally incompatible units."""


@dataclass(frozen=True)
class Dimension:
    """8-dimensional vector over (L, M, T, I, Theta, N, J, angle)."""

    L: int = 0
    M: int = 0
    T: int = 0
    I: int = 0
    Theta: int = 0
    N: int = 0
    J: int = 0
    angle: int = 0

    @classmethod
    def from_tuple(cls, vals: tuple[int, ...] | list[int]) -> "Dimension":
        if len(vals) == 7:
            return cls(*vals, 0)
        return cls(*vals[:8])

    def as_tuple(self) -> tuple[int, int, int, int, int, int, int, int]:
        return (self.L, self.M, self.T, self.I, self.Theta, self.N, self.J, self.angle)

    def as_dict(self) -> dict[str, int]:
        return {
            "L": self.L,
            "M": self.M,
            "T": self.T,
            "I": self.I,
            "Theta": self.Theta,
            "N": self.N,
            "J": self.J,
            "angle": self.angle,
        }

    def is_dimensionless(self) -> bool:
        return self.as_tuple() == (0, 0, 0, 0, 0, 0, 0, 0)

    def __mul__(self, other: "Dimension") -> "Dimension":
        return Dimension(*(a + b for a, b in zip(self.as_tuple(), other.as_tuple())))

    def __truediv__(self, other: "Dimension") -> "Dimension":
        return Dimension(*(a - b for a, b in zip(self.as_tuple(), other.as_tuple())))

    def __pow__(self, exp: int) -> "Dimension":
        return Dimension(*(a * exp for a in self.as_tuple()))

    def unit_id(self) -> int:
        """Pack the 7 SI base dimensions into the legacy 32-bit OMDI UnitId bitfield."""
        vals = self.as_tuple()
        uid = 0
        for idx, (_name, bits, pos) in enumerate(UNIT_ID_SPEC):
            mask = (1 << bits) - 1
            uid |= (vals[idx] & mask) << pos
        return uid

    def format_si(self) -> str:
        """Format as canonical base SI unit string (matching omdiunit.cpp StringFromId)."""
        parts: list[str] = []
        for sym, exp in zip(BASE_SI_SYMBOLS, self.as_tuple()):
            if exp == 0:
                continue
            parts.append(sym if exp == 1 else f"{sym}^{exp}")
        return "*".join(parts) if parts else "1"


@dataclass(frozen=True)
class ParsedUnit:
    """Result of parsing a compound unit string."""

    expr: str
    dims: Dimension
    factor: float
    offset: float  # non-zero only for standalone affine temperature scales (°C, °F)
    is_si: bool
    is_affine_temperature: bool

    def to_si(self, value: float) -> float:
        if self.is_affine_temperature:
            return value * self.factor + self.offset
        return value * self.factor

    def from_si(self, si_value: float) -> float:
        if self.is_affine_temperature:
            return (si_value - self.offset) / self.factor
        return si_value / self.factor


@lru_cache(maxsize=1)
def _unit_registry() -> tuple[
    dict[str, dict[str, Any]],
    list[tuple[str, float, str]],
    dict[tuple[int, ...], dict[str, Any]],
    list[dict[str, Any]],
]:
    data = load_units()
    by_sym: dict[str, dict[str, Any]] = {}
    for u in data["units"]:
        by_sym[u["symbol"]] = u
        for alias in u.get("aliases", []):
            by_sym.setdefault(alias, u)

    # Prefixes sorted longest-first so 'da' matches before 'd'
    prefixes: list[tuple[str, float, str]] = []
    for p in data["prefixes"]:
        prefixes.append((p["symbol"], float(p["factor"]), p["name"]))
        for a in p.get("aliases", []):
            prefixes.append((a, float(p["factor"]), p["name"]))
    prefixes.sort(key=lambda t: len(t[0]), reverse=True)

    quantities_by_dim: dict[tuple[int, ...], dict[str, Any]] = {}
    for q in data["quantities"]:
        key = tuple(q["dims"])
        quantities_by_dim.setdefault(key, q)

    return by_sym, prefixes, quantities_by_dim, data["units"]


def list_units(category: str | None = None) -> list[dict[str, Any]]:
    """Return all registered units (optionally filtered by category)."""
    _, _, _, all_units = _unit_registry()
    if category is None:
        return list(all_units)
    return [u for u in all_units if u["category"] == category]


def _resolve_atomic_unit(token: str) -> tuple[dict[str, Any], float, bool]:
    """
    Resolve a single unit token (possibly prefixed, e.g. 'kPa', 'cm', 'uF', 'cP').
    Returns (unit_dict, total_factor_to_si, has_prefix).
    """
    by_sym, prefixes, _, _ = _unit_registry()

    if token in by_sym:
        u = by_sym[token]
        return u, float(u["to_si_factor"]), False

    # Try SI prefix + prefixable base unit
    for psym, pfactor, _pname in prefixes:
        if token.startswith(psym) and len(token) > len(psym):
            rest = token[len(psym):]
            if rest in by_sym:
                u = by_sym[rest]
                if u.get("prefixable", False):
                    return u, pfactor * float(u["to_si_factor"]), True

    raise UnitError(f"Unknown unit symbol: {token!r}")


def _tokenize_unit(expr: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    i = 0
    n = len(expr)
    while i < n:
        ch = expr[i]
        if ch.isspace():
            i += 1
            continue
        if ch in "()*":
            tokens.append((ch, ch))
            i += 1
            continue
        if ch in "·•":
            tokens.append(("*", ch))
            i += 1
            continue
        if ch == "^":
            tokens.append(("^", "^"))
            i += 1
            continue
        if ch == "/" and not (
            # Legacy OMDI natural constant unit starting with '/' like /R, /c, /N\a, /g\n, /m\e
            (i == 0 or expr[i - 1] in "(* ")
            and i + 1 < n
            and (expr[i + 1].isalpha() or expr[i + 1] == "π")
            and _looks_like_legacy_constant(expr, i)
        ):
            tokens.append(("/", "/"))
            i += 1
            continue
        if ch == "*" and i + 1 < n and expr[i + 1] == "*":
            tokens.append(("^", "**"))
            i += 2
            continue
        # Signed integer exponent right after '^'
        if tokens and tokens[-1][0] == "^" and (ch in "+-" or ch.isdigit()):
            j = i
            if expr[j] in "+-":
                j += 1
            while j < n and expr[j].isdigit():
                j += 1
            tokens.append(("INT", expr[i:j]))
            i = j
            continue
        # Plain dimensionless '1'
        if ch == "1" and (i + 1 == n or expr[i + 1] in " */^()·•"):
            tokens.append(("ONE", "1"))
            i += 1
            continue
        # Unit identifier (letters, digits inside like l.y. or /a\0, _, \, °, µ, Ω, Å, π, %, .)
        j = i
        if ch == "/":
            j += 1  # legacy constant prefix '/'
        while j < n and expr[j] not in " \t\n()*^/·•":
            j += 1
        sym = expr[i:j]
        if not sym:
            raise UnitError(f"Unexpected character {ch!r} in unit expression {expr!r}")
        tokens.append(("SYM", sym))
        i = j
    return tokens


def _looks_like_legacy_constant(expr: str, pos: int) -> bool:
    by_sym, _, _, _ = _unit_registry()
    j = pos + 1
    n = len(expr)
    while j < n and expr[j] not in " \t\n()*^/·•":
        j += 1
    cand = expr[pos:j]
    return cand in by_sym


class _UnitExprParser:
    def __init__(self, tokens: list[tuple[str, str]], raw: str) -> None:
        self.tokens = tokens
        self.raw = raw
        self.pos = 0

    def peek(self) -> tuple[str, str] | None:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def consume(self, expected: str | None = None) -> tuple[str, str]:
        tok = self.peek()
        if tok is None:
            raise UnitError(f"Unexpected end of unit expression {self.raw!r}")
        if expected is not None and tok[0] != expected:
            raise UnitError(f"Expected {expected!r}, got {tok[1]!r} in {self.raw!r}")
        self.pos += 1
        return tok

    def parse(self) -> tuple[Dimension, float, bool, list[tuple[dict[str, Any], int, bool]]]:
        dims, factor, is_si, items = self._parse_mul_div()
        if self.peek() is not None:
            raise UnitError(f"Unexpected trailing token {self.peek()[1]!r} in {self.raw!r}")
        return dims, factor, is_si, items

    def _parse_mul_div(self) -> tuple[Dimension, float, bool, list[tuple[dict[str, Any], int, bool]]]:
        dims, factor, is_si, items = self._parse_pow()
        while True:
            tok = self.peek()
            if tok is None or tok[0] == ")":
                break
            if tok[0] == "*":
                self.consume("*")
                d2, f2, si2, it2 = self._parse_pow()
                dims = dims * d2
                factor *= f2
                is_si = is_si and si2
                items.extend(it2)
            elif tok[0] == "/":
                self.consume("/")
                d2, f2, si2, it2 = self._parse_pow()
                dims = dims / d2
                factor /= f2
                is_si = is_si and si2
                items.extend([(u, -exp, hp) for u, exp, hp in it2])
            elif tok[0] in ("SYM", "("):
                # Implicit multiplication (e.g. 'N m' or 'kg m^2')
                d2, f2, si2, it2 = self._parse_pow()
                dims = dims * d2
                factor *= f2
                is_si = is_si and si2
                items.extend(it2)
            else:
                break
        return dims, factor, is_si, items

    def _parse_pow(self) -> tuple[Dimension, float, bool, list[tuple[dict[str, Any], int, bool]]]:
        dims, factor, is_si, items = self._parse_atom()
        tok = self.peek()
        if tok is not None and tok[0] == "^":
            self.consume("^")
            exp_tok = self.consume("INT")
            exp = int(exp_tok[1])
            dims = dims ** exp
            factor = factor ** exp
            items = [(u, e * exp, hp) for u, e, hp in items]
        return dims, factor, is_si, items

    def _parse_atom(self) -> tuple[Dimension, float, bool, list[tuple[dict[str, Any], int, bool]]]:
        tok = self.peek()
        if tok is None:
            raise UnitError(f"Unexpected end of unit expression {self.raw!r}")
        if tok[0] == "(":
            self.consume("(")
            res = self._parse_mul_div()
            self.consume(")")
            return res
        if tok[0] == "ONE":
            self.consume("ONE")
            return Dimension(), 1.0, True, []
        if tok[0] == "SYM":
            _, sym = self.consume("SYM")
            u, fac, has_prefix = _resolve_atomic_unit(sym)
            return Dimension.from_tuple(u["dims"]), fac, bool(u["is_si"]), [(u, 1, has_prefix)]
        raise UnitError(f"Unexpected token {tok[1]!r} in unit expression {self.raw!r}")


@lru_cache(maxsize=512)
def parse_unit(expr: str) -> ParsedUnit:
    """Parse a compound unit expression (e.g. 'kJ/(mol*K)', 'kg*m^2/s^2', '°C', 'psi')."""
    s = expr.strip()
    if not s or s == "1":
        return ParsedUnit(expr="1", dims=Dimension(), factor=1.0, offset=0.0, is_si=True, is_affine_temperature=False)

    tokens = _tokenize_unit(s)
    dims, factor, is_si, items = _UnitExprParser(tokens, s).parse()

    # Check if this is a standalone affine temperature scale (°C or °F with exponent 1)
    is_affine = False
    offset = 0.0
    if len(items) == 1:
        u, exp, has_prefix = items[0]
        if exp == 1 and not has_prefix and u["to_si_offset"] != 0.0:
            is_affine = True
            offset = float(u["to_si_offset"])

    return ParsedUnit(
        expr=s,
        dims=dims,
        factor=factor,
        offset=offset,
        is_si=is_si,
        is_affine_temperature=is_affine,
    )


def _disambiguate_pair(from_unit: str, to_unit: str) -> tuple[ParsedUnit, ParsedUnit]:
    """
    Resolve C/F/R temperature shorthand when converting between temperature scales,
    while preserving C (Coulomb) and F (Farad) for electrical conversions.
    """
    f_str = from_unit.strip()
    t_str = to_unit.strip()

    f_temp_cand = TEMP_SHORTHAND.get(f_str, f_str)
    t_temp_cand = TEMP_SHORTHAND.get(t_str, t_str)

    # First try exact parsing
    u_from = parse_unit(f_str)
    u_to = parse_unit(t_str)
    if u_from.dims == u_to.dims:
        # Both 'C' -> 'C' is identity either way; if both are temperature shorthands like 'C' and 'F' they have different electrical dims!
        return u_from, u_to

    # If either is a temperature shorthand (C/F/R), check if temperature interpretation matches!
    if f_str in TEMP_SHORTHAND or t_str in TEMP_SHORTHAND:
        u_from_t = parse_unit(f_temp_cand)
        u_to_t = parse_unit(t_temp_cand)
        if u_from_t.dims == u_to_t.dims:
            return u_from_t, u_to_t

    return u_from, u_to


def is_compatible(from_unit: str, to_unit: str) -> bool:
    """Return True if two unit expressions share the exact same physical dimensions."""
    u1, u2 = _disambiguate_pair(from_unit, to_unit)
    return u1.dims == u2.dims


def convert(value: float, from_unit: str, to_unit: str) -> float:
    """
    Convert a numeric value from `from_unit` to `to_unit`.
    Supports affine temperature scales (K, C/°C/degC, F/°F/degF, R/°R/degR)
    as well as arbitrary compound engineering units (e.g. 'kJ/(mol*K)' -> 'Btu/(lbmol*R)').
    """
    u_from, u_to = _disambiguate_pair(from_unit, to_unit)
    if u_from.dims != u_to.dims:
        raise UnitIncompatibilityError(
            f"Incompatible units: {from_unit!r} ({u_from.dims.format_si()}) "
            f"vs {to_unit!r} ({u_to.dims.format_si()})"
        )
    si_val = u_from.to_si(float(value))
    return u_to.from_si(si_val)


def decompose_to_si(unit_str: str, *, temperature_shorthand: bool = False) -> dict[str, Any]:
    """Decompose a unit expression into its 7-SI-dimension vector, bit-packed UnitId, and SI factor."""
    s = unit_str.strip()
    if temperature_shorthand and s in TEMP_SHORTHAND:
        s = TEMP_SHORTHAND[s]
    pu = parse_unit(s)
    _, _, quantities_by_dim, _ = _unit_registry()
    q_info = quantities_by_dim.get(pu.dims.as_tuple())
    return {
        "input": unit_str,
        "si_unit": pu.dims.format_si(),
        "dims": pu.dims.as_dict(),
        "dim_vector": list(pu.dims.as_tuple()),
        "unit_id": pu.dims.unit_id(),
        "unit_id_hex": f"0x{pu.dims.unit_id():08X}",
        "factor_to_si": pu.factor,
        "offset_to_si": pu.offset,
        "is_si": pu.is_si,
        "is_affine_temperature": pu.is_affine_temperature,
        "quantity": q_info["what"] if q_info else None,
        "quantity_name": q_info["name"] if q_info else None,
        "si_symbol": q_info.get("symbol") if q_info else None,
    }
