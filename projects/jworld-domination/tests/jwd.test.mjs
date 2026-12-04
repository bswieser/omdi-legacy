import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  JWorldEngine,
  MAP_PRESETS,
  UNIT_TYPES,
  UNIT_TYPE_LIST,
  hexDistance,
  hexKey,
  hexNeighbors,
} from '../web/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPRITES_DIR = path.resolve(__dirname, '../web/assets/sprites');

describe('JWorld Domination Assets & Hex Geometry', () => {
  it('has all 15 original JWD GIF sprites copied into web/assets/sprites', () => {
    const expected = [
      'jworld.gif',
      'grass.gif',
      'water.gif',
      'trees.gif',
      'mountains.gif',
      'city.gif',
      'infantry.gif',
      'artillery.gif',
      'missile.gif',
      'plane.gif',
      'destroyer.gif',
      'transport.gif',
      'sub.gif',
      'carrier.gif',
      'warship.gif',
    ];
    for (const file of expected) {
      assert.equal(fs.existsSync(path.join(SPRITES_DIR, file)), true, `Missing sprite: ${file}`);
    }
    assert.equal(UNIT_TYPE_LIST.length, 9);
  });

  it('computes 6 flat-topped hex neighbors and horizontal world-wrap distance accurately', () => {
    const interior = hexNeighbors(4, 4, 20, 14, true);
    assert.equal(interior.length, 6);
    for (const nb of interior) {
      assert.equal(hexDistance({ col: 4, row: 4 }, nb, 20, true), 1);
    }

    // Wraparound across col 0 <-> col 19 on a 20-column map
    const edgeNbs = hexNeighbors(0, 5, 20, 14, true);
    assert.ok(edgeNbs.some((nb) => nb.col === 19), 'Expected west neighbors of col 0 to wrap to col 19');
    assert.equal(hexDistance({ col: 0, row: 5 }, { col: 19, row: 5 }, 20, true), 1);

    // Top pole clamps vertically
    const topNbs = hexNeighbors(4, 0, 20, 14, true);
    assert.ok(topNbs.every((nb) => nb.row >= 0));
    assert.equal(topNbs.length, 3);
  });
});

describe('JWorld Domination Terrain & Domain Movement Rules', () => {
  it('enforces land, naval, air terrain constraints and trees penalty for armoured', () => {
    const eng = new JWorldEngine({ cols: 10, rows: 8, emptyMap: true, wrapX: false, seed: 10 });
    eng.setTerrain(4, 4, 'grass');
    eng.setTerrain(4, 3, 'trees');
    eng.setTerrain(5, 4, 'mountains');
    eng.setTerrain(3, 4, 'water');

    const inf = eng.spawnUnit('infantry', 1, 4, 4);
    assert.equal(eng.getMoveCost(inf, 4, 3), 1, 'Infantry moves through trees at cost 1');
    assert.equal(eng.getMoveCost(inf, 5, 4), Infinity, 'Infantry cannot enter mountains');
    assert.equal(eng.getMoveCost(inf, 3, 4), Infinity, 'Infantry cannot enter open water');

    const tank = eng.spawnUnit('artillery', 1, 4, 4);
    assert.equal(eng.getMoveCost(tank, 4, 3), 2, 'Armoured/Artillery is slowed in trees (cost 2)');
    assert.equal(eng.getMoveCost(tank, 5, 4), Infinity, 'Armoured cannot enter mountains');

    const plane = eng.spawnUnit('plane', 1, 4, 4);
    assert.equal(eng.getMoveCost(plane, 5, 4), 1, 'Aircraft flies over mountains');
    assert.equal(eng.getMoveCost(plane, 3, 4), 1, 'Aircraft flies over water');

    const ship = eng.spawnUnit('destroyer', 1, 3, 4);
    assert.equal(eng.getMoveCost(ship, 4, 4), Infinity, 'Naval units cannot move onto grass');
    eng.setTerrain(2, 4, 'water');
    assert.equal(eng.getMoveCost(ship, 2, 4), 1, 'Naval units traverse water at cost 1');
  });

  it('supports transport embarkation & coastal unloading and carrier air refueling', () => {
    const eng = new JWorldEngine({ cols: 10, rows: 8, emptyMap: true, wrapX: false, seed: 11 });
    eng.setTerrain(2, 3, 'grass');
    eng.setTerrain(3, 3, 'water');
    eng.setTerrain(4, 3, 'water');
    eng.setTerrain(5, 3, 'grass');

    const inf = eng.spawnUnit('infantry', 1, 2, 3);
    const tr = eng.spawnUnit('transport', 1, 3, 3);

    // Embark infantry from grass (2,3) onto transport at water (3,3)
    const emb = eng.moveUnit(inf.id, 3, 3);
    assert.equal(emb.ok, true);
    assert.equal(emb.embarked, true);
    assert.equal(inf.loadedOn, tr.id);
    assert.deepEqual(tr.cargo, [inf.id]);

    // Sail transport to (4,3) and unload onto distant shore (5,3)
    assert.equal(eng.moveUnit(tr.id, 4, 3).ok, true);
    const unl = eng.unloadTransport(tr.id, 5, 3);
    assert.equal(unl.ok, true);
    assert.equal(inf.loadedOn, null);
    assert.equal(inf.col, 5);
    assert.equal(inf.row, 3);

    // Carrier refuels adjacent plane
    const carrier = eng.spawnUnit('carrier', 1, 3, 3);
    const plane = eng.spawnUnit('plane', 1, 4, 3);
    plane.fuel = 2;
    assert.equal(eng._tryRefuelUnit(plane), true);
    assert.equal(plane.fuel, UNIT_TYPES.plane.maxFuel);
    assert.ok(carrier.id > 0);
  });
});

