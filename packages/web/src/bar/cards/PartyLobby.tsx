import { useEffect, useState } from 'react';
import { createDefaultBarLayout } from '@hockey/game-core';
import {
  ArrowRightLeft,
  Check,
  Clock3,
  Drama,
  LockKeyhole,
  LockKeyholeOpen,
  LogOut,
  Play,
  Share2,
  Shuffle,
  UserRoundPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { SharePicker } from '../../chat/components/SharePicker.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import type { RoomCommand, RoomView } from './roomApi.js';
import './party.css';

const { profiles } = createDefaultBarLayout();
export const characters = [
  ['maria', 'Мария', 'Играет расчётливо'],
  ['grigory', 'Григорий', 'Подкидывает до последнего'],
  ['arsenich', 'Арсенич', 'Планирует ходы, бережёт козыри'],
  ['veronika', 'Вероника', 'Действует осторожно'],
  ['timofey', 'Тимофей', 'Считает вышедшие карты'],
  ['daria', 'Дарья', 'Любит рискнуть'],
  ['oleg', 'Олег', 'Сразу идёт в атаку'],
] as const;
export function PartyLobby({
  limitedPlayers = [],
  view,
  userId,
  busy,
  now,
  error,
  send,
  invite,
  cancel,
}: {
  limitedPlayers?: string[];
  view: RoomView;
  userId: string;
  busy: boolean;
  now: number;
  error: string | null;
  send: (command: RoomCommand) => void;
  invite: (replace?: string) => void;
  cancel: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [share, setShare] = useState(false);
  const [picker, setPicker] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const owner = view.owner === userId;
  const waiting = view.status === 'waiting';
  const ready = view.ready.includes(userId);
  const free = view.free ?? 0;
  const [freeTable, setFreeTable] = useState<string | null>(null);
  useEffect(() => {
    if (!owner && view.cost === 0) setFreeTable(view.id);
  }, [owner, view.cost, view.id]);
  const costChanged = !owner && freeTable === view.id && view.cost === 1 && !ready;
  const canShare = waiting && view.open && free > 0;
  useEffect(() => {
    if (!canShare) setShare(false);
  }, [canShare]);
  const shareButton = canShare && (
    <button className={owner ? undefined : 'party-text'} onClick={() => setShare(true)}>
      <Share2 size={owner ? 20 : 16} aria-hidden />
      Поделиться
    </button>
  );
  const pending = view.pending.length > 0;
  useEffect(() => {
    if (!waiting || !view.open || !owner || !pending) setConfirmClose(false);
  }, [waiting, view.open, owner, pending]);
  const limitedNames = view.seats
    .filter(s => !s.character && limitedPlayers.includes(s.userId))
    .map(s => s.displayName);
  const guests = view.seats.filter(s => !s.character && s.userId !== view.owner);
  const awaitingReady = guests.some(s => !view.ready.includes(s.userId));
  const hint = !owner
    ? ready ? 'Ждём начала игры.' : null
    : pending
      ? 'Дождись ответа или отмени приглашение, чтобы начать игру.'
      : view.seats.length < 2
        ? view.open ? 'Пригласи игрока или добавь персонажа.' : 'Добавь персонажа или открой вход для игроков.'
        : awaitingReady ? 'Ждём готовности игроков.'
          : free > 0 ? 'Можно начать текущим составом.' : null;
  const seconds = Math.max(
    0,
    Math.ceil(((view.readyUntil ?? view.countdownAt ?? now) - now) / 1000),
  );
  const choose = (character: string) => {
    send({ type: 'bot', character, ...(picker ? { replace: picker } : {}) });
    setPicker(null);
  };
  return (
    <main className="screen bar-screen party-lobby">
      <header className="bar-header">
        <h1>
          Дурак{' '}
          <span>
            <UsersRound size={16} aria-hidden />
            {view.seats.length} из {view.capacity}
          </span>
        </h1>
        <button
          className="icon-btn"
          aria-label="Свернуть стол"
          onClick={() => navigate('/bar', { replace: true })}
        >
          <X size={18} />
        </button>
      </header>
      <section className="bar-content">
        <div className="glass party-seats">
          {view.seats.filter(s => !view.invitations?.some(i => i.replace === s.userId)).map((s) => (
            <div className="party-seat" key={s.userId}>
              <UserAvatar name={s.displayName} avatarUrl={s.avatarUrl} size={38} />
              <div>
                <strong>{s.displayName}</strong>
                {view.ready.includes(s.userId) && !s.character ? (
                  <small className="party-ready"><Check size={15} strokeWidth={3} aria-hidden />Готов</small>
                ) : (
                  <small>
                    {s.reserved
                      ? 'Ждём ответ игрока'
                      : s.character
                        ? profiles[s.character].role
                        : s.userId === view.owner
                          ? 'Создатель стола'
                          : waiting ? 'Не готов' : 'Ждём подтверждения'}
                  </small>
                )}
              </div>
              {owner && waiting && s.userId !== userId && !s.reserved && (
                <>
                  {s.character && (
                    <button
                      className="icon-btn"
                      aria-label={'Заменить · ' + s.displayName}
                      disabled={busy}
                      onClick={() => setPicker(s.userId)}
                    >
                      <ArrowRightLeft size={16} aria-hidden />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    disabled={busy}
                    aria-label={'Убрать · ' + s.displayName}
                    onClick={() => send({ type: 'remove', seat: s.userId })}
                  >
                    <X size={16} />
                  </button>
                </>
              )}
            </div>
          ))}
          {view.invitations?.map((i) => (
            <div className="party-seat" key={i.id}>
              <UserAvatar name={i.displayName} avatarUrl={i.avatarUrl} size={38} />
              <div>
                <strong>{i.displayName}</strong>
                <small>
                  {i.replace
                    ? 'Ждём ответа · на этом месте ' + (view.seats.find(s => s.userId === i.replace)?.displayName ?? 'персонаж')
                    : 'Приглашение отправлено'}
                </small>
              </div>
              {owner && (
                <button
                  className="icon-btn"
                  aria-label={'Отменить приглашение ' + i.displayName}
                  disabled={busy}
                  onClick={() => cancel(i.id)}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
          {waiting && free > 0 && (
            <div className="party-seat party-free">
              <div>Свободно · {free}</div>
              {!owner && shareButton}
              {owner && (
                <>
                  {view.open && (
                    <button className="party-text" disabled={busy} onClick={() => invite()}>
                      <UserRoundPlus size={16} aria-hidden />
                      Игрок
                    </button>
                  )}
                  <button className="party-text" disabled={busy} onClick={() => setPicker('')}>
                    <Drama size={16} aria-hidden />
                    Персонаж
                  </button>
                </>
              )}
            </div>
          )}
          {costChanged && (
            <p className="party-hint" role="status">Теперь за столом есть персонажи. При старте спишется одна попытка.</p>
          )}
          {owner && waiting && !error && limitedNames.length > 0 && (
            <p className="party-hint party-limit-notice" role="alert">
              Закончились попытки на игры с персонажами{' '}
              <span>{limitedNames.join(', ')}</span>
            </p>
          )}
          {waiting && !limitedNames.length && !costChanged && hint && !view.failure && !error && <p className="party-hint" role="status">{hint}</p>}
          {!waiting && (
            <p role="timer">
              <Clock3 size={15} aria-hidden />
              {view.status === 'countdown'
                ? 'До старта'
                : ready
                  ? 'Ждём остальных'
                  : 'Подтверди участие'}{' '}
              · {seconds} с
            </p>
          )}
        </div>
        {waiting && owner && (
          <div className="glass party-toolbar">
            {free > 0 && (
              <button
                aria-label="Заполнить персонажами"
                disabled={busy}
                onClick={() => send({ type: 'fill' })}
              >
                <Shuffle size={20} aria-hidden />
                Заполнить персонажами
              </button>
            )}
            {shareButton}
            <button
              disabled={busy}
              aria-label={view.open ? 'Закрыть приглашения' : 'Открыть приглашения'}
              onClick={() => {
                if (view.open && pending) setConfirmClose(true);
                else send({ type: 'open', open: !view.open });
              }}
            >
              {view.open ? (
                <LockKeyhole size={20} aria-hidden />
              ) : (
                <LockKeyholeOpen size={20} aria-hidden />
              )}
              {view.open ? 'Закрыть вход' : 'Открыть вход'}
            </button>
          </div>
        )}
        {(error || view.failure) && (
          <p role="alert" className="party-lobby-error">
            {error ?? view.failure}
          </p>
        )}
        {waiting && owner && (
          <button
            className="btn btn--cta party-start"
            disabled={busy || view.seats.length < 2 || pending || awaitingReady}
            onClick={() => send({ type: 'start' })}
          >
            <Play size={19} strokeWidth={1.5} aria-hidden />
            Начать игру
          </button>
        )}
        {((waiting && !owner) || view.status === 'confirming') && !ready && (
          <button
            className="btn btn--cta party-start"
            disabled={busy}
            onClick={() => send({ type: 'ready' })}
          >
            <Check size={19} strokeWidth={1.5} aria-hidden />
            Готов
          </button>
        )}
        {!waiting && owner && (
          <button className="btn btn--ghost" disabled={busy} onClick={() => send({ type: 'edit' })}>
            Изменить состав
          </button>
        )}
        <button
          type="button"
          className="profile-logout-btn profile-logout-btn--danger"
          disabled={busy}
          onClick={() => send({ type: 'leave' })}
        >
          <LogOut size={16} aria-hidden />
          Покинуть стол
        </button>
      </section>
      {confirmClose && owner && waiting && view.open && (
        <AccessibleModal title="Закрыть вход?" onRequestClose={() => setConfirmClose(false)}>
          <p className="modal-copy">
            Войти по ссылке больше не получится. Приглашения без ответа отменятся.
          </p>
          <div className="modal-actions party-close-actions">
            <button className="btn btn--ghost" onClick={() => setConfirmClose(false)}>Оставить открытым</button>
            <button className="btn btn--cta modal-primary" disabled={busy} onClick={() => {
              setConfirmClose(false);
              send({ type: 'open', open: false });
            }}>Закрыть и отменить приглашения</button>
          </div>
        </AccessibleModal>
      )}
      {canShare && share && <SharePicker source={{ roomId: view.id }} close={() => setShare(false)} />}
      {picker !== null && (
        <AccessibleModal
          title={picker ? 'Заменить персонажа' : 'Выбрать персонажа'}
          onRequestClose={() => setPicker(null)}
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={() => setPicker(null)}>
              <X size={18} />
            </button>
          }
        >
          <div className="party-options">
            {picker && view.open && (
              <button
                className="btn btn--cta"
                disabled={busy}
                onClick={() => {
                  invite(picker);
                  setPicker(null);
                }}
              >
                <UserRoundPlus size={17} aria-hidden />
                Пригласить игрока
              </button>
            )}
            <button className="btn btn--ghost" disabled={busy} onClick={() => choose('random')}>
              <Shuffle size={17} aria-hidden />
              Случайный персонаж
            </button>
            {characters
              .filter(([key]) => !view.seats.some((s) => s.character === key))
              .map(([key, name, detail]) => (
                <button
                  className="party-seat"
                  disabled={busy}
                  key={key}
                  onClick={() => choose(key)}
                >
                  <UserAvatar
                    name={name}
                    avatarUrl={
                      '/bar/cards/' + (key === 'maria' ? '' : key + '-') + 'avatar-v2.webp'
                    }
                    size={40}
                  />
                  <div>
                    <strong>{name}</strong>
                    <small>{detail}</small>
                  </div>
                </button>
              ))}
          </div>
        </AccessibleModal>
      )}
    </main>
  );
}
