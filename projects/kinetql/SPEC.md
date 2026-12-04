# KINETQL Technical Specification

## 1. Provenance & Historical Lineage

KINETQL and JAVEQUIL were originally developed in the late 1990s by **Emily Giambalvo** and **Dr. Robert J. Hudson** (Department of Natural Resources and Environmental Sciences, University of Illinois at Urbana-Champaign; Java applet packaging by Octavian Micro Development Inc., 1998), implementing and extending the multicomponent aquatic equilibrium tableau method of:

> F. M. M. Morel and J. G. Hering, *Principles and Applications of Aquatic Chemistry*, Wiley-Interscience, 1993 (MICROQL formulation).

### Legacy Source Mapping (`D:\legacy\turf\Hudson` — read-only archival reference)

| Legacy Artifact | Role in Original System | Modernized Counterpart |
|---|---|---|
| `KINETQL/globaleqXL2.cpp`, `globaleqXL3.cpp`, `chemXL.cpp`, `lnsrchXL.cpp`, `ludcompXL.cpp`, `equilXL.cpp` | Excel XLL global Newton-Raphson equilibrium solver in log space with Armijo backtracking line search and zero-component sub-tableau pruning | `python/kinetql/equilibrium.py`, `web/solver.js` (`solve_equilibrium` / `solveEquilibrium`) |
| `java/sample1/Equil/IFace.jad`, `globaleq2.jad`, `Filler.jad`, `Equilibrium.jad` | JAVEQUIL Java 1.1 applet solid-phase saturation/precipitation switching (`UNDERSATURATED` <-> `SATURATED`) & initial guess heuristics | `python/kinetql/equilibrium.py`, `web/solver.js` (`CompType`, phase switching outer loop) |
| `java/sample1/sample1.jad`, `java/sample2/sample2.jad`, `eqone.html`, `eqtwo.html`, `javequil.html` | Interactive Java applets (single-point bar chart + titration range plot) and the 14-species Hg²⁺–Cl⁻–cysteine–H⁺ reference problem | `web/index.html`, `web/app.js`, `PRESETS["hg_cl_cysteine"]` |
| `KINETQL/cnXLLinterface2.cpp`, `cnstepXL.cpp`, `cnFancyXL2.cpp`, `pzextrXL.cpp`, `szchckXL.cpp`, `setupXL2.cpp` | Coupled kinetic + fast-equilibrium DAE solver using Crank-Nicolson substeps, Bulirsch-Stoer Neville polynomial extrapolation, `rnPair` mole-balance matrix `B`, and `Q/K` step checking | `python/kinetql/kinetics.py`, `web/solver.js` (`solve_kinetics` / `solveKinetics`, `sizecheck`) |
| `KINETQL/plotEquil.cpp`, `Tables.cpp` | 1D/2D component basis sweeps (`PlotEquil`) and Excel XLL exported function table (`Equilibrium`, `SimpleEquil`, `PlotEquil`, `Kinetics`, `SimpleKin`) | `python/kinetql/sweep.py` (`sweep_1d`, `sweep_2d`), `web/solver.js` (`sweep1D`, `sweep2D`) |

---

## 2. Mathematical Formulation (MICROQL / KINETQL Tableau)

### 2.1 Components, Species, Mass-Law Matrix `A`, and `logK`

Consider an aquatic chemical system defined by:
- $N$ basis **components** $X_1, \dots, X_N$ with free concentrations $X_j > 0$ (mol L⁻¹).
- $M_{\text{eq}}$ fast-equilibrium **species** $C_1, \dots, C_{M_{\text{eq}}}$ with stoichiometric mass-law matrix $A \in \mathbb{R}^{M_{\text{eq}} \times N}$ and base-10 stability constants $\log_{10} K_i$.

