import {
  cubicLagrangeInterpolate,
  cubicSplineEval,
  splineSecondDerivatives,
  polyFit,
  evalPoly,
  expFit,
  integrateRomberg,
  rk4Solve,
  zbrent,
  solveSimplex,
  parseComplex,
  formatComplex,
  matMultiply,
  matPower,
  matTranspose,
  matRREF,
  matInverse,
  matDet,
  fftLogSpectrum,
  fftFilter2d,
  convolve2dFFT,
  edgeDetect,
  localAdaptiveThreshold,
  invertImage,
  scaleImage,
  makeTestPattern,
} from './math_engine.js';

import {
  GRAYSCALE_256_PALETTE,
  encodeGIF89a,
  decodeGIF89a,
  createGIFBlob,
} from './gif_encoder.js';

// ===========================================================================
// Tab Navigation
// ===========================================================================
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// ===========================================================================
// TAB 1: CURVES, SPLINES & CALCULUS
// ===========================================================================
let curvePoints = [
  { x: 0.0, y: 0.2 },
  { x: 1.2, y: 1.8 },
  { x: 2.5, y: 0.6 },
  { x: 3.8, y: 2.4 },
  { x: 5.0, y: 1.9 },
  { x: 6.2, y: 3.5 },
];

const curveCanvas = document.getElementById('curve-canvas');
const curveCtx = curveCanvas.getContext('2d');
const pointsTbody = document.querySelector('#points-table tbody');
const curveReadout = document.getElementById('curve-readout');

const PLOT_BOUNDS = { xMin: -0.5, xMax: 7.0, yMin: -1.0, yMax: 5.0 };

function worldToCanvas(x, y, canvas, b) {
  const pad = { l: 46, r: 16, t: 16, b: 32 };
  const w = canvas.width - pad.l - pad.r;
  const h = canvas.height - pad.t - pad.b;
  const cx = pad.l + ((x - b.xMin) / (b.xMax - b.xMin)) * w;
  const cy = pad.t + (1 - (y - b.yMin) / (b.yMax - b.yMin)) * h;
  return [cx, cy];
}

function canvasToWorld(cx, cy, canvas, b) {
  const pad = { l: 46, r: 16, t: 16, b: 32 };
  const w = canvas.width - pad.l - pad.r;
  const h = canvas.height - pad.t - pad.b;
  const x = b.xMin + ((cx - pad.l) / w) * (b.xMax - b.xMin);
  const y = b.yMin + (1 - (cy - pad.t) / h) * (b.yMax - b.yMin);
  return [x, y];
}

function drawAxes(ctx, canvas, b) {
  const pad = { l: 46, r: 16, t: 16, b: 32 };
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#080c14';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#1b263b';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#7b8fa8';
  ctx.font = '11px ui-monospace, monospace';

  const nx = 6;
  const ny = 5;
  for (let i = 0; i <= nx; i++) {
    const xVal = b.xMin + ((b.xMax - b.xMin) * i) / nx;
    const [cx] = worldToCanvas(xVal, b.yMin, canvas, b);
    ctx.beginPath();
    ctx.moveTo(cx, pad.t);
    ctx.lineTo(cx, h - pad.b);
    ctx.stroke();
    ctx.fillText(xVal.toFixed(1), cx - 10, h - 12);
  }
  for (let i = 0; i <= ny; i++) {
    const yVal = b.yMin + ((b.yMax - b.yMin) * i) / ny;
    const [, cy] = worldToCanvas(b.xMin, yVal, canvas, b);
    ctx.beginPath();
    ctx.moveTo(pad.l, cy);
    ctx.lineTo(w - pad.r, cy);
    ctx.stroke();
    ctx.fillText(yVal.toFixed(1), 6, cy + 4);
  }

  // Zero axes
  ctx.strokeStyle = '#334666';
  if (b.yMin <= 0 && b.yMax >= 0) {
    const [, cy0] = worldToCanvas(0, 0, canvas, b);
    ctx.beginPath();
    ctx.moveTo(pad.l, cy0);
    ctx.lineTo(w - pad.r, cy0);
    ctx.stroke();
  }
  if (b.xMin <= 0 && b.xMax >= 0) {
    const [cx0] = worldToCanvas(0, 0, canvas, b);
    ctx.beginPath();
    ctx.moveTo(cx0, pad.t);
    ctx.lineTo(cx0, h - pad.b);
    ctx.stroke();
  }
}

function getDynamicBounds(pts) {
  if (pts.length < 2) return PLOT_BOUNDS;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const dx = Math.max(1, xMax - xMin);
  const dy = Math.max(1, yMax - yMin);
  return {
    xMin: xMin - 0.12 * dx,
    xMax: xMax + 0.12 * dx,
    yMin: yMin - 0.25 * dy,
    yMax: yMax + 0.25 * dy,
  };
}

let activeBounds = PLOT_BOUNDS;

