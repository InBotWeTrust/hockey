import { courseTime } from './course.js';
import type { KeeperFocus } from '../keeperStyle.js';
import { effectiveAmateurSkill } from '../amateurProgression.js';
import { coneLoad, contact, readiness, spacing } from './coneSpeed.js';
import { keeperSummary, classicTeam, type ClassicTeam } from '../amateurClassic.js';

export const labels = { speed: 'Скорость', defense: 'Защита', endurance: 'Выносливость' };
export type Skill = keyof typeof labels;
export const defaults = {
  exercise: 0,
  cones: 12,
  route: 0,
  gap: 0,
  puck: 1,
  laps: 1,
  shooters: 3,
  shots: 10,
  seconds: 30,
  series: 1,
  intensity: 0,
};
export type Settings = typeof defaults & { focus?: KeeperFocus };
export const gatesPerLap = 6;

// Pace in rink units per second, calibrated on the three-lap diagonal course.
// Anchor speeds at levels 0, 20, 80 and 100 are 90, 142, 421 and 536.
function timedSlalomPace(speed: number) {
  return 90 + 2.6 * speed + 2.05 * Math.max(0, speed - 20) + 1.1 * Math.max(0, speed - 80);
}
const defenseSpeeds = [
  { flight: 550, rate: Math.sqrt(485 / 880) },
  { flight: 405, rate: Math.sqrt(485 / 660) },
  { flight: 305, rate: 1 },
] as const;
export function build(
  skill: Skill,
  options: Settings,
  speedLevel = 20,
  defenseLevel = 25,
  enduranceLevel = 30,
  goalieFatigue = 0,
  snapshot?: ClassicTeam,
  routeSeed = '',
) {
  const coach = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
  const goalie = {
    ...coach,
    fatigue: goalieFatigue,
    levels: [speedLevel, defenseLevel, enduranceLevel],
  };
  const team: ClassicTeam = snapshot ? { ...snapshot } : classicTeam(coach, goalie, {});
  team.first = 86400000;
  team.shooterHz = [0.36, 0.53, 0.7][options.intensity]!;
  team.puck = 1.25;
  const duration = options.seconds * 1000;
  const chase = skill === 'speed' && options.exercise === 0;
  const effective = (i: number) =>
    effectiveAmateurSkill(team.goalie.levels[i]!, team.goalie.forms[i]!);
  const level = effective({ speed: 0, defense: 1, endurance: 2 }[skill]);
  if (skill === 'endurance') team.enduranceRampMs = 10000 + Math.round(500 * level * readiness(team));
  const load = chase ? coneLoad(team, duration, options.cones, level) : null;
  const target =
    skill === 'speed'
      ? (load?.target ?? options.laps * gatesPerLap)
      : skill === 'defense'
        ? options.shots
        : Math.ceil((duration / 10000) * [2, 4, 7][options.intensity]! * 0.75);
  const speed = effective(0) * readiness(team);
  const challenge = 14 * (options.shooters - 2) + 15 * options.puck + options.shots - 10;
  const margin = challenge - (0.45 * effective(0) + 0.35 * level + 0.2 * effective(2)) * readiness(team);
  // Easy presets require no prior progression. The hardest slalom and endurance presets cost 92.
  const demand =
    skill === 'speed'
      ? 10 * options.route + 16 * options.gap + 20 * (options.laps - 1)
      : skill === 'defense'
        ? 0
        : 22 * options.intensity + 48 * (options.seconds - 30) / 330;
  const available = level * readiness(team);
  // A base reserve keeps partial attempts useful even at level zero.
  const required = Math.ceil(demand / readiness(team));
  const capacity =
    skill === 'endurance' || level >= required
      ? target
      : Math.max(1, Math.min(target - 1, Math.floor((target * (30 + available)) / (30 + demand))));
  const gap = [152, 124, 98][options.gap]!;
  const limit = {
    level,
    // At a deficit even consecutive perfect saves cannot fit the target into the round.
    // Surplus endurance gives time to line up the next shot. No score cutoff.
    ...(skill === 'endurance' ? {
      intervalMs: Math.ceil(duration / Math.max(1, target - 1) *
        (available < demand ? 1 + (demand - available) / 100 : Math.max(0, 0.8 - (available - demand) / 20))),
    } : {}),
    ...(skill === 'defense' ? {
      series: {
        difficulty: margin < -15 ? 'Лёгкая' : margin < 15 ? 'Средняя' : margin < 40 ? 'Сложная' : 'Запредельная',
        gap: keeperSummary(team).maxGap,
        recoveryMs: Math.round(4200 * (1 - (speed / 100) ** 2)),
      },
    } : {}),
    reactionMs:
      skill === 'defense' ? Math.round((100 - speed) * (0.6 + options.puck * 0.4)) : 0,
    capacity: load?.capacity ?? capacity,
    required: load?.required ?? required,
    // On new routes capacity is a forecast only. Keep the pace in the saved plan.
    ...(skill === 'speed' && !chase ? { slalomPace: timedSlalomPace(speed) } : {}),
    slalomMs:
      skill === 'speed' && !chase
        ? courseTime(options.route, gap, options.laps, demand, routeSeed)
        : 0,
  };
  return {
    skill,
    // Only stored pre-164 plans can have a directional focus.
    focus: 'balanced' as KeeperFocus,
    limit,
    // Missing on plans frozen before 159. Zero is a valid effective level.
    manualSpeed: effective(0),
    chase,
    load,
    // Even at maximum fatigue, a direct transfer must fit before the cone expires.
    windowMs: load
      ? Math.max(1900, Math.ceil(((spacing - contact) * 1000) / (load.speed * 0.85) + 420))
      : 1900,
    team,
    target,
    count: options.shots,
    route: options.route,
    gap,
    laps: options.laps,
    shooters: options.shooters,
    flight: defenseSpeeds[options.puck]!.flight,
    // Preserve reward weights when tuning the animation and reaction window.
    defenseRate: defenseSpeeds[options.puck]!.rate,
    duration,
    series: 1,
    intensity: options.intensity,
  };
}
type Built = ReturnType<typeof build>;
// Sessions started through 161 have no limit and keep their original rules.
export type Plan = Omit<Built, 'manualSpeed' | 'limit' | 'focus'> &
  Partial<Pick<Built, 'manualSpeed' | 'limit' | 'focus'>>;

