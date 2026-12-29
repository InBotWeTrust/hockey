import {queryClient} from '../../app/queryClient.js';
import { BarGameLoading } from '../games/BarGameSurface.js';
import { withGameRequestTimeout } from '../../api/requestTimeout.js';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DurakTable } from './DurakScreen.js';
import { activePlayer, type Action } from './rules.js';
import { snapshot, move, tableState, type OnlineSnapshot } from './onlineApi.js';
export function OnlineDurakScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState<OnlineSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const sending = useRef(false);
  const current = useRef<OnlineSnapshot | null>(null);
  const generation = useRef(0);
  const receive = (next: OnlineSnapshot) => {
    if (
      current.current &&
      next.id === current.current.id &&
      next.revision < current.current.revision
    )
      return;
    if(next.duel?.stars&&(current.current?.readiness?.startsAt!==next.readiness?.startsAt||current.current?.result!==next.result)){
      void queryClient.invalidateQueries({queryKey:['profile']});
      void queryClient.invalidateQueries({queryKey:['inventory']});
    }
    current.current = next;
    offset.current = next.serverNow - Date.now();
    setView(next);
    setError(null);
  };
  useEffect(() => {
    current.current = null;
    setView(null);
    setError(null);
    const ticket = ++generation.current;
    let reading = false;
    const load = async () => {
      if (reading || document.hidden) return;
      reading = true;
      try {
        const next = await withGameRequestTimeout(signal => snapshot(id!, signal));
        if (generation.current === ticket) receive(next);
      } catch {
        if (generation.current === ticket) setError('Связь потеряна. Восстанавливаем…');
      } finally {
        reading = false;
      }
    };
    void load();
    const poll = setInterval(() => void load(), 1500);
    const tick = setInterval(() => setNow(Date.now()), 100);
    document.addEventListener('visibilitychange', load);
    return () => {
      generation.current++;
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', load);
    };
  }, [id]);
  const send = async (action: Action | 'surrender' | 'ready') => {
    if (sending.current || !current.current) return;
    sending.current = true;
    setPending(true);
    const ticket = generation.current;
    try {
      const next = await withGameRequestTimeout(signal => move(id!, current.current!.revision, action, signal));
      if (generation.current === ticket) receive(next);
    } catch {
      if (generation.current === ticket) setError('Ход не подтверждён. Обновляем состояние…');
      try {
        const next = await withGameRequestTimeout(signal => snapshot(id!, signal));
        if (generation.current === ticket) receive(next);
      } catch {
        /* Polling retries. */
      }
    } finally {
      sending.current = false;
      if (generation.current === ticket) setPending(false);
    }
  };
  if (!view || view.id !== id) return <BarGameLoading error={error}/>;
  if (view.readiness) {
    const r = view.readiness;
    const seconds = Math.max(
      0,
      Math.ceil(((r.startsAt ?? r.expiresAt) - now - offset.current) / 1000),
    );
    return (
      <DurakTable key="ready" duel={view.duel}
        online
        opponent={view.opponent}
        error={error}
        pregame={{
          text: r.cancelled
            ? 'Встреча отменена: готовность не подтверждена.'
            : r.startsAt !== null
              ? 'Игра начинается'
              : r.selfReady
                ? 'Ждём готовности соперника'
                : 'Подтвердите готовность',
          ready: r.selfReady,
          opponentReady: r.opponentReady,
          countdown: r.startsAt !== null,
          cancelled: r.cancelled,
          pending,
          onReady: () => void send('ready'),
        }}
        controller={{
          reactionMatch:{kind:"online",id:view.id},
          game: tableState(view),
          dispatch: () => {},
          surrender: () => navigate('/bar', { replace: true }),
          restart: () => navigate('/bar', { replace: true }),
          remainingSeconds: seconds,
          thinking: true,
        }}
      />
    );
  }
  const game = tableState(view);
  return (
    <DurakTable key="playing" duel={view.duel}
      online
      opponent={
        view.opponent.computer ? { ...view.opponent, displayName: 'Компьютер' } : view.opponent
      }
      error={error}
      controller={{
          reactionMatch:{kind:"online",id:view.id},
        game,
        dispatch: (action) => void send(action),
        surrender: () => void send('surrender'),
        restart: () => navigate('/bar', { replace: true }),
        remainingSeconds:
          view.deadline === null
            ? null
            : Math.max(0, Math.ceil((view.deadline - now - offset.current) / 1000)),
        thinking: view.duel?.reconnectMs!==undefined||pending || (game.result === null && activePlayer(game) === 1),
      }}
    />
  );
}
