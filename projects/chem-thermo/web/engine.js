/**
 * OMDI Chem-Thermo JavaScript Engine (ES Module)
 *
 * Implements full parity with Python `omdi_chem`:
 *  - Periodic table (105 elements + 287 isotopes) & chemical formula molar-mass parser
 *  - Pure component thermodynamic bank (618 RPP compounds): Wagner / FKT / Antoine VP,
 *    4-term ideal-gas Cp, Pitzer deltaHv, Lee-Kesler omega, TBS cubic EOS Z-factor solver
 *  - Dimensional-analysis unit engine (7 SI dimensions + angle, 32-bit UnitId bitfield,
 *    compound unit parser, 20 SI prefixes, affine temperature scales)
 *  - [unit]-aware recursive-descent expression calculator (OMDIContent/Rdp)
 */

export const AMU_KG = 1.6605402e-27;
export const GAS_CONSTANT_R = 8.31451; // J/(mol*K) matching legacy RPP.cpp kR
export const PA_TO_ATM = 9.869233e-6;

export const BASE_SI_SYMBOLS = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd', 'rad'];
export const DIM_KEYS = ['L', 'M', 'T', 'I', 'Theta', 'N', 'J', 'angle'];
export const UNIT_ID_SPEC = [
  { dim: 'L', bits: 6, pos: 0 },
  { dim: 'M', bits: 4, pos: 6 },
  { dim: 'T', bits: 6, pos: 10 },
  { dim: 'I', bits: 4, pos: 16 },
  { dim: 'Theta', bits: 3, pos: 20 },
  { dim: 'N', bits: 3, pos: 23 },
  { dim: 'J', bits: 2, pos: 26 },
];

const SPECIAL_ISOTOPES = {
  D: { z: 1, symbol: 'D', name: 'deuterium', mass: 2.014102 },
  T: { z: 1, symbol: 'T', name: 'tritium', mass: 3.016049 },
};

const TEMP_SHORTHAND = { C: '°C', F: '°F', R: '°R' };

// ---------- Dimension helpers ----------

export function zeroDims() {
  return [0, 0, 0, 0, 0, 0, 0, 0];
}

export function dimsEqual(a, b) {
  for (let i = 0; i < 8; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isDimensionless(d) {
  return d.every((v) => v === 0);
}

export function mulDims(a, b) {
  return a.map((v, i) => v + b[i]);
}

export function divDims(a, b) {
  return a.map((v, i) => v - b[i]);
}

export function powDims(a, exp) {
  return a.map((v) => v * exp);
}

export function dimsToObject(d) {
  const obj = {};
  for (let i = 0; i < 8; i++) obj[DIM_KEYS[i]] = d[i];
  return obj;
}

export function packUnitId(dims) {
  let uid = 0;
  for (let i = 0; i < UNIT_ID_SPEC.length; i++) {
    const { bits, pos } = UNIT_ID_SPEC[i];
    const mask = (1 << bits) - 1;
    uid = (uid | (((dims[i] & mask) << pos))) >>> 0;
  }
  return uid;
}

export function formatSI(dims) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const e = dims[i];
    if (e === 0) continue;
    parts.push(e === 1 ? BASE_SI_SYMBOLS[i] : `${BASE_SI_SYMBOLS[i]}^${e}`);
  }
  return parts.length ? parts.join('*') : '1';
}

// ---------- Complex math helpers (for TBS cubic EOS) ----------

function cAdd(a, b) { return { re: a.re + b.re, im: a.im + b.im }; }
function cSub(a, b) { return { re: a.re - b.re, im: a.im - b.im }; }
function cMul(a, b) { return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }; }
function cDiv(a, b) {
  const den = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
}
function cAbs(a) { return Math.hypot(a.re, a.im); }
function cSqrtReal(x) {
  return x >= 0 ? { re: Math.sqrt(x), im: 0 } : { re: 0, im: Math.sqrt(-x) };
}
function cCbrt(z) {
  if (Math.abs(z.im) < 1e-15) return { re: Math.cbrt(z.re), im: 0 };
  const r = Math.hypot(z.re, z.im);
  const phi = Math.atan2(z.im, z.re);
  const cr = Math.cbrt(r);
  return { re: cr * Math.cos(phi / 3), im: cr * Math.sin(phi / 3) };
}

// ---------- Factory ----------

