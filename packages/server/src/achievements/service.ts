import { hasAmateurAchievementAccess, isAmateurAchievementCategory, lockAmateurAchievement } from './amateurAccess.js';
import {decorateBarAchievement,hasBarAmateurAccess} from './barAccess.js';
import type { Pool, PoolClient } from 'pg';
import { observeFanAchievement } from './fanStages.js';
import { starterSet, type StarterItems } from '../onboarding/starterGrant.js';
import type { GameSettings } from '../duel/gameSettings.js';
import { observeAchievementStage, openFirstAchievementStages } from './stageProgress.js';
import { USER_ACTIVITY_STREAK_CTES } from '../profile/activityStreak.js';

type Queryable = Pool | PoolClient;

export interface AchievementCompletionCandidate {
  userId: string;
  achievementId: string;
  achievedAt: Date;
  context: Record<string, unknown>;
}

export type AchievementStatus = 'locked' | 'completed_unclaimed' | 'claimed';
export type AchievementAvailability = 'active' | 'future' | 'hidden';

export interface AchievementStats {
  lifetimeShots: number;
  lifetimeGoals: number;
  level: number;
}

export interface ProfileAchievementDTO {
  starterSet?: ReturnType<typeof starterSet>;
  id: string;
  photoUrl: string;
  title: string;
  description: string;
  requirement: string;
  category: string;
  availability: AchievementAvailability;
  futureTag: string | null;
  rewardCurrency: number;
  rewardStars: number;
  rewardExperience: number;
  rewardTokens: number;
  status: AchievementStatus;
  isUnlocked: boolean;
  isClaimable: boolean;
  accessRequirement?: 'amateur';
  barGroup?: string;
  bar?: {mode:'character'|'online'|'social';game:string;gameLabel:string;character:string};
  completedAt?: string;
  claimedAt?: string;
  stage?: {
    current: number;
    total: number;
    requirement: string;
    progressValue: number;
    targetValue: number;
    history: Array<{ stageNumber: number; claimedAt: string; requirement: string }>;
  };
}

interface AchievementRow {
  starter_items: StarterItems | null;
  pending_starter: boolean;
  id: string;
  photo_url: string;
  title: string;
  description: string;
  requirement: string;
  category: string;
  availability: AchievementAvailability;
  future_tag: string | null;
  reward_currency: number | string;
  reward_stars: number | string;
  reward_experience: number | string;
  reward_tokens: number | string;
  completed_at: Date | null;
  claimed_at: Date | null;
  stage_number: number | null;
  stage_total: number | string | null;
  stage_requirement: string | null;
  stage_target: Record<string, number | string | boolean> | null;
  stage_progress: Record<string, number | string | boolean> | null;
  stage_reward_currency: number | string | null;
  stage_reward_stars: number | string | null;
  stage_reward_experience: number | string | null;
  stage_reward_tokens: number | string | null;
  stage_completed_at: Date | null;
  stage_claimed_at: Date | null;
  stage_history: Array<{ stageNumber: number; claimedAt: string; requirement: string }> | null;
}

const STAT_ACHIEVEMENT_RULES = [
  {
    id: 'first-goal',
    isSatisfied: (stats: AchievementStats) => stats.lifetimeGoals >= 1,
  },
] as const;

const COMPOUND_EVENT_STAGE_IDS = new Set([
  'third-period-decides',
  'underdog',
  'classic-speed',
  'no-error-express',
  'no-error-mix',
  'no-error-classic',
  'series-comeback',
]);

export function resolveStageDisplayProgress({
  achievementId,
  target,
  progress,
  completed,
}: {
  achievementId: string;
  target: Record<string, number | string | boolean>;
  progress: Record<string, number | string | boolean>;
  completed: boolean;
}): { progressValue: number; targetValue: number } {
  if (COMPOUND_EVENT_STAGE_IDS.has(achievementId)) {
    return { progressValue: completed ? 1 : 0, targetValue: 1 };
  }

  const targetEntries = Object.entries(target).filter(([, value]) => typeof value === 'number') as
    Array<[string, number]>;
  const targetEntry = targetEntries.find(([key]) =>
    [
      'followers',
      'total',
      'goalStreak',
      'accuracyPercent',
      'minimumFirstTwoGoals',
      'endingGoalStreak',
      'recoveryGoalStreak',
      'days',
      'openingGoalStreak',
      'minimumExperienceDifference',
      'wins',
      'minimumMargin',
      'goals',
      'placements',
      'appearances',
      'minimumDeficit',
      'maximumNonGoals',
    ].includes(key),
  );
  return {
    progressValue: Number(targetEntry === undefined ? 0 : (progress[targetEntry[0]] ?? 0)),
    targetValue: targetEntry?.[1] ?? 0,
  };
}

