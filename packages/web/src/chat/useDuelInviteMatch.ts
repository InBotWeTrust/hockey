import { ApiError } from '../api/apiFetch.js';
import { useQuery } from '@tanstack/react-query';
import { fetchAmateurMatch } from '../api/amateurDuel.js';

export const DUEL_INVITE_STATUS_KEY = ['amateur-duel', 'invite-status'] as const;

/** An invitation disappearing from the overview does not mean it is pending. */
export function useDuelInviteMatch(matchId: string | null, chatId: string, enabled = true) {
  return useQuery({
    queryKey: [...DUEL_INVITE_STATUS_KEY, matchId],
    queryFn: ({ signal }) => fetchAmateurMatch(matchId!, { signal }),
    enabled: matchId !== null && enabled,
    meta: { duelInviteChatId: chatId },
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (query) => {
      const match = query.state.data?.match;
      return !query.state.error && match?.status === 'invited' && match.me.state === 'invited'
        ? 5000
        : false;
    },
  });
}

export function isDuelInviteMissing(error: unknown): boolean {
  return error instanceof ApiError && [403, 404, 410].includes(error.status);
}
