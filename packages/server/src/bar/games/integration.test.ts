import { counterOffer } from '../duelOffers.js';
import { readOpponentStats } from './opponentStats.js';
import { createCharacterReactionPlan } from '../characterReactions.js';
import { createDurakAchievementTelemetry } from '../durakAchievementAdapter.js';
import { cardReactions } from '../cardReactions.js';
import { tickCardMatches, inviteCards, respondCards, getCardMatch, getMariaMatch } from '../durakService.js';
import { inviteCardsFromProfile, readCardRoom, commandCardRoom } from '../durakRooms.js';
import { durak, durakTable } from '@hockey/game-core';
import { sendPoolReaction } from './service.js';
import {purchaseVisitorProduct,readVisitorSettings} from '../visitorService.js';
import {readPoolCue,selectPoolCue} from '../poolCueService.js';
import {createMatch} from '@hockey/game-core';
import {installInactiveBarAchievementSchema} from '../achievementTestSchema.js';
import { findOrCreateDM, sendMessage } from '../../chat/service.js';
import { installBarInviteSchema } from '../inviteChatTestSchema.js';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  searchGamePlayers,
  tickGames,
  startComputer,
  actGame,
  readGame,
  queueGame,
  gameLobby,
  inviteGame,
  respondGame,
  localCards,
  proposeOchkoStake,
  startOchkoStake,
} from './service.js';
import { barOchko,barOchkoSeries,barBattleship } from '@hockey/game-core';
import {settleOchko} from './ochkoEconomy.js';
import * as ochkoDeck from './ochkoDeck.js';
import { joinCardRoom } from '../durakRooms.js';
const url = process.env.BAR_GAMES_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const a = '00000000-0000-4000-8000-000000000001',
  b = '00000000-0000-4000-8000-000000000002',
  c = '00000000-0000-4000-8000-000000000003';