export function timeInfo(plan: Plan, ms: number) {
  const expired = ms >= plan.series * plan.duration;
  const round = Math.min(plan.series, 1 + Math.floor(ms / plan.duration));
  const left = Math.max(0, round * plan.duration - ms);
  return {
    round,
    remaining: Math.ceil(left / 1000),
    expired,
    double: !plan.team.enduranceRampMs && !expired && left <= plan.duration / 3,
  };
}
export const initial = () => ({
  shots: 0,
  saves: 0,
  passed: 0,
  missed: 0,
  collisions: 0,
  ms: 0,
  points: 0,
  streak: 0,
  longest: 0,
  done: false,
});
export type Score = ReturnType<typeof initial> & { focusSaves?: number };
export function nextAttemptMs(plan: Plan, tap: number, flight: number) {
  return tap + Math.max(flight, plan.limit?.intervalMs ?? 0);
}

export function attempt(plan: Plan, prev: Score, tap: number, save: boolean): Score {
  const stage = timeInfo(plan, tap);
  if (prev.done || (plan.skill === 'endurance' && stage.expired)) return prev;
  const streak = save ? prev.streak + 1 : 0;
  const timed = plan.skill === 'endurance';
  const ceiling = plan.limit?.capacity ?? plan.target;
  const exhaustedAt = !plan.team.enduranceRampMs && ceiling < plan.target ? ceiling : Infinity;
  const points = Math.min(
    exhaustedAt,
    prev.points + Number(save) * (timed && stage.double ? 2 : 1),
  );
  return {
    ...prev,
    shots: prev.shots + 1,
    saves: prev.saves + Number(save),
    streak,
    longest: Math.max(prev.longest, streak),
    points,
    done: timed ? points >= exhaustedAt : prev.shots + 1 >= Math.min(plan.count, ceiling),
  };
}

export function seconds(ms: number) {
  return (ms / 1000).toFixed(2).replace('.', ',') + ' с';
}

export function bestResult(plan: Plan, score: Score, previous?: number) {
  if (plan.chase) return Math.max(score.passed, previous ?? 0);
  if (plan.skill === 'speed') return Math.min(score.ms, previous ?? Infinity);
  return Math.max(plan.skill === 'defense' || plan.team.enduranceRampMs ? score.saves : score.points, previous ?? 0);
}

export function recordText(plan: Plan, value: number) {
  if (plan.chase) return 'Сбито · ' + value;
  if (plan.skill === 'speed') return seconds(value);
  if (plan.skill === 'defense') return 'Сейвы · ' + value + ' из ' + plan.count;
  return (plan.team.enduranceRampMs ? 'Сейвы · ' : 'Очки · ') + value;
}
