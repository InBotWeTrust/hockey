import {
  movementFor,
  spendCareerPeriod,
  spendCareerWear,
  type WearOptions,
  type WearPlan,
} from './wear.js';
import type { Preferences } from './preferences.js';
import type { Pool, PoolClient } from 'pg';
import {
  trainKeeper,
  type KeeperStyle,
  type KeeperFocus,
  amateurActivity,
  classicMotion,
  amateurSkillLevel,
  applyAmateurLoad,
  closeAmateurFormDay,
  effectiveAmateurSkill,
  initialAmateurFatigue,
  initialAmateurForm,
  restAmateur,
  useAmateurRecovery,
  type AmateurActivity,
  type AmateurLoad,
  type AmateurSkillGain,
} from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';

export const gymAttemptLifetimeMs = 180000;
export const openPresenceMs = 45000;

const DAY_MS = 86400000;
const MOSCOW_OFFSET = 3 * 3600000;
const day = (ms: number) => Math.floor((ms + MOSCOW_OFFSET) / DAY_MS);

function newAthlete(now: number) {
  return {
    updatedMs: now,
    fatigue: initialAmateurFatigue(),
    skills: Array.from({ length: 3 }, () => ({
      units: 0,
      form: initialAmateurForm(),
      load: 0,
      workoutQuality: 0,
    })),
  };
}
type Athlete = ReturnType<typeof newAthlete> & { style?: KeeperStyle };
interface Career {
  version: number;
  player: Athlete | null;
  goalie: Athlete | null;
  goalie_id: string | null;
  replacement_rules: Preferences['replacementRules'];
  nutrition_for: Preferences['nutritionFor'];
}

function endurance(athlete: Athlete) {
  const skill = athlete.skills[2]!;
  return Math.round(
    20 + 0.8 * effectiveAmateurSkill(amateurSkillLevel(skill.units), skill.form.percent),
  );
}

// Mutate only a local snapshot read under the career lock or projected for a read.
function advance(athlete: Athlete, now: number, resting = true, inBar = false) {
  while (athlete.updatedMs < now) {
    const midnight = (day(athlete.updatedMs) + 1) * DAY_MS - MOSCOW_OFFSET;
    const until = Math.min(now, midnight);
    if (resting)
      athlete.fatigue = restAmateur(athlete.fatigue, endurance(athlete), until - athlete.updatedMs, inBar);
    athlete.updatedMs = until;
    if (until === midnight) {
      athlete.fatigue.barBonus = 0;
      athlete.fatigue.barVisitBonus = 0;
      for (const skill of athlete.skills) {
        skill.form = closeAmateurFormDay(skill.form, skill.load, skill.workoutQuality);
        skill.load = 0;
        skill.workoutQuality = 0;
      }
    }
  }
  return athlete;
}

function apply(
  athlete: Athlete,
  now: number,
  activeMs: number,
  load: AmateurLoad,
  gains: AmateurSkillGain[] | null,
  reduction: number,
) {
  // Do not recover during active play. Close crossed days before settling the result.
  if (load.total > 0) {
    const start = Math.max(athlete.updatedMs, now - activeMs);
    advance(athlete, start);
    advance(athlete, now, false);
  } else advance(athlete, now);
  athlete.fatigue = applyAmateurLoad(athlete.fatigue, load, endurance(athlete), reduction);
  if (!gains) return;
  athlete.skills.forEach((skill, index) => {
    const gain = gains[index]!;
    skill.units = Math.min(624000, skill.units + gain.units);
    skill.load += gain.load;
    skill.workoutQuality += gain.workoutQuality;
  });
}

export async function readCareer(db: Pool | PoolClient, userId: string) {
  const row = (await db.query<Career>('select * from amateur_career where user_id=$1', [userId]))
    .rows[0];
  if (!row) return null;
  const now = Date.now();
  return {
    version: row.version,
    player: advance(row.player ?? newAthlete(now), now),
    goalie: row.goalie ? { id: row.goalie_id, ...advance(row.goalie, now) } : null,
    replacementRules: row.replacement_rules,
    nutritionFor: row.nutrition_for,
  };
}

