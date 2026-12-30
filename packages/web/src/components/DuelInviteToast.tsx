import { sound } from '../audio/world.js';
import { useAuthStore } from '../auth/authStore.js';
import { useDuelInviteMatch, isDuelInviteMissing } from '../chat/useDuelInviteMatch.js';
import { useAmateurAccess } from '../amateur/useAmateurAccess.js';
import { InvitationToast } from './InvitationToast.js';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { acceptAmateurDuel, declineAmateurDuel } from '../api/amateurDuel.js';
import { guardAmateurMutation } from '../amateur/amateurAccess.js';
import type { AmateurDuelInviteMessageMetadata, ChatMessageDTO } from '../chat/api.js';
import {
  DUEL_INVITE_RECEIVED_EVENT,
  type DuelInviteReceivedDetail,
} from '../chat/useChatSocket.js';

interface DuelInviteToastState {
  chatId: string;
  message: ChatMessageDTO;
  invite: AmateurDuelInviteMessageMetadata;
  displayUntil: number | null;
}

function parseInvite(message: ChatMessageDTO): AmateurDuelInviteMessageMetadata | null {
  const metadata = message.metadata;
  if (
    typeof metadata !== 'object' ||
    metadata === null ||
    metadata.type !== 'amateur_duel_invite' ||
    typeof metadata.matchId !== 'string'
  ) {
    return null;
  }
  return metadata as AmateurDuelInviteMessageMetadata;
}

export function DuelInviteToast({
  suppressed = false,
}: {
  suppressed?: boolean;
}): JSX.Element | null {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<DuelInviteToastState | null>(null);
  const amateurAccess = useAmateurAccess();
  const owner = useRef<string | null>(null);
  const seen = useRef(new Set<string>());
  const matchQuery = useDuelInviteMatch(toast?.invite.matchId ?? null, toast?.chatId ?? '');
  const match = matchQuery.data?.match;
  const resolved =
    isDuelInviteMissing(matchQuery.error) ||
    (!!match && (match.status !== 'invited' || match.me.state !== 'invited'));
  useEffect(() => {
    if (resolved) setToast(null);
  }, [resolved]);

  useEffect(() => {
    const onInvite = (event: Event): void => {
      const detail = (event as CustomEvent<DuelInviteReceivedDetail>).detail;
      const invite = parseInvite(detail.message);
      if (!invite) return;
      const userId = useAuthStore.getState().user?.id ?? null;
      if (owner.current !== userId) {
        owner.current = userId;
        seen.current.clear();
      }
      if (seen.current.has(detail.message.id)) return;
      seen.current.add(detail.message.id);
      if (seen.current.size > 200) seen.current.delete(seen.current.values().next().value!);
      const deadline = Date.parse(invite.endsAt);
      if (Number.isFinite(deadline) && deadline <= Date.now()) return;
      setToast({ chatId: detail.chatId, message: detail.message, invite, displayUntil: null });
    };
    window.addEventListener(DUEL_INVITE_RECEIVED_EVENT, onInvite);
    return () => window.removeEventListener(DUEL_INVITE_RECEIVED_EVENT, onInvite);
  }, []);

  useEffect(() => {
    if (!toast) return;
    // Queue invitations received during gameplay. Once first shown, hiding the
    // toast never pauses or extends its original ten-second display deadline.
    if (toast.displayUntil === null) {
      if (!suppressed)
        setToast((current) =>
          current === toast ? { ...current, displayUntil: Date.now() + 10_000 } : current,
        );
      return;
    }
    const replyDeadline = Date.parse(toast.invite.endsAt);
    const until = Math.min(
      toast.displayUntil,
      Number.isFinite(replyDeadline) ? replyDeadline : Infinity,
    );
    const remaining = until - Date.now();
    if (remaining <= 0) {
      setToast(null);
      return;
    }
    const timeoutId = window.setTimeout(
      () => setToast((current) => (current === toast ? null : current)),
      remaining,
    );
    return () => window.clearTimeout(timeoutId);
  }, [suppressed, toast]);

  const acceptMut = useMutation({
    mutationFn: (matchId: string) => acceptAmateurDuel(matchId),
    onSuccess: (_res, matchId) => {
  sound('accepted');
      setToast(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
      navigate(`/?view=amateur&match=${encodeURIComponent(matchId)}&play=1`);
    },
    onError: () => {
      setToast(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });

  const declineMut = useMutation({
    mutationFn: (matchId: string) => declineAmateurDuel(matchId),
    onSuccess: () => {
      setToast(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
    onError: () => {
      setToast(null);
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });

  if (
    !toast ||
    suppressed ||
    resolved ||
    (toast.displayUntil !== null && toast.displayUntil <= Date.now()) ||
    Date.parse(toast.invite.endsAt) <= Date.now()
  )
    return null;

  const pending = acceptMut.isPending || declineMut.isPending || matchQuery.isFetching || !match;
  const name = toast.invite.challengerName || toast.message.senderDisplayName || 'Соперник';

  return (
    <InvitationToast
      name={`${name} вызывает на дуэль`}
      avatarUrl={toast.message.senderAvatarUrl}
      description={toast.invite.templateTitle}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() =>
            guardAmateurMutation(amateurAccess, () => declineMut.mutate(toast.invite.matchId))
          }
          style={{
            minHeight: 38,
            fontSize: 12,
            background: '#dc2626',
            color: '#ffffff',
            border: '1px solid rgba(255, 255, 255, 0.72)',
            boxShadow: '0 8px 20px rgba(220, 38, 38, 0.22)',
            opacity: pending ? 0.68 : 1,
          }}
        >
          Отклонить
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() =>
            guardAmateurMutation(amateurAccess, () => acceptMut.mutate(toast.invite.matchId))
          }
          style={{
            minHeight: 38,
            fontSize: 12,
            background: '#16a34a',
            color: '#ffffff',
            border: '1px solid rgba(255, 255, 255, 0.72)',
            boxShadow: '0 8px 20px rgba(22, 163, 74, 0.22)',
            opacity: pending ? 0.68 : 1,
          }}
        >
          Принять
        </button>
      </div>
    </InvitationToast>
  );
}
