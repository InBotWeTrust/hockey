import {
  amateurSkillLevel,
  amateurActivity,
  applyAmateurLoad,
  initialAmateurFatigue,
  closeAmateurFormDay,
  gymPlan,
  type GymConfig,
  type AthleteInput,
  type AmateurForm,
  type GymResult,
} from '@hockey/game-core';

export type RecordEntry = {
  at: string;
  exercise: GymConfig['exercise'];
  units: number[];
  workout: GymResult & { config?: GymConfig };
};
export type Totals = { count: number; volume: number; units: number };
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
const plural = new Intl.PluralRules('ru');
export function points(n: number) {
  const form = plural.select(Number(n.toFixed(1)));
  return fmt(n) + ' ' + (form === 'one' ? 'очко' : form === 'many' ? 'очков' : 'очка');
}
export const dateKey = (at: string) =>
  new Date(Date.parse(at) + 10800000).toISOString().slice(0, 10);

// Invert the shared curve on its integer unit grid, including fractional levels.
function threshold(level: number) {
  let lo = 0,
    hi = 624000;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (amateurSkillLevel(mid) < level) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export function progress(units: number) {
  const level = Math.floor(amateurSkillLevel(units));
  const from = threshold(level),
    to = threshold(level + 1);
  return {
    level,
    earned: (units - from) / 300,
    total: (to - from) / 300,
    left: (to - units) / 300,
  };
}

export function forecast(data: State, config: GymConfig, quality?: number) {
  const lifting = config.exercise === 'barbell';
  const index = lifting ? 0 : 2;
  const athlete = { ...data.player, ...data[config.exercise] };
  const plan = gymPlan({ config, athlete, seed: 0 });
  const capacity = lifting
    ? gymPlan({ config: { ...config, goal: 12 }, athlete, seed: 0 }).capacity
    : plan.capacity;
  const preview = amateurActivity({
    kind: 'gym',
    exercise: config.exercise,
    quality: quality ?? plan.quality,
  });
  const gain = preview.skills[index]!;
  const units = data.units[index]!;
  const cost = capacity
    ? applyAmateurLoad(
        initialAmateurFatigue(),
        preview.player,
        Math.round(20 + 0.8 * athlete.endurance),
      ).total
    : 0;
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
    reward: Math.min(gain.units, 624000 - units) / 300,
  };
}
