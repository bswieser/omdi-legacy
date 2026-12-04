"""Numerical Integration, ODE Solvers, Root Finding, Regression, and Special Functions.

Modernized from OMDI Math Tools (`integrate.cpp`, `advanced.cpp`, `ZBRENT.C`,
`ZBRAC.C`, `roots.cpp`, `expfit.cpp`, `GAMMA.CPP`).
"""

from __future__ import annotations

import ast
import math
from typing import Callable, Dict, List, Sequence, Tuple
import numpy as np


# Safe math expression evaluator for CLI / string-expression compatibility (replaces Excel xlfEvaluate)
_SAFE_FUNCS: Dict[str, object] = {
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "asin": math.asin,
    "acos": math.acos,
    "atan": math.atan,
    "sinh": math.sinh,
    "cosh": math.cosh,
    "tanh": math.tanh,
    "exp": math.exp,
    "log": math.log,
    "ln": math.log,
    "log10": math.log10,
    "sqrt": math.sqrt,
    "abs": abs,
    "fabs": math.fabs,
    "pow": pow,
    "pi": math.pi,
    "e": math.e,
}


def compile_expr(expr: str, var_names: Sequence[str] = ("x",)) -> Callable[..., float]:
    """Compile a mathematical expression string safely using Python's AST."""
    normalized = expr.replace("^", "**")
    tree = ast.parse(normalized, mode="eval")
    allowed_names = set(_SAFE_FUNCS.keys()) | set(var_names)

    for node in ast.walk(tree):
        if isinstance(node, (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Load)):
            continue
        if isinstance(node, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.Mod, ast.UAdd, ast.USub)):
            continue
        if isinstance(node, ast.Name):
            if node.id not in allowed_names:
                raise ValueError(f"Disallowed identifier in expression: {node.id!r}")
            continue
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id not in _SAFE_FUNCS:
                raise ValueError("Only standard math functions are allowed in expressions")
            continue
        raise ValueError(f"Unsupported syntax in math expression: {type(node).__name__}")

    code = compile(tree, "<omdi_expr>", "eval")

    def _fn(*args: float) -> float:
        env = dict(_SAFE_FUNCS)
        for name, val in zip(var_names, args):
            env[name] = float(val)
        return float(eval(code, {"__builtins__": {}}, env))

    return _fn


# ---------------------------------------------------------------------------
# Numerical Integration
# ---------------------------------------------------------------------------

