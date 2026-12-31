import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classicSkater,
  deriveShotSeed,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtShot,
  DEFAULT_MARKSMANSHIP_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V3_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V4_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V5_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  STICK_NEUTRAL,
  type GoalieConfig,
  type MarksmanshipShotClassification,
  type SessionPhaseOffsets,
  type ShotInput,
  type ShotResult,
} from '@hockey/game-core';
import {
  abandonBonusAttempt,
  acknowledgeBonusPreview,
  purchaseBonusGame,
  startBonusAttempt,
  startBonusPeriod,
  submitBonusShot,
  type BonusGameAttempt,
  type MarksmanshipScoreDetails,
} from '../api/bonusGames.js';
import { useAmateurAccessToastStore } from '../amateur/amateurAccessStore.js';
import { useAuthStore } from '../auth/authStore.js';
import * as bonusApi from '../api/bonusGames.js';
import { useBonusGameStore } from '../stores/bonusGameStore.js';
import type { GameScoreboardModel } from '../components/ScoreBoard.js';

const playViewProbe = vi.hoisted(() => vi.fn());
const refreshAfterGameExit = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../onboarding/OnboardingGate.js', () => ({
  useOnboardingGate: () => ({ refreshAfterGameExit }),
}));

vi.mock('../game/PlayView.js', () => ({
  LONG_COURT_GAME_LAYER_STYLE: {position:'absolute'},
  PlayView(props: {
    suppressedByModal: boolean;
    showIceCar: boolean;
    active: boolean;
    longCourtBackground?: string;
    periodNumber: number;
    timer?: string;
    shotButtonLabel?: string;
    primaryActionBlocked?: boolean;
    scoreboardNotice?: string;
    scoreboardAccessory?: ReactNode;
    statusNotice?: string;
    statusNoticeTone?: 'success' | 'warning' | 'error';
    statusNoticeClassName?: string;
    inlineResultNotice?: boolean;
    resultCopy?: Partial<Record<'goal' | 'save' | 'miss', string>>;
    scoreboardModel?:
      | GameScoreboardModel
      | ((counters: { goals: number; shots: number }) => GameScoreboardModel);
    overlayControls?: JSX.Element;
    onResultVisibilityChange?: (visible: boolean) => void;
    onInactiveActionStart?: () => void;
    inactiveAction?: () => unknown | Promise<unknown>;
    entranceBeforeInactiveAction?: boolean;
    goalsOnlyWhileInactive?: boolean;
    continuousClockDuringResult?: boolean;
    onBack: () => void;
    backLabel?: string;
    optimisticAddShot: (result: 'goal' | 'save' | 'miss') => void;
    shotIndexBase?: number;
    submitShot: (args: {
      shotIndex: number;
      input: {
        tapTime: number;
        shooterTapTime: number;
        puckSpeedPerMs: number;
        shooterFrequency: number;
        goalieFrequency: number;
        goalFrequency: number;
      };
      claimedResult: 'goal' | 'save' | 'miss';
    }) => Promise<unknown>;
    applyState: (next: BonusGameAttempt) => void;
    applyResolvedState?: (next: BonusGameAttempt) => void;
    onShotResolved?: (context: {
      input: ShotInput;
      goalieConfig: GoalieConfig;
      seed: string;
      shotIndex: number;
      phaseOffsets: SessionPhaseOffsets;
      result: ShotResult;
    }) => MarksmanshipShotClassification | null;
  }) {
    playViewProbe(props);
    return (
      <section data-testid="bonus-play-view">
        <img data-testid="bonus-rink-background" src={props.longCourtBackground} alt="" />
        <button type="button" onClick={props.onBack}>
          {props.backLabel ?? 'Назад'}
        </button>
        <button
          type="button"
          disabled={!props.active || props.primaryActionBlocked}
          onClick={() => {
            props.optimisticAddShot('goal');
            void props.submitShot({
              shotIndex: 4,
              input: {
                tapTime: 6_000,
                shooterTapTime: 4_800,
                puckSpeedPerMs: 1.3,
                shooterFrequency: 0.7,
                goalieFrequency: 0.55,
                goalFrequency: 0.5,
              },
              claimedResult: 'goal',
            });
          }}
        >
          Тестовый бросок
        </button>
        {props.overlayControls}
        {props.scoreboardAccessory}
        {!props.active && props.inactiveAction ? (
          <button
            type="button"
            onClick={() => {
              props.onInactiveActionStart?.();
              void props.inactiveAction?.();
            }}
          >
            {props.shotButtonLabel}
          </button>
        ) : null}
      </section>
    );
  },
}));

import { BonusGamePlayScreen } from './BonusGamePlayScreen.js';

function attempt(overrides: Partial<BonusGameAttempt> = {}): BonusGameAttempt {
  return {
    id: 'attempt-1',
    game_id: 'game-1',
    game_slug: 'beach',
    game_title: 'Пляж',
    status: 'active',
    state: 'period_active',
    current_period: 2,
    period_started_at: '2026-08-24T10:00:00.000Z',
    period_ends_at: '2026-08-24T10:04:00.000Z',
    break_started_at: null,
    break_ends_at: null,
    goal_window_started_at: null,
    goal_window_ends_at: null,
    closed_at: null,
    shots_taken: 28,
    current_period_shots_taken: 3,
    goals: 18,
    total_points: 0,
    current_goal_streak: 2,
    best_goal_streak: 4,
    preview_required: false,
    current_loadout: null,
    reward_granted: false,
    attempt_seed: 'bonus-seed',
    game_core_version: 1,
    definition_revision: 4,
    server_now: '2026-08-24T10:00:09.000Z',
    rules: {
      game_id: 'game-1',
      slug: 'beach',
      title: 'Пляж',
      skill_code: 'accuracy',
      revision: 4,
      target_goals: 20,
      qualification_rules: { type: 'goals_from_shots', targetGoals: 20, shotsLimit: 50 },
      total_periods: 2,
      break_duration_ms: 30_000,
      use_inventory: false,
      preview_title: 'Первая квалификация',
      preview_story: 'История',
      preview_artwork_url: '/bonus-games/location-cards/beach.webp',
      preview_revision: 1,
      periods: [
        {
          period_number: 1,
          duration_ms: 240_000,
          shots_limit: 25,
          goal_frequency: 0.45,
          goalie_frequency: 0.5,
          shooter_frequency: 0.65,
          puck_speed_per_ms: 1.2,
          goalie_pattern: 'linear',
          goalie_amplitude: 1,
          goal_amplitude: 220,
        },
        {
          period_number: 2,
          duration_ms: 240_000,
          shots_limit: 25,
          goal_frequency: 0.5,
          goalie_frequency: 0.55,
          shooter_frequency: 0.7,
          puck_speed_per_ms: 1.3,
          goalie_pattern: 'sine',
          goalie_amplitude: 0.9,
          goal_amplitude: 200,
        },
      ],
    },
    reward: { coins: 100, stars: 1, experience: 50 },
    arena: {
      id: 'arena-1',
      slug: 'beach',
      title: 'Пляж',
      artwork_url: '/bonus-games/arenas/beach.webp',
      thumbnail_url: '/bonus-games/arenas/beach.webp',
    },
    goalkeeper_ready_url: '/bonus-games/goalkeepers/beach-ready.webp',
    goalkeeper_save_url: '/bonus-games/goalkeepers/beach-save.webp',
    ...overrides,
  };
}

function pendingShot(attemptValue: BonusGameAttempt, receivedAtPerformanceMs = 1_000) {
  return {
    attempt: attemptValue,
    awardedPoints: 0,
    totalPoints: attemptValue.total_points,
    difficultyCode: null,
    counterDirection: false,
    predictedMarksmanship: null,
    scoreDetails: null,
    receivedAtPerformanceMs,
  };
}

function marksmanshipAttempt(overrides: Partial<BonusGameAttempt> = {}): BonusGameAttempt {
  const base = attempt();
  return {
    ...base,
    game_slug: 'marksmanship-1',
    game_title: 'Первый момент',
    current_period: 1,
    shots_taken: 12,
    current_period_shots_taken: 12,
    goals: 7,
    total_points: 2_450,
    rules: {
      ...base.rules,
      slug: 'marksmanship-1',
      title: 'Первый момент',
      skill_code: 'marksmanship',
      target_goals: 0,
      qualification_rules: {
        type: 'points_in_time',
        targetPoints: 4_000,
        activeTimeMs: 90_000,
        scoring: DEFAULT_MARKSMANSHIP_SCORING_RULES,
      },
      total_periods: 1,
      periods: [
        {
          ...base.rules.periods[0]!,
          period_number: 1,
          duration_ms: 90_000,
          shots_limit: null,
        },
      ],
    },
    ...overrides,
  };
}

function enduranceAttempt(overrides: Partial<BonusGameAttempt> = {}): BonusGameAttempt {
  const base = attempt();
  return {
    ...base,
    game_slug: 'endurance-1',
    game_title: 'Выносливость 1',
    current_period: 1,
    period_started_at: '2026-08-24T10:00:00.000Z',
    period_ends_at: '2026-08-24T10:03:00.000Z',
    goal_window_started_at: '2026-08-24T10:00:00.000Z',
    goal_window_ends_at: '2026-08-24T10:00:07.000Z',
    shots_taken: 0,
    current_period_shots_taken: 0,
    goals: 0,
    current_goal_streak: 0,
    best_goal_streak: 0,
    server_now: '2026-08-24T10:00:00.000Z',
    rules: {
      ...base.rules,
      slug: 'endurance-1',
      title: 'Выносливость 1',
      skill_code: 'endurance',
      target_goals: 1,
      qualification_rules: {
        type: 'survive_goal_windows',
        activeTimeMs: 180_000,
        goalWindowMs: 7_000,
      },
      total_periods: 1,
      break_duration_ms: 0,
      periods: [
        {
          ...base.rules.periods[0]!,
          period_number: 1,
          duration_ms: 180_000,
          shots_limit: null,
        },
      ],
    },
    ...overrides,
  } as BonusGameAttempt;
}

function LocationProbe(): JSX.Element {
  const location = useLocation();
  return <div aria-label="location">{`${location.pathname}${location.search}`}</div>;
}

function CatalogProbe({ loadCatalog }: { loadCatalog: () => Promise<string> }): JSX.Element {
  const catalog = useQuery({ queryKey: ['bonus-games'], queryFn: loadCatalog });
  return <main>{catalog.data ?? 'Загружаем каталог'}</main>;
}

function renderScreen(
  path = '/bonus-games/game-1/play?attempt=attempt-1',
  options: { queryClient?: QueryClient; loadCatalog?: () => Promise<string> } = {},
) {
  const queryClient =
    options.queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  const loadCatalog = options.loadCatalog ?? vi.fn(async () => 'Каталог бонусных игр');
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/bonus-games/:gameId/play" element={<BonusGamePlayScreen />} />
            <Route path="/bonus-games" element={<CatalogProbe loadCatalog={loadCatalog} />} />
          </Routes>
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

function setStore(overrides: Partial<ReturnType<typeof useBonusGameStore.getState>> = {}): void {
  useBonusGameStore.setState({
    attempt: attempt(),
    loading: false,
    error: null,
    errorCode: null,
    errorHandledByAmateurToast: false,
    inFlight: false,
    needsReconcile: false,
    requestEpoch: 0,
    receivedAtPerformanceMs: 1_000,
    pendingShot: null,
    loadCurrent: vi.fn(async () => null),
    loadAttempt: vi.fn(async () => null),
    applyState: vi.fn(),
    applyPendingShot: vi.fn(() => null),
    optimisticAddShot: vi.fn(),
    startPeriod: vi.fn(async () => null),
    acknowledgePreview: vi.fn(async () => null),
    submitShot: vi.fn(async () => null),
    abandon: vi.fn(async () => null),
    refresh: vi.fn(async () => null),
    canSubmitShot: vi.fn(() => true),
    ...overrides,
  });
}

function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve: (value: T) => resolve?.(value) };
}

