import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MARKSMANSHIP_SCORING_RULES } from '@hockey/game-core';
import { useAmateurAccessToastStore } from '../amateur/amateurAccessStore.js';
import { useAuthStore } from '../auth/authStore.js';
import { ApiError } from '../api/apiFetch.js';
import type { DailyStateResponse } from '../api/duel.js';
import { useDailyStore } from '../stores/dailyStore.js';
import { useBonusGameStore } from '../stores/bonusGameStore.js';
import { BonusGamesScreen } from './BonusGamesScreen.js';

const { preloadArtwork } = vi.hoisted(() => ({ preloadArtwork: vi.fn() }));

vi.mock('../app/artworkCache.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, preloadArtwork };
});

function LocationProbe(): JSX.Element {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function card(overrides: Record<string, unknown>) {
  return {
    id: '00000000-0000-4000-8000-000000000601',
    slug: 'beach',
    title: 'Пляж',
    skill_code: 'speed',
    description: 'Солнечная арена у моря',
    sort_order: 1,
    access_type: 'free',
    unlock_price_stars: 0,
    target_goals: 18,
    qualification_rules: { type: 'goals_from_shots', targetGoals: 18, shotsLimit: 30 },
    total_periods: 1,
    break_duration_ms: 30000,
    use_inventory: false,
    preview_title: 'Первая квалификация',
    preview_story: 'История',
    preview_artwork_url: '/bonus-games/previews/beach.webp',
    preview_revision: 1,
    period_rules: [
      {
        period_number: 1,
        duration_ms: 240000,
        shots_limit: 30,
        goal_frequency: 0.45,
        goalie_frequency: 0.5,
        shooter_frequency: 0.6,
        puck_speed_per_ms: 1.2,
        goalie_pattern: 'linear',
        goalie_amplitude: 1,
        goal_amplitude: 220,
      },
    ],
    reward: { coins: 100, stars: 1, experience: 50 },
    goalkeeper_ready_url: '/bonus-games/goalkeepers/beach-ready.webp',
    goalkeeper_save_url: '/bonus-games/goalkeepers/beach-save.webp',
    arena: {
      id: '00000000-0000-4000-8000-000000000591',
      slug: 'beach',
      title: 'Пляж',
      artwork_url: '/bonus-games/arenas/beach.webp',
      thumbnail_url: '/bonus-games/arenas/beach.webp',
    },
    is_unlocked: true,
    is_completed: false,
    state: 'available',
    active_attempt: null,
    prerequisite: null,
    ...overrides,
  };
}

function mockCatalog(
  games: unknown[],
  options: {
    catalogFailure?: unknown;
    startFailure?: unknown;
    abandonFailure?: unknown;
    unlockFailure?: unknown;
    unlockStarBalance?: number;
    speedRemaining?: number;
    accuracyRemaining?: number;
    marksmanshipRemaining?: number;
    enduranceRemaining?: number;
    challengeRemaining?: number;
    resetsAt?: string;
    dailyAccess?: { qualifyingGoals: number; unlockGoalsRequired: number };
  } = {},
): void {
  const {
    catalogFailure,
    startFailure,
    abandonFailure,
    unlockFailure,
    unlockStarBalance = 6,
    speedRemaining = 2,
    accuracyRemaining = 2,
    marksmanshipRemaining = 100,
    enduranceRemaining = 100,
    challengeRemaining = 2,
    resetsAt = '2026-08-25T00:00:00.000Z',
    dailyAccess,
  } = options;
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/bonus-games')) {
        if (catalogFailure !== undefined) return Promise.reject(catalogFailure);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              games,
              active_attempt:
                games
                  .map((game) => (game as { active_attempt?: unknown }).active_attempt)
                  .find((attempt) => attempt != null) ?? null,
              attempt_allowances: {
                speed: {
                  skill_code: 'speed',
                  daily_limit: 2,
                  used: 2 - speedRemaining,
                  remaining: speedRemaining,
                  resets_at: resetsAt,
                },
                accuracy: {
                  skill_code: 'accuracy',
                  daily_limit: 2,
                  used: 2 - accuracyRemaining,
                  remaining: accuracyRemaining,
                  resets_at: resetsAt,
                },
                marksmanship: {
                  skill_code: 'marksmanship',
                  daily_limit: 100,
                  used: 100 - marksmanshipRemaining,
                  remaining: marksmanshipRemaining,
                  resets_at: resetsAt,
                },
                endurance: {
                  skill_code: 'endurance',
                  daily_limit: 100,
                  used: 100 - enduranceRemaining,
                  remaining: enduranceRemaining,
                  resets_at: resetsAt,
                },
                challenge: {
                  skill_code: 'challenge',
                  daily_limit: 2,
                  used: 2 - challengeRemaining,
                  remaining: challengeRemaining,
                  resets_at: resetsAt,
                },
              },
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        );
      }
      if (url.endsWith('/api/duel/daily/state') && dailyAccess !== undefined) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              lifetime_total_goals: dailyAccess.qualifyingGoals,
              amateur_unlock_goals_required: dailyAccess.unlockGoalsRequired,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.match(/\/api\/bonus-games\/[^/]+\/unlock$/) && init?.method === 'POST') {
        if (unlockFailure !== undefined) return Promise.reject(unlockFailure);
        const gameId = url.match(/\/api\/bonus-games\/([^/]+)\/unlock$/)?.[1];
        const unlocked = games.find((game) => (game as { id?: unknown }).id === gameId) as
          | { state?: unknown; is_unlocked?: unknown }
          | undefined;
        if (unlocked !== undefined) {
          unlocked.state = 'available';
          unlocked.is_unlocked = true;
        }
        return Promise.resolve(
          new Response(JSON.stringify({ unlocked: true, star_balance: unlockStarBalance }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (
        url.includes('/api/bonus-games/attempts/') &&
        url.endsWith('/abandon') &&
        init?.method === 'POST'
      ) {
        if (abandonFailure !== undefined) return Promise.reject(abandonFailure);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              attempt: {
                id: 'attempt-speed',
                game_id: 'speed-beach',
                game_title: 'Скоростной пляж',
                status: 'abandoned',
                rules: {
                  target_goals: 18,
                  periods: [],
                  skill_code: 'speed',
                  qualification_rules: {
                    type: 'goals_in_time',
                    targetGoals: 18,
                  },
                },
                arena: {
                  artwork_url: '/bonus-games/arenas/beach.webp',
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (
        url.includes('/api/bonus-games/') &&
        url.endsWith('/attempts') &&
        init?.method === 'POST'
      ) {
        if (startFailure !== undefined) return Promise.reject(startFailure);
        const gameId = url.match(/\/api\/bonus-games\/([^/]+)\/attempts$/)?.[1] ?? 'unknown';
        return Promise.resolve(
          new Response(
            JSON.stringify({
              attempt: {
                id: 'attempt-new',
                game_id: gameId,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    },
  );
}

function renderCatalog(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/bonus-games']}>
        <LocationProbe />
        <BonusGamesScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('BonusGamesScreen', () => {
  it('shows the all-time personal record in the completed location preview', async () => {
    mockCatalog([card({ is_completed: true, state: 'completed' })]);
    const original = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('/records'))
        return Promise.resolve(
          new Response(
            JSON.stringify({
              rows: [],
              currentUser: {userId:'me',displayName:'Me',avatarUrl:null,place:1,elapsedMs:61500,shots:23,goals:18,points:0},
              skillCode: 'speed',
              nextOffset: null,
              previousRecords: [
                {
                  elapsedMs: 61500,
                  shots: 23,
                  goals: 18,
                  points: 0,
                  achievedAt: '2026-09-11T10:31:42Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      return original(input, init);
    });
    renderCatalog();
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByText(/1 мин 1,50 сек/)).toBeInTheDocument(),
    );
    expect(within(dialog).getByText(/1 мин 1,50 сек/)).toBeInTheDocument();
  });
  it('does not reserve an empty progress block when the catalog has no allowance data', async () => {
    mockCatalog([card({ title: 'No allowance preview' })]);
    const fetchWithAllowances = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const response = await fetchWithAllowances(input, init);
      if (!String(input).endsWith('/api/bonus-games')) return response;
      const data = await response.json();
      delete data.attempt_allowances;
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    renderCatalog();
    await screen.findByRole('heading', { name: 'No allowance preview' });
    expect(screen.queryByRole('region', { name: /Прогресс игр/ })).not.toBeInTheDocument();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    preloadArtwork.mockClear();
    localStorage.clear();
    useAuthStore.setState({
      accessToken: null,
      refreshToken: null,
      user: null,
    });
    useDailyStore.setState({ data: null });
    useBonusGameStore.getState().applyState(null);
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
  });

  it('conceals the resort while the beach is in progress without loading its artwork', async () => {
    localStorage.setItem('bonus-games:last-skill', 'challenge');
    mockCatalog([
      card({ id: 'beach', slug: 'challenge-beach', skill_code: 'challenge', state: 'in_progress',
        active_attempt: { id: 'run' } }),
      card({ id: 'ski', slug: 'challenge-ski-resort', skill_code: 'challenge', title: 'Курорт',
        sort_order: 2, state: 'sequence_locked', description: 'Снежный склон',
        arena: { ...card({}).arena, title: 'Курорт', thumbnail_url: '/bonus-games/arenas/secret-ski.webp' } }),
    ]);
    renderCatalog();
    await screen.findByRole('heading', { name: 'Пляж' });
    const locked = screen.getByText('Игра 2').closest('article')!;
    expect(locked).not.toHaveTextContent(/Курорт|Снежный склон/);
    expect(locked.querySelector('img')).toBeNull();
    expect(within(locked).getByLabelText('Локация закрыта')).toBeInTheDocument();
    expect(within(locked).queryByRole('button')).toBeNull();
    expect(JSON.stringify(preloadArtwork.mock.calls)).not.toContain('secret-ski');
  });

  it('hides an unreleased featured challenge even when returned as available', async () => {
    localStorage.setItem('bonus-games:last-skill', 'challenge');
    mockCatalog([card({ id: 'cyber', slug: 'challenge-cyberpunk-yard', skill_code: 'challenge',
      title: 'Киберпанк-двор', sort_order: 3, preview_artwork_url: '/secret-yard.webp' })]);
    renderCatalog();
    const featured = (await screen.findByText('Игра 3')).closest('article')!;
    expect(featured).toHaveClass('bonus-game-card--featured');
    expect(featured).not.toHaveTextContent('Киберпанк-двор');
    expect(featured.querySelector('img')).toBeNull();
    expect(within(featured).getByLabelText('Локация закрыта')).toBeInTheDocument();
    expect(JSON.stringify(preloadArtwork.mock.calls)).not.toContain('secret-yard');
    fireEvent.click(within(featured).getByRole('button', { name: 'Закрыта' }));
    expect(await screen.findByText('Локация в разработке')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the available resort visible beside the unfinished beach and opens its preview', async () => {
    localStorage.setItem('bonus-games:last-skill', 'challenge');
    mockCatalog([
      card({ id: 'beach', slug: 'challenge-beach', skill_code: 'challenge', title: 'Пляж' }),
      card({ id: 'ski', slug: 'challenge-ski-resort', skill_code: 'challenge', title: 'Курорт', sort_order: 2 }),
      card({ id: 'cyber', slug: 'challenge-cyberpunk-yard', skill_code: 'challenge', title: 'Киберпанк-двор', sort_order: 3, state: 'sequence_locked' }),
    ]);
    renderCatalog();
    await screen.findByRole('heading', { name: 'Пляж' });
    const resort = screen.getByRole('heading', { name: 'Курорт' }).closest('article')!;
    expect(screen.getAllByRole('heading', { name: 'Пляж' })).toHaveLength(1);
    expect(screen.queryByText('Киберпанк-двор')).toBeNull();
    fireEvent.click(within(resort).getByRole('button', { name: 'Играть' }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
  });

  it('places all six skill circles in persistent panorama navigation', () => {
    mockCatalog([]);renderCatalog();
    expect(screen.getByRole('region',{name:'Навигация: Бонусные игры'})).toBeInTheDocument();
    for (const name of ['Скорость','Точность','Меткость','Выносливость','Ритм','Испытания']) expect(screen.getByRole('tab',{name})).toBeInTheDocument();
  });
  it('shows the marksmanship tab with a point target and timed unlimited attempt', async () => {
    mockCatalog([
      card({
        id: 'marksmanship-1',
        title: 'Первый момент',
        skill_code: 'marksmanship',
        qualification_rules: {
          type: 'points_in_time',
          targetPoints: 1_100,
          activeTimeMs: 30_000,
          scoring: DEFAULT_MARKSMANSHIP_SCORING_RULES,
        },
        period_rules: [
          {
            ...card({}).period_rules[0],
            duration_ms: 30_000,
            shots_limit: null,
          },
        ],
      }),
    ]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('tab', { name: 'Меткость' }));

    const gameCard = screen.getByRole('heading', { name: 'Первый момент' }).closest('article')!;
    expect(within(gameCard).getByText('1100 очков за 00:30')).toBeInTheDocument();
    expect(within(gameCard).getByText('1 период · без лимита бросков')).toBeInTheDocument();
    expect(gameCard).not.toHaveTextContent('голов');
  });

  it('renders endurance rules as separate readable lines in featured and compact cards', async () => {
    localStorage.setItem('bonus-games:last-skill', 'endurance');
    mockCatalog([
      card({
        id: 'endurance-featured',
        title: 'Выносливость 2',
        skill_code: 'endurance',
        description:
          'Продержитесь до конца периода, забивая хотя бы 1 шайбу в каждом временном окне.',
        qualification_rules: {
          type: 'survive_goal_windows',
          activeTimeMs: 190_000,
          goalWindowMs: 6_500,
        },
        period_rules: [
          {
            ...card({}).period_rules[0],
            duration_ms: 190_000,
            shots_limit: null,
          },
        ],
      }),
      card({
        id: 'endurance-compact',
        title: 'Выносливость 3',
        skill_code: 'endurance',
        sort_order: 3,
        state: 'sequence_locked',
        is_unlocked: false,
        qualification_rules: {
          type: 'survive_goal_windows',
          activeTimeMs: 200_000,
          goalWindowMs: 6_000,
        },
        period_rules: [
          {
            ...card({}).period_rules[0],
            duration_ms: 200_000,
            shots_limit: null,
          },
        ],
      }),
    ]);
    renderCatalog();

    const featuredCard = (await screen.findByRole('heading', { name: 'Выносливость 2' })).closest(
      'article',
    )!;
    const compactCard = screen.getByRole('heading', { name: 'Выносливость 3' }).closest('article')!;

    expect(
      within(featuredCard).queryByText(
        'Продержитесь до конца периода, забивая хотя бы 1 шайбу в каждом временном окне.',
      ),
    ).not.toBeInTheDocument();
    expect(within(featuredCard).getByText('Продержаться 03:10 мин')).toHaveClass(
      'bonus-game-card__details-primary',
    );
    expect(within(featuredCard).getByText('Гол не реже, чем раз в 6.5 сек')).toHaveClass(
      'bonus-game-card__details-window',
    );
    expect(within(featuredCard).getByText('1 период · без лимита бросков')).toHaveClass(
      'bonus-game-card__details-secondary',
    );
    expect(within(compactCard).getByText('Продержаться 03:20 мин')).toBeInTheDocument();
    expect(within(compactCard).getByText('Гол не реже, чем раз в 6 сек')).toBeInTheDocument();
    expect(within(compactCard).getByText('1 период · без лимита бросков')).toBeInTheDocument();
  });

  it('shows completed games progress and counts down to the attempt reset', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-24T23:59:55.000Z'));
    mockCatalog([card({ state: 'available', is_unlocked: true })], {
      speedRemaining: 1,
      resetsAt: '2026-08-25T00:00:00.000Z',
    });
    renderCatalog();

    const progress = await screen.findByRole('progressbar', { name: 'Пройдено игр: Скорость' });
    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuenow', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '1');
    expect(within(progress).getByText('0/1 игр')).toHaveClass(
      'bonus-games-attempt-progress__value',
    );
    expect(screen.getByText('1 из 2 попыток')).toBeInTheDocument();
    expect(screen.getByText('До обновления: 5 сек')).toBeInTheDocument();
    expect(screen.getByText('До обновления: 5 сек').closest('[aria-live]')).toBeNull();
  });

  it.each([
    ['2026-08-25T02:01:46.000Z', 'До обновления: 2 ч 1 мин 46 сек'],
    ['2026-08-29T02:01:46.000Z', 'До обновления: 4 д 2 ч 1 мин'],
  ])('formats the allowance reset %s in readable units', async (resetsAt, expected) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-25T00:00:00.000Z'));
    mockCatalog([card({})], { resetsAt });
    renderCatalog();

    expect(await screen.findByText(expected)).toBeInTheDocument();
  });

  it.each([
    ['speed', 'Скорость'],
    ['endurance', 'Выносливость'],
    ['challenge', 'Испытания'],
  ] as const)(
    'renders completed/total %s games as a semantic progress fill',
    async (skill, label) => {
      localStorage.setItem('bonus-games:last-skill', skill);
      mockCatalog(
        [
          card({
            id: `${skill}-1`,
            skill_code: skill,
            title: `${label} 1`,
            state: 'completed',
            is_completed: true,
          }),
          card({ id: `${skill}-2`, skill_code: skill, title: `${label} 2`, sort_order: 2 }),
        ],
        skill === 'endurance'
          ? { enduranceRemaining: 37 }
          : skill === 'challenge'
            ? { challengeRemaining: 1 }
            : { speedRemaining: 1 },
      );
      renderCatalog();

      const progress = await screen.findByRole('progressbar', {
        name: `Пройдено игр: ${label}`,
      });
      expect(progress).toHaveAttribute('aria-valuenow', '1');
      expect(progress).toHaveAttribute('aria-valuemax', '2');
      expect(progress.querySelector('span')).toHaveStyle({ width: '50%' });
      expect(within(progress).getByText('1/2 игр')).toBeInTheDocument();
      expect(
        screen.getByText(skill === 'endurance' ? '37 из 100 попыток' : '1 из 2 попыток'),
      ).toBeInTheDocument();
    },
  );

  it('refetches the catalog once when the allowance reset countdown reaches zero', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-25T00:00:00.000Z'));
    mockCatalog([card({})], { resetsAt: '2026-08-25T00:00:00.000Z' });
    renderCatalog();

    await waitFor(() =>
      expect(
        vi
          .mocked(globalThis.fetch)
          .mock.calls.filter(([input]) => String(input).endsWith('/api/bonus-games')),
      ).toHaveLength(2),
    );
    expect(screen.getByText('До обновления: 0 сек')).toBeInTheDocument();
  });

  it('keeps the first two beginner games on their normal paths and explains third games without a request', async () => {
    useAuthStore.setState({
      user: {
        id: 'beginner-1',
        displayName: 'Новичок',
        competitionLevel: 'beginner',
      },
    });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 116,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    mockCatalog([
      card({ id: 'speed-1', title: 'Скорость 1', skill_code: 'speed', sort_order: 10 }),
      card({
        id: 'speed-2',
        title: 'Скорость 2',
        skill_code: 'speed',
        sort_order: 20,
        state: 'sequence_locked',
        is_unlocked: false,
        prerequisite: { game_id: 'speed-1', title: 'Скорость 1' },
      }),
      card({
        id: 'speed-3',
        title: 'Скорость 3',
        skill_code: 'speed',
        sort_order: 30,
        state: 'level_locked',
        is_unlocked: false,
      }),
      card({
        id: 'accuracy-1',
        title: 'Точность 1',
        skill_code: 'accuracy',
        sort_order: 10,
        state: 'completed',
        is_completed: true,
      }),
      card({
        id: 'accuracy-2',
        title: 'Точность 2',
        skill_code: 'accuracy',
        sort_order: 20,
        access_type: 'paid',
        unlock_price_stars: 4,
        state: 'purchase_required',
        is_unlocked: false,
        prerequisite: { game_id: 'accuracy-1', title: 'Точность 1' },
      }),
      card({
        id: 'accuracy-3',
        title: 'Точность 3',
        skill_code: 'accuracy',
        sort_order: 30,
        state: 'level_locked',
        is_unlocked: false,
      }),
    ]);
    renderCatalog();

    expect(await screen.findByRole('button', { name: 'Играть' })).toBeEnabled();
    expect(
      within(screen.getByRole('heading', { name: 'Скорость 2' }).closest('article')!).queryByRole(
        'button',
      ),
    ).toBeNull();
    const speedThird = screen.getByRole('heading', { name: 'Скорость 3' }).closest('article')!;
    fireEvent.click(within(speedThird).getByRole('button', { name: 'Закрыта' }));
    expect(useAmateurAccessToastStore.getState()).toMatchObject({
      sequence: 1,
      toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Точность' }));
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeEnabled();
    expect(
      within(screen.getByRole('heading', { name: 'Точность 2' }).closest('article')!).getByRole(
        'button',
        { name: 'Открыть за 4 звезды' },
      ),
    ).toBeEnabled();
    const accuracyThird = screen.getByRole('heading', { name: 'Точность 3' }).closest('article')!;
    fireEvent.click(within(accuracyThird).getByRole('button', { name: 'Закрыта' }));
    expect(useAmateurAccessToastStore.getState()).toMatchObject({
      sequence: 2,
      toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });

    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('does not promote a completed game when the remaining beginner games are level locked', async () => {
    mockCatalog([
      card({ id: 'speed-1', title: 'Скорость 1', state: 'completed', is_completed: true }),
      card({
        id: 'speed-2',
        title: 'Скорость 2',
        sort_order: 20,
        state: 'completed',
        is_completed: true,
      }),
      card({
        id: 'speed-3',
        title: 'Скорость 3',
        sort_order: 30,
        state: 'level_locked',
        is_unlocked: false,
      }),
    ]);

    renderCatalog();

    expect(await screen.findByRole('heading', { name: 'Пройденные · 2' })).toBeInTheDocument();
    expect(screen.queryByText('Текущая игра')).not.toBeInTheDocument();
    const lockedCard = screen.getByRole('heading', { name: 'Скорость 3' }).closest('article')!;
    expect(lockedCard.querySelector('img')).toHaveClass('bonus-game-card__artwork--locked');
  });

  it('shows the paid second-game price in a standard confirmation modal and cancels safely', async () => {
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    mockCatalog([
      card({
        id: 'accuracy-1',
        title: 'Точность 1',
        skill_code: 'accuracy',
        state: 'completed',
        is_completed: true,
      }),
      card({
        id: 'accuracy-2',
        title: 'Точность 2',
        skill_code: 'accuracy',
        sort_order: 2,
        access_type: 'paid',
        unlock_price_stars: 4,
        state: 'purchase_required',
        is_unlocked: false,
      }),
    ]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть за 4 звезды' }));

    const dialog = screen.getByRole('dialog', { name: 'Открыть бонусную игру?' });
    expect(dialog).toHaveClass('modal-card');
    expect(dialog.closest('.modal-backdrop')).not.toBeNull();
    expect(dialog.querySelector('.modal-header .modal-title')).toHaveTextContent(
      'Открыть бонусную игру?',
    );
    expect(dialog.querySelector('.modal-copy')).toHaveTextContent(
      'Открыть «Точность 2» за 4?',
    );
    expect(dialog.querySelector('.modal-actions')).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Открыть за 4 звезды' })).toHaveClass(
      'modal-primary',
      'btn--cta',
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('dialog', { name: 'Открыть бонусную игру?' })).toBeNull();
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('purchases with the confirmed price, refreshes state and then starts through the normal flow', async () => {
    useAuthStore.setState({
      user: {
        id: 'beginner-purchase',
        displayName: 'Новичок',
        competitionLevel: 'beginner',
      },
    });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 116,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    const games = [
      card({
        id: 'accuracy-1',
        title: 'Точность 1',
        skill_code: 'accuracy',
        state: 'completed',
        is_completed: true,
      }),
      card({
        id: 'accuracy-2',
        title: 'Точность 2',
        skill_code: 'accuracy',
        sort_order: 2,
        access_type: 'paid',
        unlock_price_stars: 4,
        state: 'purchase_required',
        is_unlocked: false,
      }),
    ];
    mockCatalog(games, {
      unlockStarBalance: 6,
      dailyAccess: { qualifyingGoals: 117, unlockGoalsRequired: 300 },
    });
    const client = renderCatalog();
    client.setQueryData(['profile'], { starBalance: 10 });
    const invalidateProfile=vi.spyOn(client,'invalidateQueries');

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть за 4 звезды' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Открыть бонусную игру?' })).getByRole('button', {
        name: 'Открыть за 4 звезды',
      }),
    );

    await waitFor(() => expect(screen.getByRole('button', { name: 'Играть' })).toBeEnabled());
    expect(invalidateProfile).toHaveBeenCalledWith({queryKey:['profile']});
    await waitFor(() => expect(useDailyStore.getState().data?.lifetime_total_goals).toBe(117));

    const unlockCall = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([input]) => String(input) === '/api/bonus-games/accuracy-2/unlock');
    expect(unlockCall?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ expected_price_stars: 4 }),
    });

    fireEvent.click(screen.getByRole('button', { name: 'Играть' }));
    fireEvent.click(screen.getByRole('button', { name: 'К игре' }));
    await waitFor(() =>
      expect(screen.getByLabelText('location')).toHaveTextContent(
        '/bonus-games/accuracy-2/play?attempt=attempt-new',
      ),
    );
  });

  it('keeps the purchase modal open with a localized insufficient-stars error', async () => {
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    mockCatalog(
      [
        card({
          id: 'accuracy-2',
          title: 'Точность 2',
          skill_code: 'accuracy',
          sort_order: 2,
          access_type: 'paid',
          unlock_price_stars: 4,
          state: 'purchase_required',
          is_unlocked: false,
        }),
      ],
      {
        unlockFailure: new ApiError(
          409,
          'bonus_insufficient_stars',
          'Недостаточно звёзд для открытия бонус-игры.',
        ),
      },
    );
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть за 4 звезды' }));
    const dialog = screen.getByRole('dialog', { name: 'Открыть бонусную игру?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Открыть за 4 звезды' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Недостаточно звёзд для открытия бонус-игры.',
    );
    expect(dialog).not.toHaveTextContent('bonus_insufficient_stars');
  });

  it('shows one shared toast for a stale purchase rejection without exposing server codes', async () => {
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    mockCatalog(
      [
        card({
          id: 'accuracy-2',
          title: 'Точность 2',
          skill_code: 'accuracy',
          sort_order: 2,
          access_type: 'paid',
          unlock_price_stars: 4,
          state: 'purchase_required',
          is_unlocked: false,
        }),
      ],
      {
        unlockFailure: new ApiError(403, 'amateur_level_required', 'internal policy', {
          goalsRemaining: 184,
          unlockGoalsRequired: 300,
        }),
      },
    );
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть за 4 звезды' }));
    const dialog = screen.getByRole('dialog', { name: 'Открыть бонусную игру?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Открыть за 4 звезды' }));

    await waitFor(() =>
      expect(useAmateurAccessToastStore.getState()).toMatchObject({
        sequence: 1,
        toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
      }),
    );
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(dialog).not.toHaveTextContent('amateur_level_required');
    expect(dialog).not.toHaveTextContent('internal policy');
  });

  it('loads missing beginner progress before explaining a level-locked game', async () => {
    useAuthStore.setState({
      user: {
        id: 'beginner-direct',
        displayName: 'Новичок',
        competitionLevel: 'beginner',
      },
    });
    mockCatalog(
      [
        card({ id: 'speed-1', title: 'Скорость 1' }),
        card({
          id: 'speed-3',
          title: 'Скорость 3',
          sort_order: 30,
          state: 'level_locked',
          is_unlocked: false,
        }),
      ],
      { dailyAccess: { qualifyingGoals: 116, unlockGoalsRequired: 300 } },
    );
    renderCatalog();

    const lockedCard = (await screen.findByRole('heading', { name: 'Скорость 3' })).closest(
      'article',
    )!;
    await waitFor(() => expect(useDailyStore.getState().data).not.toBeNull());
    fireEvent.click(within(lockedCard).getByRole('button', { name: 'Закрыта' }));

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
  });

  it('switches independent skill tabs and remembers the last selected skill', async () => {
    mockCatalog([
      card({ id: 'speed-beach', title: 'Скоростной пляж' }),
      card({ id: 'accuracy-beach', title: 'Точный пляж', skill_code: 'accuracy' }),
    ]);
    renderCatalog();

    expect(await screen.findByRole('tab', { name: 'Скорость' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tablist', { name: 'Навык' })).toHaveClass(
      'section-scene__dock',
    );
    expect(screen.getByRole('tab', { name: 'Скорость' })).toHaveAttribute('aria-selected','true');
    expect(await screen.findByText('Скоростной пляж')).toBeInTheDocument();
    expect(screen.queryByText('Точный пляж')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Точность' }));
    expect(screen.getByText('Точный пляж')).toBeInTheDocument();
    expect(screen.queryByText('Скоростной пляж')).not.toBeInTheDocument();
    expect(localStorage.getItem('bonus-games:last-skill')).toBe('accuracy');
  });

  it('offers to continue the active attempt when starting a game in another skill', async () => {
    mockCatalog([
      card({
        id: 'speed-beach',
        title: 'Скоростной пляж',
        state: 'in_progress',
        active_attempt: {
          id: 'attempt-speed',
          game_id: 'speed-beach',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
      card({ id: 'accuracy-beach', title: 'Точный пляж', skill_code: 'accuracy' }),
    ]);
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    renderCatalog();

    const play = await screen.findByRole('button', { name: 'Играть' });
    expect(play).toBeEnabled();
    fireEvent.click(play);

    const dialog = screen.getByRole('dialog', { name: 'Уже идёт другая игра' });
    expect(dialog).toHaveTextContent('Скорость · Скоростной пляж');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить текущую' }));

    expect(screen.getByLabelText('location')).toHaveTextContent(
      '/bonus-games/speed-beach/play?attempt=attempt-speed',
    );
  });

  it('explains a level-locked game without offering to abandon an active attempt', async () => {
    useAuthStore.setState({
      user: {
        id: 'beginner-active',
        displayName: 'Новичок',
        competitionLevel: 'beginner',
      },
    });
    useDailyStore.setState({
      data: {
        lifetime_total_goals: 116,
        amateur_unlock_goals_required: 300,
      } as DailyStateResponse,
    });
    mockCatalog([
      card({
        id: 'speed-beach',
        title: 'Скоростной пляж',
        state: 'in_progress',
        active_attempt: {
          id: 'attempt-speed',
          game_id: 'speed-beach',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
      card({
        id: 'accuracy-locked',
        title: 'Закрытая точность',
        skill_code: 'accuracy',
        state: 'level_locked',
        is_unlocked: false,
      }),
    ]);
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Закрыта' }));

    expect(screen.queryByRole('dialog', { name: 'Уже идёт другая игра' })).toBeNull();
    expect(useAmateurAccessToastStore.getState()).toMatchObject({
      sequence: 1,
      toast: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('abandons the active attempt before starting the selected game', async () => {
    mockCatalog([
      card({
        id: 'speed-beach',
        title: 'Скоростной пляж',
        state: 'in_progress',
        active_attempt: {
          id: 'attempt-speed',
          game_id: 'speed-beach',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
      card({ id: 'accuracy-beach', title: 'Точный пляж', skill_code: 'accuracy' }),
    ]);
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    const switchButton = within(
      screen.getByRole('dialog', { name: 'Уже идёт другая игра' }),
    ).getByRole('button', { name: 'Завершить и начать эту' });
    fireEvent.click(switchButton);
    fireEvent.click(await screen.findByRole('button', { name: 'К игре' }));

    await waitFor(() =>
      expect(screen.getByLabelText('location')).toHaveTextContent(
        '/bonus-games/accuracy-beach/play?attempt=attempt-new',
      ),
    );
    const postUrls = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([, init]) => init?.method === 'POST')
      .map(([input]) => String(input));
    expect(postUrls).toEqual([
      '/api/bonus-games/attempts/attempt-speed/abandon',
      '/api/bonus-games/accuracy-beach/attempts',
    ]);
  });

  it('shows the subsection title without repeating the parent sections label', async () => {
    mockCatalog([]);
    renderCatalog();

    expect(await screen.findByRole('heading', { name: 'Бонусные игры' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Разделы любителей' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Назад' })).toBeInTheDocument();
    expect(screen.queryByText('Разделы')).not.toBeInTheDocument();
  });

  it('returns from bonus games to the Sections tab', async () => {
    mockCatalog([]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Назад' }));

    expect(screen.getByLabelText('location')).toHaveTextContent(/^\/sections$/);
  });

  it('explains the bonus game rules in an accessible modal', async () => {
    mockCatalog([card({})]);
    renderCatalog();

    const infoButton = await screen.findByRole('button', { name: 'Правила бонусных игр' });
    infoButton.focus();
    fireEvent.click(infoButton);

    const dialog = screen.getByRole('dialog', { name: 'Правила бонусных игр' });
    expect(dialog).toHaveTextContent('Игры открываются последовательно');
    expect(dialog).toHaveTextContent('начисляются только за первое прохождение');
    expect(dialog).not.toHaveTextContent('площадка открывается для домашних матчей');

    fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
    expect(screen.queryByRole('dialog', { name: 'Правила бонусных игр' })).not.toBeInTheDocument();
    expect(infoButton).toHaveFocus();
  });

  it('marks a failed catalog request as a high-contrast arena notice', async () => {
    mockCatalog([], { catalogFailure: new TypeError('Network unavailable') });
    renderCatalog();

    expect(await screen.findByRole('alert')).toHaveClass(
      'bonus-games-catalog__notice',
      'bonus-games-catalog__notice--error',
    );
  });

  it('maps completed, available, progression-locked and purchase-required cards to visual statuses', async () => {
    mockCatalog([
      card({ id: 'beach', title: 'Пляж', state: 'completed', is_completed: true }),
      card({
        id: 'ski-resort',
        slug: 'ski-resort',
        title: 'Горнолыжный курорт',
        state: 'sequence_locked',
        is_unlocked: false,
        prerequisite: { game_id: 'beach', title: 'Пляж' },
      }),
      card({
        id: 'pirate-bay',
        slug: 'pirate-bay',
        title: 'Пиратская бухта',
        state: 'available',
      }),
      card({
        id: 'paid-game',
        title: 'Платная игра',
        sort_order: 4,
        state: 'purchase_required',
        access_type: 'paid',
        unlock_price_stars: 4,
        is_unlocked: false,
      }),
    ]);
    renderCatalog();

    const playControl = await screen.findByRole('button', { name: 'Играть' });
    const repeatControl = screen.getByRole('button', { name: 'Повторить' });
    expect(playControl).toHaveClass('bonus-game-card__hit-area');
    expect(repeatControl).toHaveClass('bonus-game-card__hit-area');
    expect(screen.queryByRole('button', { name: 'Закрыта' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Дальше' })).toHaveClass(
      'section-label',
      'sections-group__title',
    );
    const completedCard = screen.getByRole('heading', { name: 'Пляж' }).closest('article')!;
    const availableCard = screen
      .getByRole('heading', { name: 'Пиратская бухта' })
      .closest('article')!;
    const lockedCard = screen
      .getByRole('heading', { name: 'Горнолыжный курорт' })
      .closest('article')!;
    const paidCard = screen.getByRole('heading', { name: 'Платная игра' }).closest('article')!;
    expect(within(completedCard).getByText('Пройдена')).toHaveClass(
      'bonus-game-card__status--completed',
      'training-exercise-card__stage--complete',
    );
    expect(within(availableCard).getByText('Не пройдена')).toHaveClass(
      'bonus-game-card__status--available',
      'training-exercise-card__stage--available',
    );
    expect(within(lockedCard).getByText('Закрыта')).toHaveClass(
      'bonus-game-card__status--locked',
      'training-exercise-card__stage--locked',
    );
    expect(within(paidCard).getByText('Закрыта')).toHaveClass(
      'bonus-game-card__status--locked',
      'training-exercise-card__stage--locked',
    );
    for (const cardElement of [completedCard, availableCard, lockedCard, paidCard]) {
      expect(
        within(cardElement.querySelector('.bonus-game-card__content')!).getByText(
          /Пройдена|Не пройдена|Закрыта/,
        ),
      ).toHaveClass('bonus-game-card__status');
      expect(
        cardElement.querySelector('.bonus-game-card__artwork-frame .bonus-game-card__status'),
      ).toBeNull();
    }
    expect(within(availableCard).getByRole('img')).not.toHaveClass(
      'bonus-game-card__artwork--locked',
    );
    expect(availableCard.querySelector('.bonus-game-card__chevron')).not.toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(within(lockedCard).queryByLabelText('Игра пройдена')).toBeNull();
    expect(within(paidCard).queryByLabelText('Игра пройдена')).toBeNull();
    expect(screen.queryByText('Нужно пройти: Пляж')).not.toBeInTheDocument();
    expect(screen.queryByText('Готова к игре')).not.toBeInTheDocument();
  });

  it('renders completed games as compact cards with a completion marker', async () => {
    mockCatalog([
      card({
        id: 'beach',
        title: 'Пляж',
        state: 'completed',
        is_completed: true,
      }),
      card({ id: 'resort', title: 'Курорт', sort_order: 2, state: 'available' }),
    ]);
    renderCatalog();

    const completedCard = (await screen.findByRole('heading', { name: 'Пляж' })).closest('article');
    expect(screen.getByRole('heading', { name: 'Пройденные · 1' })).toBeInTheDocument();
    expect(document.querySelector('details.bonus-games-group')).toBeNull();
    expect(completedCard).not.toBeNull();
    expect(completedCard).toHaveClass('bonus-game-card--compact', 'bonus-game-card--completed');
    const completionMarker = within(completedCard!).getByLabelText('Игра пройдена');
    expect(completionMarker).toHaveClass('bonus-game-card__completion-badge');
    expect(completionMarker.parentElement).toHaveClass('bonus-game-card__artwork-frame');
    expect(completionMarker).not.toHaveTextContent('Пройдено');
    expect(completedCard!.querySelector('.bonus-game-card__completion')).toBeNull();
    expect(within(completedCard!).getByRole('button', { name: 'Повторить' })).toHaveClass(
      'bonus-game-card__hit-area',
    );
    expect(completedCard!.querySelector('.bonus-game-card__action')).toBeNull();
    expect(within(completedCard!).getByLabelText('Монеты: 100')).toBeInTheDocument();
    expect(completedCard!.querySelector('.bonus-game-card__reward')).toHaveClass(
      'bonus-game-card__reward--muted',
    );
  });

  it('shows every completed game in the compact list when the skill has no current game', async () => {
    mockCatalog(
      Array.from({ length: 10 }, (_, index) =>
        card({
          id: `completed-${index + 1}`,
          slug: `completed-${index + 1}`,
          title: index === 9 ? 'Космос' : `Игра ${index + 1}`,
          sort_order: index + 1,
          state: 'completed',
          is_completed: true,
        }),
      ),
    );
    renderCatalog();

    expect(await screen.findByRole('heading', { name: 'Пройденные · 10' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Текущая игра' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Повторить' })).toHaveLength(10);
    expect(screen.getByRole('heading', { name: 'Космос' }).closest('article')).toHaveClass(
      'bonus-game-card--compact',
      'bonus-game-card--completed',
    );
  });

  it('keeps a reserved chevron slot and splits compact game rules into two lines', async () => {
    mockCatalog([
      card({ id: 'beach', title: 'Пляж', state: 'completed', is_completed: true }),
      card({
        id: 'resort',
        title: 'Курорт',
        sort_order: 2,
        state: 'available',
      }),
      card({
        id: 'locked-resort',
        title: 'Закрытый курорт',
        sort_order: 3,
        state: 'sequence_locked',
        is_unlocked: false,
      }),
    ]);
    renderCatalog();

    const compactCard = (await screen.findByRole('heading', { name: 'Пляж' })).closest('article');
    const availableCard = screen.getByRole('heading', { name: 'Курорт' }).closest('article');
    const lockedCard = screen.getByRole('heading', { name: 'Закрытый курорт' }).closest('article');
    expect(compactCard).not.toBeNull();
    expect(compactCard).toHaveClass('bonus-game-card--compact');
    expect(within(compactCard!).getByText('18 голов из 30 бросков')).toHaveClass(
      'bonus-game-card__details-primary',
    );
    expect(within(compactCard!).getByText('1 период · 30 бросков')).toHaveClass(
      'bonus-game-card__details-secondary',
    );
    expect(availableCard!.querySelector('.bonus-game-card__chevron')).toHaveClass('card-chevron');
    expect(availableCard!.querySelector('.bonus-game-card__chevron')).not.toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(lockedCard!.querySelector('.bonus-game-card__chevron')).toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(lockedCard!.querySelector('.bonus-game-card__chevron')).toBeInTheDocument();
    expect(within(lockedCard!).getByText('Закрыта')).toHaveClass('bonus-game-card__status--locked');
  });

  it('keeps an active attempt yellow, resumable, and separate from the remaining allowance', async () => {
    mockCatalog(
      [
        card({
          id: 'active-game',
          title: 'Активная игра',
          state: 'in_progress',
          active_attempt: {
            id: 'attempt-active',
            game_id: 'active-game',
            state: 'period_active',
            current_period: 1,
            period_started_at: '2026-08-26T12:00:00.000Z',
            break_started_at: null,
            goal_window_started_at: null,
            goal_window_ends_at: null,
            shots_taken: 4,
            goals: 2,
            total_points: 0,
          },
        }),
      ],
      { speedRemaining: 1 },
    );
    renderCatalog();

    const progress = await screen.findByRole('progressbar', { name: 'Пройдено игр: Скорость' });
    const activeCard = screen.getByRole('heading', { name: 'Активная игра' }).closest('article')!;
    expect(progress).toHaveAttribute('aria-valuenow', '0');
    expect(within(activeCard).getByText('Не пройдена')).toHaveClass(
      'bonus-game-card__status--available',
    );
    expect(activeCard.querySelector('.bonus-game-card__chevron')).not.toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(within(activeCard).queryByLabelText('Игра пройдена')).toBeNull();
  });

  it('places the completion badge inside featured artwork too', async () => {
    mockCatalog([
      card({
        id: 'completed-active',
        title: 'Пройденная активная',
        state: 'completed',
        is_completed: true,
        active_attempt: {
          id: 'attempt-completed',
          game_id: 'completed-active',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          goal_window_started_at: null,
          goal_window_ends_at: null,
          shots_taken: 4,
          goals: 2,
          total_points: 0,
        },
      }),
    ]);
    renderCatalog();

    const featuredCard = (
      await screen.findByRole('heading', {
        name: 'Пройденная активная',
      })
    ).closest('article')!;
    expect(featuredCard).toHaveClass('bonus-game-card--featured');
    const artwork = featuredCard.querySelector<HTMLElement>('.bonus-game-card__artwork-frame')!;
    expect(within(artwork).getByLabelText('Игра пройдена')).toHaveClass(
      'bonus-game-card__completion-badge',
    );
  });

  it('shows a chevron only for an available game or an unfinished attempt', async () => {
    mockCatalog([
      card({ id: 'available-game', title: 'Доступная игра', state: 'available' }),
      card({
        id: 'level-locked-game',
        title: 'Любительская игра',
        sort_order: 2,
        state: 'level_locked',
        is_unlocked: false,
      }),
      card({
        id: 'purchase-required-game',
        title: 'Платная игра',
        sort_order: 3,
        state: 'purchase_required',
        is_unlocked: false,
      }),
    ]);
    renderCatalog();

    const availableCard = (await screen.findByRole('heading', { name: 'Доступная игра' })).closest(
      'article',
    );
    const levelLockedCard = screen
      .getByRole('heading', { name: 'Любительская игра' })
      .closest('article');
    const purchaseRequiredCard = screen
      .getByRole('heading', { name: 'Платная игра' })
      .closest('article');
    expect(availableCard).not.toBeNull();
    expect(levelLockedCard).not.toBeNull();
    expect(purchaseRequiredCard).not.toBeNull();
    expect(availableCard!.querySelector('.bonus-game-card__chevron')).not.toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(levelLockedCard!.querySelector('.bonus-game-card__chevron')).toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
    expect(purchaseRequiredCard!.querySelector('.bonus-game-card__chevron')).toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
  });

  it('keeps a chevron on an unfinished featured game after new attempts run out', async () => {
    mockCatalog(
      [
        card({
          id: 'active-game',
          title: 'Незавершённая игра',
          state: 'in_progress',
          active_attempt: {
            id: 'attempt-active',
            game_id: 'active-game',
            state: 'period_active',
            current_period: 1,
            period_started_at: '2026-08-26T12:00:00.000Z',
            break_started_at: null,
            shots_taken: 4,
            goals: 2,
          },
        }),
      ],
      { speedRemaining: 0 },
    );
    renderCatalog();

    const activeCard = (await screen.findByRole('heading', { name: 'Незавершённая игра' })).closest(
      'article',
    );
    expect(activeCard).not.toBeNull();
    expect(activeCard).toHaveClass('bonus-game-card--featured');
    expect(activeCard!.querySelector('.bonus-game-card__chevron')).not.toHaveClass(
      'bonus-game-card__chevron--hidden',
    );
  });

  it('keeps a conflicting repeat card actionable through the card-wide control', async () => {
    mockCatalog([
      card({ id: 'speed-beach', state: 'completed', is_completed: true }),
      card({
        id: 'accuracy-beach',
        skill_code: 'accuracy',
        state: 'in_progress',
        active_attempt: {
          id: 'attempt-accuracy',
          game_id: 'accuracy-beach',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
    ]);
    renderCatalog();

    const repeatButton = await screen.findByRole('button', { name: 'Повторить' });
    expect(repeatButton).toBeEnabled();
    expect(repeatButton).toHaveClass('bonus-game-card__hit-area');
    fireEvent.click(repeatButton);
    expect(screen.getByRole('dialog', { name: 'Уже идёт другая игра' })).toBeInTheDocument();
  });

  it('keeps the featured card artwork wide and focused on the upper location', async () => {
    mockCatalog([card({ id: 'north-pole', slug: 'north-pole', title: 'Северный полюс' })]);
    renderCatalog();

    const artwork = await screen.findByAltText('Площадка «Пляж»');
    expect(artwork).toHaveAttribute(
      'src',
      '/bonus-games/arenas/featured/beach.webp?v=20261001-nhl-city-tours-v1',
    );
    expect(artwork).toHaveStyle({ objectPosition: 'center top' });
    expect(artwork.parentElement).toHaveClass('bonus-game-card__artwork-frame');
  });

  it('gives the featured World Tour card a landmark-forward crop', async () => {
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    mockCatalog([
      card({
        id: 'accuracy-moscow',
        slug: 'accuracy-moscow',
        title: 'Москва',
        skill_code: 'accuracy',
        arena: {
          id: 'arena-moscow',
          slug: 'accuracy-world-tour-moscow',
          title: 'Москва',
          artwork_url: '/bonus-games/world-tour/arenas/moscow.webp',
          thumbnail_url: '/bonus-games/world-tour/previews/moscow.webp',
        },
      }),
    ]);
    renderCatalog();

    const artwork = await screen.findByAltText('Площадка «Москва»');
    expect(artwork.closest('article')).toHaveClass('bonus-game-card--world-tour');
    expect(artwork).toHaveStyle({ objectPosition: 'center 50%' });
  });

  it('opens the server-reported active attempt when continuing a game', async () => {
    mockCatalog([
      card({
        id: 'beach',
        state: 'in_progress',
        active_attempt: {
          id: 'attempt-1',
          game_id: 'beach',
          state: 'idle',
          current_period: 1,
          period_started_at: null,
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
    ]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));

    expect(screen.getByLabelText('location')).toHaveTextContent(
      '/bonus-games/beach/play?attempt=attempt-1',
    );
  });

  it('continues a snapshotted active attempt after its game is archived', async () => {
    mockCatalog([
      card({
        id: 'beach',
        state: 'archived',
        active_attempt: {
          id: 'attempt-archived',
          game_id: 'beach',
          state: 'idle',
          current_period: 1,
          period_started_at: null,
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
    ]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));

    expect(screen.getByLabelText('location')).toHaveTextContent(
      '/bonus-games/beach/play?attempt=attempt-archived',
    );
  });

  it('keeps an active snapshotted attempt as the focus after switching to its skill', async () => {
    mockCatalog([
      card({
        id: 'archived-beach',
        title: 'Архивный пляж',
        skill_code: 'accuracy',
        state: 'archived',
        active_attempt: {
          id: 'attempt-archived',
          game_id: 'archived-beach',
          state: 'period_active',
          current_period: 1,
          period_started_at: '2026-08-26T12:00:00.000Z',
          break_started_at: null,
          shots_taken: 4,
          goals: 2,
        },
      }),
      card({
        id: 'available-resort',
        title: 'Доступный курорт',
        skill_code: 'accuracy',
        sort_order: 2,
        state: 'available',
      }),
    ]);
    localStorage.setItem('bonus-games:last-skill', 'accuracy');
    renderCatalog();

    const focus = await screen.findByRole('region', { name: 'Текущая игра' });
    expect(within(focus).getByRole('heading', { name: 'Архивный пляж' })).toBeInTheDocument();
    expect(within(focus).getByRole('button', { name: 'Продолжить' })).toBeInTheDocument();
  });

  it('uses the authoritative arena thumbnail for the featured card', async () => {
    mockCatalog([
      card({
        preview_artwork_url: 'https://media.example.test/beach-preview.webp?generation=9',
        arena: {
          id: 'arena-beach',
          slug: 'beach',
          title: 'Пляж',
          artwork_url: 'https://media.example.test/beach.webp?generation=7',
          thumbnail_url: 'https://media.example.test/beach-thumb.webp?generation=8',
        },
      }),
    ]);
    renderCatalog();

    expect(await screen.findByAltText('Площадка «Пляж»')).toHaveAttribute(
      'src',
      'https://media.example.test/beach-thumb.webp?generation=8',
    );
  });

  it('cache-busts bundled arena artwork so newly deployed ice textures are visible', async () => {
    mockCatalog([card({})]);
    renderCatalog();

    expect(await screen.findByAltText('Площадка «Пляж»')).toHaveAttribute(
      'src',
      '/bonus-games/arenas/featured/beach.webp?v=20261001-nhl-city-tours-v1',
    );
  });

  it('uses square goalie-free arena artwork for compact future cards', async () => {
    mockCatalog([
      card({ id: 'beach', title: 'Пляж' }),
      card({
        id: 'resort',
        title: 'Курорт',
        sort_order: 2,
        state: 'sequence_locked',
        preview_artwork_url: 'https://media.example.test/resort-preview.webp',
        arena: {
          id: 'arena-resort',
          slug: 'resort',
          title: 'Курорт',
          artwork_url: 'https://media.example.test/resort.webp',
          thumbnail_url: 'https://media.example.test/resort-thumb.webp',
        },
      }),
    ]);
    renderCatalog();

    const artwork = await screen.findByAltText('Площадка «Курорт»');
    expect(artwork).toHaveAttribute('src', 'https://media.example.test/resort-thumb.webp');
    expect(artwork).toHaveStyle({ objectPosition: 'center top' });
    expect(artwork).toHaveClass('bonus-game-card__artwork--locked');
  });

  it('renders purchase-required game artwork in black and white', async () => {
    mockCatalog([
      card({ id: 'beach', title: 'Пляж' }),
      card({
        id: 'paid-game',
        title: 'Платная игра',
        sort_order: 2,
        state: 'purchase_required',
        access_type: 'paid',
        unlock_price_stars: 5,
      }),
    ]);
    renderCatalog();

    const paidCard = (await screen.findByRole('heading', { name: 'Платная игра' })).closest(
      'article',
    );
    expect(paidCard).not.toBeNull();
    expect(within(paidCard!).getByRole('img')).toHaveClass('bonus-game-card__artwork--locked');
  });

  it('labels the featured qualification as the current game', async () => {
    mockCatalog([card({})]);
    renderCatalog();

    expect(await screen.findByRole('heading', { name: 'Текущая игра' })).toHaveClass(
      'section-label',
      'sections-group__title',
    );
  });

  it('shows only non-zero first-clear rewards in compact future cards', async () => {
    mockCatalog([
      card({ id: 'beach', title: 'Пляж', reward: { coins: 0, stars: 0, experience: 0 } }),
      card({
        id: 'resort',
        title: 'Курорт',
        sort_order: 2,
        state: 'sequence_locked',
        reward: { coins: 21, stars: 0, experience: 25 },
      }),
    ]);
    renderCatalog();

    const compactCard = (await screen.findByRole('heading', { name: 'Курорт' })).closest('article');
    expect(compactCard).not.toBeNull();
    expect(within(compactCard!).getByLabelText('Монеты: 21')).toHaveTextContent('21');
    expect(within(compactCard!).getByLabelText('Опыт: 25')).toHaveTextContent('25');
    expect(within(compactCard!).queryByLabelText('Звёзды: 0')).not.toBeInTheDocument();
    expect(within(compactCard!).queryByText('За первое прохождение')).not.toBeInTheDocument();
  });

  it('renders first-clear rewards as accessible resource icons', async () => {
    mockCatalog([
      card({
        state: 'available',
        target_goals: 21,
        qualification_rules: { type: 'goals_from_shots', targetGoals: 21, shotsLimit: 21 },
        total_periods: 2,
        period_rules: [
          { ...card({}).period_rules[0], shots_limit: 5 },
          { ...card({}).period_rules[0], period_number: 2, shots_limit: 16 },
        ],
        reward: { coins: 21, stars: 22, experience: 25 },
      }),
    ]);
    renderCatalog();

    expect(await screen.findByText('21 голов из 21 бросков')).toHaveClass(
      'bonus-game-card__details-primary',
    );
    expect(screen.getByText('2 периода · 21 бросок')).toHaveClass(
      'bonus-game-card__details-secondary',
    );
    expect(screen.getByText('За первое прохождение:')).toBeInTheDocument();
    expect(screen.getByLabelText('Монеты: 21')).toHaveTextContent('21');
    expect(screen.getByLabelText('Звёзды: 22')).toHaveTextContent('22');
    expect(screen.getByLabelText('Опыт: 25')).toHaveTextContent('25');
    expect(screen.queryByText(/Новая домашняя площадка:/)).not.toBeInTheDocument();
  });

  it('omits zero first-clear rewards and the whole reward block when all values are zero', async () => {
    mockCatalog([
      card({ id: 'some-rewards', reward: { coins: 0, stars: 3, experience: 0 } }),
      card({
        id: 'no-rewards',
        title: 'Без награды',
        reward: { coins: 0, stars: 0, experience: 0 },
      }),
    ]);
    renderCatalog();

    expect(await screen.findByLabelText('Звёзды: 3')).toHaveTextContent('3');
    expect(screen.queryByLabelText('Монеты: 0')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Опыт: 0')).not.toBeInTheDocument();
    expect(screen.getAllByText('За первое прохождение:')).toHaveLength(1);
  });

  it('keeps the created attempt id in the play URL for durable reload', async () => {
    mockCatalog([card({})]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    expect(screen.getByRole('dialog', { name: /Описание игры/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'К игре' }));

    await waitFor(() =>
      expect(screen.getByLabelText('location')).toHaveTextContent(
        '/bonus-games/00000000-0000-4000-8000-000000000601/play?attempt=attempt-new',
      ),
    );
    expect(useBonusGameStore.getState().attempt?.id).toBe('attempt-new');
  });

  it('shows the description before creating an attempt and closes it without spending one', async () => {
    mockCatalog([card({ title: 'Скоростной пляж' })]);
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));

    const dialog = screen.getByRole('dialog', { name: 'Описание игры «Скоростной пляж»' });
    expect(dialog).toHaveTextContent('18 голов из 30 бросков');
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));

    expect(screen.queryByRole('dialog', { name: 'Описание игры «Скоростной пляж»' })).toBeNull();
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('shows two independent daily attempt allowances', async () => {
    mockCatalog(
      [
        card({ id: 'speed-game' }),
        card({ id: 'accuracy-game', skill_code: 'accuracy', title: 'Точная игра' }),
      ],
      { speedRemaining: 1, accuracyRemaining: 2 },
    );
    renderCatalog();

    expect(
      await screen.findByRole('progressbar', { name: 'Пройдено игр: Скорость' }),
    ).toHaveAttribute('aria-valuenow', '0');
    fireEvent.click(screen.getByRole('tab', { name: 'Точность' }));
    expect(screen.getByRole('progressbar', { name: 'Пройдено игр: Точность' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
  });

  it('retains the first three visible arenas and the featured launch preview', async () => {
    mockCatalog([
      card({
        id: 'speed-1',
        sort_order: 1,
        arena: {
          id: 'arena-1',
          slug: 'speed-1',
          title: 'Первая',
          artwork_url: '/bonus-games/arenas/speed-1.webp',
          thumbnail_url: '/bonus-games/arenas/speed-1.webp',
        },
      }),
      card({
        id: 'speed-2',
        sort_order: 2,
        state: 'sequence_locked',
        is_unlocked: false,
        arena: {
          id: 'arena-2',
          slug: 'speed-2',
          title: 'Вторая',
          artwork_url: '/bonus-games/arenas/speed-2.webp',
          thumbnail_url: '/bonus-games/arenas/speed-2.webp',
        },
      }),
      card({
        id: 'speed-3',
        sort_order: 3,
        state: 'sequence_locked',
        is_unlocked: false,
        arena: {
          id: 'arena-3',
          slug: 'speed-3',
          title: 'Третья',
          artwork_url: '/bonus-games/arenas/speed-3.webp',
          thumbnail_url: '/bonus-games/arenas/speed-3.webp',
        },
      }),
      card({
        id: 'speed-4',
        sort_order: 4,
        state: 'sequence_locked',
        is_unlocked: false,
        arena: {
          id: 'arena-4',
          slug: 'speed-4',
          title: 'Четвёртая',
          artwork_url: '/bonus-games/arenas/speed-4.webp',
          thumbnail_url: '/bonus-games/arenas/speed-4.webp',
        },
      }),
    ]);
    renderCatalog();

    await screen.findByAltText('Площадка «Вторая»');

    expect(screen.getByAltText('Площадка «Вторая»')).toHaveAttribute('loading', 'lazy');

    await waitFor(() =>
      expect(preloadArtwork).toHaveBeenCalledWith([
        '/bonus-games/arenas/featured/speed-1.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/previews/beach.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/arenas/compact/speed-2.webp?v=20261001-nhl-city-tours-v1',
        '/bonus-games/arenas/compact/speed-3.webp?v=20261001-nhl-city-tours-v1',
      ]),
    );
  });

  it('blocks a new attempt when the selected skill has no attempts left', async () => {
    mockCatalog([card({})], { speedRemaining: 0 });
    renderCatalog();

    expect(await screen.findByText('0 из 2 попыток')).toBeInTheDocument();
    expect(screen.getByText('0/1 игр')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Попытки закончились' }));
    expect(within(await screen.findByRole('dialog')).getByRole('button',{name:'Попытки закончились'})).toBeDisabled();
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('marks the next game unavailable when the daily attempts are exhausted', async () => {
    mockCatalog(
      [
        card({ id: 'completed-1', title: 'Первая игра', state: 'completed', is_completed: true }),
        card({
          id: 'completed-2',
          title: 'Вторая игра',
          sort_order: 2,
          state: 'completed',
          is_completed: true,
        }),
        card({ id: 'next-game', title: 'Третья игра', sort_order: 3 }),
      ],
      { speedRemaining: 0 },
    );
    renderCatalog();

    const nextGame = (await screen.findByRole('heading', { name: 'Третья игра' })).closest(
      'article',
    );
    expect(nextGame).not.toBeNull();
    expect(within(nextGame!).getByAltText('Площадка «Пляж»')).not.toHaveClass(
      'bonus-game-card__artwork--locked',
    );
    expect(within(nextGame!).getByText('Не пройдена')).toHaveClass(
      'bonus-game-card__status--available',
    );
    expect(within(nextGame!).getByRole('button', { name: 'Попытки закончились' })).not.toBeDisabled();
    fireEvent.click(within(nextGame!).getByRole('button', {name:'Попытки закончились'}));
    const preview = await screen.findByRole('dialog');
    expect(within(preview).getByRole('button', {name:'Попытки закончились'})).toBeDisabled();

  });

  it('does not expose a rejected catalog request error', async () => {
    mockCatalog([], { catalogFailure: new TypeError('private network topology') });
    renderCatalog();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не удалось выполнить запрос. Попробуйте ещё раз.',
    );
    expect(screen.queryByText('private network topology')).toBeNull();
  });

  it('does not expose an unknown start error', async () => {
    mockCatalog([card({})], { startFailure: 'private start failure' });
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    fireEvent.click(screen.getByRole('button', { name: 'К игре' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не удалось выполнить запрос. Попробуйте ещё раз.',
    );
    expect(screen.queryByText('private start failure')).toBeNull();
  });

  it('keeps the generic fallback when Amateur access details are malformed', async () => {
    mockCatalog([card({})], {
      startFailure: new ApiError(
        403,
        'amateur_level_required',
        'Не удалось выполнить запрос. Попробуйте ещё раз.',
        { goalsRemaining: 'unknown' },
      ),
    });
    renderCatalog();

    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    fireEvent.click(screen.getByRole('button', { name: 'К игре' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не удалось выполнить запрос. Попробуйте ещё раз.',
    );
    expect(useAmateurAccessToastStore.getState()).toMatchObject({ sequence: 0, toast: null });
  });

  it('does not request inventory balances or paid unlocks', async () => {
    mockCatalog([card({})]);
    renderCatalog();

    await screen.findByRole('button', { name: 'Играть' });
    const urls = vi.mocked(globalThis.fetch).mock.calls.map(([input]) => String(input));
    expect(urls).not.toContain('/api/inventory/me');
    expect(urls.some((url) => url.endsWith('/unlock'))).toBe(false);
    expect(screen.queryByText(/Открыть за/)).not.toBeInTheDocument();
  });
});

it('opens the ski resort in production', async () => {
  vi.stubEnv('DEV',false);vi.stubEnv('VITE_CHALLENGES_ENABLED','false');localStorage.clear();
  mockCatalog([card({title:'Курорт',slug:'challenge-ski-resort',skill_code:'challenge'})]);
  try {
    renderCatalog();fireEvent.click(await screen.findByRole('tab',{name:'Испытания'}));
    fireEvent.click(await screen.findByRole('button',{name:'Играть'}));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('Локация в разработке')).not.toBeInTheDocument();
  } finally {vi.unstubAllEnvs();}
});

it('opens completed game rankings after all attempts have been used', async () => {
  localStorage.clear();
  mockCatalog([card({state:'completed',is_completed:true})],{speedRemaining:0});
  renderCatalog();fireEvent.click(await screen.findByRole('button',{name:'Попытки закончились'}));
  const preview=await screen.findByRole('dialog');
  expect(within(preview).getByRole('button',{name:'Попытки закончились'})).toBeDisabled();
  fireEvent.click(within(preview).getByRole('button',{name:'Рейтинг игроков'}));
  expect(await screen.findByRole('dialog',{name:/Рекорды:/})).toBeInTheDocument();
});

it('opens the challenges section but blocks unreleased locations in production', async () => {
  vi.stubEnv('DEV', false);
  localStorage.clear();
  mockCatalog([card({ title: 'Закрытый двор', slug: 'challenge-cyberpunk-yard', skill_code: 'challenge', state: 'sequence_locked' })]);
  try {
    renderCatalog();
    fireEvent.click(await screen.findByRole('tab', { name: 'Испытания' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Закрыта' }));
    expect(await screen.findByText('Локация в разработке')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } finally { vi.unstubAllEnvs(); }
});

it('renders Beach guidance as separate items with the target icon', async () => {
  vi.stubEnv('DEV', true);
  localStorage.clear();
  mockCatalog([card({slug: 'challenge-beach', skill_code: 'challenge', preview_title: 'Жаркий матч',
    challenge_environment: {beach: {interactive: {version: 1, wind: []}}}})]);
  try {
    renderCatalog();
    fireEvent.click(await screen.findByRole('tab', {name: 'Испытания'}));
    fireEvent.click(await screen.findByRole('button', {name: 'Играть'}));
    const dialog = screen.getByRole('dialog', {name: 'Описание игры «Пляж»'});
    expect(within(dialog).getByRole('heading', {name: 'Жаркий матч'})).toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(4);
    expect(dialog).toHaveTextContent('Ветер периодически сносит игрока, вратаря или ворота назад.');
    expect(dialog.querySelector('.bonus-game-preview-modal__condition svg')).not.toBeNull();
  } finally {vi.unstubAllEnvs();}
});

it('renders ski slope rules and the target icon only for the new ski catalog',async()=>{
  vi.stubEnv('DEV',true);localStorage.clear();
  mockCatalog([card({slug:'challenge-ski-resort',skill_code:'challenge',title:'Горнолыжный курорт',preview_title:'По склону',preview_story:'С горы надвигается лавина.',challenge_environment:{ski:{version:1,seed:'',durationMs:180000}}})]);
  try {renderCatalog();fireEvent.click(await screen.findByRole('tab',{name:'Испытания'}));fireEvent.click(await screen.findByRole('button',{name:'Играть'}));
    const dialog=screen.getByRole('dialog',{name:'Описание игры «Горнолыжный курорт»'});
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(4);
    expect(dialog).toHaveTextContent('Во время соскальзывания и передышки игрок не может бросать.');
    expect(dialog.querySelector('.bonus-game-preview-modal__condition svg')).not.toBeNull();
  } finally {vi.unstubAllEnvs();}
});

it('selects cumulative challenge levels and shows the selected first-clear reward', async () => {
  vi.stubEnv('DEV', true);
  localStorage.clear();
  mockCatalog([card({ slug: 'challenge-beach', skill_code: 'challenge', levels: [
    { level: 1, preview_story: 'История ветра', preview_artwork_url: '/wind.webp', is_unlocked: true, is_completed: true, reward: { coins: 0, stars: 10, experience: 20 } },
    { level: 2, preview_story: 'История луж', preview_artwork_url: '/puddles.webp', is_unlocked: true, is_completed: false, reward: { coins: 0, stars: 20, experience: 40 } },
    { level: 3, is_unlocked: false, is_completed: false, reward: { coins: 0, stars: 30, experience: 60 } },
  ], challenge_environment: { beach: { interactive: { version: 1, wind: [] } } } })]);
  try {
    renderCatalog();
    fireEvent.click(await screen.findByRole('tab', { name: 'Испытания' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Уровень 1/ }));
    expect(dialog).toHaveTextContent('История ветра');
    expect(dialog.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/wind.webp'));
    expect(dialog).not.toHaveTextContent('Тапай по лужам');
    expect(within(dialog).getByLabelText('Награда: 10 звёзд · 20 опыта')).toHaveClass('bonus-game-level-reward--received');
    expect(dialog).not.toHaveTextContent('Награда получена');
    expect(within(dialog).getByRole('button', { name: 'К игре' }).previousElementSibling)
      .toBe(within(dialog).getByRole('group', { name: 'Уровень сложности' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Уровень 2/ }));
    expect(dialog).toHaveTextContent('История луж');
    expect(dialog.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/puddles.webp'));
    expect(dialog).toHaveTextContent('Тапай по лужам');
    expect(dialog).not.toHaveTextContent('На мокром льду игрок спотыкается');
    expect(within(dialog).getByLabelText('Награда: 20 звёзд · 40 опыта')).not.toHaveClass('bonus-game-level-reward--received');
    expect(dialog).not.toHaveTextContent('Награда получена');
    const lockedLevel = within(dialog).getByRole('button', { name: /Уровень 3/ });
    expect(lockedLevel).toBeDisabled();
    expect(lockedLevel.querySelector('.bonus-game-level-choice__check')).toBeNull();
    fireEvent.click(lockedLevel);
    expect(dialog).toHaveTextContent('История луж');
    expect(dialog.querySelector('img')).toHaveAttribute('src', expect.stringContaining('/puddles.webp'));
    expect(within(dialog).getByRole('button', { name: /Уровень 2/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'К игре' })).toBeEnabled();
  } finally { vi.unstubAllEnvs(); }
});

it('sends the selected level and refreshes a stale server lock without retrying start', async () => {
  vi.stubEnv('DEV', true);
  localStorage.clear();
  mockCatalog([card({ slug: 'challenge-beach', skill_code: 'challenge', levels: [
    { level: 1, is_unlocked: true, is_completed: true, reward: { coins: 0, stars: 10, experience: 20 } },
    { level: 2, is_unlocked: true, is_completed: false, reward: { coins: 0, stars: 20, experience: 40 } },
  ] })], { startFailure: new ApiError(409, 'bonus_previous_level_required', 'Сначала пройдите предыдущий уровень.') });
  try {
    renderCatalog();
    fireEvent.click(await screen.findByRole('tab', { name: 'Испытания' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Уровень 2/ }));
    const readsBeforeStart = vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).endsWith('/api/bonus-games')).length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'К игре' }));
    await screen.findByRole('alert');
    const posts = vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]![1]!.body as string)).toEqual({ level: 2 });
    await waitFor(() => expect(vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).endsWith('/api/bonus-games')).length).toBeGreaterThan(readsBeforeStart));
  } finally { vi.unstubAllEnvs(); }
});

it('opens the released beach preview in a production build', async () => {
  vi.stubEnv('DEV', false);
  localStorage.clear();
  mockCatalog([card({ slug: 'challenge-beach', skill_code: 'challenge' })]);
  try {
    renderCatalog();
    fireEvent.click(await screen.findByRole('tab', { name: 'Испытания' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('Локация в разработке')).not.toBeInTheDocument();
  } finally { vi.unstubAllEnvs(); }
});

it.each(['Меткость', 'Выносливость', 'Испытания'])('keeps %s inaccessible to beginners', async name => {
  useAuthStore.setState({ user: { id: 'beginner', displayName: 'Новичок', competitionLevel: 'beginner' } });
  useDailyStore.setState({ data: { lifetime_total_goals: 0, amateur_unlock_goals_required: 300 } as DailyStateResponse });
  localStorage.clear();
  mockCatalog([card({})]);
  renderCatalog();
  fireEvent.click(await screen.findByRole('tab', { name }));
  expect(screen.getByRole('tab', { name: 'Скорость' })).toHaveAttribute('aria-selected', 'true');
  expect(useAmateurAccessToastStore.getState().toast).not.toBeNull();
});


it.each([0, 1, 2, 3])('opens the highest unlocked challenge level after %i completed levels', async (completed) => {
  localStorage.clear();
  useAuthStore.setState({ accessToken: null, refreshToken: null, user: null });
  useBonusGameStore.getState().applyState(null);
  useDailyStore.setState({ data: null });
  mockCatalog([card({ slug: 'challenge-beach', skill_code: 'challenge', levels: [1, 2, 3].map((level) => ({
    level, is_unlocked: level <= completed + 1, is_completed: level <= completed,
    preview_story: `Level ${level}`, preview_artwork_url: `/level-${level}.webp`,
    reward: { coins: 0, stars: level * 10, experience: level * 20 },
  })) })]);
  renderCatalog();
  fireEvent.click(await screen.findByRole('tab', { name: 'Испытания' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Играть' }));
  const expected = Math.min(completed + 1, 3);
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: new RegExp(`Уровень ${expected}`) }))
    .toHaveAttribute('aria-pressed', 'true');
});
