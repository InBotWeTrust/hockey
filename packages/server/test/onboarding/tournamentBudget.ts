import { amateurWear } from '@hockey/game-core';
import { expect } from 'vitest';
import { tournamentEstimate } from '../../src/admin/estimateEconomy.js';
import { initialEconomy } from '../../src/progression/economy.js';
import { movementFor } from '../../src/progression/wear.js';
import { buildTournamentEconomyPreset } from '../../src/tournament/economyPreset.js';
import { projectBudget, type Input } from './monthBudget.js';

const preset = buildTournamentEconomyPreset(16);
const model = initialEconomy();
model.tour.fee = preset.entryFeeCoins;
const regularDays = model.tour.days;
const formats = {
  solo: [90, 187, 0.75],
  classic: [90, 180, 0.65],
  express: [72, 180, 0.65],
  express_plus: [102, 240, 0.65],
} as const;
type Format = keyof typeof formats;

// Symmetric duel, both athletes fed. A standalone season game only uses skater gear.
export function matchWear(format: Format, reusedDaily = false) {
  const [shots, seconds, hz] = formats[format];
  const activeMs = seconds * 1000;
  const solo = format === 'solo';
  const w = amateurWear(
    { kind: 'tournament', shots, faced: solo ? 0 : shots, activeMs, reusedDaily },
    movementFor(activeMs, hz, solo ? 0 : 0.6),
    'both',
  );
  return [
    w.stick,
    w.skates,
    w.playerNutritionMs + (solo ? 0 : w.goalieNutritionMs),
    w.goalieSkates,
    w.protection,
  ];
}

function value(items: Input['items'], demand: number[]) {
  return items.reduce(
    (sum, item, i) => {
      const share = demand[i]! / item.chargesPerPurchase;
      return {
        stars: sum.stars + item.starPrice * share,
        coins: sum.coins + item.currencyPrice * share,
      };
    },
    { stars: 0, coins: 0 },
  );
}

// Compare the same ordinary month with an additional tournament. The player
// finishes outside the regular podium, so no regular prize finances the playoffs.
export function checkTournament(input: Input) {
  const { tier, items, rules } = input;
  const baseline = { ...input, prize: { rank: 99, total: { coins: 0, stars: 0, experience: 0 } } };
  const run = (games: Format[], fee: number) => {
    const extra = games.map((f) => matchWear(f));
    const month = projectBudget(baseline, rules.packs, 'draft', [{ fee, extra }])[0]!;
    const demand = items.map((_, i) => extra.reduce((n, w) => n + w[i]!, 0));
    const wear = value(items, demand);
    return {
      stars: +wear.stars.toFixed(2),
      coins: Math.round(wear.coins),
      cost: month.cost,
      rub: month.bought.rub,
      paid: month.paid,
    };
  };
  const base = run([], 0);
  const rows = [];
  const recommendations = tournamentEstimate(model);
  const solo = Array<Format>(regularDays).fill('solo');
  const circle = Array<Format>(15).fill('classic');
  for (const [name, regular, rounds, length] of [
    ['regular', solo, 0, 0],
    ['quarter', solo, 1, 4],
    ['short', solo, 3, 3],
    ['middle', solo, 3, 4],
    ['long', solo, 3, 5],
    ['roundRobin', circle, 3, 4],
  ] as const) {
    const games = [...regular, ...Array<Format>(rounds * length).fill('classic')];
    const row = run(games, preset.entryFeeCoins);
    expect(row.cost).toBeGreaterThanOrEqual(base.cost);
    expect(row.rub).toBeGreaterThanOrEqual(base.rub);
    rows.push({ name, ...row, extraStars: row.cost - base.cost, extraRub: row.rub - base.rub });
  }
  const byFormat = Object.fromEntries(
    (Object.keys(formats) as Format[]).map((f) => [f, value(items, matchWear(f))]),
  );
  const unit = byFormat.classic!;
  // For mixed prizes, apply the stars to worn gear first. The fee is coin-only.
  const [regular, playoff] = recommendations.find((p) => p.length === 4)!.stages;
  const expense = byFormat.solo!.coins * regularDays + unit.coins * playoff!.games;
  const wearStars = byFormat.solo!.stars * regularDays + unit.stars * playoff!.games;
  function coverage(stars: number, coins: number) {
    const due = preset.entryFeeCoins + expense * Math.max(0, 1 - stars / wearStars);
    return { coinsNeeded: Math.ceil(due), gap: Math.ceil(due - coins) };
  }
  const prizes = preset.playoffRewards.map(({ place, stars, coins }) => ({
    place,
    ...coverage(stars, coins),
  }));
  // The estimate pays eight regular places. Include that award even for the last qualifier.
  const eighth = regular!.prizes[7]!;
  const winner = playoff!.prizes[0]!;
  const lastQualifier = coverage(eighth.stars + winner.stars, eighth.coins + winner.coins);
  if (tier === 2) expect(lastQualifier.gap).toBe(11620);
  expect(base.rub).toBe([0, 1297, 3587][tier]);
  expect(rows.map((r) => r.extraRub)).toEqual(
    [
      [298, 298, 298, 298, 298, 298],
      [193, 193, 342, 491, 640, 640],
      [801, 801, 801, 893, 893, 1191],
    ][tier],
  );
  expect(rows.find((r) => r.name === 'middle')).toMatchObject({
    stars: [31.83, 159.75, 435.2][tier],
    coins: [25161, 22171, 30539][tier],
  });
  expect(prizes.map((p) => Math.max(0, p.gap))).toEqual(
    [
      [0, 0, 0, 6000],
      [0, 0, 0, 17069],
      [0, 0, 12119, 30925],
    ][tier],
  );
  const first = (id: string) => rules.stages.get(id)![0]!;
  const podium = ['regular-season-champion', 'playoff-semifinal', 'playoff-final', 'tournament-cup']
    .map(first)
    .reduce((a, r) => ({ stars: a.stars + r.stars, coins: a.coins + r.coins }), {
      stars: 0,
      coins: 0,
    });
  expect(podium).toEqual({ stars: 275, coins: 7500 });
  console.log(
    'TOURBUDGET',
    JSON.stringify({ tier, base, rows, byFormat, prizes, lastQualifier, podium }),
  );
  if (tier === 2) console.log('TOURCALC', JSON.stringify(recommendations));
}
