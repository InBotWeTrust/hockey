import { slots as gearSlots, type Slot as GearSlot } from './careerLockerItems.js';
import { DuelGearNotice, DuelGearSummary, useDuelGearNotice } from '../components/duel/DuelGearNotice.js';
import { EquipmentArt } from '../components/EquipmentArt.js';
import { equipmentTier } from '../screens/inventoryArtwork.js';
import { InviteComparison } from '../components/duel/InviteComparison.js';
import { OpenPractice } from '../practice/OpenPractice.js';
import {Practice} from '../practice/Practice.js';
import { useGameMenu } from '../city/GameMenuContext.js';
import { OpenRewards, OpenGains } from './TrainingReward.js';
import { TrainingSetup, mergeTrainingGear } from './TrainingSetup.js';
import { GoalieDrill, readGoalieDrill } from './GoalieDrill.js';
import { CareerComparison } from '../components/duel/CareerComparison.js';
import { userKeys } from '../lib/queryKeys.js';
import { IceIndicator } from '../game/IceIndicator.js';
import { CareerGains, CareerSoloPanel } from './CareerSoloPanel.js';
import { CareerMatchGear } from './CareerMatchGear.js';
import type { EquipmentPatch as CareerPatch } from '../api/inventory.js';
import { useArrival } from '../audio/world.js';
import { amateurDuelCourtBackground } from '../game/matchCourt.js';
import { CompletionComparison, completionButtonLabel, type CompletionComparisonData } from '../components/CompletionComparison.js';
import {useCaretakerBreak} from '../game/useCaretakerBreak.js';
import { DailyResultFollowUp } from './DailyResultFollowUp.js';
import { mergePendingRhythmShots } from '../components/duel/pendingRhythmShots.js';
import { useAmateurAccess } from "../amateur/useAmateurAccess.js";
import { SectionLoading } from "../components/SectionLoading.js";
import { SniperBreakdown } from "../components/duel/SniperBreakdown.js";
import { useVenueNavigation } from "../components/VenuePanorama.js";
import { RhythmShotNotice } from "../components/duel/RhythmShotNotice.js";
import { createRhythmMovementSampler, classicRhythmPosition, getSessionPhaseOffsets } from "@hockey/game-core";
import { openEndurancePercent, openShotEffects, soloShotEffects, classicShot, classicMotion, classicCondition, classicKeeperTime } from '@hockey/game-core';
import { finishAmateurDuelPeriod } from "../api/amateurDuel.js";
import { EnduranceTimer, enduranceTimerTone } from "../components/EnduranceTimer.js";
import { marathonWindowEndAtShot, marathonWindowRemainingMs } from "../components/duel/marathonClock.js";
import { scoredActiveDeltaMs } from "../components/duel/scoredClock.js";
import { formatRecordDuration } from "../lib/recordDuration.js";
import { FittedHudLabel } from "../components/FittedHudLabel.js";
import { MarksmanshipScoreNotice, marksmanshipV6TechniqueLabel } from "../components/MarksmanshipScoreNotice.js";
import { duelDisplayScore, duelFormatLabel, duelScorePairText } from "../components/duel/scoredDuel.js";
import { duelTemplateChoices } from "../components/duel/duelTemplateChoices.js";
import { classifyMarksmanshipShot } from "@hockey/game-core";
import { DuelKindPreferenceButton } from "../components/DuelKindPreferenceButton.js";
import { AMATEUR_DAILY_COURT_BACKGROUND, AMATEUR_TOURNAMENT_COURT_BACKGROUND } from "../game/matchCourt.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { advancedTrainingVisible } from '../components/venueScenes.js';
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Backpack, ChevronRight, Crosshair, Info, Search, SlidersHorizontal, X } from "lucide-react";
import { DEFAULT_DUEL_INVENTORY_TIMING, SHOOTER_AMPLITUDE, createDuelStumbleRandomness, getDuelPlayerCondition, getTimedDuelPlayerCondition, type DailyPeriodSpeedPreset, type DuelInventoryLoadoutSnapshot, type DuelPlayerCondition, type DuelPlayerConditionInput } from "@hockey/game-core";
import type { SpeedOverrides } from "../game/loop.js";
import { PlayView, TRAINING_AMATEUR_GOALIE_OPTIONS, TRAINING_STREET_PLAYER_OPTIONS, clampPuckSpeed, formatMs, periodSpeedPresetFor, speedOverridesForPeriod, type ReadyPresence } from "../game/PlayView.js";
import { TelegramLoginButton, type TelegramAuthPayload } from "../auth/TelegramLoginButton.js";
import { useAuthStore, type AuthSession } from "../auth/authStore.js";
import { DuelEarnedRewards } from "../components/duel/DuelEarnedRewards.js";
import { startVkOAuth } from "../auth/vkAuth.js";
import { detectTimezone } from "../auth/timezone.js";
import { apiFetch, ApiError } from "../api/apiFetch.js";
import { useDailyStore } from "../stores/dailyStore.js";
import { useClassicTournamentStore } from "../stores/classicTournamentStore.js";
import { type ClassicTournamentLoadoutSelection, type ClassicTournamentInventoryItem, type ClassicTournamentState } from "../api/tournamentClassic.js";
import { DEMO_GOALIE_ID, DEMO_PERIOD_NUMBER, DEMO_SHOTS_PER_PERIOD, DEMO_TOTAL_PERIODS, advanceDemoSessionShot, createDemoSessionState, type DemoSessionState } from "../stores/demoSession.js";
import { useTrainingSessionStore } from "../stores/trainingSessionStore.js";
import { useAmateurDuelStore } from "../stores/amateurDuelStore.js";
import { useOnboardingGate } from "../onboarding/OnboardingGate.js";
import { rewardColor } from "../app/rewardColors.js";
import type { ScoreBoardOpponent } from "../components/ScoreBoard.js";
import { GlassSelect } from "../components/GlassSelect.js";
import { SegmentedTabs } from "../components/SegmentedTabs.js";
import { DuelLimitsSection } from "../components/duel/DuelLimitsSection.js";
import { TrainingHistorySection } from "../components/TrainingHistorySection.js";
import { UserAvatar } from "../chat/components/UserAvatar.js";
import { DuelProfileLink } from '../components/DuelProfileLink.js';
import { UserProfileSheet } from "../chat/components/UserProfileSheet.js";
import { isLastSeenOnline } from "../chat/lastSeen.js";
import { AccessibleModal } from "../components/AccessibleModal.js";
import { AppToast } from "../components/AppToast.js";
import type { UserPickerItem } from "../chat/api.js";
import type { DailyGameStats, DailyStateResponse, PeriodLogEntry, ShotInputPayload, ShotResultType } from "../api/duel.js";
import { updateTrainingPresence, type TrainingStateResponse } from "../api/training.js";
import { fetchInitialTrainingCourse, type InitialTrainingCatalogResponse, type InitialTrainingExerciseKey } from "../api/initialTraining.js";
import { InitialTrainingCatalog, InitialTrainingHub } from "../components/InitialTrainingCourse.js";
import { AdvancedTrainingCatalog } from "../components/AdvancedTrainingCourse.js";
import { OpenWindowTrainingPlay } from "../components/OpenWindowTrainingPlay.js";
import { OpenWindowObservationPlay } from "../components/OpenWindowObservationPlay.js";
import type { OpenWindowStepKey } from "@hockey/game-core";
import { InitialTrainingPlay } from "../components/InitialTrainingPlay.js";
import type { ProfileData } from "./profileTypes.js";
import { dailyGoalkeeperOptions } from '../game/dailyGoalkeeper.js';
import { lockerRoomBackgroundClass } from "./lockerRoomBackground.js";
import { ordinaryDuelLockCopy, type GameplayLockDTO } from "../api/gameplayLock.js";
import { useGameplayLockRefresh } from "../hooks/useGameplayLockRefresh.js";
import { guardAmateurMutation } from "../amateur/amateurAccess.js";
import { dailyGameplayLockCopy, gameplayLockCopy } from "../api/gameplayLock.js";
import { fetchMyInventory, type InventoryEquipmentKind, type InventoryItem, type InventoryState } from "../api/inventory.js";
import { challengeAmateurDuel, acceptAmateurDuel, cancelAmateurDuel, declineAmateurDuel, fetchAmateurMatch, fetchAmateurMatches, fetchAmateurRating, fetchAmateurTemplates, joinAmateurMatchmaking, leaveAmateurMatchmaking, searchAmateurOpponents, settleAmateurDuel, type AmateurDuelKind, type AmateurDuelOverview, type AmateurDuelInventoryAvailabilityItem, type AmateurDuelLoadoutItem, type AmateurDuelLoadoutSelection, type AmateurDuelMatch, type AmateurDuelMatchState, type AmateurDuelParticipantState, type AmateurDuelPeriodLog, type AmateurDuelPeriodRule, type AmateurDuelTemplate, type AmateurOpponent } from "../api/amateurDuel.js";
import { AmateurDuelRatingTab } from "../components/duel/AmateurDuelRatingTab.js";
import { AmateurDuelHistoryTab } from "../components/duel/AmateurDuelHistoryTab.js";
import { DuelEquipmentSelectionRadio, DuelLockerTab } from "../components/duel/DuelLockerTab.js";
import { StartPeriodModal } from "../components/StartPeriodModal.js";
import { getLastSeenAt, setLastSeenAt } from "../stores/seenPeriods.js";
import { TournamentCatalog } from "../tournament/TournamentCatalog.js";
import { dismissTournamentReadinessHint, fetchTournamentFixtureAttempt, fetchTournamentGameContext, fetchTournamentReadinessHint, openTournamentFixtureSegment, type TournamentFixtureAttemptState, type TournamentGameContext } from "../api/tournament.js";
import { venueRoleLabel } from "../components/VenueBadge.js";
import { artworkForInventoryItem, placeholderArtworkForKind } from "./inventoryArtwork.js";
import { formatInventoryBadgeAmount, formatInventoryResourceAmount } from "./inventoryResourceLabels.js";
import { timestampMs, type PlayOpenOptions, GameHub, duelMatchNowMs, canStartArenaDuelPeriod, isDuelInviteForMe, arenaDuelCtaLabel, DailyStatsMetric, formatDurationMs, formatHms, duelParticipantPeriodRule, duelCumulativeShotsLimit, duelEventTiming, duelOutcomeText, duelParticipantStateText, ModeInfoModal, formatShortDateTime, DUEL_INVENTORY_ICON_GLASS_STYLE, duelNextPeriod, DuelLoadoutSummary, DuelInventoryUsageSummary, DUEL_INVENTORY_SLOTS, duelConsumedForItem, duelConsumedBeforePeriodItem, duelInventoryItemRemaining, formatEventRemaining } from "../city/GameHub.js";
export { type ArenaEntry, trainingProgressLabel, GameHub, ArenaCubeActions, ArenaCubeFace, DailyHubScoreboard, duelEventTiming, DUEL_INVENTORY_ICON_GLASS_STYLE, duelInventoryItemRemaining } from "../city/GameHub.js";



type GameLevel = 'beginner' | 'amateur' | 'pro';
type BeginnerMode = 'daily' | 'training';
type DailyView = 'arena' | 'play';
type AmateurView = 'hub' | 'duels' | 'tournaments';
type AmateurDuelTab = 'game' | 'locker' | 'rating' | 'history';

const DUEL_KIND_ARTWORK_IMAGES: Record<AmateurDuelKind, string> = {
  express: '/modes/amateur-duel-steal-clean.webp',
  express_plus: '/modes/amateur-duel-card.webp',
  classic: '/modes/amateur-duel.webp',
  sniper: '/modes/amateur-duel-card.webp',
  marathon: '/modes/amateur-duel.webp',
  rhythm: '/modes/amateur-duel.webp',
};
const TRAINING_HITBOX_TOGGLE_STORAGE_KEY = 'hockey.trainingHitboxesVisible';
const TRAINING_SPEED_OVERRIDES_STORAGE_KEY = 'hockey.trainingSpeedOverrides';
const OPPONENT_RECENT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_AMATEUR_UNLOCK_GOALS_REQUIRED = 1000;

function readTrainingHitboxesVisible(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(TRAINING_HITBOX_TOGGLE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function clampFrequency(value: number): number {
  return Math.min(3, Math.max(0.1, Number(value.toFixed(3))));
}

function readTrainingSpeedOverrides(): SpeedOverrides | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TRAINING_SPEED_OVERRIDES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Record<keyof SpeedOverrides, unknown>>;
    if (
      typeof parsed.goalFreq !== 'number' ||
      typeof parsed.goalieFreq !== 'number' ||
      typeof parsed.shooterFreq !== 'number' ||
      typeof parsed.puckSpeed !== 'number'
    ) {
      return null;
    }
    return {
      goalFreq: clampFrequency(parsed.goalFreq),
      goalieFreq: clampFrequency(parsed.goalieFreq),
      shooterFreq: clampFrequency(parsed.shooterFreq),
      puckSpeed: clampPuckSpeed(parsed.puckSpeed),
    };
  } catch {
    return null;
  }
}


export function dailyCharacterVisuals(usesAmateurCourt: boolean, dayDate: string | null = null) {
  return usesAmateurCourt
    ? { cosmeticAppearanceMode: 'player-only' as const, goalieOptions: dailyGoalkeeperOptions(dayDate) }
    : {
        playerOptions: TRAINING_STREET_PLAYER_OPTIONS,
        goalieOptions: TRAINING_AMATEUR_GOALIE_OPTIONS,
      };
}

export function demoCharacterVisuals() {
  return dailyCharacterVisuals(false);
}
function saveTrainingHitboxesVisible(value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRAINING_HITBOX_TOGGLE_STORAGE_KEY, String(value));
  } catch {
    // The toggle is a local admin aid; storage failure should not block gameplay.
  }
}

function saveTrainingSpeedOverrides(value: SpeedOverrides | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) {
      window.localStorage.removeItem(TRAINING_SPEED_OVERRIDES_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(TRAINING_SPEED_OVERRIDES_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Speed controls are a local training aid; storage failure should not block gameplay.
  }
}

function isDevTrainingDebugHost(hostname: string): boolean {
  const normalizedHostname = hostname.trim().toLowerCase();
  return (
    normalizedHostname === 'dev.ultimatehockey.ru' ||
    normalizedHostname === 'localhost' ||
    normalizedHostname === '127.0.0.1' ||
    normalizedHostname === '::1'
  );
}

export function trainingDebugSettingsForHost(
  hostname: string,
  savedHitboxesVisible: boolean,
  savedSpeedOverrides: SpeedOverrides | null,
): {
  enabled: boolean;
  hitboxesVisible: boolean;
  speedOverrides: SpeedOverrides | null;
} {
  const enabled = isDevTrainingDebugHost(hostname);
  return {
    enabled,
    hitboxesVisible: enabled && savedHitboxesVisible,
    speedOverrides: enabled ? savedSpeedOverrides : null,
  };
}

function movementDistancePxForElapsed(elapsedMs: number, shooterFrequency: number): number {
  const safeElapsed = Math.max(0, elapsedMs);
  const safeFrequency = Math.max(0, shooterFrequency);
  return (safeElapsed * SHOOTER_AMPLITUDE * 4 * safeFrequency) / 1000;
}

const MOSCOW_TIMEZONE = 'Europe/Moscow';

function zonedCalendarDay(timestampMs: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MOSCOW_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestampMs));
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Date.UTC(value('year'), value('month') - 1, value('day'));
}

export function tournamentNextGameDisplay(
  nextGameAt: string,
  now: number,
): { label: string; value: string; countdown: boolean } {
  const nextAtMs = timestampMs(nextGameAt);
  const dayDifference = Math.round(
    (zonedCalendarDay(nextAtMs) - zonedCalendarDay(now)) / 86_400_000,
  );
  if (dayDifference <= 0) {
    return {
      label: 'Следующая игра через:',
      value: formatMs(Math.max(0, nextAtMs - now)),
      countdown: true,
    };
  }
  const time = new Intl.DateTimeFormat('ru-RU', {
    timeZone: MOSCOW_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(nextAtMs));
  const date =
    dayDifference === 1
      ? 'Завтра'
      : new Intl.DateTimeFormat('ru-RU', {
          timeZone: MOSCOW_TIMEZONE,
          day: 'numeric',
          month: 'long',
        }).format(new Date(nextAtMs));
  return { label: 'Следующая игра:', value: `${date} в ${time} (мск)`, countdown: false };
}

function formatSpeedValue(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function formatGoalRate(goals: number, shots: number): string {
  if (shots <= 0) return '0%';
  return `${Math.round((goals / shots) * 100)}%`;
}

function formatDailyGameDate(dayDate: string): string {
  const [year, month, day] = dayDate.split('-');
  if (!year || !month || !day) return dayDate;
  return `${day}.${month}.${year}`;
}

function findUnseenPeriodSummary(data: DailyStateResponse, userId: string): PeriodLogEntry | null {
  if (!userId) return null;
  const watermark = getLastSeenAt(userId);
  for (const period of data.recent_periods) {
    if (watermark === null || period.ended_at > watermark) return period;
  }
  return null;
}

function dailyGameStatsFromState(data: DailyStateResponse): DailyGameStats | null {
  if (data.state === 'closed' && data.previous_game) return data.previous_game;
  if (!data.day_date || data.recent_periods.length === 0) return null;
  const periods = data.recent_periods;
  return {
    day_date: data.day_date,
    total_shots: periods.reduce((sum, period) => sum + period.shots_taken, 0),
    total_goals: periods.reduce((sum, period) => sum + period.goals, 0),
    total_duration_ms: periods.reduce((sum, period) => sum + period.duration_ms, 0),
    periods,
  };
}

function latestPeriodFromStats(stats: DailyGameStats | null): PeriodLogEntry | null {
  return stats?.periods.at(-1) ?? null;
}

type PendingPlayMarker = 'daily' | 'training' | `duel:${string}` | null;

export function initialGameRouteState(search: string): {
  selectedLevel: GameLevel;
  activeAmateurMatchId: string | null;
  amateurView: AmateurView;
  beginnerMode: BeginnerMode;
  dailyView: DailyView;
} {
  const params = new URLSearchParams(search);
  const view = params.get('view');
  const amateurSection = params.get('section');
  const activeAmateurMatchId = view === 'amateur' ? params.get('match') : null;
  return {
    selectedLevel: view === 'amateur' ? 'amateur' : view === 'pro' ? 'pro' : 'beginner',
    activeAmateurMatchId,
    amateurView:
      amateurSection === 'tournaments'
        ? 'tournaments'
        : amateurSection === 'duels'
          ? 'duels'
          : 'hub',
    beginnerMode: view === 'training' ? 'training' : 'daily',
    dailyView: view === 'daily' ? 'play' : 'arena',
  };
}

export function duelBackLabel(
  source: 'challenge' | 'matchmaking' | 'tournament',
  directPlayOnly: boolean,
): string {
  if (source === 'tournament') return 'К турниру';
  return directPlayOnly ? 'К арене' : 'К дуэлям';
}

export function tournamentDuelBackPath(
  fromSections: boolean,
  tournamentId: string | null = null,
): string {
  const params = new URLSearchParams({ view: 'amateur', section: 'tournaments' });
  if (tournamentId) {
    params.set('tournament', tournamentId);
    params.set('tab', 'schedule');
  }
  if (fromSections) params.set('from', 'sections');
  return `/?${params.toString()}`;
}

export function DailyScreen(): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const { refreshAfterGameExit } = useOnboardingGate();
  const data = useDailyStore((s) => s.data);
  const error = useDailyStore((s) => s.error);
  const loading = useDailyStore((s) => s.loading);
  const refresh = useDailyStore((s) => s.refresh);
  const routeParams = new URLSearchParams(location.search);
  const fromSections = routeParams.get('from') === 'sections';
  const tournamentOrigin = routeParams.get('section') === 'tournaments';
  const tournamentId = routeParams.get('tournament');
  const tournamentFixtureId = routeParams.get('fixture');
  const gameView = routeParams.get('view');
  const tournamentGameRoute =
    tournamentOrigin && tournamentId !== null && (gameView === 'daily' || gameView === 'classic');
  const tournamentGameContext = useQuery({
    queryKey: ['tournament-game-context', tournamentId],
    queryFn: () => fetchTournamentGameContext(tournamentId!),
    enabled: tournamentGameRoute,
    retry: false,
  });
  const initialRouteState = initialGameRouteState(location.search);
  const [selectedLevel, setSelectedLevel] = useState<GameLevel>(initialRouteState.selectedLevel);
  const [activeAmateurMatchId, setActiveAmateurMatchId] = useState<string | null>(
    initialRouteState.activeAmateurMatchId,
  );
  const [amateurView, setAmateurView] = useState<AmateurView>(initialRouteState.amateurView);
  const [beginnerMode, setBeginnerMode] = useState<BeginnerMode>(initialRouteState.beginnerMode);
  const [dailyView, setDailyView] = useState<DailyView>(initialRouteState.dailyView);
  const [pendingPlayEntrance, setPendingPlayEntrance] = useState<PendingPlayMarker>(null);
  const [pendingPlayRouteTransition, setPendingPlayRouteTransition] =
    useState<PendingPlayMarker>(null);

  const leavePlaySurface = useCallback(
    (destination: string): void => {
      navigate(destination, { replace: true });
      void refreshAfterGameExit();
    },
    [navigate, refreshAfterGameExit],
  );

  useEffect(() => {
    if (tournamentGameRoute) return;
    if (data !== null) return;
    void refresh();
  }, [data, refresh, tournamentGameRoute]);

  useLayoutEffect(() => {
    const params = new URLSearchParams(location.search);
    const view = params.get('view');
    if (view === null || view === 'arena' || view === 'hub') {
      setDailyView('arena');
      setSelectedLevel('beginner');
      setBeginnerMode('daily');
    }
    if (view === 'daily') {
      setDailyView('play');
      setSelectedLevel('beginner');
      setBeginnerMode('daily');
    }
    if (view === 'training') {
      setDailyView('arena');
      setSelectedLevel('beginner');
      setBeginnerMode('training');
    }
    if (view === 'amateur') {
      const matchId = params.get('match');
      const section = params.get('section');
      setDailyView('arena');
      setSelectedLevel('amateur');
      setBeginnerMode('daily');
      if (matchId) {
        setAmateurView('duels');
        setActiveAmateurMatchId(matchId);
      } else {
        setActiveAmateurMatchId(null);
        setAmateurView(
          section === 'tournaments' ? 'tournaments' : section === 'duels' ? 'duels' : 'hub',
        );
      }
    }
    if (view === 'pro') {
      setDailyView('arena');
      setSelectedLevel('pro');
      setBeginnerMode('daily');
      setActiveAmateurMatchId(null);
    }
  }, [location.search]);

  if (tournamentGameRoute) {
    if (tournamentGameContext.isLoading) {
      return <TournamentGameContextLoading />;
    }
    if (tournamentGameContext.isError || tournamentGameContext.data === undefined) {
      return (
        <TournamentGameContextCard
          context={null}
          onBack={() =>
            navigate(tournamentDuelBackPath(fromSections, tournamentId), { replace: true })
          }
        />
      );
    }
    if (tournamentGameContext.data.action !== 'play_classic') {
      return (
        <TournamentGameContextCard
          context={tournamentGameContext.data}
          onBack={() =>
            navigate(tournamentDuelBackPath(fromSections, tournamentId), { replace: true })
          }
        />
      );
    }
    if (tournamentGameContext.data.action === 'play_classic') {
      return (
        <ClassicTournamentPlayView
          tournamentId={tournamentId}
          onBack={() =>
            navigate(tournamentDuelBackPath(fromSections, tournamentId), { replace: true })
          }
        />
      );
    }
  }

  if (!tournamentGameRoute && routeParams.get('view') === 'classic' && tournamentId !== null) {
    return (
      <ClassicTournamentPlayView
        tournamentId={tournamentId}
        onBack={() =>
          navigate(tournamentDuelBackPath(fromSections, tournamentId), { replace: true })
        }
      />
    );
  }

  if (!data) {
    return (
      <main
        className="screen"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          gap: 12,
          padding: 20,
          textAlign: 'center',
        }}
      >
        {error ? (
          <div className="arena-error-state" role="alert">
            <div className="arena-error-state__title">Не удалось загрузить</div>
            <div className="arena-error-state__copy">{error}</div>
            <button
              type="button"
              className="btn btn--cta"
              onClick={() => void refresh()}
              disabled={loading}
            >
              Повторить
            </button>
            <div className="arena-error-state__hint">
              Если ошибка повторяется — выйди и зайди заново через /login.
            </div>
          </div>
        ) : (
          <SectionLoading />
        )}
      </main>
    );
  }

  const openHub = (): void => {
    setPendingPlayEntrance(null);
    setPendingPlayRouteTransition(null);
    setDailyView('arena');
    setSelectedLevel('beginner');
    setBeginnerMode('daily');
    navigate('/?view=arena', { replace: true });
  };

  const leavePlayForHub = (): void => {
    setPendingPlayEntrance(null);
    setPendingPlayRouteTransition(null);
    leavePlaySurface('/sections?home=1');
  };

  const openSections = (): void => {
    setPendingPlayEntrance(null);
    setPendingPlayRouteTransition(null);
    setDailyView('arena');
    setSelectedLevel('beginner');
    setBeginnerMode('daily');
    setActiveAmateurMatchId(null);
    setAmateurView('duels');
    navigate('/sections', { replace: true });
  };

  const openDailyPlay = (options?: PlayOpenOptions): void => {
    setPendingPlayEntrance(options?.entrance ? 'daily' : null);
    setPendingPlayRouteTransition(options?.routeTransition || options?.entrance ? 'daily' : null);
    setDailyView('play');
    setSelectedLevel('beginner');
    setBeginnerMode('daily');
    navigate('/?view=daily', { replace: true });
  };

  const openTraining = (): void => {
    setPendingPlayEntrance(null);
    setPendingPlayRouteTransition(null);
    setDailyView('arena');
    setSelectedLevel('beginner');
    setBeginnerMode('training');
    navigate('/?view=training', { replace: true });
  };

  const openTrainingPlay = (options?: PlayOpenOptions): void => {
    setPendingPlayEntrance(options?.entrance ? 'training' : null);
    setPendingPlayRouteTransition(
      options?.routeTransition || options?.entrance ? 'training' : null,
    );
    setDailyView('arena');
    setSelectedLevel('beginner');
    setBeginnerMode('training');
    navigate('/?view=training&play=1', { replace: true });
  };

  const openAmateurHub = (): void => {
    setPendingPlayEntrance(null);
    setPendingPlayRouteTransition(null);
    setActiveAmateurMatchId(null);
    setAmateurView('hub');
    navigate('/?view=amateur&from=sections', { replace: true });
  };

  if (selectedLevel === 'beginner' && beginnerMode === 'daily' && dailyView === 'play') {
    return (
      <DailyPlayView
        backLabel={tournamentOrigin ? 'К турниру' : 'К режимам'}
        onBack={() => {
          if (tournamentOrigin) {
            leavePlaySurface(tournamentDuelBackPath(fromSections, tournamentId));
            return;
          }
          leavePlayForHub();
        }}
        playEntranceOnMount={pendingPlayEntrance === 'daily'}
        onEntranceConsumed={() => setPendingPlayEntrance(null)}
        playRouteTransitionOnMount={pendingPlayRouteTransition === 'daily'}
        onRouteTransitionConsumed={() => setPendingPlayRouteTransition(null)}
      />
    );
  }

  if (selectedLevel !== 'beginner') {
    if (selectedLevel === 'amateur') {
      if (activeAmateurMatchId) {
        const directDuelPlay = routeParams.get('play') === '1';
        return (
          <AmateurDuelPlayView
            matchId={activeAmateurMatchId}
            tournamentId={tournamentId}
            tournamentFixtureId={tournamentFixtureId}
            directPlayOnly={directDuelPlay}
            playEntranceOnMount={pendingPlayEntrance === `duel:${activeAmateurMatchId}`}
            onEntranceConsumed={() => setPendingPlayEntrance(null)}
            playRouteTransitionOnMount={
              pendingPlayRouteTransition === `duel:${activeAmateurMatchId}`
            }
            onRouteTransitionConsumed={() => setPendingPlayRouteTransition(null)}
            onOpenTournamentMatch={(fixtureId, matchId) => {
              setActiveAmateurMatchId(matchId);
              const params = new URLSearchParams(location.search);
              params.set('fixture', fixtureId);
              params.set('match', matchId);
              params.set('play', '1');
              navigate(`/?${params.toString()}`, { replace: true });
            }}
            onBack={() => {
              setPendingPlayEntrance(null);
              setPendingPlayRouteTransition(null);
              if (directDuelPlay) {
                if (tournamentOrigin) {
                  leavePlaySurface(tournamentDuelBackPath(fromSections, tournamentId));
                  return;
                }
                leavePlaySurface('/sections?home=1');
                return;
              }
              leavePlaySurface('/?view=amateur&section=duels');
            }}
          />
        );
      }
      if (amateurView === 'hub') {
        return (
          <AmateurHubPage
            onBack={openSections}
            onOpenSection={(section) => {
              if (section === 'bonus-games') {
                navigate('/bonus-games?from=sections');
                return;
              }
              setAmateurView(section);
              navigate(`/?view=amateur&section=${section}&from=sections`, { replace: true });
            }}
          />
        );
      }
      if (amateurView === 'duels') {
        return (
          <AmateurDuelsPage
            onBack={openAmateurHub}
            onOpenMatch={(matchId) => {
              // Let route synchronization open the match together with its direct-play flag.
              navigate(`/?view=amateur&match=${encodeURIComponent(matchId)}&play=1&from=sections`, {
                replace: true,
              });
            }}
          />
        );
      }
      if (amateurView === 'tournaments') {
        return <AmateurTournamentsPage onBack={openAmateurHub} />;
      }
    }
    return (
      <LevelPlaceholder
        level={selectedLevel}
        onBack={() => {
          if (fromSections) {
            openSections();
            return;
          }
          setSelectedLevel('beginner');
          setBeginnerMode('daily');
        }}
      />
    );
  }

  if (beginnerMode === 'training') {
    return (
      <TrainingPlaceholder
        autoPlay={routeParams.get('play') === '1'}
        onBack={fromSections ? openSections : openHub}
        onPlayHome={leavePlayForHub}
        playEntranceOnStart={pendingPlayEntrance === 'training'}
        onEntranceConsumed={() => setPendingPlayEntrance(null)}
        playRouteTransitionOnStart={pendingPlayRouteTransition === 'training'}
        onRouteTransitionConsumed={() => setPendingPlayRouteTransition(null)}
        onPlayStart={() => {
          navigate('/?view=training&play=1', { replace: true });
        }}
      />
    );
  }

  return (
    <GameHub
      onOpenDailyPlay={openDailyPlay}
      onOpenTraining={openTraining}
      onOpenTrainingPlay={openTrainingPlay}
      onOpenAmateurMatch={(matchId, options) => {
        setPendingPlayEntrance(options?.entrance ? `duel:${matchId}` : null);
        setPendingPlayRouteTransition(
          options?.routeTransition || options?.entrance ? `duel:${matchId}` : null,
        );
        setSelectedLevel('amateur');
        setBeginnerMode('daily');
        setDailyView('arena');
        setAmateurView('duels');
        setActiveAmateurMatchId(matchId);
        navigate(
          `/?view=amateur&match=${encodeURIComponent(matchId)}${options?.directPlay ? '&play=1' : ''}`,
          { replace: true },
        );
      }}
    />
  );
}

function tournamentGameResultLabel(result: NonNullable<TournamentGameContext['result']>): string {
  const lastTwo = Math.abs(result.goals) % 100;
  const last = lastTwo % 10;
  const puckWord =
    lastTwo >= 11 && lastTwo <= 14
      ? 'шайб'
      : last === 1
        ? 'шайба'
        : last >= 2 && last <= 4
          ? 'шайбы'
          : 'шайб';
  const shotsLastTwo = Math.abs(result.shots) % 100;
  const shotsLast = shotsLastTwo % 10;
  const shotsWord =
    shotsLastTwo >= 11 && shotsLastTwo <= 14
      ? 'бросков'
      : shotsLast === 1
        ? 'бросок'
        : shotsLast >= 2 && shotsLast <= 4
          ? 'броска'
          : 'бросков';
  return `${result.goals} ${puckWord} · ${result.shots} ${shotsWord} · точность ${new Intl.NumberFormat(
    'ru-RU',
    {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  ).format(result.accuracy * 100)}%`;
}

function TournamentGameContextLoading(): JSX.Element {
  return (
    <main className="screen route-loading" role="status">
      Проверяем турнирную игру…
    </main>
  );
}

function TournamentGameContextCard({
  context,
  onBack,
}: {
  context: TournamentGameContext | null;
  onBack: () => void;
}): JSX.Element {
  const message = context?.message ?? 'Не удалось проверить доступ к турнирной игре.';
  return (
    <main className="screen" style={{ display: 'grid', placeItems: 'center', padding: 20 }}>
      <section
        className="glass"
        style={{ width: 'min(100%, 420px)', padding: 24, textAlign: 'center' }}
      >
        <h1 className="modal-title">Турнирная игра</h1>
        <p className="modal-copy">{message}</p>
        {context !== null && context.result !== null && (
          <>
            {context.result.completed === false && (
              <p className="modal-copy">Незавершённая игра зачтена по правилам турнира.</p>
            )}
            <p className="modal-copy" aria-label="Результат турнирной игры">
              {tournamentGameResultLabel(context.result)}
            </p>
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="modal-primary btn--cta" onClick={onBack}>
            Вернуться к турниру
          </button>
        </div>
      </section>
    </main>
  );
}

export function isDuelLoadoutEditable(
  _source: AmateurDuelMatch['source'],
  participantState: AmateurDuelParticipantState,
): boolean {
  return participantState !== 'period_active';
}

export function isDuelReadyPresenceState(state: AmateurDuelParticipantState): boolean {
  return (
    state === 'ready' ||
    state === 'accepted' ||
    state === 'period_active' ||
    state === 'break_active' ||
    state === 'completed'
  );
}

function isActiveDuelPlayerPresenceState(state: AmateurDuelParticipantState): boolean {
  return state !== 'invited' && state !== 'loadout_pending' && state !== 'forfeit';
}

export function duelRinkReadyPresenceForMatch(
  match: AmateurDuelMatch | AmateurDuelMatchState,
): Pick<ReadyPresence, 'playerReady' | 'goalieReady'> {
  if (match.status === 'ready_check') {
    return {
      playerReady: match.me.state === 'ready',
      goalieReady: match.opponent.state === 'ready',
    };
  }

  if (match.status === 'active') {
    return {
      playerReady: isActiveDuelPlayerPresenceState(match.me.state),
      goalieReady: true,
    };
  }

  return {
    playerReady: isDuelReadyPresenceState(match.me.state),
    goalieReady: isDuelReadyPresenceState(match.opponent.state),
  };
}

export function duelRinkPrimaryLabel(match: AmateurDuelMatch, fallbackNow: number): string {
  const nowMs = duelMatchNowMs(match, fallbackNow);
  if (match.me.state === 'period_active') return 'Бросок';
  if (canStartArenaDuelPeriod(match, nowMs)) return 'Начать';
  if (match.status === 'ready_check' && match.me.state !== 'ready') return 'Готов';
  if (match.status === 'ready_check' && match.me.state === 'ready') return 'Ждём соперника';
  if (match.status === 'invited' && isDuelInviteForMe(match)) return 'Примите вызов';
  if (match.status === 'invited') return 'Ждём ответ';
  if (match.status === 'active' && match.me.state === 'accepted') return 'Начать';
  if (match.me.state === 'break_active') return 'Перерыв';
  if (match.status === 'active' && match.opponent.state === 'period_active')
    return 'Ждём соперника';
  return arenaDuelCtaLabel(match, fallbackNow);
}

/** Pending server reconciliation must preserve intermediate breaks and final waiting. */
export function duelExpiredPeriodPresentation(match: AmateurDuelMatchState, deadlineMs: number): AmateurDuelMatchState {
  if (match.me.current_period >= match.rules.totalPeriods)
    return { ...match, me: { ...match.me, state: 'completed' } };
  const breakEndsAt = new Date(deadlineMs + match.rules.breakDurationMs).toISOString();
  return { ...match, period_ends_at: null, break_ends_at: breakEndsAt,
    me: { ...match.me, state: 'break_active', period_ends_at: null, break_ends_at: breakEndsAt } };
}

export function DailyGameStatsModal({
  stats,
  totalPeriods,
  title = 'Статистика прошлой игры',
  ariaLabel = 'Статистика последней игры',
  closeLabel = 'Понятно',
  supplemental,
  comparison,
  reward,
  onClose,
  dismissOnBackdrop = true,
}: {
  stats: DailyGameStats | null;
  dismissOnBackdrop?: boolean;
  totalPeriods: number;
  title?: string;
  ariaLabel?: string;
  closeLabel?: string;
  supplemental?: ReactNode;
  comparison?: CompletionComparisonData | null;
  reward?: { stars: number; experience: number } | null;
  onClose: () => void;
}): JSX.Element {
  const periodsByNumber = new Map<number, PeriodLogEntry>(
    stats?.periods.map((period) => [period.period_number, period]) ?? [],
  );
  const periodNumbers = Array.from({ length: totalPeriods }, (_, index) => index + 1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={dismissOnBackdrop ? onClose : undefined}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--liquid-scrim)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        zIndex: 260,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        className="glass"
        onClick={(event) => event.stopPropagation()}
        style={{
          borderRadius: 24,
          padding: '18px 18px 20px',
          maxWidth: 380,
          width: '100%',
          maxHeight: 'calc(100dvh - 40px)',
          overflowY: 'auto',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 900,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--ink)',
              }}
            >
              {title}
            </div>
            <div
              style={{
                marginTop: 5,
                color: 'var(--liquid-muted)',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {stats ? `Дата: ${formatDailyGameDate(stats.day_date)}` : 'Игр пока нет'}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <X size={16} />
          </button>
        </div>

        {!stats ? (
          <div
            style={{
              color: 'var(--liquid-muted)',
              fontSize: 13,
              fontWeight: 700,
              lineHeight: 1.55,
            }}
          >
            После завершения первой ежедневной игры здесь появятся общие итоги и статистика по
            периодам.
          </div>
        ) : (
          <>
            <div
              aria-label={`Итого: ${stats.total_goals} голов из ${stats.total_shots} бросков`}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 8,
                marginBottom: 16,
              }}
            >
              <DailyStatsMetric label="Броски" value={String(stats.total_shots)} />
              <DailyStatsMetric label="Шайбы" value={String(stats.total_goals)} />
              <DailyStatsMetric label="Время" value={formatDurationMs(stats.total_duration_ms)} />
              <DailyStatsMetric
                label="Процент"
                value={formatGoalRate(stats.total_goals, stats.total_shots)}
              />
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {periodNumbers.map((periodNumber) => {
                const period = periodsByNumber.get(periodNumber);
                return (
                  <DailyStatsPeriodRow
                    key={periodNumber}
                    periodNumber={periodNumber}
                    period={period}
                  />
                );
              })}
            </div>
            <CompletionRewardSection reward={reward ?? null} />
            {comparison && <CompletionComparison data={comparison} />}
            {supplemental}
          </>
        )}

        <button
          type="button"
          className="btn btn--cta daily-result-action"
          onClick={onClose}
          style={{ marginTop: 18 }}
        >
          {comparison ? completionButtonLabel(comparison) : closeLabel}
        </button>
      </div>
    </div>
  );
}

