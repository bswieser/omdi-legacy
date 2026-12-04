"""Two-Phase Simplex Linear Programming Solver.

Modernized from OMDI Math Tools (`SIMPLX.C`, `SIMP1.C`, `SIMP2.C`, `SIMP3.C`).

Solves:
    Maximize (or minimize)  z = c0 + sum(c_j * x_j)
    Subject to:
        x_j >= 0  for j = 0 .. n-1
        A_le @ x <= b_le
        A_ge @ x >= b_ge
        A_eq @ x == b_eq
"""

from __future__ import annotations

from typing import Dict, List, Sequence, Tuple


def _pivot(tableau: List[List[float]], rows: int, cols: int, pr: int, pc: int) -> None:
    """Perform Gauss-Jordan pivot on tableau at (pr, pc)."""
    piv = tableau[pr][pc]
    inv_piv = 1.0 / piv
    for j in range(cols):
        tableau[pr][j] *= inv_piv
    tableau[pr][pc] = 1.0

    for i in range(rows):
        if i == pr:
            continue
        factor = tableau[i][pc]
        if factor == 0.0:
            continue
        for j in range(cols):
            tableau[i][j] -= factor * tableau[pr][j]
        tableau[i][pc] = 0.0


def solve_simplex(
    c: Sequence[float],
    le_constraints: Sequence[Tuple[Sequence[float], float]] = (),
    ge_constraints: Sequence[Tuple[Sequence[float], float]] = (),
    eq_constraints: Sequence[Tuple[Sequence[float], float]] = (),
    maximize: bool = True,
    c0: float = 0.0,
    tol: float = 1e-9,
    max_iter: int = 10000,
) -> Dict[str, object]:
    """Solve a linear program via the two-phase revised-tableau Simplex method.

    Args:
        c: Objective coefficients [c_1, ..., c_n].
        le_constraints: List of (a_row, rhs) representing a_row @ x <= rhs.
        ge_constraints: List of (a_row, rhs) representing a_row @ x >= rhs.
        eq_constraints: List of (a_row, rhs) representing a_row @ x == rhs.
        maximize: True to maximize objective, False to minimize.
        c0: Constant offset in objective function.
        tol: Numerical tolerance.
        max_iter: Maximum simplex pivot iterations.

    Returns:
        Dictionary with keys:
            status: 'optimal' | 'unbounded' | 'infeasible' | 'max_iter'
            objective: Optimal objective value (None if not optimal)
            x: List of decision variable values (None if not optimal)
            slacks: Slack/surplus values for each constraint in input order (le, ge, eq)
            dual: Shadow prices for constraints (where available)
            iterations: Total pivot iterations across Phase I & II
    """
    n = len(c)
    if n == 0:
        raise ValueError("Objective must have at least 1 variable")

    sign = 1.0 if maximize else -1.0
    obj = [sign * float(v) for v in c]

    # Normalize constraints so RHS >= 0, flipping inequalities when RHS < 0.
    norm_rows: List[Tuple[List[float], float, str, int]] = []
    # Track original ordering for slack reporting
    orig_idx = 0
    for row, rhs in le_constraints:
        if len(row) != n:
            raise ValueError("Constraint row length does not match variable count")
        r_f = [float(v) for v in row]
        b_f = float(rhs)
        if b_f < 0.0:
            norm_rows.append(([-v for v in r_f], -b_f, "ge", orig_idx))
        else:
            norm_rows.append((r_f, b_f, "le", orig_idx))
        orig_idx += 1

    for row, rhs in ge_constraints:
        if len(row) != n:
            raise ValueError("Constraint row length does not match variable count")
        r_f = [float(v) for v in row]
        b_f = float(rhs)
        if b_f < 0.0:
            norm_rows.append(([-v for v in r_f], -b_f, "le", orig_idx))
        else:
            norm_rows.append((r_f, b_f, "ge", orig_idx))
        orig_idx += 1

    for row, rhs in eq_constraints:
        if len(row) != n:
            raise ValueError("Constraint row length does not match variable count")
        r_f = [float(v) for v in row]
        b_f = float(rhs)
        if b_f < 0.0:
            norm_rows.append(([-v for v in r_f], -b_f, "eq", orig_idx))
        else:
            norm_rows.append((r_f, b_f, "eq", orig_idx))
        orig_idx += 1

    m = len(norm_rows)
    if m == 0:
        if any(v > tol for v in obj):
            return {"status": "unbounded", "objective": None, "x": None, "slacks": [], "dual": [], "iterations": 0}
        return {"status": "optimal", "objective": float(c0), "x": [0.0] * n, "slacks": [], "dual": [], "iterations": 0}

    # Build variable indices:
    # 0 .. n-1: decision variables x
    # slack/surplus variables for le/ge
    # artificial variables for ge/eq
    slack_cols: Dict[int, int] = {}
    art_cols: Dict[int, int] = {}
    col_cursor = n

    for i, (_, _, kind, _) in enumerate(norm_rows):
        if kind in ("le", "ge"):
            slack_cols[i] = col_cursor
            col_cursor += 1

    art_start = col_cursor
    for i, (_, _, kind, _) in enumerate(norm_rows):
        if kind in ("ge", "eq"):
            art_cols[i] = col_cursor
            col_cursor += 1

    total_vars = col_cursor
    rhs_col = total_vars
    num_cols = total_vars + 1
    has_art = len(art_cols) > 0

    # Tableau rows: 0..m-1 constraints, row m = Phase II objective, row m+1 = Phase I objective (if has_art)
    num_rows = m + 2 if has_art else m + 1
    tab = [[0.0] * num_cols for _ in range(num_rows)]
    basis: List[int] = [-1] * m

    for i, (a_row, b_val, kind, _) in enumerate(norm_rows):
        for j in range(n):
            tab[i][j] = a_row[j]
        tab[i][rhs_col] = b_val
        if kind == "le":
            sc = slack_cols[i]
            tab[i][sc] = 1.0
            basis[i] = sc
        elif kind == "ge":
            sc = slack_cols[i]
            ac = art_cols[i]
            tab[i][sc] = -1.0
            tab[i][ac] = 1.0
            basis[i] = ac
        else:  # eq
            ac = art_cols[i]
            tab[i][ac] = 1.0
            basis[i] = ac

    # Phase II objective row (maximize obj @ x => row has -obj[j], so most negative reduced cost enters)
    for j in range(n):
        tab[m][j] = -obj[j]
    tab[m][rhs_col] = 0.0

    iterations = 0

    def run_simplex(obj_row: int, active_var_limit: int) -> str:
        nonlocal iterations
        while iterations < max_iter:
            # Bland's rule / Dantzig pricing: pick most negative reduced cost; fall back to smallest index on ties
            enter = -1
            best_val = -tol
            for j in range(active_var_limit):
                val = tab[obj_row][j]
                if val < best_val:
                    best_val = val
                    enter = j
            if enter == -1:
                return "optimal"

            # Minimum ratio test with Bland's tie-breaking on smallest basis index
            leave = -1
            min_ratio = float("inf")
            for i in range(m):
                aij = tab[i][enter]
                if aij > tol:
                    ratio = tab[i][rhs_col] / aij
                    if ratio < min_ratio - tol or (abs(ratio - min_ratio) <= tol and leave != -1 and basis[i] < basis[leave]):
                        min_ratio = ratio
                        leave = i
            if leave == -1:
                return "unbounded"

            _pivot(tab, num_rows, num_cols, leave, enter)
            basis[leave] = enter
            iterations += 1
        return "max_iter"

    # Phase I: minimize sum of artificial variables (maximize -sum(a_i))
    if has_art:
        p1_row = m + 1
        for ac in art_cols.values():
            tab[p1_row][ac] = 1.0
        # Eliminate basic artificial variables from Phase I objective row
        for i in range(m):
            if basis[i] >= art_start:
                for j in range(num_cols):
                    tab[p1_row][j] -= tab[i][j]

        status1 = run_simplex(p1_row, total_vars)
        if status1 == "max_iter":
            return {"status": "max_iter", "objective": None, "x": None, "slacks": [], "dual": [], "iterations": iterations}

        # Phase I optimal value is -tab[p1_row][rhs_col]
        if abs(tab[p1_row][rhs_col]) > 1e-6:
            return {"status": "infeasible", "objective": None, "x": None, "slacks": [], "dual": [], "iterations": iterations}

        # Pivot out any degenerate artificial variables still in the basis
        for i in range(m):
            if basis[i] >= art_start:
                piv_col = -1
                for j in range(art_start):
                    if abs(tab[i][j]) > tol:
                        piv_col = j
                        break
                if piv_col != -1:
                    _pivot(tab, num_rows, num_cols, i, piv_col)
                    basis[i] = piv_col

        # Remove Phase I row; run Phase II over non-artificial columns [0..art_start-1]
        num_rows = m + 1

    status2 = run_simplex(m, art_start)
    if status2 != "optimal":
        return {"status": status2, "objective": None, "x": None, "slacks": [], "dual": [], "iterations": iterations}

    # Extract primal solution
    sol = [0.0] * art_start
    for i in range(m):
        if basis[i] < art_start:
            val = tab[i][rhs_col]
            sol[basis[i]] = 0.0 if abs(val) < tol else val

    x_vals = sol[:n]
    opt_val = c0 + sum(float(c[j]) * x_vals[j] for j in range(n))

    # Compute true slacks/residuals in original constraint order
    slacks = [0.0] * m
    dual = [0.0] * m
    for i, (a_row, b_val, kind, oidx) in enumerate(norm_rows):
        lhs = sum(a_row[j] * x_vals[j] for j in range(n))
        if kind == "le":
            slacks[oidx] = b_val - lhs
            sc = slack_cols[i]
            dual[oidx] = sign * tab[m][sc]
        elif kind == "ge":
            slacks[oidx] = lhs - b_val
            sc = slack_cols[i]
            dual[oidx] = -sign * tab[m][sc]
        else:
            slacks[oidx] = abs(b_val - lhs)
            dual[oidx] = 0.0

    return {
        "status": "optimal",
        "objective": float(opt_val),
        "x": [float(v) for v in x_vals],
        "slacks": [0.0 if abs(v) < 1e-10 else float(v) for v in slacks],
        "dual": [0.0 if abs(v) < 1e-10 else float(v) for v in dual],
        "iterations": iterations,
    }
