import type { Pool, PoolClient } from 'pg';
import { CAREER_UNLOCK_GOALS, getGameSettings } from '../duel/gameSettings.js';
import { AppError } from '../plugins/errors.js';
import { resolveCompetitionLevel, type CompetitionLevel } from './summary.js';

type Queryable = Pool | PoolClient;

export interface AmateurAccessSnapshot {
  competitionLevel: CompetitionLevel;
  unlockGoalsRequired: number;
  qualifyingGoals: number;
  goalsRemaining: number;
  hasFullAccess: boolean;
}

export async function resolveAmateurAccess(
  db: Queryable,
  userId: string,
): Promise<AmateurAccessSnapshot> {
  const { rows } = await db.query<{
    level: number | string;
    daily_goals_total: number | string;
    amateur_access_preserved: boolean;
    career: boolean;
    ready: boolean;
  }>(`select level, daily_goals_total, amateur_access_preserved,
       c.user_id is not null as career,
       u.amateur_onboarding_completed and c.goalie_id is not null as ready
     from users u left join amateur_career c on c.user_id=u.id where u.id = $1`, [userId]);
  const user = rows[0];
  if (!user) throw new AppError('not_found', 'user not found', 404);

  const settings = await getGameSettings(db);
  const level = Number(user.level);
  const qualifyingGoals = Number(user.daily_goals_total);
  const unlockGoalsRequired = user.career ? CAREER_UNLOCK_GOALS : settings.amateur.unlockGoalsRequired;
  const competitionLevel = resolveCompetitionLevel(level, qualifyingGoals, unlockGoalsRequired, user.amateur_access_preserved);

  return {
    competitionLevel,
    unlockGoalsRequired,
    qualifyingGoals,
    goalsRemaining: Math.max(0, unlockGoalsRequired - qualifyingGoals),
    hasFullAccess: user.career ? qualifyingGoals >= unlockGoalsRequired && user.ready : competitionLevel !== 'beginner',
  };
}

export async function assertFullAmateurAccess(
  db: Queryable,
  userId: string,
): Promise<AmateurAccessSnapshot> {
  const access = await resolveAmateurAccess(db, userId);
  if (!access.hasFullAccess) {
    throw new AppError('amateur_level_required', 'amateur league is locked', 403, {
      goalsRemaining: access.goalsRemaining,
      unlockGoalsRequired: access.unlockGoalsRequired,
    });
  }
  return access;
}
