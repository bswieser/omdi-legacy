"""1D and 2D Interpolation and Curve Resampling.

Modernized from OMDI Math Tools (`slinear.cpp`, `scubic.cpp`, `SPLINE.C`, `SPLINT.C`,
`bcsplin.cpp`, `polyIP.cpp`, `resample.cpp`, `Tables.c`).
"""

from __future__ import annotations

from bisect import bisect_right
from typing import Iterable, List, Sequence, Tuple
import math


def is_ascending(xs: Sequence[float]) -> bool:
    """Return True if sequence is strictly ascending."""
    if len(xs) < 2:
        return True
    return all(xs[i] < xs[i + 1] for i in range(len(xs) - 1))


def is_equidistant(xs: Sequence[float], tol: float = 1e-6) -> bool:
    """Return True if x values are uniformly spaced within tol."""
    if len(xs) < 2:
        return True
    step = xs[1] - xs[0]
    return all(abs((xs[i + 1] - xs[i]) - step) <= tol for i in range(1, len(xs) - 1))


def _validate_xy(xs: Sequence[float], ys: Sequence[float], min_pts: int = 2) -> Tuple[List[float], List[float]]:
    x_list = [float(v) for v in xs]
    y_list = [float(v) for v in ys]
    if len(x_list) != len(y_list):
        raise ValueError("x and y sequences must have the same length")
    if len(x_list) < min_pts:
        raise ValueError(f"At least {min_pts} points are required")
    if not is_ascending(x_list):
        pairs = sorted(zip(x_list, y_list), key=lambda p: p[0])
        x_list = [p[0] for p in pairs]
        y_list = [p[1] for p in pairs]
        if not is_ascending(x_list):
            raise ValueError("x values must be distinct")
    return x_list, y_list


def _bracket_index(xs: Sequence[float], xp: float) -> int:
    """Return left interval index i in [0, n-2] for binary search."""
    idx = bisect_right(xs, xp) - 1
    if idx < 0:
        return 0
    if idx >= len(xs) - 1:
        return len(xs) - 2
    return idx


def linear_interpolate(xp: float, xs: Sequence[float], ys: Sequence[float]) -> float:
    """Piecewise linear interpolation (extrapolates linearly outside domain)."""
    x, y = _validate_xy(xs, ys, 2)
    i = _bracket_index(x, xp)
    if xp == x[i]:
        return y[i]
    if xp == x[i + 1]:
        return y[i + 1]
    t = (xp - x[i]) / (x[i + 1] - x[i])
    return y[i] + t * (y[i + 1] - y[i])


def linear_interpolate_array(xps: Iterable[float], xs: Sequence[float], ys: Sequence[float]) -> List[float]:
    """Batch linear interpolation."""
    x, y = _validate_xy(xs, ys, 2)
    return [linear_interpolate(float(xp), x, y) for xp in xps]


def lagrange4_point(
    xp: float,
    x0: float,
    x1: float,
    x2: float,
    x3: float,
    y0: float,
    y1: float,
    y2: float,
    y3: float,
) -> float:
    """4-point cubic Lagrange polynomial evaluated at xp (matches OMDI `ci_one`)."""
    xs = (x0, x1, x2, x3)
    ys = (y0, y1, y2, y3)
    total = 0.0
    for i in range(4):
        term = ys[i]
        xi = xs[i]
        for j in range(4):
            if i != j:
                term *= (xp - xs[j]) / (xi - xs[j])
        total += term
    return total


def cubic_lagrange_interpolate(xp: float, xs: Sequence[float], ys: Sequence[float]) -> float:
    """Local 4-point cubic Lagrange interpolation with automatic boundary windowing.

    Matches OMDI `Cubic_Interpolate`: uses a 4-point stencil around xp when
    len(xs) >= 4, falling back to linear interpolation when fewer than 4 points.
    """
    x, y = _validate_xy(xs, ys, 2)
    n = len(x)
    if n < 4:
        return linear_interpolate(xp, x, y)
    i = _bracket_index(x, xp)
    if xp == x[i]:
        return y[i]
    if xp == x[i + 1]:
        return y[i + 1]
    start = max(0, min(i - 1, n - 4))
    return lagrange4_point(
        xp,
        x[start], x[start + 1], x[start + 2], x[start + 3],
        y[start], y[start + 1], y[start + 2], y[start + 3],
    )


