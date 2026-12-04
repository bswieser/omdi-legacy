"""Comprehensive test suite for the Python KINETQL package."""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import unittest
from pathlib import Path

# Ensure D:\legacy\projects\kinetql\python is on sys.path
PYTHON_ROOT = Path(__file__).resolve().parents[1]
if str(PYTHON_ROOT) not in sys.path:
    sys.path.insert(0, str(PYTHON_ROOT))

from kinetql import (
    CompType,
    Component,
    Species,
    Tableau,
    get_preset,
    list_presets,
    solve_equilibrium,
    solve_kinetics,
    sweep_1d,
    sweep_2d,
)


class TestEquilibrium(unittest.TestCase):
    def test_all_presets_residuals_below_1e10(self) -> None:
        for name in list_presets():
            tab = get_preset(name)
            res = solve_equilibrium(tab, tol=1e-12)
            self.assertTrue(res.converged, f"Preset {name} failed to converge")
            self.assertLess(
                res.mass_balance_residual,
                1e-10,
                f"Preset {name} mass-balance residual too high: {res.mass_balance_residual}",
            )
            self.assertLess(
                res.mass_action_residual,
                1e-10,
                f"Preset {name} mass-action residual too high: {res.mass_action_residual}",
            )

    def test_carbonate_bjerrum_exact_pkas(self) -> None:
        # At pH = pKa1 = 6.35 (16.68 - 10.33), [H2CO3*] == [HCO3-]
        tab = get_preset("carbonate_ph")
        tab.components[0].c_fixed = 10.0 ** (-6.35)
        res = solve_equilibrium(tab, tol=1e-13)
        sp = res.species_dict()
        self.assertTrue(res.converged)
        self.assertAlmostEqual(sp["H2CO3*"] / sp["HCO3-"], 1.0, places=10)
        self.assertAlmostEqual(sp["H2CO3*"] + sp["HCO3-"] + sp["CO3 2-"], 1e-3, places=13)

        # At pH = pKa2 = 10.33, [HCO3-] == [CO3 2-]
        tab.components[0].c_fixed = 10.0 ** (-10.33)
        res2 = solve_equilibrium(tab, tol=1e-13)
        sp2 = res2.species_dict()
        self.assertAlmostEqual(sp2["HCO3-"] / sp2["CO3 2-"], 1.0, places=10)
        self.assertAlmostEqual(sp2["H2CO3*"] + sp2["HCO3-"] + sp2["CO3 2-"], 1e-3, places=13)

    def test_hg_cl_cysteine_14_species_accuracy(self) -> None:
        tab = get_preset("hg_cl_cysteine")
        self.assertEqual(tab.n_species, 14)
        self.assertEqual(tab.n_comp, 4)

        res = solve_equilibrium(tab, tol=1e-13)
        self.assertTrue(res.converged)
        self.assertLess(res.mass_balance_residual, 1e-12)
        self.assertLess(res.mass_action_residual, 1e-12)

        sp = res.species_dict()
        # Verify analytical conservation of Hg, Cl, and cys
        tot_hg = (
            sp["Hg2+"]
            + sp["HgCl+"]
            + sp["HgCl2"]
            + sp["HgOH+"]
            + sp["Hg(OH)2"]
            + sp["HgOHCl"]
            + sp["Hg-cys"]
            + sp["Hg(cys)2"]
        )
        tot_cl = sp["Cl-"] + sp["HgCl+"] + 2.0 * sp["HgCl2"] + sp["HgOHCl"]
        tot_cys = sp["cys2-"] + sp["Hcys-"] + sp["H2cys"] + sp["Hg-cys"] + 2.0 * sp["Hg(cys)2"]

        self.assertAlmostEqual(tot_hg / 1e-8, 1.0, places=11)
        self.assertAlmostEqual(tot_cl / 1e-2, 1.0, places=11)
        self.assertAlmostEqual(tot_cys / 2e-5, 1.0, places=11)

        # At pH 8 with excess cys (2e-5 M vs 1e-8 M Hg), Hg(cys)2 dominates (>90% of Hg)
        self.assertGreater(sp["Hg(cys)2"] / tot_hg, 0.90)
        # Verify mass-action ratio [HgCl2]/([Hg2+][Cl-]^2) == 10^14.2
        k_hgcl2 = sp["HgCl2"] / (sp["Hg2+"] * sp["Cl-"] ** 2)
        self.assertAlmostEqual(math.log10(k_hgcl2), 14.2, places=10)

        # Also test JAVEQUIL sample1 mode where H+ is UNDERSATURATED (max-C = 1e-8, totH = 2e-4)
        tab_s1 = get_preset("hg_cl_cysteine")
        tab_s1.components[0].comp_type = CompType.UNDERSATURATED
        tab_s1.components[0].tot_c = 2e-4
        tab_s1.components[0].c_fixed = 1e-8
        res_s1 = solve_equilibrium(tab_s1, tol=1e-13)
        self.assertTrue(res_s1.converged)
        self.assertEqual(res_s1.comp_types_final[0], int(CompType.SATURATED))
        self.assertEqual(res_s1.phase_switches, 1)
        self.assertAlmostEqual(res_s1.species_dict()["Hg(cys)2"], sp["Hg(cys)2"], places=16)

    def test_solid_phase_saturation_switching_fe_oh3(self) -> None:
        # 1) Low pH = 1.5 -> completely undersaturated (no precipitate)
        tab_low = get_preset("fe_oh_precipitation")
        tab_low.components[0].c_fixed = 10.0 ** (-1.5)
        res_low = solve_equilibrium(tab_low, tol=1e-13)
        self.assertTrue(res_low.converged)
        self.assertEqual(res_low.comp_types_final[1], int(CompType.UNDERSATURATED))
        self.assertEqual(res_low.solid_precip[1], 0.0)
        self.assertLess(res_low.saturation_ratio[1], 1.0)
        self.assertAlmostEqual(res_low.comp_total_calc[1] / 1e-4, 1.0, places=11)

        # 2) Neutral pH = 7.0 -> switches UNDERSATURATED -> SATURATED, precipitates Fe(OH)3(s)
        tab_mid = get_preset("fe_oh_precipitation")
        tab_mid.components[0].c_fixed = 1e-7
        res_mid = solve_equilibrium(tab_mid, tol=1e-13)
        self.assertTrue(res_mid.converged)
        self.assertEqual(res_mid.comp_types_final[1], int(CompType.SATURATED))
        self.assertEqual(res_mid.phase_switches, 1)
        self.assertAlmostEqual(res_mid.saturation_ratio[1], 1.0, places=12)
        self.assertGreater(res_mid.solid_precip[1], 9.9e-5)
        # Verify ion activity product [Fe3+][OH-]^3 == Ksp = 10^(-37.11)
        sp_mid = res_mid.species_dict()
        log_iap = math.log10(sp_mid["Fe3+"]) + 3.0 * math.log10(sp_mid["OH-"])
        self.assertAlmostEqual(log_iap, -37.11, places=10)
        # Dissolved Fe + solid Fe == totFe (1e-4)
        self.assertAlmostEqual(
            (res_mid.comp_total_calc[1] + res_mid.solid_precip[1]) / 1e-4, 1.0, places=12
        )

        # 3) Very high pH = 13.3 starting as SATURATED -> dissolves back to UNDERSATURATED!
        tab_hi = get_preset("fe_oh_precipitation")
        tab_hi.components[0].c_fixed = 10.0 ** (-13.3)
        tab_hi.components[1].comp_type = CompType.SATURATED
        res_hi = solve_equilibrium(tab_hi, tol=1e-13)
        self.assertTrue(res_hi.converged)
        self.assertEqual(res_hi.comp_types_final[1], int(CompType.UNDERSATURATED))
        self.assertEqual(res_hi.phase_switches, 1)
        self.assertEqual(res_hi.solid_precip[1], 0.0)
        self.assertLess(res_hi.saturation_ratio[1], 1.0)
        self.assertAlmostEqual(res_hi.comp_total_calc[1] / 1e-4, 1.0, places=11)


