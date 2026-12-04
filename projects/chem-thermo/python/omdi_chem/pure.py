"""
Pure component thermodynamic property bank (618 Reid-Prausnitz-Poling compounds),
vapor pressure correlations (Wagner, Frost-Kalkwarf-Thodos, Antoine), ideal-gas Cp,
Pitzer enthalpy of vaporization, and Trebble-Bishnoi-Salim (TBS) cubic EOS solver.

Modernized from OMDI PureComponents (vpcoef.cpp, cpcoef.c, deltaHv.cpp, omega.c, zfac.cpp).
"""

from __future__ import annotations

import cmath
import math
from functools import lru_cache
from typing import Any

from .data_loader import load_pure_components

GAS_CONSTANT_R = 8.31451  # J/(mol*K), matching legacy RPP.cpp kR
PA_TO_ATM = 9.869233e-6


@lru_cache(maxsize=1)
def _compound_index() -> tuple[
    list[dict[str, Any]],
    dict[int, dict[str, Any]],
    dict[str, dict[str, Any]],
]:
    data = load_pure_components()
    comps = data["compounds"]
    by_id = {c["id"]: c for c in comps}
    by_name = {c["name"].lower(): c for c in comps}
    return comps, by_id, by_name


def get_compound(query: int | str | dict[str, Any]) -> dict[str, Any]:
    """Resolve a compound by dict, integer ID (0..617), exact name, formula, or best substring match."""
    if isinstance(query, dict):
        return query
    comps, by_id, by_name = _compound_index()
    if isinstance(query, int):
        if query in by_id:
            return by_id[query]
        raise KeyError(f"Compound ID out of range (0..617): {query}")

    q = str(query).strip()
    if not q:
        raise KeyError("Empty compound query")
    if q.isdigit():
        idx = int(q)
        if idx in by_id:
            return by_id[idx]
        raise KeyError(f"Compound ID out of range (0..617): {idx}")

    q_low = q.lower()
    if q_low in by_name:
        return by_name[q_low]

    # Exact formula match (case-sensitive then case-insensitive)
    for c in comps:
        if c["formula"] == q:
            return c
    for c in comps:
        if c["formula"].lower() == q_low:
            return c

    # Prefix / substring match on name
    matches = search_compounds(q, limit=5)
    if matches:
        return matches[0]
    raise KeyError(f"Compound not found: {query!r}")


def search_compounds(query: str = "", *, limit: int = 25, vp_eqn: str | None = None) -> list[dict[str, Any]]:
    """Search the 618 compounds by name or formula, optionally filtered by VP equation type."""
    comps, _, _ = _compound_index()
    q = query.strip().lower()
    scored: list[tuple[int, int, dict[str, Any]]] = []
    for c in comps:
        if vp_eqn is not None and c["vp_eqn"] != vp_eqn:
            continue
        if not q:
            scored.append((0, c["id"], c))
            continue
        name_l = c["name"].lower()
        form_l = c["formula"].lower()
        if name_l == q or form_l == q:
            scored.append((0, c["id"], c))
        elif name_l.startswith(q) or form_l.startswith(q):
            scored.append((1, c["id"], c))
        elif q in name_l or q in form_l:
            scored.append((2, c["id"], c))
    scored.sort(key=lambda t: (t[0], t[1]))
    return [c for _, _, c in scored[:limit]]


def _wagner_vp_pa(T: float, Tc: float, Pc_pa: float, coefs: list[float]) -> float:
    if T <= 0 or T > Tc:
        raise ValueError(f"Temperature {T} K must satisfy 0 < T <= Tc ({Tc} K) for Wagner equation")
    a, b, c, d = coefs
    Tr = T / Tc
    tau = 1.0 - Tr
    exponent = (a * tau + b * (tau ** 1.5) + c * (tau ** 3) + d * (tau ** 6)) / Tr
    return Pc_pa * math.exp(exponent)


