import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { queryClient } from '../app/queryClient.js';
import { useAuthStore } from '../auth/authStore.js';
import { apiFetch } from '../api/apiFetch.js';
import { BottomNav } from './BottomNav.js';

vi.mock('./useNavigationActivity.js', () => ({
  useNavigationActivity: () => ({ totalUnread: 0, gameActionCount: 0 }),
}));
function Flow() {
  const navigate = useNavigate(),
    location = useLocation();
  return (
    <>
      <BottomNav />
      <output>{location.search}</output>
      <button onClick={() => navigate('/?view=amateur&match=duel&play=1')}>Начать матч</button>
      <button onClick={() => navigate('/?view=amateur&section=duels')}>Вернуться в дуэли</button>
    </>
  );
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});
it('does not let a catalogue read from the hub erase progress confirmed during play', async () => {
  queryClient.clear();
  useAuthStore.setState({
    user: { id: 'player', displayName: 'Игрок', role: 'player', competitionLevel: 'amateur' },
    accessToken: 'test',
    refreshToken: null,
  });
  queryClient.setQueryData(['achievements'], { achievements: [], unclaimedCount: 0 });
  queryClient.setQueryData(['weekly-challenge', 'current'], { challenge: null });
  await queryClient.invalidateQueries({ queryKey: ['achievements'] });
  let resolve!: (response: Response) => void;
  const oldCatalogue = new Promise<Response>((done) => {
    resolve = done;
  });
  let reads = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (String(input).endsWith('/achievements')) {
      reads++;
      return reads === 1 ? oldCatalogue : json({ achievements: [], unclaimedCount: 1 });
    }
    return json({});
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/?view=amateur&section=duels']}>
        <Flow />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    await waitFor(() => expect(reads).toBe(1));
    fireEvent.click(screen.getByText('Начать матч'));
    await act(async () => {
      await apiFetch('/duel/amateur/matches/duel/shot', { method: 'POST', body: '{}' });
    });
    await act(async () => {
      resolve(json({ achievements: [], unclaimedCount: 0 }));
    });
    expect(queryClient.getQueryState(['achievements'])?.isInvalidated).toBe(true);
    fireEvent.click(screen.getByText('Вернуться в дуэли'));
    expect(await screen.findByLabelText('События разделов: 1')).toHaveTextContent('1');
  } finally {
    resolve(json({ achievements: [], unclaimedCount: 0 }));
    view.unmount();
  }
});
