---
name: numerical-imaging
description: Run modernized OMDI numerical analysis, optimization, complex linear algebra, 2D FFT image processing, and pure-Python GIF89a LZW encoding/decoding via the `omdi_math` Python package and JSON CLI.
---

# OMDI Numerical & Imaging Agent Skill

Use this skill whenever a task requires numerical interpolation/splines, numerical integration, RK4 ODE solving, Brent root-finding, Simplex linear programming, real/complex matrix algebra, 2D FFT filtering/convolution/edge detection/thresholding, or lossless GIF89a LZW encoding/decoding.

## Package Location

- Python package: `D:\legacy\projects\numerical-imaging\python\omdi_math`
- Web ES modules: `D:\legacy\projects\numerical-imaging\web\math_engine.js`, `gif_encoder.js`
- Specification: `D:\legacy\projects\numerical-imaging\SPEC.md`

## CLI Invocation Pattern

Always set `PYTHONPATH=D:\legacy\projects\numerical-imaging\python` (or pass it in the environment) and invoke `py -m omdi_math <subcommand> ...`. All commands emit structured JSON to `stdout`.

### 1. Interpolation & Resampling (`spline`)
```powershell
$env:PYTHONPATH="D:\legacy\projects\numerical-imaging\python"
py -m omdi_math spline --x "[0,1,2,3,4]" --y "[0,0.8415,0.9093,0.1411,-0.7568]" --at "[0.5,1.5,2.5]" --method cubic_spline
py -m omdi_math spline --x "[0,1,2,3]" --y "[0,1,8,27]" --resample 10 --method cubic_lagrange
```

### 2. Integration (`integrate`)
```powershell
py -m omdi_math integrate --method romberg --expr "exp(-x^2)" --a 0 --b 1
py -m omdi_math integrate --method gauss_laguerre --expr "x^3"
py -m omdi_math integrate --method simpson13 --x "[0,0.5,1.0,1.5,2.0]" --y "[0,0.25,1,2.25,4]"
```

### 3. RK4 ODE Solver (`rk4`)
```powershell
py -m omdi_math rk4 --expr "y - x^2 + 1" --x0 0 --y0 0.5 --dx 0.1 --steps 20
```

### 4. Brent Root Finder (`root`)
```powershell
py -m omdi_math root --expr "x^3 - 2*x - 5" --x1 2 --x2 3 --tol 1e-12
py -m omdi_math root --expr "cos(x) - x" --x1 0 --x2 0.2 --auto-bracket
```

### 5. Two-Phase Simplex LP (`simplex`)
Constraint rows are formatted as `[a1, a2, ..., an, rhs]`:
```powershell
py -m omdi_math simplex --c "[3,2]" --le "[[1,1,4],[2,1,5]]"
py -m omdi_math simplex --c "[1,1,3,-0.5]" --le "[[1,0,2,0,740],[0,2,0,-7,0]]" --ge "[[0,1,-1,2,0.5]]" --eq "[[1,1,1,1,9]]"
py -m omdi_math simplex --minimize --c "[4,5]" --ge "[[2,1,6],[1,2,6]]" --le "[[1,1,8]]"
```

### 6. Real & Complex Matrix Operations (`matrix`)
Supported `--op`: `multiply`, `power`, `rref`, `inverse`, `transpose`, `det`, `upper_triangle`.
Complex entries accept `"a+bi"` strings or `[re, im]` pairs:
```powershell
py -m omdi_math matrix --op inverse --a '[["1+i","2-i"],["3i","4"]]'
py -m omdi_math matrix --op rref --a "[[2,1,-1,8],[-3,-1,2,-11],[-2,1,2,-3]]"
py -m omdi_math matrix --op power --a "[[1,1],[1,0]]" --power 8
```

### 7. 2D Image Processing (`image`)
Supported `--op`: `fft_spectrum`, `lowpass`, `highpass`, `sobel`, `prewitt`, `adaptive_threshold`, `global_threshold`, `invert`.
```powershell
py -m omdi_math image --op sobel --pattern rings --size 64 --output-gif out_sobel.gif
py -m omdi_math image --op lowpass --pattern checkerboard --size 64 --cutoff 0.2 --output-gif out_lp.gif
py -m omdi_math image --op adaptive_threshold --pattern shapes --size 64 --kp 0.0 --radius 4
```

### 8. GIF89a 12-bit LZW Codec (`gif`)
```powershell
py -m omdi_math gif --width 64 --height 64 --output sample.gif
py -m omdi_math gif --decode sample.gif
```

## Python Library Import Example

```python
import sys
sys.path.insert(0, r"D:\legacy\projects\numerical-imaging\python")
from omdi_math import interpolation, calculus, simplex, matrix, imaging, gif89a

fit = calculus.expfit([0, 1, 2, 3, 4], [2 + 2.71828**(0.5*x) for x in range(5)])
p_gamma = calculus.igamma(2.5, 1.8)
grid = interpolation.bicubic_spline_grid(16, 16, [[0, 1, 0], [1, 4, 1], [0, 1, 0]])
```

## Verification Commands

```powershell
py -m unittest discover -s D:\legacy\projects\numerical-imaging\python\tests -v
node --test D:\legacy\projects\numerical-imaging\tests\numerical.test.mjs
```
