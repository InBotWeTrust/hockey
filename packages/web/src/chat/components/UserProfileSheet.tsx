import { useTrophyHistory } from '../../profile/useTrophyHistory.js';
import { useOwnProfileSummary } from '../../profile/useOwnProfileSummary.js';
import { CareerPassport } from '../../components/duel/CareerComparison.js';
import { useNavigationTiming } from '../../performance/navigationTiming.js';
import { usePublicProfile } from '../usePublicProfile.js';
import { BarChallengeButton } from '../../bar/BarChallengeButton.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SocialProfile } from '../../social/SocialProfile.js';
import { ProfileBio } from '../../social/ProfileBio.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Award, Medal, Sunrise, Target, TrendingUp, Trophy, X } from 'lucide-react';
import {
  findOrCreateDM,
  type UserPickerItem,
  type UserPublicProfileDTO,
} from '../api.js';
import {
  checkAmateurDuelChallengeAvailability,
  fetchAmateurMatches,
} from '../../api/amateurDuel.js';
import { chatKeys } from '../../lib/queryKeys.js';
import { UserAvatar } from './UserAvatar.js';
import type { ProfileAchievement } from '../../screens/profileTypes.js';
import { highestCompletedLevel } from '../../achievements/progressSummary.js';
import {
  AchievementDetailsSheet,
  FittedOneLineText,
  formatProfileNumber,
  getLevelLabel,
  ProfileAchievementsSection,
} from '../../screens/profileSections.js';
import { useAuthStore } from '../../auth/authStore.js';
import { DuelChallengeModal, hasOpenDuelWithUser } from './DuelChallengeModal.js';
import { Sheet } from '../../components/Sheet.js';
import { TrophyHistoryModal, type TrophySectionKey } from '../../screens/ProfileScreen.js';
import { CommunitySection } from '../../components/CommunityLinks.js';
import { AppToast } from '../../components/AppToast.js';
import { allFormatsBlockedCopy } from './duelAvailabilityCopy.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';

interface UserProfileSheetProps {
  sender: UserPickerItem | null;
  onClose: () => void;
  hideMessageAction?: boolean;
  inspectingDuel?: boolean;
}

export function PublicExperienceBadge({ experience }: { experience: number }): JSX.Element {
  const badgeRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const iconRef = useRef<SVGSVGElement>(null);
  const formattedExperience = formatProfileNumber(experience);

  useLayoutEffect(() => {
    const badge = badgeRef.current;
    const value = valueRef.current;
    const icon = iconRef.current;
    if (!badge || !value || !icon) return;

    const fit = (): void => {
      value.style.fontSize = '12px';
      icon.style.width = '13px';
      icon.style.height = '13px';

      const avatarWidth = badge.parentElement?.clientWidth ?? 0;
      const maxWidth = avatarWidth * 1.15;
      // The flex item may already be clipped: measure its full text, not the badge.
      const styles = getComputedStyle(badge);
      const chrome = ['padding-left', 'padding-right', 'border-left-width', 'border-right-width']
        .reduce((sum, property) => sum + (parseFloat(styles.getPropertyValue(property)) || 0), 0) + (parseFloat(styles.columnGap) || 3);
      const naturalWidth = value.scrollWidth + 13;
      if (maxWidth === 0 || naturalWidth + chrome <= maxWidth) return;

      const scale = Math.max(0.1, (maxWidth - chrome - 2) / naturalWidth);
      value.style.fontSize = `${12 * scale}px`;
      icon.style.width = `${13 * scale}px`;
      icon.style.height = `${13 * scale}px`;
    };

    fit();
    let disposed = false;
    void document.fonts?.ready.then(() => { if (!disposed) fit(); });
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(badge.parentElement ?? badge);
    return () => { disposed = true; observer?.disconnect(); };
  }, [formattedExperience]);

  return (
    <span className="public-profile-experience" ref={badgeRef} aria-label={`Опыт: ${experience}`}>
      <TrendingUp aria-hidden="true" ref={iconRef} />
      <span className="public-profile-experience__value" ref={valueRef}>
        {formattedExperience}
      </span>
    </span>
  );
}