function DailyStatsPeriodRow({
  periodNumber,
  period,
}: {
  periodNumber: number;
  period: PeriodLogEntry | undefined;
}): JSX.Element {
  const shots = period?.shots_taken ?? 0;
  const goals = period?.goals ?? 0;
  return (
    <div
      aria-label={
        period
          ? `${periodNumber}-й период: ${goals} голов из ${shots} бросков за ${formatDurationMs(period.duration_ms)}`
          : `${periodNumber}-й период: не сыгран`
      }
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto auto',
        alignItems: 'center',
        gap: 10,
        borderRadius: 16,
        padding: '10px 12px',
        background: 'var(--daily-stats-period-bg, var(--liquid-inset-bg))',
        border: '1px solid rgba(255, 255, 255, 0.58)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            color: 'var(--ink)',
            fontSize: 13,
            fontWeight: 900,
          }}
        >
          {periodNumber}-й период
        </div>
        <div
          style={{
            marginTop: 3,
            color: 'var(--daily-stats-detail, var(--liquid-muted))',
            fontSize: 10,
            fontWeight: 800,
            lineHeight: 1.15,
          }}
        >
          {period ? formatDurationMs(period.duration_ms) : 'не сыгран'}
        </div>
      </div>
      <div
        style={{
          color: period ? 'var(--daily-stats-score, var(--liquid-muted))' : 'var(--daily-stats-empty, var(--liquid-muted))',
          fontFamily: 'var(--font-mono)',
          fontSize: 14,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
      >
        {period ? `${goals}/${shots}` : '—'}
      </div>
      <div
        style={{
          minWidth: 42,
          color: period ? 'var(--daily-stats-rate, var(--liquid-muted))' : 'var(--daily-stats-empty, var(--liquid-muted))',
          fontFamily: 'var(--font-mono)',
          fontSize: 13,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          textAlign: 'right',
        }}
      >
        {period ? formatGoalRate(goals, shots) : '—'}
      </div>
    </div>
  );
}

