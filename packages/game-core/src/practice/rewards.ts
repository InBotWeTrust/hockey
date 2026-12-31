import { amateurSkillLevel, addAmateurSkillUnits } from '../amateurProgression.js';
import { amateurActivity } from '../amateurActivity.js';
import { skatingPace } from './coneSpeed.js';
import { shotTiming, feedbackMs } from './motion.js';
import type { Plan, Score } from './drills.js';

export function startingUnits(level: number) {
  let low = 0,
    high = 624000;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (amateurSkillLevel(mid) < level) low = mid + 1;
    else high = mid;
  }
  return low;
}

// Each drill's top workload is one full goalie workout.
export function workload(plan: Plan) {
  if (plan.load) return (plan.target / plan.load.max) * Math.sqrt(plan.duration / 45000);
  if (plan.skill === 'speed') {
    const load = ((plan.laps / 3) * [0.8, 0.9, 1][plan.route]! * 98) / plan.gap;
    if (plan.limit) return load;
    // The top workload must be attainable before skill progression ends at 100.
    // Apply the 75 effective-speed threshold before prorating by gates passed.
    return plan.manualSpeed === undefined
      ? load
      : Math.min(load, skatingPace(plan.manualSpeed) / skatingPace(75));
  }
  if (plan.skill === 'defense')
    return (plan.count / 30) * (0.7 + 0.1 * (plan.shooters - 2)) * plan.defenseRate;
  return (Math.sqrt((plan.duration * plan.series) / 360000) * (2 + plan.intensity)) / 4;
}
export function completed(plan: Plan, score: Score) {
  return plan.skill === 'speed'
    ? score.passed
    : plan.skill === 'defense' || plan.team.enduranceRampMs
      ? score.saves
      : score.points;
}
// Normalize shorter intervals at high tempo without changing the clock used for gear.
export function drillEffort(plan: Plan) {
  if (plan.load) return { intensity: plan.target / plan.load.max, paceFactor: 1 };
  if (plan.skill === 'endurance') return { intensity: plan.intensity / 2, paceFactor: 1 };
  if (plan.skill === 'defense') {
    const slow: Plan = { ...plan, shooters: 2, flight: 550 };
    const duration = (p: Plan) => {
      const first = shotTiming(p, 0);
      const next = shotTiming(p, 1);
      return (
        first.delay +
        first.flight +
        feedbackMs +
        (p.count - 1) * (next.delay + next.flight + feedbackMs)
      );
    };
    return {
      intensity: (plan.shooters - 2 + (550 - plan.flight) / 122.5) / 5,
      paceFactor: duration(slow) / duration(plan),
    };
  }
  return {
    intensity: workload(plan),
    paceFactor: plan.limit?.slalomMs ? (16000 * plan.laps) / plan.limit.slalomMs : 1,
  };
}

export function fullReward(plan: Plan, units: number, count = plan.target) {
  return calculateReward(plan, units, Math.min(count, plan.target));
}

export function reward(plan: Plan, units: number, score?: Score) {
  if (score && plan.limit?.slalomPace !== undefined) return fullReward(plan, units, score.passed);
  const available = Math.min(
    plan.target,
    plan.limit?.capacity ?? plan.load?.capacity ?? plan.target,
  );
  const credited = Math.min(available, score ? completed(plan, score) : available);
  return calculateReward(plan, units, credited, score?.shots);
}

function calculateReward(plan: Plan, units: number, credited: number, shots = 0) {
  const quality = Math.min(1, (workload(plan) * credited) / plan.target);
  const result = amateurActivity({
    kind: 'goalie',
    skill: plan.skill,
    quality,
    shots,
    activeMs: 1,
  });
  const gain = result.skills[{ speed: 3, defense: 4, endurance: 5 }[plan.skill]]!.units;
  return addAmateurSkillUnits(units, gain / 300) - units;
}
