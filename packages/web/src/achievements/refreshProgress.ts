import { queryClient } from '../app/queryClient.js';

// Gameplay confirms progress through both commands and lazy state reconciliation.
// Hidden navigation observers stay disabled during play, so invalidating a shot
// marks the session cache stale without downloading the catalogue on every shot.
export function refreshAchievementProgress(weekly = false): void {
  const keys = [['achievements'], ...(weekly ? [['weekly-challenge', 'current']] : [])];
  for (const queryKey of keys) {
    // Disabled observers can still have an older catalogue request in flight.
    // Cancel it before marking progress stale so it cannot make old data fresh.
    const state = queryClient.getQueryState(queryKey);
    if (state && state.fetchStatus !== 'idle') void queryClient.cancelQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey });
  }
}

const activityLists = new Map<string, string>();
let activityOwner: string | undefined;

function activityChanged(path: string, value: unknown, owner: string | undefined): boolean {
  if (owner !== activityOwner) {
    activityOwner = owner;
    activityLists.clear();
  }
  if (!value || typeof value !== 'object') return false;
  const body = value as Record<string, unknown>;
  let signature: string;
  if (path === '/duel/amateur/events' || path === '/tournaments/classic/active') {
    const list = path === '/duel/amateur/events' ? body.events : body.games;
    if (!Array.isArray(list)) return false;
    signature = JSON.stringify(
      list
        .filter(
          (item): item is Record<string, unknown> => item !== null && typeof item === 'object',
        )
        .map((item) => [
          item.id ?? item.fixture_id ?? item.tournament_id,
          item.status ?? item.state,
          item.tournament_day,
          item.my_completed,
        ])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    );
  } else {
    if (!('matchId' in body)) return false;
    signature = JSON.stringify([body.matchId, body.roomId]);
  }
  if (activityLists.get(path) === signature) return false;
  activityLists.set(path, signature);
  return true;
}

export function refreshAchievementProgressAfterResponse(
  path: string,
  method: string,
  value: unknown,
  owner: string | undefined,
): void {
  const pathname = path.split('?')[0] ?? path;
  const hockey = /^\/(?:duel|tournaments|bonus-games)(?:\/|$)/.test(pathname);
  const write = method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD';
  const barWrite =
    /^\/bar\/(?:games|cards|conversations)(?:\/|$)/.test(pathname) ||
    pathname === '/bar/visitor/purchases' ||
    pathname === '/bar/card-history';
  const stateRead =
    /^\/duel\/(?:daily|training)\/state$/.test(pathname) ||
    /^\/duel\/amateur\/matches\/[^/]+$/.test(pathname) ||
    /^\/tournaments\/[^/]+\/classic\/state$/.test(pathname) ||
    /^\/tournaments\/[^/]+\/fixtures\/[^/]+\/attempt$/.test(pathname) ||
    /^\/bonus-games\/attempts\/[^/]+$/.test(pathname) ||
    /^\/bar\/games\/matches\/[^/]+$/.test(pathname) ||
    /^\/bar\/cards\/(?:maria|matches|rooms)\/[^/]+$/.test(pathname) ||
    /^\/bar\/conversations\/[^/]+$/.test(pathname);
  const activityRead = [
    '/duel/amateur/events',
    '/tournaments/classic/active',
    '/bar/games/lobby',
    '/bar/cards/lobby',
  ].includes(pathname);
  if (
    (write && (hockey || barWrite || pathname.startsWith('/inventory/'))) ||
    (!write && (stateRead || (activityRead && activityChanged(pathname, value, owner))))
  ) {
    refreshAchievementProgress(hockey);
  }
}
