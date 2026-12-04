"""
Command-line JSON interface for omdi_chem.

Usage:
  py -m omdi_chem element Fe
  py -m omdi_chem mass CuSO4.5H2O
  py -m omdi_chem compound water
  py -m omdi_chem vp water 373.15
  py -m omdi_chem cp methane 298.15
  py -m omdi_chem hvap water 373.15
  py -m omdi_chem eos propane 300 1000 --p-unit kPa
  py -m omdi_chem convert 100 C F
  py -m omdi_chem decompose "kJ/(mol*K)"
  py -m omdi_chem eval "100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])"
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any

from .elements import get_element, list_elements, mass_fraction, molar_mass
from .expr import evaluate
from .pure import (
    enthalpy_vaporization,
    get_compound,
    heat_capacity,
    search_compounds,
    tbs_z_factors,
    vapor_pressure,
)
from .units import convert, decompose_to_si


def _dump(obj: Any) -> None:
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="omdi_chem", description="OMDI Chemical Thermodynamics & Unit Toolkit")
    sub = p.add_subparsers(dest="cmd", required=True)

    # element
    p_el = sub.add_parser("element", help="Query periodic table element or list by filter")
    p_el.add_argument("query", nargs="?", help="Atomic number, symbol (Fe), or name (iron)")
    p_el.add_argument("--family", help="Filter by family (e.g. noble_gas, halogen, lanthanide)")
    p_el.add_argument("--state", help="Filter by state (solid, liquid, gas)")
    p_el.add_argument("--metal-class", help="Filter by metal class (metal, nonmetal, metalloid)")

    # mass
    p_m = sub.add_parser("mass", help="Calculate molar mass and composition of a chemical formula")
    p_m.add_argument("formula", help="Chemical formula (e.g. CuSO4.5H2O, Ca3(PO4)2)")
    p_m.add_argument("--part", help="Optional sub-formula to compute mass fraction (part / whole)")

    # compound
    p_c = sub.add_parser("compound", help="Lookup or search the 618-compound RPP database")
    p_c.add_argument("query", nargs="?", default="", help="Compound ID, name, or formula")
    p_c.add_argument("--search", action="store_true", help="Return list of matching compounds")
    p_c.add_argument("--limit", type=int, default=20, help="Max search results")
    p_c.add_argument("--vp-eqn", choices=["wagner", "fkt", "antoine"], help="Filter search by VP equation")

    # vp
    p_vp = sub.add_parser("vp", help="Calculate pure-component vapor pressure")
    p_vp.add_argument("compound", help="Compound name, formula, or ID")
    p_vp.add_argument("T", type=float, help="Temperature in K")
    p_vp.add_argument("--strict", action="store_true", help="Error if T is outside [Tmin, Tmax]")

    # cp
    p_cp = sub.add_parser("cp", help="Calculate ideal-gas molar heat capacity Cp(T)")
    p_cp.add_argument("compound", help="Compound name, formula, or ID")
    p_cp.add_argument("T", type=float, help="Temperature in K")

    # hvap
    p_hv = sub.add_parser("hvap", help="Calculate Pitzer enthalpy of vaporization deltaHv(T)")
    p_hv.add_argument("compound", help="Compound name, formula, or ID")
    p_hv.add_argument("T", type=float, help="Temperature in K")

    # eos
    p_eos = sub.add_parser("eos", help="Solve Trebble-Bishnoi-Salim cubic EOS for Z factors")
    p_eos.add_argument("compound", help="Compound name, formula, or ID")
    p_eos.add_argument("T", type=float, help="Temperature (default K)")
    p_eos.add_argument("P", type=float, help="Pressure (default Pa)")
    p_eos.add_argument("--t-unit", default="K", help="Temperature unit (K, C, F, R)")
    p_eos.add_argument("--p-unit", default="Pa", help="Pressure unit (Pa, kPa, bar, atm, psi, MPa)")

    # convert
    p_conv = sub.add_parser("convert", help="Convert a value between compatible units")
    p_conv.add_argument("value", type=float, help="Numeric value")
    p_conv.add_argument("from_unit", help="Source unit expression")
    p_conv.add_argument("to_unit", help="Target unit expression")

    # decompose
    p_dec = sub.add_parser("decompose", help="Decompose a unit expression to base SI dimensions")
    p_dec.add_argument("unit", help="Unit expression")

    # eval
    p_ev = sub.add_parser("eval", help="Evaluate a [unit]-aware mathematical expression")
    p_ev.add_argument("expression", help="Expression string")
    p_ev.add_argument("--to", dest="to_unit", help="Optional target unit for conversion")

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.cmd == "element":
            if args.query:
                _dump(get_element(args.query))
            else:
                _dump(list_elements(family=args.family, state=args.state, metal_class=args.metal_class))
        elif args.cmd == "mass":
            if args.part:
                _dump(mass_fraction(args.part, args.formula))
            else:
                _dump(molar_mass(args.formula))
        elif args.cmd == "compound":
            if args.search or not args.query:
                _dump(search_compounds(args.query, limit=args.limit, vp_eqn=args.vp_eqn))
            else:
                _dump(get_compound(args.query))
        elif args.cmd == "vp":
            _dump(vapor_pressure(args.compound, args.T, check_range=args.strict))
        elif args.cmd == "cp":
            _dump(heat_capacity(args.compound, args.T))
        elif args.cmd == "hvap":
            _dump(enthalpy_vaporization(args.compound, args.T))
        elif args.cmd == "eos":
            t_k = convert(args.T, args.t_unit, "K") if args.t_unit != "K" else args.T
            p_pa = convert(args.P, args.p_unit, "Pa") if args.p_unit != "Pa" else args.P
            _dump(tbs_z_factors(args.compound, t_k, p_pa))
        elif args.cmd == "convert":
            res = convert(args.value, args.from_unit, args.to_unit)
            _dump({
                "input_value": args.value,
                "from_unit": args.from_unit,
                "to_unit": args.to_unit,
                "result": res,
            })
        elif args.cmd == "decompose":
            _dump(decompose_to_si(args.unit))
        elif args.cmd == "eval":
            q = evaluate(args.expression, to_unit=args.to_unit)
            _dump(q.to_dict())
        return 0
    except Exception as exc:
        print(json.dumps({"error": type(exc).__name__, "message": str(exc)}, indent=2), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