describe.skipIf(!url)('bar games on an isolated PostgreSQL schema', () => {
  let admin: Pool, pool: Pool;
  const schema = 'bar_games_test_' + randomUUID().replaceAll('-', '');
  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`create schema ${schema}`);
    pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await pool.query(
      "create table users(id uuid primary key,display_name text,avatar_url text,last_seen_at timestamptz,xp int not null default 100,experience int default 0,coins int default 0,account_kind text default 'player',blocked_at timestamptz,timezone text default 'UTC',amateur_onboarding_completed boolean not null default true,amateur_access_preserved boolean not null default false)",
    );
    await pool.query(`create table user_currency_account(user_id uuid primary key references users(id), balance int not null default 0, reserved_balance int not null default 0);
      create table currency_ledger(id bigserial primary key,user_id uuid not null references users(id),reason text not null,available_delta int not null,reserved_delta int not null,balance_after int not null,reserved_after int not null,metadata jsonb not null default '{}',created_at timestamptz not null default now());`);
    await pool.query('create table game_settings(key text primary key,value jsonb); alter table user_currency_account add column updated_at timestamptz');
    for (const file of [
      '196_online_durak.sql',
      '197_durak_tables.sql',
      '222_bar_games.sql',
      '223_bar_games_daria.sql',
      '224_bar_ochko.sql',
      '225_bar_armwrestling.sql',
      '226_bar_ochko_history.sql',
      '228_bar_battleship.sql',
      '229_bar_visitor_card.sql',
      '236_bar_visitor_purchase_ledger.sql',
      '282_pool_cue.sql',
    ])
      await pool.query(
        await readFile(new URL('../../../db/migrations/' + file, import.meta.url), 'utf8'),
      );
    // Reapply current migrations to prove their idempotence without restoring old constraints.
    for (const file of ['228_bar_battleship.sql'])
      await pool.query(
        await readFile(new URL('../../../db/migrations/' + file, import.meta.url), 'utf8'),
      );
    const indexes = await readFile(new URL('../../../db/migrations/300_bar_opponent_history.sql',import.meta.url),'utf8');
    for (const statement of indexes.split('-- hockey:migration-statement')) await pool.query(statement);
    await pool.query('create table bar_computer_card_history(id uuid,user_id uuid,character_id text,result text,ended_at timestamptz)');
    await installBarInviteSchema(pool);
    await installInactiveBarAchievementSchema(pool);
    for (const [id, name] of [
      [a, 'A'],
      [b, 'B'],
      [c, 'C'],
    ])
      await pool.query('insert into users(id,display_name)values($1,$2)', [id, name]);
  });
  afterAll(async () => {
    await pool?.end();
    if (admin) {
      await admin.query(`drop schema if exists ${schema} cascade`);
      await admin.end();
    }
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(ochkoDeck, 'createPrivateOchko').mockImplementation((now,version=12,character=true) => version>=12?barOchkoSeries.create(Array.from({length:36},(_,i)=>35-i),now,character,0):barOchko.createOchko(1, now));
    await pool.query('update users set xp=100,amateur_onboarding_completed=true,amateur_access_preserved=false');
    await pool.query(
      'truncate bar_duel_stakes,bar_computer_card_history,bar_card_reaction_receipts,bar_card_reactions,bar_maria_matches,game_settings,user_currency_account,bar_pool_cue_accounts,message_reactions,messages,chat_members,chats,bar_visitor_receipts,bar_visitor_accounts,currency_ledger,bar_game_stakes,bar_ochko_offers,bar_game_commands,bar_game_queue,bar_game_invites,bar_game_matches,bar_local_card_sessions,bar_card_queue,bar_card_invites,bar_card_room_players,bar_card_rooms,bar_card_matches',
    );
  });
  it('enforces the stake cap and requires explicit acceptance of exactly this offer', async () => {
    await expect(inviteGame(pool, a, b, 'darts', 21)).rejects.toMatchObject({ statusCode: 409 });
    const { id } = await inviteGame(pool, a, b, 'darts', 20);
    await expect(respondGame(pool, c, id, 'accept', 20)).rejects.toMatchObject({ statusCode: 404 });
    await expect(respondGame(pool, b, id, 'accept')).rejects.toMatchObject({ statusCode: 409 });
    await expect(respondGame(pool, b, id, 'accept', 10)).rejects.toMatchObject({ statusCode: 409 });
    expect((await gameLobby(pool, b)).invites[0]).toMatchObject({ stars: 20 });
    expect((await pool.query('select * from currency_ledger')).rows).toHaveLength(0);
  });

  const balances = async () =>
    (
      await pool.query('select xp from users where id=any($1::uuid[]) order by id', [[a, b]])
    ).rows.map((r) => r.xp);
  const receipts = async () =>
    (await pool.query('select reason,metadata from currency_ledger order by id')).rows;
  const results = async () =>
    (await pool.query("select metadata from messages where metadata->>'type'='bar_duel_result'"))
      .rows;
  async function duel(stars: number, kind: 'darts' | 'billiards' = 'darts') {
    const offer = await inviteGame(pool, a, b, kind, stars);
    const id = (await respondGame(pool, b, offer.id, 'accept', stars)).matchId!;
    const start = await readGame(pool, a, id);
    const one = await actGame(pool, a, id, {
      revision: start.runtime.revision,
      requestId: randomUUID(),
      action: { type: 'ready' },
    });
    return {
      id,
      ready: {
        revision: one.runtime.revision,
        requestId: randomUUID(),
        action: { type: 'ready' as const },
      },
    };
  }
  it('replaces only the current personal offer in either direction and never charges during negotiation', async () => {
    const first = await inviteGame(pool, a, b, 'darts', 10);
    await expect(counterOffer(pool, c, first.id, false, 1)).rejects.toMatchObject({
      statusCode: 404,
    });
    const second = await counterOffer(pool, b, first.id, false, 19);
    expect(await counterOffer(pool, b, first.id, false, 19)).toEqual(second);
    await expect(respondGame(pool, b, first.id, 'accept', 10)).rejects.toMatchObject({
      statusCode: 409,
    });
    const third = await counterOffer(pool, a, second.id, false, 0);
    expect((await gameLobby(pool, b)).invites).toMatchObject([
      { id: third.id, stars: 0, counter: true },
    ]);
    expect(
      (
        await pool.query("select metadata->>'status' as status from messages order by created_at")
      ).rows.map((r) => r.status),
    ).toEqual(['countered', 'countered', 'pending']);
    expect(await balances()).toEqual([100, 100]);
    expect(await receipts()).toHaveLength(0);
  });
  it('cancels without partial funding if the balance dropped after acceptance', async () => {
    const { id, ready } = await duel(20);
    await pool.query('update users set xp=99 where id=$1', [a]);
    const view = await actGame(pool, b, id, ready);
    expect(view.ready?.cancelled).toBe(true);
    expect(await balances()).toEqual([99, 100]);
    expect(await receipts()).toEqual([]);
    expect(await results()).toEqual([]);
  });
  it('serializes overlapping ready retries, pays one bank and keeps personal stats symmetric', async () => {
    const { id, ready } = await duel(20);
    const blocker = await pool.connect();
    await blocker.query('begin');
    await blocker.query('select id from users where id=$1 for update', [a]);
    const both = Promise.all([actGame(pool, b, id, ready), actGame(pool, b, id, ready)]);
    try {
      await vi.waitFor(
        async () => {
          const waiting = await pool.query(
            "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and (query like '%order by id for update%' or query like '%pg_advisory_xact_lock(196, 1)%')",
          );
          expect(waiting.rows[0].n).toBeGreaterThanOrEqual(2);
        },
        { timeout: 2500 },
      );
    } finally {
      await blocker.query('rollback');
      blocker.release();
    }
    const [started] = await both;
    expect(await balances()).toEqual([80, 80]);
    vi.spyOn(Date, 'now').mockReturnValue(started.ready!.startsAt! + 1);
    const v = await readGame(pool, a, id);
    const quit = {
      revision: v.runtime.revision,
      requestId: randomUUID(),
      action: { type: 'surrender' as const },
    };
    await actGame(pool, a, id, quit);
    await actGame(pool, a, id, quit);
    expect(await balances()).toEqual([80, 120]);
    expect((await receipts()).map((r) => r.metadata.stars)).toEqual([-20, -20, 40]);
    expect(await results()).toHaveLength(1);
    expect(await readOpponentStats(pool, b, id, { source: 'game' })).toMatchObject({
      stakes: { won: 20, lost: 0, played: 1 },
    });
    expect(await readOpponentStats(pool, a, id, { source: 'game' })).toMatchObject({
      stakes: { won: 0, lost: 20, played: 1 },
    });
  });
  it.each([true, false])(
    'gives both sides a full minute and settles exactly once, both absent %s',
    async (both) => {
      const { id, ready } = await duel(10);
      const v = await actGame(pool, b, id, ready);
      const at = v.ready!.startsAt!;
      const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 59000);
      if (!both) expect((await readGame(pool, a, id)).duel?.reconnectMs).toBe(1000);
      else await tickGames(pool);
      expect(await balances()).toEqual([90, 90]);
      clock.mockReturnValue(at + 60000);
      await tickGames(pool);
      await tickGames(pool);
      expect(await balances()).toEqual(both ? [100, 100] : [110, 90]);
      expect((await readGame(pool, b, id)).runtime.game.winner).toBe(both ? 'draw' : 0);
      expect(await readOpponentStats(pool, a, id, { source: 'game' })).toMatchObject({
        played: 1, draws: both ? 1 : 0, stakes: { played: 1, won: both ? 0 : 10, lost: 0 },
      });
      expect(await results()).toHaveLength(1);
    },
  );
  it('preserves paid billiards time across repeated gaps and protects the final seconds', async () => {
    const { id, ready } = await duel(10, 'billiards');
    const at = (await actGame(pool, b, id, ready)).ready!.startsAt!;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
    const start = await readGame(pool, a, id);
    const duration = start.runtime.deadline - at;
    for (let gap = 1; gap <= 6; gap++) {
      clock.mockReturnValue(at + gap * 8000);
      const waiting = await readGame(pool, a, id);
      expect(waiting.duel?.reconnectMs).toBe(52000);
      const resumed = await readGame(pool, b, id);
      expect(resumed.runtime.deadline - resumed.serverNow).toBe(duration);
      expect(resumed.runtime.missed).toEqual([0, 0]);
    }
    const base = at + 48000;
    for (let t = 1000; t <= duration - 1000; t += 1000) {
      clock.mockReturnValue(base + t);
      await readGame(pool, a, id);
      await readGame(pool, b, id);
    }
    clock.mockReturnValue(base + duration);
    await tickGames(pool);
    await readGame(pool, a, id);
    clock.mockReturnValue(base + duration + 6000);
    await readGame(pool, a, id);
    const back = await readGame(pool, b, id);
    expect(back.runtime.missed).toEqual([0, 0]);
    expect(back.runtime.deadline - back.serverNow).toBe(3000);
    expect((await readGame(pool, a, id)).runtime.deadline).toBe(back.runtime.deadline);
    for (let t = 1000; t <= 3000; t += 1000) {
      clock.mockReturnValue(base + duration + 6000 + t);
      await readGame(pool, a, id);
      await readGame(pool, b, id);
    }
    expect((await readGame(pool, a, id)).runtime.missed).toContain(1);
  });
  it('accepts a shot on return and keeps the real minute limit after a prior pause', async () => {
    const { id, ready } = await duel(10, 'billiards');
    const at = (await actGame(pool, b, id, ready)).ready!.startsAt!;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
    const start = await readGame(pool, a, id);
    const shooter = start.runtime.game.turn === 0 ? a : b;
    const opponent = shooter === a ? b : a;
    clock.mockReturnValue(at + 4000);
    await readGame(pool, opponent, id);
    clock.mockReturnValue(at + 8000);
    const shot = {
      requestId: randomUUID(),
      revision: start.runtime.revision,
      action: { type: 'shot' as const, angle: 0, power: 0.7 },
    };
    const accepted = await actGame(pool, shooter, id, shot);
    expect(accepted.serverNow).toBe(at);
    expect(accepted.runtime.revision).toBe(start.runtime.revision + 1);
    expect((await actGame(pool, shooter, id, shot)).runtime.revision).toBe(accepted.runtime.revision);
    clock.mockReturnValue(at + 13000);
    const paused = await readGame(pool, shooter, id);
    expect(paused.serverNow).toBe(accepted.serverNow);
    expect(paused.duel?.reconnectMs).toBe(51000);
    clock.mockReturnValue(at + 63999);
    expect((await readGame(pool, shooter, id)).duel?.reconnectMs).toBe(1);
    clock.mockReturnValue(at + 64000);
    await tickGames(pool);
    expect((await readGame(pool, shooter, id)).runtime.game.winner).toBe(start.runtime.game.turn);
    expect(await results()).toHaveLength(1);
  });
  it('restores a paid duel before expiry and does not count lobby polling as a return', async () => {
    const { id, ready } = await duel(10);
    const at = (await actGame(pool, b, id, ready)).ready!.startsAt!;
    vi.spyOn(Date, 'now').mockReturnValue(at + 59000);
    await gameLobby(pool, b);
    await readGame(pool, b, id, true);
    expect((await readGame(pool, a, id)).duel?.reconnectMs).toBe(1000);
    const v = await readGame(pool, b, id);
    expect(v.duel?.reconnectMs).toBeUndefined();
    expect(v.runtime.game.winner).toBeNull();
    expect(v.runtime.deadline).toBeGreaterThan(v.serverNow);
  });
  it.each([0, 1])('posts a single Durak result with a rematch for stake %i', async (stars) => {
    await pool.query('update users set xp=3');
    const first = await inviteCards(pool, a, b, 1);
    const next = await counterOffer(pool, b, first.id, true, 0);
    const current = stars ? await counterOffer(pool, a, next.id, true, 1) : next;
    const id = (await respondCards(pool, stars ? b : a, current.id, 'accept', stars)).matchId!;
    const firstView = await getCardMatch(pool, a, id);
    const one = await getCardMatch(pool, a, id, { revision: firstView.revision, action: 'ready' });
    const two = await getCardMatch(pool, b, id, { revision: one.revision, action: 'ready' });
    vi.spyOn(Date, 'now').mockReturnValue(two.readiness!.startsAt! + 1);
    const active = await getCardMatch(pool, a, id);
    await getCardMatch(pool, a, id, { revision: active.revision, action: 'surrender' });
    await getCardMatch(pool, a, id, { revision: active.revision, action: 'surrender' });
    expect(await balances()).toEqual([3 - stars, 3 + stars]);
    expect(await results()).toMatchObject([{ metadata: { kind: 'cards', stars } }]);
    if (stars)
      expect(await readOpponentStats(pool, a, id, { source: 'online' })).toMatchObject({
        stakes: { won: 0, lost: 1 },
      });
  });
  it.each(['darts', 'billiards', 'armwrestling', 'ochko', 'checkers', 'battleship'] as const)(
    'starts %s with a single funded bank and settles to the other player',
    async (kind) => {
      const { id: offer } = await inviteGame(pool, a, b, kind, 11);
      const id = (await respondGame(pool, b, offer, 'accept', 11)).matchId!;
      for (const user of [a, b]) {
        let v = await readGame(pool, user, id);
        if (kind === 'battleship')
          v = await actGame(pool, user, id, {
            requestId: randomUUID(),
            revision: v.runtime.revision,
            action: { type: 'naval-shuffle', seed: user === a ? 777 : 778 },
          });
        await actGame(pool, user, id, {
          requestId: randomUUID(),
          revision: v.runtime.revision,
          action: { type: 'ready' },
        });
      }
      const start = await readGame(pool, b, id);
      expect(start.duel?.stars).toBe(11);
      expect(await balances()).toEqual([89, 89]);
      vi.spyOn(Date, 'now').mockReturnValue(start.ready!.startsAt! + 1);
      const playing = await readGame(pool, b, id);
      const end = await actGame(pool, b, id, {
        requestId: randomUUID(),
        revision: playing.runtime.revision,
        action: { type: 'surrender' },
      });
      expect(end.runtime.game.winner).toBe(0);
      expect(await balances()).toEqual([111, 89]);
      expect(await results()).toMatchObject([{ metadata: { kind, stars: 11, winner: 0 } }]);
      expect((await receipts()).at(-1)?.metadata).toMatchObject({
        game: kind,
        opponent: 'B',
        stars: 22,
      });
    },
  );
  it.each(['checkers', 'battleship', 'cards'] as const)('blocks free and paid %s invites before creating chat or lobby activity', async (kind) => {
    await pool.query('update users set amateur_onboarding_completed=false where id=$1', [b]);
    const denied = { statusCode: 403, message: expect.stringContaining('сопернику') };
    for (const stars of [0, 10]) {
      const offer = kind === 'cards' ? inviteCards(pool, a, b, stars) : inviteGame(pool, a, b, kind, stars);
      await expect(offer).rejects.toMatchObject(denied);
    }
    if (kind === 'cards') {
      await expect(inviteCardsFromProfile(pool, a, b, [2,3])).rejects.toMatchObject(denied);
    }
    for (const table of ['bar_game_invites','bar_card_invites','bar_card_rooms','messages','chats','currency_ledger'])
      expect((await pool.query('select 1 from ' + table)).rows).toHaveLength(0);
  });
  it.each(['darts','billiards','ochko','armwrestling'] as const)('lets a novice offer and counter in %s', async (kind) => {
    await pool.query('update users set amateur_onboarding_completed=false where id=$1', [b]);
    await expect(inviteGame(pool,b,a,kind,21)).rejects.toMatchObject({code:'stake_limit'});
    const offer = await inviteGame(pool,b,a,kind,20);
    const counter = await counterOffer(pool,a,offer.id,false,10);
    const reply = await counterOffer(pool,b,counter.id,false,5);
    expect((await gameLobby(pool,a)).invites[0]).toMatchObject({id:reply.id,stars:5});
  });
  it('funds an open game for a novice only after both players are ready', async () => {
    await pool.query('update users set amateur_onboarding_completed=false where id=$1', [b]);
    const {id,ready} = await duel(20);
    expect(await balances()).toEqual([100,100]);
    await actGame(pool,b,id,ready);
    expect(await balances()).toEqual([80,80]);
  });
  it('rejects an empty balance and keeps the pending invite for a free counter', async () => {
    await pool.query('update users set xp=0 where id=$1', [b]);
    await expect(inviteGame(pool, b, a, 'darts', 1)).rejects.toMatchObject({ statusCode: 409 });
    const { id } = await inviteGame(pool, a, b, 'darts', 10);
    await expect(respondGame(pool, b, id, 'accept', 10)).rejects.toMatchObject({ statusCode: 409 });
    await expect(counterOffer(pool, b, id, false, 12)).rejects.toMatchObject({ statusCode: 409 });
    const free = await counterOffer(pool, b, id, false, 0);
    expect((await gameLobby(pool, a)).invites[0]?.id).toBe(free.id);
    expect(await receipts()).toHaveLength(0);
  });
  it('never sends funded Durak through the offline substitute player', async () => {
    const offer = await inviteCards(pool, a, b, 10);
    const id = (await respondCards(pool, b, offer.id, 'accept', 10)).matchId!;
    const start = await getCardMatch(pool, a, id);
    const one = await getCardMatch(pool, a, id, { revision: start.revision, action: 'ready' });
    const two = await getCardMatch(pool, b, id, { revision: one.revision, action: 'ready' });
    const at = two.readiness!.startsAt!;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 59000);
    await getCardMatch(pool, a, id, undefined, true);
    const waiting = await getCardMatch(pool, b, id);
    expect(waiting.duel?.reconnectMs).toBe(1000);
    clock.mockReturnValue(at + 60000);
    const end = await getCardMatch(pool, b, id);
    expect(end.result).toBe(0);
    expect(end.opponent.computer).toBe(false);
    expect(await balances()).toEqual([90, 110]);
    expect(await results()).toHaveLength(1);
  });
  it('rolls back both debits and the pot on failure halfway through funding', async () => {
    const { id, ready } = await duel(10);
    await pool.query(
      "alter table currency_ledger add constraint test_abort_second check(user_id<>'" + b + "')",
    );
    try {
      await expect(actGame(pool, b, id, ready)).rejects.toThrow('test_abort_second');
      expect(await receipts()).toHaveLength(0);
      expect(await balances()).toEqual([100, 100]);
      expect((await pool.query('select * from bar_duel_stakes')).rows).toHaveLength(0);
    } finally {
      await pool.query('alter table currency_ledger drop constraint test_abort_second');
    }
    await actGame(pool, b, id, ready);
    expect(await balances()).toEqual([90, 90]);
  });
  it('refunds both Durak players when neither returns and does not pay on a second tick', async () => {
    const first = await inviteCards(pool, a, b, 10);
    const id = (await respondCards(pool, b, first.id, 'accept', 10)).matchId!;
    const start = await getCardMatch(pool, a, id);
    const one = await getCardMatch(pool, a, id, { revision: start.revision, action: 'ready' });
    const two = await getCardMatch(pool, b, id, { revision: one.revision, action: 'ready' });
    vi.spyOn(Date, 'now').mockReturnValue(two.readiness!.startsAt! + 60000);
    await tickCardMatches(pool);
    await tickCardMatches(pool);
    expect(await balances()).toEqual([100, 100]);
    expect((await receipts()).map((r) => r.metadata.stars)).toEqual([-10, -10, 10, 10]);
    expect((await getCardMatch(pool, b, id)).result).toBe('draw');
  });
  it('gives back the bank on a terminal engine failure instead of leaving a paid match locked', async () => {
    const { id, ready } = await duel(10);
    const started = await actGame(pool, b, id, ready);
    vi.spyOn(Date, 'now').mockReturnValue(started.ready!.startsAt! + 1);
    await readGame(pool, a, id);
    await pool.query(
      "update bar_game_matches set data=jsonb_set(data,'{runtime,engineVersion}','99999') where id=$1",
      [id],
    );
    const v = await readGame(pool, b, id);
    expect(v.runtime.reason).toBe('technical');
    const stats = await readOpponentStats(pool, a, id, { source: 'game' });
    expect(stats.played).toBe(0);
    expect(stats).not.toHaveProperty('stakes');
    expect(await balances()).toEqual([100, 100]);
    expect(await results()).toHaveLength(1);
  });
  it('counts completed head-to-head games by kind, perspective and authorized seat only', async () => {
    const id = randomUUID(), bot = randomUUID(), other = randomUUID();
    await pool.query(`insert into bar_game_matches(id,kind,player_a,player_b,character,data) values
      ($1,'billiards',$2,$3,null,'{}'),($4,'billiards',$2,null,'veronika','{}'),
      ($5,'billiards',$2,$6,null,'{}')`,[id,a,b,bot,other,c]);
    const read = (user:string, match=id) => readOpponentStats(pool,user,match,{source:'game'});
    expect(await read(a)).toMatchObject({played:0,recent:[]});
    await expect(read(c)).rejects.toMatchObject({statusCode:404});
    await pool.query(`insert into bar_game_matches(id,kind,player_a,player_b,character,data,ended_at)
      select gen_random_uuid(),'billiards',$1,$2,null,
        jsonb_build_object('runtime',jsonb_build_object('game',jsonb_build_object('winner',case when n<=50 then 0 else 1 end))),
        now() - n*interval '1 minute' from generate_series(1,90) n`,[a,b]);
    await pool.query(`insert into bar_game_matches(id,kind,player_a,player_b,character,data,ended_at) values
      (gen_random_uuid(),'darts',$1,$2,null,'{"runtime":{"game":{"winner":1}}}',now()),
      (gen_random_uuid(),'billiards',$1,$2,null,'{"runtime":{"reason":"technical","game":{"winner":"draw"}}}',now()),
      (gen_random_uuid(),'billiards',$1,$2,null,'{"ready":{"cancelled":true},"runtime":{"game":{"winner":0}}}',now()),
      (gen_random_uuid(),'billiards',$2,$1,null,'{"runtime":{"game":{"winner":"draw"}}}',now()),
      (gen_random_uuid(),'billiards',$1,null,'veronika','{"runtime":{"game":{"winner":1}}}',now())`,[a,b]);
    expect(await read(a)).toEqual({played:91,wins:50,opponentWins:40,draws:1,multi:0,recent:[...Array(9).fill('win'),'draw']});
    expect(await read(b)).toMatchObject({wins:40,opponentWins:50});
    expect(await read(a,bot)).toMatchObject({played:1,wins:0,opponentWins:1});
    expect(await read(a,other)).toMatchObject({played:0});
  });

  it('keeps Maria and online cards separate and excludes shared tables from personal results', async () => {
    const maria=randomUUID(), online=randomUUID(), room=randomUUID();
    await pool.query("insert into bar_maria_matches(id,user_id) values($1,$2)",[maria,a]);
    await pool.query(`insert into bar_computer_card_history values
      (gen_random_uuid(),$1,'maria','win',now()),(gen_random_uuid(),$2,'maria','loss',now()),
      (gen_random_uuid(),$1,'grigory','loss',now())`,[a,b]);
    await pool.query(`insert into bar_card_matches(id,player_a,player_b,state,ended_at) values
      ($1,$2,$3,'{}',null),(gen_random_uuid(),$3,$2,'{"result":0}',now()),
      (gen_random_uuid(),$2,$3,'{"readiness":{"cancelled":true}}',now())`,[online,a,b]);
    await pool.query(`insert into bar_card_rooms(id,data,ended_at) values
      ($1,$2,null),(gen_random_uuid(),$3,now()),(gen_random_uuid(),$4,now())`,[room,
      JSON.stringify({seats:[a,b,c,'bot:grigory'],status:'playing'}),JSON.stringify({seats:[c,b,a],game:{phase:'ended',status:['lost','won','won']}}),
      JSON.stringify({seats:[a,b],game:null})]);
    expect(await readOpponentStats(pool,a,maria,{source:'maria'})).toMatchObject({played:1,wins:1});
    await expect(readOpponentStats(pool,b,maria,{source:'maria'})).rejects.toMatchObject({statusCode:404});
    expect(await readOpponentStats(pool,a,online,{source:'online'})).toMatchObject({played:1,wins:0,opponentWins:1,multi:0});
    expect(await readOpponentStats(pool,a,room,{source:'room',opponentId:c})).toMatchObject({played:0,wins:0,opponentWins:0});
    expect(await readOpponentStats(pool,a,room,{source:'room',opponentId:'bot:grigory'})).toMatchObject({played:1,wins:0,opponentWins:1});
    for(const opponentId of [a,randomUUID()]) await expect(readOpponentStats(pool,a,room,{source:'room',opponentId})).rejects.toMatchObject({statusCode:404});
  });
  it('rolls back cue resource and payment together when the purchase ledger fails',async()=>{
    await pool.query('insert into user_currency_account(user_id,balance) values($1,20000)',[a]);
    const catalog=await readVisitorSettings(pool);
    await pool.query("alter table currency_ledger add constraint cue_ledger_failure check(reason<>'bar_purchase')");
    try{
      await expect(purchaseVisitorProduct(pool,a,{id:randomUUID(),productId:'pool-cue-carbon',currency:'coins',expectedPrice:6450,expectedRevision:catalog.revision})).rejects.toMatchObject({code:'23514'});
      expect((await readPoolCue(pool,a)).remainingShots).toBe(0);
      expect((await pool.query('select balance from user_currency_account where user_id=$1',[a])).rows[0].balance).toBe(20000);
    }finally{await pool.query('alter table currency_ledger drop constraint cue_ledger_failure');}
  });
  async function cueMatch(){
    const invite=await inviteGame(pool,a,b,'billiards');
    const state=await respondGame(pool,b,invite.id,'accept');
    const id=state.matchId!;
    await pool.query("update bar_game_matches set data=jsonb_set(jsonb_set(data,'{runtime}',$2::jsonb),'{ready}','null') where id=$1",[id,JSON.stringify(createMatch('billiards',0,Date.now(),false,3))]);
    return readGame(pool,a,id);
  }
  it('delivers reactions independently of game revision and enforces replay, cooldown and turn quota', async () => {
    const match = await cueMatch();
    let now = Date.now(); const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const requestId = randomUUID();
    const first = await sendPoolReaction(pool, b, match.id, requestId, '👍');
    expect(first.runtime.revision).toBe(match.runtime.revision);
    expect(first.poolReactions?.used).toEqual([0, 1]);
    expect((await readGame(pool, a, match.id)).poolReactions?.events[1]?.emoji).toBe('👍');
    await sendPoolReaction(pool, b, match.id, requestId, '👍');
    expect((await readGame(pool, b, match.id)).poolReactions?.used[1]).toBe(1);
    await expect(sendPoolReaction(pool, b, match.id, randomUUID(), '🔥')).rejects.toMatchObject({code:'reaction_cooldown'});
    now += 3000;
    await sendPoolReaction(pool, b, match.id, randomUUID(), '🎯');
    now += 3000;
    await expect(sendPoolReaction(pool, b, match.id, randomUUID(), '😡')).rejects.toMatchObject({code:'reaction_turn_limit'});
    await expect(sendPoolReaction(pool, c, match.id, randomUUID(), '👍')).rejects.toMatchObject({statusCode:404});
    await expect(sendPoolReaction(pool, a, match.id, randomUUID(), 'invalid' as never)).rejects.toMatchObject({code:'reaction_invalid'});
    const prior = await readGame(pool, a, match.id);
    // Timeout transfers the turn and resets the allowance for both players.
    now = prior.runtime.deadline + 1;
    const changed = await readGame(pool, a, match.id);
    expect(changed.runtime.game.turn).not.toBe(prior.runtime.game.turn);
    expect(changed.poolReactions?.used).toEqual([0, 0]);
    expect((await sendPoolReaction(pool, b, match.id, randomUUID(), '😎')).poolReactions?.used[1]).toBe(1);
    clock.mockRestore();
  });
  it.each(['darts','checkers','ochko','armwrestling','battleship'] as const)('supports reactions outside billiards: %s',async kind=>{
    const match=await cueMatch();
    const runtime=createMatch(kind,0,Date.now(),false,5);
    await pool.query("update bar_game_matches set kind=$2,data=jsonb_set(data,'{runtime}',$3::jsonb) where id=$1",[match.id,kind,JSON.stringify(runtime)]);
    const reacted=await sendPoolReaction(pool,b,match.id,randomUUID(),'🔥');
    expect(reacted.poolReactions?.events[1]?.emoji).toBe('🔥');
    expect(reacted.runtime.game.kind).toBe(kind);
  });
  it('shares online card reactions without changing card revision and resets on the next active player',async()=>{
    const id=randomUUID(),game={...durak.createGame(()=>.4),attacker:0 as const};
    await pool.query('insert into bar_card_matches(id,player_a,player_b,state,deadline_at) values($1,$2,$3,$4,$5)',[id,a,b,JSON.stringify(game),new Date(Date.now()+100000)]);
    const requestId=randomUUID();
    const first=await cardReactions(pool,b,'online',id,{requestId,emoji:'👍'});
    expect(first.player).toBe(1);expect(first.state.used).toEqual([0,1]);
    expect((await cardReactions(pool,a,'online',id)).state.events[1]?.emoji).toBe('👍');
    expect((await getCardMatch(pool,a,id)).revision).toBe(game.revision);
    await cardReactions(pool,b,'online',id,{requestId,emoji:'👍'});
    await expect(cardReactions(pool,b,'online',id,{requestId:randomUUID(),emoji:'🔥'})).rejects.toMatchObject({code:'reaction_cooldown'});
    await expect(cardReactions(pool,c,'online',id)).rejects.toMatchObject({statusCode:404});
    const action=durak.legalActions(game,0)[0]!;
    await getCardMatch(pool,a,id,{revision:game.revision,action});
    expect((await cardReactions(pool,b,'online',id)).state.used).toEqual([0,0]);
  });
  it('delivers room reactions at their original seat and resets on a room move',async()=>{
    const id=randomUUID(),game=durakTable.createTable(3,()=>.4);
    const data={seats:[a,b,c],capacity:3,owner:a,status:'playing',ready:[],searchUntil:null,countdownAt:null,proposed:true,revision:0,game,deadline:Date.now()+100000};
    await pool.query('insert into bar_card_rooms(id,data) values($1,$2)',[id,JSON.stringify(data)]);
    const first=await cardReactions(pool,c,'room',id,{requestId:randomUUID(),emoji:'🎯'});
    expect(first.player).toBe(2);expect(first.state.used).toEqual([0,0,1]);
    expect((await cardReactions(pool,a,'room',id)).state.events[2]?.emoji).toBe('🎯');
    const view=await readCardRoom(pool,[a,b,c][game.turn]!,id);
    const action=view.game!.actions[0]!;
    await commandCardRoom(pool,[a,b,c][game.turn]!,id,view.revision,{type:'move',action});
    expect((await cardReactions(pool,c,'room',id)).state.used).toEqual([0,0,0]);
  });
  it('saves the exact remaining time against Maria across a pause, reread and duplicate resume',async()=>{
    let now=Date.now();
    const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
    try {
      const id=randomUUID(),game={...durak.createGame(()=>.4),attacker:0 as const};
      const state={game,telemetry:createDurakAchievementTelemetry(game)};
      await pool.query('insert into bar_maria_matches(id,user_id,state,deadline_at,started_at) values($1,$2,$3,$4,$5)',[id,a,JSON.stringify(state),new Date(now+7234),new Date(now)]);
      const pause={revision:game.revision,action:'pause'} as const;
      await expect(getMariaMatch(pool,b,id,pause)).rejects.toMatchObject({statusCode:404});
      const frozen=await getMariaMatch(pool,a,id,pause);
      expect(frozen).toMatchObject({paused:true,deadline:null});
      now+=120_000;
      expect(await getMariaMatch(pool,a,id)).toEqual({...frozen,serverNow:now});
      await expect(getMariaMatch(pool,a,id,{revision:frozen.revision,action:durak.legalActions(game,0)[0]!}))
        .rejects.toMatchObject({code:'card_paused',statusCode:409});
      const resume={revision:frozen.revision,action:'resume'} as const;
      const resumed=await getMariaMatch(pool,a,id,resume);
      expect(resumed.paused).toBeFalsy();
      expect(resumed.deadline).toBe(now+7234);
      now+=1000;
      expect((await getMariaMatch(pool,a,id,resume)).deadline).toBe(resumed.deadline);
    } finally {clock.mockRestore();}
  });
  it('allows reactions during a Maria game and preserves her game revision',async()=>{
    const id=randomUUID(),game={...durak.createGame(()=>.4),attacker:0 as const};
    const state={game,telemetry:createDurakAchievementTelemetry(game)};
    await pool.query('insert into bar_maria_matches(id,user_id,state,deadline_at,started_at) values($1,$2,$3,$4,$5)',[id,a,JSON.stringify(state),new Date(Date.now()+100000),new Date()]);
    const first=await cardReactions(pool,a,'maria',id,{requestId:randomUUID(),emoji:'👏'});
    expect(first.player).toBe(0);expect(first.state.used[0]).toBe(1);
    expect((await getMariaMatch(pool,a,id)).revision).toBe(game.revision);
    const action=durak.legalActions(game,0)[0]!;
    await getMariaMatch(pool,a,id,{revision:game.revision,action});
    expect((await cardReactions(pool,a,'maria',id)).state.used).toEqual([0,0]);
  });
  it('delivers a queued NPC reaction once after animation without changing the gameplay revision',async()=>{
    const match=await cueMatch();let now=Date.now();const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
    const runtime=createMatch('billiards',0,now,true,3);
    const plan={...createCharacterReactionPlan(`${match.id}:veronika`,now),budget:5,nextAmbientAt:now+100000,pending:{id:'great-shot',emoji:'🔥',dueAt:now+5000,strong:true}};
    await pool.query("update bar_game_matches set player_b=null,character='veronika',data=jsonb_set(jsonb_set(data,'{runtime}',$2::jsonb),'{characterReactions}',$3::jsonb) where id=$1",[match.id,JSON.stringify(runtime),JSON.stringify(plan)]);
    expect((await readGame(pool,a,match.id)).poolReactions?.events[1]).toBeNull();
    now+=5000;
    const first=await readGame(pool,a,match.id);
    expect(first.poolReactions?.events[1]?.emoji).toBe('🔥');
    expect(first.runtime.revision).toBe(runtime.revision);
    const retry=await readGame(pool,a,match.id);
    expect(retry.poolReactions?.sequence).toBe(first.poolReactions?.sequence);
    expect((await pool.query('select data from bar_game_matches where id=$1',[match.id])).rows[0].data.characterReactions.sent).toBe(1);
    clock.mockRestore();
  });
  it('delivers Maria reactions from the card reaction channel exactly once',async()=>{
    let now=Date.now();const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
    const id=randomUUID(),game={...durak.createGame(()=>.4),attacker:0 as const};
    const plan={...createCharacterReactionPlan(`${id}:maria`,now),budget:5,nextAmbientAt:now+100000,pending:{id:'defended',emoji:'👏',dueAt:now+1000,strong:true}};
    const state={game,telemetry:createDurakAchievementTelemetry(game),characterReactions:plan};
    await pool.query('insert into bar_maria_matches(id,user_id,state,deadline_at,started_at) values($1,$2,$3,$4,$5)',[id,a,JSON.stringify(state),new Date(now+100000),new Date(now)]);
    now+=1000;
    const first=await cardReactions(pool,a,'maria',id);
    expect(first.state.events[1]?.emoji).toBe('👏');
    expect((await cardReactions(pool,a,'maria',id)).state.sequence).toBe(first.state.sequence);
    expect((await getMariaMatch(pool,a,id)).revision).toBe(game.revision);
    clock.mockRestore();
  });
  it('purchases 500 cue shots once, reprices stars, and adds resource on rebuy',async()=>{
    await pool.query('insert into user_currency_account(user_id,balance) values($1,20000)',[a]);
    const catalog=await readVisitorSettings(pool);
    const item=catalog.settings.products.find(p=>p.kind==='cue')!;
    expect(item).toMatchObject({amount:500,coins:6450,stars:129});
    const input={id:randomUUID(),productId:item.id,currency:'coins' as const,expectedPrice:6450,expectedRevision:catalog.revision};
    await Promise.all([purchaseVisitorProduct(pool,a,input),purchaseVisitorProduct(pool,a,input)]);
    expect(await readPoolCue(pool,a)).toEqual({selected:'standard',remainingShots:500});
    expect((await pool.query('select balance from user_currency_account where user_id=$1',[a])).rows[0].balance).toBe(13550);
    await pool.query("insert into game_settings(key,value) values('amateur.star_inventory_price_divisor','25') on conflict(key) do update set value='25'");
    expect((await readVisitorSettings(pool)).settings.products.find(p=>p.kind==='cue')!.stars).toBe(258);
    await purchaseVisitorProduct(pool,a,{...input,id:randomUUID()});
    expect((await readPoolCue(pool,a)).remainingShots).toBe(1000);
    await pool.query('delete from game_settings');
  });
  it('debits only a successful owner shot once and preserves the last carbon stroke for the opponent',async()=>{
    const match=await cueMatch();
    await expect(selectPoolCue(pool,a,'carbon')).rejects.toMatchObject({statusCode:409});
    await expect(actGame(pool,a,match.id,{requestId:randomUUID(),revision:match.runtime.revision,action:{type:'shot',angle:0,power:1}})).rejects.toMatchObject({statusCode:409});
    await pool.query("insert into bar_pool_cue_accounts(user_id,remaining_shots) values($1,1)",[a]);
    const equipped=await actGame(pool,a,match.id,{requestId:randomUUID(),revision:match.runtime.revision,action:{type:'pool-cue',cue:'carbon'}});
    expect((await readGame(pool,b,match.id)).runtime.poolCues?.[0]).toBe('carbon');
    await expect(actGame(pool,a,match.id,{requestId:randomUUID(),revision:equipped.runtime.revision,action:{type:'shot',angle:0,power:1.1}})).rejects.toMatchObject({statusCode:409});
    expect((await readPoolCue(pool,a)).remainingShots).toBe(1);
    const input={requestId:randomUUID(),revision:equipped.runtime.revision,action:{type:'shot' as const,angle:0,power:1}};
    const results=await Promise.all([actGame(pool,a,match.id,input),actGame(pool,a,match.id,input)]);
    expect(results[0]!.runtime.poolShot?.cueKind).toBe('carbon');
    expect(await readPoolCue(pool,a)).toEqual({selected:'standard',remainingShots:0});
    expect(await readPoolCue(pool,b)).toEqual({selected:'standard',remainingShots:0});
    const other=await readGame(pool,b,match.id);
    expect(other.runtime.poolShot?.cueKind).toBe('carbon');
    expect(other.runtime.poolCues?.[0]).toBe('standard');
    await expect(actGame(pool,a,match.id,{requestId:randomUUID(),revision:other.runtime.revision,action:{type:'pool-cue',cue:'carbon'}})).rejects.toMatchObject({statusCode:409});
  });
  it('releases a paused legacy game with a hidden NPC before admitting another game',async()=>{
    const match=await startComputer(pool,a,'arsenich',randomUUID());
    await pool.query("update bar_game_matches set data=jsonb_set(data,'{rulesClock}',jsonb_build_object('pausedAt',$2::bigint,'elapsed',0)) where id=$1",[match.id,Date.now()]);
    await pool.query('update users set amateur_onboarding_completed=false where id=$1',[a]);
    expect((await gameLobby(pool,a)).matchId).toBeNull();
    const archived=(await pool.query('select data,ended_at from bar_game_matches where id=$1',[match.id])).rows[0];
    expect(archived.ended_at).not.toBeNull();
    expect(archived.data.runtime.reason).toBe('technical');
    const retry=await startComputer(pool,a,'daria',randomUUID());
    expect(retry.id).not.toBe(match.id);
    expect((await gameLobby(pool,a)).matchId).toBe(retry.id);
  });
  it('refunds a legacy hidden-NPC stake exactly once and preserves the audit history',async()=>{
    const offer=await proposeOchkoStake(pool,a);
    const match=await startOchkoStake(pool,a,{requestId:randomUUID(),offerId:offer.offerId,stars: 2});
    await pool.query("update bar_game_matches set character='arsenich' where id=$1",[match.id]);
    await pool.query('update users set amateur_onboarding_completed=false where id=$1',[a]);
    await gameLobby(pool,a);await gameLobby(pool,a);
    expect((await pool.query('select xp from users where id=$1',[a])).rows[0].xp).toBe(100);
    const stake=(await pool.query('select amount,payout,settled_at from bar_game_stakes where match_id=$1',[match.id])).rows[0];
    expect(Number(stake.payout)).toBe(Number(stake.amount));expect(stake.settled_at).not.toBeNull();
  });
  it('releases the unavailable local-card lease and receipt for a novice',async()=>{
    const lease=randomUUID();await localCards(pool,a,lease);
    await pool.query('update users set amateur_onboarding_completed=false where id=$1',[a]);
    const match=await startComputer(pool,a,'daria',randomUUID());
    expect(match.id).toBeTruthy();
    expect((await pool.query('select session_id from bar_local_card_sessions where user_id=$1',[a])).rows).toEqual([]);
    expect((await pool.query("select status from bar_visitor_receipts where user_id=$1 and id=$2 and kind='game'",[a,lease])).rows[0].status).toBe('released');
  });
  it('creates a new Grigory stake with five deals using the real deck constructor',async()=>{
    vi.mocked(ochkoDeck.createPrivateOchko).mockRestore();
    const offer=await proposeOchkoStake(pool,a);
    const match=await startOchkoStake(pool,a,{requestId:randomUUID(),offerId:offer.offerId,stars: 2});
    expect(match.runtime.engineVersion).toBeGreaterThanOrEqual(20);
    expect(match.runtime.game).toHaveProperty('series.totalRounds',5);
  });
  it('distinguishes a busy recipient from a crossed billiards invitation', async () => {
    const match = await startComputer(pool, b, 'veronika', randomUUID());
    await expect(inviteGame(pool, a, b, 'billiards', 10)).rejects.toMatchObject({
      code: 'bar_recipient_busy', details: undefined,
    });
    await pool.query('update bar_game_matches set ended_at=now() where id=$1', [match.id]);
    const original = await inviteGame(pool, b, a, 'billiards', 10);
    await expect(inviteGame(pool, a, b, 'billiards', 10)).rejects.toMatchObject({
      code: 'bar_invite_incoming',
    });
    await expect(inviteGame(pool, b, a, 'billiards', 15)).rejects.toMatchObject({
      code: 'bar_invite_outgoing',
    });
    expect(await inviteGame(pool, b, a, 'billiards', 10)).toEqual(original);
    expect((await pool.query('select id from bar_game_invites')).rowCount).toBe(1);
    expect((await pool.query("select id from messages where metadata->>'type'='bar_game_invite'")).rowCount).toBe(1);
  });
  it('shows busy opponents without allowing an invitation until the game ends', async () => {
    const match = await startComputer(pool, b, 'daria', randomUUID());
    for (const q of ['', 'B']) {
      const rows = await searchGamePlayers(pool, a, q);
      expect(rows).toContainEqual(expect.objectContaining({ userId: b, busy: true }));
    }
    await expect(inviteGame(pool, a, b, 'darts')).rejects.toMatchObject({ statusCode: 409 });
    await pool.query('update bar_game_matches set ended_at=now() where id=$1', [match.id]);
    expect(await searchGamePlayers(pool, a, 'B')).toContainEqual(expect.objectContaining({ userId: b, busy: false }));
  });

  it('returns presence timestamps from PostgreSQL for game invitations',async()=>{
    const seen=new Date('2026-10-21T12:00:00.000Z');
    await pool.query('update users set last_seen_at=case when id=$1 then $2::timestamptz else null end',[b,seen]);
    const players=await searchGamePlayers(pool,a,'');
    expect(players).toEqual([
      {userId:b,displayName:'B',avatarUrl:null,busy:false,lastSeenAt:seen.toISOString()},
      {userId:c,displayName:'C',avatarUrl:null,busy:false,lastSeenAt:null},
    ]);
  });
  it('schedules character arm matches and replays three seconds ahead', async () => {
    const before=Date.now();
    const match=await startComputer(pool,a,'oleg',randomUUID());
    expect(match.runtime.game.kind).toBe('armwrestling');
    if(match.runtime.game.kind!=='armwrestling')throw Error('Expected arm');
    expect(match.runtime.game.startedAt).toBeGreaterThanOrEqual(before+3000);
    expect(match.runtime.game.endsAt-match.runtime.game.startedAt).toBe(60000);
    const clock=vi.spyOn(Date,'now').mockReturnValue(match.runtime.game.startedAt-1);
    try {
      const waiting=await readGame(pool,a,match.id);
      if(waiting.runtime.game.kind!=='armwrestling')throw Error('Expected arm');
      expect(waiting.runtime.game.progress).toBe(0);
      expect(waiting.runtime.game.stamina).toEqual([1,1]);
      await actGame(pool,a,match.id,{requestId:randomUUID(),revision:waiting.runtime.revision,action:{type:'surrender'}});
      const replay=await startComputer(pool,a,'oleg',randomUUID(),match.id);
      if(replay.runtime.game.kind!=='armwrestling')throw Error('Expected arm');
      expect(replay.runtime.game.startedAt).toBe(Date.now()+3000);
    }finally{clock.mockRestore();}
  });
  it('shares one rotated 501 board between online participants and retries', async () => {
    await queueGame(pool,a,'darts');await queueGame(pool,b,'darts');
    const id=(await gameLobby(pool,a)).matchId!;
    for(const user of [a,b]){
      const view=await readGame(pool,user,id);
      await actGame(pool,user,id,{requestId:randomUUID(),revision:view.runtime.revision,action:{type:'ready'}});
    }
    const stored=(await pool.query('select data from bar_game_matches where id=$1',[id])).rows[0].data;
    let time=stored.ready.startsAt+1;
    const clock=vi.spyOn(Date,'now').mockImplementation(()=>time);
    try {
      let view=await readGame(pool,a,id);
      if(view.runtime.game.kind!=='darts')throw Error('Expected darts');
      expect(view.runtime.game.scores).toEqual([501,501]);
      const actor=view.runtime.game.turn===view.player?a:b;
      for(let i=0;i<3;i++){
        view=await readGame(pool,actor,id);
        const input={requestId:randomUUID(),revision:view.runtime.revision,action:{type:'dart' as const,gesture:{dx:0,dy:-.5,durationMs:400}}};
        const thrown=await actGame(pool,actor,id,input);
        if(i===2){
          const retry=await actGame(pool,actor,id,input);
          const opponent=await readGame(pool,actor===a?b:a,id);
          expect(thrown.runtime.dartRotation).toBeDefined();
          expect(retry.runtime.dartRotation).toEqual(thrown.runtime.dartRotation);
          expect(opponent.runtime.dartRotation).toEqual(thrown.runtime.dartRotation);
          expect(opponent.runtime.game).toEqual(thrown.runtime.game);
        }
        time=thrown.runtime.animationUntil+1;
      }
    }finally{clock.mockRestore();}
  });
  it('persists a character game and applies concurrent retries only once', async () => {
    const view = await startComputer(pool, a, 'daria', randomUUID());
    const first = await readGame(pool, a, view.id);
    const input = {
      requestId: randomUUID(),
      revision: first.runtime.revision,
      action: { type: 'surrender' as const },
    };
    const replies = await Promise.all([
      actGame(pool, a, view.id, input),
      actGame(pool, a, view.id, input),
    ]);
    expect(replies[0].runtime.revision).toBe(replies[1].runtime.revision);
    expect(replies[0].runtime.reason).toBe('surrender');
    const rows = await pool.query('select * from bar_game_commands');
    expect(rows.rows).toHaveLength(1);
    const replay = await startComputer(pool, a, 'daria', randomUUID(), view.id);
    expect(replay.runtime.game.turn).not.toBe(view.runtime.game.turn);
  });
  it('matches queues atomically and isolates game kinds', async () => {
    await queueGame(pool, c, 'checkers');
    const waiting=await gameLobby(pool,c);
    expect(waiting.expiresAt!-waiting.serverNow).toBeGreaterThan(119000);
    expect(waiting.expiresAt!-waiting.serverNow).toBeLessThanOrEqual(120000);
    await Promise.all([queueGame(pool, a, 'darts'), queueGame(pool, b, 'darts')]);
    const la = await gameLobby(pool, a),
      lb = await gameLobby(pool, b),
      lc = await gameLobby(pool, c);
    expect(la.matchId).toBeTruthy();
    expect(la.matchId).toBe(lb.matchId);
    expect(lc.matchId).toBeNull();
    expect(lc.searching).toBe('checkers');
    const rows = await pool.query('select * from bar_game_matches');
    expect(rows.rows).toHaveLength(1);
  });
  it('accepts invitations once and begins only after both ready and shared countdown', async () => {
    const invite = await inviteGame(pool, a, b, 'billiards');
    const deadline=(await pool.query('select expires_at from bar_game_invites where id=$1',[invite.id])).rows[0].expires_at;
    const lobby=await gameLobby(pool,a);
    expect(deadline.getTime()-lobby.serverNow).toBeGreaterThan(299000);
    expect(deadline.getTime()-lobby.serverNow).toBeLessThanOrEqual(300000);
    const [one, two] = await Promise.all([
      respondGame(pool, b, invite.id, 'accept'),
      respondGame(pool, b, invite.id, 'accept'),
    ]);
    expect(one.matchId).toBe(two.matchId);
    let view = await readGame(pool, a, one.matchId!);
    expect(view.ready?.players).toEqual([]);
    view = await actGame(pool, a, view.id, {
      requestId: randomUUID(),
      revision: view.runtime.revision,
      action: { type: 'ready' },
    });
    view = await actGame(pool, b, view.id, {
      requestId: randomUUID(),
      revision: view.runtime.revision,
      action: { type: 'ready' },
    });
    expect(view.ready?.startsAt).toBeGreaterThan(view.serverNow);
    await pool.query(
      "update bar_game_matches set data=jsonb_set(data,'{ready,startsAt}',to_jsonb($2::bigint))where id=$1",
      [view.id, Date.now() - 1000],
    );
    expect((await readGame(pool, a, view.id)).ready).toBeNull();
  });
  it('prevents concurrent games across new games, card rooms and local cards, then releases ended matches', async () => {
    const lease = randomUUID();
    await localCards(pool, a, lease);
    await expect(startComputer(pool, a, 'arsenich', randomUUID())).rejects.toMatchObject({
      statusCode: 409,
    });
    await localCards(pool, a, lease, true);
    const room = await joinCardRoom(pool, a, 2, false);
    expect(room).toBeTruthy();
    await expect(startComputer(pool, a, 'arsenich', randomUUID())).rejects.toMatchObject({
      statusCode: 409,
    });
    await startComputer(pool, b, 'veronika', randomUUID());
    await expect(joinCardRoom(pool, b, 2, false)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('denies unrelated users, stale revisions and wrong turns without corrupting the match', async () => {
    const view = await startComputer(pool, a, 'daria', randomUUID());
    await expect(readGame(pool, b, view.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      actGame(pool, a, view.id, {
        requestId: randomUUID(),
        revision: 999,
        action: { type: 'surrender' },
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect((await readGame(pool, a, view.id)).runtime.game.winner).toBeNull();
  });
  it('finishes new character games through scheduled ticks without client reads', async () => {
    const offer = await proposeOchkoStake(pool, a);
    const paid = await startOchkoStake(pool, a, {
      requestId: randomUUID(),
      offerId: offer.offerId,
      stars: 2,
    });
    const arm = await startComputer(pool, b, 'oleg', randomUUID());
    const deadlines = await pool.query(
      "select data->'runtime'->>'deadline' as deadline from bar_game_matches where id=any($1::uuid[])",
      [[paid.id, arm.id]],
    );
    expect(
      deadlines.rows.every((row) => Number.isFinite(Number(row.deadline)) && row.deadline !== null),
    ).toBe(true);
    const future = Date.now() + 300000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(future);
    try {
      await tickGames(pool);
      const ended = await pool.query(
        'select ended_at from bar_game_matches where id=any($1::uuid[])',
        [[paid.id, arm.id]],
      );
      expect(ended.rows.every((row) => row.ended_at !== null)).toBe(true);
      const stake = (
        await pool.query('select payout from bar_game_stakes where match_id=$1', [paid.id])
      ).rows[0];
      expect(stake.payout).not.toBeNull();
      const balance = Number(
        (await pool.query('select xp from users where id=$1', [a])).rows[0].xp,
      );
      expect(balance).toBe(98 + Number(stake.payout));
      await tickGames(pool);
      expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(
        balance,
      );
    } finally {
      clock.mockRestore();
    }
  });
  it.each([4,1.5,0])('rejects new stakes of %s before touching the wallet or game allowance',async stars=>{
    const offer=await proposeOchkoStake(pool,a);
    await expect(startOchkoStake(pool,a,{requestId:randomUUID(),offerId:offer.offerId,stars})).rejects.toMatchObject({code:'bar_invalid_stake'});
    expect((await pool.query('select xp from users where id=$1',[a])).rows[0].xp).toBe(100);
    expect((await pool.query('select * from bar_visitor_receipts')).rows).toHaveLength(0);
  });
  it('creates a paid game once under concurrent retries and never pays twice', async () => {
    const offer = await proposeOchkoStake(pool, a),
      requestId = randomUUID();
    expect(offer.stars).toBeLessThanOrEqual(3);
    const input = { requestId, offerId: offer.offerId, stars: 3 };
    const [one, two] = await Promise.all([
      startOchkoStake(pool, a, input),
      startOchkoStake(pool, a, input),
    ]);
    expect(one.id).toBe(two.id);
    const debits = await pool.query("select reason,metadata from currency_ledger where metadata->>'bar_game_match_id'=$1",[one.id]);
    expect(debits.rows).toHaveLength(1);
    expect(debits.rows[0]).toMatchObject({reason:'bar_ochko_stake',metadata:{stars:-3}});

    expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(97);
    expect('deck' in one.runtime.game).toBe(false);
    expect(one.runtime.seed).toBe(0);
    // Force an unfinished fair test hand without changing balances or marking the row ended.
    const raw = (await pool.query('select data from bar_game_matches where id=$1', [one.id]))
      .rows[0].data;
    raw.runtime.engineVersion=11;
    raw.runtime.game=barOchko.createOchko(1,Date.now());
    Object.assign(raw.runtime.game, {
      hands: [
        [0, 4],
        [1, 5],
      ],
      scores: [13, 13],
      done: [false, true],
      golden: [false, false],
      deck: [8, 9],
      dealUntil: [0, 0],
      actionSeq: [0, 0],
    });
    await pool.query('update bar_game_matches set data=$2 where id=$1', [one.id, raw]);
    const command = {
      requestId: randomUUID(),
      revision: raw.runtime.revision,
      action: { type: 'ochko-stand' as const, seq: 1 },
    };
    await actGame(pool, a, one.id, command);
    await actGame(pool, a, one.id, command);
    await readGame(pool, a, one.id);
    expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(
      100,
    );
    expect(
      (await pool.query('select * from bar_game_stakes where match_id=$1', [one.id])).rows,
    ).toHaveLength(1);
  });
  it.each([[0,4,'bar_ochko_payout'],['draw',2,'bar_ochko_refund'],[1,0,null]] as const)('records settlement %s in the bank exactly once', async(winner,payout,reason)=>{
    const offer=await proposeOchkoStake(pool,a);
    const match=await startOchkoStake(pool,a,{requestId:randomUUID(),offerId:offer.offerId,stars: 2});
    const row=(await pool.query('select * from bar_game_matches where id=$1',[match.id])).rows[0];
    row.data.runtime.game.winner=winner;
    const client=await pool.connect();
    try {
      await client.query('begin');
      await settleOchko(client,row,Date.now());
      await settleOchko(client,row,Date.now());
      await client.query('commit');
    }catch(e){await client.query('rollback');throw e;}finally{client.release();}
    const entries=(await pool.query("select reason,metadata from currency_ledger where metadata->>'bar_game_match_id'=$1 order by id",[match.id])).rows;
    expect(entries).toHaveLength(payout?2:1);
    expect(entries[0]).toMatchObject({reason:'bar_ochko_stake',metadata:{stars:-2}});
    if(payout)expect(entries[1]).toMatchObject({reason,metadata:{stars:payout}});
  });
  it('rolls back match creation if a wager exceeds the new balance', async () => {
    const offer = await proposeOchkoStake(pool, a);
    await pool.query('update users set xp=1 where id=$1', [a]);
    await expect(
      startOchkoStake(pool, a, { requestId: randomUUID(), offerId: offer.offerId, stars: 2 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      (await pool.query('select id from bar_game_matches where player_a=$1', [a])).rows,
    ).toHaveLength(0);
    expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(1);
  });

  it('starts both new online games through the existing ready countdown and preserves independent actions', async () => {
    for (const kind of ['ochko', 'armwrestling'] as const) {
      await queueGame(pool, a, kind);
      await queueGame(pool, b, kind);
      const lobby = await gameLobby(pool, a);
      let v = await readGame(pool, a, lobby.matchId!);
      v = await actGame(pool, a, v.id, {
        requestId: randomUUID(),
        revision: v.runtime.revision,
        action: { type: 'ready' },
      });
      v = await actGame(pool, b, v.id, {
        requestId: randomUUID(),
        revision: v.runtime.revision,
        action: { type: 'ready' },
      });
      expect(v.ready?.startsAt).toBeGreaterThanOrEqual(v.serverNow + 4990);
      const data = (await pool.query('select data from bar_game_matches where id=$1', [v.id]))
        .rows[0].data;
      data.ready.startsAt = Date.now() - 800;
      await pool.query('update bar_game_matches set data=$2 where id=$1', [v.id, data]);
      v = await readGame(pool, a, v.id);
      expect(v.ready).toBeNull();
      if (kind === 'ochko') {
        expect('deck' in v.runtime.game).toBe(false);
        const other = await readGame(pool, b, v.id);
        if (other.runtime.game.kind === 'ochko')
          expect(other.runtime.game.hands[0].every((c) => c === -1)).toBe(true);
      } else {
        const action = {
          type: 'arm-input' as const,
          seq: 1,
          supportHeld: true,
          support: 0.6,
          pressing: true,
          wrist: 'straight' as const,
        };
        await Promise.all([
          actGame(pool, a, v.id, { requestId: randomUUID(), revision: v.runtime.revision, action }),
          actGame(pool, b, v.id, { requestId: randomUUID(), revision: v.runtime.revision, action }),
        ]);
        const current = await readGame(pool, a, v.id);
        if (current.runtime.game.kind === 'armwrestling')
          expect(current.runtime.game.lastSeq).toEqual([1, 1]);
      }
      const latest = await readGame(pool, a, v.id);
      await actGame(pool, a, v.id, {
        requestId: randomUUID(),
        revision: latest.runtime.revision,
        action: { type: 'surrender' },
      });
      expect((await gameLobby(pool, a)).matchId).toBeNull();
    }
  });
  it('pays wins, losses and technical refunds exactly once inside terminal persistence', async () => {
    const { persist } = await import('./admission.js');
    for (const outcome of [0, 1, 'technical'] as const) {
      await pool.query('update users set xp=100 where id=$1', [a]);
      const offer = await proposeOchkoStake(pool, a);
      const v = await startOchkoStake(pool, a, {
        requestId: randomUUID(),
        offerId: offer.offerId,
        stars: 2,
      });
      const row = (await pool.query('select * from bar_game_matches where id=$1', [v.id])).rows[0];
      row.data.runtime.game.winner = outcome === 'technical' ? 'draw' : outcome;
      row.data.runtime.reason = outcome === 'technical' ? 'technical' : 'played';
      const client = await pool.connect();
      try {
        await client.query('begin');
        await persist(client, row, Date.now());
        await persist(client, row, Date.now());
        await client.query('commit');
      } finally {
        client.release();
      }
      expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(
        outcome === 0 ? 102 : outcome === 1 ? 98 : 100,
      );
    }
  });
  it('refunds an unsupported paid match exactly once after reconciliation', async () => {
    const offer = await proposeOchkoStake(pool, a);
    const v = await startOchkoStake(pool, a, {
      requestId: randomUUID(),
      offerId: offer.offerId,
      stars: 2,
    });
    const data = (await pool.query('select data from bar_game_matches where id=$1', [v.id])).rows[0]
      .data;
    data.runtime.engineVersion = 999;
    await pool.query('update bar_game_matches set data=$2 where id=$1', [v.id, data]);
    const ended = await readGame(pool, a, v.id);
    await readGame(pool, a, v.id);
    expect(ended.runtime.reason).toBe('technical');
    expect(ended.stake?.payout).toBe(2);
    expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(
      100,
    );
  });
  it('rejects oversized or impossible wallet-capacity bets before creating a match', async () => {
    const offer = await proposeOchkoStake(pool, a);
    await expect(
      startOchkoStake(pool, a, {
        requestId: randomUUID(),
        offerId: offer.offerId,
        stars: Number.MAX_SAFE_INTEGER,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await pool.query('update users set xp=2147483646 where id=$1', [a]);
    await expect(
      startOchkoStake(pool, a, {
        requestId: randomUUID(),
        offerId: offer.offerId,
        stars: 2,
      }),
    ).rejects.toMatchObject({ code: 'bar_star_capacity' });
    expect((await pool.query('select id from bar_game_matches')).rows).toHaveLength(0);
  });
  it('keeps two initial aces inside the series without settling the match',async()=>{
    const cards=Array.from({length:36},(_,i)=>i).filter(c=>c!==32&&c!==33).concat([33,32]);
    vi.mocked(ochkoDeck.createPrivateOchko).mockImplementation(now=>barOchkoSeries.create(cards,now,true,0));
    const offer=await proposeOchkoStake(pool,a);const input={requestId:randomUUID(),offerId:offer.offerId,stars: 2};
    const first=await startOchkoStake(pool,a,input);await startOchkoStake(pool,a,input);
    expect(first.runtime.game.winner).toBeNull();expect(first.stake?.payout).toBeNull();
    expect(Number((await pool.query('select xp from users where id=$1',[a])).rows[0].xp)).toBe(98);
  });
  it('rechecks funds under a competing purchase transaction and never leaves a negative balance', async () => {
    const offer = await proposeOchkoStake(pool, a),
      client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('update users set xp=xp-98 where id=$1 and xp>=98', [a]);
      const start = startOchkoStake(pool, a, {
        requestId: randomUUID(),
        offerId: offer.offerId,
        stars: 3,
      });
      const outcome = start.then(
        () => null,
        (error) => error,
      );
      await client.query('commit');
      expect(await outcome).toMatchObject({ code: 'bar_insufficient_stars' });
      expect(Number((await pool.query('select xp from users where id=$1', [a])).rows[0].xp)).toBe(
        2,
      );
      expect((await pool.query('select id from bar_game_matches')).rows).toHaveLength(0);
    } finally {
      client.release();
    }
  });
  it('rejects foreign, expired and changed stake requests without another debit',async()=>{
    const foreign=await proposeOchkoStake(pool,a);
    await expect(startOchkoStake(pool,b,{requestId:randomUUID(),offerId:foreign.offerId,stars: 2})).rejects.toMatchObject({code:'bar_offer_expired'});
    await pool.query('update bar_ochko_offers set expires_at=$2 where id=$1',[foreign.offerId,new Date(Date.now()-1)]);
    await expect(startOchkoStake(pool,a,{requestId:randomUUID(),offerId:foreign.offerId,stars: 2})).rejects.toMatchObject({code:'bar_offer_expired'});
    const offer=await proposeOchkoStake(pool,a),input={requestId:randomUUID(),offerId:offer.offerId,stars: 2};
    await startOchkoStake(pool,a,input);
    await expect(startOchkoStake(pool,a,{...input,stars:1})).rejects.toMatchObject({code:'bar_game_changed'});
    expect(Number((await pool.query('select xp from users where id=$1',[a])).rows[0].xp)).toBe(98);
  });
  it('processes independent ochko hands once despite a stale shared revision',async()=>{
    await queueGame(pool,a,'ochko');await queueGame(pool,b,'ochko');const id=(await gameLobby(pool,a)).matchId!;
    const data=(await pool.query('select data from bar_game_matches where id=$1',[id])).rows[0].data;
    data.ready=null;data.runtime.engineVersion=11;data.runtime.game=barOchko.createOchko(1,Date.now());Object.assign(data.runtime.game,{hands:[[0,4],[1,5]],scores:[13,13],deck:[20,21,22,23],done:[false,false],golden:[false,false],winner:null,actionSeq:[0,0],dealUntil:[0,0]});
    await pool.query('update bar_game_matches set data=$2 where id=$1',[id,data]);
    await Promise.all([actGame(pool,a,id,{requestId:randomUUID(),revision:0,action:{type:'ochko-hit',seq:1}}),actGame(pool,b,id,{requestId:randomUUID(),revision:0,action:{type:'ochko-hit',seq:1}})]);
    await expect(actGame(pool,a,id,{requestId:randomUUID(),revision:0,action:{type:'ochko-hit',seq:1}})).rejects.toMatchObject({statusCode:409});
    const game=(await pool.query('select data from bar_game_matches where id=$1',[id])).rows[0].data.runtime.game;
    expect(game.actionSeq).toEqual([1,1]);expect(game.hands.map((hand:number[])=>hand.length)).toEqual([3,3]);
  });
  it('preserves and locks naval preparation, hides enemy fleets, and starts after five seconds',async()=>{
    let v=await startComputer(pool,a,'timofey',randomUUID());
    expect(v.ready?.players).toEqual([1]);
    expect(v.ready!.expiresAt-v.serverNow).toBeGreaterThan(239000);
    expect(v.ready!.expiresAt-v.serverNow).toBeLessThanOrEqual(240000);
    expect(v.runtime.game.kind==='battleship' && v.runtime.game.ownShips).toEqual([]);
    await expect(actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ready'}})).rejects.toMatchObject({statusCode:409});
    v=await actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'naval-deploy',shipId:'carrier',seed:1}});
    expect(v.runtime.game.kind==='battleship' && v.runtime.game.ownShips.length).toBe(1);
    v=await actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'naval-shuffle',seed:777}});
    expect(v.runtime.game.kind).toBe('battleship');
    if(v.runtime.game.kind!=='battleship')throw Error('Expected naval board');
    const fleet=v.runtime.game.ownShips;
    expect(fleet).toEqual(barBattleship.fleet(777));expect('fleets' in v.runtime.game).toBe(false);
    v=await actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ready'}});
    await expect(actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'naval-shuffle',seed:778}})).rejects.toMatchObject({statusCode:409});
    const clock=vi.spyOn(Date,'now').mockReturnValue(v.ready!.startsAt!);
    try{v=await readGame(pool,a,v.id);expect(v.ready).toBeNull();if(v.runtime.game.kind!=='battleship')throw Error('Expected naval');expect(v.runtime.game.ownShips).toEqual(fleet);expect(v.runtime.game.phase).toBe('battle');}finally{clock.mockRestore();}
  });
  it.each([[4,0],[4,40],[5,0],[5,40]] as const)('charges once for %i rounds and keeps challenge and next retries idempotent (seed %i)',async(rounds,seed)=>{
    vi.mocked(ochkoDeck.createPrivateOchko).mockImplementation((now,version=12,character=true)=>version>=12?barOchkoSeries.create(Array.from({length:36},(_,i)=>35-i),now,character,seed,rounds === 5 ? 3000 : undefined,rounds):barOchko.createOchko(1,now));
    let now=Date.now();const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
    try{
      const offer=await proposeOchkoStake(pool,a);let v=await startOchkoStake(pool,a,{requestId:randomUUID(),offerId:offer.offerId,stars: 2});
      for(let round=1;round<=rounds;round++){
        if(v.runtime.game.kind!=='ochko')throw Error('Expected ochko');
        if(v.runtime.game.series?.phase==='countdown'){
          now=v.runtime.game.series.nextAt;
          v=await readGame(pool,a,v.id);
          if(v.runtime.game.kind!=='ochko')throw Error('Expected ochko');
        }
        now=Math.max(...v.runtime.game.dealUntil);
        v=await readGame(pool,a,v.id);
        if(v.runtime.game.kind!=='ochko')throw Error('Expected ochko');
        if(!v.runtime.game.done[0])v=await actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ochko-stand',seq:v.runtime.game.actionSeq[0]+1,round}});
        now+=20000;v=await readGame(pool,a,v.id);
        const raw=(await pool.query('select data from bar_game_matches where id=$1',[v.id])).rows[0].data;
        now=raw.runtime.game.series.reviewAt;v=await readGame(pool,a,v.id);
        expect(v.stake?.payout).toBeNull();expect(v.runtime.game.winner).toBeNull();
        if(round===1){
          if(v.runtime.game.kind!=='ochko'||!v.runtime.game.series)throw Error('Expected series');
          const before=[...v.runtime.game.series.totals];
          const challenge={requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ochko-challenge' as const,round}};
          const [first,retry]=await Promise.all([actGame(pool,a,v.id,challenge),actGame(pool,a,v.id,challenge)]);
          v=first;if(v.runtime.game.kind!=='ochko'||retry.runtime.game.kind!=='ochko')throw Error('Expected ochko');
          expect(v.runtime.game.series?.totals).toEqual(retry.runtime.game.series?.totals);
          expect(v.runtime.game.series?.challengeResult).toBe(seed===0?'wrong':'correct');
          expect(v.runtime.game.series?.totals[0]).toBe(before[0]!-(seed===0?3:0));
          expect(v.runtime.game.series?.totals[1]).toBe(seed===0?before[1]:raw.runtime.game.actualAward);
        }
        const next={requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ochko-next' as const,round}};
        v=await actGame(pool,a,v.id,next);await actGame(pool,a,v.id,next);
        if(round<rounds)await expect(actGame(pool,a,v.id,{requestId:randomUUID(),revision:v.runtime.revision,action:{type:'ochko-next',round}})).rejects.toMatchObject({statusCode:409});
      }
      expect(v.runtime.game.winner).not.toBeNull();
      if(v.runtime.game.kind!=='ochko')throw Error('Expected ochko');
      expect(v.runtime.game.series?.history).toHaveLength(rounds);
      expect((await pool.query("select id from bar_visitor_receipts where user_id=$1 and id=$2 and kind='game'",[a,v.id])).rows).toHaveLength(1);
      expect(v.stake?.payout).toBe(v.runtime.game.winner === 0 ? 4 : v.runtime.game.winner === 1 ? 0 : 2);
      const before=Number((await pool.query('select xp from users where id=$1',[a])).rows[0].xp);
      await readGame(pool,a,v.id);await tickGames(pool);
      expect(Number((await pool.query('select xp from users where id=$1',[a])).rows[0].xp)).toBe(before);
      expect((await pool.query("select * from currency_ledger where metadata->>'bar_game_match_id'=$1 and reason='bar_ochko_stake'",[v.id])).rows).toHaveLength(1);
    }finally{clock.mockRestore();}
  });
  it.each(['darts','billiards','checkers','ochko','armwrestling','battleship'] as const)('persists %s invitations and one decline across retries', async kind => {
    const [first, retry] = await Promise.all([inviteGame(pool,a,b,kind),inviteGame(pool,a,b,kind)]);
    expect(retry.id).toBe(first.id);
    const unread = await pool.query('select m.id from messages m join chat_members cm on cm.chat_id=m.chat_id and cm.user_id=$1 where m.sender_id<>$1 and m.created_at>cm.last_read_at',[b]);
    expect(unread.rows).toHaveLength(1);
    expect((await pool.query("select * from messages where metadata->>'type'='bar_game_invite'")).rows).toHaveLength(1);
    await expect(respondGame(pool,c,first.id,'accept')).rejects.toMatchObject({statusCode:404});
    await Promise.all([respondGame(pool,b,first.id,'decline'),respondGame(pool,b,first.id,'decline')]);
    const messages = (await pool.query('select metadata,sender_id from messages order by created_at')).rows;
    expect(messages).toHaveLength(2);
    expect(messages[0].metadata).toMatchObject({status:'declined',kind,capacity:2});
    expect(messages[1].sender_id).toBe(b);
  });
  it('updates the chat card and keeps one accept message for concurrent accepts', async () => {
    const invitation=await inviteGame(pool,a,b,'darts');
    const [first,second]=await Promise.all([respondGame(pool,b,invitation.id,'accept'),respondGame(pool,b,invitation.id,'accept')]);
    expect(first.matchId).toBe(second.matchId);
    const rows=(await pool.query("select metadata from messages where metadata->>'type'='bar_game_invite'")).rows;
    expect(rows[0].metadata).toMatchObject({status:'accepted',matchId:first.matchId});
    expect((await pool.query('select id from messages')).rows).toHaveLength(2);
  });
  it('expires a chat invitation without a second message', async () => {
    const invitation=await inviteGame(pool,a,b,'darts');
    await pool.query("update bar_game_invites set expires_at=now()-interval '1 second' where id=$1",[invitation.id]);
    await gameLobby(pool,b);
    expect((await pool.query('select metadata from messages')).rows).toHaveLength(1);
    expect((await pool.query('select metadata from messages')).rows[0].metadata.status).toBe('expired');
  });

  it('keeps ordinary chat sends independently committed and unread', async () => {
    const {chatId}=await findOrCreateDM(pool,a,b);
    const message=await sendMessage(pool,{chatId,senderId:a,content:'Обычное сообщение'});
    expect((await pool.query('select id from messages where id=$1',[message.id])).rows).toHaveLength(1);
    const unread=await pool.query('select m.id from messages m join chat_members cm on cm.chat_id=m.chat_id and cm.user_id=$1 where m.sender_id<>$1 and m.created_at>cm.last_read_at',[b]);
    expect(unread.rows).toHaveLength(1);
  });
  it('cancels once and rolls back an invitation if saving its chat card fails', async () => {
    const invitation=await inviteGame(pool,a,b,'darts');
    await Promise.all([respondGame(pool,a,invitation.id,'cancel'),respondGame(pool,a,invitation.id,'cancel')]);
    expect((await pool.query("select id from messages where metadata->>'inviteId'=$1",[invitation.id])).rows).toHaveLength(2);
    await pool.query(`create function reject_invite_card() returns trigger language plpgsql as $$ begin raise exception 'test rejection'; end $$;
      create trigger test_reject_invite before insert on messages for each row execute function reject_invite_card();`);
    try {
      await expect(inviteGame(pool,a,b,'darts')).rejects.toThrow('test rejection');
      expect((await pool.query("select id from bar_game_invites where status='pending'")).rows).toHaveLength(0);
    } finally {
      await pool.query('drop trigger test_reject_invite on messages; drop function reject_invite_card()');
    }
  });

});
