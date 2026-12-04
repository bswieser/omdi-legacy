import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  B_APPLE,
  B_DEAD,
  B_LIME,
  EAST,
  JSnakesEngine,
  NORTH,
  SNAKE_ROSTER,
  SOUTH,
  TURN_LEFT,
  TURN_RIGHT,
  WEST,
  computeBotDirection,
  parseMapText,
} from '../web/engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAPS_DIR = path.resolve(__dirname, '../web/assets/maps');

const MINI_MAP = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "TestBox"
"****1****"
"*       *"
"*       *"
"*       *"
"2       *"
"*       *"
"*       *"
"*       *"
"*********"
END
`;

describe('JSnakes Map Parser (All 11 Legacy Maps)', () => {
  it('parses all 11 original .map files cleanly with valid spawns and dimensions', () => {
    const files = fs.readdirSync(MAPS_DIR).filter((f) => f.endsWith('.map'));
    assert.equal(files.length, 11, 'Expected 11 legacy .map files');

    for (const file of files) {
      const raw = fs.readFileSync(path.join(MAPS_DIR, file), 'utf8');
      const parsed = parseMapText(raw);
      assert.ok(parsed.name.length > 0, `${file} should have a name`);
      assert.ok(parsed.rows === 25 || parsed.rows === 35, `${file} unexpected rows ${parsed.rows}`);
      assert.equal(parsed.rows, parsed.cols, `${file} should be square`);
      const expectedSpawns = file === '9-25x25.map' ? 7 : 8; // legacy 9-25x25.map omits spawn 5
      assert.equal(Object.keys(parsed.spawns).length, expectedSpawns, `${file} spawn count`);

      // Verify engine initializes deterministically on each map
      const eng = new JSnakesEngine(parsed, { seed: 42, activeSnakes: [1, 2, 3, 4], humanSnakes: [] });
      assert.equal(eng.rows, parsed.rows);
      assert.equal(eng.cols, parsed.cols);
      assert.ok(eng.heads[0] !== null, `${file}: snake 1 should spawn`);
      assert.ok(eng.heads[3] !== null, `${file}: snake 4 should spawn`);
      assert.equal(eng.heads[4], null, `${file}: inactive snake 5 should not spawn`);
    }
  });

  it('has 8 named snakes matching legacy SnakeNames[]', () => {
    assert.deepEqual(
      SNAKE_ROSTER.map((s) => s.name),
      ['Blue', 'Red', 'Mojo', 'Pinky', 'Sky', 'Goldy', 'Sunny', 'Hanky']
    );
  });
});

describe('JSnakes Movement, Turning & Collisions', () => {
  it('moves forward, turns left/right, and rejects 180-degree reversal', () => {
    const parsed = parseMapText(MINI_MAP);
    const eng = new JSnakesEngine(parsed, { seed: 1, activeSnakes: [1], humanSnakes: [1] });

    // Snake 1 spawns on top border (4, 0) facing SOUTH
    assert.equal(eng.heads[0].x, 4);
    assert.equal(eng.heads[0].y, 0);
    assert.equal(eng.heads[0].direction, SOUTH);

    // Reject 180° reversal (NORTH)
    assert.equal(eng.setDirection(1, NORTH), false);

    eng.step();
    assert.equal(eng.heads[0].x, 4);
    assert.equal(eng.heads[0].y, 1);

    // Turn left (facing SOUTH -> EAST)
    assert.equal(eng.turnSnake(1, TURN_LEFT), true);
    eng.step();
    assert.equal(eng.heads[0].direction, EAST);
    assert.equal(eng.heads[0].x, 5);
    assert.equal(eng.heads[0].y, 1);

    // Turn right (facing EAST -> SOUTH)
    assert.equal(eng.turnSnake(1, TURN_RIGHT), true);
    eng.step();
    assert.equal(eng.heads[0].direction, SOUTH);
    assert.equal(eng.heads[0].x, 5);
    assert.equal(eng.heads[0].y, 2);
  });

  it('kills snake on wall collision and turns corpse segments grey (B_DEAD)', () => {
    const parsed = parseMapText(MINI_MAP);
    const eng = new JSnakesEngine(parsed, { seed: 2, activeSnakes: [1], humanSnakes: [1] });

    // Walk straight south into bottom wall at y=8
    for (let i = 0; i < 10 && !eng.roundOver; i++) {
      eng.step();
    }

    assert.equal(eng.status[0], 'dead');
    assert.equal(eng.heads[0], null);
    assert.equal(eng.tails[0], null);
    assert.equal(eng.roundOver, true);

    // Verify grey dead segments exist on fgMap
    let deadTiles = 0;
    for (const v of eng.fgMap) {
      if (v >= B_DEAD && v <= B_DEAD + 0xd) deadTiles++;
    }
    assert.ok(deadTiles >= 2, `Expected dead snake segments on grid, found ${deadTiles}`);
  });

  it('detects self-collision when a grown snake coils into itself', () => {
    const mapWithApple = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "SelfCoil"
"****1****"
"*   A   *"
"*       *"
"*       *"
"*       *"
"*       *"
"*       *"
"*       *"
"*********"
END
`;
    const parsed = parseMapText(mapWithApple);
    const eng = new JSnakesEngine(parsed, { seed: 3, activeSnakes: [1], humanSnakes: [1] });

    // Step 1: eat apple at (4,1) -> +8 growth (length 11)
    eng.step();
    assert.equal(eng.fruitsEaten[0], 1);
    assert.equal(eng.lengths[0], 11);

    // Move down to (4,3), then loop E -> N -> W directly into own body!
    eng.step(); // (4,2)
    eng.step(); // (4,3)
    eng.setDirection(1, EAST);
    eng.step(); // (5,3)
    eng.setDirection(1, NORTH);
    eng.step(); // (5,2)
    eng.setDirection(1, WEST);
    eng.step(); // collides with own vertical segment at (4,2)

    assert.equal(eng.status[0], 'dead');
    assert.equal(eng.roundOver, true);
  });
});

