import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type * as PlayViewModule from '../game/PlayView.js';

vi.mock('./devOnlyFeatures.js', () => ({ MARKSMANSHIP_CONSTRUCTOR_ENABLED: true }));
import { queryClient } from './queryClient.js';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoginScreen } from '../screens/LoginScreen.js';
import { PrivateRoute } from '../auth/PrivateRoute.js';
import { useAuthStore } from '../auth/authStore.js';
import { useBonusGameStore } from '../stores/bonusGameStore.js';
import {
  showAmateurAccessToast,
  useAmateurAccessToastStore,
} from '../amateur/amateurAccessStore.js';
import { App, RouteLoading, appBackdropClassName, appSurfaceClassName } from './App.js';
import { fetchRequiredOnboarding, recordStepView, startOnboarding } from '../api/onboarding.js';
import type * as OnboardingApi from '../api/onboarding.js';
import {
  arenaVideoCubeClass,
  arenaVideoCubeImage,
  lockerRoomBackgroundClass,
} from '../screens/lockerRoomBackground.js';

const prepareInitialPlayerExperience = vi.hoisted(() => vi.fn());

vi.mock('./playerStartup.js', () => ({ prepareInitialPlayerExperience }));

vi.mock('../game/PlayView.js', async (importOriginal) => ({
  ...(await importOriginal<typeof PlayViewModule>()),
  PlayView: () => <div data-testid="play-view" />,
}));

vi.mock('../game/MarksmanshipConstructorCourt.js', () => ({
  getConstructorScene: () => ({ playerX: 286, goalOffsetX: 0,
    goalieState: { position: { x: 286, y: 100 }, width: 64, height: 64 } }),
  MarksmanshipConstructorCourt: () => <div aria-label="Площадка конструктора" />,
}));

vi.mock('../components/DuelInviteToast.js', () => ({
  DuelInviteToast: () => <div data-testid="duel-invite-toast" />,
}));

vi.mock('../components/UpdatePrompt.js', () => ({
  UpdatePrompt: () => <div data-testid="update-prompt" />,
}));

vi.mock('../chat/components/OfflineBanner.js', () => ({
  OfflineBanner: () => <div data-testid="chat-realtime" />,
}));

vi.mock('../chat/useChatSocket.js', () => ({
  useChatSocket: () => 'online',
}));

vi.mock('../api/onboarding.js', async (importOriginal) => ({
  ...(await importOriginal<typeof OnboardingApi>()),
  fetchRequiredOnboarding: vi.fn(),
  startOnboarding: vi.fn(),
  recordStepView: vi.fn().mockResolvedValue({ viewed: true }),
  completeOnboarding: vi.fn(),
}));

