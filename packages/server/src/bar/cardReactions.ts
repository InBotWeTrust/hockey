import type { Pool } from 'pg';
import {
  addPoolReaction,
  emptyPoolReactions,
  type PoolReaction,
  type PoolReactions,
} from '@hockey/game-core';
import { cardTransaction, getCardMatch, getMariaMatch } from './durakService.js';
import { readCardRoom } from './durakRooms.js';
import { AppError } from '../plugins/errors.js';
import type { CardReactionKind } from './cardReactionState.js';

export async function cardReactions(
  pool: Pool,
  user: string,
  kind: CardReactionKind,
  id: string,
  input?: { requestId: string; emoji: PoolReaction },
) {
  // Reconcile deadlines/bots using the same game path before opening the short reaction transaction.
  if (kind === 'online') await getCardMatch(pool, user, id);
  else if (kind === 'maria') await getMariaMatch(pool, user, id);
  else await readCardRoom(pool, user, id);
  return cardTransaction(pool, async (client, now) => {
    const table =
      kind === 'online'
        ? 'bar_card_matches'
        : kind === 'maria'
          ? 'bar_maria_matches'
          : 'bar_card_rooms';
    const row = (await client.query(`select * from ${table} where id=$1 for update`, [id])).rows[0];
    const members: string[] =
      kind === 'online'
        ? [row?.player_a, row?.player_b]
        : kind === 'maria'
          ? [row?.user_id, 'maria']
          : (row?.data?.seats ?? []);
    const player = members.indexOf(user);
    if (!row || player < 0) throw new AppError('not_found', 'Партия не найдена.', 404);
    let state: PoolReactions =
      (
        await client.query<{ state: PoolReactions }>(
          'select state from bar_card_reactions where kind=$1 and match_id=$2',
          [kind, id],
        )
      ).rows[0]?.state ?? emptyPoolReactions(members.length);
    if (input) {
      const receipt = (
        await client.query<{ user_id: string; emoji: string }>(
          'select user_id,emoji from bar_card_reaction_receipts where kind=$1 and match_id=$2 and request_id=$3',
          [kind, id, input.requestId],
        )
      ).rows[0];
      if (receipt) {
        if (receipt.user_id !== user || receipt.emoji !== input.emoji)
          throw new AppError('reaction_changed', 'Этот запрос уже использован.', 409);
        return { player, state: { ...state, serverNow: now } };
      }
      const unavailable =
        !!row.ended_at ||
        (kind === 'online'
          ? !!row.state.readiness
          : kind === 'room'
            ? row.data.status !== 'playing' || row.data.game?.status[player] !== 'playing'
            : false);
      if (unavailable)
        throw new AppError('reaction_unavailable', 'Реакции доступны во время партии.', 409);
      try {
        state = addPoolReaction(state, player, input.emoji, input.requestId, now);
      } catch (error) {
        const code = error instanceof Error ? error.message : 'reaction_invalid';
        throw new AppError(
          code,
          code === 'reaction_turn_limit'
            ? 'Можно отправить две реакции за ход.'
            : code === 'reaction_cooldown'
              ? 'Подожди три секунды между реакциями.'
              : 'Неизвестная реакция.',
          code === 'reaction_invalid' ? 400 : 429,
        );
      }
      await client.query(
        'insert into bar_card_reactions(kind,match_id,state) values($1,$2,$3) on conflict(kind,match_id) do update set state=excluded.state',
        [kind, id, JSON.stringify(state)],
      );
      await client.query(
        'insert into bar_card_reaction_receipts(kind,match_id,request_id,user_id,emoji) values($1,$2,$3,$4,$5)',
        [kind, id, input.requestId, user, input.emoji],
      );
    }
    return { player, state: { ...state, serverNow: now } };
  });
}
