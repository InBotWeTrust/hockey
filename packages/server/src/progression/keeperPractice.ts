import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  GAME_CORE_VERSION,
  practiceDrills as drills,
  practiceRewards as rewards,
  practiceReplayWithDistance,
  classicKeeperTime,
} from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { assertGameplayActionAllowed } from '../duel/gameplayLocks.js';
import { drillCareer, drillGear, prepareDrill } from './goalieDrill.js';
import { recordCareerActivity } from './career.js';
import { movementFor } from './wear.js';
import { projectKit } from './classic.js';

const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const tier = integer(0, 2);
const settings = z
  .object({
    focus: z.enum(['balanced','stick','glove','pads']).optional(),
    exercise: integer(0, 1),
    cones: integer(1, 100),
    route: tier,
    gap: tier,
    puck: tier,
    laps: integer(1, 3),
    shooters: integer(2, 5),
    shots: integer(10, 30),
    seconds: integer(15, 360),
    series: integer(1, 3),
    intensity: tier,
  })
  .strict();
const uuid = z.string().uuid();
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('state'), gear: drillGear.optional() }).strict(),
  z
    .object({
      action: z.literal('start'),
      requestId: uuid,
      skill: z.enum(['speed', 'defense', 'endurance']),
      settings,
      gear: drillGear.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('finish'),
      id: uuid,
      ms: z.number().finite().min(0).max(600001),
      moves: z
        .array(z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]))
        .max(36001),
    })
    .strict(),
]);
const index = { speed: 0, defense: 1, endurance: 2 };
// Older plans lack manualSpeed and retain their original physics and time-based wear.
const compatible = (version: number) =>
  version === GAME_CORE_VERSION || (GAME_CORE_VERSION === 172 && [156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171].includes(version));
const invalid = () => new AppError('bad_request', 'Проверь настройки и действия на льду.', 400);
const conflict = () => new AppError('conflict', 'Обнови тренировку вратаря.', 409);
const superseded = () => new AppError('keeper_superseded', 'Уже начато другое упражнение.', 409);
type Session = {
  id: string;
  day_date: string;
  started_at: Date;
  seed: string;
  version: number;
  plan: drills.Plan & { weightedSaves?: boolean };
  wear: Awaited<ReturnType<typeof prepareDrill>>;
  receipt: { score: drills.Score; gain: number; before: number } | { superseded: true } | null;
};

async function remaining(client: PoolClient, user: string, day: string) {
  // Include legacy attempts settled before the client switched to the constructor.
  const { rows } = await client.query<{ skill: drills.Skill; spent: number }>(
    `
 select activity->>'skill' as skill,sum(coalesce((result->>'defenseSpent')::int,(result->'gainedUnits'->>
  (case activity->>'skill' when 'speed' then 3 when 'defense' then 4 else 5 end))::int))::int as spent
 from amateur_career_event e join users u on e.user_id=u.id
 where e.user_id=$1 and source='goalie' and (e.occurred_at at time zone u.timezone)::date=$2
 group by 1`,
    [user, day],
  );
  const budget = { speed: 3900, defense: 3900, endurance: 3900 };
  for (const row of rows) budget[row.skill] = Math.max(0, 3900 - row.spent);
  return budget;
}

