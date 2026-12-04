/**
 * OMDI Numerical Analysis, Linear Algebra, Simplex LP & 2D Spectral Imaging Engine
 * Pure ES Module (zero dependencies — works in modern browsers and Node.js v22+).
 */

// ---------------------------------------------------------------------------
// Safe Recursive-Descent Math Expression Evaluator
// ---------------------------------------------------------------------------

const MATH_FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  log: Math.log,
  ln: Math.log,
  log10: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
};

const MATH_CONSTS = {
  pi: Math.PI,
  e: Math.E,
};

function tokenizeExpr(expr) {
  const tokens = [];
  let i = 0;
  const s = expr.replace(/\*\*/g, '^');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      while (i < s.length && /[0-9.]/.test(s[i])) i++;
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        i++;
        if (i < s.length && (s[i] === '+' || s[i] === '-')) i++;
        while (i < s.length && /[0-9]/.test(s[i])) i++;
      }
      tokens.push({ type: 'num', value: parseFloat(s.slice(start, i)) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let start = i;
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) i++;
      tokens.push({ type: 'id', value: s.slice(start, i) });
      continue;
    }
    if ('+-*/^%(),'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected character in expression: "${ch}"`);
  }
  return tokens;
}

export function compileExpr(expr, varNames = ['x']) {
  const tokens = tokenizeExpr(expr);
  let pos = 0;

  function peek() {
    return tokens[pos] || null;
  }
  function consume() {
    return tokens[pos++];
  }

  function parseAddSub() {
    let node = parseMulDiv();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      const left = node;
      node = op === '+' ? (env) => left(env) + right(env) : (env) => left(env) - right(env);
    }
    return node;
  }

  function parseMulDiv() {
    let node = parsePower();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
      const op = consume().value;
      const right = parsePower();
      const left = node;
      if (op === '*') node = (env) => left(env) * right(env);
      else if (op === '/') node = (env) => left(env) / right(env);
      else node = (env) => left(env) % right(env);
    }
    return node;
  }

  function parsePower() {
    let node = parseUnary();
    if (peek() && peek().type === 'op' && peek().value === '^') {
      consume();
      const right = parsePower();
      const left = node;
      node = (env) => Math.pow(left(env), right(env));
    }
    return node;
  }

  function parseUnary() {
    if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const sub = parseUnary();
      return op === '-' ? (env) => -sub(env) : sub;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.type === 'num') {
      consume();
      const v = tok.value;
      return () => v;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const inner = parseAddSub();
      if (!peek() || peek().value !== ')') throw new Error('Missing closing parenthesis');
      consume();
      return inner;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.value;
      if (peek() && peek().type === 'op' && peek().value === '(') {
        consume();
        const args = [];
        if (!peek() || peek().value !== ')') {
          args.push(parseAddSub());
          while (peek() && peek().value === ',') {
            consume();
            args.push(parseAddSub());
          }
        }
        if (!peek() || peek().value !== ')') throw new Error(`Missing ')' after ${name}(`);
        consume();
        if (name === 'pow' && args.length === 2) {
          return (env) => Math.pow(args[0](env), args[1](env));
        }
        const fn = MATH_FUNCS[name.toLowerCase()];
        if (!fn) throw new Error(`Unknown function: ${name}`);
        return (env) => fn(args[0](env));
      }
      if (varNames.includes(name)) {
        return (env) => env[name];
      }
      if (Object.prototype.hasOwnProperty.call(MATH_CONSTS, name.toLowerCase())) {
        const cv = MATH_CONSTS[name.toLowerCase()];
        return () => cv;
      }
      throw new Error(`Unknown identifier: ${name}`);
    }
    throw new Error(`Unexpected token: ${tok.value}`);
  }

  const astFn = parseAddSub();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token: ${tokens[pos].value}`);
  }
  return (...vals) => {
    const env = {};
    for (let i = 0; i < varNames.length; i++) env[varNames[i]] = vals[i];
    return astFn(env);
  };
}

// ---------------------------------------------------------------------------
// 1D & 2D Interpolation
// ---------------------------------------------------------------------------

function sortXY(xs, ys) {
  const pairs = xs.map((x, i) => [Number(x), Number(ys[i])]).sort((a, b) => a[0] - b[0]);
  return {
    x: pairs.map((p) => p[0]),
    y: pairs.map((p) => p[1]),
  };
}

function bracketIndex(x, xp) {
  let lo = 0;
  let hi = x.length - 1;
  if (xp <= x[0]) return 0;
  if (xp >= x[hi]) return hi - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid] > xp) hi = mid;
    else lo = mid;
  }
  return lo;
}

export function linearInterpolate(xp, xs, ys) {
  const { x, y } = sortXY(xs, ys);
  const i = bracketIndex(x, xp);
  const t = (xp - x[i]) / (x[i + 1] - x[i]);
  return y[i] + t * (y[i + 1] - y[i]);
}

