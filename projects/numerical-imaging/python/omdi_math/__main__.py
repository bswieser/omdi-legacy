"""Command-line JSON interface for the OMDI Numerical & Imaging package.

Usage:
    py -m omdi_math spline ...
    py -m omdi_math integrate ...
    py -m omdi_math rk4 ...
    py -m omdi_math root ...
    py -m omdi_math simplex ...
    py -m omdi_math matrix ...
    py -m omdi_math image ...
    py -m omdi_math gif ...
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
from typing import Any, List
import numpy as np

from . import calculus, gif89a, imaging, interpolation, matrix, simplex


def _parse_json_arg(val: str) -> Any:
    return json.loads(val)


def _parse_complex_matrix(raw: Any) -> List[List[Any]]:
    """Convert JSON matrix where complex entries may be [re, im] or {'re':..,'im':..} or strings."""
    out = []
    for row in raw:
        r_out = []
        for cell in row:
            if isinstance(cell, dict) and ("re" in cell or "im" in cell):
                r_out.append(complex(float(cell.get("re", 0.0)), float(cell.get("im", 0.0))))
            elif isinstance(cell, list) and len(cell) == 2:
                r_out.append(complex(float(cell[0]), float(cell[1])))
            elif isinstance(cell, str):
                r_out.append(complex(cell.replace("i", "j").replace(" ", "")))
            else:
                r_out.append(float(cell))
        out.append(r_out)
    return out


def _serialize_scalar(v: Any) -> Any:
    if isinstance(v, complex):
        return {"re": round(v.real, 12), "im": round(v.imag, 12)}
    return float(v)


def _serialize_matrix(mat: List[List[Any]]) -> List[List[Any]]:
    return [[_serialize_scalar(v) for v in row] for row in mat]


def cmd_spline(args: argparse.Namespace) -> dict:
    xs = _parse_json_arg(args.x)
    ys = _parse_json_arg(args.y)
    method = args.method
    if args.resample:
        xr, yr = interpolation.resample(xs, ys, args.resample, method=method)
        return {"method": method, "x": xr, "y": yr}
    xps = _parse_json_arg(args.at)
    if isinstance(xps, (int, float)):
        xps = [float(xps)]
    if method == "linear":
        vals = [interpolation.linear_interpolate(xp, xs, ys) for xp in xps]
    elif method == "cubic_lagrange":
        vals = [interpolation.cubic_lagrange_interpolate(xp, xs, ys) for xp in xps]
    elif method == "polynomial":
        vals = [interpolation.polynomial_interpolate(xp, xs, ys) for xp in xps]
    else:
        vals = interpolation.cubic_spline_interpolate(xps, xs, ys)
    return {"method": method, "at": xps, "values": vals}


def cmd_integrate(args: argparse.Namespace) -> dict:
    method = args.method
    if args.expr:
        if method == "gauss_laguerre":
            val = calculus.gauss_laguerre_6(args.expr)
            return {"method": method, "expr": args.expr, "value": val}
        val, table = calculus.integrate_romberg(args.expr, args.a, args.b, max_order=args.order, tol=args.tol)
        return {"method": "romberg", "expr": args.expr, "a": args.a, "b": args.b, "value": val, "orders": len(table)}

    xs = _parse_json_arg(args.x)
    ys = _parse_json_arg(args.y)
    if method == "rectangle":
        val = calculus.integrate_rectangle(xs, ys)
    elif method == "trapezoid":
        val = calculus.integrate_trapezoid(xs, ys)
    elif method == "simpson13":
        val = calculus.integrate_simpson13(xs, ys)
    elif method == "romberg":
        val = calculus.integrate_romberg_tabular(xs, ys)
    else:
        raise ValueError(f"Unsupported tabular integration method: {method}")
    return {"method": method, "value": val}


def cmd_rk4(args: argparse.Namespace) -> dict:
    xs, ys = calculus.rk4_solve(args.expr, args.x0, args.y0, args.dx, args.steps)
    return {"expr": args.expr, "x0": args.x0, "y0": args.y0, "dx": args.dx, "steps": args.steps, "x": xs, "y": ys}


def cmd_root(args: argparse.Namespace) -> dict:
    root = calculus.zbrent(args.expr, args.x1, args.x2, tol=args.tol, auto_bracket=args.auto_bracket)
    fn = calculus.compile_expr(args.expr, ("x",))
    return {"expr": args.expr, "root": root, "residual": fn(root)}


def cmd_simplex(args: argparse.Namespace) -> dict:
    c = _parse_json_arg(args.c)
    le = _parse_json_arg(args.le) if args.le else []
    ge = _parse_json_arg(args.ge) if args.ge else []
    eq = _parse_json_arg(args.eq) if args.eq else []
    res = simplex.solve_simplex(
        c,
        le_constraints=[(row[:-1], row[-1]) for row in le],
        ge_constraints=[(row[:-1], row[-1]) for row in ge],
        eq_constraints=[(row[:-1], row[-1]) for row in eq],
        maximize=not args.minimize,
        c0=args.c0,
    )
    return res


def cmd_matrix(args: argparse.Namespace) -> dict:
    A = _parse_complex_matrix(_parse_json_arg(args.a))
    op = args.op
    if op == "multiply":
        B = _parse_complex_matrix(_parse_json_arg(args.b))
        return {"op": op, "result": _serialize_matrix(matrix.mat_multiply(A, B))}
    if op == "power":
        return {"op": op, "power": args.power, "result": _serialize_matrix(matrix.mat_power(A, args.power))}
    if op == "rref":
        return {"op": op, "result": _serialize_matrix(matrix.mat_rref(A))}
    if op == "inverse":
        return {"op": op, "result": _serialize_matrix(matrix.mat_inverse(A))}
    if op == "transpose":
        return {"op": op, "result": _serialize_matrix(matrix.mat_transpose(A, conjugate=args.conjugate))}
    if op == "det":
        return {"op": op, "determinant": _serialize_scalar(matrix.mat_determinant(A))}
    if op == "upper_triangle":
        u, det = matrix.mat_upper_triangle(A)
        return {"op": op, "upper": _serialize_matrix(u), "determinant": _serialize_scalar(det)}
    raise ValueError(f"Unknown matrix op: {op}")


def cmd_image(args: argparse.Namespace) -> dict:
    img = imaging.make_test_pattern(args.pattern, args.size) if not args.matrix else np.asarray(_parse_json_arg(args.matrix), dtype=np.float64)
    op = args.op
    if op == "fft_spectrum":
        out = imaging.log_spectrum(img)
    elif op == "lowpass":
        out = imaging.fft_filter(img, mode="lowpass", cutoff=args.cutoff)
    elif op == "highpass":
        out = imaging.fft_filter(img, mode="highpass", cutoff=args.cutoff)
    elif op == "sobel":
        out = imaging.edge_detect(img, operator="sobel", same_size=True)
    elif op == "prewitt":
        out = imaging.edge_detect(img, operator="prewitt", same_size=True)
    elif op == "adaptive_threshold":
        out = imaging.local_adaptive_threshold(img, k_p=args.kp, radius=args.radius).astype(np.float64) * 255.0
    elif op == "global_threshold":
        out = imaging.global_threshold(img, k_t=args.kt).astype(np.float64) * 255.0
    elif op == "invert":
        out = imaging.invert_image(img)
    else:
        raise ValueError(f"Unknown image op: {op}")

    res: dict = {
        "op": op,
        "shape": list(out.shape),
        "min": float(np.min(out)),
        "max": float(np.max(out)),
        "mean": float(np.mean(out)),
    }
    if args.output_gif:
        scaled = np.clip(imaging.scale_image(out, 0, 255), 0, 255).astype(np.uint8)
        gif_bytes = gif89a.encode_gif89a(scaled.tobytes(), scaled.shape[1], scaled.shape[0], palette=gif89a.GRAYSCALE_256_PALETTE)
        with open(args.output_gif, "wb") as fh:
            fh.write(gif_bytes)
        res["gif_path"] = args.output_gif
        res["gif_bytes"] = len(gif_bytes)
    return res


def cmd_gif(args: argparse.Namespace) -> dict:
    if args.decode:
        with open(args.decode, "rb") as fh:
            decoded = gif89a.decode_gif89a(fh.read())
        return {
            "action": "decode",
            "version": decoded.version,
            "width": decoded.width,
            "height": decoded.height,
            "palette_size": len(decoded.palette),
            "pixel_count": len(decoded.pixels),
            "comments": decoded.comments,
        }

    fb = gif89a.IndexedFramebuffer(args.width, args.height, fill_index=0)
    fb.draw_rect(0, 0, args.width - 1, args.height - 1, color=7)
    fb.draw_line(2, 2, args.width - 3, args.height - 3, color=1)
    fb.draw_line(args.width - 3, 2, 2, args.height - 3, color=2)
    fb.fill_rect(args.width // 3, args.height // 3, (2 * args.width) // 3, (2 * args.height) // 3, color=4)
    gif_bytes = gif89a.encode_gif89a(fb, palette=gif89a.PRIMARY_8_PALETTE, comment="OMDI GIF89a CLI")

    if args.output:
        with open(args.output, "wb") as fh:
            fh.write(gif_bytes)
        return {"action": "encode", "width": args.width, "height": args.height, "bytes": len(gif_bytes), "output": args.output}
    return {
        "action": "encode",
        "width": args.width,
        "height": args.height,
        "bytes": len(gif_bytes),
        "base64": base64.b64encode(gif_bytes).decode("ascii"),
    }


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="omdi_math", description="OMDI Numerical Analysis & 2D Imaging CLI")
    sub = p.add_subparsers(dest="command", required=True)

    sp = sub.add_parser("spline", help="1D interpolation & resampling")
    sp.add_argument("--x", required=True, help="JSON array of x coordinates")
    sp.add_argument("--y", required=True, help="JSON array of y values")
    sp.add_argument("--at", default="[0.5]", help="JSON scalar or array of query x points")
    sp.add_argument("--method", default="cubic_spline", choices=["linear", "cubic_lagrange", "cubic_spline", "polynomial"])
    sp.add_argument("--resample", type=int, default=0, help="If >0, uniformly resample into N points")
    sp.set_defaults(func=cmd_spline)

    ip = sub.add_parser("integrate", help="Numerical integration (tabular, Romberg, Gauss-Laguerre)")
    ip.add_argument("--method", default="romberg", choices=["rectangle", "trapezoid", "simpson13", "romberg", "gauss_laguerre"])
    ip.add_argument("--expr", help="Math expression in x (for romberg / gauss_laguerre)")
    ip.add_argument("--a", type=float, default=0.0)
    ip.add_argument("--b", type=float, default=1.0)
    ip.add_argument("--order", type=int, default=10)
    ip.add_argument("--tol", type=float, default=1e-10)
    ip.add_argument("--x", help="JSON array of x values (tabular)")
    ip.add_argument("--y", help="JSON array of y values (tabular)")
    ip.set_defaults(func=cmd_integrate)

    rp = sub.add_parser("rk4", help="4th-order Runge-Kutta ODE solver for dy/dx = f(x, y)")
    rp.add_argument("--expr", required=True, help="Expression in x and y, e.g. 'y - x^2 + 1'")
    rp.add_argument("--x0", type=float, default=0.0)
    rp.add_argument("--y0", type=float, default=1.0)
    rp.add_argument("--dx", type=float, default=0.1)
    rp.add_argument("--steps", type=int, default=10)
    rp.set_defaults(func=cmd_rk4)

    rtp = sub.add_parser("root", help="Brent root finder (zbrent)")
    rtp.add_argument("--expr", required=True, help="Expression in x, e.g. 'x^3 - 2*x - 5'")
    rtp.add_argument("--x1", type=float, required=True)
    rtp.add_argument("--x2", type=float, required=True)
    rtp.add_argument("--tol", type=float, default=1e-10)
    rtp.add_argument("--auto-bracket", action="store_true")
    rtp.set_defaults(func=cmd_root)

    sxp = sub.add_parser("simplex", help="Two-phase Simplex Linear Programming solver")
    sxp.add_argument("--c", required=True, help="JSON objective vector [c1, c2, ...]")
    sxp.add_argument("--le", help="JSON list of <= rows [[a1, a2, ..., rhs], ...]")
    sxp.add_argument("--ge", help="JSON list of >= rows [[a1, a2, ..., rhs], ...]")
    sxp.add_argument("--eq", help="JSON list of == rows [[a1, a2, ..., rhs], ...]")
    sxp.add_argument("--minimize", action="store_true")
    sxp.add_argument("--c0", type=float, default=0.0)
    sxp.set_defaults(func=cmd_simplex)

    mp = sub.add_parser("matrix", help="Real & complex matrix operations")
    mp.add_argument("--op", required=True, choices=["multiply", "power", "rref", "inverse", "transpose", "det", "upper_triangle"])
    mp.add_argument("--a", required=True, help="JSON matrix A (complex entries as [re, im] or '1+2i')")
    mp.add_argument("--b", help="JSON matrix B (for multiply)")
    mp.add_argument("--power", type=int, default=2)
    mp.add_argument("--conjugate", action="store_true")
    mp.set_defaults(func=cmd_matrix)

    imp = sub.add_parser("image", help="2D image processing pipeline")
    imp.add_argument("--op", required=True, choices=["fft_spectrum", "lowpass", "highpass", "sobel", "prewitt", "adaptive_threshold", "global_threshold", "invert"])
    imp.add_argument("--pattern", default="rings", choices=["checkerboard", "rings", "shapes", "testcard"])
    imp.add_argument("--size", type=int, default=64)
    imp.add_argument("--matrix", help="Optional JSON 2D grayscale array")
    imp.add_argument("--cutoff", type=float, default=0.25)
    imp.add_argument("--kp", type=float, default=0.0)
    imp.add_argument("--kt", type=float, default=0.5)
    imp.add_argument("--radius", type=int, default=3)
    imp.add_argument("--output-gif", help="Optional path to export processed result as GIF89a")
    imp.set_defaults(func=cmd_image)

    gp = sub.add_parser("gif", help="Pure-Python GIF89a 12-bit LZW encoder/decoder")
    gp.add_argument("--width", type=int, default=64)
    gp.add_argument("--height", type=int, default=64)
    gp.add_argument("--output", help="Output .gif path for encode")
    gp.add_argument("--decode", help="Input .gif path to decode & inspect")
    gp.set_defaults(func=cmd_gif)

    return p


def main(argv: List[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    result = args.func(args)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