describe('JWorld Domination Combat, Stealth, Cities & Production', () => {
  it('resolves stealth submarine detection, destroyer ASW, missile one-shot, and warship range-2 bombardment', () => {
    const eng = new JWorldEngine({ cols: 10, rows: 8, emptyMap: true, wrapX: false, seed: 22 });
    for (let c = 1; c <= 6; c++) eng.setTerrain(c, 4, 'water');
    eng.setTerrain(7, 4, 'grass');

    const enemySub = eng.spawnUnit('sub', 2, 4, 4);
    const enemyTank = eng.spawnUnit('artillery', 2, 7, 4);
    const coastalInf = eng.spawnUnit('infantry', 2, 7, 5);
    eng.setTerrain(7, 5, 'grass');

    const distantShip = eng.spawnUnit('warship', 1, 1, 4);
    assert.equal(eng.isUnitVisibleTo(enemySub, 1), false, 'Stealth sub should be hidden from distant warship');

    // Friendly destroyer within vision spots the submarine
    const dd = eng.spawnUnit('destroyer', 1, 3, 4);
    assert.equal(eng.isUnitVisibleTo(enemySub, 1), true, 'Destroyer spots hidden submarine');
    const asw = eng.attackUnit(dd.id, enemySub.id);
    assert.equal(asw.ok, true);
    assert.ok(asw.dmgToDef >= 6, `Destroyer should deal heavy ASW damage, dealt ${asw.dmgToDef}`);

    // Cruise missile destroys or heavily damages target and is expended on impact
    const missile = eng.spawnUnit('missile', 1, 6, 4);
    const strike = eng.attackUnit(missile.id, enemyTank.id);
    assert.equal(strike.ok, true);
    assert.equal(strike.attackerDestroyed, true, 'Cruise missile is single-use');
    assert.equal(eng.units.has(missile.id), false);

    // Warship bombards coastal land unit from range 2 without taking land counterfire
    const bb = eng.spawnUnit('warship', 1, 5, 4);
    assert.equal(hexDistance(bb, coastalInf, 10, false), 2);
    const bomb = eng.attackUnit(bb.id, coastalInf.id);
    assert.equal(bomb.ok, true);
    assert.equal(bomb.dmgToAtk, 0, 'Land infantry cannot counterattack warship at range 2');
    assert.ok(distantShip.id > 0);
  });

  it('captures neutral city with infantry, respects coastal naval build rule, and produces units', () => {
    const eng = new JWorldEngine({ cols: 10, rows: 8, emptyMap: true, wrapX: false, seed: 33 });
    eng.setTerrain(2, 2, 'grass');
    const inlandCity = eng.addCity(3, 2, 0, 'Inland Hold');
    assert.equal(inlandCity.coastal, false);

    eng.setTerrain(6, 5, 'water');
    const coastalCity = eng.addCity(5, 5, 1, 'Seaside Port');
    assert.equal(coastalCity.coastal, true);

    // Infantry captures neutral inland city
    const inf = eng.spawnUnit('infantry', 1, 2, 2);
    const moveRes = eng.moveUnit(inf.id, 3, 2);
    assert.equal(moveRes.ok, true);
    assert.equal(inlandCity.owner, 1);

    // Inland city cannot build naval vessels; seaside city can
    assert.equal(eng.setCityProduction(3, 2, 'destroyer', 1), false);
    assert.equal(eng.setCityProduction(3, 2, 'infantry', 1), true);
    assert.equal(eng.setCityProduction(5, 5, 'destroyer', 1), true);

    // Advance 2 turns -> inland city spawns a new infantry (cost 2)
    const beforeUnits = eng.units.size;
    eng._beginFactionTurn(1);
    eng._beginFactionTurn(1);
    assert.ok(eng.units.size > beforeUnits, 'Inland city should spawn completed Infantry after 2 turns');
  });
});

describe('JWorld Domination Map Presets & AI Turn Execution', () => {
  it('generates all 3 map presets and runs multi-turn AI execution cleanly', () => {
    for (const preset of MAP_PRESETS) {
      const eng = new JWorldEngine({ preset: preset.id, factionCount: 2, seed: 1999 });
      assert.ok(eng.cities.size >= 6, `${preset.id} should have >=6 cities`);
      const stats0 = eng.getFactionStats();
      assert.ok(stats0[0].cities >= 1 && stats0[0].units >= 2);
      assert.ok(stats0[1].cities >= 1 && stats0[1].units >= 2);

      // Snapshot AI unit positions before turn
      const aiBefore = [...eng.units.values()]
        .filter((u) => u.owner === 2)
        .map((u) => `${u.id}:${u.col},${u.row}`);

      eng.endTurn();
      assert.equal(eng.turn, 2);

      const aiAfter = [...eng.units.values()]
        .filter((u) => u.owner === 2)
        .map((u) => `${u.id}:${u.col},${u.row}`);

      assert.notDeepEqual(aiAfter, aiBefore, `${preset.id}: AI should move its forces on endTurn()`);
    }
  });
});