describe('BonusGamePlayScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
    setStore();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders an explicit loading state', () => {
    setStore({ attempt: null, loading: true });
    renderScreen();

    expect(screen.getByRole('status')).toHaveTextContent('Загружаем бонусную игру…');
  });

  it.each(['speed', 'accuracy', 'marksmanship', 'endurance', 'rhythm', 'challenge'] as const)(
    'restricts purchased appearance for %s games', skill => {
      const current = attempt();
      setStore({ attempt: { ...current, rules: { ...current.rules, skill_code: skill } } });
      renderScreen();
      const props = playViewProbe.mock.lastCall?.[0] as Record<string, unknown>;
      expect(props.cosmeticAppearanceMode).toBe(skill === 'challenge' ? 'none' : 'player-only');
      expect(props.longCourtBackground).toBe('/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1');
      expect(props.goalieOptions).toMatchObject({
        idleSpriteUrl: '/bonus-games/goalkeepers/beach-ready.webp?v=20261001-nhl-city-tours-v1',
        saveSpriteUrl: '/bonus-games/goalkeepers/beach-save.webp?v=20261001-nhl-city-tours-v1',
      });
      expect(props.playerOptions).toBeUndefined();
    },
  );

  it.each([
    ['speed', 150, 1316.7, 'goal'],
    ['accuracy', 150, 303.8, 'goal'],
    ['endurance', 150, 1316.7, 'goal'],
    ['rhythm', 150, 303.8, 'goal'],
    ['marksmanship', 150, 2253.4, 'goal'],
    ['marksmanship', 150, 568.6, 'goal'],
    ['speed', 149, 1316.7, 'save'],
    ['accuracy', 149, 303.8, 'miss'],
  ] as const)('bonus gear in %s v%i at %f ms resolves as %s', async (skill, version, tapTime, expected) => {
    const skater = classicSkater({ levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 }, { stick: 3, skates: 3 });
    const base = skill === 'marksmanship' ? marksmanshipAttempt() : attempt();
    const submitShot = vi.fn(async () => null);
    setStore({ submitShot, attempt: {
      ...base, game_core_version: version, current_period_shots_taken: 0,
      career: { player: { fatigue: 0 }, skater, lastTapMs: null },
      rules: {
        ...base.rules, skill_code: skill, use_inventory: true,
        qualification_rules: skill === 'marksmanship' ? {
          type: 'points_in_time', activeTimeMs: 90_000, targetPoints: 4_000,
          scoring: DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
        } : base.rules.qualification_rules,
      },
    } });
    renderScreen();
    const props = playViewProbe.mock.lastCall?.[0];
    expect(props.iceFatigue).toEqual({ skater });
    const input = {
      tapTime, shooterTapTime: tapTime, shooterMotionTime: tapTime,
      shooterFrequency: props.speedOverrides.shooterFreq, puckSpeedPerMs: props.speedOverrides.puckSpeed,
    };
    const seed = deriveShotSeed(base.attempt_seed, base.current_period, 1);
    const phaseOffsets = getSessionPhaseOffsets(base.attempt_seed);
    const { goalieConfig, stickEffects } = props;
    const result = resolvePerspectiveCourtShot(input, goalieConfig, seed, 1, stickEffects, phaseOffsets);
    expect(result.type).toBe(expected);
    if (skill === 'marksmanship') {
      props.onShotResolved({ input, goalieConfig, seed, shotIndex: 1, phaseOffsets, stickEffects, result });
      await act(async () => { await props.submitShot({ input, claimedResult: expected, shotIndex: 1 }); });
      expect(submitShot).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        predictedMarksmanship: expect.objectContaining({ result: expect.objectContaining({ type: expected }), opportunity: 'scored' }),
      }));
    }
  });

  it.each(['speed', 'accuracy', 'marksmanship', 'endurance', 'rhythm'] as const)(
    'career bonus %s resumes a personal pause with the task goalie', skill => {
      const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
      const skater = classicSkater({ levels: [0, 100, 0], forms: [100, 100, 100], fatigue: 0 }, {});
      setStore({ attempt: attempt({
        rules: { ...attempt().rules, skill_code: skill },
        server_now: '2026-08-24T10:00:01.900Z',
        current_period_shots_taken: 1,
        career: { player: { fatigue: 0 }, skater, lastTapMs: 1000 },
      }), receivedAtPerformanceMs: 1000 });
      renderScreen();
      const props = playViewProbe.mock.lastCall?.[0];
      expect(props.speedOverrides).toEqual({ goalFreq: 0.5, goalieFreq: 0.55, shooterFreq: 0.65, puckSpeed: 0.7 });
      expect(props.goalieConfig.pattern).toBe('sine');
      expect(props.shotResultPauseMs).toBe(700);
      expect(props.initialFlightRemainingMs).toBe(0);
      expect(props.initialShooterElapsedMs).toBeCloseTo(1000);
      expect(props.initialSceneElapsedMs).toBeCloseTo(1000 + 520 / 0.7);
      expect(props.duelCondition(18000, {}, undefined, 18000).canShoot).toBe(false);
      expect(props.shooterMotionTime(9000, [], 8000)).toBeCloseTo(7850);
      expect(props.canStartAction()).toBe(false);
      expect(props.sceneTimeScale(0)).toBe(0);
      now.mockReturnValue(1600);
      expect(props.canStartAction()).toBe(true);
      expect(props.sceneTimeScale(0)).toBe(1);
    },
  );

  it('passes the unrounded remaining flight to the loop on a bonus shot acknowledgement', () => {
    const skater = classicSkater({ levels: [0, 100, 0], forms: [100, 100, 100], fatigue: 0 }, {});
    setStore({ attempt: attempt({
      server_now: '2026-08-24T10:00:01.100Z',
      current_period_shots_taken: 1,
      career: { player: { fatigue: 0 }, skater, lastTapMs: 1000 },
    }) });
    renderScreen();
    const props = playViewProbe.mock.lastCall?.[0];
    expect(props.initialFlightRemainingMs).toBeCloseTo(520 / 0.7 - 100, 8);
    expect(props.initialShooterElapsedMs).toBeCloseTo(1000);
  });

  it.each([-300000, 300000])('passes server-clock deadlines despite a %i ms device offset', (offset) => {
    const active = enduranceAttempt();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(active.server_now) + offset);
    vi.spyOn(performance, 'now').mockReturnValue(1500);
    setStore({attempt: active, receivedAtPerformanceMs: 1000});
    renderScreen();
    const props = playViewProbe.mock.lastCall?.[0] as Record<string, unknown>;
    expect(props.periodEndsAt).toBe(Date.parse(active.period_ends_at!));
    expect(props.scoreboardEndsAt).toBe(Date.parse(active.period_ends_at!));
  });

  it('renders the endurance timer below the scoreboard and removes the in-rink notice', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    setStore({ attempt: enduranceAttempt(), receivedAtPerformanceMs: 1_000 });

    renderScreen();

    const props = playViewProbe.mock.lastCall?.[0] as {
      scoreboardModel: (counters: { goals: number; shots: number }) => GameScoreboardModel;
      scoreboardNotice?: string;
      scoreboardAccessory?: ReactNode;
      overlayControls?: JSX.Element;
      statusNotice?: string;
      statusNoticeTone?: 'success' | 'warning' | 'error';
      inlineResultNotice?: boolean;
      waitForShotResponseBeforeResultClose?: boolean;
    };
    expect(props.scoreboardModel({ goals: 0, shots: 0 }).rows[0]?.metrics).toEqual([
      expect.objectContaining({ label: 'ПЕРИОД', value: '1/1' }),
      expect.objectContaining({ label: 'ГОЛЫ', value: '0' }),
      expect.objectContaining({ label: 'БРОСКИ', value: '0' }),
      expect.objectContaining({ label: 'ВРЕМЯ', value: '03:00', tone: 'timer' }),
    ]);
    expect(props.scoreboardNotice).toBeUndefined();
    expect(props.overlayControls).toBeUndefined();
    expect(props.statusNotice).toBeUndefined();
    expect(props.statusNoticeTone).toBeUndefined();
    expect(props.scoreboardAccessory).toBeDefined();
    const goalTimer = screen.getByLabelText('До обязательного гола');
    expect(goalTimer).toHaveTextContent('ТАЙМЕР7,0');
    expect(goalTimer).toHaveClass('game-scoreboard', 'game-scoreboard--stable-surface');
    expect(screen.getByText('ТАЙМЕР')).toHaveClass('game-scoreboard__label');
    expect(screen.getByText('7,0')).toHaveClass('bonus-game-endurance-timer__value');
    expect(goalTimer).toHaveClass('bonus-game-endurance-timer--warning');
    expect(props.waitForShotResponseBeforeResultClose).toBeUndefined();
    expect(props.inlineResultNotice).toBeUndefined();
    expect(document.querySelector('.bonus-game-endurance-hud')).toBeNull();
  });

  it('uses the city goalkeeper visuals from an endurance attempt snapshot', () => {
    setStore({
      attempt: enduranceAttempt({
        goalkeeper_ready_url: '/bonus-games/hockey-cities/goalkeepers/astana-ready.webp',
        goalkeeper_save_url: '/bonus-games/hockey-cities/goalkeepers/astana-save.webp',
      }),
      receivedAtPerformanceMs: 1_000,
    });

    renderScreen();

    const props = playViewProbe.mock.lastCall?.[0] as Record<string, unknown>;
    expect(props).toMatchObject({
      goalieOptions: {
        idleSpriteUrl:
          '/bonus-games/hockey-cities/goalkeepers/astana-ready.webp?v=20261001-nhl-city-tours-v1',
        saveSpriteUrl:
          '/bonus-games/hockey-cities/goalkeepers/astana-save.webp?v=20261001-nhl-city-tours-v1',
        idleSizeScale: 1.22,
        saveSizeScale: 0.96,
      },
      preloadAssets: [
        '/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/hockey-cities/goalkeepers/astana-ready.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/hockey-cities/goalkeepers/astana-save.webp?v=20261001-nhl-city-tours-v1',
      ],
    });
  });

  it('uses the city goalkeeper visuals from a marksmanship attempt snapshot', () => {
    setStore({
      attempt: marksmanshipAttempt({
        goalkeeper_ready_url: '/bonus-games/hockey-cities/goalkeepers/minsk-ready.webp',
        goalkeeper_save_url: '/bonus-games/hockey-cities/goalkeepers/minsk-save.webp',
      }),
    });

    renderScreen();

    const props = playViewProbe.mock.lastCall?.[0] as Record<string, unknown>;
    expect(props).toMatchObject({
      goalieOptions: {
        idleSpriteUrl:
          '/bonus-games/hockey-cities/goalkeepers/minsk-ready.webp?v=20261001-nhl-city-tours-v1',
        saveSpriteUrl:
          '/bonus-games/hockey-cities/goalkeepers/minsk-save.webp?v=20261001-nhl-city-tours-v1',
      },
      preloadAssets: [
        '/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/hockey-cities/goalkeepers/minsk-ready.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/hockey-cities/goalkeepers/minsk-save.webp?v=20261001-nhl-city-tours-v1',
      ],
    });
  });

  it('keeps the endurance timer hidden until the player starts the period', () => {
    const startPeriod = vi.fn(() => new Promise<BonusGameAttempt | null>(() => undefined));
    setStore({
      attempt: enduranceAttempt({
        state: 'idle',
        current_period: 0,
        period_started_at: null,
        period_ends_at: null,
        goal_window_started_at: null,
        goal_window_ends_at: null,
      }),
      startPeriod,
    });

    renderScreen();

    expect(screen.queryByLabelText('До обязательного гола')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));

    expect(screen.getByLabelText('До обязательного гола')).toHaveTextContent('7,0');
  });

  it.each([
    ['green above ten seconds', '2026-08-24T10:00:12.000Z', 'success'],
    ['yellow from ten to over four seconds', '2026-08-24T10:00:04.100Z', 'warning'],
    ['red for the final four seconds', '2026-08-24T10:00:04.000Z', 'danger'],
  ] as const)('sets the endurance timer %s', (_, goalWindowEndsAt, expectedTone) => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    setStore({
      attempt: enduranceAttempt({ goal_window_ends_at: goalWindowEndsAt }),
      receivedAtPerformanceMs: 1_000,
    });

    renderScreen();

    expect(screen.getByLabelText('До обязательного гола')).toHaveClass(
      `bonus-game-endurance-timer--${expectedTone}`,
    );
  });

  it('turns the goal deadline red for the final three seconds', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    );
    setStore({
      attempt: enduranceAttempt({
        goal_window_ends_at: '2026-08-24T10:00:02.000Z',
      }),
      receivedAtPerformanceMs: 1_000,
    });

    renderScreen();

    expect(screen.getByLabelText('До обязательного гола')).toHaveTextContent('2,0');
    expect(screen.getByLabelText('До обязательного гола')).toHaveClass(
      'bonus-game-endurance-timer--danger',
    );
  });

  it('freezes only the goal timer while the shot-result modal is visible', async () => {
    vi.useFakeTimers();
    let performanceNow = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => performanceNow);
    setStore({ attempt: enduranceAttempt(), receivedAtPerformanceMs: 1_000 });

    renderScreen();
    const initialProps = playViewProbe.mock.lastCall?.[0] as {
      onResultVisibilityChange: (visible: boolean) => void;
    };
    act(() => initialProps.onResultVisibilityChange(true));

    performanceNow = 2_000;
    await act(async () => vi.advanceTimersByTimeAsync(1_000));

    expect(screen.getByLabelText('До обязательного гола')).toHaveTextContent('7,0');
  });

  it.each([
    ['goal', '2026-08-24T10:03:00.000Z', '2026-08-24T10:00:00.100Z'],
    ['total', '2026-08-24T10:00:00.100Z', '2026-08-24T10:00:07.000Z'],
  ] as const)(
    'requests authoritative detail when the %s deadline arrives',
    async (_, periodEnd, goalEnd) => {
      vi.useFakeTimers();
      let performanceNow = 1_000;
      vi.spyOn(performance, 'now').mockImplementation(() => performanceNow);
      const loadAttempt = vi.fn(async () => enduranceAttempt());
      setStore({
        attempt: enduranceAttempt({
          period_ends_at: periodEnd,
          goal_window_ends_at: goalEnd,
        }),
        receivedAtPerformanceMs: 1_000,
        loadAttempt,
      });
      renderScreen();
      loadAttempt.mockClear();

      performanceNow = 1_100;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(loadAttempt).toHaveBeenCalledTimes(1);
      expect(loadAttempt).toHaveBeenCalledWith('attempt-1');
    },
  );

  it.each(['animation', 'fallback', 'lost response', 'extended window'] as const)(
    'checks the endurance deadline after %s without a reconnect',
    async (mode) => {
      vi.useFakeTimers();
      let now = 1_000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const advance = async (ms: number) => {
        now += ms;
        await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      };
      const extended = mode === 'extended window';
      // A miss just before the siren keeps both deadlines. A goal can replace an expiring window.
      const tapMs = extended ? 173_900 : 179_900;
      const at = (offset: number) => new Date(Date.parse('2026-08-24T10:00:00Z') + tapMs + offset).toISOString();
      const initial = enduranceAttempt({
        server_now: at(0),
        goal_window_started_at: at(-6_854),
        goal_window_ends_at: at(146),
        shots_taken: 22, current_period_shots_taken: 22, goals: 22,
      });
      const accepted = {
        ...initial, shots_taken: 23, current_period_shots_taken: 23,
        server_now: at(20),
        ...(extended ? {
          goals: 23, goal_window_started_at: at(1_416),
          goal_window_ends_at: at(8_416),
        } : {}),
      };
      const final = {
        ...accepted, status: 'completed' as const, state: 'closed' as const, reward_granted: true,
        server_now: at(extended ? 6_200 : 2_000), closed_at: initial.period_ends_at, period_ends_at: null,
        goal_window_started_at: null, goal_window_ends_at: null,
      };
      const get = vi.spyOn(bonusApi, 'fetchBonusAttempt')
        .mockResolvedValueOnce({ attempt: initial }).mockResolvedValue({ attempt: final });
      const post = vi.spyOn(bonusApi, 'submitBonusShot');
      const result = extended ? 'goal' : 'miss';
      if (mode === 'lost response') post.mockImplementationOnce(() => new Promise(() => {}));
      else post.mockResolvedValueOnce({
        server_result: result, attempt: accepted, awarded_points: 0, total_points: 0,
        difficulty_code: null, counter_direction: false, reward_granted: false,
        balances: { coins: 20, stars: 5, experience: 10 },
      });

      // Exercise the real read lock and the deferred shot, mocking only the rink and transport.
      useBonusGameStore.setState({
        ...useBonusGameStore.getInitialState(), attempt: initial, receivedAtPerformanceMs: now,
      }, true);
      await act(async () => { renderScreen(); });
      expect(get).toHaveBeenCalledTimes(1);
      get.mockClear();
      const rink = playViewProbe.mock.lastCall![0];
      await act(async () => {
        rink.optimisticAddShot(result);
        void rink.submitShot({
          shotIndex: 23, input: { tapTime: tapMs - 22_000, shooterTapTime: tapMs - 22 * 1_416 }, claimedResult: result,
        });
      });
      await advance(416);
      expect(get).not.toHaveBeenCalled();
      expect(useBonusGameStore.getState().inFlight).toBe(true);
      if (mode === 'animation' || extended) {
        act(() => rink.onResultVisibilityChange(true));
        await advance(1_000);
        expect(get).not.toHaveBeenCalled();
        act(() => {
          rink.applyResolvedState(accepted);
          rink.onResultVisibilityChange(false);
        });
      }
      if (extended) {
        await advance(4_000);
        expect(get).not.toHaveBeenCalled();
        expect(useBonusGameStore.getState().attempt?.status).toBe('active');
      }
      await advance(2_000);
      // A lost POST response is reconciled first, then its result uses the fallback timer.
      if (mode === 'lost response') await advance(2_000);
      expect(useBonusGameStore.getState().pendingShot).toBeNull();
      expect(screen.getByRole('dialog')).toHaveTextContent('Награда за первое прохождение');
      await advance(32_000);
      expect(post).toHaveBeenCalledTimes(1);
      expect(get).toHaveBeenCalledTimes(1);
      expect(useBonusGameStore.getState().attempt?.status).toBe('completed');
    },
  );

  it('reconciles an active endurance attempt when connectivity returns or the page becomes visible', () => {
    const loadAttempt = vi.fn(async () => enduranceAttempt());
    setStore({ attempt: enduranceAttempt(), loadAttempt });
    renderScreen();
    loadAttempt.mockClear();

    window.dispatchEvent(new Event('online'));
    expect(loadAttempt).toHaveBeenCalledWith('attempt-1');

    loadAttempt.mockClear();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(loadAttempt).toHaveBeenCalledWith('attempt-1');

    act(() => {
      useBonusGameStore.setState({
        attempt: enduranceAttempt({
          status: 'failed',
          state: 'closed',
          period_started_at: null,
          period_ends_at: null,
          goal_window_started_at: null,
          goal_window_ends_at: null,
          closed_at: '2026-08-24T10:00:07.000Z',
        }),
      });
    });
    loadAttempt.mockClear();
    window.dispatchEvent(new Event('online'));
    expect(loadAttempt).not.toHaveBeenCalled();
  });

  it.each([
    ['failed', false, 'Не успел забить', ['Продержался01:05', 'В среднем на гол16,25 сек'], ['Броски7', 'Голы4', 'Попадания57%']],
    ['completed', true, 'Награда за первое прохождение', ['Время03:00', 'В среднем на гол15,00 сек'], ['Броски18', 'Голы12', 'Попадания67%']],
  ] as const)(
    'renders endurance %s copy and two-row performance metrics',
    (status, rewardGranted, copy, firstRowMetrics, secondRowMetrics) => {
      setStore({
        attempt: enduranceAttempt({
          status,
          state: 'closed',
          period_ends_at: null,
          goal_window_started_at: null,
          goal_window_ends_at: null,
          closed_at: status === 'failed' ? '2026-08-24T10:01:05.000Z' : '2026-08-24T10:03:00.000Z',
          goals: status === 'failed' ? 4 : 12,
          shots_taken: status === 'failed' ? 7 : 18,
          reward_granted: rewardGranted,
        }),
      });

      renderScreen();

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent(copy);
      const rows = dialog.querySelectorAll('.bonus-game-result-metrics');
      expect(rows).toHaveLength(2);
      expect(Array.from(rows[0]?.children ?? [], (card) => card.textContent)).toEqual(firstRowMetrics);
      expect(Array.from(rows[1]?.children ?? [], (card) => card.textContent)).toEqual(secondRowMetrics);
    },
  );

  it('picks career items for a single bonus period without a dropdown',async()=>{
    const base=attempt();
    const startPeriod=vi.fn(async()=>null);
    setStore({attempt:{...base,state:'idle',current_period:0,period_started_at:null,
      career:{player:{fatigue:12}},rules:{...base.rules,use_inventory:true}},startPeriod});
    const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
    client.setQueryData(['inventory','me'],{preferences:{replacementRules:{},nutritionFor:'both'},equipped:{},
      items:{stick:[{id:'stick',title:'Тестовая клюшка',kind:'stick',rarity:'common',chargesAvailable:5,chargesPerPurchase:10,resourceUnit:'shot'}],skates:[],nutrition:[]}});
    renderScreen(undefined,{queryClient:client});
    fireEvent.click(screen.getByText('НАЧАТЬ'));
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(await screen.findByRole('button',{name:'Клюшка · ∞'}));
    expect(screen.getByText('На этот период')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Тестовая клюшка'));
    fireEvent.click(screen.getByText('Начать период'));
    expect(startPeriod).toHaveBeenCalledWith({stick:'stick'});
  });

  it('shows only server-confirmed skill gains on a failed endurance attempt',()=>{
    setStore({attempt:enduranceAttempt({status:'failed',state:'closed',closed_at:'2026-08-24T10:01:05.000Z',
      career:{player:{fatigue:12},gainedUnits:[0,0,450],gainedLevels:[0,0,0.75]}})});
    renderScreen();
    expect(screen.getByLabelText('Прогресс хоккеиста')).toHaveTextContent('Выносливость+0,75');
  });

  it('shows a single unit of progress near the level cap without rounding to zero', () => {
    setStore({attempt:enduranceAttempt({status:'failed',state:'closed',closed_at:'2026-08-24T10:01:05.000Z',
      career:{player:{fatigue:12},gainedUnits:[0,0,1],gainedLevels:[0,0,0.00010016]}})});
    renderScreen();
    expect(screen.getByLabelText('Прогресс хоккеиста')).toHaveTextContent('Выносливость+0,0001');
  });

  it('labels legacy development points when the original level is unknown',async()=>{
    setStore({attempt:enduranceAttempt({status:'failed',state:'closed',closed_at:'2026-08-24T10:01:05.000Z',
      career:{player:{fatigue:12},gainedUnits:[0,0,450]}})});
    renderScreen();
    expect(screen.getByLabelText('Прогресс хоккеиста')).toHaveTextContent('Выносливость+1,5');
    expect(within(screen.getByRole('dialog')).getByLabelText('Прогресс хоккеиста')).toHaveTextContent('Очки развития');
  });

  it('keeps the last authoritative survived time when the terminal DTO clears period timestamps', async () => {
    vi.useFakeTimers();
    let performanceNow = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => performanceNow);
    setStore({
      attempt: enduranceAttempt({
        goal_window_ends_at: '2026-08-24T10:02:00.000Z',
      }),
      receivedAtPerformanceMs: 1_000,
    });
    renderScreen();

    performanceNow = 66_000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    act(() => {
      useBonusGameStore.setState({
        attempt: enduranceAttempt({
          status: 'failed',
          state: 'closed',
          period_started_at: null,
          period_ends_at: null,
          goal_window_started_at: null,
          goal_window_ends_at: null,
          closed_at: '2026-08-24T10:01:05.000Z',
          goals: 4,
        }),
      });
    });

    expect(screen.getByRole('dialog')).toHaveTextContent('Продержался01:05');
  });

  it('restores a preview-pending attempt directly on the rink and acknowledges it silently', async () => {
    const acknowledgePreview = vi.fn(async () => attempt({ preview_required: false }));
    setStore({
      attempt: attempt({
        state: 'idle',
        current_period: 0,
        period_started_at: null,
        period_ends_at: null,
        shots_taken: 0,
        current_period_shots_taken: 0,
        goals: 0,
        current_goal_streak: 0,
        best_goal_streak: 0,
        preview_required: true,
      }),
      acknowledgePreview,
    });

    renderScreen();

    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(acknowledgePreview).toHaveBeenCalledWith(false));
  });

  it('shows the idle period on the rink and starts it through the primary button', () => {
    const startPeriod = vi.fn(async () => attempt());
    setStore({
      attempt: attempt({
        state: 'idle',
        current_period: 0,
        period_started_at: null,
        period_ends_at: null,
        current_period_shots_taken: 0,
      }),
      startPeriod,
    });
    renderScreen();

    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    expect(screen.queryByText('Цель: 20 голов. Текущий результат: 18.')).not.toBeInTheDocument();

    const props = playViewProbe.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(props).toMatchObject({
      active: false,
      suppressedByModal: false,
      showIceCar: false,
      periodNumber: 1,
      timer: '04:00',
      shotButtonLabel: 'НАЧАТЬ',
      entranceBeforeInactiveAction: true,
      goalsOnlyWhileInactive: true,
    });
    expect(props).not.toHaveProperty('continuousClockDuringResult');
    expect(props).not.toHaveProperty('freezeRenderingDuringResult');

    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));

    expect(startPeriod).toHaveBeenCalledTimes(1);
  });

  it('adapts the snapshotted rule, neutral stick, exact media and authoritative clocks', () => {
    renderScreen();

    expect(screen.getByTestId('bonus-rink-background')).toHaveAttribute(
      'src',
      '/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1',
    );
    const props = playViewProbe.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(props).toMatchObject({
      goalieId: null,
      periodNumber: 2,
      shots: 28,
      goals: 18,
      shotsTotal: 50,
      stickEffects: STICK_NEUTRAL,
      longCourtBackground: '/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1',
      initialSceneElapsedMs: 6_000,
      initialShooterElapsedMs: 4_800,
      goalieOptions: {
        idleSpriteUrl: '/bonus-games/goalkeepers/beach-ready.webp?v=20261001-nhl-city-tours-v1',
        saveSpriteUrl: '/bonus-games/goalkeepers/beach-save.webp?v=20261001-nhl-city-tours-v1',
        visualYScale: 0.72,
        visualYOffset: 62,
        visualXScale: 0.9,
        sizeScale: 1.134,
        idleSizeScale: 1.22,
        saveSizeScale: 0.96,
        saveVisualYOffset: 10,
      },
      goalieConfig: {
        id: 'bonus:beach:p2',
        pattern: 'sine',
        amplitude: 0.9,
        frequency: 0.55,
        goalAmplitude: 200,
        goalFrequency: 0.5,
      },
      preloadAssets: [
        '/bonus-games/arenas/beach.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/goalkeepers/beach-ready.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/goalkeepers/beach-save.webp?v=20261001-nhl-city-tours-v1',
      ],
    });
    expect(props).not.toHaveProperty('rinkAspectRatio');
    expect(props).not.toHaveProperty('gameLayerStyle');
  });

  it('renders marksmanship points and replaces the local goal preview with server scoring', async () => {
    const authoritative = marksmanshipAttempt({ total_points: 2_605 });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const,
      awardedPoints: 258,
      totalPoints: 2_605,
      difficultyCode: 'very_narrow' as const,
      counterDirection: false,
      scoreDetails: {
        version: 2 as const,
        windowDurationMs: 80,
        difficultyCode: 'narrow' as const,
        counterDirection: true,
        opportunity: 'scored' as const,
        timingErrorMs: 0,
        geometry: {
          boardSide: false,
          closeToGoalie: false,
          counterDirection: true,
          behindGoalie: false,
        },
        series: { type: 'double' as const, index: 2 as const, multiplier: 1.7, passId: 4 },
        situationBonus: 20,
        seriesBonus: 98,
      },
      predictedMarksmanship: null,
      attempt: authoritative,
      rewardGranted: false,
    }));
    setStore({ attempt: marksmanshipAttempt(), submitShot });
    renderScreen();

    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      scoreboardNotice?: string;
      onShotResolved?: (context: {
        input: ShotInput;
        goalieConfig: GoalieConfig;
        seed: string;
        shotIndex: number;
        phaseOffsets: SessionPhaseOffsets;
        result: ShotResult;
      }) => unknown;
      submitShot: (args: {
        shotIndex: number;
        input: ShotInput;
        claimedResult: 'goal';
      }) => Promise<unknown>;
    };
    expect(props.scoreboardNotice).toBeUndefined();
    const marksmanshipBoard = (playViewProbe.mock.calls.at(-1)?.[0] as {
      scoreboardModel: (counters: { goals: number; shots: number; timer: string }) => GameScoreboardModel;
    }).scoreboardModel({ goals: 2, shots: 5, timer: '00:13' });
    expect(marksmanshipBoard.notice).toBeUndefined();
    expect(marksmanshipBoard.rows[0]?.metrics).toEqual([
      { id: 'period', label: 'ПЕРИОД', value: '1/1' },
      { id: 'points', label: 'ОЧКИ', value: '2 450' },
      { id: 'target', label: 'НУЖНО', value: '4 000' },
      { id: 'time', label: 'ВРЕМЯ', value: '00:13', tone: 'timer' },
    ]);

    const input = {
      tapTime: 590,
      shooterTapTime: 590,
      puckSpeedPerMs: 1.25,
      shooterFrequency: 0.75,
      goalieFrequency: 0.6,
      goalFrequency: 0.5,
    };
    const localPresentation = props.onShotResolved?.({
      input,
      goalieConfig: {
        id: 'marksmanship-test',
        name: 'Test',
        pattern: 'linear',
        hp: 1,
        baseReward: 0,
        firstClearBonus: 0,
        speed: 0,
        amplitude: 1,
        frequency: 0.6,
        goalAmplitude: 220,
        goalFrequency: 0.5,
      },
      seed: 'marksmanship-fixture',
      shotIndex: 1,
      phaseOffsets: { goalie: 0, goal: 0, shooter: 0 },
      result: { type: 'goal', hitPoint: { x: 286, y: 80 } },
    });

    expect(localPresentation).toBeNull();

    let authoritativePresentation: unknown;
    await act(async () => {
      authoritativePresentation = await props.submitShot({
        shotIndex: 1,
        input,
        claimedResult: 'goal',
      });
    });

    expect(submitShot).toHaveBeenCalledWith(
      expect.objectContaining({ claimed_shot_index: 1 }),
      expect.objectContaining({
        deferApply: true,
        predictedMarksmanship: expect.objectContaining({
          awardedPoints: 220,
          opportunity: 'scored',
          difficultyCode: 'very_narrow',
          counterDirection: true,
        }),
      }),
    );
    expect(authoritativePresentation).toMatchObject({
      resultPresentation: null,
    });
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
    const resultVisibility = (playViewProbe.mock.calls.at(-1)?.[0] as {
      onResultVisibilityChange: (visible: boolean) => void;
    }).onResultVisibilityChange;
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(240);
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(480);
    vi.useFakeTimers();
    act(() => resultVisibility(true));
    const scoreNotice = screen.getByRole('status', { name: 'Очки за бросок' });
    expect(within(scoreNotice).getByText('+140')).toBeInTheDocument();
    expect(within(scoreNotice).getByText('Узкое окно')).toBeInTheDocument();
    expect(within(scoreNotice).getByText('+98')).toBeInTheDocument();
    expect(within(scoreNotice).getByText('Два за секунду')).toBeInTheDocument();
    const breakdown = scoreNotice.querySelector('.bonus-game-marksmanship-score__inner');
    expect(breakdown).toHaveStyle({
      '--marksmanship-label-size': `${8 * (235 / 480)}px`,
      '--marksmanship-value-size': `${18 * (235 / 480)}px`,
    });
    act(() => vi.advanceTimersByTime(1_999));
    expect(screen.getByRole('status', { name: 'Очки за бросок' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
  });

  it('shows one authoritative V3 reason only when the goal result becomes visible', async () => {
    const original = marksmanshipAttempt();
    const v3Attempt = marksmanshipAttempt({
      total_points: 4,
      rules: {
        ...original.rules,
        qualification_rules: {
          type: 'points_in_time', targetPoints: 25, activeTimeMs: 30_000,
          scoring: DEFAULT_MARKSMANSHIP_V3_SCORING_RULES,
        },
      },
    });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const, awardedPoints: 4, totalPoints: 4,
      difficultyCode: 'instant' as const, counterDirection: true,
      scoreDetails: {
        version: 3 as const, windowDurationMs: 60, difficultyCode: 'instant' as const,
        counterDirection: true, opportunity: 'scored' as const, timingErrorMs: 0,
        geometry: {
          boardSide: false, boardSideLocation: null, goalieNearGoal: true,
          closeToGoalie: true, counterDirection: true, behindGoalie: true,
        },
        category: 4 as const, reason: 'close_counter_direction' as const,
      },
      predictedMarksmanship: null, attempt: v3Attempt, rewardGranted: false,
    }));
    setStore({ attempt: v3Attempt, submitShot });
    renderScreen();
    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      submitShot: (args: { shotIndex: number; input: ShotInput; claimedResult: 'goal' }) => Promise<unknown>;
      onResultVisibilityChange: (visible: boolean) => void;
    };
    await act(async () => {
      await props.submitShot({
        shotIndex: 1, claimedResult: 'goal',
        input: {
          tapTime: 11_060, shooterTapTime: 11_060, puckSpeedPerMs: 1.25,
          shooterFrequency: 0.75, goalieFrequency: 0.6, goalFrequency: 0.5,
        },
      });
    });
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(240);
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(480);
    vi.useFakeTimers();
    act(() => props.onResultVisibilityChange(true));
    const notice = screen.getByRole('status', { name: 'Очки за бросок' });
    expect(within(notice).getByText('Рядом с уходящим вратарём')).toBeInTheDocument();
    expect(within(notice).getByText('+4')).toBeInTheDocument();
    expect(notice.querySelectorAll('.bonus-game-marksmanship-score__part')).toHaveLength(1);
    expect(notice.querySelector('.bonus-game-marksmanship-score__inner')).toHaveStyle({
      '--marksmanship-label-size': `${8 * (237 / 480)}px`,
      '--marksmanship-value-size': `${18 * (237 / 480)}px`,
    });
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
  });

  it('shows one authoritative V4 technique in tenths only with the visible goal', async () => {
    const original = marksmanshipAttempt();
    const v4Attempt = marksmanshipAttempt({
      total_points: 13,
      rules: {
        ...original.rules,
        qualification_rules: {
          type: 'points_in_time', targetPoints: 25, activeTimeMs: 30_000,
          scoring: DEFAULT_MARKSMANSHIP_V4_SCORING_RULES,
        },
      },
    });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const, awardedPoints: 13, totalPoints: 13,
      difficultyCode: null, counterDirection: true,
      scoreDetails: {
        version: 4 as const, windowDurationMs: 80, difficultyCode: null,
        counterDirection: true, opportunity: 'scored' as const, timingErrorMs: 0,
        geometry: { boardSide: false, closeToGoalie: false, counterDirection: true, behindGoalie: false },
        measurements: { goalieGap: 100, postGap: 30, goalieOverlapsGoal: false,
          shooterDirection: 1, goalDirection: -1, goalieTravel: 0,
          goalieAtTapCoversPuck: false, goalOffset: 0, maxGoalOffset: 220, goaliePosition: 286 },
        technique: 'counter_direction' as const,
        availableTechniques: ['counter_direction', 'ordinary'] as const,
        pointsTenths: 13, result: 'goal' as const,
      },
      predictedMarksmanship: null, attempt: v4Attempt, rewardGranted: false,
    }));
    setStore({ attempt: v4Attempt, submitShot });
    renderScreen();
    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      submitShot: (args: { shotIndex: number; input: ShotInput; claimedResult: 'goal' }) => Promise<unknown>;
      onResultVisibilityChange: (visible: boolean) => void;
      scoreboardModel: (counters: { goals: number; shots: number; timer: string }) => GameScoreboardModel;
    };
    expect(props.scoreboardModel({ goals: 1, shots: 1, timer: '00:15' }).rows[0]?.metrics).toContainEqual(
      { id: 'points', label: 'ОЧКИ', value: '1,3' },
    );
    expect(props.scoreboardModel({ goals: 1, shots: 1, timer: '00:15' }).rows[0]?.metrics).toContainEqual(
      { id: 'target', label: 'НУЖНО', value: '2,5' },
    );
    await act(async () => {
      await props.submitShot({ shotIndex: 1, claimedResult: 'goal', input: {
        tapTime: 11_060, shooterTapTime: 11_060, puckSpeedPerMs: 1.25,
        shooterFrequency: 0.75, goalieFrequency: 0.6, goalFrequency: 0.5,
      } });
    });
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
    vi.useFakeTimers();
    act(() => props.onResultVisibilityChange(true));
    const notice = screen.getByRole('status', { name: 'Очки за бросок' });
    expect(within(notice).getByText('Противоход')).toBeInTheDocument();
    expect(within(notice).getByText('+1,3')).toBeInTheDocument();
    expect(notice.querySelectorAll('.bonus-game-marksmanship-score__part')).toHaveLength(1);
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.queryByRole('status', { name: 'Очки за бросок' })).not.toBeInTheDocument();
  });

  it.each([
    { technique: 'edge', label: 'На грани', points: 18, value: '1,8' },
    { technique: 'corner', label: 'Сложный в углу', points: 17, value: '1,7' },
    { technique: 'complex', label: 'Сложный', points: 13, value: '1,3' },
  ] as const)('shows the authoritative $label award in tenths', async ({ technique, label, points, value }) => {
    const original = marksmanshipAttempt();
    const v5Attempt = marksmanshipAttempt({
      total_points: points,
      rules: {
        ...original.rules,
        qualification_rules: {
          type: 'points_in_time', targetPoints: 25, activeTimeMs: 30_000,
          scoring: technique === 'complex'
            ? DEFAULT_MARKSMANSHIP_V6_SCORING_RULES : DEFAULT_MARKSMANSHIP_V5_SCORING_RULES,
        },
      },
    });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const, awardedPoints: points, totalPoints: points,
      difficultyCode: null, counterDirection: false,
      scoreDetails: {
        version: technique === 'complex' ? 6 as const : 5 as const,
        windowDurationMs: 80, difficultyCode: null,
        counterDirection: false, opportunity: 'scored' as const, timingErrorMs: 0,
        geometry: { boardSide: false, closeToGoalie: false, counterDirection: false, behindGoalie: false },
        measurements: { puckX: 290, goalMin: 220.2, goalMax: 300,
          goalieMin: 210, goalieMax: 280, shooterDirection: 1 as const,
          goalDirection: 1 as const, goalieDirection: 1 as const },
        technique, availableTechniques: [technique, 'ordinary'] as const,
        pointsTenths: points, result: 'goal' as const,
      } as MarksmanshipScoreDetails,
      predictedMarksmanship: null, attempt: v5Attempt, rewardGranted: false,
    }));
    setStore({ attempt: v5Attempt, submitShot });
    renderScreen();
    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      submitShot: (args: { shotIndex: number; input: ShotInput; claimedResult: 'goal' }) => Promise<unknown>;
      onResultVisibilityChange: (visible: boolean) => void;
      scoreboardModel: (counters: { goals: number; shots: number; timer: string }) => GameScoreboardModel;
    };
    expect(props.scoreboardModel({ goals: 1, shots: 1, timer: '00:15' }).rows[0]?.metrics)
      .toContainEqual({ id: 'points', label: 'ОЧКИ', value });
    await act(async () => {
      await props.submitShot({ shotIndex: 1, claimedResult: 'goal', input: {
        tapTime: 11_060, shooterTapTime: 11_060, puckSpeedPerMs: 1.25,
        shooterFrequency: 0.75, goalieFrequency: 0.6, goalFrequency: 0.5,
      } });
    });
    vi.useFakeTimers();
    act(() => props.onResultVisibilityChange(true));
    const notice = screen.getByRole('status', { name: 'Очки за бросок' });
    expect(within(notice).getByText(label)).toBeInTheDocument();
    expect(within(notice).getByText(`+${value}`)).toBeInTheDocument();
  });

  it.each([
    { result: 'miss', opportunity: 'human_error', timingErrorMs: -90 },
    { result: 'save', opportunity: 'human_error', timingErrorMs: 120 },
    { result: 'miss', opportunity: 'closed', timingErrorMs: null },
    { result: 'save', opportunity: 'closed', timingErrorMs: null },
  ] as const)(
    'keeps standard $result result for $opportunity at $timingErrorMs',
    async ({ result, opportunity, timingErrorMs }) => {
      const submitShot = vi.fn(async () => ({
        serverResult: result,
        awardedPoints: 0,
        totalPoints: 2_450,
        difficultyCode: null,
        counterDirection: false,
        scoreDetails: {
          version: 2 as const,
          windowDurationMs: null,
          difficultyCode: null,
          counterDirection: false,
          opportunity,
          timingErrorMs,
          geometry: {
            boardSide: false,
            closeToGoalie: false,
            counterDirection: false,
            behindGoalie: false,
          },
          series: { type: 'single' as const, index: 1 as const, multiplier: 1, passId: 4 },
          situationBonus: 0,
          seriesBonus: 0,
        },
        predictedMarksmanship: null,
        attempt: marksmanshipAttempt(),
        rewardGranted: false,
      }));
      setStore({ attempt: marksmanshipAttempt(), submitShot });
      renderScreen();

      const props = playViewProbe.mock.calls.at(-1)?.[0] as {
        submitShot: (args: {
          shotIndex: number;
          input: ShotInput;
          claimedResult: 'miss' | 'save';
        }) => Promise<{ resultPresentation: { title: string; details: string[] } }>;
      };
      const resolved = await props.submitShot({
        shotIndex: 2,
        input: { tapTime: 590, shooterTapTime: 590 },
        claimedResult: result,
      });

      expect(resolved.resultPresentation).toBeNull();
    },
  );

  it.each(['save', 'miss'] as const)('does not show zero points for a %s', async (result) => {
    const submitShot = vi.fn(async () => ({
      serverResult: result,
      awardedPoints: 0,
      totalPoints: 2_450,
      difficultyCode: null,
      counterDirection: false,
      predictedMarksmanship: null,
      scoreDetails: null,
      attempt: marksmanshipAttempt(),
      rewardGranted: false,
    }));
    setStore({ attempt: marksmanshipAttempt(), submitShot });
    renderScreen();

    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      submitShot: (args: {
        shotIndex: number;
        input: ShotInput;
        claimedResult: typeof result;
      }) => Promise<unknown>;
    };
    await act(async () => {
      await props.submitShot({
        shotIndex: 13,
        input: { tapTime: 590, shooterTapTime: 590 },
        claimedResult: result,
      });
    });

    expect(screen.queryByText(/0 очков/i)).toBeNull();
  });

  it('shows marksmanship completion immediately when the authoritative target is reached', () => {
    setStore({
      attempt: marksmanshipAttempt({
        status: 'completed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        closed_at: '2026-09-19T10:00:30.000Z',
        total_points: 4_000,
      }),
    });
    renderScreen();

    expect(screen.getByRole('dialog', { name: 'Игра пройдена' })).toBeInTheDocument();
  });

  it('shows marksmanship shots, hit rate and goals in a three-card row before the reward', () => {
    setStore({
      attempt: marksmanshipAttempt({
        status: 'completed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        reward_granted: true,
      }),
    });
    renderScreen();

    const dialog = screen.getByRole('dialog', { name: 'Игра пройдена' });
    const rows = dialog.querySelectorAll('.bonus-game-result-metrics');
    expect(rows).toHaveLength(2);
    expect(Array.from(rows[1]?.children ?? [], (card) => card.textContent)).toEqual([
      'Броски12',
      'Голы7',
      'Попадания58%',
    ]);
    expect(rows[1]?.nextElementSibling).toHaveClass('bonus-game-result-reward');
  });

  it('shows marksmanship failure score, target, shortfall and both next actions', () => {
    setStore({
      attempt: marksmanshipAttempt({
        status: 'failed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        closed_at: '2026-09-19T10:01:30.000Z',
      }),
    });
    renderScreen();

    const dialog = screen.getByRole('dialog', { name: 'Попытка завершена' });
    expect(dialog).toHaveTextContent('Набрано2 450');
    expect(dialog).toHaveTextContent('Цель4 000');
    expect(dialog).toHaveTextContent('Не хватило1 550');
    expect(within(dialog).getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'К бонусным играм' })).toBeInTheDocument();
  });

  it('matches World Tour save-pose framing to the training goalkeeper', () => {
    setStore({
      attempt: attempt({
        arena: {
          id: 'world-tour-arena-1',
          slug: 'moscow',
          title: 'Москва',
          artwork_url: '/bonus-games/world-tour/arenas/moscow.webp',
          thumbnail_url: '/bonus-games/world-tour/previews/moscow.webp',
        },
        goalkeeper_ready_url: '/bonus-games/world-tour/goalkeepers/moscow-ready.webp',
        goalkeeper_save_url: '/bonus-games/world-tour/goalkeepers/moscow-save.webp',
      }),
    });

    renderScreen();

    const props = playViewProbe.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(props).toMatchObject({
      goalieOptions: {
        idleSizeScale: 1.22,
        saveSizeScale: 0.96,
      },
    });
  });

  it('keeps the scoreboard cumulative while restarting the server shot index each period', () => {
    setStore({
      attempt: attempt({
        current_period: 2,
        goals: 18,
        shots_taken: 28,
        current_period_shots_taken: 3,
      }),
    });

    renderScreen();

    expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
      periodNumber: 2,
      goals: 18,
      shots: 28,
      shotIndexBase: 3,
      shotsTotal: 50,
    });
  });

  it('defers the shot DTO until PlayView reaches its visual boundary', async () => {
    // This catches the screen disappearing before the final puck animation and result pause finish.
    const completedAttempt = attempt({
      status: 'completed',
      state: 'closed',
      period_started_at: null,
      period_ends_at: null,
      closed_at: '2026-08-24T10:01:00.000Z',
      reward_granted: true,
      goals: 20,
      shots_taken: 29,
      current_period_shots_taken: 4,
    });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const,
      awardedPoints: 0,
      totalPoints: completedAttempt.total_points,
      difficultyCode: null,
      counterDirection: false,
      predictedMarksmanship: null,
      scoreDetails: null,
      attempt: completedAttempt,
      rewardGranted: true,
    }));
    const applyPendingShot = vi.fn((next?: BonusGameAttempt) => {
      useBonusGameStore.setState({
        attempt: next ?? completedAttempt,
        pendingShot: null,
        inFlight: false,
      });
      return next ?? completedAttempt;
    });
    setStore({
      submitShot,
      applyPendingShot,
      pendingShot: pendingShot(completedAttempt),
      inFlight: true,
    });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Тестовый бросок' }));
    await waitFor(() => expect(submitShot).toHaveBeenCalledTimes(1));

    expect(submitShot).toHaveBeenCalledWith(
      expect.objectContaining({ claimed_shot_index: 4, claimed_result: 'goal' }),
      { deferApply: true },
    );
    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    expect(screen.queryByText('Награда за первое прохождение')).toBeNull();

    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      applyResolvedState?: (next: BonusGameAttempt) => void;
    };
    act(() => props.applyResolvedState?.(completedAttempt));

    expect(applyPendingShot).toHaveBeenCalledTimes(1);
    expect(applyPendingShot).toHaveBeenCalledWith(completedAttempt);
    expect(screen.getByRole('dialog', { name: 'Игра пройдена' })).toHaveTextContent(
      'Награда за первое прохождение',
    );
    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
      active: false,
      suppressedByModal: true,
      showIceCar: true,
      timer: '00:00',
      shots: 29,
      shotsTotal: 50,
    });
  });

  it('applies the terminal DTO supplied by PlayView even when the pending store slot was cleared', async () => {
    // PlayView owns the visual boundary and passes the authoritative DTO back after the
    // puck flight/result pause. The screen must not depend on a second, lossy store lookup.
    const completedAttempt = attempt({
      status: 'completed',
      state: 'closed',
      period_started_at: null,
      period_ends_at: null,
      closed_at: '2026-08-24T10:01:00.000Z',
      reward_granted: true,
      goals: 20,
      shots_taken: 29,
      current_period_shots_taken: 4,
    });
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const,
      awardedPoints: 0,
      totalPoints: completedAttempt.total_points,
      difficultyCode: null,
      counterDirection: false,
      predictedMarksmanship: null,
      scoreDetails: null,
      attempt: completedAttempt,
      rewardGranted: true,
    }));
    const applyPendingShot = vi.fn((next?: BonusGameAttempt) => {
      useBonusGameStore.setState({ attempt: next ?? null, pendingShot: null, inFlight: false });
      return next ?? null;
    });
    setStore({ submitShot, applyPendingShot, pendingShot: null, inFlight: true });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Тестовый бросок' }));
    await waitFor(() => expect(submitShot).toHaveBeenCalledTimes(1));

    const props = playViewProbe.mock.calls.at(-1)?.[0] as {
      applyResolvedState?: (next: BonusGameAttempt) => void;
    };
    act(() => props.applyResolvedState?.(completedAttempt));

    expect(screen.getByRole('dialog', { name: 'Игра пройдена' })).toBeInTheDocument();
  });

  it('applies a deferred response that arrives after the play route unmounts', async () => {
    // This catches a late successful response leaving the store permanently locked with no reward view.
    const responsePending = deferred<{
      serverResult: 'goal';
      awardedPoints: number;
      totalPoints: number;
      difficultyCode: null;
      counterDirection: boolean;
      predictedMarksmanship: null;
      scoreDetails: null;
      attempt: BonusGameAttempt;
      rewardGranted: true;
    }>();
    const completedAttempt = attempt({
      status: 'completed',
      state: 'closed',
      period_started_at: null,
      period_ends_at: null,
      closed_at: '2026-08-24T10:01:00.000Z',
      reward_granted: true,
      goals: 20,
    });
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const submitShot = vi.fn(async () => {
      const result = await responsePending.promise;
      useBonusGameStore.setState({
        pendingShot: pendingShot(result.attempt, performance.now()),
        inFlight: true,
      });
      return result;
    });
    const applyPendingShot = vi.fn(() => {
      const pendingShot = useBonusGameStore.getState().pendingShot;
      if (!pendingShot) return null;
      useBonusGameStore.setState({
        attempt: pendingShot.attempt,
        pendingShot: null,
        inFlight: false,
        receivedAtPerformanceMs: pendingShot.receivedAtPerformanceMs,
      });
      return pendingShot.attempt;
    });
    setStore({ submitShot, applyPendingShot });
    const view = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Тестовый бросок' }));

    view.unmount();
    await act(async () => {
      responsePending.resolve({
        serverResult: 'goal',
        awardedPoints: 0,
        totalPoints: completedAttempt.total_points,
        difficultyCode: null,
        counterDirection: false,
        predictedMarksmanship: null,
        scoreDetails: null,
        attempt: completedAttempt,
        rewardGranted: true,
      });
      await responsePending.promise;
    });

    expect(applyPendingShot).toHaveBeenCalledTimes(2);
    expect(useBonusGameStore.getState()).toMatchObject({
      attempt: completedAttempt,
      pendingShot: null,
      inFlight: false,
      receivedAtPerformanceMs: 1_000,
    });
  });

  it('releases an accepted shot when the visual completion callback is lost', async () => {
    // Dev evidence: the server accepted the shot that brought Beach to 17/18,
    // but the client kept the deferred store lock and never sent the qualifying shot.
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const acceptedAttempt = attempt({
      current_period: 1,
      shots_taken: 18,
      current_period_shots_taken: 18,
      goals: 17,
      current_goal_streak: 7,
      best_goal_streak: 10,
      rules: {
        ...attempt().rules,
        skill_code: 'speed',
        qualification_rules: {
          type: 'goals_in_time',
          targetGoals: 18,
          activeTimeMs: 120_000,
        },
        periods: [
          {
            ...attempt().rules.periods[0]!,
            shots_limit: null,
            duration_ms: 120_000,
          },
        ],
      },
    });
    const applyPendingShot = vi.fn(() => {
      useBonusGameStore.setState({
        attempt: acceptedAttempt,
        pendingShot: null,
        inFlight: false,
      });
      return acceptedAttempt;
    });
    setStore({
      attempt: acceptedAttempt,
      pendingShot: pendingShot(acceptedAttempt),
      inFlight: true,
      applyPendingShot,
    });

    renderScreen();

    expect(applyPendingShot).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(applyPendingShot).toHaveBeenCalledTimes(1);
    expect(useBonusGameStore.getState()).toMatchObject({
      attempt: acceptedAttempt,
      pendingShot: null,
      inFlight: false,
    });
  });

  it('uses the deferred response receipt when rendering the break countdown', () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(4_321);
    setStore({
      attempt: attempt({
        state: 'break_active',
        period_started_at: null,
        period_ends_at: null,
        break_started_at: '2026-08-24T10:00:00.000Z',
        break_ends_at: '2026-08-24T10:00:05.000Z',
        server_now: '2026-08-24T10:00:00.000Z',
      }),
      receivedAtPerformanceMs: 1_000,
    });

    renderScreen();

    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Перерыв' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('До следующего периода');
    expect(dialog).not.toHaveTextContent('серверной проверки таймера');
    expect(screen.getByRole('timer')).toHaveTextContent('00:02');
    expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
      active: false,
      suppressedByModal: true,
      showIceCar: true,
    });
  });

  it('renders a daily-limit start rejection without a shot-reconciliation spinner', () => {
    setStore({ attempt: attempt({ state: 'idle', current_period: 0 }), needsReconcile: false,
      error: 'На сегодня попытки закончились.', errorCode: 'bonus_daily_attempt_limit' });
    renderScreen();
    expect(screen.getByRole('alert')).toHaveTextContent('На сегодня попытки закончились.');
    expect(screen.queryByText('Проверяем результат броска…')).not.toBeInTheDocument();
  });

  it('blocks play and requests authoritative detail during reconciliation', () => {
    const loadAttempt = vi.fn(async () => attempt());
    setStore({ needsReconcile: true, loadAttempt });
    renderScreen();

    expect(screen.getByRole('status')).toHaveTextContent('Проверяем результат броска…');
    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
    expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
      active: true,
      primaryActionBlocked: true,
      shotButtonLabel: 'ПРОВЕРЯЕМ...',
    });
    expect(loadAttempt).toHaveBeenCalledWith('attempt-1');
  });

  it('lets the player retry a failed authoritative reconciliation', async () => {
    const loadAttempt = vi.fn(async () => null);
    setStore({
      needsReconcile: true,
      error: 'Не удалось проверить результат броска.',
      loadAttempt,
    });
    renderScreen();

    await waitFor(() => expect(loadAttempt).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Повторить проверку' }));

    expect(loadAttempt).toHaveBeenCalledTimes(2);
    expect(loadAttempt).toHaveBeenLastCalledWith('attempt-1');
    expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
  });

  it('refreshes authoritative detail when the break countdown elapses', async () => {
    vi.useFakeTimers();
    let performanceNow = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => performanceNow);
    const loadAttempt = vi.fn(async () => attempt());
    setStore({
      attempt: attempt({
        state: 'break_active',
        period_started_at: null,
        period_ends_at: null,
        break_started_at: '2026-08-24T10:00:00.000Z',
        break_ends_at: '2026-08-24T10:00:01.000Z',
        server_now: '2026-08-24T10:00:00.000Z',
      }),
      receivedAtPerformanceMs: 0,
      loadAttempt,
    });
    renderScreen();
    loadAttempt.mockClear();

    expect(screen.getByRole('timer')).toHaveTextContent('00:01');
    performanceNow = 1_100;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(loadAttempt).toHaveBeenCalledTimes(1);
    expect(loadAttempt).toHaveBeenCalledWith('attempt-1');
  });

  it('replaces an open exit prompt with the mandatory break modal', async () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    expect(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeInTheDocument();

    act(() => {
      useBonusGameStore.setState({
        attempt: attempt({
          state: 'break_active',
          period_started_at: null,
          period_ends_at: null,
          break_started_at: '2026-08-24T10:00:00.000Z',
          break_ends_at: '2026-08-24T10:00:30.000Z',
          server_now: '2026-08-24T10:00:00.000Z',
        }),
      });
    });

    expect(screen.getByRole('dialog', { name: 'Перерыв' })).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Выйти из бонусной игры?', hidden: true }),
    ).toBeNull();
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games/game-1/play');
  });

  it('shows actual record awards on a repeat without claiming there was no reward', () => {
    setStore({attempt:attempt({status:'completed',state:'closed',reward_granted:false,
      record:{elapsedMs:130000,shots:28,goals:18,points:0,personalBest:{elapsedMs:130000,shots:28,goals:18,points:0},place:1,personalImproved:true,globalImproved:true,stars:12,experience:40}})});
    renderScreen();
    const dialog=screen.getByRole('dialog',{name:'Игра пройдена'});
    expect(dialog).toHaveTextContent('Награда за рекорд');
    expect(dialog).not.toHaveTextContent('без награды');
    expect(dialog).toHaveTextContent('2 мин 10,00 сек');
    expect(dialog).toHaveTextContent('Ты побил свой личный рекорд');
    expect(dialog).toHaveTextContent('Ты показал лучший результат');
    expect(dialog).toHaveTextContent('среди всех игроков');
    expect(dialog).not.toHaveTextContent('100 монет');
  });

  it.each([40, 12])('shows the stored record award breakdown for %s stars', (stars) => {
    setStore({attempt:attempt({status:'completed',state:'closed',reward_granted:false,
      record:{elapsedMs:130000,shots:28,goals:18,points:0,personalBest:{elapsedMs:130000,shots:28,goals:18,points:0},place:1,personalImproved:true,globalImproved:true,stars,experience:40}})});
    renderScreen();
    const personal = screen.getByText('Ты побил свой личный рекорд').parentElement!;
    const global = screen.getByText((_, element) => element?.tagName === 'SPAN' && element.textContent === 'Ты показал лучший результатсреди всех игроков').parentElement!;
    expect(personal.querySelector('.bonus-game-result-reward-value')).toHaveTextContent(stars === 40 ? '10' : '2');
    expect(global.querySelector('.bonus-game-result-reward-value')).toHaveTextContent(stars === 40 ? '30' : '10');
  });

  it.each([
    ['failed', false, 'Попытка завершена', 'Цель не достигнута'],
    ['completed', true, 'Игра пройдена', 'Награда за первое прохождение'],
    ['completed', false, 'Игра пройдена', 'Повтор завершён без награды'],
    ['abandoned', false, 'Попытка завершена', 'Прогресс попытки потерян'],
  ] as const)(
    'renders %s terminal state as a stopped rink result modal',
    (status, rewardGranted, title, copy) => {
      setStore({
        attempt: attempt({
          status,
          state: 'closed',
          period_started_at: null,
          period_ends_at: null,
          reward_granted: rewardGranted,
        }),
      });
      renderScreen();

      const dialog = screen.getByRole('dialog', { name: title });
      expect(dialog).toHaveTextContent(copy);
      expect(dialog).toHaveTextContent('Голы18');
      expect(dialog).toHaveTextContent('Броски28');
      expect(dialog).toHaveTextContent('Точность64%');
      expect(screen.getByTestId('bonus-play-view')).toBeInTheDocument();
      expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
        active: false,
        suppressedByModal: true,
        showIceCar: true,
        timer: '00:00',
      });
    },
  );

  it('returns from an attempt to its actual skill instead of a stale remembered catalog', () => {
    const base=attempt({status:'failed',state:'closed',period_started_at:null,period_ends_at:null});
    setStore({attempt:{...base,rules:{...base.rules,skill_code:'accuracy'}}});
    localStorage.setItem('bonus-games:last-skill','rhythm');renderScreen();
    fireEvent.click(screen.getByRole('button',{name:'К бонусным играм'}));
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games?skill=accuracy');
  });

  it('keeps the terminal result open until the catalog button is pressed', () => {
    setStore({
      attempt: attempt({
        status: 'failed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
      }),
    });
    renderScreen();

    const dialog = screen.getByRole('dialog', { name: 'Попытка завершена' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.mouseDown(document.querySelector('.modal-backdrop') as HTMLElement);

    expect(screen.getByRole('dialog', { name: 'Попытка завершена' })).toBeInTheDocument();
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    const exit = screen.getByRole('button', { name: 'К бонусным играм' });
    fireEvent.click(exit);
    fireEvent.click(exit);
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games');
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('refreshes the cached bonus catalog once after a completed game', async () => {
    setStore({
      attempt: attempt({
        status: 'completed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        reward_granted: true,
      }),
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    queryClient.setQueryData(['bonus-games'], '22/23 пройдено');
    const loadCatalog = vi.fn(async () => '23/23 пройдено');
    renderScreen(undefined, { queryClient, loadCatalog });

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));

    expect(await screen.findByText('23/23 пройдено')).toBeInTheDocument();
    expect(loadCatalog).toHaveBeenCalledTimes(1);
  });

  it('shows reward icons and numeric values with accessible labels', () => {
    setStore({
      attempt: attempt({
        status: 'completed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        reward_granted: true,
        reward: { coins: 21, stars: 22, experience: 25 },
      }),
    });
    renderScreen();

    const dialog = screen.getByRole('dialog', { name: 'Игра пройдена' });
    expect(within(dialog).getByLabelText('Монеты: 21')).toHaveTextContent('21 монета');
    expect(within(dialog).getByLabelText('Опыт: 25')).toHaveTextContent('25');
    expect(within(dialog).getByLabelText('Звёзды: 22')).toHaveTextContent('22');
    const rewards = within(dialog).getByText('Награда').nextElementSibling;
    expect(rewards?.children[0]).toHaveAccessibleName('Монеты: 21');
    expect(rewards?.children[1]).toHaveAccessibleName('Звёзды: 22');
    expect(rewards?.children[2]).toHaveAccessibleName('Опыт: 25');
    expect(within(dialog).queryByText('Площадка «Пляж» открыта')).not.toBeInTheDocument();
  });

  it('omits the reward section when a completed game grants only zero values', () => {
    setStore({
      attempt: attempt({
        status: 'completed',
        state: 'closed',
        period_started_at: null,
        period_ends_at: null,
        reward_granted: true,
        reward: { coins: 0, stars: 0, experience: 0 },
      }),
    });
    renderScreen();

    const dialog = screen.getByRole('dialog', { name: 'Игра пройдена' });
    expect(within(dialog).queryByText('Награда')).not.toBeInTheDocument();
  });

  it('keeps the attempt active until the exit prompt is explicitly confirmed', async () => {
    const pending = deferred<BonusGameAttempt | null>();
    const abandoned = attempt({
      status: 'abandoned',
      state: 'closed',
      period_started_at: null,
      period_ends_at: null,
    });
    const abandon = vi.fn(() => pending.promise);
    setStore({ abandon });
    renderScreen();

    expect(screen.queryByRole('button', { name: 'Завершить попытку' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    expect(abandon).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' });
    expect(dialog).toHaveTextContent(
      'При выходе текущая попытка завершится, а прогресс потеряется.',
    );
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(abandon).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    const confirm = within(
      screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' }),
    ).getByRole('button', { name: 'Выйти' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games/game-1/play');

    pending.resolve(abandoned);
    await waitFor(() => {
      expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games');
    });
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('refreshes the catalog after abandoning so another game can start immediately', async () => {
    const abandoned = attempt({
      status: 'abandoned',
      state: 'closed',
      period_started_at: null,
      period_ends_at: null,
    });
    const loadCatalog = vi.fn(async () => 'Можно начать другую игру');
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
    });
    queryClient.setQueryData(['bonus-games'], 'Активная попытка блокирует другие игры');
    setStore({ abandon: vi.fn(async () => abandoned) });
    renderScreen('/bonus-games/game-1/play?attempt=attempt-1', { queryClient, loadCatalog });

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).getByRole('button', {
        name: 'Выйти',
      }),
    );

    expect(await screen.findByText('Можно начать другую игру')).toBeInTheDocument();
  });

  it('stays in the game without abandoning when exit is cancelled', () => {
    const abandon = vi.fn(async () => null);
    setStore({ abandon });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).getByRole('button', {
        name: 'Остаться',
      }),
    );

    expect(abandon).not.toHaveBeenCalled();
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games/game-1/play');
    expect(screen.queryByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeNull();
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
  });

  it('keeps the active rink simulation running while the exit prompt is open', () => {
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));

    expect(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeInTheDocument();
    expect(playViewProbe.mock.calls.at(-1)?.[0]).toMatchObject({
      active: true,
      suppressedByModal: false,
    });
  });

  it('traps the abandon modal and restores the exact gameplay trigger after Escape', async () => {
    renderScreen();
    const trigger = screen.getByRole('button', { name: 'К бонусным играм' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' });
    const cancel = within(dialog).getByRole('button', { name: 'Остаться' });
    const confirm = within(dialog).getByRole('button', { name: 'Выйти' });
    await waitFor(() => expect(cancel).toHaveFocus());
    confirm.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeNull(),
    );
    expect(trigger).toHaveFocus();
  });

  it('stays in the attempt when authoritative abandon does not succeed', async () => {
    const abandon = vi.fn(async () => null);
    setStore({ abandon });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).getByRole('button', {
        name: 'Выйти',
      }),
    );

    await waitFor(() => expect(abandon).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('location')).toHaveTextContent('/bonus-games/game-1/play');
    expect(screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' })).toBeInTheDocument();
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
  });

  it('does not duplicate an Amateur access toast with a generic abandon error', () => {
    setStore({
      error: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
      errorCode: 'amateur_level_required',
      errorHandledByAmateurToast: true,
    });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));

    const dialog = screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(dialog).not.toHaveTextContent('Не удалось выполнить запрос. Попробуйте ещё раз.');
  });

  it('keeps the generic abandon fallback when Amateur access details were not handled', () => {
    setStore({
      error: 'Не удалось выполнить запрос. Попробуйте ещё раз.',
      errorCode: 'amateur_level_required',
      errorHandledByAmateurToast: false,
    });
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'К бонусным играм' }));

    const dialog = screen.getByRole('dialog', { name: 'Выйти из бонусной игры?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Не удалось выполнить запрос. Попробуйте ещё раз.',
    );
  });
});

