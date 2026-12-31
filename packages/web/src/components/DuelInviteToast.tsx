import { InviteComparisonDialog } from './duel/InviteComparison.js';
import { sound } from '../audio/world.js';
import { useAuthStore } from '../auth/authStore.js';
import { useDuelInviteMatch, isDuelInviteMissing } from '../chat/useDuelInviteMatch.js';
import { useAmateurAccess } from '../amateur/useAmateurAccess.js';
import { ChunkLoadBoundary } from '../app/ChunkLoadBoundary.js';
import { AppToast } from './AppToast.js';
import { InvitationToast } from './InvitationToast.js';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { acceptAmateurDuel, declineAmateurDuel } from '../api/amateurDuel.js';
import { guardAmateurMutation } from '../amateur/amateurAccess.js';
import type { AmateurDuelInviteMessageMetadata, ChatMessageDTO } from '../chat/api.js';
import {
  DUEL_INVITE_RECEIVED_EVENT,
  type DuelInviteReceivedDetail,
} from '../chat/useChatSocket.js';

const UserProfileSheet = lazy(() =>
  import('../chat/components/UserProfileSheet.js').then(({ UserProfileSheet }) => ({
    default: UserProfileSheet,
  })),
);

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
  const [inspecting, setInspecting] = useState(false);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    if (suppressed) setComparing(false);
  }, [suppressed]);
  const [notice, setNotice] = useState('');
  const amateurAccess = useAmateurAccess();
  const owner = useRef<string | null>(null);
  const seen = useRef(new Set<string>());
  const matchQuery = useDuelInviteMatch(toast?.invite.matchId ?? null, toast?.chatId ?? '');
  const match = matchQuery.data?.match;
  const resolved =
    isDuelInviteMissing(matchQuery.error) ||
    (!!match && (match.status !== 'invited' || match.me.state !== 'invited'));
  useEffect(() => {
    if (!resolved) return;
    if (inspecting || comparing)
      setNotice(match?.status === 'cancelled' ? 'Вызов отозван' : 'Вызов больше недоступен');
    setInspecting(false);
    setToast(null);
    setComparing(false);
  }, [resolved, inspecting, comparing, match?.status]);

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
      setInspecting(false);
      setNotice('');
      setComparing(false);
      setToast({ chatId: detail.chatId, message: detail.message, invite, displayUntil: null });
    };
    window.addEventListener(DUEL_INVITE_RECEIVED_EVENT, onInvite);
    return () => window.removeEventListener(DUEL_INVITE_RECEIVED_EVENT, onInvite);
  }, []);

  useEffect(() => {
    if (!toast) return;
    // Queue invitations received during gameplay. Once first shown, hiding the
    // toast does not extend it. An open comparison uses the reply deadline.
    if (toast.displayUntil === null) {
      if (!suppressed)
        setToast((current) =>
          current === toast ? { ...current, displayUntil: Date.now() + 5_000 } : current,
        );
      return;
    }
    const replyDeadline = Date.parse(toast.invite.endsAt);
    const until = Math.min(
      (inspecting || comparing) && Number.isFinite(replyDeadline)
        ? replyDeadline
        : toast.displayUntil,
      Number.isFinite(replyDeadline) ? replyDeadline : Infinity,
    );
    const remaining = until - Date.now();
    if (remaining <= 0) {
      setToast(null);
      setComparing(false);
      setInspecting(false);
      if (
        (inspecting || comparing) &&
        Number.isFinite(replyDeadline) &&
        replyDeadline <= Date.now()
      )
        setNotice('Время ответа истекло');
      return;
    }
    const timeoutId = window.setTimeout(() => {
      if (
        (inspecting || comparing) &&
        Number.isFinite(replyDeadline) &&
        replyDeadline <= Date.now()
      )
        setNotice('Время ответа истекло');
      setComparing(false);
      setInspecting(false);
      setToast((current) => (current === toast ? null : current));
    }, remaining);
    return () => window.clearTimeout(timeoutId);
  }, [suppressed, toast, inspecting, comparing]);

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
    (!inspecting &&
      !comparing &&
      toast.displayUntil !== null &&
      toast.displayUntil <= Date.now()) ||
    Date.parse(toast.invite.endsAt) <= Date.now()
  )
    return notice && !suppressed ? (
      <AppToast message={notice} onDismiss={() => setNotice('')} />
    ) : null;

  const pending = acceptMut.isPending || declineMut.isPending || matchQuery.isFetching || !match;
  const name = toast.invite.challengerName || toast.message.senderDisplayName || 'Соперник';

  if (inspecting) {
    const close = () => setInspecting(false);
    return (
      <ChunkLoadBoundary>
        <Suspense
          fallback={
            <div className="duel-challenge-toast" role="status">
              Загружаем профиль…
              <button type="button" className="btn" onClick={close}>
                Назад
              </button>
            </div>
          }
        >
          <UserProfileSheet
            inspectingDuel
            sender={{
              userId: toast.message.senderId,
              displayName: name,
              avatarUrl: toast.message.senderAvatarUrl ?? null,
            }}
            onClose={close}
          />
        </Suspense>
      </ChunkLoadBoundary>
    );
  }
  const blocked = match?.source !== 'tournament' && match?.duel_lock?.blocked === true;
  const reply = (accept: boolean) => {
    if (pending || (accept && blocked) || Date.parse(toast.invite.endsAt) <= Date.now()) return;
    const mutation = accept ? acceptMut : declineMut;
    guardAmateurMutation(amateurAccess, () => mutation.mutate(toast.invite.matchId));
  };
  const actions = (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => reply(false)}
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
        disabled={pending || blocked}
        onClick={() => reply(true)}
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
  );
  const canCompare =
    match?.opponent &&
    (match.me.classic || match.me.team) &&
    (match.opponent.classic || match.opponent.team);
  if (comparing && match?.opponent) {
    return (
      <InviteComparisonDialog
        key={match.id}
        opponentId={match.opponent.user_id}
        match={match}
        actions={actions}
        onClose={() => setComparing(false)}
      />
    );
  }
  return (
    <InvitationToast
      {...(canCompare ? { onCompare: () => setComparing(true) } : {})}
      inspectName={name}
      onInspect={() => setInspecting(true)}
      name={`${name} вызывает на дуэль`}
      avatarUrl={toast.message.senderAvatarUrl}
      description={toast.invite.templateTitle}
    >
      {actions}
    </InvitationToast>
  );
}
