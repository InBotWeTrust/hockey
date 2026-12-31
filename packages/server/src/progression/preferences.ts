import { z } from 'zod';
import type { PoolClient } from 'pg';
import { AppError } from '../plugins/errors.js';

const rule = z.enum(['off', 'same', 'sameOrLower', 'best']).optional();
export const preferenceSchema = z
  .object({
    replacementRules: z
      .object({
        stick: rule,
        skates: rule,
        nutrition: rule,
        goalie_skates: rule,
        goalie_protection: rule,
      })
      .strict()
      .optional(),
    nutritionFor: z.enum(['none', 'player', 'goalie', 'both']).optional(),
  })
  .strict();
type Patch = z.infer<typeof preferenceSchema>;
export type Preferences = { [K in keyof Patch]-?: NonNullable<Patch[K]> };
export const matchOptions = preferenceSchema.extend({
  goalie_skates: z.string().uuid().nullable().optional(),
  goalie_protection: z.string().uuid().nullable().optional(),
});

export async function savePreferences(
  client: PoolClient,
  userId: string,
  patch: z.infer<typeof preferenceSchema>,
) {
  const { replacementRules: rules = {}, nutritionFor: food } = patch;
  const needsGoalie =
    rules.goalie_skates !== undefined ||
    rules.goalie_protection !== undefined ||
    food === 'goalie' ||
    food === 'both';
  const result = await client.query(
    `update amateur_career set replacement_rules=replacement_rules || $2::jsonb,
 nutrition_for=coalesce($3,nutrition_for)
 where user_id=$1 and version=1 and (not $4 or goalie_id is not null)`,
    [userId, rules, food, needsGoalie],
  );
  if (!result.rowCount) throw new AppError('forbidden', 'Настройки пока недоступны.', 403);
}

export async function matchPlan(
  client: PoolClient,
  userId: string,
  options: z.infer<typeof matchOptions> | undefined,
  items: { kind: string; instanceId: string | null; resourceAvailable: number }[],
) {
  const row = (
    await client.query<
      Preferences & { goalie_skates: string | null; goalie_protection: string | null }
    >(
      `select c.replacement_rules as "replacementRules", c.nutrition_for as "nutritionFor",
 e.equipped_goalie_skates_instance_id as goalie_skates,e.equipped_goalie_protection_instance_id as goalie_protection
 from amateur_career c left join user_equipment e using(user_id) where c.user_id=$1 and c.version=1`,
      [userId],
    )
  ).rows[0];
  if (!row) {
    if (options) throw new AppError('forbidden', 'Настройки пока недоступны.', 403);
    return null;
  }
  const selected: Record<string, string | null> = { stick: null, skates: null, nutrition: null };
  for (const item of items) {
    if (!item.instanceId || item.resourceAvailable <= 0)
      throw new AppError('conflict', 'Проверь инвентарь хоккеиста.', 409);
    selected[item.kind] = item.instanceId;
  }
  for (const slot of ['goalie_skates', 'goalie_protection'] as const) {
    const id = options?.[slot] === undefined ? row[slot] : options[slot];
    if (
      id &&
      !(
        await client.query(
          `select 1 from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
 where a.user_id=$1 and a.id=$2 and i.item_kind=$3 and i.deleted_at is null and a.charges_available>0`,
          [userId, id, slot],
        )
      ).rowCount
    )
      throw new AppError('conflict', 'Проверь инвентарь вратаря.', 409);
    selected[slot] = id;
  }
  return {
    selected,
    defaultRules: row.replacementRules,
    replacementRules: { ...row.replacementRules, ...options?.replacementRules },
    nutritionFor: options?.nutritionFor ?? row.nutritionFor,
  };
}
