import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CompType,
  computeKineticEquilibriumOverlay,
  getPreset,
  listPresets,
  solveEquilibrium,
  solveKinetics,
  sweep1D,
  sweep2D,
} from "../web/solver.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PYTHON_ROOT = path.resolve(__dirname, "..", "python");

function runPythonCli(args) {
  const out = execFileSync("py", ["-m", "kinetql", ...args], {
    env: { ...process.env, PYTHONPATH: PYTHON_ROOT },
    encoding: "utf-8",
  });
  return JSON.parse(out);
}

function assertCloseRel(actual, expected, relTol = 1e-9, absTol = 1e-24, label = "") {
  const diff = Math.abs(actual - expected);
  const scale = Math.max(Math.abs(expected), Math.abs(actual), absTol);
  assert.ok(
    diff <= Math.max(relTol * scale, absTol),
    `${label}: actual=${actual}, expected=${expected}, relDiff=${diff / scale} > ${relTol}`
  );
}

test("JS equilibrium solver converges with residuals < 1e-10 on all presets", () => {
  for (const name of listPresets()) {
    const tab = getPreset(name);
    const res = solveEquilibrium(tab, { tol: 1e-12 });
    assert.equal(res.converged, true, `${name} did not converge`);
    assert.ok(res.mass_balance_residual < 1e-10, `${name} MB residual: ${res.mass_balance_residual}`);
    assert.ok(res.mass_action_residual < 1e-10, `${name} MA residual: ${res.mass_action_residual}`);
  }
});

test("JS vs Python exact parity on all 4 presets (equilibrium)", () => {
  for (const name of listPresets()) {
    const pyRes = runPythonCli(["equil", "--preset", name]);
    const jsRes = solveEquilibrium(getPreset(name), { tol: 1e-12 });

    assert.equal(jsRes.converged, true);
    assert.deepEqual(jsRes.species_names, pyRes.species_names);
    assert.deepEqual(jsRes.comp_types_final, pyRes.comp_types_final);

    for (let i = 0; i < pyRes.species_conc.length; i++) {
      assertCloseRel(
        jsRes.species_conc[i],
        pyRes.species_conc[i],
        1e-9,
        1e-28,
        `${name} species ${pyRes.species_names[i]}`
      );
    }
    for (let j = 0; j < pyRes.solid_precip.length; j++) {
      assertCloseRel(
        jsRes.solid_precip[j],
        pyRes.solid_precip[j],
        1e-9,
        1e-20,
        `${name} solid ${pyRes.comp_names[j]}`
      );
    }
  }
});

test("JS vs Python parity on Fe(OH)3(s) precipitation pH sweep (solid-phase switching)", () => {
  const pySw = runPythonCli([
    "sweep",
    "--preset",
    "fe_oh_precipitation",
    "--component",
    "H+",
    "--mode",
    "pX",
    "--start",
    "1.0",
    "--stop",
    "13.5",
    "--points",
    "26",
  ]);
  const jsSw = sweep1D(getPreset("fe_oh_precipitation"), {
    component: "H+",
    mode: "pX",
    start: 1.0,
    stop: 13.5,
    points: 26,
  });

  assert.equal(jsSw.all_converged, true);
  assert.ok(jsSw.max_mass_balance_residual < 1e-10);
  // Check phase transition envelope: undersaturated -> saturated -> undersaturated
  assert.equal(jsSw.comp_types_final[0][1], CompType.UNDERSATURATED);
  assert.equal(jsSw.comp_types_final[12][1], CompType.SATURATED);
  assert.equal(jsSw.comp_types_final[25][1], CompType.UNDERSATURATED);

  for (let p = 0; p < pySw.axis_values.length; p++) {
    assert.deepEqual(jsSw.comp_types_final[p], pySw.comp_types_final[p], `phase mismatch at pt ${p}`);
    for (let i = 0; i < pySw.species_names.length; i++) {
      assertCloseRel(
        jsSw.species_conc[p][i],
        pySw.species_conc[p][i],
        1e-8,
        1e-26,
        `Fe sweep pt=${p} sp=${pySw.species_names[i]}`
      );
    }
    assertCloseRel(jsSw.solid_precip[p][1], pySw.solid_precip[p][1], 1e-8, 1e-18, `Fe solid pt=${p}`);
  }
});

test("JS 2D sweep (PlotEquil) Hg speciation across pH and log[Cl-]", () => {
  const sw2 = sweep2D(getPreset("hg_cl_cysteine"), {
    component1: "H+",
    mode1: "pX",
    values1: [4.0, 7.0, 10.0],
    component2: "Cl-",
    mode2: "log_totC",
    values2: [-5.0, -2.0, -1.0],
  });
  assert.equal(sw2.all_converged, true);
  assert.ok(sw2.max_mass_balance_residual < 1e-10);
  const iCl2 = sw2.species_names.indexOf("HgCl2");
  const iCys2 = sw2.species_names.indexOf("Hg(cys)2");
  assert.ok(sw2.species_conc[0][2][iCl2] > sw2.species_conc[0][2][iCys2]);
  assert.ok(sw2.species_conc[2][0][iCys2] > sw2.species_conc[2][0][iCl2]);
});

test("JS vs Python parity on coupled kinetic-equilibrium trajectory and equilibrium overlay", () => {
  const pyKin = runPythonCli([
    "kinetics",
    "--preset",
    "metal_ligand_kinetics",
    "--t-end",
    "200",
    "--n-out",
    "21",
    "--eps",
    "1e-8",
  ]);
  const tab = getPreset("metal_ligand_kinetics");
  const jsKin = solveKinetics(tab, { tStart: 0, tEnd: 200, nOut: 21, eps: 1e-8, szck: 0.5 });

  assert.equal(jsKin.converged, true);
  assert.equal(jsKin.times.length, 21);

  for (let k = 0; k < pyKin.times.length; k++) {
    assertCloseRel(jsKin.times[k], pyKin.times[k], 1e-10, 1e-12, `time[${k}]`);
    for (let i = 0; i < pyKin.species_names.length; i++) {
      assertCloseRel(
        jsKin.species_conc[k][i],
        pyKin.species_conc[k][i],
        1e-6,
        1e-18,
        `kin t=${pyKin.times[k]} sp=${pyKin.species_names[i]}`
      );
    }
  }

  // Verify long-time kinetic trajectory converges to exact reduced equilibrium overlay
  const longKin = solveKinetics(tab, { tStart: 0, tEnd: 1000, nOut: 11, eps: 1e-9, szck: 0.5 });
  const eqTarget = computeKineticEquilibriumOverlay(tab, 1000);
  assert.equal(longKin.converged, true);
  assert.equal(eqTarget.converged, true);
  const lastRow = longKin.species_conc[longKin.species_conc.length - 1];
  for (let i = 0; i < eqTarget.species_names.length; i++) {
    assertCloseRel(
      lastRow[i],
      eqTarget.species_conc[i],
      1e-7,
      1e-18,
      `long-time eq match ${eqTarget.species_names[i]}`
    );
  }
});
