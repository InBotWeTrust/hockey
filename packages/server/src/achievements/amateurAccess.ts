import type { Pool, PoolClient } from 'pg';
import { getGameSettings } from '../duel/gameSettings.js';
import { AppError } from '../plugins/errors.js';
import type { ProfileAchievementDTO } from './service.js';
export const AMATEUR_ACHIEVEMENT_CATEGORIES: readonly string[] = ['duel', 'tournament'];
export const isAmateurAchievementCategory = (category: string) =>
  AMATEUR_ACHIEVEMENT_CATEGORIES.includes(category);
export async function hasAmateurAchievementAccess(
  db: Pool | PoolClient,
  user: string,
): Promise<boolean> {
  const { rows } = await db.query<{
    level: number;
    daily_goals_total: number;
    amateur_access_preserved: boolean;
  }>('select level,daily_goals_total,amateur_access_preserved from users where id=$1', [user]);
  const player = rows[0];
  if (!player) return false;
  if (Number(player.level) >= 2 || player.amateur_access_preserved) return true;
  return (
    Number(player.daily_goals_total) >= (await getGameSettings(db)).amateur.unlockGoalsRequired
  );
}
export function lockAmateurAchievement(card: ProfileAchievementDTO): ProfileAchievementDTO {
  return {
    id: card.id,
    photoUrl: '/profile/achievements-card-art.png',
    title: 'Неизвестное задание',
    description: 'Доступно со статуса «Любитель»',
    requirement: 'Доступно со статуса «Любитель»',
    category: card.category,
    availability: card.availability,
    futureTag: card.futureTag,
    rewardCurrency: 0,
    rewardStars: 0,
    rewardExperience: 0,
    rewardTokens: 0,
    status: 'locked',
    isUnlocked: false,
    isClaimable: false,
    accessRequirement: 'amateur',
  };
}
export async function assertAmateurAchievementAccess(
  db: Pool | PoolClient,
  user: string,
  id: string,
): Promise<void> {
  const { rows } = await db.query<{ category: string }>(
    'select category from achievements where id=$1',
    [id],
  );
  if (
    isAmateurAchievementCategory(rows[0]?.category ?? '') &&
    !(await hasAmateurAchievementAccess(db, user))
  )
    throw new AppError('amateur_level_required', 'Доступно со статуса «Любитель»', 403);
}
