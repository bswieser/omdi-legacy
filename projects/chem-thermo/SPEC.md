# OMDI Chem-Thermo Technical Specification (`SPEC.md`)

## 1. Overview & Provenance

`chem-thermo` modernizes four legacy 1995–2000 Octavian Micro Development Inc. (OMDI) C/C++/Java scientific engineering libraries into clean JSON datasets, a Python package (`omdi_chem`), a browser/Node ES module (`web/engine.js`), and an interactive scientific web workbench (`web/index.html`):

| Legacy Module | Legacy Sources (`D:\legacy\turf\omdi\`) | Modernized Artifact |
|---|---|---|
| **OMDIPure** | `Excel/PureComponents/*.c`, `vpcoef.cpp`, `deltaHv.cpp`, `zfac.cpp`, `OMDIPure/VaporPressure.java` | `data/pure_components.json` (618 compounds), `omdi_chem/pure.py`, `web/engine.js` |
| **OMDIElem / MassCalc** | `OMDIElem/Atomic*.java`, `MassCalculator.java`, `Excel/OMDIElem/EParser.cpp` | `data/elements.json` (105 elements, 287 isotopes), `omdi_chem/elements.py`, `web/engine.js` |
| **OMDIUnit** | `OMDIUnit/UnitId.java`, `UnitManager.java`, `SIPrefix.java`, `OtherUnit.java`, `OtherWUnit.java`, `Excel/OMDIUnit/omdiunit.cpp` | `data/units.json` (162 units, 20 prefixes, 45 named quantities), `omdi_chem/units.py`, `web/engine.js` |
| **OMDIContent** | `OMDIContent/Rdp.java` | `omdi_chem/expr.py`, `web/engine.js` |

All legacy datasets are extracted programmatically via `scripts/extract_legacy_data.py` without modifying `D:\legacy\turf`.

---

## 2. Pure Component Correlations (Reid, Prausnitz & Poling, 4th ed.)

Universal gas constant matching `RPP.cpp`:
$$R = 8.31451\ \text{J}\cdot\text{mol}^{-1}\cdot\text{K}^{-1}$$
Unified atomic mass unit:
$$u = 1.6605402 \times 10^{-27}\ \text{kg}$$

### 2.1 Vapor Pressure Correlations (`vpcoef.cpp`)

Each compound carries an equation selector `vp_eqn_code` (`-1` none, `0` Wagner, `1` Frost-Kalkwarf-Thodos, `2` Antoine), coefficients $[A, B, C, D]$, and validity temperature range $[T_{\min}, T_{\max}]$ in K. Output is returned in Pascals (Pa), converted from bar via $\times 10^5$.

1. **Wagner Equation (`vp_eqn = "wagner"`, code `0`)** — RPP p. 212:
   Let $T_r = T / T_c$ and $\tau = 1 - T_r$ ($0 < T \le T_c$).
   $$\ln\left(\frac{P_{\text{vp}}}{P_c}\right) = \frac{A\tau + B\tau^{1.5} + C\tau^3 + D\tau^6}{T_r}$$
   $$P_{\text{vp}} = P_c \exp\!\left(\frac{A\tau + B\tau^{1.5} + C\tau^3 + D\tau^6}{T_r}\right)$$

2. **Frost–Kalkwarf–Thodos (FKT) Equation (`vp_eqn = "fkt"`, code `1`)** — RPP p. 215:
   Implicit relation for $P_{\text{bar}}$ solved via Picard fixed-point iteration starting at $P_0 = 1\ \text{bar}$ until $\left|\frac{P_{k+1} - P_k}{P_{k+1} + P_k}\right| < 10^{-8}$:
   $$\ln P_{\text{bar}} = A - \frac{B}{T} + C \ln T + \frac{D\, P_{\text{bar}}}{T^2}, \qquad P_{\text{Pa}} = 10^5 P_{\text{bar}}$$

3. **Antoine Equation (`vp_eqn = "antoine"`, code `2`)** — RPP p. 208:
   $$\ln P_{\text{bar}} = A - \frac{B}{T + C}, \qquad P_{\text{Pa}} = 10^5 \exp\!\left(A - \frac{B}{T + C}\right)$$

### 2.2 Ideal-Gas Molar Heat Capacity (`cpcoef.c`)

4-term cubic polynomial in $T$ [K], returning $C_p^\circ(T)$ in $\text{J}\cdot\text{mol}^{-1}\cdot\text{K}^{-1}$ (RPP p. 657):
$$C_p^\circ(T) = A + B\,T + C\,T^2 + D\,T^3$$

### 2.3 Enthalpy of Vaporization — Pitzer Correlation (`deltaHv.cpp`)

Acentric-factor corresponding-states correlation (RPP p. 220, recommended for $0.6 \le T_r \le 1.0$):
$$T_r = \frac{T}{T_c}, \qquad r = 1 - T_r$$
$$\frac{\Delta H_v}{R T_c} = 7.08\, r^{0.354} + 10.95\, \omega\, r^{0.456}$$
$$\Delta H_v = R T_c \left(7.08\, r^{0.354} + 10.95\, \omega\, r^{0.456}\right)\quad [\text{J}\cdot\text{mol}^{-1}]$$

### 2.4 Lee–Kesler Acentric Factor (`omega.c`)

With $\theta = T_b / T_c$ and $P_{c,\text{atm}} = 9.869233 \times 10^{-6}\, P_{c,\text{Pa}}$:
$$\alpha = -\ln(P_{c,\text{atm}}) - 5.92714 + \frac{6.09648}{\theta} + 1.28862\ln\theta - 0.169347\,\theta^6$$
$$\beta = 15.2518 - \frac{15.6875}{\theta} - 13.4721\ln\theta + 0.43577\,\theta^6$$
$$\omega_{\text{LK}} = \frac{\alpha}{\beta}$$

---

## 3. Trebble–Bishnoi–Salim (TBS) 4-Parameter Cubic EOS (`zfac.cpp`)

Given critical properties $(T_c\ [\text{K}],\ P_c\ [\text{Pa}],\ V_c\ [\text{m}^3/\text{mol}],\ M\ [\text{g/mol}],\ \omega)$ and state $(T\ [\text{K}],\ P\ [\text{Pa}])$:

1. **Critical & molecular parameters**:
   $$Z_c = \frac{P_c V_c}{R T_c}, \qquad \zeta = 1.063\, Z_c, \qquad q = \frac{R T_c}{P_c}, \qquad d = \frac{V_c}{3}, \qquad c = q(1 - 3\zeta)$$
   $$s_1 = \sqrt{27 d^4 q^2 - 32 d^2 q^4 + 144 d^2 q^4 \zeta - 108 d^2 q^4 \zeta^2 - 32 q^6 \zeta^3 + 108 q^6 \zeta^4}$$
   $$s_2 = \sqrt[3]{\frac{d^2 q}{2} - \frac{8 q^3}{27} + \frac{4 q^3 \zeta}{3} - q^3 \zeta^2 + \frac{s_1}{2\cdot 3^{3/2}}}$$
   $$s_3 = \sqrt[3]{27 d^2 q - 16 q^3 + 72 q^3 \zeta - 54 q^3 \zeta^2 + 3^{3/2} s_1}$$
   $$b = \frac{-q(2 - 3\zeta)}{3} + s_2 + \frac{2^{7/3} q^2 (1 - 3\zeta)}{3 s_3}$$

2. **Temperature-dependent attractive term**:
   $$p = \begin{cases} 0.475 + 2\omega & M \le 128 \\ 0.613 + 0.62\omega + 4.06\omega^2 & M > 128 \end{cases}$$
   $$m = 0.662 + 3.12\omega - 0.854\omega^2 + 9.3(Z_c - 0.3)$$
   $$a_c = P_c \left(2bc + b^2 + d^2 + q(b + c) + 3(\zeta q)^2\right)$$
   $$\alpha(T_r) = 1 + m\left(1 - \sqrt{T_r}\right) + p\left(\sqrt{0.7} - \sqrt{T_r}\right)\left(1 - \sqrt{T_r}\right), \qquad a = a_c\,\alpha(T_r)$$

3. **Dimensionless cubic equation in $Z = PV/(RT)$**:
   $$A = \frac{a P}{(RT)^2}, \quad B = \frac{b P}{RT}, \quad C = \frac{c P}{RT}, \quad D = \frac{d P}{RT}$$
   $$\beta = C - 1, \quad \gamma = A - B - C - B^2 - 2BC - D^2, \quad \delta = (BC + D^2)(B + 1) - AB$$
   $$Z^3 + \beta Z^2 + \gamma Z + \delta = 0$$

4. **Analytical Cardano root solver**:
   $$\varepsilon = \sqrt{4\gamma^3 - \gamma^2\beta^2 - 18\beta\gamma\delta + 27\delta^2 + 4\delta\beta^3}$$
   $$\eta = \sqrt[3]{\frac{\varepsilon\sqrt{3}}{18} + \frac{\beta\gamma}{6} - \frac{\delta}{2} - \frac{\beta^3}{27}}, \qquad \theta = \frac{\gamma - \beta^2/3}{3\eta}$$
   $$Z_1 = \eta - \theta - \frac{\beta}{3}, \qquad Z_{2,3} = \frac{-\eta + \theta}{2} - \frac{\beta}{3} \pm \frac{i\sqrt{3}}{2}(\eta + \theta)$$
   - When 3 real roots exist ($|\text{Im}(Z_k)| < 10^{-6}$): $Z_{\text{liquid}} = \min Z_k$, $Z_{\text{spurious}} = \text{median } Z_k$, $Z_{\text{vapor}} = \max Z_k$.
   - When 1 real root exists: assigned to supercritical/vapor ($T \ge T_c$ or $Z \ge Z_c$) or liquid ($Z < Z_c$).
   - Molar volume: $V = Z R T / P$.

---

## 4. Bit-Packed 7-SI-Dimension `UnitId` Algebra (`UnitId.java`, `omdiunit.cpp`)

Dimensions are represented as an 8-tuple $(L, M, T, I, \Theta, N, J, \text{angle})$ corresponding to base SI symbols $(\text{m}, \text{kg}, \text{s}, \text{A}, \text{K}, \text{mol}, \text{cd}, \text{rad})$.

The 7 SI base exponents pack into a legacy 32-bit two's-complement bitfield (`UnitId`):

| Dimension | Symbol | Bit Width | Bit Offset | Signed Range |
|---|---|---:|---:|---|
| Length (`L`) | `m` | 6 | 0 | $-32 \dots +31$ |
| Mass (`M`) | `kg` | 4 | 6 | $-8 \dots +7$ |
| Time (`T`) | `s` | 6 | 10 | $-32 \dots +31$ |
| Electric current (`I`) | `A` | 4 | 16 | $-8 \dots +7$ |
| Temperature (`Theta`) | `K` | 3 | 20 | $-4 \dots +3$ |
| Substance (`N`) | `mol` | 3 | 23 | $-4 \dots +3$ |
| Luminous intensity (`J`) | `cd` | 2 | 26 | $-2 \dots +1$ |
| User-defined (`USER`) | — | 2 | 28 | reserved |

### Compound Unit Expression Grammar

```ebnf
unit_expr  := mul_div ;
mul_div    := power ( ( '*' | '·' | '/' | implicit_ws ) power )* ;
power      := atom ( ( '^' | '**' ) signed_int )? ;
atom       := '(' mul_div ')' | '1' | atomic_sym ;
atomic_sym := prefix? base_unit_symbol ;
```

- **Prefixes**: All 20 SI prefixes (`Y` $10^{24}$ through `y` $10^{-24}$, with `u` as ASCII alias for `µ`), longest-match (`da` before `d`), permitted only on `prefixable` units. Mass base symbol `g` carries `to_si_factor = 1e-3`, so `kg` evaluates cleanly to $10^3 \times 10^{-3} = 1\ \text{kg}$.
- **Affine vs. Interval Temperatures**:
  - Standalone temperature units (`°C`/`C`/`degC`, `°F`/`F`/`degF`, `K`, `°R`/`R`/`degR`) with exponent `+1` use affine scale mapping:
    $$T_{\text{K}} = T_{^\circ\text{C}} + 273.15 = (T_{^\circ\text{F}} + 459.67)\cdot\frac{5}{9} = T_{^\circ\text{R}}\cdot\frac{5}{9}$$
  - When temperature appears inside a composite unit (e.g., `kJ/(mol*degC)` or `Btu/(lbm*R)`), it is treated purely as a linear interval ($\Delta^\circ\text{C} = 1\ \text{K}$, $\Delta^\circ\text{F} = \Delta^\circ\text{R} = \tfrac{5}{9}\ \text{K}$).
- **Contextual `C`/`F` Disambiguation**: `C` (Coulomb) and `F` (Farad) remain canonical SI electrical units; when `convert()` pairs `C`/`F`/`R` with a temperature scale (`K`, `°C`, `°F`, `°R`, `C`, `F`, `R`), they resolve to degrees Celsius/Fahrenheit/Rankine automatically.

---

## 5. Chemical Formula Grammar (`EParser.cpp`, `MassCalculator.java`)

```ebnf
formula   := segment ( ( '.' | '·' | '•' | '+' ) segment )* ;
segment   := int? group_item+ ;
group_item:= element int? | '(' group_item+ ')' int? | '[' group_item+ ']' int? | '{' group_item+ '}' int? ;
element   := [A-Z][a-z]? ;   (* any of 105 elements plus D, T *)
```

- Supports arbitrary nesting (`K3[Fe(CN)6]`, `Ca3(PO4)2`), hydrates/adducts (`CuSO4.5H2O`, `KAl(SO4)2·12H2O`), leading stoichiometry (`5H2O`), and hydrogen isotopes (`D2O`).

---

## 6. `[unit]`-Aware Recursive-Descent Expression Grammar (`Rdp.java`)

```ebnf
top        := add ( ( '->' | 'in' | 'as' | 'to' ) ( '[' unit_expr ']' | unit_expr ) )? ;
add        := mul ( ( '+' | '-' ) mul )* ;          (* requires identical dimensions *)
mul        := unary ( ( '*' | '/' ) unary )* ;      (* adds/subtracts dimension vectors *)
unary      := ( '+' | '-' ) unary | power ;         (* binds to scalar before affine [degC]/[degF] *)
power      := postfix ( ( '^' | '**' ) unary )? ;   (* exponent must be dimensionless *)
postfix    := primary ( '[' unit_expr ']' )* ;
primary    := NUMBER | '(' add ')' | IDENT '(' arg_list? ')' | IDENT ;
```

Built-in constants: `pi`, `e`, `R` ($8.314462618\ \text{J/(mol·K)}$), `Na`, `kB`, `h`, `c`, `g0`.  
Built-in functions: `sqrt`, `abs`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `exp`, `ln`, `log`, `log10`, `pow`, `min`, `max`.

---

## 7. Legacy Errata Identified & Corrected

During automated extraction from `D:\legacy\turf\omdi\`, several 1997–1999 bugs were caught and corrected:
1. **`OMDIPure/PureComponent.java`**: Defined `kR = 3.14158F` (pi typo); corrected to `8.31451` from `RPP.cpp`.
2. **`OMDIPure/VaporPressure.java`**: `mdEqn` had an off-by-one missing `-1` at index 0; extracted directly from the authoritative `Excel/PureComponents/vpcoef.cpp` (0 mismatches across 618 compounds).
3. **`Tb.c` / `Tc.c` for Helium-3 & Helium-4 (indices 46–47)**: Legacy sentinel returned `31.9`/`42.2` K and `33.1`/`51.9` K (missing `/10`); corrected to `3.19`/`4.22` K and `3.31`/`5.19` K.
4. **`OMDIElem/AtomicBoilingPOint.java` & `AtomicCrystalClass.java`**: Arrays had 104 explicit entries (relying on C zero-initialization for Z=105); explicitly padded to 105.
5. **`OMDIElem` SI unit scaling typos**: `AtomicDensity.java` (`*1e-8` for solids → raw values are directly `kg/m³`), `AtomicSpecificHeatCapacity.java` (`*1e-6` → raw values are directly `J/(kg·K)`), `AtomicThermalConductivity.java` (`*1e-2` → raw values are `W/(cm·K)`, so `*100` gives `W/(m·K)`), `AtomicElectroConductivity.java` (`*1e-8` → raw values are $10^8\ \text{S/m}$), `AtomicIonPotential.java` (`1.602177e-16` → raw values are milli-eV, stored cleanly as `ionization_ev`).
6. **`OMDIUnit` dimensional typos**: `SPECIFIC_VOLUME` (`MASS_SET(1)` → `MASS_SET(-1)`), `mho` (`TIME` → `CONDUCTANCE`), `/h` Planck constant (`POWER` → `ACTION` $\text{J}\cdot\text{s}$), `/F` Faraday constant (`TEMPERATURE` → `CHARGE/SUBSTANCE` $\text{C/mol}$).
