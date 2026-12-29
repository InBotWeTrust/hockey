import {StakeAnswer} from '../../bar/DuelActions.js';
import type { BarInviteMetadata } from '../../bar/inviteMetadata.js';
export type { BarInviteMetadata } from '../../bar/inviteMetadata.js';
import { useBarMenuStore } from '../../bar/barMenuStore.js';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { gameApi } from '../../bar/games/api.js';
import { respond as respondCards } from '../../bar/cards/onlineApi.js';
import { chatKeys } from '../../lib/queryKeys.js';
const statusCopy = { countered:'Получено встречное предложение', pending: 'Ожидаем ответа', accepted: 'Приглашение принято', declined: 'Приглашение отклонено', cancelled: 'Приглашение отменено', expired: 'Срок приглашения истёк' };
export function BarInviteActions({ invite, isOwn }: { invite: BarInviteMetadata; isOwn: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [now, setNow] = useState(Date.now);
  const lobbyKey = invite.kind === 'cards' ? 'cards' : 'games';
  const [local, setLocal] = useState<(BarInviteMetadata & {
    lobbyAtResponse: ReturnType<typeof useBarMenuStore.getState>[typeof lobbyKey];
  }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const current = local?.inviteId === invite.inviteId && invite.status === 'pending' ? local : invite;
  const owner = isOwn ? invite.senderId : invite.receiverId;
  const active = useBarMenuStore((state) => {
    if (current.status !== 'accepted') return false;
    const lobby = state[lobbyKey];
    // Acceptance is authoritative until the next shared lobby refresh.
    if (local?.inviteId === current.inviteId && local.status === 'accepted' &&
        local.lobbyAtResponse === lobby && local.matchId === current.matchId &&
        local.roomId === current.roomId) return true;
    if (lobby?.owner !== owner) return false;
    if (current.roomId) return state.cards?.data.roomId === current.roomId;
    return !!current.matchId && lobby.data.matchId === current.matchId;
  });
  const status = current.status === 'pending' && now >= Date.parse(current.expiresAt) ? 'expired' : current.status;
  useEffect(() => {
    if (status !== 'pending') return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, [invite.inviteId, status]);
  const answer = async (action: 'accept' | 'decline' | 'cancel') => {
    if (lock.current || status !== 'pending' || Date.now() >= Date.parse(invite.expiresAt)) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const result = invite.kind === 'cards' ? await respondCards(invite.inviteId, action,...(invite.stars?[invite.stars]:[])) : await gameApi.respond(invite.inviteId, action,...(invite.stars?[invite.stars]:[]));
      setLocal({ ...invite, lobbyAtResponse: useBarMenuStore.getState()[lobbyKey], status: action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'cancelled', matchId: result.matchId, roomId: 'roomId' in result && typeof result.roomId === 'string' ? result.roomId : null });
      void qc.invalidateQueries({ queryKey: chatKeys.all });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось ответить на приглашение.');
      void qc.invalidateQueries({ queryKey: chatKeys.all });
    } finally { lock.current = false; setBusy(false); }
  };
  const destination = current.roomId ? `/bar/cards/room/${encodeURIComponent(current.roomId)}` : current.matchId ? `/bar/${invite.kind === 'cards' ? 'cards' : 'games'}/match/${encodeURIComponent(current.matchId)}` : null;
  const buttonStyle = { minWidth: 0, padding: '9px 10px', fontSize: 12, letterSpacing: 0, whiteSpace: 'nowrap' as const, flex: 1 };
  const seconds = Math.max(0, Math.ceil((Date.parse(invite.expiresAt) - now) / 1000));
  const remaining = seconds >= 60 ? `${Math.floor(seconds / 60)} мин ${seconds % 60} сек` : `${seconds} сек`;
  return <div style={{ display: 'grid', gap: 10 }}>
    {status === 'pending' ? <>
      <div style={{fontSize:12,opacity:.8}}>{isOwn ? 'Ожидаем ответа' : 'Приглашение в игру'} · {remaining}</div>
      <div style={{display:'flex',gap:8}}>
        {isOwn ? <button className="btn btn--ghost" style={buttonStyle} disabled={busy} onClick={() => void answer('cancel')}>Отменить приглашение</button> : invite.stars!==undefined&&!invite.roomId?<StakeAnswer id={invite.inviteId} cards={invite.kind==='cards'} stars={invite.stars} busy={busy} answer={action=>void answer(action)} done={()=>setLocal({...invite,status:'countered',lobbyAtResponse:null})}/>:<>
          <button className="btn btn--ghost" style={buttonStyle} disabled={busy} onClick={() => void answer('decline')}>Отклонить</button>
          <button className="btn btn--cta" style={buttonStyle} disabled={busy} onClick={() => void answer('accept')}>Принять</button>
        </>}
      </div>
    </> : <div role="status">{statusCopy[status]}</div>}
    {active && destination && <button className="btn btn--cta" style={buttonStyle} onClick={() => navigate(destination)}>{current.roomId ? 'Перейти к столу' : 'Перейти в игру'}</button>}
    {error && <div role="alert">{error}</div>}
  </div>;
}
