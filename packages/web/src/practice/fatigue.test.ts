import { expect, it } from 'vitest';
import type { InventoryState } from '../api/inventory';
import { build, defaults } from './drills';
import { openForecast, drillForecast } from './fatigue';

it('compares keeper pace over the same six accessible gates', () => {
  const forecast = (level: number) => drillForecast(
    build('speed', { ...defaults, exercise: 1, laps: 1 }, level), 'course', 0,
  );
  expect(forecast(0).activeMs).toBeGreaterThan(forecast(100).activeMs);
  expect(forecast(0).rows[0]!.after).toBeGreaterThan(forecast(100).rows[0]!.after);
});

const athlete = { levels: [20, 25, 30], forms: [80, 80, 80], fatigue: 0 };
it('credits only pauses between open shots to both athletes', () => {
  const rookie = { ...athlete, levels: [0,0,0] };
  for (const n of [1, 2, 20]) {
    const forecast = openForecast(n, 0, 0, rookie, rookie);
    for (const row of forecast.rows)
      expect(row.after).toBeCloseTo(n * (row.name === 'Вратарь' ? 0.03 : 0.02) - (n - 1) * 6 / 3600, 7);
  }
});

it.each([100, 101, 102, 500])('forecasts all %i shots in a legacy open session', remaining => {
  const quote = openForecast(remaining, 0, 0, athlete, athlete);
  expect(quote.activeMs).toBe(remaining * 3000);
  for (const row of quote.rows)
    expect(row.after).toBeCloseTo(remaining * 0.3715 * (row.name === 'Вратарь' ? 1.5 : 1) / 20 - (remaining - 1) * 6.475 / 3600, 7);
});

it('does not simulate a second daily allowance on return to a long session', () => {
  const rookie = { ...athlete, levels: [0,0,0] };
  const { rows } = openForecast(400, 100, 300000, rookie);
  expect(rows[0]!.after).toBeCloseTo(400 * 0.02 - 399 * 6 / 3600, 7);
});

function stock(ms = 12000) {
  return {
    items: { skates: [], nutrition: [
      { id: 'elite', rarity: 'epic', chargesAvailable: ms },
      { id: 'basic', rarity: 'common', chargesAvailable: 6000 },
    ] },
    preferences: { nutritionFor: 'both', replacementRules: {} },
    equipped: { nutritionItemId: 'elite' },
  } as unknown as InventoryState;
}

it('matches a full open session including endurance gains at display precision', () => {
  const rookie = { ...athlete, levels: [0,0,0] };
  const rows = openForecast(100, 0, 0, rookie, rookie).rows;
  expect(rows[0]!.after.toFixed(2)).toBe('1.83');
  expect(rows[1]!.after).toBeCloseTo(3 - 99 * 6 / 3600, 9);
  expect(rows[0]!.after).toBeLessThan(rows[1]!.after);
  const extra = openForecast(100, 100, 325600, rookie, rookie);
  expect(extra.rows.map(row => row.after.toFixed(2))).toEqual(['2.01', '3.09']);
});

const rest = 19 * 6.475 / 3600;
it.each(['player', 'goalie', 'both', 'none'] as const)('forecasts one minute with nutrition for %s', nutritionFor => {
  const { rows } = openForecast(20, 0, 0, athlete, athlete, stock(), { nutritionFor });
  for (const [i, role] of ['player', 'goalie'].entries()) {
    expect(rows[i]!.after + rest).toBeCloseTo((nutritionFor === role || nutritionFor === 'both' ? 0.338065 : 0.3715) * (i ? 1.5 : 1), 7);
  }
});

it('shares scarce nutrition, respects overrides, replacement eligibility and configured percentages', () => {
  const inventory = stock(6000);
  const gear = { replacementRules: { nutrition: 'best' as const } };
  const full = () => openForecast(20, 0, 0, athlete, athlete, inventory, gear).rows;
  for (const row of openForecast(20, 0, 0, athlete, athlete, inventory).rows)
    expect(row.after + rest).toBeCloseTo(0.3715 * 0.955 * (row.name === 'Вратарь' ? 1.5 : 1), 7);
  for (const row of full()) expect(row.after + rest).toBeCloseTo(0.3715 * 0.94 * (row.name === 'Вратарь' ? 1.5 : 1), 7);
  inventory.replacementAllowed = { nutrition: [false, true, true] };
  inventory.nutritionBonuses = [1, 2, 4];
  expect(full()[0]!.after + rest).toBeCloseTo(0.3715 * 0.98, 7);
  expect(openForecast(20, 0, 0, athlete, undefined, inventory).rows[0]!.after + rest).toBeCloseTo(0.3715 * 0.96, 7);
  expect(openForecast(20, 0, 0, athlete, undefined, inventory, {nutritionItemId:null}).rows[0]!.after + rest).toBeCloseTo(0.3715, 7);
  expect(inventory.items.nutrition[0]!.chargesAvailable).toBe(6000);
});

it('feeds only the goalie during a goalie drill, including a temporary selection', () => {
  const plan = build('endurance', { ...defaults, seconds: 60, series: 1 });
  const inventory = stock(6000);
  inventory.equipped.nutritionItemId = null;
  expect(drillForecast(plan, '', 0, inventory, {nutritionItemId:'elite'}).rows[0]!.after).toBeCloseTo(0.67613, 7);
  expect(drillForecast(plan, '', 0, inventory, {nutritionItemId:'elite', nutritionFor:'player'}).rows[0]!.after).toBeCloseTo(0.743, 7);
});

it('estimates a full timed run when the slalom is too difficult', () => {
  const hard = { ...defaults, route: 2, exercise: 1, gap: 2, laps: 3, shooters: 5, puck: 2, shots: 30 };
  const partial = build('speed', hard, 0);
  expect(drillForecast(partial,'route',0).activeMs).toBe(partial.limit.slalomMs);
  const defense = build('defense', hard, 0, 0);
  const full = build('defense', hard, 100, 100);
  expect(drillForecast(defense,'route',0).activeMs).toBe(drillForecast(full,'route',0).activeMs);
});

it('charges more for faster shots and extra shooters despite shorter training time', () => {
  const load = (puck: number, shooters: number) => drillForecast(
    build('defense', { ...defaults, puck, shooters }), 'route', 0,
  ).rows[0]!.after;
  for (const speed of [0, 1, 2]) {
    for (const count of [2, 3, 4, 5]) {
      if (speed) expect(load(speed, count)).toBeGreaterThan(load(speed - 1, count));
      if (count > 2) expect(load(speed, count)).toBeGreaterThan(load(speed, count - 1));
    }
  }
});
