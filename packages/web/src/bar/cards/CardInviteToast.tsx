import {useChatStore} from '../../chat/chatStore.js';
import {LazyStakeAnswer} from '../LazyStakeAnswer.js';
import { price } from './partyPrice.js';
import {useBarMenuStore} from '../barMenuStore.js';
import { InvitationToast } from '../../components/InvitationToast.js';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isOpenRinkRoute } from '../../components/BottomNav.js';
import { useAuthStore } from '../../auth/authStore.js';
import { lobby, respond } from './onlineApi.js';
import { incomingInvites, useCardInvites } from './cardInvites.js';
export function CardInviteToast({
  suppressed = false,
  previewUserId,
}: {
  suppressed?: boolean;
  previewUserId?: string;
}) {
  const actualUserId = useAuthStore((s) => s.user?.id);
  const userId = previewUserId ?? actualUserId;
  const incoming = useCardInvites((s) => s.incoming);
  const navigate = useNavigate();
  const location = useLocation();
  const activeChat=useChatStore(state=>state.activeChatId);
  const [dismissed,dismiss]=useState<string[]>([]);
  const blocked = suppressed || isOpenRinkRoute(location) || location.pathname.startsWith('/duel/');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    const epoch = ++generation.current;
    useCardInvites.getState().setIncoming([]);
    setError(null);
    if (!userId) return;
    let alive = true;
    let reading = false;
    const refresh = async () => {
      if (reading || pending.current || document.hidden) return;
      const version = generation.current;
      const storeVersion = useCardInvites.getState().version;
      reading = true;
      try {
        const state = await lobby();
        if (
          alive &&
          version === generation.current &&
          storeVersion === useCardInvites.getState().version
        ) {
          useBarMenuStore.getState().setCards(userId,state);
          useCardInvites.getState().setIncoming(incomingInvites(state.invites, userId));
        }
      } catch {
        /* Keep indicators until expiry or a successful refresh. */
      } finally {
        reading = false;
      }
    };
    void refresh();
    const timer = setInterval(() => {
      useCardInvites
        .getState()
        .setIncoming(incomingInvites(useCardInvites.getState().incoming, userId));
      void refresh();
    }, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      if (generation.current === epoch) generation.current++;
    };
  }, [userId, blocked]);
  const invitation = incoming.find(i=>!dismissed.includes(i.id)&&(!i.chatId||i.chatId!==activeChat));
  const answer = async (action: 'accept' | 'decline') => {
    if (!invitation || pending.current) return;
    pending.current = true;
    generation.current++;
    setBusy(true);
    setError(null);
    try {
      const result = await respond(invitation.id, action,...(invitation.stars?[invitation.stars]:[]));
      if (!previewUserId && useAuthStore.getState().user?.id !== userId) return;
      useCardInvites.getState().remove(invitation.id);
      if (action === 'accept' && result.roomId) navigate(`/bar/cards/room/${result.roomId}`);
      else if (action === 'accept' && result.matchId)
        navigate(`/bar/cards/match/${result.matchId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось ответить на приглашение.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  if (blocked || !invitation) return null;
  const stakeStars = invitation.room_id ? undefined : invitation.stars;
  const capacity = invitation.capacities?.length
    ? invitation.capacities.join(' / ')
    : invitation.capacity;
  const description = invitation.counter
    ? 'Встречное предложение · Дурак'
    : 'Приглашает сыграть в карты' + (!stakeStars && capacity ? ` · стол на ${capacity}` : '');
  const toast = {
    onDismiss: () => dismiss(list => [...list.slice(-29), invitation.id]),
    name: invitation.sender_name,
    avatarUrl: invitation.sender_avatar_url,
    description,
    stakeStars,
  };
  const notices = <>
    {invitation.cost != null && <small>{price(invitation.cost)}</small>}
    {error && <p role="alert">{error}</p>}
  </>;
  if (stakeStars !== undefined) return (
    <LazyStakeAnswer key={invitation.id} id={invitation.id} stars={stakeStars} cards
      answer={answer} busy={busy} toast={{ ...toast, children: notices }} />
  );
  return (
    <InvitationToast {...toast}>
        {notices}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            className="btn"
            disabled={busy}
            onClick={() => void answer('decline')}
            style={{ minHeight: 38, fontSize: 12, background: '#dc2626', color: '#fff' }}
          >
            Отклонить
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => void answer('accept')}
            style={{ minHeight: 38, fontSize: 12, background: '#16a34a', color: '#fff' }}
          >
            Принять
          </button>
        </div>
    </InvitationToast>
  );
}
