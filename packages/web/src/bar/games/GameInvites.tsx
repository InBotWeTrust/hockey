import {useChatStore} from '../../chat/chatStore.js';
import {LazyStakeAnswer} from '../LazyStakeAnswer.js';
import {useBarMenuStore} from '../barMenuStore.js';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isOpenRinkRoute } from '../../components/BottomNav.js';
import { useGameInvites } from './gameInviteStore.js';
import { useAuthStore } from '../../auth/authStore.js';
import { gameApi } from './api.js';
import { InvitationToast } from '../../components/InvitationToast.js';
export function GameInvites({suppressed=false}:{suppressed?:boolean}) {
  const user = useAuthStore((s) => s.user?.id);
  const navigate = useNavigate();
  const location = useLocation();
  const activeChat=useChatStore(state=>state.activeChatId);
  const [dismissed,dismiss]=useState<string[]>([]);
  const blocked = suppressed || isOpenRinkRoute(location) || location.pathname.startsWith('/duel/');
  const invite = useGameInvites(state => state.owner === user ? state.incoming.find(i=>!dismissed.includes(i.id)&&(!i.chatId||i.chatId!==activeChat)) ?? null : null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    const epoch = ++generation.current;
    useGameInvites.getState().reset(user ?? null);
    setError(null);
    if (!user) return;
    let alive = true,
      reading = false;
    const refresh = async () => {
      useGameInvites.getState().prune(user);
      if (reading || document.hidden || lock.current) return;
      reading = true;
      const revision = useGameInvites.getState().revision;
      try {
        const s = await gameApi.lobby();
        if (alive && generation.current === epoch && !lock.current && revision === useGameInvites.getState().revision) {
          useBarMenuStore.getState().setGames(user,s);
          useGameInvites.getState().replace(user, s.invites, revision);
        }
      } catch {
        /* Next poll retries. */
      } finally {
        reading = false;
      }
    };
    void refresh();
    const t = setInterval(() => void refresh(), 3000);
    const onReturn = () => void refresh();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [user, blocked]);
  const respond = async (action: 'accept' | 'decline') => {
    if (!invite || !user || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await gameApi.respond(invite.id, action,...(invite.stars?[invite.stars]:[]));
      if (useAuthStore.getState().user?.id !== user) return;
      useGameInvites.getState().remove(user, invite.id);
      if (r.matchId) navigate(`/bar/games/match/${r.matchId}`);
    } catch (e) {
      if (useAuthStore.getState().user?.id === user)
        setError(e instanceof Error ? e.message : 'Приглашение недоступно.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (blocked || !invite) return null;
  const label = {battleship:'морской бой',billiards:'бильярд',darts:'дартс',armwrestling:'армрестлинг',ochko:'очко',checkers:'шашки'}[invite.kind];
  const toast = {
    onDismiss: () => dismiss(list => [...list.slice(-29), invite.id]),
    name: invite.senderName,
    avatarUrl: invite.senderAvatarUrl,
    description: invite.counter ? 'Встречное предложение · ' + label : `Приглашает сыграть в ${label}`,
    stakeStars: invite.stars,
  };
  const notices = error && <p role="alert">{error}</p>;
  if (invite.stars !== undefined) return (
    <LazyStakeAnswer key={invite.id} id={invite.id} stars={invite.stars} cards={false}
      answer={respond} busy={busy} toast={{ ...toast, children: notices }} />
  );
  return (
    <InvitationToast {...toast}>
        {notices}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button
            className="btn"
            disabled={busy}
            onClick={() => void respond('decline')}
            style={{ minHeight: 38, fontSize: 12, background: '#dc2626', color: '#fff' }}
          >
            Отклонить
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() => void respond('accept')}
            style={{ minHeight: 38, fontSize: 12, background: '#16a34a', color: '#fff' }}
          >
            Принять
          </button>
        </div>
    </InvitationToast>
  );
}
