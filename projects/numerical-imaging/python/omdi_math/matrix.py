"""Real & Complex Matrix Algebra and 2D/3D Analytic Geometry.

Modernized from OMDI Matrix XLL (`XLL.cpp`, `safearray.tpl`), OMDI Java Math
(`Complex.java`, `Matrix.java`), and OMDI Math Tools (`geometry.cpp`).
"""

from __future__ import annotations

import math
from typing import List, Sequence, Tuple, Union

Scalar = Union[int, float, complex]
Matrix = List[List[Scalar]]


def _is_complex_matrix(mat: Sequence[Sequence[Scalar]]) -> bool:
    return any(isinstance(v, complex) for row in mat for v in row)


def _to_matrix(mat: Sequence[Sequence[Scalar]]) -> Matrix:
    if not mat or not mat[0]:
        raise ValueError("Matrix must be non-empty")
    cols = len(mat[0])
    if any(len(r) != cols for r in mat):
        raise ValueError("Matrix rows must all have equal length")
    use_complex = _is_complex_matrix(mat)
    if use_complex:
        return [[complex(v) for v in row] for row in mat]
    return [[float(v) for v in row] for row in mat]


def _clean_scalar(v: Scalar, tol: float = 1e-12) -> Scalar:
    if isinstance(v, complex):
        re = 0.0 if abs(v.real) < tol else v.real
        im = 0.0 if abs(v.imag) < tol else v.imag
        return complex(re, im)
    return 0.0 if abs(float(v)) < tol else float(v)


def mat_multiply(A: Sequence[Sequence[Scalar]], B: Sequence[Sequence[Scalar]]) -> Matrix:
    """Multiply real or complex matrices A (m x k) and B (k x n) (`OMDI_[C]Matrix_Multiply`)."""
    a = _to_matrix(A)
    b = _to_matrix(B)
    m, k1 = len(a), len(a[0])
    k2, n = len(b), len(b[0])
    if k1 != k2:
        raise ValueError(f"Incompatible shapes for multiply: ({m}, {k1}) x ({k2}, {n})")
    use_complex = _is_complex_matrix(a) or _is_complex_matrix(b)
    zero: Scalar = 0j if use_complex else 0.0
    out: Matrix = [[zero] * n for _ in range(m)]
    for i in range(m):
        for j in range(n):
            acc: Scalar = zero
            for t in range(k1):
                acc = acc + a[i][t] * b[t][j]
            out[i][j] = _clean_scalar(acc)
    return out


def mat_identity(n: int, is_complex: bool = False) -> Matrix:
    """Create n x n identity matrix."""
    if n < 1:
        raise ValueError("Identity size must be >= 1")
    one: Scalar = 1 + 0j if is_complex else 1.0
    zero: Scalar = 0j if is_complex else 0.0
    return [[one if i == j else zero for j in range(n)] for i in range(n)]


def mat_power(A: Sequence[Sequence[Scalar]], power: int) -> Matrix:
    """Raise square real or complex matrix to integer power >= 0 (`OMDI_[C]Matrix_Power`)."""
    a = _to_matrix(A)
    n = len(a)
    if n != len(a[0]):
        raise ValueError("Matrix power requires a square matrix")
    if power < 0:
        return mat_power(mat_inverse(a), -power)
    use_complex = _is_complex_matrix(a)
    if power == 0:
        return mat_identity(n, is_complex=use_complex)
    result = mat_identity(n, is_complex=use_complex)
    base = a
    exp = int(power)
    while exp > 0:
        if exp & 1:
            result = mat_multiply(result, base)
        exp >>= 1
        if exp > 0:
            base = mat_multiply(base, base)
    return result


def mat_transpose(A: Sequence[Sequence[Scalar]], conjugate: bool = False) -> Matrix:
    """Transpose (or conjugate transpose) of real/complex matrix (`OMDI_[C]Matrix_Transpose`)."""
    a = _to_matrix(A)
    rows, cols = len(a), len(a[0])
    if conjugate:
        return [[a[r][c].conjugate() if isinstance(a[r][c], complex) else a[r][c] for r in range(rows)] for c in range(cols)]
    return [[a[r][c] for r in range(rows)] for c in range(cols)]


def mat_rref(A: Sequence[Sequence[Scalar]], tol: float = 1e-12) -> Matrix:
    """Gauss-Jordan Reduced Row Echelon Form (`Reduce` / `OMDI_[C]Matrix_Reduce`)."""
    m_mat = [list(row) for row in _to_matrix(A)]
    rows, cols = len(m_mat), len(m_mat[0])
    lead = 0
    for r in range(rows):
        if lead >= cols:
            break
        # Partial pivoting for numerical stability
        piv_row = max(range(r, rows), key=lambda i: abs(m_mat[i][lead]))
        while abs(m_mat[piv_row][lead]) <= tol:
            lead += 1
            if lead >= cols:
                return [[_clean_scalar(v, tol) for v in row] for row in m_mat]
            piv_row = max(range(r, rows), key=lambda i: abs(m_mat[i][lead]))
        if piv_row != r:
            m_mat[r], m_mat[piv_row] = m_mat[piv_row], m_mat[r]

        piv = m_mat[r][lead]
        m_mat[r] = [v / piv for v in m_mat[r]]
        for i in range(rows):
            if i != r and abs(m_mat[i][lead]) > tol:
                factor = m_mat[i][lead]
                m_mat[i] = [m_mat[i][j] - factor * m_mat[r][j] for j in range(cols)]
        lead += 1

    return [[_clean_scalar(v, tol) for v in row] for row in m_mat]


