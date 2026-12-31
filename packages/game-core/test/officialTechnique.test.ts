import { expect, it } from 'vitest';
import {
  openDiscipline,
  officialShot,
  classicTeam,
  classicShot,
  classicMotion,
  getGoalie,
  getSessionPhaseOffsets,
  deriveShotSeed,
  resolvePerspectiveCourtShot,
  soloShotEffects,
  GAME_CORE_VERSION,
} from '../src/index.js';

it.each([true, false])(
  'observes both difficult goal values without changing the shot outcome (duel %s)',
  (duel) => {
    const athlete = { levels: [20, 25, 30], forms: [80, 80, 80], fatigue: 0 };
    const team = classicTeam(athlete, athlete, {});
    const found = new Set<number>();
    for (const session of ['match', 'open']) {
      const offsets = getSessionPhaseOffsets(session);
      for (let i = 1; i <= 1800; i++) {
        const seed = deriveShotSeed(session, 1, i);
        const tapTime = i * 37;
        const input = {
          tapTime,
          shooterMotionTime: classicMotion(team, tapTime).motion,
          shooterFrequency: team.shooterHz,
          puckSpeedPerMs: team.puck,
          goalieFrequency: 0.6,
          goalFrequency: 0.5,
        };
        const goalie = getGoalie('rookie');
        const result = duel
          ? classicShot({
              attack: team,
              defense: team,
              sceneMs: tapTime,
              shooterMs: tapTime,
              seed,
              index: i,
              offsets,
            }).result
          : resolvePerspectiveCourtShot(
              input,
              goalie,
              seed,
              i,
              soloShotEffects(GAME_CORE_VERSION, team),
              offsets,
            );
        const observation = officialShot({
          skater: team,
          ...(duel ? { teams: { attack: team, defense: team } } : {}),
          input,
          goalie,
          seed,
          index: i,
          offsets,
          effects: soloShotEffects(GAME_CORE_VERSION, team),
          goal: result.type === 'goal',
        });
        if (result.type === 'goal') expect(observation.points).toBeGreaterThanOrEqual(10);
        else expect(observation.points).toBe(0);
        found.add(observation.points);
      }
    }
    expect(found.has(18)).toBe(true);
    expect(found.has(20)).toBe(true);
  },
);

it('replaces half credit on the hundredth shot', () => {
  expect([0, 49, 50, 99, 100].map(openDiscipline)).toEqual([0, 0, 0.5, 0.5, 1]);
});
