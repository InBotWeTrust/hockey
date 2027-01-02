import type { PoolClient } from 'pg';
import {
  classicKeeperTime,
  classicMotion,
  classicSkater,
  classicTeam,
  type ClassicTeam,
} from '@hockey/game-core';
import { readAim } from '../profile/aim.js';
import { AppError } from '../plugins/errors.js';
import type { z } from 'zod';
import { preferenceSchema } from './preferences.js';
import { soloStart, soloPlan, soloSpeeds, type SoloPlan } from './solo.js';
import { projectTeam, projectKit } from './classic.js';
import { openPresenceMs, recordCareerActivity } from './career.js';
import { movementFor } from './wear.js';

const skaterGear = soloStart.shape.gear.unwrap();
export const openGear = skaterGear.extend({
  ...preferenceSchema.shape,
  goalieSkatesItemId: skaterGear.shape.skatesItemId,
  goalieProtectionItemId: skaterGear.shape.stickItemId,
});

// One entry on the ice can end long before the daily shot allowance is exhausted.
export type OpenPlan = SoloPlan & {
  iceUntil?: number;
  leftIce?: boolean;
  aim?: number;
  team: ClassicTeam | null;
  gainedUnits: number[];
  gainedLevels?: number[];
  activeMs: number;
  movingMs: number;
  sceneMs: number;
  flightMs: number;
  /** Absent on entries started before endurance bonuses. */
  entryShots?: number;
};

export async function beginOpen(
  client: PoolClient,
  userId: string,
  own: boolean,
  prior?: OpenPlan | null,
  gear?: z.infer<typeof openGear>,
) {
  if (!own && gear && !skaterGear.safeParse(gear).success)
    throw new AppError('bad_request', 'Гостевой вратарь играет в своей экипировке.', 400);
  const plan = await soloPlan(
    client,
    userId,
    gear
      ? {
          stickItemId: gear.stickItemId,
          skatesItemId: gear.skatesItemId,
          nutritionItemId: gear.nutritionItemId,
          nutritionFor: own
            ? undefined
            : gear.nutritionFor === 'player'
              ? 'player'
              : gear.nutritionFor === 'none'
                ? 'none'
                : undefined,
          replacementRules: gear.replacementRules,
        }
      : undefined,
  );
  if (!plan || (own && !plan.amateur))
    throw new AppError('forbidden', 'Свой вратарь появится в Любителях.', 403);
  let team: ClassicTeam | null = null;
  if (own) {
    Object.assign(
      plan.selected,
      (
        await client.query(
          'select equipped_goalie_skates_instance_id as goalie_skates,equipped_goalie_protection_instance_id as goalie_protection from user_equipment where user_id=$1',
          [userId],
        )
      ).rows[0],
    );
    if (gear?.goalieSkatesItemId !== undefined)
      plan.selected.goalie_skates = gear.goalieSkatesItemId;
    if (gear?.goalieProtectionItemId !== undefined)
      plan.selected.goalie_protection = gear.goalieProtectionItemId;
    team = await projectTeam(client, userId, plan);
    if (!team) throw new AppError('conflict', 'Вратарь недоступен.', 409);
    plan.nutritionFor =
      gear?.nutritionFor ??
      (await client.query('select nutrition_for from amateur_career where user_id=$1', [userId]))
        .rows[0].nutrition_for;
  }
  return {
    ...plan,
    aim: (await readAim(client, userId)).aim,
    team,
    ...(prior?.gainedLevels || !prior?.gainedUnits.some(Boolean)
      ? { gainedLevels: prior?.gainedLevels ?? [0, 0, 0, 0, 0, 0] }
      : {}),
    gainedUnits: prior?.gainedUnits ?? [0, 0, 0, 0, 0, 0],
    activeMs: prior?.activeMs ?? 0,
    movingMs: 0,
    sceneMs: 0,
    flightMs: 0,
    entryShots: 0,
  };
}

export function openSpeeds(plan: OpenPlan) {
  const speeds = soloSpeeds(plan, 1);
  if (plan.team) {
    speeds.goalieFrequency = plan.team.keeperHz;
    speeds.puckSpeedPerMs = plan.team.puck;
  }
  return speeds;
}

export async function openView(client: PoolClient, userId: string, plan?: OpenPlan | null, gearVersion?: number) {
  const current = plan ?? (await soloPlan(client, userId, undefined, true));
  if (!current) return {};
  return {
    career: {
      ...(gearVersion ? {gearVersion} : {}),
      ...(gearVersion && gearVersion >= 157 && plan?.aim !== undefined ? { aim: plan.aim } : {}),
      amateur: current.amateur,
      skater: current.skater,
      team: plan?.team ?? null,
      ownGoalie: !!plan?.team,
      gainedUnits: plan?.gainedUnits,
      gainedLevels: plan?.gainedLevels,
      activeMs: plan?.activeMs ?? 0,
    },
    period_speed_presets: [plan ? openSpeeds(plan) : soloSpeeds(current, 1)],
  };
}

export async function settleOpenShot(
  client: PoolClient,
  userId: string,
  id: string,
  plan: OpenPlan,
  priorShots: number,
  now: Date,
  elapsed: number,
  flightMs: number,
  trainingVersion: number,
  outcome?: "save" | "miss" | "goal",
) {
  const ms = Math.max(1, Math.round(elapsed));
  const moving = Math.max(0, ms - plan.flightMs);
  const delta =
    classicMotion(plan.skater, plan.movingMs + moving).motion -
    classicMotion(plan.skater, plan.movingMs).motion;
  const movement = movementFor(delta, plan.skater.shooterHz);
  if (plan.team) {
    const goalieTime =
      classicKeeperTime(plan.team, plan.sceneMs + ms) - classicKeeperTime(plan.team, plan.sceneMs);
    movement.goalieDistance = movementFor(goalieTime, 0, plan.team.keeperHz).goalieDistance;
  }
  plan.iceUntil = now.getTime() + openPresenceMs;
  plan.flightMs = flightMs;
  plan.sceneMs += ms;
  plan.movingMs += moving;
  plan.activeMs += ms;
  const receipt = await recordCareerActivity(
    client,
    userId,
    id + ':' + (priorShots + 1),
    {
      kind: 'open', trainingVersion, ownGoalie: !!plan.team, ...(outcome && plan.team ? {outcome}:{}), shots: 1, priorShots, activeMs: ms,
      ...(plan.entryShots !== undefined ? { priorEntryShots: plan.entryShots } : {}),
    },
    { occurredAt: now, plan, movement },
  );
  if (plan.entryShots !== undefined) plan.entryShots++;
  if (receipt?.gainedUnits)
    plan.gainedUnits = plan.gainedUnits.map((n, i) => n + (receipt.gainedUnits?.[i] ?? 0));
  if (plan.gainedLevels && receipt?.gainedLevels)
    plan.gainedLevels = plan.gainedLevels.map((n, i) => n + (receipt.gainedLevels?.[i] ?? 0));
  if (receipt?.wear?.changes.length) {
    for (const change of receipt.wear.changes) plan.selected[change.slot] = change.to;
    const kit = await projectKit(client, userId, plan);
    plan.skater = classicSkater(plan.skater.player, kit);
    if (plan.team) plan.team = classicTeam(plan.team.player, plan.team.goalie, kit, plan.team.protection === undefined);
  }
  await client.query('update training_session set career_plan=$2 where id=$1', [id, plan]);
}
