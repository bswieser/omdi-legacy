# OMDI Chem-Thermo Workbench

Modernized chemical thermodynamics, periodic table & isotope database, Trebble–Bishnoi–Salim (TBS) cubic equation of state solver, dimensional-analysis unit engine, and `[unit]`-aware expression calculator — extracted faithfully from the 1995–2000 OMDI C/C++/Java libraries.

## Project Structure

```text
D:\legacy\projects\chem-thermo\
├── SPEC.md                          # Complete mathematical & architectural specification
├── README.md                        # This guide
├── scripts/
│   └── extract_legacy_data.py       # Parser extracting JSON datasets from D:\legacy\turf\omdi
├── data/
│   ├── pure_components.json         # 618 Reid-Prausnitz-Poling compounds
│   ├── elements.json                # 105 elements + 287 natural isotopes
│   └── units.json                   # 162 units, 20 SI prefixes, 45 named quantities
├── python/
│   ├── omdi_chem/                   # Python package & JSON CLI
│   │   ├── elements.py              # Periodic table, isotopes, formula molar mass parser
│   │   ├── pure.py                  # RPP VP (Wagner/FKT/Antoine), Cp, ΔHv, TBS cubic EOS
│   │   ├── units.py                 # 7-SI-dim + angle unit engine, affine temperatures
│   │   ├── expr.py                  # [unit]-aware recursive-descent calculator
│   │   └── __main__.py              # CLI entry point (`py -m omdi_chem ...`)
│   └── tests/
│       └── test_chem_thermo.py      # Python unittest suite (15 tests)
├── web/
│   ├── engine.js                    # Zero-dependency ES module (browser & Node)
│   ├── index.html                   # Interactive 4-tab scientific workbench
│   ├── app.js                       # UI controller & SVG scientific plots
│   └── styles.css                   # Dark scientific theme
└── tests/
    └── engine.test.mjs              # Node test suite (`node --test`, 8 tests)
```

## Quick Start — Python CLI

Run from `D:\legacy\projects\chem-thermo\python` (or set `PYTHONPATH=D:\legacy\projects\chem-thermo\python`):

```powershell
$env:PYTHONPATH = "D:\legacy\projects\chem-thermo\python"

# Periodic table lookup & isotope breakdown
py -m omdi_chem element Fe
py -m omdi_chem element --family noble_gas

# Chemical formula molar mass & hydrate mass fraction
py -m omdi_chem mass CuSO4.5H2O
py -m omdi_chem mass CuSO4.5H2O --part 5H2O

# 618-compound RPP property bank & correlations
py -m omdi_chem compound water
py -m omdi_chem compound pentane --search
py -m omdi_chem vp water 373.15
py -m omdi_chem cp methane 298.15
py -m omdi_chem hvap water 373.15

# Trebble-Bishnoi-Salim cubic EOS compressibility factor Z
py -m omdi_chem eos propane 300 1000 --p-unit kPa

# Dimensional unit conversion & SI decomposition
py -m omdi_chem convert 100 C F
py -m omdi_chem convert 4.184 "kJ/(kg*K)" "Btu\th/(lbm*R)"
py -m omdi_chem decompose "kJ/(mol*K)"

# [unit]-aware recursive-descent expression calculator
py -m omdi_chem eval "100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])"
py -m omdi_chem eval "0.5 * 10[kg] * (12[m/s])^2 -> kJ"
```

## Quick Start — Web Workbench

Serve `D:\legacy\projects\chem-thermo` (or `D:\legacy`) over any static HTTP server so ES modules and `fetch('../data/*.json')` load cleanly:

```powershell
py -m http.server 8080 -d D:\legacy
# Open http://localhost:8080/projects/chem-thermo/web/index.html
```

Features 4 interactive tabs:
1. **Periodic Table & Molar Mass (`OMDIElem` / `MassCalc`)**: Full 105-element periodic grid colored by family, element property inspector + isotope abundance chart, and live formula molar-mass & B/A mass-fraction calculator.
2. **Pure Components & Thermo (`OMDIPure` / `Thermo Explorer`)**: Searchable 618-compound catalog, property card, interactive temperature slider, and SVG plots for Vapor Pressure $P_{\text{vp}}(T)$ (log/linear) and Ideal-Gas $C_p^\circ(T)$.
3. **TBS Cubic EOS Z-Factor (`TBS`)**: Analytical Cardano 3-root solver (Vapor, Liquid, Spurious Z + molar volumes) with live SVG $Z(P)$ isotherm sweep plot.
4. **Units & Expression Lab (`OMDIUnit` / `OMDIContent`)**: Compound unit converter, 7-SI-dimension + 32-bit `UnitId` inspector, searchable unit catalog, and live `[unit]` expression evaluator.

## Running Tests & Regenerating Data

```powershell
# Re-extract clean JSON datasets from read-only legacy sources
py D:\legacy\projects\chem-thermo\scripts\extract_legacy_data.py

# Python test suite
py -m unittest discover -s D:\legacy\projects\chem-thermo\python\tests -v

# JavaScript / Node test suite
node --test D:\legacy\projects\chem-thermo\tests\engine.test.mjs
```
