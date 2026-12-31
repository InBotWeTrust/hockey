import { sound } from '../audio/world.js';
import '../achievements/barAchievements.css';
import { useOnboardingGate } from '../onboarding/OnboardingGate.js';
import { SectionLoading } from '../components/SectionLoading.js';
import { useVenueNavigation, useVenueAttention } from '../components/VenuePanorama.js';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { triggerHaptic } from '../feedback/haptics.js';
import {
  ArrowLeft,
  LockKeyhole,
  Check,
  CircleDollarSign,
  Star,
  Ticket,
  TrendingUp,
  X,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  achievementKeys,
  claimAchievement,
  fetchAchievements,
  type AchievementDto,
  type AchievementsResponse,
  type ClaimAchievementResponse,
} from '../api/achievements.js';
import { formatAchievementProgress } from '../achievements/formatProgress.js';
import { summarizeAchievementProgress } from '../achievements/progressSummary.js';
import { AchievementDetailsContent } from '../achievements/AchievementDetailsContent.js';
import { achievementThumbnailUrl } from '../achievements/artwork.js';
import {
  countClaimableWeeklyChallenges,
  fetchWeeklyChallenge,
  weeklyChallengeKeys,
} from '../api/weeklyChallenge.js';
import { rewardColor, type RewardTone } from '../app/rewardColors.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { useAuthStore } from '../auth/authStore.js';
import { updateCachedInventoryBalances, updateCachedProfileBalances } from '../app/queryClient.js';

type AchievementFilter =
  | 'all'
  | 'claimable'
  | 'career'
  | 'bar'
  | 'daily'
  | 'training'
  | 'duel'
  | 'tournament'
  | 'shop'
  | 'fans'
  | 'future';
type AchievementPageTab = 'achievements' | 'challenges';

const FILTERS: Array<{ id: AchievementFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'claimable', label: 'Забрать' },
  { id: 'career', label: 'Карьера' },
  { id: 'daily', label: 'Ежедневная' },
  { id: 'training', label: 'Тренировка' },
  { id: 'duel', label: 'Дуэли' },
  { id: 'tournament', label: 'Турниры' },
  { id: 'bar', label: 'Бар' },
  { id: 'shop', label: 'Магазин' },
  { id: 'future', label: 'Будущее' },
];
const ACHIEVEMENT_PAGE_TABS: Array<{ id: AchievementPageTab; label: string }> = [
  { id: 'achievements', label: 'Задания' },
  { id: 'challenges', label: 'Челленджи' },
];
const BAR_FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'social', label: 'Общее' },
  { id: 'darts', label: 'Дартс' },
  { id: 'billiards', label: 'Бильярд' },
  { id: 'checkers', label: 'Шашки' },
  { id: 'ochko', label: 'Очко' },
  { id: 'armwrestling', label: 'Армрестлинг' },
  { id: 'battleship', label: 'Морской бой' },
  { id: 'durak', label: 'Дурак' },
];

function categoryMatches(achievement: AchievementDto, filter: AchievementFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'claimable') return achievement.isClaimable;
  if (filter === 'future') return achievement.availability === 'future';
  return achievement.category === filter;
}

function statusText(achievement: AchievementDto): string {
  if (achievement.availability === 'future') return 'Скоро';
  if (achievement.status === 'claimed') return 'Получено';
  if (achievement.starterSet?.pending) return 'Переход доступен';
  return 'Не получено';
}

function rewardParts(
  rewards: { currency: number; stars: number; experience: number; tokens: number },
  opts: { plus?: boolean } = {},
): string[] {
  return rewardPartItems(rewards, opts).map((part) => part.text);
}

function rewardPartItems(
  rewards: { currency: number; stars: number; experience: number; tokens: number },
  opts: { plus?: boolean } = {},
): Array<{ tone: RewardTone; text: string; value: number }> {
  const prefix = opts.plus === true ? '+' : '';
  return [
    rewards.currency > 0
      ? {
          tone: 'coin' as const,
          text: `${prefix}${rewards.currency} монет`,
          value: rewards.currency,
        }
      : null,
    rewards.stars > 0
      ? { tone: 'star' as const, text: `${prefix}${rewards.stars} зв.`, value: rewards.stars }
      : null,
    rewards.experience > 0
      ? {
          tone: 'experience' as const,
          text: `${prefix}${rewards.experience} опыта`,
          value: rewards.experience,
        }
      : null,
    rewards.tokens > 0
      ? {
          tone: 'token' as const,
          text: `${prefix}${rewards.tokens} токенов`,
          value: rewards.tokens,
        }
      : null,
  ].filter((part): part is { tone: RewardTone; text: string; value: number } => part !== null);
}

