import test from 'node:test';
import assert from 'node:assert/strict';

import {
  linearInterpolate,
  cubicLagrangeInterpolate,
  cubicSplineInterpolate,
  polyFit,
  expFit,
  integrateRomberg,
  rk4Solve,
  zbrent,
  solveSimplex,
  matMultiply,
  matPower,
  matRREF,
  matInverse,
  matDet,
  fft2d,
  fftLogSpectrum,
  fftFilter2d,
  convolve2dFFT,
  edgeDetect,
  localAdaptiveThreshold,
  makeTestPattern,
} from '../web/math_engine.js';

import {
  PRIMARY_8_PALETTE,
  GRAYSCALE_256_PALETTE,
  encodeGIF89a,
  decodeGIF89a,
} from '../web/gif_encoder.js';

test('Interpolation: linear, 4-point Lagrange, natural cubic spline', () => {
  const xs = [0, 1, 2, 3, 4];
  const ys = xs.map((x) => x ** 3 - 2 * x + 1);
  assert.ok(Math.abs(linearInterpolate(1.5, xs, ys) - 0.5 * (ys[1] + ys[2])) < 1e-10);
  // 4-point Lagrange reproduces cubic exactly
  assert.ok(Math.abs(cubicLagrangeInterpolate(2.35, xs, ys) - (2.35 ** 3 - 2 * 2.35 + 1)) < 1e-9);
  // Natural cubic spline hits knots exactly
  for (let i = 0; i < xs.length; i++) {
    assert.ok(Math.abs(cubicSplineInterpolate(xs[i], xs, ys) - ys[i]) < 1e-10);
  }
});

test('Curve fitting: polyFit & expFit (A + exp(Bx + C))', () => {
  const xs = [0, 1, 2, 3, 4, 5];
  const ys = xs.map((x) => 1.5 - 2 * x + 0.75 * x * x);
  const pf = polyFit(xs, ys, 2);
  assert.ok(Math.abs(pf.coeffs[0] - 1.5) < 1e-8);
  assert.ok(Math.abs(pf.coeffs[1] + 2.0) < 1e-8);
  assert.ok(Math.abs(pf.coeffs[2] - 0.75) < 1e-8);
  assert.ok(Math.abs(pf.rSquared - 1.0) < 1e-10);

  const ex = Array.from({ length: 12 }, (_, i) => i * 0.4);
  const ey = ex.map((x) => 2.5 + Math.exp(0.5 * x + 0.3));
  const ef = expFit(ex, ey);
  assert.equal(ef.converged, true);
  assert.ok(Math.abs(ef.A - 2.5) < 1e-3);
  assert.ok(Math.abs(ef.B - 0.5) < 1e-3);
  assert.ok(Math.abs(ef.C - 0.3) < 1e-3);
});

test('Calculus: Romberg integral, RK4 ODE, Brent root finder', () => {
  const rom = integrateRomberg('sin(x)', 0, Math.PI);
  assert.ok(Math.abs(rom.value - 2.0) < 1e-9);

  const rk = rk4Solve('y', 0, 1, 0.05, 20);
  assert.ok(Math.abs(rk.ys[rk.ys.length - 1] - Math.E) < 1e-6);

  const root = zbrent('x^3 - 2*x - 5', 2, 3, 1e-11);
  assert.ok(Math.abs(root - 2.0945514815423265) < 1e-9);
});

test('Two-Phase Simplex LP: optimal, mixed constraints, infeasible, unbounded', () => {
  const res = solveSimplex({
    c: [3, 2],
    le: [[[1, 1], 4], [[2, 1], 5]],
  });
  assert.equal(res.status, 'optimal');
  assert.ok(Math.abs(res.objective - 9) < 1e-8);
  assert.ok(Math.abs(res.x[0] - 1) < 1e-8);
  assert.ok(Math.abs(res.x[1] - 3) < 1e-8);

  const mixed = solveSimplex({
    c: [1, 1, 3, -0.5],
    le: [[[1, 0, 2, 0], 740], [[0, 2, 0, -7], 0]],
    ge: [[[0, 1, -1, 2], 0.5]],
    eq: [[[1, 1, 1, 1], 9]],
  });
  assert.equal(mixed.status, 'optimal');
  assert.ok(Math.abs(mixed.objective - 17.025) < 1e-5);

  const inf = solveSimplex({ c: [1, 1], le: [[[1, 1], 2]], ge: [[[1, 1], 5]] });
  assert.equal(inf.status, 'infeasible');

  const unb = solveSimplex({ c: [2, 1], le: [[[1, -1], 1]] });
  assert.equal(unb.status, 'unbounded');
});