export function cubicLagrangeInterpolate(xp, xs, ys) {
  const { x, y } = sortXY(xs, ys);
  const n = x.length;
  if (n < 4) return linearInterpolate(xp, x, y);
  const i = bracketIndex(x, xp);
  const start = Math.max(0, Math.min(i - 1, n - 4));
  let total = 0;
  for (let a = 0; a < 4; a++) {
    let term = y[start + a];
    const xa = x[start + a];
    for (let b = 0; b < 4; b++) {
      if (a !== b) term *= (xp - x[start + b]) / (xa - x[start + b]);
    }
    total += term;
  }
  return total;
}

export function splineSecondDerivatives(xs, ys, yp1 = null, ypn = null) {
  const { x, y } = sortXY(xs, ys);
  const n = x.length;
  const y2 = new Array(n).fill(0);
  if (n <= 2) return { x, y, y2 };
  const u = new Array(n - 1).fill(0);

  if (yp1 === null || yp1 > 0.99e30) {
    y2[0] = 0;
    u[0] = 0;
  } else {
    y2[0] = -0.5;
    const h0 = x[1] - x[0];
    u[0] = (3 / h0) * ((y[1] - y[0]) / h0 - yp1);
  }

  for (let i = 1; i < n - 1; i++) {
    const sig = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]);
    const p = sig * y2[i - 1] + 2;
    y2[i] = (sig - 1) / p;
    const dd = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1]);
    u[i] = ((6 * dd) / (x[i + 1] - x[i - 1]) - sig * u[i - 1]) / p;
  }

  let qn = 0;
  let un = 0;
  if (ypn !== null && ypn <= 0.99e30) {
    qn = 0.5;
    const hn = x[n - 1] - x[n - 2];
    un = (3 / hn) * (ypn - (y[n - 1] - y[n - 2]) / hn);
  }

  y2[n - 1] = (un - qn * u[n - 2]) / (qn * y2[n - 2] + 1);
  for (let k = n - 2; k >= 0; k--) {
    y2[k] = y2[k] * y2[k + 1] + u[k];
  }
  return { x, y, y2 };
}

export function cubicSplineEval(xp, x, y, y2) {
  const klo = bracketIndex(x, xp);
  const khi = klo + 1;
  const h = x[khi] - x[klo];
  const a = (x[khi] - xp) / h;
  const b = (xp - x[klo]) / h;
  return a * y[klo] + b * y[khi] + ((a * a * a - a) * y2[klo] + (b * b * b - b) * y2[khi]) * ((h * h) / 6);
}

export function cubicSplineInterpolate(xps, xs, ys) {
  const { x, y, y2 } = splineSecondDerivatives(xs, ys);
  if (Array.isArray(xps)) return xps.map((xp) => cubicSplineEval(xp, x, y, y2));
  return cubicSplineEval(xps, x, y, y2);
}

// ---------------------------------------------------------------------------
// Curve Fitting, Integration, RK4, Brent Root Finder, Special Functions
// ---------------------------------------------------------------------------

function solveLinearReal(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < 1e-15) throw new Error('Singular linear system');
    if (piv !== col) [M[col], M[piv]] = [M[piv], M[col]];
    const diag = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

export function evalPoly(x, coeffs) {
  let acc = 0;
  for (let i = coeffs.length - 1; i >= 0; i--) acc = acc * x + coeffs[i];
  return acc;
}

export function polyFit(xs, ys, order) {
  const n = xs.length;
  const m = Math.min(Math.max(0, order), n - 1);
  const k = m + 1;
  const ata = Array.from({ length: k }, () => new Array(k).fill(0));
  const aty = new Array(k).fill(0);

  for (let idx = 0; idx < n; idx++) {
    const x = xs[idx];
    const y = ys[idx];
    const pows = new Array(2 * k).fill(1);
    for (let p = 1; p < 2 * k; p++) pows[p] = pows[p - 1] * x;
    for (let r = 0; r < k; r++) {
      aty[r] += pows[r] * y;
      for (let c = 0; c < k; c++) ata[r][c] += pows[r + c];
    }
  }
  const coeffs = solveLinearReal(ata, aty);
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const pred = evalPoly(xs[i], coeffs);
    ssRes += (ys[i] - pred) ** 2;
    ssTot += (ys[i] - meanY) ** 2;
  }
  return {
    order: m,
    coeffs,
    rSquared: ssTot > 0 ? 1 - ssRes / ssTot : 1,
    rmse: Math.sqrt(ssRes / n),
  };
}