export function PublicSportingPassport({
  profile,
  displayName,
  avatarUrl,
  onOpenTrophy,
  onOpenEarlyPlayerStatus,
  onMessageOpened,
}: {
  onMessageOpened?: () => void;
  profile: UserPublicProfileDTO;
  displayName: string;
  avatarUrl: string | null;
  onOpenTrophy: (section: TrophySectionKey) => void;
  onOpenEarlyPlayerStatus: () => void;
}): JSX.Element {
  const registeredDate = new Date(profile.createdAt);
  const registeredLabel = Number.isNaN(registeredDate.getTime())
    ? '—'
    : registeredDate.toLocaleDateString('ru-RU', {
        timeZone: 'UTC',
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
      });
  const trophySummary = profile.trophySummary ?? {
    regularSeasonWins: 0,
    tournamentChampionships: 0,
    tournamentPodiums: 0,
    completedChallenges: 0,
  };
  const trophies = [
    ['regularSeasonWins', 'Победы в регулярке', trophySummary.regularSeasonWins, Trophy],
    ['tournamentChampionships', 'Чемпионства', trophySummary.tournamentChampionships, Award],
    ['tournamentPodiums', 'Призовые места', trophySummary.tournamentPodiums, Medal],
    ['completedChallenges', 'Пройденные челленджи', trophySummary.completedChallenges, Target],
  ] as const;

  return (
    <section
      className="profile-passport public-profile-passport"
      aria-label="Публичный спортивный паспорт"
    >
      <SocialProfile userId={profile.id} {...(profile.social?{initialSummary:profile.social}:{})} onMessageOpened={onMessageOpened} renderIdentity={counts=><>
      <div className="profile-passport__top public-profile-social-identity">
        <div className="profile-identity__main public-profile-identity">
          <div className="public-profile-avatar">
            <UserAvatar avatarUrl={avatarUrl} name={displayName} size={80} fontSize={30} />
            <PublicExperienceBadge experience={profile.experienceBalance ?? 0} />
          </div>
          <div className="profile-identity__copy">
            {counts}
          </div>
          <button
            type="button"
            className="profile-early-player-badge"
            aria-label="Статус: У истоков"
            onClick={onOpenEarlyPlayerStatus}
          >
            <Sunrise
              data-testid="public-profile-early-player-icon"
              aria-hidden="true"
              size={21}
              strokeWidth={1.8}
            />
          </button>
        </div>
        <span className="profile-identity__name public-profile-name-status"><span className="public-profile-name-text" title={displayName}>{displayName}</span><span className="profile-identity__level public-profile-status">{getLevelLabel(profile.competitionLevel)}</span></span>
        <ProfileBio userId={profile.id} initialBio={profile.bio}/>
      </div>
      </>} profileContent={<><div className="profile-sporting-metrics" aria-label="Главные показатели">
        <div className="profile-sporting-metrics__item">
          <strong>{formatProfileNumber(profile.stats.goals)}</strong>
          <span>Шайбы</span>
        </div>
        <div className="profile-sporting-metrics__item">
          <strong>{formatProfileNumber(profile.stats.accuracy)}%</strong>
          <span>Точность</span>
        </div>
        <div className="profile-sporting-metrics__item">
          <strong>
            {formatProfileNumber(profile.stats.playStreakDays)}{' '}
            <span className="profile-streak-record">
              (
              {formatProfileNumber(
                profile.stats.bestPlayStreakDays ?? profile.stats.playStreakDays,
              )}
              )
            </span>
          </strong>
          <span>Дней подряд</span>
        </div>
        <div className="profile-sporting-metrics__item">
          <strong>
            {registeredLabel === '—' ? (
              registeredLabel
            ) : (
              <span className="profile-registration-date">
                <span className="profile-registration-date__prefix">с</span>
                {registeredLabel}
              </span>
            )}
          </strong>
          <span>В игре</span>
        </div>
      </div>
      {profile.classic && profile.duelStats && <CareerPassport classic={profile.classic} stats={profile.duelStats}/>}
      <section className="profile-trophy-showcase public-profile-trophies" aria-label="Витрина наград">
        {trophies.map(([section, label, value, Icon]) => {
          const content = (
            <>
              <Icon aria-hidden="true" />
              <strong>
                <FittedOneLineText className="profile-trophy-showcase__number" maxFontSize={18}>
                  {formatProfileNumber(value)}
                </FittedOneLineText>
              </strong>
              <span>{label}</span>
            </>
          );
          return value > 0 ? (
            <button
              type="button"
              className="profile-trophy-showcase__item"
              key={section}
              onClick={() => onOpenTrophy(section)}
            >
              {content}
            </button>
          ) : (
            <div
              className="profile-trophy-showcase__item profile-trophy-showcase__item--empty"
              key={section}
            >
              {content}
            </div>
          );
        })}
      </section></>}/>
    </section>
  );
}

