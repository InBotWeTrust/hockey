import { test } from "vitest";
import assert from "node:assert/strict";
import {
  createGame,
  shoot,
  actors,
  advance,
  storm,
  fatigue,
} from "@hockey/game-core/newYear";
test("unlimited shots with lock during flight and result", () => {
  const g = createGame(1);
  assert.ok(shoot(g));
  assert.ok(!shoot(g));
  advance(g, 0.6);
  assert.ok(!shoot(g));
  advance(g, 1.8);
  assert.ok(shoot(g));
});
test("timed events and timeout", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level);
    advance(g, 5);
    assert.equal(Boolean(actors(g).flake), level > 1);
    assert.equal(actors(g).defenders.length, level === 3 ? 2 : 1);
    advance(g, 4);
    assert.equal(storm(g), level === 1 ? 0 : 1);
    advance(g, 20);
    assert.equal(fatigue(g).fatigueLevel, level === 3 ? "heavy" : "none");
    advance(g, 160);
    assert.equal(g.status, "lost");
    assert.ok(!shoot(g));
  }
});
test("snowflake freezes opponents once per spawn", () => {
  const g = createGame(2);
  advance(g, 4.4);
  g.skating = 0;
  while (g.skating < 2 && Math.abs(actors(g).x + 26 - actors(g).flake.x) > 5)
    g.skating += 0.001;
  shoot(g);
  advance(g, 0.25);
  assert.equal(g.result, "frost");
  const a = actors(g);
  advance(g, g.freeze - g.t - 0.1);
  assert.ok(g.t - g.flash > 5.8);
  assert.equal(actors(g).goalie, a.goalie);
  assert.equal(actors(g).flake, null);
  advance(g, 1);
  assert.notEqual(actors(g).goalie, a.goalie);
});
test("all levels can be won with timed shots", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level);
    while (g.status === "playing") {
      if (!g.shot && g.next <= g.t && fatigue(g).canShoot) {
        const future = structuredClone(g);
        shoot(future);
        advance(future, 0.45);
        if (future.result === "goal" || future.result === "frost") shoot(g);
      }
      advance(g, 0.05);
    }
    assert.equal(g.goals, 27);
    assert.equal(g.status, "won");
    assert.ok(!shoot(g));
  }
});
test("broken snowman remains at impact until reassembly", () => {
  const g = createGame(1);
  g.broken[0] = 0;
  const x = actors(g).defenders[0].x;
  advance(g, 5.95);
  assert.equal(actors(g).defenders[0].x, x);
  advance(g, 0.2);
  assert.notEqual(actors(g).defenders[0].x, x);
});
test("bonus court travels board to board and shooter stops on release", () => {
  const g = createGame(1);
  const xs = [],
    ys = [],
    zs = [];
  for (let i = 0; i < 240; i++) {
    const a = actors(g);
    xs.push(a.x);
    ys.push(a.goal);
    zs.push(a.goalie);
    advance(g, 0.01);
  }
  for (const samples of [xs, ys, zs])
    assert.ok(Math.max(...samples) - Math.min(...samples) > 400);
  const x = actors(g).x;
  shoot(g);
  advance(g, 0.16);
  assert.equal(actors(g).x, x);
});
test("puck moves from blade back to shooter axis, scene holds at impact", () => {
  const g = createGame(1);
  shoot(g);
  const start = g.shot.x;
  advance(g, 0.13);
  assert.ok(g.shot.x < start - 10);
  advance(g, 0.6);
  assert.equal(g.result, "miss");
  assert.ok(g.next - g.t > 0.4);
  const goal = actors(g).goal;
  advance(g, 0.4);
  assert.equal(actors(g).goal, goal);
});
test("snowman hit allows the next shot immediately and keeps play moving", () => {
  const g = createGame(1);
  advance(g, 0.9);
  shoot(g);
  advance(g, 0.33);
  assert.equal(g.result, "snow");
  const scene = g.scene;
  assert.ok(shoot(g));
  advance(g, 0.05);
  assert.ok(g.scene > scene);
});
test("keeper clears the middle of the net within one second of moving play", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level);
    g.phase = { ...g.phase, goal: 0, goalie: 0 };
    let covered = 0;
    for (let frame = 0; frame < 600; frame++) {
      const { goal, goalie } = actors(g);
      covered = Math.abs(goal - goalie) < 36 ? covered + 1 : 0;
      assert.ok(covered <= 60);
      advance(g, 1 / 60);
    }
  }
});
test("snowmen cross from centre to the boards faster at each level", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level);
    advance(g, [0, 1.2, 0.94, 0.78][level]);
    assert.ok(actors(g).defenders[0].x > 496);
  }
});
test("entrance ends at centre and skating continues left without a jump", () => {
  for (const level of [1, 2, 3]) {
    for (const seed of ["start0", "start1", "start2"]) {
      const g = createGame(level, seed);
      assert.ok(Math.abs(actors(g).x - 303) < 1e-6);
      advance(g, 1 / 60);
      assert.ok(actors(g).x < 303 && actors(g).x > 290);
    }
  }
});
test("keeper and defenders enter at centre and separate on play", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level, "opening");
    const a = actors(g);
    for (const x of [a.goal, a.goalie, ...a.defenders.map(d => d.x)])
      assert.ok(Math.abs(x - 303) < 1e-6);
    advance(g, 0.1);
    const b = actors(g);
    assert.ok(b.goalie < 303 && b.goal > 303);
    assert.ok(b.defenders[0].x > 303);
    if (level === 3) assert.ok(b.defenders[1].x < 303);
  }
});
test("a frozen snowman breaks on contact without ending the freeze", () => {
  for (const level of [2, 3]) {
    const g = createGame(level);
    g.freeze = 6;
    shoot(g);
    advance(g, 0.4);
    assert.equal(g.result, "snow");
    assert.ok(g.broken[level - 2] > 0);
    assert.equal(g.freeze, 6);
    assert.ok(shoot(g));
  }
});
test("bonus entrance starts on the right, splits diagonally and settles at 1400 ms", async () => {
  const { entranceFrame, iceY, scale } = await import("@hockey/game-core/newYear");
  const start = entranceFrame(0);
  assert.ok(start.x > 606);
  assert.equal(start.playerY, iceY(380));
  assert.equal(start.keeperY, iceY(320));
  const mid = entranceFrame(700);
  assert.ok(mid.keeperY < start.keeperY && mid.playerY > start.playerY);
  assert.ok(mid.x > 303 && mid.x < start.x);
  assert.ok(!entranceFrame(900).done);
  assert.equal(start.goalOffset, -140 * scale);
  const end = entranceFrame(1400);
  assert.ok(end.done);
  assert.equal(end.goalOffset, 0);
  assert.equal(end.x, 303);
  assert.equal(end.keeperY, 368);
});
test("missing the snowflake brings alternating gusts, hitting it cancels that gust", () => {
  for (const level of [2, 3]) {
    const g = createGame(level);
    advance(g, 9);
    assert.equal(actors(g).flake, null);
    assert.equal(storm(g), 1);
    g.used = 0;
    assert.equal(storm(g), 0);
    advance(g, 17);
    assert.equal(storm(g), -1);
  }
});
test("crosswind pushes the puck past the blade in both directions", () => {
  for (const level of [2, 3]) {
    for (const sign of [1, -1]) {
      const g = createGame(level);
      advance(g, sign === 1 ? 9 : 26);
      g.skating = 0;
      g.tracks.fill(0.9); // Keep both piles clear of the wind test.
      g.broken.fill(g.t);
      shoot(g);
      advance(g, 0.416);
      const shot = g.shot ?? g.contact;
      assert.ok(sign * shot.drift >= (level === 2 ? 85 : 105));
      assert.ok(sign * (shot.x - shot.start) > 40);
    }
  }
});
test("a gust curves the shot and changes a goal into a miss", async () => {
  const { flight } = await import("@hockey/game-core/newYear");
  const windy = createGame(2);
  advance(windy, 9 + 11 / 60);
  const calm = structuredClone(windy);
  calm.used = 0;
  for (const g of [windy, calm]) {
    shoot(g);
    advance(g, flight / 2);
  }
  const halfway = windy.shot.x - calm.shot.x;
  for (const g of [windy, calm]) advance(g, flight / 2);
  const total = windy.shot.x - calm.contact.x;
  assert.equal(calm.result, "goal");
  assert.equal(windy.result, "");
  advance(windy, 1);
  assert.equal(windy.result, "miss");
  assert.ok(Math.abs(total - 91.52) < 0.01);
  assert.ok(Math.abs(halfway - total / 8) < 0.01);
});