function mapAchievementRow(row: AchievementRow): ProfileAchievementDTO {
  const kit = row.id === 'amateur-ticket' && row.starter_items;
  const isTiered = row.stage_number !== null;
  const completedAt = isTiered ? row.stage_completed_at : row.completed_at;
  const claimedAt = isTiered ? row.stage_claimed_at : row.claimed_at;
  const status: AchievementStatus =
    completedAt === null ? 'locked' : claimedAt === null ? 'completed_unclaimed' : 'claimed';

  const displayProgress = resolveStageDisplayProgress({
    achievementId: row.id,
    target: row.stage_target ?? {},
    progress: row.stage_progress ?? {},
    completed: completedAt !== null,
  });

  return {
    id: row.id,
    photoUrl: row.photo_url,
    title: row.title,
    description: row.description,
    requirement: row.stage_requirement ?? row.requirement,
    category: row.category,
    availability: row.availability,
    futureTag: row.future_tag,
    rewardCurrency: Number(row.stage_reward_currency ?? row.reward_currency),
    rewardStars: Number(row.stage_reward_stars ?? row.reward_stars),
    rewardExperience: Number(row.stage_reward_experience ?? row.reward_experience),
    rewardTokens: Number(row.stage_reward_tokens ?? row.reward_tokens),
    status,
    isUnlocked: completedAt !== null,
    isClaimable: !kit && status === 'completed_unclaimed',
    ...(kit ? {
      starterSet: starterSet(kit, row.pending_starter),
      requirement: 'Забей 100 голов в ежедневной игре.',
      description: 'При переходе в Любители ты получишь два стартовых комплекта.',
      rewardCurrency: 0, rewardStars: 0, rewardExperience: 0, rewardTokens: 0,
    } : {}),
    ...(completedAt !== null ? { completedAt: completedAt.toISOString() } : {}),
    ...(claimedAt !== null ? { claimedAt: claimedAt.toISOString() } : {}),
    ...(isTiered
      ? {
          stage: {
            current: row.stage_number!,
            total: Number(row.stage_total ?? 0),
            requirement: row.stage_requirement!,
            ...displayProgress,
            history: (row.stage_history ?? []).map((history) => ({
              ...history,
              claimedAt: new Date(history.claimedAt).toISOString(),
            })),
          },
        }
      : {}),
  };
}

export async function completeAchievements(
  db: Queryable,
  userId: string,
  achievementIds: string[],
  context: Record<string, unknown> = {},
): Promise<void> {
  const achievedAt = new Date();
  await completeAchievementCandidates(
    db,
    achievementIds.map((achievementId) => ({ userId, achievementId, achievedAt, context })),
  );
}

export async function completeAchievementCandidates(
  db: Queryable,
  candidates: readonly AchievementCompletionCandidate[],
): Promise<{ attempted: number; inserted: number }> {
  const uniqueCandidates = new Map<string, AchievementCompletionCandidate>();
  for (const candidate of candidates) {
    const key = `${candidate.userId}\u0000${candidate.achievementId}`;
    const existing = uniqueCandidates.get(key);
    if (existing === undefined || candidate.achievedAt < existing.achievedAt) {
      uniqueCandidates.set(key, candidate);
    }
  }

  if (uniqueCandidates.size === 0) return { attempted: 0, inserted: 0 };

  const payload = [...uniqueCandidates.values()].map((candidate) => ({
    user_id: candidate.userId,
    achievement_id: candidate.achievementId,
    achieved_at: candidate.achievedAt.toISOString(),
    context: candidate.context,
  }));
  const result = await db.query(
    `insert into user_achievements
       (user_id, achievement_id, completed_at, completion_context)
     select candidate.user_id, candidate.achievement_id, candidate.achieved_at, candidate.context
       from jsonb_to_recordset($1::jsonb) as candidate(
         user_id uuid,
         achievement_id text,
         achieved_at timestamptz,
         context jsonb
       )
       join achievements achievement on achievement.id = candidate.achievement_id
      where achievement.availability = 'active'
        and (candidate.achievement_id <> 'amateur-ticket' or not exists (
          select 1 from amateur_career where user_id = candidate.user_id
        ))
     on conflict (user_id, achievement_id) do nothing
     returning achievement_id`,
    [JSON.stringify(payload)],
  );

  return { attempted: uniqueCandidates.size, inserted: result.rowCount ?? 0 };
}

export const grantAchievements = completeAchievements;