describe('Bonus Game Amateur access mutation fallback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ accessToken: 'TOKEN', refreshToken: null });
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'amateur_level_required',
            message: 'internal policy',
            details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
          },
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      ),
    );
  });

  it.each([
    ['unlock', () => purchaseBonusGame({ gameId: 'game-3', expectedPriceStars: 4 })],
    ['attempt creation', () => startBonusAttempt('game-3')],
    ['period start', () => startBonusPeriod('attempt-3')],
    ['preview acknowledgement', () => acknowledgeBonusPreview('attempt-3', false)],
    [
      'shot',
      () =>
        submitBonusShot('attempt-3', {
          claimed_shot_index: 1,
          input: { tapTime: 2_000, shooterTapTime: 1_000 },
          claimed_result: 'goal',
        }),
    ],
    ['abandon', () => abandonBonusAttempt('attempt-3')],
  ])('maps a stale Amateur access rejection for %s exactly once', async (_label, mutate) => {
    await expect(mutate()).rejects.toMatchObject({ code: 'amateur_level_required' });
    expect(useAmateurAccessToastStore.getState()).toMatchObject({
      sequence: 1,
      toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });
  });
});

it('activates server-snapshotted ski rendering without changing legacy attempts',()=>{
  vi.clearAllMocks();
  const base=attempt(),ski=attempt({game_core_version:75,current_period:1,current_period_shot_pauses:[],rules:{...base.rules,slug:'challenge-ski-resort',skill_code:'challenge',challenge_environment:{ski:{version:1,seed:base.attempt_seed,durationMs:180000}},periods:[{...base.rules.periods[0]!,duration_ms:180000,goal_frequency:.5,goalie_frequency:.6,shooter_frequency:.75,puck_speed_per_ms:1.25}]}});
  setStore({attempt:ski});renderScreen();
  const props=playViewProbe.mock.calls.at(-1)![0] as Record<string,unknown>;
  expect(props.longCourtBackground).toContain('/bonus-games/arenas/ski-resort-slope.webp');
  expect(props.conditionNoticeOverride).toBe(true);
  expect(props.statusNoticeTone).toBe('warning');
  expect(props.shotResolver).toBeTypeOf('function');expect(props.skidVisual).toBeTypeOf('function');
  const sample=props.shooterMotionTime as (time:number,pauses:{tapTime:number;flightMs:number}[])=>number;
  expect(sample(2200,[{tapTime:2000,flightMs:400}])).toBe(sample(2000,[{tapTime:2000,flightMs:400}]));
  const pauses=[{tapTime:2000,flightMs:400}],beforeReply=sample(3000,pauses);
  act(()=>setStore({attempt:{...ski,current_period_shot_pauses:pauses}}));
  const latest=playViewProbe.mock.calls.at(-1)![0] as Record<string,unknown>;
  expect((latest.shooterMotionTime as typeof sample)(3000,pauses)).toBe(beforeReply);
});

