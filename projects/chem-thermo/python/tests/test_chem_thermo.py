"""Comprehensive unittest suite for omdi_chem."""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import unittest
from pathlib import Path

PYTHON_ROOT = Path(__file__).resolve().parent.parent
if str(PYTHON_ROOT) not in sys.path:
    sys.path.insert(0, str(PYTHON_ROOT))

import omdi_chem as oc
from omdi_chem.data_loader import load_elements, load_pure_components, load_units


class TestDatasets(unittest.TestCase):
    def test_dataset_counts(self) -> None:
        pure = load_pure_components()
        elems = load_elements()
        units = load_units()
        self.assertEqual(pure["meta"]["count"], 618)
        self.assertEqual(len(pure["compounds"]), 618)
        self.assertEqual(elems["meta"]["count"], 105)
        self.assertEqual(len(elems["elements"]), 105)
        self.assertEqual(elems["meta"]["isotope_count"], 287)
        self.assertGreaterEqual(len(units["units"]), 150)
        self.assertEqual(len(units["prefixes"]), 20)


class TestElementsAndFormula(unittest.TestCase):
    def test_element_lookups(self) -> None:
        fe = oc.get_element("Fe")
        self.assertEqual(fe["z"], 26)
        self.assertEqual(fe["name"], "iron")
        self.assertAlmostEqual(fe["mass"], 55.847, places=3)
        self.assertEqual(oc.get_element(26)["symbol"], "Fe")
        self.assertEqual(oc.get_element("iron")["symbol"], "Fe")
        self.assertEqual(oc.get_element("IRON")["z"], 26)

        # Element 105 (Db) should have valid fields without off-by-one errors
        db = oc.get_element(105)
        self.assertEqual(db["z"], 105)
        self.assertEqual(db["symbol"], "Ha")  # 1997 IUPAC legacy symbol Hahnium (Z=105)

    def test_list_elements_filters(self) -> None:
        nobles = oc.list_elements(family="noble_gas")
        self.assertEqual([e["symbol"] for e in nobles], ["He", "Ne", "Ar", "Kr", "Xe", "Rn"])
        liquids = oc.list_elements(state="liquid")
        self.assertEqual({e["symbol"] for e in liquids}, {"Br", "Hg"})

    def test_isotopes(self) -> None:
        c_iso = oc.get_isotopes("C")
        self.assertEqual(len(c_iso), 2)
        self.assertEqual(c_iso[0]["mass_number"], 12)
        self.assertAlmostEqual(sum(i["abundance_pct"] for i in c_iso), 100.0, places=2)
        cl_iso = oc.get_isotopes(17)
        self.assertEqual([i["mass_number"] for i in cl_iso], [35, 37])

    def test_molar_mass_simple_and_complex(self) -> None:
        h2o = oc.molar_mass("H2O")
        self.assertAlmostEqual(h2o["molar_mass"], 18.01528, places=4)
        self.assertEqual(h2o["counts"], {"H": 2, "O": 1})

        # Hydrate
        cuso4 = oc.molar_mass("CuSO4.5H2O")
        self.assertEqual(cuso4["counts"], {"Cu": 1, "S": 1, "O": 9, "H": 10})
        self.assertAlmostEqual(cuso4["molar_mass"], 249.685, places=2)

        # Nested parentheses / brackets
        ca_phos = oc.molar_mass("Ca3(PO4)2")
        self.assertEqual(ca_phos["counts"], {"Ca": 3, "P": 2, "O": 8})
        self.assertAlmostEqual(ca_phos["molar_mass"], 310.1767, places=2)

        ferricyanide = oc.molar_mass("K3[Fe(CN)6]")
        self.assertEqual(ferricyanide["counts"], {"K": 3, "Fe": 1, "C": 6, "N": 6})
        self.assertAlmostEqual(ferricyanide["molar_mass"], 329.248, places=2)

        alum = oc.molar_mass("KAl(SO4)2·12H2O")
        self.assertEqual(alum["counts"], {"K": 1, "Al": 1, "S": 2, "O": 20, "H": 24})
        self.assertAlmostEqual(alum["molar_mass"], 474.388, places=1)

        # Deuterated water
        d2o = oc.molar_mass("D2O")
        self.assertAlmostEqual(d2o["molar_mass"], 20.0276, places=3)

        # Mass percentages sum to 100%
        self.assertAlmostEqual(sum(b["mass_pct"] for b in cuso4["breakdown"]), 100.0, places=2)

    def test_mass_fraction_and_errors(self) -> None:
        mf = oc.mass_fraction("5H2O", "CuSO4.5H2O")
        self.assertAlmostEqual(mf["mass_pct"], 36.076, places=1)

        with self.assertRaises(ValueError):
            oc.molar_mass("H2(O")
        with self.assertRaises(ValueError):
            oc.molar_mass("Xx2O")


