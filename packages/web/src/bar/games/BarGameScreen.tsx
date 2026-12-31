import { SoundButton } from '../../audio/SoundControls.js';
import { useArrival } from '../../audio/world.js';
import { useTableAudio } from '../../audio/bar.js';
import { PoolReactionButton } from './PoolReactions.js';
import type { PoolReaction } from '@hockey/game-core';
import {PoolCueControl} from './PoolCueControl.js';
import { visitorChanged } from '../visitorApi.js';
import { BarGameLoading, BarGameSurface } from './BarGameSurface.js';
import { POOL_STROKE_MS } from '@hockey/game-core';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { BarGameSnapshot, BarGameCommand } from '@hockey/game-core';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { ArmwrestlingField } from './ArmwrestlingField.js';
import { BattleshipField } from './BattleshipField.js';
import { OchkoField } from './OchkoField.js';
import { CharacterLaunch } from './CharacterLaunch.js';
import { GameMenu } from './GameMenu.js';
import { gameApi } from './api.js';
import { GameHelp, GameResult, gameClose } from './GameModals.js';
import { DartsField, CheckersField, PoolField } from './GameFields.js';
import { useResultReady } from './useResultReady.js';
import { useGameMatch } from './useGameMatch.js';
import './games.css';
export function BarGameScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const match = useGameMatch(id);
  const [help, setHelp] = useState(false),
    [exit, setExit] = useState(false),
    [replaying, setReplaying] = useState(false),
    [replayError, setReplayError] = useState<string | null>(null);
  const [stakeOpen, setStakeOpen] = useState(false);
  const [replayRequest, setReplayRequest] = useState(() => crypto.randomUUID());
  const back = () => navigate('/bar', { replace: true });
  const view = match.view;
  const rulesOpen = help || (!!view?.rulesPaused && !view.statsPaused);
  const closeHelp = () => {
    if (match.uncertain) { match.retry(); return; }
    if (view?.character && view.runtime.game.winner === null) match.send({ type: 'rules-pause', paused: false });
    setHelp(false);
  };
  const resultReady = useResultReady(
    id,
    view?.runtime.game.kind === 'ochko' && view.runtime.game.series ? 'ochko-series' : view?.kind,
    view?.runtime.game.winner !== null && !!view,
    match.now,
    view?.runtime.game.kind === 'battleship' && view.runtime.game.lastAction?.type === 'attack' ? Math.max(view.runtime.animationUntil, view.runtime.animationStart + 1600) : view?.runtime.animationUntil ?? 0,
  );
  const winner=view?.runtime.game.winner;
  useArrival(!view||!resultReady||winner==null?null:winner==='draw'?'draw':winner===view.player?'win':'loss');
  useEffect(() => {
    setHelp(false);
    setExit(false);
    setReplaying(false);
    setStakeOpen(false);
    setReplayRequest(crypto.randomUUID());
  }, [id]);
  useEffect(() => {
    if (!view || view.runtime.game.winner !== null || view.ready?.cancelled) return;
    const block = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', block);
    return () => window.removeEventListener('beforeunload', block);
  }, [view?.runtime.game.winner, view?.ready?.cancelled]);
  const replay = async () => {
    if (!view?.character || replaying) return;
    if (view.character === 'grigory') {
      setStakeOpen(true);
      return;
    }
    setReplaying(true);
    setReplayError(null);
    try {
      const next =
        view.character === 'maria'
          ? await gameApi.start('daria', replayRequest)
          : await gameApi.start(view.character, replayRequest, view.id);
      navigate(`/bar/games/match/${next.id}`, { replace: true });
    } catch {
      visitorChanged();
      setReplayError('Не удалось начать новую партию. Попробуй ещё раз.');
      setReplaying(false);
    }
  };
  if (!view) return <BarGameLoading error={match.error}/>;
  return (
    <BarGameSurface
      key={view.id}
      className="bar-game-screen bar-game-screen--playing"
      data-game={view.kind}
      data-character={view.character}
    >
      <GameTable
        view={view}
        now={match.now}
        cueChanging={match.cuePending}
        onReaction={match.react}
        disabled={view.duel?.reconnectMs!==undefined||match.busy || match.armBlocked || rulesOpen || exit}
        send={match.send}
        onExit={() =>
          view.runtime.game.winner !== null || view.ready?.cancelled ? back() : setExit(true)
        }
        onRules={() => {
          if (view.character && view.runtime.game.winner === null) match.send({ type: 'rules-pause', paused: true });
          else setHelp(true);
        }}
        notice={match.error ?? replayError}
        onRetry={match.uncertain ? match.retry : undefined}
      />
      {view.ready?.cancelled && (
        <AccessibleModal
          title="Партия не началась"
          onRequestClose={back}
          headerAction={gameClose(back)}
        >
          <p className="modal-copy">{view.duel?.cancelled?'Лимит ставки изменился. Звёзды не списаны.':'Не все участники подтвердили готовность.'}</p>
          <div className="modal-actions">
            <button className="btn btn--cta" onClick={back}>
              Понятно
            </button>
          </div>
        </AccessibleModal>
      )}
      {!view.ready && !stakeOpen && view.runtime.game.winner !== null && resultReady && (
        <GameResult view={view} replay={() => void replay()} back={back} busy={replaying} />
      )}
      {stakeOpen && <CharacterLaunch character="grigory" close={() => setStakeOpen(false)} />}
      {rulesOpen && (
        <GameHelp
          kind={view.kind}
          engineVersion={view.runtime.engineVersion}
          close={closeHelp}
          notice={match.error}
          onRetry={match.uncertain ? match.retry : undefined}
        />
      )}
      {exit && (
        <AccessibleModal
          title="Выйти из партии?"
          onRequestClose={() => setExit(false)}
          headerAction={gameClose(() => setExit(false))}
        >
          <p className="modal-copy">{view.duel&&view.ready&&view.ready.startsAt===null?'Встреча будет отменена без списания звёзд.':'Выход засчитается как поражение.'}</p>
          <div className="modal-actions">
            <button className="btn btn--ghost" onClick={() => setExit(false)}>
              Остаться
            </button>
            <button
              className="btn btn--cta"
              disabled={match.busy}
              onClick={() => {
                match.send({ type: 'surrender' });
                setExit(false);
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
export function GameTable({
  cueChanging=false,
  onReaction,
  view,
  now,
  disabled: controlsDisabled,
  send,
  onExit,
  onRules,
  notice,
  onRetry,
}: {
  cueChanging?:boolean;
  onReaction?: (emoji:PoolReaction)=>Promise<void>;
  view: BarGameSnapshot;
  now: number;
  disabled: boolean;
  send: (a: BarGameCommand['action']) => void;
  onExit?: (() => void) | undefined;
  onRules?: (() => void) | undefined;
  notice?: string | null | undefined;
  onRetry?: (() => void) | undefined;
}) {
  const disabled = controlsDisabled || !!view.statsPaused;
  const [navalHint, setNavalHint] = useState<string | null>(null);
  const { runtime: m, player } = view;
  const game = m.game;
  useTableAudio(m,now,!!view.rulesPaused||!!view.statsPaused);
  const animation = now < m.animationUntil;
  const active =
    !disabled &&
    !view.ready &&
    game.winner === null &&
    game.turn === player &&
    !animation &&
    now < m.deadline;
  let balls = game.kind === 'billiards' ? game.balls : [];
  if (
    game.kind === 'billiards' &&
    m.poolFrames.length &&
    now < m.animationStart + POOL_STROKE_MS + ((m.poolFrames.length - 1) * 1000) / 60
  ) {
    const index = Math.max(
      0,
      Math.min(
        m.poolFrames.length - 1,
        Math.floor(((now - m.animationStart - POOL_STROKE_MS) * 60) / 1000),
      ),
    );
    balls = m.poolFrames[index]!;
  }
  const readyButton =
    view.ready && !view.ready.cancelled && view.ready.startsAt === null ? (
      <button
        className="btn btn--cta"
        disabled={disabled || view.ready.players.includes(player) || (game.kind === 'battleship' && game.ownShips.length !== 12)}
        onClick={() => send({ type: 'ready' })}
      >
        {view.ready.players.includes(player) ? 'Вы готовы' : 'Готов'}
      </button>
    ) : null;
  return (
    <>
      <GameMenu
        view={view}
        now={now}
        onExit={onExit}
        onRules={onRules}
        onStatsPause={view.character ? (paused) => {
          send({ type: 'rules-pause', paused, stats: true });
          if (!paused) onRetry?.();
        } : undefined}
        equipmentControl={<div className="pool-equipment-controls">
          {game.kind==='billiards' && m.engineVersion>=26 && view.poolCue && <PoolCueControl compact inventory={view.poolCue} disabled={disabled||!!view.rulesPaused||game.winner!==null||(view.ready?view.ready.startsAt!==null:game.turn!==player||animation||now>=m.deadline)} onSelect={cue=>send({type:'pool-cue',cue})}/>}
          {view.poolReactions && onReaction ? <PoolReactionButton key={view.participants[player]!.userId} owner={view.participants[player]!.userId} state={view.poolReactions} player={player} onSend={onReaction} disabled={!!view.ready||!!view.rulesPaused||game.winner!==null}/> : <span className="icon-btn pool-equipment-placeholder" aria-hidden="true" />}
          {game.kind !== 'billiards' && <SoundButton room={game.kind} />}
        </div>}
        notice={notice ?? (game.kind === 'battleship' && !view.ready?.players.includes(player) ? navalHint : null)}
        onRetry={onRetry}
      />
      <div className={`bar-game-field bar-game-field--${view.kind}`}>
        {game.kind === 'darts' ? (
          <DartsField
            game={game}
            lastDart={m.lastDart}
            dartHits={m.dartHits}
            rotation={m.dartRotation}
            engineVersion={m.engineVersion}
            animationStart={m.animationStart}
            now={now}
            disabled={!active}
            send={send}
          />
        ) : game.kind === 'checkers' ? (
          <CheckersField
            game={game}
            disabled={!active}
            send={send}
            player={player}
            motion={m.checkersMove ?? null}
            animationStart={m.animationStart}
            now={now}
          />
        ) : game.kind === 'armwrestling' ? (
          <ArmwrestlingField
            character={view.character === 'oleg'}
            game={game}
            player={player}
            now={now}
            disabled={disabled || !!view.ready}
            pregame={!!view.ready}
            send={send}
          />
        ) : game.kind === 'battleship' ? (
          <BattleshipField
            game={game}
            player={player}
            disabled={view.ready ? disabled || view.ready.startsAt !== null : !active}
            locked={!!view.ready?.players.includes(player)}
            send={send}
            readyAction={readyButton}
            countdown={view.ready?.startsAt != null}
            onHint={setNavalHint}
            now={now}
            animationStart={m.animationStart}
          />
        ) : game.kind === 'ochko' ? (
          <OchkoField
            character={!!view.character}
            pregame={!!view.ready}
            game={game}
            player={player}
            now={now}
            disabled={disabled || !!view.ready}
            send={send}
          />
        ) : (
          <PoolField
            equipmentControl={<SoundButton room="billiards" />}
            againstVeronika={view.character === 'veronika'}
            engineVersion={m.engineVersion}
            cueKind={m.poolCues?.[game.turn]??'standard'}
            veronikaCue={view.character==='veronika'&&game.turn===1}
            veronikaShot={view.character==='veronika'&&m.feedback?.type==='shot'&&m.feedback.actor===1}
            retainPowerWhenDisabled={cueChanging}
            game={game}
            balls={balls}
            disabled={!active}
            send={send}
            aim={m.poolAim}
            shot={m.feedback?.type === 'shot' ? m.poolShot : null}
            animationStart={m.animationStart}
            now={now}
            opponent={game.turn !== player}
            pregame={!!view.ready}
          />
        )}
        {game.kind !== 'battleship' && game.kind !== 'checkers' && readyButton && (
          <div className="bar-game-ready-actions durak-ready-actions">{readyButton}</div>
        )}
      </div>
      {game.kind === 'checkers' && (
        <div className="bar-checkers-ready-actions durak-ready-actions">{readyButton}</div>
      )}
    </>
  );
}