function rewardText(achievement: AchievementDto): string {
  return rewardParts({
    currency: achievement.rewardCurrency,
    stars: achievement.rewardStars,
    experience: achievement.rewardExperience,
    tokens: achievement.rewardTokens ?? 0,
  }).join(' · ');
}

function rewardToastIcon(tone: RewardTone): JSX.Element {
  if (tone === 'coin') {
    return (
      <CircleDollarSign
        size={15}
        strokeWidth={2.55}
        data-testid="achievement-reward-icon-coins"
        aria-hidden="true"
      />
    );
  }
  if (tone === 'star') {
    return (
      <Star
        size={15}
        strokeWidth={2.55}
        fill="currentColor"
        data-testid="achievement-reward-icon-stars"
        aria-hidden="true"
      />
    );
  }
  if (tone === 'experience') {
    return (
      <TrendingUp
        size={15}
        strokeWidth={2.55}
        data-testid="achievement-reward-icon-experience"
        aria-hidden="true"
      />
    );
  }
  return <Ticket size={15} strokeWidth={2.55} aria-hidden="true" />;
}

function rewardCardIcon(tone: RewardTone): JSX.Element {
  if (tone === 'coin') return <CircleDollarSign size={12} aria-hidden="true" />;
  if (tone === 'star') return <Star size={12} fill="currentColor" aria-hidden="true" />;
  if (tone === 'experience') return <TrendingUp size={12} aria-hidden="true" />;
  return <Ticket size={12} aria-hidden="true" />;
}

export interface AchievementsDataSource {
  initialFilter?: AchievementFilter;
  competitionLevel: 'beginner' | 'amateur';
  fetch: () => Promise<AchievementsResponse>;
  claim: (id: string) => Promise<ClaimAchievementResponse>;
}

