import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { createParty, roomHistory, type RoomView, type RoomCommand } from './roomApi.js';
import './party.css';

export function PersonalHistory({
  view,
  kind = 'room',
  opponent,
  close,
  remaining,
  busy,
  error,
}: {
  view: Pick<RoomView, 'id' | 'paused'>;
  kind?: 'room' | 'online' | 'maria';
  opponent: { userId: string; displayName: string };
  close: () => void;
  remaining: number | null;
  busy: boolean;
  error: string | null;
}) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof roomHistory>>>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    void roomHistory(view.id, opponent.userId, kind)
      .then((r) => {
        if (active) setStats(r);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [view.id, opponent.userId, retry, kind]);
  return (
    <AccessibleModal
      title="Личные встречи"
      onRequestClose={close}
      headerAction={
        <button className="icon-btn" disabled={busy} aria-label="Закрыть" onClick={close}>
          <X size={18} />
        </button>
      }
    >
      <p className="modal-copy">Дурак · один на один</p>
      <div className="party-score">
        <span>Ты</span>
        <strong>{stats ? stats.wins + ' : ' + stats.losses : '…'}</strong>
        <span>{opponent.displayName}</span>
      </div>
      {stats && (
        <p className="modal-copy">
          {stats.recent.length
            ? 'Ничьи · ' + stats.draws
            : 'Пока нет завершённых встреч один на один'}
        </p>
      )}
      {!!stats?.recent.length && (
        <div aria-label="Последние встречи" className="party-history">
          {stats.recent.map((s, i) => (
            <span key={i} data-result={s}>
              {s === 'win' ? 'В' : s === 'loss' ? 'П' : 'Н'}
            </span>
          ))}
        </div>
      )}
      {failed && (
        <button className="btn btn--ghost" onClick={() => setRetry((r) => r + 1)}>
          Загрузить ещё раз
        </button>
      )}
      <p role="timer" className="modal-copy">
        {view.paused
          ? 'Игра на паузе'
          : remaining !== null
            ? 'До конца хода · ' + remaining + ' с'
            : 'Партия завершена'}
      </p>
      {error && <p role="alert">{error}</p>}
    </AccessibleModal>
  );
}
export function TableResult({
  view,
  onCommand,
  busy,
  watch,
}: {
  view: RoomView;
  onCommand: (c: RoomCommand) => void;
  busy: boolean;
  watch: () => void;
}) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const ended = view.status === 'ended';
  const self = view.seats[view.game!.player]!;
  const exit = () => navigate('/bar', { replace: true });
  const again = async (repeat: boolean) => {
    if (lock.current) return;
    lock.current = true;
    setSending(true);
    setError('');
    try {
      const result = await createParty(view.seats.length, view.id, repeat);
      navigate('/bar/cards/room/' + result.roomId, { replace: true });
    } catch {
      setError('Не удалось собрать стол. Проверь, свободны ли игроки, или измени состав.');
    } finally {
      lock.current = false;
      setSending(false);
    }
  };
  return (
    <AccessibleModal
      title={ended ? 'Итоги партии' : self.status === 'left' ? 'Ты сдался' : 'Ты вышел из игры'}
      onRequestClose={exit}
    >
      <p className="modal-copy">
        {self.status === 'left'
          ? 'Сдача учтена.'
          : self.status === 'lost'
            ? 'Ты остался с картами последним.'
            : self.place
              ? 'Твоё место · ' + self.place
              : 'Ты избавился от карт.'}{' '}
        {!ended && 'Результат сохранён.'}
      </p>
      <ol className="party-results">
        {[...view.seats]
          .sort((a, b) => (a.place ?? 7) - (b.place ?? 7))
          .map((s) => (
            <li key={s.userId}>
              <strong>{s.place ?? '–'}</strong>
              <span>{s.displayName}</span>
              <small>
                {s.status === 'playing'
                  ? 'Играет'
                  : s.status === 'left'
                    ? 'Сдался'
                    : s.status === 'lost'
                      ? 'С картами'
                      : 'Победа'}
              </small>
            </li>
          ))}
      </ol>
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        {!ended && (
          <button className="modal-primary btn btn--cta" onClick={watch}>
            Наблюдать
          </button>
        )}
        {!ended && !view.fast && view.seats.every((s) => s.character || s.status !== 'playing') && (
          <button
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => onCommand({ type: 'fast' })}
          >
            Ускорить доигрывание
          </button>
        )}
        {ended && view.owner === self.userId && (
          <>
            <button
              className="modal-primary btn btn--cta"
              disabled={sending}
              onClick={() => void again(true)}
            >
              Реванш тем же составом
            </button>
            <button className="btn btn--ghost" disabled={sending} onClick={() => void again(false)}>
              Изменить состав
            </button>
          </>
        )}
        <button className="btn btn--ghost" disabled={sending} onClick={exit}>
          В бар
        </button>
      </div>
    </AccessibleModal>
  );
}
