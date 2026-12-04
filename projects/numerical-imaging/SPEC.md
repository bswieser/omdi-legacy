# OMDI Numerical & Imaging Suite — Technical Specification (`SPEC.md`)

## 1. Provenance & Scope

This project modernizes four interconnected legacy C/C++/Java numerical and imaging libraries originally developed by **Octavian Micro Development Inc. (OMDI, 1997–2000)** as native Excel XLL add-ins and Java applets:

| Legacy Source Tree | Legacy Artifacts | Modernized Modules (Python / JS) |
| --- | --- | --- |
| `turf/omdi/Excel/MathTools/` | `slinear.cpp`, `scubic.cpp`, `SPLINE.C`, `SPLINT.C`, `bcsplin.cpp`, `polyIP.cpp`, `resample.cpp`, `Tables.c` | `omdi_math/interpolation.py`, `web/math_engine.js` |
| `turf/omdi/Excel/MathTools/` | `integrate.cpp`, `advanced.cpp`, `ZBRENT.C`, `ZBRAC.C`, `roots.cpp`, `expfit.cpp`, `GAMMA.CPP` | `omdi_math/calculus.py`, `web/math_engine.js` |
| `turf/omdi/Excel/MathTools/` | `SIMPLX.C`, `SIMP1.C`, `SIMP2.C`, `SIMP3.C` | `omdi_math/simplex.py`, `web/math_engine.js` |
| `turf/omdi/Excel/Matrix/` & `OMDIMath/` & `MathTools/geometry.cpp` | `XLL.cpp`, `safearray.tpl`, `Complex.java`, `Matrix.java`, `geometry.cpp` | `omdi_math/matrix.py`, `web/math_engine.js` |
| `turf/omdi/Excel/ImagProc/` | `fft.cpp`, `convo.cpp`, `edgedet.cpp`, `other.cpp`, `splines.cpp` | `omdi_math/imaging.py`, `web/math_engine.js` |
| `turf/omdi/gif/` | `GIFCompress.java`, `GIFController.java`, `Graphics.java`, `Primary8ColorTable.java` | `omdi_math/gif89a.py`, `web/gif_encoder.js` |

The legacy source tree (`D:\legacy\turf`) is treated as strictly read-only.

---

## 2. Numerical & Algorithmic Catalog

### 2.1 Interpolation & Curve Resampling (`interpolation.py`)
- **Piecewise Linear (`linear_interpolate`)**: Binary-search bracket lookup $O(\log n)$ followed by linear blend $y_i + t(y_{i+1}-y_i)$.
- **4-Point Cubic Lagrange (`cubic_lagrange_interpolate`)**: Matches OMDI `Cubic_Interpolate` (`scubic.cpp`), forming a 4-point local stencil $[x_{k-1}, x_k, x_{k+1}, x_{k+2}]$ and evaluating $\sum_{i=0}^{3} y_i \prod_{j\ne i} \frac{x-x_j}{x_i-x_j}$ (falls back to linear if $n < 4$).
- **Natural & Clamped Cubic Spline (`spline_second_derivatives`, `cubic_spline_interpolate`)**: Direct tridiagonal Thomas solver ported from `SPLINE.C` & `SPLINT.C`. Setting boundary slopes `yp1=None` / `ypn=None` enforces natural spline conditions ($y''_0 = y''_{n-1} = 0$).
- **Bicubic 2D Surface Spline (`bicubic_spline_interpolate`, `bicubic_spline_grid`)**: Separable natural cubic spline along rows followed by columns (`bcsplin.cpp`), supporting arbitrary scattered $(x_p, y_p)$ queries and full surface resampling (`MBCSpline_Interpolate`).
- **Newton Forward Difference Table & Polynomial Interpolation (`difference_table`, `polynomial_interpolate`)**: Forward difference matrix (`Tables.c`) and numerically stable Neville evaluation.
- **Curve Resampling (`resample`)**: Resamples non-uniform data onto $N$ uniformly spaced nodes using `linear`, `cubic_lagrange`, `cubic_spline`, or `polynomial` (`AResample`).

