"""Comprehensive unit tests for the OMDI Numerical & Imaging Python package."""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import tempfile
import unittest

import numpy as np
from scipy import special as sp_special

# Ensure `python/` is on sys.path
PKG_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if PKG_ROOT not in sys.path:
    sys.path.insert(0, PKG_ROOT)

from omdi_math import calculus, gif89a, imaging, interpolation, matrix, simplex


class TestInterpolation(unittest.TestCase):
    def test_linear_and_lagrange(self) -> None:
        xs = [0.0, 1.0, 2.0, 3.0, 4.0]
        ys = [x ** 3 - 2 * x + 1 for x in xs]
        self.assertAlmostEqual(interpolation.linear_interpolate(1.5, xs, ys), 0.5 * (ys[1] + ys[2]), places=10)
        # 4-point Lagrange reproduces any cubic polynomial exactly
        for xp in (0.25, 1.5, 2.75, 3.6):
            expected = xp ** 3 - 2 * xp + 1
            self.assertAlmostEqual(interpolation.cubic_lagrange_interpolate(xp, xs, ys), expected, places=9)

    def test_natural_cubic_spline_and_resample(self) -> None:
        xs = [0.0, 1.0, 2.0, 3.0, 4.0]
        ys = [math.sin(x) for x in xs]
        y2 = interpolation.spline_second_derivatives(xs, ys)
        self.assertAlmostEqual(y2[0], 0.0, places=12)
        self.assertAlmostEqual(y2[-1], 0.0, places=12)
        # Exact at knots
        for x, y in zip(xs, ys):
            self.assertAlmostEqual(interpolation.cubic_spline_interpolate(x, xs, ys), y, places=12)
        # Accurate mid-interval
        self.assertAlmostEqual(interpolation.cubic_spline_interpolate(1.5, xs, ys), math.sin(1.5), places=2)
        # Resample check
        xr, yr = interpolation.resample(xs, ys, 9, method="cubic_spline")
        self.assertEqual(len(xr), 9)
        self.assertAlmostEqual(yr[0], ys[0], places=12)
        self.assertAlmostEqual(yr[-1], ys[-1], places=12)

    def test_bicubic_2d_spline(self) -> None:
        xa = [0.0, 1.0, 2.0, 3.0]
        ya = [0.0, 1.0, 2.0, 3.0]
        z = [[x * x + 2.0 * y + 0.5 * x * y for x in xa] for y in ya]
        pts = [(0.5, 1.5), (2.25, 0.75), (1.0, 2.0)]
        vals = interpolation.bicubic_spline_interpolate(pts, xa, ya, z)
        self.assertAlmostEqual(vals[2], z[2][1], places=11)
        for (px, py), v in zip(pts, vals):
            expected = px * px + 2.0 * py + 0.5 * px * py
            self.assertAlmostEqual(v, expected, delta=0.15)
        grid = interpolation.bicubic_spline_grid(7, 7, z, xa, ya)
        self.assertEqual(len(grid), 7)
        self.assertEqual(len(grid[0]), 7)
        self.assertAlmostEqual(grid[0][0], z[0][0], places=10)
        self.assertAlmostEqual(grid[-1][-1], z[-1][-1], places=10)


