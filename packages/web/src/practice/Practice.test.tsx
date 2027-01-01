import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Assets } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { practiceDrills as drills, practiceReplay, type PracticeMove } from '@hockey/game-core';
import * as play from '../game/PlayView';
import { useTrainingSessionStore } from '../stores/trainingSessionStore';
import { KeeperIce } from './KeeperIce';
import { Practice } from './Practice';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each(['retry', 'start', 'finish', 'stalled', 'saves'])('handles keeper requests on ice (%s)', async (scenario) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['inventory', 'me'], { items: {}, equipped: {} });
  vi.spyOn(Assets, 'load').mockResolvedValue({ width: 90, height: 110 });
  vi.spyOn(useTrainingSessionStore.getState(), 'refresh').mockResolvedValue(undefined);
  let view!: play.PlayViewProps<drills.Score>;
  vi.spyOn(play, 'PlayView').mockImplementation((props) => {
    view = props as play.PlayViewProps<drills.Score>;
    return <button onClick={() => void props.inactiveAction?.()}>На старт</button>;
  });
  const plan = drills.build('endurance', drills.defaults);
  const requests: Record<string, unknown>[] = [];
  const seed = 'test-run';
  let retry = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (!String(url).endsWith('/duel/training/keeper')) return Response.json({});
      const body = JSON.parse(String(init.body));
      requests.push(body);
      if (body.action === 'state')
        return Response.json({
          team: plan.team,
          units: [12000, 14000, 16000],
          remaining: { speed: 0, defense: 1, endurance: 3900 },
          history: [],
        });
      if (scenario === 'stalled' && requests.length === 2) return new Promise<Response>(() => {});
      if (body.action === scenario)
        return Response.json({ error: { code: 'keeper_superseded' } }, { status: 409 });
      if (body.action === 'start') return Response.json({ id: 'session', seed, plan });
      if (!retry) {
        retry = true;
        throw new Error('offline');
      }
      return Response.json({
        score: practiceReplay(plan, seed, body.ms, body.moves),
        gain: 60,
        before: 16000,
      });
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <Practice onBack={() => {}} onPlayer={() => {}} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/сегодня ты набрал все очки за этот навык/i)).toBeVisible();
  expect(screen.getByRole('rowheader', { name: 'Максимальный просвет' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'На лёд' })).toBeEnabled();
  fireEvent.click(screen.getByRole('tab', { name: 'Защита' }));
  expect(screen.getByText(/До дневного лимита.*1 сейв\./)).toBeVisible();
  expect(screen.queryByText(/10 сейвов из 10/)).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Выносливость' }));
  expect(screen.queryByText(/сегодня ты набрал все очки за этот навык/i)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'На лёд' }));
  expect(requests.map((r) => r.action)).toEqual(['state']);
  if (scenario === 'stalled') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.click(screen.getByText('На старт'));
  if (scenario === 'stalled') {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12001);
    });
    vi.useRealTimers();
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    await waitFor(() => expect(view.seed).toBe(seed));
    expect(requests[2]).toEqual(requests[1]);
    return;
  }
  async function checkSuperseded() {
    await waitFor(() => expect(screen.getByText('Упражнение сменилось')).toBeVisible());
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'К настройкам' }));
    expect(await screen.findByRole('button', { name: 'На лёд' })).toBeEnabled();
    expect(requests.filter((r) => r.action === 'start')).toHaveLength(1);
    expect(requests.filter((r) => r.action === 'finish')).toHaveLength(
      scenario === 'start' ? 0 : 1,
    );
  }
  if (scenario === 'start') return checkSuperseded();
  await waitFor(() => expect(view.seed).toBe(seed));
  expect(requests[1]).toMatchObject({
    action: 'start',
    skill: 'endurance',
    settings: drills.defaults,
  });
  if (scenario === 'saves') {
    for (const [tapTime, type, value] of [
      [1000, 'save', '1'],
      [3000, 'save', '2'],
      [25000, 'miss', '2'],
    ] as const) {
      const shown = view.onShotResolved?.({
        input: { tapTime },
        result: { type },
        flightMs: 400,
      } as Parameters<NonNullable<typeof view.onShotResolved>>[0]);
      expect(shown).toBeNull();
      const reply = await view.submitShot({} as Parameters<typeof view.submitShot>[0]);
      if (!reply) throw new Error('Missing practice result');
      act(() => view.applyState(reply.state));
      expect(view.scoreboardModel).toMatchObject({
        rows: [{ metrics: expect.arrayContaining([{ id: 'saves', label: 'СЕЙВЫ', value }]) }],
      });
    }
    return;
  }
  act(() => {
    view.onSceneClock?.(5000, 4600);
    view.onShotResolved?.({
      input: { tapTime: 4000 },
      result: { type: 'miss' },
      flightMs: 400,
    } as Parameters<NonNullable<typeof view.onShotResolved>>[0]);
    view.onBack();
  });
  if (scenario === 'finish') return checkSuperseded();
  await waitFor(() => expect(screen.getByText('Результат не сохранён')).toBeVisible());
  expect(requests[2]).toEqual({
    action: 'finish',
    id: 'session',
    ms: 5000,
    moves: [[4000, 4000, 0]],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await waitFor(() => expect(screen.getByText('Прогресс за тренировку')).toBeVisible());
  expect(requests[3]).toEqual(requests[2]);
  expect(screen.getByText('Сейвы').parentElement).toHaveTextContent(/Сейвы[01]\/1/);
  expect(screen.queryByText('Очки')).toBeNull();
  expect(screen.getByRole('button', { name: 'Повторить' })).toBeEnabled();
});

it('shows full size feedback and records the actual drifting defense input for replay', () => {
  let frame: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frame = fn;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const plan = drills.build('defense', drills.defaults);
  const moves = { current: [] as PracticeMove[] };
  const update = vi.fn();
  const clock = { current: 0 };
  render(
    <KeeperIce
      plan={plan}
      seed="test"
      paused={false}
      clock={clock}
      moves={moves}
      fatigue={{ current: null }}
      update={update}
    />,
  );
  for (let ms = 20; ms <= 2600; ms += 20) act(() => frame(ms));
  expect(screen.getByRole('status').style.borderRadius).toBe('24px');
  const positions = moves.current.map(([, x]) => x);
  expect(Math.max(...positions) - Math.min(...positions)).toBeGreaterThan(0.15);
  expect(positions.every((x) => x >= 0 && x <= 1)).toBe(true);
  const replay = practiceReplay(plan, 'test', clock.current, moves.current);
  expect(update.mock.lastCall?.[0]).toMatchObject({ shots: 1, saves: replay.saves });
});