// Lock the same row as kit use and match settlement. Simultaneous tabs can
// only advance the unprocessed part of their overlapping time intervals.
export async function applyBarRest(client: PoolClient, userId: string, from: number, now: number) {
  const { rows } = await client.query<Pick<Career, 'player'>>(
    `select player from amateur_career
      where user_id=$1 and version=1 and player is not null
        and not exists (select 1 from day_pool where user_id=$1 and state='period_active'
          and day_date=($2::timestamptz at time zone 'Europe/Moscow')::date)
        and not exists (select 1 from bonus_game_attempt where user_id=$1 and status='active'
          and state='period_active')
        and not exists (select 1 from amateur_duel_match m
          join amateur_duel_participant p on m.id=p.match_id
          where p.user_id=$1 and p.state='period_active' and m.status='active' and m.ends_at>$2)
        and not exists (select 1 from tournament_classic_session s
          join tournament_participant p on p.id=s.participant_id
          where p.user_id=$1 and s.state='period_active' and s.closes_at>$2)
      for update`,
    [userId, new Date(now)],
  );
  const player = rows[0]?.player;
  if (!player || player.updatedMs >= now) return;
  // A daily practice row survives leaving the ice. Only the current entry
  // blocks recovery. Clip a visit spanning exit instead of backdating its bonus.
  const { rows: [training] } = await client.query<{ until: number }>(
    `select greatest(
       (select coalesce((t.career_plan->>'iceUntil')::float8,
                         extract(epoch from coalesce(t.career_resumed_at,t.started_at))::float8 * 1000 + $4::float8)
          from training_session t join users u on u.id=t.user_id
         where t.user_id=$1 and t.state='active'
           and t.day_date=($2::timestamptz at time zone u.timezone)::date),
       (select extract(epoch from started_at)::float8 * 1000 + $3::float8
          from career_gym_attempt where user_id=$1),
       0::float8
     ) as until`,
    [userId, new Date(now), gymAttemptLifetimeMs, openPresenceMs],
  );
  const eligibleFrom = Math.max(from, training!.until);
  if (eligibleFrom >= now) return;
  advance(player, eligibleFrom);
  // A floor or a daily cap can cease to apply partway through this pulse.
  const before = player.fatigue;
  advance(player, now, true, true);
  // Even at the cap, keep the visit clock while its credit can still shrink.
  if (!before.barVisitBonus && !player.fatigue.barVisitBonus &&
      player.fatigue.barBonus === before.barBonus && day(now) === day(eligibleFrom)) return;
  await client.query('update amateur_career set player=$2 where user_id=$1', [userId, player]);
}

// The caller must consume one kit in this transaction or roll back the fatigue change.
export async function recoverCareerFatigue(
  client: PoolClient,
  userId: string,
  role: 'player' | 'goalie',
) {
  const career = (
    await client.query<Career>(
      'select * from amateur_career where user_id=$1 and version=1 for update',
      [userId],
    )
  ).rows[0];
  if (!career?.goalie) throw new AppError('career_required', 'Карьера недоступна.', 403);
  const now = Date.now();
  const player = career.player ?? newAthlete(now);
  const goalie = career.goalie;
  const target = advance(role === 'player' ? player : goalie, now);
  const next = useAmateurRecovery(
    { player: player.fatigue, goalie: goalie.fatigue, recoveries: 1 },
    role,
  );
  if (next.recoveries) throw new AppError('recovery_not_needed', 'Спортсмен уже отдохнул.', 409);
  const appliedPoints = target.fatigue.total - next[role].total;
  target.fatigue = next[role];
  await client.query('update amateur_career set player=$2,goalie=$3 where user_id=$1', [
    userId,
    player,
    goalie,
  ]);
  return appliedPoints;
}

export async function createCareerGoalie(client: PoolClient, userId: string) {
  const result = await client.query(
    'update amateur_career set goalie_id=gen_random_uuid(),goalie=$2 where user_id=$1 and goalie_id is null',
    [userId, newAthlete(Date.now())],
  );
  if (result.rowCount !== 1) throw new AppError('conflict', 'Вратарь уже получен', 409);
}

export async function readCareerReceipt(
  client: PoolClient,
  userId: string,
  source: 'daily' | 'duel' | 'bonus' | 'tournament_keeper',
  attemptId: string,
) {
  const { rows } = await client.query<{
    units: number[] | null;
    levels: number[] | null;
    changes: WearPlan['changes'] | null;
  }>(
    `select result->'gainedUnits' as units, result->'gainedLevels' as levels,
            result#>'{wear,changes}' as changes
       from amateur_career_event where user_id=$1 and source=$2 and attempt_id=$3`,
    [userId, source, attemptId],
  );
  return rows[0];
}

export async function readCareerGains(
  client: PoolClient,
  userId: string,
  source: 'daily' | 'duel' | 'bonus',
  attemptId: string,
) {
  const receipt = await readCareerReceipt(client, userId, source, attemptId);
  if (!receipt?.units) return;
  return {
    gainedUnits: receipt.units,
    ...(receipt.levels ? { gainedLevels: receipt.levels } : {}),
  };
}

/** Only trusted result handlers may call this, inside their settlement transaction.
 * One receipt atomically covers both roles. Never take event details from a client.
 */