class TestCalculusAndSpecialFunctions(unittest.TestCase):
    def test_integration_methods(self) -> None:
        xs = np.linspace(0.0, math.pi, 101).tolist()
        ys = [math.sin(x) for x in xs]
        self.assertAlmostEqual(calculus.integrate_trapezoid(xs, ys), 2.0, places=3)
        self.assertAlmostEqual(calculus.integrate_simpson13(xs, ys), 2.0, places=6)
        self.assertAlmostEqual(calculus.integrate_simpson_corrected(xs, ys, 1.0, -1.0), 2.0, places=7)
        self.assertAlmostEqual(calculus.integrate_romberg_tabular(xs, ys), 2.0, places=5)

        val, table = calculus.integrate_romberg("sin(x)", 0.0, math.pi)
        self.assertAlmostEqual(val, 2.0, places=10)
        self.assertGreaterEqual(len(table), 3)

        # Gauss-Laguerre: integral_0^inf e^(-x) * x^3 dx = 3! = 6
        self.assertAlmostEqual(calculus.gauss_laguerre_6("x^3"), 6.0, places=6)

    def test_rk4_ode(self) -> None:
        # dy/dx = y, y(0) = 1 => y(1) = e
        xs, ys = calculus.rk4_solve("y", 0.0, 1.0, 0.05, 20)
        self.assertAlmostEqual(xs[-1], 1.0, places=12)
        self.assertAlmostEqual(ys[-1], math.e, places=6)

    def test_zbrent_root(self) -> None:
        # x^3 - 2x - 5 = 0 -> root near 2.0945514815423265
        root = calculus.zbrent("x^3 - 2*x - 5", 2.0, 3.0, tol=1e-12)
        self.assertAlmostEqual(root, 2.0945514815423265, places=10)
        # Auto-bracket cos(x) - x = 0 starting far from root
        r2 = calculus.zbrent("cos(x) - x", 0.0, 0.2, auto_bracket=True)
        self.assertAlmostEqual(math.cos(r2) - r2, 0.0, places=10)

    def test_polyfit_and_expfit(self) -> None:
        xs = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0]
        ys = [2.0 - 3.0 * x + 1.5 * x * x for x in xs]
        fit = calculus.polyfit(xs, ys, 2)
        self.assertAlmostEqual(fit["coeffs"][0], 2.0, places=9)
        self.assertAlmostEqual(fit["coeffs"][1], -3.0, places=9)
        self.assertAlmostEqual(fit["coeffs"][2], 1.5, places=9)
        self.assertAlmostEqual(fit["r_squared"], 1.0, places=10)

        # Exponential fit: y = 3.5 + exp(0.4*x + 0.7)
        ex_x = np.linspace(0.0, 5.0, 15).tolist()
        ex_y = [3.5 + math.exp(0.4 * x + 0.7) for x in ex_x]
        ef = calculus.expfit(ex_x, ex_y)
        self.assertTrue(ef["converged"])
        self.assertAlmostEqual(ef["A"], 3.5, places=4)
        self.assertAlmostEqual(ef["B"], 0.4, places=4)
        self.assertAlmostEqual(ef["C"], 0.7, places=4)
        self.assertAlmostEqual(ef["r_squared"], 1.0, places=6)

    def test_incomplete_gamma_and_beta_against_scipy(self) -> None:
        for a, x in [(1.0, 1.0), (2.5, 1.2), (2.5, 5.0), (5.0, 3.0), (0.5, 2.0)]:
            self.assertAlmostEqual(calculus.igamma(a, x), float(sp_special.gammainc(a, x)), places=9)
        for a, b, x in [(2.0, 3.0, 0.4), (0.5, 0.5, 0.25), (3.5, 1.5, 0.8), (4.0, 4.0, 0.5)]:
            self.assertAlmostEqual(calculus.ibeta(a, b, x), float(sp_special.betainc(a, b, x)), places=9)


