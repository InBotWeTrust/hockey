import { describe, expect, it } from 'vitest';
import { initialEconomy, economySchema } from '../../src/progression/economy.js';
import { tournamentEstimate } from '../../src/admin/estimateEconomy.js';

describe('tournament finances', () => {
  it('accounts for the bracket, caps rewards and charges both athletes in head to head games', () => {
    const cfg = initialEconomy();
    Object.assign(cfg.tour, { participantLimit: 4, rounds: 1, fee: 10000 });
    const result = tournamentEstimate(cfg)[1]!;
    expect(result.stages.map((s) => s.prizes.length)).toEqual([4, 2]);
    expect(result.stars).toBe(200);
    expect(result.stages[0]!.cost).toBe(22414);
    expect(result.stages[0]!.tiers).toHaveLength(3);
    expect(result.stages[0]!.tiers[2]!.coins).toBeCloseTo(12414, 0);
    cfg.tour.headToHead = true;
    expect(tournamentEstimate(cfg)[1]!.stages[0]!.wear).toBeGreaterThan(result.stages[0]!.wear);
  });
  it('supports historical configs and rejects impossible projections', () => {
    const cfg = initialEconomy();
    const legacy = JSON.parse(JSON.stringify(cfg));
    delete legacy.tour.participantLimit;
    delete legacy.tour.headToHead;
    expect(economySchema.parse(legacy).tour).toMatchObject({
      participantLimit: 16,
      headToHead: false,
    });
    for (const participantLimit of [1, 4, 10001, 15.5]) {
      expect(
        economySchema.safeParse({ ...cfg, tour: { ...cfg.tour, participantLimit } }).success,
      ).toBe(false);
    }
    cfg.tour.headToHead = true;
    cfg.tour.daily = true;
    expect(economySchema.safeParse(cfg).success).toBe(false);
  });
  it('skips all repeat wear without losing the one entry fee', () => {
    const cfg = initialEconomy();
    cfg.tour.daily = true;
    cfg.tour.fee = 5000;
    for (const plan of tournamentEstimate(cfg)) {
      expect(plan.stages[0]!.tiers).toEqual(Array(3).fill({ coins: 0, stars: 0 }));
      expect(plan.stages[0]!.cost).toBe(5000);
      expect(plan.stages[1]!.tiers.every((t) => t.stars > 0)).toBe(true);
    }
  });
});
