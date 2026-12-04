#!/usr/bin/env python3
"""
Extract clean JSON datasets from legacy OMDI C/C++/Java sources in D:\\legacy\\turf\\omdi.

Outputs (in D:\\legacy\\projects\\chem-thermo\\data\\):
  - pure_components.json (618 Reid-Prausnitz-Poling compounds)
  - elements.json        (105 elements + 287 natural isotopes)
  - units.json           (SI base/derived, prefixes, non-SI engineering units & constants)

Legacy source directories are strictly read-only.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

LEGACY_ROOT = Path(r"D:\legacy\turf\omdi")
PURE_DIR = LEGACY_ROOT / "Excel" / "PureComponents"
ELEM_JAVA_DIR = LEGACY_ROOT / "OMDIElem"
UNIT_JAVA_DIR = LEGACY_ROOT / "OMDIUnit"
OUT_DIR = Path(__file__).resolve().parent.parent / "data"

AMU_KG = 1.6605402e-27
GAS_CONSTANT_R = 8.31451  # legacy RPP.cpp kR (J/(mol*K))
DEBYE_TO_CM = 3.335641e-30


def read_legacy_text(path: Path) -> str:
    raw = path.read_bytes()
    text = raw.decode("cp1252", errors="replace")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def strip_c_comments(text: str) -> str:
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"//.*", "", text)
    return text


def extract_c_brace_array(path: Path, var_pattern: str | None = None) -> list[str]:
    text = strip_c_comments(read_legacy_text(path))
    if var_pattern:
        m = re.search(var_pattern + r"\s*=\s*\{(.*?)\};", text, flags=re.S)
    else:
        m = re.search(r"=\s*\{(.*?)\};", text, flags=re.S)
    if not m:
        raise ValueError(f"Could not locate array in {path}")
    body = m.group(1)
    return [tok.strip() for tok in body.split(",") if tok.strip()]


def extract_c_2d_array(path: Path, var_pattern: str) -> list[list[float]]:
    text = strip_c_comments(read_legacy_text(path))
    m = re.search(var_pattern + r"\s*=\s*\{(.*?)\};", text, flags=re.S)
    if not m:
        raise ValueError(f"Could not locate 2D array {var_pattern} in {path}")
    rows = re.findall(r"\{([^}]+)\}", m.group(1))
    result: list[list[float]] = []
    for row in rows:
        vals = [float(x.strip().rstrip("Ff")) for x in row.split(",") if x.strip()]
        result.append(vals)
    return result


def extract_string_array(path: Path, var_pattern: str) -> list[str]:
    text = strip_c_comments(read_legacy_text(path))
    m = re.search(var_pattern + r"\s*=\s*\{(.*?)\};", text, flags=re.S)
    if not m:
        raise ValueError(f"Could not locate string array {var_pattern} in {path}")
    # Extract quoted strings inside array body (handles CPString("...") and plain "...")
    return re.findall(r'"([^"]*)"', m.group(1))


# ---------------------------------------------------------------------------
# 1. Pure Components (618 compounds)
# ---------------------------------------------------------------------------

def extract_pure_components() -> dict[str, Any]:
    names = extract_string_array(PURE_DIR / "name.c", r"mdName\[[^\]]*\]")
    formulas = extract_string_array(PURE_DIR / "shrtform.c", r"mdShortForm\[[^\]]*\]")
    masses_kg = [float(x) for x in extract_c_brace_array(PURE_DIR / "mass.c", r"mdMass\[[^\]]*\]")]
    tfp_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "Tfp.c", r"mdTfp\[[^\]]*\]")]
    tb_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "Tb.c", r"mdTb\[[^\]]*\]")]
    tc_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "Tc.c", r"mdTc\[[^\]]*\]")]
    pc_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "Pc.c", r"mdPc\[[^\]]*\]")]
    vc_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "Vc.c", r"mdVc\[[^\]]*\]")]
    zc_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "zc.c", r"mdZc\[[^\]]*\]")]
    omega_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "omega.c", r"mdOmega\[[^\]]*\]")]
    dipm_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "dipm.c", r"mdDipm\[[^\]]*\]")]
    lden_raw = [float(x) for x in extract_c_brace_array(PURE_DIR / "lden.c", r"lden\[[^\]]*\]")]
    tden_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "tden.c", r"tden\[[^\]]*\]")]
    tmin_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "tmin.c", r"tmin\[[^\]]*\]")]
    tmax_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "tmax.c", r"tmax\[[^\]]*\]")]
    cp_coefs = extract_c_2d_array(PURE_DIR / "cpcoef.c", r"mdCpCoefs\[[^\]]*\]")
    vp_coefs = extract_c_2d_array(PURE_DIR / "vpcoef.cpp", r"mdVpCoefs\[[^\]]*\]")
    vp_eqn_raw = [int(x) for x in extract_c_brace_array(PURE_DIR / "vpcoef.cpp", r"mdEqn\[[^\]]*\]")]

    n = 618
    arrays = {
        "names": names,
        "formulas": formulas,
        "masses_kg": masses_kg,
        "tfp_raw": tfp_raw,
        "tb_raw": tb_raw,
        "tc_raw": tc_raw,
        "pc_raw": pc_raw,
        "vc_raw": vc_raw,
        "zc_raw": zc_raw,
        "omega_raw": omega_raw,
        "dipm_raw": dipm_raw,
        "lden_raw": lden_raw,
        "tden_raw": tden_raw,
        "tmin_raw": tmin_raw,
        "tmax_raw": tmax_raw,
        "cp_coefs": cp_coefs,
        "vp_coefs": vp_coefs,
        "vp_eqn_raw": vp_eqn_raw,
    }
    for k, arr in arrays.items():
        if len(arr) != n:
            raise ValueError(f"Expected {n} entries in {k}, got {len(arr)}")

    vp_eqn_names = {-1: None, 0: "wagner", 1: "fkt", 2: "antoine"}
    compounds: list[dict[str, Any]] = []

    for i in range(n):
        # Special sentinel handling documented in Tb.c, Tc.c, Pc.c, omega.c:
        # Index 46 = helium-3 (Tb=3.19 K, Tc=3.31 K, Pc=1.14 bar)
        # Index 47 = helium-4 (Tb=4.22 K, Tc=5.19 K, Pc=2.27 bar)
        if tb_raw[i] == 0:
            tb = None
        elif tb_raw[i] == -1:
            tb = 3.19 if i == 46 else 4.22
        else:
            tb = round(tb_raw[i] / 10.0, 4)

        if tc_raw[i] == 0:
            tc = 3.31 if i == 46 else (5.19 if i == 47 else None)
        else:
            tc = round(tc_raw[i] / 10.0, 4)

        if pc_raw[i] == 0:
            pc = 1.14e5 if i == 46 else (2.27e5 if i == 47 else None)
        else:
            pc = round(pc_raw[i] * 1e4, 2)  # raw is bar*10, *1e4 -> Pa

        vc = round(vc_raw[i] * 1e-7, 10) if vc_raw[i] != 0 else None  # raw is cm^3/mol*10 -> m^3/mol

        if tc and pc and vc:
            zc_calc = round((pc * vc) / (GAS_CONSTANT_R * tc), 6)
        else:
            zc_calc = None
        zc_tab = round(zc_raw[i] / 10000.0, 6) if zc_raw[i] != 0 else None
        zc = zc_tab if zc_tab is not None else zc_calc

        # omega.c: mdOmega[index] == 0 is sentinel for 3.92 (ammonium chloride, idx 81)
        omega = 3.92 if omega_raw[i] == 0 else round(omega_raw[i] / 10000.0, 6)

        tfp = round(tfp_raw[i] / 10.0, 4) if tfp_raw[i] != 0 else None
        dipm_debye = None if dipm_raw[i] == -1 else round(dipm_raw[i] / 10.0, 4)
        dipm_cm = None if dipm_debye is None else float(f"{dipm_debye * DEBYE_TO_CM:.6e}")
        lden = round(lden_raw[i] * 1000.0, 4) if lden_raw[i] != 0.0 else None
        tden = round(tden_raw[i] / 10.0, 4) if tden_raw[i] != 0 else None
        tmin = round(tmin_raw[i] / 10.0, 4) if tmin_raw[i] != 0 else None
        tmax = round(tmax_raw[i] / 10.0, 4) if tmax_raw[i] != 0 else None

        cp = cp_coefs[i]
        cp_val = None if all(c == 0.0 for c in cp) else cp

        eqn_code = vp_eqn_raw[i]
        eqn_name = vp_eqn_names.get(eqn_code)
        vpc = vp_coefs[i]
        vp_val = None if eqn_code == -1 else vpc

        mass_kg = masses_kg[i]
        mol_wt = round(mass_kg / AMU_KG, 5)

        compounds.append({
            "id": i,
            "name": names[i],
            "formula": formulas[i],
            "mass": mol_wt,
            "mass_kg": mass_kg,
            "Tfp": tfp,
            "Tb": tb,
            "Tc": tc,
            "Pc": pc,
            "Vc": vc,
            "Zc": zc,
            "omega": omega,
            "dipm": dipm_debye,
            "dipm_cm": dipm_cm,
            "lden": lden,
            "tden": tden,
            "tmin": tmin,
            "tmax": tmax,
            "cp_coefs": cp_val,
            "vp_eqn": eqn_name,
            "vp_eqn_code": eqn_code,
            "vp_coefs": vp_val,
            "vp_tmin": tmin,
            "vp_tmax": tmax,
        })

    return {
        "meta": {
            "source": "OMDI PureComponents (Reid, Prausnitz & Poling, 4th ed.)",
            "count": len(compounds),
            "R": GAS_CONSTANT_R,
            "amu_kg": AMU_KG,
            "units": {
                "mass": "g/mol",
                "mass_kg": "kg",
                "Tfp": "K",
                "Tb": "K",
                "Tc": "K",
                "Pc": "Pa",
                "Vc": "m^3/mol",
                "Zc": "dimensionless",
                "omega": "dimensionless",
                "dipm": "D",
                "dipm_cm": "C*m",
                "lden": "kg/m^3",
                "tden": "K",
                "tmin": "K",
                "tmax": "K",
                "vp_tmin": "K",
                "vp_tmax": "K",
                "cp_coefs": "J/(mol*K) [A + B*T + C*T^2 + D*T^3]",
                "vp_coefs": "bar correlation coefficients (converted to Pa)",
            },
        },
        "compounds": compounds,
    }


# ---------------------------------------------------------------------------
# 2. Periodic Table Elements (105 elements + 287 isotopes)
# ---------------------------------------------------------------------------

def parse_java_enum_array(path: Path, array_var: str) -> list[str]:
    text = strip_c_comments(read_legacy_text(path))
    m = re.search(array_var + r"\s*=\s*\{(.*?)\};", text, flags=re.S)
    if not m:
        raise ValueError(f"Could not find {array_var} in {path}")
    return [tok.strip() for tok in m.group(1).split(",") if tok.strip()]


def parse_java_num_array(path: Path, array_var: str, as_float: bool = False) -> list[Any]:
    toks = parse_java_enum_array(path, array_var)
    out = []
    for t in toks:
        t = re.sub(r"^\([a-zA-Z]+\)\s*", "", t)
        t = re.sub(r"([0-9])[Ff](?!\w)", r"\1", t)
        if t.lower().startswith("0x"):
            out.append(int(t, 16))
        elif re.fullmatch(r"[0-9.\s+-]+", t) and ("+" in t[1:] or "-" in t[1:]):
            val = sum(float(part) for part in re.findall(r"[+-]?[0-9.]+", t))
            out.append(val if as_float else int(round(val)))
        elif as_float:
            out.append(float(t))
        else:
            out.append(int(t))
    return out


def decode_simple_ions(byte_val: int) -> list[int]:
    """Decode packed 4-bit nibbles from AtomicIons.java (vMap signed 4-bit)."""
    if byte_val in (0xFF, 0x00):
        return []
    ions: list[int] = []
    for shift in (4, 0):
        nib = (byte_val >> shift) & 0xF
        if nib == 0:
            continue
        # 4-bit two's complement: 1..7 => +1..+7, 8..15 => -8..-1
        val = nib if nib < 8 else nib - 16
        ions.append(val)
    return ions


def extract_elements() -> dict[str, Any]:
    n = 105
    symbols = extract_string_array(ELEM_JAVA_DIR / "AtomicSymbols.java", r"ptSymbol\[\]")
    names = extract_string_array(ELEM_JAVA_DIR / "AtomicName.java", r"ptName\[\]")
    masses = parse_java_num_array(ELEM_JAVA_DIR / "AtomicMass.java", r"ptMass\[\]", as_float=True)
    periods = parse_java_num_array(ELEM_JAVA_DIR / "AtomicUIPR.java", r"ptPTRow\[\]")
    groups = parse_java_num_array(ELEM_JAVA_DIR / "AtomicIUPG.java", r"ptIUPACNumber\[\]")
    families = parse_java_enum_array(ELEM_JAVA_DIR / "AtomicFamily.java", r"ptFamily\[\]")
    metals = parse_java_enum_array(ELEM_JAVA_DIR / "AtomicMetalClass.java", r"ptMetal\[\]")
    states = parse_java_enum_array(ELEM_JAVA_DIR / "AtomicState.java", r"ptState\[\]")
    econfigs = extract_string_array(ELEM_JAVA_DIR / "AtomicElectronConfig.java", r"ptElectronConfiguration\[\]")
    electroneg_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicElectroNegativity.java", r"ptElectronegativity\[\]")
    ionpot_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicIonPotential.java", r"ptFirstIonizationPotential\[\]")
    aradius_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicRadius.java", r"ptAtomicRadius\[[^\]]*\]")
    cradius_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicCovalentRadius.java", r"ptCovalentRadius\[\]")
    avol_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicVolume.java", r"ptAtomicVolume\[\]")
    density_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicDensity.java", r"ptDensity\[\]")
    mp_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicMeltingPoint.java", r"ptMeltingPoint\[\]", as_float=True)
    bp_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicBoilingPOint.java", r"ptBoilingPoint\[\]", as_float=True)
    # In legacy C (ptBP.c), float ptBoilingPoint[105] had 104 explicit initializers, implicitly zero-initializing Z=105 (Db).
    while len(bp_raw) < n:
        bp_raw.append(0.0)
    dhfus_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicDeltaHFusion.java", r"ptHeatOfFusion\[\]")
    dhvap_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicDeltaHVapor.java", r"ptHeatOfVaporization\[\]", as_float=True)
    specheat_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicSpecificHeatCapacity.java", r"ptSpecificHeat\[\]")
    thcond_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicThermalConductivity.java", r"ptThermalConductivity\[\]", as_float=True)
    elcond_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicElectroConductivity.java", r"ptElectricalConductivity\[\]", as_float=True)
    crystals = parse_java_enum_array(ELEM_JAVA_DIR / "AtomicCrystalClass.java", r"ptCrystalStructure\[\]")
    while len(crystals) < n:
        crystals.append("unknown")
    oxide_beh = parse_java_enum_array(ELEM_JAVA_DIR / "AtomicOxideBehavior.java", r"ptOxideBehavior\[\]")
    ox_states_raw = extract_string_array(ELEM_JAVA_DIR / "AtomicOxideState.java", r"ptOxidationState\[\]")
    simple_ions_raw = parse_java_num_array(ELEM_JAVA_DIR / "AtomicIons.java", r"ptSimpleIons\[\]")

    # Parse isotopes from AtomicIsotope.java
    iso_text = strip_c_comments(read_legacy_text(ELEM_JAVA_DIR / "AtomicIsotope.java"))
    iso_matches = re.findall(
        r"new\s+Isotope\s*\(\s*\(short\)\s*(\d+)\s*,\s*\(short\)\s*(\d+)\s*,\s*([0-9.]+)[Ff]?\s*\)",
        iso_text,
    )
    isotopes_by_z: dict[int, list[dict[str, Any]]] = {}
    for sym_idx_s, mass_num_s, abu_s in iso_matches:
        z = int(sym_idx_s) + 1
        isotopes_by_z.setdefault(z, []).append({
            "mass_number": int(mass_num_s),
            "abundance_pct": float(abu_s),
        })

    for name_k, arr in [
        ("symbols", symbols), ("names", names), ("masses", masses),
        ("periods", periods), ("groups", groups), ("families", families),
        ("metals", metals), ("states", states), ("econfigs", econfigs),
        ("electroneg", electroneg_raw), ("ionpot", ionpot_raw),
        ("aradius", aradius_raw), ("cradius", cradius_raw), ("avol", avol_raw),
        ("density", density_raw), ("mp", mp_raw), ("bp", bp_raw),
        ("dhfus", dhfus_raw), ("dhvap", dhvap_raw), ("specheat", specheat_raw),
        ("thcond", thcond_raw), ("elcond", elcond_raw), ("crystals", crystals),
        ("oxide_beh", oxide_beh), ("ox_states", ox_states_raw),
        ("simple_ions", simple_ions_raw),
    ]:
        if len(arr) != n:
            raise ValueError(f"Expected {n} entries in element table {name_k}, got {len(arr)}")

    elements: list[dict[str, Any]] = []
    for i in range(n):
        z = i + 1
        st = states[i]
        # Density: gases stored as g/m^3 (raw * 1e-3 -> kg/m^3); solids/liquids stored directly in kg/m^3
        if density_raw[i] == 0:
            dens = None
        elif st == "gas":
            dens = round(density_raw[i] * 1e-3, 5)
        else:
            dens = float(density_raw[i])

        ox_list = [int(x.strip()) for x in ox_states_raw[i].split(",") if x.strip()] if ox_states_raw[i] else []

        elements.append({
            "z": z,
            "symbol": symbols[i],
            "name": names[i],
            "mass": round(masses[i], 6),
            "period": periods[i],
            "group": groups[i],
            "family": families[i],
            "metal_class": metals[i],
            "state": st,
            "electron_config": econfigs[i],
            "electronegativity": round(electroneg_raw[i] / 10.0, 2) if electroneg_raw[i] != 0 else None,
            "ionization_ev": round(ionpot_raw[i] / 1000.0, 4) if ionpot_raw[i] != 0 else None,
            "atomic_radius_pm": aradius_raw[i] if aradius_raw[i] != 0 else None,
            "covalent_radius_pm": cradius_raw[i] if cradius_raw[i] != 0 else None,
            "atomic_volume_cm3_mol": round(avol_raw[i] / 100.0, 3) if avol_raw[i] != 0 else None,
            "density_kg_m3": dens,
            "melting_point_k": round(mp_raw[i], 4) if mp_raw[i] != 0.0 else None,
            "boiling_point_k": round(bp_raw[i], 4) if bp_raw[i] != 0.0 else None,
            "heat_of_fusion_kj_mol": round(dhfus_raw[i] / 100.0, 3) if dhfus_raw[i] != 0 else None,
            "heat_of_vaporization_kj_mol": round(dhvap_raw[i], 4) if dhvap_raw[i] != 0.0 else None,
            "specific_heat_j_kg_k": specheat_raw[i] if specheat_raw[i] != 0 else None,
            "thermal_conductivity_w_m_k": round(thcond_raw[i] * 100.0, 5) if thcond_raw[i] != 0.0 else None,
            "electrical_conductivity_s_m": float(f"{elcond_raw[i] * 1e8:.6g}") if elcond_raw[i] != 0.0 else None,
            "crystal_structure": crystals[i],
            "oxide_behavior": oxide_beh[i],
            "oxidation_states": ox_list,
            "simple_ions": decode_simple_ions(simple_ions_raw[i]),
            "isotopes": isotopes_by_z.get(z, []),
        })

    return {
        "meta": {
            "source": "OMDI OMDIElem Periodic Table & Isotope Database",
            "count": len(elements),
            "isotope_count": len(iso_matches),
            "amu_kg": AMU_KG,
            "units": {
                "mass": "u (g/mol)",
                "ionization_ev": "eV",
                "atomic_radius_pm": "pm",
                "covalent_radius_pm": "pm",
                "atomic_volume_cm3_mol": "cm^3/mol",
                "density_kg_m3": "kg/m^3",
                "melting_point_k": "K",
                "boiling_point_k": "K",
                "heat_of_fusion_kj_mol": "kJ/mol",
                "heat_of_vaporization_kj_mol": "kJ/mol",
                "specific_heat_j_kg_k": "J/(kg*K)",
                "thermal_conductivity_w_m_k": "W/(m*K)",
                "electrical_conductivity_s_m": "S/m",
            },
        },
        "elements": elements,
    }


# ---------------------------------------------------------------------------
# 3. Dimensional-Analysis Units (OMDIUnit)
# ---------------------------------------------------------------------------

# Dimension order: [L, M, T, I, Theta, N, J, angle]
UNIT_ID_SPEC = [
    ("L", 6, 0),
    ("M", 4, 6),
    ("T", 6, 10),
    ("I", 4, 16),
    ("Theta", 3, 20),
    ("N", 3, 23),
    ("J", 2, 26),
]

NAMED_DIMS: dict[str, list[int]] = {
    "DIMENSIONLESS": [0, 0, 0, 0, 0, 0, 0, 0],
    "LENGTH": [1, 0, 0, 0, 0, 0, 0, 0],
    "MASS": [0, 1, 0, 0, 0, 0, 0, 0],
    "TIME": [0, 0, 1, 0, 0, 0, 0, 0],
    "CURRENT": [0, 0, 0, 1, 0, 0, 0, 0],
    "TEMPERATURE": [0, 0, 0, 0, 1, 0, 0, 0],
    "SUBSTANCE": [0, 0, 0, 0, 0, 1, 0, 0],
    "INTENSITY": [0, 0, 0, 0, 0, 0, 1, 0],
    "PLANE_ANGLE": [0, 0, 0, 0, 0, 0, 0, 1],
    "AREA": [2, 0, 0, 0, 0, 0, 0, 0],
    "VOLUME": [3, 0, 0, 0, 0, 0, 0, 0],
    "VELOCITY": [1, 0, -1, 0, 0, 0, 0, 0],
    "ACCELERATION": [1, 0, -2, 0, 0, 0, 0, 0],
    "WAVE_NUMBER": [-1, 0, 0, 0, 0, 0, 0, 0],
    "DENSITY": [-3, 1, 0, 0, 0, 0, 0, 0],
    "SPECIFIC_VOLUME": [3, -1, 0, 0, 0, 0, 0, 0],  # fixed from legacy MASS_SET(1) typo
    "CURRENT_DENSITY": [-2, 0, 0, 1, 0, 0, 0, 0],
    "MAGNETIC_FIELD_STRENGTH": [-1, 0, 0, 1, 0, 0, 0, 0],
    "CONCENTRATION": [-3, 0, 0, 0, 0, 1, 0, 0],
    "LUMINANCE": [-2, 0, 0, 0, 0, 0, 1, 0],
    "FREQUENCY": [0, 0, -1, 0, 0, 0, 0, 0],
    "FORCE": [1, 1, -2, 0, 0, 0, 0, 0],
    "PRESSURE": [-1, 1, -2, 0, 0, 0, 0, 0],
    "ENERGY": [2, 1, -2, 0, 0, 0, 0, 0],
    "POWER": [2, 1, -3, 0, 0, 0, 0, 0],
    "CHARGE": [0, 0, 1, 1, 0, 0, 0, 0],
    "POTENTIAL": [2, 1, -3, -1, 0, 0, 0, 0],
    "CAPACITANCE": [-2, -1, 4, 2, 0, 0, 0, 0],
    "RESISTANCE": [2, 1, -3, -2, 0, 0, 0, 0],
    "CONDUCTANCE": [-2, -1, 3, 2, 0, 0, 0, 0],
    "MAGNETIC_FLUX": [2, 1, -2, -1, 0, 0, 0, 0],
    "MAGNETIC_FLUX_DENSITY": [0, 1, -2, -1, 0, 0, 0, 0],
    "INDUCTANCE": [2, 1, -2, -2, 0, 0, 0, 0],
    "DYNAMIC_VISCOSITY": [-1, 1, -1, 0, 0, 0, 0, 0],
    "SURFACE_TENSION": [0, 1, -2, 0, 0, 0, 0, 0],
    "IRRADIANCE": [0, 1, -3, 0, 0, 0, 0, 0],
    "HEAT_CAPACITY": [2, 1, -2, 0, -1, 0, 0, 0],
    "SPECIFIC_HEAT_CAPACITY": [2, 0, -2, 0, -1, 0, 0, 0],
    "SPECIFIC_ENERGY": [2, 0, -2, 0, 0, 0, 0, 0],
    "THERMAL_CONDUCTIVITY": [1, 1, -3, 0, -1, 0, 0, 0],
    "FIELD_STRENGTH": [1, 1, -3, -1, 0, 0, 0, 0],
    "CHARGE_DENSITY": [-3, 0, 1, 1, 0, 0, 0, 0],
    "FLUX_DENSITY": [-2, 0, 1, 1, 0, 0, 0, 0],
    "PERMITIVITY": [-3, -1, 4, 2, 0, 0, 0, 0],
    "PERMEABILITY": [1, 1, -2, -2, 0, 0, 0, 0],
    "MOLAR_ENERGY": [2, 1, -2, 0, 0, -1, 0, 0],
    "MOLAR_HEAT_CAPACITY": [2, 1, -2, 0, -1, -1, 0, 0],
    "ACTION": [2, 1, -1, 0, 0, 0, 0, 0],
}


def pack_unit_id(dims: list[int]) -> int:
    uid = 0
    for idx, (_name, bits, pos) in enumerate(UNIT_ID_SPEC):
        mask = (1 << bits) - 1
        uid |= (dims[idx] & mask) << pos
    return uid


def parse_dim_expr(expr: str) -> list[int]:
    expr = expr.strip()
    if expr == "0":
        return [0] * 8
    if expr.startswith("UnitId.") and "(" not in expr:
        key = expr.split(".", 1)[1].strip()
        return list(NAMED_DIMS[key])
    dims = [0] * 8
    dim_map = {
        "LENGTH_SET": 0,
        "MASS_SET": 1,
        "TIME_SET": 2,
        "CURRENT_SET": 3,
        "TEMPERATURE_SET": 4,
        "SUBSTANCE_SET": 5,
        "INTENSITY_SET": 6,
    }
    for fn, val in re.findall(r"(?:UnitId\.)?([A-Z]+_SET)\s*\(\s*(-?\d+)\s*\)", expr):
        dims[dim_map[fn]] += int(val)
    return dims


def resolve_java_symbol(raw: str) -> str:
    s = raw.strip()
    s = s.replace("UnitManager._OHM", '"Ω"')
    s = s.replace("UnitManager._MICRO", '"µ"')
    s = s.replace("UnitManager._DEGREE", '"°"')
    s = s.replace("UnitManager._ANGSTROM", '"Å"')
    s = s.replace("UnitManager._PI", '"π"')
    parts = re.findall(r'"([^"]*)"', s)
    joined = "".join(parts)
    return joined.replace("\\\\", "\\")


def extract_units() -> dict[str, Any]:
    # 1. Prefixes from SIPrefix.java
    pref_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIPrefix.java"))
    prefixes: list[dict[str, Any]] = []
    for exp_s, name, sym_expr in re.findall(
        r'new\s+SIPrefix\s*\(\s*(-?\d+)\s*,\s*"([^"]+)"\s*,\s*([^)]+)\)', pref_txt
    ):
        sym = resolve_java_symbol(sym_expr)
        aliases = ["u"] if sym == "µ" else []
        prefixes.append({
            "symbol": sym,
            "aliases": aliases,
            "name": name,
            "exponent": int(exp_s),
            "factor": 10.0 ** int(exp_s),
        })
    prefixes.sort(key=lambda p: p["exponent"], reverse=True)

    units: list[dict[str, Any]] = []
    quantities: list[dict[str, Any]] = []
    seen_symbols: set[str] = set()

    def add_unit(
        symbol: str,
        name: str,
        dims: list[int],
        to_si_factor: float,
        category: str,
        is_si: bool,
        prefixable: bool = True,
        to_si_offset: float = 0.0,
        quantity: str | None = None,
        comp_si: str | None = None,
        aliases: list[str] | None = None,
    ) -> None:
        if symbol in seen_symbols:
            return
        seen_symbols.add(symbol)
        units.append({
            "symbol": symbol,
            "aliases": aliases or [],
            "name": name,
            "category": category,
            "is_si": is_si,
            "prefixable": prefixable,
            "to_si_factor": to_si_factor,
            "to_si_offset": to_si_offset,
            "dims": dims,
            "unit_id": pack_unit_id(dims),
            "quantity": quantity,
            "comp_si": comp_si,
        })

    # 2. SIBaseUnit.java
    base_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIBaseUnit.java"))
    for dim_expr, what, name, sym in re.findall(
        r'new\s+SIBaseUnit\s*\(\s*([^,]+),\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)"\s*\)', base_txt
    ):
        dims = parse_dim_expr(dim_expr)
        # Note: gram is base symbol in OMDIUnit so prefixes work cleanly (kg = 10^3 * 1e-3 = 1 kg)
        factor = 1e-3 if sym == "g" else 1.0
        extra_aliases = ["sec"] if sym == "s" else []
        add_unit(sym, name, dims, factor, "si_base", True, True, 0.0, what, None, extra_aliases)
        quantities.append({"what": what, "name": name, "symbol": "kg" if sym == "g" else sym, "dims": dims, "unit_id": pack_unit_id(dims)})

    # 3. SIDerivedUnit.java (dimensionless-symbol-less named quantities)
    der_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIDerivedUnit.java"))
    for dim_expr, what, name in re.findall(
        r'new\s+SIDerivedUnit\s*\(\s*([^,]+),\s*"([^"]+)",\s*"([^"]+)"\s*\)', der_txt
    ):
        dims = parse_dim_expr(dim_expr)
        quantities.append({"what": what, "name": name, "symbol": None, "dims": dims, "unit_id": pack_unit_id(dims)})

    # 4. SIDerivedAUnit.java
    dera_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIDerivedAUnit.java"))
    for m in re.finditer(
        r'new\s+SIDerivedAUnit\s*\(\s*([^,]+),\s*"([^"]+)",\s*"([^"]+)",\s*([^,)]+)(?:,\s*"([^"]*)")?\s*\)',
        dera_txt,
    ):
        dims = parse_dim_expr(m.group(1))
        what, name = m.group(2), m.group(3)
        sym = resolve_java_symbol(m.group(4))
        comp = m.group(5) or None
        aliases = ["ohm", "Ohm"] if sym == "Ω" else []
        add_unit(sym, name, dims, 1.0, "si_derived", True, True, 0.0, what, comp, aliases)
        quantities.append({"what": what, "name": name, "symbol": sym, "dims": dims, "unit_id": pack_unit_id(dims), "comp_si": comp})

    # 5. SIDerivedBUnit.java
    derb_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIDerivedBUnit.java"))
    for dim_expr, what, comp in re.findall(
        r'new\s+SIDerivedBUnit\s*\(\s*([^,]+),\s*"([^"]+)",\s*"([^"]+)"\s*\)', derb_txt
    ):
        dims = parse_dim_expr(dim_expr)
        comp_clean = comp.replace("kg*-1", "kg^-1")
        quantities.append({"what": what, "name": what.replace("_", " "), "symbol": None, "dims": dims, "unit_id": pack_unit_id(dims), "comp_si": comp_clean})

    # 6. SIOtherUnit.java
    sioth_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "SIOtherUnit.java"))
    for name, sym, dim_expr, conv in re.findall(
        r'new\s+SIOtherUnit\s*\(\s*"([^"]+)",\s*"([^"]+)",\s*([^,]+),\s*([0-9.eE+-]+)\s*\)', sioth_txt
    ):
        dims = parse_dim_expr(dim_expr)
        aliases = ["l"] if sym == "L" else (["hr"] if sym == "h" else (["day"] if sym == "d" else (["amu", "Da"] if sym == "u" else [])))
        add_unit(sym, name, dims, float(conv), "si_accepted", True, sym in ("L", "t", "eV"), 0.0, None, None, aliases)

    # 7. OtherUnit.java
    oth_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "OtherUnit.java"))
    # Known legacy dimensional errata fixes documented in SPEC.md:
    errata_dim_overrides = {
        "mho": NAMED_DIMS["CONDUCTANCE"],      # legacy had UnitId.TIME
        "/h": NAMED_DIMS["ACTION"],            # legacy had UnitId.POWER (J*s is energy*time)
    }
    errata_factor_overrides = {
        "°F": 5.0 / 9.0,
        "°R": 5.0 / 9.0,
    }
    for name, sym_expr, dim_expr, conv in re.findall(
        r'new\s+OtherUnit\s*\(\s*"([^"]+)",\s*([^,]+),\s*([^,]+),\s*([0-9.eE+-]+)\s*\)', oth_txt
    ):
        sym = resolve_java_symbol(sym_expr)
        dims = errata_dim_overrides.get(sym, parse_dim_expr(dim_expr))
        factor = errata_factor_overrides.get(sym, float(conv))
        offset = 0.0
        aliases: list[str] = []
        prefixable = False
        if sym == "°C":
            offset = 273.15
            aliases = ["degC"]
            name = "degree Celsius"
        elif sym == "°F":
            offset = 459.67 * (5.0 / 9.0)
            aliases = ["degF"]
        elif sym == "°R":
            offset = 0.0
            aliases = ["R", "degR"]
        elif sym == "Å":
            aliases = ["Angstrom", "angstrom"]
        elif sym == "µ":
            aliases = ["micron", "um"]
        elif sym == "bar":
            prefixable = True
        elif sym == "cal":
            prefixable = True
        elif sym == "Torr":
            aliases = ["torr"]
            prefixable = True
        elif sym == "Btu":
            aliases = ["BTU"]
        elif sym == "P":
            prefixable = True  # cP (centipoise)
        elif sym == "lbm":
            aliases = ["lb"]
        elif sym == "atm":
            prefixable = False
        elif sym == "year":
            aliases = ["yr"]
        elif sym == "fl_oz":
            name = "fluid ounce (imperial)"
        elif sym == "gal\\US":
            aliases = ["gal_US", "USgal"]
        elif sym == "long":
            aliases = ["cwt_long"]
        elif sym == "short":
            aliases = ["cwt_short"]
        cat = "constant" if sym.startswith("/") else "non_si"
        add_unit(sym, name, dims, factor, cat, False, prefixable, offset, None, None, aliases)

    # 8. OtherWUnit.java
    othw_txt = strip_c_comments(read_legacy_text(UNIT_JAVA_DIR / "OtherWUnit.java"))
    w_errata_dims = {
        "/F": [0, 0, 1, 1, 0, -1, 0, 0],  # C/mol = s*A*mol^-1 (legacy had TEMPERATURE_SET(1))
    }
    for name, sym_expr, conv, dim_expr in re.findall(
        r'new\s+OtherWUnit\s*\(\s*"([^"]+)",\s*([^,]+),\s*([0-9.eE+-]+),\s*([^)]+)\)', othw_txt
    ):
        sym = resolve_java_symbol(sym_expr)
        dims = w_errata_dims.get(sym, parse_dim_expr(dim_expr))
        prefixable = sym == "St"  # cSt (centistokes)
        cat = "constant" if sym.startswith("/") or sym == "π" else "non_si_special"
        aliases = ["pi"] if sym == "π" else []
        add_unit(sym, name, dims, float(conv), cat, False, prefixable, 0.0, None, None, aliases)

    # 9. Essential engineering & angle units (planes, lbm/lbmol, kWh, etc. — comment-stubbed in legacy UnitId.java)
    add_unit("rad", "radian", [0, 0, 0, 0, 0, 0, 0, 1], 1.0, "si_angle", True, True, 0.0, "plane_angle", None, [])
    add_unit("deg", "degree (angle)", [0, 0, 0, 0, 0, 0, 0, 1], math.pi / 180.0, "non_si_angle", False, False, 0.0, "plane_angle", None, ["°"])
    add_unit("rev", "revolution", [0, 0, 0, 0, 0, 0, 0, 1], 2.0 * math.pi, "non_si_angle", False, False, 0.0, "plane_angle", None, [])
    add_unit("sr", "steradian", [0, 0, 0, 0, 0, 0, 0, 0], 1.0, "si_derived", True, False, 0.0, "solid_angle", None, [])
    add_unit("lbm", "pound mass", [0, 1, 0, 0, 0, 0, 0, 0], 0.45359237, "non_si", False, False, 0.0, "mass", None, ["lb"])
    add_unit("lbmol", "pound-mole", [0, 0, 0, 0, 0, 1, 0, 0], 453.59237, "non_si", False, False, 0.0, "amount_of_substance", None, [])
    add_unit("rpm", "revolutions per minute", [0, 0, -1, 0, 0, 0, 0, 1], 2.0 * math.pi / 60.0, "non_si_angle", False, False, 0.0, "angular_velocity", None, [])
    add_unit("Wh", "watt-hour", [2, 1, -2, 0, 0, 0, 0, 0], 3600.0, "non_si", False, True, 0.0, "energy", None, [])
    add_unit("pct", "percent", [0, 0, 0, 0, 0, 0, 0, 0], 1e-2, "dimensionless", False, False, 0.0, "dimensionless", None, ["%"])
    add_unit("ppm", "parts per million", [0, 0, 0, 0, 0, 0, 0, 0], 1e-6, "dimensionless", False, False, 0.0, "dimensionless", None, [])

    return {
        "meta": {
            "source": "OMDI OMDIUnit (UnitId, SIBaseUnit, SIDerivedA/BUnit, OtherUnit, OtherWUnit, SIPrefix)",
            "unit_count": len(units),
            "prefix_count": len(prefixes),
            "quantity_count": len(quantities),
            "dimensions": ["L", "M", "T", "I", "Theta", "N", "J", "angle"],
            "base_si_symbols": ["m", "kg", "s", "A", "K", "mol", "cd", "rad"],
            "unit_id_bitfield": [
                {"dim": d, "bits": b, "pos": p} for d, b, p in UNIT_ID_SPEC
            ],
        },
        "prefixes": prefixes,
        "quantities": quantities,
        "units": units,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    pure_data = extract_pure_components()
    elem_data = extract_elements()
    unit_data = extract_units()

    (OUT_DIR / "pure_components.json").write_text(
        json.dumps(pure_data, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (OUT_DIR / "elements.json").write_text(
        json.dumps(elem_data, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    (OUT_DIR / "units.json").write_text(
        json.dumps(unit_data, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # Sanity checks
    assert pure_data["meta"]["count"] == 618, f"Expected 618 compounds, got {pure_data['meta']['count']}"
    assert elem_data["meta"]["count"] == 105, f"Expected 105 elements, got {elem_data['meta']['count']}"
    assert elem_data["meta"]["isotope_count"] == 287, f"Expected 287 isotopes, got {elem_data['meta']['isotope_count']}"

    water = next(c for c in pure_data["compounds"] if c["name"] == "water")
    methane = next(c for c in pure_data["compounds"] if c["name"] == "methane")
    carbon = next(e for e in elem_data["elements"] if e["symbol"] == "C")
    print(f"[OK] Extracted {pure_data['meta']['count']} pure components -> {OUT_DIR / 'pure_components.json'}")
    print(f"     Sample water: Tc={water['Tc']} K, Pc={water['Pc']} Pa, Tb={water['Tb']} K, vp_eqn={water['vp_eqn']}")
    print(f"     Sample methane: Tc={methane['Tc']} K, Pc={methane['Pc']} Pa, Vc={methane['Vc']} m^3/mol, omega={methane['omega']}")
    print(f"[OK] Extracted {elem_data['meta']['count']} elements & {elem_data['meta']['isotope_count']} isotopes -> {OUT_DIR / 'elements.json'}")
    print(f"     Sample C: Z={carbon['z']}, mass={carbon['mass']}, isotopes={carbon['isotopes']}")
    print(f"[OK] Extracted {unit_data['meta']['unit_count']} units, {unit_data['meta']['prefix_count']} prefixes, {unit_data['meta']['quantity_count']} quantities -> {OUT_DIR / 'units.json'}")


if __name__ == "__main__":
    main()