class TestSimplexLP(unittest.TestCase):
    def test_standard_maximization(self) -> None:
        # Maximize 3x + 2y s.t. x + y <= 4, 2x + y <= 5, x,y >= 0 -> x=1, y=3, z=9
        res = simplex.solve_simplex(
            c=[3.0, 2.0],
            le_constraints=[([1.0, 1.0], 4.0), ([2.0, 1.0], 5.0)],
        )
        self.assertEqual(res["status"], "optimal")
        self.assertAlmostEqual(res["objective"], 9.0, places=8)
        self.assertAlmostEqual(res["x"][0], 1.0, places=8)
        self.assertAlmostEqual(res["x"][1], 3.0, places=8)

    def test_mixed_le_ge_eq_two_phase(self) -> None:
        # Classic Numerical Recipes SIMPLX example:
        # Maximize x1 + x2 + 3x3 - 0.5x4
        # s.t. x1 + 2x3 <= 740
        #      2x2 - 7x4 <= 0
        #      x2 - x3 + 2x4 >= 0.5
        #      x1 + x2 + x3 + x4 == 9
        res = simplex.solve_simplex(
            c=[1.0, 1.0, 3.0, -0.5],
            le_constraints=[
                ([1.0, 0.0, 2.0, 0.0], 740.0),
                ([0.0, 2.0, 0.0, -7.0], 0.0),
            ],
            ge_constraints=[
                ([0.0, 1.0, -1.0, 2.0], 0.5),
            ],
            eq_constraints=[
                ([1.0, 1.0, 1.0, 1.0], 9.0),
            ],
        )
        self.assertEqual(res["status"], "optimal")
        self.assertAlmostEqual(res["objective"], 17.025, places=6)
        self.assertAlmostEqual(sum(res["x"]), 9.0, places=6)

    def test_infeasible_and_unbounded(self) -> None:
        inf_res = simplex.solve_simplex(
            c=[1.0, 1.0],
            le_constraints=[([1.0, 1.0], 2.0)],
            ge_constraints=[([1.0, 1.0], 5.0)],
        )
        self.assertEqual(inf_res["status"], "infeasible")

        unb_res = simplex.solve_simplex(
            c=[2.0, 1.0],
            le_constraints=[([1.0, -1.0], 1.0)],
        )
        self.assertEqual(unb_res["status"], "unbounded")


class TestMatrixAndGeometry(unittest.TestCase):
    def test_real_matrix_operations(self) -> None:
        A = [[4.0, 7.0], [2.0, 6.0]]
        self.assertAlmostEqual(matrix.mat_determinant(A), 10.0, places=10)
        invA = matrix.mat_inverse(A)
        prod = matrix.mat_multiply(A, invA)
        self.assertAlmostEqual(prod[0][0], 1.0, places=10)
        self.assertAlmostEqual(prod[0][1], 0.0, places=10)
        self.assertAlmostEqual(prod[1][0], 0.0, places=10)
        self.assertAlmostEqual(prod[1][1], 1.0, places=10)

        p3 = matrix.mat_power(A, 3)
        expected = np.linalg.matrix_power(np.array(A), 3)
        np.testing.assert_allclose(p3, expected, atol=1e-10)

        rref = matrix.mat_rref([[2, 1, -1, 8], [-3, -1, 2, -11], [-2, 1, 2, -3]])
        self.assertAlmostEqual(rref[0][3], 2.0, places=9)
        self.assertAlmostEqual(rref[1][3], 3.0, places=9)
        self.assertAlmostEqual(rref[2][3], -1.0, places=9)

    def test_complex_matrix_operations(self) -> None:
        C = [[1 + 1j, 2 - 1j], [0 + 3j, 4 + 0j]]
        det = matrix.mat_determinant(C)
        expected_det = (1 + 1j) * 4 - (2 - 1j) * (3j)
        self.assertAlmostEqual(det.real, expected_det.real, places=10)
        self.assertAlmostEqual(det.imag, expected_det.imag, places=10)

        invC = matrix.mat_inverse(C)
        prod = matrix.mat_multiply(C, invC)
        self.assertAlmostEqual(abs(prod[0][0] - 1.0), 0.0, places=10)
        self.assertAlmostEqual(abs(prod[0][1]), 0.0, places=10)
        self.assertAlmostEqual(abs(prod[1][0]), 0.0, places=10)
        self.assertAlmostEqual(abs(prod[1][1] - 1.0), 0.0, places=10)

        C2 = matrix.mat_power(C, 2)
        np.testing.assert_allclose(np.array(C2), np.array(C) @ np.array(C), atol=1e-10)

    def test_geometry_helpers(self) -> None:
        self.assertAlmostEqual(matrix.oblique_triangle_area((0, 0), (3, 0), (0, 4)), 6.0, places=10)
        a, b, c = matrix.oblique_triangle_angles((0, 0), (3, 0), (0, 4))
        self.assertAlmostEqual(a + b + c, math.pi, places=10)
        plane = matrix.xyz_plane_equation((0, 0, 1), (1, 0, 1), (0, 1, 1))
        # z = 1 => 0x + 0y + 1z - 1 = 0 (up to nonzero scalar)
        self.assertAlmostEqual(plane[0], 0.0, places=10)
        self.assertAlmostEqual(plane[1], 0.0, places=10)
        self.assertAlmostEqual(plane[2] + plane[3], 0.0, places=10)
        rho, th, ph = matrix.to_spherical(1.0, 2.0, 3.0)
        rx, ry, rz = matrix.from_spherical(rho, th, ph)
        self.assertAlmostEqual(rx, 1.0, places=10)
        self.assertAlmostEqual(ry, 2.0, places=10)
        self.assertAlmostEqual(rz, 3.0, places=10)


