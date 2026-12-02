import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../app/queryClient.js';
import { useAuthStore } from '../auth/authStore.js';
import { apiFetch } from './apiFetch.js';

const progressPaths = [
  '/bar/games/matches/pool',
  '/bar/games/computer',
  '/bar/games/ochko/start',
  '/bar/cards/maria/match',
  '/bar/cards/matches/match',
  '/bar/cards/rooms/room',
  '/bar/conversations/igor',
  '/bar/visitor/purchases',
  '/bar/card-history',
  '/duel/daily/shot',
  '/duel/training/shot',
  '/duel/training/course/timing/shot',
  '/duel/training/advanced/v2/timing/shot',
  '/duel/amateur/matches/duel/shot',
  '/tournaments/cup/classic/shot',
  '/bonus-games/attempts/attempt/shot',
];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
function seed() {
  queryClient.setQueryData(['achievements'], { achievements: [], unclaimedCount: 0 });
  queryClient.setQueryData(['weekly-challenge', 'current'], { challenge: null });
}
function invalidated() {
  return queryClient.getQueryState(['achievements'])?.isInvalidated;
}

beforeEach(() => {
  queryClient.clear();
  useAuthStore.setState({
    user: { id: 'player', displayName: 'Игрок' },
    accessToken: 'test',
    refreshToken: null,
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ saved: true }));
  seed();
});
afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('shared achievement cache after confirmed gameplay', () => {
  it.each(progressPaths)('invalidates cached task counters after %s succeeds', async (path) => {
    await apiFetch(path, { method: 'POST', body: '{}' });
    expect(invalidated()).toBe(true);
    // An inactive cache is marked stale without fetching the catalogue per shot.
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    '/bar/games/matches/pool',
    '/bar/cards/maria/match',
    '/bar/cards/matches/match',
    '/bar/cards/rooms/room',
    '/bar/conversations/maria',
    '/duel/daily/state',
    '/duel/training/state',
    '/duel/amateur/matches/duel',
    '/tournaments/cup/classic/state',
  ])('also refreshes progress confirmed by a state read at %s', async (path) => {
    await apiFetch(path);
    expect(invalidated()).toBe(true);
  });
  it('invalidates the weekly reward counter after hockey progress too', async () => {
    await apiFetch('/duel/daily/shot', { method: 'POST', body: '{}' });
    expect(queryClient.getQueryState(['weekly-challenge', 'current'])?.isInvalidated).toBe(true);
  });
  it.each([
    '/achievements',
    '/chat/list',
    '/inventory/me',
    '/bar/layout',
    '/bar/games/players?q=Игорь',
  ])('does not refresh task counters for unrelated read %s', async (path) => {
    await apiFetch(path);
    expect(invalidated()).toBe(false);
  });
  it('does not refresh after a rejected move', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ error: { code: 'conflict' } }, 409));
    await expect(apiFetch('/bar/games/matches/pool', { method: 'POST' })).rejects.toThrow();
    expect(invalidated()).toBe(false);
  });
  it('ignores a previous account response arriving after an account switch', async () => {
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const request = apiFetch('/duel/daily/shot', { method: 'POST' });
    useAuthStore.setState({ user: { id: 'other', displayName: 'Другой игрок' } });
    resolve(json({}));
    await request;
    expect(invalidated()).toBe(false);
  });
  it('keeps a successful response usable when optional activity entries are malformed', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ events: [null] }));
    await expect(apiFetch('/duel/amateur/events')).resolves.toEqual({ events: [null] });
  });
  it.each([
    ['/duel/amateur/events', { events: [{ id: 'duel', status: 'active' }] }, { events: [] }],
    [
      '/tournaments/classic/active',
      { games: [{ tournament_id: 'cup', state: 'period_active' }] },
      { games: [] },
    ],
    ['/bar/games/lobby', { matchId: 'pool' }, { matchId: null }],
    ['/bar/cards/lobby', { matchId: 'cards', roomId: null }, { matchId: null, roomId: null }],
  ])(
    'refreshes a finished background game at %s without polling the catalogue for unchanged state',
    async (path, active, finished) => {
      vi.mocked(fetch).mockResolvedValueOnce(json(active));
      await apiFetch(path);
      seed();
      vi.mocked(fetch).mockResolvedValueOnce(json({ ...active, serverNow: 2000 }));
      await apiFetch(path);
      expect(invalidated()).toBe(false);
      vi.mocked(fetch).mockResolvedValueOnce(json(finished));
      await apiFetch(path);
      expect(invalidated()).toBe(true);
    },
  );
});