class TestSweeps(unittest.TestCase):
    def test_1d_sweep_fe_precipitation_envelope(self) -> None:
        tab = get_preset("fe_oh_precipitation")
        sw = sweep_1d(tab, component="H+", mode="pX", start=1.0, stop=13.5, points=26)
        self.assertTrue(sw.all_converged)
        self.assertLess(sw.max_mass_balance_residual, 1e-10)
        # Starts undersaturated (pH 1), becomes saturated (pH 7), dissolves again (pH 13.5)
        self.assertEqual(sw.comp_types_final[0][1], int(CompType.UNDERSATURATED))
        self.assertEqual(sw.comp_types_final[12][1], int(CompType.SATURATED))
        self.assertEqual(sw.comp_types_final[-1][1], int(CompType.UNDERSATURATED))

    def test_2d_sweep_hg_ph_vs_cl(self) -> None:
        tab = get_preset("hg_cl_cysteine")
        sw2 = sweep_2d(
            tab,
            component1="H+",
            mode1="pX",
            values1=[4.0, 6.0, 8.0, 10.0],
            component2="Cl-",
            mode2="log_totC",
            values2=[-5.0, -3.0, -1.0],
        )
        self.assertTrue(sw2.all_converged)
        self.assertLess(sw2.max_mass_balance_residual, 1e-10)
        self.assertEqual(len(sw2.species_conc), 4)
        self.assertEqual(len(sw2.species_conc[0]), 3)
        # At low pH (4) and high Cl (0.1 M), HgCl2 > Hg(cys)2; at high pH (10) and low Cl (1e-5 M), Hg(cys)2 >> HgCl2
        idx_hgcl2 = sw2.species_names.index("HgCl2")
        idx_hgcys2 = sw2.species_names.index("Hg(cys)2")
        self.assertGreater(sw2.species_conc[0][2][idx_hgcl2], sw2.species_conc[0][2][idx_hgcys2])
        self.assertGreater(sw2.species_conc[3][0][idx_hgcys2], sw2.species_conc[3][0][idx_hgcl2])


