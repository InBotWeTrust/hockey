import { useAuthStore } from '../../auth/authStore.js';
import { respond } from './onlineApi.js';
import { price } from './partyPrice.js';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { inspectParty, joinParty } from './roomApi.js';
import './party.css';

export function PartyInvite({ id, personal = false }: { id: string; personal?: boolean }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const viewer = useAuthStore((s) => s.user?.id);
  const query = useQuery({
    queryKey: ['durak-invite', id, viewer],
    queryFn: () => inspectParty(id),
    refetchInterval: (q) => {
      if (q.state.status === 'error' || q.state.data?.status === 'ended') return false;
      return q.state.data?.status === 'playing' ? 30000 : 5000;
    },
    retry: 1,
  });
  const data = query.data;
  if (!data)
    return query.isError ? (
      <button className="btn btn--ghost" onClick={() => void query.refetch()}>
        Проверить стол ещё раз
      </button>
    ) : (
      <p role="status">Проверяем стол…</p>
    );
  const waiting = data.status === 'waiting';
  const reserved = data.personal ? data.personalInviteId : undefined;
  const canEnter = data.member
    ? data.status !== 'ended'
    : waiting && data.open && (data.personal ? !!reserved : data.free > 0);
  const status = () => {
    if (data.status === 'ended') return 'Партия завершена';
    if (data.status === 'playing') return 'Игра началась';
    if (!waiting) return 'Подготовка к игре';
    if (data.member) return 'Ты за столом';
    if (!data.open) return 'Приглашения закрыты';
    if (data.personal) return data.replaces ? 'Твоё место сейчас занимает ' + data.replaces : 'Место за тобой';
    return data.free < 1 ? 'Мест нет' : 'Свободно мест · ' + data.free;
  };
  const enter = async () => {
    if (lock.current) return;
    lock.current = true;
    setError('');
    setBusy(true);
    try {
      if (!data.member) {
        if (reserved) await respond(reserved, 'accept');
        else await joinParty(id);
      }
      navigate('/bar/cards/room/' + id);
    } catch (err) {
      setError(
        err instanceof Error && 'code' in err && err.code === 'bar_game_limit'
          ? 'На сегодня закончились попытки на игры с персонажами. Можно сыграть без персонажей.'
          : 'Не удалось занять место. Проверь статус стола и текущие игры.',
      );
      void query.refetch();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="party-invite">
      <strong>
        Дурак · {data.seats.length} из {data.capacity}
      </strong>
      <div>{data.seats.join(' · ')}</div>
      <strong role="status">{status()}</strong>
      {waiting && !data.member && data.open && (data.personal || data.free > 0) && (
        <small>{data.replaces && !data.cost ? 'После замены игра бесплатная.' : price(data.cost)}</small>
      )}
      {!personal && canEnter && (
        <button className="btn btn--cta" disabled={busy} onClick={() => void enter()}>
          {data.member ? 'Перейти к столу' : reserved ? 'Принять приглашение' : 'Присоединиться'}
        </button>
      )}
      {!personal && data.personal && !reserved && <small>Ответь на личное приглашение в чате.</small>}
      {error && <div role="alert">{error}</div>}
    </section>
  );
}
export function PartyInviteScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  return (
    <main className="screen party-invite-page">
      <div className="glass">
        <PartyInvite id={id!} />
        <button className="btn btn--ghost" onClick={() => navigate('/bar', { replace: true })}>
          В бар
        </button>
      </div>
    </main>
  );
}
