import type { PoolClient } from 'pg';
export type CardReactionKind = 'online' | 'maria' | 'room';
/** Called at every authoritative turn transition, including timeout/bot loops. */
export async function resetCardReactions(client: PoolClient, kind: CardReactionKind, id: string) {
  await client.query(
    `update bar_card_reactions set state=jsonb_set(jsonb_set(state,'{used}',
    (select jsonb_agg(0) from jsonb_array_elements(state->'used'))),'{sequence}',to_jsonb((state->>'sequence')::int+1))
    where kind=$1 and match_id=$2`,
    [kind, id],
  );
}