it('activates server-snapshotted cyberpunk rendering without changing legacy attempts',()=>{
  vi.clearAllMocks();
  const base=attempt(),ski=attempt({game_core_version:76,current_period:1,current_period_shot_pauses:[],rules:{...base.rules,slug:'challenge-cyberpunk-yard',skill_code:'challenge',challenge_environment:{cyberpunk:{version:1,seed:base.attempt_seed,durationMs:150000}},periods:[{...base.rules.periods[0]!,duration_ms:150000,goal_frequency:.5,goalie_frequency:.6,shooter_frequency:.75,puck_speed_per_ms:1.25}]}});
  setStore({attempt:ski});renderScreen();
  const props=playViewProbe.mock.calls.at(-1)![0] as Record<string,unknown>;
  expect(props.cyberpunkEnvironment).toBeDefined();expect(props.rinkUnderlay).toBeDefined();
  expect(props.conditionNoticeOverride).toBe(true);
  expect(props.statusNoticeTone).toBe('warning');
  expect(props.skidVisual).toBeUndefined();
  const sample=props.shooterMotionTime as (time:number,pauses:{tapTime:number;flightMs:number}[])=>number;
  expect(sample(2200,[{tapTime:2000,flightMs:400}])).toBe(sample(2000,[{tapTime:2000,flightMs:400}]));
  const pauses=[{tapTime:2000,flightMs:400}],beforeReply=sample(3000,pauses);
  act(()=>setStore({attempt:{...ski,current_period_shot_pauses:pauses}}));
  const latest=playViewProbe.mock.calls.at(-1)![0] as Record<string,unknown>;
  expect((latest.shooterMotionTime as typeof sample)(3000,pauses)).toBe(beforeReply);
});

