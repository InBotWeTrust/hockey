import { defaultVisitorSettings } from '../../src/bar/visitorRules.js';
import {
  admitVisitorGame,
  purchaseVisitorProduct,
  readVisitorSettings,
  visitorState,
} from '../../src/bar/visitorService.js';
import { careerBarCatalog } from '../../src/achievements/careerBarCatalog.js';
import { durakTable } from '@hockey/game-core';
import { commandCardRoom, readCardRoom, joinCardRoom } from '../../src/bar/durakRooms.js';
import { assertNewGamesFree } from '../../src/bar/games/admission.js';
import { actGame } from '../../src/bar/games/service.js';
import { createMatch } from '@hockey/game-core';
import { durak } from '@hockey/game-core';
import { createDurakAchievementTelemetry } from '../../src/bar/durakAchievementAdapter.js';
import { startMariaMatch, getMariaMatch, assertFree } from '../../src/bar/durakService.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  observeBarFeats,
  recordBarGameResult,
  recordBarMessage,
  recordBarCardPurchase,
} from '../../src/achievements/barProgress.js';
import { claimCurrentAchievementStage } from '../../src/achievements/claimStage.js';
import { fetchAchievementCatalogueForUser } from '../../src/achievements/service.js';
describe.skipIf(!hasIntegrationEnv)('bar live reward lifecycle', () => {
  let pool: Pool;
  const at = new Date('2027-01-02T20:00:00Z');
  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, fileURLToPath(new URL('../../db/migrations', import.meta.url)));
    await pool.query("update bar_achievement_launch set started_at='2027-01-01Z'");
  }, 60000);
  afterAll(async () => {
    await pool?.end();
  });
  async function user(amateur = true) {
    const id = randomUUID();
    await pool.query(
      "insert into users(id,display_name,timezone,amateur_onboarding_completed) values($1,'Bar integration','Europe/Moscow',$2)",
      [id, amateur],
    );
    return id;
  }
  async function transaction(run: (c: PoolClient) => Promise<void>) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await run(c);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  }
  async function result(
    id: string,
    eventId = randomUUID(),
    won = true,
    opponentId = 'daria',
    startedAt = at,
  ) {
    await transaction((c) =>
      recordBarGameResult(c, {
        eventId,
        game: 'darts',
        occurredAt: at,
        startedAt,
        mode: 'character',
        participants: [{ userId: id, opponentId, won, qualifiers: {} }],
      }),
    );
    return eventId;
  }
  const card = async (id: string, achievementId: string) =>
    (await fetchAchievementCatalogueForUser(pool, id)).find((a) => a.id === achievementId)!;
  it('applies the migrated allowances across purchase, retry, expiry and local reset', async () => {
    const id = await user();
    const { revision, settings } = await readVisitorSettings(pool);
    expect({ ...settings, products: settings.products.filter((p) => p.kind !== 'cue') })
      .toEqual(defaultVisitorSettings);
    await pool.query('update users set xp=303 where id=$1', [id]);
    const input = {
      id: randomUUID(),
      productId: 'visitor-card',
      currency: 'stars' as const,
      expectedRevision: revision,
      expectedPrice: 300,
    };
    const buy = () => purchaseVisitorProduct(pool, id, input);
    const play = (c: PoolClient, character: string, time: number) =>
      admitVisitorGame(c, id, character, randomUUID(), time);
    const purchased = await buy();
    const end = Date.parse(purchased.card.expiresAt!);
    expect(end - Date.parse(purchased.serverNow)).toBe(30 * 86400000);
    expect((await buy()).card).toEqual(purchased.card);
    expect((await pool.query('select xp from users where id=$1', [id])).rows[0].xp).toBe(3);
    // Shift expiry to noon in Moscow so it never coincides with the daily reset.
    const expiry = Math.floor(end / 86400000) * 86400000 + 9 * 3600000;
    await pool.query('update bar_visitor_accounts set expires_at=$2 where user_id=$1', [
      id,
      new Date(expiry),
    ]);
    const lastTick = expiry - 1;
    await transaction(async (c) => {
      for (let i = 0; i < 5; i++) await play(c, 'grigory', lastTick);
      const state = await visitorState(c, id, lastTick);
      expect(state.messages.remaining).toBe(50);
      expect(state.games.byCharacter).toMatchObject({ grigory: 0, daria: 5 });
    });
    await expect(transaction((c) => play(c, 'grigory', lastTick)))
      .rejects.toMatchObject({ code: 'bar_game_limit' });
    await transaction(async (c) => {
      await play(c, 'daria', lastTick);
      const expired = await visitorState(c, id, expiry);
      expect(expired.card.active).toBe(false);
      expect(expired.messages.remaining).toBe(10);
      expect(expired.games.remaining).toBe(0);
      const reset = Date.parse(expired.resetAt);
      expect((await visitorState(c, id, reset)).games.remaining).toBe(2);
      await play(c, 'daria', reset);
      await play(c, 'grigory', reset);
      expect((await visitorState(c, id, reset)).games.byCharacter.oleg).toBe(0);
    });
  });
  it('checks the candidate catalog without changing pending rewards',()=>{
    const draft=careerBarCatalog();
    expect(new Set(draft.map(d=>d.id)).size).toBe(38);
    expect(draft.filter(d=>d.mode==='online')).toHaveLength(37);
    const levels=draft.flatMap(d=>d.levels);
    expect(levels).toHaveLength(127);
    expect(levels.reduce((sum,l)=>sum+l.stars,0)).toBe(3247);
  });
  it('keeps online streaks and revenge independent from character games and counts one visit',async()=>{
    const id=await user(),opponentId=await user();
    const play=(won:boolean)=>transaction(c=>recordBarGameResult(c,{eventId:randomUUID(),game:'darts',occurredAt:at,startedAt:at,mode:'online',participants:[{userId:id,opponentId,won,qualifiers:{}}]}));
    await play(false);
    await result(id);
    await play(true);
    await result(id,randomUUID(),false);
    await play(true);
    await transaction(c=>recordBarMessage(c,id,randomUUID(),'daria',at,false));
    expect((await card(id,'bar-5-online')).isClaimable).toBe(true);
    expect((await card(id,'bar-2-online')).isClaimable).toBe(true);
    expect((await pool.query('select day from bar_achievement_days where user_id=$1',[id])).rows).toHaveLength(1);
  });
  it('seeds every approved task/stage without historical progress', async () => {
    const id = await user();
    const list = await fetchAchievementCatalogueForUser(pool, id);
    const bar = list.filter((a) => a.category === 'bar');
    expect(bar).toHaveLength(102);
    expect(bar.every((a) => !a.isClaimable)).toBe(true);
    expect(
      (
        await pool.query(
          "select count(*)::int as n,sum(reward_stars)::int as reward from achievement_stages where achievement_id like 'bar-%'",
        )
      ).rows[0],
    ).toEqual({ n: 290, reward: 10589 });
    await result(id, randomUUID(), true, 'daria', new Date('2026-12-31Z'));
    expect((await card(id, 'bar-1-character')).stage?.progressValue).toBe(0);
  });
  it('hides Elina for beginners and amateurs without deleting the task history', async () => {
    for (const amateur of [false, true]) {
      const id = await user(amateur);
      const cards = await fetchAchievementCatalogueForUser(pool, id);
      expect(cards.some((card) => card.id === 'bar-53-social')).toBe(false);
    }
    expect(
      (await pool.query("select availability from achievements where id='bar-53-social'")).rows[0],
    ).toEqual({ availability: 'hidden' });
  });
  it('releases a paused legacy restricted NPC game for a novice', async () => {
    const id = await user(false),
      matchId = randomUUID();
    const now = at.getTime();
    const runtime = createMatch('checkers', 0, now, true, 1);
    await pool.query(
      `insert into bar_game_matches(id,kind,player_a,character,data) values($1,'checkers',$2,'arsenich',$3)`,
      [
        matchId,
        id,
        JSON.stringify({
          runtime,
          ready: null,
          starter: 0,
          rulesClock: { elapsed: 0, pausedAt: now },
        }),
      ],
    );
    await transaction((c) => assertNewGamesFree(c, id, now));
    const stored = (
      await pool.query('select ended_at,data from bar_game_matches where id=$1', [matchId])
    ).rows[0];
    expect(stored.ended_at).not.toBeNull();
    expect(stored.data.runtime.reason).toBe('technical');
  });

  it('releases a legacy waiting card room before starting an accessible game', async () => {
    const id = await user(true);
    await joinCardRoom(pool, id, 2, false);
    await pool.query('update users set amateur_onboarding_completed=false where id=$1', [id]);
    await transaction((c) => assertFree(c, id, Date.now()));
    expect(
      (await pool.query('select 1 from bar_card_room_players where user_id=$1', [id])).rowCount,
    ).toBe(0);
  });

  it('releases a legacy online restricted match when its second player is a novice', async () => {
    const amateur = await user(true),
      novice = await user(false),
      matchId = randomUUID();
    const now = at.getTime();
    const runtime = createMatch('checkers', 0, now, false, 1);
    await pool.query(
      `insert into bar_game_matches(id,kind,player_a,player_b,character,data) values($1,'checkers',$2,$3,null,$4)`,
      [matchId, amateur, novice, JSON.stringify({ runtime, ready: null, starter: 0 })],
    );
    await transaction((c) => assertNewGamesFree(c, novice, now));
    const stored = (
      await pool.query('select ended_at,data from bar_game_matches where id=$1', [matchId])
    ).rows[0];
    expect(stored.ended_at).not.toBeNull();
    expect(stored.data.runtime.reason).toBe('technical');
  });

  it('pays a first-visit clearance once per mode with no historical progress', async () => {
    const id = await user(false);
    for (const mode of ['character', 'online'] as const) {
      const achievement = 'bar-55-' + mode;
      expect((await card(id, achievement)).isClaimable).toBe(false);
      const event = randomUUID();
      const observe = () => transaction((c) => observeBarFeats(c, id, event, at, { 55: 1 }, mode));
      await observe();
      await observe();
      expect((await card(id, achievement)).stage?.total).toBe(1);
      expect((await card(id, achievement)).isClaimable).toBe(true);
      await transaction(async (c) => {
        const reward = await claimCurrentAchievementStage(c, id, achievement, at);
        expect(reward.rewards).toMatchObject({ stars: 25, experience: 25 });
      });
      await expect(
        transaction(async (c) => {
          await claimCurrentAchievementStage(c, id, achievement, at);
        }),
      ).rejects.toThrow();
    }
    expect(
      (await pool.query('select xp,experience from users where id=$1', [id])).rows[0],
    ).toMatchObject({ xp: 50, experience: 50 });
  });
  it('requires a fresh pool visit for each scoring-run stage in each mode', async () => {
    const id = await user(false);
    for (const mode of ['character', 'online'] as const) {
      const achievement = 'bar-56-' + mode;
      expect((await card(id, achievement)).isClaimable).toBe(false);
      await transaction((c) => observeBarFeats(c, id, randomUUID(), at, { 56: 5 }, mode));
      // A shorter later visit does not discard an already achieved peak.
      await transaction((c) => observeBarFeats(c, id, randomUUID(), at, { 56: 1 }, mode));
      for (const [index, stars] of [3, 5, 8, 12, 20].entries()) {
        if (index > 0) {
          expect((await card(id, achievement)).isClaimable).toBe(false);
          await transaction((c) => observeBarFeats(c, id, randomUUID(), at, { 56: 5 }, mode));
        }
        expect((await card(id, achievement)).isClaimable).toBe(true);
        await transaction(async (c) => {
          const reward = await claimCurrentAchievementStage(c, id, achievement, at);
          expect(reward.rewards).toMatchObject({ stars, experience: stars });
        });
      }
      await expect(
        transaction(async (c) => {
          await claimCurrentAchievementStage(c, id, achievement, at);
        }),
      ).rejects.toThrow();
    }
    expect(
      (await pool.query('select xp,experience from users where id=$1', [id])).rows[0],
    ).toMatchObject({ xp: 96, experience: 96 });
  });
  it('pays single-shot double/triple tasks once in each separate mode', async () => {
    const id = await user(false);
    for (const mode of ['character', 'online'] as const) {
      expect((await card(id, 'bar-57-' + mode)).isClaimable).toBe(false);
      expect((await card(id, 'bar-58-' + mode)).isClaimable).toBe(false);
      const event = randomUUID();
      await transaction((c) => observeBarFeats(c, id, event, at, { 57: 1, 58: 1 }, mode));
      await transaction((c) => observeBarFeats(c, id, event, at, { 57: 1, 58: 1 }, mode));
      for (const [number, stars] of [
        [57, 5],
        [58, 10],
      ]) {
        const achievement = 'bar-' + number + '-' + mode;
        expect((await card(id, achievement)).stage?.total).toBe(1);
        expect((await card(id, achievement)).isClaimable).toBe(true);
        await transaction(async (c) => {
          const reward = await claimCurrentAchievementStage(c, id, achievement, at);
          expect(reward.rewards).toMatchObject({ stars, experience: stars });
        });
        await expect(
          transaction(async (c) => {
            await claimCurrentAchievementStage(c, id, achievement, at);
          }),
        ).rejects.toThrow();
      }
    }
    expect(
      (await pool.query('select xp,experience from users where id=$1', [id])).rows[0],
    ).toMatchObject({ xp: 30, experience: 30 });
  });
  it('requires a fresh exact pool margin after each stage opens', async () => {
    const id = await user();
    const observe = async (level: number) =>
      transaction((c) => observeBarFeats(c, id, randomUUID(), at, { 9: level }, 'character'));
    await observe(4);
    expect((await card(id, 'bar-9-character')).isClaimable).toBe(false);
    expect((await card(id, 'bar-9-character')).stage?.progressValue).toBe(0);
    await observe(1);
    expect((await card(id, 'bar-9-character')).isClaimable).toBe(true);
    await transaction(async (c) => {
      await claimCurrentAchievementStage(c, id, 'bar-9-character', at);
    });
    expect((await card(id, 'bar-9-character')).isClaimable).toBe(false);
    for (const level of [2, 3]) {
      await observe(level);
      expect((await card(id, 'bar-9-character')).isClaimable).toBe(true);
      await transaction(async (c) => {
        await claimCurrentAchievementStage(c, id, 'bar-9-character', at);
      });
    }
    expect((await card(id, 'bar-9-character')).isClaimable).toBe(false);
    await observe(4);
    expect((await card(id, 'bar-9-character')).isClaimable).toBe(true);
  });
  it('deduplicates results and pays each claimed stage once, retaining progress while waiting', async () => {
    const id = await user();
    const event = await result(id);
    await result(id, event);
    for (let i = 0; i < 5; i++) await result(id);
    expect((await card(id, 'bar-1-character')).isClaimable).toBe(true);
    await transaction(async (c) => {
      const r = await claimCurrentAchievementStage(c, id, 'bar-1-character', at);
      expect(r.rewards).toMatchObject({ stars: 3, experience: 3 });
    });
    const second = await card(id, 'bar-1-character');
    expect(second.stage).toMatchObject({ current: 2, progressValue: 6, targetValue: 5 });
    expect(second.isClaimable).toBe(true);
    await transaction(async (c) => {
      const r = await claimCurrentAchievementStage(c, id, 'bar-1-character', at);
      expect(r.rewards.stars).toBe(7);
    });
    await expect(
      transaction(async (c) => {
        await claimCurrentAchievementStage(c, id, 'bar-1-character', at);
      }),
    ).rejects.toThrow();
    expect(
      (await pool.query('select xp,experience from users where id=$1', [id])).rows[0],
    ).toMatchObject({ xp: 10, experience: 10 });
  });
  it('keeps opponents/modes separate and awards immediate rematch only after an actual loss', async () => {
    const id = await user();
    await result(id, randomUUID(), false);
    await result(id);
    expect((await card(id, 'bar-5-character')).isClaimable).toBe(true);
    expect((await card(id, 'bar-1-online')).isClaimable).toBe(false);
  });
  it('deduplicates visits by player-local date and meetings require a reply', async () => {
    const id = await user();
    const message = randomUUID();
    await transaction(async (c) => {
      await recordBarMessage(c, id, message, 'igor', at, false);
      await recordBarMessage(c, id, message, 'igor', at, false);
    });
    expect((await card(id, 'bar-44-social')).stage?.progressValue).toBe(1);
    expect((await card(id, 'bar-45-social')).isClaimable).toBe(false);
    await transaction((c) => recordBarMessage(c, id, message, 'igor', at, true));
    expect((await card(id, 'bar-45-social')).isClaimable).toBe(true);
    await transaction((c) =>
      recordBarMessage(c, id, randomUUID(), 'igor', new Date('2027-01-02T21:00:00Z'), false),
    );
    expect((await card(id, 'bar-44-social')).stage?.progressValue).toBe(1); // completed stage frozen; totals still grow
    expect(
      (
        await pool.query(
          "select value from bar_achievement_totals where user_id=$1 and achievement_id='bar-44-social'",
          [id],
        )
      ).rows[0].value,
    ).toBe(2);
  });
  it('credits a new card purchase/extension once and redacts unavailable character data', async () => {
    const id = await user(false);
    await transaction((c) => recordBarCardPurchase(c, id, randomUUID(), at));
    expect((await card(id, 'bar-54-social')).isClaimable).toBe(true);
    const cards = (await fetchAchievementCatalogueForUser(pool, id)).filter(
      (a) => a.category === 'bar' && a.accessRequirement,
    );
    expect(cards).toHaveLength(45);
    expect(JSON.stringify(cards)).not.toMatch(/Арсенич|Тимофей|Мария|Элина/);
    expect(cards.filter((a) => a.barGroup === 'checkers')).toHaveLength(14);
    expect(cards.every((a) => !a.bar && !a.stage && a.rewardStars === 0)).toBe(true);
    await expect(
      transaction(async (c) => {
        await claimCurrentAchievementStage(c, id, 'bar-36-online', at);
      }),
    ).rejects.toThrow('Любитель');
  });
  it('runs Maria from a trusted state and hides her cards in the response', async () => {
    await pool.query("update bar_achievement_launch set started_at=now()-interval '1 minute'");
    const id = await user();
    const v = await startMariaMatch(pool, id);
    expect(v.hand).toHaveLength(6);
    expect(v.opponentCount).toBe(6);
    expect(v).not.toHaveProperty('hands');
    expect(v).not.toHaveProperty('telemetry');
    const next = await getMariaMatch(pool, id, v.id, { revision: v.revision, action: 'surrender' });
    expect(next.result).toBe(1);
    expect((await card(id, 'bar-36-character')).isClaimable).toBe(false);
  });

  it('credits an actual legal Maria win, waits for claim and ignores a replayed final action', async () => {
    const id = await user();
    const initial = await startMariaMatch(pool, id);
    const c = (suit: durak.Suit, rank: number) => ({ id: `${suit}-${rank}`, suit, rank });
    const g: durak.Game = {
      ...durak.createGame(() => 0.4),
      attacker: 0,
      trump: 'clubs',
      deck: [],
      table: [],
      discard: [],
      limit: 2,
      phase: 'attack',
      hands: [
        [c('hearts', 6), c('clubs', 6)],
        [c('diamonds', 9), c('spades', 9)],
      ],
      result: null,
    };
    await pool.query('update bar_maria_matches set state=$2 where id=$1', [
      initial.id,
      JSON.stringify({ game: g, telemetry: createDurakAchievementTelemetry(g) }),
    ]);
    let v = await getMariaMatch(pool, id, initial.id, {
      revision: g.revision,
      action: { type: 'play', cardId: 'hearts-6' },
    });
    await pool.query(
      "update bar_maria_matches set deadline_at=now()-interval '1 second' where id=$1",
      [v.id],
    );
    v = await getMariaMatch(pool, id, v.id);
    expect(v.phase).toBe('taking');
    v = await getMariaMatch(pool, id, v.id, {
      revision: v.revision,
      action: { type: 'play', cardId: 'clubs-6' },
    });
    const revision = v.revision;
    v = await getMariaMatch(pool, id, v.id, { revision, action: { type: 'finish' } });
    expect(v.result).toBe(0);
    expect(
      (
        await pool.query('select provenance,result from bar_computer_card_history where id=$1', [
          v.id,
        ])
      ).rows[0],
    ).toEqual({ provenance: 'server', result: 'win' });
    await getMariaMatch(pool, id, v.id, { revision, action: { type: 'finish' } });
    expect((await card(id, 'bar-36-character')).isClaimable).toBe(true);
    expect((await card(id, 'bar-39-character')).isClaimable).toBe(true);
    expect((await pool.query('select xp from users where id=$1', [id])).rows[0].xp).toBe(0);
    await transaction(async (client) => {
      const r = await claimCurrentAchievementStage(client, id, 'bar-36-character', new Date());
      expect(r.rewards.stars).toBe(3);
    });
    expect(
      (await pool.query('select xp,experience from users where id=$1', [id])).rows[0],
    ).toMatchObject({ xp: 3, experience: 3 });
  });

  it('observes an actual checkers command and its server-confirmed win exactly once', async () => {
    const id = await user(),
      matchId = randomUUID(),
      now = Date.now();
    const r = createMatch('checkers', 0, now, true, 1);
    if (r.game.kind !== 'checkers') throw Error('checkers');
    r.game.board = Array(64).fill(0);
    r.game.board[42] = 1;
    r.game.board[35] = -2;
    r.game.positions = {};
    await pool.query(
      "insert into bar_game_matches(id,kind,player_a,character,data) values($1,'checkers',$2,'arsenich',$3)",
      [
        matchId,
        id,
        JSON.stringify({ runtime: r, starter: 0, ready: null, achievementStartedAt: now }),
      ],
    );
    const input = {
      requestId: randomUUID(),
      revision: r.revision,
      action: { type: 'checkers' as const, path: [42, 28] },
    };
    const won = await actGame(pool, id, matchId, input);
    expect(won.runtime.game.winner).toBe(0);
    await actGame(pool, id, matchId, input);
    expect((await card(id, 'bar-13-character')).isClaimable).toBe(true);
    expect((await card(id, 'bar-17-character')).isClaimable).toBe(true);
  });
  it('credits an online table participant at their own finish before the rest of the table ends', async () => {
    const seats = [await user(), await user(), await user()],
      id = randomUUID();
    const c = (suit: durak.Suit, rank: number) => ({ id: `${suit}-${rank}`, suit, rank });
    const game = durakTable.createTable(3, () => 0.4);
    game.hands = [[c('clubs', 6)], [c('hearts', 9), c('spades', 9)], [c('diamonds', 9)]];
    Object.assign(game, {
      deck: [],
      table: [],
      discard: [],
      attacker: 0,
      defender: 1,
      turn: 0,
      limit: 2,
      trump: 'clubs',
      phase: 'attack',
    });
    const data = {
      seats,
      capacity: 3,
      owner: seats[0],
      status: 'playing',
      ready: seats,
      searchUntil: null,
      countdownAt: null,
      proposed: false,
      revision: 0,
      game,
      deadline: Date.now() + 30000,
      achievementStartedAt: Date.now(),
      achievementTelemetry: createDurakAchievementTelemetry(game),
    };
    await pool.query('insert into bar_card_rooms(id,data) values($1,$2)', [
      id,
      JSON.stringify(data),
    ]);
    let revision = 0;
    for (const [p, action] of [
      [0, { type: 'play', cardId: 'clubs-6' }],
      [1, { type: 'take' }],
      [0, { type: 'pass' }],
      [2, { type: 'pass' }],
    ] as [number, durakTable.TableAction][]) {
      const v = await commandCardRoom(pool, seats[p]!, id, revision, { type: 'move', action });
      revision = v.revision;
    }
    const finished = await readCardRoom(pool, seats[0]!, id);
    expect(finished.status).toBe('playing');
    expect(finished.seats[0]?.status).toBe('won');
    expect((await card(seats[0]!, 'bar-36-online')).isClaimable).toBe(true);
    expect((await card(seats[1]!, 'bar-36-online')).isClaimable).toBe(false);
  });
});