// The route holds the per-user gameplay lock and a transaction through the entire settlement.
export async function keeperPractice(
  client: PoolClient,
  user: string,
  day: string,
  now: Date,
  body: unknown,
) {
  const parsed = command.safeParse(body);
  if (!parsed.success) throw invalid();
  const cmd = parsed.data;
  const career = await drillCareer(client, user);
  const allowed = () =>
    assertGameplayActionAllowed(client, { userId: user, now, action: 'start_training' });
  const units = career.goalie.skills.map((x) => x.units);
  if (cmd.action === 'finish') {
    const run = (
      await client.query<Session>(
        'select * from keeper_practice where user_id=$1 and id=$2 for update',
        [user, cmd.id],
      )
    ).rows[0];
    if (!run) throw conflict();
    if (run.receipt && 'superseded' in run.receipt) throw superseded();
    if (run.receipt) return run.receipt;
    if (
      run.day_date !== day ||
      !compatible(run.version) ||
      cmd.ms > +now - Number(run.started_at) + 250
    )
      throw conflict();
    await allowed();
    const { plan, wear } = run;
    let replay: ReturnType<typeof practiceReplayWithDistance>;
    try {
      replay = practiceReplayWithDistance(plan, run.seed, cmd.ms, cmd.moves);
    } catch {
      throw invalid();
    }
    const { score, goalieDistance } = replay;
    const skill = plan.skill;
    const before = units[index[skill]]!;
    const limit = (await remaining(client, user, day))[skill];
    const fullGain = rewards.reward(plan, 0, score);
    const spent = Math.min(limit, fullGain);
    // A targeted save earns both shares. Keep the forecast and daily ceiling unchanged.
    const focused = score.focusSaves ?? 0;
    const credit = plan.weightedSaves ? (score.saves + focused) / 2 : focused;
    const training = run.version < 164 && skill === 'defense' && plan.focus
      ? {
          focus: plan.focus,
          units: spent,
          targeted: score.saves ? Math.round(spent * credit / score.saves) : 0,
        }
      : null;
    const ms = Math.round(score.ms);
    if (ms > 0) await projectKit(client, user, wear);
    const event =
      ms > 0
        ? await recordCareerActivity(
            client,
            user,
            'practice:' + run.id,
            {
              kind: 'goalie',
              trainingVersion: run.version,
              skill,
              shots: score.shots,
              activeMs: ms,
              quality: fullGain / 3900,
              ...(run.version >= 167 ? rewards.drillEffort(plan) : {}),
            },
            {
              plan: wear,
              goalieUnitLimit: limit,
              ...(skill === 'defense' ? { defenseSpent: spent } : {}),
              ...(training ? { keeperTraining: training } : {}),
              occurredAt: now,
              workout: {
                activeMs: ms,
                volume: rewards.completed(plan, score),
                targetVolume: plan.target,
                completed: plan.team.enduranceRampMs ? score.done : rewards.completed(plan, score) >= plan.target,
              },
              movement: run.version < 159 || goalieDistance === null
                ? movementFor(classicKeeperTime(plan.team, ms), 0, plan.team.keeperHz)
                : { playerDistance: 0, playerHz: 0, goalieDistance },
            },
          )
        : null;
    const receipt = { score, ...(event?.keeperStyle ? { style: event.keeperStyle } : {}), gain: event?.gainedUnits?.[3 + index[skill]] ?? 0, before };
    await client.query('update keeper_practice set receipt=$2,ended_at=$3 where id=$1', [
      run.id,
      receipt,
      now,
    ]);
    return receipt;
  }
  // The preview and start share the same next layout under the gameplay lock.
  const nextRouteSeed = async () => {
    const last = await client.query<{id:string}>(
      'select id from keeper_practice where user_id=$1 and day_date=$2 order by started_at desc, id desc limit 1',
      [user,day],
    );
    return [day, last.rows[0]?.id ?? user].join(':');
  };
  if (cmd.action === 'state') {
    const wear = await prepareDrill(client, user, career, cmd.gear);
    const { rows: history } = await client.query(
      `select ended_at as at,plan->>'skill' as skill,
   (plan->>'chase')::boolean as chase,(plan->>'target')::int as target,(version >= 166 and plan->>'skill'='endurance') as continuous,receipt
   from keeper_practice where user_id=$1 and ended_at is not null and (receipt#>>'{score,ms}')::float8>0
   order by ended_at desc limit 500`,
      [user],
    );
    return { routeSeed: await nextRouteSeed(), team: wear.team, protectionBonus: wear.protectionBonus, units, remaining: await remaining(client, user, day), history, day };
  }
  const existing = (
    await client.query<Session>(
      'select * from keeper_practice where user_id=$1 and request_id=$2',
      [user, cmd.requestId],
    )
  ).rows[0];
  if (existing) {
    if (existing.receipt && 'superseded' in existing.receipt) throw superseded();
    if (existing.day_date !== day || existing.receipt || !compatible(existing.version))
      throw conflict();
    return { id: existing.id, seed: existing.seed, plan: existing.plan };
  }
  await allowed();
  const { skill, settings: o } = cmd;
  if (skill === 'speed' && o.exercise === 0 && ![15, 30, 45].includes(o.seconds)) throw invalid();
  if (skill === 'endurance' && (o.seconds % 30 !== 0 || o.series !== 1)) throw invalid();
  if (skill !== 'endurance' && o.seconds > 120) throw invalid();
  const pending = await client.query(
    `select 1 from goalie_drill where user_id=$1 and day_date=$2 and run->>'closed'='false'`,
    [user, day],
  );
  if (pending.rowCount) throw conflict();
  const wear = await prepareDrill(client, user, career, cmd.gear);
  const settingsForRun = { ...o, focus: 'balanced' as const };
  const id = randomUUID();
  const seed = skill === 'speed' && o.exercise === 1 && o.route === 2 ? await nextRouteSeed() : randomUUID();
  const plan = drills.build(skill, settingsForRun, undefined, undefined, undefined, 0, wear.team, seed);
  // Keep the request ID so a delayed retry cannot supersede the new attempt.
  await client.query(
    `update keeper_practice set ended_at=$2, receipt='{"superseded":true}'::jsonb
     where user_id=$1 and ended_at is null`,
    [user, now],
  );
  await client.query(
    `insert into keeper_practice(id,user_id,day_date,request_id,seed,version,plan,wear,started_at)
 values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, user, day, cmd.requestId, seed, GAME_CORE_VERSION, plan, wear, now],
  );
  return { id, seed, plan };
}
