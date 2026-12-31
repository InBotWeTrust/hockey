import { contactPose, saveText, type SaveBox } from './savePose';
import { IceFatigueRing } from './IceIndicator.js';
import { IceContact } from './renderer/IceContact.js';
import { SoundButton } from '../audio/SoundControls.js';
import { useMatchAudio, venue } from '../audio/hockey.js';
import { usePlayLayout } from './usePlayLayout';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { resolveCosmeticAppearance, type CosmeticAppearanceMode } from './cosmeticAppearance.js';
import { ShotSubmissionQueue } from './shotSubmissionQueue.js';
import { gameInteractionProps } from './gameInteraction.js';
import { formatMs } from './formatTime.js';
export { formatMs } from './formatTime.js';
import { scoredActiveDeltaMs } from '../components/duel/scoredClock.js';
import { LONG_COURT_RINK_ASPECT_RATIO, LONG_COURT_GAME_LAYER_STYLE } from './matchCourt.js';
export { LONG_COURT_GAME_LAYER_STYLE } from './matchCourt.js';
import { PERSPECTIVE_PLAYER_OPTIONS, PERSPECTIVE_GOAL_OPTIONS, PERSPECTIVE_GOALIE_OPTIONS, PERSPECTIVE_PUCK_OPTIONS } from './perspectiveActors.js';
export { TRAINING_AMATEUR_GOALIE_OPTIONS, PERSPECTIVE_PLAYER_OPTIONS, PERSPECTIVE_GOAL_OPTIONS, PERSPECTIVE_GOALIE_OPTIONS, PERSPECTIVE_PUCK_OPTIONS } from './perspectiveActors.js';
import {resolveCyberpunkCourtShot,type WindGust,type CyberpunkRules,type CyberpunkPanelEvent} from '@hockey/game-core';
import { SnowBurst } from './renderer/SnowBurst.js';
import type { SkidVisual } from './loop.js';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Container } from 'pixi.js';
import type { Application, Ticker } from 'pixi.js';
import { cityFor } from '../audio/city.js';
import { useCourtAudio } from '../audio/challenge.js';
import { Home } from 'lucide-react';
import {
  type ClassicSkater,
  type ClassicTeam,
  GOALIE_SIZE,
  EPISODE_GOALIE_WIDTH,
  getPerspectiveCourtGoalieHitbox,
  GOALIE_Y,
  GOAL_OPENING,
  PUCK_START,
  RINK,
  SHOOTER_AMPLITUDE,
  SHOOTER_CENTER_X,
  STICK_NEUTRAL,
  deriveShotSeed,
  getDailyPeriodSpeedPreset,
  getGoalie,
  getSessionPhaseOffsets,
  resolveShot,
  getBeachPuckSpeed, type BonusChallengeCondition,
  resolveBeachCourtShot, sampleBeachPuddles, sampleBeachPuckPosition,
  type BonusChallengeEnvironmentRules,
  simulateGoal,
  simulateGoalie,
  type DailyPeriodSpeedPreset,
  type DuelPlayerCondition,
  type GoalieConfig,
  type SessionPhaseOffsets,
  type ShotInput,
  type ShotResult,
  type AdvancedTrainingEpisodeSample,
  type StickEffects,
  type BonusChallengeShotPause,
} from '@hockey/game-core';
import { useAuthStore } from '../auth/authStore.js';
import { triggerShotOutcomeHaptic } from '../feedback/haptics.js';
import {
  buildGameScoreboardModel,
  GameScoreboard,
  ScoreBoard,
  type GameScoreboardModel,
  type ScoreBoardOpponent,
} from '../components/ScoreBoard.js';
import { ResultModal, type ResultModalKind } from '../components/ResultModal.js';
import type { Scale } from './coords.js';
import { createGameLoop, type GameLoop, type GameLoopClocks, type SpeedOverrides } from './loop.js';
import { PixiStage } from './PixiStage.js';
import { FittedNotice } from './FittedNotice.js';
import { Goal, type GoalOptions } from './renderer/Goal.js';
import { Goalie, type GoalieOptions } from './renderer/Goalie.js';
import { Hitboxes, type HitboxesOptions } from './renderer/Hitboxes.js';
import { IceCar, iceCarPosAt, type IceMaintenanceMode } from './renderer/IceCar.js';
import { Player, type PlayerOptions } from './renderer/Player.js';
import { BeachWind, type BeachWindTarget } from './renderer/BeachWind.js';
import { BeachWater } from './renderer/BeachWater.js';
import { beachNoticeLabel } from './beachNotice.js';
import { projectBeachWaterY } from './beachWaterVisuals.js';
import { Puck, type PuckOptions } from './renderer/Puck.js';
import {
  puckOutcomeMotion,
  puckReboundObstacles,
  puckResultContact,
  reconcilePuckResultDisplayKind,
} from './puckOutcomeMotion.js';
import { SHOT_RESULT_PAUSE_MS } from './shotTiming.js';
import {
  TRAINING_LONG_COURT_BACKGROUND,
  TRAINING_NEW_COURT_BACKGROUND,
  TRAINING_NEW_COURT_BG_CROP_BOTTOM,
  TRAINING_NEW_COURT_HITBOX_GOALIE_HEIGHT_SCALE,
  TRAINING_NEW_COURT_HITBOX_GOALIE_INSET,
  TRAINING_NEW_COURT_HITBOX_GOALIE_WIDTH_SCALE,
  TRAINING_NEW_COURT_HITBOX_GOAL_HEIGHT_SCALE,
  TRAINING_NEW_COURT_HITBOX_GOAL_INSET,
  TRAINING_NEW_COURT_HITBOX_GOAL_WIDTH_SCALE,
  TRAINING_NEW_COURT_POST_EDGE_DISTANCE,
  distanceToNewTrainingCourtGoalEdge,
  resolveNewTrainingCourtShot,
  type TrainingCourtDesign,
} from './trainingNewCourt.js';

export interface PlayShotContext {
  input: ShotInput;
  goalieConfig: GoalieConfig;
  seed: string;
  shotIndex: number;
  stickEffects: StickEffects;
  phaseOffsets: SessionPhaseOffsets;
  shooterX: number;
}

export type PlayShotResolver = (context: PlayShotContext) => ShotResult & { contactMs?: number; post?: boolean; saveBox?: SaveBox | undefined };

export interface PlayResultPresentation {
  title?: string;
  details?: readonly string[];
  breakdown?: readonly { points: number; label: string }[];
  divider?: boolean;
}

type RouteCameraPhase = 'settled' | 'zoomed' | 'exiting';

const PLAY_ROUTE_TRANSITION_MS = 580;


function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function periodSpeedPresetFor(
  periodNumber: number,
  presets?: readonly DailyPeriodSpeedPreset[],
): DailyPeriodSpeedPreset {
  const exact = presets?.find((preset) => preset.periodNumber === periodNumber);
  if (exact) return exact;
  const normalized = Math.min(3, Math.max(1, Math.trunc(periodNumber))) as 1 | 2 | 3;
  return (
    presets?.find((preset) => preset.periodNumber === normalized) ??
    getDailyPeriodSpeedPreset(normalized)
  );
}

export function speedOverridesForPeriod(
  periodNumber: number,
  presets?: readonly DailyPeriodSpeedPreset[],
): SpeedOverrides {
  const preset = periodSpeedPresetFor(periodNumber, presets);
  return {
    goalFreq: preset.goalFrequency,
    goalieFreq: preset.goalieFrequency,
    shooterFreq: preset.shooterFrequency,
    puckSpeed: preset.puckSpeedPerMs,
  };
}

export function clampPuckSpeed(value: number): number {
  return Math.min(5, Math.max(0.2, Number(value.toFixed(4))));
}

function computeShooterX(t: number, freq: number): number {
  const period = 1000 / freq;
  const phase = (((t % period) + period) % period) / period;
  const tri = phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4;
  return SHOOTER_CENTER_X + SHOOTER_AMPLITUDE * tri;
}

function startIceCarLoop(
  iceCarRef: { current: IceCar | null },
  iceCarRafRef: { current: number | null },
  mountedRef: { current: boolean },
  scaleRef: { current: Scale },
  maintenanceModeRef: { current: IceMaintenanceMode },
): void {
  if (iceCarRafRef.current !== null) return;
  const iceCar = iceCarRef.current;
  if (!iceCar) return;

  iceCar.container.visible = true;
  let t0 = -1;
  const carStep = (rafTime: number): void => {
    if (!mountedRef.current) return;
    if (t0 < 0) t0 = rafTime;
    const pos = iceCarPosAt(rafTime - t0, maintenanceModeRef.current);
    iceCar.update(
      scaleRef.current,
      pos.x,
      pos.y,
      pos.rot,
      pos.variant,
      pos.heading,
      pos.mirrorX,
    );
    iceCarRafRef.current = requestAnimationFrame(carStep);
  };
  iceCarRafRef.current = requestAnimationFrame(carStep);
}

function stopIceCarLoop(
  iceCarRef: { current: IceCar | null },
  iceCarRafRef: { current: number | null },
): void {
  if (iceCarRafRef.current !== null) {
    cancelAnimationFrame(iceCarRafRef.current);
    iceCarRafRef.current = null;
  }
  if (iceCarRef.current) iceCarRef.current.container.visible = false;
}



const DUEL_STUMBLE_NOTICE_MS = 650;

function parseAspectRatio(value: string): number {
  const [widthRaw, heightRaw] = value.split('/');
  const width = Number(widthRaw?.trim());
  const height = Number(heightRaw?.trim());
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return RINK.width / RINK.height;
  }
  return width / height;
}

export function duelPrimaryButtonLabel(
  baseLabel: string,
  condition: DuelPlayerCondition | null,
): string {
  if (!condition || condition.canShoot) return baseLabel;
  if (condition.status === 'exhausted_stop') return 'ОТДЫХ';
  return baseLabel;
}

function slowdownPercent(condition: DuelPlayerCondition | null, periodSpeedRatio: number) {
  const speed = periodSpeedRatio * (condition?.shooterSpeedMultiplier ?? 1);
  return Math.min(100, Math.max(0, Math.round((1 - speed) * 100)));
}

export function duelFatigueNoticeLabel(
  condition: DuelPlayerCondition | null,
  periodSpeedRatio = 1,
  showPeriodFatigue = false,
): string | null {
  if (condition?.status === 'exhausted_stop') return 'Передышка · бросок недоступен';

  const isHeavy = condition?.status === 'nutrition_slowdown' || condition?.fatigueLevel === 'heavy';
  const isTired = condition?.status === 'tired';
  const effectiveSpeedRatio = periodSpeedRatio * (condition?.shooterSpeedMultiplier ?? 1);
  if (!isHeavy && !isTired && (!showPeriodFatigue || effectiveSpeedRatio >= 0.999)) return null;
  if (!Number.isFinite(effectiveSpeedRatio)) return null;
  const slowdown = slowdownPercent(condition, periodSpeedRatio);
  return `${isHeavy ? 'Сильная усталость' : 'Усталость'} · замедление ${slowdown}%`;
}

function sameDuelConditionUiState(
  left: DuelPlayerCondition | null,
  right: DuelPlayerCondition | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.status === right.status &&
    left.fatigueLevel === right.fatigueLevel &&
    left.canShoot === right.canShoot &&
    left.stumbleActive === right.stumbleActive &&
    Math.abs(left.shooterSpeedMultiplier - right.shooterSpeedMultiplier) < 0.0001 &&
    Math.abs(left.puckSpeedDelta - right.puckSpeedDelta) < 0.0001
  );
}

