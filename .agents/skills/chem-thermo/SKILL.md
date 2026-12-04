---
name: chem-thermo
description: Chemical thermodynamics, periodic table (105 elements + 287 isotopes), formula molar mass calculator, 618 Reid-Prausnitz-Poling pure-component correlations (Wagner/Antoine/FKT vapor pressure, Cp, Pitzer ΔHv), Trebble-Bishnoi-Salim (TBS) cubic EOS Z-factor solver, dimensional-analysis unit converter, and [unit]-aware expression calculator.
---

# `chem-thermo` Agent Skill

Use the `omdi_chem` Python CLI (JSON output) whenever you need verified chemical engineering data, molar mass calculations, vapor pressures, heat capacities, enthalpies of vaporization, cubic EOS compressibility factors $Z$, dimensional unit conversions, or unit-checked physics/chemistry expressions.

## Invocation Setup

Set `PYTHONPATH=D:\legacy\projects\chem-thermo\python` (or run from that directory) and invoke `py -m omdi_chem <subcommand>`:

```powershell
$env:PYTHONPATH = "D:\legacy\projects\chem-thermo\python"
```

## CLI Commands (All Output Structured JSON)

### 1. Periodic Table & Isotopes (`element`)
```powershell
# Look up by symbol, name, or atomic number (1..105)
py -m omdi_chem element Fe
py -m omdi_chem element 79
py -m omdi_chem element carbon

# Filter by family, state, or metal class
py -m omdi_chem element --family noble_gas
py -m omdi_chem element --state liquid
py -m omdi_chem element --metal-class metalloid
```

### 2. Chemical Formula Molar Mass (`mass`)
Supports nested `()` / `[]` / `{}`, hydrates (`.`, `·`, `+`), leading stoichiometry, and deuterium/tritium (`D`, `T`).
```powershell
py -m omdi_chem mass CuSO4.5H2O
py -m omdi_chem mass "Ca3(PO4)2"
py -m omdi_chem mass "K3[Fe(CN)6]"
py -m omdi_chem mass CuSO4.5H2O --part 5H2O
```

### 3. Pure Component Database — 618 RPP Compounds (`compound`, `vp`, `cp`, `hvap`)
```powershell
# Exact lookup by name, formula, or ID (0..617)
py -m omdi_chem compound water
py -m omdi_chem compound C6H6

# Search catalog (optionally filter by VP correlation: wagner, antoine, fkt)
py -m omdi_chem compound pentane --search --limit 10
py -m omdi_chem compound "" --search --vp-eqn fkt --limit 10

# Vapor pressure at T [K] (auto-dispatches Wagner / FKT / Antoine)
py -m omdi_chem vp water 373.15
py -m omdi_chem vp benzene 353.2 --strict

# Ideal-gas molar heat capacity Cp(T) [J/(mol*K)]
py -m omdi_chem cp methane 298.15

# Pitzer enthalpy of vaporization deltaHv(T) [J/mol & kJ/mol]
py -m omdi_chem hvap water 373.15
```

### 4. Trebble–Bishnoi–Salim Cubic EOS Z-Factors (`eos`)
Computes analytical vapor, liquid, and spurious compressibility factors $Z$, molar volumes $V = ZRT/P$, reduced $(T_r, P_r)$, and all 3 complex Cardano roots.
```powershell
py -m omdi_chem eos propane 300 1000 --p-unit kPa
py -m omdi_chem eos methane 25 50 --t-unit C --p-unit bar
py -m omdi_chem eos water 500 2.6 --p-unit MPa
```

### 5. Dimensional-Analysis Unit Converter (`convert`, `decompose`)
Handles 162 units, 20 SI prefixes, arbitrary compound unit expressions, affine temperature scales (`C`/`F`/`K`/`R`), and electrical units (`C` Coulomb, `F` Farad).
```powershell
py -m omdi_chem convert 100 C F
py -m omdi_chem convert 1 atm psi
py -m omdi_chem convert 4.184 "kJ/(kg*K)" "Btu\th/(lbm*R)"
py -m omdi_chem convert 1 kWh MJ
py -m omdi_chem decompose "kJ/(mol*K)"
```

### 6. `[unit]`-Aware Expression Evaluator (`eval`)
Recursive-descent parser supporting `[unit]` literals, `-> target` / `in [target]` conversions, functions (`sqrt, abs, sin, cos, tan, exp, ln, log10`), and physical constants (`pi, e, R, Na, kB, h, c, g0`).
```powershell
py -m omdi_chem eval "100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])"
py -m omdi_chem eval "0.5 * 10[kg] * (12[m/s])^2 -> kJ"
py -m omdi_chem eval "1000[kg/m^3] * 2[m/s] * 5[cm] / 1[cP]"
py -m omdi_chem eval "-40[degC]" --to degF
```

## Direct Python Import

```python
import sys
sys.path.insert(0, r"D:\legacy\projects\chem-thermo\python")
import omdi_chem as oc

oc.molar_mass("CuSO4.5H2O")["molar_mass"]        # 249.685 g/mol
oc.vapor_pressure("water", 373.15)["P_atm"]      # ~1.000 atm
oc.tbs_z_factors("propane", 300.0, 1e6)          # 3 real roots (vapor/liquid/spurious)
oc.convert(100, "C", "F")                        # 212.0
oc.evaluate("100[kPa]*25[L]/(R*298.15[K])")      # Quantity(1.0085 mol)
```