export function expFit(xs, ys, tol = 1e-8, maxIter = 512) {
  const { x, y } = sortXY(xs, ys);
  const n = x.length;
  if (n < 3) throw new Error('expFit requires at least 3 points');

  let b = y[n - 1] >= y[0] ? 0.4 : -0.4;
  let a = 1;
  let c = Math.min(...y) - 1;

  try {
    const denomY = (y[1] - y[0]) * (x[n - 1] - x[n - 2]);
    const numerY = (y[n - 1] - y[n - 2]) * (x[1] - x[0]);
    const denomX = x[n - 1] + x[n - 2] - x[1] - x[0];
    if (denomY !== 0 && denomX !== 0 && Math.abs(numerY / denomY) > 0) {
      b = (2 * Math.log(Math.abs(numerY / denomY))) / denomX;
    }
    if (Math.abs(b) < 1e-6) b = y[n - 1] >= y[0] ? 0.4 : -0.4;
    const expMid = Math.exp(Math.max(-40, Math.min(40, 0.5 * b * (x[n - 1] + x[n - 2]))));
    a = (y[n - 1] - y[n - 2]) / ((x[n - 1] - x[n - 2]) * expMid * b);
    const mid = Math.floor(n / 2);
    c = y[mid] - a * Math.exp(Math.max(-40, Math.min(40, b * x[mid])));
  } catch {
    // keep safe defaults
  }

  const sse = (av, bv, cv) => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const r = y[i] - (cv + av * Math.exp(Math.max(-500, Math.min(500, bv * x[i]))));
      s += r * r;
    }
    return s;
  };

  let err = sse(a, b, c);
  let lam = 1e-4;
  let converged = false;

  for (let iter = 0; iter < maxIter; iter++) {
    const jtj = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const jtr = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const ex = Math.exp(Math.max(-500, Math.min(500, b * x[i])));
      const r = y[i] - (c + a * ex);
      const j = [ex, a * x[i] * ex, 1];
      for (let p = 0; p < 3; p++) {
        jtr[p] += j[p] * r;
        for (let q = 0; q < 3; q++) jtj[p][q] += j[p] * j[q];
      }
    }
    let accepted = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const M = jtj.map((row, r) => row.map((v, col) => (r === col ? v + lam * Math.max(v, 1e-12) : v)));
      try {
        const d = solveLinearReal(M, jtr);
        const na = a + d[0];
        const nb = b + d[1];
        const nc = c + d[2];
        if (!Number.isFinite(na) || !Number.isFinite(nb) || !Number.isFinite(nc)) {
          lam *= 10;
          continue;
        }
        const nerr = sse(na, nb, nc);
        if (nerr <= err) {
          const imp = Math.abs(err - nerr);
          a = na; b = nb; c = nc; err = nerr;
          lam = Math.max(lam * 0.3, 1e-12);
          accepted = true;
          if (imp < tol && Math.hypot(d[0], d[1], d[2]) < Math.sqrt(tol)) converged = true;
          break;
        }
        lam *= 5;
      } catch {
        lam *= 10;
      }
    }
    if (converged || !accepted) break;
  }

  const meanY = y.reduce((s, v) => s + v, 0) / n;
  const ssTot = y.reduce((s, v) => s + (v - meanY) ** 2, 0);
  return {
    A: c,
    B: b,
    C: a > 0 ? Math.log(a) : null,
    a,
    b,
    c,
    converged: converged || err < 1e-10,
    rSquared: ssTot > 0 ? 1 - err / ssTot : 1,
    rmse: Math.sqrt(err / n),
  };
}

export function integrateTrapezoid(xs, ys) {
  let sum = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    sum += 0.5 * (ys[i] + ys[i + 1]) * (xs[i + 1] - xs[i]);
  }
  return sum;
}

export function integrateSimpson13(xs, ys) {
  const n = xs.length;
  const dx = xs[1] - xs[0];
  if (n % 2 === 1) {
    let odd = 0;
    let even = 0;
    for (let i = 1; i < n - 1; i += 2) odd += ys[i];
    for (let i = 2; i < n - 2; i += 2) even += ys[i];
    return (dx * (ys[0] + ys[n - 1] + 4 * odd + 2 * even)) / 3;
  }
  return integrateSimpson13(xs.slice(0, -1), ys.slice(0, -1)) + 0.5 * (ys[n - 2] + ys[n - 1]) * (xs[n - 1] - xs[n - 2]);
}

export function integrateRomberg(f, a, b, maxOrder = 10, tol = 1e-10) {
  const fn = typeof f === 'string' ? compileExpr(f, ['x']) : f;
  const table = [];
  let h = b - a;
  table.push([0.5 * h * (fn(a) + fn(b))]);
  for (let k = 1; k < maxOrder; k++) {
    h *= 0.5;
    let sum = 0;
    const count = 1 << (k - 1);
    for (let i = 1; i <= count; i++) sum += fn(a + (2 * i - 1) * h);
    const row = [0.5 * table[k - 1][0] + h * sum];
    let factor = 4;
    for (let m = 1; m <= k; m++) {
      row.push(row[m - 1] + (row[m - 1] - table[k - 1][m - 1]) / (factor - 1));
      factor *= 4;
    }
    table.push(row);
    if (k >= 2 && Math.abs(row[k] - table[k - 1][k - 1]) < tol) {
      return { value: row[k], table };
    }
  }
  return { value: table[table.length - 1][table.length - 1], table };
}

export function rk4Solve(f, x0, y0, dx, steps) {
  const fn = typeof f === 'string' ? compileExpr(f, ['x', 'y']) : f;
  let x = Number(x0);
  let y = Number(y0);
  const h = Number(dx);
  const xs = [x];
  const ys = [y];
  for (let i = 0; i < steps; i++) {
    const k1 = h * fn(x, y);
    const k2 = h * fn(x + 0.5 * h, y + 0.5 * k1);
    const k3 = h * fn(x + 0.5 * h, y + 0.5 * k2);
    const k4 = h * fn(x + h, y + k3);
    y += (k1 + 2 * (k2 + k3) + k4) / 6;
    x += h;
    xs.push(x);
    ys.push(y);
  }
  return { xs, ys };
}