export interface PlayViewProps<TState> {
  suppressedByModal: boolean;
  showIceCar: boolean;
  onCaretakerTap?: (()=>void) | undefined;
  caretakerPlaying?: boolean;
  maintenanceMode?: IceMaintenanceMode | undefined;
  playEntranceOnMount?: boolean | undefined;
  onEntranceConsumed?: (() => void) | undefined;
  playRouteTransitionOnMount?: boolean | undefined;
  onRouteTransitionConsumed?: (() => void) | undefined;
  onBack: () => void;
  active: boolean;
  seed: string | null;
  goalieId: string | null;
  goalieConfig?: GoalieConfig | undefined;
  periodNumber: number;
  periodLabel?: string | undefined;
  scoreboardPeriodNumber?: number;
  periodSpeedPresets?: readonly DailyPeriodSpeedPreset[] | undefined;
  showPeriodFatigueNotice?: boolean | undefined;
  speedOverrides?: SpeedOverrides | undefined;
  stickEffects?: StickEffects | undefined;
  periodsTotal?: number;
  scoreboardPeriodsTotal?: number;
  goals: number;
  scoreLabel?: string | undefined;
  scoreboardGoals?: number | undefined;
  scoreboardShots?: number | undefined;
  scoreboardShotsTotal?: number | undefined;
  shots: number;
  shotIndexBase?: number | undefined;
  maxPendingShots?: 1 | 2;
  onShotSubmissionCountChange?: ((pending: number) => void) | undefined;
  onShotSubmissionAbandoned?: ((shotIndex: number) => void) | undefined;
  sceneShotIndex?: number | undefined;
  shotsTotal?: number | undefined;
  timer?: string | undefined;
  timerLabel?: string | undefined;
  autoShotDelayMs?: number | undefined;
  maxSceneTimeMs?: number | undefined;
  sceneTimeScale?: ((sceneMs: number) => number) | undefined;
  episodeSampler?: ((sceneMs: number) => AdvancedTrainingEpisodeSample) | undefined;
  practiceShotWindow?: { armStartMs: number; targetMs: number; endMs: number } | undefined;
  shotTriggerKey?: number | undefined;
  scoreboardNotice?: string | undefined;
  scoreboardModel?:
    | GameScoreboardModel
    | ((counters: { goals: number; shots: number; timer: string }) => GameScoreboardModel)
    | undefined;
  scoreboardAccessory?: ReactNode;
  iceAccessory?: ReactNode;
  shotButtonLabel?: string | undefined;
  hidePrimaryAction?: boolean | undefined;
  observationAction?: ((sceneMs: number) => void) | undefined;
  primaryActionBlocked?: boolean | undefined;
  inactiveAction?: (() => unknown | Promise<unknown>) | undefined;
  onInactiveActionStart?: (() => void) | undefined;
  entranceBeforeInactiveAction?: boolean | undefined;
  goalsOnlyWhileInactive?: boolean | undefined;
  separatePeriodClock?: boolean | undefined;
  continuousClockDuringResult?: boolean | undefined;
  waitForShotResponseBeforeResultClose?: boolean | undefined;
  freezeRenderingDuringResult?: boolean | undefined;
  holdSceneAfterResult?: boolean | undefined;
  resumeHeldResultKey?: number | undefined;
  preserveSceneOnModalReturn?: boolean | undefined;
  backLabel?: string | undefined;
  bottomInset?: string | undefined;
  sessionStartedAt?: string | null | undefined;
  serverNow?: string | null | undefined;
  receivedAtPerformanceMs?: number | undefined;
  initialSceneElapsedMs?: number | undefined;
  initialShooterElapsedMs?: number | undefined;
  freezeShooterInFlight?: boolean;
  initialFlightRemainingMs?: number | undefined;
  clockRebaseKey?: string | number | undefined;
  periodEndsAt?: number | undefined;
  resultPauseStartsAt?: string | undefined;
  resultPauseEndsAt?: string | undefined;
  periodRemainingMs?: number | undefined;
  getPeriodElapsedMs?: (() => number) | undefined;
  stopAtPeriodEnd?: boolean | undefined;
  shotResultPauseMs?: number | undefined;
  applyShotStateAtContact?: boolean | undefined;
  scoreboardEndsAt?: number | undefined;
  onTimerExpired?: (() => void | Promise<void>) | undefined;
  onSceneClock?: ((sceneElapsedMs: number, shooterElapsedMs: number) => void) | undefined;
  optimisticAddShot: (claimed: ShotResult['type']) => void;
  submitShot: (args: {
    shotIndex: number;
    input: ShotInput;
    claimedResult: ShotResult['type'];
  }) => Promise<{
    serverResult: ShotResult['type'];
    state: TState;
    isCurrent?: (() => boolean) | undefined;
    resultPresentation?: PlayResultPresentation | null | undefined;
  } | null>;
  applyState: (next: TState) => void;
  applyResolvedState?: ((next: TState) => void) | undefined;
  rinkLayer?: ReactNode;
  longCourtBackground?: string | undefined;
  rinkAspectRatio?: string | undefined;
  rinkBorderRadius?: number | string | undefined;
  rinkBorder?: string | undefined;
  hideScoreboard?: boolean | undefined;
  scoreboardDimmed?: boolean | undefined;
  overlayControls?: ReactNode;
  rinkOverlay?: ReactNode;
  rinkCover?: ReactNode;
  rinkUnderlay?: ReactNode;
  overlayControlsTop?: string | undefined;
  overlayControlsCentered?: boolean | undefined;
  gameLayerStyle?: CSSProperties | undefined;
  playerGrip?: 'left' | 'right' | undefined;
  playerOptions?: PlayerOptions | undefined;
  goalOptions?: GoalOptions | undefined;
  goalieOptions?: GoalieOptions | undefined;
  /** Explicit null means a duel opponent uses the default uniform. */
  opponentUniformSprites?: Record<string, string> | null;
  /** Opponent home arena supplies the fallback keeper, never the match background. */
  opponentArenaBackground?: string | null;
  cosmeticAppearanceMode?: CosmeticAppearanceMode;
  preloadAssets?: readonly string[] | undefined;
  puckOptions?: PuckOptions | undefined;
  hitboxesVisible?: boolean | undefined;
  hitboxesOptions?: HitboxesOptions | undefined;
  cyberpunkEnvironment?: {rules:CyberpunkRules;taps:readonly CyberpunkPanelEvent[]} | undefined;
  shotResolver?: PlayShotResolver | undefined;
  courtMotionTime?: ((target: 'goal' | 'goalie', sceneMs: number) => number) | undefined;
  skidVisual?: ((sceneMs: number) => SkidVisual | null) | undefined;
  beachGust?: ((sceneMs: number) => WindGust | null) | undefined;
  beachCleanupHint?: boolean | undefined;
  canStartAction?: (() => boolean) | undefined;
  onBeachWaterTap?: ((x: number, y: number, time: number) => boolean | Promise<boolean>) | undefined;
  beachEnvironment?: BonusChallengeEnvironmentRules['beach'] | undefined;
  shooterMotionTime?: ((sceneMs: number, pauses: readonly BonusChallengeShotPause[], shooterMs: number) => number) | undefined;
  duelCondition?:
    | ((
        elapsedMs: number,
        speeds: SpeedOverrides,
        reusable?: DuelPlayerCondition,
        shooterMs?: number,
      ) => DuelPlayerCondition | null)
    | undefined;
  iceFatigue?: {
    skater?: ClassicSkater;
    ownGoalie?: ClassicTeam | null | undefined;
  } | undefined;
  hudAddon?: ReactNode;
  rightHudAddon?: ReactNode;
  statusNotice?: ReactNode;
  statusNoticeTone?: 'success' | 'warning' | 'error' | 'slip' | 'magnetic' | undefined;
  statusNoticeClassName?: string | undefined;
  conditionNoticeOverride?: boolean | undefined;
  statusNoticeDelayMs?: number | undefined;
  statusNoticeUnderScoreboard?: boolean | undefined;
  noticesOnIce?: boolean | undefined;
  inlineResultNotice?: boolean | undefined;
  scoreboardOpponent?: ScoreBoardOpponent | undefined;
  readyPresence?: ReadyPresence | undefined;
  resultCopy?: Partial<Record<ResultModalKind, string>> | undefined;
  onSubmitError?: ((error: unknown) => void) | undefined;
  hideBackAction?: boolean | undefined;
  hideGoalie?: boolean | undefined;
  hideSoundAction?: boolean | undefined;
  trainingAudio?: boolean;
  hideRinkScoreboard?: boolean | undefined;
  onResultComplete?: (() => void) | undefined;
  onResultVisibilityChange?: ((visible: boolean) => void) | undefined;
  onShotResolved?:
    | ((context: PlayShotContext & { result: ShotResult; flightMs?: number }) => PlayResultPresentation | null)
    | undefined;
  reduceMotion?: boolean | undefined;
}

export interface ReadyPresence {
  playerReady: boolean;
  goalieReady: boolean;
  playerEntranceKey?: string | null | undefined;
  goalieEntranceKey?: string | null | undefined;
}

interface PlaySessionSnapshot {
  active: boolean;
  seed: string | null;
  goalieId: string | null;
  goalieConfig: GoalieConfig | null;
  periodNumber: number;
  shots: number;
  shotIndexBase: number;
  shotsTotal: number | undefined;
}

export const TRAINING_STREET_PLAYER_OPTIONS: PlayerOptions = {
  ...PERSPECTIVE_PLAYER_OPTIONS,
  spriteUrls: {
    left: '/sprites/street-player-left.webp',
    right: '/sprites/street-player-right.webp',
  },
  shotSpriteUrls: {
    left: '/sprites/street-player-left-shoot.webp',
    right: '/sprites/street-player-right-shoot.webp',
  },
};

export const TRAINING_COURSE_GOAL_OPTIONS: GoalOptions = {
  ...PERSPECTIVE_GOAL_OPTIONS,
  spriteUrl: '/sprites/training-course-goal-transparent.png',
  gateAspect: 1533 / 1026,
};

const PERSPECTIVE_HITBOX_OPTIONS: HitboxesOptions = {
  goalWidthScale: TRAINING_NEW_COURT_HITBOX_GOAL_WIDTH_SCALE,
  goalHeightScale: TRAINING_NEW_COURT_HITBOX_GOAL_HEIGHT_SCALE,
  goalInset: TRAINING_NEW_COURT_HITBOX_GOAL_INSET,
  goalieWidthScale: TRAINING_NEW_COURT_HITBOX_GOALIE_WIDTH_SCALE,
  goalieHeightScale: TRAINING_NEW_COURT_HITBOX_GOALIE_HEIGHT_SCALE,
  goalieInset: TRAINING_NEW_COURT_HITBOX_GOALIE_INSET,
};

interface PlaySessionTiming {
  freezeShooterInFlight?: boolean;
  initialFlightRemainingMs?: number | undefined;
  sessionStartedAt: string | null;
  serverNow: string | null;
  receivedAtPerformanceMs: number | null;
  resultPauseStartsAt?: string | null;
  resultPauseEndsAt?: string | null;
  initialSceneElapsedMs?: number | null;
  initialShooterElapsedMs?: number | null;
}

export function computeInitialPlayClocks(timing: PlaySessionTiming): GameLoopClocks {
  const receivedAt = timing.receivedAtPerformanceMs ?? performance.now();
  const wallElapsed = Math.max(0, performance.now() - receivedAt);
  const serverNowMsForPause = timing.serverNow ? Date.parse(timing.serverNow) : 0;
  const clientElapsed = scoredActiveDeltaMs(serverNowMsForPause, serverNowMsForPause + wallElapsed,
    timing.resultPauseStartsAt, timing.resultPauseEndsAt);
  if (timing.initialSceneElapsedMs != null && timing.initialShooterElapsedMs != null) {
    // A snapshot can arrive while the puck is still travelling. Only the rink advances until contact.
    // ISO timestamps lose the fractional part of a flight. Prefer the exact simulation duration.
    const flight = timing.initialFlightRemainingMs ?? (timing.freezeShooterInFlight && timing.resultPauseStartsAt
      ? Math.max(0, Date.parse(timing.resultPauseStartsAt) - serverNowMsForPause) : 0);
    return {
      ...(flight > wallElapsed ? {remainingFlightMs: flight - wallElapsed} : {}),
      sceneElapsedMs: Math.max(0, timing.initialSceneElapsedMs) + clientElapsed,
      shooterElapsedMs: Math.max(0, timing.initialShooterElapsedMs) + Math.max(0, clientElapsed - flight),
    };
  }
  if (!timing.sessionStartedAt || !timing.serverNow) {
    return { sceneElapsedMs: 0, shooterElapsedMs: 0 };
  }
  const started = Date.parse(timing.sessionStartedAt);
  const serverNowMs = Date.parse(timing.serverNow);
  if (!Number.isFinite(started) || !Number.isFinite(serverNowMs)) {
    return { sceneElapsedMs: 0, shooterElapsedMs: 0 };
  }
  const elapsedMs = Math.max(0, serverNowMs - started) + clientElapsed;
  return { sceneElapsedMs: elapsedMs, shooterElapsedMs: elapsedMs };
}

export function computeInitialElapsedMs(timing: PlaySessionTiming): number {
  return computeInitialPlayClocks(timing).sceneElapsedMs;
}

export function resolveLongCourtBackgroundPlacement(backgroundUrl: string): {
  top: string;
  height: string;
} {
  return backgroundUrl.includes('/bonus-games/nhl-cities/arenas/')
    ? { top: '-0.25%', height: '100.25%' }
    : { top: '0', height: '100%' };
}

function TrainingPerspectiveRink({
  design = 'standard',
  scoreboard,
  longBackground = TRAINING_LONG_COURT_BACKGROUND,
}: {
  design?: TrainingCourtDesign | undefined;
  scoreboard?: ReactNode;
  longBackground?: string | undefined;
}): JSX.Element {
  const isLong = design === 'long';
  const longBackgroundPlacement = resolveLongCourtBackgroundPlacement(longBackground);
  return (
    <div
      role="img"
      aria-label="Игровая площадка в перспективе"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'hidden',
        background: '#dceaf5',
      }}
    >
      <img
        src={isLong ? longBackground : TRAINING_NEW_COURT_BACKGROUND}
        alt=""
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: isLong ? longBackgroundPlacement.top : '0',
          left: 0,
          right: 0,
          width: '100%',
          height: isLong
            ? longBackgroundPlacement.height
            : `calc(100% + ${TRAINING_NEW_COURT_BG_CROP_BOTTOM})`,
          objectFit: 'cover',
        }}
      />
      {isLong && (
        <div
          aria-hidden={scoreboard ? undefined : true}
          className="game-scoreboard-overlay"
          style={{
            position: 'absolute',
            top: '3%',
            left: '50%',
            width: '86%',
            maxWidth: 404,
            transform: 'translateX(-50%)',
            containerType: 'inline-size',
          }}
        >
          {scoreboard}
        </div>
      )}
    </div>
  );
}