it.each(['challenge-beach', 'challenge-ski-resort', 'challenge-cyberpunk-yard'])(
  'shows the interactive finale on a repeat win without reward in %s', (slug) => {
    const base = attempt();
    setStore({ attempt: attempt({ status: 'completed', state: 'closed', reward_granted: false,
      rules: { ...base.rules, slug, skill_code: 'challenge' } }) });
    renderScreen();
    const dialog = screen.getByRole('dialog', { name: 'Игра пройдена' });
    expect(within(dialog).getByRole('region', { name: 'Финал истории' })).toBeInTheDocument();
    expect(within(dialog).getByRole('img')).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('Повтор завершён без награды');
    expect(within(dialog).queryByText('Награда')).toBeNull();
  },
);

it.each(['completed', 'failed'] as const)('shows the beach story then the authoritative %s result', (status) => {
  const base = attempt();
  setStore({ attempt: attempt({ status, state: 'closed', reward_granted: status === 'completed', rules: { ...base.rules, slug: 'challenge-beach', skill_code: 'challenge' } }) });
  renderScreen();
  expect(screen.queryByRole('button', { name: 'Дальше' })).toBeNull();
  expect(screen.getByRole('img')).toBeInTheDocument();
  const dialog = screen.getByRole('dialog', { name: status === 'completed' ? 'Игра пройдена' : 'Попытка завершена' });
  expect(dialog).toHaveTextContent('Голы18');
  expect(dialog).not.toHaveTextContent(status === 'completed' ? 'Награда за первое прохождение' : 'Цель не достигнута');
});