test("storms last eight and nine seconds before the next cast", () => {
  for (const level of [2, 3]) {
    const g = createGame(level);
    const start = level === 2 ? 8 : 7;
    advance(g, start);
    assert.equal(storm(g), 0);
    advance(g, 15 - start);
    assert.equal(storm(g), 1);
    advance(g, 1);
    assert.equal(storm(g), 0);
    advance(g, 5);
    assert.equal(actors(g).flake.turn, 1);
  }
});
test("only level three slows in stages, rests and recovers", () => {
  for (const level of [1, 2, 3]) {
    const g = createGame(level);
    for (const [time, speed] of [[0, 1], [12, .85], [24, .65], [36, 0], [40, 1], [58, .85]]) {
      advance(g, time - g.t);
      const expected = level === 3 ? speed : 1;
      const before = g.skating;
      const gate = g.scene;
      if (!expected) assert.equal(shoot(g), false);
      advance(g, 0.5);
      assert.ok(Math.abs(g.skating - before - expected * 0.5) < 1e-6);
      assert.ok(g.scene > gate);
      assert.equal(shoot(structuredClone(g)), expected > 0);
    }
  }
});
test("rest does not cancel a shot in flight", () => {
  const g = createGame(3);
  advance(g, 35.9);
  assert.ok(shoot(g));
  advance(g, 1.5);
  assert.ok(g.result);
  advance(g, 1.1);
  assert.ok(!shoot(g));
  advance(g, 1.5);
  assert.ok(shoot(g));
});
test("the maiden glides to either faceoff circle before casting", () => {
  assert.equal(actors(createGame(1)).maiden, null);
  const sides = new Set();
  for (const level of [2, 3]) {
    const g = createGame(level, "sides");
    assert.equal(actors(g).maiden, null);
    advance(g, 1.4);
    const start = actors(g).maiden;
    assert.ok(start.x < 125 || start.x > 481);
    for (let turn = 0; turn < 10; turn++) {
      advance(g, 3.5 + turn * 17 - g.t);
      const m = actors(g).maiden;
      assert.ok([125, 481].includes(m.x));
      assert.equal(m.y, 453);
      sides.add(m.x);
      advance(g, 6);
      assert.equal(actors(g).maiden, null);
    }
  }
  assert.equal(sides.size, 2);
});
test("return puck freezes only the player for four seconds after impact", async () => {
  const { playerFrozen } = await import("@hockey/game-core/newYear");
  for (const level of [2, 3]) {
    const g = createGame(level);
    advance(g, 2.6);
    const m = actors(g).maiden;
    g.tracks.fill(0); // Leave the piles at centre, away from the maiden.
    g.broken.fill(g.t);
    while (g.skating < 5 && Math.abs(actors(g).x - m.x) > 2) g.skating += .001;
    shoot(g);
    advance(g, .45);
    assert.equal(g.result, "counter");
    assert.equal(g.goals, 0);
    assert.equal(g.shots, 1);
    assert.ok(!playerFrozen(g));
    advance(g, g.flash + .81 - g.t);
    assert.ok(playerFrozen(g));
    const before = actors(g);
    advance(g, 3.95);
    assert.equal(actors(g).x, before.x);
    assert.notEqual(actors(g).goal, before.goal);
    assert.notEqual(actors(g).goalie, before.goalie);
    assert.ok(!shoot(g));
    advance(g, .05);
    assert.ok(!playerFrozen(g));
    assert.ok(shoot(g));
    assert.equal(g.goals, 0);
  }
});
test("counter is reachable from normal play on either side", () => {
  for (const level of [2, 3]) {
    const sides = new Set();
    const g = createGame(level, "sides");
    for (let turn = 0; turn < 10 && sides.size < 2; turn++) {
      advance(g, turn * 17 + 2.5 - g.t);
      const side = actors(g).maiden.right;
      while (g.t < turn * 17 + 6.5 && !sides.has(side)) {
        const trial = structuredClone(g);
        if (shoot(trial)) {
          advance(trial, .45);
          if (trial.result === "counter") sides.add(side);
        }
        advance(g, .02);
      }
    }
    assert.equal(sides.size, 2);
  }
});