def difference_table(ys: Sequence[float]) -> List[List[float]]:
    """Compute Newton forward difference table (matches OMDI `Difference_Table`)."""
    n = len(ys)
    if n == 0:
        return []
    table = [[0.0] * n for _ in range(n)]
    for i in range(n):
        table[i][0] = float(ys[i])
    for j in range(1, n):
        for i in range(n - j):
            table[i][j] = table[i + 1][j - 1] - table[i][j - 1]
    return table


def polynomial_interpolate(
    xp: float,
    xs: Sequence[float],
    ys: Sequence[float],
    order: int | None = None,
) -> float:
    """Global or local Neville/Lagrange polynomial interpolation of given order."""
    x, y = _validate_xy(xs, ys, 2)
    n = len(x)
    k = n if order is None else max(2, min(int(order), n))
    # Select k closest points centered around xp
    i = _bracket_index(x, xp)
    start = max(0, min(i - (k // 2) + 1, n - k))
    sub_x = x[start : start + k]
    sub_y = y[start : start + k]

    # Neville's algorithm (numerically superior to naive monomial form)
    p = list(sub_y)
    for m in range(1, k):
        for j in range(k - m):
            denom = sub_x[j + m] - sub_x[j]
            p[j] = ((xp - sub_x[j + m]) * p[j] + (sub_x[j] - xp) * p[j + 1]) / (sub_x[j] - sub_x[j + m]) if denom != 0 else p[j]
    return p[0]


def spline_second_derivatives(
    xs: Sequence[float],
    ys: Sequence[float],
    yp1: float | None = None,
    ypn: float | None = None,
) -> List[float]:
    """Compute cubic spline second derivatives y2 via tridiagonal Thomas solver.

    Directly mirrors OMDI `SPLINE.C`: when `yp1` or `ypn` is None (or > 0.99e30),
    natural boundary conditions (y'' = 0) are applied.
    """
    x, y = _validate_xy(xs, ys, 2)
    n = len(x)
    if n == 2:
        return [0.0, 0.0]

    y2 = [0.0] * n
    u = [0.0] * (n - 1)

    if yp1 is None or yp1 > 0.99e30:
        y2[0] = 0.0
        u[0] = 0.0
    else:
        y2[0] = -0.5
        h0 = x[1] - x[0]
        u[0] = (3.0 / h0) * ((y[1] - y[0]) / h0 - yp1)

    for i in range(1, n - 1):
        sig = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1])
        p = sig * y2[i - 1] + 2.0
        y2[i] = (sig - 1.0) / p
        dd = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1])
        u[i] = (6.0 * dd / (x[i + 1] - x[i - 1]) - sig * u[i - 1]) / p

    if ypn is None or ypn > 0.99e30:
        qn = 0.0
        un = 0.0
    else:
        qn = 0.5
        hn = x[n - 1] - x[n - 2]
        un = (3.0 / hn) * (ypn - (y[n - 1] - y[n - 2]) / hn)

    y2[n - 1] = (un - qn * u[n - 2]) / (qn * y2[n - 2] + 1.0)
    for k in range(n - 2, -1, -1):
        y2[k] = y2[k] * y2[k + 1] + u[k]

    return y2


def cubic_spline_eval(
    xp: float,
    xs: Sequence[float],
    ys: Sequence[float],
    y2: Sequence[float],
) -> float:
    """Evaluate cubic spline at xp given precomputed second derivatives y2 (`SPLINT.C`)."""
    n = len(xs)
    klo = _bracket_index(xs, xp)
    khi = klo + 1
    h = xs[khi] - xs[klo]
    if h == 0.0:
        raise ValueError("Duplicate x values encountered in cubic spline evaluation")
    a = (xs[khi] - xp) / h
    b = (xp - xs[klo]) / h
    return (
        a * ys[klo]
        + b * ys[khi]
        + ((a * a * a - a) * y2[klo] + (b * b * b - b) * y2[khi]) * (h * h) / 6.0
    )


def cubic_spline_interpolate(
    xps: float | Iterable[float],
    xs: Sequence[float],
    ys: Sequence[float],
    yp1: float | None = None,
    ypn: float | None = None,
) -> float | List[float]:
    """Evaluate natural (or clamped) cubic spline at a scalar or sequence of xps."""
    x, y = _validate_xy(xs, ys, 2)
    y2 = spline_second_derivatives(x, y, yp1=yp1, ypn=ypn)
    if isinstance(xps, (int, float)):
        return cubic_spline_eval(float(xps), x, y, y2)
    return [cubic_spline_eval(float(xp), x, y, y2) for xp in xps]