def mat_inverse(A: Sequence[Sequence[Scalar]], tol: float = 1e-12) -> Matrix:
    """Invert square real or complex matrix via augmented Gauss-Jordan (`OMDI_[C]Matrix_Inverse`)."""
    a = _to_matrix(A)
    n = len(a)
    if n != len(a[0]):
        raise ValueError("Matrix inverse requires a square matrix")
    use_complex = _is_complex_matrix(a)
    ident = mat_identity(n, is_complex=use_complex)
    aug = [a[i] + ident[i] for i in range(n)]
    reduced = mat_rref(aug, tol=tol)
    # Verify left half is identity
    for i in range(n):
        if abs(reduced[i][i] - 1.0) > 1e-7:
            raise ValueError("Matrix is singular and cannot be inverted")
    return [[_clean_scalar(reduced[i][n + j], tol) for j in range(n)] for i in range(n)]


def mat_upper_triangle(A: Sequence[Sequence[Scalar]], tol: float = 1e-12) -> Tuple[Matrix, Scalar]:
    """Gaussian elimination to upper-triangular form with partial pivoting (`Upper_Triangle`).

    Returns:
        (upper_triangular_matrix, determinant) where determinant is computed for square matrices.
    """
    m_mat = [list(row) for row in _to_matrix(A)]
    rows, cols = len(m_mat), len(m_mat[0])
    use_complex = _is_complex_matrix(m_mat)
    swaps = 0

    limit = min(rows, cols)
    for k in range(limit):
        piv_row = max(range(k, rows), key=lambda i: abs(m_mat[i][k]))
        if abs(m_mat[piv_row][k]) <= tol:
            continue
        if piv_row != k:
            m_mat[k], m_mat[piv_row] = m_mat[piv_row], m_mat[k]
            swaps += 1
        piv = m_mat[k][k]
        for i in range(k + 1, rows):
            factor = m_mat[i][k] / piv
            m_mat[i][k] = 0j if use_complex else 0.0
            for j in range(k + 1, cols):
                m_mat[i][j] = m_mat[i][j] - factor * m_mat[k][j]

    det: Scalar = (-1.0 if swaps % 2 else 1.0) * (1 + 0j if use_complex else 1.0)
    if rows == cols:
        for i in range(rows):
            det = det * m_mat[i][i]
    else:
        det = 0j if use_complex else 0.0

    cleaned = [[_clean_scalar(v, tol) for v in row] for row in m_mat]
    return cleaned, _clean_scalar(det, tol)


def mat_determinant(A: Sequence[Sequence[Scalar]], tol: float = 1e-12) -> Scalar:
    """Determinant of a square real or complex matrix (`OMDI_[C]Matrix_Det`)."""
    a = _to_matrix(A)
    if len(a) != len(a[0]):
        raise ValueError("Determinant requires a square matrix")
    _, det = mat_upper_triangle(a, tol=tol)
    return det


# ---------------------------------------------------------------------------
# 2D and 3D Analytic Geometry (`geometry.cpp`)
# ---------------------------------------------------------------------------

def xy_distance(pa: Sequence[float], pb: Sequence[float]) -> float:
    return math.hypot(float(pb[0]) - float(pa[0]), float(pb[1]) - float(pa[1]))


def xyz_distance(pa: Sequence[float], pb: Sequence[float]) -> float:
    dx = float(pb[0]) - float(pa[0])
    dy = float(pb[1]) - float(pa[1])
    dz = float(pb[2]) - float(pa[2])
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def xy_determinant(pa: Sequence[float], pb: Sequence[float]) -> float:
    return float(pa[0]) * float(pb[1]) - float(pa[1]) * float(pb[0])


