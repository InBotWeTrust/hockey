import {
  amateurSkillLevel,
  addAmateurSkillUnits,
  amateurActivity,
  applyAmateurLoad,
  initialAmateurFatigue,
  closeAmateurFormDay,
  gymPlan,
  gymIntensity,
  type GymConfig,
  type AthleteInput,
  type AmateurForm,
  type GymResult,
} from '@hockey/game-core';

export type RecordEntry = {
  at: string;
  exercise: GymConfig['exercise'];
  units: number[];
  levelGain?: number | null;
  workout: GymResult & { config?: GymConfig };
};
export type Totals = { count: number; volume: number; units: number; levelGain?: number | null };
export type State = {
  player: Omit<AthleteInput, 'local' | 'attempts'> & {
    form: { strength: number; endurance: number };
  };
  units: number[];
  conditions?: { form: AmateurForm; load: number; workoutQuality: number }[];
  history: RecordEntry[];
  totals?: Record<GymConfig['exercise'], Totals>;
  today: string;
} & Record<'run' | 'barbell', Pick<AthleteInput, 'local' | 'attempts'>>;

export const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
// A single unit at the top of the curve is about 0.0001 levels.
function precision(value: number) {
  const distance = Math.abs(value - Math.round(value));
  return distance > 0 && distance < 0.005 ? (distance < 0.0005 ? 4 : 3) : 2;
}
export const skillNumber = (n: number, digits = precision(n)) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: digits });

export function levels(units: number, gain: number) {
  const before = amateurSkillLevel(units);
  const after = amateurSkillLevel(addAmateurSkillUnits(units, gain / 300));
  return { before, after };
}

export function skillGain(units: number, gain: number) {
  const { before, after } = levels(units, gain);
  return after - before;
}

export function skillValues(units: number, gain: number): [string, string?] {
  const { before, after } = levels(units, gain);
  return forecastValues(before, after);
}

export function forecastValues(before: number, after: number): [string, string?] {
  if (before === after) return [skillNumber(before)];
  let digits = Math.max(precision(before), precision(after), precision(after - before));
  while (digits < 4 && skillNumber(before, digits) === skillNumber(after, digits)) digits++;
  const current = skillNumber(before, digits);
  const future = skillNumber(after, digits);
  return current === future ? [current] : [current, future];
}

export function skillRange(units: number, gain: number) {
  return skillValues(units, gain).join(' → ');
}

export function gainLabel(value: number) {
  return value > 0 ? '+' + skillNumber(value) : 'Без изменений';
}

export const dateKey = (at: string) =>
  new Date(Date.parse(at) + 10800000).toISOString().slice(0, 10);

export function progress(units: number) {
  const current = amateurSkillLevel(units);
  const level = Math.floor(current);
  const next = Math.min(100, level + 1);
  return { level, current, next, earned: current - level };
}

export function forecast(data: State, config: GymConfig, quality?: number) {
  const lifting = config.exercise === 'barbell';
  const index = lifting ? 0 : 2;
  const athlete = { ...data.player, ...data[config.exercise] };
  const plan = gymPlan({ config, athlete, seed: 0 }, true);
  const capacity = lifting
    ? gymPlan({ config: { ...config, goal: 12 }, athlete, seed: 0 }).capacity
    : plan.capacity;
  const hardest: GymConfig = lifting
    ? { exercise: 'barbell', weight: 120, goal: 12 }
    : { exercise: 'run', program: 2, seconds: 60, pace: 24 };
  const maxQuality = gymPlan({ config: hardest, athlete, seed: 0 }, true).quality;
  const preview = amateurActivity({
    kind: 'gym',
    exercise: config.exercise,
    quality: quality ?? plan.quality,
    intensity: gymIntensity(config),
  });
  const gain = preview.skills[index]!;
  const units = data.units[index]!;
  const cost = applyAmateurLoad(
    initialAmateurFatigue(),
    preview.player,
    Math.round(20 + 0.8 * athlete.endurance),
  ).total;
  const condition = data.conditions?.[index];
  const form = lifting ? data.player.form.strength : data.player.form.endurance;
  // Form is settled at the day boundary. Only show the incremental effect of this set.
  const day = (load: number, work: number) =>
    condition
      ? closeAmateurFormDay(condition.form, condition.load + load, condition.workoutQuality + work)
          .percent
      : form;
  const boost = Math.max(0, day(gain.load, gain.workoutQuality) - day(0, 0));
  return {
    lifting,
    index,
    units,
    athlete,
    plan,
    capacity,
    cost,
    form,
    boost,
    condition,
    skill: lifting ? 'Сила броска' : 'Выносливость',
    effective: lifting ? athlete.strength : athlete.endurance,
    atRewardCap: plan.quality >= maxQuality || units + gain.units >= 624000,
    rewardUnits: Math.min(gain.units, 624000 - units),
  };
}