it('keeps an abandoned beach attempt on its ordinary result', () => {
  const base = attempt();
  setStore({ attempt: attempt({ status: 'abandoned', state: 'closed', rules: { ...base.rules, slug: 'challenge-beach', skill_code: 'challenge' } }) });
  renderScreen();
  expect(screen.getByRole('dialog', { name: 'Попытка завершена' })).toHaveTextContent('Прогресс попытки потерян');
  expect(screen.queryByText('Кадр 1 из 2')).toBeNull();
});

 it.each(['completed', 'failed'] as const)('shows ski avalanche story within the ordinary %s result', (status) => {
  const base = attempt();
  setStore({ attempt: attempt({ status, state: 'closed', reward_granted: status === 'completed', rules: { ...base.rules, slug: 'challenge-ski-resort', skill_code: 'challenge' } }) });
  renderScreen();
  const dialog = screen.getByRole('dialog', { name: status === 'completed' ? 'Игра пройдена' : 'Попытка завершена' });
  expect(dialog).toHaveTextContent(status === 'completed' ? 'успел уйти с катка' : 'Лавина накрыла каток');
  expect(dialog).toHaveTextContent('Голы18');
  expect(screen.getByRole('button', { name: 'К бонусным играм' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Дальше' })).toBeNull();
 });

it.each(['completed', 'failed'] as const)('shows cyberpunk story within the ordinary %s result', (status) => {
  const base = attempt();
  setStore({ attempt: attempt({ status, state: 'closed', reward_granted: status === 'completed', rules: { ...base.rules, slug: 'challenge-cyberpunk-yard', skill_code: 'challenge' } }) });
  renderScreen();
  const dialog = screen.getByRole('dialog', { name: status === 'completed' ? 'Игра пройдена' : 'Попытка завершена' });
  expect(dialog).toHaveTextContent(status === 'completed' ? 'сеть перегорела' : 'Магниты удержали');
  expect(dialog).toHaveTextContent('Голы18');
  expect(screen.getByRole('button', { name: 'К бонусным играм' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Дальше' })).toBeNull();
});


it('shows Rhythm score and contact notice without a modal subtitle, then hides it on a miss',async()=>{
 const base=attempt();
 const rhythm={...base,rhythm_shots:[],rules:{...base.rules,skill_code:'rhythm' as const,use_inventory:false,qualification_rules:{type:'rhythm_in_time' as const,targetPoints:20,minimumSeries:2,activeTimeMs:180000}}};
 setStore({attempt:rhythm});renderScreen();
 let props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'03:00'}).rows[0].metrics[0].value).toBe('0');
 act(()=>{expect(props.onShotResolved({shotIndex:1,input:{tapTime:1000,shooterTapTime:1000},result:{type:'goal'}})).toEqual({details:[]});props.onResultVisibilityChange(true);});
 expect(screen.getByRole('status')).toHaveTextContent('Серия началась');
 props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>{props.onShotResolved({shotIndex:2,input:{tapTime:1200,shooterTapTime:1100},result:{type:'miss'}});props.onResultVisibilityChange(true);});
 expect(screen.queryByText('Серия началась')).not.toBeInTheDocument();
});

it('removes the provisional Rhythm notice when the shot request is rejected',async()=>{
 const base=attempt();setStore({attempt:{...base,rhythm_shots:[],rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',targetPoints:20,minimumSeries:2,activeTimeMs:180000}}},submitShot:vi.fn(async()=>null)});renderScreen();
 const props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>{props.onShotResolved({shotIndex:1,input:{tapTime:1000,shooterTapTime:1000},result:{type:'goal'}});props.onResultVisibilityChange(true);});
 expect(screen.getByRole('status')).toHaveTextContent('Серия началась');
 await act(async()=>{await props.submitShot({shotIndex:1,input:{tapTime:1000,shooterTapTime:1000},claimedResult:'goal'});});
 expect(screen.queryByText('Серия началась')).not.toBeInTheDocument();
});

it('keeps the final Rhythm flight active across the siren until its result closes',()=>{
 const base=attempt();setStore({attempt:{...base,rhythm_shots:[],rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',targetPoints:20,minimumSeries:2,activeTimeMs:180000}}}});renderScreen();
 // PlayView calls this synchronously at launch, before puck.playShot/contact.
 let props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>{props.onShotResolved({shotIndex:1,input:{tapTime:179800,shooterTapTime:179800},result:{type:'goal'}});});
 props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>{props.onTimerExpired();});
 props=playViewProbe.mock.calls.at(-1)![0];expect(props.active).toBe(true);
 act(()=>{props.onResultVisibilityChange(true);});
 props=playViewProbe.mock.calls.at(-1)![0];expect(props.active).toBe(true);
 act(()=>{props.onResultVisibilityChange(false);});
 props=playViewProbe.mock.calls.at(-1)![0];expect(props.active).toBe(false);expect(props.holdSceneAfterResult).toBe(true);
});

it.each([2,4,7])('expires Rhythm notice after two traversals and turns green only at threshold %i',minimumSeries=>{
 const base=attempt();const frequency=base.rules.periods.find(p=>p.period_number===base.current_period)!.shooter_frequency;
 const shots=Array.from({length:minimumSeries-1},(_,i)=>({travel:1+i*.1,goal:true}));
 setStore({attempt:{...base,rhythm_shots:shots,rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',targetPoints:56,minimumSeries,activeTimeMs:180000}}}});renderScreen();
 expect(screen.getByRole('status')).toHaveClass('initial-training-feedback-notice--warning');
 let props=playViewProbe.mock.calls.at(-1)![0];
 const last=shots.at(-1)!.travel;
 act(()=>props.onSceneClock(0,(last+2)*1000/(2*frequency)));
 expect(screen.getByRole('status')).toBeInTheDocument();
 act(()=>props.onSceneClock(0,(last+2.001)*1000/(2*frequency)));
 expect(screen.queryByRole('status')).toBeNull();
 props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>{props.onShotResolved({shotIndex:minimumSeries,input:{tapTime:10000,shooterMotionTime:(last+2.01)*1000/(2*frequency)},result:{type:'goal'}});props.onResultVisibilityChange(true);});
 expect(screen.getByRole('status')).toHaveTextContent('Серия началась');
 expect(screen.getByRole('status')).toHaveClass('initial-training-feedback-notice--warning');
});
it.each([2,4,7])('marks a qualifying Rhythm series of %i green',minimumSeries=>{
 const base=attempt();setStore({attempt:{...base,rhythm_shots:Array.from({length:minimumSeries},(_,i)=>({travel:1+i*.1,goal:true})),rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',targetPoints:56,minimumSeries,activeTimeMs:180000}}}});renderScreen();
 expect(screen.getByRole('status')).toHaveClass('initial-training-feedback-notice');
 expect(screen.getByRole('status')).not.toHaveClass('initial-training-feedback-notice--warning');
});

it('hides an expired qualifying Rhythm series without subtracting its credited score',()=>{
 const base=attempt();const frequency=base.rules.periods.find(p=>p.period_number===base.current_period)!.shooter_frequency;
 setStore({attempt:{...base,rhythm_shots:[{travel:1,goal:true},{travel:1.2,goal:true}],rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',targetPoints:20,minimumSeries:2,activeTimeMs:180000}}}});renderScreen();
 let props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'02:50'}).rows[0].metrics[0].value).toBe('2');
 act(()=>props.onSceneClock(0,3.201*1000/(2*frequency)));
 expect(screen.queryByRole('status')).toBeNull();
 props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'02:48'}).rows[0].metrics[0].value).toBe('2');
});

it('starts a new strict bonus series after two goals, a miss and another goal',()=>{
 const base=attempt();
 setStore({attempt:{...base,rhythm_shots:[{travel:0,goal:true},{travel:.5,goal:true},{travel:.7,goal:false},{travel:.8,goal:true}],rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',breakOnMiss:true,targetPoints:20,minimumSeries:2,activeTimeMs:180000}}}});renderScreen();
 expect(screen.getByRole('status')).toHaveTextContent('Серия началась');
 expect(screen.getByRole('status')).toHaveClass('initial-training-feedback-notice--warning');
 const props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'02:50'}).rows[0].metrics[0].value).toBe('2');
});

it.each([0,1,3,5])('shows current Rhythm series %i against the level threshold on the scoreboard',length=>{
 const base=attempt();
 setStore({attempt:{...base,rhythm_shots:Array.from({length},(_,i)=>({travel:i*.1,goal:true})),rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',breakOnMiss:true,targetPoints:28,minimumSeries:3,activeTimeMs:180000}}}});renderScreen();
 const props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'02:46'}).rows[0].metrics.map((m:{label:string;value:string})=>[m.label,m.value])).toEqual([
 ['СЧЁТ',String(length>=3?length:0)],['НУЖНО','28'],['СЕРИЯ',`${length}/3`],['ВРЕМЯ','02:46'],
 ]);
 if(length>0){
  const frequency=base.rules.periods.find(p=>p.period_number===base.current_period)!.shooter_frequency;
  act(()=>props.onSceneClock(0,((length-1)*.1+2.01)*1000/(frequency*2)));
  const next=playViewProbe.mock.calls.at(-1)![0];
  expect(next.scoreboardModel({timer:'02:44'}).rows[0].metrics.find((m:{id:string})=>m.id==='series').value).toBe('0/3');
 }
});

it('keeps a bonus series through two real contacts and hides it at exactly the third contact',async()=>{
 const {getSessionPhaseOffsets}=await import('@hockey/game-core');
 const base=attempt();const f=base.rules.periods.find(p=>p.period_number===base.current_period)!.shooter_frequency;
 const phase=getSessionPhaseOffsets(base.attempt_seed).shooter*f*2/1000;const phaseStart=Math.floor(phase);
 const motion=(contacts:number)=>(phaseStart+contacts-phase)*1000/(2*f);
 setStore({attempt:{...base,rhythm_shots:[{travel:motion(1)*f*2/1000,boardContacts:1,goal:true}],rules:{...base.rules,skill_code:'rhythm',use_inventory:false,qualification_rules:{type:'rhythm_in_time',breakOnMiss:true,boardContactLimit:3,targetPoints:28,minimumSeries:3,activeTimeMs:180000}}}});renderScreen();
 let props=playViewProbe.mock.calls.at(-1)![0];
 act(()=>props.onSceneClock(0,motion(3)));
 expect(screen.getByRole('status')).toHaveTextContent('Серия началась');
 act(()=>props.onSceneClock(0,motion(4)));
 expect(screen.queryByRole('status')).toBeNull();
 props=playViewProbe.mock.calls.at(-1)![0];
 expect(props.scoreboardModel({timer:'02:40'}).rows[0].metrics.find((m:{id:string})=>m.id==='series').value).toBe('0/3');
});