export function zbrent(f, x1, x2, tol = 1e-10, maxIter = 255) {
  const fn = typeof f === 'string' ? compileExpr(f, ['x']) : f;
  const EPS = 1e-12;
  let a = x1;
  let b = x2;
  let fa = fn(a);
  let fb = fn(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) throw new Error('Root must be bracketed: f(x1) and f(x2) must have opposite signs');

  let c = b;
  let fc = fb;
  let d = b - a;
  let e = d;

  for (let iter = 0; iter < maxIter; iter++) {
    if (fb * fc > 0) {
      c = a; fc = fa; d = e = b - a;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b; b = c; c = a;
      fa = fb; fb = fc; fc = fa;
    }
    const tol1 = 2 * EPS * Math.abs(b) + 0.5 * tol;
    const xm = 0.5 * (c - b);
    if (Math.abs(xm) <= tol1 || fb === 0) return b;
    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p, q;
      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        q = fa / fc;
        const r = fb / fc;
        p = s * (2 * xm * q * (q - r) - (b - a) * (r - 1));
        q = (q - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      const min1 = 3 * xm * q - Math.abs(tol1 * q);
      const min2 = Math.abs(e * q);
      if (2 * p < Math.min(min1, min2)) {
        e = d;
        d = p / q;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }
    a = b;
    fa = fb;
    if (Math.abs(d) > tol1) b += d;
    else b += xm > 0 ? Math.abs(tol1) : -Math.abs(tol1);
    fb = fn(b);
  }
  throw new Error('Maximum iterations exceeded in zbrent');
}

// ---------------------------------------------------------------------------
// Two-Phase Simplex LP Solver
// ---------------------------------------------------------------------------

function pivotTableau(tab, rows, cols, pr, pc) {
  const inv = 1 / tab[pr][pc];
  for (let j = 0; j < cols; j++) tab[pr][j] *= inv;
  tab[pr][pc] = 1;
  for (let i = 0; i < rows; i++) {
    if (i === pr) continue;
    const factor = tab[i][pc];
    if (factor === 0) continue;
    for (let j = 0; j < cols; j++) tab[i][j] -= factor * tab[pr][j];
    tab[i][pc] = 0;
  }
}

export function solveSimplex({
  c,
  le = [],
  ge = [],
  eq = [],
  maximize = true,
  c0 = 0,
  tol = 1e-9,
  maxIter = 10000,
}) {
  const n = c.length;
  const sign = maximize ? 1 : -1;
  const obj = c.map((v) => sign * Number(v));

  const normRows = [];
  let oidx = 0;
  for (const [row, rhs] of le) {
    const r = row.map(Number);
    const b = Number(rhs);
    normRows.push(b < 0 ? { a: r.map((v) => -v), b: -b, kind: 'ge', oidx } : { a: r, b, kind: 'le', oidx });
    oidx++;
  }
  for (const [row, rhs] of ge) {
    const r = row.map(Number);
    const b = Number(rhs);
    normRows.push(b < 0 ? { a: r.map((v) => -v), b: -b, kind: 'le', oidx } : { a: r, b, kind: 'ge', oidx });
    oidx++;
  }
  for (const [row, rhs] of eq) {
    const r = row.map(Number);
    const b = Number(rhs);
    normRows.push(b < 0 ? { a: r.map((v) => -v), b: -b, kind: 'eq', oidx } : { a: r, b, kind: 'eq', oidx });
    oidx++;
  }

  const m = normRows.length;
  if (m === 0) {
    if (obj.some((v) => v > tol)) return { status: 'unbounded', objective: null, x: null, slacks: [], dual: [], iterations: 0 };
    return { status: 'optimal', objective: c0, x: new Array(n).fill(0), slacks: [], dual: [], iterations: 0 };
  }

  const slackCols = new Map();
  const artCols = new Map();
  let colCursor = n;
  normRows.forEach((row, i) => {
    if (row.kind === 'le' || row.kind === 'ge') slackCols.set(i, colCursor++);
  });
  const artStart = colCursor;
  normRows.forEach((row, i) => {
    if (row.kind === 'ge' || row.kind === 'eq') artCols.set(i, colCursor++);
  });

  const totalVars = colCursor;
  const rhsCol = totalVars;
  const numCols = totalVars + 1;
  const hasArt = artCols.size > 0;
  let numRows = hasArt ? m + 2 : m + 1;
  const tab = Array.from({ length: numRows }, () => new Array(numCols).fill(0));
  const basis = new Array(m).fill(-1);

  normRows.forEach((row, i) => {
    for (let j = 0; j < n; j++) tab[i][j] = row.a[j];
    tab[i][rhsCol] = row.b;
    if (row.kind === 'le') {
      const sc = slackCols.get(i);
      tab[i][sc] = 1;
      basis[i] = sc;
    } else if (row.kind === 'ge') {
      const sc = slackCols.get(i);
      const ac = artCols.get(i);
      tab[i][sc] = -1;
      tab[i][ac] = 1;
      basis[i] = ac;
    } else {
      const ac = artCols.get(i);
      tab[i][ac] = 1;
      basis[i] = ac;
    }
  });

  for (let j = 0; j < n; j++) tab[m][j] = -obj[j];

  let iterations = 0;
  function runSimplex(objRow, activeLimit) {
    while (iterations < maxIter) {
      let enter = -1;
      let best = -tol;
      for (let j = 0; j < activeLimit; j++) {
        if (tab[objRow][j] < best) {
          best = tab[objRow][j];
          enter = j;
        }
      }
      if (enter === -1) return 'optimal';

      let leave = -1;
      let minRatio = Infinity;
      for (let i = 0; i < m; i++) {
        const aij = tab[i][enter];
        if (aij > tol) {
          const ratio = tab[i][rhsCol] / aij;
          if (ratio < minRatio - tol || (Math.abs(ratio - minRatio) <= tol && leave !== -1 && basis[i] < basis[leave])) {
            minRatio = ratio;
            leave = i;
          }
        }
      }
      if (leave === -1) return 'unbounded';
      pivotTableau(tab, numRows, numCols, leave, enter);
      basis[leave] = enter;
      iterations++;
    }
    return 'max_iter';
  }

  if (hasArt) {
    const p1Row = m + 1;
    for (const ac of artCols.values()) tab[p1Row][ac] = 1;
    for (let i = 0; i < m; i++) {
      if (basis[i] >= artStart) {
        for (let j = 0; j < numCols; j++) tab[p1Row][j] -= tab[i][j];
      }
    }
    const st1 = runSimplex(p1Row, totalVars);
    if (st1 === 'max_iter') return { status: 'max_iter', objective: null, x: null, slacks: [], dual: [], iterations };
    if (Math.abs(tab[p1Row][rhsCol]) > 1e-6) {
      return { status: 'infeasible', objective: null, x: null, slacks: [], dual: [], iterations };
    }
    for (let i = 0; i < m; i++) {
      if (basis[i] >= artStart) {
        let pivCol = -1;
        for (let j = 0; j < artStart; j++) {
          if (Math.abs(tab[i][j]) > tol) {
            pivCol = j;
            break;
          }
        }
        if (pivCol !== -1) {
          pivotTableau(tab, numRows, numCols, i, pivCol);
          basis[i] = pivCol;
        }
      }
    }
    numRows = m + 1;
  }

  const st2 = runSimplex(m, artStart);
  if (st2 !== 'optimal') return { status: st2, objective: null, x: null, slacks: [], dual: [], iterations };

  const sol = new Array(artStart).fill(0);
  for (let i = 0; i < m; i++) {
    if (basis[i] < artStart) sol[basis[i]] = Math.abs(tab[i][rhsCol]) < tol ? 0 : tab[i][rhsCol];
  }
  const x = sol.slice(0, n);
  const objective = c0 + c.reduce((s, ci, j) => s + Number(ci) * x[j], 0);
  const slacks = new Array(m).fill(0);
  const dual = new Array(m).fill(0);
  normRows.forEach((row, i) => {
    const lhs = row.a.reduce((s, aij, j) => s + aij * x[j], 0);
    if (row.kind === 'le') {
      slacks[row.oidx] = Math.abs(row.b - lhs) < 1e-10 ? 0 : row.b - lhs;
      dual[row.oidx] = Math.abs(tab[m][slackCols.get(i)]) < 1e-10 ? 0 : sign * tab[m][slackCols.get(i)];
    } else if (row.kind === 'ge') {
      slacks[row.oidx] = Math.abs(lhs - row.b) < 1e-10 ? 0 : lhs - row.b;
      dual[row.oidx] = Math.abs(tab[m][slackCols.get(i)]) < 1e-10 ? 0 : -sign * tab[m][slackCols.get(i)];
    } else {
      slacks[row.oidx] = Math.abs(row.b - lhs) < 1e-10 ? 0 : Math.abs(row.b - lhs);
      dual[row.oidx] = 0;
    }
  });
  return { status: 'optimal', objective, x, slacks, dual, iterations };
}

// ---------------------------------------------------------------------------
// Real & Complex Matrix Algebra
// ---------------------------------------------------------------------------

export function toC(v) {
  if (typeof v === 'number') return { re: v, im: 0 };
  if (v && typeof v === 'object' && 're' in v) return { re: Number(v.re) || 0, im: Number(v.im) || 0 };
  return parseComplex(String(v));
}

export function parseComplex(str) {
  const s = String(str).trim().replace(/\s+/g, '').replace(/j/gi, 'i');
  if (!s) return { re: 0, im: 0 };
  if (!s.includes('i')) return { re: parseFloat(s) || 0, im: 0 };
  if (s === 'i' || s === '+i') return { re: 0, im: 1 };
  if (s === '-i') return { re: 0, im: -1 };
  const match = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)?([+-]?(?:\d+\.?\d*|\.\d+)?(?:e[+-]?\d+)?)i$/i);
  if (match) {
    const re = match[1] ? parseFloat(match[1]) : 0;
    let imStr = match[2];
    if (imStr === '' || imStr === '+') imStr = '1';
    else if (imStr === '-') imStr = '-1';
    return { re, im: parseFloat(imStr) };
  }
  return { re: parseFloat(s) || 0, im: 0 };
}

