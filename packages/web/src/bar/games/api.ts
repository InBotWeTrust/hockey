import { coalesceLobbyRequest } from '../lobbyRequest.js';
import { useGameInvites } from './gameInviteStore.js';
import type {
  BarGameId,
  PoolReaction,
  GameCharacter,
  BarGameSnapshot,
  BarGameCommand,
  BarGameLobby,
  GameParticipant,
} from '@hockey/game-core';
import { apiFetch } from '../../api/apiFetch.js';
export type GamePickerPlayer = GameParticipant & {busy?: boolean; lastSeenAt?:string|null};
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });
export const gameApi = {
  reaction: (id:string,requestId:string,emoji:PoolReaction) => apiFetch<BarGameSnapshot>(`/bar/games/matches/${id}/reactions`, post({requestId,emoji})),
  ochkoOffer: () =>
    apiFetch<{ offerId: string; stars: number; balance: number; expiresAt: number }>(
      '/bar/games/ochko/offer',
      post({}),
    ),
  startOchkoStake: (input: { requestId: string; offerId: string; stars: number }) =>
    apiFetch<BarGameSnapshot>('/bar/games/ochko/start', post(input)),
  lobby: () => coalesceLobbyRequest('games', () => apiFetch<BarGameLobby>('/bar/games/lobby')),
  players: (q: string) =>
    apiFetch<GamePickerPlayer[]>(`/bar/games/players?q=${encodeURIComponent(q)}`),
  start: (character: GameCharacter, requestId: string, previousId?: string) =>
    apiFetch<BarGameSnapshot>(
      '/bar/games/computer',
      post({ character, requestId, ...(previousId ? { previousId } : {}) }),
    ),
  read: (id: string, signal?: AbortSignal,preview=false) => apiFetch<BarGameSnapshot>(`/bar/games/matches/${id}${preview?'?preview=1':''}`, { ...(signal ? { signal } : {}) }),
  command: (id: string, input: BarGameCommand, signal?: AbortSignal) =>
    apiFetch<BarGameSnapshot>(`/bar/games/matches/${id}`, {
      ...post(input),
      ...(signal ? { signal } : {}),
    }),
  queue: (kind: BarGameId, cancel = false) =>
    apiFetch<{ matchId: string | null }>(
      '/bar/games/queue',
      cancel ? { method: 'DELETE' } : post({ kind }),
    ),
  invite: (kind: BarGameId, userId: string,stars=0) =>
    apiFetch('/bar/games/invites', post({ kind, userId,...(stars?{stars}:{}) })),
  respond: async (id: string, action: 'accept' | 'decline' | 'cancel',stars=0) => {
    const owner = useGameInvites.getState().owner;
    const result = await apiFetch<{ matchId: string | null }>(`/bar/games/invites/${id}`, post({ action,...(action==='accept'&&stars?{stars}:{}) }));
    if (owner) useGameInvites.getState().remove(owner, id);
    return result;
  },
  localCards: (id: string, leave = false, finish = false) =>
    apiFetch('/bar/games/local-cards', post({ id, leave, finish })),
};
