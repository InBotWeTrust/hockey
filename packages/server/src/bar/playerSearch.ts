import type { Pool, PoolClient } from 'pg';

/** Shared occupancy rules for quick pick and name search in every bar game. */
export async function searchBarPlayers(
  db: Pool | PoolClient,
  userId: string,
  query: string,
  now = new Date(),
) {
  const { rows } = await db.query<{
    id: string;
    display_name: string;
    avatar_url: string | null;
    last_seen_at: Date | null;
    busy: boolean;
  }>(
    `select id,display_name,avatar_url,last_seen_at,
       (exists(select 1 from bar_game_matches m
         where m.ended_at is null and (m.player_a=candidate.id or m.player_b=candidate.id))
       or exists(select 1 from bar_card_room_players p where p.user_id=candidate.id)
       or exists(select 1 from bar_card_matches m
         where m.ended_at is null and (m.player_a=candidate.id or m.player_b=candidate.id))
       or exists(select 1 from bar_local_card_sessions l
         where l.user_id=candidate.id and l.expires_at>$3)
       or exists(select 1 from bar_maria_matches m
         where m.user_id=candidate.id and m.ended_at is null)) as busy
     from (
       select id,display_name,avatar_url,last_seen_at from users
       where id<>$1 and account_kind='player' and blocked_at is null
         and ($2='' or display_name ilike '%'||$2||'%')
       order by last_seen_at desc nulls last,display_name,id limit 20
     ) candidate
     order by last_seen_at desc nulls last,display_name,id`,
    [userId, query, now],
  );
  return rows.map((row) => ({
    userId: row.id,
    busy: row.busy,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    lastSeenAt: row.last_seen_at?.toISOString() ?? null,
  }));
}
