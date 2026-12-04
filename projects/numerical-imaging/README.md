# OMDI Numerical & Imaging Lab

Modernized Python package, JSON CLI, and zero-dependency interactive web laboratory ported from the **Octavian Micro Development Inc. (OMDI, 1997–2000)** numerical, matrix, image processing, and GIF89a libraries.

## Features

- **Interpolation & Resampling**: Linear, 4-point cubic Lagrange, natural/clamped cubic spline, 2D separable bicubic spline, Newton difference tables, and uniform curve resampling.
- **Calculus, Regression & Special Functions**: Rectangle, Trapezoid, Simpson 1/3, endpoint-corrected Simpson, adaptive Romberg integration, 6-point Gauss-Laguerre quadrature, RK4 ODE solver, Brent's root finder (`zbrent`), least-squares `polyfit`, nonlinear `expfit` ($A + e^{Bx+C}$), and incomplete Gamma & Beta functions.
- **Two-Phase Simplex LP Optimizer**: Supports maximization/minimization with mixed $\le$, $\ge$, and $=$ constraints, returning optimal primal values, slacks/surpluses, and dual shadow prices.
- **Real & Complex Matrix Algebra + 2D/3D Geometry**: Multiply, integer powers, Gauss-Jordan RREF, inverse, transpose/conjugate transpose, upper-triangle & determinant for real and complex matrices, plus oblique triangle, plane, and coordinate-system helpers.
- **2D Spectral & Spatial Imaging**: 2D FFT, log-magnitude spectrum, radial low-pass/high-pass/band-pass filters, FFT convolution, Wiener-regularized deconvolution, auto/cross-correlation, 3×3 Sobel & Prewitt edge detection, global & local adaptive thresholding, and intensity scaling/inversion.
- **Pure-Python & Pure-JS GIF89a 12-bit LZW Codec**: Full variable-width 12-bit LZW encoder & decoder with indexed framebuffer Bresenham rasterizer and downloadable `.gif` export directly in the browser.

## Quick Start — Python Package & JSON CLI

Set `PYTHONPATH` to `D:\legacy\projects\numerical-imaging\python` (or run from that directory):

```powershell
$env:PYTHONPATH = "D:\legacy\projects\numerical-imaging\python"

# Natural cubic spline interpolation
py -m omdi_math spline --x "[0,1,2,3,4]" --y "[0,1,4,9,16]" --at "[1.5, 2.5]"

# Adaptive Romberg integration
py -m omdi_math integrate --method romberg --expr "sin(x)" --a 0 --b 3.141592653589793

# 4th-order Runge-Kutta ODE solver (dy/dx = y - x^2 + 1)
py -m omdi_math rk4 --expr "y - x^2 + 1" --x0 0 --y0 0.5 --dx 0.1 --steps 20

# Brent root finder
py -m omdi_math root --expr "x^3 - 2*x - 5" --x1 2 --x2 3

# Two-phase Simplex LP (maximize 3x1 + 2x2 s.t. x1+x2<=4, 2x1+x2<=5)
py -m omdi_math simplex --c "[3,2]" --le "[[1,1,4],[2,1,5]]"

# Complex matrix inverse
py -m omdi_math matrix --op inverse --a '[["1+i","2-i"],["3i","4"]]'

# 2D Sobel edge detection exported directly as GIF89a
py -m omdi_math image --op sobel --pattern rings --size 128 --output-gif rings_sobel.gif

# Inspect & verify any GIF89a file
py -m omdi_math gif --decode rings_sobel.gif
```

## Interactive Web Lab

Serve `D:\legacy` with any static HTTP server (needed for ES modules) and open `/projects/numerical-imaging/web/index.html`:

```powershell
py -m http.server 8080 --directory D:\legacy
# Then open http://localhost:8080/projects/numerical-imaging/web/index.html
```

The web app includes four tabs:
1. **Curves, Splines & Calculus** — click canvas to add knots, compare Natural Spline / Lagrange / PolyFit / ExpFit live, compute Romberg integrals & Brent roots, and plot RK4 ODE trajectories.
2. **Simplex LP Optimizer** — editable objective & constraints with instant sensitivity analysis and live 2D feasible-region shading.
3. **Real & Complex Matrix Lab** — real or complex grids supporting `A×B`, `A^k`, `RREF`, `A⁻¹`, `Aᵀ`, `Aᴴ`, and `det(A)`.
4. **2D Imaging & GIF89a Studio** — built-in test patterns + drag-and-drop image upload, 2D FFT spectrum & filters, Sobel/Prewitt, Gaussian FFT convolution, adaptive thresholding, and one-click pure-JS **GIF89a LZW `.gif` export** with bit-exact round-trip verification.

## Running Tests

```powershell
# Python unit tests (20 tests)
py -m unittest discover -s D:\legacy\projects\numerical-imaging\python\tests -v

# Node.js ES module tests (7 test suites)
node --test D:\legacy\projects\numerical-imaging\tests\numerical.test.mjs
```