export function UserProfileSheet({
  sender,
  onClose,
  hideMessageAction = false,
  inspectingDuel = false,
}: UserProfileSheetProps): JSX.Element | null {
  if (!sender) return null;
  if (sender.accountKind === 'official') {
    return (
      <OfficialAccountSheet
        sender={sender}
        onClose={onClose}
        hideMessageAction={hideMessageAction}
      />
    );
  }
  return <UserProfileSheetContent inspectingDuel={inspectingDuel} key={sender.userId} sender={sender} onClose={onClose} />;
}

function OfficialAccountSheet({
  sender,
  onClose,
  hideMessageAction,
}: {
  sender: UserPickerItem;
  onClose: () => void;
  hideMessageAction: boolean;
}): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: () => findOrCreateDM(sender.userId),
    onSuccess: ({ chatId, created }) => {
      if (created) void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
      navigate(`/chat/${chatId}`);
      onClose();
    },
  });

  return (
    <Sheet
      open
      title="Официальный аккаунт"
      onRequestClose={onClose}
      maxHeight="94dvh"
      grabberPlacement="top"
      dragHandleOnly
      backdropTestId="profile-sheet-backdrop"
      headerAction={
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
          <X size={14} />
        </button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          className="official-account-hero"
          data-testid="official-account-hero"
          style={{ backgroundImage: 'url("/icons/official-account-cover.webp")' }}
        >
          <div className="official-account-hero__caption">
            <h3>{sender.displayName}</h3>
            <div>Новости игры, обновления и поддержка</div>
          </div>
        </div>
        <CommunitySection />
        {!hideMessageAction && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => mutate()}
            disabled={isPending}
          >
            {isPending ? 'Открываем чат…' : 'Написать в личку'}
          </button>
        )}
      </div>
    </Sheet>
  );
}

