import type { FanSummary } from '../social/api.js';
import type { AchievementSummary } from '../achievements/progressSummary.js';
import type { RegularSeasonPodiumCongratulation } from '../api/tournament.js';

export type CompetitionLevel = 'beginner' | 'amateur' | 'professional';

export interface ProfileStats {
  shots: number;
  goals: number;
  accuracy: number;
  playStreakDays: number;
  bestPlayStreakDays?: number;
}

export interface ProfileAchievement {
  id: string;
  photoUrl: string;
  title: string;
  description: string;
  requirement: string;
  category?: string;
  availability?: 'active' | 'future' | 'hidden';
  futureTag?: string | null;
  rewardCurrency?: number;
  rewardStars?: number;
  rewardExperience?: number;
  rewardTokens?: number;
  status?: 'locked' | 'completed_unclaimed' | 'claimed';
  isUnlocked: boolean;
  isClaimable?: boolean;
  unlockedAt?: string;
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

export interface ProfileData {
  social?: FanSummary;
  achievementSummary?: AchievementSummary;
  id: string;
  registeredAt: string;
  displayName: string;
  role?: 'player' | 'admin';
  avatarUrl?: string | null;
  grip: 'right' | 'left';
  competitionLevel: CompetitionLevel;
  beginnerOnboardingCompleted: boolean;
  amateurOnboardingCompleted?: boolean;
  amateurStarterSet?: boolean;
  amateurTransitionStatus?: 'qualifying' | 'onboarding_pending' | 'complete';
  amateurUnlockGoalsRequired: number;
  amateurQualifyingGoals?: number;
  stats: ProfileStats;
  achievements: ProfileAchievement[];
  trophySummary?: {
    regularSeasonWins: number;
    tournamentChampionships: number;
    tournamentPodiums: number;
    completedChallenges: number;
  };
  trophyDetails?: {
    regularSeasonWins: TournamentTrophyDetail[];
    tournamentChampionships: TournamentTrophyDetail[];
    tournamentPodiums: TournamentTrophyDetail[];
    completedChallenges: ChallengeTrophyDetail[];
  };
  unclaimedAchievementsCount?: number;
  unclaimedReferralRewardsCount?: number;
  currencyBalance?: number;
  starBalance?: number;
  experienceBalance?: number;
  registrationProvider?: 'telegram' | 'vk' | 'max';
  registrationProviderId?: string;
  displaySource?: 'telegram' | 'vk' | 'custom';
  linkedProviders?: Array<'telegram' | 'vk' | 'max'>;
  customDisplayName?: string | null;
  bio?: string;
  customFirstName?: string | null;
  customLastName?: string | null;
  customAvatarUrl?: string | null;
  tgId?: string;
  username?: string;
  tgFirstName?: string | null;
  tgLastName?: string | null;
  tgAvatarUrl?: string | null;
  tgUsername?: string | null;
  vkFirstName?: string | null;
  vkLastName?: string | null;
  vkAvatarUrl?: string | null;
  vkUsername?: string | null;
  pendingTournamentCongratulations?: RegularSeasonPodiumCongratulation[];
}

export interface TournamentTrophyDetail {
  id: string;
  title: string;
  imageUrl: string | null;
  startsAt: string | null;
  endsAt: string | null;
  result: string;
}

export interface ChallengeTrophyDetail {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  tasks: Array<{ title: string; progress: number; target: number }>;
}