export function AchievementsScreen({
  profileContext = false,
  dataSource,
}: {
  profileContext?: boolean;
  dataSource?: AchievementsDataSource;
}): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authenticatedLevel = useAuthStore((state) => state.user?.competitionLevel ?? null);
  const competitionLevel = dataSource?.competitionLevel ?? authenticatedLevel;
  const backRoute = profileContext ? '/profile' : '/sections';
  const weeklyChallengeRoute = profileContext
    ? '/profile/achievements/weekly-challenge'
    : '/achievements/weekly-challenge';
  const [searchParams] = useSearchParams();
  const [filter, setFilter] = useState<AchievementFilter>(() =>
    searchParams.get('filter') === 'claimable'
      ? 'claimable'
      : searchParams.get('filter') === 'bar'
        ? 'bar'
        : dataSource?.initialFilter ?? (dataSource ? 'bar' : 'all'),
  );
  const [selected, setSelected] = useState<AchievementDto | null>(null);
  const gate = useOnboardingGate();
  const continueStory = useMutation({
    mutationFn: () => gate.refreshAfterGameExit(),
    onSuccess: () => setSelected(null),
  });
  const [barFilter, setBarFilter] = useState('all');
  const [claimedReward, setClaimedReward] = useState<{
    title: string;
    currency: number;
    stars: number;
    experience: number;
    tokens: number;
    nextLevelOpened: boolean;
  } | null>(null);

  const achievementsQuery = useQuery({
    queryKey: achievementKeys.all,
    queryFn: dataSource?.fetch ?? fetchAchievements,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const weeklyChallengeQuery = useQuery({
    queryKey: weeklyChallengeKeys.current,
    queryFn: fetchWeeklyChallenge,
    enabled: !dataSource,
  });
  const achievements = achievementsQuery.data?.achievements ?? [];
  const achievementsAttention = (achievementsQuery.data?.unclaimedCount ?? 0) > 0;
  const hasClaimableAchievements = achievements.some((achievement) => achievement.isClaimable);
  const visibleFilters = useMemo(
    () => FILTERS.filter((item) => item.id !== 'claimable' || hasClaimableAchievements),
    [hasClaimableAchievements],
  );
  const challengeAttention =
    competitionLevel !== 'beginner' &&
    countClaimableWeeklyChallenges([
      weeklyChallengeQuery.data?.challenge,
      ...(weeklyChallengeQuery.data?.pendingRewards ?? []),
    ]) > 0;
  const venue = useVenueNavigation();
  useVenueAttention('tasks', achievementsQuery.data?.unclaimedCount ?? 0);
  useVenueAttention(
    'challenges',
    competitionLevel === 'beginner'
      ? 0
      : countClaimableWeeklyChallenges([
          weeklyChallengeQuery.data?.challenge,
          ...(weeklyChallengeQuery.data?.pendingRewards ?? []),
        ]),
  );
  const filtered = useMemo(
    () =>
      achievements.filter(
        (achievement) =>
          categoryMatches(achievement, filter) &&
          (filter !== 'bar' ||
            barFilter === 'all' ||
            (achievement.bar?.game ?? achievement.barGroup) === barFilter),
      ),
    [achievements, filter, barFilter],
  );
  const filterCounts = useMemo(() => {
    return new Map(
      visibleFilters.map((item) => {
        const matching = achievements.filter((achievement) =>
          categoryMatches(achievement, item.id),
        );
        return [item.id, summarizeAchievementProgress(matching)] as const;
      }),
    );
  }, [achievements, visibleFilters]);
  const selectedFilterCounts = (filter === 'bar'
    ? summarizeAchievementProgress(filtered)
    : filterCounts.get(filter)) ?? {
    completed: 0,
    total: 0,
    levels: { completed: 0, total: 0 },
  };

  useEffect(() => {
    if (
      achievementsQuery.isSuccess &&
      !achievementsQuery.isFetching &&
      filter === 'claimable' &&
      !hasClaimableAchievements
    )
      setFilter('all');
  }, [filter, hasClaimableAchievements, achievementsQuery.isSuccess, achievementsQuery.isFetching]);

  const claimMutation = useMutation({
    mutationFn: (achievementId: string) => (dataSource?.claim ?? claimAchievement)(achievementId),
    onSuccess: (response) => {
      sound(response.stage?.opened != null?'level':'achievement');
      triggerHaptic('success');
      queryClient.setQueryData(achievementKeys.all, {
        achievements: achievements.map((achievement) =>
          achievement.id === response.achievement.id ? response.achievement : achievement,
        ),
        unclaimedCount: response.unclaimedCount,
      });
      void queryClient.invalidateQueries({ queryKey: ['achievements'] });
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      updateCachedProfileBalances(queryClient, response.balances);
      updateCachedInventoryBalances(queryClient, response.balances);
      setSelected(null);
      setClaimedReward({
        title: response.achievement.title,
        currency: response.rewards.currency,
        stars: response.rewards.stars,
        experience: response.rewards.experience,
        tokens: response.rewards.tokens ?? 0,
        nextLevelOpened: response.stage?.opened != null,
      });
      window.setTimeout(() => setClaimedReward(null), 5000);
    },
    onError: () => triggerHaptic('error'),
  });

  return (
    <main
      className="screen achievements-screen"
      style={{
        padding: 'calc(22px + var(--app-safe-top)) 14px 24px',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: 760,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => navigate(backRoute)}
            aria-label="Назад"
            title="Назад"
            style={{
              width: 40,
              height: 40,
              minWidth: 40,
              minHeight: 40,
              borderRadius: 999,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={16} />
          </button>
          <h1
            className="screen-title-on-arena"
            style={{ margin: 0, minWidth: 0, fontSize: 24, fontWeight: 800 }}
          >
            Задания
          </h1>
        </div>
        {!venue && !dataSource && (
          <SegmentedTabs
            items={ACHIEVEMENT_PAGE_TABS.map((tab) => ({
              ...tab,
              attention: tab.id === 'achievements' ? achievementsAttention : challengeAttention,
            }))}
            activeTab="achievements"
            ariaLabel="Разделы заданий"
            onChange={(tab) => {
              if (tab === 'challenges') navigate(weeklyChallengeRoute);
            }}
          />
        )}
        <div className="section-label section-label--page achievement-counts">
          Задания · {selectedFilterCounts.completed}/{selectedFilterCounts.total}, уровни ·{' '}
          {selectedFilterCounts.levels.completed}/{selectedFilterCounts.levels.total}
        </div>
        <SegmentedTabs
          items={visibleFilters.map((item) => ({
            ...item,
            attention: item.id === 'claimable' && hasClaimableAchievements,
            ...(item.id === 'claimable' ? { attentionSize: 'small' as const } : {}),
          }))}
          activeTab={filter}
          ariaLabel="Фильтр заданий"
          onChange={setFilter}
          scrollable
        />

        {filter === 'bar' && achievementsQuery.isSuccess && (
          <SegmentedTabs
            items={BAR_FILTERS.map((item) => {
              const tasks = achievements.filter((a) => (a.bar?.game ?? a.barGroup) === item.id);
              const locked = tasks.length > 0 && tasks.every((a) => a.accessRequirement);
              return { ...item, disabled: locked, ...(locked ? { label: 'Недоступно' } : {}) };
            }).sort((a, b) => Number(a.disabled) - Number(b.disabled))}
            activeTab={barFilter}
            ariaLabel="Игры бара"
            onChange={setBarFilter}
            scrollable
          />
        )}

        {achievementsQuery.isLoading ? (
          <SectionLoading />
        ) : (
          <div className="achievement-list">
            {filtered.length === 0 && (
              <p className="section-label">В этой категории пока нет доступных заданий.</p>
            )}
            {filtered.map((achievement) => (
              <AchievementCard
                key={achievement.id}
                achievement={achievement}
                onOpen={() => {
                  if (!achievement.accessRequirement) setSelected(achievement);
                }}
                onClaim={() => claimMutation.mutate(achievement.id)}
                claimDisabled={claimMutation.isPending}
              />
            ))}
          </div>
        )}
      </section>

      {selected && (
        <AccessibleModal
          title={selected.title}
          onRequestClose={() => setSelected(null)}
          closeBlocked={claimMutation.isPending}
          cardClassName="achievement-details-modal achievement-details-modal--crisp"
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть окно"
              disabled={claimMutation.isPending}
              onClick={() => setSelected(null)}
            >
              <X size={15} />
            </button>
          }
          cardStyle={{
            width: 'min(320px, calc(100vw - 40px))',
            maxHeight: 'calc(100dvh - 20px - var(--app-safe-top) - var(--app-safe-bottom))',
            overflowY: 'auto',
            position: 'relative',
          }}
        >
          <AchievementDetailsContent achievement={selected} />
          {selected.starterSet?.pending && (
            <div className="modal-actions">
              {continueStory.isError && <p role="alert">Не удалось открыть сюжет. Попробуй ещё раз.</p>}
              <button
                type="button"
                className="modal-primary btn--cta"
                disabled={continueStory.isPending}
                onClick={() => continueStory.mutate()}
              >
                Перейти в Любители
              </button>
            </div>
          )}
          {selected.isClaimable && !selected.starterSet && (
            <div className="modal-actions">
              <button
                type="button"
                className="modal-primary btn--cta"
                disabled={claimMutation.isPending}
                onClick={() => claimMutation.mutate(selected.id)}
              >
                Забрать
              </button>
            </div>
          )}
        </AccessibleModal>
      )}

      {claimedReward && (
        <div role="status" aria-live="polite" className="achievement-reward-toast">
          <span className="achievement-reward-toast__status">Награда за достижение начислена</span>
          <strong className="achievement-reward-toast__title">{claimedReward.title}</strong>
          <div className="achievement-reward-toast__values">
            {rewardPartItems(claimedReward, { plus: true }).map((part) => (
              <span
                className="achievement-reward-toast__value"
                key={part.tone}
                style={{ color: rewardColor(part.tone) }}
              >
                <span className="achievement-reward-toast__icon">
                  {rewardToastIcon(part.tone)}
                  <span>{part.text}</span>
                </span>
              </span>
            ))}
          </div>
          {claimedReward.nextLevelOpened && (
            <span className="achievement-reward-toast__next-level">Следующий уровень открыт</span>
          )}
        </div>
      )}
    </main>
  );
}

export function AchievementCard({
  achievement,
  onOpen,
  onClaim,
  claimDisabled,
}: {
  achievement: AchievementDto;
  onOpen: () => void;
  onClaim: () => void;
  claimDisabled: boolean;
}): JSX.Element {
  if (achievement.accessRequirement)
    return (
      <article className="achievement-card achievement-card--list achievement-card--access-locked">
        <button
          type="button"
          disabled
          className="achievement-card__open"
          aria-label="Неизвестное задание. Доступно со статуса Любитель"
        >
          <div className="achievement-card__thumbnail bar-locked-art">
            <LockKeyhole size={26} aria-hidden="true" />
          </div>
          <div className="achievement-card__body">
            <strong className="achievement-card__title">Неизвестное задание</strong>
            <div className="achievement-card__requirement">Доступно со статуса «Любитель»</div>
          </div>
        </button>
      </article>
    );
  const claimable = achievement.isClaimable && !achievement.starterSet;
  const stage = achievement.stage;
  const chainCompleted =
    achievement.status === 'claimed' && !!stage && stage.total > 1 && stage.current >= stage.total;
  const progressPercent =
    stage && stage.targetValue > 0
      ? Math.min(100, Math.max(0, (stage.progressValue / stage.targetValue) * 100))
      : 0;
  const rewards = rewardPartItems({
    currency: achievement.rewardCurrency,
    stars: achievement.rewardStars,
    experience: achievement.rewardExperience,
    tokens: achievement.rewardTokens ?? 0,
  });

  return (
    <article
      className={`achievement-card achievement-card--list${claimable ? ' achievement-card--claimable' : ''}`}
    >
      <button
        type="button"
        className="achievement-card__open"
        aria-label={`${achievement.title}. Открыть подробности`}
        onClick={onOpen}
      >
        <div className="achievement-card__thumbnail">
          <img
            src={achievementThumbnailUrl(achievement.photoUrl)}
            alt=""
            loading="lazy"
            decoding="async"
          />
          {achievement.status === 'claimed' && (
            <span className="achievement-card__status achievement-card__status--claimed">
              <Check size={12} strokeWidth={3} />
            </span>
          )}
        </div>

        <div className="achievement-card__body">
          <div className="achievement-card__heading">
            <strong className="achievement-card__title" title={achievement.title}>
              {achievement.title}
            </strong>
            {stage && stage.total > 1 ? (
              <span
                className={`achievement-card__stage training-exercise-card__stage--${chainCompleted ? 'complete' : 'available'}`}
              >
                Уровень {stage.current} из {stage.total}
              </span>
            ) : (
              <span className={`achievement-card__status-copy${achievement.availability === 'future' ? ' achievement-card__stage training-exercise-card__stage--locked' : achievement.status === 'claimed' ? ' achievement-card__stage training-exercise-card__stage--complete' : ''}`}>{statusText(achievement)}</span>
            )}
          </div>

          {(achievement.bar || stage?.total === 1) && (!stage || stage.total === 1) && (
            <p className="achievement-card__description">{achievement.description}</p>
          )}
          {achievement.starterSet && (
            <p className="achievement-card__description">Комплекты хоккеиста и вратаря</p>
          )}
          {!achievement.starterSet && rewards.length > 0 && (
            <span
              className="achievement-card__rewards achievement-card__rewards--inline"
              aria-label={`Награда: ${rewardText(achievement)}`}
            >
              {rewards.map((reward) => (
                <span key={reward.tone} style={{ color: rewardColor(reward.tone) }}>
                  {rewardCardIcon(reward.tone)} {reward.value}
                </span>
              ))}
            </span>
          )}

          {!stage && <div className="achievement-card__requirement">{achievement.requirement}</div>}

          {stage && stage.total > 1 && !chainCompleted && stage.targetValue > 0 && (
            <div
              className="achievement-card__stage-progress"
              role="progressbar"
              aria-label="Прогресс достижения"
              aria-valuemin={0}
              aria-valuenow={stage.progressValue}
              aria-valuemax={stage.targetValue}
            >
              <span
                className="achievement-card__stage-progress-fill"
                style={{ width: `${progressPercent}%` }}
              />
              <strong>
                {formatAchievementProgress(stage.progressValue)} / {formatAchievementProgress(stage.targetValue)}
              </strong>
            </div>
          )}

          {chainCompleted && (
            <span className="achievement-card__complete">Все уровни пройдены</span>
          )}
        </div>
      </button>

      {claimable && (
        <button
          type="button"
          className="btn btn--cta achievement-card__claim"
          disabled={claimDisabled}
          onClick={onClaim}
        >
          Забрать награду
        </button>
      )}
    </article>
  );
}
