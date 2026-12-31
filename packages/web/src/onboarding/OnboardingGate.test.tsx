import { readWelcome, saveWelcome } from './welcomeProgress.js';
vi.mock('./AmateurWelcome.js', () => ({default: ()=><p>Приглашение в дуэли</p>}));
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
vi.mock('./AmateurStoryFlow.js', () => ({ AmateurStoryFlow: ({ onCompleted, unlockGoalsRequired }: { onCompleted: () => void; unlockGoalsRequired: number }) => <div>Всё начинается здесь<span>Порог любителей: {unlockGoalsRequired}</span><button onClick={onCompleted}>Далее</button></div> }));

import { StrictMode, useContext } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  completeOnboarding,
  fetchRequiredOnboarding,
  recordStepView,
  startOnboarding,
} from '../api/onboarding.js';
import type * as OnboardingApi from '../api/onboarding.js';
import { OnboardingGate, OnboardingGateContext } from './OnboardingGate.js';
import { focusManager } from '@tanstack/react-query';

vi.mock('./BeginnerStoryFlow.js', () => ({
  BeginnerStoryFlow: ({ unlockGoalsRequired }: { unlockGoalsRequired: number }) => <div>Порог: {unlockGoalsRequired}</div>,
}));

vi.mock('../api/onboarding.js', async (importOriginal) => ({
  ...(await importOriginal<typeof OnboardingApi>()),
  fetchRequiredOnboarding: vi.fn(),
  startOnboarding: vi.fn(),
  completeOnboarding: vi.fn(),
  recordStepView: vi.fn(),
}));

const required = {
  chain: 'amateur' as const,
  versionId: 'version-1',
  steps: [
    {
      id: 'step-1',
      position: 1,
      kind: 'informational' as const,
      title: 'Всё начинается здесь',
      description: 'Путь со двора',
      ctaLabel: 'Далее',
      imageUrl: '/one.webp',
    },
  ],
};

function renderGate(
  child = <div>Профиль</div>,
  strict = false,
  preparePlayer?: () => Promise<void>,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } },
  });
  const tree = (
    <QueryClientProvider client={client}>
      <OnboardingGate {...(preparePlayer ? { preparePlayer } : {})}>{child}</OnboardingGate>
    </QueryClientProvider>
  );
  return { client, ...render(strict ? <StrictMode>{tree}</StrictMode> : tree) };
}

