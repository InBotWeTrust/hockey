import { SoundButton } from '../../audio/SoundControls.js';
import { sound, useArrival } from '../../audio/world.js';
import { useCards } from '../../audio/bar.js';
import type {DuelView} from '@hockey/game-core';
import { duelNotice, DuelOutcome, Rematch } from '../DuelActions.js';
import { PersonalHistory } from './PartyDialogs.js';
import { DurakHand } from './DurakHand.js';
import { PoolReactionButton, PoolReactionBubble } from '../games/PoolReactions.js';
import { useCardReactions } from './useCardReactions.js';
import { BarHelpIcon } from '../BarHelpIcon.js';
import { BarGameSurface, BarGameLoading } from '../games/BarGameSurface.js';
import { FittedNotice } from '../../game/FittedNotice.js';
import { ArrowLeft, LogOut, X } from 'lucide-react';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { useEffect, useRef, useState } from 'react';
import {Navigate} from 'react-router-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import { FittedMenuLabel, CardPlayerName } from './FittedMenuLabel.js';
import { useAuthStore } from '../../auth/authStore.js';
import { DurakResultModal, art } from './DurakModals.js';
import { computerOpponent, opponentArt, type ComputerOpponentId } from './computerOpponents.js';
import { useDurakGame } from './useDurakGame.js';
import { useMariaGame } from './useMariaGame.js';
import { automaticAction, activePlayer, cardOrder, legalActions, type Card, type Game } from './rules.js';
import '../bar.css';
import './durak.css';
const symbols = { clubs: '♣', spades: '♠', hearts: '♥', diamonds: '♦' };
const rankNames: Record<number, string> = { 11: 'В', 12: 'Д', 13: 'К', 14: 'Т' };
const assetRanks: Record<number, string> = { 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };
export const cardImage = (c: Card) => art(`${c.suit}-${assetRanks[c.rank] ?? c.rank}`);
const label = (c: Card) => `${rankNames[c.rank] ?? c.rank} ${symbols[c.suit]}`;
export function DurakScreen({
  initialGame,
  previewPlayer,
}: {
  initialGame?: Game | undefined;
  previewPlayer?: { displayName: string; avatarUrl?: string };
} = {}) {
  const params = useParams();
  const owner = useAuthStore(state => state.user?.id);
  const opponentId = computerOpponent(params.opponentId).id;
  if(!initialGame&&!previewPlayer&&params.opponentId!=='maria') return <Navigate to={params.opponentId==='daria'?'/bar/games?game=darts':params.opponentId==='arsenich'?'/bar/games?game=checkers':'/bar/games?game=cards'} replace/>;
  if (!initialGame && !previewPlayer && opponentId === 'maria') return <MariaGame />;
  const content = (
    <ComputerGame
      key={`${opponentId}:${owner ?? 'preview'}`}
      opponentId={opponentId}
      initialGame={initialGame}
      {...(previewPlayer ? { previewPlayer } : {})}
    />
  );
  return content;
}
function MariaGame() {
  const { controller, error, opponent } = useMariaGame();
  if (!controller) return <BarGameLoading error={error}/>;
  return <DurakTable controller={controller} {...(opponent ? { opponent } : {})} error={error} />;
}
function ComputerGame({
  opponentId,
  initialGame,
  previewPlayer,
}: {
  opponentId: ComputerOpponentId;
  initialGame?: Game | undefined;
  previewPlayer?: { displayName: string; avatarUrl?: string };
}) {
  const controller = useDurakGame(initialGame, opponentId);
  return (
    <>
    <DurakTable
      opponentId={opponentId}
      controller={controller}
      {...(previewPlayer ? { previewPlayer } : {})}
    />
    </>
  );
}
export function DurakTable({
  duel,
  controller,
  previewPlayer,
  opponent,
  online = false,
  opponentId = 'maria',
  error,
  pregame,
}: {
  controller: ReturnType<typeof useDurakGame>;
  previewPlayer?: { displayName: string; avatarUrl?: string };
  duel?:DuelView|undefined;
  opponent?: {userId?:string; displayName: string; avatarUrl: string | null };
  online?: boolean;
  opponentId?: ComputerOpponentId;
  error?: string | null;
  pregame?: {
    text: string;
    ready: boolean;
    opponentReady?: boolean;
    countdown: boolean;
    cancelled: boolean;
    pending: boolean;
    onReady: () => void;
  };
}) {
  const navigate = useNavigate();
  const computer = computerOpponent(opponentId);
  const profile = useAuthStore((state) => state.user);
  const user = profile ?? previewPlayer;
  const { game, dispatch, restart, surrender, remainingSeconds, thinking } = controller;
  const [historyOpen,setHistoryOpen]=useState(false);
  const match=controller.reactionMatch;
  const showStats=!!match&&!pregame&&game.result===null;
  const reactions=useCardReactions(controller.reactionMatch,activePlayer(game),!!pregame||game.result!==null);
  const [help, setHelp] = useState(false);
  const [exit, setExit] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [targetReady, setTargetReady] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const actions = legalActions(game, 0);
  useArrival(!pregame && game.result === null && !game.table.length && game.hands[0].length === 6 && game.hands[1].length === 6 ? 'shuffle' : null);
  useCards(game.table,game.phase==='taking');
  const automatic = !pregame && (online
    ? !game.deck.length && !game.hands[0].length && actions.some((a) => a.type === 'finish')
    : automaticAction(game));
  const selectedBeats = targetReady
    ? actions.filter((a) => a.type === 'beat' && a.cardId === selected)
    : [];
  useEffect(() => {
    setSelected(null);
    setTargetReady(false);
    setHint(null);
  }, [game.revision]);
  const back = () => navigate('/bar', { replace: true });
  const commit = (card: Card) => {
    const play = actions.find((a) => a.type === 'play' && a.cardId === card.id);
    const beats = actions.filter((a) => a.type === 'beat' && a.cardId === card.id);
    if (play) dispatch(play);
    else if (beats.length === 1) dispatch(beats[0]!);
    else if (beats.length > 1) {
      setSelected(card.id);
      setTargetReady(true);
      setHint('Выбери карту на столе');
    } else {
      setTargetReady(false);
      setHint(game.phase === 'defend' ? 'Этой картой нельзя отбить' : 'Эту карту нельзя подкинуть');
    }
  };
  const choose = (card: Card) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (selected === card.id) commit(card);
    else {
      setSelected(card.id);
      setTargetReady(false);
      setHint('Подтвердить выбор');
    }
  };
  const status =
    pregame?.text ??
    (automatic
      ? 'Завершаем заход…'
      : thinking
        ? online
          ? 'Ход соперника'
          : `${computer.name} думает…`
        : (hint ??
          (game.phase === 'defend'
            ? 'Отбей карту или возьми'
            : game.phase === 'taking'
              ? actions.some((a) => a.type === 'play')
                ? `${opponent?.displayName ?? computer.name} берёт. Подкинь или заверши ход.`
                : `${opponent?.displayName ?? computer.name} берёт. Заверши ход.`
              : game.table.length
                ? actions.some((a) => a.type === 'play')
                  ? 'Подкинь карту или нажми «Бито»'
                  : 'Нажми «Бито»'
                : 'Твой ход')));
  return (
    <BarGameSurface className={`screen durak-screen${online ? ' durak-screen--online' : ''}`}>
      {error && (
        <p className="durak-network-error" role="alert">
          {error}
        </p>
      )}
      <section className="durak-menu game-scoreboard-stack" aria-label="Меню игры">
        <div className="game-scoreboard game-scoreboard--stable-surface">
          <div className="game-scoreboard__row durak-menu__row">
            <div className="game-scoreboard__metric">
              <div className="durak-menu__identity">
                <div className="pool-reaction-avatar">
                <UserAvatar
                  avatarUrl={user?.avatarUrl}
                  name={user?.displayName ?? 'Игрок'}
                  size={28}
                  alt="Твой аватар"
                />
                  <PoolReactionBubble event={reactions.state.events[reactions.player]} serverNow={reactions.state.serverNow}/>
                </div>
                <div className="bar-game-name-stack bar-game-name-stack--self"><CardPlayerName name={user?.displayName ?? 'Игрок'} count={pregame ? undefined : game.hands[0].length} />{pregame?.ready && !pregame.cancelled && <small className="bar-game-ready-label">Готов</small>}</div>
              </div>
            </div>
            <div
              className="game-scoreboard__metric game-scoreboard__metric--timer"
              data-tone={
                remainingSeconds === null
                  ? 'idle'
                  : remainingSeconds <= 4
                    ? 'danger'
                    : remainingSeconds <= 10
                      ? 'warning'
                      : 'success'
              }
              aria-label="Осталось времени"
              role="timer"
            >
              <FittedMenuLabel>Время</FittedMenuLabel>
              <strong className="game-scoreboard__value">{remainingSeconds ?? '—'}</strong>
            </div>
            <div className="game-scoreboard__metric">
              <div className="durak-menu__identity durak-menu__identity--opponent">
                <div className="bar-game-name-stack"><CardPlayerName name={opponent?.displayName ?? computer.name} count={pregame ? undefined : game.hands[1].length} countFirst />{pregame?.opponentReady && !pregame.cancelled && <small className="bar-game-ready-label">Готов</small>}</div>
                <div className="pool-reaction-avatar">
                <button className="party-avatar" disabled={!showStats} aria-label={'Личные встречи · '+(opponent?.displayName??computer.name)}
                  onClick={()=>{if(controller.setPaused)controller.setPaused(true);else setHistoryOpen(true);}}>
                <UserAvatar
                  avatarUrl={
                    online ? (opponent?.avatarUrl ?? undefined) : opponentArt(opponentId, 'avatar')
                  }
                  name={opponent?.displayName ?? computer.name}
                  size={28}
                  alt={online ? 'Аватар соперника' : `Аватар: ${computer.name}`}
                /></button>
                  <PoolReactionBubble event={reactions.state.events[1-reactions.player]} serverNow={reactions.state.serverNow}/>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="durak-top-tools durak-top-tools--reactions">
        <div className="pool-equipment-controls"><PoolReactionButton owner={profile?.id ?? 'preview'} state={reactions.state} player={reactions.player} onSend={reactions.send} disabled={!!pregame||game.result!==null}/><SoundButton room="durak" /></div>

        <FittedNotice
          fit maxLines={duel?.stars?2:1}
          role="status"
          data-tone={
            thinking ||
            game.phase === 'taking' ||
            (game.phase !== 'defend' && game.table.length > 0)
              ? 'warning'
              : game.phase === 'defend'
                ? 'danger'
                : 'success'
          }
          className="duel-fatigue-notice initial-training-feedback-notice--scoreboard durak-turn-notice"
        >
          {duelNotice(duel) ?? status}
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
          onClick={() => setExit(true)}
        >
          <LogOut size={20} />
        </button>
        )}
        </div>
      </section>
      {online ? (
        <section className="durak-opponent" aria-label="Соперник за столом">
          <img
            className="durak-silhouette"
            src="/bar/cards/opponent-v1.webp"
            alt="Соперник с картами"
          />
        </section>
      ) : (
        <section className="durak-opponent" aria-label={`Карты: ${computer.name}`}>
          <>
            {game.hands[1].length > 0 ? (
              <img src={opponentArt(opponentId, 'playing')} alt={`${computer.name} с картами`} />
            ) : (
              <img src={opponentArt(opponentId, 'player-win')} alt={`${computer.name} без карт`} />
            )}
          </>
        </section>
      )}
      <section className="durak-table" aria-label="Карты на столе">
        <div className={`durak-deck${game.deck.length === 0 ? ' durak-deck--empty' : ''}`}>
          <div>
            {game.deck.length > 0 && <img src={art('card-back')} alt="Колода" />}
            {game.deck.length > 0 && (
              <span className="durak-deck__count" aria-label="Карт в колоде">
                {game.deck.length}
              </span>
            )}
            {game.deck.length > 0 && (
              <img src={cardImage(game.trumpCard)} alt={`Козырь ${symbols[game.trump]}`} />
            )}
          </div>
        </div>
        <div className="durak-pairs" data-count={game.table.length}>
          {game.table.map((pair, index) => {
            const beat = selectedBeats.find((a) => a.type === 'beat' && a.target === index);
            return (
              <button
                key={pair.attack.id}
                className={`durak-pair${beat ? ' durak-pair--target' : ''}`}
                aria-label={`Отбить ${label(pair.attack)}`}
                disabled={!beat}
                onClick={() => beat && dispatch(beat)}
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

        <div
          className={`durak-actions${!online && opponentId === 'grigory' ? ' durak-actions--grigory' : ''}`}
        >
          {!online && opponentId === 'grigory' && game.phase === 'defend' && !thinking && (
            <button
              className="btn btn--ghost"
              onClick={() => {
                const caught = controller.challengeCheat?.();
                if (caught) sound('cheat');
                setHint(caught ? 'Карта возвращена Григорию' : 'Григорий сыграл по правилам');
              }}
            >
              Жульничаешь!
            </button>
          )}
          {actions.some((a) => a.type === 'take') && (
            <button className="btn btn--cta" onClick={() => dispatch({ type: 'take' })}>
              Беру
            </button>
          )}
          {!automatic && actions.some((a) => a.type === 'finish') && (
            <button className="btn btn--cta" onClick={() => dispatch({ type: 'finish' })}>
              {game.phase === 'taking' ? 'Завершить' : 'Бито'}
            </button>
          )}
        </div>

      </section>
      )}
      {pregame && (!pregame.countdown || pregame.cancelled) && (
        <div className="durak-ready-actions" role="status">
          {!pregame.cancelled && !pregame.countdown && (
            <button
              className="btn btn--cta"
              disabled={pregame.pending || pregame.ready}
              onClick={pregame.onReady}
            >
              {pregame.ready ? 'Вы готовы' : 'Готов'}
            </button>
          )}
          {pregame.cancelled && (
            <button className="btn btn--cta" onClick={() => restart()}>
              Вернуться
            </button>
          )}
        </div>
      )}
      <DurakHand>
        {[...game.hands[0]].sort(cardOrder(game.trump)).map((card) => (
          <button
            key={card.id}
            className={`durak-card${selected === card.id ? ' durak-card--selected' : ''}`}
            aria-label={label(card)}
            aria-pressed={selected === card.id}
            disabled={thinking || game.result !== null}
            onPointerDown={(event) => {
              suppressClick.current = false;
              gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerCancel={() => {
              gesture.current = null;
            }}
            onPointerUp={(event) => {
              const start = gesture.current;
              gesture.current = null;
              if (!start || start.id !== event.pointerId) return;
              const dy = start.y - event.clientY;
              const dx = Math.abs(start.x - event.clientX);
              if (dy >= 42 && dy > dx * 1.3) {
                suppressClick.current = true;
                setSelected(card.id);
                commit(card);
              }
            }}
            onClick={() => choose(card)}
          >
            <img src={cardImage(card)} alt="" draggable={false} />
          </button>
        ))}
      </DurakHand>
      {game.result !== null &&
        (online ? (
          <AccessibleModal
            title={game.result === 0 ? 'Победа' : game.result === 'draw' ? 'Ничья' : 'Поражение'}
            onRequestClose={back}
          >
            <p className="modal-copy">
              {duel?.disconnected?(game.result==='draw'?'Оба игрока потеряли связь.':'Игрок не вернулся за 60 секунд.'):game.result === 0
                ? 'Ты выиграл эту партию.'
                : game.result === 'draw'
                  ? 'Вы завершили игру одновременно.'
                  : 'Соперник выиграл эту партию.'}{' '}
              {game.result === 'draw' && !!duel?.stars && (
                <><br /><span>Ставка возвращена</span></>
              )}
              {game.result === 0 && !!duel?.stars && <DuelOutcome stars={duel.stars} won />}
            </p>
            {!!duel?.stars && game.result === 1 && <DuelOutcome stars={duel.stars} won={false} />}
            <div className="modal-actions duel-result-actions">
              {opponent?.userId&&<Rematch lost={game.result === 1} userId={opponent.userId} kind="cards" stars={duel?.stars??0}/>}
              <button className="btn btn--cta" onClick={back}>
                Вернуться в бар
              </button>
            </div>
          </AccessibleModal>
        ) : (
          <DurakResultModal
            opponentId={opponentId}
            result={game.result}
            onReplay={() => {
              setSelected(null);
              setHelp(false);
              setExit(false);
              restart();
            }}
            onBack={back}
          />
        ))}
      {showStats && match && (controller.paused || historyOpen) && (
        <PersonalHistory
          view={{ id: match.id, paused: !!controller.paused }}
          kind={match.kind}
          me={{ displayName: user?.displayName ?? 'Игрок', avatarUrl: user?.avatarUrl }}
          opponent={{ userId: '', displayName: opponent?.displayName ?? computer.name,
            avatarUrl: online ? opponent?.avatarUrl : opponentArt(opponentId, 'avatar') }}
          remaining={remainingSeconds}
          busy={false}
          error={error ?? null}
          close={() => {
            setHistoryOpen(false);
            controller.setPaused?.(false);
          }}
        />
      )}
      {help && game.result === null && (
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
            Подкидывай карты того же достоинства, что уже есть на столе. За заход можно подкинуть до
            шести карт, но не больше, чем было у соперника в начале. Не можешь отбиться – нажми
            «Беру». Все карты отбиты – «Бито».
          </p>
          <p className="modal-copy durak-rules-copy">
            Нажми на карту, чтобы выбрать её, и ещё раз, чтобы сыграть. Проведи пальцем по карте
            вверх, чтобы сразу отправить её на стол. Если ей можно отбить несколько карт, выбери
            нужную на столе.
          </p>
          <p className="modal-copy durak-rules-copy">
            На первый ход каждого захода 40 секунд, после каждого действия 30 секунд, даже пока читаешь правила. Время вышло – в атаке уйдёт младшая
            подходящая карта, на отбое заберёшь карты со стола. Когда колода закончится, первым
            избавься от всех карт.
          </p>
          <div className="modal-actions">
            <button className="modal-primary btn btn--cta" onClick={() => setHelp(false)}>
              Понятно
            </button>
          </div>
        </AccessibleModal>
      )}
      {exit && game.result === null && (
        <AccessibleModal
          title="Выйти из игры?"
          onRequestClose={() => setExit(false)}
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={() => setExit(false)}>
              <X size={15} />
            </button>
          }
        >
          <p className="modal-copy">Если выйдешь сейчас, тебе будет засчитано поражение.</p>
          <div className="modal-actions">
            <button className="btn btn--ghost" onClick={() => setExit(false)}>
              Продолжить
            </button>
            <button
              className="modal-primary btn btn--cta"
              onClick={() => {
                setExit(false);
                setHelp(false);
                surrender();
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
