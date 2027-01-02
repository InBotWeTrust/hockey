import { supportsCareerShot } from './coreVersion.js';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import {
  addAmateurSkillUnits,
  amateurActivity,
  amateurSkillLevel,
  classicShot,
  classicKeeperTime,
  classicMotion,
  classicTeam,
  keeperProtectionBonus,
  type ClassicTeam,
  deriveShotSeed,
  getSessionPhaseOffsets,
  GAME_CORE_VERSION,
} from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { assertGameplayActionAllowed } from '../duel/gameplayLocks.js';
import { openGear } from './open.js';
import { soloSpeeds } from './solo.js';
import { equipmentSnapshot } from './economy.js';
import { readCareer, recordCareerActivity } from './career.js';
import { movementFor, type WearPlan } from './wear.js';
import { projectKit, publicAthlete } from './classic.js';

const skill = z.enum(['speed', 'defense', 'endurance']);
type Skill = z.infer<typeof skill>;
const id = z.string().uuid();
export const drillGear = openGear
  .pick({ goalieSkatesItemId: true, goalieProtectionItemId: true, nutritionItemId: true })
  .extend({
    nutritionFor: z.enum(['goalie', 'none']).optional(),
    replacementRules: openGear.shape.replacementRules.unwrap()
      .pick({ goalie_skates: true, goalie_protection: true, nutrition: true }).optional(),
  });
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state') }),
  z.object({ action: z.literal('start'), skill, gear: drillGear.optional() }),
  z.object({ action: z.literal('leave'), id }),
  z.object({
    action: z.literal('shot'),
    id,
    index: z.number().int().positive(),
    tapTime: z.number().nonnegative(),
    shooterMs: z.number().nonnegative(),
  }),
]);
// Drills started before adaptive targets retain their original contract.
const legacyRules = {
  speed: { goal: 18, shots: 40, rounds: 1, limit: 40000 },
  defense: { goal: 15, shots: 30, rounds: 1, limit: 0 },
  endurance: { goal: 12, shots: 30, rounds: 3, limit: 0 },
};
export function drillRules(goalie: { skills: { units: number }[] }) {
  function rule(name: Skill, index: number, min: number, max: number) {
    const { units } = goalie.skills[index]!;
    const goal = min + Math.round(amateurSkillLevel(units) * (max - min) / 100);
    const full = amateurActivity({ kind: 'goalie', skill: name, shots: 1, activeMs: 1, quality: 1 });
    const points = full.skills[3 + index]!.units / 300;
    return {
      ...legacyRules[name],
      goal,
      skillUnits: units,
      rewardUnits: addAmateurSkillUnits(units, points) - units,
    };
  }
  return {
    speed: rule('speed', 0, 14, 18),
    defense: rule('defense', 1, 15, 18),
    endurance: rule('endurance', 2, 12, 15),
  };
}

export async function drillCareer(client: PoolClient, user: string) {
  const career = await readCareer(client, user);
  if (!career?.goalie)
    throw new AppError('forbidden', 'Свой вратарь появится в Любителях.', 403);
  return { ...career, goalie: career.goalie };
}

type DrillPlan = WearPlan & { protectionBonus?: number | undefined; team: ClassicTeam; activeMs: number; flightMs: number };

export async function prepareDrill(
  client: PoolClient,
  user: string,
  career: Awaited<ReturnType<typeof drillCareer>>,
  gear?: z.infer<typeof drillGear>,
): Promise<DrillPlan> {
  const equipped = (await client.query<WearPlan['selected']>(
    `select equipped_goalie_skates_instance_id as goalie_skates,
            equipped_goalie_protection_instance_id as goalie_protection,
            equipped_nutrition_instance_id as nutrition
       from user_equipment where user_id=$1`,
    [user],
  )).rows[0];
  const recipient = gear?.nutritionFor ?? career.nutritionFor;
  const feed = recipient === 'both' || recipient === 'goalie';
  const plan: WearPlan = {
    ...await equipmentSnapshot(client),
    selected: {
      goalie_skates: gear?.goalieSkatesItemId === undefined
        ? equipped?.goalie_skates ?? null : gear.goalieSkatesItemId,
      goalie_protection: gear?.goalieProtectionItemId === undefined
        ? equipped?.goalie_protection ?? null : gear.goalieProtectionItemId,
      nutrition: feed ? (gear?.nutritionItemId === undefined
        ? equipped?.nutrition ?? null : gear.nutritionItemId) : null,
    },
    defaultRules: career.replacementRules,
    replacementRules: { ...career.replacementRules, ...gear?.replacementRules },
    nutritionFor: feed ? 'goalie' : 'none',
  };
  const coach = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
  const kit = await projectKit(client, user, plan);
  const team = classicTeam(coach, publicAthlete(career.goalie), kit);
  // Drills expire at midnight. Keep the coach at a steady speed for the entire day.
  team.first = 24 * 60 * 60 * 1000;
  return { ...plan, team, protectionBonus: keeperProtectionBonus(kit), activeMs: 0, flightMs: 0 };
}