export async function recordCareerActivity(
  client: PoolClient,
  userId: string,
  attemptId: string,
  activity: AmateurActivity,
  options: WearOptions & {
    occurredAt?: Date;
    settledBonusReduction?: number;
    lessonUnits?: number;
    settleGoalieOnly?: boolean;
    goalieUnitLimit?:number;
    defenseSpent?: number;
    keeperTraining?: { focus: KeeperFocus; units: number; targeted: number };
    halfway?: boolean;
    workout?: { activeMs: number; volume: number; targetVolume: number; completed: boolean };
  } = {},
) {
  const row = (
    await client.query<Career>('select * from amateur_career where user_id=$1 for update', [userId])
  ).rows[0];
  if (!row) return null;
  const tournament = activity.kind === 'duel' && activity.tournament ? activity : null;
  // Preserve the existing tournament receipt key used by discipline and replay.
  const key = [userId, tournament ? 'tournament_keeper' : activity.kind, attemptId];
  const previous = await client.query<{
    result: ReturnType<typeof amateurActivity> & {
      keeperStyle?: KeeperStyle | undefined;
      gainedUnits?: number[];
      gainedLevels?: number[];
      wear?: Awaited<ReturnType<typeof spendCareerWear>>;
    };
  }>(
    'select result from amateur_career_event where user_id=$1 and source=$2 and attempt_id=$3',
    key,
  );
  if (previous.rows[0]) return previous.rows[0].result;
  const settlement = activity.kind === 'goalie' && options.settleGoalieOnly;
  // A stopped drill already consumed its ice time, food and equipment on each verified shot.
  const result = amateurActivity(settlement ? { ...activity, activeMs: 1 } : activity);
  if(activity.kind==='goalie'&&options.goalieUnitLimit!==undefined){
    for(const skill of result.skills.slice(3)) skill.units=Math.min(skill.units,options.goalieUnitLimit);
  }
  if (settlement) result.goalie = { total: 0, floor: 0 };
  if (activity.kind === 'lesson' && options.lessonUnits != null) {
    for (const gain of result.skills.slice(0, 3)) {
      gain.units = Math.min(gain.units, options.lessonUnits);
    }
  }
  if (
    !row.goalie &&
    ((activity.kind === 'duel' && (!tournament || tournament.faced > 0)) ||
      activity.kind === 'goalie' ||
      (activity.kind === 'open' && activity.ownGoalie))
  ) {
    throw new AppError(
      'amateur_goalie_required',
      'Сначала перейди в Любители, чтобы получить своего вратаря.',
      409,
    );
  }
  const reduction = activity.kind === 'bonus' ? options.settledBonusReduction : undefined;
  const wear =
    reduction === undefined && (!tournament || options.plan)
      ? await spendCareerWear(
          client,
          userId,
          tournament ? { ...tournament, kind: 'tournament', reusedDaily: false } : activity,
          {
            replacementRules: row.replacement_rules,
            nutritionFor: row.nutrition_for,
          },
          options,
        )
      : undefined;
  const occurredAt = options.occurredAt ?? new Date();
  const now = Math.max(
    occurredAt.getTime(),
    row.player?.updatedMs ?? 0,
    row.goalie?.updatedMs ?? 0,
  );
  const duration = 'activeMs' in activity ? activity.activeMs : options.workout?.activeMs ?? 0;
  const training = options.keeperTraining;
  if (row.goalie && training && training.targeted > 0) {
    row.goalie.style = trainKeeper(row.goalie.style, training.focus, training.targeted);
  }
  const player = row.player ?? newAthlete(now);
  const tracked = [
    ...player.skills,
    ...(['open', 'goalie', 'duel'].includes(activity.kind) && row.goalie ? row.goalie.skills : []),
  ];
  const before = tracked.map((s) => s.units);
  apply(
    player,
    now,
    duration,
    result.player,
    result.skills.slice(0, 3),
    reduction ?? wear?.playerReduction ?? 0,
  );
  if (row.goalie)
    apply(
      row.goalie,
      now,
      duration,
      result.goalie,
      result.skills.slice(3),
      wear?.goalieReduction ?? 0,
    );
  await client.query('update amateur_career set player=$2,goalie=$3 where user_id=$1', [
    userId,
    player,
    row.goalie,
  ]);
  const receipt = {
    ...result,
    ...(options.defenseSpent !== undefined ? { defenseSpent: options.defenseSpent } : {}),
    ...(training ? { keeperStyle: row.goalie?.style } : {}),
    // Preserve the actual change across curve thresholds and intervening activities.
    ...(!tournament && ['gym', 'open', 'daily', 'bonus', 'duel'].includes(activity.kind)
      ? { gainedLevels: tracked.map((s, i) => amateurSkillLevel(s.units) - amateurSkillLevel(before[i]!)) }
      : {}),
    ...(wear ? { wear } : {}),
    ...(options.workout ? { workout: options.workout } : {}),
    ...(options.halfway ? { halfway: true } : {}),
    ...(!tournament && ['daily', 'bonus', 'open', 'goalie', 'duel', 'gym','lesson'].includes(activity.kind)
      ? { gainedUnits: tracked.map((s, i) => s.units - before[i]!) }
      : {}),
  };
  await client.query(
    `insert into amateur_career_event(user_id,source,attempt_id,version,occurred_at,activity,result)
    values ($1,$2,$3,$4,$5,$6,$7)`,
    [...key, row.version, occurredAt, activity, receipt],
  );
  return receipt;
}

