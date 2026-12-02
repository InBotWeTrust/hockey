import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { queryClient } from '../../app/queryClient.js';
import { useAuthStore } from '../../auth/authStore.js';
import { recordCardGame } from './cardHistoryDelivery.js';

const match = {
  id: '11111111-1111-4111-8111-111111111111',
  character: 'grigory' as const,
  result: 'win' as const,
  startedAt: '2026-12-02T10:00:00.000Z',
  endedAt: '2026-12-02T10:01:00.000Z',
  surrendered: false,
  caughtCheats: 0,
};
beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  useAuthStore.setState({
    user: { id: 'player', displayName: 'Игрок' },
    accessToken: 'test',
    refreshToken: null,
  });
  queryClient.setQueryData(['achievements'], { achievements: [], unclaimedCount: 0 });
});
afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});
it('refreshes tasks when a locally played card result is acknowledged', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ saved: true })));
  recordCardGame('player', match);
  await waitFor(() =>
    expect(queryClient.getQueryState(['achievements'])?.isInvalidated).toBe(true),
  );
});
it('does not refresh before a failed result delivery is acknowledged', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }));
  recordCardGame('player', match);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(queryClient.getQueryState(['achievements'])?.isInvalidated).toBe(false);
});