export function formatComplex(z, digits = 4) {
  const c = toC(z);
  const re = Math.abs(c.re) < 1e-10 ? 0 : Number(c.re.toFixed(digits));
  const im = Math.abs(c.im) < 1e-10 ? 0 : Number(c.im.toFixed(digits));
  if (im === 0) return String(re);
  if (re === 0) return `${im}i`;
  return im > 0 ? `${re}+${im}i` : `${re}${im}i`;
}

export const cAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const cDiv = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
export const cAbs = (a) => Math.hypot(a.re, a.im);
export const cConj = (a) => ({ re: a.re, im: -a.im });

function cleanC(z, tol = 1e-11) {
  return { re: Math.abs(z.re) < tol ? 0 : z.re, im: Math.abs(z.im) < tol ? 0 : z.im };
}

function toCMat(M) {
  return M.map((row) => row.map(toC));
}

export function matMultiply(A, B) {
  const a = toCMat(A);
  const b = toCMat(B);
  const m = a.length;
  const k = a[0].length;
  const n = b[0].length;
  if (k !== b.length) throw new Error(`Incompatible matrix shapes (${m}x${k}) * (${b.length}x${n})`);
  const out = Array.from({ length: m }, () => Array.from({ length: n }, () => ({ re: 0, im: 0 })));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      let acc = { re: 0, im: 0 };
      for (let t = 0; t < k; t++) acc = cAdd(acc, cMul(a[i][t], b[t][j]));
      out[i][j] = cleanC(acc);
    }
  }
  return out;
}