def _antoine_vp_pa(T: float, coefs: list[float]) -> float:
    a, b, c = coefs[0], coefs[1], coefs[2]
    denom = T + c
    if denom <= 0:
        raise ValueError(f"Invalid temperature {T} K for Antoine denominator (T + C = {denom})")
    return math.exp(a - b / denom) * 1e5


def _fkt_vp_pa(T: float, coefs: list[float], max_iter: int = 200, tol: float = 1e-8) -> float:
    if T <= 0:
        raise ValueError(f"Temperature must be positive (got {T} K)")
    a, b, c, d = coefs
    p0 = 1.0
    base = a - (b / T) + (c * math.log(T))
    t2 = T * T
    for _ in range(max_iter):
        arg = base + (d * p0) / t2
        if arg > 700:
            raise ValueError(f"Frost-Kalkwarf-Thodos iteration diverged at T={T} K")
        p1 = math.exp(arg)
        if abs((p1 - p0) / (p1 + p0)) < tol:
            return 0.5 * (p1 + p0) * 1e5
        # Mild damping if step jumps wildly, else direct Picard matching vpcoef.cpp
        p0 = p1 if abs(p1 - p0) < 10.0 * max(p0, 1.0) else 0.5 * (p0 + p1)
    raise ValueError(f"Frost-Kalkwarf-Thodos equation did not converge at T={T} K")


def vapor_pressure(
    compound: int | str | dict[str, Any],
    T: float,
    *,
    check_range: bool = False,
) -> dict[str, Any]:
    """
    Compute pure-component vapor pressure at temperature T [K].
    Dispatches to Wagner (eqn 0), Frost-Kalkwarf-Thodos (eqn 1), or Antoine (eqn 2).
    """
    comp = get_compound(compound)
    eqn = comp["vp_eqn"]
    coefs = comp["vp_coefs"]
    if eqn is None or coefs is None:
        raise ValueError(f"No vapor pressure correlation available for {comp['name']!r}")

    tmin, tmax = comp["vp_tmin"], comp["vp_tmax"]
    in_range = True
    if tmin is not None and T < tmin:
        in_range = False
    if tmax is not None and T > tmax:
        in_range = False
    if check_range and not in_range:
        raise ValueError(f"T={T} K is outside correlation range [{tmin}, {tmax}] K for {comp['name']}")

    if eqn == "wagner":
        p_pa = _wagner_vp_pa(T, comp["Tc"], comp["Pc"], coefs)
    elif eqn == "fkt":
        p_pa = _fkt_vp_pa(T, coefs)
    elif eqn == "antoine":
        p_pa = _antoine_vp_pa(T, coefs)
    else:
        raise ValueError(f"Unsupported vapor pressure equation: {eqn!r}")

    return {
        "compound": comp["name"],
        "formula": comp["formula"],
        "T_k": T,
        "equation": eqn,
        "P_pa": p_pa,
        "P_kpa": p_pa / 1e3,
        "P_bar": p_pa / 1e5,
        "P_atm": p_pa / 101325.0,
        "tmin_k": tmin,
        "tmax_k": tmax,
        "in_range": in_range,
    }


def heat_capacity(compound: int | str | dict[str, Any], T: float) -> dict[str, Any]:
    """Compute ideal-gas molar heat capacity Cp(T) = A + B*T + C*T^2 + D*T^3 [J/(mol*K)]."""
    comp = get_compound(compound)
    coefs = comp["cp_coefs"]
    if coefs is None:
        raise ValueError(f"No heat capacity coefficients available for {comp['name']!r}")
    a, b, c, d = coefs
    cp = a + b * T + c * (T ** 2) + d * (T ** 3)
    return {
        "compound": comp["name"],
        "formula": comp["formula"],
        "T_k": T,
        "Cp_j_mol_k": cp,
        "unit": "J/(mol*K)",
        "coefs": coefs,
    }


