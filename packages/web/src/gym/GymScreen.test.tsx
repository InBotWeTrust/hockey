import type * as Press from './press.js';
import { expect, vi, it } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import { GameMenuProvider } from '../city/GameMenuContext.js';
import { FloatingShortcut } from '../components/FloatingShortcut.js';
import GymScreen from './GymScreen.js';
import { forecast, skillGain, skillRange, progress } from './model.js';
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
it('shows actual level gains and playing strength separately on both gym exercises', async () => {
  vi.mocked(apiFetch)
    .mockReset()
    .mockResolvedValue({
      ...state,
      units: [73440, 0, 73440],
      run: { local: 0, attempts: 0 },
      player: { ...state.player, strength: 24, endurance: 24 },
    });
  mount();
  await screen.findByRole('rowheader', { name: 'Сила броска' });
  for (const name of ['Штанга', 'Бег']) {
    fireEvent.click(screen.getByRole('tab', { name }));
    for (const title of ['Показатели', 'Настройки тренировки', 'Прогресс за полное выполнение']) {
      const h = screen.getByRole('heading', { name: title });
      expect(h).toHaveClass('duel-section-title');
      expect(h.closest('.duel-section')?.parentElement).toHaveClass('duel-game-layout');
    }
    const forecast = document.querySelector('#forecast')!;
    expect(forecast).toHaveTextContent(/\+0,\d+/);
    expect(forecast).toHaveTextContent(/30 → 30,\d+/);
    expect(forecast.querySelector('svg[data-skill]')).toHaveAttribute(
      'data-skill',
      name === 'Штанга' ? 'shot' : 'endurance',
    );
    expect(screen.queryByText(/До уровня .* осталось/)).toBeNull();
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('НавыкБазовый уровеньС учётом формы');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table.querySelector('tbody th')).toHaveTextContent(
      name === 'Штанга' ? 'Сила броска' : 'Выносливость',
    );
    expect(table.querySelector('td:last-child')).toHaveTextContent(/^24 → 24,\d+$/);
    expect(forecast).toContainElement(table);
    expect(screen.queryByText(/твой предел|расчётный предел/i)).toBeNull();
    if (name === 'Бег') {
      expect(forecast).toHaveTextContent('Награда за подход уже максимальная');
      fireEvent.change(screen.getByRole('slider'), { target: { value: '24' } });
      expect(screen.getByText('Может не хватить сил')).toBeVisible();
      expect(forecast).toHaveTextContent('Награда за подход уже максимальная');
    }
    expect(table.querySelector('td strong')).toHaveTextContent(/^30,\d+/);
    const top = screen.getByRole('region', { name: 'Показатели' });
    expect(top.querySelector('table')).toBeNull();
    expect(top.querySelector('.athlete-condition img')).toBeVisible();
    expect(top.querySelectorAll('.athlete-condition .conditionRow')).toHaveLength(2);
    const start = screen.getByRole('button', { name: 'Начать тренировку' });
    expect(start.closest('.training-config-card, .section-scene__panel')).toBeNull();
    expect(start.previousElementSibling).toHaveClass('training-config-card');
    expect(start.previousElementSibling).toBe(forecast);
    expect(forecast.querySelector('.open-reward-skills')).toBeNull();
    expect(forecast.closest('.duel-section')).toContainElement(
      screen.getByRole('heading', { name: 'Прогресс за полное выполнение' }),
    );
    expect(forecast.closest('.duel-section')).not.toContainElement(screen.getByRole('slider'));
    expect(document.body).not.toHaveTextContent(/пункт/i);
  }
});
it('uses the career curve across thresholds and keeps single-unit gains and the cap visible', () => {
  expect(skillRange(73440, 900)).toBe('30 → 30,16');
  expect(skillRange(149 * 300, 900)).toBe('24,88 → 25,11');
  expect(skillRange(624000 - 1, 1)).toBe('99,9999 → 100');
  expect(skillRange(624000, 900)).toBe('100');
  expect(skillGain(73440, 900)).toBeCloseTo(0.1582, 4);
  expect(skillGain(624000, 900)).toBe(0);
  expect(progress(74340).earned).toBeCloseTo(0.16, 2);
  expect(progress(623999).level).toBe(99);
  expect(progress(624000).next).toBe(100);
});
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
  expect(await screen.findByRole('rowheader', { name: 'Сила броска' })).toBeVisible();
  expect(screen.getByText('Усталость после тренировки')).toBeVisible();
  fireEvent.click(screen.getByText('Бег'));
  const disabled = screen.getByRole('button', { name: 'Дорожка недоступна' });
  expect(disabled).toBeDisabled();
  expect(disabled.previousElementSibling).toHaveTextContent('Пора отдохнуть от бега');
  expect(disabled.previousElementSibling).toContainElement(screen.getByRole('table'));
  expect(screen.getByRole('table')).not.toHaveTextContent('→');
  expect(screen.queryByRole('heading', { name: 'Прогресс за полное выполнение' })).toBeNull();
  fireEvent.click(screen.getByText('Штанга'));
  fireEvent.click(screen.getByLabelText('Увеличить вес на 5 кг'));
  fireEvent.change(screen.getByRole('slider', { name: /Количество жимов/ }), {
    target: { value: '2' },
  });
  fireEvent.click(screen.getByText('Начать тренировку'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Нет связи');
  expect(apiFetch).toHaveBeenCalledWith('/gym/start', {
    method: 'POST', signal: expect.any(AbortSignal),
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
          levelGain: 0.10548,
          workout: { volume: 35, targetVolume: 40 },
        },
      ],
    });
  mount();
  await screen.findByRole('rowheader', { name: 'Сила броска' });
  fireEvent.click(screen.getByText('История'));
  await screen.findByText('За всё время');
  expect(screen.getByText('22').closest('button')).toBeNull();
  fireEvent.click(screen.getByText('Бег'));
  fireEvent.click(screen.getByText('История'));
  await screen.findByText('За всё время');
  fireEvent.click(screen.getByText('22'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('35 из 40 м');
  expect(screen.getByRole('dialog')).toHaveTextContent('Выносливость +0,11');
  fireEvent.click(screen.getByLabelText('Закрыть'));
  expect(screen.getByText('21').closest('button')).toBeNull();
  fireEvent.click(screen.getByLabelText('Предыдущий месяц'));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/gym?month=2026-11'));
});