class TestKinetics(unittest.TestCase):
    def test_coupled_metal_ligand_converges_to_exact_equilibrium(self) -> None:
        tab_kin = get_preset("metal_ligand_kinetics")
        kin = solve_kinetics(tab_kin, t_start=0.0, t_end=1000.0, n_out=51, eps=1e-9, szck=0.5)
        self.assertTrue(kin.converged)
        self.assertEqual(len(kin.times), 51)
        self.assertAlmostEqual(kin.times[0], 0.0, places=12)
        self.assertAlmostEqual(kin.times[-1], 1000.0, places=10)

        idx_m = kin.species_names.index("M2+")
        idx_moh = kin.species_names.index("MOH+")
        idx_l = kin.species_names.index("L2-")
        idx_hl = kin.species_names.index("HL-")
        idx_ml = kin.species_names.index("ML")

        # 1) Check exact total metal & total ligand conservation + fast equilibrium at every step
        for k in range(len(kin.times)):
            tot_m_all = kin.comp_total[k][0] + kin.comp_total[k][2]
            tot_l_all = kin.comp_total[k][1] + kin.comp_total[k][2]
            self.assertAlmostEqual(tot_m_all / 1e-6, 1.0, places=9)
            self.assertAlmostEqual(tot_l_all / 2e-6, 1.0, places=9)
            # Instantaneous hydrolysis & protonation equilibria at pH 7:
            # [MOH+] / [M2+] = 10^(-7.5) / 10^(-7) = 10^(-0.5)
            # [HL-] / [L2-] = 10^(7.5) * 10^(-7) = 10^(+0.5)
            row = kin.species_conc[k]
            self.assertAlmostEqual(row[idx_moh] / row[idx_m], 10.0 ** -0.5, places=9)
            self.assertAlmostEqual(row[idx_hl] / row[idx_l], 10.0 ** 0.5, places=9)

        # 2) Build exact full thermodynamic equilibrium tableau (ML as equilibrium species with logK = kf/kb = 7.0)
        tab_eq = Tableau(
            name="metal_ligand_full_eq",
            components=[
                Component("M2+", tot_c=1e-6, comp_type=CompType.TOTC),
                Component("L2-", tot_c=2e-6, comp_type=CompType.TOTC),
                Component("H+", tot_c=0.0, comp_type=CompType.FIXED, c_fixed=1e-7),
            ],
            species=[
                Species("M2+",    [1, 0,  0],   0.0),
                Species("MOH+",   [1, 0, -1],  -7.5),
                Species("M(OH)2", [1, 0, -2], -16.0),
                Species("L2-",    [0, 1,  0],   0.0),
                Species("HL-",    [0, 1,  1],   7.5),
                Species("H2L",    [0, 1,  2],  12.0),
                Species("ML",     [1, 1,  0],   7.0),
                Species("H+",     [0, 0,  1],   0.0),
                Species("OH-",    [0, 0, -1], -14.0),
            ],
        )
        eq = solve_equilibrium(tab_eq, tol=1e-13)
        self.assertTrue(eq.converged)

        eq_map = eq.species_dict()
        kin_final = kin.final_species_dict()
        for sp_name in ["M2+", "MOH+", "M(OH)2", "L2-", "HL-", "H2L", "ML"]:
            rel_diff = abs(kin_final[sp_name] - eq_map[sp_name]) / max(eq_map[sp_name], 1e-30)
            self.assertLess(
                rel_diff,
                1e-7,
                f"Kinetic final {sp_name}={kin_final[sp_name]} != eq {eq_map[sp_name]} (rel={rel_diff})",
            )

    def test_irreversible_first_order_decay_analytic(self) -> None:
        # A -> B, k = 0.05 s^-1 (logK = log10(0.05)), reverse kb = 0 (logK = -99)
        k_rate = 0.05
        tab = Tableau(
            name="first_order_decay",
            components=[
                Component("A", tot_c=1e-3, comp_type=CompType.TOTC),
                Component("B", tot_c=0.0, comp_type=CompType.TOTC),
            ],
            species=[
                Species("A",       [1, 0], 0.0, 0),
                Species("B",       [0, 1], 0.0, 0),
                Species("decay_f", [1, 0], math.log10(k_rate), 1),
                Species("decay_r", [0, 1], -99.0, -1),
            ],
        )
        res = solve_kinetics(tab, t_start=0.0, t_end=40.0, n_out=21, eps=1e-9, szck=0.5)
        self.assertTrue(res.converged)
        for t, row in zip(res.times, res.species_conc):
            a_exact = 1e-3 * math.exp(-k_rate * t)
            b_exact = 1e-3 - a_exact
            self.assertLess(abs(row[0] - a_exact), 1e-10)
            self.assertLess(abs(row[1] - b_exact), 1e-10)


