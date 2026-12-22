import { expect, vi, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import GymScreen from './GymScreen.js';
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
vi.mock('./press.js', () => ({ drawPreview: vi.fn() }));
const state = {
  today: '2026-12-22',
  units: [0, 0, 0],
  player: { strength: 0, endurance: 0, fatigue: 0, form: { strength: 80, endurance: 80 } },
  run: { local: 90, attempts: 5 },
  barbell: { local: 0, attempts: 0 },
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
  expect(await screen.findByText('Отдохни до 00:00 по Москве.')).toBeVisible();
  fireEvent.click(screen.getByText('Жим'));
  fireEvent.click(screen.getByLabelText('Увеличить вес'));
  fireEvent.change(screen.getByLabelText('Повторения'), { target: { value: '2' } });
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
  await screen.findByText('Бег');
  fireEvent.click(screen.getByLabelText('Календарь'));
  fireEvent.click(screen.getByText('22'));
  expect(screen.getByText('Бег · 35 из 40 м')).toBeVisible();
  expect(screen.getByText('21')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Предыдущий месяц'));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/gym?month=2026-11'));
});