export function PlayView<TState>({
  suppressedByModal,
  showIceCar,
  onCaretakerTap,
  caretakerPlaying=false,
  maintenanceMode = 'scrape',
  playEntranceOnMount = false,
  onEntranceConsumed,
  playRouteTransitionOnMount = false,
  onRouteTransitionConsumed,
  onBack,
  active,
  seed,
  goalieId,
  goalieConfig,
  periodNumber,
  periodLabel,
  scoreboardPeriodNumber,
  periodSpeedPresets,
  showPeriodFatigueNotice = false,
  speedOverrides,
  stickEffects = STICK_NEUTRAL,
  periodsTotal = 3,
  scoreboardPeriodsTotal,
  goals,
  scoreLabel,
  scoreboardGoals,
  scoreboardShots,
  scoreboardShotsTotal,
  shots,
  shotIndexBase,
  maxPendingShots = 1,
  onShotSubmissionCountChange,
  onShotSubmissionAbandoned,
  sceneShotIndex,
  shotsTotal,
  timer,
  timerLabel,
  autoShotDelayMs,
  maxSceneTimeMs,
  sceneTimeScale,
  episodeSampler,
  practiceShotWindow,
  shotTriggerKey,
  scoreboardNotice,
  scoreboardModel,
  scoreboardAccessory,
  iceAccessory,
  shotButtonLabel = 'БРОСОК',
  hidePrimaryAction = false,
  observationAction,
  primaryActionBlocked = false,
  inactiveAction,
  onInactiveActionStart,
  entranceBeforeInactiveAction = false,
  goalsOnlyWhileInactive = false,
  separatePeriodClock = false,
  continuousClockDuringResult = false,
  waitForShotResponseBeforeResultClose = false,
  freezeRenderingDuringResult = false,
  holdSceneAfterResult = false,
  resumeHeldResultKey,
  preserveSceneOnModalReturn = false,
  backLabel = 'К режимам',
  bottomInset = 'var(--app-play-safe-bottom)',
  sessionStartedAt,
  serverNow,
  receivedAtPerformanceMs,
  initialSceneElapsedMs,
  initialShooterElapsedMs,
  freezeShooterInFlight = false,
  initialFlightRemainingMs,
  clockRebaseKey,
  periodEndsAt,
  periodRemainingMs,
  resultPauseStartsAt,
  resultPauseEndsAt,
  getPeriodElapsedMs,
  stopAtPeriodEnd = false,
  shotResultPauseMs,
  applyShotStateAtContact = false,
  scoreboardEndsAt,
  onTimerExpired,
  onSceneClock,
  optimisticAddShot,
  submitShot,
  applyState,
  applyResolvedState,
  rinkLayer,
  longCourtBackground,
  rinkAspectRatio = LONG_COURT_RINK_ASPECT_RATIO,
  rinkBorderRadius = 36,
  rinkBorder = '3px solid #1e3a5f',
  hideScoreboard = true,
  scoreboardDimmed = false,
  overlayControls,
  rinkOverlay,
  rinkCover,
  rinkUnderlay,
  overlayControlsTop,
  overlayControlsCentered = false,
  gameLayerStyle = LONG_COURT_GAME_LAYER_STYLE,
  playerGrip,
  playerOptions = PERSPECTIVE_PLAYER_OPTIONS,
  goalOptions = PERSPECTIVE_GOAL_OPTIONS,
  goalieOptions = PERSPECTIVE_GOALIE_OPTIONS,
  opponentUniformSprites,
  opponentArenaBackground,
  cosmeticAppearanceMode = 'all',
  preloadAssets,
  puckOptions = PERSPECTIVE_PUCK_OPTIONS,
  hitboxesVisible = false,
  hitboxesOptions = PERSPECTIVE_HITBOX_OPTIONS,
  cyberpunkEnvironment,
  shotResolver = resolveNewTrainingCourtShot,
  duelCondition,
  shooterMotionTime,
  beachEnvironment,
  onBeachWaterTap,
  canStartAction,
  beachCleanupHint = false,
  courtMotionTime,
  skidVisual,
  beachGust,
  iceFatigue,
  hudAddon,
  rightHudAddon,
  statusNotice,
  statusNoticeTone,
  statusNoticeClassName,
  conditionNoticeOverride,
  statusNoticeDelayMs = 0,
  statusNoticeUnderScoreboard = false,
  noticesOnIce = false,
  inlineResultNotice = false,
  scoreboardOpponent,
  readyPresence,
  resultCopy,
  onSubmitError,
  hideBackAction = false,
  hideGoalie = false,
  hideSoundAction = false,
  trainingAudio = false,
  hideRinkScoreboard = false,
  onResultComplete,
  onResultVisibilityChange,
  onShotResolved,
  reduceMotion = false,
}: PlayViewProps<TState>): JSX.Element {
  const session: PlaySessionSnapshot = useMemo(
    () => ({
      active,
      seed,
      goalieId,
      goalieConfig: goalieConfig ?? null,
      periodNumber,
      shots,
      shotIndexBase: shotIndexBase ?? shots,
      shotsTotal,
    }),
    [active, seed, goalieId, goalieConfig, periodNumber, shots, shotIndexBase, shotsTotal],
  );
  const [visibleStatusNotice, setVisibleStatusNotice] = useState<ReactNode>(null);

  useEffect(() => {
    if (!statusNotice) {
      setVisibleStatusNotice(null);
      return undefined;
    }
    const timer = window.setTimeout(
      () => setVisibleStatusNotice(statusNotice),
      statusNoticeDelayMs,
    );
    return () => window.clearTimeout(timer);
  }, [statusNotice, statusNoticeDelayMs]);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sceneShotIndexRef = useRef(sceneShotIndex);
  sceneShotIndexRef.current = sceneShotIndex;
  const onSceneClockRef = useRef(onSceneClock);
  onSceneClockRef.current = onSceneClock;
  const periodExpiredRef = useRef(false);
  const expiryCheckRef = useRef<() => boolean>(() => false);
  const sampledPeriodElapsed = getPeriodElapsedMs?.();
  const serverClockNow = (): number => {
    const timestamp = serverNow ? Date.parse(serverNow) : NaN;
    return Number.isFinite(timestamp) && receivedAtPerformanceMs !== undefined
      ? timestamp + Math.max(0, performance.now() - receivedAtPerformanceMs)
      : Date.now();
  };
  expiryCheckRef.current = () => stopAtPeriodEnd && periodEndsAt !== undefined && (
    getPeriodElapsedMs ? getPeriodElapsedMs() >= ((sampledPeriodElapsed ?? 0) + (periodRemainingMs ?? 0)) : serverClockNow() >= periodEndsAt
  );
  const maxSceneTimeRef = useRef(maxSceneTimeMs);
  maxSceneTimeRef.current = maxSceneTimeMs;
  const sceneTimeScaleRef = useRef(sceneTimeScale);
  sceneTimeScaleRef.current = sceneTimeScale;
  const episodeSamplerRef = useRef(episodeSampler);
  episodeSamplerRef.current = episodeSampler;
  const practiceShotWindowRef = useRef(practiceShotWindow);
  practiceShotWindowRef.current = practiceShotWindow;
  const queuedPracticeShotRef = useRef<number | null>(null);
  const queuedShotHandlerRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    queuedPracticeShotRef.current = null;
  }, [active, clockRebaseKey, practiceShotWindow?.targetMs]);
  const sessionTimingRef = useRef<PlaySessionTiming>({
    freezeShooterInFlight,
    initialFlightRemainingMs,
    resultPauseStartsAt: resultPauseStartsAt ?? null,
    resultPauseEndsAt: resultPauseEndsAt ?? null,
    sessionStartedAt: sessionStartedAt ?? null,
    serverNow: serverNow ?? null,
    receivedAtPerformanceMs: receivedAtPerformanceMs ?? null,
    initialSceneElapsedMs: initialSceneElapsedMs ?? null,
    initialShooterElapsedMs: initialShooterElapsedMs ?? null,
  });
  sessionTimingRef.current = {
    freezeShooterInFlight,
    initialFlightRemainingMs,
    resultPauseStartsAt: resultPauseStartsAt ?? null,
    resultPauseEndsAt: resultPauseEndsAt ?? null,
    sessionStartedAt: sessionStartedAt ?? null,
    serverNow: serverNow ?? null,
    receivedAtPerformanceMs: receivedAtPerformanceMs ?? null,
    initialSceneElapsedMs: initialSceneElapsedMs ?? null,
    initialShooterElapsedMs: initialShooterElapsedMs ?? null,
  };

  const scaleRef = useRef<Scale>({ factor: 1, offsetX: 0, offsetY: 0 });
  const rinkShellRef = useRef<HTMLDivElement | null>(null);
  const loopRef = useRef<GameLoop | null>(null);
  const beachEnvironmentRef = useRef(beachEnvironment);
  beachEnvironmentRef.current = beachEnvironment;
  const waterRulesRef = useRef(beachEnvironment?.puddles);
  const [hasCleanedBeachWater, setHasCleanedBeachWater] = useState(false);
  const beachCleanupHintRef = useRef(false);
  beachCleanupHintRef.current = beachCleanupHint && !hasCleanedBeachWater;
  const canStartActionRef = useRef(canStartAction);
  canStartActionRef.current = canStartAction;
  const courtMotionTimeRef = useRef(courtMotionTime);
  courtMotionTimeRef.current = courtMotionTime;
  const skidVisualRef = useRef(skidVisual);
  skidVisualRef.current = skidVisual;
  const iceContactRef = useRef<IceContact | null>(null);
  const snowBurstRef = useRef<SnowBurst | null>(null);
  const challengeCue = beachGust ? 'gust' : skidVisual ? 'slope' : null;
  const city = cityFor(longCourtBackground);

  const audioRoom=trainingAudio||cosmeticAppearanceMode==='training'||episodeSampler?'training':hideSoundAction?'season':'hockey';
  const { events: challengeEventsRef, muted } = useCourtAudio(challengeCue, active, periodNumber, city,audioRoom);
  const matchSound=useMatchAudio(longCourtBackground,active,muted,periodNumber,audioRoom);
  const matchSoundRef=useRef(matchSound);
  matchSoundRef.current=matchSound;
  const audienceRef=useRef(0);
  audienceRef.current=venue(longCourtBackground).fans;
  const opponentGoals = scoreboardOpponent?.goals;
  const previousGoals = useRef(opponentGoals);
  useEffect(() => {
    const before = previousGoals.current;
    previousGoals.current = opponentGoals;
    if (before !== undefined && opponentGoals === before + 1 && audienceRef.current > 0) {
      matchSoundRef.current('groan', 0, audienceRef.current * 0.55);
    }
  }, [opponentGoals]);
  const challengePan = (x: number) => {
    const scale = scaleRef.current;
    return ((x - scale.offsetX) / (RINK.width * scale.factor) - 0.5) * 1.2;
  };
  const beachGustRef = useRef(beachGust);
  beachGustRef.current = beachGust;
  const beachWindRef = useRef<BeachWind | null>(null);
  const [windTarget, setWindTarget] = useState<BeachWindTarget | null>(null);
  const windTargetRef = useRef<BeachWindTarget | null>(null);
  const beachWaterRef = useRef<BeachWater | null>(null);
  const beachReleaseTimeRef = useRef<number | null>(null);
  const puckRef = useRef<Puck | null>(null);
  const playerRef = useRef<Player | null>(null);
  const goalRef = useRef<Goal | null>(null);
  const goalieRef = useRef<Goalie | null>(null);
  const hitboxesRef = useRef<Hitboxes | null>(null);
  const refreshRef = useRef<((s: Scale) => void) | null>(null);
  const tickerRef = useRef<Ticker | null>(null);
  const entranceRafRef = useRef<number | null>(null);
  const routeCameraRafRef = useRef<number | null>(null);
  const routeBackTimeoutRef = useRef<number | null>(null);
  const clockRebaseRafRef = useRef<number | null>(null);
  const skipNextUnsuppressedEntranceRef = useRef(false);
  const iceCarRef = useRef<IceCar | null>(null);
  const caretakerTapRef=useRef(onCaretakerTap);caretakerTapRef.current=onCaretakerTap;
  useEffect(()=>{if(iceCarRef.current){iceCarRef.current.container.alpha=caretakerPlaying?0:1;iceCarRef.current.container.eventMode=onCaretakerTap?'static':'none';iceCarRef.current.container.cursor=onCaretakerTap?'pointer':'default';}},[onCaretakerTap,caretakerPlaying]);
  const iceCarRafRef = useRef<number | null>(null);
  const shotTimeoutsRef = useRef<number[]>([]);
  const mountedRef = useRef(true);
  const initializedRef = useRef(false);
  const [isShowingResult, setIsShowingResult] = useState(false);
  const [isShotInProgress, setIsShotInProgress] = useState(false);
  const [isInactiveActionPending, setIsInactiveActionPending] = useState(false);
  const [duelStumbleNoticeVisible, setDuelStumbleNoticeVisible] = useState(false);
  const duelStumbleNoticeTimerRef = useRef<number | null>(null);
  const wasDuelStumblingRef = useRef(false);
  const [resultSubText, setResultSubText] = useState<string | null>(null);
  const [resultDisplayKind, setResultDisplayKind] = useState<ResultModalKind | null>(null);
  const [resultPresentation, setResultPresentation] = useState<PlayResultPresentation | null>(null);
  const authoritativePresentationRef = useRef<PlayResultPresentation | null | undefined>(undefined);
  const authoritativeResultRef = useRef<ResultModalKind | null>(null);
  const [lastResult, setLastResult] = useState<ShotResult | null>(null);
  const inlineResultKind = resultDisplayKind ?? lastResult?.type ?? null;
  const inlineResultContent =
    inlineResultNotice && isShowingResult && inlineResultKind !== null
      ? (resultPresentation?.title ??
        resultCopy?.[inlineResultKind] ??
        (inlineResultKind === 'goal'
          ? 'ГОЛ'
          : inlineResultKind === 'save'
            ? 'СЭЙВ'
            : inlineResultKind === 'post'
              ? 'ШТАНГА'
              : 'МИМО'))
      : null;
  const effectiveStatusNotice = inlineResultContent ?? visibleStatusNotice;
  const effectiveStatusNoticeTone =
    inlineResultContent === null
      ? statusNoticeTone
      : inlineResultKind === 'goal'
        ? 'success'
        : inlineResultKind === 'save'
          ? 'warning'
          : 'error';
  const liveScoreboardRef = useRef({
    goals: scoreboardGoals ?? goals,
    shots: scoreboardShots ?? shots,
    notice: scoreboardNotice,
  });
  liveScoreboardRef.current = {
    goals: scoreboardGoals ?? goals,
    shots: scoreboardShots ?? shots,
    notice: scoreboardNotice,
  };
  const [scoreboardSnapshot, setScoreboardSnapshot] = useState<{
    goals: number;
    shots: number;
    notice: string | undefined;
  } | null>(null);
  // Server state is held until shot animation ends, so ScoreBoard counters
  // don't jump while the puck is still flying.
  const pendingMidShotApplyRef = useRef<(() => void) | null>(null);
  const pendingClockRebaseRef = useRef(false);
  const shotAnimationInProgressRef = useRef(false);
  const shotContactSceneTimeRef = useRef<number | null>(null);
  const shotSubmitPendingRef = useRef(false);
  const [pendingShotCount, setPendingShotCount] = useState(0);
  const submissionCountChangedRef = useRef(onShotSubmissionCountChange);
  submissionCountChangedRef.current = onShotSubmissionCountChange;
  const lastSubmittedIndexRef = useRef<number | null>(null);
  const visualShotOwnerRef = useRef(0);
  const submissionQueueRef = useRef<ShotSubmissionQueue | null>(null);
  if (!submissionQueueRef.current) submissionQueueRef.current = new ShotSubmissionQueue(count => {
    shotSubmitPendingRef.current = count > 0;
    if (count === 0) lastSubmittedIndexRef.current = null;
    if (mountedRef.current) {
      setPendingShotCount(count);
      submissionCountChangedRef.current?.(count);
    }
  });
  const submissionSessionKey = `${seed ?? ''}:${periodNumber}`;
  const submissionSessionRef = useRef(submissionSessionKey);
  useLayoutEffect(() => {
    submissionSessionRef.current = submissionSessionKey;
    visualShotOwnerRef.current++;
    submissionQueueRef.current!.cancel();
    return () => {
      visualShotOwnerRef.current++;
      if (submissionQueueRef.current!.pending) onShotSubmissionAbandoned?.(0);
      submissionQueueRef.current!.cancel();
    };
  }, [submissionSessionKey]);

  const resultVisualCompleteRef = useRef(false);
  const heldResultRef = useRef(false);
  const pendingResultCloseRef = useRef<(() => void) | null>(null);
  const resultVisibilityRef = useRef(false);
  const [pixiReady, setPixiReady] = useState(false);
  const [isEntrancePlaying, setIsEntrancePlaying] = useState(false);
  const routeCameraRequestedRef = useRef(playRouteTransitionOnMount && !shouldReduceMotion());
  const [routeCameraPhase, setRouteCameraPhase] = useState<RouteCameraPhase>(() =>
    routeCameraRequestedRef.current ? 'zoomed' : 'settled',
  );
  const reportResultVisibility = useCallback(
    (visible: boolean): void => {
      if (resultVisibilityRef.current === visible) return;
      resultVisibilityRef.current = visible;
      onResultVisibilityChange?.(visible);
    },
    [onResultVisibilityChange],
  );
  // Ref-mirror of suppressedByModal so handleReady (initialized once via
  // useCallback) can read the latest value when Pixi finishes loading.
  const suppressedRef = useRef(suppressedByModal);
  suppressedRef.current = suppressedByModal;
  const showIceCarRef = useRef(showIceCar);
  showIceCarRef.current = showIceCar;
  const maintenanceModeRef = useRef(maintenanceMode);
  maintenanceModeRef.current = maintenanceMode;
  const hideGoalieRef = useRef(hideGoalie);
  hideGoalieRef.current = hideGoalie;
  const playEntranceOnMountRef = useRef(playEntranceOnMount);
  playEntranceOnMountRef.current = playEntranceOnMount;
  const goalsOnlyWhileInactiveRef = useRef(goalsOnlyWhileInactive);
  goalsOnlyWhileInactiveRef.current = goalsOnlyWhileInactive;
  const onEntranceConsumedRef = useRef(onEntranceConsumed);
  onEntranceConsumedRef.current = onEntranceConsumed;
  const onRouteTransitionConsumedRef = useRef(onRouteTransitionConsumed);
  onRouteTransitionConsumedRef.current = onRouteTransitionConsumed;
  const playerGripRef = useRef(playerGrip);
  playerGripRef.current = playerGrip;
  const cosmeticOwner = useAuthStore(state=>state.user?.id);
  const cosmeticData = useCosmeticsStore(state=>state.ownerId===cosmeticOwner?state.data:null);
  useEffect(()=>{if(cosmeticOwner)void useCosmeticsStore.getState().load(cosmeticOwner);},[cosmeticOwner]);
  const cosmeticSprites = cosmeticData?.products.find(item=>item.id===cosmeticData.selectedUniformId)?.sprites??null;
  const appearanceMode = cosmeticAppearanceMode === 'training' && !cosmeticData?.amateur ? 'none' : cosmeticAppearanceMode;
  const appearance = useMemo(()=>resolveCosmeticAppearance(playerOptions,goalieOptions,longCourtBackground,cosmeticSprites,opponentUniformSprites,appearanceMode,opponentArenaBackground),[playerOptions,goalieOptions,longCourtBackground,cosmeticSprites,opponentUniformSprites,appearanceMode,opponentArenaBackground]);
  useEffect(()=>{playerRef.current?.setAppearance(appearance.player);goalieRef.current?.setAppearance(appearance.goalie);},[appearance,pixiReady]);
  const playerOptionsRef = useRef(appearance.player);
  playerOptionsRef.current = appearance.player;
  const goalOptionsRef = useRef(goalOptions);
  goalOptionsRef.current = goalOptions;
  const goalieOptionsRef = useRef(appearance.goalie);
  goalieOptionsRef.current = appearance.goalie;
  const goalieConfigRef = useRef<GoalieConfig | null>(goalieConfig ?? null);
  goalieConfigRef.current = goalieConfig ?? null;
  const puckOptionsRef = useRef(puckOptions);
  puckOptionsRef.current = puckOptions;
  const hitboxesVisibleRef = useRef(hitboxesVisible);
  hitboxesVisibleRef.current = hitboxesVisible;
  const hitboxesOptionsRef = useRef(hitboxesOptions);
  hitboxesOptionsRef.current = hitboxesOptions;
  const cyberpunkRef=useRef(cyberpunkEnvironment);cyberpunkRef.current=cyberpunkEnvironment;
  const shotResolverRef = useRef(shotResolver);
  shotResolverRef.current = shotResolver;
  const duelConditionRef = useRef(duelCondition);
  const shooterMotionTimeRef = useRef(shooterMotionTime);
  shooterMotionTimeRef.current = shooterMotionTime;
  duelConditionRef.current = duelCondition;
  const readyPresenceRef = useRef(readyPresence);
  readyPresenceRef.current = readyPresence;
  const wasReadyPresenceModeRef = useRef(false);
  const lastReadyPlayerEntranceKeyRef = useRef(readyPresence?.playerEntranceKey ?? null);
  const lastReadyGoalieEntranceKeyRef = useRef(readyPresence?.goalieEntranceKey ?? null);

  const speeds = useMemo(
    () => speedOverrides ?? speedOverridesForPeriod(periodNumber, periodSpeedPresets),
    [periodNumber, periodSpeedPresets, speedOverrides],
  );
  const rinkRatio = useMemo(() => parseAspectRatio(rinkAspectRatio), [rinkAspectRatio]);
  const { playRootRef, scoreboardShellRef, rinkAreaRef, controlsRef, playLayout } = usePlayLayout(rinkRatio);
  const speedsRef = useRef<SpeedOverrides>(speeds);
  speedsRef.current = speeds;
  const stickEffectsRef = useRef<StickEffects>(stickEffects);
  stickEffectsRef.current = stickEffects;

  const [, setNow] = useState(Date.now());
  const initialCondition = () => {
    if (!active || !duelCondition) return null;
    const { sceneElapsedMs, shooterElapsedMs } = computeInitialPlayClocks(sessionTimingRef.current);
    return duelCondition(sceneElapsedMs, speeds, undefined, shooterElapsedMs);
  };
  const [currentDuelCondition, setCurrentDuelCondition] = useState(initialCondition);
  const skaterRing = useRef<((ms: number) => void) | null>(null);
  const keeperRing = useRef<((ms: number) => void) | null>(null);
  const currentDuelConditionUiRef = useRef<DuelPlayerCondition | null>(currentDuelCondition);

  const syncCurrentDuelCondition = useCallback((condition: DuelPlayerCondition | null): void => {
    if (sameDuelConditionUiState(condition, currentDuelConditionUiRef.current)) return;
    const uiSnapshot = condition === null ? null : { ...condition };
    currentDuelConditionUiRef.current = uiSnapshot;
    setCurrentDuelCondition(uiSnapshot);
  }, []);

  useEffect(() => {
    if (pixiReady && active) return;
    syncCurrentDuelCondition(initialCondition());
  }, [
    active,
    duelCondition,
    receivedAtPerformanceMs,
    serverNow,
    sessionStartedAt,
    pixiReady,
    speeds,
    syncCurrentDuelCondition,
    initialSceneElapsedMs,
    initialShooterElapsedMs,
  ]);

  const isDuelStumbling = currentDuelCondition?.stumbleActive === true;

  useEffect(() => {
    if (!active) {
      wasDuelStumblingRef.current = false;
      setDuelStumbleNoticeVisible(false);
      if (duelStumbleNoticeTimerRef.current !== null) {
        window.clearTimeout(duelStumbleNoticeTimerRef.current);
        duelStumbleNoticeTimerRef.current = null;
      }
      return;
    }

    if (isDuelStumbling && !wasDuelStumblingRef.current) {
      setDuelStumbleNoticeVisible(true);
      if (duelStumbleNoticeTimerRef.current !== null) {
        window.clearTimeout(duelStumbleNoticeTimerRef.current);
      }
      duelStumbleNoticeTimerRef.current = window.setTimeout(() => {
        setDuelStumbleNoticeVisible(false);
        duelStumbleNoticeTimerRef.current = null;
      }, DUEL_STUMBLE_NOTICE_MS);
    }
    wasDuelStumblingRef.current = isDuelStumbling;
  }, [active, isDuelStumbling]);

  useEffect(
    () => () => {
      if (duelStumbleNoticeTimerRef.current !== null) {
        window.clearTimeout(duelStumbleNoticeTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!playRouteTransitionOnMount || routeCameraRequestedRef.current) return;
    onRouteTransitionConsumedRef.current?.();
  }, [playRouteTransitionOnMount]);

  useEffect(() => {
    if (routeCameraPhase !== 'zoomed') return undefined;
    onRouteTransitionConsumedRef.current?.();

    const settle = (): void => {
      setRouteCameraPhase('settled');
      routeCameraRafRef.current = null;
    };
    let fallbackId: number | null = window.setTimeout(settle, 160);
    if (playLayout) {
      routeCameraRafRef.current = window.requestAnimationFrame(() => {
        routeCameraRafRef.current = window.requestAnimationFrame(settle);
      });
    }

    return () => {
      if (fallbackId !== null) {
        window.clearTimeout(fallbackId);
        fallbackId = null;
      }
      if (routeCameraRafRef.current !== null) {
        window.cancelAnimationFrame(routeCameraRafRef.current);
        routeCameraRafRef.current = null;
      }
    };
  }, [playLayout, routeCameraPhase]);

  useEffect(() => {
    if (!periodEndsAt && !scoreboardEndsAt) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [periodEndsAt, scoreboardEndsAt]);
  const remaining = periodRemainingMs ?? (periodEndsAt ? Math.max(0, periodEndsAt - serverClockNow()) : 0);
  const lastClock=useRef(remaining);
  useEffect(()=>{
    if(active && periodEndsAt && lastClock.current>0 && remaining===0) matchSoundRef.current('horn',0,.42);
    else if(active && periodEndsAt && lastClock.current>3000 && remaining>0 && remaining<=3000) matchSoundRef.current('lastSeconds',0,.27);
    lastClock.current=remaining;
  },[active,remaining,periodEndsAt]);
  periodExpiredRef.current = stopAtPeriodEnd && periodEndsAt !== undefined && remaining <= 0;
  const scoreboardRemaining = scoreboardEndsAt ? Math.max(0, scoreboardEndsAt - serverClockNow()) : remaining;

  useEffect(() => {
    hitboxesRef.current?.setVisible(hitboxesVisible);
  }, [hitboxesVisible]);

  useEffect(() => {
    if (remaining === 0 && periodEndsAt) void onTimerExpired?.();
  }, [remaining, periodEndsAt, onTimerExpired]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loopRef.current?.detach();
      if (entranceRafRef.current !== null) {
        cancelAnimationFrame(entranceRafRef.current);
        entranceRafRef.current = null;
      }
      if (routeCameraRafRef.current !== null) {
        cancelAnimationFrame(routeCameraRafRef.current);
        routeCameraRafRef.current = null;
      }
      if (clockRebaseRafRef.current !== null) {
        cancelAnimationFrame(clockRebaseRafRef.current);
        clockRebaseRafRef.current = null;
      }
      if (routeBackTimeoutRef.current !== null) {
        window.clearTimeout(routeBackTimeoutRef.current);
        routeBackTimeoutRef.current = null;
      }
      if (iceCarRafRef.current !== null) {
        cancelAnimationFrame(iceCarRafRef.current);
        iceCarRafRef.current = null;
      }
      for (const id of shotTimeoutsRef.current) window.clearTimeout(id);
      shotTimeoutsRef.current = [];
      shotContactSceneTimeRef.current = null;
      goalRef.current?.destroy();
      goalieRef.current?.destroy();
      playerRef.current?.destroy();
      puckRef.current?.destroy();
      iceContactRef.current?.destroy();
      iceContactRef.current = null;
      snowBurstRef.current?.destroy();
      snowBurstRef.current = null;
      beachWindRef.current?.destroy();
      beachWindRef.current = null;
      beachWaterRef.current?.destroy();
      beachWaterRef.current = null;
      hitboxesRef.current?.destroy();
      iceCarRef.current?.destroy();
      loopRef.current = null;
      tickerRef.current = null;
      refreshRef.current = null;
      goalRef.current = null;
      goalieRef.current = null;
      playerRef.current = null;
      puckRef.current = null;
      hitboxesRef.current = null;
      iceCarRef.current = null;
    };
  }, []);

  const startEntranceAnimation = useCallback(
    (
      loop: GameLoop,
      ticker: Ticker,
      options: { attachOnComplete?: boolean; animateGoal?: boolean } = {},
    ): Promise<void> =>
      new Promise((resolve) => {
        if (entranceRafRef.current !== null) {
          cancelAnimationFrame(entranceRafRef.current);
          entranceRafRef.current = null;
        }
        const goal = goalRef.current;
        const player = playerRef.current;
        const goalie = goalieRef.current;
        const puck = puckRef.current;
        if (!goal || !player || !goalie || !puck) {
          resolve();
          return;
        }

        loop.detach();
        setIsEntrancePlaying(true);

        const attachOnComplete = options.attachOnComplete ?? true;
        const animateGoal = options.animateGoal ?? true;
        const ENTRY_DURATION_MS = 1400;
        const CENTER_RED_Y = 350;
        const ENTRY_X = RINK.width + 50;
        const goalieStartX = ENTRY_X;
        const goalieStartY = CENTER_RED_Y - 30;
        const playerStartX = ENTRY_X;
        const playerStartY = CENTER_RED_Y + 30;
        const goalStartOffsetY = animateGoal ? -140 : 0;
        const t0 = performance.now();

        const hasVisibleGoalie = !hideGoalieRef.current;
        goal.container.visible = true;
        player.container.visible = true;
        goalie.container.visible = hasVisibleGoalie;
        puck.container.visible = false;

        const drawAt = (
          gx: number,
          gy: number,
          px: number,
          py: number,
          goalOffsetY: number,
        ): void => {
          goal.update(scaleRef.current, 0, goalOffsetY);
          player.update(scaleRef.current, px, py);
          if (hasVisibleGoalie) {
            goalie.update(
              {
                position: { x: gx, y: gy },
                width: GOALIE_SIZE.width,
                height: GOALIE_SIZE.height,
              },
              scaleRef.current,
            );
          }
        };

        matchSoundRef.current('glide', 0.42, 0.34);
        drawAt(goalieStartX, goalieStartY, playerStartX, playerStartY, goalStartOffsetY);

        const step = (): void => {
          if (!mountedRef.current) {
            resolve();
            return;
          }
          const t = Math.min(1, (performance.now() - t0) / ENTRY_DURATION_MS);
          const eased = 1 - Math.pow(1 - t, 3);
          drawAt(
            goalieStartX + (SHOOTER_CENTER_X - goalieStartX) * eased,
            goalieStartY + (GOALIE_Y - goalieStartY) * eased,
            playerStartX + (SHOOTER_CENTER_X - playerStartX) * eased,
            playerStartY + (PUCK_START.y - playerStartY) * eased,
            animateGoal ? goalStartOffsetY * (1 - eased) : 0,
          );
          if (t < 1) {
            entranceRafRef.current = requestAnimationFrame(step);
            return;
          }
          entranceRafRef.current = null;
          matchSoundRef.current('stop', 0, 0.27);
          goal.update(scaleRef.current, 0, 0);
          puck.container.visible = true;
          loop.resetTime();
          if (attachOnComplete) loop.attach(ticker);
          setIsEntrancePlaying(false);
          resolve();
        };

        entranceRafRef.current = requestAnimationFrame(step);
      }),
    [],
  );

  const drawReadyPresence = useCallback((presence: ReadyPresence): void => {
    const goal = goalRef.current;
    const player = playerRef.current;
    const goalie = goalieRef.current;
    const puck = puckRef.current;
    if (!goal || !player || !goalie || !puck) return;

    goal.container.visible = presence.goalieReady;
    goalie.container.visible = presence.goalieReady;
    player.container.visible = presence.playerReady;
    puck.container.visible = presence.playerReady;
    goal.update(scaleRef.current, 0, 0);
    if (presence.goalieReady) {
      goalie.update(
        {
          position: { x: SHOOTER_CENTER_X, y: GOALIE_Y },
          width: GOALIE_SIZE.width,
          height: GOALIE_SIZE.height,
        },
        scaleRef.current,
      );
    }
    if (presence.playerReady) {
      player.update(scaleRef.current, SHOOTER_CENTER_X, PUCK_START.y);
      puck.resetAtStart(scaleRef.current);
    }
  }, []);

  const startReadyPresenceEntrance = useCallback(
    (part: 'player' | 'goalie'): void => {
      if (entranceRafRef.current !== null) {
        cancelAnimationFrame(entranceRafRef.current);
        entranceRafRef.current = null;
      }
      const goal = goalRef.current;
      const player = playerRef.current;
      const goalie = goalieRef.current;
      const puck = puckRef.current;
      const loop = loopRef.current;
      if (!goal || !player || !goalie || !puck) return;

      loop?.detach();
      wasReadyPresenceModeRef.current = true;
      setIsEntrancePlaying(true);

      const ENTRY_DURATION_MS = 900;
      const CENTER_RED_Y = 350;
      const ENTRY_X = RINK.width + 50;
      const t0 = performance.now();
      matchSoundRef.current('glide', 0.42, 0.29);
      const existingPresence = readyPresenceRef.current ?? {
        playerReady: false,
        goalieReady: false,
      };

      if (part === 'player') {
        player.container.visible = true;
        puck.container.visible = false;
      } else {
        goal.container.visible = true;
        goalie.container.visible = true;
      }

      const step = (): void => {
        if (!mountedRef.current) return;
        const t = Math.min(1, (performance.now() - t0) / ENTRY_DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 3);

        if (part === 'player') {
          const x = ENTRY_X + (SHOOTER_CENTER_X - ENTRY_X) * eased;
          const y = CENTER_RED_Y + 30 + (PUCK_START.y - (CENTER_RED_Y + 30)) * eased;
          player.update(scaleRef.current, x, y);
          if (existingPresence.goalieReady) {
            goal.update(scaleRef.current, 0, 0);
            goalie.update(
              {
                position: { x: SHOOTER_CENTER_X, y: GOALIE_Y },
                width: GOALIE_SIZE.width,
                height: GOALIE_SIZE.height,
              },
              scaleRef.current,
            );
          }
        } else {
          const x = ENTRY_X + (SHOOTER_CENTER_X - ENTRY_X) * eased;
          const y = CENTER_RED_Y - 30 + (GOALIE_Y - (CENTER_RED_Y - 30)) * eased;
          const goalOffsetY = -140 * (1 - eased);
          goal.update(scaleRef.current, 0, goalOffsetY);
          goalie.update(
            {
              position: { x, y },
              width: GOALIE_SIZE.width,
              height: GOALIE_SIZE.height,
            },
            scaleRef.current,
          );
          if (existingPresence.playerReady) {
            player.update(scaleRef.current, SHOOTER_CENTER_X, PUCK_START.y);
          }
        }

        if (t < 1) {
          entranceRafRef.current = requestAnimationFrame(step);
          return;
        }
        entranceRafRef.current = null;
        drawReadyPresence(readyPresenceRef.current ?? existingPresence);
        setIsEntrancePlaying(false);
      };

      entranceRafRef.current = requestAnimationFrame(step);
    },
    [drawReadyPresence],
  );

  const handleReady = useCallback(
    (app: Application, initialScale: Scale): void => {
      scaleRef.current = initialScale;

      const goal = new Goal(goalOptionsRef.current);
      const goalie = new Goalie(goalieOptionsRef.current);
      const goalOptions = goalOptionsRef.current;
      const goalieOptions = goalieOptionsRef.current;
      const hitboxes = new Hitboxes({
        goalVisualYScale: goalOptions?.visualYScale,
        goalVisualYOffset: goalOptions?.visualYOffset,
        goalVisualOffsetXScale: goalOptions?.visualOffsetXScale,
        goalWidthScale: hitboxesOptionsRef.current?.goalWidthScale,
        goalHeightScale: hitboxesOptionsRef.current?.goalHeightScale,
        goalInset: hitboxesOptionsRef.current?.goalInset,
        goalieVisualYScale: goalieOptions?.visualYScale,
        goalieVisualYOffset: goalieOptions?.visualYOffset,
        goalieVisualXScale: goalieOptions?.visualXScale,
        goalieVisualXCenter: goalieOptions?.visualXCenter,
        goalieVisualMinX: goalieOptions?.visualMinX,
        goalieVisualMaxX: goalieOptions?.visualMaxX,
        goalieWidthScale: hitboxesOptionsRef.current?.goalieWidthScale,
        goalieHeightScale: hitboxesOptionsRef.current?.goalieHeightScale,
        goalieInset: hitboxesOptionsRef.current?.goalieInset,
      });
      hitboxes.setVisible(hitboxesVisibleRef.current);
      const grip = playerGripRef.current ?? useAuthStore.getState().user?.grip ?? 'right';
      const puck = new Puck(grip, puckOptionsRef.current);
      const player = new Player(grip, playerOptionsRef.current);
      puckRef.current = puck;
      playerRef.current = player;
      goalRef.current = goal;
      goalieRef.current = goalie;
      hitboxesRef.current = hitboxes;

      const iceCar = new IceCar();
      iceCarRef.current = iceCar;
      iceCar.container.eventMode=caretakerTapRef.current?'static':'none';
      iceCar.container.on('pointertap',()=>caretakerTapRef.current?.());

      const layer = new Container();
      if (beachEnvironmentRef.current) {
        const water = new BeachWater(beachEnvironmentRef.current.puddles);
        beachWaterRef.current = water;
        layer.addChild(water.container);
      }
      layer.addChild(iceCar.container);
      if (skidVisualRef.current) {
        const spray = new SnowBurst(); snowBurstRef.current = spray;
      }
      layer.addChild(goal.container);
      layer.addChild(goalie.container);
      goalie.container.visible = !hideGoalieRef.current;
      layer.addChild(player.container);
      if (snowBurstRef.current) layer.addChild(snowBurstRef.current.container);
      layer.addChild(puck.container);
      layer.addChild(hitboxes.container);

      if (beachGustRef.current) {
        const wind = new BeachWind();
        beachWindRef.current = wind;
        layer.addChild(wind.container);
      }
      app.stage.addChild(layer);
      iceContactRef.current?.destroy();
      iceContactRef.current = new IceContact(app.ticker, layer, goalie.container);

      const refreshScale = (s: Scale): void => {
        scaleRef.current = s;
        if (loopRef.current && sessionRef.current.active && !suppressedRef.current) {
          loopRef.current.refresh();
          return;
        }
        goal.update(s);
        player.update(s);
        puck.resetAtStart(s);
      };
      refreshRef.current = refreshScale;
      refreshScale(initialScale);

      const loop = createGameLoop({
        goalRenderer: goal,
        goalieRenderer: goalie,
        playerRenderer: player,
        puckRenderer: puck,
        hitboxRenderer: hitboxes,
        getScale: () => scaleRef.current,
        getSeed: () => sessionRef.current.seed ?? 'fallback',
        getShotIndex: () => sceneShotIndexRef.current ?? sessionRef.current.shots + 1,
        getGoalieId: () => sessionRef.current.goalieId,
        getGoalieConfig: () => goalieConfigRef.current,
        getSpeedOverrides: () => speedsRef.current,
        getInitialClocks: () => computeInitialPlayClocks(sessionTimingRef.current),
        getMaxSceneTimeMs: () => {
          if (expiryCheckRef.current() && !shotAnimationInProgressRef.current)
            return loopRef.current?.getSceneT() ?? 0;
          const limit = queuedPracticeShotRef.current ?? maxSceneTimeRef.current;
          const contact = shotContactSceneTimeRef.current;
          return contact === null ? limit : Math.min(limit ?? Infinity, contact);
        },
        getTimeScale: (sceneMs) => shotAnimationInProgressRef.current
          ? 1 : sceneTimeScaleRef.current?.(sceneMs) ?? 1,
        getCourtMotionTime: (target, ms) => courtMotionTimeRef.current?.(target, ms) ?? ms,
        getEpisodeSample: (sceneMs) => episodeSamplerRef.current?.(sceneMs) ?? null,
        getDuelCondition: (elapsedMs, activeSpeeds, reusable, shooterMs) =>
          duelConditionRef.current?.(elapsedMs, activeSpeeds, reusable, shooterMs) ?? null,
        // Ready lobbies create this loop before a format's motion hook is present.
        // Read availability dynamically, just like the callback's current implementation.
        get getShooterMotionTime() {
          return shooterMotionTimeRef.current
            ? (ms: number, pauses: readonly BonusChallengeShotPause[], shooterMs: number) =>
                shooterMotionTimeRef.current!(ms, pauses, shooterMs)
            : undefined;
        },
        ...(skidVisualRef.current ? {
          getSkidVisual: (ms: number) => skidVisualRef.current?.(ms) ?? null,
          onEntitiesRendered: (ms: number) => {
            const effect = skidVisualRef.current?.(ms) ?? null;
            const entity = effect?.target === 'goal' ? goal.container : effect?.target === 'goalie' ? goalie.container : player.container;
            const sprite = entity.children[0];
            if (effect) challengeEventsRef.current?.('slope', effect.target, ms, effect.ageMs,
              challengePan(entity.x + (sprite?.x ?? 0)));
            snowBurstRef.current?.update(effect?.ageMs ?? null, entity.x + (sprite?.x ?? 0),
              entity.y + (sprite?.y ?? 0) + (sprite?.height ?? 0) * .4, scaleRef.current, reduceMotion, ms);
          },
        } : {}),
        onDuelConditionChange: syncCurrentDuelCondition,
        onClockTick: (sceneElapsedMs, shooterElapsedMs) => {
          skaterRing.current?.(shooterElapsedMs);
          keeperRing.current?.(sceneElapsedMs);
          if (waterRulesRef.current !== beachEnvironmentRef.current?.puddles && beachEnvironmentRef.current && beachWaterRef.current) {
            beachWaterRef.current.setRules(beachEnvironmentRef.current.puddles);
            waterRulesRef.current = beachEnvironmentRef.current.puddles;
          }
          beachWaterRef.current?.update(sceneElapsedMs, scaleRef.current, beachReleaseTimeRef.current,
            beachCleanupHintRef.current);
          const gust = beachGustRef.current?.(sceneElapsedMs);
          let wind = gust?.target ?? null;
          const condition = duelConditionRef.current?.(sceneElapsedMs, speedsRef.current);
          if (wind === 'player' && (condition?.canShoot === false || puck.isFlying() || puck.isHeld())) wind = null;
          if (wind !== windTargetRef.current) {
            windTargetRef.current = wind;
            setWindTarget(wind);
          }
          if (beachWindRef.current) {
            const entity = wind === 'goal' ? goal.container : wind === 'goalie' ? goalie.container : player.container;
            const sprite = entity.children[0];
            if (wind && gust) challengeEventsRef.current?.('gust', wind, sceneElapsedMs,
              sceneElapsedMs - gust.startMs, challengePan(entity.x + (sprite?.x ?? 0)));
            beachWindRef.current.update(sceneElapsedMs, wind, entity.x + (sprite?.x ?? 0),
              entity.y + (sprite?.y ?? 0), scaleRef.current, reduceMotion);
          }
          onSceneClockRef.current?.(sceneElapsedMs, shooterElapsedMs);
          const target = queuedPracticeShotRef.current;
          if (target !== null && sceneElapsedMs >= target) {
            queuedPracticeShotRef.current = null;
            queuedShotHandlerRef.current();
          }
        },
      });
      tickerRef.current = app.ticker;
      loopRef.current = loop;

      // Decide initial visibility/loop state synchronously, BEFORE the first
      // ticker frame, so a modal-on-top mount never flashes moving sprites.
      if (suppressedRef.current) {
        goal.container.visible = !showIceCarRef.current;
        player.container.visible = false;
        goalie.container.visible = false;
        puck.container.visible = false;
        goal.update(initialScale, 0);
        if (showIceCarRef.current) {
          startIceCarLoop(iceCarRef, iceCarRafRef, mountedRef, scaleRef, maintenanceModeRef);
        } else {
          iceCar.container.visible = false;
        }
      } else {
        iceCar.container.visible = false;
        if (readyPresenceRef.current && !sessionRef.current.active) {
          loop.detach();
          wasReadyPresenceModeRef.current = true;
          drawReadyPresence(readyPresenceRef.current);
          setPixiReady(true);
          return;
        }
        if (!sessionRef.current.active && goalsOnlyWhileInactiveRef.current) {
          loop.detach();
          goal.container.visible = true;
          player.container.visible = false;
          goalie.container.visible = false;
          puck.container.visible = false;
          goal.update(initialScale, 0);
          setPixiReady(true);
          return;
        }
        if (playEntranceOnMountRef.current && sessionRef.current.active) {
          onEntranceConsumedRef.current?.();
          void startEntranceAnimation(loop, app.ticker);
        } else {
          loop.attach(app.ticker);
        }
      }
      setPixiReady(true);
    },
    [drawReadyPresence, startEntranceAnimation, syncCurrentDuelCondition],
  );

  useLayoutEffect(() => {
    if (!pixiReady || clockRebaseKey === undefined) return;
    const loop = loopRef.current;
    if (!loop) return;
    if (shotAnimationInProgressRef.current) {
      pendingClockRebaseRef.current = true;
      return;
    }
    if (heldResultRef.current) {
      puckRef.current?.release();
      goalieRef.current?.setSavePose(false);
      heldResultRef.current = false;
    }
    loop.rebaseTime(computeInitialPlayClocks(sessionTimingRef.current));
  }, [clockRebaseKey, pixiReady]);

  const lastResumeHeldResultKeyRef = useRef(resumeHeldResultKey);
  useLayoutEffect(() => {
    if (resumeHeldResultKey === undefined ||
      resumeHeldResultKey === lastResumeHeldResultKeyRef.current) return;
    lastResumeHeldResultKeyRef.current = resumeHeldResultKey;
    if (!heldResultRef.current) return;
    heldResultRef.current = false;
    puckRef.current?.release();
    goalieRef.current?.setSavePose(false);
    loopRef.current?.endScenePause();
    loopRef.current?.endShooterPause();
    if (freezeRenderingDuringResult && tickerRef.current) loopRef.current?.attach(tickerRef.current);
  }, [resumeHeldResultKey, freezeRenderingDuringResult]);

  // React to suppressedByModal flips after Pixi is up. handleReady applies
  // the initial state inline; this hook handles transitions only.
  useLayoutEffect(() => {
    if (!pixiReady) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }
    const loop = loopRef.current;
    const goal = goalRef.current;
    const player = playerRef.current;
    const goalie = goalieRef.current;
    const puck = puckRef.current;
    const ticker = tickerRef.current;
    if (!loop || !goal || !player || !goalie || !puck || !ticker) return;
    if (suppressedByModal) {
      if (entranceRafRef.current !== null) {
        cancelAnimationFrame(entranceRafRef.current);
        entranceRafRef.current = null;
      }
      loop.detach(preserveSceneOnModalReturn);
      setIsEntrancePlaying(false);
      goal.container.visible = !showIceCar;
      goal.update(scaleRef.current, 0);
      player.container.visible = false;
      goalie.container.visible = false;
      puck.container.visible = false;
      if (showIceCar) {
        startIceCarLoop(iceCarRef, iceCarRafRef, mountedRef, scaleRef, maintenanceModeRef);
      } else {
        stopIceCarLoop(iceCarRef, iceCarRafRef);
      }
      return;
    }

    stopIceCarLoop(iceCarRef, iceCarRafRef);
    if (readyPresence && !active) {
      loop.detach();
      wasReadyPresenceModeRef.current = true;
      drawReadyPresence(readyPresence);
      return;
    }
    if (!active && goalsOnlyWhileInactive) {
      loop.detach();
      goal.container.visible = true;
      player.container.visible = false;
      goalie.container.visible = false;
      puck.container.visible = false;
      goal.update(scaleRef.current, 0);
      return;
    }
    if (active && wasReadyPresenceModeRef.current) {
      wasReadyPresenceModeRef.current = false;
      goal.container.visible = true;
      player.container.visible = true;
      goalie.container.visible = !hideGoalieRef.current;
      puck.container.visible = true;
      loop.resetTime();
      loop.attach(ticker);
      return;
    }
    if (active && preserveSceneOnModalReturn) {
      goal.container.visible = true;
      player.container.visible = true;
      goalie.container.visible = !hideGoalieRef.current;
      puck.container.visible = true;
      loop.attach(ticker);
      return;
    }
    if (skipNextUnsuppressedEntranceRef.current) {
      skipNextUnsuppressedEntranceRef.current = false;
      goal.container.visible = true;
      player.container.visible = true;
      goalie.container.visible = !hideGoalieRef.current;
      puck.container.visible = true;
      loop.resetTime();
      loop.attach(ticker);
      return;
    }
    void startEntranceAnimation(loop, ticker);
    return () => {
      if (entranceRafRef.current !== null) {
        cancelAnimationFrame(entranceRafRef.current);
        entranceRafRef.current = null;
        setIsEntrancePlaying(false);
      }
      if (iceCarRafRef.current !== null) {
        cancelAnimationFrame(iceCarRafRef.current);
        iceCarRafRef.current = null;
      }
    };
  }, [
    active,
    drawReadyPresence,
    goalsOnlyWhileInactive,
    pixiReady,
    preserveSceneOnModalReturn,
    readyPresence,
    showIceCar,
    startEntranceAnimation,
    suppressedByModal,
  ]);

  useEffect(() => {
    if (!pixiReady || !readyPresence || active || suppressedByModal) return;

    const playerKey = readyPresence.playerEntranceKey ?? null;
    const goalieKey = readyPresence.goalieEntranceKey ?? null;
    const shouldAnimatePlayer =
      readyPresence.playerReady &&
      playerKey !== null &&
      playerKey !== lastReadyPlayerEntranceKeyRef.current;
    const shouldAnimateGoalie =
      readyPresence.goalieReady &&
      goalieKey !== null &&
      goalieKey !== lastReadyGoalieEntranceKeyRef.current;

    lastReadyPlayerEntranceKeyRef.current = playerKey;
    lastReadyGoalieEntranceKeyRef.current = goalieKey;

    if (shouldAnimatePlayer) {
      startReadyPresenceEntrance('player');
      return;
    }
    if (shouldAnimateGoalie) {
      startReadyPresenceEntrance('goalie');
      return;
    }
    drawReadyPresence(readyPresence);
  }, [
    active,
    drawReadyPresence,
    pixiReady,
    readyPresence,
    startReadyPresenceEntrance,
    suppressedByModal,
  ]);

  const handleResize = useCallback((s: Scale): void => {
    refreshRef.current?.(s);
  }, []);

  const scheduleClockRebaseFromLatestTiming = useCallback((): void => {
    loopRef.current?.rebaseTime(computeInitialPlayClocks(sessionTimingRef.current));
    if (clockRebaseRafRef.current !== null) {
      window.cancelAnimationFrame(clockRebaseRafRef.current);
    }
    clockRebaseRafRef.current = window.requestAnimationFrame(() => {
      clockRebaseRafRef.current = null;
      if (!mountedRef.current) return;
      loopRef.current?.rebaseTime(computeInitialPlayClocks(sessionTimingRef.current));
    });
  }, []);

  const handleBackTap = useCallback((): void => {
    if (routeBackTimeoutRef.current !== null) return;
    onBack();
  }, [onBack]);

  const handleShotTap = useCallback((): void => {
    if (canStartActionRef.current?.() === false) return;
    const loop = loopRef.current;
    const puck = puckRef.current;
    const goalie = goalieRef.current;
    const cur = sessionRef.current;
    if (!loop || !puck || !goalie) return;
    if (puck.isFlying() || puck.isHeld()) return;
    if (submissionQueueRef.current!.pending >= maxPendingShots) return;
    if (!cur.active || expiryCheckRef.current()) return;
    if (!cur.seed) return;
    if (typeof cur.shotsTotal === 'number' && cur.shots >= cur.shotsTotal) return;

    const shotIndex = Math.max(cur.shotIndexBase, lastSubmittedIndexRef.current ?? 0) + 1;
    const owner = ++visualShotOwnerRef.current;
    const submissionSession = submissionSessionRef.current;
    const ownsSession = () => mountedRef.current && submissionSessionRef.current === submissionSession;
    const ownsVisual = () => ownsSession() && visualShotOwnerRef.current === owner;
    const goalieCfg = cur.goalieConfig ?? (cur.goalieId ? getGoalie(cur.goalieId) : null);
    if (!goalieCfg) return;
    const overrides = speedsRef.current;
    // Apply the same frequency overrides that resolveShot uses internally, so
    // subText simulateGoal/simulateGoalie calls see the same goal/goalie
    // positions as the resolver did.
    const activeCfg = {
      ...goalieCfg,
      frequency: overrides.goalieFreq,
      goalFrequency: overrides.goalFreq,
    };
    const seed = deriveShotSeed(cur.seed, cur.periodNumber, shotIndex);
    const offsets = getSessionPhaseOffsets(cur.seed);

    const tapTime = loop.getSceneT();
    const shooterTapTime = loop.getShooterT();
    const duelShotCondition = duelConditionRef.current?.(tapTime, overrides, undefined, shooterTapTime) ?? null;
    if (duelShotCondition && !duelShotCondition.canShoot) return;
    const shooterMotionT = loop.getShooterMotionT();
    const effectiveShooterFreq = shooterMotionT !== undefined ? overrides.shooterFreq : Math.max(
      0.1,
      overrides.shooterFreq * (duelShotCondition?.shooterSpeedMultiplier ?? 1),
    );
    const effectiveGoalFreq = overrides.goalFreq === 0 ? 0 : Math.max(
      0.1,
      overrides.goalFreq * (('goalSpeedMultiplier' in (duelShotCondition ?? {}))
        ? Number((duelShotCondition as { goalSpeedMultiplier?: number }).goalSpeedMultiplier ?? 1)
        : 1),
    );
    const effectiveGoalieFreq = Math.max(
      0.1,
      overrides.goalieFreq * (('goalieSpeedMultiplier' in (duelShotCondition ?? {}))
        ? Number((duelShotCondition as { goalieSpeedMultiplier?: number }).goalieSpeedMultiplier ?? 1)
        : 1),
    );
    activeCfg.frequency = effectiveGoalieFreq;
    activeCfg.goalFrequency = effectiveGoalFreq;
    const ordinaryShooterX =
      computeShooterX((shooterMotionT ?? shooterTapTime) + offsets.shooter, effectiveShooterFreq) +
      (duelShotCondition?.shooterXOffsetPx ?? 0);
    const sx = episodeSamplerRef.current?.(tapTime).playerX ?? ordinaryShooterX;
    const puckSpeed = beachEnvironmentRef.current
      ? getBeachPuckSpeed(overrides.puckSpeed, (duelShotCondition as BonusChallengeCondition | null)?.puckSpeedMultiplier ?? 1)
      : clampPuckSpeed(
      overrides.puckSpeed + (duelShotCondition?.puckSpeedDelta ?? 0),
    );

    const input = {
      tapTime,
      shooterTapTime,
      ...(separatePeriodClock ? {
        periodTapTime: getPeriodElapsedMs?.() ?? computeInitialElapsedMs({ ...sessionTimingRef.current, initialSceneElapsedMs: null, initialShooterElapsedMs: null }),
        resultPauseMs: shotResultPauseMs ?? (reduceMotion ? 1 : SHOT_RESULT_PAUSE_MS),
      } : {}),
      ...(shooterMotionT !== undefined ? { shooterMotionTime: shooterMotionT } : {}),
      puckSpeedPerMs: puckSpeed,
      shooterFrequency: effectiveShooterFreq,
      goalieFrequency: effectiveGoalieFreq,
      goalFrequency: effectiveGoalFreq,
    };
    const beachRules = beachEnvironmentRef.current;
    const cyberpunk=cyberpunkRef.current;
    const beachShot = cyberpunk?resolveCyberpunkCourtShot(input,activeCfg,seed,shotIndex,cyberpunk.rules,cyberpunk.taps,offsets): beachRules ? resolveBeachCourtShot(input, activeCfg, seed, shotIndex,
      sampleBeachPuddles(beachRules.puddles, tapTime), offsets, courtMotionTimeRef.current) : null;
    const result: ReturnType<PlayShotResolver> = beachShot?.result ??
      shotResolverRef.current?.({
        input,
        goalieConfig: activeCfg,
        seed,
        shotIndex,
        stickEffects: stickEffectsRef.current,
        phaseOffsets: offsets,
        shooterX: sx,
      }) ?? resolveShot(input, activeCfg, seed, shotIndex, stickEffectsRef.current, offsets);
    const localResultPresentation = beachShot?.blockedByWater ? { title: 'Шайба застряла в луже' } :
      onShotResolved?.({
        input,
        goalieConfig: activeCfg,
        seed,
        shotIndex,
        stickEffects: stickEffectsRef.current,
        phaseOffsets: offsets,
        shooterX: sx,
        result,
        flightMs:result.contactMs ?? beachShot?.flight.durationMs ?? (PUCK_START.y-GOAL_OPENING.y)/puckSpeed,
      }) ?? null;

    let subText: string | null = null;
    let goalCenterX: number | undefined;
    let displayKind: ResultModalKind = result.type;
    const flightMs = result.contactMs ?? beachShot?.flight.durationMs ?? (PUCK_START.y - GOAL_OPENING.y) / puckSpeed;
    const visualFlightMs = reduceMotion && !shotResultPauseMs ? 0 : flightMs;
    const visualPauseMs = shotResultPauseMs ?? (reduceMotion ? 1 : SHOT_RESULT_PAUSE_MS);
    const rawGoalCross = tapTime + (beachShot?.flight.arrivalMsAtY(GOAL_OPENING.y) ?? flightMs);
    const tGoalCross = courtMotionTimeRef.current?.('goal', rawGoalCross) ?? rawGoalCross;
    const rawGoalieCross = tapTime + (beachShot?.flight.arrivalMsAtY(GOALIE_Y) ?? (PUCK_START.y - GOALIE_Y) / puckSpeed);
    const tGoalieCross = courtMotionTimeRef.current?.('goalie', rawGoalieCross) ?? rawGoalieCross;
    const authoredEpisode = episodeSamplerRef.current !== undefined;
    const episode = episodeSamplerRef.current?.(rawGoalieCross);
    const box = result.saveBox ?? (episode
      ? { centerX: episode.goalieX, xMin: episode.goalieX - EPISODE_GOALIE_WIDTH / 2, xMax: episode.goalieX + EPISODE_GOALIE_WIDTH / 2 }
      : getPerspectiveCourtGoalieHitbox(input, activeCfg, seed, shotIndex, beachShot ? STICK_NEUTRAL : stickEffectsRef.current, offsets, tGoalieCross));
    const pose = contactPose(result.type === 'save' ? result.goalieContact.x : sx, box);
    if (beachShot?.blockedByWater) {
      subText = 'Шайба застряла в луже';
    } else if (authoredEpisode) {
      subText = result.type === 'goal' ? 'Отличный бросок!'
        : result.type === 'save' ? 'Вратарь на месте!' : 'Мимо ворот';
    } else if (result.type === 'save') {
      subText = saveText(pose);
    } else if (result.type === 'goal') {
      const goalOffsetAtCross = simulateGoal(activeCfg, tGoalCross, offsets.goal).offsetX;
      const options = goalOptionsRef.current;
      if (!beachShot && options.gateWidth === PERSPECTIVE_GOAL_OPTIONS.gateWidth) {
        const limit = options.visualMaxOffsetX ?? Infinity;
        const offset = goalOffsetAtCross * (options.visualOffsetXScale ?? 1);
        goalCenterX = (GOAL_OPENING.xMin + GOAL_OPENING.xMax) / 2 + Math.max(-limit, Math.min(limit, offset));
      }
      const oMin = GOAL_OPENING.xMin + goalOffsetAtCross;
      const oMax = GOAL_OPENING.xMax + goalOffsetAtCross;
      const rel = (sx - oMin) / (oMax - oMin);
      if (rel < 1 / 6 || rel > 5 / 6) subText = 'Точно в девятку!';
      else if (rel < 2 / 6 || rel > 4 / 6)
        subText = Math.random() < 0.5 ? 'Мощный щелчок!' : 'Отличный кистевой!';
      else subText = 'Отличный бросок!';
    } else if (result.type === 'miss') {
      const goalOffsetAtCross = simulateGoal(activeCfg, tGoalCross, offsets.goal).offsetX;
      const dist = distanceToNewTrainingCourtGoalEdge(sx, goalOffsetAtCross);
      if (result.post ?? (dist <= TRAINING_NEW_COURT_POST_EDGE_DISTANCE)) displayKind = 'post';
      subText =
        displayKind === 'post'
          ? 'Штанга спасает!'
          : dist < 18
            ? 'Рядом со штангой!'
            : dist < 48
              ? 'Но было опасно!'
              : 'Очень далеко...';
    }

    setScoreboardSnapshot(liveScoreboardRef.current);
    optimisticAddShot(result.type);
    authoritativeResultRef.current = null;
    authoritativePresentationRef.current = undefined;
    lastSubmittedIndexRef.current = shotIndex;
    shotAnimationInProgressRef.current = true;
    resultVisualCompleteRef.current = false;
    pendingResultCloseRef.current = null;
    setIsShotInProgress(true);
    pendingMidShotApplyRef.current = null;

    // The scene reaches contact even if the outcome timer is delayed by a slow frame.
    // Keep the puck renderer alive; only the simulation clock is bounded here.
    shotContactSceneTimeRef.current = continuousClockDuringResult ? null : tapTime + flightMs;
    loop.beginShooterPause(flightMs);
    playerRef.current?.playShot();
    const beachRenderPoint = (elapsed: number) => {
      const point = sampleBeachPuckPosition(beachShot!.flight, elapsed);
      const options = puckOptionsRef.current;
      return { x: point.x, y: (projectBeachWaterY(point.y) - (options?.visualYOffset ?? 0))
        / (options?.visualYScale ?? 1) };
    };
    const targetPoint = beachShot ? beachRenderPoint(flightMs) : puckResultContact(result, sx);
    const puckShotPath = {
      start: beachShot ? beachRenderPoint(0) : puck.bladePoint(sx),
      end: targetPoint,
    };
    const reboundObstacles =
      displayKind === 'miss' && !authoredEpisode
        ? puckReboundObstacles(
            simulateGoal(activeCfg, tGoalCross, offsets.goal).offsetX,
            simulateGoalie(activeCfg, seed, shotIndex, courtMotionTimeRef.current?.('goalie', rawGoalCross) ?? rawGoalCross, offsets.goalie),
          )
        : [];
    // Sampled Beach points already include the flight offset. Outcome rendering
    // adds that offset, so convert the contact without moving the visible puck.
    const outcomeContact = beachShot ? {
      x: puckShotPath.end.x,
      y: puckShotPath.end.y - (puckOptionsRef.current?.flightVisualYOffset ?? 0)
        / (puckOptionsRef.current?.visualYScale ?? 1),
    } : puckShotPath.end;
    const catches = (kind: ResultModalKind) => kind === 'save' && pose === 'glove';
    const outcomeMotion = catches(displayKind) || beachShot?.blockedByWater ? null : puckOutcomeMotion(
      displayKind,
      outcomeContact,
      reduceMotion,
      puckSpeed,
      reboundObstacles,
      goalCenterX,
    );
    const showContact = (kind: ResultModalKind) => {
      if (reduceMotion || beachShot) return;
      const fx = iceContactRef.current;
      if (kind === 'save') fx?.play('save');
      else if (kind === 'post' || (kind === 'goal' && outcomeMotion?.start)) fx?.play('post');
      else fx?.stop();
    };
    const visualOutcomeDurationMs = outcomeMotion?.durationMs ?? 0;
    beachReleaseTimeRef.current = beachShot ? tapTime : null;
    const shotPan=(sx/RINK.width-.5)*1.5;
    matchSoundRef.current('shot',shotPan,Math.max(.5,Math.min(.94,puckSpeed)));
    if (visualFlightMs > 120) matchSoundRef.current('slide',shotPan,.14);
    puck.playShot(puckShotPath.start, outcomeMotion?.start ?? puckShotPath.end, loop.getRenderNow(), visualFlightMs,
      beachShot ? (elapsed) => beachRenderPoint(reduceMotion ? flightMs : elapsed) : undefined);

    const scheduleShotTimeout = (fn: () => void, delay: number): void => {
      const id = window.setTimeout(() => {
        shotTimeoutsRef.current = shotTimeoutsRef.current.filter((timeoutId) => timeoutId !== id);
        if (!mountedRef.current) return;
        fn();
      }, delay);
      shotTimeoutsRef.current.push(id);
    };

    scheduleShotTimeout(() => {
      beachReleaseTimeRef.current = null;
      if (continuousClockDuringResult) loop.endShooterPause(flightMs);
      else loop.beginScenePause();
      shotContactSceneTimeRef.current = null;
      const visibleKind = authoritativeResultRef.current ?? displayKind;
      goalie.setSavePose(visibleKind === 'save', pose);
      showContact(visibleKind);
      if (catches(visibleKind)) {
        puck.holdInGlove(goalie);
      } else if (visibleKind === displayKind && outcomeMotion && visualOutcomeDurationMs > 0) {
        puck.playOutcomeMotion(
          outcomeMotion.start ?? outcomeContact,
          outcomeMotion.end,
          loop.getRenderNow(),
          visualOutcomeDurationMs,
          outcomeMotion.waypoint,
        );
      } else {
        puck.holdAt((visibleKind === displayKind && outcomeMotion) ? outcomeMotion.end : puckShotPath.end, beachShot !== null && outcomeMotion === null);
      }
      if (freezeRenderingDuringResult && visualOutcomeDurationMs === 0) {
        if (catches(visibleKind)) loop.refresh();
        loop.detach();
      }
      if (applyShotStateAtContact) {
        pendingMidShotApplyRef.current?.();
        pendingMidShotApplyRef.current = null;
      }
      // Resolve sounds only after the visual contact transition, never on prediction.
      const audio=matchSoundRef.current;
      const fans=audienceRef.current;
      if(beachShot?.blockedByWater) audio('puddle',shotPan,.75);
      else if(visibleKind==='save'){
        audio(pose==='stick'?'blocker':pose==='glove'?'glove':'pads',shotPan,.86);
        audio('keeperMove',shotPan,.59,45);
        if(fans)audio('applause',0,fans*.55,170);
      }else if(visibleKind==='goal'){
        audio('net',shotPan,.85);
        if(fans)audio(fans>.3?'cheer':'applause',0,fans,150);
        if(fans>.6 && shotsTotal!==undefined && shotIndex===shotsTotal)audio('goalHorn',0,.32,220);
      }else if(visibleKind==='post'){
        audio('post',shotPan,.78);
        if(fans)audio('gasp',0,fans*.7,155);
      }else if(outcomeMotion?.waypoint){
        audio('boards',shotPan,.67,visualOutcomeDurationMs*outcomeMotion.waypoint.progress);
        if (outcomeMotion.secondaryContact && visualOutcomeDurationMs > 0) {
          audio('rebound', shotPan, 0.33, visualOutcomeDurationMs);
        }
      }
      setScoreboardSnapshot(null);
      setLastResult(result);
      setResultSubText(subText);
      setResultDisplayKind(authoritativeResultRef.current ?? displayKind);
      setResultPresentation(authoritativePresentationRef.current ?? localResultPresentation);
      setIsShowingResult(true);
      if (visibleKind !== 'goal') triggerShotOutcomeHaptic(visibleKind);
      reportResultVisibility(true);
    }, visualFlightMs);

    if (freezeRenderingDuringResult && outcomeMotion && visualOutcomeDurationMs > 0) {
      scheduleShotTimeout(() => {
        if ((authoritativeResultRef.current ?? displayKind) === displayKind) puck.holdAt(outcomeMotion.end);
        loop.detach();
      }, visualFlightMs + visualOutcomeDurationMs);
    }

    scheduleShotTimeout(() => {
      iceContactRef.current?.stop();
      if (!continuousClockDuringResult && !holdSceneAfterResult) {
        loop.endScenePause();
        loop.endShooterPause();
      }
      if (pendingClockRebaseRef.current) {
        pendingClockRebaseRef.current = false;
        scheduleClockRebaseFromLatestTiming();
      }
      if (!holdSceneAfterResult) {
        puck.release();
        goalie.setSavePose(false);
        if (freezeRenderingDuringResult && tickerRef.current) loop.attach(tickerRef.current);
      } else {
        heldResultRef.current = true;
      }
      shotAnimationInProgressRef.current = false;
      resultVisualCompleteRef.current = true;
      setIsShotInProgress(false);
      const applyPending = pendingMidShotApplyRef.current;
      if (applyPending) {
        applyPending();
        pendingMidShotApplyRef.current = null;
      }
      const closeResult = (): void => {
        if (!mountedRef.current) return;
        pendingResultCloseRef.current = null;
        setIsShowingResult(false);
        onResultComplete?.();
        setResultDisplayKind(null);
        setResultPresentation(null);
        authoritativePresentationRef.current = undefined;
        reportResultVisibility(false);
      };
      if (waitForShotResponseBeforeResultClose && shotSubmitPendingRef.current) {
        pendingResultCloseRef.current = closeResult;
      } else {
        closeResult();
      }
    }, visualFlightMs + visualPauseMs);

    void submissionQueueRef.current!.enqueue(() => ownsSession() && sessionRef.current.active
      ? submitShot({shotIndex, input, claimedResult: result.type})
      : Promise.resolve(null))
      .then((res) => {
        if (!ownsSession()) return;
        if (res === null) {
          onShotSubmissionAbandoned?.(shotIndex);
          if (shotAnimationInProgressRef.current) {
            pendingClockRebaseRef.current = true;
          } else {
            scheduleClockRebaseFromLatestTiming();
          }
          return;
        }
        if (ownsVisual() && resultCopy) {
          const authoritativeDisplayKind = reconcilePuckResultDisplayKind(
            displayKind,
            res.serverResult,
          );
          const previousKind = authoritativeResultRef.current ?? displayKind;
          authoritativeResultRef.current = authoritativeDisplayKind;
          if (resultVisibilityRef.current && (shotAnimationInProgressRef.current || heldResultRef.current) && goalie === goalieRef.current) {
            goalie.setSavePose(authoritativeDisplayKind === 'save', pose);
            if (previousKind !== authoritativeDisplayKind) {
              if (shotAnimationInProgressRef.current) showContact(authoritativeDisplayKind);
              if (!catches(authoritativeDisplayKind)) puck.holdAt(puckShotPath.end, beachShot !== null);
              else puck.holdInGlove(goalie);
              loop.refresh();
            }
          }
          setResultDisplayKind(authoritativeDisplayKind);
        }
        if (ownsVisual() && res.resultPresentation !== undefined) {
          authoritativePresentationRef.current = res.resultPresentation;
          setResultPresentation(res.resultPresentation);
        }
        const applyNextState = () => {
          if (res.isCurrent?.() === false) return;
          (applyResolvedState ?? applyState)(res.state);
        };
        if (shotAnimationInProgressRef.current && !(applyShotStateAtContact && resultVisibilityRef.current)) {
          pendingMidShotApplyRef.current = applyNextState;
          return;
        }
        applyNextState();
      })
      .catch((error: unknown) => {
        if (!ownsSession()) return;
        onSubmitError?.(error);
      })
      .finally(() => {
        if (!ownsSession()) return;
        if (!shotSubmitPendingRef.current) pendingResultCloseRef.current?.();
      });
  }, [
    onShotSubmissionAbandoned,
    maxPendingShots,
    separatePeriodClock,
    getPeriodElapsedMs,
    applyShotStateAtContact,
    shotResultPauseMs,
    continuousClockDuringResult,
    waitForShotResponseBeforeResultClose,
    freezeRenderingDuringResult,
    holdSceneAfterResult,
    optimisticAddShot,
    submitShot,
    applyState,
    applyResolvedState,
    resultCopy,
    onShotResolved,
    onResultComplete,
    onSubmitError,
    reduceMotion,
    scheduleClockRebaseFromLatestTiming,
    reportResultVisibility,
  ]);

  const autoShotHandlerRef = useRef(handleShotTap);
  queuedShotHandlerRef.current = handleShotTap;
  useEffect(() => {
    autoShotHandlerRef.current = handleShotTap;
  }, [handleShotTap]);

  useEffect(() => {
    if (!active || !pixiReady || autoShotDelayMs === undefined) return;
    const timeout = window.setTimeout(() => {
      autoShotHandlerRef.current();
    }, Math.max(0, autoShotDelayMs));
    return () => window.clearTimeout(timeout);
  }, [active, autoShotDelayMs, clockRebaseKey, pixiReady]);

  const previousShotTriggerKey = useRef(shotTriggerKey);
  useEffect(() => {
    if (shotTriggerKey === undefined || shotTriggerKey === previousShotTriggerKey.current) return;
    previousShotTriggerKey.current = shotTriggerKey;
    if (active && pixiReady) autoShotHandlerRef.current();
  }, [active, pixiReady, shotTriggerKey]);

  const handleInactiveAction = useCallback(async (): Promise<void> => {
    if (!inactiveAction || isInactiveActionPending) return;
    setIsInactiveActionPending(true);
    try {
      onInactiveActionStart?.();
      const loop = loopRef.current;
      const ticker = tickerRef.current;
      if (
        entranceBeforeInactiveAction &&
        loop &&
        ticker &&
        !skipNextUnsuppressedEntranceRef.current
      ) {
        skipNextUnsuppressedEntranceRef.current = true;
        await startEntranceAnimation(loop, ticker, { attachOnComplete: false, animateGoal: false });
      }
      await inactiveAction();
    } finally {
      setIsInactiveActionPending(false);
    }
  }, [
    entranceBeforeInactiveAction,
    inactiveAction,
    isInactiveActionPending,
    onInactiveActionStart,
    startEntranceAnimation,
  ]);

  const handlePrimaryTap = useCallback((): void => {
    if (primaryActionBlocked) return;
    const cur = sessionRef.current;
    if (!cur.active && inactiveAction) {
      void handleInactiveAction();
      return;
    }
    if (observationAction) {
      observationAction(loopRef.current?.getSceneT() ?? 0);
      return;
    }
    if (queuedPracticeShotRef.current !== null) return;
    const practiceWindow = practiceShotWindowRef.current;
    const sceneMs = loopRef.current?.getSceneT();
    if (practiceWindow && sceneMs !== undefined &&
      sceneMs >= practiceWindow.armStartMs && sceneMs <= practiceWindow.targetMs) {
      queuedPracticeShotRef.current = practiceWindow.targetMs;
      return;
    }
    handleShotTap();
  }, [handleInactiveAction, handleShotTap, inactiveAction, observationAction,
    primaryActionBlocked]);

  const timerValue = timer ?? formatMs(scoreboardRemaining);
  const visibleScoreboardGoals = scoreboardSnapshot?.goals ?? scoreboardGoals ?? goals;
  const visibleScoreboardShots = scoreboardSnapshot?.shots ?? scoreboardShots ?? shots;
  const visibleScoreboardShotsTotal = scoreboardShotsTotal ?? shotsTotal;
  const visibleScoreboardNotice = scoreboardSnapshot?.notice ?? scoreboardNotice;
  const visibleCustomScoreboardModel =
    typeof scoreboardModel === 'function'
      ? scoreboardModel({ goals: visibleScoreboardGoals, shots: visibleScoreboardShots, timer: timerValue })
      : scoreboardModel;
  const isDuelShotBlocked = active && currentDuelCondition?.canShoot === false;
  const isDuelRestBlocked = isDuelShotBlocked && currentDuelCondition?.status === 'exhausted_stop';
  const effectiveShotButtonLabel = duelPrimaryButtonLabel(shotButtonLabel, currentDuelCondition);
  const firstPeriodSpeed = periodSpeedPresetFor(1, periodSpeedPresets).shooterFrequency;
  // Career speed is personal. A slower baseline than the league preset is not fatigue.
  const periodSpeedRatio = !iceFatigue && firstPeriodSpeed > 0 ? speeds.shooterFreq / firstPeriodSpeed : 1;
  const liveFatigue = active && !suppressedByModal ? iceFatigue : undefined;
  const showBeachCleanupHint = beachCleanupHint && !hasCleanedBeachWater && active &&
    (loopRef.current?.getSceneT() ?? 0) >= (beachEnvironment?.puddles[0]?.activeMs ?? Infinity) &&
    currentDuelCondition?.canShoot !== false;
  const windNotice = windTarget && currentDuelCondition?.canShoot !== false
    ? `С моря задул ветер · сносит ${windTarget === 'player' ? 'игрока' : windTarget === 'goalie' ? 'вратаря' : 'ворота'}` : null;
  const duelFatigueNotice = conditionNoticeOverride ? null : windNotice ?? (showBeachCleanupHint ? 'Тапай по лужам, чтобы уменьшать их' : active
    ? beachEnvironment ? beachNoticeLabel(currentDuelCondition, speeds.puckSpeed, speeds.shooterFreq) : duelFatigueNoticeLabel(
        currentDuelCondition,
        periodSpeedRatio,
        showPeriodFatigueNotice || duelCondition !== undefined,
      )
    : null);
  const showDuelStumbleNotice =
    duelStumbleNoticeVisible && currentDuelCondition?.status !== 'exhausted_stop';
  const isRouteCameraZoomed = routeCameraPhase === 'zoomed' || routeCameraPhase === 'exiting';
  const routeGameStyle: CSSProperties = {
    opacity: isRouteCameraZoomed ? 0 : 1,
    transition:
      routeCameraPhase === 'zoomed' ? 'opacity 300ms ease 260ms' : 'opacity 300ms ease',
    willChange: isRouteCameraZoomed ? 'opacity' : 'auto',
  };
  const noticeInScoreboard =
    !noticesOnIce &&
    !rinkLayer &&
    !hideRinkScoreboard &&
    (showDuelStumbleNotice || Boolean(duelFatigueNotice) || (statusNoticeUnderScoreboard && Boolean(effectiveStatusNotice)));
  const iceNoticeClass = noticesOnIce && !noticeInScoreboard ? ' duel-condition-notice--ice' : '';
  const challengeNoticeClass = statusNoticeClassName === 'bonus-challenge-environment-notice'
    ? ' bonus-challenge-environment-notice' : '';
  const gameNotice = showDuelStumbleNotice ? (
    <FittedNotice fit={noticeInScoreboard || noticesOnIce}
      role="status"
      aria-live="polite"
      className={`duel-stumble-notice${iceNoticeClass}${challengeNoticeClass}${noticeInScoreboard ? ' initial-training-feedback-notice--scoreboard' : ''}`}
      style={routeGameStyle}
    >
      Споткнулся · бросок недоступен
    </FittedNotice>
  ) : duelFatigueNotice ? (
    <FittedNotice fit={noticeInScoreboard || noticesOnIce}
      role="status"
      aria-live="polite"
      className={`duel-fatigue-notice${iceNoticeClass}${challengeNoticeClass}${noticeInScoreboard ? ' initial-training-feedback-notice--scoreboard' : ''}${
        currentDuelCondition?.status === 'exhausted_stop'
          ? ' duel-rest-notice'
          : currentDuelCondition?.status === 'nutrition_slowdown' ||
              currentDuelCondition?.fatigueLevel === 'heavy'
            ? ' duel-heavy-fatigue-notice'
            : ''
      }`}
      style={routeGameStyle}
    >
      {duelFatigueNotice}
    </FittedNotice>
  ) : effectiveStatusNotice ? (
    <FittedNotice fit={noticesOnIce || (noticeInScoreboard && statusNoticeClassName === 'bonus-challenge-environment-notice')}
      role="status"
      aria-live="polite"
      className={`initial-training-feedback-notice${iceNoticeClass}${noticeInScoreboard ? ' initial-training-feedback-notice--scoreboard' : ''}${
        effectiveStatusNoticeTone === 'magnetic'
          ? ' initial-training-feedback-notice--magnetic'
          : effectiveStatusNoticeTone === 'slip'
          ? ' initial-training-feedback-notice--slip'
          : effectiveStatusNoticeTone === 'warning'
          ? ' initial-training-feedback-notice--warning'
          : effectiveStatusNoticeTone === 'error'
            ? ' initial-training-feedback-notice--error'
            : ''
      }${statusNoticeClassName ? ` ${statusNoticeClassName}` : ''}${
        inlineResultContent !== null && inlineResultKind !== null
          ? ` game-inline-result-notice game-inline-result-notice--${inlineResultKind}`
          : ''
      }`}
      style={routeGameStyle}
    >
      {effectiveStatusNotice}
    </FittedNotice>
  ) : null;
  const primaryButtonDisabled =
    primaryActionBlocked ||
    (suppressedByModal && !inactiveAction) ||
    isInactiveActionPending ||
    isShotInProgress ||
    (pendingShotCount >= maxPendingShots) ||
    isShowingResult ||
    periodExpiredRef.current || (!active && !inactiveAction) ||
    isDuelShotBlocked ||
    (active &&
      (routeCameraPhase === 'zoomed' || routeCameraPhase === 'exiting' || isEntrancePlaying)) ||
    (active && typeof shotsTotal === 'number' && shots >= shotsTotal);
  const effectiveRinkLayer = rinkLayer ?? (
    <TrainingPerspectiveRink
      design="long"
      longBackground={longCourtBackground}
      scoreboard={
        hideRinkScoreboard ? undefined : (
          <div className={`game-scoreboard-stack${scoreboardDimmed ? ' cyberpunk-scoreboard--dark' : ''}`}>
            <GameScoreboard
              {...(visibleCustomScoreboardModel ??
                buildGameScoreboardModel({
                  period: scoreboardPeriodNumber ?? periodNumber,
                  periodsTotal: scoreboardPeriodsTotal ?? periodsTotal,
                  periodLabel,
                  timer: timerValue,
                  timerLabel: timerLabel ?? 'ВРЕМЯ',
                  goals: visibleScoreboardGoals,
                  ...(scoreLabel !== undefined ? { scoreLabel } : {}),
                  shots: visibleScoreboardShots,
                  ...(visibleScoreboardShotsTotal !== undefined ? { shotsTotal: visibleScoreboardShotsTotal } : {}),
                  ...(visibleScoreboardNotice !== undefined
                    ? { notice: visibleScoreboardNotice }
                    : {}),
                  ...(scoreboardOpponent !== undefined ? { opponent: scoreboardOpponent } : {}),
                }))}
            />
            {noticeInScoreboard && gameNotice}
            {scoreboardAccessory}
          </div>
        )
      }
    />
  );
  const routeCameraEase = 'cubic-bezier(.16,.84,.24,1)';
  const routeCameraTransition = `transform ${PLAY_ROUTE_TRANSITION_MS}ms ${routeCameraEase}, filter ${PLAY_ROUTE_TRANSITION_MS}ms ${routeCameraEase}, border-color ${PLAY_ROUTE_TRANSITION_MS}ms ease`;
  const routeChromeTransition =
    routeCameraPhase === 'zoomed'
      ? `opacity 280ms ease 220ms, transform 420ms cubic-bezier(.16,.84,.24,1) 160ms`
      : 'opacity 280ms ease, transform 420ms cubic-bezier(.16,.84,.24,1)';
  const routeChromeStyle: CSSProperties = {
    opacity: isRouteCameraZoomed ? 0 : 1,
    transform: isRouteCameraZoomed ? 'translate3d(0, 12px, 0)' : 'translate3d(0, 0, 0)',
    transition: routeChromeTransition,
    willChange: isRouteCameraZoomed ? 'opacity, transform' : 'auto',
  };
  const routeRinkStyle: CSSProperties = {
    transform: isRouteCameraZoomed
      ? 'translate3d(0, -2.5%, 0) scale(1.62)'
      : 'translate3d(0, 0, 0) scale(1)',
    transformOrigin: '50% 58%',
    transition: routeCameraTransition,
    filter: isRouteCameraZoomed ? 'blur(0.5px) saturate(1.03)' : 'none',
    willChange: isRouteCameraZoomed ? 'transform, filter' : 'auto',
  };

  return (
    <main
      {...gameInteractionProps}
      ref={playRootRef}
      className="screen"
      style={{
        position: 'fixed',
        top: 'calc(var(--app-safe-top) + 6px)',
        left: 0,
        right: 0,
        bottom: 'auto',
        height: `calc(var(--app-viewport-height, 100dvh) - var(--app-safe-top) - 6px - ${bottomInset})`,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <div
        ref={scoreboardShellRef}
        className={scoreboardDimmed ? 'cyberpunk-scoreboard--dark' : undefined}
        style={{
          display: hideScoreboard ? 'none' : 'grid',
          gap: 8,
          margin: hideScoreboard ? 0 : '12px 14px 10px',
          ...routeChromeStyle,
        }}
      >
        {!hideScoreboard &&
          (visibleCustomScoreboardModel ? (
            <GameScoreboard {...visibleCustomScoreboardModel} />
          ) : (
            <ScoreBoard
              period={scoreboardPeriodNumber ?? periodNumber}
              periodLabel={periodLabel}
              periodsTotal={scoreboardPeriodsTotal ?? periodsTotal}
              timer={timerValue}
              timerLabel={timerLabel}
              goals={visibleScoreboardGoals}
              {...(scoreLabel !== undefined ? { scoreLabel } : {})}
              shots={visibleScoreboardShots}
              shotsTotal={visibleScoreboardShotsTotal}
              opponent={scoreboardOpponent}
            />
          ))}
        {!hideScoreboard && scoreboardAccessory}
      </div>

      <div
        ref={rinkAreaRef}
        style={{
          flex: playLayout ? `0 0 ${playLayout.rinkSlotHeight}px` : '1 1 auto',
          height: playLayout ? `${playLayout.rinkSlotHeight}px` : undefined,
          minHeight: 0,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '0 14px 8px',
        }}
      >
        <div
          onPointerDown={async event => {
            if (canStartActionRef.current?.() === false) return;
            if (!onBeachWaterTap || !sessionRef.current.active || primaryActionBlocked ||
              puckRef.current?.isFlying() || puckRef.current?.isHeld() || shotSubmitPendingRef.current) return;
            const canvas = event.currentTarget.querySelector('canvas');
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            const scale = scaleRef.current;
            const x = (event.clientX - rect.left - scale.offsetX) / scale.factor;
            const visualY = (event.clientY - rect.top - scale.offsetY) / scale.factor;
            const y = (visualY - projectBeachWaterY(0)) / (projectBeachWaterY(1) - projectBeachWaterY(0));
            const time = loopRef.current?.getSceneT() ?? 0;
            const action = onBeachWaterTap(x, y, time);
            if (action !== false) event.stopPropagation();
            if (await action) {
              setHasCleanedBeachWater(true);
              beachWaterRef.current?.splash(x, y, time);
            }
          }}
          data-caretaker-surface
          ref={rinkShellRef}
          style={{
            position: 'relative',
            aspectRatio: rinkAspectRatio,
            width: playLayout ? `${playLayout.rinkWidth}px` : '100%',
            height: playLayout ? `${playLayout.rinkHeight}px` : undefined,
            maxWidth: '100%',
            flex: '0 0 auto',
            borderRadius: rinkBorderRadius,
            overflow: 'hidden',
            border: isRouteCameraZoomed ? '3px solid rgba(30, 58, 95, 0)' : rinkBorder,
            background: '#EAF1F8',
            ...routeRinkStyle,
          }}
        >
          {effectiveRinkLayer}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              isolation: 'isolate',
              ...gameLayerStyle,
              ...routeGameStyle,
            }}
          >
            {rinkUnderlay}
            <PixiStage
              onReady={handleReady}
              onResize={handleResize}
              preloadAssets={preloadAssets}
            />
            {rinkOverlay}
          </div>
          {overlayControls && (
            <div
              style={{
                position: 'absolute',
                top: overlayControlsTop ?? 'clamp(112px, 22%, 148px)',
                left: overlayControlsCentered ? '50%' : 'clamp(10px, 3.4%, 18px)',
                transform: overlayControlsCentered ? 'translateX(-50%)' : undefined,
                width: overlayControlsCentered ? 'max-content' : undefined,
                maxWidth: 'calc(100% - 20px)',
                zIndex: 7,
                pointerEvents: 'auto',
                ...routeGameStyle,
              }}
            >
              {overlayControls}
            </div>
          )}
          {rinkCover}
          {(hudAddon || liveFatigue?.skater) && (
            <div
              style={{
                position: 'absolute',
                left: 'clamp(10px, 4.2%, 22px)',
                bottom: 'clamp(16px, 3.4%, 30px)',
                zIndex: 6,
                maxWidth: '34%',
                ...(liveFatigue?.skater && hudAddon ? { display: 'flex', flexDirection: 'column', gap: 8 } : {}),
                pointerEvents: 'none',
                ...routeGameStyle,
              }}
            >
              {liveFatigue?.skater && (
                <IceFatigueRing
                  clockRef={skaterRing}
                  skater={liveFatigue.skater}
                  initialMs={initialShooterElapsedMs ?? 0}
                  slowdown={slowdownPercent(currentDuelCondition, periodSpeedRatio)}
                />
              )}
              {hudAddon}
            </div>
          )}
          {(rightHudAddon || liveFatigue?.ownGoalie) && (
            <div style={{
              position: 'absolute',
              right: 'clamp(10px, 4.2%, 22px)',
              bottom: 'clamp(16px, 3.4%, 30px)',
              zIndex: 6,
              pointerEvents: 'none',
              ...routeGameStyle,
            }}>
              {liveFatigue?.ownGoalie && (
                <IceFatigueRing
                  clockRef={keeperRing}
                  ownGoalie={liveFatigue.ownGoalie}
                  initialMs={initialSceneElapsedMs ?? 0}
                />
              )}
              {rightHudAddon}
            </div>
          )}
          {iceAccessory}
          {!noticeInScoreboard && gameNotice}
        </div>
      </div>

      <div
        ref={controlsRef}
        className="play-controls"
        style={{
          padding: '0 14px 10px',
          display: 'grid',
          gridTemplateColumns: '56px minmax(0, 1fr) 56px',
          gap: 10,
          alignItems: 'center',
          width: '100%',
          maxWidth: 344,
          margin: '0 auto',
          ...routeChromeStyle,
        }}
      >
        {hideBackAction ? (
          <span className="play-controls__back-slot" aria-hidden="true" />
        ) : (
          <button
            type="button"
            aria-label={backLabel}
            title={backLabel}
            onClick={handleBackTap}
            className="icon-btn icon-btn--dark"
            disabled={isRouteCameraZoomed}
            style={{
              width: 56,
              height: 56,
              borderRadius: 20,
            }}
          >
            <Home size={22} />
          </button>
        )}
        {hidePrimaryAction ? <span aria-hidden="true" /> : <button
          type="button"
          className={isDuelRestBlocked ? 'btn btn--cta btn--duel-blocked' : 'btn btn--cta'}
          onClick={handlePrimaryTap}
          disabled={primaryButtonDisabled}
          style={{
            gridColumn: 2,
            width: '100%',
            minHeight: 58,
            padding: '0 22px',
            letterSpacing: '0.12em',
            fontSize: 16,
          }}
        >
          {maxPendingShots > 1 && pendingShotCount >= maxPendingShots && !isShotInProgress && !isShowingResult
            ? 'СИНХРОНИЗАЦИЯ…' : effectiveShotButtonLabel}
        </button>}
        {hideSoundAction ? (
          <span aria-hidden="true" />
        ) : (
          <SoundButton room={audioRoom} className="icon-btn--dark sound-hockey" />
        )}
      </div>

      <div
        aria-hidden="true"
        style={{
          flex: playLayout ? `0 0 ${playLayout.bottomSpace}px` : '0 1 88px',
          minHeight: 0,
        }}
      />

      {isShowingResult && lastResult && !inlineResultNotice && (
        <ResultModal
          result={lastResult}
          durationMs={shotResultPauseMs ?? (reduceMotion ? 1 : SHOT_RESULT_PAUSE_MS)}
          subText={resultSubText}
          displayKind={resultDisplayKind ?? undefined}
          title={resultPresentation?.title ?? resultCopy?.[resultDisplayKind ?? lastResult.type]}
          details={resultPresentation?.details}
        />
      )}
    </main>
  );
}
