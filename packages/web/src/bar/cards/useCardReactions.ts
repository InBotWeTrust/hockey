import { useEffect, useRef, useState } from 'react';
import {
  emptyPoolReactions,
  addPoolReaction,
  type PoolReaction,
  type PoolReactions,
} from '@hockey/game-core';
import { apiFetch, ApiError } from '../../api/apiFetch.js';
export type CardReactionMatch = { kind: 'online' | 'maria' | 'room'; id: string };
type Channel = { player: number; state: PoolReactions & { serverNow: number } };
export function useCardReactions(
  match: CardReactionMatch | undefined,
  turn: number,
  ended: boolean,
) {
  const [channel, setChannel] = useState<Channel>(() => ({
    player: 0,
    state: { ...emptyPoolReactions(), serverNow: Date.now() },
  }));
  const current = useRef(channel),
    epoch = useRef(0),
    lastTurn = useRef(turn),
    pending = useRef<{ requestId: string; emoji: PoolReaction } | null>(null);
  current.current = channel;
  useEffect(() => {
    const token = ++epoch.current;
    pending.current = null;
    const initial = { player: 0, state: { ...emptyPoolReactions(), serverNow: Date.now() } };
    current.current = initial;
    setChannel(initial);
    if (!match) return;
    const abort = new AbortController();
    let reading = false;
    const receive = (next: Channel) => {
      if (token === epoch.current && next.state.sequence >= current.current.state.sequence) {
        current.current = next;
        setChannel(next);
      }
    };
    const read = async () => {
      if (reading || document.hidden) return;
      reading = true;
      try {
        receive(
          await apiFetch<Channel>(`/bar/games/cards/${match.kind}/${match.id}/reactions`, {
            signal: abort.signal,
          }),
        );
      } catch {
        /* Game connection UI handles failed polling; sending reports its own error. */
      } finally {
        reading = false;
      }
    };
    void read();
    const timer = setInterval(() => void read(), 500);
    return () => {
      epoch.current++;
      abort.abort();
      clearInterval(timer);
    };
  }, [match?.kind, match?.id]);
  useEffect(() => {
    if (!match && turn !== lastTurn.current) {
      setChannel((v) => ({
        ...v,
        state: { ...v.state, sequence: v.state.sequence + 1, used: [0, 0], serverNow: Date.now() },
      }));
    }
    lastTurn.current = turn;
  }, [turn, match?.id]);
  return {
    ...channel,
    send: async (emoji: PoolReaction) => {
      if (ended) return;
      if (!match) {
        const next = {
          player: 0,
          state: {
            ...addPoolReaction(current.current.state, 0, emoji, crypto.randomUUID(), Date.now()),
            serverNow: Date.now(),
          },
        };
        current.current = next;
        setChannel(next);
        return;
      }
      const token = epoch.current;
      const input =
        pending.current?.emoji === emoji
          ? pending.current
          : { requestId: crypto.randomUUID(), emoji };
      pending.current = input;
      try {
        const next = await apiFetch<Channel>(
          `/bar/games/cards/${match.kind}/${match.id}/reactions`,
          { method: 'POST', body: JSON.stringify(input) },
        );
        if (token === epoch.current && next.state.sequence >= current.current.state.sequence) {
          current.current = next;
          setChannel(next);
          pending.current = null;
        }
      } catch (error) {
        if (error instanceof ApiError) pending.current = null;
        throw error;
      }
    },
  };
}
