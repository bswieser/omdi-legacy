---
name: kinetql
description: Solve multicomponent aquatic chemical equilibrium, solid-phase saturation/precipitation switching, 1D/2D titration sweeps (PlotEquil), and coupled kinetic + fast-equilibrium DAE trajectories via the modernized KINETQL / JAVEQUIL Python CLI (`py -m kinetql`). Use whenever a user asks to compute aqueous speciation, pH/ligand titrations, mineral precipitation/dissolution envelopes, or chemical reaction kinetics coupled to fast acid-base/hydrolysis equilibria.
---

# KINETQL Aquatic Chemistry Solver Skill

Use this skill to run exact numerical aquatic chemistry calculations using the modernized **KINETQL / JAVEQUIL** engine located at `D:\legacy\projects\kinetql\python`.

## Invocation Pattern

Always set `PYTHONPATH=D:\legacy\projects\kinetql\python` and invoke `py -m kinetql <subcommand>`. All commands emit structured JSON to stdout.

```powershell
$env:PYTHONPATH = "D:\legacy\projects\kinetql\python"
py -m kinetql <command> [options]
```

## Available Subcommands

### 1. Inspect Built-In Presets (`presets`)

```powershell
py -m kinetql presets
py -m kinetql presets --show hg_cl_cysteine
```

Built-in presets:
- `hg_cl_cysteine`: 14-species Hg²⁺–Cl⁻–cysteine–H⁺ aquatic speciation (JAVEQUIL reference problem).
- `carbonate_ph`: Closed carbonate system ($C_T = 1\text{ mM}$, $\text{p}K_{a1} = 6.35$, $\text{p}K_{a2} = 10.33$).
- `fe_oh_precipitation`: Amorphous ferrihydrite $\text{Fe(OH)}_3\text{(s)}$ solid-phase saturation & amphoteric re-dissolution ($\log K_{\text{sp}} = -37.11$).
- `metal_ligand_kinetics`: Coupled slow metal–ligand complexation ($\text{M}^{2+} + \text{L}^{2-} \rightleftharpoons \text{ML}$) with fast hydrolysis and protonation at pH 7.

### 2. Single-Point Chemical Equilibrium & Solid-Phase Switching (`equil`)

```powershell
# Preset with optional overrides (--ph, --set-totc, --set-fixed)
py -m kinetql equil --preset fe_oh_precipitation --ph 7.0
py -m kinetql equil --preset hg_cl_cysteine --ph 5.5 --set-totc "Cl-=0.1"

# Custom tableau from a JSON file (or '-' for stdin, or --tableau-json '{...}')
py -m kinetql equil --tableau-file my_tableau.json --tol 1e-12
```

Key JSON output fields:
- `converged`, `mass_balance_residual`, `mass_action_residual`, `iterations`, `phase_switches`
- `species_names`, `species_conc`, `species_log10`
- `comp_names`, `comp_free`, `comp_total_input`, `comp_total_calc`
- `comp_types_final`, `comp_type_names_final`, `solid_precip`, `saturation_ratio`

### 3. 1D Titration / Parameter Sweep (`sweep`)

```powershell
py -m kinetql sweep --preset carbonate_ph --component H+ --mode pX --start 2 --stop 12 --points 51
py -m kinetql sweep --preset hg_cl_cysteine --component Cl- --mode log_totC --start -6 --stop -1 --points 26
```

Supported `--mode` values:
- `pX` (or `pH`): fixes free concentration at $10^{-\text{val}}$.
- `log_totC`: sets `tot_c` to $10^{\text{val}}$.
- `totC`: sets linear `tot_c` to `val`.
- `log_fixed`: fixes free concentration at $10^{\text{val}}$.
- `fixed`: fixes linear free concentration at `val`.

### 4. 2D Equilibrium Grid Sweep (`sweep2d` / `PlotEquil`)

```powershell
py -m kinetql sweep2d --preset hg_cl_cysteine `
  --component1 H+ --mode1 pX --start1 4 --stop1 10 --points1 7 `
  --component2 Cl- --mode2 log_totC --start2 -5 --stop2 -1 --points2 5
```

### 5. Coupled Kinetic + Fast-Equilibrium Simulation (`kinetics`)

```powershell
py -m kinetql kinetics --preset metal_ligand_kinetics --t-start 0 --t-end 200 --n-out 51 --eps 1e-8 --szck 0.5
```

Uses Crank-Nicolson substeps with Bulirsch-Stoer polynomial extrapolation and reaction-quotient (`Q/K`) step checking. Returns `times`, `species_conc`, `comp_free`, `comp_total`, `steps_accepted`, `steps_rejected`, and `converged`.

## Custom Tableau JSON Schema

When solving a user's custom chemical system, construct a JSON object with this schema and pass it via `--tableau-file` or `--tableau-json`:

```json
{
  "name": "custom_system",
  "components": [
    { "name": "H+", "tot_c": 0.0, "comp_type": 3, "c_fixed": 1e-7 },
    { "name": "Fe(OH)3(s)", "tot_c": 1e-4, "comp_type": 1, "c_fixed": 1.0 }
  ],
  "species": [
    { "name": "Fe3+", "stoich": [3, 1], "log_k": 4.89, "rn_pair": 0 },
    { "name": "H+", "stoich": [1, 0], "log_k": 0.0, "rn_pair": 0 },
    { "name": "OH-", "stoich": [-1, 0], "log_k": -14.0, "rn_pair": 0 }
  ]
}
```

### Tableau Rules
- **Component types (`comp_type`)**:
  - `0` (`TOTC`): solve by mass balance using `tot_c`.
  - `1` (`UNDERSATURATED`): max-concentration / solid-phase candidate (`c_fixed` = solubility limit or `1.0` for pure solid activity); switches to `SATURATED` if $X > c_{\text{fixed}}$.
  - `2` (`SATURATED`): starts fixed at `c_fixed`; precipitates $S = \text{tot\_c} - T_{\text{diss}}$; switches to `UNDERSATURATED` if $T_{\text{diss}} > \text{tot\_c}$.
  - `3` (`FIXED`): permanently fixed free concentration `c_fixed`.
- **Equilibrium species**: `rn_pair = 0`, `log_k = log10(K)` for formation from basis components: $\log_{10} C_i = \log_{10} K_i + \sum_j A_{i,j} \log_{10} X_j$.
- **Kinetic reactions**: add a pair of rows with `rn_pair = +r` (forward reactant orders, `log_k = log10(kf)`) and `rn_pair = -r` (reverse product orders, `log_k = log10(kb)`, or `null` / `-99` for an irreversible reaction with $k_b = 0$). Ensure kinetically distinct products are defined as separate basis components.

## Verification Checklist
- Confirm `converged: true` (or `all_converged: true` for sweeps).
- Verify `mass_balance_residual < 1e-10` and `mass_action_residual < 1e-10`.
- For solid-phase problems, report both dissolved species concentrations and `solid_precip` (mol/L) alongside `comp_type_names_final`.
- For kinetic runs, verify conserved total invariants across `comp_total` and compare final concentrations against thermodynamic equilibrium when appropriate.
