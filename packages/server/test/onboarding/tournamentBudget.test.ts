import { describe, expect, it } from 'vitest';
import { tournamentEstimate } from '../../src/admin/estimateEconomy.js';
import { initialEconomy } from '../../src/progression/economy.js';
import { buildTournamentEconomyPreset } from '../../src/tournament/economyPreset.js';
import { matchWear } from './tournamentBudget.js';

describe('tournament budget', () => {
  it('charges only participating athletes and skips a reused daily result', () => {
    expect(matchWear('solo', true)).toEqual([0, 0, 0, 0, 0]);
    expect(matchWear('solo')).toEqual([90, 280.5, 187000, 0, 0]);
    expect(matchWear('classic')).toEqual([90, 234, 360000, 216, 90]);
    expect(matchWear('express')).toEqual([72, 234, 360000, 216, 72]);
    expect(matchWear('express_plus')).toEqual([102, 312, 480000, 288, 102]);
  });

  it.each([
    [8, 8, 5000, -205500],
    [16, 12, 10000, -125500],
    [16, 16, 10000, -85500],
    [24, 24, 10000, -5500],
    [25, 25, 10000, 4500],
    [32, 32, 12500, 154500],
    [64, 64, 15000, 714500],
  ] as const)(
    'compares the full podium with a limit of %i and %i paid entries',
    (limit, paid, fee, balance) => {
      const preset = buildTournamentEconomyPreset(limit);
      expect(preset.entryFeeCoins).toBe(fee);
      const all = [...preset.regularRewards, ...preset.playoffRewards];
      expect(all.reduce((sum, r) => sum + r.coins, 0)).toBe(189000);
      expect(all.reduce((sum, r) => sum + r.stars, 0)).toBe(1130);
      expect(preset.payoutValueCoins).toBe(245500);
      expect(paid * preset.entryFeeCoins - preset.payoutValueCoins).toBe(balance);
      expect(preset.sinkValueCoins).toBe(balance + (limit - paid) * fee);
    },
  );

  it('preserves the historical estimate with one entry fee across both stages for all three series lengths', () => {
    const model = initialEconomy();
    model.tour.fullPath = false;
    model.tour.cover = [150, 80, 50];
    model.tour.fee = buildTournamentEconomyPreset(16).entryFeeCoins;
    const plans = tournamentEstimate(model);
    expect(plans.map((p) => [p.length, p.coins, p.stars])).toEqual([
      [3, 88700, 273],
      [4, 102100, 273],
      [5, 115600, 273],
    ]);
    for (const plan of plans) {
      expect(plan.stages.map((s) => s.cost - s.wear)).toEqual([10000, 0]);
      expect(plan.stages.map((s) => s.games)).toEqual([13, 3 * plan.length]);
    }
    expect(plans[1]!.stages.map((s) => s.prizes[0])).toEqual([
      { stars: 40, coins: 30900, coverage: 150 },
      { stars: 50, coins: 25200, coverage: 150 },
    ]);
    model.tour.daily = true;
    tournamentEstimate(model).forEach((plan, i) => {
      expect(plan.stages[0]).toMatchObject({ wear: 0, cost: 10000 });
      expect(plan.stages[1]).toEqual(plans[i]!.stages[1]);
    });
  });
});
