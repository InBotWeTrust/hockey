import { SoundButton } from '../../audio/SoundControls.js';
import { useCards } from '../../audio/bar.js';
import { PersonalHistory, TableResult } from './PartyDialogs.js';
import { DurakHand } from './DurakHand.js';
import { PoolReactionButton, PoolReactionBubble } from '../games/PoolReactions.js';
import { useCardReactions } from './useCardReactions.js';
import { BarHelpIcon } from '../BarHelpIcon.js';
import { BarGameSurface } from '../games/BarGameSurface.js';
import { FittedNotice } from '../../game/FittedNotice.js';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, LogOut, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import { FittedMenuLabel, CardPlayerName } from './FittedMenuLabel.js';
import { DurakOpponentSeat } from './DurakOpponentSeat.js';
import { cardImage } from './DurakScreen.js';
import { art } from './DurakModals.js';
import { cardOrder, type Card } from './rules.js';
import type { RoomView, RoomCommand } from './roomApi.js';

// Grid cells in display order. Offset zero is the viewer, increasing clockwise.
const seatOffsets: Record<number, number[]> = {
  3: [1, 0, 2],
  4: [1, 2, 0, 3],
  5: [2, 3, 1, 0, 4],
  6: [2, 3, 4, 1, 0, 5],
};