class TestImaging(unittest.TestCase):
    def test_fft_roundtrip_and_filtering(self) -> None:
        img = imaging.make_test_pattern("rings", 32)
        spec = imaging.fft2d(img)
        rec = imaging.ifft2d(spec).real
        np.testing.assert_allclose(rec, img, atol=1e-10)

        log_s = imaging.log_spectrum(img)
        self.assertEqual(log_s.shape, (32, 32))
        self.assertAlmostEqual(float(np.max(log_s)), 255.0, places=5)

        lp = imaging.fft_filter(img, mode="lowpass", cutoff=0.3)
        hp = imaging.fft_filter(img, mode="highpass", cutoff=0.3)
        self.assertEqual(lp.shape, img.shape)
        self.assertEqual(hp.shape, img.shape)

    def test_convolution_and_wiener_deconvolution(self) -> None:
        img = imaging.make_test_pattern("shapes", 32)
        psf = np.array([[1, 2, 1], [2, 4, 2], [1, 2, 1]], dtype=np.float64) / 16.0
        blurred = imaging.convolve2d_fft(img, psf)
        self.assertEqual(blurred.shape, img.shape)
        # Deconvolution should reduce MSE relative to blurred
        restored = imaging.deconvolve2d_wiener(blurred, psf, k=1e-4)
        # Check interior region away from boundary
        inner_slice = (slice(4, 28), slice(4, 28))
        mse_blur = float(np.mean((blurred[inner_slice] - img[inner_slice]) ** 2))
        mse_rest = float(np.mean((restored[inner_slice] - img[inner_slice]) ** 2))
        self.assertLess(mse_rest, mse_blur)

    def test_edges_correlation_and_thresholds(self) -> None:
        img = imaging.make_test_pattern("checkerboard", 32)
        sobel = imaging.edge_detect(img, "sobel")
        prewitt = imaging.edge_detect(img, "prewitt")
        self.assertEqual(sobel.shape, (30, 30))
        self.assertEqual(prewitt.shape, (30, 30))
        self.assertGreater(float(np.max(sobel)), 0.0)

        ac = imaging.autocorrelation2d(img)
        self.assertAlmostEqual(float(ac[0, 0]), float(np.mean(img ** 2)), places=5)

        gt = imaging.global_threshold(img, 0.5)
        self.assertEqual(gt.dtype, bool)
        lt = imaging.local_adaptive_threshold(img, k_p=0.0, radius=3)
        self.assertEqual(lt.dtype, bool)

        inv = imaging.invert_image(img)
        np.testing.assert_allclose(imaging.invert_image(inv), img, atol=1e-10)


