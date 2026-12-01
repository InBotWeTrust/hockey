import type { AchievementDto } from '../api/achievements.js';
import type { AchievementsDataSource } from '../screens/AchievementsScreen.js';

// Local-only illustration of the states in the user's screenshot, not account data.
export function createTrainingCompletionPreview(): AchievementsDataSource {
  const definitions = [
    ['training-monster', 'Тренировочный монстр', 100, 100, true, 15],
    ['rhythm-control', 'Контроль ритма', 50, 90, false, 15],
    ['no-warmup-needed', 'Разминка не нужна', 42, 50, false, 9],
    ['finish-machine', 'Машина на финише', 50, 50, true, 10],
  ] as const;
  const achievements: AchievementDto[] = definitions.map(
    ([id, title, progress, target, done, reward]) => ({
      id,
      title,
      photoUrl: `/achievements/${id}.webp`,
      description: 'Локальный пример по скриншоту.',
      requirement: 'Завершить тренировочное задание.',
      category: 'training',
      availability: 'active',
      futureTag: null,
      rewardCurrency: 0,
      rewardStars: reward,
      rewardExperience: reward,
      status: done ? 'claimed' : 'locked',
      isUnlocked: true,
      isClaimable: false,
      stage: {
        current: 8,
        total: 8,
        requirement: 'Завершить тренировочное задание.',
        progressValue: progress,
        targetValue: target,
        history: Array.from({ length: done ? 8 : 7 }, (_, index) => ({
          stageNumber: index + 1,
          claimedAt: '2026-12-01T00:00:00.000Z',
          requirement: 'Завершить тренировочное задание.',
        })),
      },
    }),
  );
  return {
    competitionLevel: 'amateur',
    fetch: async () => ({ achievements, unclaimedCount: 0 }),
    claim: async () => {
      throw new Error('Read-only local preview');
    },
  };
}
