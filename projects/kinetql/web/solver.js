/**
 * KINETQL Pure-JavaScript ES Module Solver
 *
 * Faithful port of the modernized Hudson & Giambalvo KINETQL / JAVEQUIL
 * aquatic chemistry engine:
 *  - Globally convergent Newton-Raphson in u = ln(X) space with LU solve
 *    and Armijo cubic/quadratic backtracking line search (`globaleqXL2/3`, `lnsrchXL`).
 *  - JAVEQUIL solid-phase saturation/precipitation switching (`IFace.jad`):
 *    0=TOTC, 1=UNDERSATURATED, 2=SATURATED, 3=FIXED.
 *  - 1D and 2D component titration / speciation sweeps (`PlotEquil`, `sample2`).
 *  - Coupled kinetic + fast-equilibrium DAE integrator using symmetric
 *    Crank-Nicolson substeps, Bulirsch-Stoer Neville polynomial extrapolation
 *    (`cnstepXL`, `cnFancyXL2`, `pzextrXL`), and Q/K step checking (`szchckXL`).
 */

export const LN10 = Math.LN10;
export const VERY_TINY = 1e-50;
export const TINY = 1e-30;
const MAX_EXP = 690.0;

export const CompType = Object.freeze({
  TOTC: 0,
  UNDERSATURATED: 1,
  SATURATED: 2,
  FIXED: 3,
});

export const COMP_TYPE_NAMES = Object.freeze({
  0: "TOTC",
  1: "UNDERSATURATED",
  2: "SATURATED",
  3: "FIXED",
});

export function parseCompType(val) {
  if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 3) {
    return val;
  }
  const s = String(val ?? "0").trim().toLowerCase();
  if (s === "0" || s === "totc" || s === "totc_only" || s === "mass_balance") return CompType.TOTC;
  if (s === "1" || s === "undersaturated" || s === "max") return CompType.UNDERSATURATED;
  if (s === "2" || s === "saturated") return CompType.SATURATED;
  if (s === "3" || s === "fix" || s === "fixed") return CompType.FIXED;
  throw new Error(`Unknown component type: ${val}`);
}

export function cloneTableau(tab) {
  return JSON.parse(JSON.stringify(tab));
}

function safeLog10(val) {
  return val > 0 && Number.isFinite(val) ? Math.log10(val) : null;
}

export function componentIndex(tableau, nameOrIdx) {
  if (typeof nameOrIdx === "number" && Number.isInteger(nameOrIdx)) {
    if (nameOrIdx >= 0 && nameOrIdx < tableau.components.length) return nameOrIdx;
    throw new Error(`Component index out of range: ${nameOrIdx}`);
  }
  const target = String(nameOrIdx).trim();
  let idx = tableau.components.findIndex((c) => c.name === target);
  if (idx >= 0) return idx;
  idx = tableau.components.findIndex((c) => c.name.toLowerCase() === target.toLowerCase());
  if (idx >= 0) return idx;
  throw new Error(`Component not found: ${nameOrIdx}`);
}

export function validateTableau(tableau) {
  const nComp = tableau.components?.length ?? 0;
  const nSp = tableau.species?.length ?? 0;
  if (nComp === 0) throw new Error("Tableau must have at least one component.");
  if (nSp === 0) throw new Error("Tableau must have at least one species.");

  const pairs = new Map();
  for (const sp of tableau.species) {
    if (!Array.isArray(sp.stoich) || sp.stoich.length !== nComp) {
      throw new Error(`Species "${sp.name}" stoichiometry length must equal ${nComp}.`);
    }
    const rp = Number(sp.rn_pair ?? 0);
    if (rp === 0 && (sp.log_k === null || sp.log_k === undefined || !Number.isFinite(Number(sp.log_k)))) {
      throw new Error(`Equilibrium species "${sp.name}" requires finite log_k.`);
    }
    if (rp !== 0) {
      const id = Math.abs(rp);
      if (!pairs.has(id)) pairs.set(id, []);
      pairs.get(id).push(rp);
    }
  }
  for (const [id, list] of pairs.entries()) {
    const sorted = [...list].sort((a, b) => a - b);
    if (sorted.length !== 2 || sorted[0] !== -id || sorted[1] !== id) {
      throw new Error(`Kinetic reaction ${id} must have one +${id} and one -${id} row.`);
    }
  }
  for (const c of tableau.components) {
    const t = parseCompType(c.comp_type);
    if (t === CompType.UNDERSATURATED || t === CompType.SATURATED || t === CompType.FIXED) {
      if (!(Number(c.c_fixed) > 0)) {
        throw new Error(`Component "${c.name}" (${COMP_TYPE_NAMES[t]}) requires positive c_fixed.`);
      }
    }
  }
}

/**
 * Solve linear system A * x = b via Gaussian elimination with partial pivoting,
 * falling back to tiny Tikhonov diagonal regularization if near-singular.
 */
