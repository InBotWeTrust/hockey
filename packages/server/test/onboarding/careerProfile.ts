import type { Pool } from 'pg';
import type { careerCatalog } from '../../src/progression/catalog.js';
import { readCareer } from '../../src/progression/career.js';
import { slots } from '../../src/progression/economy.js';
type Slot = (typeof slots)[number];
type Product = { id: string; starPrice: number; currencyPrice: number; catalogVersion: number };
export type Setup = {
  user: string;
  buy: (offer: Product, currency: 'stars' | 'coins') => Promise<void>;
  equip: (fields: object) => Promise<void>;
};
export const profiles = [
  { rarity: 'common', days: 20, matches: 30, wins: 12, units: 0, xp: 55 },
  { rarity: 'rare', days: 30, matches: 90, wins: 45, units: 187200, xp: 1000 },
  { rarity: 'legendary', days: 30, matches: 130, wins: 91, units: 624000, xp: 2200 },
] as const;
export const budget = 10000;
const fields = [
  'stickItemId',
  'skatesItemId',
  'nutritionItemId',
  'goalieSkatesItemId',
  'goalieProtectionItemId',
];

export async function prepareProfile(
  pool: Pool,
  tier: number,
  { user, buy, equip }: Setup,
  catalog: Awaited<ReturnType<typeof careerCatalog>>,
) {
  const p = profiles[tier]!;
  // A spending float keeps higher tiers purchasable. It is never counted as income.
  await pool.query('update users set xp=$2, experience=$3, display_name=$4 where id=$1', [
    user,
    budget,
    p.xp,
    p.rarity,
  ]);
  const initial = (await readCareer(pool, user))!;
  for (const athlete of [initial.player, initial.goalie!]) {
    for (const skill of athlete.skills) {
      skill.units = p.units;
      skill.form = { ...skill.form, percent: tier === 0 ? 80 : 100 };
    }
  }
  await pool.query('update amateur_career set player=$2,goalie=$3 where user_id=$1', [
    user,
    initial.player,
    initial.goalie,
  ]);
  const offer = (slot: Slot) =>
    catalog.find((item) => item.rarity === p.rarity && item.kind === slot)!;
  const purchases = [0, 0, 0, 0, 0];
  const left = slots.map((s) => offer(s).chargesPerPurchase);
  const gear: Record<string, string> = {};
  const purchase = async (i: number) => {
    const item = offer(slots[i]!);
    await buy(item, 'stars');
    purchases[i] = purchases[i]! + 1;
  };
  for (const [i, slot] of slots.entries()) {
    if (tier) await purchase(i);
    const row = (
      await pool.query(
        'select id from user_inventory_instance where user_id=$1 and inventory_item_id=$2',
        [user, offer(slot).id],
      )
    ).rows[0];
    gear[fields[i]!] = row.id;
  }
  await equip({
    ...gear,
    nutritionFor: 'both',
    replacementRules: Object.fromEntries(slots.map((s) => [s, 'same'])),
  });

  return { purchase, offer, purchases, left, gear };
}