export function matIdentity(n) {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => ({ re: i === j ? 1 : 0, im: 0 })));
}

export function matPower(A, power) {
  const a = toCMat(A);
  const n = a.length;
  if (n !== a[0].length) throw new Error('Matrix power requires a square matrix');
  if (power < 0) return matPower(matInverse(a), -power);
  let res = matIdentity(n);
  let base = a;
  let exp = Math.floor(power);
  while (exp > 0) {
    if (exp & 1) res = matMultiply(res, base);
    exp >>= 1;
    if (exp > 0) base = matMultiply(base, base);
  }
  return res;
}

export function matTranspose(A, conjugate = false) {
  const a = toCMat(A);
  const r = a.length;
  const c = a[0].length;
  return Array.from({ length: c }, (_, j) => Array.from({ length: r }, (_, i) => (conjugate ? cConj(a[i][j]) : a[i][j])));
}

export function matRREF(A, tol = 1e-11) {
  const M = toCMat(A).map((r) => r.map((v) => ({ ...v })));
  const rows = M.length;
  const cols = M[0].length;
  let lead = 0;
  for (let r = 0; r < rows && lead < cols; r++) {
    let piv = r;
    for (let i = r + 1; i < rows; i++) {
      if (cAbs(M[i][lead]) > cAbs(M[piv][lead])) piv = i;
    }
    while (cAbs(M[piv][lead]) <= tol) {
      lead++;
      if (lead >= cols) return M.map((row) => row.map((v) => cleanC(v, tol)));
      piv = r;
      for (let i = r + 1; i < rows; i++) {
        if (cAbs(M[i][lead]) > cAbs(M[piv][lead])) piv = i;
      }
    }
    if (piv !== r) [M[r], M[piv]] = [M[piv], M[r]];
    const pv = M[r][lead];
    for (let j = 0; j < cols; j++) M[r][j] = cDiv(M[r][j], pv);
    for (let i = 0; i < rows; i++) {
      if (i !== r && cAbs(M[i][lead]) > tol) {
        const f = M[i][lead];
        for (let j = 0; j < cols; j++) M[i][j] = cSub(M[i][j], cMul(f, M[r][j]));
      }
    }
    lead++;
  }
  return M.map((row) => row.map((v) => cleanC(v, tol)));
}

export function matInverse(A, tol = 1e-11) {
  const a = toCMat(A);
  const n = a.length;
  if (n !== a[0].length) throw new Error('Matrix inverse requires a square matrix');
  const id = matIdentity(n);
  const aug = a.map((row, i) => [...row, ...id[i]]);
  const red = matRREF(aug, tol);
  for (let i = 0; i < n; i++) {
    if (cAbs(cSub(red[i][i], { re: 1, im: 0 })) > 1e-6) {
      throw new Error('Matrix is singular and cannot be inverted');
    }
  }
  return red.map((row) => row.slice(n).map((v) => cleanC(v, tol)));
}

