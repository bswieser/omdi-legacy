"""2D Spectral & Spatial Image Processing.

Modernized from OMDI Image Processing XLL (`fft.cpp`, `convo.cpp`, `edgedet.cpp`,
`other.cpp`, `splines.cpp`).
"""

from __future__ import annotations

import math
from typing import Optional, Tuple
import numpy as np


def _as_float2d(image: np.ndarray | list) -> np.ndarray:
    arr = np.asarray(image, dtype=np.float64)
    if arr.ndim != 2:
        raise ValueError(f"Expected a 2D grayscale image array, got shape {arr.shape}")
    return arr


def _next_pow2(n: int) -> int:
    p = 1
    while p < n:
        p <<= 1
    return p


def fft2d(image: np.ndarray | list) -> np.ndarray:
    """Compute 2D Fast Fourier Transform (`FFT2D`)."""
    arr = np.asarray(image, dtype=np.complex128)
    if arr.ndim != 2:
        raise ValueError(f"Expected a 2D array, got shape {arr.shape}")
    return np.fft.fft2(arr)


def ifft2d(spectrum: np.ndarray | list) -> np.ndarray:
    """Compute 2D Inverse Fast Fourier Transform (`Inverse_FFT2D`)."""
    arr = np.asarray(spectrum, dtype=np.complex128)
    if arr.ndim != 2:
        raise ValueError(f"Expected a 2D array, got shape {arr.shape}")
    return np.fft.ifft2(arr)


def fftshift2d(arr: np.ndarray) -> np.ndarray:
    """Shift zero-frequency component to center of 2D spectrum."""
    return np.fft.fftshift(arr)


def log_spectrum(image: np.ndarray | list, normalize: bool = True) -> np.ndarray:
    """Compute centered log-magnitude spectrum log(1 + |FFT2(image)|)."""
    arr = _as_float2d(image)
    spec = np.fft.fftshift(np.fft.fft2(arr))
    mag = np.log1p(np.abs(spec))
    if normalize:
        mx = float(np.max(mag))
        if mx > 0.0:
            mag = (mag / mx) * 255.0
    return mag


def fft_filter(
    image: np.ndarray | list,
    mode: str = "lowpass",
    cutoff: float = 0.25,
    cutoff_high: Optional[float] = None,
    butterworth_order: int = 0,
) -> np.ndarray:
    """Apply radial frequency-domain filter (lowpass, highpass, bandpass).

    Args:
        image: 2D grayscale image.
        mode: 'lowpass', 'highpass', or 'bandpass'.
        cutoff: Normalized cutoff frequency in (0, 1] relative to Nyquist radius.
        cutoff_high: Upper normalized cutoff for 'bandpass'.
        butterworth_order: If > 0, smooth Butterworth transfer of this order; else ideal cutoff.
    """
    arr = _as_float2d(image)
    rows, cols = arr.shape
    spec = np.fft.fftshift(np.fft.fft2(arr))

    cy, cx = rows / 2.0, cols / 2.0
    yy, xx = np.ogrid[:rows, :cols]
    max_r = math.hypot(cy, cx)
    dist = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2) / max(max_r, 1e-12)

    m = mode.lower().strip()
    d0 = max(float(cutoff), 1e-6)
    if m == "lowpass":
        if butterworth_order > 0:
            mask = 1.0 / (1.0 + (dist / d0) ** (2 * butterworth_order))
        else:
            mask = (dist <= d0).astype(np.float64)
    elif m == "highpass":
        if butterworth_order > 0:
            safe_d = np.maximum(dist, 1e-12)
            mask = 1.0 / (1.0 + (d0 / safe_d) ** (2 * butterworth_order))
            mask[int(cy), int(cx)] = 0.0
        else:
            mask = (dist >= d0).astype(np.float64)
    elif m == "bandpass":
        d1 = float(cutoff_high) if cutoff_high is not None else min(1.0, d0 * 2.0)
        if d1 <= d0:
            raise ValueError("cutoff_high must be greater than cutoff for bandpass")
        mask = ((dist >= d0) & (dist <= d1)).astype(np.float64)
    else:
        raise ValueError(f"Unknown FFT filter mode: {mode!r}")

    filtered = np.fft.ifft2(np.fft.ifftshift(spec * mask)).real
    return filtered


def convolve2d_fft(
    image: np.ndarray | list,
    kernel: np.ndarray | list,
    pad_double: bool = True,
) -> np.ndarray:
    """2D linear convolution via FFT with zero-padding (`convo.cpp` periodic-replica flag)."""
    img = _as_float2d(image)
    ker = _as_float2d(kernel)
    h, w = img.shape
    kh, kw = ker.shape

    if pad_double:
        ph = _next_pow2(max(h + kh - 1, 2 * h))
        pw = _next_pow2(max(w + kw - 1, 2 * w))
    else:
        ph = _next_pow2(h + kh - 1)
        pw = _next_pow2(w + kw - 1)

    img_pad = np.zeros((ph, pw), dtype=np.complex128)
    ker_pad = np.zeros((ph, pw), dtype=np.complex128)
    img_pad[:h, :w] = img
    ker_pad[:kh, :kw] = ker

    conv_full = np.fft.ifft2(np.fft.fft2(img_pad) * np.fft.fft2(ker_pad)).real
    # Crop centered 'same' region aligned with kernel center
    oy = kh // 2
    ox = kw // 2
    return conv_full[oy : oy + h, ox : ox + w]


