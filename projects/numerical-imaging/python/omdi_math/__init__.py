"""OMDI Numerical & Imaging Library (modernized from Octavian Micro Development Inc. 1997-2000).

Modules:
    interpolation: Linear, 4-point Lagrange, natural/clamped cubic spline, bicubic 2D spline, resampling.
    calculus: Trapezoid, Simpson 1/3, Romberg, Gauss-Laguerre, RK4 ODE, Brent root finder, polyfit, expfit, Gamma/Beta.
    simplex: Two-phase Simplex Linear Programming solver.
    matrix: Real and complex matrix algebra + 2D/3D analytic geometry.
    imaging: 2D FFT, filtering, convolution, Wiener deconvolution, correlation, Sobel/Prewitt, thresholding.
    gif89a: Pure-Python GIF89a 12-bit LZW encoder/decoder and indexed framebuffer rasterizer.
"""

from . import calculus, gif89a, imaging, interpolation, matrix, simplex

__all__ = [
    "interpolation",
    "calculus",
    "simplex",
    "matrix",
    "imaging",
    "gif89a",
]
__version__ = "2.0.0"