class TestPureComponentsAndEOS(unittest.TestCase):
    def test_search_and_lookup(self) -> None:
        water = oc.get_compound("water")
        self.assertEqual(water["formula"], "H2O")
        self.assertAlmostEqual(water["Tc"], 647.3, places=1)
        self.assertAlmostEqual(water["Pc"], 22120000.0, places=0)
        self.assertEqual(water["vp_eqn"], "wagner")

        results = oc.search_compounds("pentane", limit=10)
        self.assertGreaterEqual(len(results), 3)

    def test_vapor_pressure_all_three_equations(self) -> None:
        # 1. Wagner equation: water at normal boiling point 373.15 K -> ~101325 Pa
        vp_w = oc.vapor_pressure("water", 373.15)
        self.assertEqual(vp_w["equation"], "wagner")
        self.assertAlmostEqual(vp_w["P_atm"], 1.0, delta=0.01)

        # 2. Antoine equation: find an Antoine compound and test at its Tb
        antoine_comps = oc.search_compounds("", limit=618, vp_eqn="antoine")
        self.assertGreater(len(antoine_comps), 100)
        br2 = oc.get_compound("bromine")
        self.assertEqual(br2["vp_eqn"], "antoine")
        vp_a = oc.vapor_pressure(br2, br2["Tb"])
        self.assertAlmostEqual(vp_a["P_atm"], 1.0, delta=0.05)

        # 3. Frost-Kalkwarf-Thodos equation: BCl3 at Tb
        bcl3 = oc.get_compound("boron trichloride")
        self.assertEqual(bcl3["vp_eqn"], "fkt")
        vp_fkt = oc.vapor_pressure(bcl3, bcl3["Tb"])
        self.assertAlmostEqual(vp_fkt["P_atm"], 1.0, delta=0.05)

    def test_heat_capacity_and_hvap(self) -> None:
        cp_ar = oc.heat_capacity("argon", 300.0)
        self.assertAlmostEqual(cp_ar["Cp_j_mol_k"], 20.80, places=2)

        cp_ch4 = oc.heat_capacity("methane", 298.15)
        self.assertAlmostEqual(cp_ch4["Cp_j_mol_k"], 35.7, delta=0.5)

        hv_w = oc.enthalpy_vaporization("water", 373.2)
        self.assertAlmostEqual(hv_w["deltaHv_kj_mol"], 41.0, delta=2.0)

        # Lee-Kesler acentric factor vs tabulated omega for propane
        prop = oc.get_compound("propane")
        lk_om = oc.lk_acentric_factor(prop)
        self.assertAlmostEqual(lk_om, prop["omega"], delta=0.01)

    def test_tbs_eos_subcritical_and_supercritical(self) -> None:
        # Subcritical propane at 300 K, 1000 kPa (Psat ~ 998 kPa -> 3 real roots!)
        res_sub = oc.tbs_z_factors("propane", 300.0, 1.0e6)
        self.assertEqual(len(res_sub["real_roots"]), 3)
        self.assertIsNotNone(res_sub["Z_vapor"])
        self.assertIsNotNone(res_sub["Z_liquid"])
        self.assertIsNotNone(res_sub["Z_spurious"])
        self.assertGreater(res_sub["Z_vapor"], res_sub["Z_spurious"])
        self.assertGreater(res_sub["Z_spurious"], res_sub["Z_liquid"])
        self.assertGreater(res_sub["Z_liquid"], 0.0)

        # Verify every root satisfies the cubic equation Z^3 + beta*Z^2 + gamma*Z + delta = 0
        p = res_sub["eos_params"]
        for r in res_sub["roots"]:
            z = complex(r["re"], r["im"])
            residual = z**3 + p["beta"] * z**2 + p["gamma"] * z + p["delta"]
            self.assertLess(abs(residual), 1e-10)

        # Supercritical methane at 300 K, 5 MPa -> 1 real root
        res_sup = oc.tbs_z_factors("methane", 300.0, 5.0e6)
        self.assertEqual(len(res_sup["real_roots"]), 1)
        self.assertEqual(res_sup["phase"], "supercritical")
        self.assertGreater(res_sup["Z_vapor"], 0.85)
        self.assertLess(res_sup["Z_vapor"], 1.0)

        # Ideal gas limit at very low pressure (P = 10 Pa)
        res_ideal = oc.tbs_z_factors("methane", 300.0, 10.0)
        self.assertAlmostEqual(res_ideal["Z_vapor"], 1.0, places=5)


