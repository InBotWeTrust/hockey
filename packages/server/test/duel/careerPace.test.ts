import {
  amateurActivity,
  amateurSkillLevel,
  closeAmateurFormDay,
  initialAmateurForm,
  type AmateurActivity,
} from '@hockey/game-core';
import { expect, it } from 'vitest';
import { estimateEconomy } from '../../src/admin/estimateEconomy.js';
import { SHOTS_PER_PERIOD, TOTAL_PERIODS } from '../../src/duel/daily/reconcile.js';
import { CAREER_UNLOCK_GOALS, GAME_SETTING_DEFINITIONS } from '../../src/duel/gameSettings.js';
import { initialEconomy } from '../../src/progression/economy.js';

const formats = ['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const;
const drills = ['speed', 'defense', 'endurance'] as const;
const dailyShots = SHOTS_PER_PERIOD * TOTAL_PERIODS;
const cap = (key: string) =>
  Number(GAME_SETTING_DEFINITIONS.find((d) => d.key === 'amateur.limits.' + key)?.defaultValue);

it('models qualification using daily goals only', () => {
  const days = (shots: number, accuracy: number) =>
    Math.ceil(CAREER_UNLOCK_GOALS / (shots * accuracy));
  expect([0.6, 0.4, 0.25, 0.15].map((rate) => days(dailyShots, rate))).toEqual([2, 3, 5, 8]);
  expect(days(SHOTS_PER_PERIOD, 0.4)).toBe(9);
});

// Deterministic 30-day months. This estimates earned skills, not how many
// attempts a player can finish at a given fatigue level.
function project(
  monthly: number,
  options: {
    gym?: boolean;
    speedBonus?: boolean;
    moderate?: boolean;
    skipDrill?: boolean;
    perfect?: boolean;
  } = {},
) {
  const skills = Array.from({ length: 6 }, () => ({
    units: 0,
    load: 0,
    quality: 0,
    form: initialAmateurForm(),
    maxDay: 0,
  }));
  const credit = (event: AmateurActivity) => {
    amateurActivity(event).skills.forEach((g, i) => {
      const s = skills[i]!;
      s.units = Math.min(624000, s.units + g.units);
      s.load += g.load;
      s.quality += g.workoutQuality;
    });
  };
  for (let lesson = 1; lesson <= 7; lesson++)
    credit({ kind: 'lesson', lesson, firstCompletion: true });
  const levels = () => skills.map((s) => Number(amateurSkillLevel(s.units).toFixed(1)));
  let half: number[] = [];
  let active = 0,
    played = 0;
  const recent: number[] = [];
  const byFormat = formats.map(() => 0);
  let largestWeek = 0,
    largestDay = 0,
    largestFormat = 0;
  const days = options.moderate ? 20 : 30;
  for (let day = 1; day <= 360; day++) {
    const slot = (day - 1) % 30;
    if (slot === 0) byFormat.fill(0);
    const train = !options.moderate || day % 3 !== 0;
    let today = 0;
    if (train) {
      const index = active % days;
      today = Math.floor(((index + 1) * monthly) / days) - Math.floor((index * monthly) / days);
      for (let duel = 0; duel < today; duel++) {
        const f = played++ % formats.length;
        byFormat[f] = byFormat[f]! + 1;
        credit({ kind: 'duel', format: formats[f]!, activeMs: 178000, shots: 78, faced: 78 });
      }
      credit({ kind: 'daily', shots: dailyShots, activeMs: 187000 });
      credit({
        kind: 'open',
        shots: options.moderate ? 50 : 100,
        activeMs: 140000,
        ownGoalie: true,
      });
      if (!options.skipDrill)
        credit({
          kind: 'goalie',
          skill: drills[active % 3]!,
          shots: [40, 30, 90][active % 3]!,
          activeMs: 40000,
          quality: options.perfect ? 1 : 2 / 3,
        });
      if (options.speedBonus && active % 3 === 0)
        credit({
          kind: 'bonus',
          challenge: 'speed',
          outcome: 'repeat',
          shots: 30,
          activeMs: 30000,
        });
      if (options.gym)
        credit({ kind: 'gym', exercise: active % 2 ? 'run' : 'barbell', quality: 0.8 });
      active++;
    }
    recent.push(today);
    if (recent.length > 7) recent.shift();
    largestWeek = Math.max(
      largestWeek,
      recent.reduce((a, b) => a + b, 0),
    );
    largestDay = Math.max(largestDay, today);
    largestFormat = Math.max(largestFormat, ...byFormat);
    for (const s of skills) {
      if (!s.maxDay && s.units === 624000) s.maxDay = day;
      s.form = closeAmateurFormDay(s.form, s.load, s.quality);
      s.quality = 0;
      s.load = 0;
    }
    if (day === 180) half = levels();
  }
  expect(played).toBe(monthly * 12);
  expect(monthly).toBeLessThanOrEqual(cap('monthly'));
  expect(largestFormat).toBeLessThanOrEqual(cap('per_format_monthly'));
  expect(largestWeek).toBeLessThanOrEqual(cap('weekly'));
  expect(largestDay).toBeLessThanOrEqual(cap('daily'));
  return {
    monthly,
    options,
    active,
    played,
    half,
    year: levels(),
    maxDay: skills.map((s) => s.maxDay || null),
    form: skills.map((s) => s.form.percent),
  };
}

it('compares progression at legal volumes and checks the independent admin spending model', () => {
  const base = project(130);
  const gym = project(130, { gym: true });
  const noDrill = project(130, { gym: true, skipDrill: true });
  const perfect = project(130, { gym: true, perfect: true });
  const bonus = project(130, { gym: true, speedBonus: true });
  expect(bonus.half[1]).toBeGreaterThan(gym.half[1]!);
  const rows = [
    project(30, { moderate: true }),
    project(60),
    project(90),
    base,
    gym,
    noDrill,
    perfect,
    bonus,
  ];
  expect(gym.maxDay).toEqual([155, 191, 142, 186, 171, 183]);
  expect(gym.year).toEqual([100, 100, 100, 100, 100, 100]);
  expect(base.maxDay[0]).toBe(253);
  expect(gym.half[0]).toBeGreaterThan(base.half[0]!);
  expect(gym.half.slice(3)).toEqual(base.half.slice(3));
  expect(noDrill.half.slice(0, 3)).toEqual(gym.half.slice(0, 3));
  expect(noDrill.half[3]).toBeLessThan(gym.half[3]!);
  expect(perfect.half[3]).toBeGreaterThan(gym.half[3]!);
  const costs = estimateEconomy(initialEconomy()).scenarios.map((s) => ({
    duels: s.duels,
    days: s.days,
    regular: s.regularStars,
    stars: s.tiers.map((t) => t.stars),
    free: s.free.stars,
  }));
  expect(costs).toHaveLength(8);
  expect(costs.find((s) => s.duels === 130 && s.days === 360)).toMatchObject({
    regular: 2640,
    stars: [3098, 15585, 42557],
  });
  for (const first of costs.filter((c) => c.days === 30)) {
    const year = costs.find((c) => c.duels === first.duels && c.days === 360)!;
    expect(year.free).toBe(0);
    year.stars.forEach((v, i) => expect(v).toBeLessThanOrEqual(first.stars[i]! * 12));
  }
  if (process.env.REPORT_CAREER_PACE === '1')
    console.info('Career projection', JSON.stringify({ rows, costs }));
});
