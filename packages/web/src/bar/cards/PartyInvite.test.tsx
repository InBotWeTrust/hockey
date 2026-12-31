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

it('accepts a reserved seat through the personal invitation even when the link is full', async () => {
  const api = await import('./onlineApi.js');
  const respond = vi.spyOn(api, 'respond').mockResolvedValue({ matchId: null, roomId: 'table' });
  try {
    setup({ ...base, personal: true, free: 0, personalInviteId: 'mine', replaces: 'Мария', cost: 0 });
    expect(await screen.findByText(/Твоё место.*Мария/)).toBeVisible();
    expect(screen.getByText('После замены игра бесплатная.')).toBeVisible();
    fireEvent.click(screen.getByText('Принять приглашение'));
    expect(respond).toHaveBeenCalledWith('mine', 'accept');
    expect(joinParty).not.toHaveBeenCalled();
  } finally {
    respond.mockRestore();
  }
});
it('does not tell a seated player the table has no room for them', async () => {
  setup({ ...base, member: true, free: 0 });
  expect(await screen.findByText('Ты за столом')).toBeVisible();
  expect(screen.getByText('Перейти к столу')).toBeEnabled();
});
it('never offers a stale seat after the party ends', async () => {
  setup({ ...base, status: 'ended', member: true });
  await screen.findByText('Партия завершена');
  expect(screen.queryByText('Перейти к столу')).toBeNull();
});
