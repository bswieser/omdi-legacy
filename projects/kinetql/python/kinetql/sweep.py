"""1D and 2D component titration / speciation sweeps (`PlotEquil` / JAVEQUIL `sample2`)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence
import math

import numpy as np

from .equilibrium import EquilibriumResult, solve_equilibrium
from .tableau import CompType, Tableau


@dataclass
class Sweep1DResult:
    """Result of a 1D equilibrium titration/parameter sweep."""

    component: str
    mode: str
    axis_values: List[float]
    species_names: List[str]
    species_conc: List[List[float]]       # (n_points, n_species)
    species_log10: List[List[Optional[float]]]
    comp_names: List[str]
    comp_free: List[List[float]]          # (n_points, n_comp)
    solid_precip: List[List[float]]       # (n_points, n_comp)
    comp_types_final: List[List[int]]     # (n_points, n_comp)
    max_mass_balance_residual: float
    all_converged: bool

    def to_dict(self) -> Dict[str, Any]:
        return {
            "component": self.component,
            "mode": self.mode,
            "axis_values": self.axis_values,
            "species_names": self.species_names,
            "species_conc": self.species_conc,
            "species_log10": self.species_log10,
            "comp_names": self.comp_names,
            "comp_free": self.comp_free,
            "solid_precip": self.solid_precip,
            "comp_types_final": self.comp_types_final,
            "max_mass_balance_residual": self.max_mass_balance_residual,
            "all_converged": self.all_converged,
        }


@dataclass
class Sweep2DResult:
    """Result of a 2D equilibrium grid sweep (`PlotEquil` two-component basis)."""

    component1: str
    mode1: str
    axis1_values: List[float]
    component2: str
    mode2: str
    axis2_values: List[float]
    species_names: List[str]
    species_conc: List[List[List[float]]]  # (n1, n2, n_species)
    solid_precip: List[List[List[float]]]  # (n1, n2, n_comp)
    max_mass_balance_residual: float
    all_converged: bool

    def to_dict(self) -> Dict[str, Any]:
        return {
            "component1": self.component1,
            "mode1": self.mode1,
            "axis1_values": self.axis1_values,
            "component2": self.component2,
            "mode2": self.mode2,
            "axis2_values": self.axis2_values,
            "species_names": self.species_names,
            "species_conc": self.species_conc,
            "solid_precip": self.solid_precip,
            "max_mass_balance_residual": self.max_mass_balance_residual,
            "all_converged": self.all_converged,
        }


def _apply_axis_value(tab: Tableau, comp_idx: int, mode: str, val: float) -> None:
    """Modify component `comp_idx` according to sweep mode."""
    comp = tab.components[comp_idx]
    m = mode.strip().lower()
    if m in ("px", "ph"):
        comp.comp_type = CompType.FIXED
        comp.c_fixed = 10.0 ** (-float(val))
    elif m in ("log_fixed", "logc"):
        comp.comp_type = CompType.FIXED
        comp.c_fixed = 10.0 ** float(val)
    elif m == "fixed":
        comp.comp_type = CompType.FIXED
        comp.c_fixed = float(val)
    elif m == "log_totc":
        if comp.comp_type == CompType.FIXED:
            comp.comp_type = CompType.TOTC
        comp.tot_c = 10.0 ** float(val)
    elif m == "totc":
        if comp.comp_type == CompType.FIXED:
            comp.comp_type = CompType.TOTC
        comp.tot_c = float(val)
    else:
        raise ValueError(
            f"Unsupported sweep mode {mode!r}. Use 'pX', 'fixed', 'log_fixed', 'totC', or 'log_totC'."
        )


def _make_grid(
    values: Optional[Sequence[float]],
    start: Optional[float],
    stop: Optional[float],
    points: int,
) -> List[float]:
    if values is not None:
        return [float(v) for v in values]
    if start is None or stop is None:
        raise ValueError("Provide either `values` or both `start` and `stop`.")
    return [float(v) for v in np.linspace(float(start), float(stop), max(int(points), 2))]


def sweep_1d(
    tableau: Tableau,
    component: Any,
    mode: str = "pX",
    start: Optional[float] = None,
    stop: Optional[float] = None,
    points: int = 41,
    values: Optional[Sequence[float]] = None,
    tol: float = 1e-12,
    max_iter: int = 100,
) -> Sweep1DResult:
    """Sweep one component across a grid of values (warm-starting between points)."""
    comp_idx = tableau.component_index(component)
    comp_name = tableau.components[comp_idx].name
    axis = _make_grid(values, start, stop, points)

    sp_conc_rows: List[List[float]] = []
    sp_log_rows: List[List[Optional[float]]] = []
    comp_free_rows: List[List[float]] = []
    solid_rows: List[List[float]] = []
    type_rows: List[List[int]] = []
    max_mb = 0.0
    all_conv = True
    prev_x: Optional[List[float]] = None
    species_names: List[str] = []
    comp_names: List[str] = [c.name for c in tableau.components]

    for v in axis:
        tab_pt = tableau.copy()
        _apply_axis_value(tab_pt, comp_idx, mode, v)
        res = solve_equilibrium(tab_pt, tol=tol, max_iter=max_iter, initial_x=prev_x)
        if not res.converged and prev_x is not None:
            res = solve_equilibrium(tab_pt, tol=tol, max_iter=max_iter, initial_x=None)
        species_names = res.species_names
        sp_conc_rows.append(res.species_conc)
        sp_log_rows.append(res.species_log10)
        comp_free_rows.append(res.comp_free)
        solid_rows.append(res.solid_precip)
        type_rows.append(res.comp_types_final)
        max_mb = max(max_mb, res.mass_balance_residual)
        all_conv = all_conv and res.converged
        if res.converged:
            prev_x = res.comp_free

    return Sweep1DResult(
        component=comp_name,
        mode=mode,
        axis_values=axis,
        species_names=species_names,
        species_conc=sp_conc_rows,
        species_log10=sp_log_rows,
        comp_names=comp_names,
        comp_free=comp_free_rows,
        solid_precip=solid_rows,
        comp_types_final=type_rows,
        max_mass_balance_residual=float(max_mb),
        all_converged=bool(all_conv),
    )


def sweep_2d(
    tableau: Tableau,
    component1: Any,
    mode1: str,
    values1: Sequence[float],
    component2: Any,
    mode2: str,
    values2: Sequence[float],
    tol: float = 1e-12,
    max_iter: int = 100,
) -> Sweep2DResult:
    """2D equilibrium sweep across two components (`PlotEquil` two-component grid)."""
    idx1 = tableau.component_index(component1)
    idx2 = tableau.component_index(component2)
    name1 = tableau.components[idx1].name
    name2 = tableau.components[idx2].name
    ax1 = [float(v) for v in values1]
    ax2 = [float(v) for v in values2]

    grid_sp: List[List[List[float]]] = []
    grid_solid: List[List[List[float]]] = []
    max_mb = 0.0
    all_conv = True
    species_names: List[str] = []

    for v1 in ax1:
        row_sp: List[List[float]] = []
        row_solid: List[List[float]] = []
        prev_x: Optional[List[float]] = None
        for v2 in ax2:
            tab_pt = tableau.copy()
            _apply_axis_value(tab_pt, idx1, mode1, v1)
            _apply_axis_value(tab_pt, idx2, mode2, v2)
            res = solve_equilibrium(tab_pt, tol=tol, max_iter=max_iter, initial_x=prev_x)
            if not res.converged and prev_x is not None:
                res = solve_equilibrium(tab_pt, tol=tol, max_iter=max_iter, initial_x=None)
            species_names = res.species_names
            row_sp.append(res.species_conc)
            row_solid.append(res.solid_precip)
            max_mb = max(max_mb, res.mass_balance_residual)
            all_conv = all_conv and res.converged
            if res.converged:
                prev_x = res.comp_free
        grid_sp.append(row_sp)
        grid_solid.append(row_solid)

    return Sweep2DResult(
        component1=name1,
        mode1=mode1,
        axis1_values=ax1,
        component2=name2,
        mode2=mode2,
        axis2_values=ax2,
        species_names=species_names,
        species_conc=grid_sp,
        solid_precip=grid_solid,
        max_mass_balance_residual=float(max_mb),
        all_converged=bool(all_conv),
    )
