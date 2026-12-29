import * as barNovice from './useBarNovice.js';
vi.mock('./useBarNovice.js', async (importOriginal) => ({
  ...(await importOriginal<typeof barNovice>()),
  useBarNovice: vi.fn(() => false),
}));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { BarChallengeButton } from './BarChallengeButton.js';
import { gameApi } from './games/api.js';
import { apiFetch } from '../api/apiFetch.js';
vi.mock('./games/api.js', () => ({
  gameApi: { invite: vi.fn().mockResolvedValue({ id: 'invite' }) },
}));
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn().mockResolvedValue({ roomId: 'room' }) }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(barNovice.useBarNovice).mockReturnValue(false);
});
function open() {
  render(
    <MemoryRouter>
      <BarChallengeButton userId="other" name="Александр" avatarUrl="/avatar.png" />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Предложить сыграть в баре'));
}
it('reveals the required table sizes after selecting cards, without scrolling other games', () => {
  const targets: HTMLElement[] = [];
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function () {
    targets.push(this);
  };
  try {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Бильярд' }));
    expect(targets).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Карты' }));
    expect(targets).toHaveLength(1);
    expect(targets[0]).toContainElement(screen.getByRole('group', { name: 'Размер стола' }));
    expect(screen.getByRole('button', { name: 'Предложить' })).toBeDisabled();
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});
it('keeps one bottom action disabled until a game is selected', () => {
  open();
  expect(screen.getByRole('button', { name: 'Предложить' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Морской бой' }));
  expect(screen.getByRole('button', { name: 'Предложить' })).toBeEnabled();
  expect(gameApi.invite).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Морской бой' }));
  expect(screen.getByRole('button', { name: 'Предложить' })).toBeDisabled();
});
it('sends the selected game only through the bottom action', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Морской бой' }));
  fireEvent.click(screen.getByRole('button', { name: 'Предложить' }));
  await waitFor(() => expect(gameApi.invite).toHaveBeenCalledWith('battleship', 'other'));
});
it('supports multiple table sizes and disables sending when all are deselected', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Карты' }));
  const send = screen.getByRole('button', { name: 'Предложить' });
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '2 игрока' }));
  fireEvent.click(screen.getByRole('button', { name: '6 игроков' }));
  expect(screen.getByRole('button', { name: '2 игрока' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(send);
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith('/bar/cards/profile-invites', {
      method: 'POST',
      body: JSON.stringify({ userId: 'other', capacity: [2, 6] }),
    }),
  );
});
it('requires a table size again after deselecting the last format', () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Карты' }));
  const two = screen.getByRole('button', { name: '2 игрока' });
  fireEvent.click(two);
  fireEvent.click(two);
  expect(screen.getByRole('button', { name: 'Предложить' })).toBeDisabled();
});

it('confirms a bar invitation without reporting an unavailable duel', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Бильярд' }));
  fireEvent.click(screen.getByRole('button', { name: 'Предложить' }));
  expect(await screen.findByText('Приглашение отправлено')).toBeInTheDocument();
  expect(screen.queryByText('Дуэль недоступна')).not.toBeInTheDocument();
});

it('conceals locked game names and artwork for a novice', () => {
  vi.mocked(barNovice.useBarNovice).mockReturnValue(true);
  open();
  expect(screen.getAllByRole('button', { name: 'Недоступно' })).toHaveLength(3);
  for (const name of ['Карты', 'Шашки', 'Морской бой'])
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
});
it('clears the stake when a direct card invitation becomes a multi-seat invitation', async () => {
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Карты' }));
  fireEvent.click(screen.getByRole('button', { name: '2 игрока' }));
  vi.mocked(apiFetch).mockResolvedValueOnce({ balance: 100, limit: 20, allowed: true });
  fireEvent.click(screen.getByRole('button', { name: /Без ставки/ }));
  fireEvent.click(await screen.findByRole('button', { name: /20%/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать по 20 ★' }));
  expect(await screen.findByRole('button', { name: 'Предложить по 20 ★' })).toBeEnabled();
  fireEvent.click(await screen.findByRole('button', { name: '3 игрока' }));
  expect(screen.queryByRole('button', { name: 'Предложить по 20 ★' })).toBeNull();
  fireEvent.click(screen.getByText('Предложить'));
  await waitFor(() =>
    expect(apiFetch).toHaveBeenLastCalledWith('/bar/cards/profile-invites', {
      method: 'POST',
      body: JSON.stringify({ userId: 'other', capacity: [2, 3] }),
    }),
  );
});

it('lets a novice choose a stake for an unlocked game', async () => {
  vi.mocked(barNovice.useBarNovice).mockReturnValue(true);
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Дартс' }));
  vi.mocked(apiFetch).mockResolvedValueOnce({ balance: 100, limit: 20, allowed: true });
  fireEvent.click(screen.getByRole('button', { name: /Без ставки/ }));
  fireEvent.click(await screen.findByRole('button', { name: /20%/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать по 20 ★' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Предложить по 20 ★' }));
  await waitFor(() => expect(gameApi.invite).toHaveBeenCalledWith('darts', 'other', 20));
});

it('tells the sender when the selected opponent cannot play', async () => {
  const reason = 'Приглашение не отправлено. Игра откроется сопернику, когда он получит статус «Любитель».';
  vi.mocked(gameApi.invite).mockRejectedValueOnce(new Error(reason));
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Шашки' }));
  fireEvent.click(screen.getByRole('button', { name: 'Предложить' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  expect(screen.queryByText('Приглашение отправлено')).toBeNull();
  expect(screen.queryByText('Приглашение придёт в личный чат.')).toBeNull();
});
