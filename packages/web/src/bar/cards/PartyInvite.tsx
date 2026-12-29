import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { inspectParty, joinParty } from './roomApi.js';
import './party.css';

export const price = (cost: number) =>
  cost
    ? 'При старте каждый игрок потратит 1 попытку «Дурака» из лимита Марии.'
    : 'Без персонажей · бесплатно';

export function PartyInvite({ id, personal = false }: { id: string; personal?: boolean }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const query = useQuery({
    queryKey: ['durak-invite', id],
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
  const status =
    data.status === 'ended'
      ? 'Партия завершена'
      : data.status === 'playing'
        ? 'Игра началась'
        : !waiting
          ? 'Подготовка к игре'
          : !data.open
            ? 'Приглашения закрыты'
            : data.personal
              ? 'Место за тобой'
              : data.free < 1
                ? 'Мест нет'
                : 'Свободно мест · ' + data.free;
  const enter = async () => {
    if (lock.current) return;
    lock.current = true;
    setError('');
    setBusy(true);
    try {
      if (!data.member) await joinParty(id);
      navigate('/bar/cards/room/' + id);
    } catch (err) {
      setError(
        err instanceof Error && 'code' in err && err.code === 'bar_game_limit'
          ? 'Попытки «Дурака» на сегодня закончились. Можно сыграть без персонажей.'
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
      {waiting && <small>{price(data.cost)}</small>}
      <strong role="status">{status}</strong>
      {!personal && (data.member || (!data.personal && waiting && data.open && data.free > 0)) && (
        <button className="btn btn--cta" disabled={busy} onClick={() => void enter()}>
          {data.member ? 'Перейти к столу' : 'Присоединиться'}
        </button>
      )}
      {!personal && data.personal && <small>Ответь на личное приглашение в чате.</small>}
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
