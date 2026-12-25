import { isNativeAndroid } from '../platform/runtime.js';
import { isTelegramMiniAppLaunch } from '../auth/telegramMiniApp.js';
import type { Ticker } from 'pixi.js';
import {
  DUEL_STUMBLE_HOLD_MS,
  createGoalieSimulator,
  simulateGoal,
  getGoalie,
  getSessionPhaseOffsets,
  type GoalieState,
  type GoalieConfig,
  type GoalState,
  type SessionPhaseOffsets,
  type GoalieSimulator,
  type AdvancedTrainingEpisodeSample,
  SHOOTER_CENTER_X,
  SHOOTER_AMPLITUDE,
  PERSPECTIVE_COURT_GOAL_VISUAL_OFFSET_X_SCALE,
  PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE,
  PERSPECTIVE_COURT_VISUAL_X_CENTER,
  type DuelPlayerCondition,
  type BonusChallengeShotPause,
} from '@hockey/game-core';
import type { Scale } from './coords.js';
import type { Goal } from './renderer/Goal.js';
import type { Goalie } from './renderer/Goalie.js';
import type { Hitboxes } from './renderer/Hitboxes.js';
import type { Player } from './renderer/Player.js';
import type { Puck } from './renderer/Puck.js';


export interface SpeedOverrides {
  goalFreq: number;
  goalieFreq: number;
  shooterFreq: number;
  puckSpeed: number;
}

export interface GameLoopClocks {
  sceneElapsedMs: number;
  shooterElapsedMs: number;
}

export interface SkidVisual { target: 'goal' | 'goalie' | 'player'; ageMs: number }

export interface GameLoopOpts {
  goalRenderer: Goal;
  goalieRenderer: Goalie;
  playerRenderer: Player;
  puckRenderer: Puck;
  hitboxRenderer?: Hitboxes;
  getScale: () => Scale;
  getSeed: () => string;
  getShotIndex: () => number;
  getGoalieId: () => string | null;
  getGoalieConfig?: () => GoalieConfig | null;
  getSpeedOverrides?: () => SpeedOverrides;
  getInitialElapsedMs?: () => number;
  getInitialClocks?: () => GameLoopClocks;
  getDuelCondition?: (
    elapsedMs: number,
    speeds: SpeedOverrides,
    reusable?: DuelPlayerCondition,
  ) => DuelPlayerCondition | null;
  onDuelConditionChange?: (condition: DuelPlayerCondition | null) => void;
  getSkidVisual?: (sceneMs: number) => SkidVisual | null;
  onEntitiesRendered?: (sceneMs: number) => void;
  onClockTick?: (sceneElapsedMs: number, shooterElapsedMs: number) => void;
  getMaxSceneTimeMs?: () => number | undefined;
  getTimeScale?: (sceneElapsedMs: number) => number;
  getEpisodeSample?: (sceneElapsedMs: number) => AdvancedTrainingEpisodeSample | null;
  getCourtMotionTime?: (target: 'goal' | 'goalie', sceneMs: number) => number;
  getShooterMotionTime?: ((sceneElapsedMs: number, pauses: readonly BonusChallengeShotPause[]) => number) | undefined;
}

export interface GameLoop {
  attach: (ticker: Ticker) => void;
  detach: (freezeClock?: boolean) => void;
  refresh: () => void;
  // Resets accumulated simulation time so the scene picks up from the active
  // session's base elapsed time. For daily periods this is usually t=0; for
  // persisted training sessions it is derived from the server's started_at.
  resetTime: (elapsedMs?: number) => void;
  rebaseTime: (clocks: GameLoopClocks) => void;
  sessionStartMs: number;
  getShooterX: (tMs: number, shooterFreq?: number) => number;
  // Шутер и сцена паузятся независимо. Каждая пауза вычитает своё real-time
  // из эффективного t (= since sessionStart минус суммарная пауза). Когда
  // пауза заканчивается, t продолжается с того же значения, поэтому
  // треугольные волны / синусоиды возобновляются с той же точки в ту же
  // сторону, в которую двигались до остановки.
  beginShooterPause: (flightMs?: number) => void;
  endShooterPause: (expectedDurationMs?: number) => void;
  beginScenePause: () => void;
  endScenePause: () => void;
  getShooterT: () => number;
  getShooterMotionT: () => number | undefined;
  getSceneT: () => number;
  getRenderNow: () => number;
}