class TestCLI(unittest.TestCase):
    def _run_cli(self, *args: str) -> dict:
        env = os.environ.copy()
        env["PYTHONPATH"] = str(PYTHON_ROOT)
        proc = subprocess.run(
            [sys.executable, "-m", "kinetql", *args],
            capture_output=True,
            text=True,
            env=env,
            check=True,
        )
        return json.loads(proc.stdout)

    def test_cli_presets_equil_sweep_kinetics(self) -> None:
        out_p = self._run_cli("presets")
        self.assertEqual(len(out_p["presets"]), 4)

        out_eq = self._run_cli("equil", "--preset", "hg_cl_cysteine")
        self.assertTrue(out_eq["converged"])
        self.assertLess(out_eq["mass_balance_residual"], 1e-10)

        out_sw = self._run_cli(
            "sweep",
            "--preset",
            "carbonate_ph",
            "--component",
            "H+",
            "--mode",
            "pX",
            "--start",
            "4",
            "--stop",
            "11",
            "--points",
            "8",
        )
        self.assertTrue(out_sw["all_converged"])
        self.assertEqual(len(out_sw["axis_values"]), 8)

        out_kin = self._run_cli(
            "kinetics",
            "--preset",
            "metal_ligand_kinetics",
            "--t-end",
            "100",
            "--n-out",
            "11",
        )
        self.assertTrue(out_kin["converged"])
        self.assertEqual(len(out_kin["times"]), 11)


if __name__ == "__main__":
    unittest.main()