function renderAt(path: string): void {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route
            path="/"
            element={
              <PrivateRoute>
                <main>home content</main>
              </PrivateRoute>
            }
          />
          <Route
            path="/duel/:goalieId"
            element={
              <PrivateRoute>
                <main>duel content</main>
              </PrivateRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('App routing + auth', () => {
  it('keeps the Telegram confirmation page separate from the game shell', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ telegramId: '123', telegramOidc: false, max: false }),
    );
    window.history.replaceState({}, '', '/mobile-auth/telegram?attempt=' + 'a'.repeat(43));
    render(<App />);
    expect(await screen.findByText('Вход через Telegram')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveClass('mobile-auth');
    expect(screen.getByText('Ультимейт Хоккей')).toBeInTheDocument();
    expect(document.querySelector('.app-shell')).toBeNull();
  });

  it('offers an explicit Android return when the browser keeps a Telegram or VK callback', async () => {
    const code = 'x'.repeat(43);
    window.history.replaceState({}, '', '/mobile/auth/complete?code=' + code);
    render(<App />);
    expect(await screen.findByRole('link', {name:'Открыть игру'})).toHaveAttribute(
      'href', 'intent://ultimatehockey.ru/mobile/auth/complete?code=' + code + '#Intent;scheme=https;package=ru.ultimatehockey.app;end',
    );
    expect(document.querySelector('.app-shell')).toBeNull();
  });

  it('does not forward unexpected parameters to Android', async () => {
    window.history.replaceState({}, '', '/mobile/auth/complete?code=' + 'x'.repeat(43) + '&next=other');
    render(<App />);
    expect(await screen.findByText(/Ссылка для входа устарела/)).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:'Открыть игру'})).toBeNull();
  });

  beforeEach(() => {
    Object.defineProperty(globalThis, '__HOCKEY_NATIVE__', {
      configurable: true,
      value: undefined,
      writable: true,
    });
    queryClient.clear();
    Object.defineProperty(globalThis, '__HOCKEY_NATIVE__', {
      configurable: true,
      value: undefined,
      writable: true,
    });
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    useAuthStore.getState().clearSession();
    vi.mocked(fetchRequiredOnboarding).mockReset().mockResolvedValue({ required: null });
    vi.mocked(startOnboarding).mockReset();
    vi.mocked(recordStepView).mockReset().mockResolvedValue({ viewed: true });
    prepareInitialPlayerExperience.mockReset().mockResolvedValue(undefined);
    useBonusGameStore.setState({
      attempt: null,
      loading: false,
      error: null,
      errorCode: null,
      errorHandledByAmateurToast: false,
      inFlight: false,
      needsReconcile: false,
      requestEpoch: 0,
      receivedAtPerformanceMs: null,
    });
    useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
  });

  it('keeps the original HTML shield and progress animation through player and map loading', async () => {
    const html = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const original = html.querySelector('.snow-launch')!;
    const track = original.querySelector('.snow-launch__track');
    const root = html.querySelector<HTMLElement>('#root')!;
    document.body.append(...html.body.children);
    try {
      useAuthStore.getState().setSession({accessToken:'test',refreshToken:'test',user:{id:'map-entry',displayName:'Test',competitionLevel:'amateur'}});
      vi.spyOn(globalThis,'fetch').mockImplementation(()=>new Promise<Response>(()=>{}));
      render(<StrictMode><App /></StrictMode>, { container: root });
      expect(document.querySelector('.snow-launch') === original).toBe(true);
      await waitFor(() => expect(window.location.pathname).toBe('/sections'));
      expect(document.querySelectorAll('.snow-launch')).toHaveLength(1);
      expect(document.querySelector('.snow-launch__track') === track).toBe(true);
      act(()=>{window.history.pushState({},'', '/profile');window.dispatchEvent(new PopStateEvent('popstate'));});
      await waitFor(() => expect(original.isConnected).toBe(false));
      expect(root).not.toHaveAttribute('inert');
    } finally {
      original.remove();
    }
  });

  it('keeps the launch shield across the root redirect and slow map requests', async () => {
    useAuthStore.getState().setSession({accessToken:'test',refreshToken:'test',user:{id:'map-entry',displayName:'Test',competitionLevel:'amateur'}});
    vi.spyOn(globalThis,'fetch').mockImplementation(()=>new Promise<Response>(()=>{}));
    render(<App/>);
    await waitFor(()=>expect(window.location.pathname).toBe('/sections'));
    expect(screen.getByLabelText('Загрузка приложения')).toHaveClass('snow-launch');
    act(()=>{window.history.pushState({},'', '/profile');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
    act(()=>{window.history.pushState({},'', '/sections');window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
  });

  it('keeps a bar surface through deferred game entry and return routes', async () => {
    useAuthStore.getState().setSession({accessToken:'test',refreshToken:'test',user:{id:'bar-transition-fixture',displayName:'Test',competitionLevel:'amateur'}});
    // Slow chunks, access, layout and match reads must never expose an arena.
    vi.spyOn(globalThis,'fetch').mockImplementation(()=>new Promise<Response>(()=>{}));
    window.history.replaceState({},'', '/bar');
    render(<App/>);
    await waitFor(()=>expect(document.querySelector('.app-shell')).toHaveClass('app-shell--bar'));
    for (const path of ['/bar/cards/computer/maria','/bar/cards/maria','/bar/cards/match/online','/bar/cards/room/table',
      ...['darts','billiards','checkers','battleship','armwrestling','ochko'].map(kind=>`/bar/games/match/${kind}`)]) {
      for (const next of [path,'/bar']) {
        act(()=>{window.history.pushState({},'',next);window.dispatchEvent(new PopStateEvent('popstate'));});
        expect(document.querySelector('.app-shell')).toHaveClass('app-shell--bar');
      }
    }
  });

  it.each(['/locker-room', '/profile/equipment'])('opens private standalone locker from %s', async path => {
    await import('../screens/LockerRoomScreen.js');
    useAuthStore.getState().setSession({ accessToken: 'test', refreshToken: 'test', user: { id: 'u', displayName: 'A', competitionLevel: 'beginner' } });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(JSON.stringify(String(input).includes('/inventory/me') ? { balances: {tokens:0,stars:0,experience:0}, equipped: {stickItemId:null,skatesItemId:null,nutritionItemId:null}, items: {stick:[],skates:[],nutrition:[],recovery:[]} } : { competitionLevel: 'beginner' }), { status: 200 }));
    window.history.replaceState({}, '', path); const historyLength=window.history.length; render(<App/>);
    expect(await screen.findByRole('tab', { name: 'Форма' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(window.location.pathname).toBe('/locker-room');
    expect(window.history.length).toBe(historyLength);
    expect(document.querySelector('.apartment-scene')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'На карту' })).toHaveLength(1);
  });
  it('requires authentication for the standalone locker route', async () => {
    window.history.replaceState({}, '', '/locker-room'); render(<App/>);
    await screen.findByRole('heading', { name: /Вход|хоккей|Добро/i });
    expect(window.location.pathname).toBe('/login');
    expect(document.querySelector('.locker-room-scene')).toBeNull();
  });

  it('opens a local second-period daily preview without authentication', async () => {
    // This tests the route, not cold Vite module compilation. Load the real
    // lazy screen before starting the DOM assertion's short wait budget.
    await import('../screens/DailyScreen.js');
    window.history.replaceState({}, '', '/dev/daily-period-preview');
    render(<App />);

    expect(await screen.findByText('Предпросмотр · ежедневная игра')).toBeInTheDocument();
    expect(screen.getByText('2-й период')).toBeInTheDocument();
  });

  it('opens the dev marksmanship constructor from its direct route', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      user: { id: 'u1', displayName: 'Alice T' },
    });
    window.history.replaceState({}, '', '/profile/marksmanship-constructor');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Конструктор меткости' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Навигация' })).not.toBeInTheDocument();
  });

  it('does not mount the browser service-worker update prompt inside Android', () => {
    Object.defineProperty(globalThis, '__HOCKEY_NATIVE__', {
      configurable: true,
      value: { platform: 'android' },
      writable: true,
    });
    window.history.replaceState({}, '', '/login');

    render(<App />);

    expect(screen.queryByTestId('update-prompt')).not.toBeInTheDocument();
  });

  it('gates a direct authenticated URL and hides routed content and app chrome', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    const required = {
      chain: 'amateur' as const,
      versionId: 'version-1',
      steps: [
        {
          id: 'step-1',
          position: 1,
          kind: 'informational' as const,
          title: 'Ты в любительской лиге',
          description: 'Новый этап',
          ctaLabel: 'Далее',
          imageUrl: '/amateur.webp',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ amateurUnlockGoalsRequired: 100 }));
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    window.history.replaceState({}, '', '/profile');

    render(<App />);

    expect(await screen.findByRole('main', { name: 'Обязательный онбординг' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chat-realtime')).not.toBeInTheDocument();
    expect(screen.queryByTestId('duel-invite-toast')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('update-prompt')).toHaveLength(1);
    expect(screen.queryByText('Профиль')).not.toBeInTheDocument();
  });

  it('keeps mandatory onboarding visible when browser Back changes the URL', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    const required = {
      chain: 'amateur' as const,
      versionId: 'version-1',
      steps: [
        {
          id: 'step-1',
          position: 1,
          kind: 'informational' as const,
          title: 'Обязательный шаг',
          description: 'Нельзя пропустить',
          ctaLabel: 'Далее',
          imageUrl: '/step.webp',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ amateurUnlockGoalsRequired: 100 }));
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    window.history.replaceState({}, '', '/profile');
    window.history.pushState({}, '', '/inventory');
    render(<App />);
    await screen.findByRole('main', { name: 'Обязательный онбординг' });

    await act(async () => {
      window.history.replaceState({}, '', '/profile');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(screen.getByRole('main', { name: 'Обязательный онбординг' })).toBeInTheDocument();
    expect(screen.queryByText('Инвентарь')).not.toBeInTheDocument();
  });

  it('redirects unauthenticated users from / to /login', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: /ультимейт хоккей/i })).toBeInTheDocument();
  });

  it('shows /prices to a logged-out visitor without private app controls', async () => {
    window.history.replaceState({}, '', '/prices');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          packages: [
            {
              id: '00000000-0000-4000-8000-000000000601',
              slug: 'starter',
              title: 'Стартовый набор',
              description: 'Чтобы начать сезон увереннее',
              coinAmount: 500,
              priceRub: 199,
              badgeText: null,
              marker: null,
              sortOrder: 1,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Пакеты монет' })).toBeInTheDocument();
    expect(await screen.findByText('500 монет')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Пользовательское соглашение' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(screen.queryByText(/войти|регистрац|купить/i)).not.toBeInTheDocument();
  });

  it('shows /terms to a logged-out visitor without private app controls', async () => {
    window.history.replaceState({}, '', '/terms');

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Пользовательское соглашение' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/ОГРНИП 323100000016441/)).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Основная навигация' }),
    ).not.toBeInTheDocument();
  });

  it('keeps /prices free of bottom navigation for an authenticated visitor', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    window.history.replaceState({}, '', '/prices');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          packages: [
            {
              id: '00000000-0000-4000-8000-000000000601',
              slug: 'starter',
              title: 'Стартовый набор',
              description: 'Чтобы начать сезон увереннее',
              coinAmount: 500,
              priceRub: 199,
              badgeText: null,
              marker: null,
              sortOrder: 1,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<App />);

    expect(await screen.findByText('500 монет')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Навигация' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name:'Открыть чат'})).toBeInTheDocument();
  });

  it('shows home content when authenticated', () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    renderAt('/');
    expect(screen.getByText('home content')).toBeInTheDocument();
  });

  it('mounts one shared Amateur access toast for the whole app', () => {
    act(() => showAmateurAccessToast({ goalsRemaining: 184, unlockGoalsRequired: 300 }));

    render(<App />);

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByText('Нужен статус «Любитель»')).toBeInTheDocument();
  });

  it('guards /duel/:goalieId as well', () => {
    renderAt('/duel/rookie');
    expect(screen.queryByText('duel content')).toBeNull();
    expect(screen.getByRole('heading', { name: /ультимейт хоккей/i })).toBeInTheDocument();
  });

  it('loads the authenticated bonus games route', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    window.history.replaceState({}, '', '/bonus-games');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ games: [], active_attempt: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Бонусные игры' })).toBeInTheDocument();
    expect(document.querySelector('.bottom-nav-shell')).toBeNull();
    expect(document.querySelector('.app-shell--bottom-nav-visible')).toBeNull();
    expect(document.querySelector('.app-shell--venue')).toBeInTheDocument();
    expect(document.querySelector('.app-shell[class*="arena-bg--"]')).toBeNull();
    expect(screen.queryByTestId('arena-ambient-lights')).toBeNull();
  });

  it('keeps achievements opened from the profile in the profile navigation context', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    window.history.replaceState({}, '', '/profile/achievements');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Задания' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile/achievements');
    expect(document.querySelector('.bottom-nav-shell')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(window.location.pathname).toBe('/profile');
  });

  it('keeps challenges opened from the profile in the profile navigation context', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    window.history.replaceState({}, '', '/profile/achievements');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<App />);

    await screen.findByRole('heading', { name: 'Задания' });
    fireEvent.click(screen.getByRole('tab', { name: 'Челленджи' }));

    expect(window.location.pathname).toBe('/profile/achievements/weekly-challenge');
    expect(document.querySelector('.bottom-nav-shell')).toBeNull();
  });

  it('loads a bonus attempt detail on the authenticated play route', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u', displayName: 'A' },
    });
    window.history.replaceState({}, '', '/bonus-games/game-1/play?attempt=attempt-1');
    vi.spyOn(globalThis, 'fetch').mockImplementation((input: RequestInfo | URL) => {
      if (String(input).endsWith('/api/bonus-games/attempts/attempt-1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              attempt: {
                id: 'attempt-1',
                game_id: 'game-1',
                game_slug: 'beach',
                game_title: 'Пляж',
                status: 'active',
                state: 'idle',
                current_period: 0,
                period_started_at: null,
                period_ends_at: null,
                break_started_at: null,
                break_ends_at: null,
                closed_at: null,
                shots_taken: 0,
                current_period_shots_taken: 0,
                goals: 0,
                reward_granted: false,
                attempt_seed: 'seed',
                game_core_version: 1,
                definition_revision: 1,
                server_now: '2026-08-24T10:00:00.000Z',
                rules: {
                  game_id: 'game-1',
                  slug: 'beach',
                  title: 'Пляж',
                  revision: 1,
                  target_goals: 18,
                  total_periods: 1,
                  break_duration_ms: 30_000,
                  periods: [
                    {
                      period_number: 1,
                      duration_ms: 240_000,
                      shots_limit: 30,
                      goal_frequency: 0.45,
                      goalie_frequency: 0.5,
                      shooter_frequency: 0.65,
                      puck_speed_per_ms: 1.2,
                      goalie_pattern: 'linear',
                      goalie_amplitude: 1,
                      goal_amplitude: 220,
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
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    render(<App />);

    expect(await screen.findByTestId('play-view')).toBeInTheDocument();
    expect(screen.queryByTestId('arena-ambient-lights')).toBeNull();
  });
});

describe('app backdrop variants', () => {
  it('maps every competition level to matching cube and locker-room artwork', () => {
    for (const level of ['beginner', 'amateur', 'professional'] as const) {
      expect(lockerRoomBackgroundClass(level)).toBe(`locker-room-bg--${level}`);
    }
    expect(arenaVideoCubeImage('beginner')).toBe('/sprites/app-arena-cube-beginner.webp');
    expect(arenaVideoCubeImage('amateur')).toBe('/sprites/app-arena-cube-amateur.webp');
    expect(arenaVideoCubeImage('professional')).toBe('/sprites/app-arena-cube.webp');
    expect(arenaVideoCubeClass('amateur')).toBe('arena-video-cube__plate--amateur');
  });

  it('keeps route loading local without covering the whole application', () => {
    render(<RouteLoading />);
    expect(screen.getByRole('status')).toHaveTextContent('Идёт загрузка…');
    expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
    expect(screen.getByRole('status')).toHaveClass('section-loading');
  });

  it('uses the dedicated login background on the sign-in screen', () => {
    expect(appBackdropClassName('/login')).toBe('app-shell--login');
  });

  it('keeps the chat list on the standard arena and lightens only nested chat routes', () => {
    expect(appBackdropClassName('/chat')).toBe('app-shell--arena');
    expect(appBackdropClassName('/chat/conversation-1')).toBe(
      'app-shell--arena app-shell--arena-chat',
    );
  });

  it('uses the arena backdrop in admin while keeping it off full-rink utility routes', () => {
    expect(appBackdropClassName('/admin')).toBe('app-shell--arena app-shell--arena-admin');
    expect(appBackdropClassName('/test-court')).toBe('');
  });

  it('uses the standard arena backdrop for user-facing screens', () => {
    expect(appBackdropClassName('/sections')).toContain('app-shell--venue');
    expect(appBackdropClassName('/profile')).toBe('app-shell--arena');
    expect(appBackdropClassName('/inventory')).toBe('app-shell--arena');
  });

  it.each(['/bar','/bar/','/bar/games','/bar/cards/online','/bar/cards/maria','/bar/cards/computer/maria','/bar/cards/match/online','/bar/cards/room/table',
    ...['darts','billiards','checkers','battleship','armwrestling','ochko'].map(kind=>`/bar/games/match/${kind}`)])(
    'selects a bar surface before chunks or API responses on %s',path=>{
      expect(appBackdropClassName(path).split(' ')).toContain('app-shell--bar');
    },
  );

  it.each(['?view=amateur','?view=amateur&section=duels&from=sections','?view=amateur&match=m1','?view=amateur&section=tournaments&tournament=t1','?view=arena','?view=hub'])('hides the fallback rink on duel transitions through %s', search => {
    expect(appBackdropClassName('/', search)).toContain('app-shell--venue');
  });

  it.each([
    ['/daily', ''],
    ['/daily/', ''],
    ['/bonus-games', '?skill=unusual'],
    ['/bonus-games/', ''],
    ['/', '?view=training'],
    ['/', '?view=training&section=open'],
    ['/', '?view=training&section=course&exercise=one'],
    ['/', '?view=training&section=advanced'],
  ])('hides the fallback rink on game entry and return via %s%s', (path, search) => {
    expect(appBackdropClassName(path, search)).toContain('app-shell--venue');
  });

  it('keeps the map redirect and gameplay free of the arena backdrop', () => {
    expect(appBackdropClassName('/', '')).toContain('app-shell--venue');
    expect(appBackdropClassName('/', '?view=daily')).toBe('');
    expect(appBackdropClassName('/bonus-games/beach/play')).toBe('');
    expect(appBackdropClassName('/', '?view=training&play=1')).toBe('');
    expect(appBackdropClassName('/', '?view=amateur&match=m1&play=1')).toBe('');
    expect(appBackdropClassName('/', '?view=classic&tournament=t1')).toBe('');
  });
});

describe('app surface variants', () => {
  it('uses unified glass across standard arena screens, including the profile', () => {
    expect(appSurfaceClassName('/sections')).toBe('app-shell--unified-glass');
    expect(appSurfaceClassName('/users/user-1')).toBe('app-shell--unified-glass');
    expect(appSurfaceClassName('/bonus-games')).toBe('app-shell--unified-glass');
    expect(appSurfaceClassName('/profile')).toBe('app-shell--unified-glass');
    expect(appSurfaceClassName('/profile/settings')).toBe('app-shell--unified-glass');
    expect(appSurfaceClassName('/profile/support')).toBe('app-shell--unified-glass');
  });

  it('preserves the dedicated dark authentication treatment', () => {
    expect(appSurfaceClassName('/login')).toBe('app-shell--auth-surfaces');
    expect(appSurfaceClassName('/auth/vk/callback')).toBe('app-shell--auth-surfaces');
  });
});
