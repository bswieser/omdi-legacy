# KINETQL — Modernized Aquatic Chemical Equilibrium & Kinetics Engine

A modern Python + pure-JavaScript re-implementation of **KINETQL** and **JAVEQUIL** (R. J. Hudson & E. Giambalvo, University of Illinois at Urbana-Champaign, based on Morel & Hering's *Principles and Applications of Aquatic Chemistry* MICROQL tableau method).

## Capabilities

- **Multicomponent Chemical Equilibrium (`Equilibrium` / `SimpleEquil`)**: Globally convergent natural-log Newton-Raphson with LU linear solve and Armijo cubic/quadratic backtracking line search (`< 1e-12` mass-balance and mass-action residuals).
- **Solid-Phase Saturation & Precipitation Switching (`JAVEQUIL`)**: Automatic `UNDERSATURATED` ↔ `SATURATED` phase transitions (`0=TOTC`, `1=UNDERSATURATED`, `2=SATURATED`, `3=FIXED`) with exact precipitate mass balance.
- **1D & 2D Titration / Speciation Sweeps (`PlotEquil` / `eqtwo`)**: Warm-started sweeps across `pX`/`pH`, `log_totC`, `totC`, `log_fixed`, or `fixed` component grids.
- **Coupled Kinetic + Fast-Equilibrium DAE Integrator (`Kinetics` / `SimpleKin`)**: Symmetric Crank-Nicolson substeps with Bulirsch-Stoer Neville polynomial extrapolation (`rnPair` progress variables) and reaction-quotient (`Q/K`) adaptive step checking (`szchck`).
- **Interactive Web App**: Zero-build ES-module browser workbench with editable tableau grid, live pH slider, single-point speciation bar chart, interactive crosshair titration sweeps, kinetic trajectories with equilibrium overlays, and JSON export.

---

## Project Layout

```text
D:\legacy\projects\kinetql\
├── SPEC.md                     # Mathematical & algorithmic specification
├── README.md                   # This guide
├── python/
│   ├── kinetql/
│   │   ├── __init__.py         # Public API exports
│   │   ├── tableau.py          # Tableau, Component, Species, CompType, 4 built-in presets
│   │   ├── equilibrium.py      # Global Newton-Raphson + line search + solid-phase switching
│   │   ├── kinetics.py         # Crank-Nicolson + Bulirsch-Stoer + sizecheck DAE solver
│   │   ├── sweep.py            # 1D and 2D PlotEquil component sweeps
│   │   └── __main__.py         # JSON CLI (`py -m kinetql ...`)
│   └── tests/
│       └── test_kinetql.py     # Python unittest suite
├── web/
│   ├── index.html              # Interactive scientific web UI
│   ├── styles.css              # Dark-slate/teal styling
│   ├── app.js                  # Interactive tableau editor & SVG visualizations
│   └── solver.js               # Pure-JS ES module port of full solver + presets
└── tests/
    └── solver.test.mjs         # Node tests verifying JS solver & Python parity
```

---

## Quick Start

### 1. Python JSON CLI

Set `PYTHONPATH=D:\legacy\projects\kinetql\python` (or run from `D:\legacy\projects\kinetql\python`):

```powershell
$env:PYTHONPATH = "D:\legacy\projects\kinetql\python"

# List built-in presets
py -m kinetql presets

# Solve 14-species Hg2+-Cl--cysteine-H+ speciation at pH 8
py -m kinetql equil --preset hg_cl_cysteine

# Solve Fe(OH)3(s) precipitation at pH 7 (switches UNDERSATURATED -> SATURATED)
py -m kinetql equil --preset fe_oh_precipitation --ph 7.0

# Run a pH titration sweep from pH 1 to 13.5
py -m kinetql sweep --preset fe_oh_precipitation --component H+ --mode pX --start 1 --stop 13.5 --points 51

# Run a coupled kinetic + fast-equilibrium metal-ligand simulation
py -m kinetql kinetics --preset metal_ligand_kinetics --t-end 200 --n-out 41
```

### 2. Python Library API

```python
from kinetql import get_preset, solve_equilibrium, sweep_1d, solve_kinetics

# Single-point speciation
tab = get_preset("hg_cl_cysteine")
eq = solve_equilibrium(tab)
print("Hg(cys)2:", eq.species_dict()["Hg(cys)2"], "MB err:", eq.mass_balance_residual)

# Solid-phase precipitation sweep
fe_tab = get_preset("fe_oh_precipitation")
sw = sweep_1d(fe_tab, component="H+", mode="pX", start=1.0, stop=13.5, points=51)

# Coupled kinetic + fast-equilibrium integration
kin_tab = get_preset("metal_ligand_kinetics")
kin = solve_kinetics(kin_tab, t_start=0.0, t_end=200.0, n_out=81)
print("Final [ML]:", kin.final_species_dict()["ML"])
```

### 3. Interactive Web Demo

Serve `D:\legacy` (or `D:\legacy\projects\kinetql\web`) over HTTP (required for ES modules):

```powershell
py -m http.server 8000 --directory D:\legacy
```

Then open: `http://localhost:8000/projects/kinetql/web/index.html`

---

## Running Tests

### Python Test Suite (`unittest`)

```powershell
py -m unittest discover -s D:\legacy\projects\kinetql\python\tests -v
```

### JavaScript & Python-Parity Test Suite (`node --test`)

```powershell
node --test D:\legacy\projects\kinetql\tests\solver.test.mjs
```
