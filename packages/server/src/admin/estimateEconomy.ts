import { awardAt, scopes } from '../duel/amateur/funds.js';
import { slots, type Gear, type Economy } from '../progression/economy.js';

// Model quantities use minutes for food and lane widths for skating distance.
function need(shots: number, seconds: number, faced = 0, keeperSeconds = 0) {
  return [
    shots,
    seconds * 1.7,
    ((seconds * 0.85) / 0.75 + keeperSeconds) / 60,
    keeperSeconds * 1.5,
    faced,
  ];
}
function demand(n: number) {
  const rows = [
    need(n * 78.367, n * 177.55, n * 78.194, n * 177.907),
    need(2700, 2700 * 2.0804),
    need(900, 900 * 0.9741),
    need(300, 300 * 1.3981, 300, 300 * 1.3981),
    need(0, 0, 90, 96),
  ];
  return slots.map((_, i) => rows.reduce((sum, row) => sum + row[i]!, 0));
}

function budget(gear: Gear, n: number, months: number, tier: number | null) {
  const volume = demand(n);
  let stars = 0,
    coins = 0,
    club = 0,
    missingFood = 0,
    orders = 0;
  for (const [i, slot] of slots.entries()) {
    const item = tier === null ? null : gear[slot][tier]!;
    const units = volume[i]! * months;
    // No purchases starts with the actual starter gift, not a configurable shop order.
    if (!item?.available) {
      const left = Math.max(0, units - (tier === null ? [1800, 7200, 120, 6000, 2400][i]! : 0));
      if (slot === 'nutrition') missingFood = Math.ceil(left);
      else if (left > 0) club++;
      continue;
    }
    const qty = Math.ceil(units / item.resource - 1e-10);
    orders += qty;
    stars += qty * item.stars;
    coins += qty * item.coins;
  }
  return { stars, coins, orders, club, missingFood };
}
export function estimateEconomy({ gear, funds, tour }: Economy) {
  return {
    tournament: tournamentEstimate({ gear, funds, tour }),
    scenarios: [30, 60, 90, 130].flatMap((n) =>
      [1, 12].map((months) => ({
        duels: n,
        days: months * 30,
        regularStars: (90 + n) * months,
        adminStars: 0,
        testStars: 0,
        free: budget(gear, n, months, null),
        tiers: [0, 1, 2].map((t) => budget(gear, n, months, t)),
      })),
    ),
    funds: scopes.map((scope) => ({
      scope,
      half: awardAt(funds[scope], 1, Math.floor(funds[scope].target / 2)),
    })),
  };
}

// Value of equipment used in a game, not a second order for whole items.
function unitCost(gear: Gear, shots: number, duel: boolean, tier: number) {
  const seconds = shots * (duel ? 177.55 / 78.367 : 2.0804);
  const volume = need(shots, seconds, duel ? shots : 0, duel ? seconds : 0);
  let coins = 0,
    stars = 0;
  for (const [i, key] of slots.entries()) {
    const item = gear[key][tier]!;
    coins += (volume[i]! * item.coins) / item.resource;
    stars += (volume[i]! * item.stars) / item.resource;
  }
  return { coins, stars, rate: coins / stars };
}

export function tournamentEstimate({ gear, tour: t }: Economy) {
  const regular = [0, 1, 2].map((tier) => unitCost(gear, t.shots, t.headToHead, tier)),
    playoff = [0, 1, 2].map((tier) => unitCost(gear, t.playShots, true, tier));
  return [t.wins, Math.round((3 * t.wins - 1) / 2), 2 * t.wins - 1].map((length) => {
    // A single published payout must also work for the last qualifying seed.
    const qualifyingRank = 2 ** t.rounds;
    let prior = { coins: 0, stars: 0 };
    const pathWear = { coins: 0, stars: 0 };
    const stages = (['regular', 'playoff'] as const).map((key) => {
      const first = key === 'regular';
      const games = first ? t.days : length * t.rounds;
      const prices = first ? regular : playoff;
      const price = prices[2]!;
      const charged = first && t.daily ? 0 : games;
      const tiers = prices.map(({ coins, stars }) => ({
        coins: coins * charged,
        stars: stars * charged,
      }));
      const wear = tiers[2]!.coins;
      pathWear.coins += wear;
      pathWear.stars += tiers[2]!.stars;
      const cost = wear + (first ? t.fee : 0);
      const places = first ? t.participantLimit : t.rounds === 1 ? 2 : t.bronze ? 4 : 3;
      const prizes = t[key].slice(0, places).map((stars, i) => {
        if (t.fullPath) {
          const total = t.fee + pathWear.coins;
          const target = ((t.cover[i] ?? 0) * total) / 100;
          // Even surplus stars cannot replace the entry fee.
          const value = pathWear.stars
            ? pathWear.coins * Math.min(1, (stars + prior.stars) / pathWear.stars)
            : 0;
          const gap = target - value - prior.coins;
          const coins = Math.max(0, Math.ceil(gap / 100 - 1e-8) * 100);
          const coverage = total ? Math.round(((coins + prior.coins + value) * 100) / total) : null;
          return { stars, coins, coverage };
        }
        // Unchecked drafts saved before full-path budgeting retain the original arithmetic.
        const gap = ((t.cover[i] ?? 0) * cost) / 100 - stars * price.rate;
        const coins = Math.max(0, Math.round(gap / 100) * 100);
        return {
          stars,
          coins,
          coverage: cost ? Math.round(((coins + stars * price.rate) * 100) / cost) : null,
        };
      });
      if (first) prior = prizes[qualifyingRank - 1] ?? prior;
      return { key, games, tiers, wear: Math.round(wear), cost: Math.round(cost), prizes };
    });
    const all = stages.flatMap((stage) => stage.prizes);
    return {
      length,
      stages,
      coins: all.reduce((sum, r) => sum + r.coins, 0),
      stars: all.reduce((sum, r) => sum + r.stars, 0),
    };
  });
}
