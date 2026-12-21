import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface StageObservation {
  eventKey: string;
  /** Stable match identity across revisions and final settlement. */
  source?: { key: string; startedAt: Date };
  exactTotal?: boolean;
  occurredAt: Date;
  /** Expensive observations run only for a new event on an unfinished stage. */
  progress:
    | Record<string, number | string | boolean>
    | ((client: PoolClient) => Promise<Record<string, number | string | boolean>>);
  context?: Record<string, unknown>;
  progressMode?: 'max' | 'increment';
}

interface ActiveStageRow {
  stage_number: number;
  opened_at: Date;
  completed_at: Date | null;
  target: Record<string, number | string | boolean>;
  progress: Record<string, number | string | boolean>;
}

export function mergeAchievementStageProgress(
  stored: Record<string, number | string | boolean>,
  observed: Record<string, number | string | boolean>,
): Record<string, number | string | boolean> {
  const merged = { ...stored };
  for (const [key, value] of Object.entries(observed)) {
    const previous = merged[key];
    merged[key] =
      typeof value === 'number' && typeof previous === 'number'
        ? key.startsWith('maximum')
          ? Math.min(previous, value)
          : Math.max(previous, value)
        : value;
  }
  return merged;
}

function incrementAchievementStageProgress(
  stored: Record<string, number | string | boolean>,
  observed: Record<string, number | string | boolean>,
) {
  const merged = { ...stored };
  for (const [key, value] of Object.entries(observed)) {
    const previous = merged[key];
    merged[key] =
      typeof value === 'number'
        ? Number(typeof previous === 'number' ? previous : 0) + value
        : value;
  }
  return merged;
}

function isPool(db: Queryable): db is Pool {
  return !('release' in db) && 'connect' in db && typeof db.connect === 'function';
}

async function inTransaction<T>(db: Queryable, work: (client: PoolClient) => Promise<T>) {
  if (!isPool(db)) return work(db);
  const client = await db.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export function satisfiesTarget(
  progress: Record<string, number | string | boolean>,
  target: Record<string, number | string | boolean>,
): boolean {
  return Object.entries(target).every(([key, expected]) => {
    const actual = progress[key];
    if (actual === undefined || typeof actual !== typeof expected) return false;
    if (typeof expected !== 'number' || typeof actual !== 'number') return actual === expected;
    return key.startsWith('maximum') ? actual <= expected : actual >= expected;
  });
}

export async function openFirstAchievementStages(
  db: Queryable,
  userId: string,
  openedAt: Date,
): Promise<void> {
  await inTransaction(db, async (client) => {
    // Reward claims lock users before stages; background initialization must use the same order.
    await client.query('select id from users where id=$1 for update', [userId]);
    await client.query(
      `insert into user_achievement_stages
       (user_id, achievement_id, stage_number, opened_at)
     select $1, stage.achievement_id, stage.stage_number,
            -- Settlement can initialize the catalogue before accepted shots are processed.
            -- Only new first stages fed by the queue need the earlier observation time.
            case when stage.achievement_id in ('career-goals', 'career-streak')
              then least($2::timestamptz, (
                select occurred_at from duel_shot_progress
                 where user_id = $1 order by occurred_at, event_key limit 1
              ))
              else $2::timestamptz
            end
       from achievement_stages stage
       join achievements achievement on achievement.id = stage.achievement_id
      where stage.stage_number = 1
        and stage.is_enabled
        and achievement.availability = 'active'
        and not exists (
          select 1
            from user_achievement_stages existing
           where existing.user_id = $1
             and existing.achievement_id = stage.achievement_id
        )
     on conflict (user_id, achievement_id, stage_number) do nothing`,
      [userId, openedAt],
    );
  });
}

export async function observeAchievementStage(
  db: Queryable,
  userId: string,
  achievementId: string,
  observation: StageObservation,
): Promise<{ completed: boolean; stageNumber: number | null }> {
  return inTransaction(db, async (client) => {
    await openFirstAchievementStages(client, userId, observation.occurredAt);
    const current = await client.query<ActiveStageRow>(
      `select user_stage.stage_number, user_stage.opened_at, user_stage.completed_at,
              stage.target, user_stage.progress
         from user_achievement_stages user_stage
         join achievement_stages stage
           on stage.achievement_id = user_stage.achievement_id
          and stage.stage_number = user_stage.stage_number
        where user_stage.user_id = $1
          and user_stage.achievement_id = $2
          and user_stage.claimed_at is null
          and stage.is_enabled
        order by user_stage.stage_number desc
        limit 1
        for update of user_stage`,
      [userId, achievementId],
    );
    const active = current.rows[0];
    if (active === undefined) return { completed: false, stageNumber: null };
    if (active.completed_at !== null || observation.occurredAt < active.opened_at) {
      return { completed: false, stageNumber: active.stage_number };
    }

    if (observation.source) {
      if (active.stage_number > 1 && observation.source.startedAt < active.opened_at)
        return { completed: false, stageNumber: active.stage_number };
      const used = await client.query(
        `select 1 from user_achievement_stages where user_id=$1 and achievement_id=$2
           and stage_number<>$3 and completion_context->>'sourceKey'=$4 and completed_at is not null`,
        [userId, achievementId, active.stage_number, observation.source.key],
      );
      if (used.rowCount) return { completed: false, stageNumber: active.stage_number };
    }
    const event = await client.query(
      `insert into achievement_stage_events
         (user_id, achievement_id, event_key, stage_number, occurred_at)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id, achievement_id, event_key) do nothing
       returning event_key`,
      [userId, achievementId, observation.eventKey, active.stage_number, observation.occurredAt],
    );
    if (event.rowCount === 0) return { completed: false, stageNumber: active.stage_number };

    const observedProgress =
      typeof observation.progress === 'function'
        ? await observation.progress(client)
        : observation.progress;

    const displayProgress =
      observation.progressMode === 'increment'
        ? incrementAchievementStageProgress(active.progress ?? {}, observedProgress)
        : mergeAchievementStageProgress(active.progress ?? {}, observedProgress);
    // A single game must satisfy all of its qualifiers. Independent maxima
    // from different games are useful for display, but are not a valid result.
    const completed =
      (!observation.exactTotal || observedProgress.total === active.target.total) &&
      satisfiesTarget(
        observation.progressMode === 'increment' ? displayProgress : observedProgress,
        active.target,
      );
    await client.query(
      `update user_achievement_stages
          set progress = $4::jsonb,
              completed_at = case when $5 then $6 else completed_at end,
              completion_context = case when $5 then $7::jsonb else completion_context end
        where user_id = $1 and achievement_id = $2 and stage_number = $3`,
      [
        userId,
        achievementId,
        active.stage_number,
        JSON.stringify(displayProgress),
        completed,
        observation.occurredAt,
        JSON.stringify({
          ...observation.context,
          eventKey: observation.eventKey,
          ...(observation.source ? { sourceKey: observation.source.key } : {}),
        }),
      ],
    );

    return { completed, stageNumber: active.stage_number };
  });
}