Every equilibrium species satisfies the **law of mass action**:
$$\log_{10} C_i = \log_{10} K_i + \sum_{j=1}^{N} A_{i,j} \log_{10} X_j, \qquad i = 1, \dots, M_{\text{eq}}$$
Equivalently, in natural-logarithm basis coordinates $u_j = \ln X_j$:
$$C_i(u) = \exp\!\left( \ln(10)\,\log_{10} K_i + \sum_{j=1}^{N} A_{i,j}\, u_j \right).$$

For every non-fixed mass-balance component $j \in \mathcal{A}$ (the $n_{\text{change}} = N - n_{\text{fix}}$ active components), the **mole-balance equation** is:
$$F_j(u) = \sum_{i=1}^{M_{\text{eq}}} A_{i,j}\, C_i(u) - T_j = 0,$$
where $T_j = \text{totC}_j$ is the total analytical concentration of component $j$. Fixed components ($j \notin \mathcal{A}$, count $n_{\text{fix}}$) hold $X_j = C_{\text{fixed},j}$ constant during the solve, and their implied analytical totals $T_{j,\text{calc}} = \sum_i A_{i,j} C_i$ are reported post-solve.

### 2.2 Component Constraint Types (JAVEQUIL Solid-Phase Saturation)

Following `eqone.html` and `eqtwo.html`, each component has an integer `comp_type` (`CompType`):

| Code | Name | Meaning |
|---|---|---|
| `0` | `TOTC` | Standard mass-balance component constrained by `tot_c`. |
| `1` | `UNDERSATURATED` | Max-concentration / solid-phase candidate (`c_fixed` = saturation limit $C_{\max}$). Starts in mass-balance mode; if solved $X_j > C_{\max}$, switches to `SATURATED`. |
| `2` | `SATURATED` | Active solid-phase / max-concentration constraint. Free activity held at $X_j = C_{\max}$; precipitated solid is $S_j = T_j - \sum_i A_{i,j} C_i \ge 0$. If $T_j / \sum_i A_{i,j} C_i < 1$ ($S_j < 0$, insufficient total mass to sustain saturation), switches back to `UNDERSATURATED`. |
| `3` | `FIXED` | Permanently fixed free concentration $X_j = C_{\text{fixed}}$ (e.g., fixed pH: $[H^+] = 10^{-\text{pH}}$, or fixed $p\text{CO}_2$). |

> **Historical note on `Filler.jad` vs `eqone.html`**: In `eqone.html`/`eqtwo.html`, the documented codes are `0=TOTC, 1=UNDERSATURATED, 2=SATURATED, 3=FIX`, whereas the decompiled `Filler.jad` internally mapped `1=FIXED, 2=UNDERSATURATED, 3=SATURATED`. The modernized KINETQL API adopts the documented `eqone.html` numbering (`0..3`) and also accepts case-insensitive string aliases (`"totc"`, `"undersaturated"`, `"saturated"`, `"fixed"`).

#### Solid-Phase Activity Representation
A mineral phase such as amorphous ferrihydrite $\text{Fe(OH)}_3\text{(s)} + 3\text{H}^+ \rightleftharpoons \text{Fe}^{3+} + 3\text{H}_2\text{O}$ ($\log {}^*K_{s0} = 4.89$, $\log K_{\text{sp}} = -37.11$) is represented cleanly by choosing $\text{Fe(OH)}_3\text{(s)}$ as a component with `tot_c = totFe`, `comp_type = UNDERSATURATED (1)`, and `c_fixed = 1.0` (unit pure-solid activity). Then the solved component value $X_{\text{solid}}$ is identically the saturation ratio $\Omega = \text{IAP}/K_{\text{sp}}$:
- $\Omega < 1$: undersaturated, $S = 0$, all Fe dissolved.
- $\Omega > 1$: solver switches component to `SATURATED`, pins $X_{\text{solid}} = 1.0$ ($\text{IAP} = K_{\text{sp}}$), and computes $S = T_{\text{Fe}} - T_{\text{Fe,diss}} > 0$.

---

## 3. Equilibrium Numerical Algorithm