### 2.2 Calculus, Curve Fitting, ODEs, Root Finding & Special Functions (`calculus.py`)
- **Integration**:
  - `integrate_rectangle`, `integrate_trapezoid`, `integrate_simpson13` (composite Simpson 1/3), `integrate_simpson_corrected` (Simpson with endpoint slopes from `integrate.cpp`), `integrate_block` (2D cell-averaged volume).
  - `integrate_romberg_tabular`: Richardson extrapolation $I_1 + (I_1 - I_2)/3$ on tabular samples (`Integrate_Romberg`).
  - `integrate_romberg`: Adaptive Romberg tableau $R_{k,m} = R_{k,m-1} + \frac{R_{k,m-1} - R_{k-1,m-1}}{4^m - 1}$ for callables or AST-validated expressions.
  - `gauss_laguerre_6`: 6-point Gauss-Laguerre quadrature estimating $\int_0^\infty e^{-x} f(x)\,dx$ using the exact 6-node weights from `advanced.cpp` (`GaussLagQ`).
- **RK4 ODE Solver (`rk4_solve`)**: Classical 4th-order Runge-Kutta integration for $dy/dx = f(x, y)$ (`RungeKutta4`), computing $k_1, k_2, k_3, k_4$ at each step $h$.
- **Root Finding (`zbrac`, `zbrent`)**: Exact Van Wijngaarden–Dekker–Brent method combining inverse quadratic interpolation, secant steps, and guaranteed bisection fallback (`ZBRENT.C`, `ZBRAC.C`).
- **Regression**:
  - `polyfit`: SVD-backed Vandermonde least-squares polynomial fit returning ascending coefficients $[c_0, c_1, \dots, c_m]$, $R^2$, and RMSE (`PolyFit`).
  - `expfit`: Nonlinear exponential fit for $y = A + e^{Bx + C} = c + a e^{bx}$ ported from OMDI `expfit.cpp` (Algorithm A275 initialization + Levenberg-Marquardt damped Gauss-Newton refinement for robust convergence).
- **Special Functions (`GAMMA.CPP`)**:
  - `gammln`: 6-term Lanczos approximation of $\ln \Gamma(x)$.
  - `igamma(a, x)`: Regularized lower incomplete gamma $P(a, x)$ switching between power series ($x < a + 1$) and Lentz continued fraction ($x \ge a + 1$).
  - `ibeta(a, b, x)`: Regularized incomplete beta $I_x(a, b)$ using symmetry around $(a+1)/(a+b+2)$ and Lentz continued fraction.

### 2.3 Two-Phase Simplex Linear Programming (`simplex.py`)
- Solves $\max/\min\; z = c_0 + c^T x$ subject to $x \ge 0$ and arbitrary mixtures of $\le$, $\ge$, and $=$ linear constraints (modernizing `SIMPLX.C`).
- Automatically normalizes negative RHS rows by multiplying by $-1$ and flipping inequality direction.
- **Phase I**: Introduces slack, surplus, and artificial variables; minimizes $\sum a_i$ to determine feasibility and construct an initial basic feasible solution (pivoting out degenerate artificials if necessary).
- **Phase II**: Optimizes the primary objective with Bland/Dantzig pivot selection and minimum-ratio leaving rule.
- Detects `optimal`, `infeasible`, and `unbounded` states, returning primal variables $x^*$, objective $z^*$, constraint slacks/surpluses, dual shadow prices, and pivot iteration count.

### 2.4 Real & Complex Matrix Algebra + 2D/3D Geometry (`matrix.py`)
- Unified real (`float`) and complex (`complex`) matrix engine (`XLL.cpp`, `Complex.java`, `Matrix.java`):
  - `mat_multiply`, `mat_power` (binary exponentiation, supporting negative powers via inverse), `mat_transpose` (ordinary $A^T$ and Hermitian conjugate transpose $A^H$), `mat_rref` (Gauss-Jordan with partial pivoting), `mat_inverse` (augmented $[A \mid I]$ reduction with singularity detection), `mat_upper_triangle` & `mat_determinant` (partial-pivot Gaussian elimination tracking row swap parity).
- 2D/3D Analytic Geometry (`geometry.cpp`): distances, 2D/3D determinants, cross product, 2D line slope-intercept, 3D plane equation $Ax+By+Cz+D=0$, oblique triangle side lengths/angles/area/extents, and Polar/Cylindrical/Spherical coordinate conversions.

