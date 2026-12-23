import type * as Press from './press.js';
import { expect, vi, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import { GameMenuProvider } from '../city/GameMenuContext.js';
import { FloatingShortcut } from '../components/FloatingShortcut.js';
import GymScreen from './GymScreen.js';
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
vi.mock('./press.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Press>()),
  drawPreview: vi.fn(),
  createPress: () => vi.fn(),
}));
vi.mock('./belt.js', () => ({ createBelt: () => vi.fn() }));
const state = {
  today: '2026-12-22',
  units: [0, 0, 0],
  player: { strength: 0, endurance: 0, fatigue: 0, form: { strength: 80, endurance: 80 } },
  run: { local: 90, attempts: 5 },
  barbell: { local: 0, attempts: 0 },
  totals: { run: { count: 1, volume: 35, units: 600 }, barbell: { count: 0, volume: 0, units: 0 } },
  history: [],
};
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GymScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it('keeps the barbell open while the treadmill rests and submits only the chosen set', async () => {
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(state)
    .mockRejectedValueOnce(new Error('Нет связи'))
    .mockResolvedValue(state);
  mount();
  expect(await screen.findByRole('heading', { name: 'Жим штанги' })).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Штанга' })).toHaveAttribute('aria-selected', 'true');
  expect(await screen.findByText('Сила броска в игре')).toBeVisible();
  expect(screen.getByText('Усталость после тренировки')).toBeVisible();
  fireEvent.click(screen.getByText('Бег'));
  expect(screen.getByRole('button', { name: 'Дорожка недоступна' })).toBeDisabled();
  fireEvent.click(screen.getByText('Штанга'));
  fireEvent.click(screen.getByLabelText('Увеличить вес на 5 кг'));
  fireEvent.change(screen.getByRole('slider', { name: /Количество жимов/ }), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByText('Начать тренировку'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Нет связи');
  expect(apiFetch).toHaveBeenCalledWith('/gym/start', {
    method: 'POST',
    body: JSON.stringify({ exercise: 'barbell', goal: 2, weight: 45 }),
  });
});
it('reads the previous calendar month and filters by Moscow day', async () => {
  vi.mocked(apiFetch)
    .mockReset()
    .mockResolvedValue({
      ...state,
      history: [
        {
          exercise: 'run',
          at: '2026-12-21T21:15:00Z',
          units: [0, 0, 600],
          workout: { volume: 35, targetVolume: 40 },
        },
      ],
    });
  mount();
  await screen.findByText('Сила броска в игре');
  fireEvent.click(screen.getByText('История'));
  await screen.findByText('За всё время');
  expect(screen.getByText('22').closest('button')).toBeNull();
  fireEvent.click(screen.getByText('Бег'));
  fireEvent.click(screen.getByText('История'));
  await screen.findByText('За всё время');
  fireEvent.click(screen.getByText('22'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('35 из 40 м');
  fireEvent.click(screen.getByLabelText('Закрыть'));
  expect(screen.getByText('21').closest('button')).toBeNull();
  fireEvent.click(screen.getByLabelText('Предыдущий месяц'));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/gym?month=2026-11'));
});

it('keeps both shortcuts off the gym controls without changing their saved positions', async () => {
  vi.mocked(apiFetch).mockReset().mockResolvedValue(state);
  const open = vi.fn();
  const saved = JSON.stringify({ x: 15, y: 210 });
  localStorage.setItem('test-games:anonymous', saved);
  const view = (gym: boolean) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GameMenuProvider>
          {gym && <GymScreen />}
          {['games', 'chat'].map((name) => (
            <FloatingShortcut
              key={name}
              storagePrefix={'test-' + name}
              label={name}
              count={1}
              badgeLabel={name}
              icon={name}
              onOpen={open}
            />
          ))}
        </GameMenuProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(view(true));
  await screen.findByText('Сила броска в игре');
  for (const name of ['games', 'chat']) {
    const button = screen.getByRole('button', { name });
    expect(button.closest('.section-scene__panel')).not.toBeNull();
    fireEvent.click(button);
  }
  expect(open).toHaveBeenCalledTimes(2);
  rerender(view(false));
  expect(screen.getByRole('button', { name: 'games' })).toHaveStyle({ top: '210px' });
  expect(localStorage.getItem('test-games:anonymous')).toBe(saved);
  localStorage.removeItem('test-games:anonymous');
});

it.each(['barbell', 'run'])(
  'opens the original scoreboard and pauses before the first input (%s)',
  async (exercise) => {
    const config =
      exercise === 'barbell'
        ? { exercise, weight: 40, goal: 5 }
        : { exercise, program: 0, pace: 12, seconds: 60 };
    const available = { ...state, run: { local: 0, attempts: 0 } };
    vi.mocked(apiFetch)
      .mockReset()
      .mockResolvedValueOnce(available)
      .mockResolvedValueOnce({
        config,
        id: 'attempt',
        seed: 42,
        athlete: { ...available.player, ...available.run },
      })
      .mockResolvedValue(available);
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    try {
      mount();
      await screen.findByText('Сила броска в игре');
      if (exercise === 'run') {
        fireEvent.click(screen.getByText('Бег'));
        expect(screen.getByText('200 м за 60 с')).toBeVisible();
        expect(screen.getByText('Награда за забег')).toBeVisible();
        expect(screen.getByText('Усталость после забега')).toBeVisible();
      }
      fireEvent.click(screen.getByText('Начать тренировку'));
      expect(await screen.findByRole('timer')).toHaveTextContent(
        exercise === 'run' ? '1:00' : '2,5 с',
      );
      expect(screen.getByText(exercise === 'run' ? 'Готов к старту' : 'ЖАТЬ')).toBeVisible();
      fireEvent.click(screen.getByLabelText('Пауза'));
      expect(await screen.findByRole('dialog')).toHaveTextContent('Пауза');
      fireEvent.click(screen.getByText('Продолжить'));
      fireEvent.click(screen.getByLabelText('Выйти из упражнения'));
      fireEvent.click(screen.getByText(exercise === 'run' ? 'К тренировке' : 'Завершить'));
      expect(await screen.findByText('Начать тренировку')).toBeEnabled();
      expect(apiFetch).not.toHaveBeenCalledWith('/gym/finish', expect.anything());
    } finally {
      context.mockRestore();
    }
  },
);

it('shows actual day-end form support and keeps the selected weight between tabs', async () => {
  const condition = {
    form: { percent: 80, recentSupport: [1, 2], idleDays: 0 },
    load: 0,
    workoutQuality: 0.4,
  };
  vi.mocked(apiFetch)
    .mockReset()
    .mockResolvedValue({ ...state, conditions: [condition, condition, condition] });
  mount();
  await screen.findByText('Сила броска в игре');
  fireEvent.click(screen.getByLabelText('Увеличить вес на 5 кг'));
  fireEvent.click(screen.getByRole('tab', { name: 'Бег' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Штанга' }));
  expect(screen.getByText('45 кг')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Спортивная форма/ }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('5 из 10 пунктов за 7 дней');
});

it('freezes the press clock, preserves the first touch and submits only once', async () => {
  const cfg = { exercise: 'barbell', weight: 40, goal: 5 };
  const start = {
    config: cfg,
    id: 'only-once',
    seed: 42,
    athlete: { ...state.player, ...state.barbell },
  };
  vi.mocked(apiFetch)
    .mockReset()
    .mockResolvedValueOnce(state)
    .mockResolvedValueOnce(start)
    .mockResolvedValueOnce({ workout: null })
    .mockResolvedValue(state);
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const now = vi.spyOn(performance, 'now').mockReturnValue(100);
  try {
    mount();
    fireEvent.click(await screen.findByText('Начать тренировку'));
    fireEvent.click(await screen.findByText('ЖАТЬ'));
    now.mockReturnValue(600);
    fireEvent.click(screen.getByLabelText('Пауза'));
    now.mockReturnValue(10600);
    fireEvent.click(screen.getByText('Продолжить'));
    expect(screen.getByRole('timer')).toHaveTextContent('2,0 с');
    now.mockReturnValue(14100);
    const message = await screen.findByText(/Нет выполненных движений/);
    now.mockRestore();
    await waitFor(() => expect(message).toBeVisible());
    const sent = vi.mocked(apiFetch).mock.calls.filter(([url]) => url === '/gym/finish');
    expect(sent).toHaveLength(1);
    expect(sent[0]![1]?.body).toBe(
      JSON.stringify({ id: start.id, touches: [{ x: 200, y: 500, at: 0 }] }),
    );
  } finally {
    now.mockRestore();
    context.mockRestore();
  }
});