type Drill = {
  id: string;
  skill: Skill;
  seed: string;
  version: number;
  plan: DrillPlan;
  rules?: ReturnType<typeof drillRules>;
  shots: number;
  saves: number[];
  lastContact: number;
  closed: boolean;
  gains: number[];
};
export function drillScore(d: Pick<Drill, 'skill' | 'shots' | 'saves' | 'rules'>, elapsed: number) {
  const rule = (d.rules ?? legacyRules)[d.skill];
  const earned = d.saves.slice(0, rule.rounds).reduce((sum, n) => sum + Math.min(n, rule.goal), 0);
  const target = rule.rounds * rule.goal;
  return {
    quality: earned / target,
    earned,
    target,
    done:
      d.shots >= rule.shots * rule.rounds ||
      (rule.rounds === 1 && earned >= target) ||
      (rule.limit > 0 && elapsed >= rule.limit),
  };
}

// Remove only the part of the last result pause that has already elapsed.
export function drillClock(wall: number, shots: number, lastContact: number) {
  if (!shots) return Math.max(0, wall);
  const since = wall - (shots - 1) * 1000 - lastContact;
  return Math.max(0, wall - (shots - 1) * 1000 - Math.min(1000, Math.max(0, since)));
}

export async function goalieDrillHistory(
  client: PoolClient, user: string, limit: number, offset: number,
) {
  const { rows } = await client.query<{
    day_date: string; skill: Skill; total_shots: number; total_saves: number; completed: boolean;
  }>(
    `select to_char(day_date, 'YYYY-MM-DD') as day_date, run->>'skill' as skill,
            (run->>'shots')::int as total_shots, (run->>'closed')::boolean as completed,
            (select coalesce(sum(n::int), 0)::int from jsonb_array_elements_text(run->'saves') as s(n)) as total_saves
       from goalie_drill
      where user_id=$1 and ((run->>'shots')::int > 0 or (run->>'closed')::boolean)
      order by day_date desc limit $2 offset $3`,
    [user, limit + 1, offset],
  );
  const summary = await client.query(
    `select count(*)::int as played_trainings,
            count(*) filter (where (run->>'closed')::boolean)::int as completed_trainings,
            coalesce(sum((run->>'shots')::int), 0)::int as total_shots,
            coalesce(sum((select sum(n::int) from jsonb_array_elements_text(run->'saves') as s(n))), 0)::int as total_saves
       from goalie_drill
      where user_id=$1 and ((run->>'shots')::int > 0 or (run->>'closed')::boolean)`,
    [user],
  );
  return {
    sessions: rows.slice(0, limit).map(row => ({
      ...row, shots_limit: legacyRules[row.skill].rounds * legacyRules[row.skill].shots,
    })),
    hasMore: rows.length > limit,
    nextOffset: rows.length > limit ? offset + limit : null,
    summary: summary.rows[0],
  };
}