// The ticket for career players is settled separately by the onboarding transaction.
const legacyTicketEligible = `u.daily_goals_total >= coalesce(
  $2::int,
  (select (value #>> '{}')::int from game_settings where key = 'amateur.unlock_goals_required'),
  300
) and not exists (select 1 from amateur_career where user_id = u.id)`;

export async function qualifiesForLegacyTicket(db: Queryable, userId: string): Promise<boolean> {
  const { rows } = await db.query<{ eligible: boolean }>(
    `select ${legacyTicketEligible} as eligible from users u where u.id = $1`,
    [userId, null],
  );
  return rows[0]?.eligible === true;
}

export async function grantStatAchievements(
  db: Queryable,
  userId: string,
  stats: AchievementStats,
  suppliedSettings?: GameSettings,
): Promise<void> {
  const achievementIds: string[] = STAT_ACHIEVEMENT_RULES.filter((rule) =>
    rule.isSatisfied(stats),
  ).map((rule) => rule.id);
  const { rows } = await db.query<{ eligible: boolean; paid: boolean }>(
    `select ${legacyTicketEligible} as eligible,
            exists (select 1 from payments where user_id = u.id and status = 'paid') as paid
       from users u where u.id = $1`,
    [userId, suppliedSettings?.amateur.unlockGoalsRequired ?? null],
  );
  if (rows[0]?.eligible) achievementIds.push('amateur-ticket');
  if (rows[0]?.paid) achievementIds.push('wallet');
  await completeAchievements(db, userId, achievementIds, { source: 'stats', stats });
}

export async function fetchAchievementCatalogueForUser(
  db: Queryable,
  userId: string,
  opts: { includeHidden?: boolean; claimedOnly?: boolean } = {},
): Promise<ProfileAchievementDTO[]> {
  await openFirstAchievementStages(db, userId, new Date());
  await observeFanAchievement(db, userId);
  const clauses = [opts.includeHidden === true ? 'true' : `a.availability <> 'hidden'`];
  if (opts.claimedOnly === true) {
    clauses.push('(ua.claimed_at is not null or stage_state.stage_claimed_at is not null)');
  }

  const { rows } = await db.query<AchievementRow>(
    `select a.id, a.photo_url, a.title, a.description, a.requirement,
            a.category, a.availability, a.future_tag,
            coalesce((ua.reward_snapshot->>'currency')::int,a.reward_currency) as reward_currency,
            coalesce((ua.reward_snapshot->>'stars')::int,a.reward_stars) as reward_stars,
            coalesce((ua.reward_snapshot->>'experience')::int,a.reward_experience) as reward_experience,
            coalesce((ua.reward_snapshot->>'tokens')::int,a.reward_tokens) as reward_tokens,
            ua.completed_at, ua.claimed_at,
            case when a.id='amateur-ticket' and rules.version is not null then coalesce(ua.completion_context->'items',rules.starter_items) end as starter_items,
            case when a.id='amateur-ticket' and rules.version is not null then
              ua.claimed_at is null and (select daily_goals_total>=100 from users where id=$1) end as pending_starter,
            stage_state.stage_number, stage_state.stage_total,
            stage_state.stage_requirement, stage_state.stage_target, stage_state.stage_progress,
            stage_state.stage_reward_currency, stage_state.stage_reward_stars,
            stage_state.stage_reward_experience, stage_state.stage_reward_tokens,
            stage_state.stage_completed_at, stage_state.stage_claimed_at,
            coalesce(stage_history.history, '[]'::jsonb) as stage_history
       from achievements a
       left join amateur_career career on career.user_id = $1 and a.id='amateur-ticket'
       left join amateur_career_rules rules on rules.version=career.version
       left join user_achievements ua
         on ua.achievement_id = a.id and ua.user_id = $1
       left join lateral (
         select user_stage.stage_number,
                (select count(*) from achievement_stages count_stage
                  where count_stage.achievement_id = a.id and count_stage.is_enabled) as stage_total,
                stage.requirement as stage_requirement,
                stage.target as stage_target,
                user_stage.progress as stage_progress,
                coalesce((user_stage.reward_snapshot->>'currency')::int,stage.reward_currency) as stage_reward_currency,
                coalesce((user_stage.reward_snapshot->>'stars')::int,stage.reward_stars) as stage_reward_stars,
                coalesce((user_stage.reward_snapshot->>'experience')::int,stage.reward_experience) as stage_reward_experience,
                coalesce((user_stage.reward_snapshot->>'tokens')::int,stage.reward_tokens) as stage_reward_tokens,
                user_stage.completed_at as stage_completed_at,
                user_stage.claimed_at as stage_claimed_at
           from user_achievement_stages user_stage
           join achievement_stages stage
             on stage.achievement_id = user_stage.achievement_id
            and stage.stage_number = user_stage.stage_number
          where user_stage.user_id = $1 and user_stage.achievement_id = a.id
          order by (user_stage.claimed_at is null) desc, user_stage.stage_number desc
          limit 1
       ) stage_state on true
       left join lateral (
         select jsonb_agg(
                  jsonb_build_object(
                    'stageNumber', history_stage.stage_number,
                    'claimedAt', history_stage.claimed_at,
                    'requirement', definition.requirement
                  ) order by history_stage.stage_number
                ) as history
           from user_achievement_stages history_stage
           join achievement_stages definition
             on definition.achievement_id = history_stage.achievement_id
            and definition.stage_number = history_stage.stage_number
          where history_stage.user_id = $1
            and history_stage.achievement_id = a.id
            and history_stage.claimed_at is not null
       ) stage_history on true
      where ${clauses.join(' and ')}
      order by a.sort_order asc`,
    [userId],
  );

  const amateur = rows.some(row=>row.category==='bar') ? await hasBarAmateurAccess(db,userId) : false;
  const hockeyAccess = rows.some(row=>isAmateurAchievementCategory(row.category)) ? await hasAmateurAchievementAccess(db,userId) : false;
  return rows.map(row=>isAmateurAchievementCategory(row.category) && !hockeyAccess ? lockAmateurAchievement(mapAchievementRow(row)) : decorateBarAchievement(mapAchievementRow(row),amateur));
}

