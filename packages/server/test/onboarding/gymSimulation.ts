import {
  bench,
  gymSession,
  replayGym,
  treadmill,
  type GymAttempt,
  type GymConfig,
  type GymTouch,
  type AthleteInput,
} from '@hockey/game-core';

// An attentive player: normal steps, both feet on jumps, no optional sprints.
export function simulateGym(attempt: GymAttempt) {
  const game = gymSession(attempt);
  const touches: GymTouch[] = [];
  function hit(t: GymTouch) {
    touches.push(t);
    game.touch(t);
  }
  for (let at = 0; at < 60000 && !game.advance(at); at += game.press ? 170 : 400) {
    if (game.press) {
      if (game.press.phase === 'lift' || game.press.phase === 'ready') hit({ at, x: 200, y: 500 });
    } else {
      const g = game.run;
      for (const { x, y } of treadmill.targets(g).slice(0, g.drill === 'jump' ? 2 : 1)) {
        const step = { at, x: Math.round(x), y: Math.round(y) };
        hit(step);
        if (g.drill === 'hill') hit({ ...step, swipe: true, y: step.y + 50 });
      }
    }
  }
  const score = replayGym(attempt, touches);
  return { touches, score };
}

export function exerciseFor(
  exercise: GymConfig['exercise'],
  athlete: Pick<AthleteInput, 'strength' | 'endurance'>,
): GymConfig {
  return exercise === 'run'
    ? { exercise, seconds: 45, program: 0, pace: Math.round(12 + athlete.endurance * 0.05) }
    : {
        exercise,
        goal: 5,
        weight: Math.max(40, 5 * Math.round((bench.maximum(athlete) * 0.7) / 5)),
      };
}
