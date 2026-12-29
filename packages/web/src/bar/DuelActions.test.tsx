import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch } from '../api/apiFetch.js';
import { BarInviteActions } from '../chat/components/BarInviteActions.js';
import { Rematch, StakeAnswer } from './DuelActions.js';
import { StakePicker } from './StakePicker.js';

vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
const fetchMock = vi.mocked(apiFetch);
afterEach(() => {
  fetchMock.mockReset();
});
const balance = { balance: 100, limit: 20, allowed: true };
const click = (s: string) => fireEvent.click(screen.getByRole('button', { name: s }));
it('keeps the original counter editable on a server refusal and sends only the new amount', async () => {
  fetchMock
    .mockResolvedValueOnce(balance)
    .mockResolvedValueOnce(balance)
    .mockRejectedValueOnce(new Error('Условия изменились.'))
    .mockResolvedValue(balance);
  const answer = vi.fn();
  render(<StakeAnswer id="test" cards stars={35} busy={false} answer={answer} />);
  expect(await screen.findByText('Твой максимум — 20 ★')).toBeVisible();
  expect(screen.queryByText('Принять за 35 ★')).toBeNull();
  click('Предложить 20 ★');
  expect(await screen.findByLabelText('Моя ставка')).toHaveValue('20');
  click('Предложить по 20 ★');
  expect(await screen.findByRole('alert')).toHaveTextContent('Условия изменились.');
  expect(fetchMock).toHaveBeenCalledWith('/bar/games/invites/test/counter', {
    method: 'POST',
    body: JSON.stringify({ cards: true, stars: 20 }),
  });
  click('Без ставки');
  click('Предложить без ставки');
  await screen.findByText('Встречное предложение отправлено');
  expect(answer).not.toHaveBeenCalled();
});
it('does not silently accept the stale amount from a chat card', async () => {
  fetchMock.mockResolvedValueOnce(balance).mockRejectedValueOnce(new Error('Условия изменились.'));
  const invite = {
    type: 'bar_game_invite' as const,
    kind: 'darts' as const,
    inviteId: 'test',
    senderId: 'a',
    receiverId: 'b',
    capacity: 2,
    roomId: null,
    matchId: null,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    status: 'pending' as const,
    stars: 15,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <BarInviteActions invite={invite} isOwn={false} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  click('Принять за 15 ★');
  expect(await screen.findByRole('alert')).toHaveTextContent('Условия изменились.');
  expect(fetchMock).toHaveBeenCalledWith('/bar/games/invites/test', {
    method: 'POST',
    body: JSON.stringify({ action: 'accept', stars: 15 }),
  });
  expect(screen.queryByText('Перейти в игру')).toBeNull();
});
it('prevents a second submit and keeps one star available on a balance of three', async () => {
  fetchMock.mockResolvedValue({ balance: 3, limit: 1, allowed: true });
  const apply = vi.fn();
  render(<StakePicker initial={0} mode="offer" apply={apply} close={vi.fn()} />);
  const input = await screen.findByLabelText('Моя ставка');
  fireEvent.change(input, { target: { value: '2' } });
  expect(screen.getByText('Проверь сумму')).toBeDisabled();
  fireEvent.change(input, { target: { value: '1' } });
  const button = screen.getByText('Выбрать по 1 ★');
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
  expect(apply).toHaveBeenCalledWith(1);
});
it('starts rematch negotiation from a result, never starts a match without acceptance', async () => {
  fetchMock.mockResolvedValueOnce(balance).mockResolvedValueOnce({ id: 'counter' });
  render(<Rematch userId="other" kind="darts" stars={8} />);
  click('Предложить реванш');
  expect(await screen.findByLabelText('Моя ставка')).toHaveValue('8');
  click('Предложить по 8 ★');
  expect(await screen.findByText('Вызов отправлен в чат')).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith('/bar/games/invites', {
    method: 'POST',
    body: JSON.stringify({ kind: 'darts', userId: 'other', stars: 8 }),
  });
});
