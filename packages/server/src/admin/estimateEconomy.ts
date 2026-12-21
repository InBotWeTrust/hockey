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
export function estimateEconomy({ gear, funds }: Economy) {
  return {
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