def enthalpy_vaporization(compound: int | str | dict[str, Any], T: float) -> dict[str, Any]:
    """
    Compute enthalpy of vaporization using the Pitzer et al. acentric-factor correlation (deltaHv.cpp):
      deltaHv / (R * Tc) = 7.08 * (1 - Tr)^0.354 + 10.95 * omega * (1 - Tr)^0.456
    """
    comp = get_compound(compound)
    Tc = comp["Tc"]
    omega = comp["omega"]
    if Tc is None or omega is None:
        raise ValueError(f"Missing Tc or omega for {comp['name']!r}")
    Tr = T / Tc
    if Tr >= 1.0:
        raise ValueError(f"T={T} K >= Tc={Tc} K (supercritical; no enthalpy of vaporization)")
    if Tr <= 0.0:
        raise ValueError(f"Temperature must be positive (got {T} K)")

    r = 1.0 - Tr
    hv_over_rtc = 7.08 * (r ** 0.354) + 10.95 * omega * (r ** 0.456)
    dhv_j = hv_over_rtc * GAS_CONSTANT_R * Tc
    return {
        "compound": comp["name"],
        "formula": comp["formula"],
        "T_k": T,
        "Tr": Tr,
        "deltaHv_j_mol": dhv_j,
        "deltaHv_kj_mol": dhv_j / 1e3,
        "unit": "J/mol",
        "in_recommended_range": 0.6 <= Tr <= 1.0,
    }


def lk_acentric_factor(compound: int | str | dict[str, Any]) -> float:
    """Estimate acentric factor via the Lee-Kesler correlation (omega.c)."""
    comp = get_compound(compound)
    Tb, Tc, Pc = comp["Tb"], comp["Tc"], comp["Pc"]
    if not (Tb and Tc and Pc):
        raise ValueError(f"Missing Tb, Tc, or Pc for {comp['name']!r}")
    theta = Tb / Tc
    alpha = (
        -math.log(PA_TO_ATM * Pc)
        - 5.92714
        + (6.09648 / theta)
        + (1.28862 * math.log(theta))
        - (0.169347 * (theta ** 6))
    )
    beta = (
        15.2518
        - (15.6875 / theta)
        - (13.4721 * math.log(theta))
        + (0.43577 * (theta ** 6))
    )
    return alpha / beta


def _real_cbrt(x: float) -> float:
    return math.copysign(abs(x) ** (1.0 / 3.0), x)


def _complex_cbrt(z: complex) -> complex:
    """Principal cube root matching C++ complex pow(z, 1/3) with real-axis continuity."""
    if abs(z.imag) < 1e-15:
        return complex(_real_cbrt(z.real), 0.0)
    r, phi = cmath.polar(z)
    return cmath.rect(r ** (1.0 / 3.0), phi / 3.0)