// The unique tournament_classic_period insert guards both debits in this transaction.
// A reused daily result never closes a standalone tournament period.
export async function settleCareerClassicPeriod(
  client: PoolClient,
  userId: string,
  period: Omit<Parameters<typeof spendCareerPeriod>[2], 'kind'>,
) {
  const wear = await spendCareerPeriod(client, userId, { ...period, kind: 'tournament' });
  if (!wear || !period.shots) return wear;

  // spendCareerPeriod already locked the career row. Only the skater participates.
  const { rows } = await client.query<Pick<Career, 'player'>>(
    'select player from amateur_career where user_id=$1',
    [userId],
  );
  const player = rows[0]!.player ?? newAthlete(period.endedAt.getTime());
  const now = Math.max(player.updatedMs, period.endedAt.getTime());
  const activeMs = Math.max(1, period.ms);
  const daily = amateurActivity({ kind: 'daily', shots: period.shots, activeMs }).player;
  const load = { total: daily.total / 3, floor: daily.floor / 3 };
  apply(player, now, activeMs, load, null, wear.playerReduction);
  await client.query('update amateur_career set player=$2 where user_id=$1', [userId, player]);
  return wear;
}

/** All closing paths, including quota, timeout and early day end, use server period logs. */
export async function recordCareerDaily(client: PoolClient, userId: string, poolId: string) {
  const { rows } = await client.query<{ shots: number; duration: number; ended_at: Date }>(
    `select sum(p.shots_taken)::int as shots,
      greatest(1,round(sum(extract(epoch from (p.ended_at-p.started_at))*1000)))::int as duration,
      max(p.ended_at) as ended_at
     from amateur_career c join day_pool d on d.user_id=c.user_id
     join period_log p on p.day_pool_id=d.id
     where c.user_id=$1 and d.id=$2 and d.state='closed'
     having sum(p.shots_taken)>0`,
    [userId, poolId],
  );
  const summary = rows[0];
  if (!summary) return;
  const periods = await client.query<{
    ms: number;
    hz: number;
    flight: number;
    paid: number;
    plan: WearPlan | null;
  }>(
    `select
    (select career_plan from day_pool where id=$1) as plan,
    count(*) filter (where s.input_payload->>'stickPaid'='true')::int as paid,
    coalesce(sum((s.input_payload->>'flightMs')::float8)
      filter (where p.closed_reason<>'quota' or s.shot_index<p.shots_taken),0)::float8 as flight,
    greatest(0,extract(epoch from (p.ended_at-p.started_at))*1000 -
      1000*greatest(0,p.shots_taken - case when p.closed_reason='quota' then 1 else 0 end))::float8 as ms,
    coalesce(avg((s.input_payload->>'shooterFrequency')::float8),0)::float8 as hz
    from period_log p left join shot_session s on s.day_pool_id=p.day_pool_id and s.period_number=p.period_number
    where p.day_pool_id=$1 group by p.id`,
    [poolId],
  );
  const plan = periods.rows[0]?.plan;
  let distance = 0;
  let nutritionMs = 0;
  for (const { ms, hz, flight } of periods.rows) {
    const skating = plan?.skater ? classicMotion(plan.skater, Math.max(0, ms - flight)).motion : ms;
    distance += movementFor(skating, hz).playerDistance;
    nutritionMs += ms * Math.max(1, hz / 0.75);
  }
  await recordCareerActivity(
    client,
    userId,
    poolId,
    { kind: 'daily', shots: summary.shots, activeMs: summary.duration },
    {
      ...(plan ? { plan } : {}),
      paidShots: periods.rows.reduce((sum, p) => sum + p.paid, 0),
      occurredAt: new Date(summary.ended_at.getTime() - 1),
      movement: { playerDistance: distance, playerHz: 0, goalieDistance: 0 },
      nutritionMs,
    },
  );
}
