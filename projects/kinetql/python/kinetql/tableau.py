"""Tableau data structures and built-in aquatic chemistry presets for KINETQL.

Follows the Morel & Hering (1993) / MICROQL / Hudson KINETQL / JAVEQUIL tableau
formulation:
  - Mass-law matrix A (n_species x n_comp)
  - Mole-balance matrix B (derived from A and kinetic rn_pair)
  - Equilibrium/rate constants logK (base 10)
  - Component analytical totals totC, fixed/max concentrations c_fixed, and
    JAVEQUIL saturation types (0=TOTC, 1=UNDERSATURATED, 2=SATURATED, 3=FIXED).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import IntEnum
from typing import Any, Dict, List, Optional, Sequence, Tuple
import copy


class CompType(IntEnum):
    """JAVEQUIL component constraint types (from eqone.html / eqtwo.html)."""

    TOTC = 0            # Mass-balance constrained via totC
    UNDERSATURATED = 1  # Solid-phase / max-C candidate (starts mass-balance)
    SATURATED = 2       # Solid-phase / max-C active (starts fixed at c_fixed)
    FIXED = 3           # Permanently fixed free concentration c_fixed


_TYPE_ALIASES: Dict[str, CompType] = {
    "0": CompType.TOTC,
    "totc": CompType.TOTC,
    "totc_only": CompType.TOTC,
    "mass_balance": CompType.TOTC,
    "1": CompType.UNDERSATURATED,
    "undersaturated": CompType.UNDERSATURATED,
    "max": CompType.UNDERSATURATED,
    "2": CompType.SATURATED,
    "saturated": CompType.SATURATED,
    "3": CompType.FIXED,
    "fix": CompType.FIXED,
    "fixed": CompType.FIXED,
}


def parse_comp_type(value: Any) -> CompType:
    """Parse an integer (0..3), CompType, or string name into CompType."""
    if isinstance(value, CompType):
        return value
    if isinstance(value, int):
        return CompType(value)
    if isinstance(value, str):
        key = value.strip().lower()
        if key in _TYPE_ALIASES:
            return _TYPE_ALIASES[key]
    raise ValueError(f"Unknown component type: {value!r}")


@dataclass
class Component:
    """A basis component in a MICROQL / KINETQL tableau."""

    name: str
    tot_c: float = 0.0
    comp_type: CompType = CompType.TOTC
    c_fixed: Optional[float] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "tot_c": float(self.tot_c),
            "comp_type": int(self.comp_type),
            "comp_type_name": self.comp_type.name,
            "c_fixed": None if self.c_fixed is None else float(self.c_fixed),
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Component":
        raw_type = data.get("comp_type", data.get("type", 0))
        c_val = data.get("c_fixed", data.get("c_max", data.get("C")))
        return cls(
            name=str(data["name"]),
            tot_c=float(data.get("tot_c", data.get("totC", 0.0))),
            comp_type=parse_comp_type(raw_type),
            c_fixed=None if c_val is None or c_val == "" else float(c_val),
        )


@dataclass
class Species:
    """A chemical species or kinetic half-reaction progress variable (RPV).

    For equilibrium species, ``rn_pair == 0`` and ``log_k`` is log10(K).
    For kinetic reaction progress variables (placed after equilibrium species,
    or separated automatically by the solver), ``rn_pair == +r`` denotes the
    forward half-reaction of reaction ``r`` (``log_k = log10(k_f)``) and
    ``rn_pair == -r`` denotes the reverse half-reaction (``log_k = log10(k_b)``,
    or ``None`` / ``<= -99`` for an irreversible reaction with ``k_b = 0``).
    """

    name: str
    stoich: List[float]
    log_k: Optional[float] = 0.0
    rn_pair: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "stoich": [float(v) for v in self.stoich],
            "log_k": None if self.log_k is None else float(self.log_k),
            "rn_pair": int(self.rn_pair),
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Species":
        lk = data.get("log_k", data.get("logK", 0.0))
        if lk is None or lk == "":
            log_k = None
        else:
            log_k = float(lk)
        return cls(
            name=str(data["name"]),
            stoich=[float(v) for v in data["stoich"]],
            log_k=log_k,
            rn_pair=int(data.get("rn_pair", data.get("rnPair", 0))),
        )


@dataclass
class Tableau:
    """Complete MICROQL / KINETQL / JAVEQUIL chemical tableau."""

    name: str
    components: List[Component]
    species: List[Species]
    description: str = ""
    default_sweep: Optional[Dict[str, Any]] = None
    default_kinetics: Optional[Dict[str, Any]] = None

    @property
    def n_comp(self) -> int:
        return len(self.components)

    @property
    def n_species(self) -> int:
        return len(self.species)

    @property
    def eq_species(self) -> List[Species]:
        return [s for s in self.species if s.rn_pair == 0]

    @property
    def kin_species(self) -> List[Species]:
        return [s for s in self.species if s.rn_pair != 0]

    @property
    def n_eq(self) -> int:
        return len(self.eq_species)

    @property
    def n_e(self) -> int:
        return len(self.kin_species)

    def component_index(self, name_or_idx: Any) -> int:
        if isinstance(name_or_idx, int):
            if 0 <= name_or_idx < self.n_comp:
                return name_or_idx
            raise IndexError(f"Component index out of range: {name_or_idx}")
        target = str(name_or_idx).strip()
        for idx, comp in enumerate(self.components):
            if comp.name == target:
                return idx
        for idx, comp in enumerate(self.components):
            if comp.name.lower() == target.lower():
                return idx
        raise KeyError(f"Component not found: {name_or_idx!r}")

    def validate(self) -> None:
        if self.n_comp == 0:
            raise ValueError("Tableau must have at least one component.")
        if self.n_species == 0:
            raise ValueError("Tableau must have at least one species.")
        for sp in self.species:
            if len(sp.stoich) != self.n_comp:
                raise ValueError(
                    f"Species {sp.name!r} has {len(sp.stoich)} stoichiometries, "
                    f"expected {self.n_comp}."
                )
            if sp.rn_pair == 0 and sp.log_k is None:
                raise ValueError(f"Equilibrium species {sp.name!r} requires log_k.")
        for comp in self.components:
            if comp.comp_type in (CompType.UNDERSATURATED, CompType.SATURATED, CompType.FIXED):
                if comp.c_fixed is None or comp.c_fixed <= 0.0:
                    raise ValueError(
                        f"Component {comp.name!r} of type {comp.comp_type.name} "
                        f"requires positive c_fixed."
                    )
        # Validate kinetic reaction pairs
        pairs: Dict[int, List[Species]] = {}
        for sp in self.kin_species:
            pairs.setdefault(abs(sp.rn_pair), []).append(sp)
        for rxn_id, members in pairs.items():
            signs = sorted(sp.rn_pair for sp in members)
            if signs != [-rxn_id, rxn_id]:
                raise ValueError(
                    f"Kinetic reaction {rxn_id} must have exactly one +{rxn_id} "
                    f"(forward) and one -{rxn_id} (reverse) row; got {signs}."
                )

    def copy(self) -> "Tableau":
        return copy.deepcopy(self)

    def ordered_species(self) -> Tuple[List[Species], int]:
        """Return (eq_species + kin_species, n_e) matching KINETQL row ordering."""
        eq = self.eq_species
        kin = self.kin_species
        return eq + kin, len(kin)

    def mass_law_and_mole_balance(self) -> Tuple[List[List[float]], List[List[float]], List[Species], int]:
        """Build mass-law matrix A and mole-balance matrix B (createB from setupXL2.cpp)."""
        ordered, n_e = self.ordered_species()
        n_eq = len(ordered) - n_e
        A = [list(sp.stoich) for sp in ordered]
        B = [list(sp.stoich) for sp in ordered]

        if n_e > 0:
            # Map rn_pair -> index in ordered
            pair_map: Dict[int, int] = {}
            for idx in range(n_eq, len(ordered)):
                pair_map[ordered[idx].rn_pair] = idx
            for idx in range(n_eq, len(ordered)):
                rp = ordered[idx].rn_pair
                if rp > 0:
                    b_idx = pair_map[-rp]
                    for j in range(self.n_comp):
                        diff = A[idx][j] - A[b_idx][j]
                        B[idx][j] = diff
                        B[b_idx][j] = -diff
        return A, B, ordered, n_e

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "components": [c.to_dict() for c in self.components],
            "species": [s.to_dict() for s in self.species],
            "default_sweep": copy.deepcopy(self.default_sweep),
            "default_kinetics": copy.deepcopy(self.default_kinetics),
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Tableau":
        return cls(
            name=str(data.get("name", "Custom Tableau")),
            description=str(data.get("description", "")),
            components=[Component.from_dict(c) for c in data["components"]],
            species=[Species.from_dict(s) for s in data["species"]],
            default_sweep=data.get("default_sweep"),
            default_kinetics=data.get("default_kinetics"),
        )


def _preset_hg_cl_cysteine() -> Tableau:
    """14-species Hg(II)-Cl-cysteine-H+ reference problem from JAVEQUIL sample1/sample2."""
    return Tableau(
        name="hg_cl_cysteine",
        description=(
            "JAVEQUIL reference 14-species Hg2+-Cl--cysteine-H+ aquatic speciation "
            "problem (Hudson & Giambalvo, UIUC, 1998)."
        ),
        components=[
            Component("H+", tot_c=2e-4, comp_type=CompType.FIXED, c_fixed=1e-8),
            Component("Hg2+", tot_c=1e-8, comp_type=CompType.TOTC),
            Component("Cl-", tot_c=1e-2, comp_type=CompType.TOTC),
            Component("cys2-", tot_c=2e-5, comp_type=CompType.TOTC),
        ],
        species=[
            Species("Hg2+",     [0,  1, 0, 0],  0.0),
            Species("HgCl+",    [0,  1, 1, 0],  7.0),
            Species("HgCl2",    [0,  1, 2, 0], 14.2),
            Species("HgOH+",    [-1, 1, 0, 0], -4.0),
            Species("Hg(OH)2",  [-2, 1, 0, 0], -8.0),
            Species("HgOHCl",   [-1, 1, 1, 0],  3.0),
            Species("cys2-",    [0,  0, 0, 1],  0.0),
            Species("Hcys-",    [1,  0, 0, 1], 10.0),
            Species("H2cys",    [2,  0, 0, 1], 16.0),
            Species("Hg-cys",   [0,  1, 0, 1], 17.0),
            Species("Hg(cys)2", [0,  1, 0, 2], 25.0),
            Species("H+",       [1,  0, 0, 0],  0.0),
            Species("OH-",      [-1, 0, 0, 0], -14.0),
            Species("Cl-",      [0,  0, 1, 0],  0.0),
        ],
        default_sweep={
            "component": "H+",
            "mode": "pX",
            "start": 2.0,
            "stop": 12.0,
            "points": 51,
            "label": "pH",
        },
    )


def _preset_carbonate_ph() -> Tableau:
    """Closed carbonate acid-base system (Morel & Hering, 1993)."""
    return Tableau(
        name="carbonate_ph",
        description=(
            "Closed aquatic carbonate system (CT = 1 mM, pKa1 = 6.35, pKa2 = 10.33) "
            "demonstrating Bjerrum speciation vs pH."
        ),
        components=[
            Component("H+", tot_c=0.0, comp_type=CompType.FIXED, c_fixed=1e-7),
            Component("CO3 2-", tot_c=1e-3, comp_type=CompType.TOTC),
        ],
        species=[
            Species("H2CO3*", [2,  1],  16.68),
            Species("HCO3-",  [1,  1],  10.33),
            Species("CO3 2-", [0,  1],   0.0),
            Species("H+",     [1,  0],   0.0),
            Species("OH-",    [-1, 0], -14.0),
        ],
        default_sweep={
            "component": "H+",
            "mode": "pX",
            "start": 2.0,
            "stop": 13.0,
            "points": 56,
            "label": "pH",
        },
    )


def _preset_fe_oh_precipitation() -> Tableau:
    """Fe(III)-OH solid-phase saturation/precipitation with amorphous Fe(OH)3(s)."""
    return Tableau(
        name="fe_oh_precipitation",
        description=(
            "Ferric hydroxide precipitation system (amorphous ferrihydrite, "
            "log Ksp = -37.11, log *Ks0 = 4.89) demonstrating JAVEQUIL "
            "UNDERSATURATED/SATURATED solid-phase switching and amphoteric "
            "re-dissolution at high pH."
        ),
        components=[
            Component("H+", tot_c=0.0, comp_type=CompType.FIXED, c_fixed=1e-7),
            Component("Fe(OH)3(s)", tot_c=1e-4, comp_type=CompType.UNDERSATURATED, c_fixed=1.0),
        ],
        species=[
            Species("Fe3+",       [3,  1],   4.89),
            Species("FeOH2+",     [2,  1],   2.70),
            Species("Fe(OH)2+",   [1,  1],  -0.78),
            Species("Fe(OH)3(aq)",[0,  1],  -7.11),
            Species("Fe(OH)4-",   [-1, 1], -16.71),
            Species("H+",         [1,  0],   0.0),
            Species("OH-",        [-1, 0], -14.0),
        ],
        default_sweep={
            "component": "H+",
            "mode": "pX",
            "start": 1.0,
            "stop": 13.5,
            "points": 51,
            "label": "pH",
        },
    )


def _preset_metal_ligand_kinetics() -> Tableau:
    """Coupled slow metal-ligand complexation + fast hydrolysis/protonation."""
    return Tableau(
        name="metal_ligand_kinetics",
        description=(
            "Coupled kinetic complexation (M2+ + L2- <-> ML, kf = 1e5 M^-1 s^-1, "
            "kb = 1e-2 s^-1, logK_eq = 7.0) with instantaneous metal hydrolysis "
            "(M2+/MOH+/M(OH)2) and ligand protonation (L2-/HL-/H2L) at pH 7."
        ),
        components=[
            Component("M2+", tot_c=1e-6, comp_type=CompType.TOTC),
            Component("L2-", tot_c=2e-6, comp_type=CompType.TOTC),
            Component("ML",  tot_c=0.0,  comp_type=CompType.TOTC),
            Component("H+",  tot_c=0.0,  comp_type=CompType.FIXED, c_fixed=1e-7),
        ],
        species=[
            Species("M2+",      [1, 0, 0,  0],   0.0, 0),
            Species("MOH+",     [1, 0, 0, -1],  -7.5, 0),
            Species("M(OH)2",   [1, 0, 0, -2], -16.0, 0),
            Species("L2-",      [0, 1, 0,  0],   0.0, 0),
            Species("HL-",      [0, 1, 0,  1],   7.5, 0),
            Species("H2L",      [0, 1, 0,  2],  12.0, 0),
            Species("ML",       [0, 0, 1,  0],   0.0, 0),
            Species("H+",       [0, 0, 0,  1],   0.0, 0),
            Species("OH-",      [0, 0, 0, -1], -14.0, 0),
            # Reaction progress variables: M2+ + L2- <-> ML
            Species("rxn1_fwd", [1, 1, 0,  0],   5.0,  1),
            Species("rxn1_rev", [0, 0, 1,  0],  -2.0, -1),
        ],
        default_sweep={
            "component": "H+",
            "mode": "pX",
            "start": 4.0,
            "stop": 10.0,
            "points": 31,
            "label": "pH",
        },
        default_kinetics={
            "t_start": 0.0,
            "t_end": 200.0,
            "n_out": 81,
            "eps": 1e-8,
            "szck": 0.5,
        },
    )


_PRESET_FACTORIES = {
    "hg_cl_cysteine": _preset_hg_cl_cysteine,
    "carbonate_ph": _preset_carbonate_ph,
    "fe_oh_precipitation": _preset_fe_oh_precipitation,
    "metal_ligand_kinetics": _preset_metal_ligand_kinetics,
}


def list_presets() -> List[str]:
    """Return available built-in preset names."""
    return list(_PRESET_FACTORIES.keys())


def get_preset(name: str) -> Tableau:
    """Return a fresh copy of a built-in tableau preset by name."""
    key = name.strip().lower()
    if key not in _PRESET_FACTORIES:
        raise KeyError(
            f"Unknown preset {name!r}. Available presets: {', '.join(list_presets())}"
        )
    return _PRESET_FACTORIES[key]()


PRESETS: Dict[str, Tableau] = {k: fn() for k, fn in _PRESET_FACTORIES.items()}
