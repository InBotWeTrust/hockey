import * as party from './durakParty.js';
import { roomHistory } from './durakHistory.js';
import {installInactiveBarAchievementSchema} from './achievementTestSchema.js';
import { installBarInviteSchema } from './inviteChatTestSchema.js';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  releaseRestrictedWaitingRoom,
  createParty,
  joinParty,
  inspectParty,
  joinCardRoom,
  readCardRoom,
  commandCardRoom,
  inviteToRoom,
  inviteCardsFromProfile,
} from './durakRooms.js';
import { cardLobby, inviteCards, respondCards } from './durakService.js';
const url = process.env.TEST_CARD_DATABASE_URL;
(url ? describe : describe.skip)('isolated card rooms', () => {
  let pool: Pool;
  const users = Array.from({ length: 8 }, () => randomUUID());
  const schema = `rooms_${Date.now()}`;
  beforeAll(async () => {
    const parsed = new URL(url!);
    if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/durak_test')
      throw new Error('Dedicated DB required');
    const setup = new Pool({ connectionString: url });
    await setup.query(`create schema ${schema}`);
    await setup.end();
    pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await pool.query(
      "create table users(id uuid primary key,display_name text,avatar_url text,account_kind text default 'player',blocked_at timestamptz)",
    );
    for (const file of ['196_online_durak.sql', '197_durak_tables.sql'])
      await pool.query(
        await readFile(new URL(`../../db/migrations/${file}`, import.meta.url), 'utf8'),
      );
    await pool.query(
      await readFile(new URL('../../db/migrations/197_durak_tables.sql', import.meta.url), 'utf8'),
    );
    await installBarInviteSchema(pool);
    await installInactiveBarAchievementSchema(pool);
    await pool.query('alter table users add column timezone text');
    for (const migration of ['229_bar_visitor_card.sql', '235_bar_visitor_limits.sql'])
      await pool.query(
        await readFile(new URL('../../db/migrations/' + migration, import.meta.url), 'utf8'),
      );
    for (const id of users)
      await pool.query('insert into users(id,display_name) values($1,$2)', [id, id]);
  });
  afterAll(async () => {
    if (pool) {
      await pool.query(`drop schema ${schema} cascade`);
      await pool.end();
    }
  });
  afterEach(async () => {
    await pool.query('truncate bar_visitor_accounts,bar_visitor_receipts');
    await pool.query('truncate messages,chat_members,chats cascade');
    await pool.query(
      'truncate bar_card_invites,bar_card_room_players,bar_card_rooms,bar_card_queue,bar_card_matches',
    );
  });
  const [host, guest, third] = users as [string, string, string, ...string[]];
  const due = async (id: string) =>
    pool.query(
      `update bar_card_rooms set data=jsonb_set(data,'{countdownAt}',to_jsonb((extract(epoch from now())*1000-1)::bigint)) where id=$1`,
      [id],
    );
  it('keeps early guest consent through public and personal joins and starts only on host action', async () => {
    const { roomId: id } = await createParty(pool, host, 5);
    await joinParty(pool, guest, id);
    const ready = await commandCardRoom(pool, guest, id, 1, { type: 'ready' });
    expect(ready).toMatchObject({ status: 'waiting', ready: [guest], countdownAt: null, readyUntil: null });
    await joinParty(pool, third, id);
    const fourth = users[3]!;
    const invite = await inviteToRoom(pool, host, id, fourth);
    await respondCards(pool, fourth, invite.id, 'accept');
    const before = await readCardRoom(pool, host, id);
    expect(before.ready).toEqual([guest]);
    await expect(commandCardRoom(pool, host, id, before.revision, { type: 'start' }))
      .rejects.toMatchObject({ code: 'card_consent' });
    await Promise.all([third, fourth].map(player =>
      commandCardRoom(pool, player, id, before.revision, { type: 'ready' })));
    const all = await readCardRoom(pool, host, id);
    expect(all.ready.sort()).toEqual([guest, third, fourth].sort());
    expect(all.status).toBe('waiting');
    expect(all.countdownAt).toBeNull();
    await expect(commandCardRoom(pool, guest, id, all.revision, { type: 'start' }))
      .rejects.toMatchObject({ statusCode: 403 });
    const countdown = await commandCardRoom(pool, host, id, all.revision, { type: 'start' });
    expect(countdown.status).toBe('countdown');
    await due(id);
    expect((await readCardRoom(pool, third, id)).game?.hand).toHaveLength(6);
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
  });
  it.each(['manual', 'random', 'fill'] as const)('checks all seats before the first character (%s)', async mode => {
    const { roomId: id } = await createParty(pool, host, 5);
    await joinParty(pool, guest, id);
    await joinParty(pool, third, id);
    await commandCardRoom(pool, guest, id, 2, { type: 'ready' });
    const ready = await commandCardRoom(pool, third, id, 3, { type: 'ready' });
    const limited = mode === 'manual' ? [guest] : mode === 'random' ? [host] : [guest, third];
    for (const player of limited) {
      await pool.query(
        `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used,expires_at)
         values($1,now(),'UTC',now()+interval '1 day',$2,$3)`,
        [player, player === third ? { maria: 5 } : { oleg: 2 },
          player === third ? new Date(Date.now() + 86400000) : null],
      );
    }
    await expect(commandCardRoom(pool, host, id, ready.revision,
      mode === 'fill' ? { type: 'fill' } : { type: 'bot', character: mode === 'manual' ? 'maria' : 'random' },
    )).rejects.toMatchObject({
      code: 'card_character_limit', statusCode: 409, details: { limitedPlayerIds: limited.sort() },
    });
    const after = await readCardRoom(pool, host, id);
    expect(after).toMatchObject({
      revision: ready.revision, seats: ready.seats, free: 2, cost: 0, ready: [guest, third], status: 'waiting',
    });
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    if (mode === 'manual') {
      const removed = await commandCardRoom(pool, host, id, after.revision, { type: 'remove', seat: guest });
      const paid = await commandCardRoom(pool, host, id, removed.revision, { type: 'bot', character: 'maria' });
      expect(paid).toMatchObject({ cost: 1, ready: [] });
    } else {
      const start = await commandCardRoom(pool, host, id, after.revision, { type: 'start' });
      expect(start.status).toBe('countdown');
      await due(id);
      expect((await readCardRoom(pool, guest, id)).status).toBe('playing');
    }
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
  });
  it('invalidates free consent including late clicks only when a character makes play paid', async () => {
    const { roomId: id } = await createParty(pool, host, 5);
    await joinParty(pool, guest, id);
    await joinParty(pool, third, id);
    const free = await commandCardRoom(pool, guest, id, 2, { type: 'ready' });
    const paid = await commandCardRoom(pool, host, id, free.revision, { type: 'bot', character: 'maria' });
    expect(paid.ready).toEqual([]);
    expect((await commandCardRoom(pool, third, id, free.revision, { type: 'ready' })).ready).toEqual([]);
    const first = await commandCardRoom(pool, guest, id, paid.revision, { type: 'ready' });
    const filled = await commandCardRoom(pool, host, id, first.revision, { type: 'fill' });
    expect(filled.ready).toEqual([guest]);
    const closed = await commandCardRoom(pool, host, id, filled.revision, { type: 'open', open: false });
    expect(closed.ready).toEqual([guest]);
    const all = await commandCardRoom(pool, third, id, closed.revision, { type: 'ready' });
    const countdown = await commandCardRoom(pool, host, id, all.revision, { type: 'start' });
    expect(countdown.status).toBe('countdown');
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    await due(id);
    expect((await readCardRoom(pool, host, id)).status).toBe('playing');
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(3);
  });
  it.each(['online', 'mixed', 'solo'] as const)('deals an incomplete %s table after human consent', async mode => {
    const { roomId: id } = await createParty(pool, host, 4);
    if (mode !== 'online') await commandCardRoom(pool, host, id, 0, { type: 'bot', character: 'maria' });
    if (mode === 'mixed') await joinParty(pool, guest, id);
    if (mode === 'online') {
      const invite = await inviteToRoom(pool, host, id, guest);
      expect(await inspectParty(pool, guest, id)).toMatchObject({ personalInviteId: invite.id, cost: 0 });
      await respondCards(pool, guest, invite.id, 'accept');
    }
    const waiting = await readCardRoom(pool, host, id);
    expect(waiting.status).toBe('waiting');
    const proposed = await commandCardRoom(pool, host, id, waiting.revision, { type: 'propose' });
    if (mode !== 'solo') {
      expect(proposed.status).toBe('confirming');
      expect(proposed.ready).toEqual([host]);
      expect((await commandCardRoom(pool, guest, id, proposed.revision, { type: 'ready' })).status).toBe('countdown');
    } else expect(proposed.status).toBe('countdown');
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    await due(id);
    const started = await readCardRoom(pool, host, id);
    expect(started.status).toBe('playing');
    expect(started.game?.hand).toHaveLength(6);
    expect(started.capacity).toBe(mode === 'mixed' ? 3 : 2);
    if (mode !== 'solo') expect((await readCardRoom(pool, guest, id)).game?.hand).toHaveLength(6);
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount)
      .toBe(mode === 'online' ? 0 : mode === 'solo' ? 1 : 2);
  });
  it('hands a restricted host seat to another human or closes a bot-only room', async () => {
    const { roomId: id } = await createParty(pool, host, 3);
    await commandCardRoom(pool, host, id, 0, { type: 'bot', character: 'oleg' });
    await joinParty(pool, guest, id);
    const client = await pool.connect();
    try {
      await releaseRestrictedWaitingRoom(client, host, Date.now());
      expect((await readCardRoom(pool, guest, id)).owner).toBe(guest);
      await releaseRestrictedWaitingRoom(client, guest, Date.now());
      expect((await inspectParty(pool, host, id)).status).toBe('ended');
    } finally {
      client.release();
    }
  });
  it('shows the price after a personal replacement and only admits without attempts when the final bot leaves', async () => {
    const { roomId: id } = await createParty(pool, host, 3);
    await commandCardRoom(pool, host, id, 0, { type: 'fill' });
    const firstBot = (await readCardRoom(pool, host, id)).seats[1]!.userId;
    const secondBot = (await readCardRoom(pool, host, id)).seats[2]!.userId;
    const invitation = await inviteToRoom(pool, host, id, guest, firstBot);
    await pool.query(
      `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used) values($1,now(),'UTC',now()+interval '1 day','{"maria":2}')`,
      [guest],
    );
    expect((await cardLobby(pool, guest)).invites[0].cost).toBe(1);
    await expect(respondCards(pool, guest, invitation.id, 'accept')).rejects.toMatchObject({
      code: 'bar_game_limit',
    });
    await commandCardRoom(pool, host, id, 2, { type: 'remove', seat: secondBot });
    expect((await inspectParty(pool, guest, id)).cost).toBe(0);
    expect((await cardLobby(pool, guest)).invites[0].cost).toBe(0);
    expect((await inspectParty(pool, third, id)).cost).toBe(1);
    await respondCards(pool, guest, invitation.id, 'accept');
    expect((await readCardRoom(pool, guest, id)).cost).toBe(0);
  });
  it('keeps the selected capacity when editing during countdown', async () => {
    const { roomId: id } = await createParty(pool, host, 6);
    await commandCardRoom(pool, host, id, 0, { type: 'bot', character: 'oleg' });
    const countdown = await commandCardRoom(pool, host, id, 1, { type: 'propose' });
    const editing = await commandCardRoom(pool, host, id, countdown.revision, { type: 'edit' });
    expect(editing.free).toBe(4);
    expect(editing.capacity).toBe(6);
  });
  it('reserves only the addressed bot, restores on refusal or expiry and guards public seats', async () => {
    const { roomId: id } = await createParty(pool, host, 3);
    const add = await commandCardRoom(pool, host, id, 0, { type: 'bot', character: 'oleg' });
    await expect(
      commandCardRoom(pool, third, id, add.revision, { type: 'fill' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    const invite = await inviteToRoom(pool, host, id, guest, 'bot:oleg');
    expect((await readCardRoom(pool, host, id)).invitations[0]).toMatchObject({ replace: 'bot:oleg' });
    expect(await inspectParty(pool, guest, id)).toMatchObject({ personalInviteId: invite.id, replaces: 'Олег' });
    expect(await inspectParty(pool, third, id)).not.toHaveProperty('personalInviteId');
    expect(await inspectParty(pool, third, id)).not.toHaveProperty('replaces');
    await expect(respondCards(pool, third, invite.id, 'accept')).rejects.toMatchObject({
      statusCode: 404,
    });
    await joinParty(pool, third, id);
    await expect(joinParty(pool, users[3]!, id)).rejects.toMatchObject({ statusCode: 409 });
    await respondCards(pool, guest, invite.id, 'decline');
    expect((await readCardRoom(pool, host, id)).seats[1]?.character).toBe('oleg');
    const again = await inviteToRoom(pool, host, id, guest, 'bot:oleg');
    await pool.query(
      "update bar_card_invites set expires_at=now()-interval '1 second' where id=$1",
      [again.id],
    );
    expect((await readCardRoom(pool, host, id)).pending).toHaveLength(0);
    const last = await inviteToRoom(pool, host, id, guest, 'bot:oleg');
    await respondCards(pool, guest, last.id, 'accept');
    expect((await readCardRoom(pool, host, id)).seats.map((s) => s.userId)).toEqual([
      host,
      guest,
      third,
    ]);
  });
  it('serializes the final seat, reopens on departure, blocks kicked players and closed links', async () => {
    const { roomId: id } = await createParty(pool, host, 2);
    const results = await Promise.allSettled([
      joinParty(pool, guest, id),
      joinParty(pool, third, id),
    ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const full = await readCardRoom(pool, host, id);
    expect((await inspectParty(pool, guest, id)).free).toBe(0);
    const winner = full.seats[1]!.userId;
    await expect(
      commandCardRoom(pool, winner, id, full.revision, { type: 'fill' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await commandCardRoom(pool, winner, id, full.revision, { type: 'leave' });
    expect((await inspectParty(pool, third, id)).free).toBe(1);
    await joinParty(pool, winner, id);
    const removed = await commandCardRoom(
      pool,
      host,
      id,
      (await readCardRoom(pool, host, id)).revision,
      { type: 'remove', seat: winner },
    );
    await expect(joinParty(pool, winner, id)).rejects.toMatchObject({ statusCode: 403 });
    await commandCardRoom(pool, host, id, removed.revision, { type: 'open', open: false });
    await expect(joinParty(pool, users[4]!, id)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('rejects exhausted visitors on link entry without taking the seat, permits pure online', async () => {
    const { roomId: id } = await createParty(pool, host, 4);
    await commandCardRoom(pool, host, id, 0, { type: 'bot', character: 'daria' });
    await pool.query(
      `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used,expires_at)
      values($1,now(),'UTC',now()+interval '1 day','{"oleg":2}',null),
        ($2,now(),'UTC',now()+interval '1 day','{"maria":5}',now()+interval '7 days')`,
      [guest, third],
    );
    for (const user of [guest, third])
      await expect(joinParty(pool, user, id)).rejects.toMatchObject({
        code: 'bar_game_limit',
        statusCode: 429,
      });
    expect((await inspectParty(pool, guest, id)).free).toBe(2);
    expect((await pool.query('select * from bar_card_room_players')).rowCount).toBe(1);
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    await joinParty(pool, users[3]!, id);
    await commandCardRoom(pool, host, id, 2, { type: 'remove', seat: 'bot:daria' });
    await joinParty(pool, guest, id);
    expect((await inspectParty(pool, guest, id)).member).toBe(true);
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
  });
  it('deals one shared seating order and keeps hands and turns tied to the assigned seats', async () => {
    const { roomId: id } = await createParty(pool, host, 3);
    await joinParty(pool, guest, id);
    await joinParty(pool, third, id);
    let room = await commandCardRoom(pool, host, id, 2, { type: 'propose' });
    for (const player of [guest, third])
      room = await commandCardRoom(pool, player, id, room.revision, { type: 'ready' });
    const shuffle = party.shuffleSeats;
    const spy = vi.spyOn(party, 'shuffleSeats').mockImplementation(seats => shuffle(seats, () => 0));
    try {
      await due(id);
      const order = [guest, third, host];
      const views = await Promise.all(order.map(player => readCardRoom(pool, player, id)));
      for (const [index, view] of views.entries()) {
        expect(view.owner).toBe(host);
        expect(view.seats.map(s => s.userId)).toEqual(order);
        expect(view.game!.player).toBe(index);
      }
      expect(new Set(views.flatMap(v => v.game!.hand.map(c => c.id))).size).toBe(18);
      const turn = views[0]!.game!.turn;
      const actor = views[turn]!;
      const action = actor.game!.actions.find(a => a.type === 'play')!;
      await commandCardRoom(pool, order[turn]!, id, actor.revision, { type: 'move', action });
      const back = await readCardRoom(pool, host, id);
      expect(back.seats.map(s => s.userId)).toEqual(order);
      expect(back.seats[turn]!.count).toBe(5);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
  it('charges once per human at deal and rolls back everyone when one has no games', async () => {
    const { roomId: id } = await createParty(pool, host, 4);
    await joinParty(pool, guest, id);
    let room = await commandCardRoom(pool, host, id, 1, { type: 'fill' });
    expect(room.cost).toBe(1);
    const ready = async () => {
      room = await commandCardRoom(pool, host, id, room.revision, { type: 'propose' });
      room = await commandCardRoom(pool, guest, id, room.revision, { type: 'ready' });
      expect(room.status).toBe('countdown');
      expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
      await due(id);
    };
    await ready();
    const last = [host, guest].sort()[1]!;
    await pool.query(
      `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used) values($1,now(),'UTC',now()+interval '1 day','{"maria":2}')`,
      [last],
    );
    room = await readCardRoom(pool, host, id);
    expect(room.status).toBe('waiting');
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    expect(room.failure).toBe('Закончились попытки на игры с персонажами\n' + last);
    await ready();
    await pool.query(
      `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used) values($1,now(),'UTC',now()+interval '1 day','{"maria":2}')`,
      [last === host ? guest : host],
    );
    room = await readCardRoom(pool, guest, id);
    expect(room.failure).toBe('Закончились попытки на игры с персонажами\n' + [host, guest].join(', '));
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(0);
    await pool.query('truncate bar_visitor_accounts');
    await ready();
    const views = await Promise.all([readCardRoom(pool, host, id), readCardRoom(pool, guest, id)]);
    expect(views[0]!.failure).toBeUndefined();
    expect(views[0]!.game?.hand).toHaveLength(6);
    expect(views[0]!.game).not.toHaveProperty('hands');
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(2);
    await expect(joinParty(pool, third, id)).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      commandCardRoom(pool, host, id, views[0]!.revision, { type: 'fill' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
  it('excludes group finishes and counts legacy and private pairs once', async () => {
    const insert = async (seats: string[], status: string[]) => {
      const id = randomUUID();
      await pool.query('insert into bar_card_rooms(id,data,ended_at) values($1,$2,now())', [
        id,
        { seats, status: 'ended', game: { phase: 'ended', status } },
      ]);
      return id;
    };
    const id = await insert([host, guest, third], ['won', 'won', 'lost']);
    await insert([guest, host], ['lost', 'won']);
    await pool.query(
      'insert into bar_card_matches(id,player_a,player_b,state,ended_at) values($1,$2,$3,$4,now())',
      [randomUUID(), guest, host, { result: 0 }],
    );
    expect(await roomHistory(pool, host, id, guest)).toMatchObject({
      wins: 1,
      losses: 1,
      draws: 0,
    });
    await expect(roomHistory(pool, users[5]!, id, guest)).rejects.toMatchObject({
      statusCode: 404,
    });
    await pool.query(
      'create table bar_computer_card_history(user_id uuid,character_id text,result text,ended_at timestamptz)',
    );
    const soloId = await insert([host, 'bot:timofey'], ['lost', 'won']);
    expect(await roomHistory(pool, host, soloId, 'bot:timofey')).toMatchObject({
      wins: 0,
      losses: 1,
    });
  });
  it.each(['host', 'guest', 'both', 'online'] as const)('checks rematch attempts before inviting anyone (%s)', async (mode) => {
    const { roomId: id } = await createParty(pool, host, 3);
    await joinParty(pool, guest, id);
    if (mode === 'online') await joinParty(pool, third, id);
    else await commandCardRoom(pool, host, id, 1, { type: 'fill' });
    let room = await commandCardRoom(pool, host, id, 2, { type: 'propose' });
    room = await commandCardRoom(pool, guest, id, room.revision, { type: 'ready' });
    if (mode === 'online')
      room = await commandCardRoom(pool, third, id, room.revision, { type: 'ready' });
    await due(id);
    room = await readCardRoom(pool, host, id);
    for (const player of [guest, host])
      room = await commandCardRoom(pool, player, id, room.revision, { type: 'leave' });
    expect(room.status).toBe('ended');
    const limited = mode === 'host' ? host : guest;
    await pool.query(
      `insert into bar_visitor_accounts(user_id,day_started_at,day_timezone,reset_at,games_used)
       values($1,now(),'UTC',now()+interval '1 day','{"maria":2}')
       on conflict (user_id) do update set games_used=excluded.games_used`,
      [limited],
    );
    if (mode === 'both')
      await pool.query(`update bar_visitor_accounts set games_used='{"maria":2}' where user_id=$1`, [host]);
    if (mode !== 'online') {
      await expect(createParty(pool, host, 3, id)).rejects.toMatchObject({
        code: mode === 'host' ? 'bar_game_limit' : 'card_rematch_limit',
        details: { limitedPlayerIds: mode === 'both' ? [host, guest].sort() : [limited] },
      });
      expect((await pool.query('select id from bar_card_rooms')).rowCount).toBe(1);
      expect((await pool.query('select id from bar_card_invites')).rowCount).toBe(0);
      expect((await pool.query('select id from messages')).rowCount).toBe(0);
      expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(2);
    }
    if (mode === 'guest')
      await pool.query("update bar_visitor_accounts set games_used='{}' where user_id=$1", [guest]);
    const repeat = mode === 'online' || mode === 'guest';
    const next = await createParty(pool, host, 3, id, repeat);
    expect(next.roomId).not.toBe(id);
    expect(await createParty(pool, host, 3, id, repeat)).toEqual(next);
    const expected = { online: 2, guest: 1, host: 0, both: 0 };
    expect((await pool.query('select id from bar_card_invites')).rowCount).toBe(expected[mode]);
    expect((await pool.query('select * from bar_visitor_receipts')).rowCount).toBe(mode === 'online' ? 0 : 2);
  });
  it('pauses solo, preserves time, transfers and returns control without surrender', async () => {
    const { roomId: id } = await createParty(pool, host, 3);
    await commandCardRoom(pool, host, id, 0, { type: 'fill' });
    await commandCardRoom(pool, host, id, 1, { type: 'propose' });
    await due(id);
    let room = await readCardRoom(pool, host, id);
    const left = room.game!.deadline! - room.serverNow;
    room = await commandCardRoom(pool, host, id, room.revision, { type: 'stats', paused: true });
    expect(room.game?.deadline).toBeNull();
    expect((await readCardRoom(pool, host, id)).revision).toBe(room.revision);
    room = await commandCardRoom(pool, host, id, room.revision, { type: 'stats', paused: false });
    expect(Math.abs(room.game!.deadline! - room.serverNow - left)).toBeLessThan(500);
    await pool.query(
      `update bar_card_rooms set data=jsonb_set(jsonb_set(data,'{seen}',$2),'{deadline}','1') where id=$1`,
      [id, { [host]: Date.now() - 61000 }],
    );
    const back = await readCardRoom(pool, host, id);
    expect(back.seats[back.game!.player]).toMatchObject({ computer: false, status: 'playing' });
    expect(back.revision).toBeGreaterThan(room.revision);
    room = await commandCardRoom(pool, host, id, back.revision, { type: 'leave' });
    expect(room.game!.result).toBe('left');
    room = await commandCardRoom(pool, host, id, room.revision, { type: 'fast' });
    for (let i = 0; i < 5 && room.status !== 'ended'; i++)
      room = await readCardRoom(pool, host, id);
    expect(room.status).toBe('ended');
    expect(room.seats.map((s) => s.place).sort()).toEqual([1, 2, 3]);
    const replay = await createParty(pool, host, 3, id);
    expect((await readCardRoom(pool, host, replay.roomId)).seats.map((s) => s.userId).sort()).toEqual(
      room.seats.map((s) => s.userId).sort(),
    );
    expect(await createParty(pool, host, 3, id)).toEqual(replay);
  });
  it('groups only the same format, fixes deadline and allows free departure', async () => {
    const a = await joinCardRoom(pool, users[0]!, 5);
    const b = await joinCardRoom(pool, users[1]!, 5);
    const c = await joinCardRoom(pool, users[2]!, 3);
    expect(b.roomId).toBe(a.roomId);
    expect(c.roomId).not.toBe(a.roomId);
    const room = await readCardRoom(pool, users[0]!, a.roomId);
    expect(room.seats).toHaveLength(2);
    expect(room.searchUntil!-room.serverNow).toBeGreaterThan(119000);
    expect(room.searchUntil!-room.serverNow).toBeLessThanOrEqual(120000);
    expect((await joinCardRoom(pool, users[0]!, 5)).roomId).toBe(a.roomId);
    expect((await readCardRoom(pool, users[0]!, a.roomId)).searchUntil).toBe(room.searchUntil);
    await expect(inviteCards(pool, users[3]!, users[0]!)).rejects.toMatchObject({
      statusCode: 409,
    });
    await commandCardRoom(pool, users[0]!, a.roomId, room.revision, { type: 'leave' });
    expect((await readCardRoom(pool, users[1]!, a.roomId)).owner).toBe(users[1]);
    const other = await readCardRoom(pool, users[2]!, c.roomId);
    await commandCardRoom(pool, users[2]!, c.roomId, other.revision, { type: 'leave' });
  });
  it('matches any selected format and fixes the first compatible table', async () => {
    const four = await joinCardRoom(pool, users[0]!, 4);
    const flexible = await joinCardRoom(pool, users[1]!, [2, 4, 6]);
    expect(flexible.roomId).toBe(four.roomId);
    expect((await readCardRoom(pool, users[1]!, four.roomId)).capacity).toBe(4);
    const other = await joinCardRoom(pool, users[2]!, [2, 6]);
    expect(other.roomId).not.toBe(four.roomId);
    const deadline = (await readCardRoom(pool, users[2]!, other.roomId)).searchUntil;
    const two = await joinCardRoom(pool, users[3]!, 2);
    expect(two.roomId).toBe(other.roomId);
    const ready = await readCardRoom(pool, users[2]!, other.roomId);
    expect(ready.capacity).toBe(2);
    expect(ready.status).toBe('confirming');
    expect(deadline).toBeGreaterThan(ready.serverNow);
    await expect(joinCardRoom(pool, users[4]!, [])).rejects.toMatchObject({ statusCode: 400 });
  });
  it('merges flexible searches but keeps the capacity promised by an invitation', async () => {
    const first = (await joinCardRoom(pool, users[0]!, [2, 4])).roomId;
    let room = await readCardRoom(pool, users[0]!, first);
    await commandCardRoom(pool, users[0]!, first, room.revision, { type: 'pause' });
    const second = (await joinCardRoom(pool, users[1]!, [2, 6])).roomId;
    room = await readCardRoom(pool, users[0]!, first);
    await commandCardRoom(pool, users[0]!, first, room.revision, { type: 'renew' });
    const merged = await readCardRoom(pool, users[1]!, second);
    expect(merged.id).toBe(first);
    expect(merged.capacity).toBe(2);
    expect(merged.status).toBe('confirming');
    const reserved = (await joinCardRoom(pool, users[2]!, [2, 6])).roomId;
    await inviteToRoom(pool, users[2]!, reserved, users[3]!);
    expect((await readCardRoom(pool, users[2]!, reserved)).formats).toEqual([6]);
    expect((await joinCardRoom(pool, users[4]!, 2)).roomId).not.toBe(reserved);
  });
  it('requires unanimous smaller-game consent and cancels countdown on departure', async () => {
    const roomId = (await joinCardRoom(pool, users[3]!, 5)).roomId;
    await joinCardRoom(pool, users[4]!, 5);
    await pool.query(
      "update bar_card_rooms set data=jsonb_set(data,'{searchUntil}','0') where id=$1",
      [roomId],
    );
    let room = await readCardRoom(pool, users[3]!, roomId);
    room = await commandCardRoom(pool, users[3]!, roomId, room.revision, { type: 'propose' });
    expect(room.status).toBe('confirming');
    room = await commandCardRoom(pool, users[4]!, roomId, room.revision, { type: 'ready' });
    expect(room.status).toBe('countdown');
    expect(room.countdownAt! - room.serverNow).toBeLessThanOrEqual(5000);
    await commandCardRoom(pool, users[4]!, roomId, room.revision, { type: 'leave' });
    room = await readCardRoom(pool, users[3]!, roomId);
    expect(room.status).toBe('ended');
    expect(room.countdownAt).toBeNull();
    await commandCardRoom(pool, users[3]!, roomId, room.revision, { type: 'leave' });
  });
  it('starts once under concurrent joins, hides hands and rejects strangers', async () => {
    const results = await Promise.all([
      joinCardRoom(pool, users[5]!, 2),
      joinCardRoom(pool, users[6]!, 2),
    ]);
    expect(results[0]!.roomId).toBe(results[1]!.roomId);
    const id = results[0]!.roomId;
    let ready = await readCardRoom(pool, users[5]!, id);
    ready = await commandCardRoom(pool, users[5]!, id, ready.revision, { type: 'ready' });
    await commandCardRoom(pool, users[6]!, id, ready.revision, { type: 'ready' });
    await pool.query(
      "update bar_card_rooms set data=jsonb_set(data,'{countdownAt}',to_jsonb($2::bigint)) where id=$1",
      [id, Date.now() - 1],
    );
    const room = await readCardRoom(pool, users[5]!, id);
    expect(room.status).toBe('playing');
    expect(room.game!.hand).toHaveLength(6);
    expect(room.game).not.toHaveProperty('hands');
    expect(room.game).not.toHaveProperty('deck');
    await expect(readCardRoom(pool, users[7]!, id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(joinCardRoom(pool, users[5]!, 3)).rejects.toMatchObject({ statusCode: 409 });
    const ended = await commandCardRoom(pool, users[5]!, id, room.revision, { type: 'leave' });
    expect(ended.status).toBe('ended');
    const resultMessages=await pool.query("select metadata from messages where metadata->>'type'='bar_duel_result' and metadata->>'matchId'=$1",[id]);
    expect(resultMessages.rows).toMatchObject([{metadata:{kind:'cards',stars:0}}]);
  });
  it('room invitations reuse notification responses and reserve available seats', async () => {
    const id = (await joinCardRoom(pool, users[5]!, 3, false)).roomId;
    const invite = await inviteToRoom(pool, users[5]!, id, users[6]!);
    const deadline=(await pool.query('select expires_at from bar_card_invites where id=$1',[invite.id])).rows[0].expires_at;
    const snapshot=await readCardRoom(pool,users[5]!,id);
    expect(deadline.getTime()-snapshot.serverNow).toBeGreaterThan(299000);
    expect(deadline.getTime()-snapshot.serverNow).toBeLessThanOrEqual(300000);
    const result = await respondCards(pool, users[6]!, invite.id, 'accept');
    expect(result.roomId).toBe(id);
    expect((await respondCards(pool, users[6]!, invite.id, 'accept')).roomId).toBe(id);
    expect((await readCardRoom(pool, users[5]!, id)).seats).toHaveLength(2);
  });
  it('merges separately created searching tables and redirects existing members', async () => {
    const a = (await joinCardRoom(pool, users[0]!, 3, false)).roomId;
    const b = (await joinCardRoom(pool, users[1]!, 3, false)).roomId;
    let room = await readCardRoom(pool, users[0]!, a);
    await commandCardRoom(pool, users[0]!, a, room.revision, { type: 'renew' });
    room = await readCardRoom(pool, users[1]!, b);
    await commandCardRoom(pool, users[1]!, b, room.revision, { type: 'renew' });
    const latest = await readCardRoom(pool, users[1]!, b);
    expect(latest.id).toBe(a);
    expect(latest.seats).toHaveLength(2);
    expect((await joinCardRoom(pool, users[2]!, 3)).roomId).toBe(a);
    expect((await readCardRoom(pool, users[0]!, a)).status).toBe('confirming');
  });
  it('guards ownership, rejects illegal moves and makes stale retries harmless', async () => {
    const id = (await joinCardRoom(pool, users[0]!, 2)).roomId;
    await joinCardRoom(pool, users[1]!, 2);
    let readiness = await readCardRoom(pool, users[0]!, id);
    readiness = await commandCardRoom(pool, users[0]!, id, readiness.revision, { type: 'ready' });
    await commandCardRoom(pool, users[1]!, id, readiness.revision, { type: 'ready' });
    await pool.query(
      "update bar_card_rooms set data=jsonb_set(data,'{countdownAt}',to_jsonb($2::bigint)) where id=$1",
      [id, Date.now() - 1],
    );
    const room = await readCardRoom(pool, users[0]!, id);
    await expect(
      commandCardRoom(pool, users[0]!, id, room.revision, {
        type: 'move',
        action: { type: 'play', cardId: 'foreign' },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const actor = users[room.game!.turn]!;
    const own = await readCardRoom(pool, actor, id);
    const command = {
      type: 'move' as const,
      action: own.game!.actions.find((a) => a.type === 'play')!,
    };
    const next = await commandCardRoom(pool, actor, id, own.revision, command);
    const retry = await commandCardRoom(pool, actor, id, own.revision, command);
    expect(retry.revision).toBe(next.revision);
    expect(retry.game!.table).toHaveLength(1);
    expect(retry.game!.deadline).toBe(next.game!.deadline);
    const third = (await joinCardRoom(pool, users[2]!, 3, false)).roomId;
    await expect(inviteToRoom(pool, users[3]!, third, users[4]!)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(inviteToRoom(pool, users[2]!, third, actor)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
  it('fills six seats exactly once under simultaneous admission', async () => {
    const results = await Promise.all(users.slice(0, 6).map((user) => joinCardRoom(pool, user, 6)));
    expect(new Set(results.map((r) => r.roomId)).size).toBe(1);
    let room = await readCardRoom(pool, users[0]!, results[0]!.roomId);
    expect(room.status).toBe('confirming');
    for(const user of users.slice(0,6)) room=await commandCardRoom(pool,user,room.id,room.revision,{type:'ready'});
    expect(room.status).toBe('countdown');
    expect(room.seats).toHaveLength(6);
    expect(new Set(room.seats.map((s) => s.userId)).size).toBe(6);
    const overflow = await joinCardRoom(pool, users[6]!, 6);
    expect(overflow.roomId).not.toBe(room.id);
  });
  it('invites each participant to a private table from the profile without duplicate messages', async () => {
    const [owner,one,two,stranger]=users as [string,string,string,string,...string[]];
    const invitation=await inviteCardsFromProfile(pool,owner,one,4);
    expect((await inviteCardsFromProfile(pool,owner,one,4)).id).toBe(invitation.id);
    await inviteToRoom(pool,owner,invitation.roomId!,two);
    const cards=(await pool.query("select metadata from messages where metadata->>'type'='bar_game_invite' and metadata->>'status'='pending'")).rows;
    expect(cards).toHaveLength(2);
    expect(cards.every(r=>r.metadata.capacity===4 && r.metadata.roomId===invitation.roomId)).toBe(true);
    await expect(respondCards(pool,stranger,invitation.id,'accept')).rejects.toMatchObject({statusCode:404});
    await Promise.all([respondCards(pool,one,invitation.id,'accept'),respondCards(pool,one,invitation.id,'accept')]);
    expect((await pool.query("select metadata from messages where metadata->>'inviteId'=$1 and metadata->>'type'='bar_game_invite_status'",[invitation.id])).rows).toHaveLength(1);
  });
  it('rolls back the private table when the invited profile does not exist', async () => {
    const before=await pool.query('select id from bar_card_rooms');
    await expect(inviteCardsFromProfile(pool,users[0]!,randomUUID(),6)).rejects.toMatchObject({statusCode:404});
    expect((await pool.query('select id from bar_card_rooms')).rows).toEqual(before.rows);
  });

  it('preserves multiple sizes selected in a profile invitation', async () => {
    const first=await inviteCardsFromProfile(pool,users[0]!,users[1]!,[2,4,6]);
    const room=await readCardRoom(pool,users[0]!,first.roomId!);
    expect(room.formats).toEqual([2,4,6]);
    const message=(await pool.query("select metadata from messages where metadata->>'inviteId'=$1",[first.id])).rows[0];
    expect(message.metadata.capacities).toEqual([2,4,6]);
    expect((await inviteCardsFromProfile(pool,users[0]!,users[1]!,[2,4,6])).id).toBe(first.id);
    expect((await pool.query('select id from messages')).rows).toHaveLength(1);
    await inviteToRoom(pool,users[0]!,first.roomId!,users[2]!);
    expect((await readCardRoom(pool,users[0]!,first.roomId!)).formats).toEqual([2,4,6]);
  });

  it.each([2, [2], [2, 2]])('sends a two-player profile challenge without reserving a table and releases it after refusal (%j)', async capacity => {
    const invitation = await inviteCardsFromProfile(pool, users[0]!, users[1]!, capacity);
    expect(invitation.roomId).toBeNull();
    expect((await pool.query('select id from bar_card_rooms')).rows).toHaveLength(0);
    await respondCards(pool, users[1]!, invitation.id, 'decline');
    const next = await inviteCardsFromProfile(pool, users[0]!, users[2]!, 2);
    const accepted = await respondCards(pool, users[2]!, next.id, 'accept');
    expect(accepted.matchId).toBeTruthy();
    expect(accepted.roomId).toBeNull();
  });
  it('stops the search and transfers ownership when the host leaves a waiting table', async () => {
    const {roomId} = await joinCardRoom(pool, users[0]!, 3);
    await joinCardRoom(pool, users[1]!, 3);
    const invitation = await inviteToRoom(pool, users[0]!, roomId, users[2]!);
    const before = await readCardRoom(pool, users[0]!, roomId);
    const left = await commandCardRoom(pool, users[0]!, roomId, before.revision, {type:'leave'});
    expect(left.left).toBe(true);
    const remaining = await readCardRoom(pool, users[1]!, roomId);
    expect(remaining.owner).toBe(users[1]);
    expect(remaining.searchUntil).toBeNull();
    expect((await pool.query('select status from bar_card_invites where id=$1', [invitation.id])).rows[0].status).toBe('cancelled');
    await inviteCards(pool, users[0]!, users[3]!);
    await commandCardRoom(pool, users[1]!, roomId, remaining.revision, {type:'leave'});
    expect((await pool.query('select user_id from bar_card_room_players where room_id=$1',[roomId])).rows).toHaveLength(0);
  });

});
