import { describe, expect, it } from 'vitest';
import { BAR_DEFINITIONS } from '../../src/achievements/barCatalog.js';
import { careerBarCatalog } from '../../src/achievements/careerBarCatalog.js';
import { chooseStake, ochkoPayout } from '../../src/bar/games/ochkoEconomy.js';
import { defaultVisitorSettings as settings } from '../../src/bar/visitorRules.js';

const card = settings.products.find((p) => p.kind === 'card')!;
const packs = settings.products.filter((p) => p.kind === 'messages');

// Allow surplus messages to carry over. Buy whole packs only.
function minimumCost(messages: number, currency: 'stars' | 'coins') {
  const cost = [0];
  for (let n = 1; n <= messages; n++) {
    cost[n] = Math.min(...packs.map((p) => p[currency] + cost[Math.max(0, n - p.amount)]!));
  }
  return cost[messages]!;
}

function rewards(catalog: typeof BAR_DEFINITIONS, id: string, value: number) {
  return (
    catalog
      .find((d) => d.id === id)
      ?.levels.filter((l) => l.target <= value)
      .reduce((sum, l) => sum + l.stars, 0) ?? 0
  );
}

describe('visitor card economics over thirty daily allowances', () => {
  it('compares the marginal profit to using both free matches with Grigory', () => {
    const stake = chooseStake(3, 0.99);
    const gain = ochkoPayout(stake, 0) - stake;
    const free = settings.freeGames * settings.cardDays;
    const paid = settings.cardGames * settings.cardDays;
    expect([free, paid, gain]).toEqual([60, 150, 3]);
    expect(paid * gain - card.stars).toBe(150);
    const difference = (paid - free) * gain - card.stars;
    expect(difference).toBe(-30);
    // Only the win milestones and the first membership reward, excluding situational feats.
    const extra = (catalog: typeof BAR_DEFINITIONS) =>
      rewards(catalog, 'bar-20-character', paid) -
      rewards(catalog, 'bar-20-character', free) +
      rewards(catalog, 'bar-54-social', 1);
    expect(extra(BAR_DEFINITIONS)).toBe(60);
    expect(extra(careerBarCatalog())).toBe(0);
  });

  it.each(['stars', 'coins'] as const)('compares the minimum pack spend in %s', (currency) => {
    const full = settings.cardDays * (settings.cardMessages - settings.freeMessages);
    expect(minimumCost(230, currency)).toBeLessThan(card[currency]);
    expect(minimumCost(231, currency)).toBeGreaterThan(card[currency]);
    expect(minimumCost(240, currency)).toBe(currency === 'stars' ? 310 : 15500);
    expect(minimumCost(full, currency)).toBe(currency === 'stars' ? 1440 : 72000);
    // One busy day uses only one daily allowance, even with unused days left.
    const overflow = 250 - settings.cardMessages;
    expect(card[currency] + minimumCost(overflow, currency)).toBeGreaterThan(
      minimumCost(250 - settings.freeMessages, currency),
    );
  });

  it('separates visits, online play and character rewards from recurring income', () => {
    const draft = careerBarCatalog();
    const total = (catalog: typeof BAR_DEFINITIONS, mode: string) =>
      catalog
        .filter((d) => d.mode === mode)
        .flatMap((d) => d.levels)
        .reduce((sum, l) => sum + l.stars, 0);
    for (const [mode, original, proposed] of [
      ['online', 5071, 3123],
      ['character', 5099, 0],
      ['social', 419, 124],
    ] as const) {
      expect(total(BAR_DEFINITIONS, mode)).toBe(original);
      expect(total(draft, mode)).toBe(proposed);
    }
    expect(rewards(BAR_DEFINITIONS, 'bar-44-social', 30)).toBe(17);
    expect(rewards(draft, 'bar-44-social', 30)).toBe(4);
  });
});
