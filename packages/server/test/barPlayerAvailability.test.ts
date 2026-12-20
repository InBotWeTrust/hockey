import Fastify, { type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { createTestPool, hasIntegrationEnv, resetDatabase } from './helpers/testDb.js';
import { applyMigrations } from '../src/db/migrations.js';
import { durakRoutes } from '../src/bar/durakRoutes.js';
import { barGameRoutes } from '../src/bar/games/routes.js';

describe.skipIf(!hasIntegrationEnv)('consistent available opponents across bar games', () => {
  let pool: Pool, app: ReturnType<typeof Fastify>;
  const self = randomUUID(),
    busy = randomUUID(),
    free = randomUUID();
  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, fileURLToPath(new URL('../db/migrations', import.meta.url)));
    app = Fastify();
    app.decorate('pg', pool);
    app.decorate('authenticate', async (req: FastifyRequest) => {
      req.user = { id: self };
    });
    await app.register(durakRoutes, { backgroundTicksEnabled: false });
    await app.register(barGameRoutes, { backgroundTicksEnabled: false });
  }, 60000);
  beforeEach(async () => {
    await pool.query('truncate users cascade');
    await pool.query(
      "insert into users(id,display_name,timezone,amateur_onboarding_completed,last_seen_at) values($1,'Viewer','UTC',true,now()),($2,'Online busy','UTC',true,now()),($3,'Online free','UTC',true,now()-interval '10 seconds')",
      [self, busy, free],
    );
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });
  async function players(path: string) {
    const res = await app.inject(path);
    expect(res.statusCode).toBe(200);
    return res.json() as Array<{ userId: string; busy: boolean; displayName: string; lastSeenAt: string | null }>;
  }
  async function assertBoth(expected: string[], q = '', occupied: string[] = []) {
    const paths = ['/bar/cards/players', '/bar/games/players'];
    const lists = await Promise.all(paths.map((p) => players(`${p}?q=${encodeURIComponent(q)}`)));
    expect(lists[0]).toEqual(lists[1]);
    for (const list of lists) {
      expect(list.map((p) => p.userId)).toEqual(expected);
      expect(list.map((p) => p.busy)).toEqual(expected.map(id => occupied.includes(id)));
    }
  }
  it('returns the same free online players and supports both quick pick and name search', async () => {
    await assertBoth([busy, free]);
    await assertBoth([free], 'free');
    const list = await players('/bar/cards/players');
    expect(list.every((p) => p.lastSeenAt !== null)).toBe(true);
  });
  it.each([
    'bar game against NPC',
    'bar game as second player',
    'online cards',
    'card room',
    'local card lease',
    'server Maria game',
  ])('marks a player busy in %s in both pickers', async (source) => {
    if (source.startsWith('bar game'))
      await pool.query(
        "insert into bar_game_matches(id,kind,player_a,player_b,character,data) values($1,'billiards',$2,$3,$4,$5)",
        [
          randomUUID(),
          source === 'bar game as second player' ? self : busy,
          source === 'bar game as second player' ? busy : null,
          source === 'bar game as second player' ? null : 'veronika',
          JSON.stringify({
            rulesClock: { pausedAt: Date.now(), elapsed: 0 },
            runtime: { computer: true },
          }),
        ],
      );
    else if (source === 'online cards')
      await pool.query(
        "insert into bar_card_matches(id,player_a,player_b,state) values($1,$2,$3,'{}')",
        [randomUUID(), self, busy],
      );
    else if (source === 'card room') {
      const room = randomUUID();
      await pool.query("insert into bar_card_rooms(id,data) values($1,'{}')", [room]);
      await pool.query('insert into bar_card_room_players(user_id,room_id) values($1,$2)', [
        busy,
        room,
      ]);
    } else if (source === 'local card lease')
      await pool.query(
        "insert into bar_local_card_sessions(user_id,session_id,expires_at) values($1,$2,now()+interval '2 minutes')",
        [busy, randomUUID()],
      );
    else
      await pool.query("insert into bar_maria_matches(id,user_id,state) values($1,$2,'{}')", [
        randomUUID(),
        busy,
      ]);
    await assertBoth([busy, free], '', [busy]);
    await assertBoth([busy], 'busy', [busy]);
  });
  it('includes completed games and expired local sessions, keeping both pickers identical', async () => {
    await pool.query(
      "insert into bar_game_matches(id,kind,player_a,character,data,ended_at) values($1,'billiards',$2,'veronika','{}',now())",
      [randomUUID(), busy],
    );
    await pool.query(
      "insert into bar_card_matches(id,player_a,player_b,state,ended_at) values($1,$2,$3,'{}',now())",
      [randomUUID(), self, busy],
    );
    await pool.query(
      "insert into bar_maria_matches(id,user_id,state,ended_at) values($1,$2,'{}',now())",
      [randomUUID(), busy],
    );
    await pool.query(
      "insert into bar_local_card_sessions(user_id,session_id,expires_at) values($1,$2,now()-interval '1 second')",
      [busy, randomUUID()],
    );
    await assertBoth([busy, free]);
  });
  it('excludes blocked and service accounts in both lists', async () => {
    await pool.query('update users set blocked_at=now() where id=$1', [busy]);
    await pool.query("update users set account_kind='official' where id=$1", [free]);
    await assertBoth([]);
  });
});