export function createEngine({ elementsData, pureData, unitsData }) {
  // === 1. Elements ===
  const elements = elementsData.elements;
  const elemBySymbol = new Map(elements.map((e) => [e.symbol, e]));
  const elemByName = new Map(elements.map((e) => [e.name.toLowerCase(), e]));
  const elemByZ = new Map(elements.map((e) => [e.z, e]));

  function getElement(query) {
    if (typeof query === 'number') {
      const e = elemByZ.get(query);
      if (!e) throw new Error(`Element atomic number out of range (1..105): ${query}`);
      return e;
    }
    const q = String(query ?? '').trim();
    if (!q) throw new Error('Empty element query');
    if (/^\d+$/.test(q)) {
      const e = elemByZ.get(Number(q));
      if (!e) throw new Error(`Element atomic number out of range (1..105): ${q}`);
      return e;
    }
    if (elemBySymbol.has(q)) return elemBySymbol.get(q);
    const ql = q.toLowerCase();
    for (const [sym, el] of elemBySymbol) {
      if (sym.toLowerCase() === ql) return el;
    }
    if (elemByName.has(ql)) return elemByName.get(ql);
    throw new Error(`Unknown element: ${query}`);
  }

  function listElements({ family, metalClass, state, period, group } = {}) {
    return elements.filter((e) => {
      if (family && e.family.toLowerCase() !== family.toLowerCase().replace(/\s+/g, '_')) return false;
      if (metalClass && e.metal_class.toLowerCase() !== metalClass.toLowerCase()) return false;
      if (state && e.state.toLowerCase() !== state.toLowerCase()) return false;
      if (period != null && e.period !== period) return false;
      if (group != null && e.group !== group) return false;
      return true;
    });
  }

  function getIsotopes(query) {
    return [...getElement(query).isotopes];
  }

  const MATCH_CLOSE = { '(': ')', '[': ']', '{': '}' };

  function tokenizeFormula(formula) {
    const tokens = [];
    let i = 0;
    while (i < formula.length) {
      const ch = formula[i];
      if (/\s/.test(ch)) { i++; continue; }
      if ('.·•+'.includes(ch)) { tokens.push(['sep', ch]); i++; continue; }
      if ('([{'.includes(ch)) { tokens.push(['open', ch]); i++; continue; }
      if (')]}'.includes(ch)) { tokens.push(['close', ch]); i++; continue; }
      if (/\d/.test(ch)) {
        let j = i;
        while (j < formula.length && /\d/.test(formula[j])) j++;
        tokens.push(['num', formula.slice(i, j)]);
        i = j;
        continue;
      }
      if (/[A-Z]/.test(ch)) {
        let j = i + 1;
        if (j < formula.length && /[a-z]/.test(formula[j])) j++;
        tokens.push(['elem', formula.slice(i, j)]);
        i = j;
        continue;
      }
      throw new Error(`Invalid character '${ch}' in chemical formula '${formula}'`);
    }
    return tokens;
  }

  function parseFormulaGroup(tokens, startPos, expectedClose) {
    const counts = {};
    let pos = startPos;
    while (pos < tokens.length) {
      const [kind, val] = tokens[pos];
      if (kind === 'sep') {
        if (expectedClose) throw new Error(`Unexpected hydrate separator '${val}' inside group`);
        break;
      }
      if (kind === 'close') {
        if (!expectedClose || val !== expectedClose) throw new Error(`Unmatched closing bracket '${val}'`);
        return [counts, pos + 1];
      }
      if (kind === 'open') {
        let sub;
        [sub, pos] = parseFormulaGroup(tokens, pos + 1, MATCH_CLOSE[val]);
        let mult = 1;
        if (pos < tokens.length && tokens[pos][0] === 'num') {
          mult = Number(tokens[pos][1]);
          pos++;
        }
        for (const [sym, cnt] of Object.entries(sub)) {
          counts[sym] = (counts[sym] || 0) + cnt * mult;
        }
      } else if (kind === 'elem') {
        pos++;
        let mult = 1;
        if (pos < tokens.length && tokens[pos][0] === 'num') {
          mult = Number(tokens[pos][1]);
          pos++;
        }
        counts[val] = (counts[val] || 0) + mult;
      } else {
        throw new Error(`Unexpected standalone number '${val}' in formula`);
      }
    }
    if (expectedClose) throw new Error(`Unclosed group; expected '${expectedClose}'`);
    return [counts, pos];
  }

  function parseFormula(formula) {
    if (!formula || !formula.trim()) throw new Error('Empty chemical formula');
    const tokens = tokenizeFormula(formula);
    if (!tokens.length) throw new Error('Empty chemical formula');

    const total = {};
    let pos = 0;
    while (pos < tokens.length) {
      let lead = 1;
      if (tokens[pos][0] === 'num') {
        lead = Number(tokens[pos][1]);
        pos++;
        if (pos >= tokens.length || tokens[pos][0] === 'sep') {
          throw new Error(`Stoichiometric coefficient ${lead} not followed by a formula`);
        }
      }
      let seg;
      [seg, pos] = parseFormulaGroup(tokens, pos, null);
      if (!Object.keys(seg).length) throw new Error(`Empty segment in formula '${formula}'`);
      for (const [sym, cnt] of Object.entries(seg)) {
        if (!elemBySymbol.has(sym) && !SPECIAL_ISOTOPES[sym]) {
          throw new Error(`Unknown element symbol '${sym}' in formula '${formula}'`);
        }
        total[sym] = (total[sym] || 0) + cnt * lead;
      }
      if (pos < tokens.length && tokens[pos][0] === 'sep') {
        pos++;
        if (pos >= tokens.length) throw new Error(`Trailing separator in formula '${formula}'`);
      }
    }
    return total;
  }

  function molarMass(formula) {
    const counts = parseFormula(formula);
    let totalMass = 0;
    const raw = [];
    for (const [sym, cnt] of Object.entries(counts)) {
      const info = elemBySymbol.get(sym) || SPECIAL_ISOTOPES[sym];
      const subtotal = info.mass * cnt;
      totalMass += subtotal;
      raw.push({
        symbol: sym,
        name: info.name,
        z: info.z,
        count: cnt,
        atomic_mass: info.mass,
        subtotal: Number(subtotal.toFixed(6)),
      });
    }
    const breakdown = raw.map((item) => ({
      ...item,
      mass_pct: totalMass > 0 ? Number(((item.subtotal / totalMass) * 100).toFixed(4)) : 0,
    }));
    return {
      formula: formula.trim(),
      molar_mass: Number(totalMass.toFixed(6)),
      unit: 'g/mol',
      mass_kg_per_molecule: totalMass * AMU_KG,
      counts,
      breakdown,
    };
  }

  function massFraction(partFormula, wholeFormula) {
    const part = molarMass(partFormula);
    const whole = molarMass(wholeFormula);
    const frac = whole.molar_mass > 0 ? part.molar_mass / whole.molar_mass : 0;
    return {
      part_formula: part.formula,
      whole_formula: whole.formula,
      part_mass: part.molar_mass,
      whole_mass: whole.molar_mass,
      mass_fraction: Number(frac.toFixed(6)),
      mass_pct: Number((frac * 100).toFixed(4)),
    };
  }

  // === 2. Pure Components & Thermo ===
  const compounds = pureData.compounds;
  const compById = new Map(compounds.map((c) => [c.id, c]));
  const compByName = new Map(compounds.map((c) => [c.name.toLowerCase(), c]));

  function searchCompounds(query = '', { limit = 25, vpEqn = null } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const scored = [];
    for (const c of compounds) {
      if (vpEqn && c.vp_eqn !== vpEqn) continue;
      if (!q) {
        scored.push([0, c.id, c]);
        continue;
      }
      const nl = c.name.toLowerCase();
      const fl = c.formula.toLowerCase();
      if (nl === q || fl === q) scored.push([0, c.id, c]);
      else if (nl.startsWith(q) || fl.startsWith(q)) scored.push([1, c.id, c]);
      else if (nl.includes(q) || fl.includes(q)) scored.push([2, c.id, c]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, limit).map((t) => t[2]);
  }

  function getCompound(query) {
    if (query && typeof query === 'object') return query;
    if (typeof query === 'number') {
      const c = compById.get(query);
      if (!c) throw new Error(`Compound ID out of range (0..617): ${query}`);
      return c;
    }
    const q = String(query ?? '').trim();
    if (!q) throw new Error('Empty compound query');
    if (/^\d+$/.test(q)) {
      const c = compById.get(Number(q));
      if (!c) throw new Error(`Compound ID out of range (0..617): ${q}`);
      return c;
    }
    const ql = q.toLowerCase();
    if (compByName.has(ql)) return compByName.get(ql);
    for (const c of compounds) if (c.formula === q) return c;
    for (const c of compounds) if (c.formula.toLowerCase() === ql) return c;
    const matches = searchCompounds(q, { limit: 5 });
    if (matches.length) return matches[0];
    throw new Error(`Compound not found: ${query}`);
  }

  function vaporPressure(compound, T, { checkRange = false } = {}) {
    const comp = getCompound(compound);
    const eqn = comp.vp_eqn;
    const coefs = comp.vp_coefs;
    if (!eqn || !coefs) throw new Error(`No vapor pressure correlation available for '${comp.name}'`);
    const tmin = comp.vp_tmin;
    const tmax = comp.vp_tmax;
    const inRange = (tmin == null || T >= tmin) && (tmax == null || T <= tmax);
    if (checkRange && !inRange) {
      throw new Error(`T=${T} K outside [${tmin}, ${tmax}] K for ${comp.name}`);
    }
    let pPa;
    if (eqn === 'wagner') {
      if (T <= 0 || T > comp.Tc) throw new Error(`Temperature ${T} K must satisfy 0 < T <= Tc (${comp.Tc} K)`);
      const [a, b, c, d] = coefs;
      const Tr = T / comp.Tc;
      const tau = 1 - Tr;
      const exponent = (a * tau + b * Math.pow(tau, 1.5) + c * Math.pow(tau, 3) + d * Math.pow(tau, 6)) / Tr;
      pPa = comp.Pc * Math.exp(exponent);
    } else if (eqn === 'antoine') {
      const [a, b, c] = coefs;
      const denom = T + c;
      if (denom <= 0) throw new Error(`Invalid temperature ${T} K for Antoine denominator`);
      pPa = Math.exp(a - b / denom) * 1e5;
    } else if (eqn === 'fkt') {
      if (T <= 0) throw new Error(`Temperature must be positive (got ${T} K)`);
      const [a, b, c, d] = coefs;
      let p0 = 1.0;
      const base = a - b / T + c * Math.log(T);
      const t2 = T * T;
      let converged = false;
      for (let i = 0; i < 200; i++) {
        const arg = base + (d * p0) / t2;
        if (arg > 700) throw new Error(`FKT diverged at T=${T} K`);
        const p1 = Math.exp(arg);
        if (Math.abs((p1 - p0) / (p1 + p0)) < 1e-8) {
          pPa = 0.5 * (p1 + p0) * 1e5;
          converged = true;
          break;
        }
        p0 = Math.abs(p1 - p0) < 10 * Math.max(p0, 1) ? p1 : 0.5 * (p0 + p1);
      }
      if (!converged) throw new Error(`FKT did not converge at T=${T} K`);
    } else {
      throw new Error(`Unsupported vapor pressure equation: ${eqn}`);
    }
    return {
      compound: comp.name,
      formula: comp.formula,
      T_k: T,
      equation: eqn,
      P_pa: pPa,
      P_kpa: pPa / 1e3,
      P_bar: pPa / 1e5,
      P_atm: pPa / 101325.0,
      tmin_k: tmin,
      tmax_k: tmax,
      in_range: inRange,
    };
  }

  function heatCapacity(compound, T) {
    const comp = getCompound(compound);
    const coefs = comp.cp_coefs;
    if (!coefs) throw new Error(`No heat capacity coefficients for '${comp.name}'`);
    const [a, b, c, d] = coefs;
    const cp = a + b * T + c * T * T + d * T * T * T;
    return {
      compound: comp.name,
      formula: comp.formula,
      T_k: T,
      Cp_j_mol_k: cp,
      unit: 'J/(mol*K)',
      coefs,
    };
  }

  function enthalpyVaporization(compound, T) {
    const comp = getCompound(compound);
    const { Tc, omega } = comp;
    if (Tc == null || omega == null) throw new Error(`Missing Tc or omega for '${comp.name}'`);
    const Tr = T / Tc;
    if (Tr >= 1.0) throw new Error(`T=${T} K >= Tc=${Tc} K (supercritical)`);
    if (Tr <= 0.0) throw new Error(`Temperature must be positive`);
    const r = 1.0 - Tr;
    const hvOverRTc = 7.08 * Math.pow(r, 0.354) + 10.95 * omega * Math.pow(r, 0.456);
    const dhvJ = hvOverRTc * GAS_CONSTANT_R * Tc;
    return {
      compound: comp.name,
      formula: comp.formula,
      T_k: T,
      Tr,
      deltaHv_j_mol: dhvJ,
      deltaHv_kj_mol: dhvJ / 1e3,
      unit: 'J/mol',
      in_recommended_range: Tr >= 0.6 && Tr <= 1.0,
    };
  }

  function lkAcentricFactor(compound) {
    const comp = getCompound(compound);
    const { Tb, Tc, Pc } = comp;
    if (!(Tb && Tc && Pc)) throw new Error(`Missing Tb, Tc, or Pc for '${comp.name}'`);
    const theta = Tb / Tc;
    const alpha = -Math.log(PA_TO_ATM * Pc) - 5.92714 + 6.09648 / theta + 1.28862 * Math.log(theta) - 0.169347 * Math.pow(theta, 6);
    const beta = 15.2518 - 15.6875 / theta - 13.4721 * Math.log(theta) + 0.43577 * Math.pow(theta, 6);
    return alpha / beta;
  }

  function tbsZFactorsRaw(Tc, PcPa, VcM3Mol, MgMol, omega, T, PPa) {
    if (T <= 0 || PPa <= 0) throw new Error('Temperature and pressure must be positive');
    if (Tc <= 0 || PcPa <= 0 || VcM3Mol <= 0) throw new Error('Critical properties must be positive');
    const R = GAS_CONSTANT_R;
    const Zc = (VcM3Mol * PcPa) / (Tc * R);
    const zeta = 1.063 * Zc;
    const q = (R * Tc) / PcPa;
    const d = VcM3Mol / 3.0;
    const c = q * (1.0 - 3.0 * zeta);

    const insideS1 =
      27 * Math.pow(d, 4) * q * q -
      32 * d * d * Math.pow(q, 4) +
      144 * d * d * Math.pow(q, 4) * zeta -
      108 * d * d * Math.pow(q, 4) * zeta * zeta -
      32 * Math.pow(q, 6) * Math.pow(zeta, 3) +
      108 * Math.pow(q, 6) * Math.pow(zeta, 4);
    const s1 = Math.sqrt(Math.max(0, insideS1));

    const s2 = Math.cbrt(
      (d * d * q) / 2 -
      (8 * Math.pow(q, 3)) / 27 +
      (4 * Math.pow(q, 3) * zeta) / 3 -
      Math.pow(q, 3) * zeta * zeta +
      s1 / (2 * Math.pow(3, 1.5))
    );
    const s3 = Math.cbrt(
      27 * d * d * q -
      16 * Math.pow(q, 3) +
      72 * Math.pow(q, 3) * zeta -
      54 * Math.pow(q, 3) * zeta * zeta +
      Math.pow(3, 1.5) * s1
    );

    const b = (-q * (2 - 3 * zeta)) / 3 + s2 + (Math.pow(2, 7 / 3) * q * q * (1 - 3 * zeta)) / (3 * s3);
    const pParam = MgMol <= 128 ? 0.475 + 2 * omega : 0.613 + 0.62 * omega + 4.06 * omega * omega;
    const mParam = 0.662 + 3.12 * omega - 0.854 * omega * omega + 9.3 * (Zc - 0.3);

    const ac = PcPa * (2 * b * c + b * b + d * d + q * (b + c) + 3 * Math.pow(zeta * q, 2));
    const Tr = T / Tc;
    const sqTr = Math.sqrt(Tr);
    const alpha = 1 + mParam * (1 - sqTr) + pParam * (Math.sqrt(0.7) - sqTr) * (1 - sqTr);
    const a = ac * alpha;

    const A = (a * PPa) / Math.pow(R * T, 2);
    const B = (b * PPa) / (R * T);
    const C = (c * PPa) / (R * T);
    const D = (d * PPa) / (R * T);

    const beta = C - 1;
    const gamma = A - B - C - B * B - 2 * B * C - D * D;
    const delta = (B * C + D * D) * (B + 1) - A * B;

    const sqr3 = Math.sqrt(3);
    const discInside =
      4 * Math.pow(gamma, 3) -
      Math.pow(gamma * beta, 2) -
      18 * beta * gamma * delta +
      27 * delta * delta +
      4 * delta * Math.pow(beta, 3);
    const epsilon = cSqrtReal(discInside);
    const etaInside = (beta * gamma) / 6 - delta / 2 - Math.pow(beta, 3) / 27;
    let eta = cCbrt({ re: (epsilon.re * sqr3) / 18 + etaInside, im: (epsilon.im * sqr3) / 18 });

    let roots;
    if (cAbs(eta) < 1e-14) {
      const pDep = gamma - (beta * beta) / 3;
      const qDep = (2 * Math.pow(beta, 3)) / 27 - (beta * gamma) / 3 + delta;
      if (Math.abs(pDep) < 1e-14) {
        const r0 = { re: -Math.cbrt(qDep) - beta / 3, im: 0 };
        roots = [r0, r0, r0];
      } else {
        eta = cCbrt({ re: (-epsilon.re * sqr3) / 18 + etaInside, im: (-epsilon.im * sqr3) / 18 });
        const theta = cDiv({ re: pDep, im: 0 }, { re: 3 * eta.re, im: 3 * eta.im });
        roots = computeCardanoRoots(beta, eta, theta, sqr3);
      }
    } else {
      const theta = cDiv({ re: gamma - (beta * beta) / 3, im: 0 }, { re: 3 * eta.re, im: 3 * eta.im });
      roots = computeCardanoRoots(beta, eta, theta, sqr3);
    }

    const realRoots = roots.filter((r) => Math.abs(r.im) < 1e-6).map((r) => r.re).sort((x, y) => x - y);
    const physReal = realRoots.filter((r) => r > B && r > 0);

    let zVapor = null;
    let zLiquid = null;
    let zSpurious = null;
    let phase;
    if (realRoots.length === 3) {
      zLiquid = realRoots[0];
      zSpurious = realRoots[1];
      zVapor = realRoots[2];
      phase = 'two-phase / three real roots';
    } else if (realRoots.length === 1) {
      const r0 = realRoots[0];
      if (T >= Tc) {
        zVapor = r0;
        phase = 'supercritical';
      } else if (r0 >= Zc) {
        zVapor = r0;
        phase = 'vapor';
      } else {
        zLiquid = r0;
        phase = 'liquid';
      }
    } else {
      zVapor = realRoots.length ? realRoots[realRoots.length - 1] : null;
      zLiquid = realRoots.length > 1 ? realRoots[0] : null;
      phase = 'critical / degenerate';
    }

    return {
      T_k: T,
      P_pa: PPa,
      P_kpa: PPa / 1e3,
      Tr,
      Pr: PPa / PcPa,
      phase,
      Z_vapor: zVapor,
      Z_liquid: zLiquid,
      Z_spurious: zSpurious,
      real_roots: realRoots,
      physical_real_roots: physReal,
      roots,
      V_vapor_m3_mol: zVapor != null ? (zVapor * R * T) / PPa : null,
      V_liquid_m3_mol: zLiquid != null ? (zLiquid * R * T) / PPa : null,
      eos_params: { Zc, zeta, A, B, C, D, beta, gamma, delta },
    };
  }

  function computeCardanoRoots(beta, eta, theta, sqr3) {
    const b3 = beta / 3;
    const z1 = { re: eta.re - theta.re - b3, im: eta.im - theta.im };
    const halfDiff = { re: (-eta.re + theta.re) / 2 - b3, im: (-eta.im + theta.im) / 2 };
    const sum = cAdd(eta, theta);
    const imagTerm = cMul({ re: 0, im: sqr3 / 2 }, sum);
    const z2 = cAdd(halfDiff, imagTerm);
    const z3 = cSub(halfDiff, imagTerm);
    return [z1, z2, z3];
  }

  function tbsZFactors(compound, T, PPa) {
    const comp = getCompound(compound);
    for (const f of ['Tc', 'Pc', 'Vc', 'mass', 'omega']) {
      if (comp[f] == null) throw new Error(`Compound '${comp.name}' missing required property '${f}'`);
    }
    const res = tbsZFactorsRaw(comp.Tc, comp.Pc, comp.Vc, comp.mass, comp.omega, T, PPa);
    return { compound: comp.name, formula: comp.formula, ...res };
  }

  // === 3. Dimensional-Analysis Unit Engine ===
  const allUnits = unitsData.units;
  const unitBySym = new Map();
  for (const u of allUnits) {
    unitBySym.set(u.symbol, u);
    for (const alias of u.aliases || []) {
      if (!unitBySym.has(alias)) unitBySym.set(alias, u);
    }
  }
  const prefixes = [];
  for (const p of unitsData.prefixes) {
    prefixes.push({ symbol: p.symbol, factor: Number(p.factor), name: p.name });
    for (const a of p.aliases || []) {
      prefixes.push({ symbol: a, factor: Number(p.factor), name: p.name });
    }
  }
  prefixes.sort((a, b) => b.symbol.length - a.symbol.length);

  const quantitiesByDim = new Map();
  for (const q of unitsData.quantities) {
    const key = q.dims.join(',');
    if (!quantitiesByDim.has(key)) quantitiesByDim.set(key, q);
  }

  function resolveAtomicUnit(token) {
    if (unitBySym.has(token)) {
      const u = unitBySym.get(token);
      return { unit: u, factor: Number(u.to_si_factor), hasPrefix: false };
    }
    for (const p of prefixes) {
      if (token.startsWith(p.symbol) && token.length > p.symbol.length) {
        const rest = token.slice(p.symbol.length);
        if (unitBySym.has(rest)) {
          const u = unitBySym.get(rest);
          if (u.prefixable) {
            return { unit: u, factor: p.factor * Number(u.to_si_factor), hasPrefix: true };
          }
        }
      }
    }
    throw new Error(`Unknown unit symbol: '${token}'`);
  }

  function looksLikeLegacyConstant(expr, pos) {
    let j = pos + 1;
    while (j < expr.length && !' \t\n()*^/·•'.includes(expr[j])) j++;
    return unitBySym.has(expr.slice(pos, j));
  }

  function tokenizeUnit(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) { i++; continue; }
      if ('()*'.includes(ch)) {
        if (ch === '*' && expr[i + 1] === '*') { tokens.push(['^', '**']); i += 2; continue; }
        tokens.push([ch, ch]);
        i++;
        continue;
      }
      if ('·•'.includes(ch)) { tokens.push(['*', ch]); i++; continue; }
      if (ch === '^') { tokens.push(['^', '^']); i++; continue; }
      if (ch === '/' && !((i === 0 || '(* '.includes(expr[i - 1])) && looksLikeLegacyConstant(expr, i))) {
        tokens.push(['/', '/']);
        i++;
        continue;
      }
      if (tokens.length && tokens[tokens.length - 1][0] === '^' && ('+-'.includes(ch) || /\d/.test(ch))) {
        let j = i;
        if ('+-'.includes(expr[j])) j++;
        while (j < expr.length && /\d/.test(expr[j])) j++;
        tokens.push(['INT', expr.slice(i, j)]);
        i = j;
        continue;
      }
      if (ch === '1' && (i + 1 === expr.length || ' */^()·•'.includes(expr[i + 1]))) {
        tokens.push(['ONE', '1']);
        i++;
        continue;
      }
      let j = i;
      if (ch === '/') j++;
      while (j < expr.length && !' \t\n()*^/·•'.includes(expr[j])) j++;
      tokens.push(['SYM', expr.slice(i, j)]);
      i = j;
    }
    return tokens;
  }

  const unitCache = new Map();

  function parseUnit(expr) {
    const s = String(expr ?? '').trim();
    if (!s || s === '1') {
      return {
        expr: '1',
        dims: zeroDims(),
        factor: 1,
        offset: 0,
        isSI: true,
        isAffineTemperature: false,
        toSI: (v) => v,
        fromSI: (v) => v,
      };
    }
    if (unitCache.has(s)) return unitCache.get(s);

    const tokens = tokenizeUnit(s);
    let pos = 0;
    const peek = () => (pos < tokens.length ? tokens[pos] : null);
    const consume = (exp) => {
      const t = peek();
      if (!t) throw new Error(`Unexpected end of unit expression '${s}'`);
      if (exp && t[0] !== exp) throw new Error(`Expected '${exp}', got '${t[1]}' in '${s}'`);
      pos++;
      return t;
    };

    function parseAtom() {
      const t = peek();
      if (!t) throw new Error(`Unexpected end of unit expression '${s}'`);
      if (t[0] === '(') {
        consume('(');
        const r = parseMulDiv();
        consume(')');
        return r;
      }
      if (t[0] === 'ONE') {
        consume('ONE');
        return { dims: zeroDims(), factor: 1, isSI: true, items: [] };
      }
      if (t[0] === 'SYM') {
        const [, sym] = consume('SYM');
        const { unit, factor, hasPrefix } = resolveAtomicUnit(sym);
        return { dims: [...unit.dims], factor, isSI: Boolean(unit.is_si), items: [[unit, 1, hasPrefix]] };
      }
      throw new Error(`Unexpected token '${t[1]}' in unit expression '${s}'`);
    }

    function parsePow() {
      let r = parseAtom();
      if (peek() && peek()[0] === '^') {
        consume('^');
        const exp = Number(consume('INT')[1]);
        r = {
          dims: powDims(r.dims, exp),
          factor: Math.pow(r.factor, exp),
          isSI: r.isSI,
          items: r.items.map(([u, e, hp]) => [u, e * exp, hp]),
        };
      }
      return r;
    }

    function parseMulDiv() {
      let r = parsePow();
      while (peek() && peek()[0] !== ')') {
        const t = peek();
        if (t[0] === '*') {
          consume('*');
          const r2 = parsePow();
          r = { dims: mulDims(r.dims, r2.dims), factor: r.factor * r2.factor, isSI: r.isSI && r2.isSI, items: [...r.items, ...r2.items] };
        } else if (t[0] === '/') {
          consume('/');
          const r2 = parsePow();
          r = {
            dims: divDims(r.dims, r2.dims),
            factor: r.factor / r2.factor,
            isSI: r.isSI && r2.isSI,
            items: [...r.items, ...r2.items.map(([u, e, hp]) => [u, -e, hp])],
          };
        } else if (t[0] === 'SYM' || t[0] === '(') {
          const r2 = parsePow();
          r = { dims: mulDims(r.dims, r2.dims), factor: r.factor * r2.factor, isSI: r.isSI && r2.isSI, items: [...r.items, ...r2.items] };
        } else {
          break;
        }
      }
      return r;
    }

    const parsed = parseMulDiv();
    if (peek()) throw new Error(`Unexpected trailing token '${peek()[1]}' in '${s}'`);

    let isAffine = false;
    let offset = 0;
    if (parsed.items.length === 1) {
      const [u, exp, hasPrefix] = parsed.items[0];
      if (exp === 1 && !hasPrefix && u.to_si_offset !== 0) {
        isAffine = true;
        offset = Number(u.to_si_offset);
      }
    }

    const res = {
      expr: s,
      dims: parsed.dims,
      factor: parsed.factor,
      offset,
      isSI: parsed.isSI,
      isAffineTemperature: isAffine,
      toSI: (v) => (isAffine ? v * parsed.factor + offset : v * parsed.factor),
      fromSI: (v) => (isAffine ? (v - offset) / parsed.factor : v / parsed.factor),
    };
    unitCache.set(s, res);
    return res;
  }

  function disambiguatePair(fromUnit, toUnit) {
    const fStr = String(fromUnit).trim();
    const tStr = String(toUnit).trim();
    const uFrom = parseUnit(fStr);
    const uTo = parseUnit(tStr);
    if (dimsEqual(uFrom.dims, uTo.dims)) return [uFrom, uTo];

    if (TEMP_SHORTHAND[fStr] || TEMP_SHORTHAND[tStr]) {
      const uFromT = parseUnit(TEMP_SHORTHAND[fStr] || fStr);
      const uToT = parseUnit(TEMP_SHORTHAND[tStr] || tStr);
      if (dimsEqual(uFromT.dims, uToT.dims)) return [uFromT, uToT];
    }
    return [uFrom, uTo];
  }

  function isCompatible(fromUnit, toUnit) {
    const [u1, u2] = disambiguatePair(fromUnit, toUnit);
    return dimsEqual(u1.dims, u2.dims);
  }

  function convert(value, fromUnit, toUnit) {
    const [uFrom, uTo] = disambiguatePair(fromUnit, toUnit);
    if (!dimsEqual(uFrom.dims, uTo.dims)) {
      throw new Error(`Incompatible units: '${fromUnit}' (${formatSI(uFrom.dims)}) vs '${toUnit}' (${formatSI(uTo.dims)})`);
    }
    return uTo.fromSI(uFrom.toSI(Number(value)));
  }

  function decomposeToSI(unitStr, { temperatureShorthand = false } = {}) {
    let s = String(unitStr).trim();
    if (temperatureShorthand && TEMP_SHORTHAND[s]) s = TEMP_SHORTHAND[s];
    const pu = parseUnit(s);
    const qInfo = quantitiesByDim.get(pu.dims.join(',')) || null;
    const uid = packUnitId(pu.dims);
    return {
      input: unitStr,
      si_unit: formatSI(pu.dims),
      dims: dimsToObject(pu.dims),
      dim_vector: [...pu.dims],
      unit_id: uid,
      unit_id_hex: '0x' + uid.toString(16).toUpperCase().padStart(8, '0'),
      factor_to_si: pu.factor,
      offset_to_si: pu.offset,
      is_si: pu.isSI,
      is_affine_temperature: pu.isAffineTemperature,
      quantity: qInfo ? qInfo.what : null,
      quantity_name: qInfo ? qInfo.name : null,
      si_symbol: qInfo ? qInfo.symbol || null : null,
    };
  }

  function listUnits(category = null) {
    return category ? allUnits.filter((u) => u.category === category) : [...allUnits];
  }

  // === 4. [unit]-Aware Recursive-Descent Expression Evaluator ===
  const BUILTINS = {
    pi: { siValue: Math.PI, dims: zeroDims() },
    e: { siValue: Math.E, dims: zeroDims() },
    R: { siValue: 8.314462618, dims: parseUnit('J/(mol*K)').dims },
    Na: { siValue: 6.02214076e23, dims: parseUnit('1/mol').dims },
    kB: { siValue: 1.380649e-23, dims: parseUnit('J/K').dims },
    h: { siValue: 6.62607015e-34, dims: parseUnit('J*s').dims },
    c: { siValue: 299792458.0, dims: parseUnit('m/s').dims },
    g0: { siValue: 9.80665, dims: parseUnit('m/s^2').dims },
  };

  function tokenizeExpr(expr) {
    const re = /\s+|(->)|(\[[^\]]+\])|((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|\^)|([+\-*/(),])|(.)/g;
    const tokens = [];
    let m;
    while ((m = re.exec(expr)) !== null) {
      if (m[1]) tokens.push(['ARROW', '->']);
      else if (m[2]) tokens.push(['UNIT', m[2].slice(1, -1).trim()]);
      else if (m[3]) tokens.push(['NUM', m[3]]);
      else if (m[4]) tokens.push(['IDENT', m[4]]);
      else if (m[5]) tokens.push(['^', '^']);
      else if (m[6]) tokens.push([m[6], m[6]]);
      else if (m[7]) throw new Error(`Unexpected character '${m[7]}' in expression`);
    }
    return tokens;
  }

  function evaluate(expression, { variables = {}, toUnit = null } = {}) {
    const tokens = tokenizeExpr(String(expression ?? ''));
    if (!tokens.length) throw new Error('Empty expression');
    let pos = 0;
    const peek = () => (pos < tokens.length ? tokens[pos] : null);
    const consume = (exp) => {
      const t = peek();
      if (!t) throw new Error('Unexpected end of expression');
      if (exp && t[0] !== exp) throw new Error(`Expected '${exp}', got '${t[1]}'`);
      pos++;
      return t;
    };

    const env = { ...BUILTINS };
    for (const [k, v] of Object.entries(variables)) {
      env[k] = typeof v === 'number' ? { siValue: v, dims: zeroDims() } : v;
    }

    function attachUnit(scalar, unitStr) {
      const pu = parseUnit(unitStr);
      return { siValue: pu.toSI(scalar), dims: pu.dims };
    }

    function convertQuantity(q, target) {
      let t = target.trim();
      if (TEMP_SHORTHAND[t] && dimsEqual(q.dims, [0, 0, 0, 0, 1, 0, 0, 0])) t = TEMP_SHORTHAND[t];
      const pu = parseUnit(t);
      if (!dimsEqual(pu.dims, q.dims)) {
        throw new Error(`Cannot convert ${formatSI(q.dims)} to '${target}' (${formatSI(pu.dims)})`);
      }
      return {
        siValue: q.siValue,
        dims: q.dims,
        displayUnit: target.trim(),
        displayValue: pu.fromSI(q.siValue),
      };
    }

    function parsePrimary() {
      const t = peek();
      if (!t) throw new Error('Unexpected end of expression');
      if (t[0] === 'NUM') {
        return { siValue: Number(consume('NUM')[1]), dims: zeroDims() };
      }
      if (t[0] === '(') {
        consume('(');
        const v = parseAdd();
        consume(')');
        return v;
      }
      if (t[0] === 'IDENT') {
        const name = consume('IDENT')[1];
        if (peek() && peek()[0] === '(') return parseFunc(name);
        if (env[name]) return env[name];
        throw new Error(`Unknown identifier '${name}'`);
      }
      throw new Error(`Unexpected token '${t[1]}'`);
    }

    function parseFunc(name) {
      consume('(');
      const args = [];
      if (peek() && peek()[0] !== ')') {
        args.push(parseAdd());
        while (peek() && peek()[0] === ',') {
          consume(',');
          args.push(parseAdd());
        }
      }
      consume(')');
      const fn = name.toLowerCase();
      if (fn === 'sqrt' && args.length === 1) {
        const q = args[0];
        if (q.siValue < 0) throw new Error('sqrt of negative value');
        const nd = q.dims.map((d) => {
          if (d % 2 !== 0) throw new Error(`Cannot take sqrt of odd dimension in ${formatSI(q.dims)}`);
          return d / 2;
        });
        return { siValue: Math.sqrt(q.siValue), dims: nd };
      }
      if (fn === 'abs' && args.length === 1) return { siValue: Math.abs(args[0].siValue), dims: args[0].dims };
      if (['sin', 'cos', 'tan'].includes(fn) && args.length === 1) {
        const q = args[0];
        if (!isDimensionless(q.dims) && !dimsEqual(q.dims, [0, 0, 0, 0, 0, 0, 0, 1])) {
          throw new Error(`${name}() requires dimensionless or angle argument`);
        }
        return { siValue: Math[fn](q.siValue), dims: zeroDims() };
      }
      if (['asin', 'acos', 'atan'].includes(fn) && args.length === 1) {
        if (!isDimensionless(args[0].dims)) throw new Error(`${name}() requires dimensionless argument`);
        return { siValue: Math[fn](args[0].siValue), dims: [0, 0, 0, 0, 0, 0, 0, 1] };
      }
      if (['exp', 'ln', 'log', 'log10'].includes(fn) && args.length === 1) {
        if (!isDimensionless(args[0].dims)) throw new Error(`${name}() requires dimensionless argument`);
        const val = fn === 'exp' ? Math.exp(args[0].siValue) : fn === 'log10' ? Math.log10(args[0].siValue) : Math.log(args[0].siValue);
        return { siValue: val, dims: zeroDims() };
      }
      if ((fn === 'min' || fn === 'max') && args.length >= 1) {
        for (let i = 1; i < args.length; i++) {
          if (!dimsEqual(args[0].dims, args[i].dims)) throw new Error(`${name}() dimension mismatch`);
        }
        const vals = args.map((a) => a.siValue);
        return { siValue: fn === 'min' ? Math.min(...vals) : Math.max(...vals), dims: args[0].dims };
      }
      throw new Error(`Unknown function or arity: ${name}(${args.length})`);
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek() && peek()[0] === 'UNIT') {
        const uStr = consume('UNIT')[1];
        if (isDimensionless(val.dims)) {
          val = attachUnit(val.siValue, uStr);
        } else {
          const pu = parseUnit(uStr);
          if (pu.isAffineTemperature) throw new Error(`Cannot multiply affine temperature unit '${uStr}'`);
          val = { siValue: val.siValue * pu.factor, dims: mulDims(val.dims, pu.dims) };
        }
      }
      return val;
    }

    function parsePow() {
      const base = parsePostfix();
      if (peek() && peek()[0] === '^') {
        consume('^');
        const expQ = parseUnary();
        if (!isDimensionless(expQ.dims)) throw new Error(`Exponent must be dimensionless`);
        const exp = expQ.siValue;
        if (isDimensionless(base.dims)) return { siValue: Math.pow(base.siValue, exp), dims: zeroDims() };
        const nd = base.dims.map((d) => {
          const r = d * exp;
          if (Math.abs(r - Math.round(r)) > 1e-9) throw new Error(`Non-integer resulting dimension`);
          return Math.round(r);
        });
        return { siValue: Math.pow(base.siValue, exp), dims: nd };
      }
      return base;
    }

    function parseUnary() {
      const t = peek();
      if (t && (t[0] === '+' || t[0] === '-')) {
        const op = consume()[0];
        if (peek() && peek()[0] === 'NUM' && pos + 1 < tokens.length && tokens[pos + 1][0] === 'UNIT') {
          let num = Number(consume('NUM')[1]);
          if (op === '-') num = -num;
          return attachUnit(num, consume('UNIT')[1]);
        }
        const v = parseUnary();
        return op === '-' ? { siValue: -v.siValue, dims: v.dims } : v;
      }
      return parsePow();
    }

    function parseMul() {
      let left = parseUnary();
      while (peek() && (peek()[0] === '*' || peek()[0] === '/')) {
        const op = consume()[0];
        const right = parseUnary();
        if (op === '*') {
          left = { siValue: left.siValue * right.siValue, dims: mulDims(left.dims, right.dims) };
        } else {
          if (right.siValue === 0) throw new Error('Division by zero');
          left = { siValue: left.siValue / right.siValue, dims: divDims(left.dims, right.dims) };
        }
      }
      return left;
    }

    function parseAdd() {
      let left = parseMul();
      while (peek() && (peek()[0] === '+' || peek()[0] === '-')) {
        const op = consume()[0];
        const right = parseMul();
        if (!dimsEqual(left.dims, right.dims)) {
          throw new Error(`Cannot ${op === '+' ? 'add' : 'subtract'} incompatible dimensions: ${formatSI(left.dims)} vs ${formatSI(right.dims)}`);
        }
        left = { siValue: op === '+' ? left.siValue + right.siValue : left.siValue - right.siValue, dims: left.dims };
      }
      return left;
    }

    let result = parseAdd();
    const t = peek();
    if (t && (t[0] === 'ARROW' || (t[0] === 'IDENT' && ['in', 'as', 'to'].includes(t[1].toLowerCase())))) {
      consume();
      const nxt = peek();
      if (!nxt) throw new Error('Expected target unit after conversion operator');
      let target;
      if (nxt[0] === 'UNIT') {
        target = consume('UNIT')[1];
      } else {
        const parts = [];
        while (peek()) parts.push(consume()[1]);
        target = parts.join('');
      }
      result = convertQuantity(result, target);
    }
    if (peek()) throw new Error(`Unexpected trailing token '${peek()[1]}'`);
    if (toUnit) result = convertQuantity(result, toUnit);

    const siUnit = formatSI(result.dims);
    const dec = decomposeToSI(siUnit);
    return {
      value: result.displayValue != null ? result.displayValue : result.siValue,
      unit: result.displayUnit != null ? result.displayUnit : siUnit,
      si_value: result.siValue,
      si_unit: siUnit,
      dims: dimsToObject(result.dims),
      dim_vector: [...result.dims],
      unit_id: packUnitId(result.dims),
      quantity: dec.quantity,
    };
  }

  return {
    elements,
    compounds,
    units: allUnits,
    prefixes: unitsData.prefixes,
    quantities: unitsData.quantities,
    getElement,
    listElements,
    getIsotopes,
    parseFormula,
    molarMass,
    massFraction,
    getCompound,
    searchCompounds,
    vaporPressure,
    heatCapacity,
    enthalpyVaporization,
    lkAcentricFactor,
    tbsZFactors,
    tbsZFactorsRaw,
    parseUnit,
    convert,
    decomposeToSI,
    isCompatible,
    listUnits,
    evaluate,
  };
}

export async function loadEngineFromFetch(dataBaseUrl = '../data') {
  const [elementsData, pureData, unitsData] = await Promise.all([
    fetch(`${dataBaseUrl}/elements.json`).then((r) => r.json()),
    fetch(`${dataBaseUrl}/pure_components.json`).then((r) => r.json()),
    fetch(`${dataBaseUrl}/units.json`).then((r) => r.json()),
  ]);
  return createEngine({ elementsData, pureData, unitsData });
}