def integrate_rectangle(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Left-endpoint rectangle rule (`Integrate_Rectangle`)."""
    if len(xs) != len(ys) or len(xs) < 2:
        raise ValueError("xs and ys must have equal length >= 2")
    return sum(float(ys[i]) * (float(xs[i + 1]) - float(xs[i])) for i in range(len(xs) - 1))


def integrate_trapezoid(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Composite trapezoidal rule (`Integrate_Trapezoid`)."""
    if len(xs) != len(ys) or len(xs) < 2:
        raise ValueError("xs and ys must have equal length >= 2")
    return sum(
        0.5 * (float(ys[i]) + float(ys[i + 1])) * (float(xs[i + 1]) - float(xs[i]))
        for i in range(len(xs) - 1)
    )


def integrate_simpson13(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Composite Simpson's 1/3 rule on uniformly spaced points (`Integrate_Simpson13`).

    Requires an odd number of points (>= 3, i.e., an even number of intervals).
    If an even number of points is provided, applies Simpson 1/3 on the first n-1
    points and a final trapezoid step.
    """
    n = len(xs)
    if n != len(ys) or n < 3:
        raise ValueError("xs and ys must have equal length >= 3")
    dx = float(xs[1]) - float(xs[0])
    if n % 2 == 1:
        odd_sum = sum(float(ys[i]) for i in range(1, n - 1, 2))
        even_sum = sum(float(ys[i]) for i in range(2, n - 2, 2))
        return dx * (float(ys[0]) + float(ys[-1]) + 4.0 * odd_sum + 2.0 * even_sum) / 3.0
    # Fallback for even point count: Simpson 1/3 + final trapezoid
    return integrate_simpson13(xs[:-1], ys[:-1]) + 0.5 * (float(ys[-2]) + float(ys[-1])) * (float(xs[-1]) - float(xs[-2]))


def integrate_simpson_corrected(
    xs: Sequence[float],
    ys: Sequence[float],
    start_slope: float | None = None,
    end_slope: float | None = None,
) -> float:
    """Simpson's rule with endpoint derivative correction (`Integrate_Simpson`)."""
    n = len(xs)
    if n != len(ys) or n < 3:
        raise ValueError("xs and ys must have equal length >= 3")
    if n % 2 == 0:
        raise ValueError("Simpson end-corrected rule requires an odd number of points (even intervals)")
    dx = float(xs[1]) - float(xs[0])
    a = (float(ys[1]) - float(ys[0])) / dx if start_slope is None else float(start_slope)
    b = (float(ys[-1]) - float(ys[-2])) / dx if end_slope is None else float(end_slope)
    odd_sum = sum(float(ys[i]) for i in range(1, n - 1, 2))
    even_sum = sum(float(ys[i]) for i in range(2, n - 2, 2))
    return dx * (14.0 * (0.5 * (float(ys[0]) + float(ys[-1])) + even_sum) + 16.0 * odd_sum + dx * (a - b)) / 15.0


def integrate_romberg_tabular(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Richardson-extrapolated tabular Romberg integration (`Integrate_Romberg`)."""
    n = len(xs)
    if n != len(ys) or n < 3:
        raise ValueError("xs and ys must have equal length >= 3")
    i1 = integrate_trapezoid(xs, ys)
    i2 = sum(
        0.5 * (float(ys[i]) + float(ys[i + 2])) * (float(xs[i + 2]) - float(xs[i]))
        for i in range(0, n - 2, 2)
    )
    if (n - 1) % 2 == 1:
        # Include trailing single interval in coarse estimate so domains match
        i2 += 0.5 * (float(ys[-2]) + float(ys[-1])) * (float(xs[-1]) - float(xs[-2]))
    return i1 + (i1 - i2) / 3.0


def integrate_romberg(
    f: Callable[[float], float] | str,
    a: float,
    b: float,
    max_order: int = 10,
    tol: float = 1e-10,
) -> Tuple[float, List[List[float]]]:
    """Adaptive Romberg integration on a callable or expression over [a, b].

    Returns:
        (estimate, romberg_table)
    """
    fn = compile_expr(f, ("x",)) if isinstance(f, str) else f
    a_f, b_f = float(a), float(b)
    table: List[List[float]] = []

    h = b_f - a_f
    r0 = 0.5 * h * (fn(a_f) + fn(b_f))
    table.append([r0])

    for k in range(1, max_order):
        h *= 0.5
        midpoint_sum = sum(fn(a_f + (2 * i - 1) * h) for i in range(1, (1 << (k - 1)) + 1))
        row = [0.5 * table[k - 1][0] + h * midpoint_sum]
        factor = 4.0
        for m in range(1, k + 1):
            val = row[m - 1] + (row[m - 1] - table[k - 1][m - 1]) / (factor - 1.0)
            row.append(val)
            factor *= 4.0
        table.append(row)
        if k >= 2 and abs(row[k] - table[k - 1][k - 1]) < tol:
            return row[k], table

    return table[-1][-1], table


def integrate_block(x_step: float, y_step: float, z_grid: Sequence[Sequence[float]]) -> float:
    """2D volume integration by bilinear cell averaging (`Integrate_Block` / `IntegrateCylinder`)."""
    rows = len(z_grid)
    cols = len(z_grid[0]) if rows else 0
    if rows < 2 or cols < 2:
        raise ValueError("z_grid must be at least 2x2")
    area = float(x_step) * float(y_step)
    total = 0.0
    for r in range(rows - 1):
        for c in range(cols - 1):
            avg = 0.25 * (
                float(z_grid[r][c])
                + float(z_grid[r][c + 1])
                + float(z_grid[r + 1][c + 1])
                + float(z_grid[r + 1][c])
            )
            total += avg * area
    return total


# Exact 6-point Gauss-Laguerre abscissas and weights from OMDI `advanced.cpp` (`GaussLagQ`)
GAUSS_LAGUERRE_6_NODES = (
    0.2228466041792607,
    1.188932101672623,
    2.992736326059314,
    5.775143569104510,
    9.837467418382590,
    15.982873980601702,
)
GAUSS_LAGUERRE_6_WEIGHTS = (
    0.4589646739499636,
    0.4170008307721210,
    0.1133733820740450,
    0.01039919745314907,
    0.0002610172028149321,
    0.0000008985479064296212,
)


def gauss_laguerre_6(f: Callable[[float], float] | str) -> float:
    """6-point Gauss-Laguerre quadrature estimating integral_0^inf e^(-x) f(x) dx (`GaussLagQ`)."""
    fn = compile_expr(f, ("x",)) if isinstance(f, str) else f
    return sum(w * fn(x) for x, w in zip(GAUSS_LAGUERRE_6_NODES, GAUSS_LAGUERRE_6_WEIGHTS))


# ---------------------------------------------------------------------------
# RK4 Ordinary Differential Equation Solver
# ---------------------------------------------------------------------------

def rk4_solve(
    f: Callable[[float, float], float] | str,
    x0: float,
    y0: float,
    dx: float,
    steps: int,
) -> Tuple[List[float], List[float]]:
    """4th-order Runge-Kutta solver for dy/dx = f(x, y) (`RungeKutta4`).

    Returns `(xs, ys)` of length `steps + 1`, starting at `(x0, y0)`.
    """
    if steps < 1:
        raise ValueError("steps must be >= 1")
    fn = compile_expr(f, ("x", "y")) if isinstance(f, str) else f
    x = float(x0)
    y = float(y0)
    h = float(dx)
    half_h = 0.5 * h

    xs = [x]
    ys = [y]
    for _ in range(steps):
        k1 = h * fn(x, y)
        k2 = h * fn(x + half_h, y + 0.5 * k1)
        k3 = h * fn(x + half_h, y + 0.5 * k2)
        k4 = h * fn(x + h, y + k3)
        y = y + (k1 + 2.0 * (k2 + k3) + k4) / 6.0
        x = x + h
        xs.append(x)
        ys.append(y)
    return xs, ys


# ---------------------------------------------------------------------------
# Root Finding (Brent's Method + Polynomial Newton)
# ---------------------------------------------------------------------------

def zbrac(
    f: Callable[[float], float] | str,
    x1: float,
    x2: float,
    max_tries: int = 50,
    factor: float = 1.6,
) -> Tuple[float, float]:
    """Outward root bracketing (`ZBRAC.C`). Raises ValueError if unable to bracket."""
    fn = compile_expr(f, ("x",)) if isinstance(f, str) else f
    a, b = float(x1), float(x2)
    if a == b:
        raise ValueError("Initial bracket endpoints must differ")
    f1, f2 = fn(a), fn(b)
    for _ in range(max_tries):
        if f1 * f2 <= 0.0:
            return a, b
        if abs(f1) < abs(f2):
            a += factor * (a - b)
            f1 = fn(a)
        else:
            b += factor * (b - a)
            f2 = fn(b)
    raise ValueError("Unable to bracket root within maximum iterations")


def zbrent(
    f: Callable[[float], float] | str,
    x1: float,
    x2: float,
    tol: float = 1e-10,
    max_iter: int = 255,
    auto_bracket: bool = False,
) -> float:
    """Van Wijngaarden-Dekker-Brent root finder (`ZBRENT.C` / `vWDBRoot`)."""
    fn = compile_expr(f, ("x",)) if isinstance(f, str) else f
    a, b = float(x1), float(x2)
    if auto_bracket:
        a, b = zbrac(fn, a, b)

    eps = 1.0e-12
    fa = fn(a)
    fb = fn(b)
    if fa == 0.0:
        return a
    if fb == 0.0:
        return b
    if fa * fb > 0.0:
        raise ValueError("Root must be bracketed: f(x1) and f(x2) must have opposite signs")

    c = b
    fc = fb
    d = e = b - a

    for _ in range(max_iter):
        if fb * fc > 0.0:
            c = a
            fc = fa
            e = d = b - a
        if abs(fc) < abs(fb):
            a, b, c = b, c, b
            fa, fb, fc = fb, fc, fb
        tol1 = 2.0 * eps * abs(b) + 0.5 * tol
        xm = 0.5 * (c - b)
        if abs(xm) <= tol1 or fb == 0.0:
            return b
        if abs(e) >= tol1 and abs(fa) > abs(fb):
            s = fb / fa
            if a == c:
                p = 2.0 * xm * s
                q = 1.0 - s
            else:
                q = fa / fc
                r = fb / fc
                p = s * (2.0 * xm * q * (q - r) - (b - a) * (r - 1.0))
                q = (q - 1.0) * (r - 1.0) * (s - 1.0)
            if p > 0.0:
                q = -q
            p = abs(p)
            min1 = 3.0 * xm * q - abs(tol1 * q)
            min2 = abs(e * q)
            if 2.0 * p < min(min1, min2):
                e = d
                d = p / q
            else:
                d = xm
                e = d
        else:
            d = xm
            e = d
        a = b
        fa = fb
        if abs(d) > tol1:
            b += d
        else:
            b += abs(tol1) if xm > 0.0 else -abs(tol1)
        fb = fn(b)

    raise RuntimeError("Maximum number of iterations exceeded in zbrent")


# ---------------------------------------------------------------------------
# Polynomial Regression & Exponential Curve Fit
# ---------------------------------------------------------------------------

def eval_poly(x: float, coeffs: Sequence[float]) -> float:
    """Evaluate polynomial c[0] + c[1]*x + c[2]*x^2 + ... via Horner's method (`EvalF`)."""
    result = 0.0
    for c in reversed(coeffs):
        result = result * x + float(c)
    return result


def eval_poly_deriv(x: float, coeffs: Sequence[float]) -> float:
    """Evaluate first derivative of polynomial with ascending coeffs (`EvalF1`)."""
    if len(coeffs) <= 1:
        return 0.0
    result = 0.0
    for deg in range(len(coeffs) - 1, 0, -1):
        result = result * x + deg * float(coeffs[deg])
    return result


def polyfit(xs: Sequence[float], ys: Sequence[float], order: int) -> Dict[str, object]:
    """Least-squares polynomial regression (`PolyFit`).

    Returns ascending coefficients `coeffs = [c0, c1, ..., c_order]` such that
    y ~ sum(c_k * x^k), along with `r_squared` and `rmse`.
    """
    if len(xs) != len(ys):
        raise ValueError("xs and ys must have equal length")
    n = len(xs)
    if order < 0 or order >= n:
        raise ValueError(f"order must satisfy 0 <= order < len(xs) (got {order} for {n} points)")

    x_arr = np.asarray(xs, dtype=np.float64)
    y_arr = np.asarray(ys, dtype=np.float64)
    # Build Vandermonde matrix [1, x, x^2, ..., x^order] and solve via SVD least squares
    vander = np.vander(x_arr, N=order + 1, increasing=True)
    coeffs_arr, _, _, _ = np.linalg.lstsq(vander, y_arr, rcond=None)
    preds = vander @ coeffs_arr
    residuals = y_arr - preds
    ss_res = float(np.sum(residuals ** 2))
    ss_tot = float(np.sum((y_arr - np.mean(y_arr)) ** 2))
    r2 = 1.0 - ss_res / ss_tot if ss_tot > 0.0 else 1.0
    rmse = math.sqrt(ss_res / n)
    return {
        "order": int(order),
        "coeffs": [float(c) for c in coeffs_arr],
        "r_squared": r2,
        "rmse": rmse,
    }


def expfit(
    xs: Sequence[float],
    ys: Sequence[float],
    tol: float = 1e-8,
    max_iter: int = 512,
) -> Dict[str, object]:
    """Nonlinear exponential regression fitting y = A + a * exp(B * x) = A + exp(B * x + C).

    Ported from OMDI `expfit.cpp` (Algorithm A275 Gauss-Newton iteration on
    y = c + a * exp(b * x)), stabilized with Levenberg-Marquardt damping if a
    Gauss-Newton step increases residual error.

    When `a > 0`, `C = ln(a)` satisfies `A + exp(B * x + C) == A + a * exp(B * x)`.
    """
    if len(xs) != len(ys) or len(xs) < 3:
        raise ValueError("expfit requires at least 3 (x, y) pairs")

    pairs = sorted(zip([float(v) for v in xs], [float(v) for v in ys]), key=lambda p: p[0])
    x = np.array([p[0] for p in pairs], dtype=np.float64)
    y = np.array([p[1] for p in pairs], dtype=np.float64)
    n = len(x)

    # Initial estimate following OMDI expfit.cpp (A275) with safe fallback
    b = 0.0
    a = 1.0
    c = float(np.min(y)) - 1.0
    try:
        denom_y = (y[1] - y[0]) * (x[-1] - x[-2])
        numer_y = (y[-1] - y[-2]) * (x[1] - x[0])
        denom_x = x[-1] + x[-2] - x[1] - x[0]
        if denom_y != 0.0 and denom_x != 0.0 and abs(numer_y / denom_y) > 0.0:
            b = 2.0 * math.log(abs(numer_y / denom_y)) / denom_x
        if abs(b) < 1e-6:
            b = 0.5 if y[-1] >= y[0] else -0.5
        exp_mid = math.exp(np.clip(0.5 * b * (x[-1] + x[-2]), -50.0, 50.0))
        a = (y[-1] - y[-2]) / ((x[-1] - x[-2]) * exp_mid * b)
        mid = n // 2
        c = float(y[mid] - a * math.exp(np.clip(b * x[mid], -50.0, 50.0)))
    except (ValueError, ZeroDivisionError, OverflowError):
        b = 0.5 if y[-1] >= y[0] else -0.5
        a = 1.0
        c = float(y[0]) - a * math.exp(np.clip(b * x[0], -50.0, 50.0))

    def sse(a_v: float, b_v: float, c_v: float) -> float:
        ex = np.exp(np.clip(b_v * x, -500.0, 500.0))
        r = y - (c_v + a_v * ex)
        return float(np.dot(r, r))

    err = sse(a, b, c)
    lam = 1e-4
    converged = False

    for _ in range(max_iter):
        ex = np.exp(np.clip(b * x, -500.0, 500.0))
        r = y - (c + a * ex)
        # Jacobian wrt [a, b, c] for model f(x) = c + a * exp(b * x)
        J = np.column_stack([ex, a * x * ex, np.ones(n)])
        jtj = J.T @ J
        jtr = J.T @ r

        # Try damped Gauss-Newton step (LM)
        accepted = False
        for _attempt in range(12):
            diag = np.diag(np.maximum(np.diag(jtj), 1e-12))
            try:
                delta = np.linalg.solve(jtj + lam * diag, jtr)
            except np.linalg.LinAlgError:
                lam *= 10.0
                continue
            na, nb, nc = a + float(delta[0]), b + float(delta[1]), c + float(delta[2])
            if not (math.isfinite(na) and math.isfinite(nb) and math.isfinite(nc)):
                lam *= 10.0
                continue
            nerr = sse(na, nb, nc)
            if nerr <= err:
                improvement = abs(err - nerr)
                a, b, c, err = na, nb, nc, nerr
                lam = max(lam * 0.3, 1e-12)
                accepted = True
                if improvement < tol and float(np.linalg.norm(delta)) < math.sqrt(tol):
                    converged = True
                break
            lam *= 5.0
        if converged or not accepted:
            break

    preds = c + a * np.exp(np.clip(b * x, -500.0, 500.0))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - err / ss_tot if ss_tot > 0.0 else 1.0
    C_val = math.log(a) if a > 0.0 else None

    return {
        "A": float(c),
        "B": float(b),
        "C": float(C_val) if C_val is not None else None,
        "a": float(a),
        "b": float(b),
        "c": float(c),
        "converged": converged or err < 1e-10,
        "r_squared": r2,
        "rmse": math.sqrt(err / n),
    }


# ---------------------------------------------------------------------------
# Special Functions: Incomplete Gamma & Incomplete Beta (`GAMMA.CPP`)
# ---------------------------------------------------------------------------

def gammln(xx: float) -> float:
    """Log-Gamma ln(Gamma(xx)) via Lanczos 6-term approximation (`GAMMA.CPP`)."""
    if xx <= 0.0:
        raise ValueError("gammln requires xx > 0")
    cof = (
        76.18009172947146,
        -86.50532032941677,
        24.01409824083091,
        -1.231739572450155,
        0.1208650973866179e-2,
        -0.5395239384953e-5,
    )
    x = float(xx) - 1.0
    tmp = x + 5.5
    tmp -= (x + 0.5) * math.log(tmp)
    ser = 1.000000000190015
    for j in range(6):
        x += 1.0
        ser += cof[j] / x
    return -tmp + math.log(2.5066282746310005 * ser)


def _gser(a: float, x: float, eps: float = 1e-12, itmax: int = 255) -> float:
    gln = gammln(a)
    if x == 0.0:
        return 0.0
    ap = a
    total = delta = 1.0 / a
    for _ in range(itmax):
        ap += 1.0
        delta *= x / ap
        total += delta
        if abs(delta) < abs(total) * eps:
            return total * math.exp(-x + a * math.log(x) - gln)
    raise RuntimeError("a too large or itmax too small in _gser")


def _gcf(a: float, x: float, eps: float = 1e-12, itmax: int = 255) -> float:
    gln = gammln(a)
    fpmin = 1e-300
    b = x + 1.0 - a
    c = 1.0 / fpmin
    d = 1.0 / b
    h = d
    for i in range(1, itmax + 1):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < fpmin:
            d = fpmin
        c = b + an / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            return math.exp(-x + a * math.log(x) - gln) * h
    raise RuntimeError("a too large or itmax too small in _gcf")


def igamma(a: float, x: float) -> float:
    """Regularized lower incomplete gamma function P(a, x) (`IGamma`)."""
    a_f, x_f = float(a), float(x)
    if x_f < 0.0 or a_f <= 0.0:
        raise ValueError("igamma requires a > 0 and x >= 0")
    if x_f < a_f + 1.0:
        return _gser(a_f, x_f)
    return 1.0 - _gcf(a_f, x_f)


def _betacf(a: float, b: float, x: float, eps: float = 1e-12, itmax: int = 255) -> float:
    fpmin = 1e-300
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, itmax + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            return h
    raise RuntimeError("a or b too big, or itmax too small in _betacf")


def ibeta(a: float, b: float, x: float) -> float:
    """Regularized incomplete beta function I_x(a, b) (`IBeta`)."""
    a_f, b_f, x_f = float(a), float(b), float(x)
    if a_f <= 0.0 or b_f <= 0.0:
        raise ValueError("ibeta requires a > 0 and b > 0")
    if x_f < 0.0 or x_f > 1.0:
        raise ValueError("ibeta requires 0 <= x <= 1")
    if x_f == 0.0:
        return 0.0
    if x_f == 1.0:
        return 1.0
    bt = math.exp(
        gammln(a_f + b_f)
        - gammln(a_f)
        - gammln(b_f)
        + a_f * math.log(x_f)
        + b_f * math.log(1.0 - x_f)
    )
    if x_f < (a_f + 1.0) / (a_f + b_f + 2.0):
        return bt * _betacf(a_f, b_f, x_f) / a_f
    return 1.0 - bt * _betacf(b_f, a_f, 1.0 - x_f) / b_f