describe('OnboardingGate', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      JSON.stringify({ beginnerOnboardingCompleted: true, amateurUnlockGoalsRequired: 100 }),
      { status: 200 },
    ));
    vi.mocked(fetchRequiredOnboarding).mockReset();
    vi.mocked(startOnboarding).mockReset();
    vi.mocked(completeOnboarding).mockReset();
    vi.mocked(recordStepView).mockReset().mockResolvedValue({ viewed: true });
  });

  it('resumes the invitation after completion without repeating the grant', async () => {
    const owner = 'welcome-test';
    const old = useAuthStore.getState().user;
    useAuthStore.setState({user: {id:owner,displayName:'Игрок'}});
    try {
      const career = {...required,starterSet:true};
      vi.mocked(fetchRequiredOnboarding).mockResolvedValueOnce({required:career}).mockResolvedValue({required:null});
      vi.mocked(startOnboarding).mockResolvedValue({runId:'welcome',required:career});
      vi.mocked(completeOnboarding).mockImplementation(async () => {
        expect(readWelcome(owner)).toBe('invitation');
        return {required:null};
      });
      const first = renderGate();
      fireEvent.click(await screen.findByRole('button', { name: 'Далее' }, { timeout: 5000 }));
      expect(await screen.findByText('Приглашение в дуэли')).toBeVisible();
      first.unmount();
      renderGate();
      expect(await screen.findByText('Приглашение в дуэли')).toBeVisible();
      expect(completeOnboarding).toHaveBeenCalledTimes(1);
    } finally {
      saveWelcome(owner,null);
      useAuthStore.setState({user:old});
    }
  });

  it('loads the configured threshold for the amateur story instead of using its fallback', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    renderGate();
    expect(await screen.findByText('Порог любителей: 100', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps the amateur story behind a retry screen when its profile cannot be loaded', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error('offline'));
    renderGate();
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить сюжет');
    expect(screen.queryByText('Всё начинается здесь')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Порог любителей: 100', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('refreshes the beginner threshold after returning from changed admin settings', async () => {
    const beginner = { ...required, chain: 'beginner' as const };
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required: beginner });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required: beginner });
    let threshold = 300;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      JSON.stringify({ beginnerOnboardingCompleted: false, amateurUnlockGoalsRequired: threshold }),
      { status: 200 },
    ));
    renderGate();
    expect(await screen.findByText('Порог: 300', {}, {timeout: 5000})).toBeInTheDocument();
    threshold = 100;
    act(() => { focusManager.setFocused(false); focusManager.setFocused(true); });
    try {
      expect(await screen.findByText('Порог: 100')).toBeInTheDocument();
    } finally {
      fetchMock.mockRestore();
      focusManager.setFocused(undefined);
    }
  });

  it('shows loading, then passes through only when no onboarding is required', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required: null });
    renderGate();
    expect(screen.getByLabelText('Загрузка приложения')).toBeInTheDocument();
    expect(await screen.findByText('Профиль')).toBeInTheDocument();
  });

  it('keeps returning players on the shared splash until their first screen is prepared', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required: null });
    let resolvePreparation!: () => void;
    const preparePlayer = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePreparation = resolve;
        }),
    );

    renderGate(<div>Готовая арена</div>, false, preparePlayer);

    expect(await screen.findByLabelText('Загрузка приложения')).toBeInTheDocument();
    expect(screen.queryByText('Готовая арена')).not.toBeInTheDocument();

    await waitFor(() => expect(preparePlayer).toHaveBeenCalledTimes(1));

    await act(async () => resolvePreparation());

    expect(await screen.findByText('Готовая арена')).toBeInTheDocument();
    expect(preparePlayer).toHaveBeenCalledTimes(1);
  });

  it('hides the amateur application menu until required onboarding is completed', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-menu', required });
    renderGate(<nav aria-label="Основное меню"><button>Карта</button><button>Сообщения</button></nav>);
    expect(await screen.findByText('Порог любителей: 100')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', {name:'Основное меню'})).toBeNull();
    expect(screen.queryByRole('button', {name:'Сообщения'})).toBeNull();
  });
  it('starts a required run and keeps children hidden', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    renderGate();
    expect(await screen.findByText('Всё начинается здесь')).toBeInTheDocument();
    expect(screen.queryByText('Профиль')).not.toBeInTheDocument();
  });

  it('invalidates the cached profile and inventory after completing onboarding', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    vi.mocked(completeOnboarding).mockResolvedValue({ required: null });
    const { client } = renderGate();
    client.setQueryData(['profile'], { beginnerOnboardingCompleted: false });
    client.setQueryData(['inventory', 'me'], { items: [] });

    fireEvent.click(await screen.findByRole('button', { name: 'Далее' }));

    await waitFor(() => {
      expect(client.getQueryState(['profile'])?.isInvalidated).toBe(true);
      expect(client.getQueryState(['inventory', 'me'])?.isInvalidated).toBe(true);
    });
  });

  it('uses one client session id across Strict Mode start retries', async () => {
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-1', required });
    renderGate(undefined, true);
    await screen.findByText('Всё начинается здесь');
    const ids = vi.mocked(startOnboarding).mock.calls.map(([id]) => id);
    expect(new Set(ids).size).toBe(1);
  });

  it('shows a retry action after required API failure', async () => {
    vi.mocked(fetchRequiredOnboarding)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ required: null });
    renderGate();
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось подготовить игру');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Профиль')).toBeInTheDocument();
    expect(fetchRequiredOnboarding).toHaveBeenCalledTimes(2);
  });

  it('checks for newly required onboarding only when refreshAfterGameExit is invoked', async () => {
    useAuthStore.setState({ user: { id: 'owner', displayName: 'Owner' } });
    let refresh!: () => Promise<void>;
    function Harness() {
      refresh = useContext(OnboardingGateContext).refreshAfterGameExit;
      return <div>Игра завершена</div>;
    }
    vi.mocked(fetchRequiredOnboarding)
      .mockResolvedValueOnce({ required: null })
      .mockResolvedValueOnce({ required });
    vi.mocked(startOnboarding).mockResolvedValue({ runId: 'run-2', required });
    const { client } = renderGate(<Harness />);
    client.setQueryData(['inventory', 'me'], { remaining: 10 });
    client.setQueryData(['achievements'], { unclaimedCount: 0 });
    client.setQueryData(['weekly-challenge', 'current'], { challenge: null });
    await screen.findByText('Игра завершена');
    expect(fetchRequiredOnboarding).toHaveBeenCalledTimes(1);
    useCosmeticsStore.setState({ ownerId: 'owner', fetchedAt: 100 });
    await act(() => refresh());
    expect(useCosmeticsStore.getState().fetchedAt).toBeNull();
    expect(client.getQueryState(['inventory', 'me'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['achievements'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['weekly-challenge', 'current'])?.isInvalidated).toBe(true);
    expect(await screen.findByText('Всё начинается здесь')).toBeInTheDocument();
    expect(startOnboarding).toHaveBeenCalledTimes(1);
  });

  it('replaces stale profile statistics after leaving the game surface', async () => {
    let refresh!: () => Promise<void>;
    function Harness() {
      refresh = useContext(OnboardingGateContext).refreshAfterGameExit;
      return <div>Игра завершена</div>;
    }
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({ required: null });
    const { client } = renderGate(<Harness />);
    client.setQueryData(['profile'], {
      id: 'player-1',
      stats: { playStreakDays: 0, bestPlayStreakDays: 2 },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'player-1',
          stats: { playStreakDays: 3, bestPlayStreakDays: 3 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await screen.findByText('Игра завершена');
    await act(() => refresh());

    expect(client.getQueryData(['profile'])).toMatchObject({
      id: 'player-1',
      stats: { playStreakDays: 3, bestPlayStreakDays: 3 },
    });
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([input]) => /\/api\/me(?:\?|$)/.test(String(input))),
    ).toHaveLength(1);
  });
  it('checks required onboarding without waiting for optional inventory refreshes', async () => {
    let refresh!: () => Promise<void>;
    function Harness() { refresh=useContext(OnboardingGateContext).refreshAfterGameExit; return <div>Игровая площадка</div>; }
    vi.mocked(fetchRequiredOnboarding).mockResolvedValue({required:null});
    vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({id:'player-1'})));
    const {client}=renderGate(<Harness/>);
    await screen.findByText('Игровая площадка');
    const real=client.invalidateQueries.bind(client);
    let release!:()=>void;
    const pending=new Promise<void>(resolve=>{release=resolve;});
    vi.spyOn(client,'invalidateQueries').mockImplementation((filters,options)=>{
      const result=real(filters,options);
      return filters?.queryKey?.[0]==='inventory'?pending:result;
    });
    const refreshed=refresh();
    try { await waitFor(()=>expect(fetchRequiredOnboarding).toHaveBeenCalledTimes(2)); }
    finally { release(); await act(()=>refreshed); }
  });

});