### 2.5 2D Spectral & Spatial Image Processing (`imaging.py`)
- **2D FFT & Filtering**: Forward/inverse 2D FFT, centered `fftshift2d`, normalized log-magnitude spectrum $\log(1+|F|)$, and ideal/Butterworth radial `lowpass`, `highpass`, and `bandpass` frequency filters.
- **FFT Convolution & Wiener Deconvolution**: Zero-padded 2D linear convolution (`convo.cpp` periodic-replica padding) and Wiener-regularized deconvolution $\mathcal{F}^{-1}\!\left[\frac{H^*}{|H|^2 + k} G\right]$ eliminating divide-by-zero instability present in legacy `convo.cpp`.
- **Correlation**: 2D FFT autocorrelation and cross-correlation normalized by image extent.
- **Spatial Edge Detection**: 3×3 Sobel ($k_V=2$) and Prewitt ($k_V=1$) L1 gradient magnitude $|d_1| + |d_2|$ with optional normalized thresholding (`edgedet.cpp`).
- **Thresholding & Intensity Scaling**: Global normalized threshold, $O(HW)$ summed-area-table local adaptive threshold $I(r,c) \ge \bar{I}_M(r,c)\cdot(1+k_P)$, intensity inversion, and linear clipping/rescaling (`other.cpp`).

### 2.6 Pure-Python & Pure-JS GIF89a 12-bit LZW Codec (`gif89a.py`, `gif_encoder.js`)
- Ported directly from `omdi/gif/GIFCompress.java`, `GIFController.java`, `Graphics.java`, and `Primary8ColorTable.java`.
- **12-bit Variable-Width LZW Codec**:
  - Supports `min_code_size` in $[2, 8]$, LSB-first bit packing, dynamic code-width growth from `min_code_size + 1` up to 12 bits (4096 entries), and automatic `CLEAR` code dictionary resets on high-entropy images.
  - Strictly synchronizes encoder bit-width increments *after* emitting the boundary code so output streams conform 100% to the CompuServe GIF89a specification.
- **GIF89a Container**: Header (`GIF89a`), Logical Screen Descriptor, Global Color Table, optional Comment Extension (`0x21 0xFE`), optional Graphic Control Extension (`0x21 0xF9`) for transparency, Image Descriptor (`0x2C`), 255-byte data sub-blocks, and Trailer (`0x3B`). Decoder also supports 4-pass interlaced frames and Local Color Tables.
- **Indexed Framebuffer**: `IndexedFramebuffer` with Bresenham integer line drawing, filled/outlined rectangles, and built-in `PRIMARY_8_PALETTE` and `GRAYSCALE_256_PALETTE`.

---

## 3. Architecture & Deliverables

```text
D:\legacy\projects\numerical-imaging\
├── SPEC.md                                 # This technical specification
├── README.md                               # User & developer guide
├── python\
│   ├── omdi_math\
│   │   ├── __init__.py
│   │   ├── interpolation.py
│   │   ├── calculus.py
│   │   ├── simplex.py
│   │   ├── matrix.py
│   │   ├── imaging.py
│   │   ├── gif89a.py
│   │   └── __main__.py                     # JSON CLI
│   └── tests\
│       └── test_numerical_imaging.py       # Python unittest suite
├── web\
│   ├── index.html                          # 4-tab Dark Engineering Lab
│   ├── styles.css
│   ├── app.js
│   ├── math_engine.js                      # Zero-dep ES module numerical/FFT engine
│   └── gif_encoder.js                      # Pure-JS GIF89a 12-bit LZW codec
└── tests\
    └── numerical.test.mjs                  # Node.js native test suite
```

---

## 4. Verification Criteria
1. **Python Test Suite**: `py -m unittest discover -s D:\legacy\projects\numerical-imaging\python\tests -v` — validates every numerical algorithm (including Gamma/Beta cross-checked to $10^{-9}$ against `scipy.special`), Simplex LP mixed/infeasible/unbounded cases, complex matrix algebra, Wiener deconvolution MSE reduction, 8-color & 256-color random-noise GIF89a LZW round-trip fidelity, and every CLI subcommand.
2. **Node.js Test Suite**: `node --test D:\legacy\projects\numerical-imaging\tests\numerical.test.mjs` — validates ES module parity across interpolation, PolyFit/ExpFit, Romberg/RK4/Brent, Two-Phase Simplex, real/complex matrices, 2D radix-2 FFT, edge detection/adaptive threshold, and bit-exact JS GIF89a LZW round-trips including >4096 code table resets.