def bicubic_spline_interpolate(
    query_points: Sequence[Tuple[float, float]],
    xa: Sequence[float],
    ya: Sequence[float],
    z_grid: Sequence[Sequence[float]],
) -> List[float]:
    """Separable 2D bicubic natural spline interpolation (matches OMDI `BCSpline2`).

    Args:
        query_points: Sequence of (x, y) coordinates to evaluate.
        xa: 1D ascending x-axis coordinates of length nx.
        ya: 1D ascending y-axis coordinates of length ny.
        z_grid: 2D array of shape (ny, nx) where z_grid[r][c] = f(xa[c], ya[r]).
    """
    x_axis = [float(v) for v in xa]
    y_axis = [float(v) for v in ya]
    ny, nx = len(y_axis), len(x_axis)
    if len(z_grid) != ny or any(len(row) != nx for row in z_grid):
        raise ValueError(f"z_grid must have shape ({ny}, {nx})")
    if not is_ascending(x_axis) or not is_ascending(y_axis):
        raise ValueError("xa and ya must be strictly ascending")

    rows = [[float(v) for v in row] for row in z_grid]
    row_y2 = [spline_second_derivatives(x_axis, row) for row in rows]

    results: List[float] = []
    for xp, yp in query_points:
        col_vals = [cubic_spline_eval(float(xp), x_axis, rows[r], row_y2[r]) for r in range(ny)]
        col_y2 = spline_second_derivatives(y_axis, col_vals)
        results.append(cubic_spline_eval(float(yp), y_axis, col_vals, col_y2))
    return results


def bicubic_spline_grid(
    num_cols: int,
    num_rows: int,
    z_grid: Sequence[Sequence[float]],
    xa: Sequence[float] | None = None,
    ya: Sequence[float] | None = None,
) -> List[List[float]]:
    """Resample a 2D surface to (num_rows, num_cols) via bicubic spline (`MBCSpline_Interpolate`)."""
    ny = len(z_grid)
    nx = len(z_grid[0]) if ny > 0 else 0
    if ny < 2 or nx < 2:
        raise ValueError("z_grid must be at least 2x2")
    x_axis = [float(i) for i in range(nx)] if xa is None else [float(v) for v in xa]
    y_axis = [float(i) for i in range(ny)] if ya is None else [float(v) for v in ya]

    x_out = [
        x_axis[0] + (x_axis[-1] - x_axis[0]) * c / (num_cols - 1) if num_cols > 1 else x_axis[0]
        for c in range(num_cols)
    ]
    y_out = [
        y_axis[0] + (y_axis[-1] - y_axis[0]) * r / (num_rows - 1) if num_rows > 1 else y_axis[0]
        for r in range(num_rows)
    ]

    rows = [[float(v) for v in row] for row in z_grid]
    row_y2 = [spline_second_derivatives(x_axis, row) for row in rows]

    # Pre-evaluate along x for all output columns
    interp_x = [
        [cubic_spline_eval(xp, x_axis, rows[r], row_y2[r]) for xp in x_out]
        for r in range(ny)
    ]

    out = [[0.0] * num_cols for _ in range(num_rows)]
    for c in range(num_cols):
        col_vals = [interp_x[r][c] for r in range(ny)]
        col_y2 = spline_second_derivatives(y_axis, col_vals)
        for r in range(num_rows):
            out[r][c] = cubic_spline_eval(y_out[r], y_axis, col_vals, col_y2)
    return out


def resample(
    xs: Sequence[float],
    ys: Sequence[float],
    num_points: int,
    method: str = "cubic_spline",
) -> Tuple[List[float], List[float]]:
    """Resample a curve onto `num_points` uniformly spaced x points (`AResample`).

    Supported methods: 'linear', 'cubic_lagrange', 'cubic_spline', 'polynomial'.
    """
    if num_points < 2:
        raise ValueError("num_points must be at least 2")
    x, y = _validate_xy(xs, ys, 2)
    x_new = [x[0] + (x[-1] - x[0]) * i / (num_points - 1) for i in range(num_points)]

    m = method.lower().strip()
    if m in ("linear", "1"):
        y_new = [linear_interpolate(xp, x, y) for xp in x_new]
    elif m in ("cubic_lagrange", "lagrange", "cubic", "2"):
        y_new = [cubic_lagrange_interpolate(xp, x, y) for xp in x_new]
    elif m in ("cubic_spline", "spline", "3"):
        y_new = cubic_spline_interpolate(x_new, x, y)  # type: ignore[assignment]
    elif m in ("polynomial", "poly", "4"):
        y_new = [polynomial_interpolate(xp, x, y) for xp in x_new]
    else:
        raise ValueError(f"Unknown resampling method: {method!r}")

    return x_new, y_new
