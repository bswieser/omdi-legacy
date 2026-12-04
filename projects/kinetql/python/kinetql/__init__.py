"""KINETQL: Aquatic chemical equilibrium, solid-phase precipitation, and coupled kinetics."""

from .tableau import (
    CompType,
    Component,
    PRESETS,
    Species,
    Tableau,
    get_preset,
    list_presets,
    parse_comp_type,
)
from .equilibrium import EquilibriumResult, solve_equilibrium
from .kinetics import KineticsResult, ReactionInfo, sizecheck, solve_kinetics
from .sweep import Sweep1DResult, Sweep2DResult, sweep_1d, sweep_2d

__all__ = [
    "CompType",
    "Component",
    "Species",
    "Tableau",
    "PRESETS",
    "get_preset",
    "list_presets",
    "parse_comp_type",
    "EquilibriumResult",
    "solve_equilibrium",
    "KineticsResult",
    "ReactionInfo",
    "sizecheck",
    "solve_kinetics",
    "Sweep1DResult",
    "Sweep2DResult",
    "sweep_1d",
    "sweep_2d",
]
