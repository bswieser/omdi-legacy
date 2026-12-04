#!/usr/bin/env python3
"""Master test runner for all modernized Python and Node.js suites in D:\\legacy."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run_suite(label: str, cmd: list[str], env: dict[str, str] | None = None) -> tuple[bool, float, str]:
    t0 = time.perf_counter()
    proc = subprocess.run(
        cmd,
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    dt = time.perf_counter() - t0
    ok = proc.returncode == 0
    out = (proc.stdout + "\n" + proc.stderr).strip()
    return ok, dt, out


def main() -> int:
    catalog = json.loads((ROOT / "projects.json").read_text(encoding="utf-8"))
    results: list[tuple[str, str, bool, float, str]] = []

    for proj in catalog["projects"]:
        pid = proj["id"]
        tests = proj.get("tests", {})

        if tests.get("python"):
            env = os.environ.copy()
            py_path = str(ROOT / proj["pythonPath"])
            env["PYTHONPATH"] = py_path + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
            test_dir = str(ROOT / "projects" / pid / "python" / "tests")
            ok, dt, out = run_suite(
                f"{pid} [python]",
                [sys.executable, "-m", "unittest", "discover", "-s", test_dir, "-v"],
                env=env,
            )
            results.append((pid, "python", ok, dt, out))

        if tests.get("node"):
            parts = tests["node"].split()
            ok, dt, out = run_suite(f"{pid} [node]", parts)
            results.append((pid, "node", ok, dt, out))

    # Dual-mode MCP Server suite (stdio + Streamable HTTP)
    mcp_test = ROOT / "mcp" / "test_mcp_server.py"
    if mcp_test.is_file():
        ok, dt, out = run_suite("mcp-server [python]", [sys.executable, "-m", "unittest", str(mcp_test), "-v"])
        results.append(("mcp-server", "python", ok, dt, out))

    print("\n=== Legacy Modernization Master Test Summary ===")
    print(f"{'Project':<22} {'Runtime':<8} {'Status':<8} {'Time':>7}")
    print("-" * 50)
    all_ok = True
    for pid, runtime, ok, dt, out in results:
        status = "PASS" if ok else "FAIL"
        if not ok:
            all_ok = False
        print(f"{pid:<22} {runtime:<8} {status:<8} {dt:6.2f}s")
        if not ok:
            print(f"\n--- Failure output for {pid} ({runtime}) ---")
            print(out)
            print("--- End failure output ---\n")

    passed = sum(1 for r in results if r[2])
    print("-" * 50)
    print(f"Total suites passed: {passed}/{len(results)}")
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