function renderPointsTable() {
  pointsTbody.innerHTML = '';
  curvePoints.forEach((pt, idx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><input type="number" step="0.1" value="${pt.x.toFixed(2)}" data-idx="${idx}" data-axis="x" /></td>
      <td><input type="number" step="0.1" value="${pt.y.toFixed(2)}" data-idx="${idx}" data-axis="y" /></td>
      <td><button class="btn btn-sm btn-danger" data-del="${idx}">&times;</button></td>
    `;
    pointsTbody.appendChild(tr);
  });

  pointsTbody.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.idx);
      curvePoints[i][e.target.dataset.axis] = parseFloat(e.target.value) || 0;
      renderCurves();
    });
  });
  pointsTbody.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (curvePoints.length <= 2) return;
      curvePoints.splice(Number(e.target.dataset.del), 1);
      renderPointsTable();
      renderCurves();
    });
  });
}

function renderCurves() {
  const sorted = [...curvePoints].sort((a, b) => a.x - b.x);
  // Deduplicate x slightly if needed
  const xs = [];
  const ys = [];
  for (const p of sorted) {
    if (xs.length === 0 || Math.abs(p.x - xs[xs.length - 1]) > 1e-6) {
      xs.push(p.x);
      ys.push(p.y);
    }
  }
  activeBounds = getDynamicBounds(sorted);
  drawAxes(curveCtx, curveCanvas, activeBounds);

  const lines = [];
  if (xs.length >= 2) {
    const xStart = xs[0];
    const xEnd = xs[xs.length - 1];
    const samples = 240;

    const plotFn = (fn, color, dash = []) => {
      curveCtx.save();
      curveCtx.strokeStyle = color;
      curveCtx.lineWidth = 2.2;
      curveCtx.setLineDash(dash);
      curveCtx.beginPath();
      let started = false;
      for (let i = 0; i <= samples; i++) {
        const xv = xStart + ((xEnd - xStart) * i) / samples;
        const yv = fn(xv);
        if (!Number.isFinite(yv)) continue;
        const [cx, cy] = worldToCanvas(xv, yv, curveCanvas, activeBounds);
        if (!started) {
          curveCtx.moveTo(cx, cy);
          started = true;
        } else {
          curveCtx.lineTo(cx, cy);
        }
      }
      curveCtx.stroke();
      curveCtx.restore();
    };

    if (document.getElementById('chk-spline').checked) {
      const sp = splineSecondDerivatives(xs, ys);
      const spFn = (xv) => cubicSplineEval(xv, sp.x, sp.y, sp.y2);
      plotFn(spFn, '#22d3ee');
      const rom = integrateRomberg(spFn, xStart, xEnd, 8, 1e-8);
      lines.push(`Natural Spline  | Romberg Integral [${xStart.toFixed(2)}, ${xEnd.toFixed(2)}] = ${rom.value.toFixed(6)}`);
    }

    if (document.getElementById('chk-lagrange').checked) {
      plotFn((xv) => cubicLagrangeInterpolate(xv, xs, ys), '#a78bfa', [6, 4]);
    }

    if (document.getElementById('chk-polyfit').checked) {
      const ord = Math.min(parseInt(document.getElementById('poly-order').value, 10) || 2, xs.length - 1);
      try {
        const pf = polyFit(xs, ys, ord);
        plotFn((xv) => evalPoly(xv, pf.coeffs), '#fbbf24', [3, 3]);
        const coeffStr = pf.coeffs.map((c, i) => `${c.toFixed(3)}x^${i}`).join(' + ');
        lines.push(`PolyFit (deg ${pf.order}) | R^2=${pf.rSquared.toFixed(5)} | RMSE=${pf.rmse.toFixed(4)} | ${coeffStr}`);
      } catch (err) {
        lines.push(`PolyFit error: ${err.message}`);
      }
    }

    if (document.getElementById('chk-expfit').checked && xs.length >= 3) {
      try {
        const ef = expFit(xs, ys);
        plotFn((xv) => ef.c + ef.a * Math.exp(ef.b * xv), '#34d399', [8, 3]);
        const form = ef.C !== null
          ? `y = ${ef.A.toFixed(3)} + exp(${ef.B.toFixed(3)}x + ${ef.C.toFixed(3)})`
          : `y = ${ef.c.toFixed(3)} + (${ef.a.toFixed(3)})*exp(${ef.b.toFixed(3)}x)`;
        lines.push(`ExpFit          | R^2=${ef.rSquared.toFixed(5)} | ${form}`);
      } catch (err) {
        lines.push(`ExpFit error: ${err.message}`);
      }
    }
  }

  // Draw knots
  curvePoints.forEach((pt) => {
    const [cx, cy] = worldToCanvas(pt.x, pt.y, curveCanvas, activeBounds);
    curveCtx.fillStyle = '#0b0f17';
    curveCtx.strokeStyle = '#f8fafc';
    curveCtx.lineWidth = 2;
    curveCtx.beginPath();
    curveCtx.arc(cx, cy, 5, 0, Math.PI * 2);
    curveCtx.fill();
    curveCtx.stroke();
  });

  curveReadout.textContent = lines.length ? lines.join('\n') : 'Enable at least one curve overlay above.';
}

curveCanvas.addEventListener('click', (e) => {
  const rect = curveCanvas.getBoundingClientRect();
  const cx = ((e.clientX - rect.left) / rect.width) * curveCanvas.width;
  const cy = ((e.clientY - rect.top) / rect.height) * curveCanvas.height;
  const [wx, wy] = canvasToWorld(cx, cy, curveCanvas, activeBounds);
  curvePoints.push({ x: Number(wx.toFixed(2)), y: Number(wy.toFixed(2)) });
  curvePoints.sort((a, b) => a.x - b.x);
  renderPointsTable();
  renderCurves();
});

curveCanvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (curvePoints.length <= 2) return;
  const rect = curveCanvas.getBoundingClientRect();
  const cx = ((e.clientX - rect.left) / rect.width) * curveCanvas.width;
  const cy = ((e.clientY - rect.top) / rect.height) * curveCanvas.height;
  let nearest = -1;
  let bestD = 18;
  curvePoints.forEach((pt, idx) => {
    const [px, py] = worldToCanvas(pt.x, pt.y, curveCanvas, activeBounds);
    const d = Math.hypot(px - cx, py - cy);
    if (d < bestD) { bestD = d; nearest = idx; }
  });
  if (nearest !== -1) {
    curvePoints.splice(nearest, 1);
    renderPointsTable();
    renderCurves();
  }
});

['chk-spline', 'chk-lagrange', 'chk-polyfit', 'chk-expfit', 'poly-order'].forEach((id) => {
  document.getElementById(id).addEventListener('change', renderCurves);
});

document.getElementById('add-point-row').addEventListener('click', () => {
  const last = curvePoints[curvePoints.length - 1] || { x: 0, y: 0 };
  curvePoints.push({ x: Number((last.x + 1).toFixed(2)), y: Number(last.y.toFixed(2)) });
  renderPointsTable();
  renderCurves();
});

document.getElementById('preset-sine').addEventListener('click', () => {
  curvePoints = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: Number((Math.sin(x) * 2 + 2).toFixed(3)) }));
  document.getElementById('chk-expfit').checked = false;
  renderPointsTable();
  renderCurves();
});
document.getElementById('preset-exp').addEventListener('click', () => {
  curvePoints = [0, 0.8, 1.6, 2.4, 3.2, 4.0].map((x) => ({ x, y: Number((1.2 + Math.exp(0.55 * x - 0.3)).toFixed(3)) }));
  document.getElementById('chk-expfit').checked = true;
  renderPointsTable();
  renderCurves();
});
document.getElementById('preset-cubic').addEventListener('click', () => {
  curvePoints = [-2, -1, 0, 1, 2, 3].map((x) => ({ x, y: Number((0.25 * x ** 3 - x + 1).toFixed(3)) }));
  document.getElementById('chk-expfit').checked = false;
  renderPointsTable();
  renderCurves();
});
document.getElementById('clear-points').addEventListener('click', () => {
  curvePoints = [{ x: 0, y: 0.2 }, { x: 1.2, y: 1.8 }, { x: 2.5, y: 0.6 }, { x: 3.8, y: 2.4 }, { x: 5.0, y: 1.9 }, { x: 6.2, y: 3.5 }];
  renderPointsTable();
  renderCurves();
});

// Romberg + Brent Evaluator
function runCalcEval() {
  const expr = document.getElementById('calc-expr').value;
  const a = parseFloat(document.getElementById('calc-a').value);
  const b = parseFloat(document.getElementById('calc-b').value);
  const out = document.getElementById('calc-output');
  const lines = [];
  try {
    const rom = integrateRomberg(expr, a, b, 10, 1e-10);
    lines.push(`Romberg Integral [${a}, ${b}] = ${rom.value.toPrecision(10)} (${rom.table.length} orders)`);
  } catch (err) {
    lines.push(`Romberg Error: ${err.message}`);
  }
  try {
    const root = zbrent(expr, a, b, 1e-11);
    lines.push(`Brent Root (ZBRENT)       = ${root.toPrecision(12)}`);
  } catch (err) {
    lines.push(`Brent Root                = ${err.message}`);
  }
  out.textContent = lines.join('\n');
}
document.getElementById('btn-calc-run').addEventListener('click', runCalcEval);

// RK4 ODE Solver
const rk4Canvas = document.getElementById('rk4-canvas');
const rk4Ctx = rk4Canvas.getContext('2d');

function runRK4() {
  const expr = document.getElementById('rk4-expr').value;
  const x0 = parseFloat(document.getElementById('rk4-x0').value);
  const y0 = parseFloat(document.getElementById('rk4-y0').value);
  const dx = parseFloat(document.getElementById('rk4-dx').value);
  const steps = parseInt(document.getElementById('rk4-steps').value, 10) || 40;
  const readout = document.getElementById('rk4-readout');

  try {
    const { xs, ys } = rk4Solve(expr, x0, y0, dx, steps);
    const pts = xs.map((x, i) => ({ x, y: ys[i] })).filter((p) => Number.isFinite(p.y));
    const bounds = getDynamicBounds(pts);
    drawAxes(rk4Ctx, rk4Canvas, bounds);

    rk4Ctx.strokeStyle = '#34d399';
    rk4Ctx.lineWidth = 2.4;
    rk4Ctx.beginPath();
    pts.forEach((p, idx) => {
      const [cx, cy] = worldToCanvas(p.x, p.y, rk4Canvas, bounds);
      if (idx === 0) rk4Ctx.moveTo(cx, cy);
      else rk4Ctx.lineTo(cx, cy);
    });
    rk4Ctx.stroke();

    const lastX = xs[xs.length - 1];
    const lastY = ys[ys.length - 1];
    readout.textContent = `y(${lastX.toFixed(3)}) = ${lastY.toPrecision(8)}\nSteps: ${steps}, h = ${dx}`;
  } catch (err) {
    readout.textContent = `RK4 Error: ${err.message}`;
  }
}

document.getElementById('btn-rk4-solve').addEventListener('click', runRK4);
document.getElementById('rk4-preset-exp').addEventListener('click', () => {
  document.getElementById('rk4-expr').value = 'y';
  document.getElementById('rk4-x0').value = '0';
  document.getElementById('rk4-y0').value = '1';
  document.getElementById('rk4-dx').value = '0.05';
  document.getElementById('rk4-steps').value = '40';
  runRK4();
});
document.getElementById('rk4-preset-log').addEventListener('click', () => {
  document.getElementById('rk4-expr').value = 'y * (1 - y / 5)';
  document.getElementById('rk4-x0').value = '0';
  document.getElementById('rk4-y0').value = '0.2';
  document.getElementById('rk4-dx').value = '0.15';
  document.getElementById('rk4-steps').value = '60';
  runRK4();
});
document.getElementById('rk4-preset-osc').addEventListener('click', () => {
  document.getElementById('rk4-expr').value = 'cos(2*x) - 0.35*y';
  document.getElementById('rk4-x0').value = '0';
  document.getElementById('rk4-y0').value = '0';
  document.getElementById('rk4-dx').value = '0.1';
  document.getElementById('rk4-steps').value = '100';
  runRK4();
});

// ===========================================================================
// TAB 2: SIMPLEX LP OPTIMIZER
// ===========================================================================
let lpState = {
  sense: 'max',
  nVars: 2,
  c: [3, 2],
  constraints: [
    { a: [1, 1], op: '<=', rhs: 4 },
    { a: [2, 1], op: '<=', rhs: 5 },
    { a: [0, 1], op: '<=', rhs: 3.5 },
  ],
};

function renderLPEditor() {
  document.getElementById('lp-sense').value = lpState.sense;
  document.getElementById('lp-nvars').value = String(lpState.nVars);

  const objRow = document.getElementById('lp-obj-row');
  objRow.innerHTML = '';
  for (let j = 0; j < lpState.nVars; j++) {
    const lbl = document.createElement('label');
    lbl.innerHTML = `c<sub>${j + 1}</sub> <input type="number" step="0.5" value="${lpState.c[j] ?? 0}" data-obj="${j}" />`;
    objRow.appendChild(lbl);
  }
  objRow.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      lpState.c[Number(e.target.dataset.obj)] = parseFloat(e.target.value) || 0;
    });
  });

  const thead = document.querySelector('#lp-constraints-table thead');
  const tbody = document.querySelector('#lp-constraints-table tbody');
  thead.innerHTML = `<tr>${Array.from({ length: lpState.nVars }, (_, j) => `<th>x<sub>${j + 1}</sub></th>`).join('')}<th>Op</th><th>RHS</th><th></th></tr>`;
  tbody.innerHTML = '';

  lpState.constraints.forEach((con, rIdx) => {
    const tr = document.createElement('tr');
    const cells = Array.from({ length: lpState.nVars }, (_, j) =>
      `<td><input type="number" step="0.5" value="${con.a[j] ?? 0}" data-r="${rIdx}" data-c="${j}" /></td>`
    ).join('');
    tr.innerHTML = `
      ${cells}
      <td>
        <select data-r="${rIdx}" data-op="1">
          <option value="<=" ${con.op === '<=' ? 'selected' : ''}>&le;</option>
          <option value=">=" ${con.op === '>=' ? 'selected' : ''}>&ge;</option>
          <option value="=" ${con.op === '=' ? 'selected' : ''}>=</option>
        </select>
      </td>
      <td><input type="number" step="0.5" value="${con.rhs}" data-r="${rIdx}" data-rhs="1" /></td>
      <td><button class="btn btn-sm btn-danger" data-del-con="${rIdx}">&times;</button></td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('input[data-c]').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      lpState.constraints[Number(e.target.dataset.r)].a[Number(e.target.dataset.c)] = parseFloat(e.target.value) || 0;
    });
  });
  tbody.querySelectorAll('select[data-op]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      lpState.constraints[Number(e.target.dataset.r)].op = e.target.value;
    });
  });
  tbody.querySelectorAll('input[data-rhs]').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      lpState.constraints[Number(e.target.dataset.r)].rhs = parseFloat(e.target.value) || 0;
    });
  });
  tbody.querySelectorAll('[data-del-con]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (lpState.constraints.length <= 1) return;
      lpState.constraints.splice(Number(e.target.dataset.delCon), 1);
      renderLPEditor();
      runLP();
    });
  });
}