### 3.1 Degenerate Zero-Component Elimination (`globaleqXL3`)
Before Newton iteration, any active component $j$ with $T_j = 0$ whose nonzero stoichiometric entries $A_{i,j}$ all share the same sign (cannot cancel via positive and negative contributions like $\text{H}^+$/$\text{OH}^-$) forces $X_j = 0$ and $C_i = 0$ for all species depending on $j$. Such components and species are pruned from the reduced Newton system and assigned exact zeros, preventing $\ln(0)$ singularities (essential for initial states of kinetic products with $T_{\text{ML}}(0) = 0$).

### 3.2 Globally Convergent Newton-Raphson in Natural-Log Space
For the reduced active vector $u_k = \ln X_k$, the exact analytical Jacobian is:
$$J_{j,k} = \frac{\partial F_j}{\partial u_k} = \sum_{i=1}^{M_{\text{eq}}} A_{i,j}\, A_{i,k}\, C_i(u) = \left(A_{\text{act}}^\top \operatorname{diag}(C)\, A_{\text{act}}\right)_{j,k}.$$
$J$ is symmetric positive semidefinite. At each Newton iteration:
1. Evaluate $C_i(u)$, residuals $F_j$, and per-component scale $s_j = \max\!\left(|T_j|, \max_i |A_{i,j} C_i|, 10^{-50}\right)$.
2. Check convergence: $\max_j |F_j| / s_j \le \text{tol}$ (default $\text{tol} = 10^{-12}$).
3. Solve $J\,\Delta u = -F$ via LU factorization with partial pivoting (with tiny Tikhonov diagonal regularization fallback if $J$ is nearly singular).
4. Minimize the scaled merit function $f(u) = \frac{1}{2}\sum_j (F_j(u) / s_j)^2$ with gradient $g = J^\top (F / s^2)$ using Armijo cubic/quadratic backtracking line search (`lnsrch`), capping the maximum step size to $2\ln(10)$ (two orders of magnitude in $X_j$ per step). Because $g^\top \Delta u = -2 f(u) < 0$, the Newton direction is guaranteed to be a descent direction.

> **Modernization improvement over `globaleqXL2.cpp`**: Legacy `globaleqXL2.cpp` took `log10(X)` for species evaluation while omitting the $\ln(10)$ chain-rule factor in $Z_{j,k} = \sum_i A_{i,j} A_{i,k} C_i$. Working directly in $u = \ln X$ makes $J$ exact and achieves quadratic convergence to machine precision ($\sim 10^{-14}$) in 5–15 iterations.

### 3.3 Solid-Phase Outer Switching Loop (`IFace.EqInterface`)
1. Solve equilibrium for the current partition of `TOTC`/`UNDERSATURATED` (active) vs `SATURATED`/`FIXED` (held fixed).
2. Identify the most negative precipitate among `SATURATED` components ($T_j / T_{j,\text{calc}} < 1 - \epsilon_{\text{sat}}$) and the most supersaturated `UNDERSATURATED` component ($X_j / C_{\max,j} > 1 + \epsilon_{\text{sat}}$).
3. Flip their phase states (with visited-state cycle detection) and re-solve until all inequalities hold simultaneously.

---

## 4. Coupled Kinetic + Fast-Equilibrium Solver (KINETQL DAE)

### 4.1 Reaction Progress Variables (`rnPair`) & Mole-Balance Matrix `B`
A kinetic tableau appends $n_E$ kinetic half-reaction rows to the bottom of the equilibrium species list (`rn_pair != 0`). Each reaction $r \in \{1, 2, \dots\}$ consists of a pair:
- Forward row $f$ (`rn_pair = +r`): reactant orders $A_{f,j}$, rate constant $k_f = 10^{\log K_f}$.
- Reverse row $b$ (`rn_pair = -r`): product orders $A_{b,j}$, rate constant $k_b = 10^{\log K_b}$ (or $k_b = 0$ when $\log K_b$ is `None` or $\le -99$, indicating an irreversible reaction; such rows are eliminated as in `setupXL2.elim`).

