import { apiFetch } from './apiFetch.js';

export type AchievementStatus = 'locked' | 'completed_unclaimed' | 'claimed';
export type AchievementAvailability = 'active' | 'future' | 'hidden';

export interface AchievementDto {
  starterSet?: {
    pending: boolean;
    items: Array<{
      kind: 'stick' | 'skates' | 'nutrition' | 'goalie_skates' | 'goalie_protection';
      charges: number;
    }>;
  };
  id: string;
  photoUrl: string;
  title: string;
  description: string;
  requirement: string;
  category:
    | 'career'
    | 'daily'
    | 'training'
    | 'duel'
    | 'tournament'
    | 'shop'
    | 'rating'
    | 'level'
    | 'fans'
    | 'bar';
  availability: AchievementAvailability;
  futureTag: string | null;
  accessRequirement?: 'amateur';
  barGroup?: string;
  bar?: {
    mode: 'character' | 'online' | 'social';
    game?: string;
    gameLabel?: string;
    character?: string;
  };
  levels?: Array<{
    level: number;
    target: number;
    requirement: string;
    stars: number;
    experience: number;
  }>;
  rewardCurrency: number;
  rewardStars: number;
  rewardExperience: number;
  rewardTokens?: number;
  status: AchievementStatus;
  isUnlocked: boolean;
  isClaimable: boolean;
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

export interface AchievementsResponse {
  achievements: AchievementDto[];
  unclaimedCount: number;
}

export interface ClaimAchievementResponse {
  achievement: AchievementDto;
  stage?: {
    claimed: number;
    opened: number | null;
  };
  rewards: {
    currency: number;
    stars: number;
    experience: number;
    tokens?: number;
  };
  balances: {
    currencyBalance: number;
    starBalance: number;
    experienceBalance: number;
    tokenBalance?: number;
  };
  unclaimedCount: number;
}

export const achievementKeys = {
  all: ['achievements'] as const,
};

export function fetchAchievements(): Promise<AchievementsResponse> {
  return apiFetch<AchievementsResponse>('/achievements');
}

export function claimAchievement(achievementId: string): Promise<ClaimAchievementResponse> {
  return apiFetch<ClaimAchievementResponse>(`/achievements/${achievementId}/claim`, {
    method: 'POST',
  });
}

export interface AchievementNotificationsResponse {
  notifications: Array<{ id: string }>;
  highlightTasks: boolean;
}
export function fetchAchievementNotifications(): Promise<AchievementNotificationsResponse> {
  return apiFetch('/achievements/notifications');
}
export function acknowledgeAchievementNotifications(ids: string[]): Promise<{ ok: boolean }> {
  return apiFetch('/achievements/notifications/seen', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}