export function matDet(A, tol = 1e-11) {
  const M = toCMat(A).map((r) => r.map((v) => ({ ...v })));
  const n = M.length;
  if (n !== M[0].length) throw new Error('Determinant requires a square matrix');
  let swaps = 0;
  for (let k = 0; k < n; k++) {
    let piv = k;
    for (let i = k + 1; i < n; i++) {
      if (cAbs(M[i][k]) > cAbs(M[piv][k])) piv = i;
    }
    if (cAbs(M[piv][k]) <= tol) return { re: 0, im: 0 };
    if (piv !== k) {
      [M[k], M[piv]] = [M[piv], M[k]];
      swaps++;
    }
    for (let i = k + 1; i < n; i++) {
      const f = cDiv(M[i][k], M[k][k]);
      for (let j = k + 1; j < n; j++) M[i][j] = cSub(M[i][j], cMul(f, M[k][j]));
    }
  }
  let det = { re: swaps % 2 ? -1 : 1, im: 0 };
  for (let i = 0; i < n; i++) det = cMul(det, M[i][i]);
  return cleanC(det, tol);
}

// ---------------------------------------------------------------------------
// 2D Radix-2 FFT & Spatial/Spectral Image Processing
// ---------------------------------------------------------------------------

export function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place radix-2 Cooley-Tukey 1D FFT on Float64Array real & imag buffers. */
export function fft1d(re, im, inverse = false) {
  const n = re.length;
  // Bit reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nwRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nwRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** 2D FFT on power-of-2 width x height arrays (stored row-major in Float64Array). */
export function fft2d(re, im, width, height, inverse = false) {
  const outRe = new Float64Array(re);
  const outIm = new Float64Array(im);
  const rowRe = new Float64Array(width);
  const rowIm = new Float64Array(width);

  for (let y = 0; y < height; y++) {
    const off = y * width;
    rowRe.set(outRe.subarray(off, off + width));
    rowIm.set(outIm.subarray(off, off + width));
    fft1d(rowRe, rowIm, inverse);
    outRe.set(rowRe, off);
    outIm.set(rowIm, off);
  }

  const colRe = new Float64Array(height);
  const colIm = new Float64Array(height);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      colRe[y] = outRe[y * width + x];
      colIm[y] = outIm[y * width + x];
    }
    fft1d(colRe, colIm, inverse);
    for (let y = 0; y < height; y++) {
      outRe[y * width + x] = colRe[y];
      outIm[y * width + x] = colIm[y];
    }
  }
  return { re: outRe, im: outIm, width, height };
}

export function fftLogSpectrum(gray, width, height) {
  const pw = nextPow2(width);
  const ph = nextPow2(height);
  const re = new Float64Array(pw * ph);
  const im = new Float64Array(pw * ph);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) re[y * pw + x] = gray[y * width + x];
  }
  const spec = fft2d(re, im, pw, ph, false);
  const out = new Float64Array(width * height);
  let maxVal = 0;
  const halfW = pw >> 1;
  const halfH = ph >> 1;
  for (let y = 0; y < height; y++) {
    const sy = ((y + halfH) % ph);
    for (let x = 0; x < width; x++) {
      const sx = ((x + halfW) % pw);
      const idx = sy * pw + sx;
      const val = Math.log1p(Math.hypot(spec.re[idx], spec.im[idx]));
      out[y * width + x] = val;
      if (val > maxVal) maxVal = val;
    }
  }
  if (maxVal > 0) {
    for (let i = 0; i < out.length; i++) out[i] = (out[i] / maxVal) * 255;
  }
  return out;
}

export function fftFilter2d(gray, width, height, mode = 'lowpass', cutoff = 0.25) {
  const pw = nextPow2(width);
  const ph = nextPow2(height);
  const re = new Float64Array(pw * ph);
  const im = new Float64Array(pw * ph);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) re[y * pw + x] = gray[y * width + x];
  }
  const spec = fft2d(re, im, pw, ph, false);
  const maxR = Math.hypot(pw / 2, ph / 2);

  for (let y = 0; y < ph; y++) {
    const dy = y <= ph / 2 ? y : y - ph;
    for (let x = 0; x < pw; x++) {
      const dx = x <= pw / 2 ? x : x - pw;
      const rNorm = Math.hypot(dx, dy) / maxR;
      const keep = mode === 'lowpass' ? rNorm <= cutoff : rNorm >= cutoff;
      if (!keep) {
        spec.re[y * pw + x] = 0;
        spec.im[y * pw + x] = 0;
      }
    }
  }

  const inv = fft2d(spec.re, spec.im, pw, ph, true);
  const out = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[y * width + x] = inv.re[y * pw + x];
  }
  return out;
}

