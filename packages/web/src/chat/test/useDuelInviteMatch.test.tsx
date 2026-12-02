import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import * as api from '../../api/amateurDuel.js';
import { useDuelInviteMatch } from '../useDuelInviteMatch.js';
const result = (status: api.AmateurDuelMatchState['status']) => ({
  match: { status, me: { state: 'invited' } } as api.AmateurDuelMatchState,
});
describe('invitation status polling', () => {
  let client: QueryClient;
  beforeEach(() => {
    vi.useFakeTimers();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  });
  afterEach(() => {
    client.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  function mount() {
    return renderHook(() => useDuelInviteMatch('match', 'chat'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
  }
  const advance = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };
  it('polls a pending invite and stops as soon as cancellation is confirmed', async () => {
    const fetch = vi
      .spyOn(api, 'fetchAmateurMatch')
      .mockResolvedValueOnce(result('invited'))
      .mockResolvedValue(result('cancelled'));
    const hook = mount();
    await advance(1);
    expect(hook.result.current.data?.match.status).toBe('invited');
    await advance(5000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await advance(30000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(hook.result.current.data?.match.status).toBe('cancelled');
  });
  it('does not repeatedly poll an unverified invitation after a network error', async () => {
    const fetch = vi.spyOn(api, 'fetchAmateurMatch').mockRejectedValue(new Error('offline'));
    const hook = mount();
    await advance(1);
    expect(hook.result.current.isError).toBe(true);
    await advance(30000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