The **mole-balance matrix** $B$ (`setupXL2.createB`) equals $A$ on equilibrium rows ($i \le M_{\text{eq}}$) and stoichiometric net changes on kinetic rows:
$$B_{f,j} = A_{f,j} - A_{b,j}, \qquad B_{b,j} = A_{b,j} - A_{f,j}.$$
Thus the continuous differential-algebraic system (DAE) is:
$$\frac{d T_j}{dt} = -\sum_{k \in \text{kin}} B_{k,j}\, k_k \prod_{m=1}^{N} X_m^{A_{k,m}}, \qquad T_j(t) = \sum_{i=1}^{M_{\text{eq}}} A_{i,j}\, C_i(X(t)),$$
simultaneously evolving slow kinetic reactions while enforcing instantaneous fast chemical equilibria at every instant.

### 4.2 Symmetric Crank-Nicolson Substeps (`cnFancyXL2`)
Over a substep $\Delta t$ from $X^{(0)} = X(t)$ to $X = X(t + \Delta t)$, each reaction progress variable $\Delta E_k$ is discretized by the time-symmetric trapezoidal (Crank-Nicolson) rule:
$$\Delta E_k(X) = \frac{\Delta t}{2}\, k_k \left( \prod_{m} (X_m^{(0)})^{A_{k,m}} + \prod_{m} X_m^{A_{k,m}} \right),$$
yielding the nonlinear algebraic system in $u = \ln X$:
$$R_j(u) = \sum_{i=1}^{M_{\text{eq}}} A_{i,j}\, C_i(u) + \sum_{k \in \text{kin}} B_{k,j}\, \Delta E_k(u) - T_j(t) = 0, \qquad j \in \mathcal{A},$$
with exact Jacobian:
$$J_{j,m} = \sum_{i=1}^{M_{\text{eq}}} A_{i,j} A_{i,m} C_i(u) + \sum_{k \in \text{kin}} B_{k,j} A_{k,m} \left(\frac{\Delta t}{2}\, k_k \prod_{\ell} X_\ell^{A_{k,\ell}}\right).$$
Once solved, updated totals are $T_j(t + \Delta t) = \sum_{i=1}^{M_{\text{eq}}} A_{i,j} C_i(u)$, which strictly preserve all stoichiometric reaction invariants.

### 4.3 Bulirsch-Stoer Polynomial Extrapolation (`cnstepXL` + `pzextrXL`)
Because Crank-Nicolson is time-symmetric, its global truncation error admits an even power series in $(\Delta t)^2$. For a macro-step $H$, the integrator runs substeps $n_k \in \{2, 4, 6, 8, 10, 12, 14\}$ with $x_k = (H / n_k)^2$, extrapolating $T(t+H)$ to $x \to 0$ via Neville's polynomial algorithm (`pzextr`). Once the scaled error estimate satisfies $\max_j |\text{dy}_j| / (\text{yscal}_j \cdot \varepsilon) \le 1$, the fast-equilibrium solver re-equilibrates $X$ from the extrapolated $T(t+H)$, ensuring both high-order temporal accuracy and machine-precision mass-action / conservation compliance.

### 4.4 Reaction-Quotient Step-Size Check (`szchckXL`)
To prevent overshoot far from equilibrium, `sizecheck` estimates the maximum pseudo-first-order relaxation rate weighted by distance from equilibrium:
$$Q_r = \frac{\prod_{p} X_p^{A_{b,p}}}{\prod_{q} X_q^{A_{f,q}}}, \qquad K_r = \frac{k_{f,r}}{k_{b,r}}, \qquad \lambda_r = \begin{cases} k_{f,\text{pseudo}}\,|Q_r/K_r - 1|, & Q_r/K_r \le 1 \\ k_{b,\text{pseudo}}\,|K_r/Q_r - 1|, & Q_r/K_r > 1 \end{cases}$$
and caps the trial step by $h \le \text{szck} \cdot (\max_r \lambda_r + 10^{-30})^{-1}$.