def xyz_determinant(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> float:
    ax, ay, az = float(pa[0]), float(pa[1]), float(pa[2])
    bx, by, bz = float(pb[0]), float(pb[1]), float(pb[2])
    cx, cy, cz = float(pc[0]), float(pc[1]), float(pc[2])
    return (
        ax * by * cz + ay * bz * cx + az * bx * cy
        - az * by * cx - ax * bz * cy - ay * bx * cz
    )


def xyz_cross_product(pa: Sequence[float], pb: Sequence[float]) -> Tuple[float, float, float]:
    ax, ay, az = float(pa[0]), float(pa[1]), float(pa[2])
    bx, by, bz = float(pb[0]), float(pb[1]), float(pb[2])
    return (ay * bz - by * az, az * bx - bz * ax, ax * by - bx * ay)


def xy_line_equation(pa: Sequence[float], pb: Sequence[float]) -> Tuple[float, float]:
    """Return (slope m, intercept b) for y = m*x + b (`XY_Equation`)."""
    dx = float(pb[0]) - float(pa[0])
    if dx == 0.0:
        raise ValueError("Vertical line has undefined slope")
    m = (float(pb[1]) - float(pa[1])) / dx
    b = float(pa[1]) - m * float(pa[0])
    return (m, b)


def xyz_plane_equation(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> Tuple[float, float, float, float]:
    """Return (A, B, C, D) for plane Ax + By + Cz + D = 0 (`XYZ_Equation`)."""
    v1 = (float(pa[0]) - float(pc[0]), float(pa[1]) - float(pc[1]), float(pa[2]) - float(pc[2]))
    v2 = (float(pb[0]) - float(pc[0]), float(pb[1]) - float(pc[1]), float(pb[2]) - float(pc[2]))
    nx, ny, nz = xyz_cross_product(v1, v2)
    d = -(nx * float(pc[0]) + ny * float(pc[1]) + nz * float(pc[2]))
    return (nx, ny, nz, d)


def _to_3d(p: Sequence[float]) -> Tuple[float, float, float]:
    if len(p) == 2:
        return (float(p[0]), float(p[1]), 0.0)
    return (float(p[0]), float(p[1]), float(p[2]))


def oblique_triangle_lengths(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> Tuple[float, float, float]:
    """Return side lengths (a=|BC|, b=|CA|, c=|AB|) (`OT_Lengths`)."""
    A, B, C = _to_3d(pa), _to_3d(pb), _to_3d(pc)
    return (xyz_distance(B, C), xyz_distance(C, A), xyz_distance(A, B))


def oblique_triangle_angles(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> Tuple[float, float, float]:
    """Return inner angles in radians (angle A, angle B, angle C) (`OT_Angles`)."""
    a, b, c = oblique_triangle_lengths(pa, pb, pc)
    if a <= 0 or b <= 0 or c <= 0:
        raise ValueError("Degenerate triangle")
    ang_a = math.acos(max(-1.0, min(1.0, (b * b + c * c - a * a) / (2.0 * b * c))))
    ang_b = math.acos(max(-1.0, min(1.0, (a * a + c * c - b * b) / (2.0 * a * c))))
    ang_c = math.acos(max(-1.0, min(1.0, (a * a + b * b - c * c) / (2.0 * a * b))))
    return (ang_a, ang_b, ang_c)


def oblique_triangle_area(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> float:
    """Return area of 2D or 3D triangle via half cross-product norm (`OT_Area`)."""
    A, B, C = _to_3d(pa), _to_3d(pb), _to_3d(pc)
    ab = (B[0] - A[0], B[1] - A[1], B[2] - A[2])
    ac = (C[0] - A[0], C[1] - A[1], C[2] - A[2])
    cx, cy, cz = xyz_cross_product(ab, ac)
    return 0.5 * math.sqrt(cx * cx + cy * cy + cz * cz)


def oblique_triangle_extents(pa: Sequence[float], pb: Sequence[float], pc: Sequence[float]) -> Tuple[float, float]:
    """Return (height, base) relative to longest side (`OT_Extents`)."""
    a, b, c = sorted(oblique_triangle_lengths(pa, pb, pc))
    ang_a = math.acos(max(-1.0, min(1.0, (b * b + c * c - a * a) / (2.0 * b * c))))
    return (b * math.sin(ang_a), c)


def to_polar(x: float, y: float) -> Tuple[float, float]:
    return (math.hypot(x, y), math.atan2(y, x))


def from_polar(r: float, theta: float) -> Tuple[float, float]:
    return (r * math.cos(theta), r * math.sin(theta))


def to_cylindrical(x: float, y: float, z: float) -> Tuple[float, float, float]:
    return (math.hypot(x, y), math.atan2(y, x), float(z))


def from_cylindrical(r: float, theta: float, z: float) -> Tuple[float, float, float]:
    return (r * math.cos(theta), r * math.sin(theta), float(z))


def to_spherical(x: float, y: float, z: float) -> Tuple[float, float, float]:
    rho = math.sqrt(x * x + y * y + z * z)
    theta = math.atan2(y, x)
    phi = math.acos(max(-1.0, min(1.0, z / rho))) if rho > 0.0 else 0.0
    return (rho, theta, phi)


def from_spherical(rho: float, theta: float, phi: float) -> Tuple[float, float, float]:
    return (rho * math.cos(theta) * math.sin(phi), rho * math.sin(theta) * math.sin(phi), rho * math.cos(phi))
