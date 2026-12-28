import { useEffect, useRef, useState } from 'react';
import {
  emptyPoolReactions,
  addPoolReaction,
  POOL_REACTION_COOLDOWN_MS,
  type PoolReaction,
  type PoolReactions,
} from '@hockey/game-core';
import { apiFetch, ApiError } from '../../api/apiFetch.js';
export type CardReactionMatch = { kind: 'online' | 'maria' | 'room'; id: string };
type Channel = { player: number; state: PoolReactions & { serverNow: number } };

const REACTION_POLL_INTERVAL_MS = 500;
// Maria can show a reaction 400 ms after the final card animation. One final
// poll catches it without continuing to query a completed table.
const FINAL_REACTION_READS = 2;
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
    pollingEpoch = useRef(0),
    lastTurn = useRef(turn),
    pending = useRef<{ requestId: string; emoji: PoolReaction } | null>(null);
  current.current = channel;
  useEffect(() => {
    ++epoch.current;
    pending.current = null;
    const initial = { player: 0, state: { ...emptyPoolReactions(), serverNow: Date.now() } };
    current.current = initial;
    setChannel(initial);
  }, [match?.kind, match?.id]);

  useEffect(() => {
    const token = ++pollingEpoch.current;
    if (!match) return;
    const abort = new AbortController();
    let reading = false;
    let timer: number | null = null;
    let finalReads = 0;
    let cooldownReadAt: number | null = null;
    let cooldownReadScheduled = false;
    let nextReadAt = Date.now();
    const receive = (next: Channel) => {
      if (token === pollingEpoch.current && next.state.sequence >= current.current.state.sequence) {
        current.current = next;
        setChannel(next);
      }
    };
    const canRead = () => !ended || finalReads < FINAL_REACTION_READS || cooldownReadAt !== null;
    const schedule = (delay = REACTION_POLL_INTERVAL_MS) => {
      if (!canRead() || abort.signal.aborted) return;
      if (timer !== null) window.clearTimeout(timer);
      nextReadAt = Date.now() + delay;
      timer = window.setTimeout(() => {
        timer = null;
        void read(true);
      }, delay);
    };
    const read = async (force = false) => {
      if (
        reading ||
        document.hidden ||
        !navigator.onLine ||
        !canRead() ||
        (!force && Date.now() < nextReadAt)
      )
        return;
      reading = true;
      if (ended) {
        finalReads += 1;
        if (cooldownReadAt !== null && Date.now() >= cooldownReadAt) cooldownReadAt = null;
      }
      try {
        const next = await apiFetch<Channel>(
          `/bar/games/cards/${match.kind}/${match.id}/reactions`,
          { signal: abort.signal },
        );
        receive(next);
        // A final Maria celebration may wait for her three-second reaction
        // cooldown. Read once after it expires, then stop completely.
        const mariaLastReactionAt = match.kind === 'maria' ? next.state.lastAt[1] : null;
        if (
          ended &&
          finalReads >= FINAL_REACTION_READS &&
          cooldownReadAt === null &&
          !cooldownReadScheduled &&
          mariaLastReactionAt !== null &&
          mariaLastReactionAt !== undefined
        ) {
          const cooldownDelay = mariaLastReactionAt + POOL_REACTION_COOLDOWN_MS - next.state.serverNow;
          if (cooldownDelay > 0) {
            cooldownReadScheduled = true;
            cooldownReadAt = Date.now() + cooldownDelay;
          }
        }
      } catch {
        /* Game connection UI handles failed polling; sending reports its own error. */
      } finally {
        reading = false;
        if (!ended) schedule();
        else if (finalReads < FINAL_REACTION_READS) schedule();
        else if (cooldownReadAt !== null) schedule(Math.max(0, cooldownReadAt - Date.now()));
      }
    };
    void read();
    const resume = () => {
      if (document.hidden || !navigator.onLine) return;
      // Do not turn visibility or connectivity events into extra final reads
      // before Maria's animation or cooldown has elapsed.
      if (ended && Date.now() < nextReadAt) return;
      void read(!ended);
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      pollingEpoch.current++;
      // Sends use this epoch too. A delayed POST must never update a table
      // that was left, restarted, or unmounted while the request was in flight.
      epoch.current++;
      abort.abort();
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [match?.kind, match?.id, ended]);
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
