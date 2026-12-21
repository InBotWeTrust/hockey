import { amateurSkillLevel, classicTeam, type ClassicAthlete } from '@hockey/game-core';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../plugins/errors.js';
import { readCareer } from './career.js';
import type { WearPlan } from './wear.js';

type Athlete = NonNullable<Awaited<ReturnType<typeof readCareer>>>['player'];
export function publicAthlete(a: Athlete): ClassicAthlete {
  return {
    levels: a.skills.map((s) => amateurSkillLevel(s.units)),
    forms: a.skills.map((s) => s.form.percent),
    fatigue: a.fatigue.total,
  };
}
export function equipmentTier(rarity?: string) {
  return rarity === 'legendary' ? 3 : rarity === 'rare' ? 2 : rarity === 'common' ? 1 : 0;
}

// Private selection and stock identifiers never enter the projected team.
export async function projectTeam(client: Pool | PoolClient, userId: string, plan?: WearPlan) {
  const career = await readCareer(client, userId);
  if (!career?.goalie?.skills) return null;
  const kit = await projectKit(client, userId, plan);
  return classicTeam(publicAthlete(career.player), publicAthlete(career.goalie), kit);
}

export async function projectKit(
  client: Pool | PoolClient,
  userId: string,
  plan?: WearPlan,
  preview = false,
) {
  const kit: Record<string, number> = {};
  if (plan) {
    const ids = Object.values(plan.selected).filter(Boolean);
    if (ids.length) {
      const rows = await client.query<{
        id: string;
        item_kind: keyof WearPlan['selected'];
        rarity: string;
      }>(
        `select a.id,i.item_kind,i.rarity from user_inventory_instance a
      join admin_inventory_items i on i.id=a.inventory_item_id
      where a.user_id=$1 and a.id=any($2::uuid[]) and a.charges_available>0 and i.deleted_at is null
      order by a.id ${preview ? '' : 'for update of a'}`,
        [userId, ids],
      );
      if (rows.rows.length !== ids.length)
        throw new AppError('conflict', 'Проверь выбранный инвентарь.', 409);
      for (const item of rows.rows) {
        if (plan.selected[item.item_kind] !== item.id)
          throw new AppError('conflict', 'Предмет не подходит.', 409);
        kit[item.item_kind] = equipmentTier(item.rarity);
      }
    }
  }
  return plan?.bonuses?{...kit,bonuses:plan.bonuses}:kit;
}
