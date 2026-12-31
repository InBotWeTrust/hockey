// Paired on-target samples, not a model of how people select their shots.
import assert from 'node:assert/strict';
import {
  classicMotion, classicShot, classicTeam, createRng, deriveShotSeed,
  getSessionPhaseOffsets, GOAL_OPENING, PUCK_START,
} from '../../packages/game-core/dist/index.js';

const athlete = (level) => ({
  levels: [level, level, level], forms: [100, 100, 100], fatigue: 0,
});
const attack = classicTeam(athlete(50), athlete(0), {});
const flight = (PUCK_START.y - GOAL_OPENING.y) / attack.puck;
const opponents = [[0, 0], [50, 0], [100, 0], [100, 3]].map(([level, gear]) => ({
  level, gear,
  defense: classicTeam(athlete(0), athlete(level), { goalie_protection: gear, goalie_skates: gear }),
  goals: 0, points: 0, premium: 0,
}));
const rng = createRng('career-sniper-v146');
const samples = 30000;
let accepted = 0;
for (let run = 0; accepted < samples; run++) {
  const match = 'sniper-' + run;
  const offsets = getSessionPhaseOffsets(match);
  // Sample the same motion and keeper clocks for every opponent. A neutral
  // reference flight keeps an earlier save from shifting the later samples.
  for (let i = 0; i < 60 && accepted < samples; i++) {
    const sceneMs = i * 1550 + rng.range(100, 900);
    const shooterMs = sceneMs - i * flight;
    if (!classicMotion(attack, shooterMs).canShoot) continue;
    const input = {
      attack, sceneMs, shooterMs, offsets, index: i + 1,
      seed: deriveShotSeed(match, 1, i + 1),
    };
    const open = classicShot({ ...input, defense: { ...opponents[0].defense, width: 0 } });
    if (open.result.type !== 'goal') continue;
    accepted++;
    for (const opponent of opponents) {
      const shot = classicShot({ ...input, defense: opponent.defense, sniper: true });
      if (shot.result.type === 'save') {
        assert.equal(shot.v6Score, undefined);
        continue;
      }
      assert.equal(shot.result.type, 'goal');
      opponent.goals++;
      opponent.points += shot.v6Score.points;
      if (shot.v6Score.points >= 14) opponent.premium++;
    }
  }
}
console.table(opponents.map(({ level, gear, defense, goals, points, premium }) => ({
  level, gear, width: defense.width, hz: defense.keeperHz, samples, goals, saves: samples - goals,
  pointsPerGoal: (points / 10 / goals).toFixed(3),
  premiumPct: (100 * premium / goals).toFixed(2),
  pointsPer100: (10 * points / samples).toFixed(2),
})));
