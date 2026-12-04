import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../web/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');

const engine = createEngine({
  elementsData: JSON.parse(fs.readFileSync(path.join(dataDir, 'elements.json'), 'utf8')),
  pureData: JSON.parse(fs.readFileSync(path.join(dataDir, 'pure_components.json'), 'utf8')),
  unitsData: JSON.parse(fs.readFileSync(path.join(dataDir, 'units.json'), 'utf8')),
});

function approx(actual, expected, tol = 1e-4, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? msg + ': ' : ''}expected ${actual} to be within ${tol} of ${expected}`
  );
}

test('Dataset counts match extracted legacy tables', () => {
  assert.equal(engine.compounds.length, 618);
  assert.equal(engine.elements.length, 105);
  assert.ok(engine.units.length >= 150);
  assert.equal(engine.prefixes.length, 20);
});

test('Periodic table lookup, filtering, and isotopes', () => {
  const fe = engine.getElement('Fe');
  assert.equal(fe.z, 26);
  assert.equal(fe.name, 'iron');
  approx(fe.mass, 55.847, 1e-3);
  assert.equal(engine.getElement(26).symbol, 'Fe');
  assert.equal(engine.getElement('iron').z, 26);

  const nobles = engine.listElements({ family: 'noble_gas' });
  assert.deepEqual(nobles.map((e) => e.symbol), ['He', 'Ne', 'Ar', 'Kr', 'Xe', 'Rn']);

  const cIso = engine.getIsotopes('C');
  assert.equal(cIso.length, 2);
  assert.equal(cIso[0].mass_number, 12);
});

test('Chemical formula parser and molar mass (hydrates, nested groups, D2O)', () => {
  const cuso4 = engine.molarMass('CuSO4.5H2O');
  assert.deepEqual(cuso4.counts, { Cu: 1, S: 1, O: 9, H: 10 });
  approx(cuso4.molar_mass, 249.685, 0.02);

  const caPhos = engine.molarMass('Ca3(PO4)2');
  assert.deepEqual(caPhos.counts, { Ca: 3, P: 2, O: 8 });
  approx(caPhos.molar_mass, 310.177, 0.02);

  const ferri = engine.molarMass('K3[Fe(CN)6]');
  assert.deepEqual(ferri.counts, { K: 3, Fe: 1, C: 6, N: 6 });
  approx(ferri.molar_mass, 329.248, 0.02);

  const d2o = engine.molarMass('D2O');
  approx(d2o.molar_mass, 20.0276, 0.01);

  const mf = engine.massFraction('5H2O', 'CuSO4.5H2O');
  approx(mf.mass_pct, 36.076, 0.1);

  assert.throws(() => engine.molarMass('H2(O'));
  assert.throws(() => engine.molarMass('Zz2O'));
});

test('Vapor pressure correlations (Wagner, Antoine, Frost-Kalkwarf-Thodos)', () => {
  const vpWater = engine.vaporPressure('water', 373.15);
  assert.equal(vpWater.equation, 'wagner');
  approx(vpWater.P_atm, 1.0, 0.01);

  const br2 = engine.getCompound('bromine');
  const vpBr2 = engine.vaporPressure(br2, br2.Tb);
  assert.equal(vpBr2.equation, 'antoine');
  approx(vpBr2.P_atm, 1.0, 0.05);

  const bcl3 = engine.getCompound('boron trichloride');
  const vpBCl3 = engine.vaporPressure(bcl3, bcl3.Tb);
  assert.equal(vpBCl3.equation, 'fkt');
  approx(vpBCl3.P_atm, 1.0, 0.05);
});

test('Ideal-gas Cp, Pitzer deltaHv, and Lee-Kesler omega', () => {
  const cpAr = engine.heatCapacity('argon', 300);
  approx(cpAr.Cp_j_mol_k, 20.80, 0.01);

  const cpCH4 = engine.heatCapacity('methane', 298.15);
  approx(cpCH4.Cp_j_mol_k, 35.7, 0.5);

  const hv = engine.enthalpyVaporization('water', 373.2);
  approx(hv.deltaHv_kj_mol, 41.0, 2.0);

  const prop = engine.getCompound('propane');
  approx(engine.lkAcentricFactor(prop), prop.omega, 0.01);
});

test('TBS cubic EOS solver (subcritical 3 roots, supercritical 1 root, residual check)', () => {
  const sub = engine.tbsZFactors('propane', 300, 1.0e6);
  assert.equal(sub.real_roots.length, 3);
  assert.ok(sub.Z_vapor > sub.Z_spurious && sub.Z_spurious > sub.Z_liquid && sub.Z_liquid > 0);

  // Check exact cubic polynomial residual for all 3 roots
  const { beta, gamma, delta } = sub.eos_params;
  for (const r of sub.roots) {
    // z^3 + beta*z^2 + gamma*z + delta == 0
    const z2 = { re: r.re * r.re - r.im * r.im, im: 2 * r.re * r.im };
    const z3 = { re: z2.re * r.re - z2.im * r.im, im: z2.re * r.im + z2.im * r.re };
    const resRe = z3.re + beta * z2.re + gamma * r.re + delta;
    const resIm = z3.im + beta * z2.im + gamma * r.im;
    assert.ok(Math.hypot(resRe, resIm) < 1e-10);
  }

  const sup = engine.tbsZFactors('methane', 300, 5.0e6);
  assert.equal(sup.real_roots.length, 1);
  assert.equal(sup.phase, 'supercritical');
  assert.ok(sup.Z_vapor > 0.85 && sup.Z_vapor < 1.0);

  const ideal = engine.tbsZFactors('methane', 300, 10);
  approx(ideal.Z_vapor, 1.0, 1e-5);
});

test('Dimensional unit engine (compound units, affine temperatures, decomposition)', () => {
  approx(engine.convert(1, 'atm', 'Pa'), 101325, 1e-3);
  approx(engine.convert(1, 'atm', 'psi'), 14.69595, 1e-3);
  approx(engine.convert(4.184, 'kJ/(kg*K)', 'Btu\\th/(lbm*R)'), 1.0, 1e-3);
  approx(engine.convert(1, 'kWh', 'MJ'), 3.6, 1e-6);

  approx(engine.convert(0, 'C', 'K'), 273.15, 1e-6);
  approx(engine.convert(100, 'C', 'F'), 212.0, 1e-6);
  approx(engine.convert(-40, 'C', 'F'), -40.0, 1e-6);
  approx(engine.convert(273.15, 'K', 'R'), 491.67, 1e-4);

  // Electrical C and F still work cleanly
  approx(engine.convert(1, 'C', 'A*s'), 1.0, 1e-9);
  approx(engine.convert(1000, 'uF', 'mF'), 1.0, 1e-9);

  const dec = engine.decomposeToSI('kJ/(mol*K)');
  assert.equal(dec.si_unit, 'm^2*kg*s^-2*K^-1*mol^-1');
  assert.equal(dec.quantity, 'molar_heat_capacity');
  approx(dec.factor_to_si, 1000, 1e-6);

  assert.equal(engine.isCompatible('kJ/(mol*K)', 'cal/(mol*R)'), true);
  assert.equal(engine.isCompatible('Pa', 'J'), false);
  assert.throws(() => engine.convert(1, 'm', 's'));
});

test('[unit]-aware recursive-descent expression evaluator', () => {
  const n = engine.evaluate('100[kPa] * 25[L] / (8.31446[J/(mol*K)] * 298.15[K])');
  assert.equal(n.si_unit, 'mol');
  approx(n.si_value, 1.008489, 1e-4);

  const ke = engine.evaluate('0.5 * 10[kg] * (12[m/s])^2 -> kJ');
  assert.equal(ke.unit, 'kJ');
  approx(ke.value, 0.72, 1e-6);

  const dist = engine.evaluate('1[km] + 500[m]');
  approx(dist.si_value, 1500, 1e-6);

  const root = engine.evaluate('sqrt(100[m^2])');
  assert.equal(root.si_unit, 'm');
  approx(root.si_value, 10, 1e-6);

  approx(engine.evaluate('sin(90[deg])').si_value, 1.0, 1e-9);
  approx(engine.evaluate('-40[degC] in [degF]').value, -40.0, 1e-6);

  assert.throws(() => engine.evaluate('5[m] + 2[s]'));
});
