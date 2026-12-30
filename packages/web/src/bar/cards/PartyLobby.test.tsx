import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PartyLobby } from './PartyLobby.js';
import type { RoomView } from './roomApi.js';

const host = { userId: 'host', displayName: 'Анна', avatarUrl: null, status: 'waiting', count: 0 };
const guest = { ...host, userId: 'guest', displayName: 'Иван' };
const bot = { ...host, userId: 'bot:maria', displayName: 'Мария', character: 'maria' as const };
const base: RoomView = {
  id: 'table', owner: 'host', capacity: 4, party: true, status: 'waiting', open: true,
  seats: [host], free: 3, pending: [], ready: [], searchUntil: null, countdownAt: null,
  proposed: false, revision: 1, serverNow: 0, game: null,
};
function show(overrides: Partial<RoomView>, userId = 'host') {
  const send = vi.fn();
  const cancel = vi.fn();
  render(<MemoryRouter><PartyLobby view={{ ...base, ...overrides }} userId={userId} send={send}
    now={0} error={null} busy={false} invite={vi.fn()} cancel={cancel} /></MemoryRouter>);
  return { send, cancel };
}
afterEach(cleanup);

it('explains how to fill an empty table and names the autofill action', () => {
  const { send } = show({});
  expect(screen.getByText(/Пригласи игрока или добавь персонажа/)).toBeVisible();
  expect(screen.getByText('Начать игру')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Заполнить персонажами' }));
  expect(send).toHaveBeenCalledWith({ type: 'fill' });
});
it('allows a partial table to start without filling the other seats', () => {
  const { send } = show({ seats: [host, bot], free: 2 });
  expect(screen.getByText(/Можно начать текущим составом/)).toBeVisible();
  fireEvent.click(screen.getByText('Начать игру'));
  expect(send).toHaveBeenCalledWith({ type: 'start' });
});
it('lets guests confirm immediately without waiting for a proposal', () => {
  const { send } = show({ seats: [host, guest], free: 2 }, 'guest');
  fireEvent.click(screen.getByRole('button', { name: 'Готов' }));
  expect(send).toHaveBeenCalledWith({ type: 'ready' });
  expect(screen.queryByRole('timer')).toBeNull();
});
it('shows a check and waits for the host after confirmation', () => {
  show({ seats: [host, guest], ready: ['guest'] }, 'guest');
  expect(screen.getByText('Иван').parentElement?.querySelector('.party-ready svg')).not.toBeNull();
  expect(screen.queryByRole('button', { name: 'Готов' })).toBeNull();
  expect(screen.getByText(/Ждём начала игры/)).toBeVisible();
});
it('keeps start disabled for the host until all guests are ready', () => {
  show({ seats: [host, guest, bot], free: 1 });
  expect(screen.getByText('Начать игру')).toBeDisabled();
  expect(screen.getByText('Иван').parentElement).toHaveTextContent('Не готов');
});
it('lets the host launch a ready table immediately', () => {
  const { send } = show({ seats: [host, guest, bot], ready: ['guest'], free: 1 });
  expect(screen.getByText('Иван').parentElement?.querySelector('.party-ready svg')).not.toBeNull();
  fireEvent.click(screen.getByText('Начать игру'));
  expect(send).toHaveBeenCalledWith({ type: 'start' });
});
it('shows who still needs to confirm rather than marking them as ready', () => {
  show({ status: 'confirming', seats: [host, guest], ready: ['host'], readyUntil: 50000 });
  expect(screen.getByText('Иван').parentElement).toHaveTextContent('Ждём подтверждения');
});
const reserved: Partial<RoomView> = {
  capacity: 2, free: 0, seats: [host, { ...bot, reserved: true }], pending: ['guest'],
  invitations: [{ ...guest, id: 'inv', replace: bot.userId }],
};
it('keeps a personal replacement on one row and supports cancelling it', () => {
  const { cancel } = show(reserved);
  expect(document.querySelectorAll('.party-seat')).toHaveLength(2);
  expect(screen.getByText('Иван').parentElement).toHaveTextContent('Мария');
  expect(screen.getByText('Начать игру')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Отменить приглашение Иван'));
  expect(cancel).toHaveBeenCalledWith('inv');
});
it('warns before closing the table cancels invitations', () => {
  const { send } = show(reserved);
  fireEvent.click(screen.getByText('Закрыть вход'));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Оставить открытым'));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Закрыть вход'));
  fireEvent.click(screen.getByText('Закрыть и отменить приглашения'));
  expect(send).toHaveBeenCalledWith({ type: 'open', open: false });
});

it('warns a guest when the owner adds a character after they joined a free table', () => {
  const view = { ...base, seats: [host, guest], cost: 0 };
  const display = (room: RoomView) => <MemoryRouter><PartyLobby view={room} userId="guest" send={vi.fn()}
    now={0} error={null} busy={false} invite={vi.fn()} cancel={vi.fn()} /></MemoryRouter>;
  const { rerender } = render(display(view));
  rerender(display({ ...view, seats: [host, guest, bot], cost: 1, status: 'confirming', ready: ['host'] }));
  expect(screen.getByText(/Теперь за столом есть персонажи/)).toBeVisible();
  rerender(display(view));
  expect(screen.queryByText(/Теперь за столом есть персонажи/)).toBeNull();
});
