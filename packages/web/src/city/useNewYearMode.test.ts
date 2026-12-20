import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { apiFetch } from '../api/apiFetch';
import { useNewYearMode } from './useNewYearMode';

vi.mock('../api/apiFetch', () => ({ apiFetch: vi.fn() }));

it('refreshes the mode when returning to the map and cleans up on exit', async () => {
  const request = vi
    .mocked(apiFetch)
    .mockResolvedValueOnce({ enabled: true })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ enabled: false });
  const { result, unmount } = renderHook(() => useNewYearMode('player'));
  expect(result.current).toBe(false);
  await waitFor(() => expect(result.current).toBe(true));
  expect(request).toHaveBeenCalledWith('/new-year/mode');
  const resume = () =>
    act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  await resume();
  expect(result.current).toBe(true);
  await resume();
  expect(result.current).toBe(false);
  unmount();
  await resume();
  expect(request).toHaveBeenCalledTimes(3);
});
