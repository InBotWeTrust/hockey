const UNITS_PER_POINT = 300;
const MAX_UNITS = 2080 * UNITS_PER_POINT;
const LEVEL_CURVE = [
  [0, 0], [10, 5], [30, 10], [150, 25], [624, 50], [1248, 75], [2080, 100],
] as const;

export function checkRange(value: number, min: number, max: number, name: string): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}`);
  }
}

function checkUnits(units: number): void {
  if (!Number.isInteger(units)) throw new RangeError('Skill units must be integers');
  checkRange(units, 0, MAX_UNITS, 'Skill units');
}

/** Credit one event in points. Persist whole units so thirds and hundredths stay exact. */
export function addAmateurSkillUnits(units: number, points: number): number {
  checkUnits(units);
  checkRange(points, 0, Number.MAX_SAFE_INTEGER, 'Skill points');
  return Math.min(MAX_UNITS, units + Math.round(points * UNITS_PER_POINT));
}

export function amateurSkillLevel(units: number): number {
  checkUnits(units);
  const points = units / UNITS_PER_POINT;
  let previousPoints = 0;
  let previousLevel = 0;
  for (const [threshold, level] of LEVEL_CURVE) {
    if (points === threshold) return level;
    if (points < threshold) {
      return previousLevel + (points - previousPoints) * (level - previousLevel) / (threshold - previousPoints);
    }
    previousPoints = threshold;
    previousLevel = level;
  }
  return previousLevel;
}

export interface AmateurForm {
  readonly percent: number;
  readonly idleDays: number;
  /** Oldest to newest, one entry per closed calendar day, including rest days. */
  readonly recentSupport: readonly number[];
}

export function initialAmateurForm(): AmateurForm {
  return { percent: 80, idleDays: 0, recentSupport: [] };
}

/** Close one day for one skill. Load is independent of credited points, even at the cap.
 * Workout quality is summed over the day, with one full workout worth 1.
 */
export function closeAmateurFormDay(
  state: AmateurForm,
  load: number,
  workoutQuality: number,
): AmateurForm {
  checkRange(state.percent, 75, 100, 'Form');
  checkRange(load, 0, Number.MAX_SAFE_INTEGER, 'Load');
  checkRange(workoutQuality, 0, Number.MAX_SAFE_INTEGER, 'Workout quality');
  if (!Number.isSafeInteger(state.idleDays) || state.idleDays < 0) {
    throw new RangeError('Idle days must be a nonnegative integer');
  }
  for (const entry of state.recentSupport) checkRange(entry, 0, 10, 'Daily support');
  const today = Math.min(10, workoutQuality * 5);
  const recentSupport = [...state.recentSupport.slice(-6), today];
  const idleDays = load > 0 || today > 0 ? 0 : state.idleDays + 1;
  let percent = state.percent;
  if (idleDays > 0 && idleDays <= 7) return { percent, idleDays, recentSupport };

  const support = Math.min(10, recentSupport.reduce((sum, value) => sum + value, 0));
  const target = idleDays > 7 ? 75 : 90 + support;
  if (percent > target) {
    percent = Math.max(target, percent - 0.5);
  } else {
    if (percent < 90) percent = Math.min(90, percent + load / 4);
    percent = Math.min(target, percent + today);
  }
  return { percent: Math.round(percent * 10) / 10, idleDays, recentSupport };
}

export function effectiveAmateurSkill(level: number, formPercent: number): number {
  checkRange(level, 0, 100, 'Skill level');
  checkRange(formPercent, 75, 100, 'Form');
  return level * (formPercent / 100);
}

/** Movement before fatigue. All non-club skates share a speed bonus, independent of result timing. */
export function amateurDuelSpeed(level: number, formPercent: number) {
  const skill = effectiveAmateurSkill(level, formPercent);
  // Preserve the simulator's operation order at movement and millisecond rounding boundaries.
  const timingSkill = level * formPercent / 100;
  const base = 0.45 + 0.002 * skill;
  const bonus = 0.052 + 0.148 * Math.max(0, (skill - 60) / 40);
  return {
    clubHz: Number(base.toFixed(5)),
    equippedHz: Number((base + bonus).toFixed(5)),
    resultMs: Math.round(timingSkill <= 75 ? 1000 - 2 * timingSkill : 850 - 6 * (timingSkill - 75)),
  };
}
