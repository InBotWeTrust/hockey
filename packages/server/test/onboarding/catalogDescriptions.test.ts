import { expect, it } from 'vitest';
import { catalogForRevision } from '../../src/progression/catalog.js';
import { initialEconomy, slots } from '../../src/progression/economy.js';

const rows = [...slots, 'recovery'].flatMap((kind) =>
  ['common', 'rare', 'legendary'].map((rarity) => ({ kind, rarity, id: kind + rarity })),
);
const db = { query: async () => ({ rows }) } as unknown as Parameters<typeof catalogForRevision>[0];
it('explains all 16 purchases consistently before and after publishing defaults', async () => {
  const base = await catalogForRevision(db, undefined);
  const published = await catalogForRevision(db, { version: 2, gear: initialEconomy().gear });
  expect(base).toHaveLength(16);
  expect(published).toEqual(base.map((x) => ({ ...x, catalogVersion: 2 })));
  for (const item of base) {
    expect(item.description).not.toMatch(/допуск|ширин[аы].*\d|0[.,]5/i);
    if (item.kind === 'goalie_protection') expect(item.description).toMatch(/общий запас/i);
    if (item.kind === 'nutrition') expect(item.description).toContain('раздевалке');
  }
});
it('uses configured effects and Russian decimals in the shop', async () => {
  const { gear } = initialEconomy();
  gear.stick[1]!.bonus = 22.5;
  gear.nutrition[2]!.bonus = 8;
  gear.goalie_skates[2]!.bonus = 1;
  const items = await catalogForRevision(db, { version: 3, gear });
  const detail = (id: string) => items.find((i) => i.id === id)!.description;
  expect(detail('stickrare')).toContain('22,5%');
  expect(detail('nutritionlegendary')).toContain('8%');
  expect(detail('goalie_skateslegendary')).not.toContain('сохраняет');
});
