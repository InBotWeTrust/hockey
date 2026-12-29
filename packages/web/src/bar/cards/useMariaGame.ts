import { withGameRequestTimeout } from '../../api/requestTimeout.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { activePlayer, type Action } from './rules.js';
import type { DurakController } from './useDurakGame.js';
import { mariaApi, mariaViewToGame, type MariaMatchView } from './mariaApi.js';

const POLL_INTERVAL_MS = 1_000;
const POLL_TIMEOUT_MS = 12_000;
const POLL_RECOVERY_TIMEOUT_MS = 30_000;
const POLL_MAX_RETRY_DELAY_MS = 8_000;

export function useMariaGame(): {
  controller: DurakController | null;
  error: string | null;
  opponent: MariaMatchView['opponent'] | null;
} {
  const [view, setView] = useState<MariaMatchView | null>(null),
    [error, setError] = useState<string | null>(null);
  const current = useRef<MariaMatchView | null>(null),
    mounted = useRef(false),
    pending = useRef(false),
    offset = useRef(0),
    epoch = useRef(0),
    pollRequest = useRef<AbortController | null>(null);
  const receive = useCallback((next: MariaMatchView, replace = false, requestEpoch = epoch.current) => {
    if (!mounted.current) return;
    if (requestEpoch !== epoch.current) return;
    const previous = current.current;
    if (previous && previous.id !== next.id && !replace) return;
    if (previous?.id === next.id && previous.revision > next.revision) return;
    offset.current = next.serverNow - Date.now();
    current.current = next;
    setView(next);
    setError(null);
  }, []);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    let reading = false;
    let retryDelay = POLL_INTERVAL_MS;
    let nextPollAt = 0;
    let pollTimeoutMs = POLL_TIMEOUT_MS;

    const start = () => {
      const requestEpoch = ++epoch.current;
      return mariaApi
        .start()
        .then((next) => receive(next, true, requestEpoch))
        .catch(() => {
          if (mounted.current && requestEpoch === epoch.current) {
            setError('Не удалось открыть карточный стол.');
          }
        });
    };

    void start();

    const poll = () => {
      if (reading || pending.current || document.hidden || Date.now() < nextPollAt) return;
      const active = current.current;
      if (!active?.id || active.result !== null) return;
      if (!navigator.onLine) {
        setError('Связь потеряна. Обновляем стол…');
        return;
      }
      reading = true;
      const requestEpoch = epoch.current;
      const request = new AbortController();
      pollRequest.current = request;
      let timedOut = false;
      const stop = () => request.abort();
      controller.signal.addEventListener('abort', stop, { once: true });
      const timeout = window.setTimeout(() => {
        timedOut = true;
        stop();
      }, pollTimeoutMs);
      void mariaApi
        .read(active.id, request.signal)
        .then((next) => {
          retryDelay = POLL_INTERVAL_MS;
          nextPollAt = 0;
          receive(next, false, requestEpoch);
        })
        .catch(() => {
          if (requestEpoch === epoch.current && mounted.current && !controller.signal.aborted && !document.hidden) {
            setError('Связь потеряна. Обновляем стол…');
            if (timedOut) pollTimeoutMs = POLL_RECOVERY_TIMEOUT_MS;
            nextPollAt = Date.now() + retryDelay;
            retryDelay = Math.min(retryDelay * 2, POLL_MAX_RETRY_DELAY_MS);
          }
        })
        .finally(() => {
          window.clearTimeout(timeout);
          controller.signal.removeEventListener('abort', stop);
          if (pollRequest.current === request) pollRequest.current = null;
          reading = false;
        });
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        pollRequest.current?.abort();
      } else {
        nextPollAt = 0;
        void poll();
      }
    };
    const onOffline = () => {
      pollRequest.current?.abort();
      if (current.current?.result === null) setError('Связь потеряна. Обновляем стол…');
    };
    const onOnline = () => {
      retryDelay = POLL_INTERVAL_MS;
      nextPollAt = 0;
      void poll();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      mounted.current = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [receive]);
  const send = useCallback(
    (action: Action | 'surrender' | 'stats-pause' | 'stats-resume') => {
      const active = current.current;
      if (!active || pending.current) return;
      pending.current = true;
      pollRequest.current?.abort();
      const requestEpoch = ++epoch.current;
      const changingPause = action === 'stats-pause' || action === 'stats-resume';
      const request = changingPause
        ? withGameRequestTimeout(signal => mariaApi.move(active.id, active.revision, action, signal))
        : mariaApi.move(active.id, active.revision, action);
      void request
        .then((next) => receive(next, false, requestEpoch))
        .catch((reason: unknown) => {
          if (mounted.current)
            setError(changingPause ? 'Не удалось изменить паузу. Попробуй ещё раз.' : reason instanceof Error ? reason.message : 'Ход не подтверждён.');
        })
        .finally(() => {
          pending.current = false;
        });
    },
    [receive],
  );
  if (!view) return { controller: null, error, opponent: null };
  const game = mariaViewToGame(view);
  return {
    opponent: view.opponent,
    error,
    controller: {
      reactionMatch: {kind:"maria",id:view.id},
      statsPause: {paused: !!view.statsPaused, change: paused => send(paused ? 'stats-pause' : 'stats-resume')},
      game,
      dispatch: send,
      surrender: () => send('surrender'),
      restart: () => {
        if (pending.current) return;
        pending.current = true;
        pollRequest.current?.abort();
        const requestEpoch = ++epoch.current;
        void mariaApi
          .start()
          .then((next) => receive(next, true, requestEpoch))
          .catch(() => {
            if (mounted.current && requestEpoch === epoch.current) {
              setError('Не удалось открыть карточный стол.');
            }
          })
          .finally(() => {
            pending.current = false;
          });
      },
      remainingSeconds:
        view.deadline === null
          ? null
          : Math.max(0, Math.ceil((view.deadline - Date.now() - offset.current) / 1000)),
      thinking: game.result === null && activePlayer(game) === 1,
    },
  };
}
