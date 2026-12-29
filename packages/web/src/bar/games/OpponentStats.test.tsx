import { act, waitFor, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createMatch, publicRuntime, type BarGameSnapshot } from '@hockey/game-core';
import { GameMenu } from './GameMenu.js';
import { apiFetch } from '../../api/apiFetch.js';

vi.mock('../../api/apiFetch.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiFetch: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function snapshot(kind: BarGameSnapshot['kind']): BarGameSnapshot {
  return {
    id: 'test',
    kind,
    character: null,
    player: 1,
    participants: [
      { userId: 'other', displayName: 'Иван', avatarUrl: null },
      { userId: 'me', displayName: 'Аня', avatarUrl: null },
    ],
    runtime: publicRuntime(createMatch(kind, 0, 0, false, 4), 1),
    ready: null,
    serverNow: 0,
  };
}
const stats = {
  played: 4,
  wins: 2,
  opponentWins: 1,
  draws: 1,
  multi: 0,
  recent: ['win', 'loss', 'win', 'draw'],
};
it.each(['billiards', 'darts', 'armwrestling', 'ochko', 'checkers', 'battleship'] as const)(
  'loads only on tap and keeps the modal stable on %s ticks',
  async (kind) => {
    const view = snapshot(kind);
    vi.mocked(apiFetch).mockResolvedValueOnce(stats);
    const page = render(<GameMenu view={view} now={0} />);
    expect(apiFetch).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Личные встречи · Иван' });
    fireEvent.click(button);
    page.rerender(<GameMenu view={{ ...view }} now={1500} />);
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(dialog.getByText('50%')).toBeVisible());
    expect(dialog.getByText('25%')).toBeVisible();
    expect(dialog.getByText('Ничьи · 1')).toBeVisible();
    expect(dialog.getByText('2:1')).toBeVisible();
    expect(dialog.queryByText('Все игры')).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(
      '/bar/games/stats/test?source=game',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Закрыть' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);
it('retries a failed character lookup and discards requests after changing match', async () => {
  const view = { ...snapshot('billiards'), player: 0 as const, character: 'veronika' as const };
  const page = render(<GameMenu view={view} now={0} />);
  vi.mocked(apiFetch)
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ played: 0, wins: 0, opponentWins: 0, draws: 0, multi: 0, recent: [] });
  const button = screen.getByRole('button', { name: /Личные встречи/ });
  fireEvent.click(button);
  fireEvent.click(await screen.findByText('Повторить'));
  await waitFor(() => expect(screen.getByText('Первая встреча')).toBeVisible());
  fireEvent.click(screen.getByText('К игре'));
  vi.mocked(apiFetch).mockReturnValueOnce(new Promise(() => {}));
  fireEvent.click(button);
  const signal = vi.mocked(apiFetch).mock.calls.at(-1)?.[1]?.signal;
  await act(async () => page.rerender(<GameMenu view={{ ...view, id: 'next' }} now={1000} />));
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps the online clock synced to the game without sending pause commands', async () => {
  const view = snapshot('checkers');
  view.runtime.deadline = 24_000;
  vi.mocked(apiFetch).mockResolvedValueOnce(stats);
  const page = render(<GameMenu view={view} now={2000} />);
  fireEvent.click(screen.getByRole('button', { name: /Личные встречи/ }));
  const modal = within(await screen.findByRole('dialog'));
  expect(modal.getByRole('timer')).toHaveTextContent('0:22');
  page.rerender(<GameMenu view={view} now={5000} />);
  expect(modal.getByRole('timer')).toHaveTextContent('0:19');
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('opens character stats after server confirmation and keeps the modal until resume', async () => {
  const view = { ...snapshot('billiards'), player: 0 as const, character: 'veronika' as const };
  const change = vi.fn();
  const menu = (paused: boolean) => (
    <GameMenu
      view={{ ...view, rulesPaused: paused, statsPaused: paused }}
      onStatsPause={change}
      now={0}
    />
  );
  const page = render(menu(false));
  vi.mocked(apiFetch).mockResolvedValueOnce(stats);
  fireEvent.click(screen.getByRole('button', { name: /Личные встречи/ }));
  expect(change).toHaveBeenCalledWith(true);
  expect(apiFetch).not.toHaveBeenCalled();
  page.rerender(menu(true));
  await waitFor(() => expect(screen.getByText('2:1')).toBeVisible());
  expect(screen.getByText('Игра на паузе')).toBeVisible();
  fireEvent.click(screen.getByText('К игре'));
  expect(change).toHaveBeenLastCalledWith(false);
  expect(screen.getByRole('dialog')).toBeVisible();
  page.rerender(menu(false));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('uses the same comparison and live timer at a mixed card table', async () => {
  const { PersonalHistory } = await import('../cards/PartyDialogs.js');
  vi.mocked(apiFetch).mockResolvedValueOnce(stats);
  render(<PersonalHistory view={{id:'room'}} kind="room"
    me={{displayName:'Игрок'}} opponent={{userId:'bot:maria',displayName:'Мария'}}
    close={vi.fn()} remaining={12} busy={false} error={null} />);
  expect(await screen.findByLabelText('Счёт по победам 2:1')).toBeInTheDocument();
  expect(screen.getByRole('timer')).toHaveTextContent('0:12');
  expect(screen.getByLabelText('Ничья')).toHaveAttribute('data-result','draw');
  expect(vi.mocked(apiFetch).mock.calls.at(-1)?.[0]).toBe('/bar/games/stats/room?source=room&opponentId=bot%3Amaria');
});
it('displays the net personal star result separately from the bank', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ ...stats, stakes: { played: 3, won: 50, lost: 70 } });
  render(<GameMenu view={snapshot('darts')} now={0} />);
  fireEvent.click(screen.getByRole('button', { name: /Личные встречи/ }));
  await waitFor(() => expect(screen.getByText('На звёзды · 3')).toBeVisible());
  const net = screen.getByText('Итого -20');
  expect(net).toBeVisible();
  expect(net).toHaveTextContent('Итого -20 ★');
  expect(within(net).getByText('★')).toHaveStyle({ color: '#ffcb32' });
});
