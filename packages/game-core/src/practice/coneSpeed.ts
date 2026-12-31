import { classicKeeperSlowdown, type classicTeam } from '../amateurClassic.js';
import { DRIFT_DT as dt } from '../caretaker/drift.js';

type ClassicTeam = ReturnType<typeof classicTeam>;

// Keep the length of every transfer identical even when the heading is random.
export const spacing = 220;
export const contact = 33;
export const accelerationTime = 0.18;
export const boostPercent = (streak: number) => Math.min(4, streak) * 8;

export const skatingPace = (effectiveSpeed: number) => 236 + 3 * effectiveSpeed;

// The same daily readiness penalty as the gym, without its apparatus-specific load.
export const readiness = (team: ClassicTeam) => 1 - 0.0025 * team.goalie.fatigue;
const speedAt = (level: number) => 166 + 474 * (level / 100) ** 1.9;

// Full stick deflection follows the same acceleration and edge recovery as the forecast.
export function sprintLimit(
  team: ClassicTeam,
  speed: number,
  tick: number,
  last: number,
  streak: number,
  current = true,
) {
  const age = (tick - last) * dt;
  const edge =
    last === 0 ? Math.min(1, age / accelerationTime) : current
      ? 0.015 + 0.985 * Math.min(1, age / 0.46) ** 4
      : 0.1 + 0.9 * Math.min(1, age / 0.56) ** 2;
  return (
    speed *
    (1 + boostPercent(streak) / 100) *
    edge *
    (1 - classicKeeperSlowdown(team, tick * dt * 1000))
  );
}

// Integrate straight runs at full deflection on the exact clock used by the rink.
function maximum(team: ClassicTeam, duration: number, speed: number) {
  let count = 0,
    last = 0,
    distance = 0;
  for (let tick = 1; tick * dt * 1000 < duration; tick++) {
    distance += sprintLimit(team, speed, tick, last, count) * dt;
    if (distance > spacing - contact) {
      count++;
      last = tick;
      distance = 0;
    }
  }
  return count;
}

export function coneLoad(team: ClassicTeam, duration: number, goal: number, level: number) {
  // A fixed slider range, even after a hard workout or a change of form.
  const max = maximum({ ...team, goalieFirst: 25000 }, duration, speedAt(96));
  const target = Math.min(goal, max);
  const pace = (value: number) => speedAt(value) * readiness(team);
  const capacity = maximum(team, duration, pace(level));
  let low = 0,
    high = 101;
  while (low < high) {
    const mid = Math.floor((high + low) / 2);
    if (maximum(team, duration, pace(mid)) >= target) high = mid;
    else low = mid + 1;
  }
  return { speed: pace(level), capacity, max, level, required: low, target };
}