const suits = { clubs: '♣', spades: '♠', hearts: '♥', diamonds: '♦' };
const ranks: Record<number, string> = { 11: 'В', 12: 'Д', 13: 'К', 14: 'Т' };
const label = (c: Card) => `${ranks[c.rank] ?? c.rank} ${suits[c.suit]}`;
export function MultiDurakTable({
  view,
  busy,
  error,
  now,
  onCommand,
  userId,
}: {
  userId?: string;
  view: RoomView;
  busy: boolean;
  error: string | null;
  now: number;
  onCommand: (command: RoomCommand) => void;
}) {
  const pregame = !view.game;
  const showTrump = view.seats.length === 6;
  const player = Math.max(
    0,
    view.seats.findIndex((s) => s.userId === userId),
  );
  const g = view.game ?? {
    player,
    hand: [],
    deckCount: 0,
    trump: 'clubs' as const,
    trumpCard: { id: 'hidden', rank: 6, suit: 'clubs' as const },
    attacker: -1,
    defender: -1,
    turn: player,
    table: [],
    phase: 'attack' as const,
    taking: false,
    deadline: null,
    actions: [],
    result: null,
  };
  const reactions=useCardReactions({kind:'room',id:view.id},g.turn,pregame||view.status==='ended');
  const ready = view.ready.includes(view.seats[player]!.userId);
  useCards(g.table,g.taking);
  const pregameText =
    view.status === 'ended'
      ? 'Встреча отменена: готовность не подтверждена.'
      : view.status === 'countdown'
        ? 'Игра начинается'
        : 'Ожидаем готовности игроков';
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string | null>(null);
  const [targets, setTargets] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [exit, setExit] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppress = useRef(false);
  useEffect(() => {
    setSelected(null);
    setTargets(false);
    setHint(null);
  }, [view.revision]);
  const own = g.player;
  const self = view.seats[own]!;
  const [watching, setWatching] = useState(false);
  const [stats, setStats] = useState<string | null>(null);
  const selectedOpponent =
    view.seats.find((s) => s.userId === stats) ??
    (view.paused ? view.seats.find((s) => s.userId !== self.userId) : null);
  const openStats = (seat: string) => {
    if (busy || pregame || g.result !== null) return;
    setStats(seat);
    if (view.solo && !view.paused) onCommand({ type: 'stats', paused: true });
  };
  const closeStats = () => {
    if (busy) return;
    setStats(null);
    if (view.paused) onCommand({ type: 'stats', paused: false });
  };
  const opponent = view.seats.length === 2 ? view.seats[(own + 1) % 2]! : null;
  const turn = view.seats[g.turn]!;
  const myTurn = !pregame && g.turn === own && g.result === null;
  const deadline = pregame ? (view.countdownAt ?? view.readyUntil ?? null) : g.deadline;
  const remaining = deadline === null ? null : Math.max(0, Math.ceil((deadline! - now) / 1000));
  const actions = g.actions;
  const automatic = !pregame && !g.deckCount && !g.hand.length && myTurn && g.phase === 'throw';
  const finishLabel = g.taking ? 'Завершить' : 'Бито';
  const play = (card: Card) => {
    const attack = actions.find((a) => a.type === 'play' && a.cardId === card.id);
    const beats = actions.filter((a) => a.type === 'beat' && a.cardId === card.id);
    if (attack) onCommand({ type: 'move', action: attack });
    else if (beats.length === 1) onCommand({ type: 'move', action: beats[0]! });
    else if (beats.length > 1) {
      setSelected(card.id);
      setTargets(true);
      setHint('Выбери карту на столе');
    } else
      setHint(g.phase === 'defend' ? 'Этой картой нельзя отбить' : 'Эту карту нельзя подкинуть');
  };
  const status =
    (turn.computer ? 'За ' + turn.displayName + ' играет компьютер' : null) ??
    (pregame ? pregameText : null) ??
    (automatic ? 'Завершаем заход…' : null) ??
    hint ??
    (!myTurn
      ? `${turn.displayName}: ${g.phase === 'defend' ? 'отбивается' : g.phase === 'throw' ? 'подкидывает' : 'ходит'}`
      : g.phase === 'defend'
        ? 'Отбей карту или возьми'
        : g.phase === 'throw' && g.taking
          ? `${view.seats[g.defender]!.displayName} берёт. ${actions.some(a=>a.type==='play') ? 'Подкинь или заверши ход.' : 'Заверши ход.'}`
        : g.phase === 'throw'
          ? actions.some((a) => a.type === 'play')
            ? `Подкинь карту или нажми «${finishLabel}»`
            : `Нажми «${finishLabel}»`
          : 'Твой ход');
  return (
    <BarGameSurface className="screen durak-screen durak-screen--online durak-screen--multi">
      {error && (
        <p className="durak-network-error" role="alert">
          {error}
        </p>
      )}
      <section className="durak-menu game-scoreboard-stack" aria-label="Меню игры">
        <div className="game-scoreboard game-scoreboard--stable-surface">
          <div className="game-scoreboard__row durak-menu__row" data-trump={showTrump}>
            <div className="game-scoreboard__metric">
              <div className="durak-menu__identity">
                <div className="pool-reaction-avatar"><UserAvatar name={self.displayName} avatarUrl={self.avatarUrl} size={28} /><PoolReactionBubble event={reactions.state.events[player]} serverNow={reactions.state.serverNow}/></div>
                <div className="bar-game-name-stack bar-game-name-stack--self"><CardPlayerName name={self.displayName} count={pregame ? undefined : g.hand.length} />{pregame && view.status !== 'ended' && ready && <small className="bar-game-ready-label">Готов</small>}</div>
              </div>
            </div>
            <div
              className="game-scoreboard__metric game-scoreboard__metric--timer"
              role="timer"
              data-tone={
                remaining === null
                  ? 'idle'
                  : remaining <= 4
                    ? 'danger'
                    : remaining <= 9
                      ? 'warning'
                      : 'success'
              }
            >
              <FittedMenuLabel>Время</FittedMenuLabel>
              <strong className="game-scoreboard__value">{remaining ?? '–'}</strong>
            </div>
            <div className="game-scoreboard__metric">
              {opponent ? (
                <div className="durak-menu__identity durak-menu__identity--opponent">
                  <div className="bar-game-name-stack"><CardPlayerName name={opponent.displayName} count={opponent.count} countFirst />{pregame && view.status !== 'ended' && view.ready.includes(opponent.userId) && <small className="bar-game-ready-label">Готов</small>}</div>
                  <div className="pool-reaction-avatar">  <button className="party-avatar" disabled={pregame||g.result!==null} aria-label={'Личные встречи · '+opponent.displayName} onClick={()=>openStats(opponent.userId)}><UserAvatar
                    name={opponent.displayName}
                    avatarUrl={opponent.avatarUrl}
                    size={28}
                  /></button><PoolReactionBubble event={reactions.state.events[view.seats.findIndex(seat=>seat.userId===opponent.userId)]} serverNow={reactions.state.serverNow}/></div>
                </div>
              ) : (
                <FittedMenuLabel>{`${pregame ? `${view.seats.filter((s) => view.ready.includes(s.userId)).length} из ${view.seats.length}` : view.seats.filter((s) => s.status === 'playing').length} за столом`}</FittedMenuLabel>
              )}
            </div>
            {showTrump && (
            <div
              className="game-scoreboard__metric durak-menu__trump"
              aria-label={pregame ? 'Козырь не определён' : `Козырь ${suits[g.trump]}`}
            >
              <span className="game-scoreboard__label">Козырь</span>
              <strong className="durak-menu__trump-symbol">{pregame ? '—' : suits[g.trump]}</strong>
            </div>
            )}
          </div>
        </div>
        <div className="durak-top-tools durak-top-tools--reactions">
          <div className="pool-equipment-controls">
            <PoolReactionButton
              owner={userId ?? 'preview'}
              state={reactions.state}
              player={reactions.player}
              onSend={reactions.send}
              disabled={pregame || view.status === 'ended' || g.result !== null}
            />
            <SoundButton room="durak" />
          </div>

        <FittedNotice
          fit
          role="status"
          className="duel-fatigue-notice initial-training-feedback-notice--scoreboard durak-turn-notice"
          data-tone={
            !myTurn || g.phase === 'throw' ? 'warning' : g.phase === 'defend' ? 'danger' : 'success'
          }
        >
          {status}
        </FittedNotice>
        {!pregame && (
        <button className="icon-btn durak-tool" aria-label="Правила" onClick={() => setHelp(true)}>
          <BarHelpIcon />
        </button>
        )}
        {!pregame && (
        <button
          className="icon-btn durak-tool"
          aria-label="Выйти из игры"
          onClick={() => g.result!==null?setWatching(false):setExit(true)}
        >
          <LogOut size={20} />
        </button>
        )}
        </div>
      </section>
      {opponent ? (
        <section className="durak-opponent" aria-label="Соперник за столом">
          <img
            className="durak-silhouette"
            src="/bar/cards/opponent-v1.webp"
            alt="Соперник с картами"
          />
        </section>
      ) : (
        <section
          className="durak-multi-seats"
          data-count={view.seats.length}
          aria-label="Игроки в порядке мест за столом"
        >
          {seatOffsets[view.seats.length]!.map((offset) => {
            const p = (own + offset) % view.seats.length;
            const seat = view.seats[p]!;
            return (
              <DurakOpponentSeat
                {...(p!==own&&!pregame&&g.result===null?{onStats:()=>openStats(seat.userId)}:{})}
                reaction={p===player ? null : <PoolReactionBubble event={reactions.state.events[p]} serverNow={reactions.state.serverNow}/>}
                avatarSize={view.seats.length <= 4 ? 64 : 56}
                seatLabel={String(p + 1)}
                self={p === own}
                taking={!pregame && g.taking && p === g.defender}
                key={seat.userId}
                name={seat.displayName}
                avatarUrl={seat.avatarUrl}
                count={seat.count}
                showCount={!pregame}
                active={view.status === 'playing' && p === g.turn}
                defender={view.status === 'playing' && p === g.defender && !g.taking}
                status={
                  pregame ? (view.ready.includes(seat.userId) ? 'ready' : 'waiting') : seat.status
                }
                description={
                  pregame
                    ? view.ready.includes(seat.userId)
                      ? 'Готов'
                      : 'Ожидаем готовности'
                    : seat.computer?'Компьютер':seat.status === 'won'
                      ? 'Без карт'
                      : seat.status === 'left'
                        ? 'Вышел'
                        : seat.status === 'lost'
                          ? 'Поражение'
                          : g.taking && p === g.defender
                            ? 'Берёт карты'
                            : p===g.turn&&g.phase==='throw'?'Подкидывает':p === g.defender
                              ? 'Отбивается'
                              : p === g.attacker
                                ? 'Атакует'
                                : 'За столом'
                }
              />
            );
          })}
        </section>
      )}
      <section className="durak-table" aria-label="Карты на столе">
        <div className={`durak-deck${g.deckCount ? '' : ' durak-deck--empty'}`}>
          <div>
            {g.deckCount > 0 && (
              <>
                <img src={art('card-back')} alt="Колода" />
                <span className="durak-deck__count">{g.deckCount}</span>
                <img src={cardImage(g.trumpCard)} alt={`Козырь ${suits[g.trump]}`} />
              </>
            )}
          </div>
        </div>
        <div className="durak-pairs" data-count={g.table.length}>
          {g.table.map((pair, index) => {
            const beat = targets
              ? actions.find(
                  (a) => a.type === 'beat' && a.cardId === selected && a.target === index,
                )
              : undefined;
            return (
              <button
                key={pair.attack.id}
                className={`durak-pair${beat ? ' durak-pair--target' : ''}`}
                disabled={busy || !beat}
                aria-label={`Отбить ${label(pair.attack)}`}
                onClick={() => beat && onCommand({ type: 'move', action: beat })}
              >
                <img src={cardImage(pair.attack)} alt={label(pair.attack)} />
                {pair.defence && (
                  <img
                    className="durak-defence"
                    src={cardImage(pair.defence)}
                    alt={label(pair.defence)}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>
      {pregame && <nav className="durak-return-nav"><button className="icon-btn durak-tool icon-btn--page-back" aria-label="Назад" onClick={() => navigate('/bar', {replace:true})}><ArrowLeft size={20}/></button></nav>}
      {!pregame && (
      <section className="durak-controls">

        <div className="durak-actions">
          {actions.some((a) => a.type === 'take') && (
            <button
              className="btn btn--cta"
              disabled={busy}
              onClick={() => onCommand({ type: 'move', action: { type: 'take' } })}
            >
              Беру
            </button>
          )}
          {!automatic && actions.some((a) => a.type === 'pass') && (
            <button
              className="btn btn--cta"
              disabled={busy}
              onClick={() => onCommand({ type: 'move', action: { type: 'pass' } })}
            >
              {finishLabel}
            </button>
          )}
        </div>

      </section>
      )}
      {pregame && view.status !== 'countdown' && (
        <div className="durak-ready-actions">
          {view.status === 'confirming' && (
            <button
              className="btn btn--cta"
              disabled={busy || ready}
              onClick={() => onCommand({ type: 'ready' })}
            >
              {ready ? 'Вы готовы' : 'Готов'}
            </button>
          )}
          {view.status === 'ended' && (
            <button className="btn btn--cta" onClick={() => navigate('/bar', { replace: true })}>
              Вернуться
            </button>
          )}
        </div>
      )}
      <DurakHand>
        {[...g.hand].sort(cardOrder(g.trump)).map((card) => (
          <button
            key={card.id}
            className={`durak-card${selected === card.id ? ' durak-card--selected' : ''}`}
            aria-label={label(card)}
            aria-pressed={selected === card.id}
            disabled={busy || !myTurn}
            onPointerDown={(e) => {
              suppress.current = false;
              gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerCancel={() => {
              gesture.current = null;
            }}
            onPointerUp={(e) => {
              const start = gesture.current;
              gesture.current = null;
              if (
                start &&
                start.id === e.pointerId &&
                start.y - e.clientY >= 42 &&
                start.y - e.clientY > Math.abs(start.x - e.clientX) * 1.3
              ) {
                suppress.current = true;
                setSelected(card.id);
                play(card);
              }
            }}
            onClick={() => {
              if (suppress.current) {
                suppress.current = false;
                return;
              }
              if (selected === card.id) play(card);
              else {
                setSelected(card.id);
                setTargets(false);
                setHint('Подтвердить выбор');
              }
            }}
          >
            <img src={cardImage(card)} alt="" draggable={false} />
          </button>
        ))}
      </DurakHand>
      {view.line && now - view.line.at < 4000 && (
        <div className="party-comment" role="status">
          {view.line.reaction} {view.seats.find((s) => s.userId === view.line?.seat)?.displayName} ·{' '}
          {view.line.text}
        </div>
      )}
      {selectedOpponent && (!view.solo || view.paused) && g.result === null && (
        <PersonalHistory
          view={view}
          me={self}
          opponent={selectedOpponent}
          close={closeStats}
          remaining={remaining}
          busy={busy}
          error={error}
        />
      )}
      {g.result !== null && (!watching || view.status === 'ended') && (
        <TableResult
          view={view}
          busy={busy}
          onCommand={onCommand}
          watch={() => setWatching(true)}
        />
      )}
      {help && g.result === null && (
        <AccessibleModal
          title="Как играть"
          onRequestClose={() => setHelp(false)}
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={() => setHelp(false)}>
              <X size={15} />
            </button>
          }
        >
          <p className="modal-copy durak-rules-copy">
            Подкидной дурак, 36 карт. Отбивай старшей картой той же масти или козырем. Козырь –
            только старшим козырем.
          </p>
          <p className="modal-copy durak-rules-copy">
            Подкидывают по очереди карты того же достоинства, что уже есть на столе. В первом заходе
            максимум пять карт, затем шесть, но не больше числа карт у отбивающегося в начале
            захода. «Бито» передаёт право подкинуть следующему участнику. Когда все закончили, карты
            уходят в отбой. Если защитник берёт карты, нажми «Завершить».
          </p>
          <p className="modal-copy durak-rules-copy">
            На первый ход каждого захода 40 секунд. После каждого действия игрока на ответ или подкидывание даётся 30 секунд. Время вышло: в атаке уйдёт
            младшая карта, на защите заберёшь карты, на подкидывании пропустишь. Таймер идёт и пока
            открыты правила.
          </p>
          <p className="modal-copy durak-rules-copy">
            Выбери карту нажатием, затем нажми ещё раз или проведи вверх, чтобы сыграть. Когда
            колода закончилась, избавься от всех карт. Последний с картами проигрывает.
          </p>
          <div className="modal-actions">
            <button className="modal-primary btn btn--cta" onClick={() => setHelp(false)}>
              Понятно
            </button>
          </div>
        </AccessibleModal>
      )}
      {exit && g.result === null && (
        <AccessibleModal title="Выйти из игры?" onRequestClose={() => setExit(false)}>
          <p className="modal-copy">
            Тебе будет засчитано поражение. Остальные участники продолжат партию.
          </p>
          <div className="modal-actions">
            <button className="btn btn--ghost" onClick={() => setExit(false)}>
              Продолжить
            </button>
            <button
              className="modal-primary btn btn--cta"
              disabled={busy}
              onClick={() => {
                setExit(false);
                onCommand({ type: 'leave' });
              }}
            >
              Сдаться
            </button>
          </div>
        </AccessibleModal>
      )}
    </BarGameSurface>
  );
}