describe('JSnakes Fruit Growth, Exit Scoring & Evil Happy', () => {
  it('grows snake on fruit and awards +10 first-out bonus + segment points when exiting after all fruit is eaten', () => {
    const mapWithLime = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "ExitTest"
"****1****"
"*   L   *"
"*       *"
"*       *"
"*       *"
"*       *"
"*       *"
"*       *"
"**** ****"
END
`;
    const parsed = parseMapText(mapWithLime);
    const eng = new JSnakesEngine(parsed, { seed: 4, activeSnakes: [1], humanSnakes: [1] });

    assert.equal(eng.fruitCount, 1);
    eng.step(); // eats lime at (4,1), +2 delay -> length 5
    assert.equal(eng.fruitCount, 0);
    assert.equal(eng.lengths[0], 5);

    // Continue straight south out through the gap at (4,8)
    for (let i = 0; i < 20 && !eng.roundOver; i++) {
      eng.step();
    }

    assert.equal(eng.roundOver, true);
    assert.equal(eng.status[0], 'exited');
    assert.equal(eng.firstSnake, 1);
    // +10 first-out bonus + segment exit points
    assert.ok(eng.roundScores[0] >= 14, `Expected >=14 points (10 bonus + segments), got ${eng.roundScores[0]}`);
    assert.equal(eng.winnerId, 1);
  });

  it('penalizes early garden exit (-5) if fruit remains', () => {
    const mapEarly = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "EarlyExit"
"****1****"
"*     L *"
"*       *"
"*       *"
"**** ****"
END
`;
    const parsed = parseMapText(mapEarly);
    const eng = new JSnakesEngine(parsed, { seed: 5, activeSnakes: [1], humanSnakes: [1] });

    for (let i = 0; i < 15 && !eng.roundOver; i++) {
      eng.step();
    }
    assert.equal(eng.status[0], 'exited');
    assert.ok(eng.events.some((e) => e.type === 'exit_penalty'), 'Expected exit_penalty event');
    assert.ok(eng.roundScores[0] < 5, `Early exit should incur -5 penalty, got ${eng.roundScores[0]}`);
  });

  it('bounces Evil Happy diagonally and kills snake head on contact', () => {
    const happyMap = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "HappyTest"
"****1****"
"*       *"
"*       *"
"*   H   *"
"*       *"
"*       *"
"*********"
END
`;
    const parsed = parseMapText(happyMap);
    const eng = new JSnakesEngine(parsed, { seed: 10, activeSnakes: [1], humanSnakes: [1] });
    assert.equal(eng.happies.length, 1);

    // Position happy so it moves diagonally directly onto snake 1's next head tile
    // Snake 1 starts at (4,0) moving SOUTH -> tick 1 head is at (4,1)
    // Put happy at (3,2) moving NE (dir=1) -> moves to (4,1)!
    eng.happies[0].x = 3;
    eng.happies[0].y = 2;
    eng.happies[0].direction = 1; // NE

    eng.step();
    assert.equal(eng.status[0], 'dead');
    assert.ok(eng.events.some((e) => e.type === 'happy_kill'), 'Expected happy_kill event');
  });
});

describe('JSnakes AI Bot Steering & Full Match Simulation', () => {
  it('steers AI bot away from imminent wall collision and toward fruit', () => {
    const botMap = `
LIMES 0
CHERRIES 0
PLUMS 0
APPLES 0
HAPPY 0
BEGIN "BotTest"
"****1****"
"*    A  *"
"*   *   *"
"*       *"
"*********"
END
`;
    const parsed = parseMapText(botMap);
    const eng = new JSnakesEngine(parsed, { seed: 7, activeSnakes: [1], humanSnakes: [] });

    // Tick 1: head steps from (4,0) to (4,1), directly above rock at (4,2) and left of Apple at (5,1)
    eng.step();
    assert.equal(eng.heads[0].x, 4);
    assert.equal(eng.heads[0].y, 1);

    // Next bot direction MUST turn EAST toward the Apple (and not hit the rock at (4,2))
    const chosen = computeBotDirection(eng, 0);
    assert.equal(chosen, EAST);
  });

  it('completes a multi-bot round on Arena (1-25x25.map) with a valid winner', () => {
    const raw = fs.readFileSync(path.join(MAPS_DIR, '1-25x25.map'), 'utf8');
    const parsed = parseMapText(raw);
    const eng = new JSnakesEngine(parsed, {
      seed: 1998,
      activeSnakes: [1, 2, 3, 4],
      humanSnakes: [],
    });

    let ticks = 0;
    while (!eng.roundOver && ticks < 800) {
      eng.step();
      ticks++;
    }
    assert.equal(eng.roundOver, true, `Expected AI match to finish within 800 ticks (stopped at ${ticks})`);
    assert.ok(eng.winnerId >= 1 && eng.winnerId <= 4, `Expected winner in 1..4, got ${eng.winnerId}`);
    assert.equal(eng.getScoreboard().length, 4);
  });
});