def tbs_z_factors_raw(
    Tc: float,
    Pc_pa: float,
    Vc_m3_mol: float,
    M_g_mol: float,
    omega: float,
    T: float,
    P_pa: float,
) -> dict[str, Any]:
    """
    Solve the Trebble-Bishnoi-Salim (TBS) 4-parameter cubic equation of state (zfac.cpp).

    Inputs (SI):
      Tc        : Critical temperature [K]
      Pc_pa     : Critical pressure [Pa]
      Vc_m3_mol : Critical molar volume [m^3/mol]
      M_g_mol   : Molar mass [g/mol] (equivalently kg/kmol)
      omega     : Acentric factor [-]
      T         : Temperature [K]
      P_pa      : Pressure [Pa]

    Cubic form in compressibility factor Z = P*V/(R*T):
      Z^3 + beta*Z^2 + gamma*Z + delta = 0
    """
    if T <= 0 or P_pa <= 0:
        raise ValueError("Temperature and pressure must be positive")
    if Tc <= 0 or Pc_pa <= 0 or Vc_m3_mol <= 0:
        raise ValueError("Critical properties Tc, Pc, Vc must be positive")

    R = GAS_CONSTANT_R
    Zc = (Vc_m3_mol * Pc_pa) / (Tc * R)
    zeta = 1.063 * Zc
    q = (R * Tc) / Pc_pa
    d = Vc_m3_mol / 3.0
    c = q * (1.0 - 3.0 * zeta)

    # Auxiliary quantities for parameter b (exact formulas from zfac.cpp)
    inside_s1 = (
        27.0 * (d ** 4) * (q ** 2)
        - 32.0 * (d ** 2) * (q ** 4)
        + 144.0 * (d ** 2) * (q ** 4) * zeta
        - 108.0 * (d ** 2) * (q ** 4) * (zeta ** 2)
        - 32.0 * (q ** 6) * (zeta ** 3)
        + 108.0 * (q ** 6) * (zeta ** 4)
    )
    s1 = math.sqrt(max(0.0, inside_s1))

    inside_s2 = (
        (d ** 2) * q / 2.0
        - 8.0 * (q ** 3) / 27.0
        + 4.0 * (q ** 3) * zeta / 3.0
        - (q ** 3) * (zeta ** 2)
        + s1 / (2.0 * (3.0 ** 1.5))
    )
    s2 = _real_cbrt(inside_s2)

    inside_s3 = (
        27.0 * (d ** 2) * q
        - 16.0 * (q ** 3)
        + 72.0 * (q ** 3) * zeta
        - 54.0 * (q ** 3) * (zeta ** 2)
        + (3.0 ** 1.5) * s1
    )
    s3 = _real_cbrt(inside_s3)

    b = (-q * (2.0 - 3.0 * zeta)) / 3.0 + s2 + ((2.0 ** (7.0 / 3.0)) * (q ** 2) * (1.0 - 3.0 * zeta)) / (3.0 * s3)

    p_param = (0.475 + 2.0 * omega) if M_g_mol <= 128.0 else (0.613 + 0.62 * omega + 4.06 * (omega ** 2))
    m_param = 0.662 + 3.12 * omega - 0.854 * (omega ** 2) + 9.3 * (Zc - 0.3)

    ac = Pc_pa * (2.0 * b * c + b ** 2 + d ** 2 + q * (b + c) + 3.0 * ((zeta * q) ** 2))
    Tr = T / Tc
    sqrt_tr = math.sqrt(Tr)
    alpha = 1.0 + m_param * (1.0 - sqrt_tr) + p_param * (math.sqrt(0.7) - sqrt_tr) * (1.0 - sqrt_tr)
    a = ac * alpha

    A = (a * P_pa) / ((R * T) ** 2)
    B = (b * P_pa) / (R * T)
    C = (c * P_pa) / (R * T)
    D = (d * P_pa) / (R * T)

    beta = C - 1.0
    gamma = A - B - C - (B ** 2) - 2.0 * B * C - (D ** 2)
    delta = ((B * C + D ** 2) * (B + 1.0)) - A * B

    # Analytical Cardano solution (exact match to zfac.cpp fEpsilon/fEta/fTheta/fZ1..3)
    sqr3 = math.sqrt(3.0)
    disc_inside = (
        4.0 * (gamma ** 3)
        - (gamma * beta) ** 2
        - 18.0 * beta * gamma * delta
        + 27.0 * (delta ** 2)
        + 4.0 * delta * (beta ** 3)
    )
    epsilon = cmath.sqrt(complex(disc_inside, 0.0))
    eta_inside = (beta * gamma / 6.0) - (delta / 2.0) - ((beta ** 3) / 27.0)
    eta = _complex_cbrt((epsilon * sqr3 / 18.0) + eta_inside)

    if abs(eta) < 1e-14:
        # Degenerate depressed cubic p_dep = 0 or triple root
        p_dep = gamma - (beta ** 2) / 3.0
        q_dep = (2.0 * (beta ** 3)) / 27.0 - (beta * gamma) / 3.0 + delta
        if abs(p_dep) < 1e-14:
            r0 = complex(-_real_cbrt(q_dep) - beta / 3.0, 0.0)
            roots = [r0, r0, r0]
        else:
            # Flip sign of epsilon to avoid eta == 0 cancellation
            eta = _complex_cbrt((-epsilon * sqr3 / 18.0) + eta_inside)
            theta = complex(p_dep, 0.0) / (3.0 * eta)
            z1 = eta - theta - beta / 3.0
            z2 = (-eta / 2.0) + (theta / 2.0) - beta / 3.0 + (sqr3 * 1j * (eta + theta)) / 2.0
            z3 = (-eta / 2.0) + (theta / 2.0) - beta / 3.0 - (sqr3 * 1j * (eta + theta)) / 2.0
            roots = [z1, z2, z3]
    else:
        theta = complex(gamma - (beta ** 2) / 3.0, 0.0) / (3.0 * eta)
        z1 = eta - theta - beta / 3.0
        z2 = (-eta / 2.0) + (theta / 2.0) - beta / 3.0 + (sqr3 * 1j * (eta + theta)) / 2.0
        z3 = (-eta / 2.0) + (theta / 2.0) - beta / 3.0 - (sqr3 * 1j * (eta + theta)) / 2.0
        roots = [z1, z2, z3]

    # Classify real vs complex roots
    real_roots = sorted([r.real for r in roots if abs(r.imag) < 1e-6])
    phys_real = [r for r in real_roots if r > B and r > 0]

    z_vapor: float | None = None
    z_liquid: float | None = None
    z_spurious: float | None = None

    if len(real_roots) == 3:
        z_vapor = real_roots[2]
        z_spurious = real_roots[1]
        z_liquid = real_roots[0]
        phase = "two-phase / three real roots"
    elif len(real_roots) == 1:
        r0 = real_roots[0]
        if T >= Tc:
            z_vapor = r0
            phase = "supercritical"
        elif r0 >= Zc:
            z_vapor = r0
            phase = "vapor"
        else:
            z_liquid = r0
            phase = "liquid"
    else:
        # Rare edge case of double root
        z_vapor = max(real_roots) if real_roots else None
        z_liquid = min(real_roots) if len(real_roots) > 1 else None
        phase = "critical / degenerate"

    v_vapor = (z_vapor * R * T / P_pa) if z_vapor is not None else None
    v_liquid = (z_liquid * R * T / P_pa) if z_liquid is not None else None

    return {
        "T_k": T,
        "P_pa": P_pa,
        "P_kpa": P_pa / 1e3,
        "Tr": Tr,
        "Pr": P_pa / Pc_pa,
        "phase": phase,
        "Z_vapor": z_vapor,
        "Z_liquid": z_liquid,
        "Z_spurious": z_spurious,
        "real_roots": real_roots,
        "physical_real_roots": phys_real,
        "roots": [{"re": r.real, "im": r.imag} for r in roots],
        "V_vapor_m3_mol": v_vapor,
        "V_liquid_m3_mol": v_liquid,
        "eos_params": {
            "Zc": Zc,
            "zeta": zeta,
            "A": A,
            "B": B,
            "C": C,
            "D": D,
            "beta": beta,
            "gamma": gamma,
            "delta": delta,
        },
    }


def tbs_z_factors(
    compound: int | str | dict[str, Any],
    T: float,
    P_pa: float,
) -> dict[str, Any]:
    """Compute TBS cubic EOS compressibility factors Z for a compound from the 618-compound bank."""
    comp = get_compound(compound)
    for field in ("Tc", "Pc", "Vc", "mass", "omega"):
        if comp.get(field) is None:
            raise ValueError(f"Compound {comp['name']!r} is missing required critical property {field!r}")
    res = tbs_z_factors_raw(
        Tc=comp["Tc"],
        Pc_pa=comp["Pc"],
        Vc_m3_mol=comp["Vc"],
        M_g_mol=comp["mass"],
        omega=comp["omega"],
        T=T,
        P_pa=P_pa,
    )
    res["compound"] = comp["name"]
    res["formula"] = comp["formula"]
    return res