it('keeps both shortcuts floating outside the gym menu without changing their saved positions', async () => {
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
  await screen.findByRole('rowheader', { name: 'Сила броска' });
  for (const name of ['games', 'chat']) {
    const button = screen.getByRole('button', { name });
    expect(button.closest('.section-scene__panel')).toBeNull();
    if (name === 'games') expect(button).toHaveStyle({ top: '210px' });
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
      await screen.findByRole('rowheader', { name: 'Сила броска' });
      if (exercise === 'run') {
        fireEvent.click(screen.getByText('Бег'));
        expect(screen.getByText('200 м за 60 с')).toBeVisible();
        expect(screen.getByRole('region', { name: 'Награда за забег' })).toBeVisible();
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
      expect(apiFetch).toHaveBeenCalledWith('/gym/cancel', {
        method: 'POST', body: JSON.stringify({ id: 'attempt' }),
      });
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
  await screen.findByRole('rowheader', { name: 'Сила броска' });
  fireEvent.click(screen.getByLabelText('Увеличить вес на 5 кг'));
  fireEvent.click(screen.getByRole('tab', { name: 'Бег' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Штанга' }));
  expect(screen.getByText('45 кг')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Спортивная форма/ }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('50% нормы за 7 дней');
  expect(screen.getByRole('dialog')).toHaveTextContent('Сила броска с учётом формы');
});

it.each(['finish', 'expired', 'stalled'])('preserves the first press and handles the result (%s)', async (scenario) => {
  const cfg = { exercise: 'barbell', weight: 40, goal: 5 };
  const start = {
    config: cfg,
    id: 'only-once',
    seed: 42,
    athlete: { ...state.player, ...state.barbell },
  };
  let saving!: () => void;
  const submitted = new Promise<void>(resolve => { saving = resolve; });
  vi.mocked(apiFetch)
    .mockReset()
    .mockResolvedValueOnce(state)
    .mockResolvedValueOnce(start)
    .mockImplementationOnce(async () => {
      saving();
      if (scenario === 'expired') throw Object.assign(new Error('Попытка устарела.'), { code: 'gym_changed', status: 409 });
      if (scenario === 'stalled') return new Promise(() => {});
      return { workout: null };
    })
    .mockImplementation(async path => path === '/gym/finish' ? { workout: null } : state);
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
    if (scenario === 'stalled') vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    now.mockReturnValue(14100);
    if (scenario === 'expired') {
      expect(await screen.findByRole('alert')).toHaveTextContent('Попытка устарела');
      expect(screen.queryByText('Повторить отправку')).toBeNull();
      fireEvent.click(screen.getByText('К настройкам'));
      expect(await screen.findByText('Начать тренировку')).toBeVisible();
      return;
    }
    if (scenario === 'stalled') {
      await act(async () => { await submitted; });
      expect(screen.getByText('Сохраняем результат…')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(12001); });
      vi.useRealTimers();
      fireEvent.click(await screen.findByText('Повторить отправку'));
    }
    const message = await screen.findByText(/Нет выполненных движений/);
    now.mockRestore();
    await waitFor(() => expect(message).toBeVisible());
    const sent = vi.mocked(apiFetch).mock.calls.filter(([url]) => url === '/gym/finish');
    expect(sent).toHaveLength(scenario === 'stalled' ? 2 : 1);
    if (scenario === 'stalled') expect(sent[1]![1]?.body).toBe(sent[0]![1]?.body);
    expect(sent[0]![1]?.body).toBe(
      JSON.stringify({ id: start.id, touches: [{ x: 200, y: 500, at: 0 }] }),
    );
  } finally {
    vi.useRealTimers();
    now.mockRestore();
    context.mockRestore();
  }
});

it('quotes full work even above physical capacity and charges more for harder settings', () => {
  const available = { ...state, run: { local: 0, attempts: 0 } };
  for (const exercise of ['barbell', 'run'] as const) {
    const quote = (hard: boolean) => forecast(available, exercise === 'barbell'
      ? {exercise, weight: 60, goal: hard ? 5 : 2}
      : {exercise, program: 0, pace: hard ? 24 : 14, seconds: 15});
    expect(quote(true).capacity).toBeLessThan(quote(true).plan.target);
    expect(quote(true).rewardUnits).toBeGreaterThan(quote(false).rewardUnits);
    expect(quote(true).cost).toBeGreaterThan(quote(false).cost);
  }
});