function solveLinear(A, b) {
  const n = b.length;
  if (n === 0) return [];
  if (n === 1) {
    const a00 = A[0][0];
    if (Math.abs(a00) > 1e-300 && Number.isFinite(a00)) return [b[0] / a00];
    return [0.0];
  }

  function tryElim(mat, rhs) {
    const M = mat.map((row, i) => [...row, rhs[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      let maxAbs = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        const v = Math.abs(M[r][col]);
        if (v > maxAbs) {
          maxAbs = v;
          piv = r;
        }
      }
      if (maxAbs < 1e-300 || !Number.isFinite(maxAbs)) return null;
      if (piv !== col) {
        const tmp = M[col];
        M[col] = M[piv];
        M[piv] = tmp;
      }
      const diag = M[col][col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / diag;
        if (factor !== 0) {
          M[r][col] = 0;
          for (let c = col + 1; c <= n; c++) {
            M[r][c] -= factor * M[col][c];
          }
        }
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
      x[r] = s / M[r][r];
      if (!Number.isFinite(x[r])) return null;
    }
    return x;
  }

  const direct = tryElim(A, b);
  if (direct) return direct;

  let maxDiag = VERY_TINY;
  for (let i = 0; i < n; i++) maxDiag = Math.max(maxDiag, Math.abs(A[i][i]));
  for (const fac of [1e-12, 1e-9, 1e-6, 1e-3]) {
    const Areg = A.map((row, i) =>
      row.map((v, j) => (i === j ? v + Math.max(Math.abs(v) * fac, maxDiag * fac) : v))
    );
    const sol = tryElim(Areg, b);
    if (sol) return sol;
  }
  return new Array(n).fill(0);
}

function initialGuessForComponent(colVals, totC, compType, cFixed, userGuess) {
  if (compType === CompType.FIXED || compType === CompType.SATURATED) {
    return Number(cFixed);
  }
  if (userGuess !== null && userGuess !== undefined && userGuess > 0 && Number.isFinite(userGuess)) {
    return Number(userGuess);
  }
  if (compType === CompType.TOTC && cFixed !== null && cFixed !== undefined && Number(cFixed) > 0) {
    return Number(cFixed);
  }
  let hasPos = false;
  let hasNeg = false;
  for (const v of colVals) {
    if (v > TINY) hasPos = true;
    else if (v < -TINY) hasNeg = true;
  }
  let guess = 1e-7;
  if (hasPos && hasNeg) {
    if (totC > 1e-6) guess = totC;
    else if (totC < -1e-6) guess = Math.max(1e-14 / Math.abs(totC), 1e-14);
    else guess = 1e-7;
  } else if (hasPos) {
    guess = Math.max(totC, 1e-24);
  } else if (hasNeg) {
    guess = Math.max(-totC, 1e-24);
  }
  if (compType === CompType.UNDERSATURATED && Number(cFixed) > 0) {
    guess = Math.min(guess, Number(cFixed));
  }
  return guess;
}

function evalChem(A, lnK, totAct, uFull, actIdx, ibigIn = null) {
  const nSp = A.length;
  const nComp = uFull.length;
  const nAct = actIdx.length;
  const spConc = new Array(nSp);

  for (let i = 0; i < nSp; i++) {
    let lnC = lnK[i];
    const row = A[i];
    for (let j = 0; j < nComp; j++) {
      if (row[j] !== 0) lnC += row[j] * uFull[j];
    }
    if (lnC > MAX_EXP || !Number.isFinite(lnC)) {
      return {
        spConc: new Array(nSp).fill(0),
        res: new Array(nAct).fill(1e300),
        fVal: 1e300,
        ibig: ibigIn ?? new Array(nAct).fill(1),
        maxRelErr: 1e300,
        overflowed: true,
      };
    }
    spConc[i] = Math.exp(Math.max(lnC, -745.0));
  }

  const res = new Array(nAct);
  const scales = new Array(nAct);
  for (let a = 0; a < nAct; a++) {
    const j = actIdx[a];
    let sum = -totAct[a];
    let maxTerm = Math.abs(totAct[a]);
    for (let i = 0; i < nSp; i++) {
      const term = A[i][j] * spConc[i];
      sum += term;
      const absT = Math.abs(term);
      if (absT > maxTerm) maxTerm = absT;
    }
    res[a] = sum;
    scales[a] = Math.max(maxTerm, VERY_TINY);
  }

  const ibig = ibigIn ?? scales;
  let fVal = 0;
  let maxRelErr = 0;
  for (let a = 0; a < nAct; a++) {
    const sc = res[a] / ibig[a];
    fVal += 0.5 * sc * sc;
    const rel = Math.abs(res[a]) / scales[a];
    if (rel > maxRelErr) maxRelErr = rel;
  }
  return { spConc, res, fVal, ibig, maxRelErr, overflowed: false };
}

function lnsrch(A, lnK, totAct, uOld, actIdx, fOld, grad, duIn, ibig, tolU, maxStepLn = 2.0 * LN10) {
  const ALF = 1e-4;
  const nAct = actIdx.length;
  let du = [...duIn];

  let maxDu = 0;
  for (let a = 0; a < nAct; a++) maxDu = Math.max(maxDu, Math.abs(du[a]));
  if (maxDu > maxStepLn) {
    const s = maxStepLn / maxDu;
    for (let a = 0; a < nAct; a++) du[a] *= s;
  }

  let slope = 0;
  for (let a = 0; a < nAct; a++) slope += grad[a] * du[a];
  if (slope >= 0) {
    du = grad.map((g) => -g);
    maxDu = 0;
    for (let a = 0; a < nAct; a++) maxDu = Math.max(maxDu, Math.abs(du[a]));
    if (maxDu > maxStepLn) {
      const s = maxStepLn / maxDu;
      for (let a = 0; a < nAct; a++) du[a] *= s;
    }
    slope = 0;
    for (let a = 0; a < nAct; a++) slope += grad[a] * du[a];
  }

  let test = 0;
  for (let a = 0; a < nAct; a++) {
    const t = Math.abs(du[a]) / Math.max(Math.abs(uOld[actIdx[a]]), 1.0);
    if (t > test) test = t;
  }
  const alamin = tolU / Math.max(test, VERY_TINY);

  let alam = 1.0;
  let alam2 = 1.0;
  let f2 = fOld;
  const uTry = [...uOld];
  let lastEv = null;

  for (let bt = 0; bt < 60; bt++) {
    for (let a = 0; a < nAct; a++) uTry[actIdx[a]] = uOld[actIdx[a]] + alam * du[a];
    const ev = evalChem(A, lnK, totAct, uTry, actIdx, ibig);
    lastEv = ev;

    if (alam < alamin) {
      for (let a = 0; a < nAct; a++) uTry[actIdx[a]] = uOld[actIdx[a]];
      const evOld = evalChem(A, lnK, totAct, uTry, actIdx, ibig);
      return { u: [...uTry], ...evOld, stalled: true };
    }
    if (!ev.overflowed && ev.fVal <= fOld + ALF * alam * slope) {
      return { u: [...uTry], ...ev, stalled: false };
    }

    let tmplam;
    if (ev.overflowed) {
      tmplam = 0.25 * alam;
    } else if (alam === 1.0) {
      const denomQ = 2.0 * (ev.fVal - fOld - slope);
      tmplam = denomQ > 0 ? -slope / denomQ : 0.5 * alam;
    } else {
      const rhs1 = ev.fVal - fOld - alam * slope;
      const rhs2 = f2 - fOld - alam2 * slope;
      const diffA = alam - alam2;
      if (Math.abs(diffA) < 1e-30) {
        tmplam = 0.5 * alam;
      } else {
        const aC = (rhs1 / (alam * alam) - rhs2 / (alam2 * alam2)) / diffA;
        const bC = (-alam2 * rhs1 / (alam * alam) + alam * rhs2 / (alam2 * alam2)) / diffA;
        if (Math.abs(aC) < 1e-30) {
          tmplam = Math.abs(bC) > 1e-30 ? -slope / (2.0 * bC) : 0.5 * alam;
        } else {
          const disc = bC * bC - 3.0 * aC * slope;
          if (disc < 0) tmplam = 0.5 * alam;
          else if (bC <= 0) tmplam = (-bC + Math.sqrt(disc)) / (3.0 * aC);
          else tmplam = -slope / (bC + Math.sqrt(disc));
        }
        if (tmplam > 0.5 * alam) tmplam = 0.5 * alam;
      }
    }
    alam2 = alam;
    f2 = ev.fVal;
    alam = Math.max(tmplam, 0.1 * alam);
  }
  return { u: [...uTry], ...lastEv, stalled: true };
}

function solveFixedPartition(A, logK, totC, compTypes, cFixed, tol, maxIter, initialX = null) {
  const nSp = A.length;
  const nComp = A[0].length;
  const lnK = logK.map((v) => v * LN10);

  const isFixed = compTypes.map((t) => t === CompType.FIXED || t === CompType.SATURATED);
  const spActive = new Array(nSp).fill(true);
  const compZero = new Array(nComp).fill(false);

  let changed = true;
  while (changed) {
    changed = false;
    for (let j = 0; j < nComp; j++) {
      if (isFixed[j] || compZero[j]) continue;
      let hasPos = false;
      let hasNeg = false;
      for (let i = 0; i < nSp; i++) {
        if (!spActive[i]) continue;
        if (A[i][j] > TINY) hasPos = true;
        else if (A[i][j] < -TINY) hasNeg = true;
      }
      if (totC[j] === 0 && !(hasPos && hasNeg)) {
        compZero[j] = true;
        for (let i = 0; i < nSp; i++) {
          if (Math.abs(A[i][j]) > TINY) spActive[i] = false;
        }
        changed = true;
      } else if (!hasPos && !hasNeg) {
        if (Math.abs(totC[j]) > tol) {
          throw new Error(`Component index ${j} has no active species but totC=${totC[j]}.`);
        }
        compZero[j] = true;
        changed = true;
      }
    }
  }

  const actIdx = [];
  const keepComp = [];
  for (let j = 0; j < nComp; j++) {
    if (!compZero[j]) keepComp.push(j);
    if (!isFixed[j] && !compZero[j]) actIdx.push(j);
  }
  const spIdx = [];
  for (let i = 0; i < nSp; i++) if (spActive[i]) spIdx.push(i);

  const X = new Array(nComp).fill(0);
  for (let j = 0; j < nComp; j++) {
    if (compZero[j]) X[j] = 0;
    else if (isFixed[j]) X[j] = Number(cFixed[j]);
    else {
      const colVals = spIdx.map((i) => A[i][j]);
      const ug = initialX ? initialX[j] : null;
      X[j] = initialGuessForComponent(colVals, totC[j], compTypes[j], cFixed[j], ug);
    }
  }

  if (spIdx.length === 0) {
    return { X, spConc: new Array(nSp).fill(0), maxRelErr: 0, iters: 0, converged: true };
  }

  const Ared = spIdx.map((i) => keepComp.map((j) => A[i][j]));
  const lnKred = spIdx.map((i) => lnK[i]);
  let uRed = keepComp.map((j) => Math.log(X[j]));
  const posMap = new Map(keepComp.map((c, pos) => [c, pos]));
  const actRed = actIdx.map((j) => posMap.get(j));
  const totAct = actIdx.map((j) => totC[j]);
  const nAct = actRed.length;

  if (nAct === 0) {
    const spConc = new Array(nSp).fill(0);
    for (let r = 0; r < spIdx.length; r++) {
      let lnC = lnKred[r];
      for (let c = 0; c < keepComp.length; c++) lnC += Ared[r][c] * uRed[c];
      spConc[spIdx[r]] = Math.exp(Math.min(Math.max(lnC, -745.0), MAX_EXP));
    }
    return { X, spConc, maxRelErr: 0, iters: 0, converged: true };
  }

  const tolU = 1e-3 * tol;
  let ev = evalChem(Ared, lnKred, totAct, uRed, actRed);
  if (ev.overflowed) {
    for (const a of actRed) uRed[a] = Math.log(1e-7);
    ev = evalChem(Ared, lnKred, totAct, uRed, actRed);
  }
  if (ev.maxRelErr <= 0.01 * tol) {
    const spConc = new Array(nSp).fill(0);
    for (let r = 0; r < spIdx.length; r++) spConc[spIdx[r]] = ev.spConc[r];
    for (let c = 0; c < keepComp.length; c++) X[keepComp[c]] = Math.exp(uRed[c]);
    return { X, spConc, maxRelErr: ev.maxRelErr, iters: 0, converged: true };
  }

  let converged = false;
  let iters = 0;
  let spRed = ev.spConc;
  let maxRelErr = ev.maxRelErr;

  for (let it = 1; it <= maxIter; it++) {
    iters = it;
    ev = evalChem(Ared, lnKred, totAct, uRed, actRed);
    spRed = ev.spConc;
    maxRelErr = ev.maxRelErr;
    if (maxRelErr <= tol) {
      converged = true;
      break;
    }

    // Exact Jacobian J = A_act^T diag(C) A_act
    const J = Array.from({ length: nAct }, () => new Array(nAct).fill(0));
    for (let r = 0; r < Ared.length; r++) {
      const cVal = spRed[r];
      if (cVal === 0) continue;
      for (let a = 0; a < nAct; a++) {
        const aia = Ared[r][actRed[a]];
        if (aia === 0) continue;
        const prod = aia * cVal;
        for (let b = 0; b < nAct; b++) {
          const aib = Ared[r][actRed[b]];
          if (aib !== 0) J[a][b] += prod * aib;
        }
      }
    }

    const grad = new Array(nAct).fill(0);
    for (let a = 0; a < nAct; a++) {
      let g = 0;
      for (let b = 0; b < nAct; b++) {
        g += (J[b][a] * ev.res[b]) / (ev.ibig[b] * ev.ibig[b]);
      }
      grad[a] = g;
    }

    const negRes = ev.res.map((v) => -v);
    const du = solveLinear(J, negRes);

    const ls = lnsrch(Ared, lnKred, totAct, uRed, actRed, ev.fVal, grad, du, ev.ibig, tolU);
    const uPrev = uRed;
    uRed = ls.u;
    spRed = ls.spConc;
    maxRelErr = ls.maxRelErr;

    if (maxRelErr <= tol) {
      converged = true;
      break;
    }

    if (ls.stalled) {
      let worst = 0;
      let worstVal = -1;
      for (let a = 0; a < nAct; a++) {
        const w = Math.abs(ev.res[a]) / ev.ibig[a];
        if (w > worstVal) {
          worstVal = w;
          worst = a;
        }
      }
      if (Math.abs(du[worst]) > 1e-12) {
        const uProbe = [...uPrev];
        const step = Math.sign(du[worst]) * Math.min(Math.abs(du[worst]), 0.5 * LN10);
        uProbe[actRed[worst]] += step;
        const evP = evalChem(Ared, lnKred, totAct, uProbe, actRed);
        if (!evP.overflowed && evP.maxRelErr < maxRelErr) {
          uRed = uProbe;
          spRed = evP.spConc;
          maxRelErr = evP.maxRelErr;
          continue;
        }
      }
      break;
    }

    let stepRel = 0;
    for (let a = 0; a < nAct; a++) {
      const idx = actRed[a];
      const sr = Math.abs(uRed[idx] - uPrev[idx]) / Math.max(Math.abs(uRed[idx]), 1.0);
      if (sr > stepRel) stepRel = sr;
    }
    if (stepRel < tolU && maxRelErr <= 10.0 * tol) {
      converged = true;
      break;
    }
  }

  for (let c = 0; c < keepComp.length; c++) X[keepComp[c]] = Math.exp(uRed[c]);
  const spConc = new Array(nSp).fill(0);
  for (let r = 0; r < spIdx.length; r++) spConc[spIdx[r]] = spRed[r];
  return { X, spConc, maxRelErr, iters, converged };
}

export function solveEquilibrium(tableau, options = {}) {
  const { tol = 1e-12, maxIter = 100, maxPhaseSwitches = 20, initialX = null } = options;
  validateTableau(tableau);

  const eqSp = tableau.species.filter((s) => Number(s.rn_pair ?? 0) === 0);
  if (eqSp.length === 0) throw new Error("Tableau has no equilibrium species (rn_pair === 0).");

  const nSp = eqSp.length;
  const nComp = tableau.components.length;
  const A = eqSp.map((s) => s.stoich.map(Number));
  const logK = eqSp.map((s) => Number(s.log_k));
  const totC = tableau.components.map((c) => Number(c.tot_c ?? 0));
  const cFixed = tableau.components.map((c) =>
    c.c_fixed === null || c.c_fixed === undefined || c.c_fixed === "" ? null : Number(c.c_fixed)
  );
  let types = tableau.components.map((c) => parseCompType(c.comp_type));

  let guessArr = initialX ? [...initialX] : null;
  let totalIters = 0;
  let phaseSwitches = 0;
  const visited = new Set();
  const satTol = Math.max(1e-10, 10.0 * tol);

  let X = new Array(nComp).fill(0);
  let spConc = new Array(nSp).fill(0);
  let converged = false;

  for (let ps = 0; ps <= maxPhaseSwitches; ps++) {
    visited.add(types.join(","));
    const sol = solveFixedPartition(A, logK, totC, types, cFixed, tol, maxIter, guessArr);
    X = sol.X;
    spConc = sol.spConc;
    converged = sol.converged;
    totalIters += sol.iters;
    guessArr = [...X];

    const totCalc = new Array(nComp).fill(0);
    for (let i = 0; i < nSp; i++) {
      for (let j = 0; j < nComp; j++) totCalc[j] += A[i][j] * spConc[i];
    }

    let dissolveIdx = null;
    let worstDissolve = 1.0 - satTol;
    for (let j = 0; j < nComp; j++) {
      if (types[j] === CompType.SATURATED && totCalc[j] > TINY) {
        const ratio = totC[j] / totCalc[j];
        if (ratio < worstDissolve) {
          worstDissolve = ratio;
          dissolveIdx = j;
        }
      }
    }

    let precipIdx = null;
    let worstSuper = 1.0 + satTol;
    for (let j = 0; j < nComp; j++) {
      if (types[j] === CompType.UNDERSATURATED) {
        const ratio = X[j] / cFixed[j];
        if (ratio > worstSuper) {
          worstSuper = ratio;
          precipIdx = j;
        }
      }
    }

    if (dissolveIdx === null && precipIdx === null) break;

    let nextTypes = [...types];
    if (dissolveIdx !== null) nextTypes[dissolveIdx] = CompType.UNDERSATURATED;
    if (precipIdx !== null) nextTypes[precipIdx] = CompType.SATURATED;

    if (visited.has(nextTypes.join(","))) {
      let found = false;
      if (precipIdx !== null) {
        const cand = [...types];
        cand[precipIdx] = CompType.SATURATED;
        if (!visited.has(cand.join(","))) {
          nextTypes = cand;
          found = true;
        }
      }
      if (!found && dissolveIdx !== null) {
        const cand = [...types];
        cand[dissolveIdx] = CompType.UNDERSATURATED;
        if (!visited.has(cand.join(","))) {
          nextTypes = cand;
          found = true;
        }
      }
      if (!found) break;
    }

    types = nextTypes;
    phaseSwitches++;
  }

  const totCalc = new Array(nComp).fill(0);
  for (let i = 0; i < nSp; i++) {
    for (let j = 0; j < nComp; j++) totCalc[j] += A[i][j] * spConc[i];
  }

  const solidPrecip = [];
  const satRatio = [];
  for (let j = 0; j < nComp; j++) {
    if (types[j] === CompType.SATURATED) {
      solidPrecip.push(Math.max(0, totC[j] - totCalc[j]));
      satRatio.push(cFixed[j] ? X[j] / cFixed[j] : null);
    } else if (types[j] === CompType.UNDERSATURATED) {
      solidPrecip.push(0);
      satRatio.push(cFixed[j] ? X[j] / cFixed[j] : null);
    } else {
      solidPrecip.push(0);
      satRatio.push(null);
    }
  }

  let mbErr = 0;
  for (let j = 0; j < nComp; j++) {
    if (types[j] === CompType.TOTC || types[j] === CompType.UNDERSATURATED) {
      let maxTerm = Math.abs(totC[j]);
      for (let i = 0; i < nSp; i++) maxTerm = Math.max(maxTerm, Math.abs(A[i][j] * spConc[i]));
      const errJ = Math.abs(totCalc[j] - totC[j]) / Math.max(maxTerm, VERY_TINY);
      if (errJ > mbErr) mbErr = errJ;
    }
  }

  let maErr = 0;
  for (let i = 0; i < nSp; i++) {
    if (spConc[i] > VERY_TINY) {
      let rhs = logK[i];
      let valid = true;
      for (let j = 0; j < nComp; j++) {
        if (Math.abs(A[i][j]) > TINY) {
          if (X[j] <= 0) {
            valid = false;
            break;
          }
          rhs += A[i][j] * Math.log10(X[j]);
        }
      }
      if (valid) {
        const errI = Math.abs(Math.log10(spConc[i]) - rhs);
        if (errI > maErr) maErr = errI;
      }
    }
  }

  return {
    species_names: eqSp.map((s) => s.name),
    species_conc: spConc,
    species_log10: spConc.map(safeLog10),
    comp_names: tableau.components.map((c) => c.name),
    comp_free: X,
    comp_log10: X.map(safeLog10),
    comp_total_input: totC,
    comp_total_calc: totCalc,
    comp_types_final: types,
    comp_type_names_final: types.map((t) => COMP_TYPE_NAMES[t]),
    solid_precip: solidPrecip,
    saturation_ratio: satRatio,
    mass_balance_residual: mbErr,
    mass_action_residual: maErr,
    iterations: totalIters,
    phase_switches: phaseSwitches,
    converged: Boolean(converged && mbErr <= Math.max(10.0 * tol, 1e-9)),
  };
}

// ============================================================================
// 1D & 2D Sweeps (PlotEquil / sample2)
// ============================================================================

function applyAxisValue(tab, compIdx, mode, val) {
  const comp = tab.components[compIdx];
  const m = String(mode).trim().toLowerCase();
  if (m === "px" || m === "ph") {
    comp.comp_type = CompType.FIXED;
    comp.c_fixed = Math.pow(10, -val);
  } else if (m === "log_fixed" || m === "logc") {
    comp.comp_type = CompType.FIXED;
    comp.c_fixed = Math.pow(10, val);
  } else if (m === "fixed") {
    comp.comp_type = CompType.FIXED;
    comp.c_fixed = val;
  } else if (m === "log_totc") {
    if (parseCompType(comp.comp_type) === CompType.FIXED) comp.comp_type = CompType.TOTC;
    comp.tot_c = Math.pow(10, val);
  } else if (m === "totc") {
    if (parseCompType(comp.comp_type) === CompType.FIXED) comp.comp_type = CompType.TOTC;
    comp.tot_c = val;
  } else {
    throw new Error(`Unsupported sweep mode: ${mode}`);
  }
}

function linspace(start, stop, points) {
  const n = Math.max(2, Math.floor(points));
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = start + ((stop - start) * i) / (n - 1);
  return out;
}

export function sweep1D(tableau, options) {
  const {
    component,
    mode = "pX",
    start,
    stop,
    points = 41,
    values = null,
    tol = 1e-12,
    maxIter = 100,
  } = options;

  const compIdx = componentIndex(tableau, component);
  const compName = tableau.components[compIdx].name;
  const axis = values ? values.map(Number) : linspace(Number(start), Number(stop), points);

  const speciesConc = [];
  const speciesLog10 = [];
  const compFree = [];
  const solidPrecip = [];
  const compTypesFinal = [];
  let maxMb = 0;
  let allConv = true;
  let prevX = null;
  let speciesNames = [];
  const compNames = tableau.components.map((c) => c.name);

  for (const v of axis) {
    const tabPt = cloneTableau(tableau);
    applyAxisValue(tabPt, compIdx, mode, v);
    let res = solveEquilibrium(tabPt, { tol, maxIter, initialX: prevX });
    if (!res.converged && prevX) {
      res = solveEquilibrium(tabPt, { tol, maxIter, initialX: null });
    }
    speciesNames = res.species_names;
    speciesConc.push(res.species_conc);
    speciesLog10.push(res.species_log10);
    compFree.push(res.comp_free);
    solidPrecip.push(res.solid_precip);
    compTypesFinal.push(res.comp_types_final);
    if (res.mass_balance_residual > maxMb) maxMb = res.mass_balance_residual;
    allConv = allConv && res.converged;
    if (res.converged) prevX = res.comp_free;
  }

  return {
    component: compName,
    mode,
    axis_values: axis,
    species_names: speciesNames,
    species_conc: speciesConc,
    species_log10: speciesLog10,
    comp_names: compNames,
    comp_free: compFree,
    solid_precip: solidPrecip,
    comp_types_final: compTypesFinal,
    max_mass_balance_residual: maxMb,
    all_converged: allConv,
  };
}

export function sweep2D(tableau, options) {
  const {
    component1,
    mode1 = "pX",
    values1,
    component2,
    mode2 = "log_totC",
    values2,
    tol = 1e-12,
    maxIter = 100,
  } = options;

  const idx1 = componentIndex(tableau, component1);
  const idx2 = componentIndex(tableau, component2);
  const ax1 = values1.map(Number);
  const ax2 = values2.map(Number);

  const gridSp = [];
  const gridSolid = [];
  let maxMb = 0;
  let allConv = true;
  let speciesNames = [];

  for (const v1 of ax1) {
    const rowSp = [];
    const rowSolid = [];
    let prevX = null;
    for (const v2 of ax2) {
      const tabPt = cloneTableau(tableau);
      applyAxisValue(tabPt, idx1, mode1, v1);
      applyAxisValue(tabPt, idx2, mode2, v2);
      let res = solveEquilibrium(tabPt, { tol, maxIter, initialX: prevX });
      if (!res.converged && prevX) {
        res = solveEquilibrium(tabPt, { tol, maxIter, initialX: null });
      }
      speciesNames = res.species_names;
      rowSp.push(res.species_conc);
      rowSolid.push(res.solid_precip);
      if (res.mass_balance_residual > maxMb) maxMb = res.mass_balance_residual;
      allConv = allConv && res.converged;
      if (res.converged) prevX = res.comp_free;
    }
    gridSp.push(rowSp);
    gridSolid.push(rowSolid);
  }

  return {
    component1: tableau.components[idx1].name,
    mode1,
    axis1_values: ax1,
    component2: tableau.components[idx2].name,
    mode2,
    axis2_values: ax2,
    species_names: speciesNames,
    species_conc: gridSp,
    solid_precip: gridSolid,
    max_mass_balance_residual: maxMb,
    all_converged: allConv,
  };
}

// ============================================================================
// Coupled Kinetic + Fast-Equilibrium Solver (Crank-Nicolson + Bulirsch-Stoer)
// ============================================================================

function buildMassLawAndMoleBalance(tableau) {
  const eq = tableau.species.filter((s) => Number(s.rn_pair ?? 0) === 0);
  const kin = tableau.species.filter((s) => Number(s.rn_pair ?? 0) !== 0);
  const ordered = [...eq, ...kin];
  const nEq = eq.length;
  const nComp = tableau.components.length;
  const A = ordered.map((s) => s.stoich.map(Number));
  const B = ordered.map((s) => s.stoich.map(Number));

  if (kin.length > 0) {
    const pairMap = new Map();
    for (let idx = nEq; idx < ordered.length; idx++) {
      pairMap.set(Number(ordered[idx].rn_pair), idx);
    }
    for (let idx = nEq; idx < ordered.length; idx++) {
      const rp = Number(ordered[idx].rn_pair);
      if (rp > 0) {
        const bIdx = pairMap.get(-rp);
        for (let j = 0; j < nComp; j++) {
          const diff = A[idx][j] - A[bIdx][j];
          B[idx][j] = diff;
          B[bIdx][j] = -diff;
        }
      }
    }
  }
  return { A, B, ordered, nEq, nE: kin.length };
}

function extractReactions(ordered, A, nEq) {
  const pairMap = new Map();
  for (let idx = nEq; idx < ordered.length; idx++) {
    pairMap.set(Number(ordered[idx].rn_pair), idx);
  }
  const reactions = [];
  const nComp = A[0].length;
  for (let idx = nEq; idx < ordered.length; idx++) {
    const rp = Number(ordered[idx].rn_pair);
    if (rp > 0) {
      const bIdx = pairMap.get(-rp);
      const spF = ordered[idx];
      const spB = ordered[bIdx];
      const kf = spF.log_k === null || spF.log_k === undefined || Number(spF.log_k) <= -99 ? 0 : Math.pow(10, Number(spF.log_k));
      const kb = spB.log_k === null || spB.log_k === undefined || Number(spB.log_k) <= -99 ? 0 : Math.pow(10, Number(spB.log_k));
      const reactants = [];
      const products = [];
      for (let j = 0; j < nComp; j++) {
        if (Math.abs(A[idx][j]) > TINY) reactants.push([j, A[idx][j]]);
        if (Math.abs(A[bIdx][j]) > TINY) products.push([j, A[bIdx][j]]);
      }
      reactions.push({ rxnId: rp, fRow: idx, bRow: bIdx, reactants, products, kf, kb });
    }
  }
  return reactions;
}

export function sizecheck(reactions, X) {
  let divisor = 0;
  for (const rxn of reactions) {
    let fhalf = 1;
    let maxFwd = 0;
    for (let ib = 0; ib < rxn.reactants.length; ib++) {
      const [jb, sb] = rxn.reactants[ib];
      const xj = Math.max(X[jb], TINY);
      fhalf *= Math.pow(xj, sb);
      let pseudo = rxn.kf;
      if (sb > 1) pseudo *= sb * Math.pow(xj, sb - 1);
      for (let im = 0; im < rxn.reactants.length; im++) {
        if (im !== ib) {
          const [jm, sm] = rxn.reactants[im];
          pseudo *= Math.pow(Math.max(X[jm], TINY), sm);
        }
      }
      if (pseudo > maxFwd) maxFwd = pseudo;
    }

    let bhalf = 1;
    let maxBack = 0;
    for (let ib = 0; ib < rxn.products.length; ib++) {
      const [jb, sb] = rxn.products[ib];
      const xj = Math.max(X[jb], TINY);
      bhalf *= Math.pow(xj, sb);
      let pseudo = rxn.kb;
      if (sb > 1) pseudo *= sb * Math.pow(xj, sb - 1);
      for (let im = 0; im < rxn.products.length; im++) {
        if (im !== ib) {
          const [jm, sm] = rxn.products[im];
          pseudo *= Math.pow(Math.max(X[jm], TINY), sm);
        }
      }
      if (pseudo > maxBack) maxBack = pseudo;
    }

    let temp;
    if (rxn.kf === 0 || rxn.kb === 0) {
      temp = Math.max(maxFwd, maxBack);
    } else {
      const K = rxn.kf / rxn.kb;
      const Q = bhalf / Math.max(fhalf, VERY_TINY);
      temp = Q / K <= 1 ? maxFwd * Math.abs(Q / K - 1) : maxBack * Math.abs(K / Q - 1);
    }
    if (temp > divisor) divisor = temp;
  }
  return 1.0 / (divisor + TINY);
}

function pzextr(iest, xest, yest, d, xHist) {
  const nv = yest.length;
  xHist[iest] = xest;
  const yz = [...yest];
  const dy = [...yest];
  if (iest === 0) {
    for (let j = 0; j < nv; j++) d[j][0] = yest[j];
  } else {
    const c = [...yest];
    for (let k1 = 0; k1 < iest; k1++) {
      const delta = 1.0 / (xHist[iest - k1 - 1] - xest);
      const f1 = xest * delta;
      const f2 = xHist[iest - k1 - 1] * delta;
      for (let j = 0; j < nv; j++) {
        const q = d[j][k1];
        d[j][k1] = dy[j];
        const diff = c[j] - q;
        dy[j] = f1 * diff;
        c[j] = f2 * diff;
        yz[j] += dy[j];
      }
    }
    for (let j = 0; j < nv; j++) d[j][iest] = dy[j];
  }
  return { yz, dy };
}

function evalProduct(rowA, X) {
  let prod = 1;
  for (let j = 0; j < rowA.length; j++) {
    const a = rowA[j];
    if (a !== 0) {
      let xj = X[j];
      if (xj <= 0) {
        if (a > 0) return 0;
        xj = VERY_TINY;
      }
      prod *= Math.pow(xj, a);
    }
  }
  return prod;
}

function cnSingleSubstep(Aeq, lnKeq, Akin, Bkin, kKin, actIdx, totIn, Xzero, Xinit, dt, tolNr, maxIter) {
  const nEq = Aeq.length;
  const nComp = Aeq[0].length;
  const nAct = actIdx.length;
  const nKin = Akin.length;

  const rateZero = Akin.map((row) => evalProduct(row, Xzero));
  const halfDtK = kKin.map((k) => 0.5 * dt * k);
  const lnHalfDtK = halfDtK.map((v) => Math.log(Math.max(v, 1e-300)));

  const actPos = new Map(actIdx.map((j, a) => [j, a]));
  const rhsConst = actIdx.map((j) => {
    let s = totIn[j];
    for (let r = 0; r < nKin; r++) s -= Bkin[r][j] * halfDtK[r] * rateZero[r];
    return s;
  });

  let u = new Array(nComp);
  for (let j = 0; j < nComp; j++) {
    let xj = Xinit[j];
    if (xj <= 0) {
      const a = actPos.get(j);
      const est = a !== undefined ? Math.abs(rhsConst[a]) : TINY;
      xj = Math.max(est, 1e-24);
    }
    u[j] = Math.log(Math.max(xj, 1e-300));
  }

  function evalCn(uVec) {
    const cEq = new Array(nEq);
    for (let i = 0; i < nEq; i++) {
      let lnC = lnKeq[i];
      for (let j = 0; j < nComp; j++) if (Aeq[i][j] !== 0) lnC += Aeq[i][j] * uVec[j];
      if (lnC > MAX_EXP || !Number.isFinite(lnC)) return { ov: true };
      cEq[i] = Math.exp(Math.max(lnC, -745.0));
    }
    const rNew = new Array(nKin);
    for (let r = 0; r < nKin; r++) {
      let lnR = lnHalfDtK[r];
      for (let j = 0; j < nComp; j++) if (Akin[r][j] !== 0) lnR += Akin[r][j] * uVec[j];
      if (lnR > MAX_EXP || !Number.isFinite(lnR)) return { ov: true };
      rNew[r] = Math.exp(Math.max(lnR, -745.0));
    }

    const res = new Array(nAct);
    const scales = new Array(nAct);
    let relErr = 0;
    for (let a = 0; a < nAct; a++) {
      const j = actIdx[a];
      let sum = -totIn[j];
      let maxT = Math.abs(totIn[j]);
      for (let i = 0; i < nEq; i++) {
        const term = Aeq[i][j] * cEq[i];
        sum += term;
        if (Math.abs(term) > maxT) maxT = Math.abs(term);
      }
      for (let r = 0; r < nKin; r++) {
        const term = Bkin[r][j] * (halfDtK[r] * rateZero[r] + rNew[r]);
        sum += term;
        if (Math.abs(term) > maxT) maxT = Math.abs(term);
      }
      res[a] = sum;
      scales[a] = Math.max(maxT, VERY_TINY);
      const errA = Math.abs(sum) / scales[a];
      if (errA > relErr) relErr = errA;
    }
    return { cEq, rNew, res, scales, relErr, ov: false };
  }

  let ev = evalCn(u);
  if (ev.ov) return { ok: false, X: [...Xinit], cEq: new Array(nEq).fill(0), tot: [...totIn] };

  for (let iter = 0; iter < maxIter; iter++) {
    if (ev.relErr <= tolNr) {
      const Xout = u.map(Math.exp);
      const totOut = new Array(nComp).fill(0);
      for (let i = 0; i < nEq; i++) for (let j = 0; j < nComp; j++) totOut[j] += Aeq[i][j] * ev.cEq[i];
      return { ok: true, X: Xout, cEq: ev.cEq, tot: totOut };
    }

    const J = Array.from({ length: nAct }, () => new Array(nAct).fill(0));
    for (let i = 0; i < nEq; i++) {
      const cv = ev.cEq[i];
      if (cv === 0) continue;
      for (let a = 0; a < nAct; a++) {
        const aia = Aeq[i][actIdx[a]];
        if (aia === 0) continue;
        const p = aia * cv;
        for (let b = 0; b < nAct; b++) {
          const aib = Aeq[i][actIdx[b]];
          if (aib !== 0) J[a][b] += p * aib;
        }
      }
    }
    for (let r = 0; r < nKin; r++) {
      const rv = ev.rNew[r];
      if (rv === 0) continue;
      for (let a = 0; a < nAct; a++) {
        const bra = Bkin[r][actIdx[a]];
        if (bra === 0) continue;
        const p = bra * rv;
        for (let b = 0; b < nAct; b++) {
          const arb = Akin[r][actIdx[b]];
          if (arb !== 0) J[a][b] += p * arb;
        }
      }
    }

    const du = solveLinear(J, ev.res.map((v) => -v));
    let maxDu = 0;
    for (let a = 0; a < nAct; a++) maxDu = Math.max(maxDu, Math.abs(du[a]));
    if (maxDu > 2.0 * LN10) {
      const s = (2.0 * LN10) / maxDu;
      for (let a = 0; a < nAct; a++) du[a] *= s;
    }

    let fOld = 0;
    for (let a = 0; a < nAct; a++) fOld += 0.5 * Math.pow(ev.res[a] / ev.scales[a], 2);
    let slope = 0;
    for (let a = 0; a < nAct; a++) {
      let ga = 0;
      for (let b = 0; b < nAct; b++) ga += (J[b][a] * ev.res[b]) / (ev.scales[b] * ev.scales[b]);
      slope += ga * du[a];
    }

    let alam = 1.0;
    let accepted = false;
    const uTry = [...u];
    for (let bt = 0; bt < 30; bt++) {
      for (let a = 0; a < nAct; a++) uTry[actIdx[a]] = u[actIdx[a]] + alam * du[a];
      const evT = evalCn(uTry);
      if (!evT.ov) {
        let fT = 0;
        for (let a = 0; a < nAct; a++) fT += 0.5 * Math.pow(evT.res[a] / ev.scales[a], 2);
        if (fT <= fOld + 1e-4 * alam * Math.min(slope, 0) || evT.relErr < ev.relErr) {
          u = [...uTry];
          ev = evT;
          accepted = true;
          break;
        }
      }
      alam *= 0.5;
    }
    if (!accepted) return { ok: false, X: [...Xinit], cEq: ev.cEq, tot: [...totIn] };
  }

  if (ev.relErr <= Math.max(10.0 * tolNr, 1e-10)) {
    const Xout = u.map(Math.exp);
    const totOut = new Array(nComp).fill(0);
    for (let i = 0; i < nEq; i++) for (let j = 0; j < nComp; j++) totOut[j] += Aeq[i][j] * ev.cEq[i];
    return { ok: true, X: Xout, cEq: ev.cEq, tot: totOut };
  }
  return { ok: false, X: [...Xinit], cEq: ev.cEq, tot: [...totIn] };
}

function cnfancy(Aeq, lnKeq, Akin, Bkin, kKin, actIdx, totIn, XzeroIn, htot, nstep, tolNr, maxIter) {
  const dt = htot / nstep;
  let tot = [...totIn];
  let Xzero = [...XzeroIn];
  let Xcur = [...XzeroIn];
  let cEq = new Array(Aeq.length).fill(0);

  for (let l = 0; l < nstep; l++) {
    const sub = cnSingleSubstep(Aeq, lnKeq, Akin, Bkin, kKin, actIdx, tot, Xzero, Xcur, dt, tolNr, maxIter);
    if (!sub.ok) return { ok: false, X: Xcur, cEq, tot };
    Xzero = sub.X;
    Xcur = sub.X;
    cEq = sub.cEq;
    tot = sub.tot;
  }
  return { ok: true, X: Xcur, cEq, tot };
}

export function solveKinetics(tableau, options = {}) {
  const {
    tStart = 0.0,
    tEnd = 100.0,
    timeOut = null,
    nOut = 51,
    eps = 1e-8,
    szck = 0.5,
    firstStep = null,
    maxSteps = 5000,
    maxIter = 60,
  } = options;

  validateTableau(tableau);
  if (!(tEnd > tStart)) throw new Error("tEnd must be greater than tStart.");

  const { A, B, ordered, nEq } = buildMassLawAndMoleBalance(tableau);
  if (nEq === 0) throw new Error("Kinetic tableau must contain equilibrium species.");

  const Aeq = A.slice(0, nEq);
  const logKeq = ordered.slice(0, nEq).map((s) => Number(s.log_k));
  const lnKeq = logKeq.map((v) => v * LN10);
  const reactions = extractReactions(ordered, A, nEq);

  const kinRows = [];
  const kKin = [];
  for (let idx = nEq; idx < ordered.length; idx++) {
    const lk = ordered[idx].log_k;
    if (lk !== null && lk !== undefined && Number(lk) > -99.0) {
      kinRows.push(idx);
      kKin.push(Math.pow(10, Number(lk)));
    }
  }

  const outTimes = timeOut
    ? [...timeOut].map(Number).sort((a, b) => a - b)
    : linspace(tStart, tEnd, Math.max(2, nOut));

  if (kinRows.length === 0) {
    const eq0 = solveEquilibrium(tableau, { tol: Math.min(eps * 0.1, 1e-12) });
    return {
      times: outTimes,
      species_names: eq0.species_names,
      species_conc: outTimes.map(() => [...eq0.species_conc]),
      comp_names: eq0.comp_names,
      comp_free: outTimes.map(() => [...eq0.comp_free]),
      comp_total: outTimes.map(() => [...eq0.comp_total_calc]),
      steps_accepted: 0,
      steps_rejected: 0,
      converged: eq0.converged,
    };
  }

  const Akin = kinRows.map((i) => A[i]);
  const Bkin = kinRows.map((i) => B[i]);
  const compTypes = tableau.components.map((c) => parseCompType(c.comp_type));
  const cFixed = tableau.components.map((c) =>
    c.c_fixed === null || c.c_fixed === undefined || c.c_fixed === "" ? null : Number(c.c_fixed)
  );
  const nComp = tableau.components.length;
  const isFixed = compTypes.map((t) => t === CompType.FIXED);
  const actIdx = [];
  for (let j = 0; j < nComp; j++) if (!isFixed[j]) actIdx.push(j);

  const eqInit = solveEquilibrium(tableau, { tol: Math.min(0.01 * eps, 1e-12), maxIter: Math.max(maxIter, 100) });
  let X = [...eqInit.comp_free];
  let spConc = [...eqInit.species_conc];
  let totC = [...eqInit.comp_total_calc];
  for (const j of actIdx) totC[j] = Number(tableau.components[j].tot_c ?? 0);

  const recordedTimes = [];
  const recordedSp = [];
  const recordedX = [];
  const recordedTot = [];
  const span = tEnd - tStart;

  let outPtr = 0;
  while (outPtr < outTimes.length && Math.abs(outTimes[outPtr] - tStart) <= 1e-12 * Math.max(1, Math.abs(span))) {
    recordedTimes.push(outTimes[outPtr]);
    recordedSp.push([...spConc]);
    recordedX.push([...X]);
    recordedTot.push([...totC]);
    outPtr++;
  }

  const nseq = [2, 4, 6, 8, 10, 12, 14];
  const kMaxx = nseq.length - 1;
  const tolNr = Math.min(0.01 * eps, 1e-11);
  let t = tStart;

  let hAllow = sizecheck(reactions, X.map((v) => Math.max(v, TINY)));
  let h =
    firstStep && firstStep > 0
      ? Number(firstStep)
      : Math.min(0.01 * span, 0.5 * hAllow, outPtr < outTimes.length ? outTimes[outPtr] - t : span);
  h = Math.max(h, 1e-12 * span);

  const posTots = actIdx.map((j) => Math.abs(totC[j])).filter((v) => v > 0);
  const globalScale = posTots.length ? Math.min(...posTots) * 1e-3 : 1e-12;

  let stepsAccepted = 0;
  let stepsRejected = 0;

  for (let step = 0; step < maxSteps; step++) {
    if (t >= tEnd - 1e-12 * Math.max(1, Math.abs(span))) break;

    const nextTarget = outPtr < outTimes.length ? outTimes[outPtr] : tEnd;
    if (szck !== null && szck > 0) {
      hAllow = sizecheck(reactions, X.map((v) => Math.max(v, TINY)));
      h = Math.min(h, szck * hAllow);
    }

    let hitTarget = false;
    let hTry = h;
    if (t + h >= nextTarget) {
      hTry = nextTarget - t;
      hitTarget = true;
    }
    if (hTry <= 0) break;

    let acceptedStep = false;
    let hCur = hTry;
    const yscal = actIdx.map((j) => Math.max(Math.abs(totC[j]), globalScale));

    for (let retry = 0; retry < 25; retry++) {
      const dTab = Array.from({ length: actIdx.length }, () => new Array(kMaxx + 1).fill(0));
      const xHist = new Array(kMaxx + 1).fill(0);
      let bestTot = null;
      let bestX = null;
      let stepOk = false;
      let errmax = 1e300;

      for (let k = 0; k <= kMaxx; k++) {
        const ns = nseq[k];
        const est = cnfancy(Aeq, lnKeq, Akin, Bkin, kKin, actIdx, totC, X, hCur, ns, tolNr, maxIter);
        if (!est.ok) {
          stepOk = false;
          break;
        }
        const xest = Math.pow(hCur / ns, 2);
        const yestAct = actIdx.map((j) => est.tot[j]);
        const { yz, dy } = pzextr(k, xest, yestAct, dTab, xHist);

        bestX = est.X;
        bestTot = [...est.tot];
        for (let a = 0; a < actIdx.length; a++) bestTot[actIdx[a]] = yz[a];

        if (k >= 1) {
          errmax = 0;
          let allNonNeg = true;
          for (let a = 0; a < actIdx.length; a++) {
            const sc = Math.max(yscal[a], Math.abs(yz[a]));
            const e = Math.abs(dy[a]) / sc / eps;
            if (e > errmax) errmax = e;
            if (yz[a] < -1e-12 * sc) allNonNeg = false;
          }
          if (errmax <= 1.0 && allNonNeg) {
            stepOk = true;
            break;
          }
        }
      }

      if (stepOk && bestTot && bestX) {
        for (const j of actIdx) {
          if (bestTot[j] < 0 && bestTot[j] > -1e-10 * globalScale) bestTot[j] = 0;
        }
        const eqSol = solveFixedPartition(
          Aeq,
          logKeq,
          bestTot,
          compTypes,
          cFixed,
          Math.min(0.01 * eps, 1e-12),
          maxIter,
          bestX
        );
        if (eqSol.converged) {
          t += hCur;
          X = eqSol.X;
          spConc = eqSol.spConc;
          totC = bestTot;
          for (let j = 0; j < nComp; j++) {
            if (isFixed[j]) {
              let s = 0;
              for (let i = 0; i < nEq; i++) s += Aeq[i][j] * spConc[i];
              totC[j] = s;
            }
          }
          stepsAccepted++;
          acceptedStep = true;

          if (!hitTarget || hCur < hTry) {
            if (errmax < 1e-4) h = hCur * 2.0;
            else h = hCur * Math.min(2.0, Math.max(0.5, 0.9 * Math.pow(errmax, -0.25)));
          } else if (errmax < 0.1) {
            h = Math.max(h, hCur * 1.5);
          }
          break;
        }
      }

      stepsRejected++;
      hCur *= 0.5;
      hitTarget = false;
      if (hCur < 1e-14 * Math.max(1, span)) break;
    }

    if (!acceptedStep) {
      return {
        times: recordedTimes,
        species_names: ordered.slice(0, nEq).map((s) => s.name),
        species_conc: recordedSp,
        comp_names: tableau.components.map((c) => c.name),
        comp_free: recordedX,
        comp_total: recordedTot,
        steps_accepted: stepsAccepted,
        steps_rejected: stepsRejected,
        converged: false,
      };
    }

    while (outPtr < outTimes.length && Math.abs(t - outTimes[outPtr]) <= 1e-11 * Math.max(1, Math.abs(span))) {
      recordedTimes.push(outTimes[outPtr]);
      recordedSp.push([...spConc]);
      recordedX.push([...X]);
      recordedTot.push([...totC]);
      outPtr++;
    }
  }

  return {
    times: recordedTimes,
    species_names: ordered.slice(0, nEq).map((s) => s.name),
    species_conc: recordedSp,
    comp_names: tableau.components.map((c) => c.name),
    comp_free: recordedX,
    comp_total: recordedTot,
    steps_accepted: stepsAccepted,
    steps_rejected: stepsRejected,
    converged: t >= tEnd - 1e-10 * Math.max(1, Math.abs(span)),
  };
}

/**
 * Compute thermodynamic equilibrium overlay concentrations for a kinetic tableau
 * by replacing reversible product components with equilibrium species (if applicable)
 * or integrating out to steady state.
 */
export function computeKineticEquilibriumOverlay(tableau, tEnd = 200.0) {
  const kin = tableau.species.filter((s) => Number(s.rn_pair ?? 0) !== 0);
  if (kin.length === 0) return solveEquilibrium(tableau);

  // Try exact analytical reduction when each reversible reaction has a single
  // dedicated product component with coefficient 1 (e.g. M2+ + L2- <-> ML).
  const { A, ordered, nEq } = buildMassLawAndMoleBalance(tableau);
  const reactions = extractReactions(ordered, A, nEq);
  const canReduce =
    reactions.length > 0 &&
    reactions.every((r) => r.kf > 0 && r.kb > 0 && r.products.length === 1 && r.products[0][1] === 1);

  if (canReduce) {
    const elimSet = new Set(reactions.map((r) => r.products[0][0]));
    const keepIdx = [];
    for (let j = 0; j < tableau.components.length; j++) if (!elimSet.has(j)) keepIdx.push(j);

    // Map eliminated component -> { reactants stoich on keepIdx, logKeq }
    const elimMap = new Map();
    let validReduction = true;
    for (const r of reactions) {
      const pIdx = r.products[0][0];
      if (r.reactants.some(([rj]) => elimSet.has(rj))) {
        validReduction = false;
        break;
      }
      elimMap.set(pIdx, {
        reactants: r.reactants,
        logK: Math.log10(r.kf / r.kb),
      });
    }

    if (validReduction) {
      const newComps = keepIdx.map((j) => ({ ...tableau.components[j] }));
      const keepPos = new Map(keepIdx.map((j, pos) => [j, pos]));
      // Fold initial tot_c of eliminated product components into reactant totals
      for (const r of reactions) {
        const pIdx = r.products[0][0];
        const pTot = Number(tableau.components[pIdx].tot_c ?? 0);
        for (const [rj, sto] of r.reactants) {
          newComps[keepPos.get(rj)].tot_c = Number(newComps[keepPos.get(rj)].tot_c ?? 0) + sto * pTot;
        }
      }
      const newSpecies = ordered.slice(0, nEq).map((sp) => {
        const newStoich = new Array(keepIdx.length).fill(0);
        let newLogK = Number(sp.log_k);
        for (let j = 0; j < tableau.components.length; j++) {
          const v = Number(sp.stoich[j]);
          if (v === 0) continue;
          if (elimMap.has(j)) {
            const info = elimMap.get(j);
            newLogK += v * info.logK;
            for (const [rj, sto] of info.reactants) {
              newStoich[keepPos.get(rj)] += v * sto;
            }
          } else {
            newStoich[keepPos.get(j)] += v;
          }
        }
        return { name: sp.name, stoich: newStoich, log_k: newLogK, rn_pair: 0 };
      });
      const reducedTab = {
        name: `${tableau.name}_full_eq`,
        description: "Reduced thermodynamic equilibrium target",
        components: newComps,
        species: newSpecies,
      };
      return solveEquilibrium(reducedTab, { tol: 1e-13 });
    }
  }

  // Fallback: integrate far past tEnd
  const longRun = solveKinetics(tableau, { tStart: 0, tEnd: Math.max(tEnd * 10, 1000), nOut: 5, eps: 1e-8 });
  return {
    species_names: longRun.species_names,
    species_conc: longRun.species_conc[longRun.species_conc.length - 1],
    converged: longRun.converged,
  };
}

// ============================================================================
// Built-in Presets (matching python/kinetql/tableau.py)
// ============================================================================

const PRESET_DATA = {
  hg_cl_cysteine: {
    name: "hg_cl_cysteine",
    description:
      "JAVEQUIL reference 14-species Hg2+-Cl--cysteine-H+ aquatic speciation problem (Hudson & Giambalvo, UIUC, 1998).",
    components: [
      { name: "H+", tot_c: 2e-4, comp_type: CompType.FIXED, c_fixed: 1e-8 },
      { name: "Hg2+", tot_c: 1e-8, comp_type: CompType.TOTC, c_fixed: null },
      { name: "Cl-", tot_c: 1e-2, comp_type: CompType.TOTC, c_fixed: null },
      { name: "cys2-", tot_c: 2e-5, comp_type: CompType.TOTC, c_fixed: null },
    ],
    species: [
      { name: "Hg2+", stoich: [0, 1, 0, 0], log_k: 0.0, rn_pair: 0 },
      { name: "HgCl+", stoich: [0, 1, 1, 0], log_k: 7.0, rn_pair: 0 },
      { name: "HgCl2", stoich: [0, 1, 2, 0], log_k: 14.2, rn_pair: 0 },
      { name: "HgOH+", stoich: [-1, 1, 0, 0], log_k: -4.0, rn_pair: 0 },
      { name: "Hg(OH)2", stoich: [-2, 1, 0, 0], log_k: -8.0, rn_pair: 0 },
      { name: "HgOHCl", stoich: [-1, 1, 1, 0], log_k: 3.0, rn_pair: 0 },
      { name: "cys2-", stoich: [0, 0, 0, 1], log_k: 0.0, rn_pair: 0 },
      { name: "Hcys-", stoich: [1, 0, 0, 1], log_k: 10.0, rn_pair: 0 },
      { name: "H2cys", stoich: [2, 0, 0, 1], log_k: 16.0, rn_pair: 0 },
      { name: "Hg-cys", stoich: [0, 1, 0, 1], log_k: 17.0, rn_pair: 0 },
      { name: "Hg(cys)2", stoich: [0, 1, 0, 2], log_k: 25.0, rn_pair: 0 },
      { name: "H+", stoich: [1, 0, 0, 0], log_k: 0.0, rn_pair: 0 },
      { name: "OH-", stoich: [-1, 0, 0, 0], log_k: -14.0, rn_pair: 0 },
      { name: "Cl-", stoich: [0, 0, 1, 0], log_k: 0.0, rn_pair: 0 },
    ],
    default_sweep: { component: "H+", mode: "pX", start: 2.0, stop: 12.0, points: 51, label: "pH" },
    default_kinetics: null,
  },

  carbonate_ph: {
    name: "carbonate_ph",
    description:
      "Closed aquatic carbonate system (CT = 1 mM, pKa1 = 6.35, pKa2 = 10.33) demonstrating Bjerrum speciation vs pH.",
    components: [
      { name: "H+", tot_c: 0.0, comp_type: CompType.FIXED, c_fixed: 1e-7 },
      { name: "CO3 2-", tot_c: 1e-3, comp_type: CompType.TOTC, c_fixed: null },
    ],
    species: [
      { name: "H2CO3*", stoich: [2, 1], log_k: 16.68, rn_pair: 0 },
      { name: "HCO3-", stoich: [1, 1], log_k: 10.33, rn_pair: 0 },
      { name: "CO3 2-", stoich: [0, 1], log_k: 0.0, rn_pair: 0 },
      { name: "H+", stoich: [1, 0], log_k: 0.0, rn_pair: 0 },
      { name: "OH-", stoich: [-1, 0], log_k: -14.0, rn_pair: 0 },
    ],
    default_sweep: { component: "H+", mode: "pX", start: 2.0, stop: 13.0, points: 56, label: "pH" },
    default_kinetics: null,
  },

  fe_oh_precipitation: {
    name: "fe_oh_precipitation",
    description:
      "Ferric hydroxide precipitation system (amorphous ferrihydrite, log Ksp = -37.11, log *Ks0 = 4.89) demonstrating JAVEQUIL UNDERSATURATED/SATURATED solid-phase switching and amphoteric re-dissolution at high pH.",
    components: [
      { name: "H+", tot_c: 0.0, comp_type: CompType.FIXED, c_fixed: 1e-7 },
      { name: "Fe(OH)3(s)", tot_c: 1e-4, comp_type: CompType.UNDERSATURATED, c_fixed: 1.0 },
    ],
    species: [
      { name: "Fe3+", stoich: [3, 1], log_k: 4.89, rn_pair: 0 },
      { name: "FeOH2+", stoich: [2, 1], log_k: 2.7, rn_pair: 0 },
      { name: "Fe(OH)2+", stoich: [1, 1], log_k: -0.78, rn_pair: 0 },
      { name: "Fe(OH)3(aq)", stoich: [0, 1], log_k: -7.11, rn_pair: 0 },
      { name: "Fe(OH)4-", stoich: [-1, 1], log_k: -16.71, rn_pair: 0 },
      { name: "H+", stoich: [1, 0], log_k: 0.0, rn_pair: 0 },
      { name: "OH-", stoich: [-1, 0], log_k: -14.0, rn_pair: 0 },
    ],
    default_sweep: { component: "H+", mode: "pX", start: 1.0, stop: 13.5, points: 51, label: "pH" },
    default_kinetics: null,
  },

  metal_ligand_kinetics: {
    name: "metal_ligand_kinetics",
    description:
      "Coupled kinetic complexation (M2+ + L2- <-> ML, kf = 1e5 M^-1 s^-1, kb = 1e-2 s^-1, logK_eq = 7.0) with instantaneous metal hydrolysis (M2+/MOH+/M(OH)2) and ligand protonation (L2-/HL-/H2L) at pH 7.",
    components: [
      { name: "M2+", tot_c: 1e-6, comp_type: CompType.TOTC, c_fixed: null },
      { name: "L2-", tot_c: 2e-6, comp_type: CompType.TOTC, c_fixed: null },
      { name: "ML", tot_c: 0.0, comp_type: CompType.TOTC, c_fixed: null },
      { name: "H+", tot_c: 0.0, comp_type: CompType.FIXED, c_fixed: 1e-7 },
    ],
    species: [
      { name: "M2+", stoich: [1, 0, 0, 0], log_k: 0.0, rn_pair: 0 },
      { name: "MOH+", stoich: [1, 0, 0, -1], log_k: -7.5, rn_pair: 0 },
      { name: "M(OH)2", stoich: [1, 0, 0, -2], log_k: -16.0, rn_pair: 0 },
      { name: "L2-", stoich: [0, 1, 0, 0], log_k: 0.0, rn_pair: 0 },
      { name: "HL-", stoich: [0, 1, 0, 1], log_k: 7.5, rn_pair: 0 },
      { name: "H2L", stoich: [0, 1, 0, 2], log_k: 12.0, rn_pair: 0 },
      { name: "ML", stoich: [0, 0, 1, 0], log_k: 0.0, rn_pair: 0 },
      { name: "H+", stoich: [0, 0, 0, 1], log_k: 0.0, rn_pair: 0 },
      { name: "OH-", stoich: [0, 0, 0, -1], log_k: -14.0, rn_pair: 0 },
      { name: "rxn1_fwd", stoich: [1, 1, 0, 0], log_k: 5.0, rn_pair: 1 },
      { name: "rxn1_rev", stoich: [0, 0, 1, 0], log_k: -2.0, rn_pair: -1 },
    ],
    default_sweep: { component: "H+", mode: "pX", start: 4.0, stop: 10.0, points: 31, label: "pH" },
    default_kinetics: { t_start: 0.0, t_end: 200.0, n_out: 81, eps: 1e-8, szck: 0.5 },
  },
};

export function listPresets() {
  return Object.keys(PRESET_DATA);
}

export function getPreset(name) {
  const key = String(name).trim().toLowerCase();
  if (!(key in PRESET_DATA)) {
    throw new Error(`Unknown preset "${name}". Available: ${listPresets().join(", ")}`);
  }
  return cloneTableau(PRESET_DATA[key]);
}

export const PRESETS = PRESET_DATA;
