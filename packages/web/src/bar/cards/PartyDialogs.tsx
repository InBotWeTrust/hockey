import { ApiError } from '../../api/apiFetch.js';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { StatsModal, statsUrl } from '../games/OpponentStats.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { createParty, type RoomView, type RoomCommand } from './roomApi.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import './party.css';

export function PersonalHistory({
  view,
  kind = 'room',
  me,
  opponent,
  close,
  remaining,
  busy,
  error,
}: {
  view: Pick<RoomView, 'id' | 'paused'>;
  kind?: 'room' | 'online' | 'maria';
  me: { displayName: string; avatarUrl?: string | null | undefined };
  opponent: { userId: string; displayName: string; avatarUrl?: string | null | undefined };
  close: () => void;
  remaining: number | null;
  busy: boolean;
  error: string | null;
}) {
  return (
    <StatsModal
      key={opponent.userId}
      url={statsUrl({ id: view.id, kind }, kind === 'room' ? opponent.userId : undefined)}
      title="Дурак · один на один"
      me={me}
      opponent={opponent}
      seconds={remaining}
      clockLabel="До конца хода"
      pause={view.paused ? { paused: true, change: close, error } : undefined}
      busy={busy}
      close={close}
    />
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
    } catch (error) {
      if (error instanceof ApiError && ['bar_game_limit', 'card_rematch_limit'].includes(error.code)) {
        const ids = error.details?.limitedPlayerIds;
        const names = view.seats
          .filter((seat) => !seat.character && Array.isArray(ids) && ids.includes(seat.userId))
          .map((seat) => seat.displayName);
        setError(names.length
          ? 'Закончились попытки на игры с персонажами\n' + names.join(', ')
          : 'Закончились попытки на игры с персонажами. Измени состав, чтобы сыграть ещё раз.');
      } else {
        setError('Не удалось собрать стол. Проверь, свободны ли игроки, или измени состав.');
      }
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
              <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} size={28} style={{ color: 'inherit' }} />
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
      {error && <p className="party-rematch-error" role="alert">{error}</p>}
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
