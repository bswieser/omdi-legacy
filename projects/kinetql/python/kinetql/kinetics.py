"""Coupled kinetic + fast-equilibrium DAE integrator (KINETQL).

Modernizes Hudson & Giambalvo's KINETQL kinetic solver (`cnXLLinterface2.cpp`,
`cnstepXL.cpp`, `cnFancyXL2.cpp`, `pzextrXL.cpp`, `szchckXL.cpp`, `setupXL2.cpp`):

  1. Builds mole-balance matrix B from mass-law matrix A and reaction pairs
     (`rnPair`), eliminating irreversible zero-rate rows (`log_k is None` or `<= -99`).
  2. Solves initial fast equilibrium over equilibrium species (`rn_pair == 0`).
  3. Integrates coupled kinetic-equilibrium DAE in time using symmetric
     Crank-Nicolson substeps (`cnfancy`) with Bulirsch-Stoer polynomial
     extrapolation (`pzextr`, even step sequence `2, 4, 6, ...`) and adaptive
     step-size control constrained by reaction-quotient `sizecheck` (`Q/K`).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple
import math

import numpy as np

from .equilibrium import (
    LN10,
    MAX_EXP,
    TINY,
    VERY_TINY,
    _solve_fixed_partition,
    _solve_linear,
    solve_equilibrium,
)
from .tableau import CompType, Species, Tableau


@dataclass
class ReactionInfo:
    """Parsed kinetic reaction pair for sizecheck (after setupXL2.storeRn)."""

    rxn_id: int
    f_row: int
    b_row: int
    reactants: List[Tuple[int, float]]
    products: List[Tuple[int, float]]
    kf: float
    kb: float


@dataclass
class KineticsResult:
    """Result of a coupled kinetic-equilibrium time integration."""

    times: List[float]
    species_names: List[str]
    species_conc: List[List[float]]  # shape (n_times, n_eq_species)
    comp_names: List[str]
    comp_free: List[List[float]]     # shape (n_times, n_comp)
    comp_total: List[List[float]]    # shape (n_times, n_comp)
    steps_accepted: int
    steps_rejected: int
    converged: bool

    def final_species_dict(self) -> Dict[str, float]:
        return dict(zip(self.species_names, self.species_conc[-1]))

    def to_dict(self) -> Dict[str, Any]:
        return {
            "times": self.times,
            "species_names": self.species_names,
            "species_conc": self.species_conc,
            "comp_names": self.comp_names,
            "comp_free": self.comp_free,
            "comp_total": self.comp_total,
            "steps_accepted": self.steps_accepted,
            "steps_rejected": self.steps_rejected,
            "converged": self.converged,
        }


def _extract_reactions(
    ordered: Sequence[Species],
    A_full: np.ndarray,
    n_eq: int,
) -> List[ReactionInfo]:
    """Extract paired kinetic reactions from ordered species (setupXL2.storeRn)."""
    pair_map: Dict[int, int] = {}
    for idx in range(n_eq, len(ordered)):
        pair_map[ordered[idx].rn_pair] = idx

    reactions: List[ReactionInfo] = []
    for idx in range(n_eq, len(ordered)):
        rp = ordered[idx].rn_pair
        if rp > 0:
            b_idx = pair_map[-rp]
            sp_f = ordered[idx]
            sp_b = ordered[b_idx]
            kf = 0.0 if (sp_f.log_k is None or sp_f.log_k <= -99.0) else 10.0 ** float(sp_f.log_k)
            kb = 0.0 if (sp_b.log_k is None or sp_b.log_k <= -99.0) else 10.0 ** float(sp_b.log_k)
            reactants = [
                (j, float(A_full[idx, j]))
                for j in range(A_full.shape[1])
                if abs(A_full[idx, j]) > TINY
            ]
            products = [
                (j, float(A_full[b_idx, j]))
                for j in range(A_full.shape[1])
                if abs(A_full[b_idx, j]) > TINY
            ]
            reactions.append(
                ReactionInfo(
                    rxn_id=rp,
                    f_row=idx,
                    b_row=b_idx,
                    reactants=reactants,
                    products=products,
                    kf=kf,
                    kb=kb,
                )
            )
    return reactions


def sizecheck(reactions: Sequence[ReactionInfo], X: np.ndarray) -> float:
    """Compute maximum allowed step h_allow from reaction Q/K proximity (szchckXL.cpp).

    Note: Fixes the index bug in legacy szchckXL.cpp where the inner pseudo-first-order
    loop indexed `j` instead of `reactants[m]` / `products[m]`.
    """
    divisor = 0.0
    for rxn in reactions:
        fhalf = 1.0
        max_fwd = 0.0
        for idx_b, (j_b, stoich_b) in enumerate(rxn.reactants):
            xj = max(float(X[j_b]), TINY)
            fhalf *= xj ** stoich_b
            pseudo = rxn.kf
            if stoich_b > 1.0:
                pseudo *= stoich_b * (xj ** (stoich_b - 1.0))
            for idx_m, (j_m, stoich_m) in enumerate(rxn.reactants):
                if idx_m != idx_b:
                    pseudo *= max(float(X[j_m]), TINY) ** stoich_m
            if pseudo > max_fwd:
                max_fwd = pseudo

        bhalf = 1.0
        max_back = 0.0
        for idx_b, (j_b, stoich_b) in enumerate(rxn.products):
            xj = max(float(X[j_b]), TINY)
            bhalf *= xj ** stoich_b
            pseudo = rxn.kb
            if stoich_b > 1.0:
                pseudo *= stoich_b * (xj ** (stoich_b - 1.0))
            for idx_m, (j_m, stoich_m) in enumerate(rxn.products):
                if idx_m != idx_b:
                    pseudo *= max(float(X[j_m]), TINY) ** stoich_m
            if pseudo > max_back:
                max_back = pseudo

        if rxn.kf == 0.0 or rxn.kb == 0.0:
            temp = max(max_fwd, max_back)
        else:
            K = rxn.kf / rxn.kb
            Q = bhalf / max(fhalf, VERY_TINY)
            if Q / K <= 1.0:
                temp = max_fwd * abs(Q / K - 1.0)
            else:
                temp = max_back * abs(K / Q - 1.0)
        if temp > divisor:
            divisor = temp

    return 1.0 / (divisor + TINY)


def _pzextr(
    iest: int,
    xest: float,
    yest: np.ndarray,
    d: np.ndarray,
    x_hist: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    """Neville polynomial extrapolation (pzextrXL.cpp / Press et al., 1992)."""
    x_hist[iest] = xest
    yz = yest.copy()
    dy = yest.copy()
    if iest == 0:
        d[:, 0] = yest
    else:
        c = yest.copy()
        for k1 in range(iest):
            delta = 1.0 / (x_hist[iest - k1 - 1] - xest)
            f1 = xest * delta
            f2 = x_hist[iest - k1 - 1] * delta
            q = d[:, k1].copy()
            d[:, k1] = dy
            diff = c - q
            dy = f1 * diff
            c = f2 * diff
            yz = yz + dy
        d[:, iest] = dy
    return yz, dy


def _eval_product(row_a: np.ndarray, X: np.ndarray) -> float:
    """Evaluate prod_j X_j^{A_j} cleanly, handling X_j == 0 with positive exponents."""
    prod = 1.0
    for j in range(len(row_a)):
        a = row_a[j]
        if a != 0.0:
            xj = X[j]
            if xj <= 0.0:
                if a > 0.0:
                    return 0.0
                xj = VERY_TINY
            prod *= xj ** a
    return prod


def _cn_single_substep(
    A_eq: np.ndarray,
    ln_k_eq: np.ndarray,
    A_kin: np.ndarray,
    B_kin: np.ndarray,
    k_kin: np.ndarray,
    act_idx: np.ndarray,
    tot_in: np.ndarray,
    X_zero: np.ndarray,
    X_init: np.ndarray,
    dt: float,
    tol_nr: float,
    max_iter: int,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, bool]:
    """Solve one Crank-Nicolson substep of length dt in u = ln(X) space.

    Equation for active components j in act_idx:
      R_j(X) = sum_{i in eq} A_eq[i,j] C_i(X)
             + sum_{r in kin} B_kin[r,j] * 0.5 * dt * k_r * (prod(X_0^A_r) + prod(X^A_r))
             - tot_in[j] = 0
    """
    n_comp = A_eq.shape[1]
    n_act = len(act_idx)
    n_kin = A_kin.shape[0]

    # Precompute start-of-step kinetic rate products prod(X_zero^{A_kin[r]})
    rate_zero = np.array([_eval_product(A_kin[r], X_zero) for r in range(n_kin)], dtype=float)
    half_dt_k = 0.5 * dt * k_kin
    # Constant RHS contribution from start-of-step kinetic term
    rhs_const = tot_in[act_idx] - (B_kin[:, act_idx].T @ (half_dt_k * rate_zero))

    # Build positive starting vector u = ln(X)
    u = np.empty(n_comp, dtype=float)
    for j in range(n_comp):
        xj = X_init[j]
        if xj <= 0.0:
            # Give newly produced zero components a small positive seed based on forward rate
            est = abs(float(rhs_const[list(act_idx).index(j)])) if j in act_idx else TINY
            xj = max(est, 1e-24)
        u[j] = math.log(max(xj, 1e-300))

    A_eq_act = A_eq[:, act_idx]
    A_kin_act = A_kin[:, act_idx]
    B_kin_act = B_kin[:, act_idx]
    ln_half_dt_k = np.log(np.maximum(half_dt_k, 1e-300))

    def eval_cn(u_vec: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float, bool]:
        ln_c = ln_k_eq + A_eq @ u_vec
        ln_r = ln_half_dt_k + A_kin @ u_vec
        if (
            np.any(ln_c > MAX_EXP)
            or np.any(ln_r > MAX_EXP)
            or np.any(~np.isfinite(ln_c))
            or np.any(~np.isfinite(ln_r))
        ):
            return np.zeros(A_eq.shape[0]), np.zeros(n_kin), np.full(n_act, 1e300), np.ones(n_act), 1e300, True

        c_eq = np.exp(np.maximum(ln_c, -745.0))
        r_new = np.exp(np.maximum(ln_r, -745.0))  # 0.5 * dt * k_r * prod(X^A_r)
        r_tot = half_dt_k * rate_zero + r_new

        eq_terms = A_eq_act * c_eq[:, None]
        kin_terms = B_kin_act * r_tot[:, None]
        res = eq_terms.sum(axis=0) + kin_terms.sum(axis=0) - tot_in[act_idx]

        max_eq = np.max(np.abs(eq_terms), axis=0) if eq_terms.shape[0] else np.zeros(n_act)
        max_kin = np.max(np.abs(kin_terms), axis=0) if kin_terms.shape[0] else np.zeros(n_act)
        scales = np.maximum(np.maximum(np.maximum(max_eq, max_kin), np.abs(tot_in[act_idx])), VERY_TINY)
        rel_err = float(np.max(np.abs(res) / scales))
        return c_eq, r_new, res, scales, rel_err, False

    c_eq, r_new, res, scales, rel_err, ov = eval_cn(u)
    if ov:
        return X_init.copy(), np.zeros(A_eq.shape[0]), tot_in.copy(), False

    for _ in range(max_iter):
        if rel_err <= tol_nr:
            X_out = np.exp(u)
            tot_out = A_eq.T @ c_eq
            return X_out, c_eq, tot_out, True

        # Exact Jacobian wrt u_k = ln(X_k):
        # J = A_eq_act^T diag(c_eq) A_eq_act + B_kin_act^T diag(r_new) A_kin_act
        J = (A_eq_act.T * c_eq) @ A_eq_act + (B_kin_act.T * r_new) @ A_kin_act
        du = _solve_linear(J, -res)

        max_du = float(np.max(np.abs(du)))
        if max_du > 2.0 * LN10:
            du *= (2.0 * LN10) / max_du

        f_old = 0.5 * float(np.sum((res / scales) ** 2))
        grad = J.T @ (res / (scales * scales))
        slope = float(np.dot(grad, du))

        alam = 1.0
        accepted = False
        u_try = u.copy()
        for _bt in range(30):
            u_try[act_idx] = u[act_idx] + alam * du
            c_t, r_t, res_t, sc_t, err_t, ov_t = eval_cn(u_try)
            if not ov_t:
                f_t = 0.5 * float(np.sum((res_t / scales) ** 2))
                if f_t <= f_old + 1e-4 * alam * min(slope, 0.0) or err_t < rel_err:
                    u = u_try
                    c_eq, r_new, res, scales, rel_err = c_t, r_t, res_t, sc_t, err_t
                    accepted = True
                    break
            alam *= 0.5
        if not accepted:
            return X_init.copy(), c_eq, tot_in.copy(), False

    if rel_err <= max(10.0 * tol_nr, 1e-10):
        X_out = np.exp(u)
        tot_out = A_eq.T @ c_eq
        return X_out, c_eq, tot_out, True
    return X_init.copy(), c_eq, tot_in.copy(), False


def _cnfancy(
    A_eq: np.ndarray,
    ln_k_eq: np.ndarray,
    A_kin: np.ndarray,
    B_kin: np.ndarray,
    k_kin: np.ndarray,
    act_idx: np.ndarray,
    tot_in: np.ndarray,
    X_zero_in: np.ndarray,
    htot: float,
    nstep: int,
    tol_nr: float,
    max_iter: int,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, bool]:
    """Run nstep Crank-Nicolson substeps over [t, t + htot] (cnFancyXL2.cpp)."""
    dt = htot / float(nstep)
    tot = tot_in.copy()
    X_zero = X_zero_in.copy()
    X_cur = X_zero_in.copy()
    c_eq = np.zeros(A_eq.shape[0], dtype=float)

    for _ in range(nstep):
        X_next, c_eq, tot_next, ok = _cn_single_substep(
            A_eq, ln_k_eq, A_kin, B_kin, k_kin, act_idx, tot, X_zero, X_cur, dt, tol_nr, max_iter
        )
        if not ok:
            return X_cur, c_eq, tot, False
        X_zero = X_next
        X_cur = X_next
        tot = tot_next

    return X_cur, c_eq, tot, True


def solve_kinetics(
    tableau: Tableau,
    t_start: float = 0.0,
    t_end: float = 100.0,
    time_out: Optional[Sequence[float]] = None,
    n_out: int = 51,
    eps: float = 1e-8,
    szck: Optional[float] = 0.5,
    first_step: Optional[float] = None,
    max_steps: int = 5000,
    max_iter: int = 60,
) -> KineticsResult:
    """Integrate a coupled kinetic + fast-equilibrium tableau from t_start to t_end.

    Parameters
    ----------
    tableau : Tableau
        Tableau containing equilibrium species (`rn_pair == 0`) and paired kinetic
        reaction progress variables (`rn_pair == +r, -r`).
    t_start, t_end : float
        Start and end simulation times (`t_end > t_start`).
    time_out : sequence of float, optional
        Explicit output time points (must be sorted within `[t_start, t_end]`).
        If omitted, `n_out` evenly spaced times from `t_start` to `t_end` are used.
    n_out : int
        Number of output times when `time_out` is omitted.
    eps : float
        Relative local error tolerance for Bulirsch-Stoer extrapolation.
    szck : float or None
        Step-size safety multiplier applied to `sizecheck` `h_allow` (None disables).
    first_step : float or None
        Initial trial step size (auto-computed if None).
    max_steps : int
        Maximum adaptive steps allowed.
    max_iter : int
        Maximum Newton iterations per Crank-Nicolson substep.
    """
    tableau.validate()
    if t_end <= t_start:
        raise ValueError("t_end must be greater than t_start.")

    A_list, B_list, ordered, n_e = tableau.mass_law_and_mole_balance()
    n_eq = len(ordered) - n_e
    if n_eq == 0:
        raise ValueError("Kinetic tableau must contain equilibrium species.")

    A_full = np.array(A_list, dtype=float)
    B_full = np.array(B_list, dtype=float)
    A_eq = A_full[:n_eq]
    log_k_eq = np.array([float(sp.log_k) for sp in ordered[:n_eq]], dtype=float)
    ln_k_eq = log_k_eq * LN10

    reactions = _extract_reactions(ordered, A_full, n_eq)

    # Eliminate irreversible zero-rate kinetic rows (setupXL2.elim)
    kin_rows = []
    kin_k_vals = []
    for idx in range(n_eq, len(ordered)):
        lk = ordered[idx].log_k
        if lk is not None and lk > -99.0:
            kin_rows.append(idx)
            kin_k_vals.append(10.0 ** float(lk))

    if not kin_rows:
        # Pure equilibrium system: constant over time
        eq0 = solve_equilibrium(tableau, tol=min(eps * 0.1, 1e-12))
        times = (
            [float(t) for t in time_out]
            if time_out is not None
            else [float(t) for t in np.linspace(t_start, t_end, max(n_out, 2))]
        )
        return KineticsResult(
            times=times,
            species_names=eq0.species_names,
            species_conc=[list(eq0.species_conc) for _ in times],
            comp_names=eq0.comp_names,
            comp_free=[list(eq0.comp_free) for _ in times],
            comp_total=[list(eq0.comp_total_calc) for _ in times],
            steps_accepted=0,
            steps_rejected=0,
            converged=eq0.converged,
        )

    A_kin = A_full[kin_rows]
    B_kin = B_full[kin_rows]
    k_kin = np.array(kin_k_vals, dtype=float)

    comp_types = [c.comp_type for c in tableau.components]
    c_fixed = [c.c_fixed for c in tableau.components]
    n_comp = tableau.n_comp
    is_fixed = np.array([t == CompType.FIXED for t in comp_types], dtype=bool)
    act_idx = np.where(~is_fixed)[0]

    # Step 1: Initial fast-equilibrium solve (globaleqXL3)
    eq_init = solve_equilibrium(tableau, tol=min(0.01 * eps, 1e-12), max_iter=max(max_iter, 100))
    X = np.array(eq_init.comp_free, dtype=float)
    sp_conc = np.array(eq_init.species_conc, dtype=float)
    tot_c = np.array(eq_init.comp_total_calc, dtype=float)
    # Preserve exact input totals for active components
    for j in act_idx:
        tot_c[j] = float(tableau.components[j].tot_c)

    # Output time grid
    if time_out is not None:
        out_times = [float(t) for t in time_out]
        if any(t < t_start - 1e-12 or t > t_end + 1e-12 for t in out_times):
            raise ValueError("All time_out values must lie in [t_start, t_end].")
        out_times = sorted(out_times)
    else:
        out_times = [float(t) for t in np.linspace(t_start, t_end, max(n_out, 2))]

    recorded_times: List[float] = []
    recorded_sp: List[List[float]] = []
    recorded_x: List[List[float]] = []
    recorded_tot: List[List[float]] = []

    out_ptr = 0
    while out_ptr < len(out_times) and abs(out_times[out_ptr] - t_start) <= 1e-12 * max(1.0, abs(t_end - t_start)):
        recorded_times.append(out_times[out_ptr])
        recorded_sp.append([float(v) for v in sp_conc])
        recorded_x.append([float(v) for v in X])
        recorded_tot.append([float(v) for v in tot_c])
        out_ptr += 1

    # Bulirsch-Stoer setup (cnstepXL.cpp)
    nseq = [2, 4, 6, 8, 10, 12, 14]
    k_maxx = len(nseq) - 1
    tol_nr = min(0.01 * eps, 1e-11)
    t = float(t_start)

    h_allow = sizecheck(reactions, np.maximum(X, TINY))
    if first_step is not None and first_step > 0.0:
        h = float(first_step)
    else:
        dt_span = t_end - t_start
        h = min(0.01 * dt_span, 0.5 * h_allow)
        if out_ptr < len(out_times):
            h = min(h, out_times[out_ptr] - t)
    h = max(h, 1e-12 * (t_end - t_start))

    # Scale floor for relative error calculation (use max initial nonzero total)
    pos_tots = [abs(v) for v in tot_c[act_idx] if abs(v) > 0.0]
    global_scale = min(pos_tots) * 1e-3 if pos_tots else 1e-12

    steps_accepted = 0
    steps_rejected = 0

    for _step in range(max_steps):
        if t >= t_end - 1e-12 * max(1.0, abs(t_end - t_start)):
            break

        next_target = out_times[out_ptr] if out_ptr < len(out_times) else t_end
        if szck is not None and szck > 0.0:
            h_allow = sizecheck(reactions, np.maximum(X, TINY))
            h = min(h, szck * h_allow)

        hit_target = False
        if t + h >= next_target:
            h_try = next_target - t
            hit_target = True
        else:
            h_try = h

        if h_try <= 0.0:
            break

        # Adaptive Bulirsch-Stoer step with polynomial extrapolation in (h/n)^2
        accepted_step = False
        h_cur = h_try
        yscal = np.maximum(np.abs(tot_c[act_idx]), global_scale)

        for _retry in range(25):
            d_tab = np.zeros((len(act_idx), k_maxx + 1), dtype=float)
            x_hist = np.zeros(k_maxx + 1, dtype=float)
            best_tot = None
            best_X = None
            best_sp = None
            step_ok = False
            errmax = 1e300

            for k in range(k_maxx + 1):
                ns = nseq[k]
                X_est, sp_est, tot_est, ok = _cnfancy(
                    A_eq,
                    ln_k_eq,
                    A_kin,
                    B_kin,
                    k_kin,
                    act_idx,
                    tot_c,
                    X,
                    h_cur,
                    ns,
                    tol_nr,
                    max_iter,
                )
                if not ok:
                    step_ok = False
                    break

                xest = (h_cur / float(ns)) ** 2
                y_extrap, dy = _pzextr(k, xest, tot_est[act_idx], d_tab, x_hist)
                best_X = X_est
                best_sp = sp_est
                best_tot = tot_est.copy()
                best_tot[act_idx] = y_extrap

                if k >= 1:
                    scale_k = np.maximum(yscal, np.abs(y_extrap))
                    errmax = float(np.max(np.abs(dy) / scale_k)) / eps
                    if errmax <= 1.0 and np.all(y_extrap >= -1e-12 * scale_k):
                        step_ok = True
                        break

            if step_ok and best_tot is not None and best_X is not None:
                # Clamp tiny numerical negative noise to 0 before re-equilibrating
                for j in act_idx:
                    if best_tot[j] < 0.0 and best_tot[j] > -1e-10 * global_scale:
                        best_tot[j] = 0.0
                # Re-solve fast equilibrium from extrapolated tot_c for exact mass-action & mass-balance
                X_eq, sp_eq, _, _, eq_ok = _solve_fixed_partition(
                    A_eq,
                    log_k_eq,
                    best_tot,
                    comp_types,
                    c_fixed,
                    tol=min(0.01 * eps, 1e-12),
                    max_iter=max_iter,
                    initial_x=best_X,
                )
                if eq_ok:
                    t += h_cur
                    X = X_eq
                    sp_conc = sp_eq
                    tot_c = best_tot
                    # Recompute fixed totals
                    tot_calc = A_eq.T @ sp_conc
                    for j in range(n_comp):
                        if is_fixed[j]:
                            tot_c[j] = float(tot_calc[j])
                    steps_accepted += 1
                    accepted_step = True

                    # Compute next step size
                    if not hit_target or h_cur < h_try:
                        if errmax < 1e-4:
                            h = h_cur * 2.0
                        else:
                            h = h_cur * min(2.0, max(0.5, 0.9 * (errmax ** -0.25)))
                    else:
                        if errmax < 0.1:
                            h = max(h, h_cur * 1.5)
                    break

            steps_rejected += 1
            h_cur *= 0.5
            hit_target = False
            if h_cur < 1e-14 * max(1.0, t_end - t_start):
                break

        if not accepted_step:
            return KineticsResult(
                times=recorded_times,
                species_names=[sp.name for sp in ordered[:n_eq]],
                species_conc=recorded_sp,
                comp_names=[c.name for c in tableau.components],
                comp_free=recorded_x,
                comp_total=recorded_tot,
                steps_accepted=steps_accepted,
                steps_rejected=steps_rejected,
                converged=False,
            )

        # Record any reached output points
        while out_ptr < len(out_times) and abs(t - out_times[out_ptr]) <= 1e-11 * max(1.0, abs(t_end - t_start)):
            recorded_times.append(out_times[out_ptr])
            recorded_sp.append([float(v) for v in sp_conc])
            recorded_x.append([float(v) for v in X])
            recorded_tot.append([float(v) for v in tot_c])
            out_ptr += 1

    return KineticsResult(
        times=recorded_times,
        species_names=[sp.name for sp in ordered[:n_eq]],
        species_conc=recorded_sp,
        comp_names=[c.name for c in tableau.components],
        comp_free=recorded_x,
        comp_total=recorded_tot,
        steps_accepted=steps_accepted,
        steps_rejected=steps_rejected,
        converged=(t >= t_end - 1e-10 * max(1.0, abs(t_end - t_start))),
    )