> **Legacy bug fix in `szchckXL.cpp`**: In legacy `szchckXL.cpp` (lines 29–31 and 40–41), the inner pseudo-first-order loop mistakenly multiplied by `pow(X[j], A[i][j])` instead of indexing the other reactant/product `m`. The modernized Python and JS implementations index each co-reactant `m != b` properly (and include $a_b X_b^{a_b - 1}$ for higher-order terms).

---

## 5. Built-In Reference Presets

1. **`hg_cl_cysteine`** — 14-species $\text{Hg}^{2+}$–$\text{Cl}^-$–$\text{cys}^{2-}$–$\text{H}^+$ system from JAVEQUIL `sample1.jad` / `sample2.jad` ($\log K = [0, 7, 14.2, -4, -8, 3, 0, 10, 16, 17, 25, 0, -14, 0]$).
   - *Provenance note*: In the decompiled 1998 `sample1.jad` and `sample2.jad`, the `cys` column (`as6`) contained a 2-row shift typo placing `"1"` in rows 4 (`Hg(OH)2`) and 5 (`HgOHCl`). The modernized preset uses the chemically exact stoichiometry (`0` cysteine in `Hg(OH)2` and `HgOHCl`).
2. **`carbonate_ph`** — Closed carbonate system ($C_T = 10^{-3}$ M, $\text{p}K_{a1} = 6.35$, $\text{p}K_{a2} = 10.33$, $\log K_{\text{H}_2\text{CO}_3^*} = 16.68$, $\log K_{\text{HCO}_3^-} = 10.33$).
3. **`fe_oh_precipitation`** — Amorphous ferrihydrite $\text{Fe(OH)}_3\text{(s)}$ solid-phase saturation system ($T_{\text{Fe}} = 10^{-4}$ M, $\log {}^*K_{s0} = 4.89$, $\log K_{\text{sp}} = -37.11$) exhibiting both precipitation ($\text{pH} \approx 2.6\text{–}12.7$) and amphoteric re-dissolution via $\text{Fe(OH)}_4^-$ at high pH.
4. **`metal_ligand_kinetics`** — Coupled slow complexation ($\text{M}^{2+} + \text{L}^{2-} \rightleftharpoons \text{ML}$, $k_f = 10^5\,\text{M}^{-1}\text{s}^{-1}$, $k_b = 10^{-2}\,\text{s}^{-1}$, $\log K_{\text{eq}} = 7.0$) coupled to instantaneous metal hydrolysis ($\text{M}^{2+}$/$\text{MOH}^+$/$\text{M(OH)}_2$) and ligand protonation ($\text{L}^{2-}$/$\text{HL}^-$/$\text{H}_2\text{L}$) at pH 7.

---

## 6. API Summary

### Python (`python/kinetql/`)
- `Tableau`, `Component`, `Species`, `CompType`, `get_preset(name)`, `list_presets()`
- `solve_equilibrium(tableau, tol=1e-12, max_iter=100, max_phase_switches=20, initial_x=None) -> EquilibriumResult`
- `sweep_1d(tableau, component, mode="pX", start=..., stop=..., points=41, values=None, tol=1e-12) -> Sweep1DResult`
- `sweep_2d(tableau, component1, mode1, values1, component2, mode2, values2, tol=1e-12) -> Sweep2DResult`
- `solve_kinetics(tableau, t_start=0.0, t_end=100.0, time_out=None, n_out=51, eps=1e-8, szck=0.5, first_step=None, max_steps=5000, max_iter=60) -> KineticsResult`
- JSON CLI: `py -m kinetql {presets|equil|sweep|sweep2d|kinetics} ...`

### JavaScript ES Module (`web/solver.js`)
- `CompType`, `COMP_TYPE_NAMES`, `PRESETS`, `getPreset(name)`, `listPresets()`
- `solveEquilibrium(tableau, options)`
- `sweep1D(tableau, options)`, `sweep2D(tableau, options)`
- `solveKinetics(tableau, options)`, `computeKineticEquilibriumOverlay(tableau, tEnd)`, `sizecheck(reactions, X)`
