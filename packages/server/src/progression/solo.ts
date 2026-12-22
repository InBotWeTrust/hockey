import {equipmentSnapshot} from './economy.js';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  classicSkater,
  classicStick,
  type ClassicSkater,
  type DailyPeriodSpeedPreset,
} from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { readCareer } from './career.js';
import { publicAthlete, equipmentTier, projectKit } from './classic.js';
import { preferenceSchema } from './preferences.js';
import { spendMatchStick, type WearPlan } from './wear.js';

const item = z.string().uuid().nullable().optional();
export const soloStart = z
  .object({
    gear: preferenceSchema
      .extend({
        stickItemId: item,
        skatesItemId: item,
        nutritionItemId: item,
        nutritionFor: z.enum(['none', 'player']).optional(),
        replacementRules: preferenceSchema.shape.replacementRules
          .unwrap()
          .pick({ stick: true, skates: true, nutrition: true })
          .optional(),
      })
      .optional(),
  })
  .strict();

export type SoloPlan = WearPlan & { skater: ClassicSkater; amateur: boolean };
type Gear = z.infer<typeof soloStart>['gear'];

export async function soloPlan(
  client: PoolClient,
  userId: string,
  gear?: Gear,
  preview = false,
): Promise<SoloPlan | null> {
  const career = await readCareer(client, userId);
  if (!career?.goalie && gear)
    throw new AppError('forbidden', 'Выбор инвентаря откроется в Любителях.', 403);
  if (!career) return null;
  const amateur = !!career.goalie;
  const equipped = amateur
    ? (
        await client.query<WearPlan['selected']>(
          'select equipped_stick_instance_id as stick,equipped_skates_instance_id as skates,equipped_nutrition_instance_id as nutrition from user_equipment where user_id=$1',
          [userId],
        )
      ).rows[0]
    : undefined;
  const plan: WearPlan = {
    ...await equipmentSnapshot(client),
    selected: {
      stick: gear?.stickItemId === undefined ? (equipped?.stick ?? null) : gear.stickItemId,
      skates: gear?.skatesItemId === undefined ? (equipped?.skates ?? null) : gear.skatesItemId,
      nutrition:
        gear?.nutritionItemId === undefined ? (equipped?.nutrition ?? null) : gear.nutritionItemId,
    },
    replacementRules: { ...career.replacementRules, ...gear?.replacementRules },
    defaultRules: career.replacementRules,
    nutritionFor:
      gear?.nutritionFor ??
      (career.nutritionFor === 'both'
        ? 'player'
        : career.nutritionFor === 'goalie'
          ? 'none'
          : career.nutritionFor),
  };
  const kit = await projectKit(client, userId, plan, preview);
  return { ...plan, amateur, skater: classicSkater(publicAthlete(career.player), kit) };
}

export function beginnerSpeeds(): DailyPeriodSpeedPreset {
  const skater = classicSkater({ levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 }, {});
  return soloSpeeds({ amateur: false, skater }, 1);
}

export function soloSpeeds(plan: Pick<SoloPlan, 'amateur' | 'skater'>, periodNumber: number): DailyPeriodSpeedPreset {
  return {
    periodNumber,
    goalFrequency: plan.amateur ? 0.5 : 0.35,
    goalieFrequency: plan.amateur ? 0.6 : 0.52,
    shooterFrequency: plan.skater.shooterHz,
    puckSpeedPerMs: Number(plan.skater.puck.toFixed(4)),
  };
}

export async function dailyCareerState(
  client: PoolClient,
  userId: string,
  pool: { id: string; state: string; game_core_version: number; career_plan?: WearPlan | null } | null,
  periods: number,
) {
  // A pre-upgrade day keeps its original presets until it closes.
  const plan = pool ? pool.career_plan : await soloPlan(client, userId, undefined, true);
  if (!plan?.skater || plan.amateur === undefined) return null;
  const gainedUnits =
    pool?.state === 'closed'
      ? (
          await client.query<{ units: number[] }>(
            "select result->'gainedUnits' as units from amateur_career_event where user_id=$1 and source='daily' and attempt_id=$2",
            [userId, pool.id],
          )
        ).rows[0]?.units
      : undefined;
  const stick =
    plan.selected.stick && pool?.state === 'period_active'
      ? ((
          await client.query<{ remaining: number; capacity: number }>(
            `select (a.charges_available-a.career_debt)::float8 as remaining,coalesce(a.resource_capacity,i.charges_per_purchase) as capacity
     from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
     where a.id=$1 and a.user_id=$2 and a.charges_available>0 and i.deleted_at is null`,
            [plan.selected.stick, userId],
          )
        ).rows[0] ?? null)
      : null;
  return {
    career: {
      ...(pool ? {gearVersion:pool.game_core_version} : {}),
      amateur: plan.amateur,
      ...plan.skater,
      gainedUnits,
      stick,
      sceneMs: 0,
      skaterMs: 0,
      pauseStart: undefined as string | undefined,
      pauseEnd: undefined as string | undefined,
    },
    period_speed_presets: Array.from({ length: periods }, (_, i) =>
      soloSpeeds(plan as SoloPlan, i + 1),
    ),
  };
}

export async function debitDailyStick(
  client: PoolClient,
  userId: string,
  id: string,
  plan: WearPlan,
) {
  if (!plan.skater || !plan.selected.stick) return;
  const change = await spendMatchStick(client, userId, plan, plan.selected.stick);
  if (!change) return;
  plan.selected.stick = change.to;
  (plan.changes ??= []).push(change);
  const tier = change.to
    ? equipmentTier(
        (
          await client.query<{ rarity: string }>(
            'select i.rarity from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id where a.id=$1 and a.user_id=$2',
            [change.to, userId],
          )
        ).rows[0]?.rarity,
      )
    : 0;
  Object.assign(plan.skater, classicStick(plan.skater.player, tier,plan.bonuses));
  await client.query('update day_pool set career_plan=$2 where id=$1', [id, plan]);
}
