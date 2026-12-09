import { useEffect, useRef, useState } from 'react';
import {
  POOL_REACTIONS,
  POOL_REACTION_DURATION_MS,
  POOL_REACTION_COOLDOWN_MS,
  type PoolReaction,
  type PoolReactionEvent,
  type PoolReactions,
} from '@hockey/game-core';
import './pool-reactions.css';
type State = PoolReactions & { serverNow: number };
function preference(owner: string): PoolReaction {
  try {
    const saved = localStorage.getItem(`pool-reaction:${owner}`);
    return POOL_REACTIONS.find((e) => e === saved) ?? '👍';
  } catch {
    return '👍';
  }
}
export function PoolReactionButton({
  owner,
  state,
  player,
  onSend,
  disabled = false,
}: {
  owner: string;
  state: State;
  player: number;
  onSend: (emoji: PoolReaction) => Promise<void>;
  disabled?: boolean;
}) {
  const [emoji, setEmoji] = useState<PoolReaction>(() => preference(owner));
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [tick, setTick] = useState(Date.now());
  const pending = useRef(false),
    hold = useRef<ReturnType<typeof setTimeout> | null>(null),
    suppress = useRef(false);
  const clock = useRef({ server: state.serverNow, client: Date.now() });
  if (clock.current.server !== state.serverNow)
    clock.current = { server: state.serverNow, client: Date.now() };
  const now = clock.current.server + tick - clock.current.client;
  const last = state.lastAt[player],
    wait = last == null ? 0 : Math.max(0, last + POOL_REACTION_COOLDOWN_MS - now);
  const remaining = Math.max(0, 2 - (state.used[player] ?? 0));
  const cancelHold = () => {
    if (hold.current !== null) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => {
    setEmoji(preference(owner));
    setOpen(false);
    setError('');
  }, [owner]);
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 100);
    return () => {
      clearInterval(timer);
      cancelHold();
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const send = async (next: PoolReaction) => {
    if (disabled || pending.current || remaining === 0 || wait > 0) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await onSend(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отправить реакцию.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const choose = (next: PoolReaction) => {
    setEmoji(next);
    try {
      localStorage.setItem(`pool-reaction:${owner}`, next);
    } catch {
      /* Preference is optional. */
    }
    setOpen(false);
    void send(next);
  };
  return (
    <div className="pool-reaction-control">
      <button
        type="button"
        className="icon-btn pool-reaction-trigger"
        aria-label={`Отправить реакцию ${emoji}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-waiting={busy || remaining === 0 || wait > 0}
        disabled={disabled}
        title={`${remaining} из 2 реакций за ход. Удерживай для выбора.`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          cancelHold();
          suppress.current = false;
          hold.current = setTimeout(() => {
            suppress.current = true;
            setOpen(true);
          }, 500);
        }}
        onPointerUp={cancelHold}
        onPointerCancel={() => {
          cancelHold();
          suppress.current = true;
        }}
        onPointerLeave={cancelHold}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        onClick={() => {
          if (suppress.current) {
            suppress.current = false;
            return;
          }
          void send(emoji);
        }}
      >
        <span className="pool-reaction-trigger-emoji">{emoji}</span>
        <small className="pool-cue-compact-count">{remaining}</small>
        {wait > 0 && (
          <svg className="pool-reaction-cooldown" viewBox="0 0 36 36" aria-hidden="true">
            <circle
              cx="18"
              cy="18"
              r="16"
              pathLength="100"
              strokeDasharray={`${(wait / POOL_REACTION_COOLDOWN_MS) * 100} 100`}
            />
          </svg>
        )}
      </button>
      {open && (
        <>
          <button
            className="pool-reaction-dismiss"
            aria-label="Закрыть реакции"
            onClick={() => setOpen(false)}
          />
          <div className="glass pool-reaction-picker" role="menu" aria-label="Реакции">
            {POOL_REACTIONS.map((item) => (
              <button
                type="button"
                role="menuitem"
                aria-label={`Реакция ${item}`}
                key={item}
                onClick={() => choose(item)}
              >
                {item}
              </button>
            ))}

          </div>
        </>
      )}
      {error && (
        <button className="pool-reaction-error" role="alert" onClick={() => setError('')}>
          {error}
        </button>
      )}
    </div>
  );
}
export function PoolReactionBubble({
  event,
  serverNow,
}: {
  event: PoolReactionEvent | null | undefined;
  serverNow: number;
}) {
  const [visible, setVisible] = useState(false);
  const clock = useRef(serverNow);
  clock.current = serverNow;
  useEffect(() => {
    if (!event) {
      setVisible(false);
      return;
    }
    const left = POOL_REACTION_DURATION_MS - Math.max(0, clock.current - event.at);
    setVisible(left > 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setVisible(false), left);
    return () => clearTimeout(timer);
  }, [event?.id]);
  if (!event || !visible) return null;
  return (
    <span
      key={event.id}
      className="pool-reaction-bubble"
      role="status"
      aria-label={`Реакция ${event.emoji}`}
    >
      {event.emoji}
    </span>
  );
}