function draw2DFeasibleRegion(res) {
  const card = document.getElementById('lp-plot-card');
  const canvas = document.getElementById('lp-canvas');
  const ctx = canvas.getContext('2d');
  if (lpState.nVars !== 2) {
    card.style.opacity = '0.45';
    ctx.fillStyle = '#080c14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#8ea0bd';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('2D Feasible Region plot is available when Variables = 2.', 70, canvas.height / 2);
    return;
  }
  card.style.opacity = '1';

  // Determine sensible bounding box from positive intercepts and optimal solution
  let maxX = 6;
  let maxY = 6;
  lpState.constraints.forEach((con) => {
    if (Math.abs(con.a[0]) > 1e-6 && con.rhs > 0) maxX = Math.max(maxX, (con.rhs / Math.abs(con.a[0])) * 1.25);
    if (Math.abs(con.a[1]) > 1e-6 && con.rhs > 0) maxY = Math.max(maxY, (con.rhs / Math.abs(con.a[1])) * 1.25);
  });
  if (res.status === 'optimal') {
    maxX = Math.max(maxX, res.x[0] * 1.4 + 1);
    maxY = Math.max(maxY, res.x[1] * 1.4 + 1);
  }
  maxX = Math.min(maxX, 100);
  maxY = Math.min(maxY, 100);

  const bounds = { xMin: -0.3, xMax: maxX, yMin: -0.3, yMax: maxY };
  drawAxes(ctx, canvas, bounds);

  // Half-plane clipping (Sutherland-Hodgman) starting with [0, maxX] x [0, maxY]
  let poly = [
    [0, 0],
    [maxX, 0],
    [maxX, maxY],
    [0, maxY],
  ];

  function clipHalfPlane(polygon, a1, a2, rhs, kind) {
    if (polygon.length === 0) return [];
    const evalPt = (p) => {
      const v = a1 * p[0] + a2 * p[1] - rhs;
      return kind === '<=' ? -v : v; // >= 0 means inside
    };
    const out = [];
    for (let i = 0; i < polygon.length; i++) {
      const cur = polygon[i];
      const nxt = polygon[(i + 1) % polygon.length];
      const fCur = evalPt(cur);
      const fNxt = evalPt(nxt);
      const inCur = fCur >= -1e-9;
      const inNxt = fNxt >= -1e-9;
      if (inCur && inNxt) {
        out.push(nxt);
      } else if (inCur && !inNxt) {
        const t = fCur / (fCur - fNxt);
        out.push([cur[0] + t * (nxt[0] - cur[0]), cur[1] + t * (nxt[1] - cur[1])]);
      } else if (!inCur && inNxt) {
        const t = fCur / (fCur - fNxt);
        out.push([cur[0] + t * (nxt[0] - cur[0]), cur[1] + t * (nxt[1] - cur[1])]);
        out.push(nxt);
      }
    }
    return out;
  }

  lpState.constraints.forEach((con) => {
    if (con.op === '<=' || con.op === '>=') {
      poly = clipHalfPlane(poly, con.a[0], con.a[1], con.rhs, con.op);
    } else {
      poly = clipHalfPlane(poly, con.a[0], con.a[1], con.rhs + 1e-3, '<=');
      poly = clipHalfPlane(poly, con.a[0], con.a[1], con.rhs - 1e-3, '>=');
    }
  });

  if (poly.length >= 3) {
    ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    poly.forEach((p, idx) => {
      const [cx, cy] = worldToCanvas(p[0], p[1], canvas, bounds);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Draw constraint lines
  const palette = ['#fbbf24', '#a78bfa', '#34d399', '#f472b6', '#60a5fa'];
  lpState.constraints.forEach((con, idx) => {
    const [a1, a2] = con.a;
    ctx.strokeStyle = palette[idx % palette.length];
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let p1, p2;
    if (Math.abs(a2) > 1e-9) {
      p1 = [0, con.rhs / a2];
      p2 = [maxX, (con.rhs - a1 * maxX) / a2];
    } else if (Math.abs(a1) > 1e-9) {
      p1 = [con.rhs / a1, 0];
      p2 = [con.rhs / a1, maxY];
    }
    if (p1 && p2) {
      const [x1, y1] = worldToCanvas(p1[0], p1[1], canvas, bounds);
      const [x2, y2] = worldToCanvas(p2[0], p2[1], canvas, bounds);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  });

  // Highlight optimal point
  if (res.status === 'optimal') {
    const [ox, oy] = worldToCanvas(res.x[0], res.x[1], canvas, bounds);
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ox, oy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText(`Opt (${res.x[0].toFixed(2)}, ${res.x[1].toFixed(2)})`, ox + 10, oy - 8);
  }
}

function runLP() {
  const le = [];
  const ge = [];
  const eq = [];
  const orderMap = [];

  lpState.constraints.forEach((con, idx) => {
    const row = con.a.slice(0, lpState.nVars);
    if (con.op === '<=') { le.push([row, con.rhs]); orderMap.push({ idx, label: `C${idx + 1} (<=)`, group: 'le', gi: le.length - 1 }); }
    else if (con.op === '>=') { ge.push([row, con.rhs]); orderMap.push({ idx, label: `C${idx + 1} (>=)`, group: 'ge', gi: ge.length - 1 }); }
    else { eq.push([row, con.rhs]); orderMap.push({ idx, label: `C${idx + 1} (=)`, group: 'eq', gi: eq.length - 1 }); }
  });

  const res = solveSimplex({
    c: lpState.c.slice(0, lpState.nVars),
    le,
    ge,
    eq,
    maximize: lpState.sense === 'max',
  });

  const badge = document.getElementById('lp-status-badge');
  badge.textContent = res.status.toUpperCase();
  badge.className = `status-pill ${res.status === 'optimal' ? 'ok' : 'err'}`;

  const box = document.getElementById('lp-result-box');
  const tbody = document.querySelector('#lp-sensitivity-table tbody');
  tbody.innerHTML = '';

  if (res.status === 'optimal') {
    const xStr = res.x.map((v, i) => `x${i + 1} = ${v.toFixed(6)}`).join('   ');
    box.textContent = `Optimal z* = ${res.objective.toFixed(6)}\n${xStr}\nPivot Iterations: ${res.iterations}`;
    // Map slacks/duals (solveSimplex orders le, ge, eq)
    const offset = { le: 0, ge: le.length, eq: le.length + ge.length };
    orderMap.forEach((item) => {
      const k = offset[item.group] + item.gi;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${item.label}</td><td>${res.slacks[k].toFixed(5)}</td><td>${res.dual[k].toFixed(5)}</td>`;
      tbody.appendChild(tr);
    });
  } else {
    box.textContent = `Solver terminated with status: ${res.status} (${res.iterations} iterations).`;
  }
  draw2DFeasibleRegion(res);
}

document.getElementById('lp-sense').addEventListener('change', (e) => { lpState.sense = e.target.value; runLP(); });
document.getElementById('lp-nvars').addEventListener('change', (e) => {
  const n = parseInt(e.target.value, 10);
  lpState.nVars = n;
  while (lpState.c.length < n) lpState.c.push(1);
  lpState.constraints.forEach((con) => { while (con.a.length < n) con.a.push(0); });
  renderLPEditor();
  runLP();
});
document.getElementById('lp-add-row').addEventListener('click', () => {
  lpState.constraints.push({ a: new Array(lpState.nVars).fill(1), op: '<=', rhs: 10 });
  renderLPEditor();
});
document.getElementById('lp-solve').addEventListener('click', runLP);

document.getElementById('lp-preset-2d').addEventListener('click', () => {
  lpState = {
    sense: 'max',
    nVars: 2,
    c: [3, 2],
    constraints: [
      { a: [1, 1], op: '<=', rhs: 4 },
      { a: [2, 1], op: '<=', rhs: 5 },
      { a: [0, 1], op: '<=', rhs: 3.5 },
    ],
  };
  renderLPEditor();
  runLP();
});
document.getElementById('lp-preset-nr').addEventListener('click', () => {
  lpState = {
    sense: 'max',
    nVars: 4,
    c: [1, 1, 3, -0.5],
    constraints: [
      { a: [1, 0, 2, 0], op: '<=', rhs: 740 },
      { a: [0, 2, 0, -7], op: '<=', rhs: 0 },
      { a: [0, 1, -1, 2], op: '>=', rhs: 0.5 },
      { a: [1, 1, 1, 1], op: '=', rhs: 9 },
    ],
  };
  renderLPEditor();
  runLP();
});
document.getElementById('lp-preset-min').addEventListener('click', () => {
  lpState = {
    sense: 'min',
    nVars: 2,
    c: [4, 5],
    constraints: [
      { a: [2, 1], op: '>=', rhs: 6 },
      { a: [1, 2], op: '>=', rhs: 6 },
      { a: [1, 1], op: '<=', rhs: 8 },
    ],
  };
  renderLPEditor();
  runLP();
});

// ===========================================================================
// TAB 3: REAL & COMPLEX MATRIX LAB
// ===========================================================================
let matRows = 3;
let matCols = 3;
let matDataA = [
  ['2', '1', '0'],
  ['1', '3', '1'],
  ['0', '1', '2'],
];
let matDataB = [
  ['1', '0', '2'],
  ['0', '2', '1'],
  ['3', '1', '0'],
];

function renderMatrixGrid(elId, data, rows, cols) {
  const container = document.getElementById(elId);
  container.style.gridTemplateColumns = `repeat(${cols}, minmax(58px, 1fr))`;
  container.innerHTML = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = (data[r] && data[r][c] !== undefined) ? data[r][c] : (r === c ? '1' : '0');
      inp.dataset.r = r;
      inp.dataset.c = c;
      inp.addEventListener('input', (e) => {
        const rr = Number(e.target.dataset.r);
        const cc = Number(e.target.dataset.c);
        if (!data[rr]) data[rr] = [];
        data[rr][cc] = e.target.value;
      });
      container.appendChild(inp);
    }
  }
}

function readGridMatrix(elId, rows, cols) {
  const inputs = document.getElementById(elId).querySelectorAll('input');
  const M = Array.from({ length: rows }, () => new Array(cols));
  inputs.forEach((inp) => {
    M[Number(inp.dataset.r)][Number(inp.dataset.c)] = parseComplex(inp.value);
  });
  return M;
}

function renderMatrixHTML(M) {
  const tbl = document.createElement('table');
  tbl.className = 'res-matrix';
  M.forEach((row) => {
    const tr = document.createElement('tr');
    row.forEach((cell) => {
      const td = document.createElement('td');
      td.textContent = formatComplex(cell, 4);
      tr.appendChild(td);
    });
    tbl.appendChild(tr);
  });
  return tbl;
}

function resizeMatrices(r, c) {
  matRows = Math.max(2, Math.min(5, r));
  matCols = Math.max(2, Math.min(5, c));
  document.getElementById('mat-rows').value = matRows;
  document.getElementById('mat-cols').value = matCols;
  renderMatrixGrid('mat-grid-a', matDataA, matRows, matCols);
  renderMatrixGrid('mat-grid-b', matDataB, matCols, matRows);
}

document.getElementById('mat-resize').addEventListener('click', () => {
  resizeMatrices(parseInt(document.getElementById('mat-rows').value, 10), parseInt(document.getElementById('mat-cols').value, 10));
});

document.getElementById('mat-preset-real').addEventListener('click', () => {
  document.getElementById('mat-complex-mode').checked = false;
  matDataA = [['4', '1', '2'], ['1', '3', '0'], ['2', '0', '5']];
  matDataB = [['1', '2', '0'], ['0', '1', '3'], ['2', '0', '1']];
  resizeMatrices(3, 3);
});
document.getElementById('mat-preset-complex').addEventListener('click', () => {
  document.getElementById('mat-complex-mode').checked = true;
  matDataA = [['1+i', '2-i'], ['3i', '4']];
  matDataB = [['2', '-i'], ['1+2i', '3-i']];
  resizeMatrices(2, 2);
});
document.getElementById('mat-preset-rref').addEventListener('click', () => {
  document.getElementById('mat-complex-mode').checked = false;
  matDataA = [['2', '1', '-1', '8'], ['-3', '-1', '2', '-11'], ['-2', '1', '2', '-3']];
  matDataB = [['1', '0', '0'], ['0', '1', '0'], ['0', '0', '1'], ['0', '0', '0']];
  resizeMatrices(3, 4);
});

document.querySelectorAll('[data-mat-op]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const op = btn.dataset.matOp;
    const resArea = document.getElementById('mat-result-area');
    const title = document.getElementById('mat-result-title');
    resArea.innerHTML = '';
    try {
      const A = readGridMatrix('mat-grid-a', matRows, matCols);
      const B = readGridMatrix('mat-grid-b', matCols, matRows);
      let outMat = null;
      let note = '';
      if (op === 'multiply') {
        title.textContent = 'Result: A × B';
        outMat = matMultiply(A, B);
      } else if (op === 'power') {
        const k = parseInt(document.getElementById('mat-power-k').value, 10) || 2;
        title.textContent = `Result: A^${k}`;
        outMat = matPower(A, k);
      } else if (op === 'rref') {
        title.textContent = 'Result: RREF(A) — Gauss-Jordan Reduced Row Echelon Form';
        outMat = matRREF(A);
      } else if (op === 'inverse') {
        title.textContent = 'Result: A⁻¹';
        outMat = matInverse(A);
        const check = matMultiply(A, outMat);
        let maxErr = 0;
        for (let i = 0; i < check.length; i++) {
          for (let j = 0; j < check.length; j++) {
            const target = i === j ? 1 : 0;
            maxErr = Math.max(maxErr, Math.hypot(check[i][j].re - target, check[i][j].im));
          }
        }
        note = `Verification max|A·A⁻¹ - I| = ${maxErr.toExponential(2)}`;
      } else if (op === 'transpose') {
        title.textContent = 'Result: Aᵀ';
        outMat = matTranspose(A, false);
      } else if (op === 'conj_transpose') {
        title.textContent = 'Result: Aᴴ (Conjugate Transpose)';
        outMat = matTranspose(A, true);
      } else if (op === 'det') {
        title.textContent = 'Result: det(A)';
        const d = matDet(A);
        resArea.textContent = `det(A) = ${formatComplex(d, 6)}`;
        return;
      }
      if (outMat) resArea.appendChild(renderMatrixHTML(outMat));
      if (note) {
        const p = document.createElement('div');
        p.style.color = '#34d399';
        p.style.fontSize = '0.8rem';
        p.textContent = note;
        resArea.appendChild(p);
      }
    } catch (err) {
      title.textContent = 'Matrix Operation Error';
      resArea.textContent = err.message;
    }
  });
});

// ===========================================================================
// TAB 4: 2D IMAGE PROCESSING & GIF89a STUDIO
// ===========================================================================
const IMG_SIZE = 128;
let srcGray = makeTestPattern('rings', IMG_SIZE);
let dstGray = new Float64Array(IMG_SIZE * IMG_SIZE);

const srcCanvas = document.getElementById('img-src-canvas');
const dstCanvas = document.getElementById('img-dst-canvas');
const srcCtx = srcCanvas.getContext('2d');
const dstCtx = dstCanvas.getContext('2d');

function drawGrayToCanvas(gray, canvas, ctx, autoNormalize = false) {
  const disp = autoNormalize ? scaleImage(gray, 0, 255) : gray;
  const imgData = ctx.createImageData(IMG_SIZE, IMG_SIZE);
  let mn = Infinity;
  let mx = -Infinity;
  let sum = 0;
  for (let i = 0; i < disp.length; i++) {
    const raw = gray[i];
    if (raw < mn) mn = raw;
    if (raw > mx) mx = raw;
    sum += raw;
    const v = Math.max(0, Math.min(255, Math.round(disp[i])));
    const p = i * 4;
    imgData.data[p] = v;
    imgData.data[p + 1] = v;
    imgData.data[p + 2] = v;
    imgData.data[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return { min: mn, max: mx, mean: sum / gray.length };
}

function updateImagePipeline() {
  const op = document.getElementById('img-op').value;
  const cutoff = parseFloat(document.getElementById('img-cutoff').value);
  const kp = parseFloat(document.getElementById('img-kp').value);
  const radius = parseInt(document.getElementById('img-radius').value, 10);

  document.getElementById('val-cutoff').textContent = cutoff.toFixed(2);
  document.getElementById('val-kp').textContent = kp.toFixed(2);
  document.getElementById('val-radius').textContent = String(radius);
  document.getElementById('ctrl-cutoff').style.display = (op === 'lowpass' || op === 'highpass') ? 'flex' : 'none';
  document.getElementById('ctrl-adaptive').style.display = op === 'adaptive' ? 'flex' : 'none';

  const sStats = drawGrayToCanvas(srcGray, srcCanvas, srcCtx, false);
  document.getElementById('img-src-stats').textContent =
    `min=${sStats.min.toFixed(1)}  max=${sStats.max.toFixed(1)}  mean=${sStats.mean.toFixed(1)}`;

  let autoNorm = false;
  if (op === 'fft_spectrum') {
    dstGray = fftLogSpectrum(srcGray, IMG_SIZE, IMG_SIZE);
  } else if (op === 'lowpass') {
    dstGray = fftFilter2d(srcGray, IMG_SIZE, IMG_SIZE, 'lowpass', cutoff);
    autoNorm = true;
  } else if (op === 'highpass') {
    dstGray = fftFilter2d(srcGray, IMG_SIZE, IMG_SIZE, 'highpass', cutoff);
    autoNorm = true;
  } else if (op === 'sobel') {
    dstGray = edgeDetect(srcGray, IMG_SIZE, IMG_SIZE, 'sobel');
    autoNorm = true;
  } else if (op === 'prewitt') {
    dstGray = edgeDetect(srcGray, IMG_SIZE, IMG_SIZE, 'prewitt');
    autoNorm = true;
  } else if (op === 'gaussian') {
    const ker = [1, 2, 1, 2, 4, 2, 1, 2, 1].map((v) => v / 16);
    dstGray = convolve2dFFT(srcGray, IMG_SIZE, IMG_SIZE, ker, 3, 3);
  } else if (op === 'adaptive') {
    dstGray = localAdaptiveThreshold(srcGray, IMG_SIZE, IMG_SIZE, kp, radius);
  } else if (op === 'invert') {
    dstGray = invertImage(srcGray);
  } else {
    dstGray = scaleImage(srcGray, 0, 255);
  }

  const dStats = drawGrayToCanvas(dstGray, dstCanvas, dstCtx, autoNorm);
  document.getElementById('img-dst-label').textContent = `Processed: ${op}`;
  document.getElementById('img-dst-stats').textContent =
    `min=${dStats.min.toFixed(1)}  max=${dStats.max.toFixed(1)}  mean=${dStats.mean.toFixed(1)}`;
}

document.querySelectorAll('[data-pattern]').forEach((btn) => {
  btn.addEventListener('click', () => {
    srcGray = makeTestPattern(btn.dataset.pattern, IMG_SIZE);
    updateImagePipeline();
  });
});

['img-op', 'img-cutoff', 'img-kp', 'img-radius'].forEach((id) => {
  document.getElementById(id).addEventListener('input', updateImagePipeline);
  document.getElementById(id).addEventListener('change', updateImagePipeline);
});

function loadUploadedImage(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const off = document.createElement('canvas');
    off.width = IMG_SIZE;
    off.height = IMG_SIZE;
    const octx = off.getContext('2d');
    octx.drawImage(img, 0, 0, IMG_SIZE, IMG_SIZE);
    const rgba = octx.getImageData(0, 0, IMG_SIZE, IMG_SIZE).data;
    srcGray = new Float64Array(IMG_SIZE * IMG_SIZE);
    for (let i = 0; i < srcGray.length; i++) {
      const p = i * 4;
      srcGray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    }
    URL.revokeObjectURL(url);
    updateImagePipeline();
  };
  img.src = url;
}

const dropZone = document.getElementById('img-drop-zone');
document.getElementById('img-file-input').addEventListener('change', (e) => loadUploadedImage(e.target.files[0]));
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  if (e.dataTransfer.files[0]) loadUploadedImage(e.dataTransfer.files[0]);
});

document.getElementById('btn-export-gif').addEventListener('click', () => {
  const norm = scaleImage(dstGray, 0, 255);
  const pixels = new Uint8Array(IMG_SIZE * IMG_SIZE);
  for (let i = 0; i < pixels.length; i++) pixels[i] = Math.max(0, Math.min(255, Math.round(norm[i])));

  const op = document.getElementById('img-op').value;
  const gifBytes = encodeGIF89a({
    width: IMG_SIZE,
    height: IMG_SIZE,
    pixels,
    palette: GRAYSCALE_256_PALETTE,
    comment: `OMDI Numerical & Imaging Lab (${op})`,
  });

  // Self-verify lossless LZW round-trip
  const decoded = decodeGIF89a(gifBytes);
  let exact = decoded.width === IMG_SIZE && decoded.height === IMG_SIZE && decoded.pixels.length === pixels.length;
  if (exact) {
    for (let i = 0; i < pixels.length; i++) {
      if (decoded.pixels[i] !== pixels[i]) { exact = false; break; }
    }
  }

  const badge = document.getElementById('gif-verify-badge');
  badge.textContent = exact ? 'LZW VERIFIED' : 'VERIFY WARN';
  badge.className = `status-pill ${exact ? 'ok' : 'err'}`;

  const ratio = ((gifBytes.length / pixels.length) * 100).toFixed(1);
  document.getElementById('gif-stats').textContent =
    `Encoded GIF89a: ${gifBytes.length.toLocaleString()} bytes (${ratio}% of ${pixels.length.toLocaleString()} raw pixels)\n` +
    `Header: GIF89a | Palette: 256 Grayscale | Round-trip pixel check: ${exact ? 'BIT-EXACT PASS' : 'MISMATCH'}`;

  const blob = createGIFBlob({
    width: IMG_SIZE,
    height: IMG_SIZE,
    pixels,
    palette: GRAYSCALE_256_PALETTE,
    comment: `OMDI Numerical & Imaging Lab (${op})`,
  });
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = `omdi_${op}_${IMG_SIZE}x${IMG_SIZE}.gif`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
});

// ===========================================================================
// Initial Render
// ===========================================================================
renderPointsTable();
renderCurves();
runCalcEval();
runRK4();
renderLPEditor();
runLP();
resizeMatrices(3, 3);
updateImagePipeline();