export interface CareerGoalObservation {
  eventKey: string;
  occurredAt: Date;
  mode: string;
  lifetimeTotal: number;
}

const CAREER_GOAL_MODES = new Set(['daily', 'amateur_duel', 'tournament_classic']);

export async function observeCareerGoal(
  db: Queryable,
  userId: string,
  observation: CareerGoalObservation,
): Promise<{ completed: boolean; stageNumber: number | null }> {
  if (!CAREER_GOAL_MODES.has(observation.mode)) {
    return { completed: false, stageNumber: null };
  }
  return observeAchievementStage(db, userId, 'career-goals', {
    eventKey: observation.eventKey,
    occurredAt: observation.occurredAt,
    progress: { total: observation.lifetimeTotal },
    context: { mode: observation.mode },
  });
}

export async function observeCareerExperience(
  db: Queryable,
  userId: string,
  observation: { eventKey: string; occurredAt: Date; lifetimeTotal: number },
) {
  return observeAchievementStage(db, userId, 'career-experience', {
    eventKey: observation.eventKey,
    occurredAt: observation.occurredAt,
    progress: { total: observation.lifetimeTotal },
  });
}

export async function observeCareerStreak(
  db: Queryable,
  userId: string,
  observation: { eventKey: string; occurredAt: Date; recordDays: number },
) {
  return observeAchievementStage(db, userId, 'career-streak', {
    eventKey: observation.eventKey,
    occurredAt: observation.occurredAt,
    progress: { days: observation.recordDays },
  });
}

export async function observeCareerActivityStreak(db: Queryable, userId: string, occurredAt: Date) {
  const day = await db.query<{ activity_day: string }>(
    `select ($2::timestamptz at time zone timezone)::date::text as activity_day from users where id=$1`,
    [userId, occurredAt],
  );
  if (!day.rows[0]) return { completed: false, stageNumber: null };
  return observeAchievementStage(db, userId, 'career-streak', {
    eventKey: `activity-day:${day.rows[0].activity_day}`,
    occurredAt,
    // Deduplication and the stage lock precede this history scan. Later shots
    // that day, or an already completed stage, do not need to recompute it.
    progress: async client => {
      const { rows } = await client.query<{ activity_day: string; best_days: number }>(
        `with ${USER_ACTIVITY_STREAK_CTES}
         select (date_trunc('day', $2::timestamptz at time zone users.timezone))::date::text as activity_day,
                coalesce(historical_streaks.best_days, 0)::int as best_days
           from users
           left join historical_streaks on historical_streaks.user_id = users.id
          where users.id = $1`,
        [userId, occurredAt],
      );
      return { days: Number(rows[0]?.best_days ?? 0) };
    },
  });
}

export async function fetchProfileAchievements(
  db: Queryable,
  userId: string,
  stats: AchievementStats,
): Promise<ProfileAchievementDTO[]> {
  await grantStatAchievements(db, userId, stats);
  return fetchAchievementCatalogueForUser(db, userId);
}
