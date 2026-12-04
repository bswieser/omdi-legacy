"""
Recursive-descent calculator supporting [unit] literals and dimensional algebra
(modernized from OMDIContent/Rdp.java).

Examples:
  100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])
  (0.5 * 10[kg] * (12[m/s])^2) -> kJ
  100[degC] in [degF]
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any

from .units import (
    Dimension,
    TEMP_SHORTHAND,
    UnitError,
    UnitIncompatibilityError,
    convert,
    decompose_to_si,
    parse_unit,
)


@dataclass(frozen=True)
class Quantity:
    """A physical quantity represented in canonical SI base units alongside display metadata."""

    si_value: float
    dims: Dimension
    display_unit: str | None = None
    display_value: float | None = None

    @property
    def value(self) -> float:
        return self.display_value if self.display_value is not None else self.si_value

    @property
    def unit(self) -> str:
        return self.display_unit if self.display_unit is not None else self.dims.format_si()

    def to(self, target_unit: str) -> "Quantity":
        t = target_unit.strip()
        if t in TEMP_SHORTHAND and self.dims == Dimension(Theta=1):
            t = TEMP_SHORTHAND[t]
        pu = parse_unit(t)
        if pu.dims != self.dims:
            raise UnitIncompatibilityError(
                f"Cannot convert {self.dims.format_si()} to {target_unit!r} ({pu.dims.format_si()})"
            )
        return Quantity(
            si_value=self.si_value,
            dims=self.dims,
            display_unit=target_unit.strip(),
            display_value=pu.from_si(self.si_value),
        )

    def to_dict(self) -> dict[str, Any]:
        info = decompose_to_si(self.dims.format_si())
        return {
            "value": self.value,
            "unit": self.unit,
            "si_value": self.si_value,
            "si_unit": self.dims.format_si(),
            "dims": self.dims.as_dict(),
            "unit_id": self.dims.unit_id(),
            "quantity": info["quantity"],
        }


BUILTIN_CONSTANTS: dict[str, Quantity] = {
    "pi": Quantity(math.pi, Dimension()),
    "e": Quantity(math.e, Dimension()),
    "R": Quantity(8.314462618, parse_unit("J/(mol*K)").dims),
    "Na": Quantity(6.02214076e23, parse_unit("1/mol").dims),
    "kB": Quantity(1.380649e-23, parse_unit("J/K").dims),
    "h": Quantity(6.62607015e-34, parse_unit("J*s").dims),
    "c": Quantity(299792458.0, parse_unit("m/s").dims),
    "g0": Quantity(9.80665, parse_unit("m/s^2").dims),
}


_EXPR_TOKEN_RE = re.compile(
    r"""
    (?P<space>\s+)
    | (?P<arrow>->)
    | (?P<unit>\[[^\]]+\])
    | (?P<num>(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)
    | (?P<ident>[A-Za-z_][A-Za-z0-9_]*)
    | (?P<pow>\*\*|\^)
    | (?P<op>[+\-*/(),])
    | (?P<bad>.)
    """,
    re.VERBOSE,
)


def _tokenize_expr(expr: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    for m in _EXPR_TOKEN_RE.finditer(expr):
        kind = m.lastgroup
        assert kind is not None
        if kind == "space":
            continue
        if kind == "bad":
            raise SyntaxError(f"Unexpected character {m.group()!r} in expression {expr!r}")
        if kind == "unit":
            tokens.append(("UNIT", m.group()[1:-1].strip()))
        elif kind == "pow":
            tokens.append(("^", "^"))
        elif kind == "arrow":
            tokens.append(("ARROW", "->"))
        elif kind == "op":
            tokens.append((m.group(), m.group()))
        else:
            tokens.append((kind.upper(), m.group()))
    return tokens


class _RDPParser:
    def __init__(self, tokens: list[tuple[str, str]], env: dict[str, Quantity]) -> None:
        self.tokens = tokens
        self.env = env
        self.pos = 0

    def peek(self) -> tuple[str, str] | None:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def consume(self, expected: str | None = None) -> tuple[str, str]:
        tok = self.peek()
        if tok is None:
            raise SyntaxError("Unexpected end of expression")
        if expected is not None and tok[0] != expected:
            raise SyntaxError(f"Expected {expected!r}, got {tok[1]!r}")
        self.pos += 1
        return tok

    def parse_top(self) -> Quantity:
        val = self.parse_add()
        tok = self.peek()
        if tok is not None and (
            tok[0] == "ARROW" or (tok[0] == "IDENT" and tok[1].lower() in ("in", "as", "to"))
        ):
            self.consume()
            nxt = self.peek()
            if nxt is None:
                raise SyntaxError("Expected target unit after conversion operator")
            if nxt[0] == "UNIT":
                target = self.consume("UNIT")[1]
            else:
                # Consume rest of expression as unit string
                parts = []
                while self.peek() is not None:
                    parts.append(self.consume()[1])
                target = "".join(parts)
            val = val.to(target)
        if self.peek() is not None:
            raise SyntaxError(f"Unexpected trailing token {self.peek()[1]!r}")
        return val

    def parse_add(self) -> Quantity:
        left = self.parse_mul()
        while True:
            tok = self.peek()
            if tok is None or tok[0] not in ("+", "-"):
                break
            op = self.consume()[0]
            right = self.parse_mul()
            if left.dims != right.dims:
                raise UnitIncompatibilityError(
                    f"Cannot {'add' if op == '+' else 'subtract'} incompatible dimensions: "
                    f"{left.dims.format_si()} vs {right.dims.format_si()}"
                )
            si = left.si_value + right.si_value if op == "+" else left.si_value - right.si_value
            left = Quantity(si_value=si, dims=left.dims)
        return left

    def parse_mul(self) -> Quantity:
        left = self.parse_unary()
        while True:
            tok = self.peek()
            if tok is None or tok[0] not in ("*", "/"):
                break
            op = self.consume()[0]
            right = self.parse_unary()
            if op == "*":
                left = Quantity(si_value=left.si_value * right.si_value, dims=left.dims * right.dims)
            else:
                if right.si_value == 0.0:
                    raise ZeroDivisionError("Division by zero")
                left = Quantity(si_value=left.si_value / right.si_value, dims=left.dims / right.dims)
        return left

    def parse_unary(self) -> Quantity:
        tok = self.peek()
        if tok is not None and tok[0] in ("+", "-"):
            op = self.consume()[0]
            # Special case: -40[degC] should apply unary minus to the scalar BEFORE affine unit attachment!
            nxt = self.peek()
            if nxt is not None and nxt[0] == "NUM" and self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1][0] == "UNIT":
                num = float(self.consume("NUM")[1])
                if op == "-":
                    num = -num
                unit_str = self.consume("UNIT")[1]
                return self._attach_unit(num, unit_str)
            val = self.parse_unary()
            return Quantity(-val.si_value, val.dims) if op == "-" else val
        return self.parse_pow()

    def parse_pow(self) -> Quantity:
        base = self.parse_postfix()
        tok = self.peek()
        if tok is not None and tok[0] == "^":
            self.consume("^")
            exp_q = self.parse_unary()
            if not exp_q.dims.is_dimensionless():
                raise UnitIncompatibilityError(f"Exponent must be dimensionless, got {exp_q.dims.format_si()}")
            exp = exp_q.si_value
            if base.dims.is_dimensionless():
                return Quantity(base.si_value ** exp, Dimension())
            if abs(exp - round(exp)) > 1e-9:
                # Allow rational powers if every non-zero dimension is cleanly divisible
                new_dims = []
                for d in base.dims.as_tuple():
                    nd = d * exp
                    if abs(nd - round(nd)) > 1e-9:
                        raise UnitIncompatibilityError(
                            f"Non-integer resulting dimension when raising {base.dims.format_si()} to {exp}"
                        )
                    new_dims.append(int(round(nd)))
                return Quantity(base.si_value ** exp, Dimension.from_tuple(new_dims))
            iexp = int(round(exp))
            return Quantity(base.si_value ** iexp, base.dims ** iexp)
        return base

    def _attach_unit(self, scalar: float, unit_str: str) -> Quantity:
        u_str = unit_str.strip()
        # Allow [C], [F], [R] inside unit literals only if explicit °C/degC; wait:
        # What if user writes 25[C] vs 10[C]? Keep degC/°C unambiguous, OR allow [degC]/[°C]/[F]?
        # Actually, parse_unit handles degC, °C, degF, °F, R, degR, °R natively!
        pu = parse_unit(u_str)
        return Quantity(si_value=pu.to_si(scalar), dims=pu.dims)

    def parse_postfix(self) -> Quantity:
        val = self.parse_primary()
        while self.peek() is not None and self.peek()[0] == "UNIT":
            unit_str = self.consume("UNIT")[1]
            if val.dims.is_dimensionless():
                val = self._attach_unit(val.si_value, unit_str)
            else:
                pu = parse_unit(unit_str)
                if pu.is_affine_temperature:
                    raise UnitError(f"Cannot multiply affine temperature unit {unit_str!r} onto dimensional quantity")
                val = Quantity(si_value=val.si_value * pu.factor, dims=val.dims * pu.dims)
        return val

    def parse_primary(self) -> Quantity:
        tok = self.peek()
        if tok is None:
            raise SyntaxError("Unexpected end of expression")

        if tok[0] == "NUM":
            num = float(self.consume("NUM")[1])
            return Quantity(si_value=num, dims=Dimension())

        if tok[0] == "(":
            self.consume("(")
            val = self.parse_add()
            self.consume(")")
            return val

        if tok[0] == "IDENT":
            name = self.consume("IDENT")[1]
            if self.peek() is not None and self.peek()[0] == "(":
                return self._parse_func_call(name)
            if name in self.env:
                return self.env[name]
            if name in BUILTIN_CONSTANTS:
                return BUILTIN_CONSTANTS[name]
            raise NameError(f"Unknown identifier: {name!r}")

        raise SyntaxError(f"Unexpected token {tok[1]!r}")

    def _parse_func_call(self, name: str) -> Quantity:
        self.consume("(")
        args: list[Quantity] = []
        if self.peek() is not None and self.peek()[0] != ")":
            args.append(self.parse_add())
            while self.peek() is not None and self.peek()[0] == ",":
                self.consume(",")
                args.append(self.parse_add())
        self.consume(")")

        fn = name.lower()
        if fn == "sqrt" and len(args) == 1:
            q = args[0]
            if q.si_value < 0:
                raise ValueError("sqrt of negative value")
            new_dims = []
            for d in q.dims.as_tuple():
                if d % 2 != 0:
                    raise UnitIncompatibilityError(f"Cannot take sqrt of odd dimension in {q.dims.format_si()}")
                new_dims.append(d // 2)
            return Quantity(math.sqrt(q.si_value), Dimension.from_tuple(new_dims))

        if fn == "abs" and len(args) == 1:
            return Quantity(abs(args[0].si_value), args[0].dims)

        if fn in ("sin", "cos", "tan") and len(args) == 1:
            q = args[0]
            if not (q.dims.is_dimensionless() or q.dims == Dimension(angle=1)):
                raise UnitIncompatibilityError(f"{name}() requires dimensionless or angle argument")
            val = getattr(math, fn)(q.si_value)
            return Quantity(val, Dimension())

        if fn in ("asin", "acos", "atan") and len(args) == 1:
            q = args[0]
            if not q.dims.is_dimensionless():
                raise UnitIncompatibilityError(f"{name}() requires dimensionless argument")
            return Quantity(getattr(math, fn)(q.si_value), Dimension(angle=1))

        if fn in ("exp", "ln", "log", "log10") and len(args) == 1:
            q = args[0]
            if not q.dims.is_dimensionless():
                raise UnitIncompatibilityError(f"{name}() requires dimensionless argument")
            if fn in ("ln", "log"):
                return Quantity(math.log(q.si_value), Dimension())
            if fn == "log10":
                return Quantity(math.log10(q.si_value), Dimension())
            return Quantity(math.exp(q.si_value), Dimension())

        if fn == "pow" and len(args) == 2:
            base, exp_q = args
            if not exp_q.dims.is_dimensionless():
                raise UnitIncompatibilityError("pow() exponent must be dimensionless")
            exp = exp_q.si_value
            if base.dims.is_dimensionless():
                return Quantity(base.si_value ** exp, Dimension())
            iexp = int(round(exp))
            if abs(exp - iexp) > 1e-9:
                raise UnitIncompatibilityError("pow() with dimensional base requires integer exponent")
            return Quantity(base.si_value ** iexp, base.dims ** iexp)

        if fn in ("min", "max") and len(args) >= 1:
            dims = args[0].dims
            for a in args[1:]:
                if a.dims != dims:
                    raise UnitIncompatibilityError(f"{name}() arguments must have identical dimensions")
            val = min(a.si_value for a in args) if fn == "min" else max(a.si_value for a in args)
            return Quantity(val, dims)

        raise NameError(f"Unknown function or wrong argument count: {name}({len(args)} args)")


def evaluate(
    expression: str,
    *,
    variables: dict[str, Quantity | float] | None = None,
    to_unit: str | None = None,
) -> Quantity:
    """Evaluate a [unit]-aware mathematical expression using recursive descent."""
    env: dict[str, Quantity] = {}
    if variables:
        for k, v in variables.items():
            env[k] = v if isinstance(v, Quantity) else Quantity(float(v), Dimension())
    tokens = _tokenize_expr(expression)
    if not tokens:
        raise SyntaxError("Empty expression")
    result = _RDPParser(tokens, env).parse_top()
    if to_unit is not None:
        result = result.to(to_unit)
    return result