function ModeShell({
  headerActions,
  title,
  onBack,
  children,
  variant = 'default',
  className,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
  headerActions?: React.ReactNode;
  variant?: 'default' | 'section-hub';
  className?: string;
}): JSX.Element {
  const venue = useVenueNavigation();
  const isSectionHub = variant === 'section-hub';
  return (
    <main
      className={`screen mode-shell${isSectionHub ? ' mode-shell--section-hub' : ''}${className ? ` ${className}` : ''}`}
      style={{
        padding: isSectionHub
          ? 'calc(18px + var(--app-safe-top)) 14px 24px'
          : 'calc(22px + var(--app-safe-top)) 24px 24px',
        gap: 14,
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
        <div
          className={isSectionHub ? 'bonus-games-catalog__header' : 'mode-shell__header'}
          style={isSectionHub ? undefined : { display: 'flex', alignItems: 'center', gap: 10 }}
        >
          <button
            type="button"
            className={
              isSectionHub
                ? 'icon-btn icon-btn--page-back catalog-header-back'
                : 'icon-btn icon-btn--page-back'
            }
            onClick={venue?.onBack ?? onBack}
            aria-label="Назад"
            title="Назад"
            style={
              isSectionHub
                ? undefined
                : {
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
                  }
            }
          >
            <ArrowLeft size={16} />
          </button>
          <h1
            className={
              isSectionHub
                ? 'bonus-games-catalog__title screen-title-on-arena'
                : 'mode-shell__title'
            }
            style={
              isSectionHub ? undefined : { margin: 0, minWidth: 0, fontSize: 24, fontWeight: 800 }
            }
          >
            {title}
          </h1>
          {headerActions}
        </div>
        {children}
      </section>
    </main>
  );
}

export function initialTrainingCatalogAfterRefresh(
  current: InitialTrainingCatalogResponse | null,
  refreshed: InitialTrainingCatalogResponse | undefined,
): InitialTrainingCatalogResponse | null {
  if (refreshed === undefined) return current;
  if (
    !Array.isArray(refreshed.exercises) ||
    !refreshed.advanced_training ||
    !Array.isArray(refreshed.advanced_training.exercises)
  ) {
    return current;
  }
  return refreshed;
}

export function initialTrainingCatalogAfterCompletion(
  current: InitialTrainingCatalogResponse,
  completedKey: InitialTrainingExerciseKey,
): InitialTrainingCatalogResponse {
  const completedExercise = current.exercises.find((exercise) => exercise.key === completedKey);
  if (!completedExercise || completedExercise.state === 'completed') return current;
  const completedCount = Math.min(current.total_count, current.completed_count + 1);
  const unlocked = completedCount === current.total_count;
  return {
    ...current,
    completed_count: completedCount,
    open_training_unlocked: current.open_training_unlocked || unlocked,
    open_training_unlock_source:
      current.open_training_unlock_source ?? (unlocked ? 'course' : null),
    exercises: current.exercises.map((exercise) => {
      if (exercise.key === completedKey) return { ...exercise, state: 'completed' };
      if (exercise.position === completedExercise.position + 1 && exercise.state === 'locked') {
        return { ...exercise, state: 'available' };
      }
      return exercise;
    }),
  };
}

const INITIAL_TRAINING_COURSE_QUERY_KEY = ['training', 'course'] as const;

function TrainingPlaceholder({
  autoPlay = false,
  onBack,
  onPlayHome,
  onPlayStart,
  playEntranceOnStart = false,
  onEntranceConsumed,
  playRouteTransitionOnStart = false,
  onRouteTransitionConsumed,
}: {
  autoPlay?: boolean;
  onBack: () => void;
  onPlayHome?: () => void;
  onPlayStart?: () => void;
  playEntranceOnStart?: boolean;
  onEntranceConsumed?: () => void;
  playRouteTransitionOnStart?: boolean;
  onRouteTransitionConsumed?: (() => void) | undefined;
}): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const data = useTrainingSessionStore((s) => s.data);
  const loading = useTrainingSessionStore((s) => s.loading);
  const error = useTrainingSessionStore((s) => s.error);
  const inFlight = useTrainingSessionStore((s) => s.inFlight);
  const refresh = useTrainingSessionStore((s) => s.refresh);
  const start = useTrainingSessionStore((s) => s.start);
  const [overviewTab, setOverviewTab] = useState<'today' | 'history'>('today');
  const [selectedPeriod, setSelectedPeriod] = useState<1 | 2 | 3>(1);
  const [playTraining, setPlayTraining] = useState(() => autoPlay);
  const [localPlayEntrance, setLocalPlayEntrance] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [courseCatalog, setCourseCatalog] = useState<InitialTrainingCatalogResponse | null>(
    () =>
      queryClient.getQueryData<InitialTrainingCatalogResponse>(INITIAL_TRAINING_COURSE_QUERY_KEY) ??
      null,
  );
  const [courseCatalogLoaded, setCourseCatalogLoaded] = useState(courseCatalog !== null);
  const [courseCatalogError, setCourseCatalogError] = useState(false);
  const [trainingLockModalOpen, setTrainingLockModalOpen] = useState(false);
  const refreshedTrainingDayRef = useRef<string | null>(null);

  const refreshCourseCatalog = useCallback(async (): Promise<void> => {
    try {
      const next = await fetchInitialTrainingCourse();
      const current =
        queryClient.getQueryData<InitialTrainingCatalogResponse>(
          INITIAL_TRAINING_COURSE_QUERY_KEY,
        ) ?? null;
      const refreshed = initialTrainingCatalogAfterRefresh(current, next);
      if (refreshed !== null) {
        queryClient.setQueryData(INITIAL_TRAINING_COURSE_QUERY_KEY, refreshed);
      }
      setCourseCatalog(refreshed);
      setCourseCatalogError(false);
    } catch {
      setCourseCatalogError(true);
    } finally {
      setCourseCatalogLoaded(true);
    }
  }, [queryClient]);

  useEffect(() => {
    void refreshCourseCatalog();
  }, [refreshCourseCatalog]);

  useEffect(() => {
    // A cached snapshot can still contain the lock from a just-finished daily game.
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (data?.selected_period === 1 || data?.selected_period === 2 || data?.selected_period === 3) {
      setSelectedPeriod(data.selected_period);
    }
  }, [data?.selected_period]);

  useEffect(() => {
    if (!autoPlay && data?.state !== 'active') setPlayTraining(false);
  }, [autoPlay, data?.state]);

  useLayoutEffect(() => {
    if (autoPlay && data) setPlayTraining(true);
  }, [autoPlay, data]);

  const shotsTaken = data?.shots_taken ?? 0;
  const goals = data?.goals ?? 0;
  const accuracy = shotsTaken > 0 ? Math.round((goals / shotsTaken) * 100) : 0;
  const nextDayAt = data ? new Date(data.next_day_starts_at).getTime() : 0;
  const nextDayRemaining = Math.max(0, nextDayAt - now);
  const canConfigureTraining = data?.state === 'idle' || data?.state === 'active';
  const trainingActionLabel = data?.state === 'active' ? 'Продолжить тренировку' : 'На лёд';

  useEffect(() => {
    if (!data) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [data?.next_day_starts_at]);

  useEffect(() => {
    const nextDayIso = data?.next_day_starts_at;
    if (!nextDayIso || nextDayAt <= 0 || nextDayRemaining > 0) return;
    if (now - nextDayAt > 1500) return;
    if (refreshedTrainingDayRef.current === nextDayIso) return;
    refreshedTrainingDayRef.current = nextDayIso;
    void refresh();
  }, [data?.next_day_starts_at, nextDayAt, nextDayRemaining, now, refresh]);

  const handleTrainingAction = async (): Promise<void> => {
    setLocalPlayEntrance(false);
    if (!data?.career && data?.state === 'active' && data.selected_period !== selectedPeriod) {
      const switched = await start(selectedPeriod);
      if (switched === null) return;
    }
    setPlayTraining(true);
    onPlayStart?.();
  };

  const trainingParams = new URLSearchParams(location.search);
  const trainingSection = trainingParams.get('section');
  const { setShortcutHost } = useGameMenu();
  const goalieTab = !!data?.career?.amateur && trainingParams.get('athlete') === 'goalie';
  const owner = useAuthStore(state => state.user?.id);
  const drill = useQuery({
    queryKey: ['training', 'goalie', owner, data?.day_date],
    queryFn: readGoalieDrill,
    enabled: goalieTab && !autoPlay && overviewTab === 'today',
    staleTime: 0,
    retry: false,
  });
  const goalieDone = drill.data?.state === 'closed';
  const overviewPath = '/?view=training&section=open&from=sections';
  const goaliePath = overviewPath + '&athlete=goalie';
  const trainingExercisesEnabled = import.meta.env.DEV || import.meta.env.VITE_TRAINING_EXERCISES_ENABLED === true;

  // Undefined supports older server responses; an explicit null means the course is available.
  const initialCourseLock = courseCatalog?.initial_course_gameplay_lock === undefined
    ? courseCatalog?.gameplay_lock ?? null
    : courseCatalog.initial_course_gameplay_lock;
  const trainingLock = trainingSection === 'course'
    ? initialCourseLock
    : courseCatalog?.gameplay_lock ?? null;
  const openTrainingExercise = (path: string): void => {
    if (trainingLock?.blocked) {
      setTrainingLockModalOpen(true);
      return;
    }
    navigate(path, { replace: true });
  };

  const trainingLockModal =
    trainingLockModalOpen && trainingLock ? (
      <AccessibleModal
        title="Тренировка недоступна"
        copy={
          trainingLock.reason === 'active_daily'
            ? trainingSection === 'course'
              ? 'Дождитесь окончания текущего периода.'
              : 'Сначала завершите ежедневную игру.'
            : `${gameplayLockCopy(trainingLock)}.`
        }
        onClose={() => setTrainingLockModalOpen(false)}
        headerAction={
          <button
            type="button"
            className="icon-btn"
            aria-label="Закрыть"
            onClick={() => setTrainingLockModalOpen(false)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        }
      >
        <div className="modal-actions">
          {trainingLock.reason === 'active_daily' ? (
            <button
              type="button"
              className="modal-primary btn btn--cta"
              onClick={() => navigate('/?view=daily', { replace: true })}
            >
              К ежедневной игре
            </button>
          ) : (
            <button
              type="button"
              className="modal-primary btn btn--cta"
              onClick={() => setTrainingLockModalOpen(false)}
            >
              Понятно
            </button>
          )}
        </div>
      </AccessibleModal>
    ) : null;

  if (trainingSection === 'advanced' && !advancedTrainingVisible()) {
    const target = trainingExercisesEnabled ? 'course' : 'open';
    return <Navigate replace to={`/?view=training&section=${target}&from=sections`} />;
  }

  const course = trainingExercisesEnabled ? () => navigate('/?view=training&section=course&from=sections',{replace:true}) : undefined;
  if (autoPlay && !trainingSection && data?.career?.skater) {
    return <Navigate to={overviewPath} replace />;
  }
  if (trainingSection === 'open' && data?.career?.skater && !autoPlay &&
    (!goalieTab || drill.isPending || drill.data?.builder)) {
    return <>
      <OpenPractice key={owner} visible={!goalieTab} onGoalie={()=>openTrainingExercise(goaliePath)}
        onBack={onBack} course={course} daily={()=>navigate('/daily',{replace:true})}
        rink={(prepared,back)=><TrainingPlayView prepared={prepared} onCancelSetup={back} onBack={back}/>}/>
      {data.career.amateur && drill.data?.builder && (
        <Practice key={'goalie-'+owner} visible={goalieTab} course={course}
          onPlayer={()=>navigate(overviewPath,{replace:true})} onBack={onBack}/>
      )}
      {goalieTab && drill.isPending && <SectionLoading />}
      {trainingLockModal}
    </>;
  }
  if(goalieTab&&!autoPlay&&drill.data?.builder){
    return <Practice course={course} onPlayer={()=>navigate(overviewPath,{replace:true})} onBack={onBack}/>;
  }
  if (trainingSection === 'keeper') {
    if (!data) return <SectionLoading />;
    if (data.career?.amateur === false) return <Navigate to={overviewPath} replace />;
    return <GoalieDrill fatigue={data?.preparation?.goalie} onBack={() => navigate(goaliePath, { replace: true })} />;
  }

  if (!trainingExercisesEnabled && (trainingSection === 'course' || trainingSection === 'advanced')) {
    return <ModeShell title="Тренировка" onBack={onBack} variant="section-hub"><p className="modal-copy">В разработке</p></ModeShell>;
  }

  if (
    !courseCatalogLoaded &&
    !autoPlay &&
    trainingSection !== 'open' &&
    trainingSection !== 'course' &&
    trainingSection !== 'advanced'
  ) {
    return <SectionLoading />;
  }

  if (courseCatalogError && !courseCatalog && !autoPlay && trainingSection !== 'open') {
    return (
      <ModeShell title="Тренировка" onBack={onBack} variant="section-hub">
        <div className="arena-error-state" role="alert">
          <div className="arena-error-state__title">Не удалось загрузить раздел тренировки.</div>
          <button
            type="button"
            className="btn btn--cta"
            onClick={() => void refreshCourseCatalog()}
          >
            Повторить
          </button>
        </div>
      </ModeShell>
    );
  }

  if (courseCatalog) {
    const params = trainingParams;
    const section = trainingSection;
    const exerciseParam = params.get('exercise');
    const fromSectionsSuffix = params.get('from') === 'sections' ? '&from=sections' : '';
    const exercise = courseCatalog.exercises.find((item) => item.key === exerciseParam);
    if (
      trainingExercisesEnabled && section === 'course' &&
      courseCatalog.enabled &&
      exercise &&
      exercise.state !== 'locked' &&
      !initialCourseLock?.blocked
    ) {
      const nextExercise = courseCatalog.exercises.find(
        (item) => item.position === exercise.position + 1,
      );
      return (
        <InitialTrainingPlay
          exerciseKey={exercise.key}
          onBack={() =>
            navigate(`/?view=training&section=course${fromSectionsSuffix}`, { replace: true })
          }
          onCourse={() =>
            navigate(`/?view=training&section=course${fromSectionsSuffix}`, { replace: true })
          }
          onNext={() => {
            if (nextExercise) {
              navigate(
                `/?view=training&section=course&exercise=${encodeURIComponent(nextExercise.key)}&play=1${fromSectionsSuffix}`,
                { replace: true },
              );
            }
          }}
          onOpenTraining={() =>
            navigate(`/?view=training&section=open${fromSectionsSuffix}`, { replace: true })
          }
          onCatalogRefresh={(completedKey) => {
            setCourseCatalog((current) => {
              if (current === null) return current;
              const completed = initialTrainingCatalogAfterCompletion(current, completedKey);
              queryClient.setQueryData(INITIAL_TRAINING_COURSE_QUERY_KEY, completed);
              return completed;
            });
            void refreshCourseCatalog();
          }}
        />
      );
    }
    if (trainingExercisesEnabled && section === 'course') {
      return (
        <>
          <ModeShell
            title="Начальное обучение"
            onBack={() => navigate(`/?view=training${fromSectionsSuffix}`, { replace: true })}
            variant="section-hub"
            className="initial-training-course-screen"
          >
            <InitialTrainingCatalog
              catalog={courseCatalog}
              onStart={(key: InitialTrainingExerciseKey) =>
                openTrainingExercise(
                  `/?view=training&section=course&exercise=${encodeURIComponent(key)}&play=1${fromSectionsSuffix}`,
                )
              }
            />
          </ModeShell>
          {trainingLockModal}
        </>
      );
    }
    if (trainingExercisesEnabled && section === 'advanced') {
      const advanced = courseCatalog.advanced_training;
      const advancedExercise = advanced.exercises.find((item) => item.key === exerciseParam);
      if (
        advancedExercise &&
        advancedExercise.state !== 'locked' &&
        params.get('play') === '1' &&
        !courseCatalog.gameplay_lock?.blocked
      ) {
        const ObservationPlay =
          advancedExercise.key === 'notice_frame' ||
          advancedExercise.key === 'notice_motion' ||
          advancedExercise.key === 'notice_independent';
        return ObservationPlay ? (
          <OpenWindowObservationPlay
            key={advancedExercise.key}
            stepKey={
              advancedExercise.key as 'notice_frame' | 'notice_motion' | 'notice_independent'
            }
            onBack={() =>
              navigate(`/?view=training&section=advanced${fromSectionsSuffix}`, { replace: true })
            }
            onCatalogRefresh={() => void refreshCourseCatalog()}
          />
        ) : (
          <OpenWindowTrainingPlay
            key={advancedExercise.key}
            stepKey={advancedExercise.key as OpenWindowStepKey}
            onBack={() =>
              navigate(`/?view=training&section=advanced${fromSectionsSuffix}`, { replace: true })
            }
            onCatalogRefresh={() => void refreshCourseCatalog()}
          />
        );
      }
      return (
        <>
          <ModeShell
            title="Продвинутое обучение"
            onBack={() => navigate(`/?view=training${fromSectionsSuffix}`, { replace: true })}
            variant="section-hub"
            className="advanced-training-course-screen"
          >
            <AdvancedTrainingCatalog
              catalog={{
                completedCount: advanced.completed_count,
                totalCount: advanced.total_count,
                exercises: advanced.exercises,
              }}
              onStart={(key) =>
                openTrainingExercise(
                  `/?view=training&section=advanced&exercise=${encodeURIComponent(key)}&play=1${fromSectionsSuffix}`,
                )
              }
            />
          </ModeShell>
          {trainingLockModal}
          {exerciseParam && params.get('play') === '1' && !advancedExercise ? (
            <AccessibleModal
              title="Упражнение обновилось"
              copy="Это упражнение заменено новым курсом. Старые результаты сохранены. Начни новый курс с первого шага."
              onClose={() =>
                navigate(`/?view=training&section=advanced${fromSectionsSuffix}`, { replace: true })
              }
            >
              <div className="modal-actions">
                <button
                  type="button"
                  className="modal-primary btn btn--cta"
                  onClick={() =>
                    navigate(`/?view=training&section=advanced${fromSectionsSuffix}`, {
                      replace: true,
                    })
                  }
                >
                  К новому курсу
                </button>
              </div>
            </AccessibleModal>
          ) : null}
        </>
      );
    }
    if (!autoPlay && section !== 'open') {
      return (
        <ModeShell title="Тренировка" onBack={onBack} variant="section-hub">
          <InitialTrainingHub
            catalog={courseCatalog}
            onGoalie={data?.career?.amateur ? () => openTrainingExercise(goaliePath) : undefined}
            onOpenCourse={() =>
              navigate(`/?view=training&section=course${fromSectionsSuffix}`, { replace: true })
            }
            onOpenTraining={() =>
              navigate(`/?view=training&section=open${fromSectionsSuffix}`, { replace: true })
            }
            onOpenAdvanced={() =>
              navigate(`/?view=training&section=advanced${fromSectionsSuffix}`, { replace: true })
            }
          />
        </ModeShell>
      );
    }
  }

  if (data && autoPlay && playTraining) {
    // Keep the rink visible until the destination route commits, including lazy map loading.
    const shouldPlayEntrance = playEntranceOnStart || localPlayEntrance;
    return (
      <TrainingPlayView
        selectedPeriod={selectedPeriod}
        onCancelSetup={() => navigate(overviewPath, { replace: true })}
        onBack={onPlayHome ?? onBack}
        playEntranceOnMount={shouldPlayEntrance}
        onEntranceConsumed={() => {
          setLocalPlayEntrance(false);
          onEntranceConsumed?.();
        }}
        playRouteTransitionOnMount={playRouteTransitionOnStart}
        onRouteTransitionConsumed={onRouteTransitionConsumed}
      />
    );
  }

  return (
    <ModeShell
      title="Тренировка"
      onBack={onBack}
      variant="section-hub"
      headerActions={<div className="shortcut-dock training-shortcuts" ref={setShortcutHost} />}
    >
      <SegmentedTabs ariaLabel="Раздел тренировки" items={[{id:'today',label:'Сегодня'},{id:'history',label:'История'}]} activeTab={overviewTab} onChange={setOverviewTab} />
      {data?.career?.amateur && (
        <SegmentedTabs ariaLabel="Спортсмен"
          items={[{ id: 'player', label: 'Хоккеист' }, { id: 'goalie', label: 'Вратарь' }]}
          activeTab={goalieTab ? 'goalie' : 'player'}
          onChange={athlete => navigate(athlete === 'goalie' ? goaliePath : overviewPath, { replace: true })}
        />
      )}
      {overviewTab === 'today' && goalieTab && (
        <section className="mode-info-card training-info-card" aria-label="Тренировка вратаря">
          <div className="training-info-overview">
            <div className="training-info-artwork"><img src="/modes/amateur-game.webp" alt="" /></div>
            <div className="training-info-copy">
              {goalieDone ? 'Сегодня вратарь уже тренировался. Следующее занятие откроется завтра.' :
                'Броски выполняет тренер. Только вратарь устаёт и расходует инвентарь.'}
            </div>
          </div>
          <div className="training-summary-grid">
            <TotalCell label="ЗАНЯТИЯ" value={drill.data ? (goalieDone ? '1/1' : '0/1') : '—'} />
            <TotalCell label="УСТАЛОСТЬ" value={data?.preparation?.goalie == null ? '—' : Math.round(data.preparation.goalie) + '%'} />
            <TotalCell label="ДО ОБНОВЛЕНИЯ" value={formatHms(nextDayRemaining)} />
          </div>
          {drill.isError ? <button className="btn btn--ghost" onClick={() => void drill.refetch()}>Повторить загрузку</button> :
            <button type="button" className="btn btn--cta" disabled={!drill.data || drill.isFetching || inFlight}
              onClick={() => {
                const path = '/?view=training&section=keeper&play=1';
                if (goalieDone) navigate(path, { replace: true });
                else openTrainingExercise(path);
              }}>
              {goalieDone ? 'Результат тренировки' : drill.data?.state === 'active' ? 'Продолжить тренировку' : 'На лёд'}
            </button>}
          {trainingLockModal}
        </section>
      )}
      {overviewTab === 'today' && !goalieTab && <>
      <section className="mode-info-card training-info-card" aria-label="Информация о тренировке">
        <div className="training-info-overview">
          <div className="training-info-artwork">
            <img src="/modes/beginner.webp" alt="Тренировка" draggable={false} />
          </div>
          <div className="training-info-overview__copy">
            {loading && !data ? (
              <SectionLoading />
            ) : (
              <>
                {error && <div className="training-info-error">{error}</div>}
                {canConfigureTraining && (
                  <div className="training-info-copy">
                    {data?.career ? (data.career.amateur ?
                      'Бросай по воротам с клубным или своим вратарём. Прогресс сохраняется после каждого броска.' :
                      'Тренируйся с клубным вратарём. Прогресс сохраняется после каждого броска.') :
                      'Выбери модель периода. Скорости игрока, ворот, шайбы и вратаря будут такими же, как в дневной игре выбранного периода.'}
                  </div>
                )}
                {data?.state === 'closed' && (
                  <div className="training-info-copy">
                    Тренировка на сегодня завершена. Новая откроется завтра.
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="training-summary-grid">
          <TotalCell label="ЛИМИТ" value={data ? `${data.shots_taken}/${data.shots_limit}` : '—'} />
          <TotalCell label="ЧАСТОТА" value="24ч" />
          <TotalCell
            label="ДО ОБНОВЛЕНИЯ"
            value={data ? formatHms(nextDayRemaining) : '--:--:--'}
          />
        </div>
        {!loading && data?.state === 'closed' && (
          <div className="training-summary-grid">
            <TotalCell label="ГОЛЫ" value={String(goals)} />
            <TotalCell
              label="БРОСКИ"
              value={data ? `${data.shots_taken}/${data.shots_limit}` : '—'}
            />
            <TotalCell label="ТОЧНОСТЬ" value={`${accuracy}%`} />
          </div>
        )}
        {(data?.career || data?.state === 'closed') && (
          <button
            type="button"
            className="btn btn--cta"
            disabled={!canConfigureTraining || inFlight}
            onClick={() => void handleTrainingAction()}
          >
            {trainingActionLabel}
          </button>
        )}
      </section>
      {!data?.career && !loading && canConfigureTraining && (
        <div className="training-settings">
          <div className="section-label training-settings__title">Настройки</div>
          <section
            className="mode-setup-card training-config-card"
            aria-label="Настройка тренировки"
          >
            {!data?.career && <><SegmentedTabs
              ariaLabel="Период тренировки"
              items={[
                { id: '1', label: '1 период' },
                { id: '2', label: '2 период' },
                { id: '3', label: '3 период' },
              ]}
              activeTab={String(selectedPeriod)}
              disabled={inFlight}
              onChange={(id) => setSelectedPeriod(Number(id) as 1 | 2 | 3)}
            />
            <PeriodSpeedSummary
              periodNumber={selectedPeriod}
              presets={data?.period_speed_presets}
            /></>}
            <button
              type="button"
              className="btn btn--cta"
              disabled={inFlight}
              onClick={() => void handleTrainingAction()}
            >
              {trainingActionLabel}
            </button>
          </section>
        </div>
      )}
      {trainingLockModal}
      </>}
      {overviewTab === 'history' && <TrainingHistorySection key={goalieTab ? 'goalie' : 'player'} goalie={goalieTab} currentDayDate={data?.day_date ?? null} />}
    </ModeShell>
  );
}

function msSinceLastSeen(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const seenAt = Date.parse(iso);
  if (Number.isNaN(seenAt)) return null;
  return Date.now() - seenAt;
}

function isOpponentOnlineNow(iso: string | null | undefined): boolean {
  return isLastSeenOnline(iso);
}

function isOpponentRecentlySeen(iso: string | null | undefined): boolean {
  const ms = msSinceLastSeen(iso);
  return ms !== null && ms <= OPPONENT_RECENT_WINDOW_MS;
}

function formatRuCount(value: number, one: string, few: string, many: string): string {
  const mod10 = value % 10;
  const mod100 = value % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? one
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? few
        : many;
  return `${value} ${word}`;
}

function duelKindText(kind: AmateurDuelKind): string {
  if (kind === 'express') return 'Экспресс';
  if (kind === 'express_plus') return 'Микс';
  if (kind === 'sniper') return 'Снайпер';
  if (kind === 'marathon') return 'Марафон';
  if (kind === 'rhythm') return 'Ритм';
  return 'Классика';
}

function duelPeriodDurationText(rule: AmateurDuelPeriodRule): string {
  const minutes = Math.round(rule.durationMs / 60_000);
  if (minutes >= 1 && rule.durationMs % 60_000 === 0) return `${minutes} мин`;
  return formatMs(rule.durationMs);
}

function duelPeriodModeText(rule: AmateurDuelPeriodRule): string {
  if (rule.mode === 'quota') return `${rule.shotsLimit ?? 30} бросков`;
  return 'на скорость';
}

function duelTemplateSummaryParts(template: AmateurDuelTemplate): string[] {
  const rules = template.period_rules.length > 0 ? template.period_rules : [];
  const periodCount = formatRuCount(template.total_periods, 'период', 'периода', 'периодов');
  if (rules.length === 0) {
    const minutes = Math.round(template.period_duration_ms / 60_000);
    return [
      periodCount,
      minutes >= 1 && template.period_duration_ms % 60_000 === 0
        ? `${minutes} мин`
        : formatMs(template.period_duration_ms),
    ];
  }

  const allQuota = rules.every((rule) => rule.mode === 'quota');
  const allTimeAttack = rules.every((rule) => rule.mode === 'time_attack');
  const sameDuration = rules.every((rule) => rule.durationMs === rules[0]!.durationMs);

  if (allQuota) {
    const totalShots = rules.reduce(
      (sum, rule) => sum + (rule.shotsLimit ?? template.shots_per_period),
      0,
    );
    return [
      periodCount,
      ...(sameDuration ? [duelPeriodDurationText(rules[0]!)] : []),
      formatRuCount(totalShots, 'бросок', 'броска', 'бросков'),
    ];
  }

  if (allTimeAttack && sameDuration) {
    return [periodCount, duelPeriodDurationText(rules[0]!), 'на скорость'];
  }

  return [
    periodCount,
    rules
      .map((rule) => {
        if (rule.mode === 'quota') {
          return formatRuCount(
            rule.shotsLimit ?? template.shots_per_period,
            'бросок',
            'броска',
            'бросков',
          );
        }
        return `${duelPeriodDurationText(rule)} на скорость`;
      })
      .join(' + '),
  ];
}

function duelTemplateOptionLabel(template: AmateurDuelTemplate, window?: 4000 | 7000): string {
  return `${template.title}${window === undefined ? '' : ` · ${window / 1000} сек`} (${duelTemplateSummaryParts(template).join(' · ')})`;
}

const DUEL_TEMPLATE_KIND_ORDER: Record<AmateurDuelKind, number> = {
  express: 0,
  express_plus: 1,
  classic: 2,
  sniper: 3,
  marathon: 4,
  rhythm: 5,
};

function sortDuelTemplates(templates: AmateurDuelTemplate[]): AmateurDuelTemplate[] {
  return [...templates].sort(
    (left, right) =>
      DUEL_TEMPLATE_KIND_ORDER[left.duel_kind] - DUEL_TEMPLATE_KIND_ORDER[right.duel_kind],
  );
}

function duelPeriodStartText(rule: AmateurDuelPeriodRule): string {
  if (rule.mode === 'quota') {
    return `${formatMs(rule.durationMs)} и ${rule.shotsLimit ?? 30} бросков.`;
  }
  if (rule.durationMs === 180_000) {
    return 'Необходимо забить как можно больше шайб за три минуты.';
  }
  return `Необходимо забить как можно больше шайб за ${formatMs(rule.durationMs)}.`;
}

function duelPeriodStartLead(match: AmateurDuelMatch, nextPeriod: number): string {
  if (match.rules.totalPeriods <= 1) return 'Сейчас стартует период';
  return `Сейчас стартует ${nextPeriod}-й период из ${match.rules.totalPeriods}`;
}

function currentDuelPeriodRule(match: AmateurDuelMatch): AmateurDuelPeriodRule {
  return duelParticipantPeriodRule(match, match.me);
}

function duelCurrentTimerLabel(match: AmateurDuelMatch): string {
  if (match.status === 'invited') {
    return isDuelInviteForMe(match) ? 'до ответа на вызов' : 'до автоотмены вызова';
  }
  if (match.status === 'ready_check') return 'до отмены комнаты';
  if (match.status === 'active') {
    if (match.me.state === 'period_active') return 'ваш период идёт';
    if (match.opponent.state === 'period_active') return 'период соперника идёт';
    if (match.opponent.state === 'completed' || match.opponent.state === 'forfeit')
      return 'соперник завершил';
    if (match.me.state === 'completed' || match.me.state === 'forfeit') return 'вы завершили';
    if (match.me.state === 'accepted') return 'можно начинать период';
    return 'активная дуэль';
  }
  if (match.status === 'settled') return 'результат готов';
  if (match.status === 'cancelled') return 'дуэль отменена';
  return 'вызов истёк';
}

function duelDevHint(match: AmateurDuelMatch, nowMs: number): string {
  if (match.status === 'invited') {
    return isDuelInviteForMe(match)
      ? 'Нажми кнопку, чтобы принять вызов. Потом нужно нажать «Готов».'
      : 'Ждём, пока соперник примет вызов. В разделе дуэлей вызов можно отменить вручную.';
  }
  if (match.status === 'ready_check') {
    return match.me.state === 'ready'
      ? 'Ты готов. Ждём готовность соперника, после этого период стартует с карточки или из раздела дуэлей.'
      : 'Нажми кнопку, чтобы подтвердить готовность и зафиксировать экипировку.';
  }
  if (match.status === 'active') {
    if (match.me.state === 'period_active') return 'Можно играть: кнопка броска активна.';
    if (canStartArenaDuelPeriod(match, nowMs))
      return 'Нажми кнопку, чтобы начать свой текущий период.';
    if (match.opponent.state === 'period_active')
      return 'Сейчас играет соперник. Твой бросок будет доступен после его периода или перерыва.';
    if (match.me.state === 'completed' || match.me.state === 'forfeit')
      return 'Ты уже завершил свою часть. Ждём соперника или авторасчёт.';
    if (match.me.state === 'break_active') return 'Идёт перерыв между периодами.';
    return 'Дуэль активна, но сейчас нет доступного действия для твоей стороны.';
  }
  if (match.status === 'settled') return 'Можно открыть результат дуэли.';
  return 'Эта дуэль уже неигровая: она отменена или истекла.';
}

function DuelDevStatePanel({
  match,
  now,
}: {
  match: AmateurDuelMatch;
  now: number;
}): JSX.Element | null {
  if (!import.meta.env.DEV) return null;
  if (!new URLSearchParams(window.location.search).has('debugDuel')) return null;
  const nowMs = duelMatchNowMs(match, now);
  const timing = duelEventTiming(match, now);

  return (
    <aside
      aria-label="Проверка состояния дуэли"
      style={{
        position: 'fixed',
        left: 14,
        right: 14,
        bottom: 'calc(84px + max(10px, var(--app-safe-bottom)))',
        zIndex: 720,
        maxWidth: 480,
        margin: '0 auto',
        borderRadius: 18,
        padding: '12px 14px',
        background: 'var(--liquid-inset-bg)',
        border: '1px solid rgba(255,255,255,0.82)',
        boxShadow: '0 16px 38px rgba(15, 23, 42, 0.18)',
        backdropFilter: 'blur(18px) saturate(140%)',
        WebkitBackdropFilter: 'blur(18px) saturate(140%)',
        color: 'var(--ink)',
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 950, letterSpacing: '0.1em', opacity: 0.62 }}>
        DEV · СОСТОЯНИЕ ДУЭЛИ
      </div>
      <div
        style={{
          marginTop: 8,
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 8,
          fontSize: 12,
          fontWeight: 850,
          lineHeight: 1.25,
        }}
      >
        <span>Матч: {duelOutcomeText(match)}</span>
        <span>
          Таймер: {timing.value} · {duelCurrentTimerLabel(match)}
        </span>
        <span>Вы: {duelParticipantStateText(match.me.state)}</span>
        <span>Соперник: {duelParticipantStateText(match.opponent.state)}</span>
      </div>
      <div
        style={{
          marginTop: 8,
          color: 'var(--liquid-muted)',
          fontSize: 12,
          fontWeight: 750,
          lineHeight: 1.35,
        }}
      >
        {duelDevHint(match, nowMs)}
      </div>
    </aside>
  );
}

function currentMoscowSeasonKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

function DuelStatusBadge({ match }: { match: AmateurDuelMatch }): JSX.Element {
  const status = duelOutcomeText(match);

  return (
    <span className="duel-card-status" aria-label={`Статус: ${status}`}>
      {status}
    </span>
  );
}

function AmateurTournamentsPage({ onBack }: { onBack: () => void }): JSX.Element {
  const location = useLocation();
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(() =>
    new URLSearchParams(location.search).get('tournament'),
  );
  const handleBack = (): void => {
    if (selectedTournamentId !== null) {
      setSelectedTournamentId(null);
      return;
    }
    onBack();
  };

  return (
    <ModeShell title="Турниры" onBack={handleBack} variant="section-hub">
      <TournamentCatalog
        selectedTournamentId={selectedTournamentId}
        onSelectedTournamentIdChange={setSelectedTournamentId}
      />
    </ModeShell>
  );
}

function AmateurHubPage({
  onBack,
  onOpenSection,
}: {
  onBack: () => void;
  onOpenSection: (section: 'duels' | 'bonus-games' | 'tournaments') => void;
}): JSX.Element {
  const sections = [
    {
      id: 'duels' as const,
      title: 'Дуэли',
      description: 'Матчи один на один',
      artwork: '/modes/amateur-duel-card.webp',
    },
    {
      id: 'tournaments' as const,
      title: 'Турниры',
      description: 'Соревнования и турнирная сетка',
      artwork: '/modes/tournaments.webp',
    },
  ];

  return (
    <ModeShell title="Любители" onBack={onBack} variant="section-hub">
      <div className="amateur-hub-grid" aria-label="Разделы любителей">
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            className="section-card-surface amateur-hub-card"
            aria-label={section.title}
            onClick={() => onOpenSection(section.id)}
          >
            <span className="amateur-hub-card__art" aria-hidden="true">
              <img src={section.artwork} alt="" draggable={false} />
            </span>
            <span className="amateur-hub-card__copy">
              <strong>{section.title}</strong>
              <span>{section.description}</span>
            </span>
            <ChevronRight className="card-chevron" size={20} strokeWidth={2.7} aria-hidden="true" />
          </button>
        ))}
      </div>
    </ModeShell>
  );
}

const DUEL_KIND_OPTIONS: AmateurDuelKind[] = [
  'express',
  'express_plus',
  'classic',
  'sniper',
  'marathon',
  'rhythm',
];

function DuelKindPreferencePicker({
  selected,
  marathonWindows,
  onChange,
  onInfo,
  locks,
  limits,
  onLimitUnavailable,
}: {
  selected: AmateurDuelKind[];
  marathonWindows: Array<4000 | 7000>;
  onChange: (next: AmateurDuelKind[], windows: Array<4000 | 7000>) => void;
  onInfo: () => void;
  locks?: Partial<Record<AmateurDuelKind, GameplayLockDTO | null>>;
  limits?: AmateurDuelOverview['format_limits'];
  onLimitUnavailable: (kind: AmateurDuelKind) => void;
}): JSX.Element {
  const selectedSet = new Set(selected);
  const toggleKind = (kind: AmateurDuelKind) => {
    const next = selectedSet.has(kind)
      ? selected.filter((cur) => cur !== kind)
      : [...selected, kind];
    onChange(DUEL_KIND_OPTIONS.filter((cur) => next.includes(cur)), marathonWindows);
  };

  return (
    <div className="glass duel-kind-picker" style={{ borderRadius: 16, padding: '10px 10px 12px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 8,
        }}
      >
        <div className="section-label" style={{ margin: 0 }}>
          Форматы поиска
        </div>
        <button
          type="button"
          className="section-info-btn"
          onClick={onInfo}
          aria-label="Правила поиска соперника"
        >
          <Info className="duel-kind-picker__info-icon" size={12} />
        </button>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 6,
        }}
      >
        {DUEL_KIND_OPTIONS.flatMap((kind) => (kind === 'marathon' ? [4000, 7000] as const : [undefined]).map((window) => ({ kind, window }))).map(({ kind, window }) => {
          const limitUnavailable = limits?.[kind]?.available === false;
          return (
            <DuelKindPreferenceButton
              key={`${kind}:${window ?? ''}`}
              label={window === undefined ? duelKindText(kind) : `Марафон · ${window / 1000} сек`}
              checked={selectedSet.has(kind) && (window === undefined || marathonWindows.includes(window))}
              active={selectedSet.has(kind) && (window === undefined || marathonWindows.includes(window))}
              disabled={locks?.[kind]?.blocked === true}
              ariaDisabled={limitUnavailable}
              title={
                locks?.[kind]
                  ? ordinaryDuelLockCopy(locks[kind]!)
                  : limitUnavailable
                    ? 'Лимит дуэлей этого формата исчерпан'
                    : undefined
              }
              onClick={() => {
                if (limitUnavailable) onLimitUnavailable(kind);
                else if (window === undefined) toggleKind(kind);
                else {
                  const current = selectedSet.has('marathon') ? marathonWindows : [];
                  const windows = current.includes(window) ? current.filter((value) => value !== window) : [...current, window];
                  const kinds = selected.filter((value) => value !== 'marathon');
                  onChange(windows.length ? [...kinds, 'marathon'] : kinds, windows);
                }
              }}
            />
          );
        })}
      </div>
    </div>
  );
}


function MatchmakingRulesContent(): JSX.Element {
  const ruleItems: Array<{ title: string; text: string }> = [
    { title: 'Ритм', text: 'Один период без ограничения бросков. В счёт идут серии от четырёх голов подряд. Четвёртый гол засчитывает все четыре, каждый следующий добавляет одно очко. Промах или третье касание борта обрывает серию. После каждого гола касания считаются заново. При равном счёте решают длинные серии.' },
    {
      title: 'Снайпер',
      text: '1 период, 3 минуты. Очки за сложность гола по правилам Меткости; при равенстве решает точность.',
    },
    {
      title: 'Марафон',
      text: '1 период, 4 минуты. На следующий гол 7 или 4 секунды. За истечение таймера минус шайба, минимум 0. При равенстве решает среднее время на гол.',
    },
    { title: 'Экспресс', text: '1 период, 3 минуты. Нужно забить как можно больше шайб.' },
    {
      title: 'Микс',
      text: '2 периода: первый до 30 бросков, второй 3 минуты на скорость.',
    },
    {
      title: 'Классика',
      text: '3 периода как в ежедневной игре: 30 бросков в каждом, перерыв 2 минуты.',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.45, fontWeight: 700 }}>
        Поиск длится 2 минуты. Соперник подбирается среди игроков, у которых пересекается хотя бы
        один выбранный формат.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {ruleItems.map((item) => (
          <div
            key={item.title}
            style={{
              display: 'grid',
              gridTemplateColumns: '92px minmax(0, 1fr)',
              gap: 8,
              alignItems: 'start',
            }}
          >
            <div
              style={{
                color: 'var(--ink)',
                fontSize: 12,
                fontWeight: 950,
                lineHeight: 1.25,
              }}
            >
              {item.title}
            </div>
            <div
              style={{
                color: 'var(--muted)',
                fontSize: 12,
                fontWeight: 700,
                lineHeight: 1.35,
              }}
            >
              {item.text}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function duelAdmissionErrorCopy(error: unknown): string {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return error instanceof Error ? error.message : 'Не удалось начать дуэль. Попробуйте ещё раз.';
  }
  const limit = error.details?.duelLimit;
  if (!limit || typeof limit !== 'object') return error.message;
  const details = limit as { reason?: unknown; retryAt?: unknown };
  const reason =
    {
      daily: 'Дневной лимит дуэлей исчерпан.',
      weekly: 'Недельный лимит дуэлей исчерпан.',
      monthly: 'Месячный лимит дуэлей исчерпан.',
      format: 'Месячный лимит этого формата исчерпан.',
      outgoing: 'Достигнут лимит исходящих вызовов.',
    }[String(details.reason)] ?? error.message;
  const retry = typeof details.retryAt === 'string' ? new Date(details.retryAt) : null;
  return retry && !Number.isNaN(retry.getTime())
    ? `${reason} Снова доступно ${retry.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} (МСК).`
    : reason;
}

function AmateurDuelsPage({
  onBack,
  onOpenMatch,
}: {
  onBack: () => void;
  onOpenMatch: (matchId: string) => void;
}): JSX.Element {
  const navigate = useNavigate();
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const profileQuery = useQuery<ProfileData>({
    queryKey: ['profile'],
    queryFn: () => apiFetch<ProfileData>('/me'),
  });
  const queryClient = useQueryClient();
  const [duelTab, setDuelTab] = useState<AmateurDuelTab>('game');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [duelCreationMode, setDuelCreationMode] = useState<'matchmaking' | 'challenge'>(
    'matchmaking',
  );
  const [matchmakingKinds, setMatchmakingKinds] = useState<AmateurDuelKind[]>(DUEL_KIND_OPTIONS);
  const [marathonWindows, setMarathonWindows] = useState<Array<4000 | 7000>>([4000, 7000]);
  const [challengeWindow, setChallengeWindow] = useState<4000 | 7000>(7000);
  const [matchmakingRulesOpen, setMatchmakingRulesOpen] = useState(false);
  const [formatLimitToast, setFormatLimitToast] = useState<string | null>(null);
  const [quickPickInfoOpen, setQuickPickInfoOpen] = useState(false);
  const [opponentSearchInfoOpen, setOpponentSearchInfoOpen] = useState(false);
  const [lockerInfoOpen, setLockerInfoOpen] = useState(false);
  const [historyResultMatchId, setHistoryResultMatchId] = useState<string | null>(null);
  const [ratingProfile, setRatingProfile] = useState<UserPickerItem | null>(null);
  const [opponentQuery, setOpponentQuery] = useState('');
  const [selectedOpponent, setSelectedOpponent] = useState<AmateurOpponent | null>(null);
  const [matchmakingNow, setMatchmakingNow] = useState(Date.now());
  const challengeAutoSelectPending = useRef(false);

  const templates = useQuery({
    queryKey: ['amateur-duel', 'templates'],
    queryFn: fetchAmateurTemplates,
  });
  const matches = useQuery({
    queryKey: ['amateur-duel', 'matches'],
    queryFn: fetchAmateurMatches,
    refetchInterval: 15_000,
  });
  const duelLock = matches.data?.duel_lock;
  const duelBlocked = duelLock?.blocked === true;
  useGameplayLockRefresh(duelLock);
  const searchKind =
    (selectedTemplateId
      ? templates.data?.templates.find((item) => item.id === selectedTemplateId)
      : sortDuelTemplates(templates.data?.templates ?? [])[0]
    )?.duel_kind ?? null;
  const opponents = useQuery({
    queryKey: ['amateur-duel', 'opponents', 'search', opponentQuery, searchKind],
    queryFn: () => searchAmateurOpponents(opponentQuery, 12, [searchKind!]),
    enabled:
      !duelBlocked &&
      duelCreationMode === 'challenge' &&
      searchKind !== null &&
      opponentQuery.trim().length > 0,
  });
  const onlineOpponents = useQuery({
    queryKey: ['amateur-duel', 'opponents', 'online', searchKind],
    queryFn: () => searchAmateurOpponents('', 12, [searchKind!]),
    enabled: !duelBlocked && duelCreationMode === 'challenge' && searchKind !== null,
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!selectedOpponent || !searchKind) return;
    if (
      selectedOpponent.format_limits?.[searchKind]?.available === false ||
      selectedOpponent.format_locks?.[searchKind]?.blocked
    )
      setSelectedOpponent(null);
  }, [searchKind, selectedOpponent]);
  const rating = useQuery({
    queryKey: ['amateur-duel', 'rating', 'current'],
    queryFn: () => fetchAmateurRating(),
  });
  const currentSeasonKey = rating.data?.season_key ?? currentMoscowSeasonKey();
  const historyResultDetails = useQuery({
    queryKey: ['amateur-duel', 'matches', historyResultMatchId],
    queryFn: () => fetchAmateurMatch(historyResultMatchId ?? ''),
    enabled: historyResultMatchId !== null,
  });
  const closeHistoryResult = useCallback(() => setHistoryResultMatchId(null), []);
  const amateurAccess = useAmateurAccess();
  const guardMutation = (action: () => void): void => {
    guardAmateurMutation(amateurAccess, action);
  };

  const matchmakingMut = useMutation({
    mutationFn: (duelKinds: AmateurDuelKind[]) =>
      joinAmateurMatchmaking(duelKinds, marathonWindows),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
      if (res.match) onOpenMatch(res.match.id);
    },
  });
  const leaveMatchmakingMut = useMutation({
    mutationFn: () => leaveAmateurMatchmaking(),
    onSuccess: () => {
      matchmakingMut.reset();
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });
  const challengeMut = useMutation({
    mutationFn: (body: {
      template_id: string;
      opponent_user_id: string;
      marathon_window_ms?: 4000 | 7000;
    }) => challengeAmateurDuel(body),
    onError: () => {
      setSelectedOpponent(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
    onSuccess: () => {
      setSelectedOpponent(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });
  const cancelChallengeMut = useMutation({
    mutationFn: (matchId: string) => cancelAmateurDuel(matchId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });
  const acceptInviteMut = useMutation({
    mutationFn: (matchId: string) => acceptAmateurDuel(matchId),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
    onSuccess: (_res, matchId) => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
      onOpenMatch(matchId);
    },
  });
  const declineInviteMut = useMutation({
    mutationFn: (matchId: string) => declineAmateurDuel(matchId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });

  const rawTemplateItems = templates.data?.templates;
  const templateItems = useMemo(
    () => sortDuelTemplates(rawTemplateItems ?? []),
    [rawTemplateItems],
  );
  const activeMatches = (matches.data?.matches ?? []).filter(
    (match) =>
      match.status === 'invited' || match.status === 'ready_check' || match.status === 'active',
  );
  const openDuelSlotsUsed = activeMatches.length;
  const openDuelSlotsLimit = matches.data?.open_duel_slots_limit ?? 2;
  const hasOpenDuelSlot = openDuelSlotsUsed < openDuelSlotsLimit;
  const currentMatches = activeMatches.filter((match) => match.status !== 'invited');
  const incomingInvites = activeMatches.filter(
    (match) => match.status === 'invited' && match.me.side === 'opponent',
  );
  const outgoingInvites = activeMatches.filter(
    (match) => match.status === 'invited' && match.me.side === 'challenger',
  );
  const selectedTemplate = selectedTemplateId
    ? (templateItems.find((item) => item.id === selectedTemplateId) ?? null)
    : (templateItems[0] ?? null);
  const formatLocks = matches.data?.format_locks;
  const selectedFormatLock = selectedTemplate ? formatLocks?.[selectedTemplate.duel_kind] : null;
  const selectedOpponentLock = selectedTemplate
    ? selectedOpponent?.format_locks?.[selectedTemplate.duel_kind]
    : null;
  const challengeLock = duelLock ?? selectedFormatLock ?? selectedOpponentLock;
  const formatLimits = matches.data?.format_limits;
  const selectedSelfLimit = selectedTemplate ? formatLimits?.[selectedTemplate.duel_kind] : null;
  const selectedOpponentLimit = selectedTemplate
    ? selectedOpponent?.format_limits?.[selectedTemplate.duel_kind]
    : null;
  const isChallengeTemplateAvailable = (template: AmateurDuelTemplate): boolean =>
    !formatLocks?.[template.duel_kind]?.blocked &&
    formatLimits?.[template.duel_kind]?.available !== false &&
    !selectedOpponent?.format_locks?.[template.duel_kind]?.blocked &&
    selectedOpponent?.format_limits?.[template.duel_kind]?.available !== false;
  const selectedChallengeTemplateAvailable = selectedTemplate
    ? isChallengeTemplateAvailable(selectedTemplate)
    : false;
  const firstAvailableChallengeTemplate = templateItems.find(isChallengeTemplateAvailable) ?? null;
  const eligibleMatchmakingKinds = matchmakingKinds.filter(
    (kind) => !formatLocks?.[kind]?.blocked && formatLimits?.[kind]?.available !== false,
  );
  const unavailableFormat = DUEL_KIND_OPTIONS.find((kind) => formatLocks?.[kind]?.blocked);
  const matchmakingFormatLock = unavailableFormat ? formatLocks?.[unavailableFormat] : null;
  const opponentOptions = opponentQuery.trim().length > 0 ? (opponents.data?.users ?? []) : [];
  const onlineOpponentOptions = (onlineOpponents.data?.users ?? []).filter((opponent) => {
    return isOpponentRecentlySeen(opponent.lastSeenAt);
  });
  const suggestedOpponentOptions =
    onlineOpponentOptions.length > 0 ? onlineOpponentOptions : (onlineOpponents.data?.users ?? []);
  const matchmakingTicket = matchmakingMut.data?.ticket ?? null;
  const matchmakingRemaining = matchmakingTicket
    ? new Date(matchmakingTicket.expires_at).getTime() - matchmakingNow
    : 0;
  const isMatchmakingActive = matchmakingTicket !== null && matchmakingRemaining > 0;
  const isMatchmakingExpired =
    matchmakingTicket !== null && matchmakingRemaining <= 0 && !matchmakingMut.isPending;
  const canStartMatchmaking =
    !duelBlocked &&
    hasOpenDuelSlot &&
    eligibleMatchmakingKinds.length > 0 &&
    !matchmakingMut.isPending &&
    !isMatchmakingActive;

  const resetMatchmaking = matchmakingMut.reset;
  useEffect(() => {
    if (duelBlocked) resetMatchmaking();
  }, [duelBlocked, resetMatchmaking]);

  useEffect(() => {
    if (!selectedTemplateId && templateItems[0]) setSelectedTemplateId(templateItems[0].id);
  }, [selectedTemplateId, templateItems]);

  useEffect(() => {
    if (
      duelCreationMode !== 'challenge' ||
      !challengeAutoSelectPending.current ||
      !templates.isSuccess ||
      !matches.isSuccess ||
      !selectedTemplate
    )
      return;
    challengeAutoSelectPending.current = false;
    if (!selectedChallengeTemplateAvailable && firstAvailableChallengeTemplate) {
      setSelectedTemplateId(firstAvailableChallengeTemplate.id);
    }
  }, [
    duelCreationMode,
    firstAvailableChallengeTemplate,
    matches.isSuccess,
    selectedChallengeTemplateAvailable,
    selectedTemplate,
    templates.isSuccess,
  ]);

  useEffect(() => {
    if (!matchmakingTicket) return undefined;
    const id = window.setInterval(() => setMatchmakingNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [matchmakingTicket]);

  const canChallenge =
    !challengeLock?.blocked &&
    selectedSelfLimit?.available !== false &&
    selectedOpponentLimit?.available !== false &&
    hasOpenDuelSlot &&
    selectedTemplate !== null &&
    selectedOpponent !== null &&
    !challengeMut.isPending;

  useEffect(() => {
    if (rating.data?.rating_visible === false && duelTab === 'rating') setDuelTab('game');
  }, [duelTab, rating.data?.rating_visible]);

  const renderDuelCards = (items: AmateurDuelMatch[]) =>
    items.map((match) => {
      const canCancelInvite =
        match.status === 'invited' &&
        match.source === 'challenge' &&
        match.me.side === 'challenger';
      const canAnswerInvite = isDuelInviteForMe(match);
      return (
        <DuelListCard
          key={match.id}
          match={match}
          onOpen={() => onOpenMatch(match.id)}
          {...(canAnswerInvite
            ? {
                onAcceptInvite: () => guardMutation(() => acceptInviteMut.mutate(match.id)),
                onDeclineInvite: () => guardMutation(() => declineInviteMut.mutate(match.id)),
                inviteAnswerPending:
                  (acceptInviteMut.isPending && acceptInviteMut.variables === match.id) ||
                  (declineInviteMut.isPending && declineInviteMut.variables === match.id),
              }
            : {})}
          {...(canCancelInvite
            ? {
                onCancelInvite: () => guardMutation(() => cancelChallengeMut.mutate(match.id)),
                cancelInvitePending:
                  cancelChallengeMut.isPending && cancelChallengeMut.variables === match.id,
              }
            : {})}
        />
      );
    });

  return (
    <ModeShell
      title="Дуэли"
      onBack={onBack}
      variant="section-hub"
      className={
        duelTab === 'locker'
          ? `mode-shell--locker ${lockerRoomBackgroundClass(profileQuery.data?.competitionLevel)}`
          : ''
      }
    >
      <SegmentedTabs
        ariaLabel="Разделы дуэлей"
        activeTab={duelTab}
        items={[
          { id: 'game', label: 'Игра' },
          { id: 'locker', label: 'Раздевалка' },
          ...(rating.data?.rating_visible === false ? [] : [{ id: 'rating', label: 'Рейтинг' }]),
          { id: 'history', label: 'История' },
        ]}
        onChange={(id) => setDuelTab(id as AmateurDuelTab)}
      />

      {duelTab === 'game' && (
        <div className="duel-game-layout">
          {duelBlocked && duelLock && (
            <p role="status" className="modal-copy">
              {ordinaryDuelLockCopy(duelLock)}
            </p>
          )}
          <section className="duel-section" aria-label="Текущие дуэли">
            <div className="section-label duel-section-title">
              Текущие дуэли ({openDuelSlotsUsed}/{openDuelSlotsLimit})
            </div>
            {currentMatches.length === 0 ? (
              <div role="status" className="duel-empty-current">
                Активных матчей пока нет
              </div>
            ) : (
              renderDuelCards(currentMatches)
            )}
          </section>
          {incomingInvites.length > 0 && (
            <section className="duel-section" aria-label="Входящие приглашения">
              <div className="section-label duel-section-title">Входящие приглашения</div>
              {renderDuelCards(incomingInvites)}
            </section>
          )}
          {outgoingInvites.length > 0 && (
            <section className="duel-section" aria-label="Отправленные вызовы">
              <div className="section-label duel-section-title">Отправленные вызовы</div>
              {renderDuelCards(outgoingInvites)}
            </section>
          )}
          <DuelLimitsSection
            limits={matches.data?.duel_limits}
            loading={matches.isPending}
            onReset={() => {
              void matches.refetch();
            }}
          />
          <div className="duel-section">
            <div className="section-label duel-section-title">Новая дуэль</div>
            <section className="duel-creation-card" aria-label="Новая дуэль">
              <SegmentedTabs
                ariaLabel="Сценарий новой дуэли"
                activeTab={duelCreationMode}
                items={[
                  { id: 'matchmaking', label: 'Найти' },
                  { id: 'challenge', label: 'Вызвать' },
                ]}
                onChange={(id) => {
                  const nextMode = id as 'matchmaking' | 'challenge';
                  challengeAutoSelectPending.current = nextMode === 'challenge';
                  if (nextMode === 'challenge' && templates.isSuccess && matches.isSuccess) {
                    challengeAutoSelectPending.current = false;
                    if (!selectedChallengeTemplateAvailable && firstAvailableChallengeTemplate) {
                      setSelectedTemplateId(firstAvailableChallengeTemplate.id);
                    }
                  }
                  setDuelCreationMode(nextMode);
                }}
              />
              {duelCreationMode === 'matchmaking' ? (
                <>
                  <DuelKindPreferencePicker
                    selected={eligibleMatchmakingKinds}
                    marathonWindows={marathonWindows}
                    {...(formatLocks === undefined ? {} : { locks: formatLocks })}
                    {...(formatLimits === undefined ? {} : { limits: formatLimits })}
                    onChange={(kinds, windows) => {
                      setMatchmakingKinds(kinds);
                      setMarathonWindows(windows);
                    }}
                    onLimitUnavailable={(kind) => {
                      setFormatLimitToast(
                        `Месячный лимит формата «${duelKindText(kind)}» исчерпан.`,
                      );
                    }}
                    onInfo={() => setMatchmakingRulesOpen(true)}
                  />
                  <button
                    type="button"
                    className="btn btn--cta"
                    disabled={!canStartMatchmaking}
                    onClick={() => {
                      guardMutation(() => {
                        setMatchmakingNow(Date.now());
                        matchmakingMut.mutate(eligibleMatchmakingKinds);
                      });
                    }}
                  >
                    {matchmakingMut.isPending
                      ? 'Запускаем поиск...'
                      : isMatchmakingActive
                        ? 'Поиск запущен'
                        : isMatchmakingExpired
                          ? 'Искать снова'
                          : 'Начать поиск'}
                  </button>
                  {!duelBlocked && matchmakingFormatLock && (
                    <p role="status" className="modal-copy">
                      Некоторые форматы недоступны. {ordinaryDuelLockCopy(matchmakingFormatLock)}
                    </p>
                  )}
                  {matchmakingMut.error && (
                    <p role="alert" className="modal-copy">
                      {duelAdmissionErrorCopy(matchmakingMut.error)}
                    </p>
                  )}
                  {matchmakingTicket && (
                    <div
                      className="glass"
                      style={{
                        borderRadius: 18,
                        padding: 12,
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) auto',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: 'var(--ink)', fontSize: 15, fontWeight: 900 }}>
                          {isMatchmakingExpired
                            ? 'Соперник не найден'
                            : `Ищем соперника... ${formatMs(matchmakingRemaining)}`}
                        </div>
                        <div style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 700 }}>
                          {isMatchmakingExpired
                            ? 'Можно запустить поиск ещё раз.'
                            : 'Подберём игрока с пересекающимися форматами. Поиск длится 2 минуты.'}
                        </div>
                      </div>
                      {isMatchmakingActive && (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          disabled={leaveMatchmakingMut.isPending}
                          onClick={() => {
                            guardMutation(() => leaveMatchmakingMut.mutate());
                          }}
                          style={{ minHeight: 38, padding: '0 14px', fontSize: 12 }}
                        >
                          {leaveMatchmakingMut.isPending ? 'Отмена...' : 'Отменить'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {!duelBlocked && challengeLock?.blocked && (
                    <p role="status" className="modal-copy duel-format-warning">
                      {ordinaryDuelLockCopy(challengeLock)}
                    </p>
                  )}
                  {(selectedSelfLimit?.available === false ||
                    selectedOpponentLimit?.available === false) && (
                    <p role="status" className="modal-copy duel-format-warning">
                      {selectedSelfLimit?.available === false ? 'У вас' : 'У соперника'} исчерпан
                      лимит дуэлей для выбранного формата.
                    </p>
                  )}
                  {templateItems.length > 0 && selectedTemplate ? (
                    <>
                      <GlassSelect
                        ariaLabel="Шаблон дуэли"
                        buttonClassName="duel-template-select"
                        value={selectedTemplate.duel_kind === 'marathon' ? `${selectedTemplate.id}:${challengeWindow}` : selectedTemplate.id}
                        options={duelTemplateChoices(templateItems).map(({ template, value, marathonWindow }) => {
                          const unavailable =
                            formatLimits?.[template.duel_kind]?.available === false ||
                            selectedOpponent?.format_limits?.[template.duel_kind]?.available ===
                              false;
                          return {
                            value,
                            label: unavailable
                              ? `Лимит: ${duelTemplateOptionLabel(template, marathonWindow)}`
                              : duelTemplateOptionLabel(template, marathonWindow),
                            disabled: unavailable,
                          };
                        })}
                        onChange={(value) => {
                          const choice = duelTemplateChoices(templateItems).find((item) => item.value === value);
                          if (!choice) return;
                          challengeAutoSelectPending.current = false;
                          setSelectedTemplateId(choice.template.id);
                          if (choice.marathonWindow !== undefined) setChallengeWindow(choice.marathonWindow);
                        }}
                      />
                    </>
                  ) : (
                    <div style={{ color: 'var(--muted)', fontSize: 14 }}>Нет активных шаблонов</div>
                  )}
                  <div className="section-label duel-form-section-title">
                    <span>Быстрый выбор</span>
                    <button
                      type="button"
                      className="section-info-btn duel-form-section-info-btn"
                      onClick={() => setQuickPickInfoOpen(true)}
                      aria-label="Что такое быстрый выбор"
                    >
                      <Info size={12} color="var(--muted)" />
                    </button>
                  </div>
                  <div className="glass duel-quick-pick" style={{ borderRadius: 18, padding: 12 }}>
                    <div
                      aria-label="Быстрый выбор соперника"
                      className="no-scrollbar"
                      style={{
                        display: 'flex',
                        gap: 10,
                        overflowX: 'auto',
                        paddingTop: 2,
                        paddingBottom: 2,
                      }}
                    >
                      {suggestedOpponentOptions.length > 0 ? (
                        suggestedOpponentOptions.map((opponent) => {
                          const active = selectedOpponent?.userId === opponent.userId;
                          return (
                            <button
                              key={opponent.userId}
                              type="button"
                              className={`duel-quick-pick__opponent${
                                active ? ' duel-quick-pick__opponent--active' : ''
                              }`}
                              aria-label={`Выбрать соперника ${opponent.displayName}`}
                              onClick={() => {
                                setSelectedOpponent(opponent);
                                setOpponentQuery('');
                              }}
                              style={{
                                width: 58,
                                flex: '0 0 auto',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 10,
                                fontWeight: 900,
                                lineHeight: 1.05,
                                background: 'transparent',
                                border: 'none',
                                padding: 0,
                                textAlign: 'center',
                              }}
                            >
                              <span style={{ position: 'relative', display: 'inline-flex' }}>
                                <UserAvatar
                                  avatarUrl={opponent.avatarUrl}
                                  name={opponent.displayName}
                                  size={44}
                                  fontSize={16}
                                  style={{
                                    boxShadow: active
                                      ? '0 0 0 3px #f59e0b, 0 10px 18px rgba(15, 23, 42, 0.18)'
                                      : '0 8px 16px rgba(15, 23, 42, 0.12)',
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  style={{
                                    position: 'absolute',
                                    right: 1,
                                    bottom: 1,
                                    width: 11,
                                    height: 11,
                                    borderRadius: 999,
                                    background: isOpponentOnlineNow(opponent.lastSeenAt)
                                      ? '#22c55e'
                                      : '#94a3b8',
                                    border: '2px solid rgba(226, 240, 252, 0.98)',
                                  }}
                                />
                              </span>
                              <span
                                className="duel-quick-pick__name"
                                style={{
                                  width: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {opponent.displayName}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <div
                          className="duel-quick-pick__empty"
                          style={{ fontSize: 13, fontWeight: 700 }}
                        >
                          Игроков пока не видно. Можно найти по имени.
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="section-label duel-form-section-title">
                    <span>Поиск</span>
                    <button
                      type="button"
                      className="section-info-btn duel-form-section-info-btn"
                      onClick={() => setOpponentSearchInfoOpen(true)}
                      aria-label="Как работает поиск соперника"
                    >
                      <Info size={12} color="var(--muted)" />
                    </button>
                  </div>
                  <div className="glass-dock-field duel-opponent-search" style={{ minHeight: 48 }}>
                    <Search className="duel-opponent-search__icon" size={14} aria-hidden />
                    <input
                      className="duel-opponent-search__input"
                      aria-label="Поиск соперника"
                      disabled={duelBlocked}
                      value={opponentQuery}
                      onChange={(event) => {
                        setOpponentQuery(event.target.value);
                        setSelectedOpponent(null);
                      }}
                      placeholder="Имя или фамилия"
                      type="search"
                      style={{
                        flex: 1,
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        fontSize: 14,
                        fontWeight: 800,
                        fontFamily: 'inherit',
                      }}
                    />
                  </div>
                  {selectedOpponent && (
                    <div
                      className="glass"
                      style={{
                        borderRadius: 16,
                        padding: '10px 12px',
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) 34px',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="section-label" style={{ margin: 0, padding: 0 }}>
                          Соперник
                        </div>
                        <div
                          style={{
                            color: 'var(--ink)',
                            fontSize: 16,
                            fontWeight: 900,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <DuelProfileLink id={selectedOpponent.userId} name={selectedOpponent.displayName} avatar={selectedOpponent.avatarUrl} />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Убрать соперника"
                        title="Убрать соперника"
                        onClick={() => setSelectedOpponent(null)}
                      >
                        <X size={15} />
                      </button>
                      <InviteComparison key={selectedOpponent.userId} opponentId={selectedOpponent.userId} />
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {opponentOptions.slice(0, 4).map((opponent) => (
                      <button
                        key={opponent.userId}
                        type="button"
                        onClick={() => {
                          setSelectedOpponent(opponent);
                          setOpponentQuery('');
                        }}
                        className="glass"
                        style={{
                          minHeight: 58,
                          borderRadius: 20,
                          padding: '8px 12px',
                          display: 'grid',
                          gridTemplateColumns: '42px minmax(0, 1fr)',
                          alignItems: 'center',
                          gap: 12,
                          textAlign: 'left',
                          border:
                            selectedOpponent?.userId === opponent.userId
                              ? '2px solid #f59e0b'
                              : '1px solid rgba(255,255,255,0.8)',
                        }}
                      >
                        <span style={{ position: 'relative', display: 'inline-flex' }}>
                          <UserAvatar
                            avatarUrl={opponent.avatarUrl}
                            name={opponent.displayName}
                            size={42}
                            fontSize={15}
                          />
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              right: 0,
                              bottom: 0,
                              width: 11,
                              height: 11,
                              borderRadius: 999,
                              background: isOpponentOnlineNow(opponent.lastSeenAt)
                                ? '#22c55e'
                                : '#94a3b8',
                              border: '2px solid rgba(226, 240, 252, 0.98)',
                            }}
                          />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span
                            style={{
                              display: 'block',
                              color: 'var(--ink)',
                              fontSize: 16,
                              fontWeight: 900,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {opponent.displayName}
                          </span>
                          <span
                            style={{
                              display: 'block',
                              color: 'var(--muted)',
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            {isOpponentOnlineNow(opponent.lastSeenAt)
                              ? 'сейчас в игре'
                              : isOpponentRecentlySeen(opponent.lastSeenAt)
                                ? 'недавно был'
                                : 'доступен для вызова'}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn--cta duel-challenge-submit"
                    disabled={!canChallenge}
                    onClick={() => {
                      if (!selectedTemplate || !selectedOpponent) return;
                      guardMutation(() => {
                        challengeMut.mutate({
                          template_id: selectedTemplate.id,
                          opponent_user_id: selectedOpponent.userId,
                          ...(selectedTemplate.duel_kind === 'marathon'
                            ? { marathon_window_ms: challengeWindow }
                            : {}),
                        });
                      });
                    }}
                  >
                    {challengeMut.isPending
                      ? 'Отправляем...'
                      : selectedOpponent
                        ? 'Вызвать игрока'
                        : 'Выберите соперника'}
                  </button>
                  {challengeMut.error && (
                    <div style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 700 }}>
                      {duelAdmissionErrorCopy(challengeMut.error)}
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      )}

      {duelTab === 'locker' && (
        <DuelLockerTab
          onInfo={() => setLockerInfoOpen(true)}
          onOpenInventory={() => navigate('/inventory')}
        />
      )}

      {duelTab === 'rating' && (
        <AmateurDuelRatingTab
          currentUserId={currentUserId}
          initialSeasonKey={currentSeasonKey}
          onOpenProfile={setRatingProfile}
        />
      )}

      {duelTab === 'history' && (
        <AmateurDuelHistoryTab
          initialMonthKey={currentSeasonKey}
          onOpenMatch={setHistoryResultMatchId}
          onCloseMatch={closeHistoryResult}
          expandedMatchId={historyResultMatchId}
          expandedContent={
            historyResultMatchId ? (
              historyResultDetails.data?.match ? (
                <section
                  className="duel-inline-result"
                  aria-label={`Подробности дуэли с ${historyResultDetails.data.match.opponent.display_name || 'соперником'}`}
                >
                  <DuelResultCard
                    match={historyResultDetails.data.match}
                    isLoadingDetails={historyResultDetails.isFetching && !historyResultDetails.data}
                    compact
                  />
                </section>
              ) : (
                <div className="duel-inline-result__status" role="status">
                  {historyResultDetails.isError ? (
                    <>
                      <span>Не удалось загрузить подробности дуэли.</span>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => void historyResultDetails.refetch()}
                      >
                        Повторить
                      </button>
                    </>
                  ) : (
                    'Загружаем подробности дуэли…'
                  )}
                </div>
              )
            ) : null
          }
        />
      )}
      {matchmakingRulesOpen && (
        <ModeInfoModal title="Правила поиска" onClose={() => setMatchmakingRulesOpen(false)}>
          <MatchmakingRulesContent />
        </ModeInfoModal>
      )}
      {quickPickInfoOpen && (
        <ModeInfoModal
          title="Быстрый выбор"
          text="Здесь показаны последние активные игроки любительской лиги. Нажмите на аватар, чтобы выбрать соперника для прямого вызова."
          onClose={() => setQuickPickInfoOpen(false)}
        />
      )}
      {opponentSearchInfoOpen && (
        <ModeInfoModal
          title="Поиск соперника"
          text="Введите имя или фамилию игрока. Вызвать можно только любителя или профессионала; новичков в дуэли вызвать нельзя."
          onClose={() => setOpponentSearchInfoOpen(false)}
        />
      )}
      {lockerInfoOpen && (
        <ModeInfoModal
          title="Раздевалка"
          text="Здесь выбирается купленный инвентарь для дуэлей: одна клюшка, одна пара коньков и одно питание. Если предметов нет, их можно купить в магазине."
          onClose={() => setLockerInfoOpen(false)}
        />
      )}
      <UserProfileSheet sender={ratingProfile} onClose={() => setRatingProfile(null)} />
      {formatLimitToast !== null && (
        <AppToast message={formatLimitToast} onDismiss={() => setFormatLimitToast(null)} />
      )}
    </ModeShell>
  );
}

export function DuelListCard({
  match,
  onOpen,
  onAcceptInvite,
  onDeclineInvite,
  inviteAnswerPending = false,
  onCancelInvite,
  cancelInvitePending = false,
}: {
  match: AmateurDuelMatch;
  onOpen: () => void;
  onAcceptInvite?: () => void;
  onDeclineInvite?: () => void;
  inviteAnswerPending?: boolean;
  onCancelInvite?: () => void;
  cancelInvitePending?: boolean;
}): JSX.Element {
  const opensOnCardClick =
    match.status === 'settled' || match.status === 'expired' || match.status === 'cancelled';
  const historyDate = match.starts_at;
  const actions = onAcceptInvite && onDeclineInvite && (
    <div
      onClick={(event) => event.stopPropagation()}
      style={{
        gridColumn: '1 / -1',
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 8,
        marginTop: 2,
      }}
    >
      <button
        type="button"
        className="btn duel-invite-action duel-invite-action--decline"
        disabled={inviteAnswerPending}
        onClick={onDeclineInvite}
        style={{ minHeight: 36, fontSize: 12 }}
      >
        Отклонить
      </button>
      <button
        type="button"
        className="btn duel-invite-action duel-invite-action--accept"
        disabled={
          inviteAnswerPending ||
          (match.source !== 'tournament' && match.duel_lock?.blocked === true)
        }
        onClick={onAcceptInvite}
        style={{ minHeight: 36, fontSize: 12 }}
      >
        Принять
      </button>
    </div>
  );
  return (
    <div
      role="button"
      tabIndex={0}
      className="glass"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onOpen();
      }}
      style={{
        position: 'relative',
        borderRadius: 18,
        padding: '10px 12px',
        minHeight: 68,
        width: '100%',
        border: '1px solid rgba(255,255,255,0.8)',
        textAlign: 'left',
        cursor: 'pointer',
        color: 'inherit',
        background: undefined,
        fontFamily: 'inherit',
        boxShadow: opensOnCardClick ? '0 10px 22px rgba(42, 91, 132, 0.12)' : undefined,
        outline: 'none',
        display: 'grid',
        gridTemplateColumns: onCancelInvite ? '42px minmax(0, 1fr) 34px' : '42px minmax(0, 1fr)',
        gridTemplateRows: 'auto auto',
        alignItems: 'center',
        columnGap: 10,
        rowGap: 6,
      }}
    >
      <span
        style={{
          position: 'relative',
          display: 'inline-flex',
          gridColumn: '1 / 2',
          gridRow: '1 / span 2',
        }}
      >
        <DuelProfileLink id={match.status === 'invited' ? match.opponent.user_id : undefined} name={match.opponent.display_name} avatar={match.opponent.avatar_url}>
        <UserAvatar
          avatarUrl={match.opponent.avatar_url}
          name={match.opponent.display_name}
          size={42}
          fontSize={16}
          style={{
            border: '1px solid rgba(255,255,255,0.78)',
            boxShadow: '0 10px 18px rgba(15,23,42,0.16)',
          }}
        />
        </DuelProfileLink>
        {isLastSeenOnline(match.opponent.last_seen_at) && (
          <span
            aria-label={`${match.opponent.display_name} в сети`}
            className="presence-dot"
            style={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              width: 11,
              height: 11,
              borderRadius: 999,
              background: '#22c55e',
              border: '2px solid rgba(226, 240, 252, 0.98)',
            }}
          />
        )}
      </span>
      <div className="duel-card-heading" style={{ gridColumn: '2 / 3', gridRow: '1', minWidth: 0 }}>
        {match.status === 'invited' ? (
          <InviteComparison key={match.id} opponentId={match.opponent.user_id} match={match}
            name={match.opponent.display_name} actions={actions} />
        ) : (
          <div
            className="duel-card-opponent-name"
            style={{
              fontWeight: 900,
              color: 'var(--ink)',
              fontSize: 15,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {match.opponent.display_name}
          </div>
        )}
        {!isDuelInviteForMe(match) && <DuelStatusBadge match={match} />}
      </div>
      <div className="duel-card-details" style={{ gridColumn: '2 / 3', gridRow: '2' }}>
        <div className="duel-card-meta">
          <span>
            {duelFormatLabel(match.rules)}
            {opensOnCardClick
              ? ` · ${formatShortDateTime(historyDate)}`
              : ` · ${duelScorePairText(match.rules.duelKind, match.me, match.opponent)}`}
          </span>
          <span
            className="duel-card-venue"
            aria-label={`Площадка: ${venueRoleLabel(match.venue_role)}`}
          >
            {venueRoleLabel(match.venue_role)}
          </span>
        </div>
      </div>
      {actions}
      {match.source !== 'tournament' && match.duel_lock?.blocked && (
        <p className="modal-copy" style={{ gridColumn: '1 / -1', margin: 0 }}>
          {ordinaryDuelLockCopy(match.duel_lock)}
        </p>
      )}
      {onCancelInvite && (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Отменить вызов ${match.opponent.display_name}`}
          title="Отменить вызов"
          disabled={cancelInvitePending}
          onClick={(event) => {
            event.stopPropagation();
            onCancelInvite();
          }}
          style={{
            gridColumn: '3 / 4',
            gridRow: '1 / span 2',
            justifySelf: 'end',
            width: 34,
            height: 34,
            minWidth: 34,
            minHeight: 34,
            alignSelf: 'center',
            opacity: cancelInvitePending ? 0.62 : 1,
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function tournamentAttemptRefetchInterval(
  participantState: AmateurDuelMatchState['me']['state'] | undefined,
): 1000 | false {
  return participantState === 'period_active' ? false : 1_000;
}

export function AmateurDuelPlayView({
  matchId,
  tournamentId,
  tournamentFixtureId,
  onBack,
  directPlayOnly = false,
  playEntranceOnMount = false,
  onEntranceConsumed,
  playRouteTransitionOnMount = false,
  onRouteTransitionConsumed,
  onOpenTournamentMatch,
}: {
  matchId: string;
  tournamentId: string | null;
  tournamentFixtureId: string | null;
  onBack: () => void;
  directPlayOnly?: boolean;
  playEntranceOnMount?: boolean;
  onEntranceConsumed?: () => void;
  playRouteTransitionOnMount?: boolean;
  onRouteTransitionConsumed?: (() => void) | undefined;
  onOpenTournamentMatch?: (fixtureId: string, matchId: string) => void;
}): JSX.Element {
  const amateurAccess = useAmateurAccess();
  const showAmateurRestriction = (): void => {
    guardAmateurMutation(amateurAccess, () => undefined);
  };
  const [comparisonId, setComparisonId] = useState<string | null>(null);
  const liveMatch = useAmateurDuelStore((s) => s.match);
  const [shotAnimationActive, setShotAnimationActive] = useState(false);
  const lastActiveMatchRef = useRef<AmateurDuelMatchState | null>(null);
  // Polling can confirm quota/timeout before the local puck reaches the goal.
  // Hold only this rink's presentation; the store keeps the authoritative state.
  const previousActive = lastActiveMatchRef.current;
  const holdFinalShot = shotAnimationActive && previousActive?.id === matchId &&
    liveMatch?.id === matchId && (liveMatch.me.state !== 'period_active' ||
      liveMatch.me.current_period !== previousActive.me.current_period || liveMatch.status !== 'active');
  const match = holdFinalShot ? previousActive : liveMatch;
  const updateGear = useAmateurDuelStore(s => s.updateLoadout);
  const gearNotice = useDuelGearNotice(matchId, match?.id === matchId ? match : null);
  if (liveMatch?.id === matchId && liveMatch.status === 'active' && liveMatch.me.state === 'period_active')
    lastActiveMatchRef.current = liveMatch;
  const loading = useAmateurDuelStore((s) => s.loading);
  const error = useAmateurDuelStore((s) => s.error);
  const inFlight = useAmateurDuelStore((s) => s.inFlight);
  const load = useAmateurDuelStore((s) => s.load);
  const refresh = useAmateurDuelStore((s) => s.refresh);
  const ready = useAmateurDuelStore((s) => s.ready);
  const confirmTournamentLoadout = useAmateurDuelStore((s) => s.confirmTournamentLoadout);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (match?.id !== matchId || match?.me.state === 'period_active') setComparisonId(null);
    if (match?.status === 'settled' && match.source !== 'tournament') {
      for (const id of [match.me.user_id, match.opponent.user_id]) {
        void queryClient.invalidateQueries({queryKey: userKeys.profile(id)});
        void queryClient.invalidateQueries({queryKey: userKeys.summary(match.me.user_id, id)});
      }
    }
  }, [matchId, match?.id, match?.status, match?.me.state, match?.source, match?.me.user_id, match?.opponent.user_id, queryClient]);
  useEffect(() => {
    if (match?.source !== 'tournament' || match.status !== 'settled') return;
    void queryClient.invalidateQueries({ queryKey: ['tournaments'] });
    void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    void queryClient.invalidateQueries({ queryKey: ['daily'] });
    void queryClient.invalidateQueries({ queryKey: ['training'] });
    void useDailyStore.getState().refresh();
    void useTrainingSessionStore.getState().refresh();
  }, [match?.source, match?.status, queryClient]);
  const startPeriod = useAmateurDuelStore((s) => s.startPeriod);

  const optimisticAddShot = useAmateurDuelStore((s) => s.optimisticAddShot);
  const submitShot = useAmateurDuelStore((s) => s.submitShot);
  const [shotRequestActive, setShotRequestActive] = useState(false);
  // Sample the rink clock on existing HUD renders without rendering per frame.

  const rhythmPendingShotRef=useRef<{index:number;travel:number;boardContacts?:number;goal:boolean}|null>(null);
  const rhythmLocalShotsRef = useRef<Array<NonNullable<AmateurDuelMatchState['me']['rhythm_shots']>[number] & {index:number}>>([]);
  const [rhythmNoticeExpiry,setRhythmNoticeExpiry]=useState<{matchId:string;index:number;goalTravel:number;travel:number;boardContacts?:number}|null>(null);
  const [rhythmVisibleShot,setRhythmVisibleShot]=useState<{index:number;travel:number;boardContacts?:number;goal:boolean}|null>(null);
  const marathonFrozenMsRef = useRef<number | null>(null);
  const [marathonFrozenMs, setMarathonFrozenMs] = useState<number | null>(null);
  const [localShotClock, setLocalShotClock] = useState<{
    startsAt: string; endsAt: string; previousEndsAt: string | null; goalAtMs: number; goal: boolean; frozenWindowMs: number; previousWindowEndsAt: number; sceneTapTime: number; flightMs: number; shotIndex:number;
  } | null>(null);
  const [sniperScoreParts, setSniperScoreParts] = useState<readonly { points: number; label: string }[] | null>(null);
  const sniperPendingPartsRef = useRef<readonly { points: number; label: string }[] | null>(null);
  const sniperResultVisibleRef = useRef(false);
  const sniperNoticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSniperScore = useCallback((parts: readonly { points: number; label: string }[] | null) => {
    if (sniperNoticeTimeoutRef.current !== null) clearTimeout(sniperNoticeTimeoutRef.current);
    setSniperScoreParts(parts);
    sniperNoticeTimeoutRef.current = parts ? setTimeout(() => setSniperScoreParts(null), 2000) : null;
  }, []);
  useEffect(() => {
    setLocalShotClock(null);
    rhythmPendingShotRef.current=null;
    rhythmLocalShotsRef.current=[];
    setRhythmVisibleShot(null);
    setSniperScoreParts(null);
    sniperPendingPartsRef.current = null;
    sniperResultVisibleRef.current = false;
    return () => { if (sniperNoticeTimeoutRef.current !== null) clearTimeout(sniperNoticeTimeoutRef.current); };
  }, [matchId]);
  const applyState = useAmateurDuelStore((s) => s.applyState);
  const [now, setNow] = useState(Date.now());
  const [dismissedResultMatchId, setDismissedResultMatchId] = useState<string | null>(null);
  const [selectedLoadout, setSelectedLoadout] = useState<AmateurDuelLoadoutSelection>({});
  const [matchGear, setMatchGear] = useState<CareerPatch>({});
  const pendingLoadoutChangesRef = useRef<AmateurDuelLoadoutSelection>({});
  const [selectedLoadoutKind, setSelectedLoadoutKind] = useState<InventoryEquipmentKind | null>(
    null,
  );
  const [playerReadyEntranceKey, setPlayerReadyEntranceKey] = useState<string | null>(null);
  const [goalieReadyEntranceKey, setGoalieReadyEntranceKey] = useState<string | null>(null);
  const [showTournamentReadinessExplanation, setShowTournamentReadinessExplanation] =
    useState(true);
  const [disableTournamentReadinessExplanation, setDisableTournamentReadinessExplanation] =
    useState(false);
  const previousReadyStateRef = useRef<{ me: boolean; opponent: boolean } | null>(null);
  const appliedTournamentLoadoutVersionRef = useRef<string | null>(null);
  const preserveSelectedLoadoutAfterReadyRef = useRef(false);
  const inventoryQuery = useQuery<InventoryState>({
    queryKey: ['inventory', 'me'],
    queryFn: fetchMyInventory,
    enabled: Boolean(matchId),
  });
  const gearPeriod = match?.me.break_gear ? match.me.current_period : null;
  useEffect(() => {
    if (gearPeriod !== null) void queryClient.invalidateQueries({queryKey:['inventory','me']});
  }, [gearPeriod, matchId, queryClient]);
  const tournamentAttempt = useQuery({
    queryKey: ['tournaments', tournamentId, 'fixtures', tournamentFixtureId, 'attempt'],
    queryFn: () => fetchTournamentFixtureAttempt(tournamentId!, tournamentFixtureId!),
    enabled:
      match?.source === 'tournament' && tournamentId !== null && tournamentFixtureId !== null,
    refetchInterval: tournamentAttemptRefetchInterval(match?.me?.state),
  });
  const tournamentReadinessHint = useQuery({
    queryKey: ['tournaments', tournamentId, 'readiness-hint'],
    queryFn: () => fetchTournamentReadinessHint(tournamentId!),
    enabled: match?.source === 'tournament' && tournamentId !== null,
  });
  const dismissReadinessHint = useMutation({
    mutationFn: () => dismissTournamentReadinessHint(tournamentId!),
  });
  const openNextTournamentGame = useMutation({
    mutationFn: (fixtureId: string) => openTournamentFixtureSegment(tournamentId!, fixtureId),
    onSuccess: (segment, fixtureId) => {
      onOpenTournamentMatch?.(fixtureId, segment.duelMatchId);
    },
  });

  useEffect(() => {
    void load(matchId);
  }, [load, matchId]);

  useEffect(() => {
    setDismissedResultMatchId(null);
    setSelectedLoadout({});
    setMatchGear({});
    pendingLoadoutChangesRef.current = {};
    setShowTournamentReadinessExplanation(true);
    setDisableTournamentReadinessExplanation(false);
    previousReadyStateRef.current = null;
    appliedTournamentLoadoutVersionRef.current = null;
    preserveSelectedLoadoutAfterReadyRef.current = false;
    setPlayerReadyEntranceKey(null);
    setGoalieReadyEntranceKey(null);
  }, [matchId]);

  useEffect(() => {
    // Sample intermissions between polling responses too, so a response does not
    // become an extra, irregular second tick on the scoreboard.
    const id = window.setInterval(() => setNow(Date.now()), match?.fight?.status === 'offered' || match?.fight_paused_at || match?.me.fight_aid_until || match?.me.recovery_until ? 50 : match?.rules.duelKind === 'marathon' && match?.me.state === 'period_active' ? 100 : match?.me.state === 'break_active' ? 250 : 1000);
    return () => window.clearInterval(id);
  }, [match?.fight?.status, match?.fight_paused_at, match?.me.fight_aid_until, match?.me.recovery_until, match?.rules.duelKind, match?.me.state]);

  useEffect(() => {
    const inventory = inventoryQuery.data;
    if (!inventory) return;
    if (match?.source === 'tournament' && match.me.state === 'accepted') {
      return;
    }
    setSelectedLoadout((current) => ({
      stick: current.stick === undefined ? duelEquipmentIdFor(inventory, 'stick') : current.stick,
      skates:
        current.skates === undefined ? duelEquipmentIdFor(inventory, 'skates') : current.skates,
      nutrition:
        current.nutrition === undefined
          ? duelEquipmentIdFor(inventory, 'nutrition')
          : current.nutrition,
    }));
  }, [inventoryQuery.data, match, matchId]);

  useEffect(() => {
    if (!match || match.source !== 'tournament' || match.me.state !== 'accepted') {
      return;
    }
    const selectionKey = match.me.loadout.items
      .map((item) => `${item.kind}:${item.id}`)
      .sort()
      .join('|');
    const versionKey = `${match.id}:${match.me.current_period + 1}:${match.me.tournament_loadout_period ?? 'preview'}:${match.me.tournament_loadout_version ?? 0}:${selectionKey}`;
    if (appliedTournamentLoadoutVersionRef.current === versionKey) return;
    appliedTournamentLoadoutVersionRef.current = versionKey;
    if (preserveSelectedLoadoutAfterReadyRef.current) {
      preserveSelectedLoadoutAfterReadyRef.current = false;
      return;
    }
    setSelectedLoadout({
      ...duelLoadoutSelectionFromMatch(match),
      ...pendingLoadoutChangesRef.current,
    });
  }, [match]);

  useEffect(() => {
    if (!match || match.source === 'tournament' || match.me.state !== 'accepted') return;
    setSelectedLoadout({
      ...duelLoadoutSelectionFromMatch(match),
      ...pendingLoadoutChangesRef.current,
    });
  }, [match]);

  useEffect(() => {
    if (!match || match.id !== matchId || !amateurAccess.hasFullAccess) return;
    const { playerReady: meReady, goalieReady: opponentReady } =
      duelRinkReadyPresenceForMatch(match);
    const previous = previousReadyStateRef.current;
    if (previous && !previous.me && meReady) {
      setPlayerReadyEntranceKey(match.me.ready_at ?? match.me.period_started_at ?? match.id);
    }
    if (previous && !previous.opponent && opponentReady) {
      setGoalieReadyEntranceKey(
        match.opponent.ready_at ?? match.opponent.period_started_at ?? match.id,
      );
    }
    previousReadyStateRef.current = { me: meReady, opponent: opponentReady };
  }, [match, matchId]);

  const marathonDeadline =
    match?.rules.duelKind === 'marathon' ? match.me.marathon_window_ends_at : null;
  useEffect(() => {
    if (!marathonDeadline || !match || match.me.state !== 'period_active') return;
    const serverTime =
      Date.parse(match.server_now) +
      Math.max(0, performance.now() - (match.received_at_performance_ms ?? performance.now()));
    const timer = window.setTimeout(
      () => void refresh(),
      Math.max(50, Date.parse(marathonDeadline) - serverTime + 50),
    );
    return () => window.clearTimeout(timer);
  }, [marathonDeadline, match?.id, match?.me.state, refresh]);

  const finishingExpiredPeriodRef = useRef<string | null>(null);
  useEffect(() => {
    if (!match || match.rules.scoredClockVersion !== 2 || match.me.state !== 'period_active' ||
        shotAnimationActive || shotRequestActive || !match.period_ends_at) return;
    const serverNow = Date.parse(match.server_now) + Math.max(0, performance.now() - (match.received_at_performance_ms ?? performance.now()));
    if (serverNow < Date.parse(match.period_ends_at) || finishingExpiredPeriodRef.current === match.id + ":" + match.me.current_period) return;
    finishingExpiredPeriodRef.current = match.id + ":" + match.me.current_period;
    void finishAmateurDuelPeriod(match.id).then(({match: next}) => applyState(next))
      .catch(() => { finishingExpiredPeriodRef.current = null; void refresh(); });
  }, [match, now, shotAnimationActive, shotRequestActive, applyState, refresh]);

  const participantState = match?.me?.state;
  useEffect(() => {
    if (participantState === 'period_active') setSelectedLoadoutKind(null);
  }, [participantState]);

  useEffect(() => {
    if (!match || match.id !== matchId || !amateurAccess.hasFullAccess) return;
    const matchNow = duelMatchNowMs(match, now);
    const endsAtMs = new Date(match.ends_at).getTime();
    const breakEndsAtMs = match.break_ends_at ? new Date(match.break_ends_at).getTime() : 0;
    if (match.me.state === 'break_active' && breakEndsAtMs > 0 && matchNow >= breakEndsAtMs) {
      void refresh();
    }
    if (
      match.status !== 'settled' &&
      match.status !== 'cancelled' &&
      match.status !== 'expired' &&
      matchNow >= endsAtMs
    ) {
      void settleAmateurDuel(match.id)
        .then(({ match: next }) => applyState(next))
        .catch(() => undefined);
    }
  }, [amateurAccess.hasFullAccess, applyState, match, matchId, now, refresh]);

  useEffect(() => {
    if (!match || match.id !== matchId) return undefined;
    if (match.status === 'settled' || match.status === 'cancelled' || match.status === 'expired') {
      return undefined;
    }
    const id = window.setInterval(() => {
      void refresh();
    }, 2000);
    return () => window.clearInterval(id);
  }, [match?.id, match?.status, matchId, refresh]);

  useEffect(() => {
    if (!match || match.id !== matchId) return undefined;
    if (match.status === 'settled' || match.status === 'cancelled' || match.status === 'expired') {
      return undefined;
    }
    const refreshVisibleMatch = (): void => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const refreshOnlineMatch = (): void => {
      void refresh();
    };
    document.addEventListener('visibilitychange', refreshVisibleMatch);
    window.addEventListener('online', refreshOnlineMatch);
    return () => {
      document.removeEventListener('visibilitychange', refreshVisibleMatch);
      window.removeEventListener('online', refreshOnlineMatch);
    };
  }, [match?.id, match?.status, matchId, refresh]);

  const rhythmMovementKey = match?.rules.duelKind === 'rhythm' && !match.me.classic ? JSON.stringify(rhythmMovementInputForMatch(match)) : null;
  const rhythmSampler = useMemo(() => rhythmMovementKey ? createRhythmMovementSampler(JSON.parse(rhythmMovementKey)) : null, [rhythmMovementKey]);
  const duelCondition = useMemo(
    () => (match ? createDuelConditionForMatch(match) : () => null),
    [match],
  );
  const duelBlocked = match?.source !== 'tournament' && match?.duel_lock?.blocked === true;
  useGameplayLockRefresh(match?.duel_lock);

  if (!match || match.id !== matchId) {
    return (
      <ModeShell title="Дуэль" onBack={onBack}>
        <div style={{ color: error ? 'var(--red-deep)' : 'var(--muted)', fontSize: 14 }}>
          {error ?? (loading ? 'Загрузка...' : 'Открываем матч...')}
        </div>
      </ModeShell>
    );
  }

  if (
    duelBlocked &&
    match.duel_lock &&
    ['invited', 'ready_check', 'active'].includes(match.status)
  ) {
    return (
      <ModeShell title="Дуэль" onBack={onBack}>
        <p role="status" className="modal-copy">
          {ordinaryDuelLockCopy(match.duel_lock)}
        </p>
      </ModeShell>
    );
  }

  const matchNow = duelMatchNowMs(match, now);
  const startsAt = new Date(match.starts_at).getTime();
  const endsAt = new Date(match.ends_at).getTime();
  const breakEndsAt = match.break_ends_at ? new Date(match.break_ends_at).getTime() : 0;
  const periodEndsAt = match.period_ends_at ? new Date(match.period_ends_at).getTime() : undefined;
  const canStart =
    !duelBlocked &&
    match.status === 'active' &&
    match.me.state === 'accepted' &&
    matchNow >= startsAt &&
    matchNow < endsAt &&
    match.me.current_period < match.rules.totalPeriods;
  const usesTournamentPeriodLoadout =
    match.source === 'tournament' && match.rules.tournamentLoadoutLifecycleVersion === 1;
  // Tournament skaters can change equipment at each period boundary even with a personal keeper.
  const careerTeam = usesTournamentPeriodLoadout ? undefined : match.me.classic ?? match.me.team;

  const canCompare = careerTeam && (match.opponent.classic ?? match.opponent.team) && match.head_to_head &&
    (match.status === 'ready_check' || (match.status === 'active' && (match.me.state === 'accepted' || match.me.state === 'break_active')));
  const comparison = canCompare && comparisonId === match.id ?
    <CareerComparison match={match} onClose={() => setComparisonId(null)}/> : null;
  const compareButton = canCompare && <button type="button" className="btn btn--ghost"
    onClick={() => setComparisonId(match.id)}>Сравнить составы</button>;
  const startDuelPeriodWithPending = async (): Promise<void> => {
    const started = await startPeriod(
      duelStartPeriodLoadoutSelection(pendingLoadoutChangesRef.current),
    );
    if (started !== null) pendingLoadoutChangesRef.current = {};
  };
  const handleDirectDuelAction = async (): Promise<void> => {
    if (inFlight || duelBlocked) return;
    if (!amateurAccess.hasFullAccess) {
      showAmateurRestriction();
      return;
    }
    const matchNow = duelMatchNowMs(match, now);
    if (match.status === 'ready_check' && match.me.state !== 'ready') {
      if (usesTournamentPeriodLoadout) preserveSelectedLoadoutAfterReadyRef.current = true;
      const { goalieSkatesItemId, goalieProtectionItemId, nutritionFor, replacementRules } = matchGear;
      const readyMatch = await ready(usesTournamentPeriodLoadout ? {} :
        match?.source !== 'tournament' && inventoryQuery.data?.preferences ? {
          ...selectedLoadout,
          preferences: {
            ...(goalieSkatesItemId !== undefined ? { goalie_skates: goalieSkatesItemId } : {}),
            ...(goalieProtectionItemId !== undefined ? { goalie_protection: goalieProtectionItemId } : {}),
            ...(nutritionFor ? { nutritionFor } : {}),
            ...(replacementRules ? { replacementRules } : {}),
          },
        } : selectedLoadout);
      if (readyMatch === null) preserveSelectedLoadoutAfterReadyRef.current = false;
      else if (!usesTournamentPeriodLoadout) pendingLoadoutChangesRef.current = {};
      return;
    }
    if (canStartArenaDuelPeriod(match, matchNow)) {
      if (usesTournamentPeriodLoadout) {
        const confirmed = await confirmTournamentLoadout(pendingLoadoutChangesRef.current);
        if (confirmed === null) return;
        pendingLoadoutChangesRef.current = {};
        await startPeriod();
        return;
      }
      await startDuelPeriodWithPending();
    }
  };
  const dismissTournamentReadinessExplanation = async (): Promise<void> => {
    if (disableTournamentReadinessExplanation && tournamentId !== null) {
      const result = await dismissReadinessHint.mutateAsync();
      tournamentReadinessHint.refetch();
      if (!result.dismissed) return;
    }
    setShowTournamentReadinessExplanation(false);
  };
  const nextPeriod =
    match.me.state === 'period_active'
      ? match.me.current_period
      : Math.min(match.rules.totalPeriods, match.me.current_period + 1);
  const nextPeriodRule = currentDuelPeriodRule(match);
  const opponentDisplayName = match.opponent.display_name || 'Игрок';
  // The fixture endpoint switches to the replay as soon as the draw is settled.
  const attempt = tournamentAttempt.data?.attempt;
  const tournamentResultReady =
    match.source !== 'tournament' ||
    (tournamentAttempt.isSuccess && attempt !== undefined && (
      attempt.duelMatchId === match.id
        ? !['pending', 'ready_check', 'active'].includes(attempt.status)
        : match.outcome === 'draw' && attempt.kind === 'replay'
    ));

  const fightNow=Date.parse(match.server_now)+Math.max(0,performance.now()-(match.received_at_performance_ms??performance.now()));
  const localPausePending = localShotClock !== null &&
    match.me.current_period_shots < localShotClock.shotIndex;
  const pauseStartsAt = localPausePending ? localShotClock.startsAt : match.me.result_pause_starts_at;
  const pauseEndsAt = localPausePending ? localShotClock.endsAt : match.me.result_pause_ends_at;
  const sharedPause = !!match.me.classic && match.me.clock?.running === false && match.me.clock.remainingMs > 0;
  const fightClockPaused = sharedPause || !!match.me.fight_aid_until || (!!match.fight_paused_at && match.fight?.status !== 'offered');
  const scoredClockDelta = () => scoredActiveDeltaMs(Date.parse(match.server_now),
    Date.parse(match.server_now) + Math.max(0, performance.now() - (match.received_at_performance_ms ?? performance.now())),
    pauseStartsAt, pauseEndsAt, fightClockPaused);
  const pausedScoredClock = match.rules.shotResultPauseMs !== undefined;
  const continuousScoredPeriod = match.rules.scoredClockVersion === 2;
  const wallClockDelta = () => scoredActiveDeltaMs(Date.parse(match.server_now), duelMatchNowMs(match, Date.now()), null, null, fightClockPaused);
  const periodClockDelta = () => continuousScoredPeriod ? wallClockDelta() : scoredClockDelta();
  const scoredRemainingMs = Math.max(0, (match.me.clock?.remainingMs ?? 0) - periodClockDelta());
  const authoritativeMarathonRemainingMs = Math.max(0,
    Date.parse(match.me.marathon_window_ends_at ?? match.server_now) - Date.parse(match.server_now) -
    (pausedScoredClock ? scoredClockDelta() : fightNow - Date.parse(match.server_now)));

  const windowMs = match.rules.marathonWindowMs ?? 7000;
  const resultPauseStart = pauseStartsAt ? Date.parse(pauseStartsAt) : 0;
  const marathonRemainingMs = continuousScoredPeriod
    ? marathonWindowRemainingMs({
      nowMs: fightClockPaused ? Date.parse(match.server_now) : fightNow,
      windowMs,
      startsAtMs: Date.parse(match.me.marathon_window_started_at ?? '') ||
        Date.parse(match.me.marathon_window_ends_at ?? match.server_now) - windowMs,
      endsAtMs: Date.parse(match.me.marathon_window_ends_at ?? match.server_now),
      frozenRemainingMs: marathonFrozenMs,
      shot: localShotClock ? {
        contactAtMs: Date.parse(localShotClock.startsAt),
        resumeAtMs: Date.parse(localShotClock.endsAt),
        previousEndsAtMs: localShotClock.previousWindowEndsAt,
        pending: localPausePending,
        goal: localShotClock.goal,
      } : null,
    })
    : Math.min(windowMs, Math.max(0, localPausePending && localShotClock.goal && fightNow >= resultPauseStart
      ? localShotClock.goalAtMs + windowMs - ((match.me.clock?.periodElapsedMs ?? 0) + scoredClockDelta())
      : authoritativeMarathonRemainingMs));
  const rhythmLocalShots = rhythmLocalShotsRef.current.filter(shot =>
    shot.index > (match.me.rhythm_shots?.length ?? 0) && shot.index <= match.current_period_shots);
  const rhythmPauses = mergeRhythmFlightPauses(match.me.rhythm_shots ?? [], rhythmLocalShots,
    localShotClock ? [{tapTime:localShotClock.sceneTapTime,flightMs:localShotClock.flightMs}] : []);
  const rhythmNoticeShots=mergePendingRhythmShots(match.me.rhythm_shots??[],rhythmLocalShots,
    Math.min(match.current_period_shots,rhythmVisibleShot?.index ?? (match.me.rhythm_shots?.length??0)));
  const periodLocallyExpired = match.me.state === 'period_active' && !shotAnimationActive && !shotRequestActive &&
    (pausedScoredClock ? scoredRemainingMs <= 0 : periodEndsAt !== undefined && fightNow >= periodEndsAt);
  const visibleMatch = periodLocallyExpired
    ? duelExpiredPeriodPresentation(match, periodEndsAt ?? fightNow)
    : match;
  if ((directPlayOnly && match.me.state !== 'period_active') || periodLocallyExpired ||
      (match.status === 'active' && match.me.state === 'completed')) {
    const timing = duelEventTiming(visibleMatch, now);
    const inactivePeriodRule = duelParticipantPeriodRule(visibleMatch, visibleMatch.me);
    const showDirectResultModal =
      match.status === 'settled' && dismissedResultMatchId !== match.id && tournamentResultReady;
    const canRunDirectDuelAction =
      !duelBlocked &&
      ((match.status === 'ready_check' && match.me.state !== 'ready') ||
        canStartArenaDuelPeriod(match, duelMatchNowMs(match, now)));
    const { playerReady: meReady, goalieReady: opponentReady } =
      duelRinkReadyPresenceForMatch(visibleMatch);
    const explainTournamentReadiness =
      match.source === 'tournament' &&
      match.status === 'ready_check' &&
      match.me.state !== 'ready' &&
      showTournamentReadinessExplanation &&
      (tournamentId === null ||
        (tournamentReadinessHint.isSuccess && tournamentReadinessHint.data.dismissed !== true));
    const duelInventory = inventoryQuery.data;
    const breakGear = match.status === 'active' && match.source !== 'tournament' &&
      ['accepted','break_active'].includes(match.me.state) ? match.me.break_gear : undefined;
    const duelGear = (role: 'player' | 'goalie') => {
      if (!duelInventory?.preferences || match.source === 'tournament') return null;
      if (breakGear) {
        const keeper = role === 'goalie';
        const rival = match.opponent;
        const next = (keeper ? rival : match.me).current_period + 1;
        const locked = next > match.rules.totalPeriods || (keeper && ['completed','forfeit'].includes(rival.state));
        return <CareerMatchGear
          key={role + next}
          duelRole={role} inventory={duelInventory} selection={{}} overrides={{}}
          breakGear={breakGear} balances={match.me.break_balances} period
          periodHint={`${next === 2 ? 'Со' : 'С'} ${next}-го периода${keeper ? ' соперника' : ''}`}
          disabled={locked || inFlight || duelBlocked}
          change={patch => {
            const slot = (Object.keys(gearSlots) as GearSlot[]).find(k => gearSlots[k].key in patch);
            if (!slot) return;
            void updateGear({slot, id:patch[gearSlots[slot].key] ?? null,
              period:match.me.current_period, opponentPeriod:rival.current_period});
          }}
        />;
      }
      if (match.status !== 'ready_check') return null;
      return (
        <CareerMatchGear
          duelRole={role}
          inventory={duelInventory}
          selection={selectedLoadout}
          overrides={matchGear}
          disabled={meReady || inFlight}
          change={(patch) => {
            setMatchGear((current) => ({...current, ...patch, replacementRules: {...current.replacementRules,...patch.replacementRules}}));
            setSelectedLoadout((current) => ({
              ...current,
              ...(patch.stickItemId !== undefined ? {stick:patch.stickItemId} : {}),
              ...(patch.skatesItemId !== undefined ? {skates:patch.skatesItemId} : {}),
              ...(patch.nutritionItemId !== undefined ? {nutrition:patch.nutritionItemId} : {}),
            }));
          }}
        />
      );
    };
    return (
      <>
        <PlayView<AmateurDuelMatchState>
          suppressedByModal={false}
          showIceCar={false}
          playRouteTransitionOnMount={playRouteTransitionOnMount}
          onRouteTransitionConsumed={onRouteTransitionConsumed}
          onBack={onBack}
          active={false}
          seed={match.match_seed}
          goalieId={match.rules.goalieId}
          periodNumber={duelNextPeriod(visibleMatch)}
          periodSpeedPresets={match.period_speed_presets}
          stickEffects={match.stick_effects}
          periodsTotal={match.rules.totalPeriods}
          goals={match.me.goals}
          shots={match.me.shots_taken}
          shotsTotal={
            inactivePeriodRule.mode === 'quota'
              ? duelCumulativeShotsLimit(match, match.me)
              : undefined
          }
          timer={timing.value}
          timerLabel={timing.label}
          shotButtonLabel={
            inFlight ? 'ФИКСИРУЕМ...' : duelRinkPrimaryLabel(visibleMatch, now).toUpperCase()
          }
          inactiveAction={canRunDirectDuelAction ? handleDirectDuelAction : undefined}
          primaryActionBlocked={duelBlocked}
          readyPresence={{
            playerReady: meReady,
            goalieReady: opponentReady,
            playerEntranceKey: playerReadyEntranceKey,
            goalieEntranceKey: goalieReadyEntranceKey,
          }}
          backLabel={duelBackLabel(match.source, true)}
          scoreLabel={match.rules.duelKind === 'sniper' ? 'ОЧКИ' : 'ГОЛЫ'}
          optimisticAddShot={optimisticAddShot}
          submitShot={submitShot}
          applyState={applyState}
          duelCondition={duelCondition}
          longCourtBackground={amateurDuelCourtBackground(match)}
          opponentUniformSprites={match.opponent.uniform_sprites ?? null}
          opponentArenaBackground={match.opponent.home_arena_artwork_url ?? null}
          hudAddon={
            duelGear('player') ?? (careerTeam && match.status === 'active' && match.me.current_period > 0 ? (
              <DuelInventoryMiniHud match={match} />
            ) : <DuelRinkLoadoutHud
              match={match}
              selectedLoadout={selectedLoadout}
              locked={(match.status === 'ready_check' && meReady) || (!!careerTeam && match.status !== 'ready_check') || inFlight}
              onSelectKind={setSelectedLoadoutKind}
            />)
          }
          rightHudAddon={duelGear('goalie')}
          statusNotice={breakGear && error ? error : undefined}
          statusNoticeTone="error"
          iceAccessory={gearNotice && <DuelGearNotice change={gearNotice} />}
          scoreboardGoals={duelDisplayScore(match.rules.duelKind, match.me)}
          scoreboardOpponent={{...duelScoreboardOpponent(match), ...(canCompare ? {onCompare:()=>setComparisonId(match.id)} : {})}}
        />
        {showDirectResultModal && (
          <DuelResultModal
            match={match}
            {...(tournamentAttempt.data === undefined
              ? {}
              : { tournamentAttempt: tournamentAttempt.data })}
            now={now}
            onOpenNextGame={(fixtureId) =>
              guardAmateurMutation(amateurAccess, () => openNextTournamentGame.mutate(fixtureId))
            }
            onClose={onBack}
          />
        )}
        {selectedLoadoutKind !== null && (
          <DuelRinkLoadoutModal
            kind={selectedLoadoutKind}
            match={match}
            selectedId={selectedLoadout[selectedLoadoutKind] ?? null}
            onClose={() => setSelectedLoadoutKind(null)}
            onSelect={(itemId) => {
              const kind = selectedLoadoutKind;
              setSelectedLoadout((current) => ({ ...current, [kind]: itemId }));
              pendingLoadoutChangesRef.current = {
                ...pendingLoadoutChangesRef.current,
                [kind]: itemId,
              };
              setSelectedLoadoutKind(null);
            }}
          />
        )}
        <AccessibleModal title="Подтвердите участие" open={explainTournamentReadiness} closeBlocked>
          <div style={{ display: 'grid', gap: 14 }}>
            <p className="modal-copy" style={{ margin: 0 }}>
              Нажмите «Готов» на льду, чтобы подтвердить участие в дуэли.
            </p>
            <p className="modal-copy" style={{ margin: 0, fontSize: 13 }}>
              Подтвердите готовность до конца таймера. Если соперник подтвердит участие, а вы — нет,
              вам будет засчитано техническое поражение. Если не подтвердит никто, игра закроется.
            </p>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                color: 'var(--ink)',
                fontSize: 14,
                fontWeight: 750,
              }}
            >
              <input
                type="checkbox"
                checked={disableTournamentReadinessExplanation}
                onChange={(event) =>
                  setDisableTournamentReadinessExplanation(event.currentTarget.checked)
                }
                style={{ width: 18, height: 18, margin: 0, accentColor: '#16263a' }}
              />
              Не показывать снова
            </label>
            {error && (
              <div style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 700 }}>{error}</div>
            )}
            <div className="modal-actions" style={{ marginTop: 2 }}>
              <button
                type="button"
                className="modal-primary btn btn--cta"
                disabled={dismissReadinessHint.isPending}
                onClick={() => void dismissTournamentReadinessExplanation()}
              >
                Понятно
              </button>
            </div>
          </div>
        </AccessibleModal>
        {comparison}
        <DuelDevStatePanel match={match} now={now} />
      </>
    );
  }

  if (match.status === 'ready_check') {
    const readyEndsAt = match.ready_expires_at ? new Date(match.ready_expires_at).getTime() : 0;
    const readyText = readyEndsAt > matchNow ? formatMs(readyEndsAt - matchNow) : '00:00';
    const meReady = match.me.state === 'ready';
    const opponentReady = match.opponent.state === 'ready';
    const readyTimerLabel = meReady ? 'ЖДЁМ' : opponentReady ? 'ДО ПОРАЖЕНИЯ' : 'ГОТОВ';
    const readyLead = meReady
      ? `Вы готовы. Ждём, пока ${opponentDisplayName} выберет инвентарь и нажмёт «Готов».`
      : opponentReady
        ? `${opponentDisplayName} уже готов. У вас идёт отсчёт до технического поражения: выберите инвентарь и нажмите «Готов».`
        : `Соперник: ${opponentDisplayName}. Выберите инвентарь и нажмите «Готов».`;
    return (
      <ModeShell title="Комната дуэли" onBack={onBack}>
        {compareButton}
        {comparison}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <TotalCell label="ФОРМАТ" value={`${match.rules.totalPeriods}П`} />
          <TotalCell label="ТИП" value={duelFormatLabel(match.rules)} />
          <TotalCell label={readyTimerLabel} value={readyText} />
        </div>
        <div
          className="glass"
          style={{
            borderRadius: 18,
            padding: 14,
            border:
              opponentReady && !meReady
                ? '1px solid rgba(245, 158, 11, 0.42)'
                : '1px solid rgba(255,255,255,0.76)',
            background:
              opponentReady && !meReady
                ? 'linear-gradient(180deg, rgba(255, 247, 237, 0.58), rgba(255,255,255,0.2))'
                : undefined,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 900, color: 'var(--ink)', marginBottom: 6 }}>
            {match.rules.title}
          </div>
          <div style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.45 }}>{readyLead}</div>
        </div>
        <DuelLoadoutSummary match={match} />
        {error && (
          <div style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 700 }}>{error}</div>
        )}
        <button
          type="button"
          className="btn btn--cta"
          disabled={duelBlocked || inFlight || match.me.state === 'ready'}
          onClick={() => guardAmateurMutation(amateurAccess, () => void ready({}))}
        >
          {match.me.state === 'ready' ? 'Вы готовы' : inFlight ? 'Фиксируем...' : 'Готов'}
        </button>
      </ModeShell>
    );
  }

  if (match.me.state === 'period_active') {
    const activePeriodRule = currentDuelPeriodRule(match);
    const attack = match.me.classic;
    const defense = match.opponent.classic;
    const rhythmPhase = attack && match.rules.duelKind === 'rhythm' && match.match_seed
      ? getSessionPhaseOffsets(match.match_seed).shooter : null;
    const rhythmPosition = attack && rhythmPhase !== null
      ? (_scene: number, shooterMs: number) => classicRhythmPosition(attack, shooterMs, rhythmPhase)
      : rhythmSampler ? (scene: number) => ({
          travel: rhythmSampler.travelAt(scene, rhythmPauses),
          boardContacts: rhythmSampler.boardContactsAt(scene, rhythmPauses),
        }) : null;
    const sceneHeld = () => {
      if (sharedPause) return true;
      if (!pauseStartsAt || !pauseEndsAt) return false;
      const t = duelMatchNowMs(match,Date.now());
      return t >= Date.parse(pauseStartsAt) && t < Date.parse(pauseEndsAt);
    };
    return (
      <>
        <PlayView<AmateurDuelMatchState>
          noticesOnIce={['sniper', 'marathon', 'rhythm'].includes(match.rules.duelKind)}
          preserveSceneOnModalReturn
          showIceCar={false}
          playEntranceOnMount={playEntranceOnMount}
          onEntranceConsumed={onEntranceConsumed}
          playRouteTransitionOnMount={playRouteTransitionOnMount}
          onRouteTransitionConsumed={onRouteTransitionConsumed}
          onBack={onBack}
          active={match.status === 'active' && !duelBlocked && amateurAccess.hasFullAccess}
          suppressedByModal={false}
          primaryActionBlocked={duelBlocked}
          {...(!amateurAccess.hasFullAccess ? { inactiveAction: showAmateurRestriction } : {})}
          seed={match.match_seed}
          goalieId={match.rules.goalieId}
          periodNumber={match.me.current_period}
          periodSpeedPresets={match.period_speed_presets}
          stickEffects={match.stick_effects}
          periodsTotal={match.rules.totalPeriods}
          sessionStartedAt={match.period_started_at}
          serverNow={match.server_now}
          receivedAtPerformanceMs={match.received_at_performance_ms}
          initialSceneElapsedMs={match.me.scene_elapsed_ms}
          initialShooterElapsedMs={match.me.shooter_elapsed_ms}
          freezeShooterInFlight={!!attack}
          goals={match.current_period_goals}
          scoreboardGoals={duelDisplayScore(match.rules.duelKind, match.me)}
          shots={match.current_period_shots}
          scoreboardShots={match.me.shots_taken}
          scoreboardShotsTotal={activePeriodRule.mode === 'quota' ? duelCumulativeShotsLimit(match, match.me) : undefined}
          shotsTotal={
            activePeriodRule.mode === 'quota' ? (activePeriodRule.shotsLimit ?? 30) : undefined
          }
          periodEndsAt={periodEndsAt}
          onTimerExpired={refresh}
          backLabel={duelBackLabel(match.source, false)}
          scoreLabel={match.rules.duelKind === 'sniper' ? 'ОЧКИ' : 'ГОЛЫ'}
          canStartAction={
            attack ? () => !sharedPause && (!pauseEndsAt || duelMatchNowMs(match,Date.now()) >= Date.parse(pauseEndsAt)) &&
              (match.me.clock?.remainingMs ?? 0) > periodClockDelta()
              : match.rules.duelKind === 'sniper' || match.rules.duelKind === 'marathon' || match.rules.duelKind === 'rhythm'
              ? () =>
                  periodEndsAt === undefined ||
                  periodEndsAt === null ||
                  (pausedScoredClock ? (match.me.clock?.remainingMs ?? 0) - periodClockDelta() > 0 : Date.parse(match.server_now) +
                    Math.max(
                      0,
                      performance.now() - (match.received_at_performance_ms ?? performance.now()),
                    ) <=
                    periodEndsAt)
              : undefined
          }
          maxPendingShots={2}
          onShotSubmissionAbandoned={index => useAmateurDuelStore.getState().discardPendingShots(match.id, match.me.current_period, index)}
          onShotSubmissionCountChange={count => setShotRequestActive(count > 0)}
          shotResolver={
            attack && defense ? context => {
              const sniper = match.rules.duelKind === 'sniper';
              const shot = classicShot({
                attack, defense, sniper, aim: match.stick_effects.aim, adaptiveGap: match.stick_effects.adaptiveGap, sceneMs: context.input.tapTime,
                shooterMs: context.input.shooterTapTime ?? context.input.tapTime,
                seed: context.seed, index: context.shotIndex, offsets: context.phaseOffsets,
              });
              if (sniper) {
                sniperPendingPartsRef.current = shot.v6Score
                  ? [{ points: shot.v6Score.points, label: marksmanshipV6TechniqueLabel(shot.v6Score.technique) }]
                  : null;
              }
              return { ...shot.result, post: shot.post, contactMs: shot.flightMs, saveBox: shot.saveBox };
            } : match.rules.duelKind === 'sniper' && match.rules.sniperScoring
              ? (context) => {
                  const classification = classifyMarksmanshipShot({
                    shotInput: context.input,
                    goalie: context.goalieConfig,
                    seed: context.seed,
                    shotIndex: context.shotIndex,
                    stickEffects: context.stickEffects,
                    phaseOffsets: context.phaseOffsets,
                    earliestTapTime: match.me.last_shot_ends_ms ?? 0,
                    scoring: match.rules.sniperScoring!,
                  });
                  sniperPendingPartsRef.current = classification.result.type === 'goal' && classification.awardedPoints > 0
                    ? [{ points: classification.awardedPoints, label: classification.v6Score?.technique ? marksmanshipV6TechniqueLabel(classification.v6Score.technique) : 'Гол' }]
                    : null;
                  return classification.result;
                }
              : undefined
          }
          optimisticAddShot={optimisticAddShot}
          stopAtPeriodEnd
          {...(pausedScoredClock ? {
            periodRemainingMs: scoredRemainingMs,
            resultPauseStartsAt: pauseStartsAt ?? undefined,
            resultPauseEndsAt: pauseEndsAt ?? undefined,
            timer: formatMs(scoredRemainingMs),
            getPeriodElapsedMs: () => (match.me.clock?.periodElapsedMs ?? 0) + periodClockDelta(),
            applyShotStateAtContact: true,
            shotResultPauseMs: match.rules.shotResultPauseMs,
          } : {})}
          separatePeriodClock={!!attack || match.rules.duelKind === 'sniper' || match.rules.duelKind === 'marathon' || match.rules.duelKind === 'rhythm'}
          onSceneClock={rhythmPosition ? (scene, shooterMs) => {
            if (!rhythmPosition || (match.rules.rhythmVersion !== 3 && match.rules.rhythmVersion !== 4)) return;
            const latest=rhythmNoticeShots.at(-1);
            if (!latest?.goal || (rhythmNoticeExpiry?.matchId===match.id && rhythmNoticeExpiry.index===rhythmNoticeShots.length && rhythmNoticeExpiry.goalTravel===latest.travel)) return;
            const { travel, boardContacts } = rhythmPosition(scene, shooterMs);
            const expired=match.rules.rhythmVersion===4 ? boardContacts-(latest.boardContacts??0)>=3 : travel-latest.travel>2+1e-9;
            if (expired) setRhythmNoticeExpiry({matchId:match.id,index:rhythmNoticeShots.length,goalTravel:latest.travel,travel,boardContacts});
          } : undefined}
          sceneTimeScale={attack ? () => sceneHeld() ? 0 : 1 : undefined}
          clockRebaseKey={attack ? match.me.result_pause_ends_at ?? match.period_started_at ?? undefined : undefined}
          iceFatigue={attack ? { skater: attack } : undefined}
          courtMotionTime={defense ? (target,ms) => target==='goalie' ? classicKeeperTime(defense,ms) : ms : undefined}
          shooterMotionTime={attack ? (_scene,_pauses,shooterMs) => classicMotion(attack,shooterMs).motion : rhythmSampler ? (ms, pauses) => rhythmSampler.motionAt(ms,mergeRhythmFlightPauses(match.me.rhythm_shots??[],pauses)) : undefined}
          onShotResolved={(context) => {
            setShotAnimationActive(true);
            if (!pausedScoredClock) return null;
            const flightMs = context.flightMs ?? 0;
            const shotStartedAt = Date.parse(match.server_now) +
              Math.max(0, performance.now() - (match.received_at_performance_ms ?? performance.now()));
            const startsAt = shotStartedAt + flightMs;
            const previousWindowEndsAt = continuousScoredPeriod
              ? marathonWindowEndAtShot(Date.parse(match.me.marathon_window_ends_at ?? match.server_now), shotStartedAt, windowMs)
              : Date.parse(match.me.marathon_window_ends_at ?? match.server_now);
            const frozenWindowEndsAt = continuousScoredPeriod && context.result.type !== 'goal' && startsAt >= previousWindowEndsAt
              ? previousWindowEndsAt + (Math.floor((startsAt - previousWindowEndsAt) / windowMs) + 1) * windowMs
              : previousWindowEndsAt;
            marathonFrozenMsRef.current = Math.min(windowMs, Math.max(0, frozenWindowEndsAt - startsAt));
            setLocalShotClock({shotIndex:context.shotIndex,sceneTapTime:context.input.tapTime,flightMs,startsAt: new Date(startsAt).toISOString(),
              endsAt: new Date(startsAt + (match.rules.shotResultPauseMs ?? 1000)).toISOString(),
              previousEndsAt: match.me.result_pause_ends_at ?? null,
              goalAtMs: (match.me.clock?.periodElapsedMs ?? 0) + periodClockDelta() + flightMs,
              goal: context.result.type === 'goal',
              previousWindowEndsAt,
              frozenWindowMs: Math.min(windowMs, Math.max(0, frozenWindowEndsAt - startsAt))});
            if (rhythmPosition) {
              const { tapTime, shooterTapTime } = context.input;
              const local = { index: context.shotIndex, tapTime, flightMs,
                ...rhythmPosition(tapTime, shooterTapTime ?? tapTime), goal: context.result.type === 'goal' };
              rhythmLocalShotsRef.current = [...rhythmLocalShots.filter(shot => shot.index !== context.shotIndex), local];
              rhythmPendingShotRef.current = local;
              return {details:[]};
            }
            return null;
          }}
          submitShot={async (args) => {
            const requestArgs = attack || match.rules.duelKind === 'rhythm'
              ? {...args, input:{...args.input, periodTapTime:args.input.tapTime + (args.shotIndex - 1) * (match.rules.shotResultPauseMs ?? 1000)}}
              : args;
            const result = await submitShot(requestArgs);
            if (pausedScoredClock) {
              setLocalShotClock(previous => previous?.shotIndex !== args.shotIndex ? previous
                : result === null ? null : {...previous,goal:result.serverResult === 'goal'});
            }
            if (match.rules.duelKind === 'sniper' && result?.isCurrent() &&
                useAmateurDuelStore.getState().match?.current_period_shots === args.shotIndex) {
              const points = result.awardedPoints;
              sniperPendingPartsRef.current = result.serverResult === 'goal' && (points ?? 0) > 0
                ? [{ points: points!, label: sniperPendingPartsRef.current?.[0]?.label ?? 'Гол' }] : null;
              if (sniperResultVisibleRef.current) showSniperScore(sniperPendingPartsRef.current);
            }
            if (match.rules.duelKind === 'rhythm' && result)
              return {...result,resultPresentation:{details:[]}};
            return result;
          }}
          onResultVisibilityChange={(visible) => {
            if(visible && match.rules.duelKind==='rhythm' && rhythmPendingShotRef.current)
              setRhythmVisibleShot({...rhythmPendingShotRef.current});
            if (visible && match.rules.duelKind === 'marathon') setMarathonFrozenMs(marathonFrozenMsRef.current ?? localShotClock?.frozenWindowMs ?? marathonRemainingMs);
            if (!visible) { setShotAnimationActive(false); setMarathonFrozenMs(null); marathonFrozenMsRef.current = null; }
            if (match.rules.duelKind !== 'sniper') return;
            sniperResultVisibleRef.current = visible;
            if (visible) showSniperScore(sniperPendingPartsRef.current);
          }}
          applyState={applyState}
          duelCondition={(elapsed, speeds, _reusable, shooterMs) => {
            if (attack) return classicCondition(attack,shooterMs??elapsed);
            const condition = duelCondition(elapsed, speeds);
            if (!condition) return condition;
            if (rhythmSampler && !rhythmSampler.conditionAt(elapsed).canShoot)
              return {...condition,canShoot:false};
            return condition;
          }}
          longCourtBackground={amateurDuelCourtBackground(match)}
          opponentUniformSprites={match.opponent.uniform_sprites ?? null}
          opponentArenaBackground={match.opponent.home_arena_artwork_url ?? null}
          iceAccessory={gearNotice && <DuelGearNotice change={gearNotice} />}
          scoreboardAccessory={match.rules.duelKind==='rhythm' && !periodLocallyExpired && scoredRemainingMs>0 ? (
            <RhythmShotNotice shots={rhythmNoticeShots} version={match.rules.rhythmVersion??1}
              travel={rhythmNoticeExpiry?.matchId===match.id && rhythmNoticeExpiry.index===rhythmNoticeShots.length && rhythmNoticeExpiry.goalTravel===rhythmNoticeShots.at(-1)?.travel ? rhythmNoticeExpiry.travel : undefined}
              boardContacts={rhythmNoticeExpiry?.matchId===match.id && rhythmNoticeExpiry.index===rhythmNoticeShots.length && rhythmNoticeExpiry.goalTravel===rhythmNoticeShots.at(-1)?.travel ? rhythmNoticeExpiry.boardContacts : undefined}/>
          ) : match.rules.duelKind === 'marathon' && !periodLocallyExpired ? (
            <EnduranceTimer windowMs={windowMs} remainingMs={marathonRemainingMs} tone={enduranceTimerTone(marathonRemainingMs)} />
          ) : match.rules.duelKind === 'sniper' && sniperScoreParts?.length && match.rules.sniperScoring ? (
            <MarksmanshipScoreNotice parts={sniperScoreParts} scoring={match.rules.sniperScoring} />
          ) : undefined}
          hudAddon={
              match.fight?.status === 'resolved' &&
                match.fight.resolved_at &&
                fightNow - Date.parse(match.fight.resolved_at) < 1500 && (
                  <p role="status">
                    {match.fight.winner_user_id === match.me.user_id
                      ? 'Победа в драке! +1 ⭐ · +1 опыт'
                      : 'Поражение · +1 опыт'}
                  </p>
                )
          }
          scoreboardOpponent={duelScoreboardOpponent(match)}
        />
      </>
    );
  }

  const statusText =
    match.status === 'settled'
      ? duelOutcomeText(match)
      : match.me.state === 'forfeit'
        ? 'Период не завершён: время вышло до квоты бросков'
        : match.me.state === 'completed'
          ? 'Вы завершили игру, ждём соперника'
          : match.me.state === 'break_active'
            ? `Перерыв ${formatMs(Math.max(0, breakEndsAt - matchNow))}`
            : match.status === 'expired' || match.status === 'cancelled'
              ? match.settled_reason === 'declined'
                ? 'Вызов отклонён'
                : match.status === 'cancelled'
                  ? 'Дуэль отменена'
                  : 'Вызов истёк'
              : 'Готово к периоду';
  const startButtonLabel = canStart
    ? 'Начать период'
    : match.me.state === 'forfeit'
      ? 'Период не завершён'
      : match.me.state === 'completed'
        ? 'Ждём соперника'
        : 'Период недоступен';
  const showResultModal =
    match.status === 'settled' && dismissedResultMatchId !== match.id && tournamentResultReady;

  return (
    <ModeShell title="Дуэль" onBack={onBack}>
      <DuelOpponentPanel match={match} />
      {compareButton}
      {comparison}
      <DuelRulesPanel match={match} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        <TotalCell
          label={match.rules.duelKind==='sniper' ? 'ОЧКИ' : 'СЧЁТ'}
          value={duelScorePairText(match.rules.duelKind, match.me, match.opponent)}
        />
        <TotalCell label="ВРЕМЯ" value={formatDurationMs(match.me.active_duration_ms)} />
        <TotalCell
          label="ПЕРИОД"
          value={`${match.me.current_period}/${match.rules.totalPeriods}`}
        />
      </div>
      <DuelLoadoutSummary match={match} />
      <div style={{ color: 'var(--muted)', fontSize: 14, lineHeight: 1.45 }}>
        {statusText}. {match.rules.duelKind==='rhythm' ? 'При равном счёте решают длины серий.' : match.rules.duelKind==='sniper' ? 'При равных очках решает точность.' : match.rules.duelKind==='marathon' ? 'При равном счёте решает среднее время на гол: 240 секунд / все забитые голы.' : 'При равных голах решает суммарное активное время периодов.'}
      </div>
      {error && (
        <div style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 700 }}>{error}</div>
      )}
      {canStart && (
        <StartPeriodModal
          nextPeriod={nextPeriod}
          totalPeriods={match.rules.totalPeriods}
          shotsPerPeriod={nextPeriodRule.shotsLimit ?? match.rules.shotsPerPeriod}
          title="Дуэль начинается"
          lead={duelPeriodStartLead(match, nextPeriod)}
          periodDescription={duelPeriodStartText(nextPeriodRule)}
          isFirstPeriod={match.me.current_period === 0}
          pending={inFlight}
          onHome={onBack}
          onStart={() =>
            guardAmateurMutation(amateurAccess, () => void startDuelPeriodWithPending())
          }
        />
      )}
      <button
        type="button"
        className="btn btn--cta"
        disabled={!canStart || inFlight}
        onClick={() => guardAmateurMutation(amateurAccess, () => void startDuelPeriodWithPending())}
      >
        {startButtonLabel}
      </button>
      {showResultModal && (
        <DuelResultModal
          match={match}
          {...(tournamentAttempt.data === undefined
            ? {}
            : { tournamentAttempt: tournamentAttempt.data })}
          now={now}
          onOpenNextGame={(fixtureId) =>
            guardAmateurMutation(amateurAccess, () => openNextTournamentGame.mutate(fixtureId))
          }
          onClose={onBack}
        />
      )}
    </ModeShell>
  );
}

export function DuelResultModal({
  match,
  onClose,
  closeLabel = 'Понятно',
  isLoadingDetails = false,
  tournamentAttempt,
  now = Date.now(),
  onOpenNextGame,
}: {
  match: AmateurDuelMatch;
  onClose: () => void;
  closeLabel?: string;
  isLoadingDetails?: boolean;
  tournamentAttempt?: TournamentFixtureAttemptState;
  now?: number;
  onOpenNextGame?: (fixtureId: string) => void;
}): JSX.Element {
  const replay = match.outcome === 'draw' && tournamentAttempt?.attempt?.kind === 'replay' &&
    tournamentAttempt.attempt.duelMatchId !== match.id;
  const nextGame = replay ? null : tournamentAttempt?.nextGame ?? null;
  useArrival(match.status!=='settled'||match.outcome==='double_loss'?null:match.outcome==='draw'?'draw':
    match.winner_user_id===match.me.user_id?'win':'loss');
  const nextGameDisplay =
    nextGame === null ? null : tournamentNextGameDisplay(nextGame.breakEndsAt, now);
  return createPortal(
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Результат дуэли">
      <DuelResultCard
        match={match}
        isLoadingDetails={isLoadingDetails}
        {...(tournamentAttempt === undefined ? {} : { tournamentAttempt })}
        footer={
          <>
            {replay && <p className="modal-copy">Назначена переигровка</p>}
            {nextGame !== null && (
              <div className="tournament-duel-result__next-game">
                {nextGame.available ? (
                  <button
                    type="button"
                    className="btn btn--cta"
                    onClick={() => onOpenNextGame?.(nextGame.fixtureId)}
                  >
                    К следующей игре
                  </button>
                ) : (
                  <div className="tournament-duel-result__countdown">
                    <span>{nextGameDisplay!.label}</span>
                    <strong
                      aria-label="До следующей игры"
                      className="tournament-duel-result__countdown-value"
                      data-countdown={nextGameDisplay!.countdown ? 'true' : 'false'}
                    >
                      {nextGameDisplay!.value}
                    </strong>
                  </div>
                )}
              </div>
            )}
            <div className="modal-actions">
              <button type="button" className="modal-primary btn btn--cta" onClick={onClose}>
                {closeLabel}
              </button>
            </div>
          </>
        }
      />
    </div>,
    document.body,
  );
}

interface TournamentSeriesResultArtwork {
  src: string;
  alt: string;
}

function tournamentSeriesResultArtwork(
  match: AmateurDuelMatch,
  tournamentAttempt?: TournamentFixtureAttemptState,
): TournamentSeriesResultArtwork | null {
  const series = tournamentAttempt?.series;
  if (series?.status !== 'completed' || series.winnerUserId === null) return null;
  const won = series.winnerUserId === match.me.user_id;
  if (!won) {
    return {
      src: '/tournament-results/series-loss.webp',
      alt:
        series.kind === 'third_place' ? 'Поражение в матче за третье место' : 'Поражение в серии',
    };
  }
  if (series.kind === 'third_place') {
    return {
      src: '/tournament-results/third-place-win.webp',
      alt: 'Победа в матче за третье место',
    };
  }
  if (tournamentAttempt?.tournament.winnerUserId === match.me.user_id) {
    return { src: '/tournament-results/final-win.webp', alt: 'Победа в турнире' };
  }
  return { src: '/tournament-results/series-win.webp', alt: 'Победа в серии' };
}

export function DuelResultCard({
  match,
  isLoadingDetails = false,
  compact = false,
  footer,
  tournamentAttempt,
}: {
  match: AmateurDuelMatch;
  isLoadingDetails?: boolean;
  compact?: boolean;
  footer?: ReactNode;
  tournamentAttempt?: TournamentFixtureAttemptState;
}): JSX.Element {
  const ordinaryTitle =
    match.status !== 'settled'
      ? duelOutcomeText(match)
      : match.outcome === 'draw'
        ? 'Ничья'
        : match.outcome === 'double_loss'
          ? 'Дуэль не сыграна'
          : match.winner_user_id === match.me.user_id
            ? 'Победа'
            : 'Поражение';
  const series = tournamentAttempt?.series ?? null;
  const mySeed =
    series === null
      ? null
      : series.higherSeedUserId === match.me.user_id
        ? (series.higherSeed ?? null)
        : series.lowerSeedUserId === match.me.user_id
          ? (series.lowerSeed ?? null)
          : null;
  const opponentSeed =
    series === null
      ? null
      : series.higherSeedUserId === match.opponent.user_id
        ? (series.higherSeed ?? null)
        : series.lowerSeedUserId === match.opponent.user_id
          ? (series.lowerSeed ?? null)
          : null;
  const seriesResultArtwork = tournamentSeriesResultArtwork(match, tournamentAttempt);
  const seriesWon = series?.winnerUserId === match.me.user_id;
  const completedSeriesTitle =
    series?.status !== 'completed'
      ? null
      : series.kind === 'third_place'
        ? seriesWon
          ? 'Вы заняли 3-е место'
          : 'Вы проиграли матч за 3-е место'
        : tournamentAttempt?.tournament.winnerUserId !== null
          ? seriesWon
            ? 'Вы выиграли финал'
            : 'Вы проиграли финал'
          : seriesWon
            ? 'Вы выиграли серию'
            : 'Вы проиграли серию';
  const title = completedSeriesTitle ?? ordinaryTitle;
  const resultColor =
    ordinaryTitle === 'Победа'
      ? '#22c55e'
      : ordinaryTitle === 'Ничья'
        ? '#f59e0b'
        : ordinaryTitle === 'Поражение'
          ? '#ef4444'
          : 'rgba(15, 23, 42, 0.38)';
  const points = match.me.result_points;
  const pointsText = points > 0 ? `+${points}` : '0';
  const mePeriods = hasDuelPeriodDetails(match) ? match.recent_periods : [];
  const opponentPeriods = hasDuelPeriodDetails(match) ? match.opponent_recent_periods : [];
  const hasPeriodDetails = mePeriods.length > 0 || opponentPeriods.length > 0;
  const hasMultiplePeriods = match.rules.totalPeriods > 1;
  const tiebreaker = duelTiebreakerExplanation(match);
  const fightRewardRow = match.fight_rewards?.map((reward) => (
    <div key={reward.fight_id} aria-label="Результат драки" className="duel-result-card__points-rewards duel-result-card__points-rewards--single-line">
      <span><strong>Драка:</strong> {reward.won ? 'победа' : 'поражение'}</span>
      <DuelEarnedRewards reward={reward} />
    </div>
  )) ?? null;

  return (
    <div
      className={`modal-card duel-result-card${compact ? ' duel-result-card--compact' : ''}`}
      style={{
        maxHeight: 'calc(100dvh - 64px)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        className="duel-result-card__scroll"
        style={{
          minHeight: 0,
          flex: '1 1 auto',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          paddingRight: 3,
        }}
      >
        {compact ? (
          <>
            <div className="duel-result-card__compact-meta">
              <div className="duel-result-card__points-rewards">
                <DuelResultCompactFact label="Очки" value={pointsText} />
                <DuelEarnedRewards reward={match.earned_reward ?? null} />
              </div>
              {fightRewardRow}
              <DuelResultCompactFact label="Начало" value={formatShortDateTime(match.starts_at)} />
            </div>
            <section className="duel-result-card__compact-summary">
              <div className="section-label" style={{ margin: 0, padding: 0 }}>
                Итоговый результат
              </div>
              {(match.rules.duelKind === 'rhythm' || match.rules.duelKind === 'sniper') && (
                <DuelResultDetailRow label="Счёт" value={duelScorePairText(match.rules.duelKind,match.me,match.opponent)}/>
              )}
              <DuelResultCompactStatsTable
                label="Итоговый результат"
                me={{
                  goals: match.me.goals,
                  shots: match.me.shots_taken,
                  durationMs: match.me.active_duration_ms,
                }}
                opponentName={match.opponent.display_name || 'Соперник'}
                opponent={{
                  goals: match.opponent.goals,
                  shots: match.opponent.shots_taken,
                  durationMs: match.opponent.active_duration_ms,
                }}
              />
            </section>
            {tiebreaker && (
              <div className="duel-result-card__compact-details">
                <DuelResultDetailRow label={tiebreaker.label} value={tiebreaker.value} />
                <DuelResultDetailRow label="Итог" value={tiebreaker.result} />
              </div>
            )}
          </>
        ) : (
          <>
            <div className="section-label" style={{ margin: 0, padding: 0 }}>
              Результат
            </div>
            <div
              style={{
                marginTop: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <h2
                className="modal-title"
                style={{
                  margin: 0,
                  fontSize: title.length > 30 ? 16 : title.length > 22 ? 19 : 24,
                  lineHeight: 1.08,
                  letterSpacing: '-0.02em',
                  whiteSpace: 'nowrap',
                }}
              >
                {title}
              </h2>
              <span
                aria-hidden="true"
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: 999,
                  background: resultColor,
                  boxShadow: `0 0 0 5px ${resultColor}24, 0 0 18px ${resultColor}66`,
                  flexShrink: 0,
                }}
              />
            </div>
            {seriesResultArtwork !== null && (
              <img
                className="tournament-duel-result__artwork"
                src={seriesResultArtwork.src}
                alt={seriesResultArtwork.alt}
              />
            )}
            <div
              className="tournament-duel-result__matchup"
              aria-label={`Итог игры: ${match.me.display_name} — ${match.opponent.display_name}, ${duelScorePairText(match.rules.duelKind, match.me, match.opponent)}`}
            >
              <div className="tournament-duel-result__matchup-main">
                <div className="tournament-duel-result__player">
                  <UserAvatar
                    avatarUrl={match.me.avatar_url}
                    name={match.me.display_name}
                    size={30}
                    fontSize={12}
                  />
                  <span className="tournament-duel-result__player-name">
                    {match.me.display_name || 'Игрок'}
                  </span>
                  {mySeed !== null && (
                    <span
                      className="tournament-duel-result__seed"
                      aria-label={`Посев ${match.me.display_name}: ${mySeed}`}
                    >
                      ({mySeed})
                    </span>
                  )}
                </div>
                <span className="tournament-duel-result__separator" aria-hidden="true">
                  —
                </span>
                <div className="tournament-duel-result__player">
                  <UserAvatar
                    avatarUrl={match.opponent.avatar_url}
                    name={match.opponent.display_name}
                    size={30}
                    fontSize={12}
                  />
                  <span className="tournament-duel-result__player-name">
                    {match.opponent.display_name || 'Игрок'}
                  </span>
                  {opponentSeed !== null && (
                    <span
                      className="tournament-duel-result__seed"
                      aria-label={`Посев ${match.opponent.display_name}: ${opponentSeed}`}
                    >
                      ({opponentSeed})
                    </span>
                  )}
                </div>
                <strong className="tournament-duel-result__game-score">
                  {duelScorePairText(match.rules.duelKind, match.me, match.opponent)}
                </strong>
              </div>
              <div className="tournament-duel-result__meta" style={match.fight_rewards?.length ? {flexDirection:'column',alignItems:'stretch',gap:6} : undefined}>
                {match.source !== 'tournament' ? (
                  <span className="duel-result-card__points-rewards duel-result-card__points-rewards--single-line">
                    <span>
                      <strong>Формат:</strong> {duelFormatLabel(match.rules)}
                    </span>
                    <span className="duel-result-card__reward-values">
                      <span
                        className="duel-result-points"
                        aria-label={`Очки за дуэль: ${pointsText}`}
                      >
                        <span>Очки</span>
                        <strong>{pointsText}</strong>
                      </span>
                      <DuelEarnedRewards reward={match.earned_reward ?? null} />
                    </span>
                  </span>
                ) : (
                  <span>
                    <strong>Формат:</strong> {duelFormatLabel(match.rules)}
                  </span>
                )}
                {fightRewardRow}
                {series !== null && series.winsRequired > 1 && (
                  <span>
                    <strong>Счёт в серии:</strong>{' '}
                    <b aria-label={`Счёт в серии ${series.myWins}:${series.opponentWins}`}>
                      {series.myWins}:{series.opponentWins}
                    </b>
                  </span>
                )}
              </div>
            </div>
            {(match.rules.duelKind === 'marathon' || tiebreaker) && (
              <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                {match.rules.duelKind === 'marathon' && (
                  <DuelResultDetailRow
                    label="Штрафы за таймер"
                    value={`${match.me.marathon_penalties ?? 0}:${match.opponent.marathon_penalties ?? 0}`}
                  />
                )}
                {tiebreaker && (
                  <>
                    <DuelResultDetailRow label={tiebreaker.label} value={tiebreaker.value} />
                    <DuelResultDetailRow label="Итог" value={tiebreaker.result} />
                  </>
                )}
              </div>
            )}
          </>
        )}
        <DuelGearSummary changes={match.me.gear_changes} />
        {match.gainedUnits && <>
          <div className="section-label">Хоккеист</div>
          <CareerGains levels={match.gainedLevels} units={match.gainedUnits}/>
          <div className="section-label">Вратарь</div>
          <CareerGains goalie levels={match.gainedLevels?.slice(3)} units={match.gainedUnits.slice(3)}/>
        </>}
        {match.rules.duelKind === 'sniper' && <SniperBreakdown me={match.me} opponent={match.opponent}/>}
        {match.rules.duelKind === 'rhythm' && (
          <div style={{marginTop:10,display:'grid',gap:8}}>
            <DuelResultDetailRow label="Вы" value={<RhythmSeriesValues label="Вы" series={match.me.rhythm_series??[]}/>}/>
            <DuelResultDetailRow label="Соперник" value={<RhythmSeriesValues label="Соперник" series={match.opponent.rhythm_series??[]}/>}/>
          </div>
        )}
        {(compact || hasMultiplePeriods) && (
          <DuelInventoryUsageSummary
            match={match}
            title={compact ? 'Расход инвентаря' : 'Общий расход инвентаря'}
            label="Общий расход инвентаря"
            compact={compact}
            style={{ marginTop: compact ? 10 : 16 }}
          />
        )}
        {(hasMultiplePeriods || !compact) && (
          <div
            className="duel-result-card__periods"
            style={{
              marginTop: compact ? 12 : 16,
              overflow: 'visible',
            }}
          >
            {hasMultiplePeriods && (
              <div className="section-label" style={{ margin: 0, padding: 0 }}>
                Периоды
              </div>
            )}
            {hasPeriodDetails ? (
              <div
                style={{
                  paddingRight: 2,
                }}
              >
                <DuelResultPeriodComparison
                  key={match.id}
                  match={match}
                  totalPeriods={match.rules.totalPeriods}
                  mePeriods={mePeriods}
                  opponentPeriods={opponentPeriods}
                  opponentName={match.opponent.display_name || 'Соперник'}
                  compact={compact}
                />
              </div>
            ) : (
              <div
                style={{
                  marginTop: 8,
                  borderRadius: 16,
                  padding: '12px 14px',
                  background: 'var(--liquid-inset-bg)',
                  border: '1px solid rgba(255,255,255,0.62)',
                  color: 'var(--liquid-muted)',
                  fontSize: 12,
                  fontWeight: 750,
                  lineHeight: 1.35,
                }}
              >
                {isLoadingDetails
                  ? 'Загружаем статистику периодов...'
                  : 'Подробная статистика периодов пока недоступна.'}
              </div>
            )}
          </div>
        )}
      </div>
      {footer !== undefined && <div className="duel-result-card__footer">{footer}</div>}
    </div>
  );
}

type TournamentResultPreviewVariant =
  | 'duel-win'
  | 'series-win'
  | 'final-win'
  | 'final-loss'
  | 'third-place-win'
  | 'third-place-loss';

export function TournamentResultPreviewScreen(): JSX.Element {
  const location = useLocation();
  const requested = new URLSearchParams(location.search).get('variant');
  const variant: TournamentResultPreviewVariant = [
    'duel-win',
    'series-win',
    'final-win',
    'final-loss',
    'third-place-win',
    'third-place-loss',
  ].includes(requested ?? '')
    ? (requested as TournamentResultPreviewVariant)
    : 'final-win';
  const won = variant.endsWith('win');
  const thirdPlace = variant.startsWith('third-place');
  const final = variant.startsWith('final');
  const ordinaryDuel = variant === 'duel-win';
  const previewTotalPeriods = ordinaryDuel ? 1 : 3;
  const meWins = won ? 2 : 1;
  const opponentWins = won ? 0 : 2;
  const now = new Date().toISOString();
  const participant = (userId: string, displayName: string, goals: number, shots: number) => ({
    user_id: userId,
    display_name: displayName,
    avatar_url: null,
    side: userId === 'preview-me' ? 'challenger' : 'opponent',
    state: 'completed',
    current_period: 3,
    shots_taken: shots,
    goals,
    accuracy: Math.round((goals / shots) * 100),
    active_duration_ms: 274_000,
    active_duration_seconds: 274,
    result_points: 0,
    current_period_shots: 0,
    current_period_goals: 0,
    ready_at: now,
    period_started_at: null,
    period_ends_at: null,
    break_ends_at: null,
    loadout: { items: [], powerScore: 0, powerCap: 100 },
    inventory_report: [],
  });
  const match = {
    id: 'preview-match',
    template_id: null,
    status: 'settled',
    source: ordinaryDuel ? 'challenge' : 'tournament',
    ranked: false,
    season_key: 'preview',
    duel_kind: ordinaryDuel ? 'express' : 'classic',
    home_user_id: 'preview-me',
    venue_role: 'home',
    venue_policy: 'neutral',
    arena: { id: 'preview', title: 'Арена', imageUrl: null },
    starts_at: '2026-09-04T10:00:00.000Z',
    ends_at: '2026-09-04T11:00:00.000Z',
    ready_expires_at: null,
    cooldown_user_id: null,
    cooldown_until: null,
    stake_amount: 0,
    entry_fee_amount: 0,
    bank_amount: 0,
    winner_user_id: won ? 'preview-me' : 'preview-opponent',
    outcome: won ? 'challenger_win' : 'opponent_win',
    settled_reason: 'completed',
    accepted_at: now,
    settled_at: now,
    created_at: now,
    server_now: now,
    period_started_at: null,
    period_ends_at: null,
    break_ends_at: null,
    rules: {
      title: ordinaryDuel ? 'Экспресс' : 'Классика',
      duelKind: ordinaryDuel ? 'express' : 'classic',
      duelVariant: ordinaryDuel ? 'express' : 'classic',
      totalPeriods: previewTotalPeriods,
      shotsPerPeriod: 30,
      winStarReward: 0,
    },
    me: {
      ...participant('preview-me', 'Вы', ordinaryDuel ? 19 : 54, ordinaryDuel ? 28 : 84),
      inventory_report: [
        {
          periodNumber: 1,
          consumed: [
            {
              id: 'preview-stick',
              kind: 'stick',
              title: 'Клюшка Ультимейт Ван',
              charges: 28,
              remainingReserved: 72,
            },
            {
              id: 'preview-skates',
              kind: 'skates',
              title: 'Коньки Профи',
              charges: 4,
              remainingReserved: 46,
            },
          ],
        },
      ],
    },
    opponent: participant(
      'preview-opponent',
      'Александра',
      ordinaryDuel ? 17 : 50,
      ordinaryDuel ? 27 : 82,
    ),
    match_seed: null,
    current_period_shots: 0,
    current_period_goals: 0,
    period_speed_presets: [],
    stick_effects: {},
    recent_periods: [
      {
        period_number: 1,
        shots_taken: 28,
        goals: 19,
        duration_ms: 91_000,
        closed_reason: 'quota',
        ended_at: now,
      },
      ...(!ordinaryDuel
        ? [
            {
              period_number: 2,
              shots_taken: 28,
              goals: 18,
              duration_ms: 89_000,
              closed_reason: 'quota',
              ended_at: now,
            },
            {
              period_number: 3,
              shots_taken: 28,
              goals: 17,
              duration_ms: 94_000,
              closed_reason: 'quota',
              ended_at: now,
            },
          ]
        : []),
    ],
    opponent_recent_periods: [
      {
        period_number: 1,
        shots_taken: 27,
        goals: 17,
        duration_ms: 95_000,
        closed_reason: 'quota',
        ended_at: now,
      },
      ...(!ordinaryDuel
        ? [
            {
              period_number: 2,
              shots_taken: 27,
              goals: 17,
              duration_ms: 92_000,
              closed_reason: 'quota',
              ended_at: now,
            },
            {
              period_number: 3,
              shots_taken: 28,
              goals: 16,
              duration_ms: 96_000,
              closed_reason: 'quota',
              ended_at: now,
            },
          ]
        : []),
    ],
  } as unknown as AmateurDuelMatchState;
  const tournamentAttempt = {
    series: {
      id: 'preview-series',
      kind: thirdPlace ? 'third_place' : 'championship',
      winsRequired: 2,
      myWins: meWins,
      opponentWins,
      higherSeedWins: won ? meWins : opponentWins,
      lowerSeedWins: won ? opponentWins : meWins,
      higherSeedUserId: won ? 'preview-me' : 'preview-opponent',
      lowerSeedUserId: won ? 'preview-opponent' : 'preview-me',
      higherSeed: 2,
      lowerSeed: 7,
      status: 'completed',
      winnerUserId: won ? 'preview-me' : 'preview-opponent',
    },
    tournament: {
      status: final ? 'completed' : 'playoff',
      winnerUserId: final ? (won ? 'preview-me' : 'preview-opponent') : null,
    },
  } as TournamentFixtureAttemptState;
  const variants: Array<[TournamentResultPreviewVariant, string]> = [
    ['duel-win', 'Дуэль: победа'],
    ['series-win', 'Серия: победа'],
    ['final-win', 'Финал: победа'],
    ['final-loss', 'Финал: поражение'],
    ['third-place-win', '3-е место: победа'],
    ['third-place-loss', '3-е место: поражение'],
  ];
  return (
    <div className="modal-backdrop" style={{ position: 'absolute' }}>
      <nav className="tournament-result-preview-switcher" aria-label="Варианты результата">
        {variants.map(([value, label]) => (
          <a
            key={value}
            className={value === variant ? 'is-active' : ''}
            href={`/dev/tournament-result-preview?variant=${value}`}
          >
            {label}
          </a>
        ))}
      </nav>
      <DuelResultCard
        match={match}
        {...(ordinaryDuel ? {} : { tournamentAttempt })}
        footer={
          <>
            <div className="modal-actions">
              <button type="button" className="modal-primary btn btn--cta">
                Понятно
              </button>
            </div>
          </>
        }
      />
    </div>
  );
}

function duelTiebreakerExplanation(
  match: AmateurDuelMatch,
): { label: string; value: string; result: string } | null {
  if (
    match.status !== 'settled' ||
    duelDisplayScore(match.rules.duelKind, match.me) !==
      duelDisplayScore(match.rules.duelKind, match.opponent)
  )
    return null;
  if (match.rules.duelKind === 'rhythm') return null;
  if (match.rules.duelKind === 'marathon')
    return {
      label: 'Среднее время на гол',
      value: `${match.me.average_goal_ms == null ? '—' : formatRecordDuration(match.me.average_goal_ms)} / ${match.opponent.average_goal_ms == null ? '—' : formatRecordDuration(match.opponent.average_goal_ms)}`,
      result:
        match.me.goals === match.opponent.goals
          ? 'Одинаковый результат'
          : 'Решило среднее время на гол',
    };
  if (match.rules.duelKind === 'sniper' && compareDuelAccuracy(match) === 0)
    return {
      label: 'Точность',
      value: `${duelAccuracy(match.me)}% / ${duelAccuracy(match.opponent)}%`,
      result: 'Одинаковый результат',
    };
  if (usesAccuracyTiebreaker(match) && compareDuelAccuracy(match) !== 0) {
    const meAccuracy = duelAccuracy(match.me);
    const opponentAccuracy = duelAccuracy(match.opponent);
    const iAmMoreAccurate = meAccuracy > opponentAccuracy;
    return {
      label: 'Решил процент',
      value: `${meAccuracy}% / ${opponentAccuracy}%`,
      result: iAmMoreAccurate
        ? 'Победа за счёт лучшего процента'
        : 'Поражение из-за процента соперника',
    };
  }
  const meSeconds = Math.round(match.me.active_duration_ms / 1000);
  const opponentSeconds = Math.round(match.opponent.active_duration_ms / 1000);
  const value = `${formatDurationMs(meSeconds * 1000)} / ${formatDurationMs(
    opponentSeconds * 1000,
  )}`;
  if (meSeconds === opponentSeconds) {
    return { label: 'Решило время', value, result: 'Время одинаковое' };
  }
  const diffText = formatTiebreakerDiff(Math.abs(meSeconds - opponentSeconds));
  return {
    label: 'Решило время',
    value,
    result:
      meSeconds < opponentSeconds ? `Вы быстрее на ${diffText}` : `Соперник быстрее на ${diffText}`,
  };
}

function usesAccuracyTiebreaker(match: AmateurDuelMatch): boolean {
  return (
    match.rules.duelKind === 'express' ||
    match.rules.periodRules.every((rule) => rule.mode === 'time_attack')
  );
}

function duelAccuracy(participant: AmateurDuelMatch['me']): number {
  return participant.shots_taken > 0
    ? Math.round((participant.goals / participant.shots_taken) * 100)
    : 0;
}

function compareDuelAccuracy(match: AmateurDuelMatch): number {
  const meShots = Math.max(0, match.me.shots_taken);
  const opponentShots = Math.max(0, match.opponent.shots_taken);
  const left = match.me.goals * (opponentShots === 0 ? 1 : opponentShots);
  const right = match.opponent.goals * (meShots === 0 ? 1 : meShots);
  return Math.sign(left - right);
}

function formatTiebreakerDiff(seconds: number): string {
  if (seconds < 60) return `${seconds} сек`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} мин` : `${minutes} мин ${rest} сек`;
}

function hasDuelPeriodDetails(match: AmateurDuelMatch): match is AmateurDuelMatchState {
  return 'recent_periods' in match && 'opponent_recent_periods' in match;
}

function DuelResultPeriodComparison({
  match,
  totalPeriods,
  mePeriods,
  opponentPeriods,
  opponentName,
  compact = false,
}: {
  match: AmateurDuelMatch;
  totalPeriods: number;
  mePeriods: AmateurDuelPeriodLog[];
  opponentPeriods: AmateurDuelPeriodLog[];
  opponentName: string;
  compact?: boolean;
}): JSX.Element {
  const meByPeriod = new Map(mePeriods.map((period) => [period.period_number, period]));
  const opponentByPeriod = new Map(opponentPeriods.map((period) => [period.period_number, period]));
  const periodNumbers = Array.from({ length: totalPeriods }, (_, index) => index + 1);
  const hasMultiplePeriods = totalPeriods > 1;
  const [openPeriods, setOpenPeriods] = useState<ReadonlySet<number>>(() => new Set());
  const togglePeriod = useCallback((periodNumber: number) => {
    setOpenPeriods((current) => {
      const next = new Set(current);
      if (next.has(periodNumber)) {
        next.delete(periodNumber);
      } else {
        next.add(periodNumber);
      }
      return next;
    });
  }, []);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 6 : 8,
        marginTop: compact ? 6 : 8,
      }}
    >
      {periodNumbers.map((periodNumber) => {
        const mePeriod = meByPeriod.get(periodNumber);
        const opponentPeriod = opponentByPeriod.get(periodNumber);
        const isOpen = openPeriods.has(periodNumber);
        const summary = `${mePeriod?.goals ?? 0}:${opponentPeriod?.goals ?? 0}`;
        const resultTitle = hasMultiplePeriods ? `${periodNumber}-й период` : 'Результаты игры';

        if (compact) {
          const heading = (
            <>
              <strong>{periodNumber}-й период</strong>
              <span>{summary}</span>
            </>
          );

          return (
            <section
              key={periodNumber}
              className="duel-result-compact-period"
              aria-label={`${periodNumber}-й период: ваша статистика и статистика соперника`}
            >
              {hasMultiplePeriods ? (
                <button
                  type="button"
                  className="duel-result-compact-period__toggle"
                  aria-expanded={isOpen}
                  aria-controls={`duel-result-period-${periodNumber}`}
                  onClick={() => togglePeriod(periodNumber)}
                >
                  {heading}
                  <ChevronRight
                    size={15}
                    strokeWidth={2.4}
                    aria-hidden="true"
                    style={{ transform: isOpen ? 'rotate(90deg)' : 'rotate(0deg)' }}
                  />
                </button>
              ) : (
                <div className="duel-result-compact-period__heading">{heading}</div>
              )}
              {isOpen && (
                <div id={`duel-result-period-${periodNumber}`}>
                  <DuelResultCompactStatsTable
                    label={`${periodNumber}-й период`}
                    me={
                      mePeriod
                        ? {
                            goals: mePeriod.goals,
                            shots: mePeriod.shots_taken,
                            durationMs: mePeriod.duration_ms,
                          }
                        : null
                    }
                    opponentName={opponentName}
                    opponent={
                      opponentPeriod
                        ? {
                            goals: opponentPeriod.goals,
                            shots: opponentPeriod.shots_taken,
                            durationMs: opponentPeriod.duration_ms,
                          }
                        : null
                    }
                  />
                  {hasMultiplePeriods && (
                    <DuelInventoryUsageSummary
                      match={match}
                      periodNumber={periodNumber}
                      title="Расход за период"
                      label={`${periodNumber}-й период: расход инвентаря`}
                      compact
                      style={{ marginTop: 7 }}
                    />
                  )}
                </div>
              )}
            </section>
          );
        }

        return (
          <div
            key={periodNumber}
            aria-label={`${periodNumber}-й период: ваша статистика и статистика соперника`}
            style={{
              borderRadius: 16,
              padding: 10,
              background: 'var(--liquid-inset-bg)',
              border: '1px solid rgba(255,255,255,0.62)',
            }}
          >
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`duel-result-period-${periodNumber}`}
              onClick={() => togglePeriod(periodNumber)}
              style={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto auto',
                gap: 8,
                alignItems: 'center',
                padding: 0,
                border: 0,
                background: 'transparent',
                color: 'var(--ink)',
                textAlign: 'left',
                font: 'inherit',
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  minWidth: 0,
                  fontSize: 12,
                  fontWeight: 950,
                  lineHeight: 1.1,
                }}
              >
                {resultTitle}
              </span>
              <span
                style={{
                  borderRadius: 999,
                  padding: '5px 9px',
                  background: 'var(--liquid-inset-bg)',
                  border: '1px solid rgba(255,255,255,0.62)',
                  color: 'var(--ink)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  fontWeight: 850,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {summary}
              </span>
              <ChevronRight
                size={16}
                strokeWidth={2.4}
                aria-hidden="true"
                style={{
                  color: 'var(--liquid-muted)',
                  transform: isOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                  transition: 'transform 140ms ease',
                }}
              />
            </button>
            {isOpen && (
              <div
                id={`duel-result-period-${periodNumber}`}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                  marginTop: 10,
                }}
              >
                <DuelResultParticipantPeriodStats title="Вы" period={mePeriod} />
                <DuelResultParticipantPeriodStats title={opponentName} period={opponentPeriod} />
                <DuelInventoryUsageSummary
                  match={match}
                  {...(hasMultiplePeriods ? { periodNumber } : {})}
                  title={hasMultiplePeriods ? 'Расход за период' : 'Расход за игру'}
                  label={
                    hasMultiplePeriods
                      ? `${periodNumber}-й период: расход инвентаря`
                      : 'Результаты игры: расход инвентаря'
                  }
                  compact
                  style={{ gridColumn: '1 / -1' }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface DuelResultCompactStats {
  goals: number;
  shots: number;
  durationMs: number;
}

export function DuelResultCompactStatsTable({
  label,
  me,
  meLabel = 'Вы',
  opponentName,
  opponent,
}: {
  label: string;
  meLabel?: string;
  me: DuelResultCompactStats | null;
  opponentName: string;
  opponent: DuelResultCompactStats | null;
}): JSX.Element {
  return (
    <table className="duel-result-compact-period__table" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Игрок</th>
          <th scope="col">Голы</th>
          <th scope="col">Броски</th>
          <th scope="col">%</th>
          <th scope="col">Время</th>
        </tr>
      </thead>
      <tbody>
        <DuelResultCompactStatsRow title={meLabel} stats={me} />
        <DuelResultCompactStatsRow title={opponentName} stats={opponent} />
      </tbody>
    </table>
  );
}

function DuelResultCompactStatsRow({
  title,
  stats,
}: {
  title: string;
  stats: DuelResultCompactStats | null;
}): JSX.Element {
  return (
    <tr>
      <th scope="row" title={title}>
        {title}
      </th>
      <td>{stats ? stats.goals : '—'}</td>
      <td>{stats ? stats.shots : '—'}</td>
      <td>{stats ? formatGoalRate(stats.goals, stats.shots) : '—'}</td>
      <td>{stats ? formatDurationMs(stats.durationMs) : '—'}</td>
    </tr>
  );
}

function DuelResultParticipantPeriodStats({
  title,
  period,
}: {
  title: string;
  period: AmateurDuelPeriodLog | undefined;
}): JSX.Element {
  const goals = period?.goals ?? 0;
  const shots = period?.shots_taken ?? 0;
  const muted = period === undefined;
  return (
    <div
      style={{
        minWidth: 0,
        borderRadius: 14,
        padding: '9px 8px',
        background: muted ? 'var(--liquid-inset-bg)' : 'var(--liquid-inset-bg)',
        border: '1px solid rgba(255,255,255,0.62)',
      }}
    >
      <div
        style={{
          color: muted ? 'var(--liquid-muted)' : 'var(--liquid-muted)',
          fontSize: 9,
          fontWeight: 950,
          lineHeight: 1.1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
        }}
      >
        {title}
      </div>
      <div
        style={{
          marginTop: 7,
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '6px 8px',
          color: muted ? 'var(--liquid-muted)' : 'var(--ink)',
          fontSize: 11,
          fontWeight: 850,
        }}
      >
        <DuelResultTinyStat label="Голы" value={period ? String(goals) : '—'} />
        <DuelResultTinyStat label="Броски" value={period ? String(shots) : '—'} />
        <DuelResultTinyStat label="Процент" value={period ? formatGoalRate(goals, shots) : '—'} />
        <DuelResultTinyStat
          label="Время"
          value={period ? formatDurationMs(period.duration_ms) : '—'}
        />
      </div>
    </div>
  );
}

function DuelResultTinyStat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          color: 'var(--liquid-muted)',
          fontSize: 8,
          fontWeight: 900,
          lineHeight: 1,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
        }}
      >
        {label}
      </div>
      <div
        style={{
          marginTop: 4,
          fontFamily: 'var(--font-mono)',
          fontSize: label === 'Время' ? 10 : 12,
          fontWeight: 850,
          lineHeight: 1,
          fontVariantNumeric: 'tabular-nums',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
      </div>
    </div>
  );
}

export function DuelResultCompactFact({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="duel-result-card__compact-fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function RhythmSeriesValues({series,label}: {series:readonly number[];label:string}): JSX.Element {
  const counts = new Map<number,number>();
  for (const length of series) counts.set(length,(counts.get(length)??0)+1);
  const groups = [...counts].sort(([a],[b])=>b-a);
  return (
    <span role="list" aria-label={label} style={{display:'flex',flexWrap:'wrap',gap:'4px 12px'}}>
      {groups.length === 0 ? '—' : groups.map(([length,count])=>(
        <span role="listitem" key={length} style={{display:'inline-flex',alignItems:'baseline',gap:3,whiteSpace:'nowrap'}}>
          <span>{length}</span>
          <span style={{fontSize:10,fontWeight:650}}>×{count}</span>
        </span>
      ))}
    </span>
  );
}

function DuelResultDetailRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: 'star';
}): JSX.Element {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '108px minmax(0, 1fr)',
        gap: 10,
        alignItems: 'baseline',
        color: 'var(--ink)',
        fontSize: 13,
        fontWeight: 850,
      }}
    >
      <span
        style={{
          color: 'var(--muted)',
          fontSize: 10,
          fontWeight: 900,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
        }}
      >
        {label === 'Среднее время на гол' ? (
          <><span style={{ whiteSpace: 'nowrap' }}>Среднее время</span><br />на гол</>
        ) : label}
      </span>
      <span
        style={{
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          color: tone ? rewardColor(tone) : undefined,
        }}
      >
        {value}
      </span>
    </div>
  );
}

function DuelRulesPanel({ match }: { match: AmateurDuelMatch }): JSX.Element {
  const artwork = DUEL_KIND_ARTWORK_IMAGES[match.rules.duelKind];
  const chips = [
    formatRuCount(match.rules.totalPeriods, 'период', 'периода', 'периодов'),
    ...match.rules.periodRules.flatMap((rule) => {
      const prefix = match.rules.totalPeriods > 1 ? `${rule.periodNumber}П: ` : '';
      return [`${prefix}${duelPeriodDurationText(rule)}`, duelPeriodModeText(rule)];
    }),
    ...(match.rules.breakDurationMs > 0
      ? [`перерыв ${formatMs(match.rules.breakDurationMs)}`]
      : []),
  ];

  return (
    <div
      className="glass"
      style={{
        borderRadius: 18,
        padding: 12,
        display: 'grid',
        gridTemplateColumns: '72px minmax(0, 1fr)',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <img
        src={artwork}
        alt=""
        style={{
          width: 72,
          height: 72,
          borderRadius: 16,
          objectFit: 'cover',
          border: '1px solid rgba(255,255,255,0.8)',
          boxShadow: '0 12px 22px rgba(15,23,42,0.14)',
        }}
      />
      <div style={{ display: 'flex', minWidth: 0, flexDirection: 'column', gap: 10 }}>
        <div
          style={{
            color: 'var(--ink)',
            fontSize: 18,
            fontWeight: 950,
            lineHeight: 1.05,
          }}
        >
          {duelFormatLabel(match.rules)}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {chips.map((chip, index) => (
            <span
              key={`${index}-${chip}`}
              className="pill"
              style={{
                fontSize: 11,
                padding: '7px 10px',
                letterSpacing: '0',
                textTransform: 'none',
                whiteSpace: 'normal',
                lineHeight: 1.1,
              }}
            >
              {chip}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DuelOpponentPanel({ match }: { match: AmateurDuelMatch }): JSX.Element {
  const opponentStatus = duelOpponentStatus(match);
  const opponentName = splitOpponentName(match.opponent.display_name);
  return (
    <div
      className="glass"
      style={{
        borderRadius: 18,
        padding: 12,
        display: 'grid',
        gridTemplateColumns: '48px minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <UserAvatar
        avatarUrl={match.opponent.avatar_url}
        name={match.opponent.display_name}
        size={48}
        fontSize={17}
        style={{
          border: '1px solid rgba(255,255,255,0.78)',
          boxShadow: '0 10px 18px rgba(15,23,42,0.16)',
        }}
      />
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            color: 'var(--ink)',
            fontSize: 18,
            fontWeight: 950,
            lineHeight: 1.05,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {opponentName.first}
        </div>
        {opponentName.second && (
          <div
            style={{
              marginTop: 3,
              color: 'var(--ink)',
              fontSize: 18,
              fontWeight: 950,
              lineHeight: 1.05,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {opponentName.second}
          </div>
        )}
      </div>
      <div
        aria-label={`Статус соперника: ${opponentStatus.label}`}
        style={{
          borderRadius: 999,
          padding: '7px 10px 7px 8px',
          background: 'var(--liquid-inset-bg)',
          color: 'var(--ink)',
          fontSize: 11,
          fontWeight: 900,
          whiteSpace: 'nowrap',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            background: opponentStatus.color,
            boxShadow: `0 0 0 3px ${opponentStatus.glow}, 0 0 10px ${opponentStatus.glow}`,
            flexShrink: 0,
          }}
        />
        {opponentStatus.label}
      </div>
    </div>
  );
}

function splitOpponentName(displayName: string): { first: string; second: string } {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { first: 'Игрок', second: '' };
  }
  const [first, ...rest] = parts;
  return { first: first ?? 'Игрок', second: rest.join(' ') };
}

function duelOpponentStatus(match: AmateurDuelMatch): {
  label: string;
  color: string;
  glow: string;
} {
  const participant = match.opponent;
  if (match.status === 'invited') {
    return {
      label: match.me.side === 'challenger' ? 'ждём ответа' : 'ждёт ответ',
      color: '#f59e0b',
      glow: 'rgba(245, 158, 11, 0.2)',
    };
  }
  if (participant.state === 'period_active') {
    return {
      label: `играет ${participant.current_period}П`,
      color: '#0ea5e9',
      glow: 'rgba(14, 165, 233, 0.2)',
    };
  }
  if (participant.state === 'break_active') {
    return { label: 'перерыв', color: 'var(--liquid-muted)', glow: 'rgba(100, 116, 139, 0.18)' };
  }
  if (participant.state === 'completed') {
    return { label: 'завершил', color: '#6366f1', glow: 'rgba(99, 102, 241, 0.2)' };
  }
  if (participant.state === 'forfeit') {
    return { label: 'не завершил', color: '#ef4444', glow: 'rgba(239, 68, 68, 0.18)' };
  }
  if (participant.state === 'ready') {
    return { label: 'готов', color: '#22c55e', glow: 'rgba(34, 197, 94, 0.18)' };
  }
  if (participant.state === 'accepted') {
    return { label: 'готов к периоду', color: '#22c55e', glow: 'rgba(34, 197, 94, 0.18)' };
  }
  if (participant.state === 'loadout_pending') {
    return { label: 'выбирает', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.2)' };
  }
  if (participant.state === 'invited') {
    return { label: 'ждёт ответ', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.2)' };
  }
  return { label: 'ожидает', color: '#f59e0b', glow: 'rgba(245, 158, 11, 0.2)' };
}

export function duelScoreboardOpponent(match: AmateurDuelMatch): ScoreBoardOpponent {
  const opponent = match.opponent;
  const activeTime = opponent.active_duration_ms > 0 ? formatMs(opponent.active_duration_ms) : null;
  const opponentRule = duelParticipantPeriodRule(match, opponent);
  const shotsLabel =
    opponent.state === 'period_active' &&
    opponentRule.mode === 'quota' &&
    opponentRule.shotsLimit !== null
      ? `${String(opponent.shots_taken).padStart(2, '0')}/${String(
          duelCumulativeShotsLimit(match, opponent),
        ).padStart(2, '0')}`
      : undefined;
  const time =
    opponent.state === 'period_active'
      ? `играет ${opponent.current_period}/${match.rules.totalPeriods}`
      : opponent.state === 'break_active'
        ? (activeTime ?? 'перерыв')
        : opponent.state === 'completed'
          ? (activeTime ?? 'финиш')
          : opponent.state === 'forfeit'
            ? 'время'
            : opponent.state === 'ready' || opponent.state === 'accepted'
              ? 'готов'
              : opponent.state === 'loadout_pending'
                ? 'выбор'
                : 'ждёт';
  const timeTone =
    opponent.state === 'forfeit'
      ? 'danger'
      : opponent.state === 'period_active'
        ? 'active'
        : 'muted';

  return {
    name: opponent.display_name || 'Соперник',
    avatarUrl: opponent.avatar_url,
    goals: duelDisplayScore(match.rules.duelKind, opponent),
    scoreSeparator: match.rules.duelKind === 'sniper' ? '\u2009:\u2009' : ':',
    ...(['sniper','marathon', 'rhythm'].includes(match.rules.duelKind) ? {scoreColumnWeight:2} : {}),
    shots: opponent.shots_taken,
    shotsLabel,
    time,
    timeTone,
  };
}

const DUEL_INVENTORY_BADGE_STYLE: CSSProperties = {
  position: 'absolute',
  left: '50%',
  bottom: -18,
  width: 46,
  height: 16,
  boxSizing: 'border-box',
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#16233b',
  fontFamily: 'var(--font-ui)',
  fontSize: 9.5,
  fontWeight: 800,
  lineHeight: 1,
  letterSpacing: 0,
  whiteSpace: 'nowrap',
  textShadow: '0 1px 0 rgba(255,255,255,0.92), 0 0 6px rgba(255,255,255,0.78)',
  background: 'transparent',
  padding: 0,
  zIndex: 2,
};

const DUEL_EQUIPMENT_META: Record<InventoryEquipmentKind, { title: string; empty: string }> = {
  stick: { title: 'Клюшка', empty: 'Без клюшки' },
  skates: { title: 'Коньки', empty: 'Без коньков' },
  nutrition: { title: 'Питание', empty: 'Без питания' },
};

function duelEquipmentIdFor(
  inventory: InventoryState | undefined,
  kind: InventoryEquipmentKind,
): string | null {
  if (!inventory?.equipped) return null;
  if (kind === 'stick') return inventory.equipped.stickItemId;
  if (kind === 'skates') return inventory.equipped.skatesItemId;
  return inventory.equipped.nutritionItemId;
}

function isDuelRequiredEquipment(kind: InventoryEquipmentKind): boolean {
  return kind === 'stick' || kind === 'skates';
}

function duelBaseEquipmentTitle(kind: InventoryEquipmentKind): string {
  if (kind === 'stick') return 'Обычная клюшка';
  if (kind === 'skates') return 'Обычные коньки';
  return 'Без питания';
}

function duelBaseEquipmentDrawback(kind: InventoryEquipmentKind): string {
  if (kind === 'stick') return 'Шайба будет лететь медленно';
  if (kind === 'skates') return 'Возможны спотыкания';
  return 'Игрок будет уставать';
}

function duelInventoryStockLabel(item: AmateurDuelInventoryAvailabilityItem): string {
  if (item.chargesAvailable <= 0) return 'Нет запаса';
  return `Осталось ${formatInventoryResourceAmount(item.kind, item.chargesAvailable, item.resourceUnit)}`;
}

function duelEquipmentModalCopy(kind: InventoryEquipmentKind): string {
  if (kind === 'stick') {
    return 'Выберите клюшку, с которой будете начинать матчи. Перед стартом игры выбор можно изменить';
  }
  return 'Выберите предмет для этого слота.';
}

function duelEquipmentStockLineStyle(): CSSProperties {
  return {
    display: 'inline-block',
    marginTop: 3,
    color: 'var(--liquid-muted)',
    fontSize: 12,
    fontWeight: 920,
    lineHeight: 1.15,
  };
}

function duelEquipmentPointLabel(value: number): string {
  const normalized = Math.max(0, Math.trunc(value));
  const mod10 = normalized % 10;
  const mod100 = normalized % 100;
  const noun =
    mod10 === 1 && mod100 !== 11
      ? 'пункт'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'пункта'
        : 'пунктов';
  return `${normalized} ${noun}`;
}

export function duelEquipmentEffectLabel(
  kind: InventoryEquipmentKind,
  powerScore: number | undefined,
  resourceAmount?: number,
  resourceUnit?:
    | AmateurDuelLoadoutItem['resourceUnit']
    | AmateurDuelInventoryAvailabilityItem['resourceUnit'],
): string {
  if (kind === 'skates') {
    return resourceAmount !== undefined && resourceAmount > 0
      ? 'Защищают от спотыканий'
      : 'Возможны спотыкания';
  }
  if (kind === 'nutrition') {
    return resourceAmount !== undefined && resourceAmount > 0
      ? `Запас энергии: ${formatInventoryBadgeAmount(kind, resourceAmount, resourceUnit)}`
      : 'Без дополнительной энергии';
  }
  const score = Math.max(0, Math.trunc(powerScore ?? 0));
  if (score <= 0) {
    if (kind === 'stick') return 'Базовая скорость полёта шайбы';
  }
  if (kind === 'stick') return `Ускоряет полёт шайбы на ${duelEquipmentPointLabel(score)}`;
  return 'Базовая скорость полёта шайбы';
}

export function duelInventoryBadgeLabel(
  kind: InventoryEquipmentKind,
  remaining: number,
  resourceUnit?:
    | AmateurDuelLoadoutItem['resourceUnit']
    | AmateurDuelInventoryAvailabilityItem['resourceUnit'],
): string | null {
  const normalized = Math.max(0, Math.floor(remaining));
  if (normalized <= 0) return null;
  return formatInventoryBadgeAmount(kind, normalized, resourceUnit);
}

export function isDuelInventoryLow(
  kind: InventoryEquipmentKind,
  remaining: number,
  lowStockThreshold?: number,
): boolean {
  const threshold = Math.max(0, Math.floor(lowStockThreshold ?? (kind === 'stick' ? 10 : 0)));
  return threshold > 0 && remaining > 0 && remaining <= threshold;
}

function duelStartPeriodLoadoutSelection(
  changes: AmateurDuelLoadoutSelection,
): AmateurDuelLoadoutSelection | undefined {
  return Object.keys(changes).length > 0 ? changes : undefined;
}

function duelLoadoutSelectionFromMatch(match: AmateurDuelMatch): AmateurDuelLoadoutSelection {
  return {
    stick: match.me.loadout.items.find((item) => item.kind === 'stick')?.id ?? null,
    skates: match.me.loadout.items.find((item) => item.kind === 'skates')?.id ?? null,
    nutrition: match.me.loadout.items.find((item) => item.kind === 'nutrition')?.id ?? null,
  };
}

function duelEquipmentDisplayTitle(item: Pick<InventoryItem, 'kind' | 'rarity' | 'title'>): string {
  const normalized = item.title.trim().toLowerCase();
  const isGenericTitle = new Set(['клюшка', 'клюшки', 'коньки', 'питание', 'энергия']).has(
    normalized,
  );
  if (!isGenericTitle) return item.title;

  const tier = item.rarity === 'legendary' || item.rarity === 'epic' ? 'gold' : item.rarity;
  if (item.kind === 'stick') {
    if (tier === 'gold') return 'Золотая клюшка';
    if (tier === 'rare') return 'Серебряная клюшка';
    return 'Бронзовая клюшка';
  }
  if (item.kind === 'skates') {
    if (tier === 'gold') return 'Золотые коньки';
    if (tier === 'rare') return 'Серебряные коньки';
    return 'Бронзовые коньки';
  }
  if (tier === 'gold') return 'Золотое питание';
  if (tier === 'rare') return 'Серебряное питание';
  return 'Бронзовое питание';
}

function availableDuelItemsForKind(
  match: AmateurDuelMatch,
  kind: InventoryEquipmentKind,
): AmateurDuelInventoryAvailabilityItem[] {
  return (match.me.inventory_available ?? []).filter(
    (item) => item.kind === kind && item.chargesAvailable > 0,
  );
}

function selectedDuelAvailabilityItem(
  match: AmateurDuelMatch,
  kind: InventoryEquipmentKind,
  selectedId: string | null | undefined,
): AmateurDuelInventoryAvailabilityItem | null {
  if (!selectedId) return null;
  return availableDuelItemsForKind(match, kind).find((item) => item.id === selectedId) ?? null;
}

function DuelRinkLoadoutHud({
  match,
  selectedLoadout,
  locked,
  onSelectKind,
}: {
  match: AmateurDuelMatch;
  selectedLoadout: AmateurDuelLoadoutSelection;
  locked: boolean;
  onSelectKind: (kind: InventoryEquipmentKind) => void;
}): JSX.Element {
  return (
    <div
      aria-label="Выбор инвентаря"
      style={{
        display: 'flex',
        gap: 9,
        pointerEvents: locked ? 'none' : 'auto',
      }}
    >
      {DUEL_INVENTORY_SLOTS.map((slot) => {
        const selectedId = selectedLoadout[slot.kind] ?? null;
        const item = selectedDuelAvailabilityItem(match, slot.kind, selectedId);
        const hasBase = isDuelRequiredEquipment(slot.kind);
        const hasVisibleEquipment = item !== null || hasBase;
        const canOpen = !locked;
        const inventoryBadge = item
          ? duelInventoryBadgeLabel(item.kind, item.chargesAvailable, item.resourceUnit)
          : null;
        const inventoryLow =
          item !== null &&
          isDuelInventoryLow(slot.kind, item.chargesAvailable, item.lowStockThreshold);
        const title = item ? duelEquipmentDisplayTitle(item) : duelBaseEquipmentTitle(slot.kind);
        const status = item
          ? formatInventoryResourceAmount(item.kind, item.chargesAvailable, item.resourceUnit)
          : hasBase
            ? 'базовый предмет'
            : 'не выбрано';
        return (
          <button
            key={slot.kind}
            type="button"
            aria-label={`${slot.label}: ${title}. ${status}`}
            className={inventoryLow ? 'inventory-icon-pulse' : undefined}
            disabled={!canOpen}
            onClick={() => onSelectKind(slot.kind)}
            style={{
              position: 'relative',
              width: 31,
              flexShrink: 0,
              height: 31,
              borderRadius: 999,
              overflow: 'visible',
              padding: 0,
              display: 'block',
              ...DUEL_INVENTORY_ICON_GLASS_STYLE,
              opacity: hasVisibleEquipment ? 1 : 0.48,
              cursor: canOpen ? 'pointer' : 'default',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <EquipmentArt src={item ? artworkForInventoryItem(item) : placeholderArtworkForKind(slot.kind)} tier={equipmentTier(item)} size={31} />
            {inventoryBadge && (
              <FittedHudLabel aria-hidden="true" style={DUEL_INVENTORY_BADGE_STYLE}>
                {inventoryBadge}
              </FittedHudLabel>
            )}
          </button>
        );
      })}
    </div>
  );
}

function EmptyRinkInventoryShopAction({
  kind,
  onClose,
}: {
  kind: InventoryEquipmentKind;
  onClose: () => void;
}): JSX.Element {
  const navigate = useNavigate();
  return (
    <div className="modal-actions">
      <button
        type="button"
        className="modal-primary btn btn--cta"
        onClick={() => {
          onClose();
          navigate(`/inventory?category=${kind}`);
        }}
      >
        Перейти в магазин
      </button>
    </div>
  );
}

function DuelRinkLoadoutModal({
  kind,
  match,
  selectedId,
  onClose,
  onSelect,
}: {
  kind: InventoryEquipmentKind;
  match: AmateurDuelMatch;
  selectedId: string | null;
  onClose: () => void;
  onSelect: (itemId: string | null) => void;
}): JSX.Element {
  const meta = DUEL_EQUIPMENT_META[kind];
  const items = availableDuelItemsForKind(match, kind);
  const canUseBase = true;

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 420 }}>
      <section
        role="dialog"
        aria-label={meta.title}
        className="modal-card"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(430px, calc(100vw - 28px))',
          maxHeight: 'calc(100dvh - 112px - var(--app-safe-top) - var(--app-safe-bottom))',
          display: 'grid',
          gridTemplateRows: items.length === 0 ? 'auto minmax(0, 1fr) auto' : 'auto minmax(0, 1fr)',
          gap: 10,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="modal-title">{meta.title}</div>
            <div className="modal-copy">{duelEquipmentModalCopy(kind)}</div>
          </div>
          <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div
          className="no-scrollbar"
          style={{
            minHeight: 0,
            maxHeight: 'min(54dvh, 430px)',
            overflowY: 'auto',
            display: 'grid',
            gap: 8,
            paddingRight: 2,
          }}
        >
          {canUseBase && (
            <button
              type="button"
              className={`glass duel-equipment-option${selectedId === null ? ' duel-equipment-option--selected' : ''}`}
              aria-pressed={selectedId === null}
              onClick={() => onSelect(null)}
              style={{
                minHeight: 78,
                borderRadius: 16,
                padding: 10,
                display: 'grid',
                gridTemplateColumns: '56px minmax(0, 1fr) 22px',
                alignItems: 'center',
                gap: 10,
                textAlign: 'left',
              }}
            >
              <EquipmentArt src={placeholderArtworkForKind(kind)} />
              <span style={{ minWidth: 0, display: 'grid', gap: 5 }}>
                <span style={{ minWidth: 0, fontSize: 15, fontWeight: 950, lineHeight: 1.12 }}>
                  {duelBaseEquipmentTitle(kind)}
                </span>
                <span
                  style={{
                    display: 'block',
                    color: 'var(--muted)',
                    fontSize: 12,
                    fontWeight: 760,
                    lineHeight: 1.25,
                  }}
                >
                  {duelEquipmentEffectLabel(kind, 0)}
                </span>
              </span>
              <DuelEquipmentSelectionRadio selected={selectedId === null} />
            </button>
          )}
          {items.map((item) => {
            const selected = item.id === selectedId;
            return (
              <button
                key={item.id}
                type="button"
                className={`glass duel-equipment-option${selected ? ' duel-equipment-option--selected' : ''}`}
                aria-pressed={selected}
                onClick={() => onSelect(item.id)}
                style={{
                  minHeight: 78,
                  borderRadius: 16,
                  padding: 10,
                  display: 'grid',
                  gridTemplateColumns: '56px minmax(0, 1fr) 22px',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                }}
              >
                <EquipmentArt src={artworkForInventoryItem(item)} tier={equipmentTier(item)} />
                <span style={{ minWidth: 0, display: 'grid', gap: 5 }}>
                  <span
                    style={{
                      minWidth: 0,
                      display: 'block',
                      fontSize: 15,
                      fontWeight: 950,
                      lineHeight: 1.12,
                      overflowWrap: 'break-word',
                    }}
                  >
                    {duelEquipmentDisplayTitle(item)}
                  </span>
                  <span
                    style={{
                      display: 'grid',
                      gap: 2,
                      color: 'var(--muted)',
                      fontSize: 12,
                      fontWeight: 760,
                      lineHeight: 1.25,
                    }}
                  >
                    <span>
                      {duelEquipmentEffectLabel(
                        kind,
                        item.powerScore,
                        item.chargesAvailable,
                        item.resourceUnit,
                      )}
                    </span>
                    <span style={duelEquipmentStockLineStyle()}>
                      {duelInventoryStockLabel(item)}
                    </span>
                  </span>
                </span>
                <DuelEquipmentSelectionRadio selected={selected} />
              </button>
            );
          })}
        </div>
        {items.length === 0 && <EmptyRinkInventoryShopAction kind={kind} onClose={onClose} />}
      </section>
    </div>
  );
}

function duelConditionLoadout(match: AmateurDuelMatch): DuelInventoryLoadoutSnapshot {
  const periodNumber = Math.max(1, match.me.current_period);
  const stick = match.me.loadout.items.find((item) => item.kind === 'stick');
  const skates = match.me.loadout.items.find((item) => item.kind === 'skates');
  const nutrition = match.me.loadout.items.find((item) => item.kind === 'nutrition');
  const toConditionItem = (
    item: typeof stick,
    resourceAvailable: number,
  ): DuelInventoryLoadoutSnapshot['stick'] => {
    if (!item || item.resourceUnit === undefined) return null;
    const resourceUnit =
      item.kind === 'stick' && item.resourceUnit === 'period' ? 'shot' : item.resourceUnit;
    if (resourceUnit === 'period') return null;
    return {
      id: item.id,
      title: item.title,
      resourceUnit,
      resourceAvailable: Math.max(0, resourceAvailable),
      effectPuckSpeedPoints: item.effectPuckSpeedPoints ?? 0,
      timing: item.timing ?? DEFAULT_DUEL_INVENTORY_TIMING,
    };
  };
  const stickConsumed = stick ? duelConsumedForItem(match, stick.id) : 0;
  const skatesConsumedBeforePeriod = skates
    ? duelConsumedBeforePeriodItem(match, periodNumber, skates.id)
    : 0;
  const nutritionConsumedBeforePeriod = nutrition
    ? duelConsumedBeforePeriodItem(match, periodNumber, nutrition.id)
    : 0;
  return {
    stick: toConditionItem(stick, (stick?.resourceAvailable ?? 0) - stickConsumed),
    skates: toConditionItem(skates, (skates?.resourceAvailable ?? 0) - skatesConsumedBeforePeriod),
    nutrition: toConditionItem(
      nutrition,
      (nutrition?.resourceAvailable ?? 0) - nutritionConsumedBeforePeriod,
    ),
    fallbackSkatesTiming: match.rules.noInventoryTiming?.skates ?? DEFAULT_DUEL_INVENTORY_TIMING,
    fallbackNutritionTiming:
      match.rules.noInventoryTiming?.nutrition ?? DEFAULT_DUEL_INVENTORY_TIMING,
  };
}

function mergeRhythmFlightPauses(...groups: readonly (readonly {tapTime:number;flightMs:number}[])[]) {
  const result:Array<{tapTime:number;flightMs:number}>=[];
  for(const group of groups) for(const pause of group)
    if(!result.some(previous=>Math.abs(previous.tapTime-pause.tapTime)<0.01)) result.push(pause);
  return result.sort((a,b)=>a.tapTime-b.tapTime);
}

function rhythmMovementInputForMatch(match: AmateurDuelMatchState) {
  const base=periodSpeedPresetFor(1,match.rules.periodSpeedPresets);
  const effective=periodSpeedPresetFor(1,match.period_speed_presets);
  return {seed:match.match_seed!,userId:match.me.user_id,periodNumber:1,
    elapsedMs:0,movementDistancePx:0,baseLaneWidthPx:SHOOTER_AMPLITUDE*2,
    baselineShooterSpeed:base.shooterFrequency,currentShooterSpeed:effective.shooterFrequency,loadout:{...duelConditionLoadout(match),stick:null}};
}

function createDuelConditionForMatch(
  match: AmateurDuelMatchState,
): (
  elapsedMs: number,
  speeds: SpeedOverrides,
  reusable?: DuelPlayerCondition,
) => DuelPlayerCondition | null {
  if (!match.match_seed) return () => null;
  const basePreset = periodSpeedPresetFor(match.me.current_period, match.rules.periodSpeedPresets);
  const loadout = duelConditionLoadout(match);
  const movementTiming = loadout.fallbackSkatesTiming ?? DEFAULT_DUEL_INVENTORY_TIMING;
  const staticInput = {
    seed: match.match_seed,
    userId: match.me.user_id,
    periodNumber: match.me.current_period,
  };
  const stumbleRandomness = createDuelStumbleRandomness(staticInput, movementTiming);
  const conditionInput: DuelPlayerConditionInput = {
    ...staticInput,
    elapsedMs: 0,
    movementDistancePx: 0,
    baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
    baselineShooterSpeed: basePreset.shooterFrequency,
    currentShooterSpeed: basePreset.shooterFrequency,
    loadout,
    stumbleRandomness,
  };
  return (elapsedMs, speeds, reusable) => {
    conditionInput.elapsedMs = Math.max(0, elapsedMs);
    conditionInput.movementDistancePx = movementDistancePxForElapsed(elapsedMs, speeds.shooterFreq);
    conditionInput.currentShooterSpeed = speeds.shooterFreq;
    const periodElapsedMs = (match.me.clock?.periodElapsedMs ?? elapsedMs) +
      (match.me.clock ? Math.max(0, duelMatchNowMs(match, Date.now()) - timestampMs(match.server_now)) : 0);
    return getTimedDuelPlayerCondition(conditionInput, match.rules.marathonSpeedStages, periodElapsedMs, reusable);
  };
}

export function DuelInventoryMiniHud({
  match,
  liveCondition,
  shooterElapsedMs = match.me.shooter_elapsed_ms,
  onSelectKind,
}: {
  match: AmateurDuelMatch;
  liveCondition?: DuelPlayerCondition | null;
  shooterElapsedMs?: number | undefined;
  onSelectKind?: (kind: InventoryEquipmentKind) => void;
}): JSX.Element | null {
  const availableItems = match.me.inventory_available ?? [];
  const skating = match.me.classic && shooterElapsedMs !== undefined
    ? classicCondition(match.me.classic, shooterElapsedMs)
    : liveCondition;

  return (
    <div
      aria-label="Инвентарь дуэли"
      style={{
        display: 'flex',
        justifyContent: 'flex-start',
        gap: 9,
        pointerEvents: onSelectKind ? 'auto' : 'none',
      }}
    >
      {DUEL_INVENTORY_SLOTS.map((slot) => {
        const selectedItem = match.me.loadout.items.find((cur) => cur.kind === slot.kind);
        const selectedRemaining = selectedItem
          ? duelInventoryItemRemaining(match, selectedItem, slot.kind === 'skates' ? skating : liveCondition)
          : 0;
        const item =
          selectedItem && !(slot.kind === 'stick' && selectedRemaining <= 0)
            ? selectedItem
            : undefined;
        const available = availableItems.find(
          (cur) => cur.kind === slot.kind && cur.chargesAvailable > 0,
        );
        const artwork = item
          ? artworkForInventoryItem(item)
          : available
            ? artworkForInventoryItem(available)
            : placeholderArtworkForKind(slot.kind);
        const remainingCharges = item ? selectedRemaining : 0;
        const inventoryBadge = item
          ? duelInventoryBadgeLabel(item.kind, remainingCharges, item.resourceUnit)
          : null;
        const inventoryLow =
          item !== undefined &&
          isDuelInventoryLow(slot.kind, remainingCharges, item.lowStockThreshold);
        const statusText = item
          ? formatInventoryResourceAmount(item.kind, remainingCharges, item.resourceUnit)
          : available
            ? 'не выбрано'
            : slot.kind === 'nutrition'
              ? 'нет'
              : 'обычный';
        const interactive = slot.kind === 'stick' && Boolean(onSelectKind);

        return (
          <button
            key={slot.kind}
            type="button"
            aria-label={`${slot.label}: ${statusText}`}
            disabled={!interactive}
            onClick={() => onSelectKind?.(slot.kind)}
            className={inventoryLow ? 'inventory-icon-pulse' : undefined}
            style={{
              appearance: 'none',
              padding: 0,
              position: 'relative',
              width: 31,
              flexShrink: 0,
              height: 31,
              borderRadius: 999,
              overflow: 'visible',
              display: 'block',
              cursor: interactive ? 'pointer' : 'default',
              ...DUEL_INVENTORY_ICON_GLASS_STYLE,
            }}
          >
            <EquipmentArt src={artwork} tier={equipmentTier(item ?? available)} size={31} />
            {inventoryBadge && (
              <FittedHudLabel aria-hidden="true" style={DUEL_INVENTORY_BADGE_STYLE}>
                {inventoryBadge}
              </FittedHudLabel>
            )}
          </button>
        );
      })}
    </div>
  );
}

function LevelPlaceholder({
  level,
  onBack,
}: {
  level: Exclude<GameLevel, 'beginner'>;
  onBack: () => void;
}): JSX.Element {
  return (
    <ModeShell title={level === 'amateur' ? 'Любители' : 'Профессионалы'} onBack={onBack}>
      <div className="level-placeholder-copy">Раздел в разработке</div>
    </ModeShell>
  );
}

function PeriodSpeedSummary({
  periodNumber,
  presets,
}: {
  periodNumber: 1 | 2 | 3;
  presets?: readonly DailyPeriodSpeedPreset[] | undefined;
}): JSX.Element {
  const preset = periodSpeedPresetFor(periodNumber, presets);
  const items = [
    { label: 'Ворота', value: `${formatSpeedValue(preset.goalFrequency)}/с` },
    { label: 'Вратарь', value: `${formatSpeedValue(preset.goalieFrequency)}/с` },
    { label: 'Игрок', value: `${formatSpeedValue(preset.shooterFrequency)}/с` },
    { label: 'Шайба', value: `${formatSpeedValue(preset.puckSpeedPerMs)} ед/мс` },
  ];

  return (
    <div
      className="training-period-speeds"
      aria-label={`${periodNumber}-й период: скорости`}
      style={{
        padding: 12,
        borderRadius: 18,
        background: 'var(--liquid-inset-bg)',
        border: '1px solid rgba(255, 255, 255, 0.64)',
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.68)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div className="section-label training-period-speeds__title">
        Скорости {periodNumber}-го периода
      </div>
      <div
        className="training-period-speeds__grid"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}
      >
        {items.map((item) => (
          <div key={item.label} style={{ minWidth: 0 }}>
            <div
              style={{
                color: 'var(--liquid-muted)',
                fontSize: 'clamp(8px, 2.5vw, 10px)',
                fontWeight: 800,
                lineHeight: 1.1,
              }}
            >
              {item.label}
            </div>
            <div
              style={{
                marginTop: 3,
                color: 'var(--ink)',
                fontSize: 'clamp(9px, 2.8vw, 12px)',
                fontWeight: 900,
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1.1,
              }}
            >
              {item.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TotalCell({ label, value }: { label: string; value: string }): JSX.Element {
  const isLongLabel = label.length > 9;
  const isLongValue = value.length > 5;
  return (
    <div
      aria-label={`${label}: ${value}`}
      style={{
        padding: '10px 4px',
        borderRadius: 14,
        background: 'var(--liquid-inset-bg)',
        border: '1px solid rgba(15, 23, 42, 0.06)',
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.95)',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontSize: isLongLabel ? 7 : 9,
          letterSpacing: isLongLabel ? '0.08em' : '0.18em',
          lineHeight: 1.1,
          fontWeight: 800,
          color: 'var(--muted)',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </div>
      <div
        style={{
          marginTop: 4,
          fontSize: isLongValue ? 16 : 18,
          fontWeight: 800,
          color: 'var(--ink)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </div>
    </div>
  );
}

interface DailyStatsModalState {
  stats: DailyGameStats;
  source: 'deferred' | 'state';
  snapshot: DailyStateResponse;
  state: DailyStateResponse['state'];
}

function DailyPlayView({
  onBack,
  backLabel = 'К режимам',
  playEntranceOnMount = false,
  onEntranceConsumed,
  playRouteTransitionOnMount = false,
  onRouteTransitionConsumed,
}: {
  onBack: () => void;
  backLabel?: string;
  playEntranceOnMount?: boolean;
  onEntranceConsumed?: () => void;
  playRouteTransitionOnMount?: boolean;
  onRouteTransitionConsumed?: (() => void) | undefined;
}): JSX.Element {
  const navigate = useNavigate();
  const data = useDailyStore((s) => s.data)!;
  const deferredState = useDailyStore((s) => s.deferredState);
  const startPeriod = useDailyStore((s) => s.startPeriod);
  const skater = data.career;
  const preparing = !!skater && data.current_period === 0 && data.state === 'idle';
  const inventory = useQuery({queryKey:['inventory','me'],queryFn:fetchMyInventory,
    enabled: preparing && !!skater?.amateur});
  const [choice, setChoice] = useState<{day:string|null; gear:CareerPatch} | null>(null);
  const gear = choice?.day === data.day_date ? choice.gear : undefined;
  const pending = useDailyStore((s) => s.inFlight);
  const needsReconcile = useDailyStore((s) => s.needsReconcile);
  const optimisticAddShot = useDailyStore((s) => s.optimisticAddShot);
  const submitShot = useDailyStore((s) => s.submitShot);
  const refresh = useDailyStore((s) => s.refresh);
  const applyState = useDailyStore((s) => s.applyState);
  const setDeferredState = useDailyStore((s) => s.setDeferredState);
  const applyDeferredState = useDailyStore((s) => s.applyDeferredState);
  const userId = useAuthStore((s) => s.user?.id ?? '');
  const completionQueryClient = useQueryClient();
  const completionReward = data.completion_reward;
  useEffect(() => {
    if (completionReward) void completionQueryClient.invalidateQueries({ queryKey: ['profile'] });
  }, [completionReward, completionQueryClient]);
  const profileQuery = useQuery<ProfileData>({
    queryKey: ['profile'],
    queryFn: () => apiFetch<ProfileData>('/me'),
  });
  const isBreak = data.state === 'break_active';
  const isClosed = data.state === 'closed';
  const rawCanStartPeriod = data.state === 'idle' && data.current_period < data.total_periods;
  const periodNumber = isBreak
    ? Math.min(data.current_period + 1, data.total_periods)
    : data.state === 'period_active'
      ? data.current_period || 1
      : rawCanStartPeriod
        ? data.current_period === 0
          ? 1
          : data.current_period + 1
        : data.current_period > 0
          ? data.current_period
          : data.total_periods;
  const periodEndsAt = data.period_ends_at ? new Date(data.period_ends_at).getTime() : undefined;
  const breakEndsAt = data.break_ends_at ? new Date(data.break_ends_at).getTime() : undefined;
  const [now, setNow] = useState(Date.now());
  const [statsModal, setStatsModal] = useState<DailyStatsModalState | null>(null);

  const shownCompletedDay = useRef<string | null>(null);

  useEffect(() => {
    if (statsModal !== null) return;

    if (deferredState && deferredState.state !== 'period_active') {
      const stats = dailyGameStatsFromState(deferredState);
      if (stats) {
        if (deferredState.state === 'closed') shownCompletedDay.current = stats.day_date;
        setStatsModal({ stats, source: 'deferred', state: deferredState.state, snapshot: deferredState });
      }
      return;
    }

    if (data.state !== 'break_active' && data.state !== 'closed') return;
    const stats = dailyGameStatsFromState(data);
    // Completed daily results open once per visit, even if dismissed on an earlier visit.
    if (data.state === 'closed') {
      if (stats && shownCompletedDay.current !== stats.day_date) {
        shownCompletedDay.current = stats.day_date;
        setStatsModal({ stats, source: 'state', state: data.state, snapshot: data });
      }
      return;
    }
    if (!userId) return;
    const watermark = getLastSeenAt(userId);
    // Check the same periods that the modal displays, including archived final results.
    if (stats?.periods.some(period => watermark === null || period.ended_at > watermark)) {
      setStatsModal({ stats, source: 'state', state: data.state, snapshot: data });
    }
  }, [data, deferredState, statsModal, userId]);

  const applyDailyResolvedState = useCallback(
    (next: DailyStateResponse): void => {
      const stats = dailyGameStatsFromState(next);
      if (next.state !== 'period_active' && stats) {
        setDeferredState(next);
        return;
      }
      applyState(next);
    },
    [applyState, setDeferredState],
  );

  const handleStatsModalClose = useCallback((): void => {
    const latestPeriod = latestPeriodFromStats(statsModal?.stats ?? null);
    if (latestPeriod && userId) setLastSeenAt(userId, latestPeriod.ended_at);
    if (statsModal?.source === 'deferred') applyDeferredState();
    setStatsModal(null);
  }, [applyDeferredState, statsModal, userId]);

  const hasStatsModal = statsModal !== null;
  const amateurUnlockGoalsRequired = Math.max(
    0,
    data.amateur_unlock_goals_required ?? DEFAULT_AMATEUR_UNLOCK_GOALS_REQUIRED,
  );
  const usesAmateurCourt = skater?.amateur ?? (
    profileQuery.data?.competitionLevel === 'amateur' ||
    profileQuery.data?.competitionLevel === 'professional' ||
    (data.amateur_qualifying_goals ?? profileQuery.data?.amateurQualifyingGoals ?? data.lifetime_total_goals) >= amateurUnlockGoalsRequired);
  const dailyCourtBackground = usesAmateurCourt ? AMATEUR_DAILY_COURT_BACKGROUND : undefined;
  const caretaker=useCaretakerBreak(data,hasStatsModal,refresh,userId,usesAmateurCourt?"stadium":"yard");
  const trainingCooldownEndsAt = data.gameplay_lock?.ends_at
    ? new Date(data.gameplay_lock.ends_at).getTime()
    : 0;
  const trainingCooldownRemaining = Math.max(0, trainingCooldownEndsAt - now);
  const isDailyLockedByTraining = rawCanStartPeriod && data.gameplay_lock?.blocked === true;
  const isActiveDailyLocked =
    data.state === 'period_active' &&
    data.gameplay_lock?.blocked === true &&
    (data.gameplay_lock.reason === 'active_classic' ||
      (data.gameplay_lock.reason === 'scheduled_tournament' &&
        (!data.gameplay_lock.tournament_starts_at ||
          Date.parse(data.gameplay_lock.tournament_starts_at) <= Date.parse(data.server_now))));
  useGameplayLockRefresh(data.gameplay_lock);
  const canStartPeriod = rawCanStartPeriod && !isDailyLockedByTraining;
  const shouldSuppressRink = data.state !== 'period_active' || hasStatsModal || isActiveDailyLocked;
  const shouldShowIceCar =
    isBreak || isClosed || hasStatsModal || isDailyLockedByTraining || isActiveDailyLocked;
  const handleStartPeriod = useCallback(async (): Promise<DailyStateResponse | null> => {
    if (!canStartPeriod || pending) return null;
    return startPeriod(preparing && skater?.amateur ? gear : undefined);
  }, [canStartPeriod, pending, startPeriod, preparing, skater, gear]);

  useEffect(() => {
    if ((!isBreak || !breakEndsAt) && !isClosed && !isDailyLockedByTraining) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [breakEndsAt, isBreak, isClosed, isDailyLockedByTraining]);

  const breakRemaining = breakEndsAt ? Math.max(0, breakEndsAt - now) : 0;
  const nextDayAt = new Date(data.next_day_starts_at).getTime();
  const nextDayRemaining = Math.max(0, nextDayAt - now);

  useEffect(() => {
    if (isBreak && breakEndsAt && breakRemaining === 0) void refresh();
    if (isClosed && nextDayAt > 0 && nextDayRemaining === 0) void refresh();
    if (isDailyLockedByTraining && trainingCooldownEndsAt > 0 && trainingCooldownRemaining === 0) {
      void refresh();
    }
  }, [
    breakEndsAt,
    breakRemaining,
    isBreak,
    isClosed,
    nextDayAt,
    nextDayRemaining,
    isDailyLockedByTraining,
    trainingCooldownEndsAt,
    trainingCooldownRemaining,
    refresh,
  ]);

  useEffect(() => {
    if (!needsReconcile) return undefined;
    let cancelled = false;
    let retryId: number | undefined;
    const reconcile = async (): Promise<void> => {
      await refresh();
      if (!cancelled && useDailyStore.getState().needsReconcile) {
        retryId = window.setTimeout(() => void reconcile(), 1_500);
      }
    };
    void reconcile();
    return () => {
      cancelled = true;
      if (retryId !== undefined) window.clearTimeout(retryId);
    };
  }, [needsReconcile, refresh]);

  return (
    <>
      <PlayView<DailyStateResponse>
        suppressedByModal={shouldSuppressRink}
        showPeriodFatigueNotice
        showIceCar={shouldShowIceCar || caretaker.active}
        caretakerPlaying={caretaker.active || caretaker.completed}
        onCaretakerTap={caretaker.onTap}
        rinkCover={preparing && canStartPeriod && skater ? (
          <CareerSoloPanel skater={skater} withGear={skater.amateur}>
            {skater.amateur && inventory.data?.preferences && (
              <div className="daily-gear-row" role="group" aria-label="Инвентарь">
                <strong><Backpack size={16} strokeWidth={1.6} aria-hidden="true" /> Инвентарь</strong>
                <CareerMatchGear
                  solo
                  showLabels
                  inventory={inventory.data}
                  selection={{}}
                  overrides={gear ?? {}}
                  disabled={pending}
                  change={patch => setChoice({
                    day: data.day_date,
                    gear: {
                      ...gear,
                      ...patch,
                      replacementRules: { ...gear?.replacementRules, ...patch.replacementRules },
                    },
                  })}
                />
              </div>
            )}
          </CareerSoloPanel>
        ) : caretaker.overlay}
        iceFatigue={skater ? { skater } : undefined}
        rightHudAddon={skater && !shouldSuppressRink && (
          <IceIndicator gear value={skater.stick ? 100*skater.stick.remaining/skater.stick.capacity : 100}
            label={skater.stick ? 'Клюшка · '+Math.ceil(skater.stick.remaining)+' бр.' : 'Клюшка · без ограничений'}/>
        )}
        initialSceneElapsedMs={skater?.sceneMs}
        initialShooterElapsedMs={skater?.skaterMs}
        resultPauseStartsAt={skater?.pauseStart}
        resultPauseEndsAt={skater?.pauseEnd}
        stickEffects={{ ...soloShotEffects(skater?.gearVersion, skater), aim: data.aim }}
        freezeShooterInFlight={!!skater}
        shooterMotionTime={skater ? (_scene,_pauses,ms)=>classicMotion(skater,ms).motion : undefined}
        duelCondition={skater ? (elapsed,_speeds,_reusable,ms)=>classicCondition(skater,ms??elapsed) : undefined}
        statusNotice={caretaker.invitation}
        statusNoticeClassName="caretaker-invitation-notice"
        statusNoticeUnderScoreboard
        maintenanceMode={caretaker.equipment === 'machine' ? 'stadium' : isBreak || caretaker.active ? 'scrape' : 'flood'}
        playEntranceOnMount={data.state === 'period_active' ? playEntranceOnMount : false}
        onEntranceConsumed={onEntranceConsumed}
        playRouteTransitionOnMount={playRouteTransitionOnMount}
        onRouteTransitionConsumed={onRouteTransitionConsumed}
        onBack={onBack}
        backLabel={backLabel}
        active={data.state === 'period_active' && !isActiveDailyLocked}
        seed={data.daily_seed}
        goalieId={data.goalie_id}
        periodNumber={periodNumber}
        periodSpeedPresets={data.period_speed_presets}
        sessionStartedAt={data.period_started_at}
        serverNow={data.server_now}
        receivedAtPerformanceMs={data.received_at_performance_ms}
        goals={isBreak || isClosed ? data.daily_total_goals : data.current_period_goals}
        shots={isBreak || isClosed ? data.daily_total_shots : data.current_period_shots}
        scoreboardShots={data.daily_total_shots}
        scoreboardShotsTotal={data.shots_per_period * (isClosed ? data.total_periods : periodNumber)}
        shotsTotal={
          isBreak || isClosed ? data.shots_per_period * data.total_periods : data.shots_per_period
        }
        timer={
          isBreak
            ? formatMs(breakRemaining)
            : isClosed
              ? formatHms(nextDayRemaining)
              : isDailyLockedByTraining
                ? trainingCooldownEndsAt > 0
                  ? formatHms(trainingCooldownRemaining)
                  : 'ИГРА'
                : data.state === 'idle'
                  ? '20:00'
                  : undefined
        }
        timerLabel={
          isBreak
            ? 'ПЕРЕРЫВ'
            : isClosed
              ? 'ДО ОБНОВЛЕНИЯ'
              : isDailyLockedByTraining
                ? 'ДО ИГРЫ'
                : undefined
        }
        scoreboardNotice={
          needsReconcile
            ? 'Проверяем результат'
            : isDailyLockedByTraining || isActiveDailyLocked
              ? dailyGameplayLockCopy(data.gameplay_lock!, now)
              : undefined
        }
        shotButtonLabel={
          needsReconcile
            ? 'ПРОВЕРЯЕМ...'
            : canStartPeriod
              ? pending
                ? 'НАЧИНАЕМ...'
                : 'НАЧАТЬ'
              : isBreak || isDailyLockedByTraining || isActiveDailyLocked
                ? 'ЛЁД ГОТОВИТСЯ'
                : isClosed
                  ? 'ИГРА ЗАВЕРШЕНА'
                  : undefined
        }
        inactiveAction={isClosed && dailyGameStatsFromState(data)
          ? () => {
              const stats = dailyGameStatsFromState(data);
              if (stats) setStatsModal({ stats, source: 'state', state: data.state, snapshot: data });
            }
          : canStartPeriod && !caretaker.active ? handleStartPeriod : undefined}
        primaryActionBlocked={needsReconcile || isActiveDailyLocked || caretaker.active}
        entranceBeforeInactiveAction={!isClosed}
        periodEndsAt={data.state === 'period_active' ? periodEndsAt : undefined}
        onTimerExpired={refresh}
        optimisticAddShot={optimisticAddShot}
        submitShot={submitShot}
        applyState={applyState}
        applyResolvedState={applyDailyResolvedState}
        longCourtBackground={dailyCourtBackground}
        {...dailyCharacterVisuals(usesAmateurCourt, data.day_date)}
      />
      {statsModal && (
        <DailyGameStatsModal
          stats={statsModal.stats}
          dismissOnBackdrop={statsModal.state !== 'closed'}
          reward={statsModal.snapshot.completion_reward ?? null}
          comparison={statsModal.snapshot.completion_comparison ?? null}
          totalPeriods={data.total_periods}
          title={statsModal.state === 'closed' ? 'Игра завершена' : 'Итоги ежедневной игры'}
          ariaLabel={statsModal.state === 'closed' ? 'Игра завершена' : 'Итоги ежедневной игры'}
          closeLabel={statsModal.state === 'closed' ? 'Ок, вернусь завтра' : 'Продолжить'}
          supplemental={<><CareerGains levels={statsModal.snapshot.career?.gainedLevels} units={statsModal.snapshot.career?.gainedUnits}/><DailyResultFollowUp
            state={statsModal.snapshot}
            userId={userId}
            novice={profileQuery.data?.amateurTransitionStatus !== 'complete' &&
              profileQuery.data?.competitionLevel !== 'professional' &&
              (profileQuery.data?.competitionLevel === 'beginner' ||
                profileQuery.data?.amateurTransitionStatus === 'onboarding_pending' ||
                (profileQuery.data?.competitionLevel === undefined &&
                  statsModal.snapshot.amateur_qualifying_goals !== undefined))}
            now={now}
            onOpenCourse={key => {
              handleStatsModalClose();
              navigate(`/?view=training&section=course&exercise=${encodeURIComponent(key)}&play=1`);
            }}
          /></>}
          onClose={handleStatsModalClose}
        />
      )}
    </>
  );
}

function classicLoadoutSelection(state: ClassicTournamentState): ClassicTournamentLoadoutSelection {
  return {
    stick: state.loadout.items.find((item) => item.kind === 'stick')?.id ?? null,
    skates: state.loadout.items.find((item) => item.kind === 'skates')?.id ?? null,
    nutrition: state.loadout.items.find((item) => item.kind === 'nutrition')?.id ?? null,
  };
}

export function createClassicTournamentCondition(
  state: ClassicTournamentState,
): (
  elapsedMs: number,
  speeds: SpeedOverrides,
  reusable?: DuelPlayerCondition,
) => DuelPlayerCondition | null {
  const consumed = new Map(
    state.current_period_inventory_consumption.map((item) => [item.id, item.charges]),
  );
  const itemFor = (kind: InventoryEquipmentKind) =>
    state.loadout.items.find((item) => item.kind === kind);
  const stick = itemFor('stick');
  const skates = itemFor('skates');
  const nutrition = itemFor('nutrition');
  const inventoryItem = (
    item: ClassicTournamentInventoryItem | undefined,
    subtractConsumption: boolean,
  ) =>
    item && item.resourceUnit !== 'period'
      ? {
          id: item.id,
          title: item.title,
          resourceUnit: item.resourceUnit,
          resourceAvailable: Math.max(
            0,
            item.resourceAvailable - (subtractConsumption ? (consumed.get(item.id) ?? 0) : 0),
          ),
          effectPuckSpeedPoints: item.effectPuckSpeedPoints,
          timing: item.timing ?? DEFAULT_DUEL_INVENTORY_TIMING,
        }
      : null;
  const loadout: DuelInventoryLoadoutSnapshot = {
    stick: inventoryItem(stick, true),
    skates: inventoryItem(skates, false),
    nutrition: inventoryItem(nutrition, false),
    fallbackSkatesTiming: DEFAULT_DUEL_INVENTORY_TIMING,
    fallbackNutritionTiming: DEFAULT_DUEL_INVENTORY_TIMING,
  };
  const base = periodSpeedPresetFor(
    Math.max(1, state.current_period),
    state.base_period_speed_presets,
  );
  const randomness = createDuelStumbleRandomness(
    {
      seed: state.daily_seed,
      userId: state.player_id,
      periodNumber: Math.max(1, state.current_period),
    },
    loadout.fallbackSkatesTiming ?? DEFAULT_DUEL_INVENTORY_TIMING,
  );
  const conditionInput: DuelPlayerConditionInput = {
    seed: state.daily_seed,
    userId: state.player_id,
    periodNumber: Math.max(1, state.current_period),
    elapsedMs: 0,
    movementDistancePx: 0,
    baseLaneWidthPx: SHOOTER_AMPLITUDE * 2,
    baselineShooterSpeed: base.shooterFrequency,
    currentShooterSpeed: base.shooterFrequency,
    loadout,
    stumbleRandomness: randomness,
  };
  return (elapsedMs, speeds, reusable) => {
    conditionInput.elapsedMs = elapsedMs;
    conditionInput.movementDistancePx =
      (Math.max(0, elapsedMs) * SHOOTER_AMPLITUDE * 4 * Math.max(0, speeds.shooterFreq)) / 1000;
    conditionInput.currentShooterSpeed = speeds.shooterFreq;
    return getDuelPlayerCondition(conditionInput, reusable);
  };
}

function ClassicRinkLoadoutHud({
  state,
  selection,
  locked,
  onSelectKind,
}: {
  state: ClassicTournamentState;
  selection: ClassicTournamentLoadoutSelection;
  locked: boolean;
  onSelectKind: (kind: InventoryEquipmentKind) => void;
}): JSX.Element {
  const consumed = new Map(
    state.current_period_inventory_consumption.map((item) => [item.id, item.charges]),
  );
  return (
    <div
      aria-label="Выбор инвентаря"
      style={{ display: 'flex', gap: 9, pointerEvents: locked ? 'none' : 'auto' }}
    >
      {DUEL_INVENTORY_SLOTS.map((slot) => {
        const selectedId = selection[slot.kind] ?? null;
        const item: ClassicTournamentInventoryItem | undefined =
          state.loadout.items.find(
            (candidate) => candidate.kind === slot.kind && candidate.id === selectedId,
          ) ??
          state.inventory_available.find(
            (candidate) => candidate.kind === slot.kind && candidate.id === selectedId,
          );
        const remaining = item
          ? Math.max(0, item.resourceAvailable - (consumed.get(item.id) ?? 0))
          : 0;
        const inventoryBadge = item
          ? duelInventoryBadgeLabel(item.kind, remaining, item.resourceUnit)
          : null;
        const title = item?.title ?? duelBaseEquipmentTitle(slot.kind);
        const status = item
          ? formatInventoryResourceAmount(item.kind, remaining, item.resourceUnit)
          : 'базовый вариант';
        return (
          <button
            key={slot.kind}
            type="button"
            aria-label={`${slot.label}: ${title}. ${status}`}
            disabled={locked}
            onClick={() => onSelectKind(slot.kind)}
            style={{
              position: 'relative',
              width: 31,
              height: 31,
              padding: 0,
              borderRadius: 999,
              overflow: 'visible',
              display: 'block',
              ...DUEL_INVENTORY_ICON_GLASS_STYLE,
              opacity: locked ? 0.7 : 1,
              cursor: locked ? 'default' : 'pointer',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <EquipmentArt src={item ? artworkForInventoryItem(item) : placeholderArtworkForKind(slot.kind)} tier={equipmentTier(item)} size={31} />
            {inventoryBadge && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '50%',
                  bottom: -16,
                  minWidth: 'max-content',
                  transform: 'translateX(-50%)',
                  display: 'block',
                  color: 'var(--liquid-ink)',
                  fontFamily: 'var(--font-ui)',
                  fontSize: 9.5,
                  fontWeight: 950,
                  lineHeight: 1,
                  letterSpacing: '0.01em',
                  textShadow: '0 1px 0 rgba(255,255,255,0.72)',
                }}
              >
                {inventoryBadge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function ClassicRinkLoadoutModal({
  kind,
  state,
  selectedId,
  onClose,
  onSelect,
}: {
  kind: InventoryEquipmentKind;
  state: ClassicTournamentState;
  selectedId: string | null;
  onClose: () => void;
  onSelect: (id: string | null) => void;
}): JSX.Element {
  const items = state.inventory_available.filter((item) => item.kind === kind);
  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 420 }}>
      <section
        role="dialog"
        aria-label={DUEL_EQUIPMENT_META[kind].title}
        className="modal-card"
        onClick={(event) => event.stopPropagation()}
        style={{ width: 'min(430px, calc(100vw - 28px))', display: 'grid', gap: 10 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="modal-title" style={{ flex: 1 }}>
            {DUEL_EQUIPMENT_META[kind].title}
          </div>
          <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div
          className="no-scrollbar"
          style={{ maxHeight: '54dvh', overflowY: 'auto', display: 'grid', gap: 8 }}
        >
          <button
            type="button"
            className={`glass duel-equipment-option${selectedId === null ? ' duel-equipment-option--selected' : ''}`}
            onClick={() => onSelect(null)}
            aria-pressed={selectedId === null}
            style={{
              minHeight: 78,
              borderRadius: 16,
              padding: 10,
              display: 'grid',
              gridTemplateColumns: '56px minmax(0, 1fr) 22px',
              alignItems: 'center',
              gap: 10,
              textAlign: 'left',
              boxShadow: 'none',
            }}
          >
            <EquipmentArt src={placeholderArtworkForKind(kind)} />
            <span style={{ minWidth: 0, display: 'grid', gap: 5 }}>
              <strong style={{ minWidth: 0, fontSize: 15, fontWeight: 950, lineHeight: 1.12 }}>
                {duelBaseEquipmentTitle(kind)}
              </strong>
              <span
                style={{
                  color: 'var(--liquid-muted)',
                  fontSize: 12,
                  fontWeight: 760,
                  lineHeight: 1.25,
                }}
              >
                {duelBaseEquipmentDrawback(kind)}
              </span>
            </span>
            <DuelEquipmentSelectionRadio selected={selectedId === null} />
          </button>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`glass duel-equipment-option${selectedId === item.id ? ' duel-equipment-option--selected' : ''}`}
              onClick={() => onSelect(item.id)}
              aria-pressed={selectedId === item.id}
              style={{
                minHeight: 78,
                borderRadius: 16,
                padding: 10,
                display: 'grid',
                gridTemplateColumns: '56px minmax(0, 1fr) 22px',
                alignItems: 'center',
                gap: 10,
                textAlign: 'left',
                boxShadow: 'none',
              }}
            >
              <EquipmentArt src={artworkForInventoryItem(item)} tier={equipmentTier(item)} />
              <span style={{ minWidth: 0, display: 'grid', gap: 5 }}>
                <strong style={{ minWidth: 0, fontSize: 15, fontWeight: 950, lineHeight: 1.12 }}>
                  {item.title}
                </strong>
                <span
                  style={{
                    color: 'var(--liquid-muted)',
                    fontSize: 12,
                    fontWeight: 760,
                    lineHeight: 1.25,
                  }}
                >
                  {formatInventoryResourceAmount(
                    item.kind,
                    item.resourceAvailable,
                    item.resourceUnit,
                  )}
                </span>
              </span>
              <DuelEquipmentSelectionRadio selected={selectedId === item.id} />
            </button>
          ))}
        </div>
        {items.length === 0 && <EmptyRinkInventoryShopAction kind={kind} onClose={onClose} />}
      </section>
    </div>
  );
}

function ClassicTournamentPlayView({
  tournamentId,
  onBack,
}: {
  tournamentId: string;
  onBack: () => void;
}): JSX.Element {
  const data = useClassicTournamentStore((state) => state.data);
  const loading = useClassicTournamentStore((state) => state.loading);
  const error = useClassicTournamentStore((state) => state.error);
  const inFlight = useClassicTournamentStore((state) => state.inFlight);
  const refresh = useClassicTournamentStore((state) => state.refresh);
  const startPeriod = useClassicTournamentStore((state) => state.startPeriod);
  const optimisticAddShot = useClassicTournamentStore((state) => state.optimisticAddShot);
  const submitShot = useClassicTournamentStore((state) => state.submitShot);
  const applyState = useClassicTournamentStore((state) => state.applyState);
  const amateurAccess = useAmateurAccess();
  const queryClient = useQueryClient();
  useGameplayLockRefresh(data?.gameplay_lock);
  const [now, setNow] = useState(Date.now());
  const [deferredState, setDeferredState] = useState<ClassicTournamentState | null>(null);
  const [statsModalState, setStatsModalState] = useState<ClassicTournamentState | null>(null);
  const [selectedLoadout, setSelectedLoadout] = useState<ClassicTournamentLoadoutSelection>({});
  const pendingClassicLoadoutChangesRef = useRef<ClassicTournamentLoadoutSelection>({});
  const [selectedLoadoutKind, setSelectedLoadoutKind] = useState<InventoryEquipmentKind | null>(
    null,
  );

  const summaryCandidate = deferredState ?? data;
  useEffect(() => {
    pendingClassicLoadoutChangesRef.current = {};
  }, [data?.session_id]);
  useEffect(() => {
    if (summaryCandidate?.state !== 'closed') return;
    void queryClient.invalidateQueries({ queryKey: ['tournaments'] });
    void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    void queryClient.invalidateQueries({ queryKey: ['daily'] });
    void queryClient.invalidateQueries({ queryKey: ['training'] });
    void useDailyStore.getState().refresh();
    void useTrainingSessionStore.getState().refresh();
  }, [summaryCandidate?.state, queryClient]);
  const summaryKey = summaryCandidate ? `classic:${summaryCandidate.session_id}` : '';
  const unseenPeriod =
    summaryCandidate &&
    (summaryCandidate.state === 'break_active' || summaryCandidate.state === 'closed')
      ? findUnseenPeriodSummary(summaryCandidate, summaryKey)
      : null;

  useEffect(() => {
    void refresh(tournamentId);
  }, [refresh, tournamentId]);

  useEffect(() => {
    if (!data) return;
    setSelectedLoadout({
      ...classicLoadoutSelection(data),
      ...pendingClassicLoadoutChangesRef.current,
    });
  }, [data?.current_period, data?.loadout, data?.loadout_editable, data?.session_id]);

  const startClassicPeriodWithPending = async (): Promise<void> => {
    const started = await startPeriod(pendingClassicLoadoutChangesRef.current);
    if (started !== null) pendingClassicLoadoutChangesRef.current = {};
  };

  useEffect(() => {
    if (data?.state !== 'break_active' && data?.state !== 'closed' && !data?.gameplay_lock?.blocked)
      return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [data?.state, data?.gameplay_lock?.blocked]);

  useEffect(() => {
    if (statsModalState !== null || summaryCandidate === null || unseenPeriod === null) return;
    setStatsModalState(summaryCandidate);
  }, [statsModalState, summaryCandidate, unseenPeriod]);

  useEffect(() => {
    if (data?.state !== 'break_active' || loading) return;
    const breakDeadline = data.break_ends_at ? timestampMs(data.break_ends_at) : 0;
    if (breakDeadline <= 0 || breakDeadline > now) return;
    void refresh(tournamentId);
  }, [data?.break_ends_at, data?.state, loading, now, refresh, tournamentId]);

  const applyClassicResolvedState = useCallback(
    (next: ClassicTournamentState): void => {
      if (
        (next.state === 'break_active' || next.state === 'closed') &&
        next.recent_periods.length > 0
      ) {
        setDeferredState(next);
        return;
      }
      applyState(next);
    },
    [applyState],
  );

  const handleStatsModalClose = useCallback((): void => {
    const latestPeriod = statsModalState?.recent_periods.at(-1);
    if (statsModalState && latestPeriod) {
      setLastSeenAt(`classic:${statsModalState.session_id}`, latestPeriod.ended_at);
    }
    setStatsModalState(null);
    if (deferredState !== null) {
      applyState(deferredState);
      setDeferredState(null);
    }
  }, [applyState, deferredState, statsModalState]);

  if (data === null) {
    return (
      <main className="screen arena-error-state">
        {error ? (
          <>
            <div className="arena-error-state__title">Не удалось открыть игру</div>
            <div className="arena-error-state__copy">{error}</div>
            <button
              type="button"
              className="btn btn--cta"
              disabled={loading}
              onClick={() => void refresh(tournamentId)}
            >
              Повторить
            </button>
            <button type="button" className="btn btn--ghost" onClick={onBack}>
              К турниру
            </button>
          </>
        ) : (
          <div className="route-loading" role="status">
            Загружаем турнирную игру…
          </div>
        )}
      </main>
    );
  }

  const locked = data.gameplay_lock?.blocked === true;
  const active = data.state === 'period_active' && !locked && amateurAccess.hasFullAccess;
  const breakEndsAt = data.break_ends_at ? timestampMs(data.break_ends_at) : 0;
  const periodEndsAt = data.period_ends_at ? timestampMs(data.period_ends_at) : 0;
  const closesAt = timestampMs(data.closes_at);
  const breakRemaining = Math.max(0, breakEndsAt - now);
  const closesRemaining = Math.max(0, closesAt - now);
  const canStart = data.state === 'idle' && data.current_period < data.total_periods && !locked;
  const nextPeriod = Math.min(data.total_periods, data.current_period + 1);
  const periodNumber = active ? data.current_period : canStart ? nextPeriod : data.current_period;
  const completedResult = data.result;
  const shouldShowSummary = statsModalState !== null || unseenPeriod !== null;
  const stats = statsModalState ? dailyGameStatsFromState(statsModalState) : null;
  const skater = data.career;
  const duelCondition = skater ? undefined : createClassicTournamentCondition(data);
  const showAmateurRestriction = (): void => {
    guardAmateurMutation(amateurAccess, () => undefined);
  };

  return (
    <>
      <PlayView<ClassicTournamentState>
        suppressedByModal={!active || shouldShowSummary}
        showIceCar={(data.state === 'break_active' || locked) && !shouldShowSummary}
        maintenanceMode={data.state === 'break_active' ? 'scrape' : 'flood'}
        onBack={onBack}
        backLabel="К турниру"
        active={active}
        seed={data.daily_seed}
        goalieId={data.goalie_id}
        periodNumber={Math.max(1, periodNumber)}
        periodSpeedPresets={data.period_speed_presets}
        sessionStartedAt={data.period_started_at}
        serverNow={data.server_now}
        receivedAtPerformanceMs={data.received_at_performance_ms}
        goals={active ? data.current_period_goals : data.daily_total_goals}
        scoreboardGoals={data.daily_total_goals}
        shots={active ? data.current_period_shots : data.daily_total_shots}
        scoreboardShots={data.daily_total_shots}
        scoreboardShotsTotal={data.shots_per_period * (data.state === 'closed' ? data.total_periods : Math.max(1, periodNumber))}
        shotsTotal={active ? data.shots_per_period : data.shots_per_period * data.total_periods}
        periodsTotal={data.total_periods}
        scoreboardPeriodsTotal={data.total_periods}
        timer={
          locked
            ? data.gameplay_lock?.ends_at
              ? formatHms(Math.max(0, Date.parse(data.gameplay_lock.ends_at) - now))
              : 'ИГРА'
            : data.state === 'break_active'
              ? formatMs(breakRemaining)
              : data.state === 'closed'
                ? formatEventRemaining(closesRemaining)
                : canStart
                  ? formatMs(data.period_duration_ms)
                  : undefined
        }
        timerLabel={
          data.state === 'break_active'
            ? 'ПЕРЕРЫВ'
            : data.state === 'closed'
              ? 'ДО ЗАКРЫТИЯ'
              : canStart
                ? 'ВРЕМЯ'
                : undefined
        }
        scoreboardNotice={
          locked
            ? gameplayLockCopy(data.gameplay_lock!, now)
            : data.state === 'closed' && completedResult !== null
              ? `${completedResult.goals} шайб · точность ${Math.round(completedResult.accuracy * 100)}%`
              : `${data.tournament_title} · ${data.tournament_day}-й тур`
        }
        shotButtonLabel={
          locked
            ? 'ЛЁД ГОТОВИТСЯ'
            : canStart
              ? inFlight
                ? 'НАЧИНАЕМ...'
                : data.current_period === 0
                  ? 'НАЧАТЬ'
                  : 'ПРОДОЛЖИТЬ'
              : data.state === 'break_active'
                ? 'ЛЁД ГОТОВИТСЯ'
                : data.state === 'closed'
                  ? 'ИГРА ЗАВЕРШЕНА'
                  : undefined
        }
        inactiveAction={
          !amateurAccess.hasFullAccess &&
          (data.state === 'period_active' ||
            canStart ||
            data.gameplay_lock?.reason === 'recent_gameplay')
            ? showAmateurRestriction
            : canStart
              ? () => startClassicPeriodWithPending()
              : undefined
        }
        entranceBeforeInactiveAction={amateurAccess.hasFullAccess}
        periodEndsAt={active && periodEndsAt > 0 ? periodEndsAt : undefined}
        onTimerExpired={() => refresh(tournamentId)}
        optimisticAddShot={optimisticAddShot}
        submitShot={(args) => {
          if (!amateurAccess.hasFullAccess) {
            showAmateurRestriction();
            return Promise.resolve(null);
          }
          return submitShot(args);
        }}
        applyState={applyState}
        applyResolvedState={applyClassicResolvedState}
        iceFatigue={skater ? { skater } : undefined}
        duelCondition={skater ? (elapsed,_speeds,_reuse,ms) => classicCondition(skater,ms ?? elapsed) : duelCondition}
        stickEffects={{ ...soloShotEffects(skater?.gearVersion, skater), aim: data.aim }}
        shooterMotionTime={skater ? (_scene,_pauses,ms) => classicMotion(skater,ms).motion : undefined}
        freezeShooterInFlight={!!skater}
        initialSceneElapsedMs={skater?.sceneMs}
        initialShooterElapsedMs={skater?.skaterMs}
        initialFlightRemainingMs={skater?.flightRemainingMs}
        resultPauseStartsAt={skater?.pauseStart}
        resultPauseEndsAt={skater?.pauseEnd}
        shotResultPauseMs={skater?.resultMs}
        longCourtBackground={AMATEUR_TOURNAMENT_COURT_BACKGROUND}
        rinkCover={canStart && !shouldShowSummary && data.careerFatigue !== undefined
          ? <CareerSoloPanel skater={{player:{fatigue:data.careerFatigue}}}/> : undefined}
        hudAddon={
          <ClassicRinkLoadoutHud
            state={data}
            selection={selectedLoadout}
            locked={!data.loadout_editable || inFlight}
            onSelectKind={setSelectedLoadoutKind}
          />
        }
      />
      {selectedLoadoutKind !== null && data.loadout_editable && (
        <ClassicRinkLoadoutModal
          kind={selectedLoadoutKind}
          state={data}
          selectedId={selectedLoadout[selectedLoadoutKind] ?? null}
          onClose={() => setSelectedLoadoutKind(null)}
          onSelect={(id) => {
            setSelectedLoadout((current) => ({ ...current, [selectedLoadoutKind]: id }));
            pendingClassicLoadoutChangesRef.current = {
              ...pendingClassicLoadoutChangesRef.current,
              [selectedLoadoutKind]: id,
            };
            setSelectedLoadoutKind(null);
          }}
        />
      )}
      {statsModalState && stats && (
        <DailyGameStatsModal
          stats={stats}
          totalPeriods={
            statsModalState.state === 'closed'
              ? statsModalState.total_periods
              : statsModalState.current_period
          }
          title={
            statsModalState.state === 'closed'
              ? 'Игра завершена'
              : `${statsModalState.current_period}-й период завершён`
          }
          ariaLabel={
            statsModalState.state === 'closed'
              ? 'Игра завершена'
              : `${statsModalState.current_period}-й период завершён`
          }
          closeLabel="Понятно"
          supplemental={
            statsModalState.inventory_consumption.length > 0 ? (
              <div
                aria-label="Общий расход инвентаря"
                style={{ marginTop: 14, display: 'grid', gap: 6 }}
              >
                <div className="section-label" style={{ margin: 0, padding: 0 }}>
                  Общий расход инвентаря
                </div>
                {statsModalState.inventory_consumption.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 12,
                    }}
                  >
                    <span style={{ color: 'var(--muted)', fontWeight: 750 }}>{item.title}</span>
                    <strong>
                      {formatInventoryResourceAmount(
                        item.kind,
                        item.charges,
                        statsModalState.loadout.items.find((candidate) => candidate.id === item.id)
                          ?.resourceUnit,
                      )}
                    </strong>
                  </div>
                ))}
              </div>
            ) : null
          }
          onClose={handleStatsModalClose}
        />
      )}
    </>
  );
}

function TrainingHitboxesToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}): JSX.Element {
  return (
    <label
      aria-label="Хитбоксы"
      title="Хитбоксы"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        width: 34,
        height: 34,
        padding: 0,
        borderRadius: 999,
        background: checked ? 'var(--liquid-selected-bg)' : 'var(--liquid-inset-bg)',
        border: checked
          ? '1px solid rgba(255, 255, 255, 0.34)'
          : '1px solid rgba(15, 23, 42, 0.12)',
        boxShadow: checked
          ? '0 10px 22px rgba(7, 19, 33, 0.22)'
          : '0 8px 18px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255,255,255,0.86)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        color: checked ? '#ffffff' : 'var(--liquid-muted)',
        cursor: 'pointer',
      }}
    >
      <input
        aria-label="Хитбоксы"
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          margin: 0,
          opacity: 0,
          cursor: 'pointer',
          accentColor: '#22cc66',
        }}
      />
      <Crosshair aria-hidden="true" size={17} strokeWidth={2.4} />
    </label>
  );
}

type TrainingSpeedKey = keyof SpeedOverrides;

const TRAINING_SPEED_FIELDS: Array<{
  key: TrainingSpeedKey;
  label: string;
  min: number;
  max: number;
  step: number;
  suffix: string;
}> = [
  { key: 'shooterFreq', label: 'Игрок', min: 0.1, max: 3, step: 0.05, suffix: '/с' },
  { key: 'goalieFreq', label: 'Вратарь', min: 0.1, max: 3, step: 0.05, suffix: '/с' },
  { key: 'goalFreq', label: 'Ворота', min: 0.1, max: 3, step: 0.05, suffix: '/с' },
  { key: 'puckSpeed', label: 'Шайба', min: 0.2, max: 5, step: 0.05, suffix: '' },
];

function speedValueText(value: number, suffix: string): string {
  const formatted = value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return suffix ? `${formatted}${suffix}` : formatted;
}

function TrainingSpeedControls({
  value,
  defaults,
  open,
  onOpen,
  onClose,
  onChange,
  onReset,
}: {
  value: SpeedOverrides;
  defaults: SpeedOverrides;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChange: (next: SpeedOverrides) => void;
  onReset: () => void;
}): JSX.Element {
  const hasCustomSpeeds = TRAINING_SPEED_FIELDS.some(
    (field) => Math.abs(value[field.key] - defaults[field.key]) > 0.001,
  );

  return (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-label="Скорости"
        title="Скорости"
        onClick={onOpen}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 34,
          height: 34,
          padding: 0,
          borderRadius: 999,
          background: hasCustomSpeeds ? 'var(--liquid-selected-bg)' : 'var(--liquid-inset-bg)',
          border: hasCustomSpeeds
            ? '1px solid rgba(255, 255, 255, 0.34)'
            : '1px solid rgba(15, 23, 42, 0.12)',
          boxShadow: hasCustomSpeeds
            ? '0 10px 22px rgba(7, 19, 33, 0.22)'
            : '0 8px 18px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255,255,255,0.86)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          color: hasCustomSpeeds ? '#ffffff' : 'var(--liquid-muted)',
          cursor: 'pointer',
        }}
      >
        <SlidersHorizontal aria-hidden="true" size={17} strokeWidth={2.4} />
      </button>
      {open &&
        createPortal(
          <div className="modal-backdrop" style={{ zIndex: 520 }} onClick={onClose}>
            <section
              role="dialog"
              aria-modal="true"
              aria-label="Скорости тренировки"
              className="modal-card"
              onClick={(event) => event.stopPropagation()}
              style={{ width: 'min(100%, 360px)', padding: '22px 20px 20px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <h2 className="modal-title">Скорости тренировки</h2>
                <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
                  <X size={16} />
                </button>
              </div>
              <div style={{ display: 'grid', gap: 16, marginTop: 18 }}>
                {TRAINING_SPEED_FIELDS.map((field) => (
                  <label key={field.key} style={{ display: 'grid', gap: 8 }}>
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: 10,
                        color: 'var(--ink)',
                        fontSize: 13,
                        fontWeight: 900,
                      }}
                    >
                      <span>{field.label}</span>
                      <span
                        style={{
                          color: 'var(--muted)',
                          fontVariantNumeric: 'tabular-nums',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {speedValueText(value[field.key], field.suffix)}
                      </span>
                    </span>
                    <input
                      type="range"
                      aria-label={field.label}
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      value={value[field.key]}
                      onChange={(event) => {
                        const raw = Number(event.currentTarget.value);
                        const nextValue =
                          field.key === 'puckSpeed' ? clampPuckSpeed(raw) : clampFrequency(raw);
                        onChange({ ...value, [field.key]: nextValue });
                      }}
                      style={{ width: '100%', accentColor: '#162136' }}
                    />
                  </label>
                ))}
              </div>
              <div className="modal-actions" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button type="button" className="btn btn--ghost" onClick={onReset}>
                  Сбросить
                </button>
                <button type="button" className="btn btn--cta" onClick={onClose}>
                  Готово
                </button>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}

function CompletionRewardSection({ reward }: {
  reward: { stars: number; experience: number } | null;
}): JSX.Element | null {
  if (!reward || (reward.stars <= 0 && reward.experience <= 0)) return null;
  return <section aria-label="Награда" style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 12 }}>
    <div className="section-label" style={{ margin: 0, padding: 0 }}>Награда:</div>
    <DuelEarnedRewards reward={reward} />
  </section>;
}

export function TrainingCompletionModal({ goals, shots, reward, comparison, gainedLevels, onClose }: {
  gainedLevels?:number[]|undefined;
  goals: number;
  shots: number;
  comparison?: CompletionComparisonData | null;
  reward: { stars: number; experience: number };
  onClose: () => void;
}): JSX.Element {
  return <AccessibleModal title="Тренировка завершена" onClose={onClose}>
    <CompletionRewardSection reward={reward} />
    <p className="modal-copy" style={{ marginTop: 20 }}>Шайбы: {goals} из {shots}</p>
    <OpenGains levels={gainedLevels}/>
    {comparison && <CompletionComparison data={comparison} />}
    <div className="modal-actions"><button type="button" className="modal-primary btn--cta" style={{ fontSize: 12, letterSpacing: '0.06em', paddingInline: 24 }} onClick={onClose}>{comparison ? completionButtonLabel(comparison) : 'Ок, вернусь завтра'}</button></div>
  </AccessibleModal>;
}

export function TrainingPlayView({
  prepared,
  preview = false,
  onCancelSetup,
  onBack,
  selectedPeriod = 1,
  playEntranceOnMount = false,
  onEntranceConsumed,
  playRouteTransitionOnMount = false,
  onRouteTransitionConsumed,
}: {
  onBack: () => void;
  preview?: boolean;
  prepared?: { keeper: 'own' | 'guest'; gear: CareerPatch };
  onCancelSetup: () => void;
  selectedPeriod?: 1 | 2 | 3;
  playEntranceOnMount?: boolean;
  onEntranceConsumed?: () => void;
  playRouteTransitionOnMount?: boolean;
  onRouteTransitionConsumed?: (() => void) | undefined;
}): JSX.Element | null {
  const data = useTrainingSessionStore((s) => s.data);
  const completionQueryClient = useQueryClient();
  const completionReward = data?.completion_reward;
  useEffect(() => {
    if (completionReward) void completionQueryClient.invalidateQueries({ queryKey: ['profile'] });
  }, [completionReward, completionQueryClient]);
  const start = useTrainingSessionStore((s) => s.start);
  const optimisticAddShot = useTrainingSessionStore((s) => s.optimisticAddShot);
  const submitShot = useTrainingSessionStore((s) => s.submitShot);
  const applyState = useTrainingSessionStore((s) => s.applyState);
  const refreshDaily = useDailyStore((s) => s.refresh);
  const [initialTrainingDebugSettings] = useState(() =>
    trainingDebugSettingsForHost(
      window.location.hostname,
      readTrainingHitboxesVisible(),
      readTrainingSpeedOverrides(),
    ),
  );
  const [hitboxesVisible, setHitboxesVisible] = useState(
    initialTrainingDebugSettings.hitboxesVisible,
  );
  const [speedControlsOpen, setSpeedControlsOpen] = useState(false);
  const [trainingSpeedOverrides, setTrainingSpeedOverrides] = useState<SpeedOverrides | null>(
    initialTrainingDebugSettings.speedOverrides,
  );
  const [now, setNow] = useState(Date.now());
  const [dismissedResult, setDismissedResult] = useState<string | null>(null);
  const career=data?.career;
  const [keeper,setKeeper]=useState<'own'|'guest'>(prepared?.keeper ?? (career?.ownGoalie?'own':'guest'));
  const [entered,setEntered]=useState<string|null>(null);
  const available = Math.max(0, Math.min(100,data?.shots_limit ?? 0) - (data?.shots_taken ?? 0));
  const confirmed = useRef<TrainingStateResponse | null>(null);
  const [entryStart, setEntryStart] = useState(0);
  const [entryMs,setEntryMs]=useState(0);
  const activeEntry=!!career && !!entered && entered===data?.training_seed;
  const iceSeed = !preview && activeEntry && data?.state === 'active' ? entered : null;
  useEffect(() => {
    if (!iceSeed) return;
    // A missed update expires server-side. The next shot also confirms presence.
    const pulse = () => void updateTrainingPresence(iceSeed, true).catch(() => {});
    const timer = window.setInterval(pulse, 20000);
    return () => {
      window.clearInterval(timer);
      void updateTrainingPresence(iceSeed, false).catch(() => {});
    };
  }, [iceSeed]);
  const canShowTrainingDebugControls = initialTrainingDebugSettings.enabled && !career;
  const trainingPeriodNumber = data?.selected_period ?? selectedPeriod;
  const trainingDefaultSpeeds = useMemo(
    () => speedOverridesForPeriod(trainingPeriodNumber, data?.period_speed_presets),
    [data?.period_speed_presets, trainingPeriodNumber],
  );
  const effectiveTrainingSpeeds = trainingSpeedOverrides ?? trainingDefaultSpeeds;
  const isTrainingLocked = data?.gameplay_lock?.blocked === true;
  useGameplayLockRefresh(data?.gameplay_lock);
  const canStartTraining = !isTrainingLocked && (data?.state === 'idle' ||
    (!!career && data?.state==='active' && !activeEntry));

  const [choices,setChoices]=useState<Partial<Record<'own'|'guest',CareerPatch>>>({});
  const pending=useTrainingSessionStore(s=>s.inFlight);
  const startError=useTrainingSessionStore(s=>s.error);
  const choice=prepared?.gear ?? choices[keeper];
  const handleHitboxesChange = useCallback((next: boolean): void => {
    setHitboxesVisible(next);
    saveTrainingHitboxesVisible(next);
  }, []);
  const handleSpeedOverridesChange = useCallback((next: SpeedOverrides): void => {
    setTrainingSpeedOverrides(next);
    saveTrainingSpeedOverrides(next);
  }, []);
  const handleSpeedOverridesReset = useCallback((): void => {
    setTrainingSpeedOverrides(null);
    saveTrainingSpeedOverrides(null);
  }, []);
  const handleStartTraining = useCallback(async (): Promise<TrainingStateResponse | null> => {
    if (!canStartTraining) return null;
    if(!career)return start(selectedPeriod);
    const started=await start(1,career.amateur ? keeper : 'guest',career.amateur ? choice : undefined);
    if(started){
      confirmed.current=started;
      setEntryStart(started.shots_taken);
      setEntryMs(Date.now());
      setEntered(started.training_seed);
      setNow(Date.now());
    }
    return started;
  }, [canStartTraining, selectedPeriod, start,career,keeper,choice]);
  const submitTrainingShotAndRefreshDaily = useCallback(
    async (args: Parameters<typeof submitShot>[0]) => {
      const result = await submitShot(args);
      if (result !== null) void refreshDaily();
      return result;
    },
    [refreshDaily, submitShot],
  );

  useEffect(() => {
    if (data?.state !== 'closed' && !isTrainingLocked && !activeEntry) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [data?.state, isTrainingLocked,activeEntry]);

  if (!data) return null;

  const isTrainingActive = data.state === 'active';
  const isTrainingClosed = data.state === 'closed';
  const isTrainingPlayable = isTrainingActive && !isTrainingLocked && (!career||activeEntry);
  const leaveIce = () => {
    if (career && canStartTraining) {
      if (!pending) onCancelSetup();
      return;
    }
    // Wait for the authoritative shot before leaving the rink.
    const last = confirmed.current;
    if (activeEntry && last?.training_seed === entered && last.shots_taken !== data.shots_taken) return;
    onBack();
  };
  const trainingTeam=career?.team;
  const trainingEffects = openShotEffects(career?.gearVersion, career?.skater, career?.aim, trainingTeam);
  const timeOnIce = activeEntry ? Math.max(0, now - entryMs) : 0;
  const entryShots = activeEntry ? (confirmed.current?.shots_taken ?? entryStart) - entryStart : 0;
  const enduranceBonus = openEndurancePercent(entryShots);
  const nextDayAt = new Date(data.next_day_starts_at).getTime();
  const nextDayRemaining = Math.max(0, nextDayAt - now);
  const lockEnd = data.gameplay_lock?.ends_at ? Date.parse(data.gameplay_lock.ends_at) : 0;
  const trainingTimer = isTrainingLocked
    ? lockEnd > 0
      ? formatHms(Math.max(0, lockEnd - now))
      : 'ИГРА'
    : isTrainingClosed
      ? formatHms(nextDayRemaining)
      : String(data.shots_limit);
  const trainingTimerLabel = isTrainingLocked
    ? lockEnd > 0
      ? 'ДО ИГРЫ'
      : 'СТАТУС'
    : isTrainingClosed
      ? 'ДО ОБНОВЛЕНИЯ'
      : 'ЛИМИТ';
  return (
    <>
      {isTrainingClosed && data.completion_reward && dismissedResult !== data.day_date && (
        <TrainingCompletionModal gainedLevels={career?.gainedLevels} goals={data.goals} shots={data.shots_taken} reward={data.completion_reward} comparison={data.completion_comparison ?? null} onClose={prepared ? onBack : () => setDismissedResult(data.day_date)} />
      )}
      <PlayView<TrainingStateResponse>
        suppressedByModal={!isTrainingPlayable && !(prepared && canStartTraining)}
        readyPresence={prepared && canStartTraining ? { playerReady: true, goalieReady: true } : undefined}
        hideSoundAction={!!prepared}
        rinkCover={!prepared && career && canStartTraining && (
          <TrainingSetup
            mode={career.amateur ? keeper : 'beginner'}
            playerFatigue={data.preparation?.player ?? career.skater.player.fatigue}
            goalieFatigue={data.preparation?.goalie ?? trainingTeam?.goalie.fatigue}
            disabled={pending}
            gear={choice ?? {}}
            change={patch => setChoices(prev => ({ ...prev, [keeper]: mergeTrainingGear(prev[keeper], patch) }))}
            error={startError}
          >
            {career.amateur && <>
              <SegmentedTabs ariaLabel="Вратарь"
                items={[{ id: 'guest', label: 'Клубный' }, { id: 'own', label: 'Свой' }]}
                activeTab={keeper} onChange={setKeeper} disabled={pending} />
              <p className="training-rink-hint" aria-live="polite">
                {keeper === 'own' ? 'Устают оба. Запас питания общий.' :
                  'Стандартный вратарь лиги. Твой вратарь отдыхает.'}
              </p>
            </>}
            {available > 0 && (
              <OpenRewards
                shots={available}
                own={career.amateur && keeper === 'own'}
                skillUnits={data.preparation?.skillUnits}
                playerRewards={data.preparation?.playerRewards}
                goalieRewards={data.preparation?.goalieRewards}
              />
            )}
          </TrainingSetup>
        )}
        showIceCar={isTrainingClosed || isTrainingLocked}
        maintenanceMode="flood"
        playEntranceOnMount={isTrainingPlayable ? playEntranceOnMount : false}
        onEntranceConsumed={onEntranceConsumed}
        playRouteTransitionOnMount={playRouteTransitionOnMount}
        onRouteTransitionConsumed={onRouteTransitionConsumed}
        onBack={leaveIce}
        active={isTrainingPlayable}
        seed={data.training_seed}
        goalieId={data.goalie_id}
        periodNumber={data.selected_period ?? selectedPeriod}
        scoreboardPeriodNumber={1}
        scoreboardPeriodsTotal={1}
        scoreboardModel={career && !isTrainingLocked && !isTrainingClosed ? ({ goals, shots }) => {
          const percent = shots ? 100 * goals / shots : 0;
          return { rows: [{ id: 'open', metrics: [
            { id: 'goals', label: 'ГОЛЫ', value: String(goals) },
            { id: 'shots', label: 'БРОСКИ', value: shots + '/' + data.shots_limit },
            { id: 'accuracy', label: 'ТОЧНОСТЬ', value: shots ? percent.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%' : '—' },
            { id: 'time', label: 'НА ЛЬДУ', value: formatMs(timeOnIce) },
          ] }] };
        } : undefined}
        iceFatigue={career ? { skater: career.skater, ownGoalie: trainingTeam } : undefined}
        stickEffects={trainingEffects}
        shooterMotionTime={career ? (_scene,_pauses,ms)=>classicMotion(career.skater,ms).motion:undefined}
        duelCondition={career ? (elapsed,_speeds,_reusable,ms)=>classicCondition(career.skater,ms??elapsed):undefined}
        courtMotionTime={trainingTeam ? (target,ms)=>target==='goalie'?classicKeeperTime(trainingTeam,ms):ms : undefined}
        shotResolver={trainingTeam ? context=>{
          const shot=classicShot({attack:trainingTeam,defense:trainingTeam,practiceGap:trainingEffects.practiceGap,sceneMs:context.input.tapTime,
            shooterMs:context.input.shooterTapTime??context.input.tapTime,seed:context.seed,index:context.shotIndex,offsets:context.phaseOffsets});
          return {...shot.result,post:shot.post,contactMs:shot.flightMs,saveBox:shot.saveBox};
        }:undefined}
        periodSpeedPresets={data.period_speed_presets}
        speedOverrides={career ? undefined : trainingSpeedOverrides ?? undefined}
        sessionStartedAt={data.started_at}
        serverNow={data.server_now}
        receivedAtPerformanceMs={data.received_at_performance_ms}
        goals={data.goals}
        shots={data.shots_taken}
        shotsTotal={data.shots_limit}
        timer={trainingTimer}
        timerLabel={trainingTimerLabel}
        scoreboardNotice={isTrainingLocked ? gameplayLockCopy(data.gameplay_lock!, now) : prepared && startError ? startError : undefined}
        shotButtonLabel={
          isTrainingPlayable
            ? undefined
            : canStartTraining
              ? 'НАЧАТЬ'
              : isTrainingLocked
                ? 'ЛЁД ГОТОВИТСЯ'
                : 'ТРЕНИРОВКА ЗАВЕРШЕНА'
        }
        inactiveAction={canStartTraining && !pending ? handleStartTraining : undefined}
        entranceBeforeInactiveAction={!career}
        backLabel="К тренировке"
        statusNoticeUnderScoreboard
        statusNotice={isTrainingPlayable && enduranceBonus > 0
          ? `Серия ${entryShots} · +${enduranceBonus}% к выносливости`
          : undefined}
        optimisticAddShot={optimisticAddShot}
        submitShot={submitTrainingShotAndRefreshDaily}
        applyState={next => {
          if (activeEntry && next.training_seed === entered) confirmed.current = next;
          applyState(next);
        }}
        hitboxesVisible={hitboxesVisible}
        playerOptions={TRAINING_STREET_PLAYER_OPTIONS}
        goalieOptions={TRAINING_AMATEUR_GOALIE_OPTIONS}
        cosmeticAppearanceMode="training"
        overlayControls={
          canShowTrainingDebugControls ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <TrainingHitboxesToggle checked={hitboxesVisible} onChange={handleHitboxesChange} />
              <TrainingSpeedControls
                value={effectiveTrainingSpeeds}
                defaults={trainingDefaultSpeeds}
                open={speedControlsOpen}
                onOpen={() => setSpeedControlsOpen(true)}
                onClose={() => setSpeedControlsOpen(false)}
                onChange={handleSpeedOverridesChange}
                onReset={handleSpeedOverridesReset}
              />
            </div>
          ) : undefined
        }
      />
    </>
  );
}

interface DailyPeriodPreviewState {
  shots: number;
  goals: number;
}

export function DailyPeriodPreviewScreen(): JSX.Element {
  const navigate = useNavigate();
  const [state, setState] = useState<DailyPeriodPreviewState>({ shots: 0, goals: 0 });
  const stateRef = useRef(state);
  stateRef.current = state;

  const applyPreviewState = useCallback((next: DailyPeriodPreviewState): void => {
    stateRef.current = next;
    setState(next);
  }, []);

  return (
    <>
      <div className="visually-hidden">
        <div>Предпросмотр · ежедневная игра</div>
        <div>2-й период</div>
      </div>
      <PlayView<DailyPeriodPreviewState>
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => navigate('/demo')}
        backLabel="К демо"
        active={state.shots < 30}
        seed="daily-period-two-preview"
        goalieId="rookie"
        periodNumber={2}
        showPeriodFatigueNotice
        goals={state.goals}
        shots={state.shots}
        shotsTotal={30}
        timer="20:00"
        optimisticAddShot={(claimedResult) => {
          applyPreviewState({
            shots: stateRef.current.shots + 1,
            goals: stateRef.current.goals + (claimedResult === 'goal' ? 1 : 0),
          });
        }}
        submitShot={async ({ claimedResult }) => ({
          serverResult: claimedResult,
          state: stateRef.current,
        })}
        applyState={applyPreviewState}
        {...dailyCharacterVisuals(false)}
      />
    </>
  );
}

export function DemoScreen(): JSX.Element {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME ?? '';
  const [demoState, setDemoState] = useState<DemoSessionState>(() => createDemoSessionState());
  const demoStateRef = useRef(demoState);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [vkError, setVkError] = useState<string | null>(null);
  const [vkPending, setVkPending] = useState(false);
  demoStateRef.current = demoState;

  const telegramMutation = useMutation<AuthSession, Error, TelegramAuthPayload>({
    mutationFn: (payload) =>
      apiFetch<AuthSession>('/auth/telegram', {
        method: 'POST',
        body: JSON.stringify({ ...payload, timezone: detectTimezone() }),
      }),
    onSuccess: (session) => {
      setSession(session);
      navigate('/', { replace: true });
    },
  });

  const submitDemoShot = useCallback(
    async ({
      claimedResult,
    }: {
      shotIndex: number;
      input: ShotInputPayload;
      claimedResult: ShotResultType;
    }): Promise<{ serverResult: ShotResultType; state: DemoSessionState }> => {
      const next = advanceDemoSessionShot(demoStateRef.current, claimedResult);
      demoStateRef.current = next;
      return { serverResult: claimedResult, state: next };
    },
    [],
  );

  const applyDemoState = useCallback((next: DemoSessionState): void => {
    demoStateRef.current = next;
    setDemoState(next);
    if (next.status === 'finished') setCompletionOpen(true);
  }, []);

  const handleVkLogin = useCallback(async (): Promise<void> => {
    setVkError(null);
    setVkPending(true);
    try {
      await startVkOAuth();
    } catch (err) {
      setVkPending(false);
      setVkError(err instanceof Error ? err.message : 'Ошибка входа через ВКонтакте');
    }
  }, []);

  return (
    <>
      <PlayView<DemoSessionState>
        suppressedByModal={completionOpen}
        showIceCar={completionOpen}
        maintenanceMode={completionOpen ? 'flood' : 'scrape'}
        onBack={() => navigate('/login', { replace: true })}
        active={demoState.status === 'active'}
        seed={demoState.seed}
        goalieId={DEMO_GOALIE_ID}
        periodNumber={DEMO_PERIOD_NUMBER}
        periodsTotal={DEMO_TOTAL_PERIODS}
        goals={demoState.goals}
        shots={demoState.shotsTaken}
        shotsTotal={DEMO_SHOTS_PER_PERIOD}
        timer="ДЕМО"
        timerLabel="РЕЖИМ"
        speedOverrides={DEMO_SPEED_OVERRIDES}
        {...demoCharacterVisuals()}
        backLabel="На вход"
        optimisticAddShot={() => {}}
        submitShot={submitDemoShot}
        applyState={applyDemoState}
      />

      {completionOpen && (
        <DemoCompletionModal
          goals={demoState.goals}
          shots={demoState.shotsTaken}
          botUsername={botUsername}
          telegramPending={telegramMutation.isPending}
          telegramError={telegramMutation.error}
          vkPending={vkPending}
          vkError={vkError}
          onTelegramAuth={(payload) => telegramMutation.mutate(payload)}
          onVkLogin={() => void handleVkLogin()}
        />
      )}
    </>
  );
}

export const DEMO_SPEED_OVERRIDES: SpeedOverrides = {
  goalFreq: 0.35,
  goalieFreq: 0.4,
  shooterFreq: 0.45,
  puckSpeed: 1,
};

export function DemoCompletionModal({
  goals,
  shots,
  botUsername,
  telegramPending,
  telegramError,
  vkPending,
  vkError,
  onTelegramAuth,
  onVkLogin,
}: {
  goals: number;
  shots: number;
  botUsername: string;
  telegramPending: boolean;
  telegramError: Error | null;
  vkPending: boolean;
  vkError: string | null;
  onTelegramAuth: (payload: TelegramAuthPayload) => void;
  onVkLogin: () => void;
}): JSX.Element {
  const goalRate = formatGoalRate(goals, shots);
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Демо завершено"
      style={{ zIndex: 430 }}
    >
      <div className="modal-card demo-completion-modal">
        <h2 className="modal-title">Первый период сыгран</h2>
        <p className="modal-copy">
          Необходимо войти, чтобы играть сезон, сохранять прогресс и открывать новые
          режимы&nbsp;игры
        </p>

        <div
          style={{
            marginTop: 18,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          <TotalCell label="БРОСКИ" value={`${shots}/${DEMO_SHOTS_PER_PERIOD}`} />
          <TotalCell label="ГОЛЫ" value={String(goals)} />
          <TotalCell label="ТОЧНОСТЬ" value={goalRate} />
        </div>

        <div
          style={{
            marginTop: 20,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <button
            type="button"
            className="btn login-screen__auth-button login-screen__auth-button--vk"
            disabled={vkPending}
            onClick={onVkLogin}
            style={{
              padding: '0 14px',
              background: 'var(--liquid-selected-bg)',
              color: '#ffffff',
              justifyContent: 'center',
              fontWeight: 700,
              letterSpacing: 0,
              boxShadow: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            <img
              src="/icons/vk-community.png"
              alt=""
              aria-hidden="true"
              className="login-screen__auth-icon"
            />
            Войти через ВКонтакте
          </button>

          <TelegramLoginButton botUsername={botUsername} onAuth={onTelegramAuth} />

          {(telegramPending || telegramError || vkError) && (
            <div
              role="alert"
              style={{
                minHeight: 18,
                color: telegramError || vkError ? 'var(--red-deep)' : 'var(--muted)',
                fontSize: 13,
                fontWeight: 700,
                lineHeight: 1.35,
              }}
            >
              {telegramPending
                ? 'Проверяем профиль...'
                : telegramError
                  ? telegramError instanceof ApiError
                    ? telegramError.message
                    : 'Ошибка входа'
                  : vkError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
