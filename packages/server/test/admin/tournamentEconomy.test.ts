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

describe('full tournament path', () => {
  it('covers the last qualifier with one fixed payout, rounded up for each series length', () => {
    const cfg = initialEconomy();
    cfg.tour.fee = 10000;
    const plans = tournamentEstimate(cfg);
    expect(plans.map((p) => [p.length, p.coins, p.stars])).toEqual([
      [3, 95200, 273],
      [4, 104100, 273],
      [5, 112900, 273],
    ]);
    expect(cfg.tour.cover).toEqual([100, 55, 30]);
    expect(cfg.tour.fullPath).toBe(true);
    for (const plan of plans) {
      const [r, p] = plan.stages;
      expect(r!.prizes.slice(0, 3).map((a) => a.coins)).toEqual([19800, 10400, 5100]);
      const coins = r!.tiers[2]!.coins + p!.tiers[2]!.coins;
      const stars = r!.tiers[2]!.stars + p!.tiers[2]!.stars;
      const prior = r!.prizes[7]!;
      p!.prizes.slice(0, 3).forEach((a, i) => {
        const covered = a.coins + prior.coins + ((a.stars + prior.stars) * coins) / stars;
        const target = ((coins + 10000) * cfg.tour.cover[i]!) / 100;
        expect(covered).toBeGreaterThanOrEqual(target);
        expect(covered - target).toBeLessThan(100);
      });
    }
    expect(plans[2]!.stages[1]!.prizes.map((a) => a.coins)).toEqual([42700, 22900, 12000, 0]);
  });
  it('credits the last seed even when it receives coins, or no regular prize at all', () => {
    const cfg = initialEconomy();
    Object.assign(cfg.tour, { rounds: 1, fee: 10000, daily: true, playoff: [100000, 35, 25, 15] });
    const [regular, playoff] = tournamentEstimate(cfg)[2]!.stages;
    expect(regular!.prizes.slice(0, 3).map((p) => p.coins)).toEqual([10000, 5500, 3000]);
    expect(playoff!.prizes[0]).toMatchObject({ coins: 4500, coverage: 100 });
    cfg.tour.rounds = 4;
    expect(tournamentEstimate(cfg)[2]!.stages[1]!.prizes[0]!.coins).toBe(10000);
    cfg.tour.fee = 0;
    const free = tournamentEstimate(cfg)[2]!;
    expect(free.stages[0]!.prizes[0]).toMatchObject({ coins: 0, coverage: null });
    expect(free.stages[1]!.prizes[0]).toMatchObject({ coins: 0, coverage: 100 });
  });
  it('keeps existing stage-based drafts and rejects invalid calculation modes', () => {
    const cfg = initialEconomy();
    const tour = { ...cfg.tour, fee: 10000, cover: [150, 80, 50], fullPath: undefined };
    const legacy = economySchema.parse({ ...cfg, tour });
    expect(tournamentEstimate(legacy)[1]!.coins).toBe(102100);
    expect(economySchema.safeParse({ ...cfg, tour: { ...tour, fullPath: 'true' } }).success).toBe(
      false,
    );
  });
});
