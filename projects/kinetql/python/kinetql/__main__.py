"""JSON CLI entrypoint for KINETQL (`py -m kinetql ...`)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, Optional

from .equilibrium import solve_equilibrium
from .kinetics import solve_kinetics
from .sweep import sweep_1d, sweep_2d
from .tableau import CompType, Tableau, get_preset, list_presets


def _load_tableau(preset: Optional[str], tableau_file: Optional[str], tableau_json: Optional[str]) -> Tableau:
    if tableau_json:
        return Tableau.from_dict(json.loads(tableau_json))
    if tableau_file:
        if tableau_file == "-":
            return Tableau.from_dict(json.load(sys.stdin))
        return Tableau.from_dict(json.loads(Path(tableau_file).read_text(encoding="utf-8")))
    if preset:
        return get_preset(preset)
    raise ValueError("Provide --preset, --tableau-file, or --tableau-json.")


def _apply_overrides(tab: Tableau, set_totc: list[str], set_fixed: list[str], set_ph: Optional[float]) -> None:
    if set_ph is not None:
        idx = tab.component_index("H+")
        tab.components[idx].comp_type = CompType.FIXED
        tab.components[idx].c_fixed = 10.0 ** (-set_ph)
    for item in set_totc or []:
        name, val = item.split("=", 1)
        idx = tab.component_index(name)
        tab.components[idx].tot_c = float(val)
    for item in set_fixed or []:
        name, val = item.split("=", 1)
        idx = tab.component_index(name)
        tab.components[idx].comp_type = CompType.FIXED
        tab.components[idx].c_fixed = float(val)


def _add_tableau_args(p: argparse.ArgumentParser) -> None:
    p.add_argument("--preset", help=f"Built-in preset ({', '.join(list_presets())})")
    p.add_argument("--tableau-file", help="Path to JSON tableau file (or '-' for stdin)")
    p.add_argument("--tableau-json", help="Inline JSON tableau string")
    p.add_argument("--set-totc", action="append", default=[], help="Override component totC, e.g. 'Hg2+=1e-7'")
    p.add_argument("--set-fixed", action="append", default=[], help="Fix component free conc, e.g. 'H+=1e-6'")
    p.add_argument("--ph", type=float, default=None, help="Fix H+ component to 10^(-pH)")


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        prog="kinetql",
        description="KINETQL aquatic chemical equilibrium, solid-phase saturation, sweep, and kinetic solver.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # presets
    p_pre = sub.add_parser("presets", help="List built-in presets or dump a preset JSON tableau")
    p_pre.add_argument("--show", help="Dump full JSON definition of a named preset")

    # equil
    p_eq = sub.add_parser("equil", help="Solve single-point chemical equilibrium")
    _add_tableau_args(p_eq)
    p_eq.add_argument("--tol", type=float, default=1e-12)
    p_eq.add_argument("--max-iter", type=int, default=100)

    # sweep (1D)
    p_sw = sub.add_parser("sweep", help="Run 1D component titration/speciation sweep")
    _add_tableau_args(p_sw)
    p_sw.add_argument("--component", required=True, help="Component name or 0-based index")
    p_sw.add_argument("--mode", default="pX", help="pX | fixed | log_fixed | totC | log_totC")
    p_sw.add_argument("--start", type=float, required=True)
    p_sw.add_argument("--stop", type=float, required=True)
    p_sw.add_argument("--points", type=int, default=41)
    p_sw.add_argument("--tol", type=float, default=1e-12)

    # sweep2d
    p_sw2 = sub.add_parser("sweep2d", help="Run 2D component equilibrium grid sweep (PlotEquil)")
    _add_tableau_args(p_sw2)
    p_sw2.add_argument("--component1", required=True)
    p_sw2.add_argument("--mode1", default="pX")
    p_sw2.add_argument("--start1", type=float, required=True)
    p_sw2.add_argument("--stop1", type=float, required=True)
    p_sw2.add_argument("--points1", type=int, default=11)
    p_sw2.add_argument("--component2", required=True)
    p_sw2.add_argument("--mode2", default="log_totC")
    p_sw2.add_argument("--start2", type=float, required=True)
    p_sw2.add_argument("--stop2", type=float, required=True)
    p_sw2.add_argument("--points2", type=int, default=11)
    p_sw2.add_argument("--tol", type=float, default=1e-12)

    # kinetics
    p_kin = sub.add_parser("kinetics", help="Integrate coupled kinetic + fast-equilibrium system")
    _add_tableau_args(p_kin)
    p_kin.add_argument("--t-start", type=float, default=0.0)
    p_kin.add_argument("--t-end", type=float, default=200.0)
    p_kin.add_argument("--n-out", type=int, default=51)
    p_kin.add_argument("--eps", type=float, default=1e-8)
    p_kin.add_argument("--szck", type=float, default=0.5)
    p_kin.add_argument("--max-steps", type=int, default=5000)

    args = parser.parse_args(argv)

    if args.command == "presets":
        if args.show:
            out: Dict[str, Any] = get_preset(args.show).to_dict()
        else:
            out = {
                "presets": [
                    {"name": name, "description": get_preset(name).description}
                    for name in list_presets()
                ]
            }
        print(json.dumps(out, indent=2))
        return 0

    tab = _load_tableau(args.preset, args.tableau_file, args.tableau_json)
    _apply_overrides(tab, args.set_totc, args.set_fixed, args.ph)

    if args.command == "equil":
        res = solve_equilibrium(tab, tol=args.tol, max_iter=args.max_iter)
        print(json.dumps(res.to_dict(), indent=2))
        return 0 if res.converged else 1

    if args.command == "sweep":
        res = sweep_1d(
            tab,
            component=args.component,
            mode=args.mode,
            start=args.start,
            stop=args.stop,
            points=args.points,
            tol=args.tol,
        )
        print(json.dumps(res.to_dict(), indent=2))
        return 0 if res.all_converged else 1

    if args.command == "sweep2d":
        import numpy as np

        v1 = [float(v) for v in np.linspace(args.start1, args.stop1, max(args.points1, 2))]
        v2 = [float(v) for v in np.linspace(args.start2, args.stop2, max(args.points2, 2))]
        res = sweep_2d(
            tab,
            component1=args.component1,
            mode1=args.mode1,
            values1=v1,
            component2=args.component2,
            mode2=args.mode2,
            values2=v2,
            tol=args.tol,
        )
        print(json.dumps(res.to_dict(), indent=2))
        return 0 if res.all_converged else 1

    if args.command == "kinetics":
        sz = None if args.szck <= 0 else args.szck
        res = solve_kinetics(
            tab,
            t_start=args.t_start,
            t_end=args.t_end,
            n_out=args.n_out,
            eps=args.eps,
            szck=sz,
            max_steps=args.max_steps,
        )
        print(json.dumps(res.to_dict(), indent=2))
        return 0 if res.converged else 1

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