def deconvolve2d_wiener(
    image: np.ndarray | list,
    psf: np.ndarray | list,
    k: float = 1e-3,
) -> np.ndarray:
    """Wiener-regularized 2D FFT deconvolution (safe modernization of `convo.cpp` isign < 0).

    Computes F^{-1}[ (H* / (|H|^2 + k)) * G ], avoiding divide-by-zero blowup.
    """
    img = _as_float2d(image)
    ker = _as_float2d(psf)
    h, w = img.shape
    kh, kw = ker.shape

    # Embed PSF centered at (0, 0) via circular shift so deconvolution has zero phase shift
    ker_pad = np.zeros((h, w), dtype=np.float64)
    ker_pad[:kh, :kw] = ker
    ker_pad = np.roll(ker_pad, -(kh // 2), axis=0)
    ker_pad = np.roll(ker_pad, -(kw // 2), axis=1)

    G = np.fft.fft2(img)
    H = np.fft.fft2(ker_pad)
    denom = (np.abs(H) ** 2) + max(float(k), 1e-12)
    restored = np.fft.ifft2(G * np.conj(H) / denom).real
    return restored


def autocorrelation2d(image: np.ndarray | list, pad_double: bool = True) -> np.ndarray:
    """2D FFT autocorrelation (`AutoCorrelation` in `convo.cpp`)."""
    img = _as_float2d(image)
    h, w = img.shape
    ph = _next_pow2(2 * h) if pad_double else _next_pow2(h)
    pw = _next_pow2(2 * w) if pad_double else _next_pow2(w)

    buf = np.zeros((ph, pw), dtype=np.complex128)
    buf[:h, :w] = img
    F = np.fft.fft2(buf)
    ac = np.fft.ifft2(np.abs(F) ** 2).real / (h * w)
    return ac


def crosscorrelation2d(
    image_a: np.ndarray | list,
    image_b: np.ndarray | list,
    pad_double: bool = True,
) -> np.ndarray:
    """2D FFT cross-correlation (`CrossCorrelation` in `convo.cpp`)."""
    a = _as_float2d(image_a)
    b = _as_float2d(image_b)
    if a.shape != b.shape:
        raise ValueError(f"Cross-correlation requires equal shapes, got {a.shape} and {b.shape}")
    h, w = a.shape
    ph = _next_pow2(2 * h) if pad_double else _next_pow2(h)
    pw = _next_pow2(2 * w) if pad_double else _next_pow2(w)

    pa = np.zeros((ph, pw), dtype=np.complex128)
    pb = np.zeros((ph, pw), dtype=np.complex128)
    pa[:h, :w] = a
    pb[:h, :w] = b
    cc = np.fft.ifft2(np.fft.fft2(pa) * np.conj(np.fft.fft2(pb))).real / (h * w)
    return cc


def edge_detect(
    image: np.ndarray | list,
    operator: str = "sobel",
    threshold: Optional[float] = None,
    same_size: bool = False,
) -> np.ndarray:
    """3x3 Sobel (kV=2) or Prewitt (kV=1) edge detector (`EdgeDetect` in `edgedet.cpp`).

    Matches OMDI's exact L1 gradient magnitude |d1| + |d2|.
    When `threshold` is in [0, 1], returns a boolean edge mask normalized by min/max range.
    """
    arr = _as_float2d(image)
    op = operator.lower().strip()
    if op == "sobel":
        kv = 2.0
    elif op == "prewitt":
        kv = 1.0
    else:
        raise ValueError(f"Unknown edge operator: {operator!r}; expected 'sobel' or 'prewitt'")

    if same_size:
        src = np.pad(arr, 1, mode="edge")
    else:
        if arr.shape[0] < 3 or arr.shape[1] < 3:
            raise ValueError("Image must be at least 3x3 for valid edge detection")
        src = arr

    d1 = (
        -src[:-2, :-2] - kv * src[:-2, 1:-1] - src[:-2, 2:]
        + src[2:, :-2] + kv * src[2:, 1:-1] + src[2:, 2:]
    )
    d2 = (
        -src[:-2, :-2] - kv * src[1:-1, :-2] - src[2:, :-2]
        + src[:-2, 2:] + kv * src[1:-1, 2:] + src[2:, 2:]
    )
    mag = np.abs(d1) + np.abs(d2)

    if threshold is not None:
        mn = float(np.min(mag))
        rng = float(np.max(mag)) - mn
        if rng <= 0.0:
            return np.zeros_like(mag, dtype=bool)
        norm = (mag - mn) / rng
        return norm >= float(threshold)
    return mag


def global_threshold(image: np.ndarray | list, k_t: float = 0.5) -> np.ndarray:
    """Global normalized intensity threshold (`GlobalThreshold` in `other.cpp`)."""
    arr = _as_float2d(image)
    mn = float(np.min(arr))
    rng = float(np.max(arr)) - mn
    if rng <= 0.0:
        return np.zeros_like(arr, dtype=bool)
    return ((arr - mn) / rng) >= float(k_t)


def local_adaptive_threshold(
    image: np.ndarray | list,
    k_p: float = 0.0,
    radius: int = 3,
) -> np.ndarray:
    """Local window adaptive threshold (`LocalThreshold` in `other.cpp`).

    Pixel (r, c) is True when `img[r, c] >= local_mean(r, c, radius) * (1 + k_p)`.
    Uses a summed-area table (integral image) for O(H*W) exact window means.
    """
    if radius < 1 or radius > 64:
        raise ValueError("radius must be in [1, 64]")
    arr = _as_float2d(image)
    h, w = arr.shape

    # Integral image with 1-cell zero border
    integ = np.zeros((h + 1, w + 1), dtype=np.float64)
    integ[1:, 1:] = np.cumsum(np.cumsum(arr, axis=0), axis=1)

    r_idx = np.arange(h)
    c_idx = np.arange(w)
    r0 = np.maximum(0, r_idx - radius)
    r1 = np.minimum(h, r_idx + radius + 1)
    c0 = np.maximum(0, c_idx - radius)
    c1 = np.minimum(w, c_idx + radius + 1)

    win_sum = (
        integ[r1[:, None], c1[None, :]]
        - integ[r0[:, None], c1[None, :]]
        - integ[r1[:, None], c0[None, :]]
        + integ[r0[:, None], c0[None, :]]
    )
    win_area = (r1 - r0)[:, None] * (c1 - c0)[None, :]
    local_mean = win_sum / win_area
    return arr >= local_mean * (1.0 + float(k_p))


def invert_image(image: np.ndarray | list) -> np.ndarray:
    """Invert intensity range (`Invert` in `other.cpp`: max - pixel + min)."""
    arr = _as_float2d(image)
    return (float(np.max(arr)) - arr) + float(np.min(arr))


def scale_image(
    image: np.ndarray | list,
    omin: float = 0.0,
    omax: float = 255.0,
    imin: Optional[float] = None,
    imax: Optional[float] = None,
) -> np.ndarray:
    """Linearly rescale and clip intensities (`Scale` in `other.cpp`)."""
    arr = _as_float2d(image)
    lo_in = float(np.min(arr)) if imin is None else float(imin)
    hi_in = float(np.max(arr)) if imax is None else float(imax)
    lo_out, hi_out = float(omin), float(omax)
    if lo_in > hi_in:
        lo_in, hi_in = hi_in, lo_in
    if lo_out > hi_out:
        lo_out, hi_out = hi_out, lo_out
    if hi_in == lo_in:
        return np.full_like(arr, lo_out)
    clipped = np.clip(arr, lo_in, hi_in)
    return ((clipped - lo_in) / (hi_in - lo_in)) * (hi_out - lo_out) + lo_out


def make_test_pattern(kind: str = "rings", size: int = 64) -> np.ndarray:
    """Generate built-in synthetic 2D grayscale test patterns in [0, 255]."""
    n = int(size)
    yy, xx = np.mgrid[0:n, 0:n]
    cx, cy = (n - 1) / 2.0, (n - 1) / 2.0
    k = kind.lower().strip()

    if k == "checkerboard":
        cell = max(4, n // 8)
        return ((((xx // cell) + (yy // cell)) % 2) * 220 + 20).astype(np.float64)
    if k == "rings":
        r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
        return (127.5 + 127.5 * np.cos(2.0 * math.pi * r / max(n / 6.0, 1.0))).astype(np.float64)
    if k == "shapes":
        img = np.full((n, n), 30.0, dtype=np.float64)
        img[int(0.15 * n) : int(0.45 * n), int(0.15 * n) : int(0.45 * n)] = 210.0
        dist = np.sqrt((xx - 0.68 * n) ** 2 + (yy - 0.65 * n) ** 2)
        img[dist <= 0.2 * n] = 240.0
        # Deterministic pseudo-noise via trig hash
        noise = 18.0 * np.sin(xx * 12.9898 + yy * 78.233)
        return np.clip(img + noise, 0.0, 255.0)
    if k == "testcard":
        img = np.zeros((n, n), dtype=np.float64)
        # Gradient background + central portrait-like oval + bars
        img += 40.0 + 80.0 * (xx / max(n - 1, 1))
        oval = ((xx - cx) / (0.28 * n)) ** 2 + ((yy - cy) / (0.36 * n)) ** 2
        img[oval <= 1.0] = 215.0
        inner = ((xx - cx) / (0.14 * n)) ** 2 + ((yy - (cy - 0.05 * n)) / (0.14 * n)) ** 2
        img[inner <= 1.0] = 95.0
        # Resolution bars at bottom
        bar_mask = (yy >= int(0.82 * n)) & (yy < int(0.94 * n))
        bars = ((xx // max(2, n // 32)) % 2) * 235.0
        img[bar_mask] = bars[bar_mask]
        return np.clip(img, 0.0, 255.0)
    raise ValueError(f"Unknown test pattern: {kind!r}")