export function convolve2dFFT(gray, width, height, kernel, kw, kh) {
  const pw = nextPow2(width + kw - 1);
  const ph = nextPow2(height + kh - 1);
  const aRe = new Float64Array(pw * ph);
  const aIm = new Float64Array(pw * ph);
  const bRe = new Float64Array(pw * ph);
  const bIm = new Float64Array(pw * ph);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) aRe[y * pw + x] = gray[y * width + x];
  }
  for (let y = 0; y < kh; y++) {
    for (let x = 0; x < kw; x++) bRe[y * pw + x] = kernel[y * kw + x];
  }

  const fa = fft2d(aRe, aIm, pw, ph, false);
  const fb = fft2d(bRe, bIm, pw, ph, false);
  const cRe = new Float64Array(pw * ph);
  const cIm = new Float64Array(pw * ph);
  for (let i = 0; i < pw * ph; i++) {
    cRe[i] = fa.re[i] * fb.re[i] - fa.im[i] * fb.im[i];
    cIm[i] = fa.re[i] * fb.im[i] + fa.im[i] * fb.re[i];
  }
  const res = fft2d(cRe, cIm, pw, ph, true);
  const out = new Float64Array(width * height);
  const ox = kw >> 1;
  const oy = kh >> 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = res.re[(y + oy) * pw + (x + ox)];
    }
  }
  return out;
}

export function edgeDetect(gray, width, height, operator = 'sobel') {
  const kv = operator === 'prewitt' ? 1 : 2;
  const out = new Float64Array(width * height);
  const at = (x, y) => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    return gray[cy * width + cx];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d1 =
        -at(x - 1, y - 1) - kv * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + kv * at(x, y + 1) + at(x + 1, y + 1);
      const d2 =
        -at(x - 1, y - 1) - kv * at(x - 1, y) - at(x - 1, y + 1) +
        at(x + 1, y - 1) + kv * at(x + 1, y) + at(x + 1, y + 1);
      out[y * width + x] = Math.abs(d1) + Math.abs(d2);
    }
  }
  return out;
}

export function localAdaptiveThreshold(gray, width, height, kp = 0.0, radius = 4) {
  const integ = new Float64Array((width + 1) * (height + 1));
  const stride = width + 1;
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x];
      integ[(y + 1) * stride + (x + 1)] = integ[y * stride + (x + 1)] + rowSum;
    }
  }
  const out = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    const r0 = Math.max(0, y - radius);
    const r1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const c0 = Math.max(0, x - radius);
      const c1 = Math.min(width, x + radius + 1);
      const sum =
        integ[r1 * stride + c1] -
        integ[r0 * stride + c1] -
        integ[r1 * stride + c0] +
        integ[r0 * stride + c0];
      const mean = sum / ((r1 - r0) * (c1 - c0));
      out[y * width + x] = gray[y * width + x] >= mean * (1 + kp) ? 255 : 0;
    }
  }
  return out;
}

export function invertImage(gray) {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] < mn) mn = gray[i];
    if (gray[i] > mx) mx = gray[i];
  }
  const out = new Float64Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = mx - gray[i] + mn;
  return out;
}

export function scaleImage(gray, omin = 0, omax = 255) {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] < mn) mn = gray[i];
    if (gray[i] > mx) mx = gray[i];
  }
  const out = new Float64Array(gray.length);
  const rng = mx - mn;
  if (rng <= 0) {
    out.fill(omin);
    return out;
  }
  for (let i = 0; i < gray.length; i++) {
    out[i] = ((gray[i] - mn) / rng) * (omax - omin) + omin;
  }
  return out;
}

export function makeTestPattern(kind = 'rings', size = 128) {
  const n = size;
  const out = new Float64Array(n * n);
  const cx = (n - 1) / 2;
  const cy = (n - 1) / 2;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let val = 0;
      if (kind === 'checkerboard') {
        const cell = Math.max(4, n >> 3);
        val = (((Math.floor(x / cell) + Math.floor(y / cell)) & 1) ? 235 : 22);
      } else if (kind === 'rings') {
        const r = Math.hypot(x - cx, y - cy);
        val = 127.5 + 127.5 * Math.cos((2 * Math.PI * r) / Math.max(n / 6, 1));
      } else if (kind === 'shapes') {
        val = 28;
        if (x >= n * 0.14 && x < n * 0.44 && y >= n * 0.14 && y < n * 0.44) val = 212;
        if (Math.hypot(x - n * 0.68, y - n * 0.65) <= n * 0.2) val = 242;
        if (y >= n * 0.62 && y < n * 0.88 && x >= n * 0.12 && x < n * 0.38 && (x - n * 0.12) <= (y - n * 0.62)) val = 165;
        val += 18 * Math.sin(x * 12.9898 + y * 78.233);
      } else {
        // Lena-style geometric test card
        val = 38 + 82 * (x / Math.max(n - 1, 1));
        const oval = ((x - cx) / (0.28 * n)) ** 2 + ((y - cy * 0.92) / (0.34 * n)) ** 2;
        if (oval <= 1) val = 215;
        const inner = ((x - cx) / (0.14 * n)) ** 2 + ((y - cy * 0.85) / (0.14 * n)) ** 2;
        if (inner <= 1) val = 92;
        // Diagonal sash + resolution bars
        if (Math.abs((x - y) - n * 0.1) < n * 0.04 && y < n * 0.78) val = 245;
        if (y >= n * 0.82 && y < n * 0.94) {
          const step = Math.max(2, n >> 5);
          val = (Math.floor(x / step) & 1) ? 240 : 15;
        }
      }
      out[y * n + x] = Math.max(0, Math.min(255, val));
    }
  }
  return out;
}
