"""Globally convergent Newton-Raphson chemical equilibrium solver.

Implements the Hudson & Giambalvo KINETQL (`globaleqXL2.cpp`, `globaleqXL3.cpp`,
`chemXL.cpp`, `lnsrchXL.cpp`, `ludcompXL.cpp`) and JAVEQUIL (`IFace.jad`,
`globaleq2.jad`) equilibrium algorithms:

  1. Degenerate zero-component & isolated-species elimination (`globaleqXL3`).
  2. Natural-log basis Newton-Raphson (`u = ln(X)`) with exact symmetric
     Jacobian `J = A_act^T diag(C) A_act`, LU linear solve (with tiny diagonal
     regularization fallback if near-singular), and Armijo cubic/quadratic
     backtracking line search (`lnsrch`).
  3. JAVEQUIL solid-phase saturation/precipitation switching outer loop
     (`UNDERSATURATED` <-> `SATURATED` based on `X_j / c_max_j > 1` and
     dissolved mass balance `solid_j = totC_j - T_diss_j < 0`).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple
import math

import numpy as np

from .tableau import CompType, Component, Species, Tableau

LN10 = math.log(10.0)
VERY_TINY = 1e-50
TINY = 1e-30
MAX_EXP = 690.0  # Safe exp() bound below float64 overflow (~709.78)


@dataclass
class EquilibriumResult:
    """Result of a single-point chemical equilibrium solve."""

    species_names: List[str]
    species_conc: List[float]
    species_log10: List[Optional[float]]
    comp_names: List[str]
    comp_free: List[float]
    comp_log10: List[Optional[float]]
    comp_total_input: List[float]
    comp_total_calc: List[float]
    comp_types_final: List[int]
    comp_type_names_final: List[str]
    solid_precip: List[float]
    saturation_ratio: List[Optional[float]]
    mass_balance_residual: float
    mass_action_residual: float
    iterations: int
    phase_switches: int
    converged: bool

    def species_dict(self) -> Dict[str, float]:
        return dict(zip(self.species_names, self.species_conc))

    def to_dict(self) -> Dict[str, Any]:
        return {
            "species_names": self.species_names,
            "species_conc": self.species_conc,
            "species_log10": self.species_log10,
            "comp_names": self.comp_names,
            "comp_free": self.comp_free,
            "comp_log10": self.comp_log10,
            "comp_total_input": self.comp_total_input,
            "comp_total_calc": self.comp_total_calc,
            "comp_types_final": self.comp_types_final,
            "comp_type_names_final": self.comp_type_names_final,
            "solid_precip": self.solid_precip,
            "saturation_ratio": self.saturation_ratio,
            "mass_balance_residual": self.mass_balance_residual,
            "mass_action_residual": self.mass_action_residual,
            "iterations": self.iterations,
            "phase_switches": self.phase_switches,
            "converged": self.converged,
        }


def _safe_log10(val: float) -> Optional[float]:
    if val > 0.0 and math.isfinite(val):
        return math.log10(val)
    return None


def _initial_guess_for_component(
    col: np.ndarray,
    tot_c: float,
    comp_type: CompType,
    c_fixed: Optional[float],
    user_guess: Optional[float] = None,
) -> float:
    """Compute a robust initial guess X_j > 0 (after IFace.checkGuesses)."""
    if comp_type in (CompType.FIXED, CompType.SATURATED):
        assert c_fixed is not None and c_fixed > 0.0
        return float(c_fixed)

    if user_guess is not None and user_guess > 0.0 and math.isfinite(user_guess):
        return float(user_guess)

    if comp_type == CompType.TOTC and c_fixed is not None and c_fixed > 0.0:
        return float(c_fixed)

    has_pos = bool(np.any(col > TINY))
    has_neg = bool(np.any(col < -TINY))

    if has_pos and has_neg:
        # e.g., H+ with H+ (+1) and OH- (-1)
        if tot_c > 1e-6:
            guess = tot_c
        elif tot_c < -1e-6:
            guess = max(1e-14 / abs(tot_c), 1e-14)
        else:
            guess = 1e-7
    elif has_pos:
        guess = max(tot_c, 1e-24)
    elif has_neg:
        guess = max(-tot_c, 1e-24)
    else:
        guess = 1e-7

    if comp_type == CompType.UNDERSATURATED and c_fixed is not None and c_fixed > 0.0:
        guess = min(guess, float(c_fixed))
    return float(guess)


def _eval_chem(
    A: np.ndarray,
    ln_k: np.ndarray,
    tot_act: np.ndarray,
    u_full: np.ndarray,
    act_idx: np.ndarray,
    ibig: Optional[np.ndarray] = None,
) -> Tuple[np.ndarray, np.ndarray, float, np.ndarray, float, bool]:
    """Evaluate species concentrations, residuals, merit f, scale ibig, and max rel err.

    Returns (sp_conc, res, f_val, ibig_out, max_rel_err, overflowed).
    """
    ln_c = ln_k + A @ u_full
    if np.any(ln_c > MAX_EXP) or np.any(~np.isfinite(ln_c)):
        n_act = len(act_idx)
        return (
            np.zeros(A.shape[0]),
            np.full(n_act, 1e300),
            1e300,
            np.ones(n_act) if ibig is None else ibig,
            1e300,
            True,
        )
    sp_conc = np.exp(np.maximum(ln_c, -745.0))
    A_act = A[:, act_idx]  # (M, n_act)
    contrib = A_act * sp_conc[:, None]  # (M, n_act)
    res = contrib.sum(axis=0) - tot_act

    max_term = np.max(np.abs(contrib), axis=0) if contrib.shape[0] > 0 else np.zeros(len(act_idx))
    scales = np.maximum(np.maximum(max_term, np.abs(tot_act)), VERY_TINY)
    ibig_out = scales if ibig is None else ibig

    scaled = res / ibig_out
    f_val = 0.5 * float(np.dot(scaled, scaled))
    max_rel_err = float(np.max(np.abs(res) / scales)) if len(act_idx) > 0 else 0.0
    return sp_conc, res, f_val, ibig_out, max_rel_err, False


def _solve_linear(J: np.ndarray, rhs: np.ndarray) -> np.ndarray:
    """Solve J @ dx = rhs with LU (numpy.linalg.solve) + tiny diagonal fallback."""
    try:
        sol = np.linalg.solve(J, rhs)
        if np.all(np.isfinite(sol)):
            return sol
    except np.linalg.LinAlgError:
        pass
    # Tikhonov / Levenberg-Marquardt regularization fallback for nearly singular J
    diag = np.abs(np.diag(J))
    scale = max(float(np.max(diag)) if diag.size else 1.0, VERY_TINY)
    for factor in (1e-12, 1e-9, 1e-6, 1e-3):
        reg = np.maximum(diag * factor, scale * factor)
        try:
            sol = np.linalg.solve(J + np.diag(reg), rhs)
            if np.all(np.isfinite(sol)):
                return sol
        except np.linalg.LinAlgError:
            continue
    sol, *_ = np.linalg.lstsq(J, rhs, rcond=None)
    return sol


def _lnsrch(
    A: np.ndarray,
    ln_k: np.ndarray,
    tot_act: np.ndarray,
    u_old: np.ndarray,
    act_idx: np.ndarray,
    f_old: float,
    grad: np.ndarray,
    du: np.ndarray,
    ibig: np.ndarray,
    tol_u: float,
    max_step_ln: float = 2.0 * LN10,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, float, float, bool]:
    """Armijo cubic/quadratic backtracking line search in u = ln(X) space."""
    ALF = 1e-4
    du = du.copy()
    max_du = float(np.max(np.abs(du))) if du.size else 0.0
    if max_du > max_step_ln:
        du *= max_step_ln / max_du

    slope = float(np.dot(grad, du))
    if slope >= 0.0:
        # Fallback to steepest descent if numerical noise inverted direction
        du = -grad
        max_du = float(np.max(np.abs(du))) if du.size else 0.0
        if max_du > max_step_ln:
            du *= max_step_ln / max_du
        slope = float(np.dot(grad, du))

    denom = np.maximum(np.abs(u_old[act_idx]), 1.0)
    test = float(np.max(np.abs(du) / denom)) if du.size else 0.0
    alamin = tol_u / max(test, VERY_TINY)

    alam = 1.0
    alam2 = 1.0
    f2 = f_old
    u_try = u_old.copy()

    for _ in range(60):
        u_try[act_idx] = u_old[act_idx] + alam * du
        sp_conc, res, f_new, _, max_rel_err, overflowed = _eval_chem(
            A, ln_k, tot_act, u_try, act_idx, ibig=ibig
        )
        if alam < alamin:
            u_try[act_idx] = u_old[act_idx]
            sp_conc, res, f_new, _, max_rel_err, _ = _eval_chem(
                A, ln_k, tot_act, u_try, act_idx, ibig=ibig
            )
            return u_try, sp_conc, res, f_new, max_rel_err, True

        if not overflowed and f_new <= f_old + ALF * alam * slope:
            return u_try, sp_conc, res, f_new, max_rel_err, False

        if overflowed:
            tmplam = 0.25 * alam
        elif alam == 1.0:
            denom_q = 2.0 * (f_new - f_old - slope)
            tmplam = -slope / denom_q if denom_q > 0.0 else 0.5 * alam
        else:
            rhs1 = f_new - f_old - alam * slope
            rhs2 = f2 - f_old - alam2 * slope
            diff_a = alam - alam2
            if abs(diff_a) < 1e-30:
                tmplam = 0.5 * alam
            else:
                a_c = (rhs1 / (alam * alam) - rhs2 / (alam2 * alam2)) / diff_a
                b_c = (-alam2 * rhs1 / (alam * alam) + alam * rhs2 / (alam2 * alam2)) / diff_a
                if abs(a_c) < 1e-30:
                    tmplam = -slope / (2.0 * b_c) if abs(b_c) > 1e-30 else 0.5 * alam
                else:
                    disc = b_c * b_c - 3.0 * a_c * slope
                    if disc < 0.0:
                        tmplam = 0.5 * alam
                    elif b_c <= 0.0:
                        tmplam = (-b_c + math.sqrt(disc)) / (3.0 * a_c)
                    else:
                        tmplam = -slope / (b_c + math.sqrt(disc))
                if tmplam > 0.5 * alam:
                    tmplam = 0.5 * alam

        alam2 = alam
        f2 = f_new
        alam = max(tmplam, 0.1 * alam)

    return u_try, sp_conc, res, f_new, max_rel_err, True


def _solve_fixed_partition(
    A: np.ndarray,
    log_k: np.ndarray,
    tot_c: np.ndarray,
    comp_types: Sequence[CompType],
    c_fixed: Sequence[Optional[float]],
    tol: float,
    max_iter: int,
    initial_x: Optional[np.ndarray] = None,
) -> Tuple[np.ndarray, np.ndarray, float, int, bool]:
    """Solve equilibrium for a fixed partition of active vs held-fixed components.

    Handles zero-component & isolated-species elimination (globaleqXL3) before
    running damped Newton-Raphson in u = ln(X) space.
    """
    n_sp, n_comp = A.shape
    ln_k = log_k * LN10

    # Identify held-fixed vs mass-balance components
    is_fixed = np.array(
        [t in (CompType.FIXED, CompType.SATURATED) for t in comp_types], dtype=bool
    )

    # Identify degenerate zero-total components (globaleqXL3):
    # If active component j has tot_c == 0 and all nonzero A[:, j] have same sign,
    # then every species containing j must have concentration 0.
    sp_active = np.ones(n_sp, dtype=bool)
    comp_zero = np.zeros(n_comp, dtype=bool)
    changed = True
    while changed:
        changed = False
        for j in range(n_comp):
            if is_fixed[j] or comp_zero[j]:
                continue
            col = A[sp_active, j]
            has_pos = bool(np.any(col > TINY))
            has_neg = bool(np.any(col < -TINY))
            if tot_c[j] == 0.0 and not (has_pos and has_neg):
                comp_zero[j] = True
                # Eliminate any species that depends on component j
                sp_active &= np.abs(A[:, j]) <= TINY
                changed = True
            elif not has_pos and not has_neg:
                if abs(tot_c[j]) > tol:
                    raise ValueError(
                        f"Component index {j} has no active species but tot_c={tot_c[j]}."
                    )
                comp_zero[j] = True
                changed = True

    act_idx = np.where(~is_fixed & ~comp_zero)[0]
    sp_idx = np.where(sp_active)[0]

    X = np.zeros(n_comp, dtype=float)
    for j in range(n_comp):
        if comp_zero[j]:
            X[j] = 0.0
        elif is_fixed[j]:
            assert c_fixed[j] is not None and c_fixed[j] > 0.0
            X[j] = float(c_fixed[j])
        else:
            ug = None if initial_x is None else float(initial_x[j])
            X[j] = _initial_guess_for_component(
                A[sp_idx, j], float(tot_c[j]), comp_types[j], c_fixed[j], ug
            )

    if len(sp_idx) == 0:
        return X, np.zeros(n_sp, dtype=float), 0.0, 0, True

    # Build reduced matrix for active species and non-zero components
    keep_comp = np.where(~comp_zero)[0]
    A_red = A[np.ix_(sp_idx, keep_comp)]
    ln_k_red = ln_k[sp_idx]
    u_red = np.log(X[keep_comp])

    # Map act_idx into keep_comp positions
    pos_map = {int(c): pos for pos, c in enumerate(keep_comp)}
    act_red = np.array([pos_map[int(j)] for j in act_idx], dtype=int)
    tot_act = tot_c[act_idx]

    if len(act_red) == 0:
        ln_c = ln_k_red + A_red @ u_red
        sp_conc = np.zeros(n_sp, dtype=float)
        sp_conc[sp_idx] = np.exp(np.clip(ln_c, -745.0, MAX_EXP))
        return X, sp_conc, 0.0, 0, True

    tol_u = 1e-3 * tol
    sp_red, res, f_val, ibig, max_rel_err, overflowed = _eval_chem(
        A_red, ln_k_red, tot_act, u_red, act_red
    )
    if overflowed:
        # Pull extreme guesses toward neutral 1e-7
        u_red[act_red] = math.log(1e-7)
        sp_red, res, f_val, ibig, max_rel_err, _ = _eval_chem(
            A_red, ln_k_red, tot_act, u_red, act_red
        )

    if max_rel_err <= 0.01 * tol:
        sp_conc = np.zeros(n_sp, dtype=float)
        sp_conc[sp_idx] = sp_red
        X[keep_comp] = np.exp(u_red)
        return X, sp_conc, max_rel_err, 0, True

    A_act = A_red[:, act_red]
    converged = False
    iters = 0

    for it in range(1, max_iter + 1):
        iters = it
        # Recompute scaling ibig at current iterate (fresh merit function)
        sp_red, res, f_old, ibig, max_rel_err, _ = _eval_chem(
            A_red, ln_k_red, tot_act, u_red, act_red
        )
        if max_rel_err <= tol:
            converged = True
            break

        # Exact Jacobian in u = ln(X): J = A_act^T @ diag(C) @ A_act
        J = (A_act.T * sp_red) @ A_act
        # Gradient of f = 0.5 * sum((res / ibig)^2)
        grad = J.T @ (res / (ibig * ibig))
        du = _solve_linear(J, -res)

        u_new, sp_new, res_new, f_new, max_rel_err_new, stalled = _lnsrch(
            A_red, ln_k_red, tot_act, u_red, act_red, f_old, grad, du, ibig, tol_u
        )

        u_prev = u_red
        u_red = u_new
        sp_red = sp_new
        max_rel_err = max_rel_err_new

        if max_rel_err <= tol:
            converged = True
            break

        if stalled:
            # Try a pure Newton step without strict merit decrease if gradient stalled
            # or a small perturbation on the worst residual component
            worst = int(np.argmax(np.abs(res) / ibig))
            if abs(du[worst]) > 1e-12:
                u_probe = u_prev.copy()
                step = math.copysign(min(abs(du[worst]), 0.5 * LN10), du[worst])
                u_probe[act_red[worst]] += step
                sp_p, _, _, _, err_p, ov_p = _eval_chem(
                    A_red, ln_k_red, tot_act, u_probe, act_red
                )
                if not ov_p and err_p < max_rel_err:
                    u_red = u_probe
                    sp_red = sp_p
                    max_rel_err = err_p
                    continue
            break

        step_rel = float(
            np.max(np.abs(u_red[act_red] - u_prev[act_red]) / np.maximum(np.abs(u_red[act_red]), 1.0))
        )
        if step_rel < tol_u and max_rel_err <= 10.0 * tol:
            converged = True
            break

    X[keep_comp] = np.exp(u_red)
    sp_conc = np.zeros(n_sp, dtype=float)
    sp_conc[sp_idx] = sp_red
    return X, sp_conc, max_rel_err, iters, converged


def solve_equilibrium(
    tableau: Tableau,
    tol: float = 1e-12,
    max_iter: int = 100,
    max_phase_switches: int = 20,
    initial_x: Optional[Sequence[float]] = None,
) -> EquilibriumResult:
    """Solve chemical equilibrium for a Tableau, including solid-phase switching.

    Only equilibrium species (``rn_pair == 0``) are included; kinetic RPV rows
    are ignored (matching KINETQL's initial fast-equilibrium step).
    """
    tableau.validate()
    eq_sp = tableau.eq_species
    if not eq_sp:
        raise ValueError("Tableau has no equilibrium species (rn_pair == 0).")

    n_sp = len(eq_sp)
    n_comp = tableau.n_comp
    A = np.array([sp.stoich for sp in eq_sp], dtype=float)
    log_k = np.array([float(sp.log_k) for sp in eq_sp], dtype=float)
    tot_c = np.array([c.tot_c for c in tableau.components], dtype=float)
    c_fixed = [c.c_fixed for c in tableau.components]
    types = [c.comp_type for c in tableau.components]

    guess_arr = None if initial_x is None else np.array(initial_x, dtype=float)

    total_iters = 0
    phase_switches = 0
    visited_states = set()
    sat_tol = max(1e-10, 10.0 * tol)

    X = np.zeros(n_comp, dtype=float)
    sp_conc = np.zeros(n_sp, dtype=float)
    converged = False
    mb_res = 0.0

    for _ in range(max_phase_switches + 1):
        state_key = tuple(types)
        visited_states.add(state_key)

        X, sp_conc, mb_res, iters, converged = _solve_fixed_partition(
            A, log_k, tot_c, types, c_fixed, tol, max_iter, initial_x=guess_arr
        )
        total_iters += iters
        guess_arr = X.copy()

        # Check JAVEQUIL solid-phase saturation transitions (IFace.EqInterface):
        # 1) Any currently SATURATED component whose dissolved total > totC
        #    (negative precipitate) must dissolve back to UNDERSATURATED.
        tot_calc = A.T @ sp_conc
        dissolve_idx: Optional[int] = None
        worst_dissolve_ratio = 1.0 - sat_tol
        for j in range(n_comp):
            if types[j] == CompType.SATURATED:
                if tot_calc[j] > TINY:
                    ratio = tot_c[j] / tot_calc[j]
                    if ratio < worst_dissolve_ratio:
                        worst_dissolve_ratio = ratio
                        dissolve_idx = j

        # 2) Any currently UNDERSATURATED component with X_j > c_max_j
        #    (supersaturated) must precipitate -> switch to SATURATED.
        precip_idx: Optional[int] = None
        worst_super_ratio = 1.0 + sat_tol
        for j in range(n_comp):
            if types[j] == CompType.UNDERSATURATED:
                cmax = c_fixed[j]
                assert cmax is not None and cmax > 0.0
                ratio = X[j] / cmax
                if ratio > worst_super_ratio:
                    worst_super_ratio = ratio
                    precip_idx = j

        if dissolve_idx is None and precip_idx is None:
            break

        next_types = list(types)
        if dissolve_idx is not None:
            next_types[dissolve_idx] = CompType.UNDERSATURATED
        if precip_idx is not None:
            next_types[precip_idx] = CompType.SATURATED

        if tuple(next_types) in visited_states:
            # Try switching only one phase if simultaneous toggle cycled
            if precip_idx is not None:
                cand = list(types)
                cand[precip_idx] = CompType.SATURATED
                if tuple(cand) not in visited_states:
                    next_types = cand
                elif dissolve_idx is not None:
                    cand = list(types)
                    cand[dissolve_idx] = CompType.UNDERSATURATED
                    if tuple(cand) not in visited_states:
                        next_types = cand
                    else:
                        break
                else:
                    break
            else:
                break

        types = next_types
        phase_switches += 1

    # Final diagnostics
    tot_calc = A.T @ sp_conc
    solid_precip: List[float] = []
    sat_ratios: List[Optional[float]] = []
    for j in range(n_comp):
        if types[j] == CompType.SATURATED:
            solid_precip.append(max(0.0, float(tot_c[j] - tot_calc[j])))
            cmax = c_fixed[j]
            sat_ratios.append(float(X[j] / cmax) if cmax else None)
        elif types[j] == CompType.UNDERSATURATED:
            solid_precip.append(0.0)
            cmax = c_fixed[j]
            sat_ratios.append(float(X[j] / cmax) if cmax else None)
        else:
            solid_precip.append(0.0)
            sat_ratios.append(None)

    # Mass-balance relative residual over active (TOTC / UNDERSATURATED) components
    mb_err = 0.0
    for j in range(n_comp):
        if types[j] in (CompType.TOTC, CompType.UNDERSATURATED):
            scale = max(abs(tot_c[j]), float(np.max(np.abs(A[:, j] * sp_conc))), VERY_TINY)
            err_j = abs(tot_calc[j] - tot_c[j]) / scale
            if err_j > mb_err:
                mb_err = err_j

    # Mass-action residual: |log10(C_i) - (logK_i + sum_j A_ij log10(X_j))|
    ma_err = 0.0
    for i in range(n_sp):
        if sp_conc[i] > VERY_TINY:
            rhs = float(log_k[i])
            valid = True
            for j in range(n_comp):
                if abs(A[i, j]) > TINY:
                    if X[j] <= 0.0:
                        valid = False
                        break
                    rhs += A[i, j] * math.log10(X[j])
            if valid:
                err_i = abs(math.log10(sp_conc[i]) - rhs)
                if err_i > ma_err:
                    ma_err = err_i

    return EquilibriumResult(
        species_names=[sp.name for sp in eq_sp],
        species_conc=[float(v) for v in sp_conc],
        species_log10=[_safe_log10(float(v)) for v in sp_conc],
        comp_names=[c.name for c in tableau.components],
        comp_free=[float(v) for v in X],
        comp_log10=[_safe_log10(float(v)) for v in X],
        comp_total_input=[float(v) for v in tot_c],
        comp_total_calc=[float(v) for v in tot_calc],
        comp_types_final=[int(t) for t in types],
        comp_type_names_final=[t.name for t in types],
        solid_precip=solid_precip,
        saturation_ratio=sat_ratios,
        mass_balance_residual=float(mb_err),
        mass_action_residual=float(ma_err),
        iterations=total_iters,
        phase_switches=phase_switches,
        converged=bool(converged and mb_err <= max(10.0 * tol, 1e-9)),
    )