function shooterX(t: number, freq: number): number {
  const period = 1000 / freq;
  const phase = (((t % period) + period) % period) / period;
  const tri = phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4;
  return SHOOTER_CENTER_X + SHOOTER_AMPLITUDE * tri;
}

function shooterDirection(t: number, freq: number): 1 | -1 {
  const period = 1000 / freq;
  const phase = (((t % period) + period) % period) / period;
  return phase < 0.5 ? 1 : -1;
}

function shooterTimeForXNear(x: number, freq: number, direction: 1 | -1, nearT: number): number {
  const period = 1000 / freq;
  const normalized = Math.max(-1, Math.min(1, (x - SHOOTER_CENTER_X) / SHOOTER_AMPLITUDE));
  const phase = direction === 1 ? (normalized + 1) / 4 : (3 - normalized) / 4;
  const base = phase * period;
  const cycle = Math.round((nearT - base) / period);
  return base + cycle * period;
}

export function createGameLoop(opts: GameLoopOpts): GameLoop {
  const initialClocks = (): GameLoopClocks => {
    const clocks = opts.getInitialClocks?.();
    if (clocks !== undefined) {
      return {
        sceneElapsedMs: Math.max(0, clocks.sceneElapsedMs),
        shooterElapsedMs: Math.max(0, clocks.shooterElapsedMs),
      };
    }
    const elapsedMs = Math.max(0, opts.getInitialElapsedMs?.() ?? 0);
    return { sceneElapsedMs: elapsedMs, shooterElapsedMs: elapsedMs };
  };
  let renderNowMs = performance.now();
  let lastRealNowMs = renderNowMs;
  const initial = initialClocks();
  let sceneStartMs = renderNowMs - initial.sceneElapsedMs;
  let shooterStartMs = renderNowMs - initial.shooterElapsedMs;
  let offsets: SessionPhaseOffsets | null = null;
  let offsetSeed: string | null = null;

  let shooterPausedTotal = 0;
  let shooterPauseStartedAt: number | null = null;
  let conditionPausedTotal = 0;
  let conditionPauseStartedAt: number | null = null;
  let scenePausedTotal = 0;
  let scenePauseStartedAt: number | null = null;
  let shooterTimeShift = 0;
  let shotPauses: BonusChallengeShotPause[] = [];
  let lastShooterFreq: number | null = null;
  let lastShooterDirection: 1 | -1 = 1;
  let lastRenderedShooterX: number | null = null;
  let frozenConditionShooterX: number | null = null;
  let heldStumbleCondition: DuelPlayerCondition | null = null;
  let heldStumbleUntilMs = 0;
  let activeConfigSource: GoalieConfig | null = null;
  let activeConfigGoalFrequency: number | null = null;
  let activeConfigGoalieFrequency: number | null = null;
  let cachedActiveConfig: GoalieConfig | null = null;
  let goalieSimulator: GoalieSimulator | null = null;
  let goalieSimulatorSeed: string | null = null;
  let goalieSimulatorShotIndex: number | null = null;
  const reusableCondition: DuelPlayerCondition = {
    puckSpeedDelta: 0,
    shooterSpeedMultiplier: 1,
    canShoot: true,
    status: 'normal',
    fatigueLevel: 'none',
    stumbleActive: false,
    shooterXOffsetPx: 0,
    fatigueMs: 0,
    nutritionConsumed: 0,
    skatesConsumed: 0,
  };

  function shooterT(now: number): number {
    const activeManual = shooterPauseStartedAt !== null ? now - shooterPauseStartedAt : 0;
    const activeCondition = conditionPauseStartedAt !== null ? now - conditionPauseStartedAt : 0;
    return (
      now -
      shooterStartMs -
      shooterPausedTotal -
      conditionPausedTotal -
      activeManual -
      activeCondition
    );
  }

  function sceneT(now: number): number {
    const active = scenePauseStartedAt !== null ? now - scenePauseStartedAt : 0;
    return now - sceneStartMs - scenePausedTotal - active;
  }

  function getOffsets(): SessionPhaseOffsets {
    const seed = opts.getSeed();
    if (seed !== offsetSeed) {
      offsetSeed = seed;
      offsets = getSessionPhaseOffsets(seed);
    }
    return offsets!;
  }

  const useFrameTime = isNativeAndroid() || isTelegramMiniAppLaunch();

  function advanceRenderClock(ticker?: Ticker): number {
    // Pixi updates lastTime after notifying listeners. elapsedMS is the unscaled RAF delta.
    const frameTime = useFrameTime && ticker ? ticker.lastTime + ticker.elapsedMS : NaN;
    const realNow = Number.isFinite(frameTime) ? Math.max(lastRealNowMs, frameTime) : performance.now();
    const realDelta = Math.max(0, realNow - lastRealNowMs);
    lastRealNowMs = realNow;
    const scale = Math.max(0, Math.min(1, opts.getTimeScale?.(sceneT(renderNowMs)) ?? 1));
    const maxSceneTime = opts.getMaxSceneTimeMs?.();
    const remaining = maxSceneTime === undefined ? Infinity : Math.max(0, maxSceneTime - sceneT(renderNowMs));
    renderNowMs += Math.min(realDelta * scale, remaining);
    return renderNowMs;
  }

  const renderFrame = (advanceClock: boolean, ticker?: Ticker): void => {
    const custom = opts.getGoalieConfig?.() ?? null;
    const id = opts.getGoalieId();
    const cfg = custom ?? (id ? getGoalie(id) : null);
    if (!cfg) return;
    const now = advanceClock ? advanceRenderClock(ticker) : renderNowMs;
    const overrides = opts.getSpeedOverrides?.();
    const sf = overrides?.shooterFreq ?? 0.45;
    const o = getOffsets();
    const tScene = sceneT(now);
    const rawCondition = overrides
      ? opts.getDuelCondition?.(tScene, overrides, reusableCondition)
      : null;
    const goalSpeedMultiplier = Number(
      (rawCondition as (DuelPlayerCondition & { goalSpeedMultiplier?: number }) | null)
        ?.goalSpeedMultiplier ?? 1,
    );
    const goalieSpeedMultiplier = Number(
      (rawCondition as (DuelPlayerCondition & { goalieSpeedMultiplier?: number }) | null)
        ?.goalieSpeedMultiplier ?? 1,
    );
    const effectiveGoalFrequency = overrides
      ? overrides.goalFreq === 0 ? 0 : Math.max(0.1, overrides.goalFreq * goalSpeedMultiplier)
      : null;
    const effectiveGoalieFrequency = overrides
      ? Math.max(0.1, overrides.goalieFreq * goalieSpeedMultiplier)
      : null;
    if (
      cachedActiveConfig === null ||
      activeConfigSource !== cfg ||
      activeConfigGoalFrequency !== effectiveGoalFrequency ||
      activeConfigGoalieFrequency !== effectiveGoalieFrequency
    ) {
      activeConfigSource = cfg;
      activeConfigGoalFrequency = effectiveGoalFrequency;
      activeConfigGoalieFrequency = effectiveGoalieFrequency;
      cachedActiveConfig = overrides
        ? {
            ...cfg,
            goalFrequency: effectiveGoalFrequency!,
            frequency: effectiveGoalieFrequency!,
          }
        : cfg;
      goalieSimulator = null;
    }
    const activeCfg = cachedActiveConfig;
    if (rawCondition?.stumbleActive === true) {
      if (heldStumbleCondition === null) heldStumbleCondition = { ...rawCondition };
      heldStumbleUntilMs = Math.max(heldStumbleUntilMs, now + DUEL_STUMBLE_HOLD_MS);
    } else if (heldStumbleCondition !== null && now >= heldStumbleUntilMs) {
      heldStumbleCondition = null;
      heldStumbleUntilMs = 0;
    }
    const condition =
      rawCondition?.status === 'exhausted_stop'
        ? rawCondition
        : (heldStumbleCondition ?? rawCondition);
    opts.onDuelConditionChange?.(condition ?? null);
    const conditionPausesShooter = !opts.getShooterMotionTime && (
      condition?.stumbleActive === true || condition?.status === 'exhausted_stop');
    let justEndedConditionPause = false;
    let conditionPauseReleaseX: number | null = null;
    if (conditionPausesShooter) {
      if (conditionPauseStartedAt === null) {
        conditionPauseStartedAt = now;
        const baseFreezeT = shooterT(now) + o.shooter + shooterTimeShift;
        frozenConditionShooterX =
          lastRenderedShooterX ??
          shooterX(baseFreezeT, Math.max(0.1, sf)) + (condition?.shooterXOffsetPx ?? 0);
      }
    } else if (conditionPauseStartedAt !== null) {
      conditionPausedTotal += now - conditionPauseStartedAt;
      conditionPauseStartedAt = null;
      justEndedConditionPause = true;
      conditionPauseReleaseX = frozenConditionShooterX;
    }
    const tShooter = shooterT(now);
    opts.onClockTick?.(tScene, tShooter);
    const effectiveShooterFreq = conditionPausesShooter
      ? sf
      : Math.max(0.1, sf * (condition?.shooterSpeedMultiplier ?? 1));
    const rawShooterTWithOffset = tShooter + o.shooter;
    if (!conditionPausesShooter) {
      const targetX = justEndedConditionPause ? conditionPauseReleaseX : lastRenderedShooterX;
      if (
        targetX !== null &&
        (justEndedConditionPause ||
          (lastShooterFreq !== null && Math.abs(lastShooterFreq - effectiveShooterFreq) > 0.0001))
      ) {
        const alignedT = shooterTimeForXNear(
          targetX,
          effectiveShooterFreq,
          lastShooterDirection,
          rawShooterTWithOffset + shooterTimeShift,
        );
        shooterTimeShift = alignedT - rawShooterTWithOffset;
      }
      frozenConditionShooterX = null;
    }
    const episodeSample = opts.getEpisodeSample?.(tScene) ?? null;
    const goalState: GoalState = simulateGoal(activeCfg, opts.getCourtMotionTime?.('goal', tScene) ?? tScene, o.goal);
    const goalieSeed = opts.getSeed();
    const goalieShotIndex = opts.getShotIndex();
    if (
      goalieSimulator === null ||
      goalieSimulatorSeed !== goalieSeed ||
      goalieSimulatorShotIndex !== goalieShotIndex
    ) {
      goalieSimulatorSeed = goalieSeed;
      goalieSimulatorShotIndex = goalieShotIndex;
      goalieSimulator = createGoalieSimulator(activeCfg, goalieSeed, goalieShotIndex);
    }
    const goalieState: GoalieState = goalieSimulator(opts.getCourtMotionTime?.('goalie', tScene) ?? tScene, o.goalie);
    const shiftedShooterTWithOffset = rawShooterTWithOffset + shooterTimeShift;
    const motionTime = opts.getShooterMotionTime?.(tScene, shotPauses);
    const ordinaryShooterX = motionTime !== undefined
      ? shooterX(motionTime + o.shooter, sf)
      : conditionPausesShooter
      ? (frozenConditionShooterX ??
        shooterX(shiftedShooterTWithOffset, effectiveShooterFreq) +
          (condition?.shooterXOffsetPx ?? 0))
      : shooterX(shiftedShooterTWithOffset, effectiveShooterFreq) +
        (condition?.shooterXOffsetPx ?? 0);
    const sx = episodeSample?.playerX ?? ordinaryShooterX;
    lastRenderedShooterX = sx;
    if (!conditionPausesShooter) {
      lastShooterFreq = effectiveShooterFreq;
      lastShooterDirection = shooterDirection(shiftedShooterTWithOffset, effectiveShooterFreq);
    }
    const scale = opts.getScale();

    const goalOffsetX = episodeSample
      ? episodeSample.goalOffsetX / PERSPECTIVE_COURT_GOAL_VISUAL_OFFSET_X_SCALE
      : goalState.offsetX;
    const renderedGoalieState = episodeSample ? {
      ...goalieState,
      position: { ...goalieState.position,
        x: PERSPECTIVE_COURT_VISUAL_X_CENTER +
          (episodeSample.goalieX - PERSPECTIVE_COURT_VISUAL_X_CENTER) /
          PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE },
    } : goalieState;
    const skid = opts.getSkidVisual?.(tScene) ?? null;
    if (opts.getSkidVisual) {
      opts.goalRenderer.setSlipRotation?.(skid?.target === 'goal' ? Math.sin(skid.ageMs / 38) * .14 : 0);
      opts.goalieRenderer.setSlipPose?.(skid?.target === 'goalie');
    }
    opts.goalRenderer.update(scale, goalOffsetX);
    opts.goalieRenderer.update(renderedGoalieState, scale);
    opts.playerRenderer.update(scale, sx, undefined, {
      stumbling: condition?.stumbleActive === true || skid?.target === 'player',
      resting: condition?.status === 'exhausted_stop',
    });
    opts.onEntitiesRendered?.(tScene);
    opts.hitboxRenderer?.update(scale, goalOffsetX, renderedGoalieState);

    if (opts.puckRenderer.isHeld()) {
      opts.puckRenderer.update(now, scale);
    } else if (!opts.puckRenderer.isFlying()) {
      opts.puckRenderer.resetAtStart(scale, sx);
    } else {
      opts.puckRenderer.update(now, scale);
    }
  };

  const onTick = (ticker: Ticker): void => renderFrame(true, ticker);

  let attachedTo: Ticker | null = null;
  let isAttached = false;
  let frozenWhileDetached = false;

  const detachFromTicker = (): void => {
    const ticker = attachedTo;
    attachedTo = null;
    if (!ticker || !isAttached) {
      isAttached = false;
      return;
    }
    isAttached = false;
    try {
      ticker.remove(onTick);
    } catch {
      // Pixi may already have dropped the listener during React/HMR cleanup.
    }
  };

  const rebaseTime = (clocks: GameLoopClocks): void => {
    lastRealNowMs = performance.now();
    renderNowMs = lastRealNowMs;
    sceneStartMs = renderNowMs - Math.max(0, clocks.sceneElapsedMs);
    shooterStartMs = renderNowMs - Math.max(0, clocks.shooterElapsedMs);
    shooterPausedTotal = 0;
    conditionPausedTotal = 0;
    scenePausedTotal = 0;
    shooterPauseStartedAt = null;
    conditionPauseStartedAt = null;
    scenePauseStartedAt = null;
    shooterTimeShift = 0;
    shotPauses = [];
    lastShooterFreq = null;
    lastShooterDirection = 1;
    lastRenderedShooterX = null;
    frozenConditionShooterX = null;
    heldStumbleCondition = null;
    heldStumbleUntilMs = 0;
    opts.onDuelConditionChange?.(null);
  };

  return {
    attach(ticker) {
      if (isAttached && attachedTo === ticker) return;
      detachFromTicker();
      // Detached scenes are paused: exclude modal time from the next frame delta.
      if (frozenWhileDetached) lastRealNowMs = performance.now();
      frozenWhileDetached = false;
      ticker.add(onTick);
      attachedTo = ticker;
      isAttached = true;
    },
    detach(freezeClock = false) {
      frozenWhileDetached ||= freezeClock;
      detachFromTicker();
    },
    refresh() {
      // Resize redraws the current frame; it must not restart entities or a puck flight.
      renderFrame(false);
    },
    resetTime(elapsedMs) {
      if (elapsedMs === undefined) {
        rebaseTime(initialClocks());
        return;
      }
      rebaseTime({ sceneElapsedMs: elapsedMs, shooterElapsedMs: elapsedMs });
    },
    rebaseTime(clocks) {
      rebaseTime(clocks);
    },
    get sessionStartMs() {
      return sceneStartMs;
    },
    getShooterX(tMs, freq = 0.45) {
      return shooterX(tMs, freq);
    },
    beginShooterPause(flightMs) {
      if (shooterPauseStartedAt === null && flightMs !== undefined && opts.getShooterMotionTime) {
        shotPauses.push({ tapTime: sceneT(renderNowMs), flightMs });
      }
      if (shooterPauseStartedAt === null) shooterPauseStartedAt = renderNowMs;
    },
    endShooterPause(expectedDurationMs) {
      if (shooterPauseStartedAt !== null) {
        shooterPausedTotal +=
          expectedDurationMs === undefined
            ? renderNowMs - shooterPauseStartedAt
            : Math.max(0, expectedDurationMs);
        shooterPauseStartedAt = null;
      }
    },
    beginScenePause() {
      if (scenePauseStartedAt === null) scenePauseStartedAt = renderNowMs;
    },
    endScenePause() {
      if (scenePauseStartedAt !== null) {
        scenePausedTotal += renderNowMs - scenePauseStartedAt;
        scenePauseStartedAt = null;
      }
    },
    getShooterT() {
      return shooterT(renderNowMs) + (opts.getShooterMotionTime ? 0 : shooterTimeShift);
    },
    getShooterMotionT() {
      return opts.getShooterMotionTime?.(sceneT(renderNowMs), shotPauses);
    },
    getSceneT() {
      return sceneT(renderNowMs);
    },
    getRenderNow() {
      return renderNowMs;
    },
  };
}
