import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SharePicker, canForward, shareLink } from '../components/SharePicker.js';
import { apiFetch } from '../../api/apiFetch.js';
import type { ChatMessageDTO } from '../api.js';
vi.mock('../../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));
vi.mock('../api.js', () => ({
  fetchChatList: async () => [{ id: 'group', type: 'group', name: 'Команда' }],
  searchUsers: async () => [{ userId: 'other', displayName: 'Иван' }],
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it('submits one request for a recent chat and a searched player, and reuses the key on failure', async () => {
  const close = vi.fn();
  vi.mocked(apiFetch).mockRejectedValueOnce(new Error('Обрыв')).mockResolvedValueOnce({ sent: 2 });
  render(<SharePicker source={{ roomId: 'room' }} close={close} />);
  fireEvent.click(await screen.findByText('Команда'));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Иван' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Иван Игрок' }));
  const send = screen.getByRole('button', { name: 'Отправить · 2' });
  expect(send.querySelector('svg')).not.toBeNull();
  expect(
    screen.getByRole('button', { name: 'Скопировать ссылку' }).querySelector('svg'),
  ).not.toBeNull();
  fireEvent.click(send);
  await screen.findByText('Обрыв');
  fireEvent.click(send);
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  const calls = vi.mocked(apiFetch).mock.calls;
  expect(calls[0]).toEqual(calls[1]);
  expect(JSON.parse(String(calls[0]![1]!.body))).toMatchObject({
    source: { roomId: 'room' },
    targets: [{ chatId: 'group' }, { userId: 'other' }],
  });
});
it('shares a single public address without passing a personal reservation or other objects', () => {
  const message = {
    metadata: { type: 'bar_game_invite', party: true, roomId: 'r', inviteId: 'private' },
  } as unknown as ChatMessageDTO;
  expect(shareLink({ message })).toBe(shareLink({ roomId: 'r' }));
  expect(canForward({ ...message, metadata: { type: 'tournament_announcement' } })).toBe(false);
  expect(canForward({ ...message, metadata: { type: 'achievement' } })).toBe(false);
});
