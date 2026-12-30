import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PartyInvite } from './PartyInvite.js';
import { inspectParty, joinParty, type PartyInfo } from './roomApi.js';
vi.mock('./roomApi.js', () => ({ inspectParty: vi.fn(), joinParty: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const base: PartyInfo = {
  id: 'table',
  status: 'waiting',
  seats: ['Александр', 'Мария'],
  member: false,
  open: true,
  personal: false,
  capacity: 3,
  cost: 1,
  free: 1,
};
function setup(data: PartyInfo) {
  vi.mocked(inspectParty).mockResolvedValue(data);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PartyInvite id="table" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
it('explains exhausted attempts on a public link and stays outside the room', async () => {
  vi.mocked(joinParty).mockRejectedValue(
    Object.assign(new Error('limit'), { code: 'bar_game_limit' }),
  );
  setup(base);
  fireEvent.click(await screen.findByText('Присоединиться'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'На сегодня закончились попытки на игры с персонажами',
  );
  expect(joinParty).toHaveBeenCalledTimes(1);
});
it('refreshes after losing the race, removes the action and reports the full table', async () => {
  vi.mocked(joinParty).mockRejectedValue(Object.assign(new Error('full'), { status: 409 }));
  setup(base);
  const join = await screen.findByText('Присоединиться');
  vi.mocked(inspectParty).mockResolvedValue({ ...base, free: 0 });
  fireEvent.click(join);
  expect(await screen.findByText('Мест нет')).toBeVisible();
  expect(screen.queryByText('Присоединиться')).toBeNull();
});
it.each([
  { ...base, open: false },
  { ...base, personal: true },
  { ...base, status: 'playing' as const },
])('prevents ordinary joins when unavailable', async (data) => {
  setup(data);
  await screen.findByRole('status');
  expect(screen.queryByText('Присоединиться')).toBeNull();
});