function UserProfileSheetContent({
  inspectingDuel,
  sender,
  onClose,
}: {
  sender: UserPickerItem;
  inspectingDuel: boolean;
  onClose: () => void;
}): JSX.Element {
  const meId = useAuthStore((s) => s.user?.id ?? null);
  const senderId = sender.userId;
  const [selectedAchievement, setSelectedAchievement] = useState<ProfileAchievement | null>(null);
  const [selectedTrophy, setSelectedTrophy] = useState<TrophySectionKey | null>(null);
  const [earlyPlayerStatusOpen, setEarlyPlayerStatusOpen] = useState(false);
  const [duelPickerOpen, setDuelPickerOpen] = useState(false);
  const [duelToast, setDuelToast] = useState<string | null>(null);
  const [challengeRequested, setChallengeRequested] = useState(false);

  const challengeAvailability = useMutation({
    mutationFn: () => checkAmateurDuelChallengeAvailability(senderId),
    onSuccess: (result) => {
      if (result.available) setDuelPickerOpen(true);
      else setDuelToast(allFormatsBlockedCopy(result.formats));
    },
    onError: (error) => {
      setDuelToast(error instanceof Error ? error.message : 'Не удалось проверить доступность дуэли');
    },
  });

  const { data: profile, isError: profileError, refetch: retryProfile } = usePublicProfile(senderId, meId, senderId !== meId);
  const ownProfile = useOwnProfileSummary(false);
  const fallbackOwnProfile = usePublicProfile(meId ?? '', meId, true, ownProfile.data === undefined);
  const myProfile = ownProfile.data ?? fallbackOwnProfile.data;
  useNavigationTiming('public-profile', senderId, Boolean(profile));

  const trophies = useTrophyHistory(senderId,selectedTrophy,profile !== undefined && profile.trophyDetails === undefined);
  const trophyDetails = profile?.trophyDetails ?? trophies.data;

  const isSelf = sender?.userId === meId;
  const canCurrentUserDuel =
    myProfile?.competitionLevel === 'amateur' || myProfile?.competitionLevel === 'professional';
  const canDuel =
    !inspectingDuel && !isSelf &&
    canCurrentUserDuel &&
    (profile?.competitionLevel === 'amateur' || profile?.competitionLevel === 'professional');
  const previewAvailability = useQuery({
    queryKey: ['amateur-duel', 'challenge-availability', senderId],
    queryFn: () => checkAmateurDuelChallengeAvailability(senderId),
    enabled: canDuel,
    retry: false,
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!challengeRequested || previewAvailability.isPending) return;
    setChallengeRequested(false);
    if (previewAvailability.data?.available === false) {
      setDuelToast(allFormatsBlockedCopy(previewAvailability.data.formats));
    } else if (previewAvailability.isError) {
      setDuelToast(previewAvailability.error instanceof Error
        ? previewAvailability.error.message : 'Не удалось проверить доступность дуэли');
    } else challengeAvailability.mutate();
  }, [challengeRequested, previewAvailability.data, previewAvailability.isPending, previewAvailability.isError]);
  const openMatchesQuery = useQuery({
    queryKey: ['amateur-duel', 'matches'],
    queryFn: fetchAmateurMatches,
    enabled: canDuel,
    staleTime: 0,
    refetchInterval: 2_000,
  });
  const hasOpenDuel = hasOpenDuelWithUser(openMatchesQuery.data?.matches ?? [], senderId);

  const displayName = profile?.displayName ?? sender.displayName;
  const avatarUrl = profile?.avatarUrl ?? sender.avatarUrl;
  const profileAchievements = profile?.achievements ?? [];
  const hasVisibleAchievements = profileAchievements.some(
    (achievement) => achievement.isUnlocked || highestCompletedLevel(achievement) > 0,
  );

  return (
    <Sheet
      open
      title="Профиль игрока"
      hideTitle
      onRequestClose={() => onClose()}
      maxHeight="94dvh"
      grabberPlacement="top"
      dragHandleOnly
      backdropTestId="profile-sheet-backdrop"
      headerAction={
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
          <X size={14} />
        </button>
      }
    >
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          gap: 0,
        }}
      >
        {profile ? (
          <><PublicSportingPassport
            profile={profile}
            onMessageOpened={onClose}
            displayName={displayName}
            avatarUrl={avatarUrl}
            onOpenTrophy={setSelectedTrophy}
            onOpenEarlyPlayerStatus={() => setEarlyPlayerStatusOpen(true)}
          /></>
        ) : (
          <div
            className="glass"
            style={{
              minHeight: 74,
              gap: 12,
              padding: 12,
              flexWrap: 'wrap',
              borderRadius: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--muted)',
              fontSize: 13,
            }}
          >
            <UserAvatar avatarUrl={avatarUrl} name={displayName} size={56} />
            <strong>{displayName}</strong>
            {profileError ? <button className="btn btn--ghost" onClick={() => void retryProfile()}>Повторить</button> : <span role="status">Загрузка...</span>}
          </div>
        )}

        {profile && (!isSelf || hasVisibleAchievements) && (
          <ProfileAchievementsSection
            summaryOnly={!isSelf}
            storedSummary={profile.achievementSummary}
            achievements={profileAchievements}
            onOpenAchievement={setSelectedAchievement}
            labelStyle={{ margin: '18px 0 6px', padding: '2px 6px' }}
            style={{ margin: 0 }}
          />
        )}

        {isSelf ? (
          <div
            className="btn btn--ghost"
            style={{
              marginTop: 14,
              padding: '14px 0',
              fontSize: 15,
              fontWeight: 600,
              justifyContent: 'center',
            }}
          >
            Это ваш профиль
          </div>
        ) : (
          <>
            <BarChallengeButton userId={sender.userId} name={displayName} avatarUrl={avatarUrl}/>
            {canDuel && (
              <button
                type="button"
                className="btn btn--cta duel-profile-challenge"
                aria-disabled={hasOpenDuel || previewAvailability.data?.available !== true}
                onClick={() => {
                  if (hasOpenDuel) setDuelToast('С этим игроком уже есть открытая дуэль.');
                  else if (previewAvailability.data?.available === false) {
                    setDuelToast(allFormatsBlockedCopy(previewAvailability.data.formats));
                  } else if (previewAvailability.isError) {
                    setDuelToast(previewAvailability.error instanceof Error
                      ? previewAvailability.error.message : 'Не удалось проверить доступность дуэли');
                  }
                  else if (previewAvailability.isPending) setChallengeRequested(true);
                  else challengeAvailability.mutate();
                }}
                disabled={challengeAvailability.isPending}
                style={{ marginTop: 14, padding: '14px 0', fontSize: 15, fontWeight: 600 }}
              >
                {hasOpenDuel ? 'Дуэль уже открыта' : 'Вызвать на дуэль'}
              </button>
            )}

          </>
        )}
        {selectedAchievement !== null && (
          <AchievementDetailsSheet
            achievement={selectedAchievement}
            onClose={() => setSelectedAchievement(null)}
          />
        )}
        {selectedTrophy !== null && trophyDetails !== undefined && (
          <TrophyHistoryModal
            section={selectedTrophy}
            details={trophyDetails}
            total={profile?.trophyDetails ? undefined : profile?.trophySummary?.[selectedTrophy]}
            loadMore={trophies.hasNextPage ? () => void trophies.fetchNextPage() : undefined}
            loadingMore={trophies.isFetchingNextPage}
            onClose={() => setSelectedTrophy(null)}
          />
        )}
        {selectedTrophy !== null && trophyDetails === undefined && (
          <AccessibleModal title="Награды" onClose={() => setSelectedTrophy(null)} headerAction={<button className="icon-btn" aria-label="Закрыть" onClick={() => setSelectedTrophy(null)}><X size={14}/></button>}>
            <p className="modal-copy" role={trophies.isError ? 'alert' : 'status'}>{trophies.isError ? 'Не удалось загрузить награды' : 'Загрузка…'}</p>
            {trophies.isError && <button className="btn btn--ghost" onClick={() => void trophies.refetch()}>Повторить</button>}
          </AccessibleModal>
        )}
        {earlyPlayerStatusOpen && (
          <AccessibleModal
            title="Ранний игрок"
            ariaLabel="Ранний игрок"
            onRequestClose={() => setEarlyPlayerStatusOpen(false)}
            headerAction={
              <button
                type="button"
                className="icon-btn"
                aria-label="Закрыть"
                onClick={() => setEarlyPlayerStatusOpen(false)}
              >
                <X size={15} />
              </button>
            }
          >
            <div className="profile-early-player-modal__badge" aria-hidden="true">
              <img src="/profile/early-player-badge.png" alt="" />
            </div>
            <p className="modal-copy">
              {isSelf
                ? 'Вы присоединились к игре «Ультимейт Хоккей» на старте проекта.'
                : 'Игрок присоединился к игре «Ультимейт Хоккей» на старте проекта.'}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-primary btn btn--cta"
                onClick={() => setEarlyPlayerStatusOpen(false)}
              >
                Понятно
              </button>
            </div>
          </AccessibleModal>
        )}
        {duelPickerOpen && (
          <DuelChallengeModal
            opponentUserId={senderId}
            opponentName={displayName}
            onClose={() => setDuelPickerOpen(false)}
            onCreated={() => {
              setDuelPickerOpen(false);
            }}
            onBlocked={setDuelToast}
          />
        )}
        {duelToast !== null && (
          <AppToast message={duelToast} onDismiss={() => setDuelToast(null)} variant="reward" />
        )}
      </div>
    </Sheet>
  );
}