export async function goalieDrill(
  client: PoolClient,
  user: string,
  day: string,
  now: Date,
  body: unknown,
) {
  const parsed = command.safeParse(body);
  if (!parsed.success) throw new AppError('bad_request', 'Проверь параметры упражнения.', 400);
  const cmd = parsed.data;
  const record = (
    await client.query<{ run: Drill | null; started_at: Date }>(
      'select run,started_at from goalie_drill where user_id=$1 and day_date=$2 for update',
      [user, day],
    )
  ).rows[0];
  let run = record?.run;
  const idle = async () => ({
    state: 'idle' as const, builder:true,
    rules: drillRules((await drillCareer(client, user)).goalie),
  });
  const actionAllowed = () =>
    assertGameplayActionAllowed(client, { userId: user, now, action: 'start_training' });
  const conflict = () => new AppError('conflict', 'Обнови состояние тренировки.', 409);
  if (!run) {
    if (cmd.action === 'state') return idle();
    if (cmd.action !== 'start') throw conflict();
    await actionAllowed();
    if((await client.query('select 1 from keeper_practice where user_id=$1 and day_date=$2 limit 1',[user,day])).rowCount) throw conflict();
    const career = await drillCareer(client, user);
    const plan = await prepareDrill(client, user, career, cmd.gear);
    const rules = drillRules(career.goalie);
    run = {
      id: randomUUID(),
      seed: randomUUID(),
      version: GAME_CORE_VERSION,
      plan,
      rules,
      skill: cmd.skill,
      shots: 0,
      saves: Array(rules[cmd.skill].rounds).fill(0),
      lastContact: 0,
      closed: false,
      gains: [],
    };
    await client.query(
      'insert into goalie_drill(user_id,day_date,started_at,run) values($1,$2,$3,$4)',
      [user, day, now, run],
    );
  }
  if ('id' in cmd && cmd.id !== run.id) throw conflict();
  if (!run.closed && !supportsCareerShot(run.version) && cmd.action !== 'leave') throw conflict();
  const rules = run.rules ?? legacyRules;
  const rule = rules[run.skill];
  const wall = record ? now.getTime() - record.started_at.getTime() : 0;
  const plan = run.plan;
  const team = plan.team;
  const clock = drillClock(wall, run.shots, run.lastContact);
  let elapsed = run.closed ? plan.activeMs : Math.min(rule.limit || Infinity, clock);
  let result: string | undefined;
  let dirty = false;
  if (!run.closed) {
    const timeout = rule.limit > 0 && elapsed >= rule.limit;
    const leaving = !timeout && cmd.action === 'leave';
    if (leaving && !run.saves.some(Boolean)) {
      await client.query('delete from goalie_drill where user_id=$1 and day_date=$2', [user, day]);
      return idle();
    }
    if (!timeout && cmd.action === 'shot') {
      await actionAllowed();
      if (
        cmd.index !== run.shots + 1 ||
        cmd.tapTime < run.lastContact ||
        Math.abs(elapsed - cmd.tapTime) > 2500 ||
        (run.shots > 0 && wall < run.lastContact + run.shots * 1000 - 150) ||
        Math.abs(cmd.shooterMs - Math.max(0, cmd.tapTime - plan.flightMs)) > 150 ||
        !classicMotion(team, cmd.shooterMs).canShoot ||
        (rule.limit && cmd.tapTime >= rule.limit)
      )
        throw conflict();
      const shot = classicShot({
        attack: team,
        defense: team,
        sceneMs: cmd.tapTime,
        shooterMs: cmd.shooterMs,
        seed: deriveShotSeed(run.seed, 1, cmd.index),
        index: cmd.index,
        offsets: getSessionPhaseOffsets(run.seed),
      });
      result = shot.result.type;
      const round = Math.floor(run.shots / rule.shots);
      if (result === 'save') run.saves[round] = run.saves[round]! + 1;
      run.shots++;
      run.lastContact = cmd.tapTime + shot.flightMs;
      plan.flightMs += shot.flightMs;
      elapsed = Math.min(rule.limit || Infinity, Math.round(run.lastContact));
    }
    // Exit settles only verified saves. Idle time after the last contact is not extra work.
    if (leaving) elapsed = plan.activeMs;
    if (timeout || result || leaving) {
      const score = drillScore(run, elapsed);
      const activeMs = leaving ? 0 : Math.max(1, Math.round(elapsed - plan.activeMs));
      const motion = classicKeeperTime(team, elapsed) - classicKeeperTime(team, plan.activeMs);
      const receipt = await recordCareerActivity(
        client,
        user,
        run.id + ':' + (timeout ? 'timeout' : leaving ? 'leave' : run.shots),
        {
          kind: 'goalie',
          trainingVersion: run.version,
          skill: run.skill,
          shots: result ? 1 : 0,
          activeMs,
          quality: score.done || leaving ? score.quality : 0,
        },
        { plan, occurredAt: now, movement: movementFor(Math.max(0, motion), 0, team.keeperHz),
          settleGoalieOnly: leaving },
      );
      plan.activeMs = elapsed;
      run.closed = score.done || leaving;
      if (run.closed) run.gains = receipt?.gainedUnits?.slice(3) ?? [];
      else if (receipt?.wear?.changes.length) {
        for (const change of receipt.wear.changes) plan.selected[change.slot] = change.to;
        // Preserve the original shooter clock, including drills started before the coach rollout.
        plan.team = {
          ...classicTeam(team.player, team.goalie, await projectKit(client, user, plan), run.version < 164),
          first: team.first,
        };
      }
      dirty = true;
    }
  }
  if (dirty)
    await client.query('update goalie_drill set run=$3 where user_id=$1 and day_date=$2', [
      user,
      day,
      run,
    ]);
  const score = drillScore(run, elapsed);
  return {
    state: run.closed ? 'closed' : 'active', builder:run.closed,
    id: run.id,
    seed: run.seed,
    team: plan.team,
    speeds: {
      ...soloSpeeds({ amateur: true, skater: plan.team }, 1),
      goalieFrequency: plan.team.keeperHz,
      puckSpeedPerMs: plan.team.puck,
    },
    rules,
    skill: run.skill,
    shots: run.shots,
    saves: run.saves,
    gains: run.gains,
    result,
    quality: score.quality,
    earned: score.earned,
    target: score.target,
    activeMs: elapsed,
    sceneMs: clock,
    shooterMs: Math.max(0, clock - plan.flightMs),
    serverMs: now.getTime(),
    contactMs: run.shots ? now.getTime() - wall + (run.shots - 1) * 1000 + run.lastContact : null,
  };
}
