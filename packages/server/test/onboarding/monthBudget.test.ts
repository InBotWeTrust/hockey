import { describe, expect, it } from 'vitest';
import { payment, topUp } from './monthBudget.js';

const item = (starPrice: number, currencyPrice: number) => ({ starPrice, currencyPrice });

describe('monthly funding without borrowing from future rewards', () => {
  it('only spends earnings on later days', () => {
    const gear = item(8, 6490);
    expect(
      payment(
        [
          { items: [gear], income: 8 },
          { items: [gear], income: 0 },
        ],
        0,
      ),
    ).toEqual({ stars: 8, coins: 6490 });
  });

  it('can save stars for a later item and chooses one currency per purchase', () => {
    expect(
      payment(
        [
          { items: [item(6, 100)], income: 1 },
          { items: [item(7, 300)], income: 0 },
        ],
        6,
      ),
    ).toEqual({ stars: 7, coins: 100 });
  });

  it('matches exhaustive item combinations with a mid-month credit', () => {
    const items = [item(8, 6490), item(9, 7490), item(4, 3490), item(8, 6000)];
    for (let start = 0; start <= 30; start++) {
      const expected = [];
      for (let mask = 0; mask < 16; mask++) {
        let stars = 0,
          coins = 0,
          valid = true;
        for (const [i, p] of items.entries()) {
          if (mask & (1 << i)) stars += p.starPrice;
          else coins += p.currencyPrice;
          if (stars > start + (i >= 2 ? 5 : 0)) valid = false;
        }
        if (valid) expected.push({ stars, coins });
      }
      const best = expected.sort((a, b) => a.coins - b.coins || a.stars - b.stars)[0];
      expect(
        payment(
          [
            { items: items.slice(0, 2), income: 5 },
            { items: items.slice(2), income: 0 },
          ],
          start,
        ),
      ).toEqual(best);
    }
  });

  it('covers the shortfall with whole packs, retains change and skips a covered order', () => {
    const packs = [
      { coins: 7450, rub: 149 },
      { coins: 16000, rub: 299 },
      { coins: 40000, rub: 699 },
    ];
    expect(topUp(-100, packs)).toEqual({ coins: 0, rub: 0 });
    expect(topUp(0, packs)).toEqual({ coins: 0, rub: 0 });
    expect(topUp(14900, packs)).toEqual({ coins: 14900, rub: 298 });
    expect(topUp(14901, packs)).toEqual({ coins: 16000, rub: 299 });
    expect(topUp(71080, packs)).toEqual({ coins: 72000, rub: 1297 });
  });
});