test('Real & Complex Matrix Algebra: multiply, power, RREF, inverse, det', () => {
  const A = [[4, 7], [2, 6]];
  assert.ok(Math.abs(matDet(A).re - 10) < 1e-10);
  const invA = matInverse(A);
  const prodA = matMultiply(A, invA);
  assert.ok(Math.abs(prodA[0][0].re - 1) < 1e-10);
  assert.ok(Math.abs(prodA[0][1].re) < 1e-10);
  assert.ok(Math.abs(prodA[1][1].re - 1) < 1e-10);

  const C = [
    [{ re: 1, im: 1 }, { re: 2, im: -1 }],
    [{ re: 0, im: 3 }, { re: 4, im: 0 }],
  ];
  const invC = matInverse(C);
  const idC = matMultiply(C, invC);
  assert.ok(Math.abs(idC[0][0].re - 1) < 1e-9 && Math.abs(idC[0][0].im) < 1e-9);
  assert.ok(Math.abs(idC[1][0].re) < 1e-9 && Math.abs(idC[1][0].im) < 1e-9);
  const C2 = matPower(C, 2);
  const C2Ref = matMultiply(C, C);
  assert.ok(Math.abs(C2[0][1].re - C2Ref[0][1].re) < 1e-9);

  const rref = matRREF([[2, 1, -1, 8], [-3, -1, 2, -11], [-2, 1, 2, -3]]);
  assert.ok(Math.abs(rref[0][3].re - 2) < 1e-9);
  assert.ok(Math.abs(rref[1][3].re - 3) < 1e-9);
  assert.ok(Math.abs(rref[2][3].re + 1) < 1e-9);
});

test('2D FFT, filtering, convolution, Sobel/Prewitt, adaptive threshold', () => {
  const n = 32;
  const img = makeTestPattern('rings', n);
  const zeros = new Float64Array(n * n);
  const f = fft2d(img, zeros, n, n, false);
  const inv = fft2d(f.re, f.im, n, n, true);
  let maxErr = 0;
  for (let i = 0; i < img.length; i++) maxErr = Math.max(maxErr, Math.abs(inv.re[i] - img[i]));
  assert.ok(maxErr < 1e-9);

  const spec = fftLogSpectrum(img, n, n);
  assert.equal(spec.length, n * n);

  const lp = fftFilter2d(img, n, n, 'lowpass', 0.3);
  assert.equal(lp.length, n * n);

  const blurKernel = [1, 2, 1, 2, 4, 2, 1, 2, 1].map((v) => v / 16);
  const conv = convolve2dFFT(img, n, n, blurKernel, 3, 3);
  assert.equal(conv.length, n * n);

  const sobel = edgeDetect(img, n, n, 'sobel');
  const prewitt = edgeDetect(img, n, n, 'prewitt');
  assert.ok(Math.max(...sobel) > Math.max(...prewitt));

  const thr = localAdaptiveThreshold(img, n, n, 0.0, 3);
  assert.equal(thr.length, n * n);
  assert.ok(thr.every((v) => v === 0 || v === 255));
});

test('Pure-JS GIF89a 12-bit LZW encoder & decoder round-trip (8-color & 256-color table reset)', () => {
  const w = 48;
  const h = 32;
  const px8 = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) px8[y * w + x] = (x + y) % 8;
  }
  const gif8 = encodeGIF89a({ width: w, height: h, pixels: px8, palette: PRIMARY_8_PALETTE, comment: 'OMDI JS' });
  assert.equal(String.fromCharCode(...gif8.subarray(0, 6)), 'GIF89a');
  assert.equal(gif8[gif8.length - 1], 0x3b);
  const dec8 = decodeGIF89a(gif8);
  assert.equal(dec8.width, w);
  assert.equal(dec8.height, h);
  assert.deepEqual(dec8.comments, ['OMDI JS']);
  assert.deepEqual(Array.from(dec8.pixels), Array.from(px8));

  // Large pseudo-random 256-color image to force >4096 LZW dictionary CLEAR resets
  const n = 96;
  const px256 = new Uint8Array(n * n);
  let seed = 1234567;
  for (let i = 0; i < px256.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    px256[i] = (seed >>> 24) & 0xff;
  }
  const gif256 = encodeGIF89a({ width: n, height: n, pixels: px256, palette: GRAYSCALE_256_PALETTE });
  const dec256 = decodeGIF89a(gif256);
  assert.equal(dec256.width, n);
  assert.equal(dec256.height, n);
  assert.deepEqual(Array.from(dec256.pixels), Array.from(px256));
});