class TestUnitsAndExpressions(unittest.TestCase):
    def test_compound_unit_conversions(self) -> None:
        self.assertAlmostEqual(oc.convert(1.0, "atm", "Pa"), 101325.0, places=4)
        self.assertAlmostEqual(oc.convert(1.0, "atm", "bar"), 1.01325, places=5)
        self.assertAlmostEqual(oc.convert(1.0, "atm", "psi"), 14.69595, places=3)
        self.assertAlmostEqual(oc.convert(1.0, "kJ/(mol*K)", "J/(mol*K)"), 1000.0, places=6)
        self.assertAlmostEqual(oc.convert(4.184, "kJ/(kg*K)", "Btu\\th/(lbm*R)"), 1.0, places=3)
        self.assertAlmostEqual(oc.convert(1.0, "kg*m^2/s^2", "J"), 1.0, places=9)
        self.assertAlmostEqual(oc.convert(1.0, "kWh", "MJ"), 3.6, places=6)
        self.assertAlmostEqual(oc.convert(100.0, "cm", "m"), 1.0, places=9)
        self.assertAlmostEqual(oc.convert(1.0, "cP", "Pa*s"), 1e-3, places=9)

    def test_temperature_scales_and_electrical_disambiguation(self) -> None:
        self.assertAlmostEqual(oc.convert(0.0, "C", "K"), 273.15, places=6)
        self.assertAlmostEqual(oc.convert(100.0, "C", "F"), 212.0, places=6)
        self.assertAlmostEqual(oc.convert(-40.0, "C", "F"), -40.0, places=6)
        self.assertAlmostEqual(oc.convert(32.0, "F", "C"), 0.0, places=6)
        self.assertAlmostEqual(oc.convert(273.15, "K", "R"), 491.67, places=4)
        self.assertAlmostEqual(oc.convert(25.0, "°C", "°F"), 77.0, places=6)

        # Electrical C (Coulomb) and F (Farad) still work without collision!
        self.assertAlmostEqual(oc.convert(1.0, "C", "A*s"), 1.0, places=9)
        self.assertAlmostEqual(oc.convert(1000.0, "uF", "mF"), 1.0, places=9)

    def test_decomposition_and_compatibility(self) -> None:
        dec = oc.decompose_to_si("kJ/(mol*K)")
        self.assertEqual(dec["si_unit"], "m^2*kg*s^-2*K^-1*mol^-1")
        self.assertEqual(dec["quantity"], "molar_heat_capacity")
        self.assertAlmostEqual(dec["factor_to_si"], 1000.0, places=6)
        self.assertTrue(oc.is_compatible("kJ/(mol*K)", "cal/(mol*R)"))
        self.assertFalse(oc.is_compatible("Pa", "J"))

        with self.assertRaises(oc.UnitIncompatibilityError):
            oc.convert(1.0, "m", "s")

    def test_rdp_unit_expressions(self) -> None:
        # Prompt example: ideal gas law n = P*V/(R*T)
        q = oc.evaluate("100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])")
        self.assertEqual(q.dims, oc.Dimension(N=1))
        self.assertAlmostEqual(q.si_value, 1.008489, places=4)

        # Kinetic energy with conversion arrow
        ke = oc.evaluate("0.5 * 10[kg] * (12[m/s])^2 -> kJ")
        self.assertAlmostEqual(ke.value, 0.72, places=6)
        self.assertEqual(ke.unit, "kJ")

        # Addition with automatic SI normalization
        dist = oc.evaluate("1[km] + 500[m]")
        self.assertAlmostEqual(dist.si_value, 1500.0, places=6)

        # Functions & constants
        s = oc.evaluate("sqrt(100[m^2])")
        self.assertAlmostEqual(s.si_value, 10.0, places=6)
        self.assertEqual(s.dims, oc.Dimension(L=1))
        self.assertAlmostEqual(oc.evaluate("sin(90[deg])").si_value, 1.0, places=9)

        # Temperature expression
        t = oc.evaluate("-40[degC] in [degF]")
        self.assertAlmostEqual(t.value, -40.0, places=6)

        # Dimension mismatch on addition raises UnitIncompatibilityError
        with self.assertRaises(oc.UnitIncompatibilityError):
            oc.evaluate("5[m] + 2[s]")


class TestCLI(unittest.TestCase):
    def _run_cli(self, *args: str) -> dict:
        env = dict(os.environ)
        env["PYTHONPATH"] = str(PYTHON_ROOT)
        proc = subprocess.run(
            [sys.executable, "-m", "omdi_chem", *args],
            capture_output=True,
            text=True,
            env=env,
            check=True,
        )
        return json.loads(proc.stdout)

    def test_cli_subcommands(self) -> None:
        el = self._run_cli("element", "Fe")
        self.assertEqual(el["z"], 26)

        m = self._run_cli("mass", "CuSO4.5H2O")
        self.assertAlmostEqual(m["molar_mass"], 249.685, places=2)

        vp = self._run_cli("vp", "water", "373.15")
        self.assertAlmostEqual(vp["P_atm"], 1.0, delta=0.01)

        eos = self._run_cli("eos", "propane", "300", "1000", "--p-unit", "kPa")
        self.assertEqual(len(eos["real_roots"]), 3)

        conv = self._run_cli("convert", "100", "C", "F")
        self.assertAlmostEqual(conv["result"], 212.0, places=6)

        ev = self._run_cli("eval", "100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])")
        self.assertAlmostEqual(ev["si_value"], 1.008489, places=4)


if __name__ == "__main__":
    unittest.main()