class TestGIF89a(unittest.TestCase):
    def test_framebuffer_and_gif89a_roundtrip_8color(self) -> None:
        fb = gif89a.IndexedFramebuffer(64, 48, fill_index=0)
        fb.draw_rect(0, 0, 63, 47, color=7)
        fb.draw_line(1, 1, 62, 46, color=1)
        fb.draw_line(62, 1, 1, 46, color=2)
        fb.fill_rect(20, 15, 40, 30, color=4)

        raw_gif = gif89a.encode_gif89a(fb, palette=gif89a.PRIMARY_8_PALETTE, comment="OMDI Test")
        self.assertTrue(raw_gif.startswith(b"GIF89a"))
        self.assertTrue(raw_gif.endswith(b"\x3b"))

        decoded = gif89a.decode_gif89a(raw_gif)
        self.assertEqual(decoded.width, 64)
        self.assertEqual(decoded.height, 48)
        self.assertEqual(decoded.version, "89a")
        self.assertEqual(decoded.comments, ["OMDI Test"])
        self.assertEqual(decoded.palette[:8], gif89a.PRIMARY_8_PALETTE)
        self.assertEqual(decoded.pixels, bytes(fb.pixels))

    def test_gif89a_256color_large_lzw_table_reset_roundtrip(self) -> None:
        # 128x128 noisy image forces >4096 LZW codes & CLEAR code resets
        rng = np.random.default_rng(42)
        arr = rng.integers(0, 256, size=(128, 128), dtype=np.uint8)
        raw_pixels = arr.tobytes()

        raw_gif = gif89a.encode_gif89a(raw_pixels, 128, 128, palette=gif89a.GRAYSCALE_256_PALETTE, transparent_index=0)
        decoded = gif89a.decode_gif89a(raw_gif)
        self.assertEqual(decoded.width, 128)
        self.assertEqual(decoded.height, 128)
        self.assertEqual(decoded.transparent_index, 0)
        self.assertEqual(decoded.pixels, raw_pixels)


class TestCLI(unittest.TestCase):
    def _run_cli(self, *args: str) -> dict:
        env = dict(os.environ)
        env["PYTHONPATH"] = PKG_ROOT + os.pathsep + env.get("PYTHONPATH", "")
        proc = subprocess.run(
            [sys.executable, "-m", "omdi_math", *args],
            capture_output=True,
            text=True,
            check=True,
            env=env,
        )
        return json.loads(proc.stdout)

    def test_cli_subcommands(self) -> None:
        sp = self._run_cli("spline", "--x", "[0,1,2,3]", "--y", "[0,1,4,9]", "--at", "[1.5]")
        self.assertAlmostEqual(sp["values"][0], 2.25, delta=0.1)

        ig = self._run_cli("integrate", "--method", "romberg", "--expr", "x^2", "--a", "0", "--b", "3")
        self.assertAlmostEqual(ig["value"], 9.0, places=8)

        rk = self._run_cli("rk4", "--expr", "y", "--x0", "0", "--y0", "1", "--dx", "0.1", "--steps", "10")
        self.assertAlmostEqual(rk["y"][-1], math.e, places=4)

        rt = self._run_cli("root", "--expr", "x^2 - 2", "--x1", "1", "--x2", "2")
        self.assertAlmostEqual(rt["root"], math.sqrt(2.0), places=8)

        sx = self._run_cli("simplex", "--c", "[3,2]", "--le", "[[1,1,4],[2,1,5]]")
        self.assertAlmostEqual(sx["objective"], 9.0, places=6)

        mt = self._run_cli("matrix", "--op", "det", "--a", "[[1,2],[3,4]]")
        self.assertAlmostEqual(mt["determinant"], -2.0, places=8)

        with tempfile.TemporaryDirectory() as tmp:
            gif_path = os.path.join(tmp, "out.gif")
            im = self._run_cli("image", "--op", "sobel", "--pattern", "rings", "--size", "32", "--output-gif", gif_path)
            self.assertGreater(im["gif_bytes"], 50)
            dec = self._run_cli("gif", "--decode", gif_path)
            self.assertEqual(dec["width"], 32)
            self.assertEqual(dec["height"], 32)


if __name__ == "__main__":
    unittest.main()
