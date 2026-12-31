import {GAME_CORE_VERSION,classicShot,deriveShotSeed,getSessionPhaseOffsets} from '@hockey/game-core';
import { createCareerGoalie } from '../../src/progression/career.js';
import { readFile } from 'node:fs/promises';
import { drainDuelShotProgress, enqueueDuelShotProgress } from '../../src/duel/amateur/shotProgress.js';
import { renewRuntimeLease } from '../../src/duel/amateur/fight/runtime/persistence.js';
import { randomUUID } from 'node:crypto';
import { startFightWorker } from '../../src/duel/amateur/fight/worker.js';
import { WebSocket } from 'ws';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { Client, type Pool, type PoolClient } from 'pg';
import { getGameplayLockState } from '../../src/duel/gameplayLocks.js';
import { buildApp } from '../../src/app.js';
import { createJwt } from '../../src/auth/jwt.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
} from '../helpers/testDb.js';
import { waitForBlockedWriter } from '../helpers/postgresLocks.js';
import { reconcileCompletedMonthlyRating } from '../../src/duel/amateur/monthlyRewards.js';
import { getBlockedPlayoffOpponentIds } from '../../src/duel/amateur/playoffOpponentLock.js';
import { rescheduleTournamentFixture } from '../../src/tournament/service.js';
import { openFirstAchievementStages } from '../../src/achievements/stageProgress.js';
import { observeCareerActivityStreak } from '../../src/achievements/service.js';

interface QueryPlanNode {
  'Index Name'?: string;
  'Index Cond'?: string;
  'Relation Name'?: string;
  'Actual Rows'?: number;
  'Actual Loops'?: number;
  Plans?: QueryPlanNode[];
}

function queryPlanNodes(node: QueryPlanNode): QueryPlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(queryPlanNodes)];
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');

const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';
const DAILY_SEED_SECRET = 'daily-seed-secret-at-least-16!!';

const SPEEDS = [
  {
    periodNumber: 1,
    goalFrequency: 0.55,
    goalieFrequency: 0.65,
    shooterFrequency: 0.8,
    puckSpeedPerMs: 1.3,
  },
];

function speedsFor(totalPeriods: number) {
  return Array.from({ length: totalPeriods }, (_, index) => ({
    ...SPEEDS[0]!,
    periodNumber: index + 1,
  }));
}

describe.skipIf(!hasIntegrationEnv)('/duel/amateur/*', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  let userA: string;
  let userB: string;
  let tokenA: string;
  let tokenB: string;
  let homeArenaGameOrder = 10_000;
  let timingLogCapture: unknown[][] | undefined;

  beforeAll(async () => {
    const initPool = createTestPool();
    await resetDatabase(initPool);
    await applyMigrations(initPool, MIGRATIONS_DIR);
    await initPool.end();
    const redis = createTestRedis();
    await resetRedis(redis);
    redis.disconnect();

    app = await buildApp({
      duelFightRuntimeRecoveryEnabled: true,
      config: {
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: 3000,
        LOG_LEVEL: 'warn',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET,
        REFRESH_SECRET,
        TELEGRAM_BOT_TOKEN: 'test-bot-token',
        DAILY_SEED_SECRET,
      },
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
    pool = app.pg;
    app.addHook('onRequest', async (req) => {
      if (timingLogCapture && req.routeOptions.url === '/duel/amateur/matches/:matchId/shot') {
        vi.spyOn(req.log, 'warn').mockImplementation((...args) => {
          timingLogCapture?.push(args);
        });
      }
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    timingLogCapture = undefined;
    await pool.query(
      `truncate users, auth_providers, user_equipment, user_sticks,
              user_currency_account, user_inventory_item,
              amateur_duel_template, amateur_duel_match, amateur_duel_participant,
              amateur_duel_period_log, amateur_duel_rating, amateur_duel_matchmaking_ticket,
              currency_ledger, monthly_duel_rating_season,
              training_session, day_pool, period_log, shot_session, event_log,
              chats, chat_members, messages, message_reactions, push_delivery_log
              restart identity cascade`,
    );
    const a = await findOrCreateTelegramUser(pool, {
      providerUid: 'amateur-a',
      displayName: 'Player A',
      timezone: 'Europe/Moscow',
    });
    const b = await findOrCreateTelegramUser(pool, {
      providerUid: 'amateur-b',
      displayName: 'Player B',
      timezone: 'Europe/Moscow',
    });
    userA = a.id;
    userB = b.id;
    await pool.query(`update users set level = 2 where id = any($1::uuid[])`, [[userA, userB]]);
    await pool.query(
      `insert into user_currency_account (user_id, balance)
       values ($1, 100), ($2, 100)
       on conflict (user_id) do update set balance = excluded.balance, reserved_balance = 0`,
      [userA, userB],
    );
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'false'::jsonb, 'Турниры включены', 'test reset')
       on conflict (key) do update set value = excluded.value`,
    );
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    tokenA = await jwt.issueAccessToken({ sub: userA });
    tokenB = await jwt.issueAccessToken({ sub: userB });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'false'::jsonb, 'Турниры включены', 'test cleanup')
       on conflict (key) do update set value = excluded.value`,
    );
  });

  function auth(token: string) {
    return { authorization: `Bearer ${token}` };
  }

  async function createTemplate(
    opts: {
      startsAt?: string;
      endsAt?: string;
      stake?: number;
      fee?: number;
      ranked?: boolean;
      variant?: 'classic' | 'time_attack';
      duelKind?: 'express' | 'express_plus' | 'classic' | 'sniper' | 'marathon' | 'rhythm';
      periodRules?: Array<{
        periodNumber: number;
        mode: 'quota' | 'time_attack';
        durationMs: number;
        shotsLimit: number | null;
      }>;
      totalPeriods?: number;
      periodDurationMs?: number;
      breakDurationMs?: number;
      challengeTtlMs?: number;
      readyDurationMs?: number;
      winStarReward?: number;
      matchmakingVenuePolicy?: 'neutral_default' | 'random_participant_home' | 'random_unselected';
    } = {},
  ) {
    const startsAt = opts.startsAt ?? '2026-01-01T00:00:00.000Z';
    const endsAt = opts.endsAt ?? '2100-01-01T00:00:00.000Z';
    const { rows } = await pool.query<{ id: string }>(
      `insert into amateur_duel_template
         (title, description, starts_at, ends_at, duel_kind, total_periods, shots_per_period,
          period_duration_ms, break_duration_ms, goalie_id, period_speed_presets,
          stake_amount, entry_fee_amount, ranked_enabled, duel_variant, period_rules,
          challenge_ttl_ms, ready_duration_ms, win_star_reward, matchmaking_venue_policy)
       values ('Test duel', '', $1, $2, $10, $6, 1, $7, $12, 'rookie', $3, $4, $5, $8, $9, $11,
               $13, $14, $15, $16)
       returning id`,
      [
        startsAt,
        endsAt,
        JSON.stringify(speedsFor(opts.totalPeriods ?? 1)),
        opts.stake ?? 0,
        opts.fee ?? 0,
        opts.totalPeriods ?? 1,
        opts.periodDurationMs ?? 1200000,
        opts.ranked ?? true,
        opts.variant ?? 'classic',
        opts.duelKind ?? 'classic',
        opts.periodRules ? JSON.stringify(opts.periodRules) : null,
        opts.breakDurationMs ?? (opts.duelKind === 'express_plus' ? 120000 : 0),
        opts.challengeTtlMs ?? 900000,
        opts.readyDurationMs ?? 900000,
        opts.winStarReward ?? 0,
        opts.matchmakingVenuePolicy ?? 'neutral_default',
      ],
    );
    return rows[0]!.id;
  }

  async function createOpponent(index: number) {
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: `amateur-opponent-${index}`,
      displayName: `Opponent ${index}`,
      timezone: 'Europe/Moscow',
    });
    await pool.query(`update users set level = 2 where id = $1`, [user.id]);
    await pool.query(
      `insert into user_currency_account (user_id, balance)
       values ($1, 100)
       on conflict (user_id) do update set balance = excluded.balance, reserved_balance = 0`,
      [user.id],
    );
    return user.id;
  }

  async function challenge(templateId: string, opponentUserId = userB, marathonWindowMs?: 4000 | 7000) {
    const res = await app.inject({
      method: 'POST',
      url: '/duel/amateur/challenge',
      headers: auth(tokenA),
      payload: { template_id: templateId, opponent_user_id: opponentUserId,
        ...(marathonWindowMs ? { marathon_window_ms: marathonWindowMs } : {}) },
    });
    return res;
  }

  async function attachTournamentHierarchy(
    matchId: string,
    opts: {
      slug: string;
      tournamentStatus: 'regular' | 'completed';
      fixtureStatus: 'active' | 'settled' | 'cancelled';
      segmentStatus: 'active' | 'settled' | 'cancelled';
    },
  ): Promise<{ tournamentId: string; fixtureId: string }> {
    const tournament = await pool.query<{ id: string }>(
      `insert into tournament (slug, title, status, regular_source, created_by)
       values ($1, 'Tournament duel hierarchy', $2, 'head_to_head', $3)
       returning id`,
      [opts.slug, opts.tournamentStatus, userA],
    );
    const fixture = await pool.query<{ id: string }>(
      `insert into tournament_fixture
         (tournament_id, fixture_number, status, home_score, away_score)
       values ($1, 1, $2, 0, 0)
       returning id`,
      [tournament.rows[0]!.id, opts.fixtureStatus],
    );
    await pool.query(
      `insert into tournament_fixture_segment
         (fixture_id, sequence_number, kind, duel_match_id, status, rules_snapshot)
       values ($1, 1, 'regulation', $2, $3, '{}'::jsonb)`,
      [fixture.rows[0]!.id, matchId, opts.segmentStatus],
    );
    return { tournamentId: tournament.rows[0]!.id, fixtureId: fixture.rows[0]!.id };
  }

  async function setHomeArena(userId: string, slug: string): Promise<string> {
    const arena = await pool.query<{
      id: string;
      slug: string;
      title: string;
      artwork_url: string;
      thumbnail_url: string;
    }>(
      `insert into arena_theme
         (slug, title, artwork_url, thumbnail_url, status, is_selectable)
       values ($1, $2, $3, $4, 'active', true)
       on conflict (slug) do update
         set is_selectable = true,
             status = 'active'
       returning id, slug, title, artwork_url, thumbnail_url`,
      [slug, `Arena ${slug}`, `/arenas/${slug}.webp`, `/arenas/${slug}-thumb.webp`],
    );
    const theme = arena.rows[0]!;
    homeArenaGameOrder += 1;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          reward_coins, reward_stars, reward_experience, arena_theme_id,
          goalkeeper_ready_url, goalkeeper_save_url)
       values ($1, $2, 'accuracy', '', $4, 'draft', 'free', 0, 1,
               '{"type":"goals_from_shots","targetGoals":1,"shotsLimit":1}'::jsonb,
               1, 0, '[]'::jsonb, 0, 0, 0, $3,
               '/goalies/ready.webp', '/goalies/save.webp')
       returning id`,
      [`duel-${userId}-${slug}`, `Duel ${slug}`, theme.id, homeArenaGameOrder],
    );
    const snapshot = {
      id: theme.id,
      slug: theme.slug,
      title: theme.title,
      artworkUrl: theme.artwork_url,
      thumbnailUrl: theme.thumbnail_url,
    };
    const attempt = await pool.query<{ id: string }>(
      `insert into bonus_game_attempt
         (user_id, bonus_game_id, status, state, current_period, closed_at,
          attempt_seed, game_core_version, definition_revision, rules_snapshot,
          reward_snapshot, arena_theme_id_snapshot, arena_snapshot,
          goalkeeper_ready_url, goalkeeper_save_url)
       values ($1, $2, 'completed', 'closed', 1, now(), $3, 1, 1, $4::jsonb, $5::jsonb,
               $6, $7::jsonb, '/goalies/ready.webp', '/goalies/save.webp')
       returning id`,
      [
        userId,
        game.rows[0]!.id,
        `duel-attempt-${userId}-${slug}`,
        JSON.stringify({
          gameId: game.rows[0]!.id,
          slug: `duel-${userId}-${slug}`,
          title: `Duel ${slug}`,
          revision: 1,
          targetGoals: 1,
          totalPeriods: 1,
          breakDurationMs: 0,
          periods: [],
          goalkeeperReadyUrl: '/goalies/ready.webp',
          goalkeeperSaveUrl: '/goalies/save.webp',
          arena: snapshot,
        }),
        JSON.stringify({ coins: 0, stars: 0, experience: 0 }),
        theme.id,
        JSON.stringify(snapshot),
      ],
    );
    const completion = await pool.query<{ id: string }>(
      `insert into user_bonus_game_completion
         (user_id, bonus_game_id, attempt_id, reward_snapshot)
       values ($1, $2, $3, $4::jsonb)
       returning id`,
      [
        userId,
        game.rows[0]!.id,
        attempt.rows[0]!.id,
        JSON.stringify({ coins: 0, stars: 0, experience: 0 }),
      ],
    );
    await pool.query(
      `insert into user_arena_unlock
         (user_id, arena_theme_id, source_bonus_game_id, source_completion_id)
       values ($1, $2, $3, $4)`,
      [userId, theme.id, game.rows[0]!.id, completion.rows[0]!.id],
    );
    await pool.query('update users set home_arena_theme_id = $1 where id = $2', [theme.id, userId]);
    return theme.id;
  }

  async function createMatchmakingPair(
    matchmakingVenuePolicy: 'neutral_default' | 'random_participant_home' | 'random_unselected',
  ) {
    const templateId = await createTemplate({ matchmakingVenuePolicy });
    const first = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { template_id: templateId },
    });
    expect(first.statusCode).toBe(200);
    const second = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenB),
      payload: { template_id: templateId },
    });
    expect(second.statusCode).toBe(200);
    return second.json().match;
  }

  async function createInventoryItem(kind: 'stick' | 'skates' | 'nutrition', title: string) {
    const { rows } = await pool.query<{ id: string }>(
      `insert into admin_inventory_items
         (photo_url, title, description, price_rub, item_kind, charges_per_purchase,
          duel_period_cost, power_score, rarity)
       values ('', $1, '', 0, $2, 10, 1, 10, 'epic')
       returning id`,
      [title, kind],
    );
    return rows[0]!.id;
  }

  async function createInventoryInstance(userId: string, itemId: string, chargesAvailable: number) {
    const { rows } = await pool.query<{ id: string }>(
      `insert into user_inventory_instance (user_id, inventory_item_id, charges_available)
       values ($1, $2, $3)
       returning id`,
      [userId, itemId, chargesAvailable],
    );
    return rows[0]!.id;
  }

  async function createLongPeriodLoadout() {
    const skates = await createInventoryItem('skates', 'Gameplay lock skates');
    const nutrition = await createInventoryItem('nutrition', 'Gameplay lock nutrition');
    await pool.query(
      `update admin_inventory_items
          set duel_period_cost = 0,
              resource_unit = case when id = $1 then 'distance' else 'energy_ms' end
        where id = any($2::uuid[])`,
      [skates, [skates, nutrition]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 100000), ($1, $3, 14400000)`,
      [userA, skates, nutrition],
    );
    return { skates, nutrition };
  }

  async function prepareCareerPair() {
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=any($1::uuid[])',
      [[userA, userB]],
    );
    const client = await pool.connect();
    try {
      for (const user of [userA, userB]) {
        await client.query('insert into amateur_career(user_id,version) values ($1,1)', [user]);
        await createCareerGoalie(client, user);
      }
      await client.query(
        `update amateur_career set player=jsonb_set(jsonb_set(goalie,'{skills,1,units}','624000'),'{skills,1,form,percent}','100')
        where user_id=$1`,
        [userA],
      );
    } finally {
      client.release();
    }
  }

  it('previews two public teams before sending a challenge and preserves the pending invite', async () => {
    const preview = (token: string, id: string) => app.inject({
      method: 'GET', url: '/duel/amateur/challenge/comparison?opponent_user_id=' + id, headers: auth(token),
    });
    expect((await app.inject({ url: '/duel/amateur/challenge/comparison' })).statusCode).toBe(401);
    expect((await preview(tokenA, 'invalid')).statusCode).toBe(400);
    expect((await preview(tokenA, userA)).statusCode).toBe(400);
    expect((await preview(tokenA, userB)).json()).toEqual({ comparison: null });
    await prepareCareerPair();
    const pair = (await preview(tokenA, userB)).json().comparison;
    expect(pair.me.team.player.levels[1]).toBe(100);
    expect(pair.opponent.team.player.levels[1]).toBe(0);
    expect(pair.head_to_head.me.played).toBe(0);
    expect(Object.keys(pair.me).sort()).toEqual(['avatar_url','display_name','home_arena_artwork_url','team','uniform_sprites']);
    expect((await pool.query('select id from amateur_duel_match')).rows).toHaveLength(0);
    const invite = (await challenge(await createTemplate({ ranked: false }), userB)).json().match;
    const reverse = (await preview(tokenB, userA)).json().comparison;
    expect(reverse.me.team.player.levels).toEqual(pair.opponent.team.player.levels);
    const read = await app.inject({ url: '/duel/amateur/matches/' + invite.id, headers: auth(tokenB) });
    expect(read.json().match).toMatchObject({
      status: 'invited', ready_expires_at: invite.ready_expires_at,
      head_to_head: reverse.head_to_head, me: { state: 'invited' },
    });
  });

  async function careerClassic(duelKind: 'express' | 'express_plus' | 'classic' | 'sniper' | 'marathon' | 'rhythm' = 'classic',
    marathonWindowMs?: 4000 | 7000) {
    await prepareCareerPair();
    const id = (
      await challenge(
        await createTemplate({
          ranked: false,
          duelKind,
          totalPeriods: duelKind === 'express_plus' ? 2 : 1,
          periodDurationMs: duelKind === 'marathon' ? 240_000 : 150_000,
          ...(duelKind === 'classic'
            ? { periodRules: [{ periodNumber: 1, mode: 'quota' as const, shotsLimit: 3, durationMs: 60000 }] }
            : duelKind === 'express_plus'
              ? { periodRules: [
                  { periodNumber: 1, mode: 'quota' as const, shotsLimit: 1, durationMs: 180_000 },
                  { periodNumber: 2, mode: 'time_attack' as const, shotsLimit: null, durationMs: 180_000 },
                ] }
              : {}),
        }),
        userB,
        marathonWindowMs,
      )
    ).json().match.id;
    const call = (token: string, path = '', payload = {}) =>
      app.inject({
        method: path === 'loadout' ? 'PATCH' : path ? 'POST' : 'GET',
        url: '/duel/amateur/matches/' + id + (path ? '/' + path : ''),
        headers: auth(token),
        ...(path ? { payload } : {}),
      });
    expect((await call(tokenB, 'accept')).statusCode).toBe(200);
    return { id, call };
  }

  it.each(['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const)(
    'matches both comparison views to the actual period physics in %s', async kind => {
      const { call } = await careerClassic(kind);
      const read = async (token: string) => (await call(token)).json().match;
      const preview = await read(tokenB);
      expect(preview.status).toBe('ready_check');
      expect(preview.head_to_head.me.played).toBe(0);
      expect(preview.opponent.classic.player.levels[1]).toBe(100);
      expect(preview.me.classic.player.levels[1]).toBe(0);
      for (const token of [tokenA, tokenB])
        expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
      const left = await read(tokenA);
      const right = await read(tokenB);
      expect(left.me.classic).toEqual(right.opponent.classic);
      expect(right.me.classic).toEqual(left.opponent.classic);
      for (const side of [left, right]) {
        expect(side.status).toBe('active');
        expect(side.me.state).toBe('accepted');
        expect(side.head_to_head.me.played).toBe(0);
        expect(side.rules.duelKind).toBe(kind);
        expect(side.rules.shotResultPauseMs).toBe(side.me.classic.resultMs);
        expect(side.period_speed_presets).toHaveLength(side.rules.totalPeriods);
        for (const preset of side.period_speed_presets) {
          expect(preset).toMatchObject({
            shooterFrequency: side.me.classic.shooterHz,
            goalieFrequency: side.opponent.classic.keeperHz,
            puckSpeedPerMs: side.me.classic.puck,
          });
        }
      }
    },
  );

  it('pins engine and equipment together on second readiness across a deployment', async () => {
    const { call, id } = await careerClassic();
    expect((await call(tokenA, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query('update amateur_duel_match set game_core_version=142 where id=$1', [id]);
    const { initialEconomy } = await import('../../src/progression/economy.js');
    const config = initialEconomy();
    config.gear.stick[2]!.bonus = 26;
    const { rows } = await pool.query(
      "insert into duel_fund_version(effective_month,rules) values('2000-01',$1) returning version", [config.funds],
    );
    const fund = rows[0].version;
    try {
      await pool.query(
        `insert into career_economy_revision(config,checked_at,published_at,effective_month,fund_version)
         values($1,now(),now(),'2000-01',$2)`, [config, fund],
      );
      expect((await call(tokenB, 'ready', { loadout: {} })).statusCode).toBe(200);
    } finally {
      await pool.query('delete from career_economy_revision where fund_version=$1', [fund]);
      await pool.query('delete from duel_fund_version where version=$1', [fund]);
    }
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'period/start')).statusCode).toBe(200);
    const saved = await pool.query(
      `select m.game_core_version, p.career_plan #> '{bonuses,stick,2}' as bonus
        from amateur_duel_participant p join amateur_duel_match m on m.id=p.match_id where m.id=$1`, [id],
    );
    expect(saved.rows).toEqual(Array(2).fill({ game_core_version: GAME_CORE_VERSION, bonus: 26 }));
  });

  it.each(['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const)(
    'resumes both players on the same core after a mid-match upgrade in %s', async kind => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { id, call } = await careerClassic(kind);
      const tokens = [tokenA, tokenB];
      for (const token of tokens)
        expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
      const version = (v: number) => pool.query(
        'update amateur_duel_match set game_core_version=$2 where id=$1', [id, v],
      );
      await version(142);
      if (kind !== 'classic') {
        // Matches activated before the format upgrade had comparison snapshots only.
        await pool.query(
          "update amateur_duel_participant set career_plan=(career_plan-'classic') || jsonb_build_object('team',career_plan->'classic') where match_id=$1",
          [id],
        );
        if (kind === 'express' || kind === 'express_plus') await pool.query(
          "update amateur_duel_match set rules_snapshot=rules_snapshot-'scoredClockVersion' where id=$1", [id],
        );
        const old = (await call(tokenA)).json().match;
        expect(old.me.team.player.levels[1]).toBe(100);
        expect(old.me.classic).toBeUndefined();
        expect(old.rules.shotResultPauseMs).toBe(kind === 'express' || kind === 'express_plus' ? undefined : 1000);
      }
      for (const token of tokens) expect((await call(token, 'period/start')).statusCode).toBe(200);
      vi.setSystemTime(Date.now() + 1000);
      const shot = {
        shot_index: 1, claimed_result: 'miss',
        input: { tapTime: 1000, periodTapTime: 1000, shooterTapTime: 1000 },
      };
      expect((await call(tokenA, 'shot', shot)).statusCode).toBe(200);
      const resumed = (await call(tokenB)).json().match;
      expect(resumed.opponent.shots_taken).toBe(1);
      expect(resumed.rules.duelKind).toBe(kind);
      await version(999);
      expect((await call(tokenB, 'shot', shot)).statusCode).toBe(409);
      await version(142);
      expect((await call(tokenB, 'shot', shot)).statusCode).toBe(200);
      for (const token of tokens) {
        const retry = await call(token, 'shot', shot);
        expect(retry.statusCode).toBe(['sniper', 'marathon', 'rhythm'].includes(kind) ? 200 : 409);
        const match = (await call(token)).json().match;
        expect([match.me.shots_taken, match.opponent.shots_taken]).toEqual([1, 1]);
      }
      const shots = await pool.query(
        'select user_id, game_core_version from shot_session where amateur_duel_match_id=$1', [id],
      );
      expect(shots.rows).toHaveLength(2);
      for (const user of [userA, userB])
        expect(shots.rows).toContainEqual({ user_id: user, game_core_version: 142 });
    },
  );

  it.each([
    ['classic', [2, 3, 2, 3, 3, 3], 12, 12],
    ['express', [1, 3, 1, 4, 3, 2], 7, 7],
    ['express_plus', [2, 3, 2, 3, 4, 3], 10, 10],
    ['sniper', [2, 2, 1, 2, 5, 2], 10, 12],
    ['marathon', [1, 2, 5, 3, 3, 5], 15, 13],
    ['rhythm', [1, 3, 3, 3, 4, 4], 10, 10],
  ] as const)('balances both careers and all five slots after reconnect in %s', async (kind, weights, skater, keeper) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic(kind);
    const sides = [
      { user: userA, token: tokenA, food: 'player', shots: 0 },
      { user: userB, token: tokenB, food: 'goalie', shots: 0 },
    ];
    for (const side of sides) {
      const { rows } = await pool.query(
        `with added as (
           insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
           select $1,id,1000000,1000000 from admin_inventory_items where deleted_at is null and rarity='common'
             and item_kind in ('stick','skates','nutrition','goalie_skates','goalie_protection')
           returning id,inventory_item_id
         ) select i.item_kind,a.id from added a join admin_inventory_items i on i.id=a.inventory_item_id`,
        [side.user],
      );
      const { stick, skates, nutrition, goalie_skates, goalie_protection } =
        Object.fromEntries(rows.map(row => [row.item_kind, row.id]));
      expect(rows).toHaveLength(5);
      const ready = await call(side.token, 'ready', {
        loadout: { stick, skates, nutrition, preferences: {
          goalie_skates, goalie_protection, nutritionFor: side.food,
        } },
      });
      expect(ready.statusCode).toBe(200);
    }
    const mix = kind === 'express_plus';
    for (let period = 1; period <= (mix ? 2 : 1); period++) {
      if (period === 2) {
        const gear = (await call(tokenA)).json().match.me.break_gear;
        expect(gear.goalie_protection.remaining).toBe(999999);
        for (const slot of ['skates','goalie_skates','nutrition']) expect(gear[slot].remaining).toBeLessThan(1000000);
        vi.setSystemTime(Date.now() + 121000);
      }
      for (const side of sides) expect((await call(side.token, 'period/start')).statusCode).toBe(200);
      const quota = kind === 'classic' ? 3 : mix && period === 1 ? 1 : 2;
      for (let i = 1; i <= quota; i++) {
        vi.setSystemTime(Date.now() + 1800);
        for (const side of sides) {
          if (quota === 2 && i === 2 && side.user === userB) continue;
          const p = (await call(side.token)).json().match.me;
          const shot = { shot_index: i, claimed_result: 'miss', input: {
            tapTime: p.scene_elapsed_ms, periodTapTime: p.clock.periodElapsedMs, shooterTapTime: p.shooter_elapsed_ms,
          } };
          expect((await call(side.token, 'shot', shot)).statusCode).toBe(200);
          side.shots++;
          if (i === 1) expect([200, 409]).toContain((await call(side.token, 'shot', shot)).statusCode);
        }
      }
    }
    vi.setSystemTime(Date.now() + 255000);
    const read = () => Promise.all(sides.map(async side => (await call(side.token)).json().match));
    const matches = await read();
    const snapshot = async () => (await pool.query(
      `select e.user_id, e.activity, e.result, c.player,c.goalie,
        (select jsonb_object_agg(i.item_kind, (a.resource_capacity-a.charges_available+a.career_debt)::float8)
         from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
         where a.user_id=e.user_id) spent
       from amateur_career_event e join amateur_career c using(user_id)
       where e.source='duel' and e.attempt_id=$1 order by e.user_id`, [id],
    )).rows;
    const rows = await snapshot();
    expect(rows).toHaveLength(2);
    const periods = (await pool.query(
      `select p.user_id,p.period_number,p.career_movement_ms as ms,
        array(select (s.input_payload->>'shooterFrequency')::float8 from shot_session s
          where s.amateur_duel_match_id=p.match_id and s.user_id=p.user_id
            and s.period_number=p.period_number and s.mode='amateur_duel') as frequencies
       from amateur_duel_period_log p where p.match_id=$1`, [id],
    )).rows;
    // A eats for the skater, B for the goalie facing A. Both use A's clock.
    const attacking = periods.filter(p => p.user_id === userA);
    expect(attacking).toHaveLength(mix ? 2 : 1);
    const goalieFood = attacking.reduce((sum, p) => sum + Number(p.ms), 0);
    const playerFood = attacking.reduce((sum, p) => {
      const rates: number[] = p.frequencies;
      expect(rates.length).toBeGreaterThan(0);
      const hz = rates.reduce((a, b) => a + b, 0) / rates.length;
      return sum + p.ms * Math.max(1, hz / 0.75);
    }, 0);
    for (const [index, side] of sides.entries()) {
      const { activity, result, player, goalie, spent } = rows.find(row => row.user_id === side.user);
      const faced = sides[1 - index]!.shots;
      expect(matches[index].status).toBe('settled');
      expect(activity).toMatchObject({ format: kind, shots: side.shots, faced });
      const gains = weights.map((weight, i) => index === 0 && i === 1 ? 0 : weight * 100);
      expect(result.gainedUnits).toEqual(gains);
      expect(matches[index].gainedUnits).toEqual(gains);
      expect(matches[index].gainedLevels).toEqual(gains.map(units => units / 600));
      expect([...player.skills, ...goalie.skills].map((skill, i) =>
        skill.units - (index === 0 && i === 1 ? 624000 : 0))).toEqual(gains);
      expect(player.fatigue.total).toBeCloseTo(skater * (index === 0 ? 0.97 : 1), 6);
      expect(goalie.fatigue.total).toBeCloseTo(keeper * (index === 1 ? 0.97 : 1), 6);
      expect(spent.stick).toBe(side.shots);
      expect(spent.goalie_protection).toBe(faced);
      expect(spent.nutrition).toBeCloseTo(index === 0 ? playerFood : goalieFood, 6);
      for (const slot of ['skates', 'goalie_skates', 'nutrition']) {
        const debit = result.wear.spent.find((item: { slot: string }) => item.slot === slot);
        expect(spent[slot]).toBeGreaterThan(0);
        expect(spent[slot]).toBeCloseTo(debit.amount, 6);
      }
    }
    await read();
    expect(await snapshot()).toEqual(rows);
  });

  it.each([false, true])('refreshes depleted gear before the next Mix period with reserve=%s', async reserve => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call } = await careerClassic('express_plus');
    const sides = [
      { user: userA, token: tokenA, food: 'player', shots: 0 },
      { user: userB, token: tokenB, food: 'goalie', shots: 0 },
    ];
    for (const side of sides) {
      const { rows } = await pool.query(
        `with added as (
           insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
           select $1,id,1,1000000 from admin_inventory_items where deleted_at is null and rarity='common'
             and item_kind in ('stick','skates','nutrition','goalie_skates','goalie_protection')
           returning id,inventory_item_id
         ) select i.item_kind,a.id from added a join admin_inventory_items i on i.id=a.inventory_item_id`,
        [side.user],
      );
      const { stick, skates, nutrition, goalie_skates, goalie_protection } =
        Object.fromEntries(rows.map(row => [row.item_kind, row.id]));
      expect(rows).toHaveLength(5);
      if (reserve) await pool.query(`insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
select $1,id,1000000,1000000 from admin_inventory_items where deleted_at is null and rarity='rare'
and item_kind in ('stick','skates','nutrition','goalie_skates','goalie_protection')`,[side.user])
      const ready = await call(side.token, 'ready', {
        loadout: { stick, skates, nutrition, preferences: {
          goalie_skates, goalie_protection, nutritionFor: side.food, replacementRules:Object.fromEntries(rows.map(row=>[row.item_kind,'best'])),
        } },
      });
      expect(ready.statusCode).toBe(200);
    }

    const state = async () => (await call(tokenA)).json().match.me;
    for (const side of sides) expect((await call(side.token, 'period/start')).statusCode).toBe(200);
    const before = await state();
    vi.setSystemTime(Date.now()+3600);
    for (const side of sides) {
      const p = (await call(side.token)).json().match.me;
      expect((await call(side.token, 'shot', {
        shot_index:1, claimed_result:'miss', input:{
          tapTime:p.scene_elapsed_ms,periodTapTime:p.clock.periodElapsedMs,shooterTapTime:p.shooter_elapsed_ms,
        },
      })).statusCode).toBe(200);
    }
    vi.setSystemTime(Date.now()+121000);
    for (const side of sides) expect((await call(side.token, 'period/start')).statusCode).toBe(200);
    const next = await state();
    expect(next.classic.width).toBe(reserve ? 72 : 64);
    if (!reserve) {
      expect(next.classic.shooterHz).toBeLessThan(before.classic.shooterHz);
      expect(next.classic.keeperHz).toBeLessThan(before.classic.keeperHz);
    }
    expect(next.gear_changes.map((c: {slot:string}) => c.slot).sort()).toEqual(
      ['goalie_protection','goalie_skates','nutrition','skates','stick'],
    );
    expect((await state()).gear_changes).toEqual(next.gear_changes);
    const stock = async () => (await pool.query(
      `select i.item_kind, (a.charges_available-a.career_debt)::float8 as remaining
       from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
       where a.user_id=$1 and i.rarity='rare'`, [userA],
    )).rows;
    if (reserve) expect((await stock()).every(row => row.remaining === 1000000)).toBe(true);
    for (let shot_index = 1; shot_index <= 2; shot_index++) {
      vi.setSystemTime(Date.now()+3600);
      for (const side of sides) {
        const p = (await call(side.token)).json().match.me;
        expect((await call(side.token,'shot',{shot_index,claimed_result:'miss',input:{
          tapTime:p.scene_elapsed_ms,periodTapTime:p.clock.periodElapsedMs,shooterTapTime:p.shooter_elapsed_ms,
        }})).statusCode).toBe(200);
      }
    }
    vi.setSystemTime(Date.now()+255000);
    expect((await call(tokenA)).json().match.status).toBe('settled');
    expect((await state()).gear_changes).toHaveLength(5);
    if (reserve) {
      const after = await stock();
      expect(after.find(row => row.item_kind === 'goalie_protection').remaining).toBe(999998);
      expect(after.find(row => row.item_kind === 'stick').remaining).toBe(999998);
      expect(after.every(row => row.remaining < 1000000)).toBe(true);
      await state();
      expect(await stock()).toEqual(after);
    }
  });
  it('shows private break gear and applies a different stick only on the next period', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call } = await careerClassic('express_plus');
    const give = async (user: string, rarity: string) => (await pool.query(
      `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
       select $1,id,10,20 from admin_inventory_items where deleted_at is null and rarity=$2
       and item_kind='stick' limit 1 returning id`, [user, rarity],
    )).rows[0].id;
    const first = await give(userA, 'common');
    const spare = await give(userA, 'rare');
    const foreign = await give(userB, 'common');
    await call(tokenA, 'ready', {loadout:{ stick:first }});
    await call(tokenB, 'ready', {loadout:{}});
    const change = (slot: string, id: string | null, opponentPeriod = 1) =>
      call(tokenA, 'loadout', {loadout:{slot,id,period:1,opponentPeriod}});
    const original = (await call(tokenA, 'period/start')).json().match.me;
    const before = (await call(tokenB, 'period/start')).json().match.opponent.classic;
    expect((await change('stick',spare)).statusCode).toBe(409);
    const shoot = async () => {
      vi.setSystemTime(Date.now()+1800);
      const p = (await call(tokenA)).json().match.me;
      expect((await call(tokenA, 'shot', {shot_index:1,claimed_result:'miss',input:{
        tapTime:p.scene_elapsed_ms,periodTapTime:p.clock.periodElapsedMs,shooterTapTime:p.shooter_elapsed_ms,
      }})).statusCode).toBe(200);
    };
    await shoot();
    const pause = (await call(tokenA)).json().match;
    expect(pause.me.break_gear.stick).toMatchObject({id:first, remaining:9, capacity:20});
    expect((await call(tokenB)).json().match.opponent.break_gear).toBeUndefined();
    expect((await change('stick',foreign)).statusCode).toBe(409);
    expect((await change('goalie_protection',spare)).statusCode).toBe(409);
    const kit = await pool.query(
      `with added as (
         insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
         select $1,id,1000000,1000000 from admin_inventory_items where deleted_at is null and rarity='common'
         and item_kind in ('goalie_protection','goalie_skates','skates','nutrition') returning id,inventory_item_id
       ) select i.item_kind,a.id from added a join admin_inventory_items i on i.id=a.inventory_item_id`, [userA],
    );
    const {goalie_protection:pads,goalie_skates,skates,nutrition} = Object.fromEntries(kit.rows.map(r=>[r.item_kind,r.id]));
    for (const [slot,item] of Object.entries({goalie_skates,skates,nutrition}))
      expect((await change(slot,item)).statusCode).toBe(200);
    expect((await change('goalie_protection',pads,0)).statusCode).toBe(409);
    expect((await change('goalie_protection',pads)).statusCode).toBe(200);
    expect((await call(tokenB)).json().match.opponent.classic).toEqual(before);
    expect((await change('stick',spare)).statusCode).toBe(200);
    expect((await change('stick',spare)).statusCode).toBe(200);
    expect((await call(tokenA)).json().match.me.break_gear.stick.id).toBe(spare);
    const rivalShot = async () => {
      vi.setSystemTime(Date.now()+1800);
      const p = (await call(tokenB)).json().match.me;
      expect((await call(tokenB,'shot',{shot_index:1,claimed_result:'miss',input:{
        tapTime:p.scene_elapsed_ms,periodTapTime:p.clock.periodElapsedMs,shooterTapTime:p.shooter_elapsed_ms,
      }})).statusCode).toBe(200);
    };
    await rivalShot();
    vi.setSystemTime(Date.now()+121000);
    const second = (await call(tokenB,'period/start')).json().match;
    expect(second.opponent.classic.width).toBeGreaterThan(before.width);
    expect(second.opponent.classic.keeperHz).toBeGreaterThan(before.keeperHz);
    expect((await change('goalie_protection',null,2)).statusCode).toBe(409);
    await rivalShot();
    const next = (await call(tokenA,'period/start')).json().match.me;
    expect(next.classic.puck).toBeGreaterThan(original.classic.puck);
    expect(next.classic.shooterHz).toBeGreaterThan(original.classic.shooterHz);
    expect((await call(tokenA)).json().match.me.loadout.items[0].id).toBe(spare);
    await shoot();
    const stock = await pool.query('select charges_available from user_inventory_instance where id=any($1::uuid[])', [[first, spare]]);
    expect(stock.rows.map(row => row.charges_available)).toEqual([9,9]);
    vi.setSystemTime(Date.now()+255000);
    expect((await call(tokenA)).json().match.status).toBe('settled');
    const readStock = async (item: string) => (await pool.query(
      'select charges_available-career_debt as left from user_inventory_instance where id=$1',[item],
    )).rows[0].left;
    expect(Number(await readStock(pads))).toBe(999999);
    for (const item of [skates,goalie_skates,nutrition]) expect(Number(await readStock(item))).toBeLessThan(1000000);
    const logs = (await pool.query(
      `select period_number, input_payload->>'goalieFrequency' as hz, input_payload,seed,server_result from shot_session
       where user_id=$1 and amateur_duel_match_id=$2 order by period_number`,[userB,(await call(tokenA)).json().match.id],
    )).rows;
    expect(logs.map(row=>Number(row.hz))).toEqual([before.keeperHz,second.opponent.classic.keeperHz]);
    for (const row of logs) {
      const expected = classicShot({
        attack: second.me.classic, defense: row.period_number === 1 ? before : second.opponent.classic,
        sceneMs: row.input_payload.tapTime, shooterMs: row.input_payload.shooterTapTime,
        aim: second.stick_effects.aim, adaptiveGap: true, sniper: false,
        seed: row.seed, index: 1, offsets: getSessionPhaseOffsets(second.match_seed),
      });
      expect(row.server_result).toBe(expected.result.type);
    }
  });

  it('career sniper scores the opposing keeper once and settles by technique even with equal goals', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic('sniper');
    await pool.query('update amateur_career set goalie=player where user_id=$1', [userA]);
    const preview = (await call(tokenB)).json().match;
    expect(preview.opponent.classic?.width).toBe(90);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query("update amateur_duel_match set match_seed='ice' where id=$1", [id]);
    const start = Date.now();
    for (const token of [tokenA, tokenB]) {
      const match = (await call(token, 'period/start')).json().match;
      expect(match.rules.shotResultPauseMs).toBe(token === tokenA ? 700 : 1000);
      expect(match.opponent.classic.width).toBe(token === tokenA ? 64 : 90);
      expect(match.opponent.loadout.items).toEqual([]);
    }
    const play = async (token: string, index: number, scene: number, type: string, points: number, total: number) => {
      const pause = token === tokenA ? 700 : 1000;
      const wall = scene + (index - 1) * pause;
      vi.setSystemTime(start + wall);
      const payload = { shot_index: index, input: { tapTime: scene, periodTapTime: wall, resultPauseMs: pause },
        claimed_result: type };
      const reply = await call(token, 'shot', payload);
      expect(reply.statusCode).toBe(200);
      const expected = { server_result: type, awarded_points: points,
        participant: { sniper_points: total, format_score: total / 10, current_period_shots: index } };
      expect(reply.json()).toMatchObject(expected);
      expect((await call(token, 'shot', payload)).json()).toMatchObject(expected);
    };
    await play(tokenA, 1, 385, 'save', 0, 0);
    await play(tokenB, 1, 966, 'goal', 17, 17);
    vi.setSystemTime(start + 1200);
    const paused = (await call(tokenA)).json().match;
    expect(paused.me.clock.periodElapsedMs).toBe(1200);
    expect(paused.me.shooter_elapsed_ms).toBeCloseTo(385);
    expect(paused.me.scene_elapsed_ms).toBeCloseTo(385 + 502 / 0.7);
    expect(paused.opponent.format_score).toBe(1.7);
    expect((await call(tokenA, 'shot', { shot_index: 2, input: { tapTime: 500, periodTapTime: 1200 },
      claimed_result: 'goal' })).statusCode).toBe(409);
    await play(tokenA, 2, 1615, 'goal', 14, 14);
    await play(tokenB, 2, 1720, 'miss', 0, 17);
    vi.setSystemTime(start + 163000);
    for (const token of [tokenA, tokenB]) {
      const match = (await call(token)).json().match;
      expect(match.status).toBe('settled');
      expect(match.winner_user_id).toBe(userB);
      expect(match.me).toMatchObject({ shots_taken: 2, goals: 1, sniper_breakdown: [
        token === tokenA ? { category: 'precise', count: 1, points: 1.4 } : { category: 'corner', count: 1, points: 1.7 },
      ] });
    }
    const shots = await pool.query(
      "select sum(awarded_points)::int as score, count(*)::int as shots from shot_session where amateur_duel_match_id=$1", [id],
    );
    expect(shots.rows).toEqual([{ score: 31, shots: 4 }]);
  });

  it.each([4000, 7000] as const)('career marathon with %i ms freezes each window only for its own result', async windowMs => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic('marathon', windowMs);
    await pool.query('update amateur_career set goalie=player where user_id=$1', [userA]);
    expect((await call(tokenB)).json().match.opponent.classic?.width).toBe(90);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query("update amateur_duel_match set match_seed='ice' where id=$1", [id]);
    const start = Date.now();
    const at = (ms: number) => new Date(start + ms).toISOString();
    for (const token of [tokenA, tokenB]) {
      const match = (await call(token, 'period/start')).json().match;
      expect(match.rules.shotResultPauseMs).toBe(token === tokenA ? 700 : 1000);
      expect(match.opponent.classic.width).toBe(token === tokenA ? 64 : 90);
      expect(match.opponent.loadout.items).toEqual([]);
      expect(match.me.marathon_window_ends_at).toBe(at(windowMs));
    }
    const play = async (token: string, index: number, scene: number, type: string) => {
      const pause = token === tokenA ? 700 : 1000;
      const wall = scene + (index - 1) * pause;
      vi.setSystemTime(start + wall);
      const payload = { shot_index: index, input: { tapTime: scene, periodTapTime: wall, resultPauseMs: pause },
        claimed_result: type };
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = await call(token, 'shot', payload);
        expect(reply.statusCode).toBe(200);
        expect(reply.json()).toMatchObject({ server_result: type,
          participant: { format_score: type === 'goal' ? 1 : 0, current_period_shots: index } });
      }
    };
    await play(tokenA, 1, 385, 'save');
    await play(tokenB, 1, 966, 'goal');
    vi.setSystemTime(start + 1200);
    const paused = (await call(tokenA)).json().match;
    expect(paused.me.clock.periodElapsedMs).toBe(1200);
    expect(paused.me.shooter_elapsed_ms).toBeCloseTo(385);
    expect(paused.me.scene_elapsed_ms).toBeCloseTo(385 + 502 / 0.7);
    expect(paused.me.marathon_window_started_at).toBe(at(385 + 502 / 0.7 + 700));
    expect(paused.me.marathon_window_ends_at).toBe(at(windowMs + 700));
    expect(paused.opponent.marathon_window_ends_at).toBe(at(966 + 520 / 0.7 + 1000 + windowMs));
    expect((await call(tokenA, 'shot', { shot_index: 2, input: { tapTime: 500, periodTapTime: 1200 },
      claimed_result: 'goal' })).statusCode).toBe(409);
    await play(tokenA, 2, 1615, 'goal');
    const end = 2315 + 520 / 0.7 + 700 + windowMs;
    vi.setSystemTime(start + Math.ceil(end) - 1);
    const before = (await call(tokenA)).json().match;
    expect(before.me).toMatchObject({ format_score: 1, marathon_penalties: 0, marathon_window_ends_at: at(end) });
    expect(before.opponent).toMatchObject({ format_score: 0, marathon_penalties: 1 });
    vi.setSystemTime(start + Math.ceil(end));
    expect((await call(tokenB)).json().match.opponent).toMatchObject({ format_score: 0, marathon_penalties: 1 });
    vi.setSystemTime(start + 253000);
    const final = (await call(tokenA)).json().match;
    expect(final.status).toBe('settled');
    expect(final.me).toMatchObject({ shots_taken: 2, goals: 1, average_goal_ms: 240000,
      format_score: 0, marathon_penalties: Math.floor((240000 - end) / windowMs) + 1 });
    const shots = await pool.query(
      'select input_payload from shot_session where amateur_duel_match_id=$1 and user_id=$2 order by shot_index', [id, userA],
    );
    expect(shots.rows).toHaveLength(2);
    expect(shots.rows[0].input_payload.marathonFlightMs).toBeCloseTo(502 / 0.7);
    expect(shots.rows[0].input_payload.resultPauseMs).toBe(700);
    expect(shots.rows[1].input_payload.marathonFlightMs).toBeCloseTo(520 / 0.7);
  });

  it('career marathon counts a pre-siren shot received after the final window was displayed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic('marathon', 4000);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query("update amateur_duel_match set match_seed='ice11' where id=$1", [id]);
    const start = Date.now();
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'period/start')).statusCode).toBe(200);
    vi.setSystemTime(start + 240100);
    expect((await call(tokenB)).json().match.opponent.marathon_penalties).toBe(60);
    const shot = { shot_index: 1, input: { tapTime: 239999, periodTapTime: 239999 }, claimed_result: 'goal' };
    const accepted = await call(tokenA, 'shot', shot);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ server_result: 'goal', participant: { format_score: 1, marathon_penalties: 59 } });
    vi.setSystemTime(start + 253000);
    const final = (await call(tokenB)).json().match;
    expect(final).toMatchObject({ status: 'settled', winner_user_id: userA,
      opponent: { format_score: 1, goals: 1, marathon_penalties: 59 } });
    const saved = await pool.query(
      'select format_score, marathon_penalties from amateur_duel_participant where match_id=$1 and user_id=$2', [id, userA],
    );
    expect(saved.rows).toEqual([{ format_score: 1, marathon_penalties: 59 }]);
  });

  it('career rhythm credits four goals once and expires the run at the third actual board contact', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic('rhythm');
    await pool.query('update amateur_career set goalie=player where user_id=$1', [userA]);
    const preview = (await call(tokenA)).json().match;
    expect(preview.me.classic?.player.levels[1]).toBe(100);
    expect(preview.opponent.classic.goalie.levels).toEqual([0, 0, 0]);
    expect(preview.head_to_head.me.played).toBe(0);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query("update amateur_duel_match set match_seed='ice' where id=$1", [id]);
    const start = Date.now();
    for (const token of [tokenA, tokenB]) {
      const match = (await call(token, 'period/start')).json().match;
      expect(match.rules.rhythmVersion).toBe(4);
      expect(match.rules.shotResultPauseMs).toBe(token === tokenA ? 700 : 1000);
      expect(match.opponent.classic.width).toBe(token === tokenA ? 64 : 90);
      expect(match.opponent.loadout.items).toEqual([]);
    }
    const play = async (token: string, index: number, scene: number, result: string, run: number, score: number) => {
      const pause = token === tokenA ? 700 : 1000;
      const wall = scene + (index - 1) * pause;
      vi.setSystemTime(start + wall);
      const payload = { shot_index: index, input: { tapTime: scene, periodTapTime: wall, resultPauseMs: pause },
        claimed_result: result };
      for (let retry = 0; retry < 2; retry++) {
        const response = await call(token, 'shot', payload);
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ server_result: result,
          participant: { current_period_shots: index, rhythm_current_series: run, format_score: score } });
      }
    };
    await play(tokenA, 1, 385, 'save', 0, 0);
    await play(tokenB, 1, 966, 'goal', 1, 0);
    vi.setSystemTime(start + 1200);
    const paused = (await call(tokenA)).json().match;
    expect(paused.me.clock.periodElapsedMs).toBe(1200);
    expect(paused.me.shooter_elapsed_ms).toBeCloseTo(385);
    expect(paused.me.scene_elapsed_ms).toBeCloseTo(385 + 502 / 0.7);
    expect(paused.me.rhythm_shots[0].flightMs).toBeCloseTo(502 / 0.7);
    expect(paused.me.rhythm_travel).toBeCloseTo(0.5005);
    expect((await call(tokenA, 'shot', { shot_index: 2, input: { tapTime: 500, periodTapTime: 1200 },
      claimed_result: 'goal' })).statusCode).toBe(409);
    await play(tokenA, 2, 1615, 'goal', 1, 0);
    await play(tokenA, 3, 2922, 'goal', 2, 0);
    await play(tokenA, 4, 4165, 'goal', 3, 0);
    await play(tokenA, 5, 5510, 'goal', 4, 4);
    vi.setSystemTime(start + 11613);
    const before = (await call(tokenB)).json().match.opponent;
    expect(before.rhythm_current_series).toBe(4);
    expect(before.rhythm_shots.map((s: {boardContacts: number}) => s.boardContacts)).toEqual([0, 1, 2, 2, 3]);
    vi.setSystemTime(start + 11614);
    expect((await call(tokenA)).json().match.me).toMatchObject({ rhythm_current_series: 0, rhythm_series: [4], format_score: 4 });
    await play(tokenA, 6, 8505, 'goal', 1, 4);
    vi.setSystemTime(start + 163000);
    for (const token of [tokenA, tokenB]) {
      const final = (await call(token)).json().match;
      expect(final).toMatchObject({ status: 'settled', winner_user_id: userA });
      expect(token === tokenA ? final.me : final.opponent).toMatchObject({
        shots_taken: 6, goals: 5, rhythm_series: [4], format_score: 4, rhythm_current_series: 0,
      });
    }
  });

  it.each(['express', 'express_plus'] as const)(
    'career %s uses both teams, continuous time and independent pauses in every period',
    async kind => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { id, call } = await careerClassic(kind);
      await pool.query(
        "update amateur_career set goalie=player where user_id=$1", [userA],
      );
      const protection = (await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
         select $1,id,10,10 from admin_inventory_items where item_kind='goalie_protection'
           and rarity='common' and deleted_at is null limit 1 returning id`, [userA],
      )).rows[0].id;
      await pool.query(
        `insert into user_equipment(user_id,equipped_goalie_protection_instance_id) values ($1,$2)
         on conflict(user_id) do update set equipped_goalie_protection_instance_id=$2`, [userA,protection],
      );
      const preview = (await call(tokenB)).json().match;
      expect(preview.head_to_head.me.played).toBe(0);
      expect(preview.opponent.classic.player.levels[1]).toBe(100);
      expect(preview.opponent.classic.width).toBe(90);
      const tokens = [tokenA, tokenB];
      for (const token of tokens)
        expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
      const locked = (await call(tokenB)).json().match;
      expect(locked.opponent.classic.width).toBe(117);
      expect(locked.opponent.loadout.items).toEqual([]);
      expect(JSON.stringify(locked.opponent)).not.toContain(protection);
      const periods = kind === 'express' ? 1 : 2;
      for (let period = 1; period <= periods; period++) {
        if (period > 1) vi.setSystemTime(Date.now() + 121000);
        for (const token of tokens) {
          const start = (await call(token, 'period/start')).json().match;
          expect(start.rules.scoredClockVersion).toBe(2);
          expect(start.me.current_period).toBe(period);
          expect(start.me.scene_elapsed_ms).toBe(0);
          expect(start.me.shooter_elapsed_ms).toBe(0);
        }
        vi.setSystemTime(Date.now() + 1000);
        for (const token of tokens) {
          const m = (await call(token)).json().match;
          const attack = m.me.classic, defense = m.opponent.classic;
          const pause = token === tokenA ? 700 : 1000;
          expect(m.rules.shotResultPauseMs).toBe(pause);
          expect(defense.width).toBe(token === tokenA ? 64 : 117);
          const input = { tapTime: 1000, shooterTapTime: 1000, periodTapTime: 1000 };
          expect(m.stick_effects.aim).toBe(0);
          expect(m.stick_effects.adaptiveGap).toBe(true);
          const expected = classicShot({ attack, defense, aim: m.stick_effects.aim, sceneMs: 1000, shooterMs: 1000,
            seed: deriveShotSeed(m.match_seed, period, 1), index: 1, offsets: getSessionPhaseOffsets(m.match_seed) });
          const payload = { shot_index: 1, input, claimed_result: expected.result.type };
          const shot = await call(token, 'shot', payload);
          expect(shot.statusCode).toBe(200);
          expect(shot.json().server_result).toBe(expected.result.type);
          expect((await call(token, 'shot', payload)).statusCode).toBe(409);
          const saved = (await pool.query(
            'select input_payload from shot_session where amateur_duel_match_id=$1 and user_id=$2 and period_number=$3',
            [id, token === tokenA ? userA : userB, period],
          )).rows;
          expect(saved).toEqual([{ input_payload: expect.objectContaining({
            shooterFrequency: attack.shooterHz, goalieFrequency: defense.keeperHz,
            official: { points: expect.any(Number), contacts: expect.any(Number), elapsedMs: expect.any(Number) },
            puckSpeedPerMs: attack.puck, resultPauseMs: pause, goalFrequency: 0.5,
          }) }]);
        }
      }
      vi.setSystemTime(Date.now() + 900);
      for (const token of tokens) {
        const m = (await call(token)).json().match;
        expect(m.me.clock).toMatchObject({ running: true, periodElapsedMs: 1900 });
        expect(m.me.scene_elapsed_ms).toBeLessThan(1900);
        expect(m.me.shooter_elapsed_ms).toBeCloseTo(1000);
      }
      vi.setSystemTime(Date.now() + 193000);
      for (const token of tokens) expect((await call(token)).json().match.status).toBe('settled');
      expect((await pool.query('select charges_available from user_inventory_instance where id=$1',
        [protection])).rows[0].charges_available).toBe(10 - periods);
    },
  );

  it.each(['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const)(
    'mixed career %s keeps template shots without charging an inactive personal keeper',
    async kind => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { id, call } = await careerClassic(kind);
      await pool.query('delete from amateur_career where user_id=$1', [userB]);
      for (const token of [tokenA, tokenB])
        expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
      for (let period = 1; period <= (kind === 'express_plus' ? 2 : 1); period++) {
        if (period > 1) vi.setSystemTime(Date.now() + 121000);
        for (const token of [tokenA, tokenB]) {
          const m = (await call(token, 'period/start')).json().match;
          expect(m.me.classic).toBeUndefined();
          if (kind === 'sniper' || kind === 'marathon' || kind === 'rhythm') expect(m.rules.shotResultPauseMs).toBe(1000);
          else expect(m.period_speed_presets[0]).toEqual(SPEEDS[0]);
        }
        vi.setSystemTime(Date.now() + 1000);
        for (const token of [tokenA, tokenB])
          expect((await call(token, 'shot', {
            shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'miss',
          })).statusCode).toBe(200);
      }
      vi.setSystemTime(Date.now() + (kind === 'marathon' ? 253000 : 193000));
      expect((await call(tokenA)).json().match.status).toBe('settled');
      const {readShotStatistics}=await import('../../src/profile/shotStatistics.js');
      const stats=await readShotStatistics(pool,userA);
      const measured=await pool.query(`select sum((input_payload#>>'{official,elapsedMs}')::float8) as ms
        from shot_session where amateur_duel_match_id=$1 and user_id=$2`,[id,userA]);
      expect(stats.rateShots).toBe(kind==='express_plus'?2:1);
      expect(stats.rateMs).toBeCloseTo(measured.rows[0].ms);
      const events = await pool.query(
        "select activity from amateur_career_event where source='duel' and attempt_id=$1", [id],
      );
      expect(events.rows).toEqual([{ activity: expect.objectContaining({
        shots: kind === 'express_plus' ? 2 : 1, faced: 0,
      }) }]);
    },
  );

  it.each(['express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const)(
    'settles career %s once across timeout, readback and both perspectives',
    async (kind) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const { id, call } = await careerClassic(kind);
      const tokens = [tokenA, tokenB];
      for (const token of tokens)
        expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);

      const mix = kind === 'express_plus';
      const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
      const playPeriod = async () => {
        for (const token of tokens)
          expect((await call(token, 'period/start')).statusCode).toBe(200);
        advance(1000);
        for (const token of tokens) {
          const shot = await call(token, 'shot', {
            shot_index: 1,
            input: { tapTime: 1000, periodTapTime: 1000 },
            claimed_result: 'miss',
          });
          expect(shot.statusCode).toBe(200);
        }
      };
      if (mix) {
        await playPeriod();
        expect((await call(tokenA)).json().match.me.state).toBe('break_active');
        advance(121_000);
      }
      await playPeriod();
      const running = (await call(tokenB)).json().match;
      const duration = kind === 'marathon' ? 240_000 : kind.startsWith('express') ? 180_000 : 150_000;
      expect(running.rules.periodRules.at(-1)).toMatchObject({
        mode: 'time_attack', durationMs: duration, shotsLimit: null,
      });
      // Let the server's 12-second late-shot window expire without a client finish request.
      advance(duration + 12_000);
      const left = (await call(tokenA)).json().match;
      const right = (await call(tokenB)).json().match;
      const shots = mix ? 2 : 1;
      for (const [mine, other] of [[left, right], [right, left]]) {
        expect(mine.status).toBe('settled');
        expect(mine.me).toMatchObject({ shots_taken: shots, goals: other.opponent.goals });
        if (!kind.startsWith('express')) {
          expect(mine.me.format_score).toEqual(expect.any(Number));
          expect(mine.me.format_score).toBe(other.opponent.format_score);
        }
        expect(mine.head_to_head.me).toMatchObject({ played: 1, shots });
      }
      expect((await call(tokenA)).json().match.status).toBe('settled');
      const events = await pool.query(
        "select user_id, activity from amateur_career_event where source='duel' and attempt_id=$1",
        [id],
      );
      expect(events.rows.map(row => row.user_id).sort()).toEqual([userA, userB].sort());
      for (const row of events.rows)
        expect(row.activity).toMatchObject({ format: kind, shots, faced: shots });
    },
  );

  it('career classic settles three shots each once, excluding flights from skating and counting opponent attempts', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic();
    const skates = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
      select $1,id,100 from admin_inventory_items where item_kind='skates' and rarity='common' and deleted_at is null limit 1 returning id`,
        [userA],
      )
    ).rows[0].id;
    const stick = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
      select $1,id,1 from admin_inventory_items where item_kind='stick' and rarity='legendary' and deleted_at is null limit 1 returning id`,
        [userA],
      )
    ).rows[0].id;
    expect((await call(tokenA, 'ready', { loadout: { skates, stick } })).statusCode).toBe(200);
    expect((await call(tokenB, 'ready', { loadout: {} })).statusCode).toBe(200);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'period/start')).statusCode).toBe(200);
    await pool.query('update amateur_duel_match set game_core_version=142 where id=$1', [id]);
    const start = Date.now();
    let expected = 0;
    const saves = [0,0];
    for (let i = 1; i <= 3; i++) {
      vi.setSystemTime(start + 2000 * i);
      for (const token of [tokenA, tokenB]) {
        const m = (await call(token)).json().match;
        const p = m.me;
        if (token === tokenA) {
          expect(p.classic.puck).toBe(i === 1 ? 0.896 : 0.7);
          expected = (2 * p.classic.shooterHz * p.shooter_elapsed_ms) / 1000;
        }
        const payload = {
          shot_index: i,
          input: {
            tapTime: p.scene_elapsed_ms,
            periodTapTime: p.clock.periodElapsedMs,
            shooterTapTime: p.shooter_elapsed_ms,
          },
          claimed_result: 'miss',
        };
        const res = await call(token, 'shot', payload);
        expect(res.statusCode).toBe(200);
        if (res.json().server_result === 'save') saves[token===tokenA?1:0]!++;
        if (i === 3) expect((await call(token, 'shot', payload)).statusCode).toBe(409);
      }
    }
    const settled = (await call(tokenA)).json().match;
    expect(settled.status).toBe('settled');
    expect(settled.gainedUnits).toEqual([200,0,200,300,300,300]);
    expect(settled.head_to_head.me).toMatchObject({ played: 1, shots: 3, saves: saves[0] });
    expect(settled.head_to_head.opponent).toMatchObject({ played: 1, shots: 3, saves: saves[1] });
    const events = (
      await pool.query(
        "select activity from amateur_career_event where source='duel' and attempt_id=$1",
        [id],
      )
    ).rows;
    expect(events).toHaveLength(2);
    for (const e of events) expect(e.activity).toMatchObject({ shots: 3, faced: 3 });
    const remaining = (
      await pool.query(
        'select (charges_available-career_debt)::float8 as remaining from user_inventory_instance where id=$1',
        [skates],
      )
    ).rows[0].remaining;
    expect(100 - remaining).toBeCloseTo(expected, 3);
    const reported = settled.me.inventory_report
      .flatMap((period: { consumed: { id: string; charges: number }[] }) => period.consumed)
      .find((item: { id: string }) => item.id === skates);
    expect(reported?.charges).toBeCloseTo(100 - remaining, 3);
  });

  it('career classic separates the first meeting, latest ten and profile totals across formats', async () => {
    const { call, id } = await careerClassic();
    expect((await call(tokenA)).json().match.head_to_head).toMatchObject({
      me: { played: 0, recent: [] },
      opponent: { played: 0 },
    });
    for (let i = 0; i < 12; i++) {
      const key = randomUUID();
      const left = i % 2 ? userB : userA;
      const right = i % 2 ? userA : userB;
      await pool.query(
        `insert into amateur_duel_match(id,challenger_user_id,opponent_user_id,status,source,duel_kind,rules_snapshot,match_seed,starts_at,ends_at,game_core_version)
        select $1,$2,$3,'cancelled',$4,$5,rules_snapshot,match_seed,starts_at,ends_at,game_core_version from amateur_duel_match where id=$6`,
        [key, left, right, i === 11 ? 'tournament' : 'challenge', i % 2 ? 'classic' : 'sniper', id],
      );
      await pool.query(
        `insert into amateur_duel_participant(match_id,user_id,side,state,goals,shots_taken,active_duration_ms) values
        ($1,$2,'challenger','completed',1,3,20000),($1,$3,'opponent','completed',$4,3,30000)`,
        [key, left, right, i === 10 ? 1 : 0],
      );
      for (let j = 0; j < 2; j++)
        await pool.query(
          `update amateur_duel_match set status='settled',outcome=$2,winner_user_id=$3,settled_at=now() where id=$1`,
          [key, i === 10 ? 'draw' : 'challenger_win', i === 10 ? null : left],
        );
      if (i === 0)
        expect((await call(tokenB)).json().match.head_to_head.me).toMatchObject({
          played: 1,
          recent: ['loss'],
        });
    }
    const a = (await call(tokenA)).json().match.head_to_head;
    const b = (await call(tokenB)).json().match.head_to_head;
    expect(a.me).toMatchObject({
      played: 11,
      wins: 5,
      draws: 1,
      goals: 6,
      shots: 33,
      activeMs: 270000,
      recent: ['loss', 'win', 'loss', 'win', 'loss', 'win', 'loss', 'win', 'loss', 'draw'],
    });
    expect(a.opponent).toEqual(b.me);
    expect(b.opponent).toEqual(a.me);
    const profile = await app.inject({
      method: 'GET',
      url: '/users/' + userA + '?countersOnly=true',
      headers: auth(tokenB),
    });
    expect(profile.json().duelStats).toMatchObject({ played: 11, wins: 5, draws: 1, goals: 6 });
    expect(profile.json().classic.player.levels[1]).toBe(100);
  });

  it('career classic masks a ready loadout, then freezes separate clocks and the real keeper', async () => {
    const { call, id } = await careerClassic();
    const stick = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
    select $1,id,1 from admin_inventory_items where item_kind='stick' and rarity='legendary' and deleted_at is null limit 1 returning id`,
        [userA],
      )
    ).rows[0].id;
    expect((await call(tokenA, 'ready', { loadout: { stick } })).statusCode).toBe(200);
    const before = await call(tokenB);
    expect(before.json().match.opponent.loadout.items).toEqual([]);
    expect(before.body).not.toContain(stick);
    expect(before.json().match.opponent.classic.puck).toBe(0.7);
    expect((await call(tokenB, 'ready', { loadout: {} })).statusCode).toBe(200);
    await pool.query('update amateur_career set player=null where user_id=$1', [userA]);
    const a = (await call(tokenA, 'period/start')).json().match;
    const b = (await call(tokenB, 'period/start')).json().match;
    expect(a.rules.shotResultPauseMs).toBe(700);
    expect(b.rules.shotResultPauseMs).toBe(1000);
    expect(a.period_speed_presets[0]).toMatchObject({
      shooterFrequency: 0.65,
      goalieFrequency: 0.52,
      goalFrequency: 0.5,
      puckSpeedPerMs: 0.896,
    });
    expect(b.opponent.classic).toEqual(a.me.classic);
    expect(b.opponent.loadout.items).toEqual([]);
    expect((await call(tokenA, 'loadout', { loadout: { stick: null } })).statusCode).toBe(409);
    expect(a.me.classic).toEqual((await call(tokenA)).json().match.me.classic);
    expect(
      (await pool.query('select game_core_version from amateur_duel_match where id=$1', [id]))
        .rows[0].game_core_version,
    ).toBe(GAME_CORE_VERSION);
  });

  it('career classic gives both players independent contact pauses, replay and a continuous period clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic();
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    const a = (await call(tokenA, 'period/start')).json().match;
    const b = (await call(tokenB, 'period/start')).json().match;
    const at = Date.now();
    const shot = (token: string, i: number, ms: number, period: number) =>
      call(token, 'shot', {
        shot_index: i,
        input: { tapTime: ms, periodTapTime: period, resultPauseMs: token === tokenA ? 700 : 1000 },
        claimed_result: 'miss',
      });
    const both = await Promise.all([shot(tokenA, 1, 0, 0), shot(tokenB, 1, 0, 0)]);
    for (const [i, res] of both.entries()) {
      expect(res.statusCode).toBe(200);
      const m = i ? b : a;
      const expected = classicShot({
        attack: m.me.classic,
        defense: m.opponent.classic,
        aim: m.stick_effects.aim,
        sceneMs: 0,
        shooterMs: 0,
        seed: deriveShotSeed(m.match_seed, 1, 1),
        index: 1,
        offsets: getSessionPhaseOffsets(m.match_seed),
      });
      const p = res.json().participant;
      expect(res.json().server_result).toBe(expected.result.type);
      expect(Date.parse(p.result_pause_starts_at) - at).toBeCloseTo(
        Math.floor(expected.flightMs),
        0,
      );
      expect(Date.parse(p.result_pause_ends_at) - Date.parse(p.result_pause_starts_at)).toBe(
        i ? 1000 : 700,
      );
    }
    const resume = Date.parse(both[0]!.json().participant.result_pause_ends_at);
    vi.setSystemTime(resume - 1);
    const reloaded = (await call(tokenA)).json().match;
    expect(reloaded.me.clock.periodElapsedMs).toBe(resume - at - 1);
    expect(Math.floor(reloaded.me.scene_elapsed_ms)).toBe(resume - at - 700);
    expect(reloaded.me.shooter_elapsed_ms).toBeCloseTo(0, 0);
    expect((await shot(tokenA, 2, resume - at - 700, resume - at)).statusCode).toBe(409);
    vi.setSystemTime(resume + 10);
    expect((await shot(tokenA, 2, 1, resume - at + 10)).statusCode).toBe(409);
    expect((await shot(tokenA, 2, resume - at - 690, resume - at + 10)).statusCode).toBe(200);
    expect(
      (await pool.query('select 1 from shot_session where amateur_duel_match_id=$1', [id]))
        .rowCount,
    ).toBe(3);
  });

  it('career classic respects a shared pause and the last pre-siren shot', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, id } = await careerClassic();
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'ready', { loadout: {} })).statusCode).toBe(200);
    for (const token of [tokenA, tokenB])
      expect((await call(token, 'period/start')).statusCode).toBe(200);
    const start = Date.now();
    const shot = (t: number) =>
      call(tokenA, 'shot', {
        shot_index: 1,
        input: { tapTime: t, periodTapTime: t },
        claimed_result: 'miss',
      });
    await pool.query('update amateur_duel_participant set period_paused_at=$2 where match_id=$1', [
      id,
      new Date(start + 1000),
    ]);
    vi.setSystemTime(start + 8000);
    for (const token of [tokenA, tokenB]) {
      const m = (await call(token)).json().match;
      expect(m.me.clock).toMatchObject({ periodElapsedMs: 1000, running: false });
      expect(m.me.scene_elapsed_ms).toBe(1000);
    }
    expect((await shot(1000)).statusCode).toBe(409);
    await pool.query(
      'update amateur_duel_participant set period_paused_at=null, period_paused_ms=7000 where match_id=$1',
      [id],
    );
    vi.setSystemTime(start + 67010);
    expect((await shot(60000)).statusCode).toBe(409);
    expect((await shot(59999)).statusCode).toBe(200);
    expect((await call(tokenA, 'period/finish')).statusCode).toBe(200);
    expect((await call(tokenA)).json().match.me.shots_taken).toBe(1);
  });

  it('cancels without career wear when neither player enters the ice', async () => {
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',
      [userA],
    );
    await pool.query(
      "insert into amateur_career(user_id,version,goalie_id,goalie) values ($1,1,gen_random_uuid(),'{}')",
      [userA],
    );
    await pool.query(
      `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
      select $1,id,1 from admin_inventory_items where item_kind='stick' and rarity='common' and deleted_at is null`,
      [userA],
    );
    await pool.query(
      `insert into user_equipment(user_id,equipped_stick_instance_id,equipped_stick_item_id)
      select $1,id,inventory_item_id from user_inventory_instance where user_id=$1 on conflict(user_id) do update set equipped_stick_instance_id=excluded.equipped_stick_instance_id,equipped_stick_item_id=excluded.equipped_stick_item_id`,
      [userA],
    );
    const matchId = await createActiveMatch();
    await pool.query(
      "update amateur_duel_match set starts_at=now()-interval '1 hour', ends_at=now()-interval '1 second' where id=$1",
      [matchId],
    );
    const response = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matches/' + matchId + '/settle',
      headers: auth(tokenA),
    });
    expect(response.json().match.status).toBe('cancelled');
    expect(
      (
        await pool.query('select charges_available from user_inventory_instance where user_id=$1', [
          userA,
        ])
      ).rows,
    ).toEqual([{ charges_available: 1 }]);
    expect(
      (await pool.query('select * from amateur_career_event where user_id=$1', [userA])).rowCount,
    ).toBe(0);
  });

  it('keeps an elite career wear override limited to the requested duel', async () => {
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',
      [userA],
    );
    await pool.query(
      "insert into amateur_career(user_id,version,goalie_id,goalie) values ($1,1,gen_random_uuid(),'{}')",
      [userA],
    );
    const stock = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
      select $1,id,case when rarity='common' then 1 else 9 end from admin_inventory_items where item_kind='stick' and rarity in ('common','legendary') and deleted_at is null returning id,inventory_item_id,charges_available`,
        [userA],
      )
    ).rows;
    const base = stock.find((s) => s.charges_available === 1);
    const elite = stock.find((s) => s.charges_available === 9);
    await pool.query(
      `insert into user_equipment(user_id,equipped_stick_instance_id,equipped_stick_item_id) values ($1,$2,$3)
      on conflict (user_id) do update set equipped_stick_instance_id=$2,equipped_stick_item_id=$3`,
      [userA, base.id, base.inventory_item_id],
    );
    const id = (await challenge(await createTemplate({ ranked: false }))).json().match.id;
    const call = (action: string, token: string, payload = {}) =>
      app.inject({
        method: 'POST',
        url: '/duel/amateur/matches/' + id + '/' + action,
        headers: auth(token),
        payload,
      });
    expect((await call('accept', tokenB)).statusCode).toBe(200);
    expect(
      (
        await call('ready', tokenA, {
          loadout: { stick: base.id, preferences: { replacementRules: { stick: 'best' } } },
        })
      ).statusCode,
    ).toBe(200);
    expect((await call('ready', tokenB, { loadout: {} })).statusCode).toBe(200);
    expect((await call('period/start', tokenA)).statusCode).toBe(200);
    const result = await call('shot', tokenA, {
      shot_index: 1,
      input: { tapTime: 1 },
      claimed_result: 'miss',
    });
    expect(result.json().updated_loadout.items[0].id).toBe(elite.id);
    expect(
      (
        await pool.query('select equipped_stick_instance_id from user_equipment where user_id=$1', [
          userA,
        ])
      ).rows[0].equipped_stick_instance_id,
    ).toBeNull();
  });

  it('switches to the spare for the next shot under career wear', async () => {
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',
      [userA],
    );
    await pool.query(
      "insert into amateur_career(user_id,version,goalie_id,goalie,replacement_rules) values ($1,1,gen_random_uuid(),'{}',$2)",
      [userA, { stick: 'same' }],
    );
    const rows = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
      select $1,id,n from admin_inventory_items cross join generate_series(1,2) n where item_kind='stick' and rarity='common' and deleted_at is null returning id,charges_available`,
        [userA],
      )
    ).rows;
    const first = rows.find((i) => i.charges_available === 1).id;
    const spare = rows.find((i) => i.charges_available === 2).id;
    const matchId = (
      await challenge(
        await createTemplate({
          periodRules: [{ periodNumber: 1, mode: 'quota', shotsLimit: 3, durationMs: 1200000 }],
        }),
      )
    ).json().match.id;
    expect((await acceptReadyAndStart(matchId, { loadout: { stick: first } })).statusCode).toBe(
      200,
    );
    for (const n of [1, 2]) {
      const shot = await app.inject({
        method: 'POST',
        url: '/duel/amateur/matches/' + matchId + '/shot',
        headers: auth(tokenA),
        payload: { shot_index: n, input: { tapTime: n * 1000 }, claimed_result: 'miss' },
      });
      expect(shot.statusCode).toBe(200);
      if (n === 1) expect(shot.json().updated_loadout.items[0].id).toBe(spare);
    }
    expect(
      (
        await pool.query('select charges_available from user_inventory_instance where id=$1', [
          spare,
        ])
      ).rows[0].charges_available,
    ).toBe(1);
  });

  it('settles actual career wear on both sides of a duel without legacy double billing', async () => {
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=any($1::uuid[])',
      [[userA, userB]],
    );
    await pool.query('insert into amateur_career(user_id,version) values ($1,1),($2,1)', [userA,userB]);
    const client = await pool.connect();
    try {
      await createCareerGoalie(client, userA);
      await createCareerGoalie(client, userB);
    } finally {
      client.release();
    }
    const stock = (
      await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
      select $1,id,10,10 from admin_inventory_items where item_kind in ('stick','goalie_protection') and rarity='common' and deleted_at is null returning id,inventory_item_id`,
        [userA],
      )
    ).rows;
    await pool.query(
      `insert into user_equipment(user_id,equipped_goalie_protection_instance_id,equipped_stick_instance_id,equipped_stick_item_id)
      select $1,g.id,s.id,s.inventory_item_id from user_inventory_instance g join admin_inventory_items gi on gi.id=g.inventory_item_id
      cross join user_inventory_instance s join admin_inventory_items si on si.id=s.inventory_item_id
      where g.user_id=$1 and s.user_id=$1 and gi.item_kind='goalie_protection' and si.item_kind='stick'
      on conflict (user_id) do update set equipped_goalie_protection_instance_id=excluded.equipped_goalie_protection_instance_id,equipped_stick_instance_id=excluded.equipped_stick_instance_id,equipped_stick_item_id=excluded.equipped_stick_item_id`,
      [userA],
    );
    const matchId = await createActiveMatch();
    const counts = async () =>
      (
        await pool.query(
          'select charges_available from user_inventory_instance where id=any($1::uuid[])',
          [stock.map((s) => s.id)],
        )
      ).rows.map((r) => r.charges_available);
    expect(await counts()).toEqual([10, 10]);
    for (const token of [tokenA, tokenB]) {
      const url = '/duel/amateur/matches/' + matchId;
      expect(
        (await app.inject({ method: 'POST', url: url + '/period/start', headers: auth(token) }))
          .statusCode,
      ).toBe(200);
      const shot = await app.inject({
        method: 'POST',
        url: url + '/shot',
        headers: auth(token),
        payload: { shot_index: 1, input: { tapTime: 1 }, claimed_result: 'miss' },
      });
      expect(shot.statusCode).toBe(200);
    }
    expect(await counts()).toEqual([9, 9]);
    const profile=await app.inject({method:'GET',url:'/users/'+userA+'?countersOnly=true',headers:auth(tokenB)});
    expect(profile.json().duelStats).toMatchObject({played:1,shots:1});
    expect(
      (
        await pool.query(
          "select * from amateur_career_event where source='duel' and user_id=$1 and attempt_id=$2",
          [userA, matchId],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('keeps private match preferences separate from the locker and opponent', async () => {
    const id = (await challenge(await createTemplate())).json().match.id;
    await pool.query(
      "insert into amateur_career(user_id,version,goalie_id,goalie) values ($1,1,gen_random_uuid(),'{}')",
      [userA],
    );
    await pool.query(
      'update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',
      [userA],
    );
    const call = (action: string, token: string, loadout = {}) =>
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${id}/${action}`,
        headers: auth(token),
        payload: { loadout },
      });
    expect((await call('accept', tokenB)).statusCode).toBe(200);
    const preferences = { nutritionFor: 'goalie', replacementRules: { stick: 'best' } };
    expect((await call('ready', tokenA, { preferences })).statusCode).toBe(200);
    const b = await call('ready', tokenB);
    expect(b.statusCode).toBe(200);
    expect(b.body).not.toContain('replacementRules');
    expect(
      (
        await pool.query(
          'select career_plan from amateur_duel_participant where match_id=$1 and user_id=$2',
          [id, userA],
        )
      ).rows[0].career_plan,
    ).toMatchObject(preferences);
    expect(
      (await pool.query('select replacement_rules from amateur_career where user_id=$1', [userA]))
        .rows[0].replacement_rules,
    ).toEqual({});
  });

  async function acceptReadyAndStart(
    matchId: string,
    opts: { token?: string; loadout?: Record<string, string | null> } = {},
  ) {
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(opts.token ?? tokenA),
      payload: { loadout: opts.loadout ?? {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    return app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(opts.token ?? tokenA),
    });
  }

  async function createActiveMatch(startPeriod = false, totalPeriods = 1): Promise<string> {
    const matchId = String((await challenge(await createTemplate({totalPeriods}))).json().match.id);
    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    for (const token of [tokenA, tokenB]) {
      const ready = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/ready`,
        headers: auth(token),
        payload: { loadout: {} },
      });
      expect(ready.statusCode).toBe(200);
    }
    if (startPeriod) {
      const started = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/period/start`,
        headers: auth(tokenA),
      });
      expect(started.statusCode).toBe(200);
    }
    return matchId;
  }

  async function snapshotRestrictedAmateurState(): Promise<Record<string, unknown>> {
    const queries = {
      users: pool.query(
        `select id, level, xp, experience, lifetime_shots_total, lifetime_goals_total
           from users
          where id = any($1::uuid[])
          order by id`,
        [[userA, userB]],
      ),
      matches: pool.query(
        `select to_jsonb(duel_match) - 'created_at' - 'updated_at' as row
           from amateur_duel_match duel_match
          order by duel_match.id`,
      ),
      participants: pool.query(
        `select to_jsonb(participant) - 'created_at' - 'updated_at' as row
           from amateur_duel_participant participant
          order by participant.match_id, participant.user_id`,
      ),
      periodLogs: pool.query(
        `select to_jsonb(period_log) - 'created_at' as row
           from amateur_duel_period_log period_log
          order by period_log.id`,
      ),
      tickets: pool.query(
        `select to_jsonb(ticket) - 'created_at' - 'updated_at' as row
           from amateur_duel_matchmaking_ticket ticket
          order by ticket.id`,
      ),
      shots: pool.query(
        `select to_jsonb(shot) - 'created_at' as row
           from shot_session shot
          where shot.mode = 'amateur_duel'
          order by shot.id`,
      ),
      inventoryInstances: pool.query(
        `select to_jsonb(instance) - 'created_at' - 'updated_at' as row
           from user_inventory_instance instance
          where instance.user_id = $1
          order by instance.id`,
        [userA],
      ),
      legacyInventory: pool.query(
        `select to_jsonb(inventory) - 'created_at' - 'updated_at' as row
           from user_inventory_item inventory
          where inventory.user_id = $1
          order by inventory.inventory_item_id`,
        [userA],
      ),
      currencyAccounts: pool.query(
        `select to_jsonb(account) - 'created_at' - 'updated_at' as row
           from user_currency_account account
          where account.user_id = any($1::uuid[])
          order by account.user_id`,
        [[userA, userB]],
      ),
      currencyLedger: pool.query(
        `select to_jsonb(ledger) - 'created_at' as row
           from currency_ledger ledger
          where ledger.user_id = any($1::uuid[])
          order by ledger.id`,
        [[userA, userB]],
      ),
      ratings: pool.query(
        `select to_jsonb(rating) - 'updated_at' as row
           from amateur_duel_rating rating
          where rating.user_id = any($1::uuid[])
          order by rating.season_key, rating.user_id`,
        [[userA, userB]],
      ),
      ratingMatches: pool.query(
        `select to_jsonb(rating_match) - 'created_at' as row
           from amateur_duel_rating_match rating_match
          where rating_match.user_id = any($1::uuid[])
          order by rating_match.match_id, rating_match.user_id`,
        [[userA, userB]],
      ),
      achievements: pool.query(
        `select to_jsonb(user_achievement) as row
           from user_achievements user_achievement
          where user_achievement.user_id = any($1::uuid[])
          order by user_achievement.user_id, user_achievement.achievement_id`,
        [[userA, userB]],
      ),
      achievementProgress: pool.query(
        `select to_jsonb(progress) - 'updated_at' as row
           from achievement_progress progress
          where progress.user_id = any($1::uuid[])
          order by progress.user_id, progress.key`,
        [[userA, userB]],
      ),
      rewardTokens: pool.query(
        `select to_jsonb(account) - 'created_at' - 'updated_at' as row
           from user_reward_token_account account
          where account.user_id = any($1::uuid[])
          order by account.user_id`,
        [[userA, userB]],
      ),
      achievementTokenLedger: pool.query(
        `select to_jsonb(ledger) - 'created_at' as row
           from achievement_token_ledger ledger
          where ledger.user_id = any($1::uuid[])
          order by ledger.id`,
        [[userA, userB]],
      ),
      events: pool.query(
        `select to_jsonb(event) - 'created_at' as row
           from event_log event
          where event.user_id = any($1::uuid[])
          order by event.id`,
        [[userA, userB]],
      ),
      messages: pool.query(
        `select to_jsonb(chat_message) - 'created_at' - 'updated_at' as row
           from messages chat_message
          order by chat_message.id`,
      ),
    };
    return Object.fromEntries(
      await Promise.all(
        Object.entries(queries).map(async ([key, query]) => [key, (await query).rows] as const),
      ),
    );
  }

  async function scheduleTournamentLock(userId = userA, startsInMs = 30 * 60_000) {
    const startsAt = new Date(Date.now() + startsInMs);
    const tournament = await pool.query<{ id: string }>(
      `insert into tournament (slug, title, status, regular_source, created_by)
       values ($1, 'Lock cup', 'regular', 'head_to_head', $2) returning id`,
      [`lock-${userId}`, userId],
    );
    const tournamentId = tournament.rows[0]!.id;
    const participant = await pool.query<{ id: string }>(
      `insert into tournament_participant (tournament_id, user_id, state)
       values ($1, $2, 'approved') returning id`,
      [tournamentId, userId],
    );
    const round = await pool.query<{ id: string }>(
      `insert into tournament_round (tournament_id, stage, number, status, starts_at)
       values ($1, 'regular', 1, 'open', $2) returning id`,
      [tournamentId, startsAt],
    );
    await pool.query(
      `insert into tournament_fixture
       (tournament_id, round_id, fixture_number, home_participant_id, scheduled_starts_at, window_ends_at, status)
       values ($1, $2, 1, $3, $4, $5, 'scheduled')`,
      [
        tournamentId,
        round.rows[0]!.id,
        participant.rows[0]!.id,
        startsAt,
        new Date(startsAt.getTime() + 2 * 3_600_000),
      ],
    );
    return tournamentId;
  }

  async function createPlayoffSeriesPair(
    firstUserId = userA,
    secondUserId = userB,
    status: 'pending' | 'scheduled' | 'active' | 'completed' | 'paused' | 'cancelled' = 'scheduled',
  ) {
    const tournament = await pool.query<{ id: string }>(
      `insert into tournament (slug, title, status, regular_source, created_by)
       values ($1, 'Playoff opponent cup', 'playoff', 'head_to_head', $2)
       returning id`,
      [`playoff-opponent-${firstUserId}-${secondUserId}`, firstUserId],
    );
    const participants = await pool.query<{ id: string; user_id: string }>(
      `insert into tournament_participant (tournament_id, user_id, state, seed)
       values ($1, $2, 'approved', 1), ($1, $3, 'approved', 2)
       returning id, user_id`,
      [tournament.rows[0]!.id, firstUserId, secondUserId],
    );
    const firstParticipantId = participants.rows.find(
      (participant) => participant.user_id === firstUserId,
    )!.id;
    const secondParticipantId = participants.rows.find(
      (participant) => participant.user_id === secondUserId,
    )!.id;
    const round = await pool.query<{ id: string }>(
      `insert into tournament_round (tournament_id, stage, number, status)
       values ($1, 'playoff', 1, 'scheduled') returning id`,
      [tournament.rows[0]!.id],
    );
    const series = await pool.query<{ id: string }>(
      `insert into tournament_playoff_series
         (tournament_id, round_id, bracket_position, higher_seed_participant_id,
          lower_seed_participant_id, wins_required, home_sequence, status)
       values ($1, $2, 1, $3, $4, 4, '["higher","lower"]'::jsonb, $5)
       returning id`,
      [tournament.rows[0]!.id, round.rows[0]!.id, firstParticipantId, secondParticipantId, status],
    );
    await pool.query(
      `insert into tournament_round_game_day
       (round_id,day_number,local_date,first_game_local_time,first_game_starts_at,
        max_result_bearing_games,readiness_duration,planned_start_interval)
       values ($1,1,(now() at time zone 'Europe/Moscow')::date,'18:00',
        (((now() at time zone 'Europe/Moscow')::date + time '18:00') at time zone 'Europe/Moscow'),
        4,interval '5 minutes',interval '30 minutes')`,
      [round.rows[0]!.id],
    );
    return series.rows[0]!.id;
  }

  it('blocks playoff opponents only on their scheduled local game days', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set local_date='2030-10-07',
       first_game_starts_at='2030-10-07T15:00:00Z'
       from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    await pool.query(
      `insert into tournament_round_game_day
       (round_id,day_number,local_date,first_game_local_time,first_game_starts_at,
        max_result_bearing_games,readiness_duration,planned_start_interval)
       select round_id,2,'2030-10-08','18:00','2030-10-08T15:00:00Z',
        3,interval '5 minutes',interval '30 minutes'
       from tournament_playoff_series where id=$1`,
      [seriesId],
    );
    const client = await pool.connect();
    try {
      for (const [instant, blocked] of [
        ['2030-10-06T12:00:00Z', false],
        ['2030-10-06T20:59:59Z', false],
        ['2030-10-06T21:00:00Z', true],
        ['2030-10-07T20:59:59Z', true],
        ['2030-10-07T21:00:00Z', true],
        ['2030-10-08T20:59:59Z', true],
        ['2030-10-08T21:00:00Z', false],
      ] as const) {
        expect(
          (await getBlockedPlayoffOpponentIds(client, userA, [userB], new Date(instant))).has(
            userB,
          ),
          instant,
        ).toBe(blocked);
      }
    } finally {
      client.release();
    }
  });

  it.each(['round', 'pair'] as const)(
    'follows a %s day reschedule instead of the old date',
    async (source) => {
      const seriesId = await createPlayoffSeriesPair();
      await pool.query(
        `update tournament_round_game_day d set local_date='2030-10-07',
       first_game_starts_at='2030-10-07T15:00:00Z',
       rescheduled_starts_at=case when $2='round' then '2030-10-08T15:00:00Z'::timestamptz else null end
       from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
        [seriesId, source],
      );
      if (source === 'pair') {
        await pool.query(
          `insert into tournament_series_game_day_schedule (series_id,round_game_day_id,starts_at)
         select $1,d.id,'2030-10-08T15:00:00Z' from tournament_round_game_day d
         join tournament_playoff_series s on s.round_id=d.round_id where s.id=$1`,
          [seriesId],
        );
        // A planned fixture can still carry its original timestamp before an attempt exists.
        await pool.query(
          `insert into tournament_fixture (tournament_id,round_id,series_id,fixture_number,
           scheduled_starts_at,status)
           select tournament_id,round_id,id,1,'2030-10-07T15:00:00Z','scheduled'
           from tournament_playoff_series where id=$1`,
          [seriesId],
        );
      }
      const client = await pool.connect();
      try {
        expect(
          (
            await getBlockedPlayoffOpponentIds(
              client,
              userA,
              [userB],
              new Date('2030-10-07T12:00:00Z'),
            )
          ).size,
        ).toBe(0);
        expect(
          (
            await getBlockedPlayoffOpponentIds(
              client,
              userA,
              [userB],
              new Date('2030-10-08T12:00:00Z'),
            )
          ).has(userB),
        ).toBe(true);
      } finally {
        client.release();
      }
    },
  );

  it('follows a fixture rescheduled before its first attempt without moving other game days', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set local_date='2030-10-07',
       first_game_starts_at='2030-10-07T15:00:00Z'
       from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    await pool.query(
      `insert into tournament_round_game_day
       (round_id,day_number,local_date,first_game_local_time,first_game_starts_at,
        max_result_bearing_games,readiness_duration,planned_start_interval)
       select round_id,2,'2030-10-09','18:00','2030-10-09T15:00:00Z',
       3,interval '5 minutes',interval '30 minutes'
       from tournament_playoff_series where id=$1`,
      [seriesId],
    );
    const fixture = (
      await pool.query<{ id: string; tournament_id: string }>(
        `insert into tournament_fixture (tournament_id,round_id,series_id,fixture_number,
       scheduled_starts_at,status)
       select tournament_id,round_id,id,1,'2030-10-07T15:00:00Z','scheduled'
       from tournament_playoff_series where id=$1 returning id,tournament_id`,
        [seriesId],
      )
    ).rows[0]!;
    await rescheduleTournamentFixture(pool, {
      tournamentId: fixture.tournament_id,
      fixtureId: fixture.id,
      startsAt: new Date('2030-10-08T15:00:00Z'),
      endsAt: new Date('2030-10-08T16:00:00Z'),
      reason: 'Move first game before attempt creation',
      adminUserId: userA,
    });
    const client = await pool.connect();
    try {
      for (const [instant, blocked] of [
        ['2030-10-07T12:00:00Z', false],
        ['2030-10-08T12:00:00Z', true],
        ['2030-10-09T12:00:00Z', true],
      ] as const) {
        expect(
          (await getBlockedPlayoffOpponentIds(client, userA, [userB], new Date(instant))).has(
            userB,
          ),
          instant,
        ).toBe(blocked);
      }
    } finally {
      client.release();
    }
  });

  it('keeps every game date when multiple no-attempt fixtures in one day are individually moved', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set local_date='2030-10-07',
       first_game_starts_at='2030-10-07T15:00:00Z'
       from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    const fixtures = (
      await pool.query<{ id: string; tournament_id: string; fixture_number: number }>(
        `insert into tournament_fixture (tournament_id,round_id,series_id,fixture_number,
       scheduled_starts_at,status,result_snapshot)
       select tournament_id,round_id,id,game_number,'2030-10-07T15:00:00Z','conditional',
       jsonb_build_object('gameNumber',game_number)
       from tournament_playoff_series cross join generate_series(1,3) game_number
       where id=$1 returning id,tournament_id,fixture_number`,
        [seriesId],
      )
    ).rows;
    for (const [gameNumber, startsAt, endsAt] of [
      [2, '2030-10-08T15:00:00Z', '2030-10-08T16:00:00Z'],
      [3, '2030-10-10T15:00:00Z', '2030-10-10T16:00:00Z'],
    ] as const) {
      const fixture = fixtures.find((row) => row.fixture_number === gameNumber)!;
      await rescheduleTournamentFixture(pool, {
        tournamentId: fixture.tournament_id,
        fixtureId: fixture.id,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
        reason: 'Individual conditional game move',
        adminUserId: userA,
      });
    }
    const client = await pool.connect();
    try {
      for (const [instant, blocked] of [
        ['2030-10-07T12:00:00Z', true],
        ['2030-10-08T12:00:00Z', true],
        ['2030-10-09T12:00:00Z', false],
        ['2030-10-10T12:00:00Z', true],
      ] as const) {
        expect(
          (await getBlockedPlayoffOpponentIds(client, userA, [userB], new Date(instant))).has(
            userB,
          ),
          instant,
        ).toBe(blocked);
      }
    } finally {
      client.release();
    }
  });

  it('does not retain a planned day lock after all of its fixtures are cancelled', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `insert into tournament_fixture (tournament_id,round_id,series_id,fixture_number,
       scheduled_starts_at,status)
       select tournament_id,round_id,id,1,now(),'cancelled'
       from tournament_playoff_series where id=$1`,
      [seriesId],
    );
    const client = await pool.connect();
    try {
      expect((await getBlockedPlayoffOpponentIds(client, userA, [userB])).size).toBe(0);
    } finally {
      client.release();
    }
  });

  it('uses tournament timezone rather than the user timezone or Moscow default', async () => {
    const seriesId = await createPlayoffSeriesPair();
    const revision = await pool.query<{ id: string }>(
      `insert into tournament_revision (tournament_id,revision,rules_snapshot,created_by)
       select tournament_id,1,'{"config":{"timezone":"Asia/Vladivostok"}}'::jsonb,$2
       from tournament_playoff_series where id=$1 returning id`,
      [seriesId, userA],
    );
    await pool.query(
      `update tournament t set published_revision_id=$2 from tournament_playoff_series s where s.tournament_id=t.id and s.id=$1`,
      [seriesId, revision.rows[0]!.id],
    );
    await pool.query(
      `update tournament_round_game_day d set local_date='2030-10-07', first_game_starts_at='2030-10-07T08:00:00Z' from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    const client = await pool.connect();
    try {
      expect(
        (
          await getBlockedPlayoffOpponentIds(
            client,
            userA,
            [userB],
            new Date('2030-10-06T13:59:59Z'),
          )
        ).size,
      ).toBe(0);
      expect(
        (
          await getBlockedPlayoffOpponentIds(
            client,
            userA,
            [userB],
            new Date('2030-10-06T14:00:00Z'),
          )
        ).has(userB),
      ).toBe(true);
    } finally {
      client.release();
    }
  });

  it('keeps the whole game day blocked after its daily quota closes but releases a finished series', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set status='closed' from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    const client = await pool.connect();
    try {
      expect((await getBlockedPlayoffOpponentIds(client, userA, [userB])).has(userB)).toBe(true);
      await pool.query(`update tournament_playoff_series set status='completed' where id=$1`, [
        seriesId,
      ]);
      expect((await getBlockedPlayoffOpponentIds(client, userA, [userB])).size).toBe(0);
    } finally {
      client.release();
    }
  });

  it('allows an ordinary invitation and acceptance on a playoff rest day', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set local_date=local_date+1, first_game_starts_at=first_game_starts_at+interval '1 day' from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    const availability = await app.inject({
      method: 'GET',
      url: `/duel/amateur/challenge/availability?opponent_user_id=${userB}`,
      headers: auth(tokenA),
    });
    expect(availability.statusCode).toBe(200);
    const invitation = await challenge(await createTemplate());
    expect(invitation.statusCode).toBe(200);
    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${invitation.json().match.id}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
  });

  it('follows an individually rescheduled playoff game and ignores the stale day date', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query(
      `update tournament_round_game_day d set local_date='2030-10-07',
       first_game_starts_at='2030-10-07T15:00:00Z'
       from tournament_playoff_series s where s.round_id=d.round_id and s.id=$1`,
      [seriesId],
    );
    const fixture = await pool.query<{ id: string }>(
      `insert into tournament_fixture (tournament_id,round_id,series_id,fixture_number,
       home_participant_id,away_participant_id,scheduled_starts_at,status)
       select tournament_id,round_id,id,1,higher_seed_participant_id,lower_seed_participant_id,
       '2030-10-07T15:00:00Z','scheduled' from tournament_playoff_series where id=$1 returning id`,
      [seriesId],
    );
    await pool.query(
      `insert into tournament_fixture_attempt (fixture_id,round_game_day_id,attempt_number,kind,
       status,scheduled_starts_at,readiness_expires_at,hard_deadline_at,is_result_bearing)
       select $2,d.id,1,'initial','pending','2030-10-08T15:00:00Z','2030-10-08T15:05:00Z',
       '2030-10-08T15:25:00Z',true from tournament_round_game_day d
       join tournament_playoff_series s on s.round_id=d.round_id where s.id=$1`,
      [seriesId, fixture.rows[0]!.id],
    );
    await pool.query(
      `update tournament_fixture set rescheduled_reason='Moved to tomorrow' where id=$1`,
      [fixture.rows[0]!.id],
    );
    const client = await pool.connect();
    try {
      expect(
        (
          await getBlockedPlayoffOpponentIds(
            client,
            userA,
            [userB],
            new Date('2030-10-07T12:00:00Z'),
          )
        ).size,
      ).toBe(0);
      expect(
        (
          await getBlockedPlayoffOpponentIds(
            client,
            userA,
            [userB],
            new Date('2030-10-08T12:00:00Z'),
          )
        ).has(userB),
      ).toBe(true);
      await pool.query(`update tournament_fixture set status='cancelled' where id=$1`, [
        fixture.rows[0]!.id,
      ]);
      expect(
        (
          await getBlockedPlayoffOpponentIds(
            client,
            userA,
            [userB],
            new Date('2030-10-08T12:00:00Z'),
          )
        ).size,
      ).toBe(0);
    } finally {
      client.release();
    }
  });

  it('hides a playoff opponent on a game day until the series ends', async () => {
    await createTemplate();
    const seriesId = await createPlayoffSeriesPair();

    const blocked = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(blocked.statusCode).toBe(200);
    expect(blocked.json().users.map((user: { userId: string }) => user.userId)).not.toContain(
      userB,
    );

    await pool.query("update tournament_playoff_series set status = 'completed' where id = $1", [
      seriesId,
    ]);
    const available = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(available.json().users.map((user: { userId: string }) => user.userId)).toContain(userB);
  });

  it.each(['pending', 'scheduled', 'active', 'paused'] as const)(
    'rejects a direct ordinary challenge against a %s playoff opponent',
    async (seriesStatus) => {
      const templateId = await createTemplate();
      await createPlayoffSeriesPair(userA, userB, seriesStatus);

      const response = await challenge(templateId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error).toMatchObject({ code: 'playoff_opponent_blocked' });
      expect(
        (await pool.query('select count(*)::int as total from amateur_duel_match')).rows[0].total,
      ).toBe(0);
    },
  );

  it('rejects opening ordinary duel setup for a future playoff opponent', async () => {
    await createPlayoffSeriesPair();

    const blocked = await app.inject({
      method: 'GET',
      url: `/duel/amateur/challenge/availability?opponent_user_id=${userB}`,
      headers: auth(tokenA),
    });

    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toMatchObject({ code: 'playoff_opponent_blocked' });
  });

  it('allows opening ordinary duel setup after the playoff series finishes', async () => {
    const seriesId = await createPlayoffSeriesPair();
    await pool.query("update tournament_playoff_series set status = 'completed' where id = $1", [
      seriesId,
    ]);

    const available = await app.inject({
      method: 'GET',
      url: `/duel/amateur/challenge/availability?opponent_user_id=${userB}`,
      headers: auth(tokenA),
    });

    expect(available.statusCode).toBe(200);
    expect(available.json()).toMatchObject({
      available: true,
      formats: {
        express: { available: true },
        express_plus: { available: true },
        classic: { available: true },
      },
    });
  });

  it('rechecks the playoff pairing when an older ordinary invitation is accepted', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    await createPlayoffSeriesPair();

    const response = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({ code: 'playoff_opponent_blocked' });
  });

  it('skips a queued future playoff opponent during ordinary matchmaking', async () => {
    const templateId = await createTemplate();
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/duel/amateur/matchmaking/join',
          headers: auth(tokenB),
          payload: { duel_kinds: ['classic'] },
        })
      ).statusCode,
    ).toBe(200);
    await createPlayoffSeriesPair();
    const laterUser = await createOpponent(101);
    await pool.query(
      `insert into amateur_duel_matchmaking_ticket
         (template_id, user_id, expires_at, duel_kinds)
       values ($1, $2, now() + interval '2 minutes', '["classic"]'::jsonb)`,
      [templateId, laterUser],
    );

    const response = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { duel_kinds: ['classic'] },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().match.opponent.user_id).toBe(laterUser);
  });

  it.each(['challenger', 'opponent'])(
    'blocks challenge when the %s has a tournament lock',
    async (side) => {
      const templateId = await createTemplate();
      await scheduleTournamentLock(side === 'challenger' ? userA : userB);
      const response = await challenge(templateId);
      expect(response.statusCode).toBe(409);
      expect(
        (await pool.query('select count(*)::int as total from amateur_duel_match')).rows[0].total,
      ).toBe(0);
    },
  );

  it('keeps locked invitations visible and decline available while rejecting acceptance', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    await scheduleTournamentLock(userB);
    const challengerOverview = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(challengerOverview.json().matches[0].duel_lock).toMatchObject({
      blocked: true,
      reason: 'scheduled_tournament',
      subject: 'opponent',
    });
    const overview = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenB),
    });
    expect(overview.json().duel_lock).toMatchObject({
      blocked: true,
      reason: 'scheduled_tournament',
    });
    expect(overview.json().matches[0]).toMatchObject({ id: matchId, duel_lock: { blocked: true } });
    expect(overview.json().matches[0].duel_lock.subject).toBeUndefined();
    const detail = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(detail.json().match.duel_lock.subject).toBe('opponent');
    await scheduleTournamentLock(userA);
    const bothLocked = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(bothLocked.json().match.duel_lock.blocked).toBe(true);
    expect(bothLocked.json().match.duel_lock.subject).toBeUndefined();
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/decline`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
  });

  it('hides locked opponents, cancels their queued tickets, and restores visibility after completion', async () => {
    await createTemplate();
    const joined = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenB),
      payload: { duel_kinds: ['classic'] },
    });
    expect(joined.statusCode).toBe(200);
    const tournamentId = await scheduleTournamentLock(userB);
    const search = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(search.json().users.map((u: { userId: string }) => u.userId)).not.toContain(userB);
    const blockedProfile = await app.inject({
      method: 'GET',
      url: `/duel/amateur/challenge/availability?opponent_user_id=${userB}`,
      headers: auth(tokenA),
    });
    expect(blockedProfile.json()).toMatchObject({
      available: false,
      formats: { classic: { available: false, reason: 'tournament', player: 'opponent' } },
    });
    const refused = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenB),
      payload: { duel_kinds: ['classic'] },
    });
    expect(refused.statusCode).toBe(409);
    expect(
      (
        await pool.query('select status from amateur_duel_matchmaking_ticket where user_id = $1', [
          userB,
        ])
      ).rows[0].status,
    ).toBe('cancelled');
    const available = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { duel_kinds: ['classic'] },
    });
    expect(available.json().ticket).toBeDefined();
    await pool.query("update tournament_fixture set status = 'settled' where tournament_id = $1", [
      tournamentId,
    ]);
    const unlocked = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(unlocked.json().users.map((u: { userId: string }) => u.userId)).toContain(userB);
    expect(
      (await pool.query('select matchmaking_enabled from amateur_duel_template')).rows.every(
        (r) => r.matchmaking_enabled,
      ),
    ).toBe(true);
  });

  it('uses a constant query count for 1 and 50 opponents while preserving per-format locks', async () => {
    await createTemplate({ duelKind: 'classic', readyDurationMs: 60_000 });
    await createTemplate({ duelKind: 'express', readyDurationMs: 60_000 });
    await createTemplate({ duelKind: 'express_plus', readyDurationMs: 60_000 });
    for (let index = 0; index < 49; index += 1) await createOpponent(index);
    await scheduleTournamentLock(userB, 3_600_000 + 300_000);
    const search = (limit: number) =>
      app.inject({
        method: 'GET',
        url: `/duel/amateur/opponents?limit=${limit}`,
        headers: auth(tokenA),
      });
    await search(1); // Warm the authenticated presence throttle before measuring.
    const queries = vi.spyOn(Client.prototype, 'query');
    const countSearchQueries = () => {
      const candidateIndex = queries.mock.calls.findIndex((call) =>
        String(call[0]).includes('select id, display_name, avatar_url, last_seen_at'),
      );
      expect(candidateIndex).toBeGreaterThanOrEqual(0);
      const connection = queries.mock.instances[candidateIndex];
      const transactionQueries = queries.mock.calls
        .filter((_, index) => queries.mock.instances[index] === connection)
        .map((call) => String(call[0]));
      const start = transactionQueries.indexOf('begin');
      const end = transactionQueries.indexOf('commit', start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      return end - start + 1;
    };
    try {
      expect((await search(1)).json().users).toHaveLength(1);
      const singleCount = countSearchQueries();
      queries.mockClear();
      const response = await search(50);
      const fiftyCount = countSearchQueries();
      expect(response.statusCode).toBe(200);
      const users = response.json().users;
      expect(users).toHaveLength(50);
      const scheduled = users.find((user: { userId: string }) => user.userId === userB);
      expect(scheduled.format_locks.classic).toMatchObject({
        blocked: true,
        reason: 'scheduled_tournament',
      });
      expect(scheduled.format_locks.express).toBeNull();
      expect(
        users.find((user: { userId: string }) => user.userId !== userB).format_locks.classic,
      ).toBeNull();
      console.info('opponent query counts', { one: singleCount, fifty: fiftyCount });
      expect(fiftyCount).toBe(singleCount);
      expect(fiftyCount).toBeLessThanOrEqual(15);
    } finally {
      queries.mockRestore();
    }
  });

  it('keeps cancellation and terminal match history usable during a tournament lock', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    await scheduleTournamentLock(userA);
    const cancelled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/cancel`,
      headers: auth(tokenA),
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().match).toMatchObject({ status: 'cancelled', duel_lock: null });
    expect(
      (await app.inject({ method: 'GET', url: '/duel/amateur/history', headers: auth(tokenA) }))
        .statusCode,
    ).toBe(200);
  });

  it('skips a queued candidate whose selected format became unsafe and matches a later candidate', async () => {
    const templateId = await createTemplate({ periodDurationMs: 120_000, readyDurationMs: 60_000 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/duel/amateur/matchmaking/join',
          headers: auth(tokenB),
          payload: { duel_kinds: ['classic'] },
        })
      ).statusCode,
    ).toBe(200);
    await scheduleTournamentLock(userB, 3_600_000 + 150_000);
    const laterUser = await createOpponent(98);
    await pool.query(
      "insert into amateur_duel_matchmaking_ticket (template_id, user_id, expires_at, duel_kinds) values ($1, $2, now() + interval '2 minutes', '[\"classic\"]'::jsonb)",
      [templateId, laterUser],
    );
    const joined = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { duel_kinds: ['classic'] },
    });
    expect(joined.statusCode).toBe(200);
    expect(joined.json().match.opponent.user_id).toBe(laterUser);
  });

  it('exposes per-format safe starts and keeps a shorter selected format joinable', async () => {
    await createTemplate({
      duelKind: 'classic',
      periodDurationMs: 1_200_000,
      readyDurationMs: 60_000,
    });
    await createTemplate({
      duelKind: 'express',
      periodDurationMs: 60_000,
      readyDurationMs: 60_000,
    });
    await scheduleTournamentLock(userA, 3_600_000 + 300_000);
    const overview = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(overview.json().duel_lock).toBeNull();
    expect(overview.json().format_locks.classic).toMatchObject({
      blocked: true,
      reason: 'scheduled_tournament',
    });
    expect(overview.json().format_locks.express).toBeNull();
    const joined = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { duel_kinds: ['classic', 'express'] },
    });
    expect(joined.statusCode).toBe(200);
    expect(joined.json().ticket.duel_kinds).toEqual(['express']);
  });

  it('keeps an invitation readable after its template is soft deleted', async () => {
    const templateId = await createTemplate();
    const matchId = (await challenge(templateId)).json().match.id;
    // Wait for the real activity write from the challenge response before
    // installing the historical opponent timestamp used by this assertion.
    await vi.waitFor(async () => {
      const pending = await pool.query('select last_seen_at from users where id = $1', [userA]);
      expect(pending.rows[0]?.last_seen_at).not.toBeNull();
    });
    await pool.query("update users set last_seen_at = '2026-09-30T12:34:56.000Z' where id = $1", [
      userA,
    ]);
    await pool.query('update amateur_duel_template set deleted_at = now() where id = $1', [
      templateId,
    ]);
    const response = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenB),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().match.id).toBe(matchId);
    expect(response.json().match.opponent.last_seen_at).toBe('2026-09-30T12:34:56.000Z');
  });

  it('exposes safe-start locks for invitation acceptance, readiness and the next period before T-60', async () => {
    const templateId = await createTemplate({ periodDurationMs: 120_000, readyDurationMs: 60_000 });
    const matchId = (await challenge(templateId)).json().match.id;
    const tournamentId = await scheduleTournamentLock(userA, 3_600_000 + 150_000);
    const read = () =>
      app.inject({ method: 'GET', url: `/duel/amateur/matches/${matchId}`, headers: auth(tokenB) });
    expect((await read()).json().match.duel_lock).toMatchObject({
      blocked: true,
      reason: 'scheduled_tournament',
    });
    await pool.query("update tournament_fixture set status='settled' where tournament_id=$1", [
      tournamentId,
    ]);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    await pool.query("update tournament_fixture set status='scheduled' where tournament_id=$1", [
      tournamentId,
    ]);
    expect((await read()).json().match.duel_lock?.blocked).toBe(true);
    await pool.query("update tournament_fixture set status='settled' where tournament_id=$1", [
      tournamentId,
    ]);
    await acceptReadyAndStart(matchId);
    await pool.query(
      "update tournament_fixture set status='scheduled', scheduled_starts_at=now() + interval '61 minutes' where tournament_id=$1",
      [tournamentId],
    );
    await pool.query(
      "update amateur_duel_participant set state='accepted', current_period=0, period_started_at=null where match_id=$1 and user_id=$2",
      [matchId, userA],
    );
    const next = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(next.json().match.duel_lock?.blocked).toBe(true);
  });

  it('uses the duel shot index for first-shot detection and records acceptance only once', async () => {
    const matchId = (await challenge(await createTemplate({
      periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1_200_000, shotsLimit: 3 }],
    }))).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    const queries = vi.spyOn(Client.prototype, 'query');
    let countQuery: string;
    let countParams: unknown[];
    try {
      for (const shotIndex of [1, 2]) {
        const shot = await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/shot`,
          headers: auth(tokenA),
          payload: { shot_index: shotIndex, input: { tapTime: shotIndex * 1000 }, claimed_result: 'goal' },
        });
        expect(shot.statusCode, shot.body).toBe(200);
      }
      const call = queries.mock.calls.find(([sql]) =>
        /select count\(\*\)::int as total from shot_session\s+where/.test(String(sql)),
      );
      expect(call).toBeDefined();
      countQuery = String(call![0]);
      countParams = call![1] as unknown as unknown[];
    } finally {
      queries.mockRestore();
    }
    const events = await pool.query(
      `select 1 from event_log where type='amateur_duel_challenge_accepted'
        and payload->>'match_id'=$1`, [matchId],
    );
    expect(events.rowCount).toBe(1);
    const client = await pool.connect();
    try {
      await client.query('begin');
      // Test index eligibility, not machine-dependent elapsed time or table size.
      await client.query('set local enable_seqscan=off');
      const result = await client.query<{ 'QUERY PLAN': Array<{ Plan: QueryPlanNode }> }>(
        `explain (format json) ${countQuery}`, countParams,
      );
      expect(queryPlanNodes(result.rows[0]!['QUERY PLAN'][0]!.Plan)
        .some((node) => node['Index Name'] !== undefined &&
          node['Index Cond']?.includes('amateur_duel_match_id'))).toBe(true);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('limits career streak history work to the observed player and preserves local-day deduplication', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    await pool.query(
      `insert into shot_session
         (user_id,mode,amateur_duel_match_id,period_number,shot_index,seed,input_payload,server_result,game_core_version,created_at)
       select $1::uuid,'amateur_duel',$3::uuid,1,n+1,'streak-test','{}'::jsonb,'goal',1,
              '2026-09-30T21:30:00Z'::timestamptz + n * interval '1 day'
         from generate_series(0,6) n
       union all
       select $1::uuid,'amateur_duel',$3::uuid,1,8,'streak-test','{}'::jsonb,'goal',1,'2026-10-07T10:00:00Z'::timestamptz
       union all
       select $2::uuid,'amateur_duel',$3::uuid,1,n+1,'streak-test','{}'::jsonb,'goal',1,
              '2026-09-28T21:30:00Z'::timestamptz + n * interval '1 day'
         from generate_series(0,8) n`, [userA,userB,matchId],
    );
    const queries = vi.spyOn(Client.prototype, 'query');
    let streakQuery: string;
    let streakParams: unknown[];
    try {
      await observeCareerActivityStreak(pool, userA, new Date('2026-10-07T10:00:00Z'));
      const call = queries.mock.calls.find(([sql]) => String(sql).includes('historical_streaks.best_days'));
      expect(call).toBeDefined();
      streakQuery = String(call![0]);
      streakParams = call![1] as unknown as unknown[];
    } finally {
      queries.mockRestore();
    }
    const result = await pool.query<{ activity_day: string; best_days: number }>(streakQuery,streakParams);
    expect(result.rows).toEqual([{ activity_day: '2026-10-07', best_days: 7 }]);
    const plan = await pool.query<{ 'QUERY PLAN': Array<{ Plan: QueryPlanNode }> }>(
      `explain (analyze,format json) ${streakQuery}`,streakParams,
    );
    const scans = queryPlanNodes(plan.rows[0]!['QUERY PLAN'][0]!.Plan)
      .filter((node) => node['Relation Name'] === 'shot_session');
    expect(scans.length).toBeGreaterThan(0);
    expect(scans.reduce((total,node) => total + (node['Actual Rows'] ?? 0) * (node['Actual Loops'] ?? 1),0))
      .toBeLessThanOrEqual(8);
    const repeatQueries = vi.spyOn(Client.prototype, 'query');
    try {
      await observeCareerActivityStreak(pool,userA,new Date('2026-10-07T11:00:00Z'));
      expect(repeatQueries.mock.calls.filter(([sql]) => String(sql).includes('historical_streaks.best_days')))
        .toHaveLength(0);
    } finally {
      repeatQueries.mockRestore();
    }
    const events = await pool.query(
      `select 1 from achievement_stage_events where user_id=$1 and achievement_id='career-streak'
        and event_key='activity-day:2026-10-07'`,[userA],
    );
    expect(events.rowCount).toBe(1);
    const stages = await pool.query<{ progress: { days: number } }>(
      `select progress from user_achievement_stages where user_id=$1 and achievement_id='career-streak'`,[userA],
    );
    expect(stages.rows[0]?.progress.days).toBe(7);
  });

  it('timestamps an accepted ordinary shot after the gameplay-lock wait and recovers exactly one hour later', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    const blocker = await pool.connect();
    let accepted;
    let releasedAt = 0;
    try {
      await blocker.query('begin');
      const backend = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
      await blocker.query("select pg_advisory_xact_lock(hashtext('gameplay:' || $1))", [userA]);
      const pending = app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/shot`,
        headers: auth(tokenA),
        payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
      });
      await waitForBlockedWriter(pool, backend.rows[0]!.pid, /pg_advisory_xact_lock/i);
      releasedAt = Date.now();
      await blocker.query('commit');
      accepted = await pending;
    } finally {
      await blocker.query('rollback');
      blocker.release();
    }
    expect(accepted.statusCode).toBe(200);
    const shot = (
      await pool.query<{ created_at: Date }>(
        'select created_at from shot_session where amateur_duel_match_id=$1',
        [matchId],
      )
    ).rows[0]!;
    const acceptedAt = shot.created_at;
    expect(shot.created_at.getTime()).toBeGreaterThanOrEqual(releasedAt);
    const endsAt = new Date(acceptedAt.getTime() + 3_600_000);
    expect(
      await getGameplayLockState(pool as unknown as PoolClient, {
        userId: userA,
        action: 'start_classic',
        now: new Date(endsAt.getTime() - 1),
      }),
    ).toMatchObject({ blocked: true, endsAt });
    expect(
      await getGameplayLockState(pool as unknown as PoolClient, {
        userId: userA,
        action: 'start_classic',
        now: endsAt,
      }),
    ).toMatchObject({ blocked: false });
  });

  it('does not use recovery from an ordinary shot to block invitations or matchmaking', async () => {
    const templateId = await createTemplate();
    const matchId = (await challenge(templateId)).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });
    expect(shot.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/duel/amateur/matchmaking/join',
          headers: auth(tokenA),
          payload: { duel_kinds: ['classic'] },
        })
      ).statusCode,
    ).toBe(200);
    expect((await challenge(templateId, await createOpponent(99))).statusCode).toBe(200);
  });

  it('resumes dev 142 Classic without introducing career physics or changing shot provenance', async () => {
    const id = (await challenge(await createTemplate())).json().match.id;
    const start = await acceptReadyAndStart(id);
    expect(start.statusCode).toBe(200);
    await pool.query('update amateur_duel_match set game_core_version=142 where id=$1', [id]);
    const url = '/duel/amateur/matches/' + id;
    const resumed = await app.inject({ method: 'GET', url, headers: auth(tokenA) });
    expect(resumed.statusCode).toBe(200);
    const match = resumed.json().match;
    expect(match.me.classic).toBeUndefined();
    expect(match.opponent.classic).toBeUndefined();
    expect(match.period_speed_presets).toEqual(start.json().match.period_speed_presets);
    const shot = await app.inject({
      method: 'POST', url: url + '/shot', headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'miss' },
    });
    expect(shot.statusCode).toBe(200);
    const shots = await pool.query('select game_core_version from shot_session where amateur_duel_match_id=$1', [id]);
    expect(shots.rows).toEqual([{ game_core_version: 142 }]);
  });

  it('returns a bounded acknowledgement instead of the full match after an accepted shot', async () => {
    const templateId = await createTemplate({
      periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1_200_000, shotsLimit: 3 }],
    });
    const matchId = (await challenge(templateId)).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });

    expect(shot.statusCode).toBe(200);
    const payload = shot.json();
    expect(Object.keys(payload).sort()).toEqual([
      'awarded_points',
      'confirmed_shot_index',
      'current_period_inventory',
      'match_id',
      'participant',
      'server_result',
      'settled',
      'state_revision',
    ]);
    expect(payload).toMatchObject({
      match_id: matchId,
      confirmed_shot_index: 1,
      awarded_points: 0,
      participant: {
        state: 'period_active',
        current_period: 1,
        current_period_shots: 1,
        shots_taken: 1,
      },
      current_period_inventory: { periodNumber: 1, consumed: [] },
      settled: false,
    });
    expect(Number.isSafeInteger(payload.state_revision)).toBe(true);
    expect(payload.state_revision).toBeGreaterThan(0);
    expect(payload).not.toHaveProperty('match');
    expect(Buffer.byteLength(shot.body, 'utf8')).toBeLessThan(1024);
  });

  it('rejects new periods under a tournament lock without consuming inventory', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    await scheduleTournamentLock(userB);
    const start = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenB),
    });
    expect(start.statusCode).toBe(409);
    expect(
      (
        await pool.query(
          'select state from amateur_duel_participant where match_id=$1 and user_id=$2',
          [matchId, userB],
        )
      ).rows[0].state,
    ).toBe('accepted');
  });

  it.each(['express', 'express_plus', 'classic'] as const)(
    'rejects %s readiness plus the first segment crossing T-60',
    async (duelKind) => {
      const templateId = await createTemplate({
        duelKind,
        totalPeriods: duelKind === 'express_plus' ? 2 : 1,
        periodDurationMs: 120_000,
        readyDurationMs: 60_000,
      });
      await scheduleTournamentLock(userA, 3_600_000 + 150_000);
      expect((await challenge(templateId)).statusCode).toBe(409);
    },
  );

  it.each(['express', 'express_plus', 'classic'] as const)(
    'rejects a %s period whose rules snapshot crosses T-60',
    async (duelKind) => {
      const templateId = await createTemplate({
        duelKind,
        totalPeriods: duelKind === 'express_plus' ? 2 : 1,
        periodDurationMs: 120_000,
      });
      const matchId = (await challenge(templateId)).json().match.id;
      expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
      await scheduleTournamentLock(userB, 3_600_000 + 60_000);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/duel/amateur/matches/${matchId}/period/start`,
            headers: auth(tokenB),
          })
        ).statusCode,
      ).toBe(409);
    },
  );

  it('serializes invitation creation with tournament gameplay and rechecks after waiting', async () => {
    const templateId = await createTemplate();
    const blocker = await pool.connect();
    let response;
    try {
      await blocker.query('begin');
      const backend = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
      await blocker.query("select pg_advisory_xact_lock(hashtext('gameplay:' || $1))", [userA]);
      const pending = challenge(templateId);
      await waitForBlockedWriter(pool, backend.rows[0]!.pid, /pg_advisory_xact_lock/i);
      await scheduleTournamentLock(userA);
      await blocker.query('commit');
      response = await pending;
    } finally {
      await blocker.query('rollback');
      blocker.release();
    }
    expect(response.statusCode).toBe(409);
  });

  it('rejects an ordinary shot from a stale segment begun inside the tournament prelock', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    await scheduleTournamentLock(userA);
    const stale = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });
    expect(stale.statusCode).toBe(409);
    expect(
      (
        await pool.query(
          'select count(*)::int as total from shot_session where amateur_duel_match_id=$1',
          [matchId],
        )
      ).rows[0].total,
    ).toBe(0);
  });

  it('preserves a timed segment accepted before the scheduled prelock boundary', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect(
      (await acceptReadyAndStart(matchId, { loadout: await createLongPeriodLoadout() })).statusCode,
    ).toBe(200);
    // A valid random no-skates interval is 48 rolls: at 0.8 Hz the player
    // stumbles exactly at this test's 120-second tap. Keep that adverse case.
    await pool.query(
      `update amateur_duel_match set rules_snapshot = jsonb_set(jsonb_set(rules_snapshot,
         '{noInventoryTiming,skates,stumbleIntervalMinRolls}', '48'),
         '{noInventoryTiming,skates,stumbleIntervalMaxRolls}', '48') where id = $1`,
      [matchId],
    );
    await pool.query(
      "update amateur_duel_participant set period_started_at = now() - interval '2 minutes' where match_id=$1 and user_id=$2",
      [matchId, userA],
    );
    await scheduleTournamentLock(userA, 59 * 60_000);
    const state = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(state.json().match.duel_lock).toBeNull();
    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 120_000 }, claimed_result: 'goal' },
    });
    expect(shot.statusCode, shot.json().error?.message).toBe(200);
  });

  it.each([
    [1, 200, false],
    [0, 409, true],
    [-1, 409, true],
  ] as const)(
    'ordinary accepted segment with tournament starting in %sms returns shot %s and DTO blocked=%s',
    async (startsInMs, expectedStatus, blocked) => {
      const now = new Date();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      try {
        const matchId = (
          await challenge(
            await createTemplate({
              periodDurationMs: 2 * 60 * 60_000,
              periodRules: [
                { periodNumber: 1, mode: 'quota', shotsLimit: 10, durationMs: 2 * 60 * 60_000 },
              ],
            }),
          )
        ).json().match.id;
        expect(
          (await acceptReadyAndStart(matchId, { loadout: await createLongPeriodLoadout() }))
            .statusCode,
        ).toBe(200);
        // A legacy accepted segment is still live when an administrator schedules
        // tournament play over it. Its original acceptance precedes the prelock.
        await pool.query(
          'update amateur_duel_participant set period_started_at = $3 where match_id = $1 and user_id = $2',
          [matchId, userA, new Date(now.getTime() - 61 * 60_000 - 10_000)],
        );
        await scheduleTournamentLock(userA, startsInMs);
        const state = await app.inject({
          method: 'GET',
          url: `/duel/amateur/matches/${matchId}`,
          headers: auth(tokenA),
        });
        const shot = await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/shot`,
          headers: auth(tokenA),
          payload: {
            shot_index: 1,
            input: { tapTime: 61 * 60_000 + 10_000 },
            claimed_result: 'goal',
          },
        });
        expect(
          { status: shot.statusCode, blocked: state.json().match.gameplay_lock?.blocked ?? false },
          shot.json().error?.message,
        ).toEqual({ status: expectedStatus, blocked });
        expect(state.json().match.duel_lock).toEqual(state.json().match.gameplay_lock);
        expect(
          (
            await pool.query(
              'select count(*)::int as total from shot_session where amateur_duel_match_id = $1',
              [matchId],
            )
          ).rows[0].total,
        ).toBe(blocked ? 0 : 1);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('does not let a preserved scheduled segment bypass a simultaneous active Classic game', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    await pool.query(
      "update amateur_duel_participant set period_started_at = now() - interval '2 minutes' where match_id=$1 and user_id=$2",
      [matchId, userA],
    );
    await scheduleTournamentLock(userA, 59 * 60_000);
    const tournament = await pool.query<{ id: string }>(
      "insert into tournament (slug, title, status, regular_source, created_by) values ('parallel-classic', 'Classic', 'regular', 'classic', $1) returning id",
      [userA],
    );
    const tournamentId = tournament.rows[0]!.id;
    const participant = await pool.query<{ id: string }>(
      "insert into tournament_participant (tournament_id, user_id, state) values ($1, $2, 'approved') returning id",
      [tournamentId, userA],
    );
    const matchday = await pool.query<{ id: string }>(
      "insert into tournament_matchday (tournament_id, number, local_date, starts_at, ends_at, status) values ($1, 1, current_date, now() - interval '1 hour', now() + interval '1 hour', 'open') returning id",
      [tournamentId],
    );
    const session = await pool.query<{ id: string }>(
      "insert into tournament_classic_session (tournament_id, participant_id, matchday_id, tournament_day, state, current_period, rules_snapshot, game_core_version, session_seed, closes_at) values ($1, $2, $3, 1, 'period_active', 1, '{}'::jsonb, 1, 'classic-seed', now() + interval '1 hour') returning id",
      [tournamentId, participant.rows[0]!.id, matchday.rows[0]!.id],
    );
    await pool.query(
      "insert into shot_session (user_id, mode, tournament_classic_session_id, period_number, shot_index, seed, input_payload, server_result, game_core_version) values ($1, 'tournament_classic', $2, 1, 1, 'seed', '{}'::jsonb, 'miss', 1)",
      [userA, session.rows[0]!.id],
    );
    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 120_000 }, claimed_result: 'goal' },
    });
    expect(shot.statusCode).toBe(409);
    const state = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(state.json().match.duel_lock?.blocked).toBe(true);
  });

  it('charges only confirmed opposing shots to the tournament keeper once', async()=>{
    vi.useFakeTimers({ toFake: ['Date'] });
    const {call,id}=await careerClassic();
    await pool.query("update amateur_duel_match set source='tournament' where id=$1",[id]);
    await pool.query("update game_settings set value='true'::jsonb where key='tournaments.enabled'");
    await attachTournamentHierarchy(id,{slug:'keeper-wear',tournamentStatus:'regular',fixtureStatus:'active',segmentStatus:'active'});
    const protection=(await pool.query(
      "insert into user_inventory_instance(user_id,inventory_item_id,charges_available) select $1,id,10 from admin_inventory_items where item_kind='goalie_protection' and deleted_at is null limit 1 returning id",
      [userA])).rows[0].id;
    await pool.query('insert into user_equipment(user_id,equipped_goalie_protection_instance_id) values ($1,$2) on conflict(user_id) do update set equipped_goalie_protection_instance_id=$2',[userA,protection]);
    for(const token of [tokenA,tokenB])expect((await call(token,'ready',{loadout:{}})).statusCode).toBe(200);
    await pool.query('update user_equipment set equipped_goalie_protection_instance_id=null where user_id=$1',[userA]);
    for(const token of [tokenA,tokenB]){
      expect((await call(token,'period/start')).statusCode).toBe(200);
      for(let i=1;i<=3;i++){
        vi.setSystemTime(Date.now()+2000);
        const { me } = (await call(token)).json().match;
        expect(me.classic).toBeDefined();
        const res=await call(token,'shot',{shot_index:i,input:{
          tapTime:me.scene_elapsed_ms,periodTapTime:me.clock.periodElapsedMs,shooterTapTime:me.shooter_elapsed_ms,
        },claimed_result:'miss'});
        expect(res.statusCode).toBe(200);
      }
    }
    await call(tokenA);
    await call(tokenB);
    expect((await pool.query('select charges_available from user_inventory_instance where id=$1',[protection])).rows[0].charges_available).toBe(7);
    expect((await pool.query("select source from amateur_career_event where user_id=$1 and attempt_id=$2",[userA,id])).rows).toEqual([{source:'tournament_keeper'}]);
  });

  it('allows tournament-source period and shot mutations while an ordinary-duel lock applies', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    await pool.query("update amateur_duel_match set source='tournament' where id=$1", [matchId]);
    await pool.query(
      "update game_settings set value='true'::jsonb where key='tournaments.enabled'",
    );
    await attachTournamentHierarchy(matchId, {
      slug: 'allowed-tournament',
      tournamentStatus: 'regular',
      fixtureStatus: 'active',
      segmentStatus: 'active',
    });
    await scheduleTournamentLock(userB);
    const start = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenB),
    });
    expect(start.statusCode).toBe(200);
    expect(start.json().match.duel_lock).toBeNull();
    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenB),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });
    expect(shot.statusCode).toBe(200);
  });

  it('creates a pending challenge and rejects duplicate open matches', async () => {
    const templateId = await createTemplate({ duelKind: 'express_plus', totalPeriods: 2 });
    const first = await challenge(templateId);
    expect(first.statusCode).toBe(200);
    expect(first.json().match.status).toBe('invited');

    const inviteMessage = await pool.query<{ content: string; metadata: Record<string, unknown> }>(
      `select content, metadata
         from messages
        where metadata->>'type' = 'amateur_duel_invite'
        order by created_at desc
        limit 1`,
    );
    expect(inviteMessage.rows[0]?.content).toContain('Ответить: в течение 15 мин');
    expect(inviteMessage.rows[0]?.content).toContain('Формат: Микс, 2 период(а)');
    expect(inviteMessage.rows[0]?.content.split('\n')[0]).toBe('Player A вызывает вас на дуэль.');
    expect(inviteMessage.rows[0]?.content).not.toContain('Окно:');
    expect(Date.parse(String(inviteMessage.rows[0]?.metadata.endsAt))).toBeLessThan(
      Date.parse('2100-01-01T00:00:00.000Z'),
    );
    const unreadInvite = await pool.query<{ cnt: string }>(
      `select count(m.id)::int as cnt
         from messages m
         left join chat_members cm on cm.chat_id = m.chat_id and cm.user_id = $1
        where m.metadata->>'type' = 'amateur_duel_invite'
          and m.sender_id != $1
          and m.created_at > coalesce(cm.last_read_at, '1970-01-01'::timestamptz)`,
      [userB],
    );
    expect(Number(unreadInvite.rows[0]?.cnt)).toBe(0);

    const duplicate = await challenge(templateId);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.message).toBe('open duel already exists for this opponent');
  });

  it('rejects another open challenge against the same opponent with another template', async () => {
    const templateId = await createTemplate({ duelKind: 'express' });
    const anotherTemplateId = await createTemplate({ duelKind: 'classic' });

    const first = await challenge(templateId);
    expect(first.statusCode).toBe(200);

    const duplicatePair = await challenge(anotherTemplateId);
    expect(duplicatePair.statusCode).toBe(409);
    expect(duplicatePair.json().error.message).toBe('open duel already exists for this opponent');
  });

  it('returns a settled tournament duel alongside ordinary matches and keeps settlement readback idempotent', async () => {
    const templateId = await createTemplate();
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'true'::jsonb, 'Турниры включены', 'test')
       on conflict (key) do update set value = excluded.value`,
    );
    const tournamentChallenge = await challenge(templateId);
    expect(tournamentChallenge.statusCode).toBe(200);
    const tournamentMatchId = tournamentChallenge.json().match.id as string;
    await pool.query(
      `update amateur_duel_match
          set source = 'tournament', status = 'settled', winner_user_id = $2,
              outcome = 'challenger_win', settled_reason = 'completed', settled_at = now()
        where id = $1`,
      [tournamentMatchId, userA],
    );
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed', completed_at = now(),
              result_points = case when user_id = $2 then 3 else 0 end
        where match_id = $1`,
      [tournamentMatchId, userA],
    );
    const tournament = await pool.query<{ id: string }>(
      `insert into tournament (slug, title, status, regular_source, created_by)
       values ('settled-duel-readback', 'Settled duel readback', 'completed', 'head_to_head', $1)
       returning id`,
      [userA],
    );
    const fixture = await pool.query<{ id: string }>(
      `insert into tournament_fixture
         (tournament_id, fixture_number, status, outcome, home_score, away_score, settled_at)
       values ($1, 1, 'settled', 'home_win', 1, 0, now())
       returning id`,
      [tournament.rows[0]!.id],
    );
    await pool.query(
      `insert into tournament_fixture_segment
         (fixture_id, sequence_number, kind, duel_match_id, status,
          home_score, away_score, rules_snapshot, settled_at)
       values ($1, 1, 'regulation', $2, 'settled', 1, 0, '{}'::jsonb, now())`,
      [fixture.rows[0]!.id, tournamentMatchId],
    );
    const ordinaryChallenge = await challenge(templateId);
    expect(ordinaryChallenge.statusCode).toBe(200);
    const ordinaryMatchId = ordinaryChallenge.json().match.id as string;

    const list = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().matches.map((match: { id: string }) => match.id)).toEqual([
      ordinaryMatchId,
      tournamentMatchId,
    ]);

    const detail = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${tournamentMatchId}`,
      headers: auth(tokenA),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().match).toMatchObject({
      id: tournamentMatchId,
      source: 'tournament',
      status: 'settled',
      winner_user_id: userA,
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const settlementReadback = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${tournamentMatchId}/settle`,
        headers: auth(tokenA),
      });
      expect(settlementReadback.statusCode).toBe(200);
      expect(settlementReadback.json().match).toMatchObject({
        id: tournamentMatchId,
        source: 'tournament',
        status: 'settled',
        winner_user_id: userA,
      });
    }

    await pool.query(
      `update game_settings set value = 'false'::jsonb where key = 'tournaments.enabled'`,
    );
    const hiddenList = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(hiddenList.statusCode).toBe(200);
    expect(hiddenList.json().matches.map((match: { id: string }) => match.id)).toEqual([
      ordinaryMatchId,
    ]);
    const hiddenDetail = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${tournamentMatchId}`,
      headers: auth(tokenA),
    });
    expect(hiddenDetail.statusCode).toBe(404);
    const hiddenSettlementReadback = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${tournamentMatchId}/settle`,
      headers: auth(tokenA),
    });
    expect(hiddenSettlementReadback.statusCode).toBe(404);
  });

  it('keeps cancelled and expired tournament duel settlement readback idempotent', async () => {
    const templateId = await createTemplate();
    await pool.query(
      `update game_settings set value = 'true'::jsonb where key = 'tournaments.enabled'`,
    );

    for (const terminalStatus of ['cancelled', 'expired'] as const) {
      const created = await challenge(templateId);
      expect(created.statusCode).toBe(200);
      const matchId = created.json().match.id as string;
      await pool.query(
        `update amateur_duel_match
            set source = 'tournament', status = $2, settled_reason = $2, settled_at = now()
          where id = $1`,
        [matchId, terminalStatus],
      );
      await attachTournamentHierarchy(matchId, {
        slug: `terminal-duel-${terminalStatus}`,
        tournamentStatus: 'completed',
        fixtureStatus: 'cancelled',
        segmentStatus: 'cancelled',
      });

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const settlementReadback = await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/settle`,
          headers: auth(tokenA),
        });
        expect(settlementReadback.statusCode).toBe(200);
        expect(settlementReadback.json().match).toMatchObject({
          id: matchId,
          source: 'tournament',
          status: terminalStatus,
        });
      }
    }
  });

  it('uses the freshly locked status when a tournament duel settles during mixed list readback', async () => {
    const templateId = await createTemplate();
    await pool.query(
      `update game_settings set value = 'true'::jsonb where key = 'tournaments.enabled'`,
    );
    const created = await challenge(templateId);
    expect(created.statusCode).toBe(200);
    const matchId = created.json().match.id as string;
    await pool.query(
      `update amateur_duel_match set source = 'tournament', status = 'active' where id = $1`,
      [matchId],
    );
    const hierarchy = await attachTournamentHierarchy(matchId, {
      slug: 'concurrent-settled-list-readback',
      tournamentStatus: 'regular',
      fixtureStatus: 'active',
      segmentStatus: 'active',
    });
    const blocker = await pool.connect();
    let list;
    let blocked;
    try {
      await blocker.query('begin');
      const blockerBackend = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
      await blocker.query(`select pg_advisory_xact_lock(hashtext($1))`, [
        `tournament:${hierarchy.tournamentId}`,
      ]);
      const listPromise = app.inject({
        method: 'GET',
        url: '/duel/amateur/matches',
        headers: auth(tokenA),
      });
      blocked = await waitForBlockedWriter(
        pool,
        blockerBackend.rows[0]!.pid,
        /pg_advisory_xact_lock/i,
      );
      await pool.query(
        `update amateur_duel_match
            set status = 'settled', winner_user_id = $2, outcome = 'challenger_win',
                settled_reason = 'completed', settled_at = now()
          where id = $1`,
        [matchId, userA],
      );
      await pool.query(
        `update amateur_duel_participant
            set state = 'completed', completed_at = now(),
                result_points = case when user_id = $2 then 3 else 0 end
          where match_id = $1`,
        [matchId, userA],
      );
      await pool.query(
        `update tournament_fixture_segment set status = 'settled', settled_at = now()
          where fixture_id = $1`,
        [hierarchy.fixtureId],
      );
      await pool.query(
        `update tournament_fixture
            set status = 'settled', outcome = 'home_win', home_score = 1, settled_at = now()
          where id = $1`,
        [hierarchy.fixtureId],
      );
      await pool.query(
        `update tournament set status = 'completed', completed_at = now() where id = $1`,
        [hierarchy.tournamentId],
      );
      await blocker.query('commit');
      list = await listPromise;
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }

    expect(blocked.query).toMatch(/pg_advisory_xact_lock/i);
    expect(list.statusCode).toBe(200);
    expect(list.json().matches).toContainEqual(
      expect.objectContaining({ id: matchId, source: 'tournament', status: 'settled' }),
    );
  });

  it('hides disabled tournament duels while ordinary amateur duels remain usable', async () => {
    const templateId = await createTemplate();
    const tournamentChallenge = await challenge(templateId);
    const tournamentMatchId = tournamentChallenge.json().match.id as string;
    await pool.query(`update amateur_duel_match set source = 'tournament' where id = $1`, [
      tournamentMatchId,
    ]);
    const ordinaryChallenge = await challenge(templateId);
    const ordinaryMatchId = ordinaryChallenge.json().match.id as string;

    const list = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().matches.map((match: { id: string }) => match.id)).toEqual([ordinaryMatchId]);
    const hidden = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${tournamentMatchId}`,
      headers: auth(tokenA),
    });
    expect(hidden.statusCode).toBe(404);

    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'true'::jsonb, 'Турниры включены', 'test')
       on conflict (key) do update set value = excluded.value`,
    );
    try {
      const visible = await app.inject({
        method: 'GET',
        url: `/duel/amateur/matches/${tournamentMatchId}`,
        headers: auth(tokenA),
      });
      expect(visible.statusCode).toBe(200);
      const orphanedMutation = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${tournamentMatchId}/ready`,
        headers: auth(tokenA),
        payload: { loadout: {} },
      });
      expect(orphanedMutation.statusCode).toBe(409);
      expect(orphanedMutation.json().error.message).toBe('tournament duel is not playable');
      const ordinary = await app.inject({
        method: 'GET',
        url: `/duel/amateur/matches/${ordinaryMatchId}`,
        headers: auth(tokenA),
      });
      expect(ordinary.statusCode).toBe(200);
    } finally {
      await pool.query(
        `insert into game_settings (key, value, label, description)
         values ('tournaments.enabled', 'false'::jsonb, 'Турниры включены', 'test')
         on conflict (key) do update set value = excluded.value`,
      );
    }
  });

  it('limits one player to two unanswered outgoing invitations', async () => {
    const templateId = await createTemplate();
    const opponentIds = await Promise.all(
      Array.from({ length: 6 }, (_, index) => createOpponent(index)),
    );

    for (const opponentId of opponentIds.slice(0, 2)) {
      const created = await challenge(templateId, opponentId);
      expect(created.statusCode).toBe(200);
      expect(created.json().match.status).toBe('invited');
    }

    const blocked = await challenge(templateId, opponentIds[2]);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.message).toBe('outgoing duel invitation limit reached');
  });

  it('limits a player to two open ordinary duels including incoming invitations', async () => {
    const templateId = await createTemplate();
    const challengers = [userB, await createOpponent(8101), await createOpponent(8102)];
    for (const [index, challengerId] of challengers.entries()) {
      const token = await createJwt({
        accessSecret: JWT_SECRET,
        refreshSecret: REFRESH_SECRET,
      }).issueAccessToken({ sub: challengerId });
      const created = await app.inject({
        method: 'POST',
        url: '/duel/amateur/challenge',
        headers: auth(token),
        payload: { template_id: templateId, opponent_user_id: userA },
      });
      expect(created.statusCode).toBe(index < 2 ? 200 : 409);
      if (index === 2) expect(created.json().error.message).toBe('open duel slot limit reached');
    }
  });

  it('hides opponents with two open duels and reports the same block in profile availability', async () => {
    const templateId = await createTemplate();
    const others = [await createOpponent(8201), await createOpponent(8202)];
    for (const other of others) {
      const token = await createJwt({
        accessSecret: JWT_SECRET,
        refreshSecret: REFRESH_SECRET,
      }).issueAccessToken({ sub: other });
      const created = await app.inject({
        method: 'POST',
        url: '/duel/amateur/challenge',
        headers: auth(token),
        payload: { template_id: templateId, opponent_user_id: userB },
      });
      expect(created.statusCode).toBe(200);
    }
    const listed = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents?limit=1',
      headers: auth(tokenA),
    });
    expect(listed.json().users).toHaveLength(1);
    expect(listed.json().users[0].userId).not.toBe(userB);
    const availability = await app.inject({
      method: 'GET',
      url: `/duel/amateur/challenge/availability?opponent_user_id=${userB}`,
      headers: auth(tokenA),
    });
    expect(availability.json()).toMatchObject({
      available: false,
      formats: { express: { available: false, reason: 'open_slots', player: 'opponent' } },
    });
  });

  it('filters candidate results by the selected format without hiding another available format', async () => {
    const express = await createTemplate({ duelKind: 'express' });
    await createTemplate({ duelKind: 'classic' });
    const viewer = await createOpponent(8301);
    const viewerToken = await createJwt({
      accessSecret: JWT_SECRET,
      refreshSecret: REFRESH_SECRET,
    }).issueAccessToken({ sub: viewer });
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.limits.per_format_monthly', '1'::jsonb, '', '')
       on conflict (key) do update set value = excluded.value`,
    );
    const invite = await challenge(express);
    expect(invite.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${invite.json().match.id}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    const search = (kind: string) =>
      app.inject({
        method: 'GET',
        url: `/duel/amateur/opponents?kinds=${kind}&q=Player%20B&limit=1`,
        headers: auth(viewerToken),
      });
    const expressUsers = (await search('express')).json().users;
    const classicUsers = (await search('classic')).json().users;
    expect(expressUsers.map((user: { userId: string }) => user.userId)).not.toContain(userB);
    expect(classicUsers.map((user: { userId: string }) => user.userId)).toContain(userB);
  });

  it.each([{level:1,goals:300},{level:2,goals:40}])('lets an eligible player at level $level with $goals goals challenge, accept and get ready',async({level,goals})=>{
    await pool.query('update users set level=$1,daily_goals_total=$2 where id=any($3::uuid[])',[level,goals,[userA,userB]]);
    const created=await challenge(await createTemplate());
    expect(created.statusCode).toBe(200);
    const matchId=created.json().match.id;
    const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${matchId}/accept`,headers:auth(tokenB)});
    expect(accepted.statusCode).toBe(200);
    for(const token of [tokenA,tokenB]){
      const ready=await app.inject({method:'POST',url:`/duel/amateur/matches/${matchId}/ready`,headers:auth(token),payload:{loadout:{}}});
      expect(ready.statusCode).toBe(200);
    }
    const state=await app.inject({method:'GET',url:`/duel/amateur/matches/${matchId}`,headers:auth(tokenA)});
    expect(state.statusCode).toBe(200);expect(state.json().match.status).toBe('active');
  });
  it.each([{level:1,goals:300},{level:2,goals:40}])('matches eligible players at level $level with $goals goals',async({level,goals})=>{
    await pool.query('update users set level=$1,daily_goals_total=$2 where id=any($3::uuid[])',[level,goals,[userA,userB]]);
    const templateId=await createTemplate();
    const first=await app.inject({method:'POST',url:'/duel/amateur/matchmaking/join',headers:auth(tokenA),payload:{template_id:templateId}});
    expect(first.statusCode).toBe(200);
    const second=await app.inject({method:'POST',url:'/duel/amateur/matchmaking/join',headers:auth(tokenB),payload:{template_id:templateId}});
    expect(second.statusCode).toBe(200);expect(second.json().match.status).toBe('ready_check');
  });

  it('rejects duel challenges from beginners and against beginners', async () => {
    const templateId = await createTemplate();

    await pool.query(`update users set level = 1, daily_goals_total = 116 where id = $1`, [
      userA,
    ]);
    const fromBeginner = await challenge(templateId);
    expect(fromBeginner.statusCode).toBe(403);
    expect(fromBeginner.json().error).toMatchObject({
      code: 'amateur_level_required',
      details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });

    await pool.query(`update users set level = 2 where id = $1`, [userA]);
    await pool.query(`update users set level = 1, daily_goals_total = 116 where id = $1`, [
      userB,
    ]);
    const againstBeginner = await challenge(templateId);
    expect(againstBeginner.statusCode).toBe(403);
    expect(againstBeginner.json().error).toMatchObject({
      code: 'amateur_level_required',
      details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
    });

    const [{ rows: matches }, { rows: balances }] = await Promise.all([
      pool.query(`select id from amateur_duel_match`),
      pool.query<{ user_id: string; balance: number; reserved_balance: number }>(
        `select user_id, balance, reserved_balance
           from user_currency_account
          where user_id = any($1::uuid[])
          order by user_id`,
        [[userA, userB]],
      ),
    ]);
    expect(matches).toEqual([]);
    expect(balances).toEqual([
      expect.objectContaining({ balance: 100, reserved_balance: 0 }),
      expect.objectContaining({ balance: 100, reserved_balance: 0 }),
    ]);
  });

  it.each([
    {
      label: 'decline',
      setup: async () => {
        const templateId = await createTemplate();
        const created = await app.inject({
          method: 'POST',
          url: '/duel/amateur/challenge',
          headers: auth(tokenB),
          payload: { template_id: templateId, opponent_user_id: userA },
        });
        expect(created.statusCode).toBe(200);
        return {
          method: 'POST' as const,
          url: `/duel/amateur/matches/${String(created.json().match.id)}/decline`,
        };
      },
    },
    {
      label: 'cancel',
      setup: async () => {
        const matchId = String((await challenge(await createTemplate())).json().match.id);
        return { method: 'POST' as const, url: `/duel/amateur/matches/${matchId}/cancel` };
      },
    },
    {
      label: 'ready',
      setup: async () => {
        const matchId = String((await challenge(await createTemplate())).json().match.id);
        const accepted = await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        });
        expect(accepted.statusCode).toBe(200);
        return {
          method: 'POST' as const,
          url: `/duel/amateur/matches/${matchId}/ready`,
          payload: { loadout: {} },
        };
      },
    },
    {
      label: 'tournament loadout confirmation',
      setup: async () => {
        const matchId = await createActiveMatch();
        await pool.query(
          `update game_settings set value = 'true'::jsonb where key = 'tournaments.enabled'`,
        );
        await pool.query(
          `update amateur_duel_match
              set source = 'tournament',
                  ranked = false,
                  rules_snapshot = jsonb_set(
                    rules_snapshot,
                    '{tournamentLoadoutLifecycleVersion}',
                    '1'::jsonb
                  )
            where id = $1`,
          [matchId],
        );
        await attachTournamentHierarchy(matchId, {
          slug: 'beginner-retained-loadout',
          tournamentStatus: 'regular',
          fixtureStatus: 'active',
          segmentStatus: 'active',
        });
        return {
          method: 'POST' as const,
          url: `/duel/amateur/matches/${matchId}/tournament-loadout`,
          payload: { loadout: {} },
        };
      },
    },
    {
      label: 'matchmaking leave',
      setup: async () => {
        const templateId = await createTemplate();
        const joined = await app.inject({
          method: 'POST',
          url: '/duel/amateur/matchmaking/join',
          headers: auth(tokenA),
          payload: { template_id: templateId },
        });
        expect(joined.statusCode).toBe(200);
        return { method: 'POST' as const, url: '/duel/amateur/matchmaking/leave', payload: {} };
      },
    },
    {
      label: 'matchmaking rejoin before retained-ticket cancellation',
      setup: async () => {
        const templateId = await createTemplate({
          periodDurationMs: 120_000,
          readyDurationMs: 60_000,
        });
        const joined = await app.inject({
          method: 'POST',
          url: '/duel/amateur/matchmaking/join',
          headers: auth(tokenA),
          payload: { template_id: templateId },
        });
        expect(joined.statusCode).toBe(200);
        await scheduleTournamentLock(userA, 3_600_000 + 150_000);
        return {
          method: 'POST' as const,
          url: '/duel/amateur/matchmaking/join',
          payload: { template_id: templateId },
        };
      },
    },
    {
      label: 'active loadout update',
      setup: async () => {
        const stickId = await createInventoryItem('stick', 'Retained beginner stick');
        await pool.query(
          `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
           values ($1, $2, 2)`,
          [userA, stickId],
        );
        const matchId = await createActiveMatch(true);
        return {
          method: 'PATCH' as const,
          url: `/duel/amateur/matches/${matchId}/loadout`,
          payload: { loadout: { stick: stickId } },
        };
      },
    },
    {
      label: 'period start',
      setup: async () => {
        const matchId = await createActiveMatch();
        return {
          method: 'POST' as const,
          url: `/duel/amateur/matches/${matchId}/period/start`,
          payload: {},
        };
      },
    },
    {
      label: 'shot',
      setup: async () => {
        const matchId = await createActiveMatch(true);
        return {
          method: 'POST' as const,
          url: `/duel/amateur/matches/${matchId}/shot`,
          payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
        };
      },
    },
    {
      label: 'settlement',
      setup: async () => {
        const matchId = await createActiveMatch();
        await pool.query(
          `update amateur_duel_match
              set starts_at = now() - interval '2 minutes',
                  ends_at = now() - interval '1 minute'
            where id = $1`,
          [matchId],
        );
        return { method: 'POST' as const, url: `/duel/amateur/matches/${matchId}/settle` };
      },
    },
  ])(
    'rejects retained Amateur $label mutations for a demoted beginner without side effects',
    async ({ setup }) => {
      const request = await setup();
      await pool.query(`update users set level = 1, daily_goals_total = 116 where id = $1`, [
        userA,
      ]);
      const before = await snapshotRestrictedAmateurState();
      const publish = vi.spyOn(app.realtime, 'publish');

      try {
        const response = await app.inject({
          method: request.method,
          url: request.url,
          headers: auth(tokenA),
          ...(request.payload === undefined ? {} : { payload: request.payload }),
        });

        expect(response.statusCode).toBe(403);
        expect(response.json().error).toEqual({
          code: 'amateur_level_required',
          message: 'amateur league is locked',
          details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
        });
        expect(await snapshotRestrictedAmateurState()).toEqual(before);
        expect(publish).not.toHaveBeenCalled();
      } finally {
        publish.mockRestore();
      }
    },
  );

  it('lets beginners browse eligible duel opponents without listing other beginners', async () => {
    await pool.query(`update users set level = 1, daily_goals_total = 0 where id = $1`, [userA]);
    const beginnerSearch = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(beginnerSearch.statusCode).toBe(200);
    expect(beginnerSearch.json().users).toEqual([
      expect.objectContaining({ userId: userB, displayName: 'Player B' }),
    ]);

    await pool.query(`update users set level = 2 where id = $1`, [userA]);
    await pool.query(`update users set level = 1, daily_goals_total = 0 where id = $1`, [userB]);
    const opponents = await app.inject({
      method: 'GET',
      url: '/duel/amateur/opponents',
      headers: auth(tokenA),
    });
    expect(opponents.statusCode).toBe(200);
    expect(opponents.json().users).toEqual([]);
  });

  it('uses relaxed ranked limits for new duel templates by default', async () => {
    const templateId = await createTemplate();

    const templates = await app.inject({
      method: 'GET',
      url: '/duel/amateur/templates',
      headers: auth(tokenA),
    });

    expect(templates.statusCode).toBe(200);
    const template = templates
      .json()
      .templates.find((item: { id: string }) => item.id === templateId);
    expect(template.ranked_daily_limit).toBe(100);
    expect(template.ranked_same_opponent_limit).toBe(100);
  });

  it('reports accepted ordinary duel usage by period and format, excluding pending invitations', async () => {
    const templateId = await createTemplate();
    const pending = await challenge(templateId);
    expect(pending.statusCode).toBe(200);
    const before = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(before.json().duel_limits).toMatchObject({
      daily: { used: 0, limit: 8, by_format: { express: 0, express_plus: 0, classic: 0 } },
      weekly: { used: 0, limit: 40 },
      monthly: { used: 0, limit: 130, format_limit: 26 },
    });
    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${pending.json().match.id}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    const after = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    const limits = after.json().duel_limits;
    for (const period of ['daily', 'weekly', 'monthly']) {
      expect(limits[period]).toMatchObject({
        used: 1,
        by_format: { classic: 1, express: 0, express_plus: 0 },
      });
    }
  });

  it('blocks a new ordinary invitation when either player has used the monthly format place', async () => {
    const templateId = await createTemplate();
    const thirdUserId = await createOpponent(8001);
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.limits.per_format_monthly', '1'::jsonb, '', '')
       on conflict (key) do update set value = excluded.value`,
    );
    const existing = await challenge(templateId);
    expect(existing.statusCode).toBe(200);
    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${existing.json().match.id}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    const next = await challenge(templateId, thirdUserId);
    expect(next.statusCode).toBe(409);
  });

  it('releases both duel places and invitation progress when a ready-check duel is cancelled', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    const cancelled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/cancel`,
      headers: auth(tokenA),
    });
    expect(cancelled.statusCode).toBe(200);
    const reservations = await pool.query<{ released_at: Date | null }>(
      'select released_at from amateur_duel_limit_reservation where match_id = $1',
      [matchId],
    );
    expect(reservations.rows).toHaveLength(2);
    expect(reservations.rows.every((row) => row.released_at !== null)).toBe(true);
    const events = await pool.query(
      `select 1 from event_log where type = 'amateur_duel_challenge_accepted'
        and payload->>'match_id' = $1`,
      [matchId],
    );
    expect(events.rowCount).toBe(0);
  });

  it('releases an active duel before either player has taken a shot', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    for (const token of [tokenA, tokenB]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/duel/amateur/matches/${matchId}/ready`,
            headers: auth(token),
            payload: { loadout: {} },
          })
        ).statusCode,
      ).toBe(200);
    }
    const cancelled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/cancel`,
      headers: auth(tokenB),
    });
    expect(cancelled.statusCode).toBe(200);
    const reservations = await pool.query<{ released_at: Date | null }>(
      'select released_at from amateur_duel_limit_reservation where match_id = $1',
      [matchId],
    );
    expect(reservations.rows.every((row) => row.released_at !== null)).toBe(true);
  });

  it('accepts only one of two concurrent invitations for a player with one remaining place', async () => {
    const templateId = await createTemplate();
    const thirdUserId = await createOpponent(8002);
    const tokenC = await createJwt({
      accessSecret: JWT_SECRET,
      refreshSecret: REFRESH_SECRET,
    }).issueAccessToken({ sub: thirdUserId });
    const firstId = (await challenge(templateId, userB)).json().match.id;
    const secondId = (await challenge(templateId, thirdUserId)).json().match.id;
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.limits.daily', '1'::jsonb, '', '')
       on conflict (key) do update set value = excluded.value`,
    );
    const responses = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${firstId}/accept`,
        headers: auth(tokenB),
      }),
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${secondId}/accept`,
        headers: auth(tokenC),
      }),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const places = await pool.query<{ total: number }>(
      'select count(*)::int as total from amateur_duel_limit_reservation where user_id = $1 and released_at is null',
      [userA],
    );
    expect(places.rows[0]?.total).toBe(1);
  });

  it('snapshots ordinary duel experience and reward settings at acceptance', async () => {
    await pool.query(
      'update users set experience = case when id = $1 then 100 else 125 end where id = any($2::uuid[])',
      [userA, [userA, userB]],
    );
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    const snapshot = await pool.query<{ ordinary_reward_snapshot: unknown }>(
      'select ordinary_reward_snapshot from amateur_duel_match where id = $1',
      [matchId],
    );
    expect(snapshot.rows[0]?.ordinary_reward_snapshot).toMatchObject({
      equalExperienceMinimumGap: 20,
      stronger: { stars: 5, experience: 5 },
    });
    const experiences = await pool.query<{ user_id: string; experience_snapshot: number }>(
      'select user_id, experience_snapshot from amateur_duel_participant where match_id = $1',
      [matchId],
    );
    expect(new Map(experiences.rows.map((row) => [row.user_id, row.experience_snapshot]))).toEqual(
      new Map([
        [userA, 100],
        [userB, 125],
      ]),
    );
  });

  it('settles new ordinary stars and experience once from acceptance snapshots', async () => {
    await pool.query(
      'update users set experience = case when id = $1 then 100 else 125 end where id = any($2::uuid[])',
      [userA, [userA, userB]],
    );
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.reward.stronger.stars', '99'::jsonb, '', '')
       on conflict (key) do update set value = excluded.value`,
    );
    await pool.query('update users set experience = 1000 where id = any($1::uuid[])', [
      [userA, userB],
    ]);
    await pool.query("update amateur_duel_match set status = 'active' where id = $1", [matchId]);
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed', current_period = 1, shots_taken = 10,
              goals = case when user_id = $2 then 2 else 1 end,
              active_duration_ms = 1000, completed_at = now()
        where match_id = $1`,
      [matchId, userA],
    );
    const settle = () =>
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/settle`,
        headers: auth(tokenA),
      });
    expect((await settle()).statusCode).toBe(200);
    expect((await settle()).statusCode).toBe(200);
    const balances = await pool.query<{ id: string; xp: number; experience: number }>(
      'select id, xp, experience from users where id = any($1::uuid[])',
      [[userA, userB]],
    );
    expect(new Map(balances.rows.map((row) => [row.id, [row.xp, row.experience]]))).toEqual(
      new Map([
        [userA, [5, 1005]],
        [userB, [0, 1001]],
      ]),
    );
  });

  it.each(['stick', 'skates', 'nutrition', 'recovery'] as const)('rejects beginner %s purchases in either currency without changing balances', async kind => {
    const itemId=await createInventoryItem(kind, 'Locked beginner item');
    await pool.query('update users set level=1, lifetime_goals_total=0, xp=1000 where id=$1',[userA]);
    await pool.query('update user_currency_account set balance=10000 where user_id=$1',[userA]);
    for (const currency of ['coins','stars'] as const) {
      const response=await app.inject({method:'POST',url:`/inventory/items/${itemId}/purchase`,headers:auth(tokenA),payload:{currency,expected_price_stars:1,idempotency_key:randomUUID()}});
      expect(response.statusCode).toBe(403);
      expect(response.json().error.code).toBe('amateur_level_required');
    }
    const balances=await pool.query('select u.xp,c.balance from users u join user_currency_account c on c.user_id=u.id where u.id=$1',[userA]);
    expect(balances.rows[0]).toEqual({xp:1000,balance:10000});
    const owned=await pool.query('select count(*)::int as count from user_inventory_instance where user_id=$1 and inventory_item_id=$2',[userA,itemId]);
    expect(owned.rows[0].count).toBe(0);
  });

  it('buys inventory wholly with stars at the quoted price exactly once', async () => {
    const itemId = await createInventoryItem('stick', 'Star-priced stick');
    await pool.query('update admin_inventory_items set currency_price = 6490 where id = $1', [
      itemId,
    ]);
    await pool.query('update users set xp = 130 where id = $1', [userA]);
    const request = (idempotencyKey: string, expectedPriceStars: number) =>
      app.inject({
        method: 'POST',
        url: `/inventory/items/${itemId}/purchase`,
        headers: auth(tokenA),
        payload: {
          currency: 'stars',
          expected_price_stars: expectedPriceStars,
          idempotency_key: idempotencyKey,
        },
      });
    const key = '00000000-0000-4000-8000-000000000001';
    expect((await request(key, 130)).statusCode).toBe(200);
    expect((await request(key, 130)).statusCode).toBe(200);
    const state = await pool.query<{ xp: number; coin_balance: number; instances: number }>(
      `select u.xp, c.balance as coin_balance,
              (select count(*)::int from user_inventory_instance where user_id = u.id and inventory_item_id = $2) as instances
         from users u join user_currency_account c on c.user_id = u.id where u.id = $1`,
      [userA, itemId],
    );
    expect(state.rows[0]).toEqual({ xp: 0, coin_balance: 100, instances: 1 });
    expect((await request('00000000-0000-4000-8000-000000000002', 130)).statusCode).toBe(409);
    expect((await request('00000000-0000-4000-8000-000000000003', 129)).statusCode).toBe(409);
  });

  it('stores configured no-inventory skates and nutrition timings in duel rules snapshot', async () => {
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values
         ('amateur.no_inventory.skates.stumble_interval_min_rolls', '8'::jsonb, '', ''),
         ('amateur.no_inventory.skates.stumble_interval_max_rolls', '8'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_grace_ms', '5000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_slowdown_start_ms', '5000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_heavy_slowdown_start_ms', '7000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_stop_start_ms', '9000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_stop_duration_ms', '2000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_after_rest_ms', '5000'::jsonb, '', ''),
         ('amateur.no_inventory.nutrition.fatigue_heavy_multiplier', '0.6'::jsonb, '', '')
       on conflict (key) do update
         set value = excluded.value`,
    );
    try {
      const templateId = await createTemplate();
      const created = await challenge(templateId);

      expect(created.statusCode).toBe(200);
      expect(created.json().match.rules.noInventoryTiming.skates.stumbleIntervalMinRolls).toBe(8);
      expect(created.json().match.rules.noInventoryTiming.skates.stumbleIntervalMaxRolls).toBe(8);
      expect(created.json().match.rules.noInventoryTiming.nutrition.fatigueGraceMs).toBe(5000);
      expect(
        created.json().match.rules.noInventoryTiming.nutrition.fatigueHeavySlowdownStartMs,
      ).toBe(7000);
      expect(created.json().match.rules.noInventoryTiming.nutrition.fatigueStopStartMs).toBe(9000);
      expect(created.json().match.rules.noInventoryTiming.nutrition.fatigueStopDurationMs).toBe(
        2000,
      );
      expect(created.json().match.rules.noInventoryTiming.nutrition.fatigueHeavyMultiplier).toBe(
        0.6,
      );
    } finally {
      await pool.query(
        `update game_settings gs
            set value = defaults.value
           from (values
             ('amateur.no_inventory.skates.stumble_interval_min_rolls', '8'::jsonb),
             ('amateur.no_inventory.skates.stumble_interval_max_rolls', '12'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_grace_ms', '3000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_slowdown_start_ms', '3000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_heavy_slowdown_start_ms', '8000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_stop_start_ms', '13000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_stop_duration_ms', '3000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_after_rest_ms', '7000'::jsonb),
             ('amateur.no_inventory.nutrition.fatigue_heavy_multiplier', '0.65'::jsonb)
           ) as defaults(key, value)
          where gs.key = defaults.key`,
      );
    }
  });

  it('keeps null period rules as SQL null when admin updates a duel template', async () => {
    await pool.query(`update users set role = 'admin' where id = $1`, [userA]);
    const templateId = await createTemplate({
      totalPeriods: 2,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 180000, shotsLimit: 30 },
        { periodNumber: 2, mode: 'time_attack', durationMs: 180000, shotsLimit: null },
      ],
    });

    const patch = await app.inject({
      method: 'PATCH',
      url: `/admin/duel-templates/${templateId}`,
      headers: auth(tokenA),
      payload: { periodRules: null },
    });

    expect(patch.statusCode).toBe(200);
    expect(patch.json().template.periodRules).toHaveLength(2);
    const stored = await pool.query<{ period_rules: unknown }>(
      `select period_rules from amateur_duel_template where id = $1`,
      [templateId],
    );
    expect(stored.rows[0]?.period_rules).toBeNull();
  });

  it('snapshots editable reward rules into a created duel despite later template edits', async () => {
    await pool.query(`update users set role = 'admin' where id = $1`, [userA]);
    const templateId = await createTemplate();
    const rewardRules = {
      equalExperienceTolerancePercent: 15,
      strongerWin: { coins: 30, stars: 3, tokens: 2 },
      equalWin: { coins: 20, stars: 2, tokens: 1 },
      weakerWin: { coins: 10, stars: 1, tokens: 0 },
      draw: { coins: 5, stars: 0, tokens: 0 },
      loss: { coins: 0, stars: 0, tokens: 0 },
    };

    const defaults = await app.inject({
      method: 'GET',
      url: '/admin/duel-templates',
      headers: auth(tokenA),
    });
    expect(defaults.statusCode).toBe(200);
    expect(defaults.json().templates[0].rewardRules).toEqual({
      equalExperienceTolerancePercent: 10,
      strongerWin: { coins: 0, stars: 0, tokens: 0 },
      equalWin: { coins: 0, stars: 0, tokens: 0 },
      weakerWin: { coins: 0, stars: 0, tokens: 0 },
      draw: { coins: 0, stars: 0, tokens: 0 },
      loss: { coins: 0, stars: 0, tokens: 0 },
    });

    const patch = await app.inject({
      method: 'PATCH',
      url: `/admin/duel-templates/${templateId}`,
      headers: auth(tokenA),
      payload: { rewardRules },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().template.rewardRules).toEqual(rewardRules);

    const created = await challenge(templateId);
    expect(created.statusCode).toBe(200);
    expect(created.json().match.rules.rewardRules).toEqual(rewardRules);

    const reset = await app.inject({
      method: 'PATCH',
      url: `/admin/duel-templates/${templateId}`,
      headers: auth(tokenA),
      payload: {
        rewardRules: {
          ...rewardRules,
          equalExperienceTolerancePercent: 0,
          strongerWin: { coins: 0, stars: 0, tokens: 0 },
        },
      },
    });
    expect(reset.statusCode).toBe(200);

    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${created.json().match.id}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().match.rules.rewardRules).toEqual(rewardRules);
  });

  it('accepts storage-compatible reward amounts through the API and database constraint', async () => {
    await pool.query(`update users set role = 'admin' where id = $1`, [userA]);
    const templateId = await createTemplate();
    const baseRewardRules = {
      equalExperienceTolerancePercent: 10,
      strongerWin: { coins: 0, stars: 0, tokens: 0 },
      equalWin: { coins: 0, stars: 0, tokens: 0 },
      weakerWin: { coins: 0, stars: 0, tokens: 0 },
      draw: { coins: 0, stars: 0, tokens: 0 },
      loss: { coins: 0, stars: 0, tokens: 0 },
    };

    for (const coins of [2147483646, 2147483647]) {
      const rewardRules = {
        ...baseRewardRules,
        strongerWin: { coins, stars: 0, tokens: 0 },
      };
      const patch = await app.inject({
        method: 'PATCH',
        url: `/admin/duel-templates/${templateId}`,
        headers: auth(tokenA),
        payload: { rewardRules },
      });
      expect(patch.statusCode).toBe(200);
      expect(patch.json().template.rewardRules).toEqual(rewardRules);

      const valid = await pool.query<{ valid: boolean }>(
        'select duel_reward_rules_valid($1::jsonb) as valid',
        [JSON.stringify(rewardRules)],
      );
      expect(valid.rows[0]?.valid).toBe(true);
    }

    const unsafe = await app.inject({
      method: 'PATCH',
      url: `/admin/duel-templates/${templateId}`,
      headers: auth(tokenA),
      payload: {
        rewardRules: {
          ...baseRewardRules,
          strongerWin: { coins: 2147483648, stars: 0, tokens: 0 },
        },
      },
    });
    expect(unsafe.statusCode).toBe(400);

    const decimal = await pool.query<{ valid: boolean }>(
      'select duel_reward_rules_valid($1::jsonb) as valid',
      [
        JSON.stringify({
          ...baseRewardRules,
          strongerWin: { coins: 1, stars: 0, tokens: 0 },
        }).replace('"coins":1,', '"coins":1.0,'),
      ],
    );
    expect(decimal.rows[0]?.valid).toBe(true);

    const invalid = await pool.query<{ valid: boolean }>(
      'select duel_reward_rules_valid($1::jsonb) as valid',
      [
        JSON.stringify({
          ...baseRewardRules,
          strongerWin: {
            coins: 2147483648,
            stars: 0,
            tokens: 0,
          },
        }),
      ],
    );
    expect(invalid.rows[0]?.valid).toBe(false);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/admin/duel-templates/${templateId}`,
          headers: auth(tokenA),
          payload: { winCurrencyReward: 1 },
        })
      ).statusCode,
    ).toBe(400);
    await expect(
      pool.query('update amateur_duel_template set win_currency_reward=1 where id=$1', [
        templateId,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('completely settles a storage-boundary matrix including additive legacy rewards', async () => {
    const templateId = await createTemplate({ winStarReward: 1 });
    await pool.query(
      `update amateur_duel_template set win_currency_reward=1,
      reward_rules=jsonb_set(reward_rules,'{equalWin}','{"coins":2147483546,"stars":2147483646,"tokens":2147483647}') where id=$1`,
      [templateId],
    );
    const matchId = (await challenge(templateId)).json().match.id;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    // A historical match has no new global reward snapshot: preserve its legacy matrix.
    await pool.query(
      "update amateur_duel_match set status='active', ordinary_reward_snapshot=null where id=$1",
      [matchId],
    );
    await pool.query(
      "update amateur_duel_participant set state='completed',current_period=1,shots_taken=2,goals=case when user_id=$2 then 2 else 1 end,experience_snapshot=0,completed_at=now() where match_id=$1",
      [matchId, userA],
    );
    const settle = () =>
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/settle`,
        headers: auth(tokenA),
      });
    expect((await settle()).statusCode).toBe(200);
    expect(
      (
        await pool.query(
          `select u.xp,c.balance,t.balance as tokens from users u join user_currency_account c on c.user_id=u.id join user_reward_token_account t on t.user_id=u.id where u.id=$1`,
          [userA],
        )
      ).rows[0],
    ).toEqual({ xp: 2147483647, balance: 2147483647, tokens: 2147483647 });
    expect((await settle()).statusCode).toBe(200);
    expect(
      (
        await pool.query(
          "select count(*)::int as count from currency_ledger where duel_match_id=$1 and reason='duel_reward'",
          [matchId],
        )
      ).rows[0]?.count,
    ).toBe(2);
  });

  it('accepts into a ready room without reserving stake or fee yet', async () => {
    const templateId = await createTemplate({
      startsAt: '2099-01-01T00:00:00.000Z',
      endsAt: '2100-01-01T00:00:00.000Z',
      stake: 10,
      fee: 2,
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;

    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().match.status).toBe('ready_check');
    expect(accepted.json().match.ready_expires_at).toBeTruthy();

    const acceptedMessage = await pool.query<{ chat_id: string; content: string }>(
      `select chat_id, content
         from messages
        where content like '%принял дуэль%'
        order by created_at desc
        limit 1`,
    );
    expect(acceptedMessage.rows[0]?.content).toBe('Player B принял дуэль «Test duel».');

    const unreadForChallenger = await app.inject({
      method: 'GET',
      url: '/chat/unread',
      headers: auth(tokenA),
    });
    expect(unreadForChallenger.statusCode).toBe(200);
    expect(unreadForChallenger.json()).not.toHaveProperty(acceptedMessage.rows[0]!.chat_id);

    const accounts = await pool.query<{ balance: number; reserved_balance: number }>(
      `select balance, reserved_balance
         from user_currency_account
        where user_id = any($1::uuid[])
        order by user_id`,
      [[userA, userB]],
    );
    expect(accounts.rows).toEqual([
      { balance: 100, reserved_balance: 0 },
      { balance: 100, reserved_balance: 0 },
    ]);
  });

  it('starts an active duel only after both players are ready without touching balances', async () => {
    const templateId = await createTemplate({ stake: 10, fee: 2 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });

    const firstReady = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    expect(firstReady.statusCode).toBe(200);
    expect(firstReady.json().match.status).toBe('ready_check');
    expect(firstReady.json().match.me.state).toBe('ready');

    const secondReady = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    expect(secondReady.statusCode).toBe(200);
    expect(secondReady.json().match.status).toBe('active');
    expect(secondReady.json().match.me.display_name).toBe('Player B');
    expect(secondReady.json().match.opponent.display_name).toBe('Player A');
    expect(secondReady.json().match.accepted_at).toBeTruthy();
    const acceptedAt = Date.parse(String(secondReady.json().match.accepted_at));
    const endsAt = Date.parse(String(secondReady.json().match.ends_at));
    expect(endsAt - acceptedAt).toBe(1200000);

    const accounts = await pool.query<{ balance: number; reserved_balance: number }>(
      `select balance, reserved_balance
         from user_currency_account
        where user_id = any($1::uuid[])
        order by user_id`,
      [[userA, userB]],
    );
    expect(accounts.rows).toEqual([
      { balance: 100, reserved_balance: 0 },
      { balance: 100, reserved_balance: 0 },
    ]);
  });

  it('uses active equipment as the default duel loadout', async () => {
    const stickId = await createInventoryItem('stick', 'Test stick');
    const skatesId = await createInventoryItem('skates', 'Test skates');
    const nutritionId = await createInventoryItem('nutrition', 'Test nutrition');
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10), ($1, $3, 10), ($1, $4, 10)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available`,
      [userA, stickId, skatesId, nutritionId],
    );
    await pool.query(
      `insert into user_equipment
         (user_id, equipped_stick_item_id, equipped_skates_item_id, equipped_nutrition_item_id)
       values ($1, $2, $3, $4)
       on conflict (user_id) do update
          set equipped_stick_item_id = excluded.equipped_stick_item_id,
              equipped_skates_item_id = excluded.equipped_skates_item_id,
              equipped_nutrition_item_id = excluded.equipped_nutrition_item_id`,
      [userA, stickId, skatesId, nutritionId],
    );
    const templateId = await createTemplate({ totalPeriods: 2 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });

    const ready = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });

    expect(ready.statusCode).toBe(200);
    const itemIds = ready
      .json()
      .match.me.loadout.items.map((item: { id: string }) => item.id)
      .sort();
    expect(itemIds).toEqual([nutritionId, skatesId, stickId].sort());
    expect(ready.json().match.me.loadout.powerScore).toBe(30);
  });

  it('uses the equipped inventory instance as the default duel loadout', async () => {
    const skatesItemId = await createInventoryItem('skates', 'Instance skates');
    const firstInstanceId = await createInventoryInstance(userA, skatesItemId, 3);
    const equippedInstanceId = await createInventoryInstance(userA, skatesItemId, 9);
    await pool.query(
      `insert into user_equipment
         (user_id, equipped_skates_item_id, equipped_skates_instance_id)
       values ($1, $2, $3)
       on conflict (user_id) do update
          set equipped_skates_item_id = excluded.equipped_skates_item_id,
              equipped_skates_instance_id = excluded.equipped_skates_instance_id`,
      [userA, skatesItemId, equippedInstanceId],
    );
    const templateId = await createTemplate({ totalPeriods: 2 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });

    const ready = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });

    expect(ready.statusCode).toBe(200);
    expect(ready.json().match.me.loadout.items).toEqual([
      expect.objectContaining({
        id: equippedInstanceId,
        instanceId: equippedInstanceId,
        itemId: skatesItemId,
      }),
    ]);
    expect(ready.json().match.me.loadout.items).not.toEqual([
      expect.objectContaining({ id: firstInstanceId }),
    ]);
  });

  it('snapshots duel inventory resource units and timing', async () => {
    const stickId = await createInventoryItem('stick', 'Ультимейт Ван 1');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot',
              charges_per_purchase = 1300,
              effect_puck_speed_points = 10,
              effect_puck_speed_delta = 0.10,
              duel_period_cost = 0
        where id = $1`,
      [stickId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 1300)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available`,
      [userA, stickId],
    );
    await pool.query(
      `insert into user_equipment (user_id, equipped_stick_item_id)
       values ($1, $2)
       on conflict (user_id) do update
          set equipped_stick_item_id = excluded.equipped_stick_item_id`,
      [userA, stickId],
    );
    const templateId = await createTemplate();
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });

    const ready = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });

    expect(ready.statusCode).toBe(200);
    const stick = ready
      .json()
      .match.me.loadout.items.find((item: { id: string }) => item.id === stickId);
    expect(stick).toMatchObject({
      id: stickId,
      title: 'Ультимейт Ван 1',
      resourceUnit: 'shot',
      resourceAvailable: 1300,
      effectPuckSpeedPoints: 10,
      timing: {
        nutritionSlowdownMs: 2000,
        nutritionStopMs: 5000,
      },
    });
  });

  it('returns inventory state and updates active equipment', async () => {
    const stickId = await createInventoryItem('stick', 'Locker stick');
    const oneShotStickId = await createInventoryItem('stick', 'One shot stick');
    const twoShotStickId = await createInventoryItem('stick', 'Two shot stick');
    const fiveShotStickId = await createInventoryItem('stick', 'Five shot stick');
    const twentyOneShotStickId = await createInventoryItem('stick', 'Twenty one shot stick');
    const energyNutritionId = await createInventoryItem('nutrition', 'Energy nutrition');
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 3),
              ($1, $3, 1),
              ($1, $4, 2),
              ($1, $5, 5),
              ($1, $6, 21),
              ($1, $7, 59999)`,
      [
        userA,
        stickId,
        oneShotStickId,
        twoShotStickId,
        fiveShotStickId,
        twentyOneShotStickId,
        energyNutritionId,
      ],
    );
    await pool.query(
      `update admin_inventory_items
          set resource_unit = case id
                when $1 then 'shot'
                when $2 then 'shot'
                when $3 then 'shot'
                when $4 then 'shot'
                when $5 then 'energy_ms'
                else resource_unit
              end
        where id = any($6::uuid[])`,
      [
        oneShotStickId,
        twoShotStickId,
        fiveShotStickId,
        twentyOneShotStickId,
        energyNutritionId,
        [oneShotStickId, twoShotStickId, fiveShotStickId, twentyOneShotStickId, energyNutritionId],
      ],
    );

    const saved = await app.inject({
      method: 'PATCH',
      url: '/inventory/equipment',
      headers: auth(tokenA),
      payload: { stickItemId: stickId },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().equipped.stickItemId).toBe(stickId);

    const state = await app.inject({
      method: 'GET',
      url: '/inventory/me',
      headers: auth(tokenA),
    });
    expect(state.statusCode).toBe(200);
    const stick = state.json().items.stick.find((item: { id: string }) => item.id === stickId);
    expect(stick?.chargesAvailable).toBe(3);
    const labelById = new Map(
      [...state.json().items.stick, ...state.json().items.nutrition].map(
        (item: { id: string; resourceLabel: string }) => [item.id, item.resourceLabel],
      ),
    );
    expect(labelById.get(oneShotStickId)).toBe('1 бросок');
    expect(labelById.get(twoShotStickId)).toBe('2 броска');
    expect(labelById.get(fiveShotStickId)).toBe('5 бросков');
    expect(labelById.get(twentyOneShotStickId)).toBe('21 бросок');
    expect(labelById.get(energyNutritionId)).toBe('1 минута энергии');
  });

  it('purchases inventory with currency balance', async () => {
    const stickId = await createInventoryItem('stick', 'Bronze shop stick');
    await pool.query(
      `update admin_inventory_items
          set currency_price = 40,
              charges_per_purchase = 5
        where id = $1`,
      [stickId],
    );

    const purchased = await app.inject({
      method: 'POST',
      url: `/inventory/items/${stickId}/purchase`,
      headers: auth(tokenA),
    });

    expect(purchased.statusCode).toBe(200);
    expect(purchased.json().balances.tokens).toBe(60);
    const stick = purchased
      .json()
      .items.stick.find((item: { itemId: string }) => item.itemId === stickId);
    expect(stick?.chargesAvailable).toBe(5);
    expect(stick?.chargesPerPurchase).toBe(5);
    expect(purchased.json().purchaseHistory).toBeUndefined();
    expect(purchased.json().transactionHistory).toBeUndefined();

    const ledger = await pool.query<{ available_delta: number; balance_after: number }>(
      `select available_delta, balance_after
         from currency_ledger
        where user_id = $1 and reason = 'inventory_purchase'`,
      [userA],
    );
    expect(ledger.rows).toEqual([{ available_delta: -40, balance_after: 60 }]);

    await pool.query(
      `insert into currency_ledger
         (user_id, reason, available_delta, reserved_delta, balance_after, reserved_after, metadata)
       values ($1, 'weekly_challenge_reward', 25, 0, 85, 0, $2)`,
      [userA, JSON.stringify({ stars: 2, experience: 10, title: 'Недельная награда' })],
    );
    await pool.query(
      `insert into payments (user_id, title, amount_rub, status, paid_at)
       values ($1, 'Игровой запас', 299, 'paid', now())`,
      [userA],
    );

    const state = await app.inject({
      method: 'GET',
      url: '/inventory/me',
      headers: auth(tokenA),
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().transactionHistory).toBeUndefined();

    const history = await app.inject({
      method: 'GET',
      url: '/inventory/transactions?filter=all&limit=20',
      headers: auth(tokenA),
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: 'Bronze shop stick',
          category: 'inventory',
          flow: 'debit',
          amounts: [{ currency: 'coin', value: -40 }],
        }),
        expect.objectContaining({
          title: 'Недельная награда',
          category: 'reward',
          flow: 'credit',
          amounts: [
            { currency: 'coin', value: 25 },
            { currency: 'star', value: 2 },
            { currency: 'experience', value: 10 },
          ],
        }),
        expect.objectContaining({
          title: 'Игровой запас',
          category: 'bank',
          flow: 'debit',
          amounts: [{ currency: 'ruble', value: -299 }],
        }),
      ]),
    );
    expect(history.json().nextCursor).toBeNull();
  });

  it('uses one recovery kit for the exact latest gameplay window and is idempotent', async () => {
    const recoveryItemId = '10900000-0000-4000-8000-000000000030';
    const instanceId = await createInventoryInstance(userA, recoveryItemId, 2);
    const training = await pool.query<{ id: string }>(
      `insert into training_session
         (user_id, day_date, selected_period, state, game_core_version, training_seed)
       values ($1, (now() at time zone 'Europe/Moscow')::date, 1, 'active', 1, 'recovery-test')
       returning id`,
      [userA],
    );
    const shot = await pool.query<{ id: string; created_at: Date }>(
      `insert into shot_session
         (user_id, mode, training_session_id, period_number, shot_index, seed,
          input_payload, server_result, game_core_version)
       values ($1, 'training', $2, 1, 1, 'recovery-shot', '{}'::jsonb, 'save', 1)
       returning id, created_at`,
      [userA, training.rows[0]!.id],
    );
    const idempotencyKey = '10900000-0000-4000-8000-000000000001';

    const first = await app.inject({
      method: 'POST',
      url: '/inventory/recovery/use',
      headers: auth(tokenA),
      payload: {
        itemId: recoveryItemId,
        action: 'start_daily_period',
        buyIfNeeded: false,
        idempotencyKey,
      },
    });

    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      appliedMinutes: 30,
      gameplayLock: { blocked: true, reason: 'recent_gameplay' },
    });
    expect(Date.parse(first.json().gameplayLock.ends_at)).toBe(
      shot.rows[0]!.created_at.getTime() + 30 * 60_000,
    );

    const replay = await app.inject({
      method: 'POST',
      url: '/inventory/recovery/use',
      headers: auth(tokenA),
      payload: {
        itemId: recoveryItemId,
        action: 'start_daily_period',
        buyIfNeeded: false,
        idempotencyKey,
      },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().appliedMinutes).toBe(30);

    const instance = await pool.query<{ charges_available: number }>(
      `select charges_available from user_inventory_instance where id = $1`,
      [instanceId],
    );
    expect(instance.rows[0]?.charges_available).toBe(1);
    const applications = await pool.query<{ count: number }>(
      `select count(*)::int as count from recovery_kit_application where user_id = $1`,
      [userA],
    );
    expect(applications.rows[0]?.count).toBe(1);
  });

  it('rejects beginner Classic recovery before inventory or economy state changes', async () => {
    const recoveryItemId = '10900000-0000-4000-8000-000000000030';
    await pool.query(`update users set level = 1, daily_goals_total = 0 where id = $1`, [userA]);
    const training = await pool.query<{ id: string }>(
      `insert into training_session
         (user_id, day_date, selected_period, state, game_core_version, training_seed)
       values ($1, (now() at time zone 'Europe/Moscow')::date, 1, 'active', 1, 'classic-recovery-guard')
       returning id`,
      [userA],
    );
    await pool.query(
      `insert into shot_session
         (user_id, mode, training_session_id, period_number, shot_index, seed,
          input_payload, server_result, game_core_version)
       values ($1, 'training', $2, 1, 1, 'classic-recovery-guard-shot', '{}'::jsonb, 'save', 1)`,
      [userA, training.rows[0]!.id],
    );
    const snapshot = async () => {
      const { rows } = await pool.query<{
        balance: number;
        inventory_instances: number;
        legacy_inventory_rows: number;
        recovery_applications: number;
        ledger_entries: number;
      }>(
        `select account.balance::int,
                (select count(*)::int from user_inventory_instance where user_id = account.user_id)
                  as inventory_instances,
                (select count(*)::int from user_inventory_item where user_id = account.user_id)
                  as legacy_inventory_rows,
                (select count(*)::int from recovery_kit_application where user_id = account.user_id)
                  as recovery_applications,
                (select count(*)::int from currency_ledger where user_id = account.user_id)
                  as ledger_entries
           from user_currency_account account
          where account.user_id = $1`,
        [userA],
      );
      return rows[0]!;
    };
    const before = await snapshot();

    const response = await app.inject({
      method: 'POST',
      url: '/inventory/recovery/use',
      headers: auth(tokenA),
      payload: {
        itemId: recoveryItemId,
        action: 'start_classic',
        buyIfNeeded: true,
        idempotencyKey: '10900000-0000-4000-8000-000000000032',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error).toEqual({
      code: 'amateur_level_required',
      message: 'amateur league is locked',
      details: { goalsRemaining: 300, unlockGoalsRequired: 300 },
    });
    expect(await snapshot()).toEqual(before);
  });

  it('paginates and filters inventory transaction history', async () => {
    await pool.query(
      `insert into currency_ledger
         (user_id, reason, available_delta, reserved_delta, balance_after, reserved_after, metadata, created_at)
       select $1, 'weekly_challenge_reward', 1, 0, 101, 0,
              jsonb_build_object('title', 'Награда ' || series),
              timestamptz '2026-09-06 18:00:00+03' - series * interval '1 minute'
         from generate_series(1, 21) as series`,
      [userA],
    );
    await pool.query(
      `insert into payments (user_id, title, amount_rub, status, paid_at, created_at)
       values ($1, 'Игровой запас', 299, 'paid', now(), timestamptz '2026-09-05 12:00:00+03')`,
      [userA],
    );

    const first = await app.inject({
      method: 'GET',
      url: '/inventory/transactions?filter=credit&limit=20',
      headers: auth(tokenA),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().transactions).toHaveLength(20);
    expect(first.json().nextCursor).toEqual(expect.any(String));

    const second = await app.inject({
      method: 'GET',
      url: `/inventory/transactions?filter=credit&limit=20&cursor=${encodeURIComponent(first.json().nextCursor)}`,
      headers: auth(tokenA),
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().transactions).toHaveLength(1);
    expect(second.json().nextCursor).toBeNull();
    expect(second.json().transactions[0].id).not.toBe(first.json().transactions[19].id);

    const rubles = await app.inject({
      method: 'GET',
      url: '/inventory/transactions?filter=ruble&limit=20',
      headers: auth(tokenA),
    });
    expect(rubles.statusCode).toBe(200);
    expect(rubles.json().transactions).toHaveLength(1);
    expect(rubles.json().transactions[0]).toMatchObject({ category: 'bank' });
  });

  it('shows only successful payments and refunds in user transaction history', async () => {
    await pool.query(
      `insert into payments (user_id, title, amount_rub, status, paid_at, created_at)
       values ($1, 'Успешная оплата', 149, 'paid', now(), now() - interval '4 minutes'),
              ($1, 'Возврат', 299, 'refunded', now(), now() - interval '3 minutes'),
              ($1, 'Ожидает', 699, 'pending', null, now() - interval '2 minutes'),
              ($1, 'Отменена', 1490, 'canceled', null, now() - interval '1 minute')`,
      [userA],
    );

    const response = await app.inject({
      method: 'GET',
      url: '/inventory/transactions?filter=ruble&limit=20',
      headers: auth(tokenA),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().transactions.map((entry: { title: string }) => entry.title)).toEqual([
      'Возврат',
      'Успешная оплата',
    ]);
  });

  it('keeps duplicate inventory purchases as separate instances', async () => {
    const stickId = await createInventoryItem('stick', 'Duplicate shop stick');
    await pool.query(
      `update admin_inventory_items
          set currency_price = 10,
              charges_per_purchase = 5,
              resource_unit = 'shot'
        where id = $1`,
      [stickId],
    );

    const first = await app.inject({
      method: 'POST',
      url: `/inventory/items/${stickId}/purchase`,
      headers: auth(tokenA),
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: `/inventory/items/${stickId}/purchase`,
      headers: auth(tokenA),
    });

    expect(second.statusCode).toBe(200);
    expect(second.json().balances.tokens).toBe(80);
    const sticks = second
      .json()
      .items.stick.filter((item: { itemId: string }) => item.itemId === stickId);
    expect(sticks).toHaveLength(2);
    expect(new Set(sticks.map((item: { id: string }) => item.id)).size).toBe(2);
    expect(sticks.map((item: { chargesAvailable: number }) => item.chargesAvailable)).toEqual([
      5, 5,
    ]);

    const legacyAggregate = await pool.query<{ charges_available: number }>(
      `select charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, stickId],
    );
    expect(legacyAggregate.rows[0]?.charges_available).toBe(10);
  });

  it('equips one concrete inventory instance instead of the whole catalogue item', async () => {
    const stickId = await createInventoryItem('stick', 'Concrete stick');
    const firstInstanceId = await createInventoryInstance(userA, stickId, 1);
    const secondInstanceId = await createInventoryInstance(userA, stickId, 3);

    const saved = await app.inject({
      method: 'PATCH',
      url: '/inventory/equipment',
      headers: auth(tokenA),
      payload: { stickItemId: secondInstanceId },
    });

    expect(saved.statusCode).toBe(200);
    expect(saved.json().equipped.stickItemId).toBe(secondInstanceId);
    const activeStick = saved
      .json()
      .items.stick.find((item: { id: string }) => item.id === secondInstanceId);
    expect(activeStick).toMatchObject({
      id: secondInstanceId,
      instanceId: secondInstanceId,
      itemId: stickId,
      chargesAvailable: 3,
    });
    expect(
      saved.json().items.stick.some((item: { id: string }) => item.id === firstInstanceId),
    ).toBe(true);
  });

  it('rejects inventory purchase when currency balance is too low', async () => {
    const skatesId = await createInventoryItem('skates', 'Gold shop skates');
    await pool.query(
      `update admin_inventory_items
          set currency_price = 140,
              charges_per_purchase = 5
        where id = $1`,
      [skatesId],
    );

    const purchased = await app.inject({
      method: 'POST',
      url: `/inventory/items/${skatesId}/purchase`,
      headers: auth(tokenA),
    });

    expect(purchased.statusCode).toBe(409);
    const account = await pool.query<{ balance: number }>(
      `select balance from user_currency_account where user_id = $1`,
      [userA],
    );
    expect(account.rows[0]?.balance).toBe(100);
  });

  it.each(['challenge', 'matchmaking', 'tournament'] as const)('ends the migrated Classic %s intermission exactly at one minute', async source => {
    const templateId = await createTemplate({ totalPeriods: 3, breakDurationMs: 120000 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({ method:'POST',url:`/duel/amateur/matches/${matchId}/accept`,headers:auth(tokenB) });
    for (const token of [tokenA,tokenB]) await app.inject({ method:'POST',url:`/duel/amateur/matches/${matchId}/ready`,headers:auth(token),payload:{loadout:{}} });
    if (source !== 'challenge') await pool.query('update amateur_duel_match set source=$2 where id=$1',[matchId,source]);
    if (source === 'tournament') {
      await pool.query("update game_settings set value='true'::jsonb where key='tournaments.enabled'");
      await attachTournamentHierarchy(matchId,{slug:'one-minute-break',tournamentStatus:'regular',fixtureStatus:'active',segmentStatus:'active'});
    }
    await pool.query(await readFile(path.join(MIGRATIONS_DIR,'280_classic_duel_one_minute_break.sql'),'utf8'));
    const start = new Date();
    await pool.query(`update amateur_duel_participant set state='break_active',current_period=1,break_started_at=$3 where match_id=$1 and user_id=$2`,[matchId,userA,start]);
    await pool.query(`insert into amateur_duel_period_log(match_id,user_id,period_number,started_at,ended_at,shots_taken,goals,duration_ms,closed_reason) values($1,$2,1,$3::timestamptz-interval '1 second',$3,1,1,1000,'quota')`,[matchId,userA,start]);
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date(start.getTime()+59999));
    const before = await app.inject({method:'GET',url:`/duel/amateur/matches/${matchId}`,headers:auth(tokenA)});
    expect(before.statusCode).toBe(200);
    expect(before.json().match.rules.breakDurationMs).toBe(60000);
    expect(before.json().match.me.state).toBe('break_active');
    expect(before.json().match.me.break_ends_at).toBe(new Date(start.getTime()+60000).toISOString());
    vi.setSystemTime(new Date(start.getTime()+60000));
    const after = await app.inject({method:'GET',url:`/duel/amateur/matches/${matchId}`,headers:auth(tokenA)});
    expect(after.statusCode).toBe(200);
    expect(after.json().match.me.state).toBe('accepted');
    const next = await app.inject({method:'POST',url:`/duel/amateur/matches/${matchId}/period/start`,headers:auth(tokenA),payload:{loadout:{}}});
    expect(next.statusCode).toBe(200);
    expect(next.json().match.me.current_period).toBe(2);
  });

  it('keeps a classic duel active long enough for all periods and breaks', async () => {
    const templateId = await createTemplate({
      totalPeriods: 3,
      periodDurationMs: 1200000,
      breakDurationMs: 120000,
      readyDurationMs: 900000,
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    const ready = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });

    expect(ready.statusCode).toBe(200);
    expect(ready.json().match.status).toBe('active');
    const acceptedAt = Date.parse(String(ready.json().match.accepted_at));
    const endsAt = Date.parse(String(ready.json().match.ends_at));
    expect(endsAt - acceptedAt).toBe(4440000);
  });

  it('cancels an active duel without rating when both ready players never start', async () => {
    const templateId = await createTemplate({ readyDurationMs: 15000 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    await pool.query(
      `update amateur_duel_match
          set starts_at = now() - interval '2 seconds',
              ends_at = now() - interval '1 second'
        where id = $1`,
      [matchId],
    );

    const settled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/settle`,
      headers: auth(tokenA),
    });

    expect(settled.statusCode).toBe(200);
    expect(settled.json().match.status).toBe('cancelled');
    expect(settled.json().match.settled_reason).toBe('no_play');
    const rating = await pool.query(
      `select * from amateur_duel_rating where user_id = any($1::uuid[])`,
      [[userA, userB]],
    );
    expect(rating.rowCount).toBe(0);
  });

  it('lets a challenger cancel an unanswered challenge without cooldown or reserves', async () => {
    const templateId = await createTemplate({ stake: 10, fee: 2 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;

    const cancelled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/cancel`,
      headers: auth(tokenA),
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().match.status).toBe('cancelled');
    expect(cancelled.json().match.settled_reason).toBe('cancelled_by_challenger');
  });

  it('declines a pending challenge without reserving stake', async () => {
    const templateId = await createTemplate({ stake: 10, fee: 2 });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;

    const declined = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/decline`,
      headers: auth(tokenB),
    });
    expect(declined.statusCode).toBe(200);
    expect(declined.json().match.status).toBe('cancelled');
    expect(declined.json().match.settled_reason).toBe('declined');

    const accounts = await pool.query<{ balance: number; reserved_balance: number }>(
      `select balance, reserved_balance
         from user_currency_account
        where user_id = any($1::uuid[])
        order by user_id`,
      [[userA, userB]],
    );
    expect(accounts.rows).toEqual([
      { balance: 100, reserved_balance: 0 },
      { balance: 100, reserved_balance: 0 },
    ]);

    const notification = await pool.query<{ content: string }>(
      `select content
         from messages
        where content like '%отклонил приглашение%'
        order by created_at desc
        limit 1`,
    );
    expect(notification.rows[0]?.content).toBe(
      'Player B отклонил приглашение на дуэль «Test duel».',
    );
  });

  it('omits cancelled and expired duels from the match list', async () => {
    const templateId = await createTemplate();

    const settled = await challenge(templateId);
    const settledMatchId = settled.json().match.id;
    await pool.query(
      `update amateur_duel_match
          set status = 'settled',
              season_key = '2026-01',
              accepted_at = now(),
              settled_at = now(),
              settled_reason = 'completed',
              winner_user_id = $2,
              outcome = 'challenger_win'
        where id = $1`,
      [settledMatchId, userA],
    );
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed',
              shots_taken = case when user_id = $2 then 5 else 4 end,
              goals = case when user_id = $2 then 3 else 1 end,
              result_points = case when user_id = $2 then 3 else 0 end
        where match_id = $1`,
      [settledMatchId, userA],
    );

    const cancelled = await challenge(templateId);
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${cancelled.json().match.id}/cancel`,
      headers: auth(tokenA),
    });

    const expired = await challenge(templateId);
    await pool.query(
      `update amateur_duel_match
          set status = 'expired',
              settled_at = now(),
              settled_reason = 'not_accepted'
        where id = $1`,
      [expired.json().match.id],
    );

    const listed = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });

    expect(listed.statusCode).toBe(200);
    expect(listed.json().matches.map((match: { id: string }) => match.id)).toEqual([
      settledMatchId,
    ]);

    const history = await app.inject({
      method: 'GET',
      url: '/duel/amateur/history?season_key=2026-01',
      headers: auth(tokenA),
    });

    expect(history.statusCode).toBe(200);
    expect(history.json().matches.map((match: { id: string }) => match.id)).toEqual([
      settledMatchId,
    ]);
    expect(history.json().stats).toEqual({ duels: 1, wins: 1, points: 3 });
  });

  it('keeps tournament duels out of ordinary duel history while tournaments are enabled', async () => {
    const templateId = await createTemplate();

    async function createSettledMatch(source: 'challenge' | 'tournament') {
      const created = await challenge(templateId);
      const matchId = String(created.json().match.id);
      await pool.query(
        `update amateur_duel_match
            set source = $2, status = 'settled', season_key = '2026-01', settled_at = now(),
                settled_reason = 'completed', winner_user_id = challenger_user_id,
                outcome = 'challenger_win'
          where id = $1`,
        [matchId, source],
      );
      await pool.query(
        `update amateur_duel_participant
            set state = 'completed', shots_taken = 5,
                goals = case when user_id = $2 then 3 else 1 end,
                result_points = case when user_id = $2 then 3 else 0 end
          where match_id = $1`,
        [matchId, userA],
      );
      return matchId;
    }

    const ordinaryMatchId = await createSettledMatch('challenge');
    const tournamentMatchId = await createSettledMatch('tournament');
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'true'::jsonb, 'Турниры включены', 'test')
       on conflict (key) do update set value = excluded.value`,
    );

    const history = await app.inject({
      method: 'GET',
      url: '/duel/amateur/history?season_key=2026-01',
      headers: auth(tokenA),
    });

    expect(history.statusCode).toBe(200);
    expect(history.json().matches.map((match: { id: string }) => match.id)).toEqual([
      ordinaryMatchId,
    ]);
    expect(history.json().matches).not.toContainEqual(
      expect.objectContaining({ id: tournamentMatchId }),
    );
    expect(history.json().stats).toEqual({ duels: 1, wins: 1, points: 3 });
  });

  it('builds rating from match-linked ordinary duel entries instead of the stale aggregate', async () => {
    const templateId = await createTemplate();

    async function createRatedMatch(source: 'challenge' | 'tournament') {
      const created = await challenge(templateId);
      const matchId = String(created.json().match.id);
      await pool.query(
        `update amateur_duel_match
            set source = $2, status = 'settled', ranked = true, season_key = '2026-09',
                settled_at = now(), settled_reason = 'completed',
                winner_user_id = challenger_user_id, outcome = 'challenger_win'
          where id = $1`,
        [matchId, source],
      );
      await pool.query(
        `update amateur_duel_participant
            set result_points = case when user_id = $2 then 3 else 0 end,
                goals = case when user_id = $2 then 4 else 2 end,
                active_duration_ms = case when user_id = $2 then 180000 else 190000 end
          where match_id = $1`,
        [matchId, userA],
      );
      await pool.query(
        `insert into amateur_duel_rating_match
           (match_id, user_id, season_key, points, wins, draws, losses,
            goals_for, goals_against, active_duration_seconds)
         values ($1, $2, '2026-09', 3, 1, 0, 0, 4, 2, 180),
                ($1, $3, '2026-09', 0, 0, 0, 1, 2, 4, 190)`,
        [matchId, userA, userB],
      );
      return matchId;
    }

    await createRatedMatch('challenge');
    await createRatedMatch('tournament');
    await pool.query(
      `insert into amateur_duel_rating
         (season_key, user_id, points, wins, draws, losses, goals_for, goals_against,
          matches_played, active_duration_seconds)
       values ('2026-09', $1, 99, 9, 0, 0, 99, 0, 9, 1),
              ('2026-09', $2, 0, 0, 0, 9, 0, 99, 9, 999)`,
      [userA, userB],
    );

    const rating = await app.inject({
      method: 'GET',
      url: '/duel/amateur/rating?season_key=2026-09',
      headers: auth(tokenA),
    });

    expect(rating.statusCode).toBe(200);
    expect(rating.json().rating).toEqual([
      expect.objectContaining({ user_id: userA, points: 3, wins: 1, matches_played: 1, place: 1 }),
      expect.objectContaining({
        user_id: userB,
        points: 0,
        losses: 1,
        matches_played: 1,
        place: 2,
      }),
    ]);
    expect(rating.json().me_rank).toBe(1);
    expect(rating.json()).not.toHaveProperty('prize_threshold');

    const history = await app.inject({
      method: 'GET',
      url: '/duel/amateur/history?season_key=2026-09',
      headers: auth(tokenA),
    });
    expect(history.statusCode).toBe(200);
    expect(history.json()).toMatchObject({
      rating_place: 1,
      stats: { duels: 1, wins: 1, points: 3 },
    });
  });

  it('separates the three monthly duel formats while keeping their total in the overall rating', async () => {
    const opponents = [userB, await createOpponent(8101), await createOpponent(8102)];
    for (const [index, kind] of (['express', 'express_plus', 'classic'] as const).entries()) {
      const templateId = await createTemplate({ duelKind: kind });
      const matchId = (await challenge(templateId, opponents[index]!)).json().match.id;
      await pool.query(
        `update amateur_duel_match set status='settled', ranked=true,
                season_key='2026-09', settled_at=now(), settled_reason='completed'
          where id=$1`,
        [matchId],
      );
      await pool.query(
        `insert into amateur_duel_rating_match
           (match_id,user_id,season_key,points,wins,active_duration_seconds)
         values ($1,$2,'2026-09',$3,1,60)`,
        [matchId, userA, index + 1],
      );
    }
    for (const [scope, points, matches] of [
      ['overall', 6, 3],
      ['express', 1, 1],
      ['express_plus', 2, 1],
      ['classic', 3, 1],
    ] as const) {
      const response = await app.inject({
        method: 'GET',
        url: `/duel/amateur/rating?season_key=2026-09&scope=${scope}`,
        headers: auth(tokenA),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().scope).toBe(scope);
      expect(response.json().rating[0]).toMatchObject({ points, matches_played: matches });
    }
  });

  it('returns rating visibility and available Moscow seasons', async () => {
    const templateId = await createTemplate();
    for (const [seasonKey, points, wins, draws] of [
      ['2026-04', 3, 1, 0],
      ['2026-05', 1, 0, 1],
    ] as const) {
      const created = await challenge(templateId);
      const matchId = String(created.json().match.id);
      await pool.query(
        `update amateur_duel_match
            set status = 'settled', ranked = true, season_key = $2, settled_at = now(),
                settled_reason = 'completed', winner_user_id = $3,
                outcome = case when $4::int = 1 then 'challenger_win' else 'draw' end
          where id = $1`,
        [matchId, seasonKey, userA, wins],
      );
      await pool.query(
        `insert into amateur_duel_rating_match
           (match_id, user_id, season_key, points, wins, draws, losses,
            goals_for, goals_against, active_duration_seconds)
         values ($1, $2, $3, $4, $5, $6, 0, 4, 2, 180)`,
        [matchId, userA, seasonKey, points, wins, draws],
      );
    }

    const enabled = await app.inject({
      method: 'GET',
      url: '/duel/amateur/rating?season_key=2026-04',
      headers: auth(tokenA),
    });

    expect(enabled.statusCode).toBe(200);
    expect(enabled.json()).toMatchObject({
      season_key: '2026-04',
      rating_visible: true,
      available_seasons: ['2026-05', '2026-04'],
    });

    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.rating_visibility', '"disabled"'::jsonb, 'Рейтинг', 'test')
       on conflict (key) do update set value = excluded.value`,
    );
    const disabled = await app.inject({
      method: 'GET',
      url: '/duel/amateur/rating?season_key=2026-05',
      headers: auth(tokenA),
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().rating_visible).toBe(false);
    expect(disabled.json().rating).toHaveLength(1);
  });

  it('keeps awarding rating points while rating visibility is disabled', async () => {
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('amateur.rating_visibility', '"disabled"'::jsonb, 'Рейтинг', 'test')
       on conflict (key) do update set value = excluded.value`,
    );
    const templateId = await createTemplate({ totalPeriods: 1 });
    const created = await challenge(templateId);
    const matchId = String(created.json().match.id);
    const startedA = await acceptReadyAndStart(matchId);
    expect(startedA.statusCode).toBe(200);
    const startedB = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenB),
    });
    expect(startedB.statusCode).toBe(200);
    for (const [token, tapTime] of [
      [tokenA, 1000],
      [tokenB, 1200],
    ] as const) {
      const shot = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/shot`,
        headers: auth(token),
        payload: { shot_index: 1, input: { tapTime }, claimed_result: 'goal' },
      });
      expect(shot.statusCode).toBe(200);
    }
    const ratings = await pool.query<{ matches_played: number }>(
      `select count(*)::int as matches_played
         from amateur_duel_rating_match
        where user_id = any($1::uuid[])
        group by user_id`,
      [[userA, userB]],
    );
    expect(ratings.rows).toHaveLength(2);
    expect(ratings.rows.every((row) => row.matches_played === 1)).toBe(true);
  });

  it('builds the personal-timezone history calendar from completed duels only', async () => {
    await pool.query(`update users set timezone = 'America/New_York' where id = $1`, [userA]);
    const templateId = await createTemplate();

    async function insertHistoryMatch(input: {
      settledAt: string;
      settledReason: string;
      challengerState: 'completed' | 'forfeit';
      opponentState: 'completed' | 'forfeit';
      outcome: 'challenger_win' | 'opponent_win' | 'draw';
    }) {
      const created = await challenge(templateId);
      const matchId = String(created.json().match.id);
      await pool.query(
        `update amateur_duel_match
            set status = 'settled', settled_at = $2, settled_reason = $3, outcome = $4,
                winner_user_id = case
                  when $4 = 'challenger_win' then challenger_user_id
                  when $4 = 'opponent_win' then opponent_user_id
                  else null
                end
          where id = $1`,
        [matchId, input.settledAt, input.settledReason, input.outcome],
      );
      await pool.query(
        `update amateur_duel_participant
            set state = case when side = 'challenger' then $2 else $3 end,
                goals = case when side = 'challenger' then 4 else 2 end,
                shots_taken = 5
          where match_id = $1`,
        [matchId, input.challengerState, input.opponentState],
      );
      return matchId;
    }

    const includedId = await insertHistoryMatch({
      settledAt: '2026-05-01T02:30:00.000Z',
      settledReason: 'completed',
      challengerState: 'completed',
      opponentState: 'completed',
      outcome: 'challenger_win',
    });
    await pool.query(
      `insert into currency_ledger
         (user_id, reason, available_delta, reserved_delta, balance_after, reserved_after,
          duel_match_id, metadata)
       values ($1, 'duel_reward', 0, 0, 0, 0, $2, '{"stars":3,"experience":3}'::jsonb)`,
      [userA, includedId],
    );
    const tournamentId = await insertHistoryMatch({
      settledAt: '2026-05-01T03:00:00.000Z',
      settledReason: 'completed',
      challengerState: 'completed',
      opponentState: 'completed',
      outcome: 'challenger_win',
    });
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('tournaments.enabled', 'true'::jsonb, 'Турниры включены', 'test')
       on conflict (key) do update set value = excluded.value`,
    );
    await pool.query(`update amateur_duel_match set source = 'tournament' where id = $1`, [
      tournamentId,
    ]);
    const technicalWinId = await insertHistoryMatch({
      settledAt: '2026-05-02T12:00:00.000Z',
      settledReason: 'no_show',
      challengerState: 'completed',
      opponentState: 'forfeit',
      outcome: 'challenger_win',
    });
    await insertHistoryMatch({
      settledAt: '2026-06-01T04:30:00.000Z',
      settledReason: 'completed',
      challengerState: 'completed',
      opponentState: 'completed',
      outcome: 'draw',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/duel/amateur/history/calendar?month_key=2026-04',
      headers: auth(tokenA),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().month_key).toBe('2026-04');
    expect(response.json().available_months).toEqual(['2026-06', '2026-05', '2026-04']);
    expect(response.json().range).toEqual({ from: '2026-04', to: '2026-06' });
    expect(response.json().stats).toEqual({
      played: 3,
      wins: 2,
      draws: 1,
      losses: 0,
      win_percentage: 67,
    });
    expect(response.json().days).toEqual([
      expect.objectContaining({
        day: 30,
        matches: [
          expect.objectContaining({
            id: includedId,
            result: 'win',
            venue_role: 'home',
            earned_reward: { stars: 3, experience: 3 },
          }),
        ],
      }),
    ]);

    const matchResponse = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${includedId}`,
      headers: auth(tokenA),
    });
    expect(matchResponse.statusCode).toBe(200);
    expect(matchResponse.json().match.earned_reward).toEqual({ stars: 3, experience: 3 });
    const opponentResponse = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${includedId}`,
      headers: auth(tokenB),
    });
    expect(opponentResponse.statusCode).toBe(200);
    expect(opponentResponse.json().match.earned_reward).toBeNull();

    const technicalMonth = await app.inject({
      method: 'GET',
      url: '/duel/amateur/history/calendar?month_key=2026-05',
      headers: auth(tokenA),
    });
    expect(technicalMonth.statusCode).toBe(200);
    expect(technicalMonth.json().days).toEqual([
      expect.objectContaining({
        day: 2,
        matches: [
          expect.objectContaining({
            id: technicalWinId,
            result: 'win',
            venue_role: 'home',
            earned_reward: null,
          }),
        ],
      }),
    ]);
  });

  it('pairs matchmaking players into a ready room', async () => {
    const templateId = await createTemplate();
    const first = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { template_id: templateId },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().ticket.status).toBe('queued');

    const second = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenB),
      payload: { template_id: templateId },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().match.status).toBe('ready_check');
    expect(second.json().match.opponent.user_id).toBe(userA);
  });

  it('uses the selected challenger arena for an ordinary challenge and reports both venue roles', async () => {
    await setHomeArena(userA, 'beach');
    const created = await challenge(await createTemplate());
    expect(created.statusCode).toBe(200);
    expect(created.json().match).toMatchObject({home_user_id:userA,venue_policy:'direct_challenge',venue_role:'home',arena:{slug:'beach'}});
    const away = await app.inject({method:'GET',url:`/duel/amateur/matches/${created.json().match.id}`,headers:auth(tokenB)});
    expect(away.json().match).toMatchObject({home_user_id:userA,venue_role:'away',arena:{slug:'beach'}});
  });

  it('uses the default neutral arena for the neutral matchmaking venue policy', async () => {
    const match = await createMatchmakingPair('neutral_default');
    expect(match.venue_policy).toBe('neutral_default');
    expect(match.home_user_id).toBeNull();
    expect(match.arena.slug).toBe('default');
  });

  it('uses a selected participant arena when matchmaking requests a participant home', async () => {
    await setHomeArena(userA, 'beach');
    await setHomeArena(userB, 'castle');
    const match = await createMatchmakingPair('random_participant_home');
    expect(match.venue_policy).toBe('random_participant_home');
    expect([userA,userB]).toContain(match.home_user_id);
    expect(match.arena.slug).toBe(match.home_user_id===userA?'beach':'castle');
  });

  it('excludes both selected homes when matchmaking requests an unselected arena', async () => {
    await setHomeArena(userA, 'beach');
    await setHomeArena(userB, 'castle');
    const match = await createMatchmakingPair('random_unselected');
    expect(match.venue_policy).toBe('random_unselected');
    expect(match.home_user_id).toBeNull();
    expect(['beach','castle']).not.toContain(match.arena.slug);
  });

  it('keeps the original home snapshot after the challenger changes home arena', async () => {
    await setHomeArena(userA, 'beach');
    const created = await challenge(await createTemplate());
    const matchId = created.json().match.id;
    await setHomeArena(userA, 'castle');
    const loaded = await app.inject({method:'GET',url:`/duel/amateur/matches/${matchId}`,headers:auth(tokenA)});
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json().match.arena.slug).toBe('beach');
  });

  it.each([
    { home: false, away: false }, { home: true, away: false },
    { home: false, away: true }, { home: true, away: true },
  ])('returns opposite selected arenas without changing home ice: $home / $away', async ({home,away}) => {
    if (home) await setHomeArena(userA, 'beach');
    if (away) await setHomeArena(userB, 'castle');
    const created = await challenge(await createTemplate());
    expect(created.statusCode).toBe(200);
    const matchId = created.json().match.id;
    const expectedHome = home ? '/arenas/beach.webp' : null;
    const expectedAway = away ? '/arenas/castle.webp' : null;
    expect(created.json().match.me.home_arena_artwork_url).toBe(expectedHome);
    expect(created.json().match.opponent.home_arena_artwork_url).toBe(expectedAway);
    const guest = await app.inject({method:'GET',url:`/duel/amateur/matches/${matchId}`,headers:auth(tokenB)});
    expect(guest.statusCode).toBe(200);
    expect(guest.json().match.me.home_arena_artwork_url).toBe(expectedAway);
    expect(guest.json().match.opponent.home_arena_artwork_url).toBe(expectedHome);
    expect(guest.json().match.arena.slug).toBe(home ? 'beach' : 'default');
    const started = await acceptReadyAndStart(matchId);
    expect(started.statusCode).toBe(200);
    expect(started.json().match.me.home_arena_artwork_url).toBe(expectedHome);
    expect(started.json().match.opponent.home_arena_artwork_url).toBe(expectedAway);
  });

  it('ignores unowned and unavailable keeper arenas while retaining the home snapshot', async () => {
    const arenaId = await setHomeArena(userA, 'beach');
    await pool.query('update users set home_arena_theme_id=$1 where id=$2',[arenaId,userB]);
    const created = await challenge(await createTemplate());
    expect(created.statusCode).toBe(200);
    expect(created.json().match.opponent.home_arena_artwork_url).toBeNull();
    await pool.query('update arena_theme set is_selectable=false where id=$1',[arenaId]);
    const loaded = await app.inject({method:'GET',url:`/duel/amateur/matches/${created.json().match.id}`,headers:auth(tokenB)});
    expect(loaded.json().match.opponent.home_arena_artwork_url).toBeNull();
    expect(loaded.json().match.arena.slug).toBe('beach');
  });

  it('exposes independent owned uniform sprites for both sides and clears the opponent default', async () => {
    for(const id of ['red-machine','retro-1980'])await pool.query(`insert into cosmetic_product(id,kind,data) values($1,'uniform',$2::jsonb)`,['uniform-'+id,JSON.stringify({sprites:{'goalie-ready':`/shop/cosmetics/uniforms/${id}/goalie-ready.webp`,'goalie-save':`/shop/cosmetics/uniforms/${id}/goalie-save.webp`}})]);
    await pool.query(`insert into user_cosmetic_ownership(user_id,product_id) values($1,'uniform-red-machine'),($2,'uniform-retro-1980')`,[userA,userB]);
    await pool.query(`update users set uniform_product_id=case when id=$1 then 'uniform-red-machine' else 'uniform-retro-1980' end where id=any($2::uuid[])`,[userA,[userA,userB]]);
    const created=await challenge(await createTemplate());
    expect(created.statusCode).toBe(200);
    expect(created.json().match.me.uniform_sprites['goalie-ready']).toContain('/red-machine/');
    expect(created.json().match.opponent.uniform_sprites['goalie-ready']).toContain('/retro-1980/');
    const away=await app.inject({method:'GET',url:`/duel/amateur/matches/${created.json().match.id}`,headers:auth(tokenB)});
    expect(away.json().match.opponent.uniform_sprites['goalie-ready']).toContain('/red-machine/');
    await pool.query('update users set uniform_product_id=null where id=$1',[userB]);
    const reset=await app.inject({method:'GET',url:`/duel/amateur/matches/${created.json().match.id}`,headers:auth(tokenA)});
    expect(reset.json().match.opponent.uniform_sprites).toBeNull();
    await pool.query('delete from user_cosmetic_ownership where user_id=$1',[userA]);
    const unowned=await app.inject({method:'GET',url:`/duel/amateur/matches/${created.json().match.id}`,headers:auth(tokenB)});
    expect(unowned.json().match.opponent.uniform_sprites).toBeNull();
  });

  it('materializes an immutable default venue snapshot for a legacy match with null venue fields', async () => {
    const created = await challenge(await createTemplate());
    const matchId = created.json().match.id;
    await pool.query(
      `update amateur_duel_match
          set home_user_id = null,
              arena_theme_id = null,
              arena_snapshot = null,
              venue_policy = null
        where id = $1`,
      [matchId],
    );

    const first = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });

    expect(first.statusCode).toBe(200);
    expect(first.json().match).toMatchObject({
      home_user_id: null,
      venue_policy: 'neutral_default',
      arena: {
        slug: 'default',
        title: 'Стандартная арена',
        artwork_url: '/sprites/arena-ice-court-v2.webp',
        thumbnail_url: '/sprites/arena-ice-court-v2.webp',
      },
    });
    const materialized = await pool.query<{
      home_user_id: string | null;
      arena_theme_id: string | null;
      arena_snapshot: {
        id: string;
        slug: string;
        title: string;
        artworkUrl: string;
        thumbnailUrl: string;
      } | null;
      venue_policy: string | null;
    }>(
      `select home_user_id, arena_theme_id, arena_snapshot, venue_policy
         from amateur_duel_match
        where id = $1`,
      [matchId],
    );
    expect(materialized.rows[0]).toEqual({
      home_user_id: null,
      arena_theme_id: '00000000-0000-4000-8000-000000000590',
      arena_snapshot: {
        id: '00000000-0000-4000-8000-000000000590',
        slug: 'default',
        title: 'Стандартная арена',
        artworkUrl: '/sprites/arena-ice-court-v2.webp',
        thumbnailUrl: '/sprites/arena-ice-court-v2.webp',
      },
      venue_policy: 'neutral_default',
    });

    await pool.query(
      `update arena_theme
          set title = 'Changed default',
              artwork_url = '/changed-default.webp',
              thumbnail_url = '/changed-default-thumb.webp'
        where slug = 'default'`,
    );
    await setHomeArena(userA, 'beach');

    const listed = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    const listedMatch = listed.json().matches.find((match: { id: string }) => match.id === matchId);

    expect(listed.statusCode).toBe(200);
    expect(listedMatch.arena).toEqual(first.json().match.arena);
  });

  it('exposes the default matchmaking venue policy in templates and duel rule snapshots', async () => {
    const templateId = await createTemplate();
    const listed = await app.inject({
      method: 'GET',
      url: '/duel/amateur/templates',
      headers: auth(tokenA),
    });
    const template = listed.json().templates.find((item: { id: string }) => item.id === templateId);
    const created = await challenge(templateId);

    expect(template.matchmaking_venue_policy).toBe('neutral_default');
    expect(created.json().match.rules.matchmakingVenuePolicy).toBe('neutral_default');
  });

  it('pairs matchmaking players only when duel kind preferences overlap', async () => {
    await createTemplate({ duelKind: 'express' });
    await createTemplate({ duelKind: 'classic' });
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    const userC = await findOrCreateTelegramUser(pool, {
      providerUid: 'amateur-c',
      displayName: 'Player C',
      timezone: 'Europe/Moscow',
    });
    await pool.query(`update users set level = 2 where id = $1`, [userC.id]);
    await pool.query(`insert into user_currency_account (user_id, balance) values ($1, 100)`, [
      userC.id,
    ]);
    const tokenC = await jwt.issueAccessToken({ sub: userC.id });

    const first = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenA),
      payload: { duel_kinds: ['express'] },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().ticket.status).toBe('queued');

    const second = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenB),
      payload: { duel_kinds: ['classic'] },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().ticket.status).toBe('queued');

    const third = await app.inject({
      method: 'POST',
      url: '/duel/amateur/matchmaking/join',
      headers: auth(tokenC),
      payload: { duel_kinds: ['express_plus', 'classic'] },
    });
    expect(third.statusCode).toBe(200);
    expect(third.json().match.status).toBe('ready_check');
    expect(third.json().match.rules.duelKind).toBe('classic');
    expect(third.json().match.opponent.user_id).toBe(userB);
  });

  it('settles a player as forfeit five minutes after intermission is ready', async () => {
    await pool.query(
      `update users
          set avatar_url = case when id = $1 then 'https://example.test/a.webp' else 'https://example.test/b.webp' end
        where id = any($2::uuid[])`,
      [userA, [userA, userB]],
    );
    const templateId = await createTemplate({
      totalPeriods: 2,
      periodDurationMs: 1200000,
      breakDurationMs: 120000,
      readyDurationMs: 900000,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
        { periodNumber: 2, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
      ],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });

    await pool.query(
      `update amateur_duel_participant
          set state = 'completed',
              current_period = 2,
              shots_taken = 2,
              goals = 2,
              completed_at = now() - interval '6 minutes'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted',
              current_period = 1,
              shots_taken = 1,
              goals = 1,
              ready_at = now() - interval '6 minutes'
        where match_id = $1 and user_id = $2`,
      [matchId, userB],
    );
    await pool.query(
      `insert into amateur_duel_period_log
         (match_id, user_id, period_number, started_at, ended_at, shots_taken, goals, duration_ms, closed_reason)
       values ($1, $2, 1, now() - interval '10 minutes', now() - interval '7 minutes', 1, 1, 180000, 'quota')`,
      [matchId, userB],
    );

    const settled = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });

    expect(settled.statusCode).toBe(200);
    expect(settled.json().match.status).toBe('settled');
    expect(settled.json().match.winner_user_id).toBe(userA);
    expect(settled.json().match.me).toMatchObject({
      display_name: 'Player A',
      avatar_url: 'https://example.test/a.webp',
    });
    expect(settled.json().match.opponent).toMatchObject({
      display_name: 'Player B',
      avatar_url: 'https://example.test/b.webp',
    });
    expect(settled.json().match.opponent.state).toBe('forfeit');
  });

  it.each([
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 31,
      starsA: 7,
      tokensA: 3,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 1100,
      result: 'a',
      categoryA: 'equalWin',
      categoryB: 'loss',
      coinsA: 21,
      starsA: 6,
      tokensA: 2,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 900,
      result: 'a',
      categoryA: 'equalWin',
      categoryB: 'loss',
      coinsA: 21,
      starsA: 6,
      tokensA: 2,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 899,
      result: 'a',
      categoryA: 'weakerWin',
      categoryB: 'loss',
      coinsA: 11,
      starsA: 4,
      tokensA: 1,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 1101,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 31,
      starsA: 7,
      tokensA: 3,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1200,
      experienceB: 1000,
      result: 'b',
      categoryA: 'loss',
      categoryB: 'strongerWin',
      coinsA: 5,
      starsA: 2,
      tokensA: 1,
      coinsB: 31,
      starsB: 7,
      tokensB: 3,
    },
    {
      experienceA: 0,
      experienceB: 0,
      result: 'a',
      categoryA: 'equalWin',
      categoryB: 'loss',
      coinsA: 21,
      starsA: 6,
      tokensA: 2,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 0,
      experienceB: 1,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 31,
      starsA: 7,
      tokensA: 3,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'draw',
      categoryA: 'draw',
      categoryB: 'draw',
      coinsA: 9,
      starsA: 3,
      tokensA: 2,
      coinsB: 9,
      starsB: 3,
      tokensB: 2,
    },
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'double_loss',
      categoryA: 'loss',
      categoryB: 'loss',
      coinsA: 5,
      starsA: 2,
      tokensA: 1,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
    },
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 0,
      starsA: 0,
      tokensA: 0,
      coinsB: 0,
      starsB: 0,
      tokensB: 0,
      zero: true,
    },
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 10,
      starsA: 7,
      tokensA: 0,
      coinsB: 0,
      starsB: 0,
      tokensB: 0,
      zero: true,
      legacy: true,
    },
    {
      experienceA: 1000,
      experienceB: 1200,
      result: 'a',
      categoryA: 'strongerWin',
      categoryB: 'loss',
      coinsA: 31,
      starsA: 7,
      tokensA: 3,
      coinsB: 5,
      starsB: 2,
      tokensB: 1,
      rollback: true,
    },
  ])(
    'settles matrix $categoryA/$categoryB from snapshots $experienceA/$experienceB once ($result)',
    async (fixture) => {
      const templateId = await createTemplate({ winStarReward: 'legacy' in fixture ? 7 : 0 });
      if ('legacy' in fixture) {
        await pool.query(
          'update amateur_duel_template set win_currency_reward = 10 where id = $1',
          [templateId],
        );
      }
      const rewardRules =
        'zero' in fixture
          ? {
              equalExperienceTolerancePercent: 10,
              strongerWin: { coins: 0, stars: 0, tokens: 0 },
              equalWin: { coins: 0, stars: 0, tokens: 0 },
              weakerWin: { coins: 0, stars: 0, tokens: 0 },
              draw: { coins: 0, stars: 0, tokens: 0 },
              loss: { coins: 0, stars: 0, tokens: 0 },
            }
          : {
              equalExperienceTolerancePercent: 10,
              strongerWin: { coins: 31, stars: 7, tokens: 3 },
              equalWin: { coins: 21, stars: 6, tokens: 2 },
              weakerWin: { coins: 11, stars: 4, tokens: 1 },
              draw: { coins: 9, stars: 3, tokens: 2 },
              loss: { coins: 5, stars: 2, tokens: 1 },
            };
      await pool.query('update amateur_duel_template set reward_rules = $2 where id = $1', [
        templateId,
        JSON.stringify(rewardRules),
      ]);
      const created = await challenge(templateId);
      expect(created.statusCode).toBe(200);
      const matchId = created.json().match.id;
      const accepted = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/accept`,
        headers: auth(tokenB),
      });
      expect(accepted.statusCode).toBe(200);
      // Exercise the compatibility path for historical matches made before global rewards.
      await pool.query(
        "update amateur_duel_match set status = 'active', ordinary_reward_snapshot = null where id = $1",
        [matchId],
      );
      await pool.query(
        `update amateur_duel_participant
          set state = $3, current_period = 1, shots_taken = 10,
              goals = case when user_id = $2 then $4::int else $5::int end,
              experience_snapshot = case when user_id = $2 then $6::int else $7::int end,
              active_duration_ms = 1000, completed_at = now()
        where match_id = $1`,
        [
          matchId,
          userA,
          fixture.result === 'double_loss' ? 'forfeit' : 'completed',
          fixture.result === 'b' ? 1 : 2,
          fixture.result === 'a' ? 1 : 2,
          fixture.experienceA,
          fixture.experienceB,
        ],
      );
      // Deliberately disagree with the snapshots and edit the template after creation.
      await pool.query(
        'update users set xp = 50, experience = case when id = $1 then 9999 else 0 end where id = any($2::uuid[])',
        [userA, [userA, userB]],
      );
      await pool.query(
        "update amateur_duel_template set reward_rules = jsonb_set(reward_rules, '{strongerWin,coins}', '999') where id = $1",
        [templateId],
      );
      await pool.query('insert into user_reward_token_account (user_id, balance) values ($1, 10)', [
        userA,
      ]);

      const readBalances = async () =>
        (
          await pool.query(
            `select u.id, u.xp, u.experience, a.balance, coalesce(t.balance, 0) as tokens
         from users u join user_currency_account a on a.user_id = u.id
         left join user_reward_token_account t on t.user_id = u.id
        where u.id = any($1::uuid[]) order by u.id`,
            [[userA, userB]],
          )
        ).rows;
      const settle = (token: string) =>
        app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/settle`,
          headers: auth(token),
        });
      if ('rollback' in fixture) {
        // Reject insufficient headroom before either recipient is credited.
        await pool.query(
          'insert into user_reward_token_account (user_id, balance) values ($1, 2147483647)',
          [userB],
        );
        const before = await readBalances();
        const capacityResponse = await settle(tokenA);
        expect(capacityResponse.statusCode).toBe(409);
        expect(capacityResponse.json().error).toMatchObject({
          code: 'reward_balance_capacity',
          message:
            'Недостаточно места на балансе для награды. Потратьте валюту и повторите получение.',
        });
        expect(await readBalances()).toEqual(before);
        expect(
          (await pool.query('select status from amateur_duel_match where id = $1', [matchId]))
            .rows[0]?.status,
        ).toBe('active');
        expect(
          (
            await pool.query(
              "select id from currency_ledger where duel_match_id = $1 and reason = 'duel_reward'",
              [matchId],
            )
          ).rows,
        ).toEqual([]);
        await pool.query('update user_reward_token_account set balance = 0 where user_id = $1', [
          userB,
        ]);
      }
      const responses = await Promise.all([settle(tokenA), settle(tokenB)]);
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
        expect(response.json().match.status).toBe('settled');
      }
      const balances = await readBalances();
      expect(balances).toEqual(
        expect.arrayContaining([
          {
            id: userA,
            xp: 50 + fixture.starsA,
            experience: 9999,
            balance: 100 + fixture.coinsA,
            tokens: 10 + fixture.tokensA,
          },
          {
            id: userB,
            xp: 50 + fixture.starsB,
            experience: 0,
            balance: 100 + fixture.coinsB,
            tokens: fixture.tokensB,
          },
        ]),
      );
      const readLedger = async () =>
        (
          await pool.query(
            `select id, user_id, available_delta, metadata from currency_ledger
        where duel_match_id = $1 and reason = 'duel_reward' order by user_id`,
            [matchId],
          )
        ).rows;
      const ledger = await readLedger();
      expect(ledger).toHaveLength(2);
      for (const [userId, experience, otherExperience, category, coins, stars, tokens] of [
        [
          userA,
          fixture.experienceA,
          fixture.experienceB,
          fixture.categoryA,
          fixture.coinsA,
          fixture.starsA,
          fixture.tokensA,
        ],
        [
          userB,
          fixture.experienceB,
          fixture.experienceA,
          fixture.categoryB,
          fixture.coinsB,
          fixture.starsB,
          fixture.tokensB,
        ],
      ] as const) {
        const entry = ledger.find((row) => row.user_id === userId);
        expect(entry?.available_delta).toBe(coins);
        expect(entry?.metadata).toEqual({
          match_id: matchId,
          reward_category: category,
          winner_experience: experience,
          opponent_experience: otherExperience,
          tolerance_percent: 10,
          coins,
          stars,
          tokens,
        });
      }
      expect((await settle(tokenA)).statusCode).toBe(200);
      expect(await readBalances()).toEqual(balances);
      expect(await readLedger()).toEqual(ledger);
    },
  );

  async function oldSeasonMatch(
    endsAt: string,
    options: Parameters<typeof createTemplate>[0] = {},
  ) {
    const created = await challenge(await createTemplate(options));
    const matchId = created.json().match.id as string;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/accept`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    await pool.query(
      "update amateur_duel_match set status = 'active', season_key = '2026-08', starts_at = '2026-08-31T19:00:00Z', ends_at = $2 where id = $1",
      [matchId, endsAt],
    );
    await pool.query(
      "update amateur_duel_participant set state = 'completed', current_period = 1, shots_taken = 1, goals = 1, active_duration_ms = 1000, completed_at = '2026-08-31T20:59:00Z' where match_id = $1",
      [matchId],
    );
    await pool.query(
      `insert into amateur_duel_match (challenger_user_id, opponent_user_id, status, season_key, rules_snapshot, match_seed, starts_at, ends_at, game_core_version)
      select $1, $2, 'settled', '2026-08', '{}', 'seed', '2026-08-01T00:00:00Z', '2026-08-01T01:00:00Z', 1 from generate_series(1,29)`,
      [userA, userB],
    );
    await pool.query(
      `insert into amateur_duel_rating_match (match_id,user_id,season_key,points,wins,active_duration_seconds)
      select id, $1, '2026-08', 3, 1, 1 from amateur_duel_match where season_key='2026-08' and status='settled'`,
      [userA],
    );
    return matchId;
  }

  it('settles expired prior-season matches before freezing the monthly placements', async () => {
    const matchId = await oldSeasonMatch('2026-08-31T20:59:59Z');
    await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
    expect(
      (await pool.query('select status from amateur_duel_match where id=$1', [matchId])).rows[0]
        ?.status,
    ).toBe('settled');
    expect(
      (
        await pool.query(
          "select matches_played from monthly_duel_rating_placement where season_key='2026-08' and user_id=$1",
          [userA],
        )
      ).rows,
    ).toEqual([{ matches_played: 30 }]);
  });

  it.each(['close', 'settle'])(
    'materializes the complete nonfinal timer chain before %s assigns a month',
    async (first) => {
      const matchId = await oldSeasonMatch('2026-09-01T01:00:00Z', {
        totalPeriods: 2,
        breakDurationMs: 900000,
      });
      await pool.query(
        "update amateur_duel_participant set state='period_active',completed_at=null,period_started_at='2026-08-31T20:15:00Z' where match_id=$1",
        [matchId],
      );
      const settle = () =>
        app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/settle`,
          headers: auth(tokenA),
        });
      if (first === 'settle') expect((await settle()).statusCode).toBe(200);
      await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
      expect(
        (
          await pool.query(
            "select matches_played from monthly_duel_rating_placement where user_id=$1 and season_key='2026-08'",
            [userA],
          )
        ).rows,
      ).toEqual([{ matches_played: 30 }]);
      expect((await settle()).statusCode).toBe(200);
      expect(
        (
          await pool.query(
            'select state,completed_at from amateur_duel_participant where match_id=$1',
            [matchId],
          )
        ).rows,
      ).toEqual([
        { state: 'forfeit', completed_at: new Date('2026-08-31T20:55:00Z') },
        { state: 'forfeit', completed_at: new Date('2026-08-31T20:55:00Z') },
      ]);
      expect(
        (
          await pool.query(
            'select distinct season_key from amateur_duel_rating_match where match_id=$1',
            [matchId],
          )
        ).rows,
      ).toEqual([{ season_key: '2026-08' }]);
    },
  );

  it.each(['challenge', 'matchmaking'] as const)(
    'settles old unranked %s after monthly close without rating writes',
    async (source) => {
      const matchId = await oldSeasonMatch('2026-08-31T20:59:59Z');
      await pool.query(
        `update amateur_duel_match set ranked=false,source=$2,ordinary_reward_snapshot=null,
      reward_rules=jsonb_set(reward_rules,'{draw}','{"coins":5,"stars":3,"tokens":1}'),
      rules_snapshot=jsonb_set(rules_snapshot,'{rewardRules,draw}','{"coins":5,"stars":3,"tokens":1}') where id=$1`,
        [matchId, source],
      );
      const itemId = await createInventoryItem('stick', 'Unranked reserve');
      await pool.query(
        'insert into user_inventory_item(user_id,inventory_item_id,charges_available,charges_reserved) values($1,$2,1,2)',
        [userA, itemId],
      );
      await pool.query(
        `update amateur_duel_participant set reserved_inventory_charges=2,consumed_inventory_charges=0,loadout_snapshot=$3 where match_id=$1 and user_id=$2`,
        [
          matchId,
          userA,
          {
            items: [
              {
                id: itemId,
                itemId,
                instanceId: null,
                kind: 'stick',
                title: 'Unranked reserve',
                chargesReserved: 2,
                duelPeriodCost: 1,
              },
            ],
          },
        ],
      );
      await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
      const ratingState = async () => ({
        seasons: (await pool.query('select * from monthly_duel_rating_season order by season_key'))
          .rows,
        placements: (
          await pool.query('select * from monthly_duel_rating_placement order by user_id')
        ).rows,
        rating: (await pool.query('select * from amateur_duel_rating_live order by user_id')).rows,
      });
      const frozen = await ratingState();
      const balanceAfterMonthlyClose = (
        await pool.query<{ xp: number; balance: number }>(
          'select xp, balance from users join user_currency_account on user_id=id where id=$1',
          [userA],
        )
      ).rows[0]!;
      for (let retry = 0; retry < 2; retry += 1) {
        const response = await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/settle`,
          headers: auth(tokenA),
        });
        expect(response.statusCode).toBe(200);
        expect(response.json().match).toMatchObject({
          status: 'settled',
          ranked: false,
          season_key: '2026-08',
        });
      }
      expect(
        (
          await pool.query(
            'select count(*)::int as count from amateur_duel_rating_match where match_id=$1',
            [matchId],
          )
        ).rows,
      ).toEqual([{ count: 0 }]);
      expect(
        (
          await pool.query(
            "select available_delta,metadata from currency_ledger where duel_match_id=$1 and reason='duel_reward'",
            [matchId],
          )
        ).rows,
      ).toEqual([
        expect.objectContaining({
          available_delta: 5,
          metadata: expect.objectContaining({ coins: 5, stars: 3, tokens: 1 }),
        }),
        expect.objectContaining({
          available_delta: 5,
          metadata: expect.objectContaining({ coins: 5, stars: 3, tokens: 1 }),
        }),
      ]);
      expect(
        (
          await pool.query(
            'select xp,balance from users join user_currency_account on user_id=id where id=$1',
            [userA],
          )
        ).rows,
      ).toEqual([
        {
          xp: Number(balanceAfterMonthlyClose.xp) + 3,
          balance: Number(balanceAfterMonthlyClose.balance) + 5,
        },
      ]);
      expect(
        (
          await pool.query(
            'select charges_available,charges_reserved from user_inventory_item where user_id=$1 and inventory_item_id=$2',
            [userA, itemId],
          )
        ).rows,
      ).toEqual([{ charges_available: 3, charges_reserved: 0 }]);
      expect(await ratingState()).toEqual(frozen);
    },
  );

  it('keeps the closed-season guard for a surviving ranked historical result', async () => {
    const matchId = await oldSeasonMatch('2026-08-31T20:59:59Z');
    // Emulate an old open result absent from a snapshot made by an earlier release.
    await pool.query('update amateur_duel_match set ranked=false where id=$1', [matchId]);
    await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
    await pool.query('update amateur_duel_match set ranked=true where id=$1', [matchId]);
    const before = (await pool.query('select * from monthly_duel_rating_season')).rows;
    const response = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/settle`,
      headers: auth(tokenA),
    });
    expect(response.statusCode).toBe(409);
    expect(
      (await pool.query('select status from amateur_duel_match where id=$1', [matchId])).rows,
    ).toEqual([{ status: 'active' }]);
    expect(
      (await pool.query('select * from amateur_duel_rating_match where match_id=$1', [matchId]))
        .rows,
    ).toEqual([]);
    expect((await pool.query('select * from monthly_duel_rating_season')).rows).toEqual(before);
  });

  it.each([
    { first: 'close', activeCount: 2, timeout: '2026-08-31T20:59:00Z', month: '2026-08' },
    { first: 'settle', activeCount: 2, timeout: '2026-08-31T20:59:00Z', month: '2026-08' },
    { first: 'close', activeCount: 1, timeout: '2026-08-31T20:59:00Z', month: '2026-08' },
    { first: 'settle', activeCount: 1, timeout: '2026-08-31T20:59:00Z', month: '2026-08' },
    { first: 'close', activeCount: 2, timeout: '2026-08-31T21:00:00Z', month: '2026-08' },
    { first: 'settle', activeCount: 2, timeout: '2026-08-31T21:00:00Z', month: '2026-08' },
  ])('materializes final timers before $first ($activeCount active, $month)', async (fixture) => {
    const matchId = await oldSeasonMatch('2026-09-01T01:00:00Z');
    await pool.query(
      `update amateur_duel_participant set state='period_active', completed_at=null,
         period_started_at=$2::timestamptz - interval '20 minutes'
       where match_id=$1 and ($3=2 or user_id=$4)`,
      [matchId, fixture.timeout, fixture.activeCount, userA],
    );
    const settle = () =>
      app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/settle`,
        headers: auth(tokenA),
      });
    if (fixture.first === 'settle') expect((await settle()).statusCode).toBe(200);
    await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
    const snapshot = (
      await pool.query('select * from monthly_duel_rating_placement order by user_id')
    ).rows;
    expect(
      snapshot.filter((row) => row.user_id === userA && row.season_key === fixture.month),
    ).toEqual(fixture.month === '2026-08' ? [expect.objectContaining({ matches_played: 30 })] : []);
    expect((await settle()).statusCode).toBe(200);
    expect((await settle()).statusCode).toBe(200);
    expect(
      (
        await pool.query(
          'select distinct season_key from amateur_duel_rating_match where match_id=$1',
          [matchId],
        )
      ).rows,
    ).toEqual([{ season_key: fixture.month }]);
    expect(
      (
        await pool.query(
          'select ended_at,closed_reason from amateur_duel_period_log where match_id=$1',
          [matchId],
        )
      ).rows,
    ).toEqual(
      Array.from({ length: fixture.activeCount }, () => ({
        ended_at: new Date(fixture.timeout),
        closed_reason: 'timeout',
      })),
    );
    expect(
      (
        await pool.query(
          'select state,completed_at from amateur_duel_participant where match_id=$1',
          [matchId],
        )
      ).rows,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ state: 'completed', completed_at: new Date(fixture.timeout) }),
      ]),
    );
    expect(
      (await pool.query('select * from monthly_duel_rating_placement order by user_id')).rows,
    ).toEqual(snapshot);
  });

  it('serializes ordinary settlement with monthly close before taking match rows', async () => {
    const matchId = await oldSeasonMatch('2026-08-31T20:59:59Z');
    const blocker = await pool.connect();
    let settled: ReturnType<typeof app.inject> | undefined;
    let closed: Promise<void> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('select id from amateur_duel_match where id=$1 for update', [matchId]);
      settled = app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/settle`,
        headers: auth(tokenA),
      });
      const writer = await waitForBlockedWriter(pool, pid, /for update of m/i);
      closed = reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
      const closing = await waitForBlockedWriter(pool, writer.pid, /pg_advisory_xact_lock/i);
      expect(closing.accountWriteLockHeld).toBe(false);
      await blocker.query('commit');
      expect((await settled).statusCode).toBe(200);
      await closed;
      expect(
        (
          await pool.query(
            "select matches_played from monthly_duel_rating_placement where season_key='2026-08' and user_id=$1",
            [userA],
          )
        ).rows,
      ).toEqual([{ matches_played: 30 }]);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await settled;
      await closed;
    }
  });

  it.each(['accepted', 'completed'] as const)(
    'keeps a boundary-spanning %s match in its acceptance month',
    async (state) => {
      const matchId = await oldSeasonMatch('2026-09-01T01:00:00Z');
      await pool.query(
        "update amateur_duel_participant set state=$2, completed_at='2026-08-31T21:00:01Z' where match_id=$1",
        [matchId, state],
      );
      await reconcileCompletedMonthlyRating(pool, new Date('2026-08-31T21:00:00Z'));
      expect(
        (
          await pool.query('select status,season_key from amateur_duel_match where id=$1', [
            matchId,
          ])
        ).rows[0],
      ).toEqual({ status: state === 'accepted' ? 'active' : 'settled', season_key: '2026-08' });
      const before = (await pool.query('select * from monthly_duel_rating_season')).rows;
      if (state === 'accepted') {
        expect(before).toEqual([]);
      }
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/duel/amateur/matches/${matchId}/settle`,
            headers: auth(tokenA),
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await pool.query(
            'select distinct season_key from amateur_duel_rating_match where match_id=$1',
            [matchId],
          )
        ).rows,
      ).toEqual([{ season_key: '2026-08' }]);
      await reconcileCompletedMonthlyRating(pool, new Date('2026-09-01T01:00:00Z'));
      expect(
        (
          await pool.query(
            "select season_key from monthly_duel_rating_season where season_key='2026-08'",
          )
        ).rows,
      ).toEqual([{ season_key: '2026-08' }]);
    },
  );

  it('keeps a late-reconciled completed match in its acceptance month', async () => {
    const matchId = await oldSeasonMatch('2026-10-01T01:00:00Z');
    await pool.query(
      "update amateur_duel_match set season_key='2026-06',starts_at='2026-06-30T19:00:00Z' where id=$1",
      [matchId],
    );
    await pool.query(
      "update amateur_duel_participant set completed_at='2026-07-01T01:00:00Z' where match_id=$1",
      [matchId],
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/settle`,
          headers: auth(tokenA),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await pool.query(
          'select distinct season_key from amateur_duel_rating_match where match_id=$1',
          [matchId],
        )
      ).rows,
    ).toEqual([{ season_key: '2026-06' }]);
  });

  it('keeps the acceptance month when the first shot is after the month boundary', async () => {
    const matchId = await createActiveMatch(true);
    await pool.query("update amateur_duel_match set season_key='2026-08' where id=$1", [matchId]);
    await pool.query(
      "update amateur_duel_limit_reservation set accepted_at='2026-08-31T20:59:00Z' where match_id=$1",
      [matchId],
    );
    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });
    expect(shot.statusCode).toBe(200);
    expect(
      (await pool.query('select season_key from amateur_duel_match where id=$1', [matchId])).rows,
    ).toEqual([{ season_key: '2026-08' }]);
  });

  it.each(['invited', 'settled'] as const)('does not let %s duel-list reads block unrelated daily shot writes', async (status) => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    if (status === 'settled') {
      await pool.query("update amateur_duel_match set status='settled',settled_at=now() where id=$1", [matchId]);
      await pool.query("update amateur_duel_participant set state='completed',completed_at=now() where match_id=$1", [matchId]);
    }
    const blocker = await pool.connect();
    const probe = await pool.connect();
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('lock table amateur_duel_participant in access exclusive mode');
      pending = app.inject({method:'GET',url:'/duel/amateur/matches',headers:auth(tokenA)}).then(response => response);
      // PostgreSQL truncates long activity queries before the participant join.
      await waitForBlockedWriter(pool, pid, /amateur_duel_participant|tournament_fixture_attempt/i);
      await probe.query('begin');
      // PostgreSQL takes KEY SHARE on users when inserting a shot's foreign key.
      // Settled history must not take a user write lock at all.
      await probe.query(`select id from users where id=$1 for ${status === 'settled' ? 'update' : 'key share'} nowait`, [userA]);
      await probe.query('rollback');
      await blocker.query('commit');
      expect((await pending).statusCode).toBe(200);
    } finally {
      await probe.query('rollback');
      probe.release();
      await blocker.query('rollback');
      blocker.release();
      await pending;
    }
  });

  it('releases active duel locks before rendering settled list history and reads inventory once', async () => {
    const historyId = (await challenge(await createTemplate())).json().match.id;
    await pool.query("update amateur_duel_match set status='settled',settled_at=now() where id=$1", [historyId]);
    await pool.query("update amateur_duel_participant set state='completed',completed_at=now() where match_id=$1", [historyId]);
    await pool.query('update amateur_duel_template set is_active=false');
    const activeId = await createActiveMatch(true);
    const blocker = await pool.connect();
    const probe = await pool.connect();
    const queries = vi.spyOn(Client.prototype, 'query');
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      // Hold only settled-history rendering; active reconciliation must finish first.
      await blocker.query('lock table currency_ledger in access exclusive mode');
      pending = app.inject({ method: 'GET', url: '/duel/amateur/matches', headers: auth(tokenA) });
      await waitForBlockedWriter(pool, pid, /select metadata from currency_ledger/i);
      await probe.query('begin');
      // Bonus completion and duel shots need this same recipient row lock.
      await probe.query('select id from users where id=$1 for no key update nowait', [userA]);
      await probe.query('rollback');
      const shot = await app.inject({
        method: 'POST', url: `/duel/amateur/matches/${activeId}/shot`, headers: auth(tokenA),
        payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
      });
      expect(shot.statusCode).toBe(200);
      await blocker.query('commit');
      const response = await pending;
      expect(response.statusCode).toBe(200);
      expect(response.json().matches.map((match: { id: string }) => match.id)).toEqual([activeId, historyId]);
      // One list snapshot plus the independent live shot's inventory reads.
      const listInventoryQueries = queries.mock.calls.filter((call, index) =>
        String(call[0]).includes('from admin_inventory_items i') &&
        queries.mock.instances[index] === queries.mock.instances[queries.mock.calls.findIndex(call =>
          String(call[0]).includes('select metadata from currency_ledger'))]);
      expect(listInventoryQueries).toHaveLength(1);
    } finally {
      await probe.query('rollback');
      probe.release();
      await blocker.query('rollback');
      blocker.release();
      await pending;
      queries.mockRestore();
    }
  });

  it('locks the complete match-list recipient set before processing recent matches', async () => {
    const lower = '00000000-0000-4000-8000-000000000001';
    const higher = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await pool.query(
      "insert into users(id,display_name,timezone,level) values($1,'Low','Europe/Moscow',2),($2,'High','Europe/Moscow',2)",
      [lower, higher],
    );
    const templateId = await createTemplate();
    expect((await challenge(templateId, lower)).statusCode).toBe(200);
    expect((await challenge(templateId, higher)).statusCode).toBe(200);
    const blocker = await pool.connect();
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('select id from users where id=$1 for update', [lower]);
      pending = app.inject({ method: 'GET', url: '/duel/amateur/matches', headers: auth(tokenA) });
      await waitForBlockedWriter(pool, pid, /select id.*from users/i);
      await blocker.query('select id from users where id=$1 for update nowait', [higher]);
      await blocker.query('commit');
      expect((await pending).statusCode).toBe(200);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await pending;
    }
  });

  it.each(['shot', 'matchmaking'] as const)('waits for the rating lifecycle before taking %s gameplay locks', async action => {
    const templateId = await createTemplate();
    let matchId: string | undefined;
    if (action === 'shot') {
      matchId = (await challenge(templateId)).json().match.id;
      expect((await acceptReadyAndStart(matchId!)).statusCode).toBe(200);
    } else {
      expect((await app.inject({ method: 'POST', url: '/duel/amateur/matchmaking/join', headers: auth(tokenB), payload: { template_id: templateId } })).statusCode).toBe(200);
    }
    const blocker = await pool.connect();
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        'monthly_duel_rating:lifecycle',
      ]);
      pending = app.inject({
        method: 'POST', url: action === 'shot' ? `/duel/amateur/matches/${matchId}/shot` : '/duel/amateur/matchmaking/join', headers: auth(tokenA),
        payload: action === 'shot' ? { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' } : { template_id: templateId },
      });
      await waitForBlockedWriter(pool, pid, /pg_advisory_xact_lock/i);
      // Acceptance already holds the rating gate. Neither player may be held by
      // a request waiting for that gate, or acceptance and the request deadlock.
      for (const userId of [userA, userB]) {
        const probe = await blocker.query<{ acquired: boolean }>(
          "select pg_try_advisory_xact_lock(hashtext('gameplay:' || $1)) as acquired", [userId],
        );
        expect(probe.rows[0]!.acquired).toBe(true);
      }
      await blocker.query('commit');
      expect((await pending).statusCode).toBe(200);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await pending;
    }
  });

  it('handles both players shooting while another invitation is accepted and the match is polled', async () => {
    const templateId = await createTemplate({ totalPeriods: 2 });
    const thirdUserId = await createOpponent(9812);
    const tokenC = await createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET })
      .issueAccessToken({ sub: thirdUserId });
    const matchId = (await challenge(templateId)).json().match.id;
    const invitationId = (await challenge(templateId, thirdUserId)).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/duel/amateur/matches/${matchId}/period/start`, headers: auth(tokenB) })).statusCode).toBe(200);
    const responses = await Promise.all([
      ...[tokenA, tokenB].map(token => app.inject({
        method: 'POST', url: `/duel/amateur/matches/${matchId}/shot`, headers: auth(token),
        payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
      })),
      app.inject({ method: 'POST', url: `/duel/amateur/matches/${invitationId}/accept`, headers: auth(tokenC) }),
      ...[tokenA, tokenB].map(token => app.inject({ method: 'GET', url: `/duel/amateur/matches/${matchId}`, headers: auth(token) })),
    ]);
    expect(responses.slice(0, 2).map(r => r.statusCode)).toEqual([200, 200]);
    // A gameplay/capacity rejection is valid; a transaction failure is not.
    expect([200, 409]).toContain(responses[2]!.statusCode);
    expect(responses.slice(3).map(r => r.statusCode)).toEqual([200, 200]);
    const shots = await pool.query<{ user_id: string; shots: number }>(
      'select user_id,count(*)::int as shots from shot_session where amateur_duel_match_id=$1 group by user_id order by user_id', [matchId],
    );
    expect(shots.rows).toEqual([userA, userB].sort().map(user_id => ({ user_id, shots: 1 })));
  });

  it('locks both shot participants in UUID order before the shooting player write', async () => {
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/duel/amateur/matches/${matchId}/period/start`,
          headers: auth(tokenB),
        })
      ).statusCode,
    ).toBe(200);
    const [lower, higher] = [userA, userB].sort();
    const blocker = await pool.connect();
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('select id from users where id=$1 for update', [lower]);
      pending = app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/shot`,
        headers: auth(higher === userA ? tokenA : tokenB),
        payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
      });
      const writer = await waitForBlockedWriter(pool, pid, /select id.*from users/i);
      expect(writer.accountWriteLockHeld).toBe(false);
      // The higher UUID must still be unlocked while this request waits for the lower UUID.
      await blocker.query('select id from users where id=$1 for update nowait', [higher]);
      await blocker.query('commit');
      expect((await pending).statusCode).toBe(200);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await pending;
    }
  });

  it('settles no-show after locking the star winner before currency accounts', async () => {
    const templateId = await createTemplate({ winStarReward: 7 });
    await pool.query('update amateur_duel_template set win_currency_reward = 10 where id = $1', [
      templateId,
    ]);
    const created = await challenge(templateId);
    const matchId = created.json().match.id;

    const accepted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    expect(accepted.statusCode).toBe(200);
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });

    const started = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
    });
    expect(started.statusCode).toBe(200);

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(shot.statusCode).toBe(200);

    await pool.query(
      `update amateur_duel_match
          set starts_at = now() - interval '2 seconds',
              ends_at = now() - interval '1 second'
        where id = $1`,
      [matchId],
    );
    const blocker = await pool.connect();
    let settled;
    let blocked;
    try {
      await blocker.query('begin');
      const blockerBackend = await blocker.query<{ pid: number }>('select pg_backend_pid() as pid');
      await blocker.query('select id from users where id = $1 for update', [userA]);
      const settlePromise = app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/settle`,
        headers: auth(tokenA),
      });
      blocked = await waitForBlockedWriter(
        pool,
        blockerBackend.rows[0]!.pid,
        /select id\s+from users/i,
      );
      await blocker.query('commit');
      settled = await settlePromise;
    } finally {
      await blocker.query('rollback').catch(() => undefined);
      blocker.release();
    }
    expect(settled.statusCode).toBe(200);
    expect(blocked.accountWriteLockHeld).toBe(false);
    expect(blocked.query).toMatch(/users/i);
    expect(settled.json().match.status).toBe('settled');
    expect(settled.json().match.winner_user_id).toBe(userA);
    expect(settled.json().match.outcome).toBe('challenger_win');
    const stars = await pool.query<{ xp: number }>(`select xp from users where id = $1`, [userA]);
    expect(Number(stars.rows[0]?.xp)).toBe(3);
  });

  it('normalizes legacy stick snapshots and applies the stick speed bonus on duel shot', async () => {
    const stickId = await createInventoryItem('stick', 'Ультимейт Ван test');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'period',
              charges_per_purchase = 2,
              duel_period_cost = 0,
              effect_puck_speed_points = 0,
              effect_puck_speed_delta = 0.10
        where id = $1`,
      [stickId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 2)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, stickId],
    );
    const templateId = await createTemplate();
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { stick: stickId } });
    expect(started.statusCode).toBe(200);

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });

    expect(shot.statusCode).toBe(200);
    const inventory = await pool.query<{
      charges_available: number;
      charges_reserved: number;
    }>(
      `select charges_available, charges_reserved
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, stickId],
    );
    expect(inventory.rows[0]).toEqual({ charges_available: 1, charges_reserved: 0 });
    const storedShot = await pool.query<{
      input_payload: { puckSpeedPerMs: number };
      server_result: 'goal' | 'save' | 'miss';
    }>(
      `select input_payload, server_result
         from shot_session
        where amateur_duel_match_id = $1 and user_id = $2 and shot_index = 1`,
      [matchId, userA],
    );
    expect(storedShot.rows[0]?.input_payload.puckSpeedPerMs).toBe(1.4);
    const officialStats = await pool.query<{ shots: number; goals: number }>(
      `select lifetime_shots_total as shots, lifetime_goals_total as goals
         from users
        where id = $1`,
      [userA],
    );
    expect(officialStats.rows[0]).toEqual({
      shots: 1,
      goals: storedShot.rows[0]?.server_result === 'goal' ? 1 : 0,
    });
    const consumed = shot
      .json()
      .current_period_inventory.consumed.find((item: { id: string }) => item.id === stickId);
    expect(consumed?.charges).toBe(1);
  });

  it('consumes charges from the selected duel inventory instance only', async () => {
    const stickId = await createInventoryItem('stick', 'Instance duel stick');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot',
              charges_per_purchase = 2,
              duel_period_cost = 0
        where id = $1`,
      [stickId],
    );
    const firstInstanceId = await createInventoryInstance(userA, stickId, 1);
    const secondInstanceId = await createInventoryInstance(userA, stickId, 2);
    const templateId = await createTemplate();
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { stick: secondInstanceId } });
    expect(started.statusCode).toBe(200);
    expect(
      started.json().match.me.loadout.items.find((item: { kind: string }) => item.kind === 'stick'),
    ).toMatchObject({
      id: secondInstanceId,
      instanceId: secondInstanceId,
      itemId: stickId,
      resourceAvailable: 2,
    });

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });

    expect(shot.statusCode).toBe(200);
    const instances = await pool.query<{ id: string; charges_available: number }>(
      `select id, charges_available
         from user_inventory_instance
        where id = any($1::uuid[])
        order by id`,
      [[firstInstanceId, secondInstanceId]],
    );
    const chargesByInstance = new Map(
      instances.rows.map((row) => [row.id, Number(row.charges_available)]),
    );
    expect(chargesByInstance.get(firstInstanceId)).toBe(1);
    expect(chargesByInstance.get(secondInstanceId)).toBe(1);

    const legacyAggregate = await pool.query<{ charges_available: number }>(
      `select charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, stickId],
    );
    expect(legacyAggregate.rows[0]?.charges_available).toBe(2);
    const consumed = shot
      .json()
      .current_period_inventory.consumed.find(
        (item: { id: string }) => item.id === secondInstanceId,
      );
    expect(consumed).toMatchObject({ id: secondInstanceId, itemId: stickId, charges: 1 });
  });

  it('compacts an active legacy report on the next shot without debiting old charges again', async () => {
    const stickId = await createInventoryItem('stick', 'Legacy detailed stick');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot', charges_per_purchase = 10, duel_period_cost = 0
        where id = $1`,
      [stickId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, stickId],
    );
    const matchId = (await challenge(await createTemplate())).json().match.id;
    expect((await acceptReadyAndStart(matchId, { loadout: { stick: stickId } })).statusCode).toBe(
      200,
    );
    const item = {
      id: stickId,
      itemId: stickId,
      kind: 'stick',
      title: 'Legacy detailed stick',
      charges: 1,
      remainingReserved: 8,
    };
    await pool.query(
      `update amateur_duel_participant
          set inventory_report = $3,
              consumed_inventory_charges = 2
        where match_id = $1 and user_id = $2`,
      [
        matchId,
        userA,
        JSON.stringify([
          { periodNumber: 1, consumed: [{ ...item, remainingReserved: 9 }] },
          { periodNumber: 1, consumed: [item] },
        ]),
      ],
    );
    await pool.query(
      `update user_inventory_item
          set charges_available = 8
        where user_id = $1 and inventory_item_id = $2`,
      [userA, stickId],
    );

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'goal' },
    });

    expect(shot.statusCode).toBe(200);
    const stored = (
      await pool.query<{
        inventory_report: Array<{
          periodNumber: number;
          consumed: Array<{ id: string; charges: number; remainingReserved: number }>;
        }>;
      }>(
        `select inventory_report
           from amateur_duel_participant
          where match_id = $1 and user_id = $2`,
        [matchId, userA],
      )
    ).rows[0]!.inventory_report;
    expect(stored).toEqual([
      {
        periodNumber: 1,
        consumed: [expect.objectContaining({ id: stickId, charges: 3, remainingReserved: 7 })],
      },
    ]);
    expect(
      Number(
        (
          await pool.query<{ charges_available: number }>(
            `select charges_available
               from user_inventory_item
              where user_id = $1 and inventory_item_id = $2`,
            [userA, stickId],
          )
        ).rows[0]?.charges_available,
      ),
    ).toBe(7);
  });

  it('does not reset shot-stick resource on the next duel period', async () => {
    const stickId = await createInventoryItem('stick', 'One duel shot stick');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot',
              charges_per_purchase = 1,
              duel_period_cost = 0,
              effect_puck_speed_points = 10,
              effect_puck_speed_delta = 0
        where id = $1`,
      [stickId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 1)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, stickId],
    );
    const templateId = await createTemplate({
      totalPeriods: 2,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
        { periodNumber: 2, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
      ],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { stick: stickId } });
    expect(started.statusCode).toBe(200);

    const first = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(first.statusCode).toBe(200);
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted',
              current_period = 1,
              break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const secondStarted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
    });
    expect(secondStarted.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(second.statusCode).toBe(200);
    const storedShots = await pool.query<{
      period_number: number;
      input_payload: { puckSpeedPerMs: number };
    }>(
      `select period_number, input_payload
         from shot_session
        where amateur_duel_match_id = $1 and user_id = $2
        order by period_number`,
      [matchId, userA],
    );
    expect(storedShots.rows.map((row) => row.input_payload.puckSpeedPerMs)).toEqual([1.4, 1.3]);
    const inventory = await pool.query<{ charges_available: number }>(
      `select charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, stickId],
    );
    expect(inventory.rows[0]?.charges_available).toBe(0);
  });

  it('can switch shot-stick loadout before starting the next duel period', async () => {
    const firstStickId = await createInventoryItem('stick', 'One shot stick');
    const secondStickId = await createInventoryItem('stick', 'Fresh shot stick');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot',
              charges_per_purchase = 1,
              duel_period_cost = 0,
              effect_puck_speed_points = 10,
              effect_puck_speed_delta = 0
        where id = any($1::uuid[])`,
      [[firstStickId, secondStickId]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 1), ($1, $3, 1)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, firstStickId, secondStickId],
    );
    const templateId = await createTemplate({
      totalPeriods: 2,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
        { periodNumber: 2, mode: 'quota', durationMs: 1200000, shotsLimit: 1 },
      ],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { stick: firstStickId } });
    expect(started.statusCode).toBe(200);

    const first = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(first.statusCode).toBe(200);
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted',
              current_period = 1,
              break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const secondStarted = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
      payload: { loadout: { stick: secondStickId } },
    });
    expect(secondStarted.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(second.statusCode).toBe(200);
    const storedShots = await pool.query<{
      period_number: number;
      input_payload: { puckSpeedPerMs: number };
    }>(
      `select period_number, input_payload
         from shot_session
        where amateur_duel_match_id = $1 and user_id = $2
        order by period_number`,
      [matchId, userA],
    );
    expect(storedShots.rows.map((row) => row.input_payload.puckSpeedPerMs)).toEqual([1.4, 1.4]);
  });

  it('applies equipment equipped in the profile during a break and keeps it for later periods', async () => {
    const skatesId = await createInventoryItem('skates', 'Break skates');
    const nutritionId = await createInventoryItem('nutrition', 'Break nutrition');
    await pool.query(
      `update admin_inventory_items
          set duel_period_cost = 0,
              resource_unit = case when id = $1 then 'distance' else 'energy_ms' end
        where id = any($2::uuid[])`,
      [skatesId, [skatesId, nutritionId]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10000), ($1, $3, 1000000)`,
      [userA, skatesId, nutritionId],
    );
    const templateId = await createTemplate({ totalPeriods: 3, breakDurationMs: 0 });
    const matchId = (await challenge(templateId)).json().match.id;
    const first = await acceptReadyAndStart(matchId);
    expect(first.statusCode).toBe(200);
    expect(first.json().match.me.loadout.items).toEqual([]);
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted', current_period = 1, period_started_at = null,
              break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const equipped = await app.inject({
      method: 'PATCH',
      url: '/inventory/equipment',
      headers: auth(tokenA),
      payload: { skatesItemId: skatesId, nutritionItemId: nutritionId },
    });
    expect(equipped.statusCode).toBe(200);

    const preview = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(preview.statusCode).toBe(200);
    expect(
      preview.json().match.me.loadout.items.map((item: { kind: string }) => item.kind),
    ).toEqual(['skates', 'nutrition']);

    for (const period of [2, 3]) {
      const started = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/period/start`,
        headers: auth(tokenA),
      });
      expect(started.statusCode).toBe(200);
      expect(
        started.json().match.me.loadout.items.map((item: { kind: string }) => item.kind),
      ).toEqual(['skates', 'nutrition']);
      if (period === 2) {
        await pool.query(
          `update amateur_duel_participant
              set state = 'accepted', current_period = 2, period_started_at = null,
                  break_started_at = null
            where match_id = $1 and user_id = $2`,
          [matchId, userA],
        );
      }
    }
  });

  it('reserves only the remaining duel periods after changing skates and nutrition in-game', async () => {
    const skatesId = await createInventoryItem('skates', 'Period skates');
    const nutritionId = await createInventoryItem('nutrition', 'Period nutrition');
    await pool.query(
      `update admin_inventory_items set duel_period_cost = 2, resource_unit = 'period'
        where id = any($1::uuid[])`,
      [[skatesId, nutritionId]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10), ($1, $3, 10)`,
      [userA, skatesId, nutritionId],
    );
    const matchId = (
      await challenge(await createTemplate({ totalPeriods: 3, breakDurationMs: 0 }))
    ).json().match.id;
    expect((await acceptReadyAndStart(matchId)).statusCode).toBe(200);
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted', current_period = 1, period_started_at = null, break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const second = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
      payload: { loadout: { skates: skatesId, nutrition: nutritionId } },
    });
    expect(second.statusCode).toBe(200);
    const afterSecond = await pool.query<{
      inventory_item_id: string;
      charges_available: number;
      charges_reserved: number;
    }>(
      `select inventory_item_id, charges_available, charges_reserved from user_inventory_item
        where user_id = $1 and inventory_item_id = any($2::uuid[])`,
      [userA, [skatesId, nutritionId]],
    );
    expect(
      afterSecond.rows.map((row) => [Number(row.charges_available), Number(row.charges_reserved)]),
    ).toEqual([
      [6, 2],
      [6, 2],
    ]);
    await pool.query(
      `update amateur_duel_participant
          set state = 'accepted', current_period = 2, period_started_at = null, break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const third = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
    });
    expect(third.statusCode).toBe(200);
    expect(third.json().match.me.loadout.items.map((item: { kind: string }) => item.kind)).toEqual([
      'skates',
      'nutrition',
    ]);
    const afterThird = await pool.query<{ charges_available: number; charges_reserved: number }>(
      `select charges_available, charges_reserved from user_inventory_item
        where user_id = $1 and inventory_item_id = any($2::uuid[])`,
      [userA, [skatesId, nutritionId]],
    );
    expect(
      afterThird.rows.map((row) => [Number(row.charges_available), Number(row.charges_reserved)]),
    ).toEqual([
      [6, 0],
      [6, 0],
    ]);
  });

  it('returns unused old equipment reserve when changing the next duel period loadout', async () => {
    const firstId = await createInventoryItem('skates', 'First skates');
    const secondId = await createInventoryItem('skates', 'Second skates');
    await pool.query(
      `update admin_inventory_items set duel_period_cost = 1, resource_unit = 'period'
        where id = any($1::uuid[])`,
      [[firstId, secondId]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10), ($1, $3, 10)`,
      [userA, firstId, secondId],
    );
    const matchId = (
      await challenge(await createTemplate({ totalPeriods: 3, breakDurationMs: 0 }))
    ).json().match.id;
    expect((await acceptReadyAndStart(matchId, { loadout: { skates: firstId } })).statusCode).toBe(
      200,
    );
    await pool.query(
      `update amateur_duel_participant set state = 'accepted', current_period = 1,
          period_started_at = null, break_started_at = null
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const switched = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenA),
      payload: { loadout: { skates: secondId } },
    });
    expect(switched.statusCode).toBe(200);
    const balances = await pool.query<{
      inventory_item_id: string;
      charges_available: number;
      charges_reserved: number;
    }>(
      `select inventory_item_id, charges_available, charges_reserved from user_inventory_item
        where user_id = $1 and inventory_item_id = any($2::uuid[])`,
      [userA, [firstId, secondId]],
    );
    expect(
      new Map(
        balances.rows.map((row) => [
          row.inventory_item_id,
          [Number(row.charges_available), Number(row.charges_reserved)],
        ]),
      ),
    ).toEqual(
      new Map([
        [firstId, [9, 0]],
        [secondId, [8, 1]],
      ]),
    );
  });

  it('can switch exhausted shot-stick loadout during an active duel period', async () => {
    const firstStickId = await createInventoryItem('stick', 'One shot stick');
    const secondStickId = await createInventoryItem('stick', 'Fresh shot stick');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'shot',
              charges_per_purchase = 1,
              duel_period_cost = 0,
              effect_puck_speed_points = 10,
              effect_puck_speed_delta = 0
        where id = any($1::uuid[])`,
      [[firstStickId, secondStickId]],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 1), ($1, $3, 1)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, firstStickId, secondStickId],
    );
    const templateId = await createTemplate({
      periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 3 }],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { stick: firstStickId } });
    expect(started.statusCode).toBe(200);

    const first = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 1000 },
        claimed_result: 'goal',
      },
    });
    expect(first.statusCode).toBe(200);

    const switched = await app.inject({
      method: 'PATCH',
      url: `/duel/amateur/matches/${matchId}/loadout`,
      headers: auth(tokenA),
      payload: { loadout: { stick: secondStickId } },
    });
    expect(switched.statusCode).toBe(200);
    expect(
      switched.json().match.me.loadout.items.find((item: { kind: string }) => item.kind === 'stick')
        ?.id,
    ).toBe(secondStickId);

    const second = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 2,
        input: { tapTime: 2000 },
        claimed_result: 'goal',
      },
    });
    expect(second.statusCode).toBe(200);

    const storedShots = await pool.query<{
      shot_index: number;
      input_payload: { puckSpeedPerMs: number };
    }>(
      `select shot_index, input_payload
         from shot_session
        where amateur_duel_match_id = $1 and user_id = $2
        order by shot_index`,
      [matchId, userA],
    );
    expect(storedShots.rows.map((row) => row.input_payload.puckSpeedPerMs)).toEqual([1.4, 1.4]);

    const inventory = await pool.query<{ inventory_item_id: string; charges_available: number }>(
      `select inventory_item_id, charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = any($2::uuid[])
        order by inventory_item_id`,
      [userA, [firstStickId, secondStickId]],
    );
    expect(
      inventory.rows.map((row) => ({
        id: row.inventory_item_id,
        charges: row.charges_available,
      })),
    ).toEqual([firstStickId, secondStickId].sort().map((id) => ({ id, charges: 0 })));
  });

  it('rejects duel shots during accumulated fatigue rest after nutrition is depleted', async () => {
    const nutritionId = await createInventoryItem('nutrition', 'Tiny nutrition');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'energy_ms',
              charges_per_purchase = 1000,
              duel_period_cost = 0,
              effect_energy_baseline_speed = 0.8,
              effect_fatigue_grace_ms = 30000,
              effect_fatigue_slowdown_start_ms = 30000,
              effect_fatigue_heavy_slowdown_start_ms = 75000,
              effect_fatigue_stop_start_ms = 90000,
              effect_fatigue_stop_duration_ms = 5000,
              effect_fatigue_after_rest_ms = 45000
        where id = $1`,
      [nutritionId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 1000)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, nutritionId],
    );
    const templateId = await createTemplate();
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { nutrition: nutritionId } });
    expect(started.statusCode).toBe(200);
    await pool.query(
      `update amateur_duel_match
          set rules_snapshot = jsonb_set(
            rules_snapshot,
            '{noInventoryTiming,nutrition}',
            '{"energyBaselineSpeed":0.8,"fatigueGraceMs":30000,"fatigueSlowdownStartMs":30000,"fatigueHeavySlowdownStartMs":75000,"fatigueStopStartMs":90000,"fatigueStopDurationMs":5000,"fatigueAfterRestMs":45000}'::jsonb
          )
        where id = $1`,
      [matchId],
    );
    await pool.query(
      `update amateur_duel_participant
          set period_started_at = now() - interval '93000 milliseconds'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 93000 },
        claimed_result: 'goal',
      },
    });

    expect(shot.statusCode).toBe(409);
    expect(shot.json().error.message).toContain('player cannot shoot');
  });

  it('consumes only nutrition delta between accepted duel shots', async () => {
    const nutritionId = await createInventoryItem('nutrition', 'Delta nutrition');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'energy_ms',
              charges_per_purchase = 10000,
              duel_period_cost = 0
        where id = $1`,
      [nutritionId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10000)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, nutritionId],
    );
    const templateId = await createTemplate({
      periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 3 }],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { nutrition: nutritionId } });
    expect(started.statusCode).toBe(200);
    await pool.query(
      `update amateur_duel_participant
          set period_started_at = now() - interval '2000 milliseconds'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );

    const first = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 1,
        input: { tapTime: 2000 },
        claimed_result: 'goal',
      },
    });
    expect(first.statusCode).toBe(200);

    await pool.query(
      `update amateur_duel_participant
          set period_started_at = now() - interval '3000 milliseconds'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const second = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: {
        shot_index: 2,
        input: { tapTime: 3000 },
        claimed_result: 'goal',
      },
    });
    expect(second.statusCode).toBe(200);

    const inventory = await pool.query<{ charges_available: number }>(
      `select charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, nutritionId],
    );
    expect(inventory.rows[0]?.charges_available).toBe(6799);
    const participant = await pool.query<{ inventory_report: unknown }>(
      `select inventory_report
         from amateur_duel_participant
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    const consumed = (
      participant.rows[0]?.inventory_report as Array<{
        consumed: Array<{ id: string; charges: number }>;
      }>
    ).flatMap((report) => report.consumed);
    expect(consumed.filter((item) => item.id === nutritionId).map((item) => item.charges)).toEqual([
      3201,
    ]);
    expect(second.json().current_period_inventory.consumed).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: nutritionId, charges: 3201 })]),
    );
  });

  it('keeps the final compact report equal to the inventory debit when a shot closes the period', async () => {
    const nutritionId = await createInventoryItem('nutrition', 'Closing nutrition');
    await pool.query(
      `update admin_inventory_items
          set resource_unit = 'energy_ms',
              charges_per_purchase = 10000,
              duel_period_cost = 0
        where id = $1`,
      [nutritionId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10000)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, nutritionId],
    );
    const matchId = (
      await challenge(
        await createTemplate({
          periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1_200_000, shotsLimit: 1 }],
        }),
      )
    ).json().match.id;
    expect(
      (await acceptReadyAndStart(matchId, { loadout: { nutrition: nutritionId } })).statusCode,
    ).toBe(200);
    await pool.query(
      `update amateur_duel_participant
          set period_started_at = now() - interval '2000 milliseconds'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );

    const shot = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/shot`,
      headers: auth(tokenA),
      payload: { shot_index: 1, input: { tapTime: 2000 }, claimed_result: 'goal' },
    });

    expect(shot.statusCode).toBe(200);
    const remaining = Number(
      (
        await pool.query<{ charges_available: number }>(
          `select charges_available
             from user_inventory_item
            where user_id = $1 and inventory_item_id = $2`,
          [userA, nutritionId],
        )
      ).rows[0]?.charges_available,
    );
    const reportCharge = Number(
      shot
        .json()
        .current_period_inventory.consumed.find((item: { id: string }) => item.id === nutritionId)
        ?.charges,
    );
    expect(10_000 - remaining).toBe(reportCharge);
  });

  it('keeps inventory report cardinality and acknowledgement size bounded across 90 shots', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-14T12:00:00.000Z'));
    const stickId = await createInventoryItem('stick', 'Ninety shot stick');
    const { skates, nutrition } = await createLongPeriodLoadout();
    await pool.query(
      `update admin_inventory_items
          set duel_period_cost = 0,
              resource_unit = 'shot',
              charges_per_purchase = 100
        where id = $1`,
      [stickId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 100)
       on conflict (user_id, inventory_item_id)
       do update set charges_available = excluded.charges_available, charges_reserved = 0`,
      [userA, stickId],
    );
    const matchId = (
      await challenge(
        await createTemplate({
          periodDurationMs: 1_200_000,
          periodRules: [{ periodNumber: 1, mode: 'quota', durationMs: 1_200_000, shotsLimit: 90 }],
        }),
      )
    ).json().match.id;
    expect(
      (
        await acceptReadyAndStart(matchId, {
          loadout: { stick: stickId, skates, nutrition },
        })
      ).statusCode,
    ).toBe(200);

    const responseSizes: number[] = [];
    for (let shotIndex = 1; shotIndex <= 90; shotIndex += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      const response = await app.inject({
        method: 'POST',
        url: `/duel/amateur/matches/${matchId}/shot`,
        headers: auth(tokenA),
        payload: {
          shot_index: shotIndex,
          input: { tapTime: shotIndex * 1000 },
          claimed_result: 'goal',
        },
      });
      expect(response.statusCode, response.body).toBe(200);
      responseSizes.push(Buffer.byteLength(response.body, 'utf8'));
    }

    const stored = (
      await pool.query<{ inventory_report: Array<{ periodNumber: number; consumed: unknown[] }> }>(
        `select inventory_report
           from amateur_duel_participant
          where match_id = $1 and user_id = $2`,
        [matchId, userA],
      )
    ).rows[0]!.inventory_report;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.consumed).toHaveLength(3);
    expect(Math.max(...responseSizes)).toBeLessThan(1024);
    expect(Math.max(...responseSizes) - Math.min(...responseSizes)).toBeLessThan(96);
  });

  it('includes opponent live period shots in match state', async () => {
    const templateId = await createTemplate({ duelKind: 'express', variant: 'time_attack' });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    const started = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/period/start`,
      headers: auth(tokenB),
    });
    expect(started.statusCode).toBe(200);

    await pool.query(
      `insert into shot_session
         (user_id, mode, amateur_duel_match_id, period_number, shot_index, seed,
          input_payload, server_result, game_core_version)
       values
         ($1, 'amateur_duel', $2, 1, 1, 'opponent-live-1', '{}'::jsonb, 'goal', 1),
         ($1, 'amateur_duel', $2, 1, 2, 'opponent-live-2', '{}'::jsonb, 'save', 1)`,
      [userB, matchId],
    );

    const state = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().match.opponent.state).toBe('period_active');
    expect(state.json().match.opponent.shots_taken).toBe(2);
    expect(state.json().match.opponent.goals).toBe(1);
  });

  it('settles express tied goals by better accuracy before time', async () => {
    const templateId = await createTemplate({ duelKind: 'express', variant: 'time_attack' });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed',
              current_period = 1,
              shots_taken = case when user_id = $2 then 50 else 80 end,
              goals = 40,
              active_duration_ms = 180000,
              completed_at = now()
        where match_id = $1`,
      [matchId, userB],
    );

    const settled = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/settle`,
      headers: auth(tokenA),
    });

    expect(settled.statusCode).toBe(200);
    expect(settled.json().match.status).toBe('settled');
    expect(settled.json().match.outcome).toBe('opponent_win');
    expect(settled.json().match.winner_user_id).toBe(userB);
    expect(settled.json().match.me.result_points).toBe(0);
    expect(settled.json().match.opponent.result_points).toBe(3);
  });

  it.each(['challenge', 'tournament'] as const)(
    'charges movement and energy at the end of a %s duel period even without a final shot',
    async (source) => {
      const skatesId = await createInventoryItem('skates', `Period-end skates ${source}`);
      const nutritionId = await createInventoryItem('nutrition', `Period-end nutrition ${source}`);
      await pool.query(
        `update admin_inventory_items
            set duel_period_cost = 0,
                resource_unit = case when id = $1 then 'distance' else 'energy_ms' end
          where id = any($2::uuid[])`,
        [skatesId, [skatesId, nutritionId]],
      );
      await pool.query(
        `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
         values ($1, $2, 100), ($1, $3, 10000)`,
        [userA, skatesId, nutritionId],
      );
      const templateId = await createTemplate({
        duelKind: 'express',
        variant: 'time_attack',
        totalPeriods: 1,
        periodDurationMs: 2000,
        periodRules: [{ periodNumber: 1, mode: 'time_attack', durationMs: 2000, shotsLimit: null }],
      });
      const created = await challenge(templateId);
      const matchId = created.json().match.id;
      const started = await acceptReadyAndStart(matchId, {
        loadout: { skates: skatesId, nutrition: nutritionId },
      });
      expect(started.statusCode).toBe(200);
      await pool.query(
        `update amateur_duel_participant
            set period_started_at = now() - interval '3 seconds'
          where match_id = $1 and user_id = $2`,
        [matchId, userA],
      );
      if (source === 'tournament') {
        await pool.query(
          `update game_settings set value = 'true'::jsonb where key = 'tournaments.enabled'`,
        );
        await pool.query(`update amateur_duel_match set source = 'tournament' where id = $1`, [
          matchId,
        ]);
        await attachTournamentHierarchy(matchId, {
          slug: 'period-end-inventory',
          tournamentStatus: 'regular',
          fixtureStatus: 'active',
          segmentStatus: 'active',
        });
      }

      const reconciled = await app.inject({
        method: 'GET',
        url: `/duel/amateur/matches/${matchId}`,
        headers: auth(tokenA),
      });
      expect(reconciled.statusCode).toBe(200);
      const balances = await pool.query<{ inventory_item_id: string; charges_available: number }>(
        `select inventory_item_id, charges_available
           from user_inventory_item
          where user_id = $1 and inventory_item_id = any($2::uuid[])`,
        [userA, [skatesId, nutritionId]],
      );
      const byItem = new Map(
        balances.rows.map((row) => [row.inventory_item_id, Number(row.charges_available)]),
      );
      expect(byItem.get(skatesId)).toBeLessThan(100);
      expect(byItem.get(nutritionId)).toBeLessThan(10_000);
    },
  );

  it('closes a timed-out duel period when the snapshotted nutrition exceeds the live balance', async () => {
    const nutritionId = await createInventoryItem('nutrition', 'Stale balance nutrition');
    await pool.query(
      `update admin_inventory_items
          set duel_period_cost = 0,
              resource_unit = 'energy_ms'
        where id = $1`,
      [nutritionId],
    );
    await pool.query(
      `insert into user_inventory_item (user_id, inventory_item_id, charges_available)
       values ($1, $2, 10000)`,
      [userA, nutritionId],
    );
    const templateId = await createTemplate({
      totalPeriods: 2,
      periodDurationMs: 2000,
      breakDurationMs: 120000,
      periodRules: [
        { periodNumber: 1, mode: 'time_attack', durationMs: 2000, shotsLimit: null },
        { periodNumber: 2, mode: 'time_attack', durationMs: 2000, shotsLimit: null },
      ],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    const started = await acceptReadyAndStart(matchId, { loadout: { nutrition: nutritionId } });
    expect(started.statusCode).toBe(200);
    await pool.query(
      `update user_inventory_item
          set charges_available = 500
        where user_id = $1 and inventory_item_id = $2`,
      [userA, nutritionId],
    );
    await pool.query(
      `update amateur_duel_participant
          set period_started_at = now() - interval '3 seconds'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );

    const reconciled = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });

    expect(reconciled.statusCode).toBe(200);
    expect(reconciled.json().match.me.state).toBe('break_active');
    expect(reconciled.json().match.recent_periods[0]).toMatchObject({
      period_number: 1,
      closed_reason: 'timeout',
      duration_ms: 2000,
    });
    const inventory = await pool.query<{ charges_available: number }>(
      `select charges_available
         from user_inventory_item
        where user_id = $1 and inventory_item_id = $2`,
      [userA, nutritionId],
    );
    expect(inventory.rows[0]?.charges_available).toBe(0);
    const consumed = reconciled
      .json()
      .match.me.inventory_report.flatMap(
        (report: { consumed: Array<{ id: string; charges: number }> }) => report.consumed,
      )
      .find((item: { id: string }) => item.id === nutritionId);
    expect(consumed?.charges).toBe(500);
  });

  it('keeps the duel list readable when one match cannot be settled', async () => {
    const templateId = await createTemplate({ totalPeriods: 1 });
    const rewardRules = {
      equalExperienceTolerancePercent: 10,
      strongerWin: { coins: 0, stars: 0, tokens: 1 },
      equalWin: { coins: 0, stars: 0, tokens: 1 },
      weakerWin: { coins: 0, stars: 0, tokens: 1 },
      draw: { coins: 0, stars: 0, tokens: 1 },
      loss: { coins: 0, stars: 0, tokens: 1 },
    };
    await pool.query('update amateur_duel_template set reward_rules = $2 where id = $1', [
      templateId,
      JSON.stringify(rewardRules),
    ]);
    const healthy = await challenge(templateId);
    const healthyId = healthy.json().match.id;
    await pool.query(
      `update amateur_duel_match
          set status = 'settled', settled_at = now(), settled_reason = 'completed', outcome = 'draw'
        where id = $1`,
      [healthyId],
    );
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed', current_period = 1, completed_at = now()
        where match_id = $1`,
      [healthyId],
    );

    const broken = await challenge(templateId);
    const brokenId = broken.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${brokenId}/accept`,
      headers: auth(tokenB),
    });
    await pool.query(
      `update amateur_duel_match
          set status = 'active', rules_snapshot = jsonb_set(rules_snapshot, '{rewardRules}', $2::jsonb),
              reward_rules = $2::jsonb
        where id = $1`,
      [brokenId, JSON.stringify(rewardRules)],
    );
    await pool.query(
      `update amateur_duel_participant
          set state = 'completed', current_period = 1, completed_at = now()
        where match_id = $1`,
      [brokenId],
    );
    await pool.query(
      `insert into user_reward_token_account (user_id, balance)
       values ($1, 2147483647)
       on conflict (user_id) do update set balance = excluded.balance`,
      [userB],
    );

    const direct = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${brokenId}`,
      headers: auth(tokenA),
    });
    expect(direct.statusCode).toBe(409);
    expect(direct.json().error.code).toBe('reward_balance_capacity');

    const listed = await app.inject({
      method: 'GET',
      url: '/duel/amateur/matches',
      headers: auth(tokenA),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().matches.map((match: { id: string }) => match.id)).toEqual(
      expect.arrayContaining([healthyId, brokenId]),
    );
    const events = await app.inject({
      method: 'GET',
      url: '/duel/amateur/events',
      headers: auth(tokenA),
    });
    expect(events.statusCode).toBe(200);
    expect(events.json().events.map((match: { id: string }) => match.id)).toContain(brokenId);
    expect(
      (await pool.query('select status from amateur_duel_match where id = $1', [brokenId])).rows[0]
        ?.status,
    ).toBe('active');
  });

  it.each([
    {
      label: 'ordinary classic',
      source: 'challenge' as const,
      duelKind: 'classic' as const,
      totalPeriods: 3,
      periodRules: undefined,
    },
    {
      label: 'ordinary mix',
      source: 'challenge' as const,
      duelKind: 'express_plus' as const,
      totalPeriods: 2,
      periodRules: [
        { periodNumber: 1, mode: 'quota' as const, durationMs: 180000, shotsLimit: 30 },
        { periodNumber: 2, mode: 'time_attack' as const, durationMs: 180000, shotsLimit: null },
      ],
    },
    {
      label: 'tournament classic',
      source: 'tournament' as const,
      duelKind: 'classic' as const,
      totalPeriods: 3,
      periodRules: undefined,
    },
    {
      label: 'tournament mix',
      source: 'tournament' as const,
      duelKind: 'express_plus' as const,
      totalPeriods: 2,
      periodRules: [
        { periodNumber: 1, mode: 'quota' as const, durationMs: 180000, shotsLimit: 30 },
        { periodNumber: 2, mode: 'time_attack' as const, durationMs: 180000, shotsLimit: null },
      ],
    },
  ])('keeps a $label duel playable after a started quota period times out', async (scenario) => {
    const templateId = await createTemplate({
      duelKind: scenario.duelKind,
      totalPeriods: scenario.totalPeriods,
      periodDurationMs: 180000,
      breakDurationMs: 120000,
      ...(scenario.periodRules === undefined ? {} : { periodRules: scenario.periodRules }),
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });
    await pool.query(
      `update amateur_duel_participant
          set state = 'period_active',
              current_period = 1,
              period_started_at = now() - interval '4 minutes'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    if (scenario.source === 'tournament') {
      await pool.query(
        `update game_settings set value = 'true'::jsonb where key = 'tournaments.enabled'`,
      );
      await pool.query(`update amateur_duel_match set source = 'tournament' where id = $1`, [
        matchId,
      ]);
      await attachTournamentHierarchy(matchId, {
        slug: `timeout-${scenario.duelKind}`,
        tournamentStatus: 'regular',
        fixtureStatus: 'active',
        segmentStatus: 'active',
      });
    }

    const reconciled = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });

    expect(reconciled.statusCode).toBe(200);
    expect(reconciled.json().match.status).toBe('active');
    expect(reconciled.json().match.me.state).toBe('break_active');
    expect(reconciled.json().match.me.current_period).toBe(1);
    expect(reconciled.json().match.recent_periods[0]).toMatchObject({
      period_number: 1,
      shots_taken: 0,
      goals: 0,
      closed_reason: 'timeout',
      duration_ms: 180000,
    });
  });

  it('snapshots express plus with mixed period rules and completes time attack on timeout', async () => {
    const templateId = await createTemplate({
      duelKind: 'express_plus',
      variant: 'classic',
      totalPeriods: 2,
      periodDurationMs: 180000,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 180000, shotsLimit: 30 },
        { periodNumber: 2, mode: 'time_attack', durationMs: 180000, shotsLimit: null },
      ],
    });
    const created = await challenge(templateId);
    const matchId = created.json().match.id;
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/accept`,
      headers: auth(tokenB),
    });
    await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenA),
      payload: { loadout: {} },
    });
    const ready = await app.inject({
      method: 'POST',
      url: `/duel/amateur/matches/${matchId}/ready`,
      headers: auth(tokenB),
      payload: { loadout: {} },
    });

    expect(ready.statusCode).toBe(200);
    expect(ready.json().match.rules).toMatchObject({
      duelKind: 'express_plus',
      totalPeriods: 2,
      breakDurationMs: 120000,
      periodRules: [
        { periodNumber: 1, mode: 'quota', durationMs: 180000, shotsLimit: 30 },
        { periodNumber: 2, mode: 'time_attack', durationMs: 180000, shotsLimit: null },
      ],
    });

    await pool.query(
      `update amateur_duel_participant
          set state = 'period_active',
              current_period = 2,
              period_started_at = now() - interval '4 minutes'
        where match_id = $1 and user_id = $2`,
      [matchId, userA],
    );
    await pool.query(
      `insert into amateur_duel_period_log
         (match_id, user_id, period_number, started_at, ended_at, shots_taken, goals, duration_ms, closed_reason)
       values ($1, $2, 1, now() - interval '3 minutes', now(), 30, 11, 180000, 'quota')`,
      [matchId, userB],
    );

    const reconciled = await app.inject({
      method: 'GET',
      url: `/duel/amateur/matches/${matchId}`,
      headers: auth(tokenA),
    });
    expect(reconciled.statusCode).toBe(200);
    expect(reconciled.json().match.me.state).toBe('completed');
    expect(reconciled.json().match.recent_periods[0]).toMatchObject({
      period_number: 2,
      closed_reason: 'timeout',
      duration_ms: 180000,
    });
    expect(reconciled.json().match.opponent_recent_periods[0]).toMatchObject({
      period_number: 1,
      shots_taken: 30,
      goals: 11,
      duration_ms: 180000,
    });
  });
  it('reading a settled result does not lock either player during history loading', async () => {
    const id=await createActiveMatch(false,2);
    await pool.query("update amateur_duel_match set status='settled',settled_at=now() where id=$1",[id]);
    await pool.query("update amateur_duel_participant set state='completed',completed_at=now() where match_id=$1",[id]);
    const blocker=await pool.connect();
    const probe=await pool.connect();
    let pending:Promise<unknown>|undefined;
    try {
      await blocker.query('begin');
      const pid=(await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query('lock table currency_ledger in access exclusive mode');
      pending=Promise.resolve(app.inject({url:`/duel/amateur/matches/${id}`,headers:auth(tokenA)}));
      await waitForBlockedWriter(pool,pid,/currency_ledger/i);
      await probe.query('begin');
      await probe.query('select id from users where id=any($1::uuid[]) order by id for update nowait',[[userA,userB]]);
    } finally {
      await probe.query('rollback');probe.release();
      await blocker.query('rollback');blocker.release();await pending;
    }
  });

  it('attributes a slow duel shot to its gameplay lock and keeps the shot result', async () => {
    const id = await createActiveMatch(true);
    const blocker = await pool.connect();
    const logs: unknown[][] = [];
    timingLogCapture = logs;
    let pending: ReturnType<typeof app.inject> | undefined;
    try {
      await blocker.query('begin');
      const pid = (await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
      await blocker.query("select pg_advisory_xact_lock(hashtext('gameplay:' || $1))", [userA]);
      pending = app.inject({method: 'POST', url: `/duel/amateur/matches/${id}/shot`,
        headers: auth(tokenA), payload: {shot_index: 1, input: {tapTime: 1000}, claimed_result: 'goal'}});
      // Start the injection before waiting for the database lock.
      const responsePromise = Promise.resolve(pending);
      await waitForBlockedWriter(pool, pid, /pg_advisory_xact_lock/);
      await new Promise(resolve => setTimeout(resolve, 1100));
      await blocker.query('rollback');
      const response = await responsePromise;
      expect(response.statusCode, response.body).toBe(200);
      const entry = logs.find(([fields]) => (fields as {operation?: string})?.operation === 'amateur_duel_shot');
      expect(entry, 'slow shot must expose its stage timings').toBeDefined();
      const fields = entry![0] as {phasesMs: Record<string, number>; totalMs: number};
      expect(fields).toMatchObject({matchId: id, userId: userA, shotIndex: 1, statusCode: 200});
      expect(fields.phasesMs.gameplay_lock).toBeGreaterThanOrEqual(1000);
      for (const phase of ['pool_wait', 'transaction_begin', 'match_lock', 'simulation', 'shot_write', 'response_build', 'commit', 'publish', 'response']) {
        expect(fields.phasesMs[phase], phase).toBeGreaterThanOrEqual(0);
      }
      expect(JSON.stringify(entry)).not.toContain(tokenA);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      if (pending) await pending;
      timingLogCapture = undefined;
    }
  });

  it('both players can shoot while achievement storage is blocked', async () => {
    const id = await createActiveMatch(true, 2);
    expect((await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/period/start`,headers:auth(tokenB)})).statusCode).toBe(200);
    const blocker = await pool.connect();
    const responses: number[] = [];
    let pending: Promise<unknown>[] = [];
    try {
      await blocker.query('begin');
      await blocker.query('lock table user_achievement_stages in access exclusive mode');
      pending = [tokenA,tokenB].map(token => Promise.resolve(app.inject({method:'POST',url:`/duel/amateur/matches/${id}/shot`,headers:auth(token),payload:{shot_index:1,input:{tapTime:1000},claimed_result:'goal'}})).then(response => responses.push(response.statusCode)));
      await Promise.race([Promise.all(pending),new Promise(resolve=>setTimeout(resolve,1500))]);
      expect(responses).toEqual([200,200]);
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await Promise.all(pending);
    }
  });

  it('queues the same shot index once per opponent, including a retry before settlement', async () => {
    const id = await createActiveMatch(true, 2);
    const url = '/duel/amateur/matches/' + id;
    const start = await app.inject({ method: 'POST', url: url + '/period/start', headers: auth(tokenB) });
    expect(start.statusCode).toBe(200);
    const shoot = (token: string) => app.inject({
      method: 'POST', url: url + '/shot', headers: auth(token),
      payload: { shot_index: 1, input: { tapTime: 1000 }, claimed_result: 'miss' },
    });
    const shots = await Promise.all([shoot(tokenA), shoot(tokenB)]);
    expect(shots.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await shoot(tokenA)).statusCode).toBe(409);
    const pending = await pool.query(
      'select user_id, payload from duel_shot_progress where match_id=$1', [id],
    );
    expect(pending.rows.map(row => row.user_id).sort()).toEqual([userA, userB].sort());
    for (const [index, user] of [userA, userB].entries()) {
      expect(pending.rows.find(row => row.user_id === user).payload).toMatchObject({
        lifetimeShots: 1, goal: shots[index]!.json().server_result === 'goal',
      });
    }
    // Both players have finished the one-shot period, so each batch can run.
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(false);
  });

  it('persists progress until both players stop and retries it atomically', async () => {
    const id=await createActiveMatch(true,2);
    expect((await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/period/start`,headers:auth(tokenB)})).statusCode).toBe(200);
    const shot=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/shot`,headers:auth(tokenA),payload:{shot_index:1,input:{tapTime:1000},claimed_result:'goal'}});
    expect(shot.statusCode,shot.body).toBe(200);
    expect(await drainDuelShotProgress(pool)).toBe(false);
    expect((await pool.query('select count(*)::int as count from duel_shot_progress')).rows[0].count).toBe(1);
    await pool.query("update amateur_duel_match set starts_at=now()-interval '1 hour', ends_at=now()-interval '1 second' where id=$1",[id]);
    const blocker=await pool.connect();
    try {
      await blocker.query('begin');
      await blocker.query('lock table user_achievement_stages in access exclusive mode');
      await expect(drainDuelShotProgress(pool)).rejects.toThrow();
    } finally {await blocker.query('rollback');blocker.release();}
    expect((await pool.query('select count(*)::int as count from duel_shot_progress')).rows[0].count).toBe(1);
    await pool.query('update duel_shot_progress set retry_at=now()');
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(false);
    expect((await pool.query('select count(*)::int as count from duel_shot_progress')).rows[0].count).toBe(0);
    expect((await pool.query('select lifetime_shots_total from users where id=$1',[userA])).rows[0].lifetime_shots_total).toBe(1);
  });

  it('credits deferred goals and activity when settlement opens the first stages before the worker', async () => {
    const id = await createActiveMatch(false, 2);
    const shotAt = new Date(Date.now() - 3000);
    const settledAt = new Date(shotAt.getTime() + 2000);
    const goal = {
      eventKey: 'deferred:' + id, matchId: id, userId: userA, occurredAt: shotAt,
      progress: { lifetimeShots: 6000, lifetimeGoals: 5000, level: 2, goal: true },
    };
    const client = await pool.connect();
    try {
      await enqueueDuelShotProgress(client, goal);
      await enqueueDuelShotProgress(client, {
        ...goal, eventKey: goal.eventKey + ':miss', occurredAt: new Date(shotAt.getTime() + 1000),
        progress: { ...goal.progress, lifetimeShots: 6001, goal: false },
      });
      // Simulate the synchronous settlement opening the catalogue before deferred work.
      await openFirstAchievementStages(client, userA, settledAt);
    } finally {
      client.release();
    }
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(false);
    const stages = await pool.query(
      `select achievement_id, opened_at, completed_at, progress from user_achievement_stages
         where user_id=$1 and stage_number=1 and achievement_id in ('career-goals','career-streak','ice-hand')`,
      [userA],
    );
    expect(stages.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ achievement_id: 'career-goals', opened_at: shotAt,
        completed_at: shotAt, progress: { total: 5000 } }),
      expect.objectContaining({ achievement_id: 'career-streak', opened_at: shotAt,
        progress: { days: expect.any(Number) } }),
      expect.objectContaining({ achievement_id: 'ice-hand', opened_at: settledAt }),
    ]));
    const receipts = await pool.query(
      'select event_key from achievement_stage_events where user_id=$1 and achievement_id=$2',
      [userA, 'career-goals'],
    );
    expect(receipts.rows).toEqual([{ event_key: goal.eventKey }]);
  });

  it('processes a saved batch once and preserves goals when the last shot missed', async () => {
    const id=await createActiveMatch(false,2);
    await pool.query('update users set lifetime_shots_total=3,lifetime_goals_total=2 where id=$1',[userA]);
    const client=await pool.connect();
    const at=Date.now();
    try {
      await client.query('begin');
      for(const n of [1,2,3]) await enqueueDuelShotProgress(client,{
        eventKey:`batch:${id}:${n}`,matchId:id,userId:userA,occurredAt:new Date(at+n),
        progress:{lifetimeShots:n,lifetimeGoals:Math.min(n,2),level:2,goal:n<3},
      });
      await client.query('commit');
    } finally {client.release();}
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(false);
    expect((await pool.query('select count(*)::int as count from duel_shot_progress')).rows[0].count).toBe(0);
    const progress=await pool.query("select progress->>'total' as total from user_achievement_stages where user_id=$1 and achievement_id='career-goals' and stage_number=1",[userA]);
    expect(progress.rows[0]?.total).toBe('2');
    expect((await pool.query('select lifetime_shots_total from users where id=$1',[userA])).rows[0].lifetime_shots_total).toBe(3);
  });

  it('training activity completion can use its partial shot index', async () => {
    const definition=(await pool.query("select pg_get_functiondef('social_capture_result'::regproc) as source")).rows[0].source as string;
    const predicate=definition.match(/into total,goals from shot_session where ([^;]+);/)?.[1];
    expect(predicate).toBeDefined();
    const client=await pool.connect();
    try {
      await client.query('begin');
      await client.query('create temp table activity_shot_probe(mode text,training_session_id uuid,shot_index int,server_result text) on commit drop');
      const index=(await client.query("select pg_get_indexdef('shot_session_training_idx'::regclass) as definition")).rows[0].definition as string;
      await client.query(index.replace('shot_session_training_idx','activity_probe_training_idx').replace('public.shot_session','activity_shot_probe'));
      await client.query("insert into activity_shot_probe select 'training',md5(n::text)::uuid,n,'goal' from generate_series(1,10000) n");
      await client.query('analyze activity_shot_probe');
      const where=predicate!.replace("(r->>'id')::uuid", "'00000000-0000-4000-8000-000000000001'::uuid");
      const plan=await client.query(`explain (format json) select count(*),count(*) filter(where server_result='goal') from activity_shot_probe where ${where}`);
      expect(JSON.stringify(plan.rows)).toContain('activity_probe_training_idx');
    } finally {await client.query('rollback');client.release();}
  });

  it('suspension migration releases existing fight pauses and preserves playing time', async () => {
    const id=await createActiveMatch(true,2);
    const before=(await pool.query('select ends_at from amateur_duel_match where id=$1',[id])).rows[0].ends_at as Date;
    await pool.query("update amateur_duel_match set fight_paused_at=now()-interval '5 seconds' where id=$1",[id]);
    await pool.query("update amateur_duel_participant set period_paused_at=now()-interval '5 seconds',recovery_until=now()+interval '10 seconds',fight_aid_until=now()+interval '10 seconds' where match_id=$1",[id]);
    await pool.query(`insert into amateur_duel_fight(match_id,initiator_user_id,request_id,status,offered_at,response_deadline_at,rules)
      values($1,$2,$3,'fighting',now()-interval '5 seconds',now(),'{}')`,[id,userA,randomUUID()]);
    await pool.query(await readFile(path.join(MIGRATIONS_DIR,'259_suspend_duel_fights.sql'),'utf8'));
    const match=(await pool.query('select ends_at,fight_paused_at from amateur_duel_match where id=$1',[id])).rows[0];
    expect(match.fight_paused_at).toBeNull();
    expect(match.ends_at.getTime()-before.getTime()).toBeGreaterThanOrEqual(5000);
    const participants=(await pool.query('select period_paused_ms,period_paused_at,recovery_until,fight_aid_until from amateur_duel_participant where match_id=$1',[id])).rows;
    for(const player of participants) {
      expect(player.period_paused_ms).toBeGreaterThanOrEqual(5000);
      expect(player.period_paused_at).toBeNull();
      expect(player.recovery_until).toBeNull();
      expect(player.fight_aid_until).toBeNull();
    }
    expect((await pool.query('select status from amateur_duel_fight where match_id=$1',[id])).rows[0].status).toBe('cancelled');
    const shot=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/shot`,headers:auth(tokenA),payload:{shot_index:1,input:{tapTime:0},claimed_result:'goal'}});
    expect(shot.statusCode,shot.body).toBe(200);
  });

  it('disabled duel fights expose no challenge or socket routes even with the old setting enabled', async () => {
    const id = await createActiveMatch(true);
    await pool.query("insert into game_settings(key,value,label,description) values('duels.fights.enabled','true'::jsonb,'Fight test','Test') on conflict(key) do update set value=excluded.value");
    const response = await app.inject({method: 'POST', url: `/duel/amateur/matches/${id}/fight/challenge`, headers: auth(tokenA), payload: {requestId: randomUUID()}});
    expect(response.statusCode).toBe(404);
    expect(app.hasRoute({method: 'GET', url: '/duel/amateur/matches/:matchId/ws'})).toBe(false);
  });

  // Dormant feature coverage retained for deliberate re-enablement.
  describe.skip('ordinary duel fight challenge', () => {
    async function preparedFightMatch(totalPeriods = 1) {
      const id = await createActiveMatch(true,totalPeriods);
      const started = await app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/period/start`, headers: auth(tokenB) });
      expect(started.statusCode).toBe(200);
      await pool.query("insert into game_settings(key,value,label,description) values('duels.fights.enabled','true'::jsonb,'Fight test','Test-only setting') on conflict(key) do update set value=excluded.value");
      await pool.query("update amateur_duel_participant set period_started_at=now()-interval '31 seconds' where match_id=$1", [id]);
      await pool.query("insert into amateur_duel_fight_presence(match_id,user_id,connection_id,expires_at) values ($1,$2,gen_random_uuid(),now()+interval '1 minute'),($1,$3,gen_random_uuid(),now()+interval '1 minute')", [id,userA,userB]);
      return id;
    }
    function fightChallenge(id: string, token=tokenA, requestId='00000000-0000-4000-8000-000000000001') {
      return app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/fight/challenge`, headers: auth(token), payload: { requestId } });
    }
    it('fight allows a caller in the middle of a period when both players are on ice', async () => {
      const id = await preparedFightMatch();
      await pool.query("update amateur_duel_participant set period_started_at=now()-interval '60 seconds' where match_id=$1 and user_id=$2", [id,userA]);
      const response = await fightChallenge(id);
      expect(response.statusCode).toBe(200);
      expect(response.json().fight.status).toBe('offered');
    });
    it('fight rejects opponent not on ice and does not consume an attempt', async () => {
      const id = await preparedFightMatch();
      await pool.query("update amateur_duel_participant set state='completed',period_started_at=null where match_id=$1 and user_id=$2", [id,userB]);
      const response = await fightChallenge(id);
      expect(response.statusCode).toBe(409);
      expect(response.json().error.details?.reason).toBe('opponent_unavailable');
    });
    it('fight creates one offer without pausing hockey for concurrent callers', async () => {
      const id = await preparedFightMatch();
      const [a,b] = await Promise.all([fightChallenge(id),fightChallenge(id,tokenB)]);
      expect(a.statusCode,JSON.stringify(a.json().error)).toBe(200); expect(b.statusCode,JSON.stringify(b.json().error)).toBe(200);
      expect(a.json().fight.id).toBe(b.json().fight.id);
      const { rows } = await pool.query('select fight_paused_at from amateur_duel_match where id=$1',[id]);
      expect(rows[0].fight_paused_at).toBeNull();
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight where match_id=$1',[id])).rows[0].n).toBe(1);
    });
    it('fight permits hockey shots during an offer and pauses only on acceptance', async () => {
      const id = await preparedFightMatch();
      await pool.query("update amateur_duel_match set rules_snapshot=jsonb_set(jsonb_set(rules_snapshot, '{shotsPerPeriod}', '30'::jsonb), '{periodRules,0,shotsLimit}', '30'::jsonb) where id=$1", [id]);
      // Stay before both equipped-skates and fallback stumble windows.
      await pool.query("update amateur_duel_participant set period_started_at=now()-interval '2 seconds' where match_id=$1", [id]);
      const before = (await pool.query('select ends_at from amateur_duel_match where id=$1', [id])).rows[0].ends_at;
      const c = await fightChallenge(id);
      expect(c.statusCode).toBe(200);
      expect(c.json().match.fight_paused_at).toBeNull();
      // Keep this storage-heavy scenario separate from the deadline expiry test.
      await pool.query("update amateur_duel_fight set response_deadline_at=now()+interval '30 seconds' where match_id=$1", [id]);
      for (const [token, userId] of [[tokenA, userA], [tokenB, userB]]) {
        const started = (await pool.query('select period_started_at from amateur_duel_participant where match_id=$1 and user_id=$2', [id, userId])).rows[0].period_started_at;
        const tapTime = Date.now() - started.getTime();
        const shot = await app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/shot`, headers: auth(token), payload: { shot_index: 1, input: { tapTime }, claimed_result: 'goal' } });
        expect(shot.statusCode, JSON.stringify(shot.json().error)).toBe(200);
      }
      const accepted = await app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/fight/respond`, headers: auth(tokenB), payload: { fightId: c.json().fight.id, requestId: '00000000-0000-4000-8000-000000000002', decision: 'accept' } });
      expect(accepted.statusCode, JSON.stringify(accepted.json().error)).toBe(200);
      expect(accepted.json().match.fight_paused_at).not.toBeNull();
      const rows = (await pool.query('select period_paused_at from amateur_duel_participant where match_id=$1', [id])).rows;
      expect(rows.every(p => p.period_paused_at !== null)).toBe(true);
      expect((await pool.query('select ends_at from amateur_duel_match where id=$1', [id])).rows[0].ends_at).toEqual(before);
      const blocked = await app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/shot`, headers: auth(tokenA), payload: { shot_index: 2, input: { tapTime: 2000 }, claimed_result: 'goal' } });
      expect(blocked.statusCode).toBe(409);
    });
    it('fight cannot be accepted after a participant leaves the active period', async () => {
      const id = await preparedFightMatch();
      const c = await fightChallenge(id);
      await pool.query("update amateur_duel_participant set state='break_active' where match_id=$1 and user_id=$2", [id, userA]);
      const accepted = await app.inject({ method: 'POST', url: `/duel/amateur/matches/${id}/fight/respond`, headers: auth(tokenB), payload: { fightId: c.json().fight.id, requestId: '00000000-0000-4000-8000-000000000002', decision: 'accept' } });
      expect(accepted.statusCode).toBe(409);
      expect((await pool.query('select fight_paused_at from amateur_duel_match where id=$1', [id])).rows[0].fight_paused_at).toBeNull();
    });
    it('fight decline consumes the attempt, grants no rewards and resumes with two second recovery', async () => {
      const id = await preparedFightMatch();
      const challenge = await fightChallenge(id); expect(challenge.statusCode,JSON.stringify(challenge.json().error)).toBe(200);
      const response = await app.inject({ method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:challenge.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'decline'} });
      expect(response.statusCode).toBe(200); expect(response.json().fight.status).toBe('declined');
      const { rows } = await pool.query('select user_id,period_paused_at,recovery_until from amateur_duel_participant where match_id=$1',[id]);
      expect(rows.every(p => p.period_paused_at === null)).toBe(true);
      const recovery = rows.find(p=>p.user_id===userB).recovery_until.getTime();
      expect(recovery-Date.now()).toBeGreaterThan(1500); expect(recovery-Date.now()).toBeLessThanOrEqual(2000);
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward')).rows[0].n).toBe(0);
      const second = await fightChallenge(id,tokenA,'00000000-0000-4000-8000-000000000003');
      expect(second.statusCode).toBe(200);
    });
    it('fight allows three challenges each and deduplicates any previous request', async () => {
      const id = await preparedFightMatch();
      const requests = [randomUUID(), randomUUID(), randomUUID()];
      const ids: string[] = [];
      for (const request of requests) {
        const challenge = await fightChallenge(id, tokenA, request);
        expect(challenge.statusCode, JSON.stringify(challenge.json().error)).toBe(200);
        ids.push(challenge.json().fight.id);
        // Completed fights still consume a call; no decline counters in this scenario.
        await pool.query("update amateur_duel_fight set status='cancelled',resolved_at=now(),reason='system_interruption' where id=$1", [challenge.json().fight.id]);
      }
      const state = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(state.json().match.fight_availability.reason).toBe('attempt_used');
      const fourth = await fightChallenge(id, tokenA, randomUUID());
      expect(fourth.statusCode).toBe(409);
      expect(fourth.json().error.details.reason).toBe('attempt_used');
      for (const [index, request] of requests.entries()) {
        const retry = await fightChallenge(id, tokenA, request);
        expect(retry.statusCode).toBe(200);
        expect(retry.json().fight.id).toBe(ids[index]);
      }
      for (let call = 0; call < 3; call++) {
        const opposite = await fightChallenge(id, tokenB, randomUUID());
        expect(opposite.statusCode).toBe(200);
        expect(opposite.json().fight.forced).toBe(false);
        expect(opposite.json().match.fight_availability.remainingCalls).toBe(2-call);
        await pool.query("update amateur_duel_fight set status='cancelled',resolved_at=now(),reason='system_interruption' where id=$1", [opposite.json().fight.id]);
      }
      expect((await fightChallenge(id, tokenB, randomUUID())).statusCode).toBe(409);
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight where match_id=$1', [id])).rows[0].n).toBe(6);
    });
    it('fight counts explicit and timeout refusals then starts a forced offer at the deadline', async () => {
      const id = await preparedFightMatch();
      const first = await fightChallenge(id, tokenA, randomUUID());
      expect(first.statusCode).toBe(200);
      const decline = await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:first.json().fight.id,requestId:randomUUID(),decision:'decline'}});
      expect(decline.statusCode).toBe(200);
      const second = await fightChallenge(id, tokenA, randomUUID());
      expect(second.statusCode).toBe(200);
      await pool.query("update amateur_duel_fight set response_deadline_at=now()-interval '1 second' where id=$1", [second.json().fight.id]);
      const expired = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(expired.json().fight.status).toBe('declined');
      const third = await fightChallenge(id, tokenA, randomUUID());
      expect(third.statusCode, JSON.stringify(third.json().error)).toBe(200);
      expect(third.json().fight.forced).toBe(true);
      expect(third.json().fight.status).toBe('offered');
      expect(third.json().match.fight_paused_at).toBeNull();
      expect(Date.parse(third.json().fight.response_deadline_at)-Date.parse(third.json().fight.offered_at)).toBe(10000);
      const denied = await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:third.json().fight.id,requestId:randomUUID(),decision:'decline'}});
      expect(denied.statusCode).toBe(409);
      expect(denied.json().error.details.reason).toBe('forced_fight');
      await pool.query("update amateur_duel_fight set response_deadline_at=now()-interval '1 second' where id=$1", [third.json().fight.id]);
      const started = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(started.statusCode).toBe(200);
      expect(started.json().fight.status).toBe('starting');
      expect(started.json().fight.engine_state.hp).toEqual([5,5]);
      expect(started.json().match.fight_paused_at).not.toBeNull();
      const repeated = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(repeated.json().fight.starts_at).toBe(started.json().fight.starts_at);
    });

    it('fight accepts a forced invitation before the countdown ends', async () => {
      const id = await preparedFightMatch();
      const c = await fightChallenge(id);
      expect(c.statusCode).toBe(200);
      await pool.query('update amateur_duel_fight set forced=true where id=$1', [c.json().fight.id]);
      const response = await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:randomUUID(),decision:'accept'}});
      expect(response.statusCode).toBe(200);
      expect(response.json().fight.status).toBe('starting');
      expect(response.json().match.fight_paused_at).not.toBeNull();
    });
    it('fight cancels a forced invitation when active time no longer overlaps', async () => {
      const id = await preparedFightMatch(2);
      const c = await fightChallenge(id);
      expect(c.statusCode).toBe(200);
      await pool.query("update amateur_duel_fight set forced=true,response_deadline_at=now()-interval '1 second' where id=$1", [c.json().fight.id]);
      await pool.query("update amateur_duel_participant set state='break_active',break_started_at=now() where match_id=$1 and user_id=$2", [id, userB]);
      const state = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(state.statusCode).toBe(200);
      expect(state.json().fight.status).toBe('cancelled');
      expect(state.json().match.fight_paused_at).toBeNull();
      expect(state.json().match.fight_availability.remainingCalls).toBe(2);
    });

    async function resolvedAidMatch(remainingMs = 149000) {
      const id = await preparedFightMatch(2);
      const c = await fightChallenge(id);
      const accepted = await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:randomUUID(),decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const pausedAt = new Date(Date.now()-20000);
      const resultAt = new Date(Date.now()-3000);
      await pool.query('update amateur_duel_match set fight_paused_at=$2 where id=$1', [id, pausedAt]);
      await pool.query("update amateur_duel_participant set period_paused_at=$2,period_started_at=$2::timestamptz-($3::int*interval '1 millisecond') where match_id=$1", [id,pausedAt,1200000-remainingMs]);
      await pool.query("update amateur_duel_fight set status='resolved',winner_user_id=$2,resolved_at=$3 where id=$1", [c.json().fight.id,userA,resultAt]);
      return {id,pausedAt,resultAt};
    }
    it('fight replaces loser ice recovery with ten seconds of assistance while winner plays', async () => {
      const {id,resultAt} = await resolvedAidMatch();
      const state = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(state.statusCode).toBe(200);
      const match = state.json().match;
      expect(match.fight_paused_at).toBeNull();
      expect(match.me.recovery_until).toBeNull();
      expect(Date.parse(match.me.fight_aid_until)-resultAt.getTime()).toBe(12700);
      expect(match.me.clock.running).toBe(false);
      expect(match.me.clock.remainingMs).toBe(149000);
      expect(match.opponent.fight_aid_until).toBeNull();
      expect(match.opponent.clock.running).toBe(true);
      const denied = await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/shot`,headers:auth(tokenB),payload:{shot_index:1,input:{tapTime:31000},claimed_result:'goal'}});
      expect(denied.statusCode).toBe(409);
      const winner = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(winner.json().match.me.clock.running).toBe(true);
      const retry = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(retry.json().match.me.fight_aid_until).toBe(match.me.fight_aid_until);
    });
    it('fight preserves the last three seconds of the loser period throughout assistance', async () => {
      const {id} = await resolvedAidMatch(3000);
      const first = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(first.statusCode).toBe(200);
      const second = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(second.json().match.me.state).toBe('period_active');
      expect(second.json().match.me.clock.remainingMs).toBe(3000);
      expect(second.json().match.me.clock.running).toBe(false);
    });
    it('fight ends assistance at its deadline on reconnect without adding another ten seconds', async () => {
      const {id,pausedAt} = await resolvedAidMatch();
      const resultAt = new Date(Date.now()-14000);
      await pool.query('update amateur_duel_fight set resolved_at=$2 where match_id=$1', [id,resultAt]);
      const state = await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(state.statusCode).toBe(200);
      expect(state.json().match.me.fight_aid_until).toBeNull();
      expect(state.json().match.me.clock.running).toBe(true);
      const participants = (await pool.query('select user_id,period_paused_ms,period_paused_at,recovery_until from amateur_duel_participant where match_id=$1',[id])).rows;
      expect(participants.find(p=>p.user_id===userB).period_paused_ms).toBe(resultAt.getTime()+12700-pausedAt.getTime());
      expect(participants.find(p=>p.user_id===userA).period_paused_ms).toBe(resultAt.getTime()+2700-pausedAt.getTime());
      expect(participants.every(p=>p.period_paused_at===null&&p.recovery_until===null)).toBe(true);
    });

    it('fight acceptance creates a shared future start and five HP', async () => {
      const id = await preparedFightMatch(); const challenge = await fightChallenge(id);
      expect(challenge.statusCode,JSON.stringify(challenge.json().error)).toBe(200);
      const response=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:challenge.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      expect(response.statusCode).toBe(200); expect(response.json().fight.status).toBe('starting');
      expect(response.json().fight.engine_state.hp).toEqual([5,5]);
      expect(Date.parse(response.json().fight.starts_at)-Date.now()).toBeGreaterThan(500);
    });

    it('fight auto refusal at the response deadline resumes the duel without rewards', async()=>{
      const id=await preparedFightMatch(); const challenge=await fightChallenge(id); expect(challenge.statusCode).toBe(200);
      await pool.query("update amateur_duel_fight set response_deadline_at=now()-interval '1 second' where match_id=$1",[id]);
      const state=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(state.statusCode).toBe(200); expect(state.json().fight.status).toBe('declined');
      expect((await pool.query('select fight_paused_at from amateur_duel_match where id=$1',[id])).rows[0].fight_paused_at).toBeNull();
    });
    it('fight recovery is cleared when a rested player starts the next period', async () => {
      const id = await preparedFightMatch(2);
      await pool.query("update amateur_duel_participant set state='accepted',current_period=1,period_started_at=null,ready_at=now(),recovery_until=now()+interval '5 seconds' where match_id=$1 and user_id=$2", [id,userA]);
      const started = await app.inject({ method:'POST',url:`/duel/amateur/matches/${id}/period/start`,headers:auth(tokenA) });
      expect(started.statusCode,JSON.stringify(started.json().error)).toBe(200);
      expect(started.json().match.me.current_period).toBe(2);
      expect(started.json().match.me.recovery_until).toBeNull();
      expect((await pool.query('select recovery_until from amateur_duel_participant where match_id=$1 and user_id=$2',[id,userA])).rows[0].recovery_until).toBeNull();
    });

    it('fight preserves each player challenge allowance and returns both rewards', async () => {
      const id=await preparedFightMatch();
      const first=await fightChallenge(id); expect(first.statusCode).toBe(200);
      async function finish(fightId:string,token:string) {
        const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(token),payload:{fightId,requestId:randomUUID(),decision:'accept'}});
        expect(accepted.statusCode,JSON.stringify(accepted.json().error)).toBe(200);
        const engine=accepted.json().fight.engine_state;
        engine.hp=[2,1]; if(engine.responsive)engine.responsive.initialHp=[2,1]; engine.phaseStartedAtMs=Date.now()-16000; engine.deadlineMs=Date.now()-1000; engine.finalizedThroughMs=engine.phaseStartedAtMs-1;
        await pool.query("update amateur_duel_fight set status='fighting',starts_at=now()-interval '16 seconds',engine_state=$2 where id=$1",[fightId,JSON.stringify(engine)]);
        const state=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(state.json().fight.status).toBe('resolved');
        await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where id=$1",[fightId]);
        await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        await pool.query("update amateur_duel_participant set fight_aid_until=now()-interval '1 millisecond' where match_id=$1 and fight_aid_until is not null",[id]);
        await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      }
      await finish(first.json().fight.id,tokenB);
      const bState=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenB)});
      expect(bState.json().match.fight_availability.allowed,JSON.stringify({availability:bState.json().match.fight_availability,me:bState.json().match.me.clock,opponent:bState.json().match.opponent.clock})).toBe(true);
      const aState=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(aState.json().match.fight_availability.allowed).toBe(true);
      const second=await fightChallenge(id,tokenB,randomUUID()); expect(second.statusCode).toBe(200);
      expect(second.json().fight.id).not.toBe(first.json().fight.id);
      const retry=await fightChallenge(id); expect(retry.json().fight.id).toBe(first.json().fight.id);
      const stale=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:first.json().fight.id,requestId:randomUUID(),decision:'accept'}});
      expect(stale.statusCode).toBe(409);
      await finish(second.json().fight.id,tokenA);
      const final=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(final.json().match.fight_rewards).toHaveLength(2);
      expect(final.json().match.fight_availability.allowed).toBe(true);
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward')).rows[0].n).toBe(4);
      expect((await pool.query("select count(*)::int as n from currency_ledger where reason='duel_fight_reward' and duel_match_id=$1",[id])).rows[0].n).toBe(4);
    });

    it('fight worker does not continuously revisit an old result during the next fight', async()=>{
      const id=await preparedFightMatch();const first=await fightChallenge(id);
      await pool.query("update amateur_duel_fight set status='resolved',winner_user_id=$2,resolved_at=now()-interval '5 seconds' where id=$1",[first.json().fight.id,userA]);
      const offer=await fightChallenge(id,tokenB,'00000000-0000-4000-8000-000000000003');
      expect(offer.statusCode).toBe(200);
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenA),payload:{fightId:offer.json().fight.id,requestId:'00000000-0000-4000-8000-000000000004',decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const engine=accepted.json().fight.engine_state;engine.phaseStartedAtMs=Date.now()+30000;engine.deadlineMs=engine.phaseStartedAtMs+20000;engine.finalizedThroughMs=engine.phaseStartedAtMs-1;
      await pool.query("update amateur_duel_fight set starts_at=now()+interval '30 seconds',engine_state=$2 where id=$1",[offer.json().fight.id,JSON.stringify(engine)]);
      const prepare=vi.fn(async(client:PoolClient)=>{
        const match=(await client.query('select status,fight_paused_at,ends_at from amateur_duel_match where id=$1 for update',[id])).rows[0];
        return {id,source:'challenge',status:match.status,paused:match.fight_paused_at!==null,endsAtMs:match.ends_at.getTime(),nowMs:Date.now(),canExtend:true,
          participants:[userA,userB].map(userId=>({userId,state:'period_active',totalActiveMs:31000,periodElapsedMs:31000,remainingMs:149000,running:true}))};
      });
      const stop=startFightWorker(app,{prepare,snapshot:async()=>null,transact:async work=>{
        const client=await pool.connect();try{await client.query('begin');const result=await work(client);await client.query('commit');return result;}
        catch(error){await client.query('rollback');throw error;}finally{client.release();}
      }});
      try{await new Promise(resolve=>setTimeout(resolve,300));}finally{await stop();}
      expect(prepare).toHaveBeenCalledTimes(1);
    });

    it('fight rewards each participant once and only the winner gets a star', async()=>{
      const id=await preparedFightMatch(); const c=await fightChallenge(id); expect(c.statusCode).toBe(200);
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const engine=accepted.json().fight.engine_state; engine.hp=[2,1]; if(engine.responsive)engine.responsive.initialHp=[2,1]; engine.phaseStartedAtMs=Date.now()-16000; engine.deadlineMs=Date.now()-1000; engine.finalizedThroughMs=engine.phaseStartedAtMs-1;
      await pool.query("update amateur_duel_fight set status='fighting',starts_at=now()-interval '16 seconds',engine_state=$2 where match_id=$1",[id,JSON.stringify(engine)]);
      const before=(await pool.query('select id,xp,experience from users where id=any($1::uuid[]) order by id',[[userA,userB]])).rows;
      for(let i=0;i<2;i++) {
        const state=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(state.statusCode).toBe(200); expect(state.json().fight.winner_user_id).toBe(userA);
        expect(state.json().match.fight_paused_at).not.toBeNull();
      }
      const after=(await pool.query('select id,xp,experience from users where id=any($1::uuid[]) order by id',[[userA,userB]])).rows;
      for(let i=0;i<2;i++) { expect(after[i].experience-before[i].experience).toBe(1); expect(after[i].xp-before[i].xp).toBe(after[i].id===userA?1:0); }
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward')).rows[0].n).toBe(2);
      await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where match_id=$1", [id]);
      await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      const loser=(await pool.query('select recovery_until,period_paused_at,fight_aid_until from amateur_duel_participant where match_id=$1 and user_id=$2',[id,userB])).rows[0];
      expect(loser.period_paused_at).not.toBeNull();expect(loser.recovery_until).toBeNull();
      expect(loser.fight_aid_until.getTime()-Date.now()).toBeGreaterThan(9000);
    });

    it('fight keeps the result paused then resumes the winner and starts medical assistance once', async () => {
      const id=await preparedFightMatch(); const c=await fightChallenge(id);
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const engine=accepted.json().fight.engine_state;
      engine.hp=[2,0];engine.status='resolved';engine.winner=0;
      await pool.query("update amateur_duel_fight set status='resolved',winner_user_id=$2,engine_state=$3,resolved_at=now() where match_id=$1", [id,userA,JSON.stringify(engine)]);
      const getState=()=>app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      const held=await getState();
      expect(held.statusCode).toBe(200);
      expect(held.json().match.fight_paused_at).not.toBeNull();
      await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where match_id=$1", [id]);
      const stopWorker = startFightWorker(app, {
        transact: async work => {
          const client = await pool.connect();
          try { await client.query('begin'); const value=await work(client); await client.query('commit'); return value; }
          catch (error) { await client.query('rollback'); throw error; }
          finally { client.release(); }
        },
        prepare: async client => {
          const match=(await client.query('select status,fight_paused_at,ends_at from amateur_duel_match where id=$1 for update',[id])).rows[0];
          return { id, source:'challenge',status:match.status,paused:match.fight_paused_at!==null,
            endsAtMs:match.ends_at.getTime(),nowMs:Date.now(),canExtend:true,
            participants:[{userId:userA,state:'period_active',totalActiveMs:31000,periodElapsedMs:31000,remainingMs:149000,running:true},{userId:userB,state:'period_active',totalActiveMs:31000,periodElapsedMs:31000,remainingMs:149000,running:true}] };
        },
        snapshot: async () => null,
      });
      try {
        // Resume must happen from the background worker, without a client state request.
        await vi.waitFor(async () => {
          expect((await pool.query('select fight_paused_at from amateur_duel_match where id=$1',[id])).rows[0].fight_paused_at).toBeNull();
        }, { timeout: 3000 });
      } finally { await stopWorker(); }
      const resumed=await getState();
      expect(resumed.json().match.fight_paused_at).toBeNull();
      const before=(await pool.query('select user_id,period_paused_ms,recovery_until,fight_aid_until from amateur_duel_participant where match_id=$1 order by user_id', [id])).rows;
      expect(before.find(p=>p.user_id===userB).recovery_until).toBeNull();
      expect(before.find(p=>p.user_id===userB).fight_aid_until.getTime()-Date.now()).toBeGreaterThan(9000);
      await getState();
      const after=(await pool.query('select user_id,period_paused_ms,recovery_until,fight_aid_until from amateur_duel_participant where match_id=$1 order by user_id', [id])).rows;
      expect(after).toEqual(before);
    });
    it('fight cancels without rewards when its hockey match becomes terminal', async()=>{
      const id=await preparedFightMatch(); await fightChallenge(id);
      await pool.query("update amateur_duel_match set status='cancelled' where id=$1",[id]);
      const response=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(response.statusCode).toBe(200);expect(response.json().fight.status).toBe('cancelled');
      expect(response.json().match.fight_paused_at).toBeNull();
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward')).rows[0].n).toBe(0);
    });
    it('fight advances hockey revisions on ordinary participant mutations',async()=>{
      const id=await preparedFightMatch();
      const before=(await pool.query('select state_revision from amateur_duel_match where id=$1',[id])).rows[0];
      await pool.query('update amateur_duel_participant set shots_taken=shots_taken+1 where match_id=$1 and user_id=$2',[id,userA]);
      const after=(await pool.query('select state_revision from amateur_duel_match where id=$1',[id])).rows[0];
      expect(Number(after.state_revision)).toBeGreaterThan(Number(before.state_revision));
    });
    it('fight holds the no-winner result after downtime without restarting sudden death',async()=>{
      const id=await preparedFightMatch();const c=await fightChallenge(id);
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      const state=accepted.json().fight.engine_state;
      state.phaseStartedAtMs=Date.now()-60000;state.deadlineMs=state.phaseStartedAtMs+15000;state.finalizedThroughMs=state.phaseStartedAtMs-1;
      await pool.query("update amateur_duel_fight set starts_at=now()-interval '60 seconds',engine_state=$2 where match_id=$1",[id,JSON.stringify(state)]);
      const response=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(response.statusCode).toBe(200);expect(response.json().fight.status).toBe('cancelled');
      expect(response.json().match.fight_paused_at).not.toBeNull();
      await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where match_id=$1",[id]);
      const resumed=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect(resumed.json().match.fight_paused_at).toBeNull();
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward')).rows[0].n).toBe(0);
    });

    it('fight cannot accept an offer already cancelled by a system interruption',async()=>{
      const id=await preparedFightMatch();const c=await fightChallenge(id);
      await pool.query("update amateur_duel_match set status='cancelled' where id=$1",[id]);
      await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      const response=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      expect(response.statusCode).toBe(409);
    });
    it('fight can finish after disabling new challenges',async()=>{
      const id=await preparedFightMatch();const c=await fightChallenge(id);
      await pool.query("update game_settings set value='false'::jsonb where key='duels.fights.enabled'");
      const response=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      expect(response.statusCode).toBe(200);expect(response.json().fight.status).toBe('starting');
      expect(response.json().match.fight_enabled).toBe(false);expect(response.json().match.fight_paused_at).not.toBeNull();
    });

    it.each([false,true])('measures paired socket delivery with runtime=%s', async enabled => {
      const id=await preparedFightMatch();
      await pool.query("insert into game_settings(key,value,label,description) values('duels.fights.runtime.enabled',$1,'Runtime test','Synthetic only') on conflict(key) do update set value=excluded.value",[JSON.stringify(enabled)]);
      await pool.query('update amateur_duel_fight_presence set protocol_version=3 where match_id=$1',[id]);
      const offer=await fightChallenge(id);const fightId=offer.json().fight.id;
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId,requestId:randomUUID(),decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const engine=accepted.json().fight.engine_state;
      const listening=app.server.address();
      const address=listening&&typeof listening!=='string'?`http://127.0.0.1:${listening.port}`:await app.listen({host:'127.0.0.1',port:0});
      const sockets=[tokenA,tokenB].map(token=>new WebSocket(address.replace('http:','ws:')+`/duel/amateur/matches/${id}/ws`,['hockey-fight-v3'],{headers:auth(token)}));
      const ready=new Set<number>();const sent=new Map<number,number>();const delays:number[]=[];const seen=new Set<number>();
      sockets.forEach((socket,i)=>socket.on('message',data=>{
        const message=JSON.parse(String(data));
        if(message.type==='connection:ready')ready.add(i);
        const seq=message.fight?.engine_state?.lastSeq?.[0]??message.match?.fight?.engine_state?.lastSeq?.[0];
        if(i===1&&sent.has(seq)&&!seen.has(seq)){seen.add(seq);delays.push(performance.now()-sent.get(seq)!);}
      }));
      try{
        await vi.waitFor(()=>expect(ready.size).toBe(2),{timeout:3000});
        await vi.waitFor(()=>expect(Date.now()).toBeGreaterThan(engine.phaseStartedAtMs+20),
          {timeout:Math.max(3000,engine.phaseStartedAtMs-Date.now()+1000)});
        for(let seq=1;seq<=12;seq++){
          sent.set(seq,performance.now());
          sockets[0]!.send(JSON.stringify({type:'fight:action',fightId,actionId:randomUUID(),seq,phaseId:0,kind:'input',input:{direction:0,crouch:seq%2===0,guard:false}}));
          await vi.waitFor(()=>expect(seen.has(seq)).toBe(true),{timeout:3000,interval:5});
          await new Promise(resolve=>setTimeout(resolve,85));
        }
        const sorted=delays.sort((a,b)=>a-b);
        console.info('LOCAL_FIGHT_DELIVERY',JSON.stringify({runtime:enabled,samples:sorted.length,p50:sorted[5],p95:sorted[11]}));
        expect(sorted).toHaveLength(12);
      }finally{
        for(const socket of sockets)socket.terminate();
        await pool.query("update game_settings set value='false' where key='duels.fights.runtime.enabled'");
      }
    });

    it('fences stale owners and never revives an expired runtime lease in PostgreSQL', async () => {
      const id=await preparedFightMatch();const offer=await fightChallenge(id);const fightId=offer.json().fight.id;
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId,requestId:randomUUID(),decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      const owner=randomUUID();
      await pool.query("update amateur_duel_fight set runtime_owner=$2,runtime_generation=2,runtime_lease_until=now()+interval '1 minute' where id=$1",[fightId,owner]);
      const client=await pool.connect();
      try {
        expect(await renewRuntimeLease(client,fightId,owner,1)).toBe(false);
        expect(await renewRuntimeLease(client,fightId,randomUUID(),2)).toBe(false);
        expect(await renewRuntimeLease(client,fightId,owner,2)).toBe(true);
        await client.query("update amateur_duel_fight set runtime_lease_until=now()-interval '1 second' where id=$1",[fightId]);
        expect(await renewRuntimeLease(client,fightId,owner,2)).toBe(false);
      } finally {client.release();}
    });

    it('expired runtime owner refunds once, clears the engine and resumes hockey without rewards', async () => {
      const id=await preparedFightMatch();
      const offer=await fightChallenge(id); const fightId=offer.json().fight.id;
      const accepted=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId,requestId:randomUUID(),decision:'accept'}});
      expect(accepted.statusCode).toBe(200);
      await pool.query("update amateur_duel_fight set runtime_version=1,runtime_owner=gen_random_uuid(),runtime_generation=1,runtime_revision_limit=1000000,runtime_lease_until=now()-interval '1 second' where id=$1",[fightId]);
      await vi.waitFor(async()=>expect((await pool.query('select status from amateur_duel_fight where id=$1',[fightId])).rows[0].status).toBe('cancelled'),{timeout:4000});
      const first=(await pool.query('select * from amateur_duel_fight where id=$1',[fightId])).rows[0];
      expect(first).toMatchObject({reason:'runtime_interrupted',call_refunded:true,engine_state:{status:'cancelled'}});
      // Frames emitted since the last checkpoint must never hide the cancellation.
      expect(Number(first.revision)).toBeGreaterThan(1000000);
      expect((await pool.query('select fight_paused_at from amateur_duel_match where id=$1',[id])).rows[0].fight_paused_at).not.toBeNull();
      expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward where fight_id=$1',[fightId])).rows[0].n).toBe(0);
      await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where id=$1",[fightId]);
      for(let n=0;n<2;n++)await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
      expect((await pool.query('select fight_paused_at from amateur_duel_match where id=$1',[id])).rows[0].fight_paused_at).toBeNull();
      const again=(await pool.query('select revision,call_refunded from amateur_duel_fight where id=$1',[fightId])).rows[0];
      expect(again).toEqual({revision:first.revision,call_refunded:true});
    });

    it('runtime room processes two sockets without per-command persistence and commits the result', async () => {
      const id=await preparedFightMatch();
      await pool.query("insert into game_settings(key,value,label,description) values('duels.fights.runtime.enabled','true','Runtime test','Synthetic only') on conflict(key) do update set value=excluded.value");
      await pool.query('update amateur_duel_fight_presence set protocol_version=3 where match_id=$1',[id]);
      expect((await pool.query("select value from game_settings where key='duels.fights.runtime.enabled'")).rows).toEqual([{value:true}]);
      expect((await pool.query('select protocol_version from amateur_duel_fight_presence where match_id=$1',[id])).rows).toEqual([{protocol_version:3},{protocol_version:3}]);
      const offer=await fightChallenge(id);const fightId=offer.json().fight.id;
      expect(offer.json().fight.runtime_version).toBe(1);
      const response=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId,requestId:randomUUID(),decision:'accept'}});
      expect(response.statusCode,response.body).toBe(200);
      const engine=response.json().fight.engine_state;
      expect(engine.rules.deliveryGraceMs).toBe(0);
      engine.deadlineMs=engine.phaseStartedAtMs+2500;
      await pool.query('update amateur_duel_fight set engine_state=$2 where id=$1',[fightId,JSON.stringify(engine)]);
      const listening=app.server.address();
      const address=listening&&typeof listening!=='string'?`http://127.0.0.1:${listening.port}`:await app.listen({host:'127.0.0.1',port:0});
      const sockets=[tokenA,tokenB].map(token=>new WebSocket(address.replace('http:','ws:')+`/duel/amateur/matches/${id}/ws`,['hockey-fight-v3'],{headers:auth(token)}));
      const received:Array<Array<{type:string;ack?:{seq:number;accepted:boolean};fight?:{engine_state?:{hp:number[]}}}>>=[[],[]];
      sockets.forEach((socket,i)=>socket.on('message',data=>received[i]!.push(JSON.parse(String(data)))));
      const send=(player:number,seq:number,body:object)=>sockets[player]!.send(JSON.stringify({type:'fight:action',fightId,actionId:randomUUID(),seq,phaseId:0,...body}));
      try{
        await vi.waitFor(()=>expect(received.every(m=>m.some(v=>v.type==='connection:ready'))).toBe(true),{timeout:3000});
        await vi.waitFor(()=>expect(Date.now()).toBeGreaterThan(engine.phaseStartedAtMs+20),
          {timeout:Math.max(3000,engine.phaseStartedAtMs-Date.now()+1000)});
        send(0,1,{kind:'input',input:{direction:0,crouch:true,guard:false}});
        send(1,1,{kind:'input',input:{direction:0,crouch:true,guard:false}});
        await vi.waitFor(()=>expect(received.every(m=>m.some(v=>v.ack?.seq===1&&v.ack.accepted))).toBe(true),{timeout:3000});
        send(0,2,{kind:'attack',zone:'head'});
        await vi.waitFor(()=>expect(received[1]!.some(v=>v.fight?.engine_state?.hp[1]===4)).toBe(true),{timeout:3000});
        expect((await pool.query('select count(*)::int as n from amateur_duel_fight_command where fight_id=$1',[fightId])).rows[0].n).toBe(0);
        await vi.waitFor(async()=>expect((await pool.query('select status from amateur_duel_fight where id=$1',[fightId])).rows[0].status).toBe('resolved'),{timeout:6000});
        expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward where fight_id=$1',[fightId])).rows[0].n).toBe(2);
        await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where id=$1",[fightId]);
        const resumed=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(resumed.json().match.fight_paused_at).toBeNull();
        await pool.query("update amateur_duel_fight set runtime_lease_until=now()-interval '1 minute' where id=$1",[fightId]);
        await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect((await pool.query('select status,call_refunded from amateur_duel_fight where id=$1',[fightId])).rows[0]).toMatchObject({status:'resolved',call_refunded:false});
        expect((await pool.query('select count(*)::int as n from amateur_duel_fight_reward where fight_id=$1',[fightId])).rows[0].n).toBe(2);
      }finally{
        await Promise.all(sockets.map(socket=>new Promise<void>(resolve=>{if(socket.readyState===WebSocket.CLOSED)resolve();else{socket.once('close',resolve);socket.close();}})));
        await pool.query("update game_settings set value='false' where key='duels.fights.runtime.enabled'");
      }
    });

    it.each([0,150])('fight websocket authenticates, applies hits and resumes shots at %ims compensation', async compensation=>{
      const id=await preparedFightMatch();
      await pool.query("update amateur_duel_participant set period_started_at=now()-interval '2 seconds' where match_id=$1",[id]);
      const c=await fightChallenge(id);
      await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/fight/respond`,headers:auth(tokenB),payload:{fightId:c.json().fight.id,requestId:'00000000-0000-4000-8000-000000000002',decision:'accept'}});
      const row=(await pool.query('select engine_state from amateur_duel_fight where match_id=$1',[id])).rows[0];
      row.engine_state.phaseStartedAtMs=Date.now()-1000; row.engine_state.deadlineMs=Date.now()+14000; row.engine_state.finalizedThroughMs=row.engine_state.phaseStartedAtMs-1;
      await pool.query("update amateur_duel_fight set starts_at=now()-interval '1 second',engine_state=$2 where match_id=$1",[id,JSON.stringify(row.engine_state)]);
      const listening=app.server.address();
      const address=listening && typeof listening!=='string' ? `http://127.0.0.1:${listening.port}` : await app.listen({port:0,host:'127.0.0.1'});
      const socket=new WebSocket(address.replace('http:','ws:')+`/duel/amateur/matches/${id}/ws`,['hockey-fight-v2'],{headers:auth(tokenA)});
      const otherSocket=new WebSocket(address.replace('http:','ws:')+`/duel/amateur/matches/${id}/ws`,['hockey-fight-v2'],{headers:auth(tokenB)});
      const otherMessages:Array<{type?:string;fight?:{engine_state?:{hp:number[]}}}> = [];
      otherSocket.on('message',data=>otherMessages.push(JSON.parse(String(data))));
      otherSocket.on('error',()=>undefined);
      const messages:Array<{type?:string;ack?:{accepted?:boolean;seq?:number}}>=[];
      let connectionError:Error|null=null; socket.on('error',e=>{connectionError=e;}); socket.on('message',data=>messages.push(JSON.parse(String(data))));
      try {
        await vi.waitFor(()=>{if(connectionError) throw connectionError; expect(messages.some(m=>m.type==='connection:ready')).toBe(true);},{timeout:3000});
        await vi.waitFor(()=>expect(otherMessages.some(m=>m.type==='connection:ready')).toBe(true),{timeout:3000});
        await pool.query('update amateur_duel_fight set compensation_ms=$2 where id=$1',[c.json().fight.id,JSON.stringify([compensation,compensation])]);
        socket.send(JSON.stringify({type:'fight:action',fightId:c.json().fight.id,actionId:'00000000-0000-4000-8000-000000000004',phaseId:0,seq:1,kind:'attack',zone:'head'}));
        await vi.waitFor(()=>expect(messages.some(m=>m.type==='fight:ack'&&m.ack?.accepted===true)).toBe(true),{timeout:2000});
        await new Promise(resolve=>setTimeout(resolve,650));
        const contact=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(contact.json().fight.engine_state.hp).toEqual([5,4]);
        await app.realtime.publish(`duel:fight:${id}`,{type:'duel:fight_update'});
        await vi.waitFor(()=>expect(otherMessages.some(m=>m.type==='fight:snapshot'&&m.fight?.engine_state?.hp[1]===4)).toBe(true),{timeout:2000});
        const moving={type:'fight:action',fightId:c.json().fight.id,actionId:'00000000-0000-4000-8000-000000000005',phaseId:0,seq:2,kind:'input',input:{direction:-1,crouch:false,guard:false}};
        otherSocket.send(JSON.stringify({type:'fight:action',fightId:c.json().fight.id,actionId:randomUUID(),phaseId:0,seq:1,kind:'input',input:{direction:0,crouch:true,guard:true}}));
        socket.send(JSON.stringify(moving));
        await vi.waitFor(()=>expect(messages.some(m=>m.type==='fight:ack'&&m.ack?.seq===2&&m.ack.accepted===true)).toBe(true),{timeout:2000});
        await vi.waitFor(async()=>{
          const other=(await pool.query('select payload from amateur_duel_fight_command where fight_id=$1 and user_id=$2 and seq=1',[c.json().fight.id,userB])).rows;
          expect(other).toHaveLength(1);
          expect(other[0].payload).toMatchObject({player:1,kind:'input',input:{direction:0,crouch:true,guard:true}});
        },{timeout:2000});
        otherSocket.send(JSON.stringify({type:'fight:action',fightId:c.json().fight.id,actionId:randomUUID(),phaseId:0,seq:2,kind:'input',input:{direction:0,crouch:false,guard:false}}));
        await vi.waitFor(async()=>{
          const released=(await pool.query('select payload from amateur_duel_fight_command where fight_id=$1 and user_id=$2 and seq=2',[c.json().fight.id,userB])).rows;
          expect(released).toHaveLength(1);
          expect(released[0].payload.input).toEqual({direction:0,crouch:false,guard:false});
        },{timeout:2000});
        const command=(await pool.query('select payload from amateur_duel_fight_command where fight_id=$1 and user_id=$2 and seq=2',[c.json().fight.id,userA])).rows[0].payload;
        expect(command).toMatchObject({kind:'input',input:{direction:-1,crouch:false,guard:false},player:0});
        socket.send(JSON.stringify(moving));
        await vi.waitFor(()=>expect(messages.filter(m=>m.type==='fight:ack'&&m.ack?.seq===2)).toHaveLength(2),{timeout:2000});
        expect((await pool.query('select count(*)::int as n from amateur_duel_fight_command where fight_id=$1 and user_id=$2 and seq=2',[c.json().fight.id,userA])).rows[0].n).toBe(1);
        socket.send(JSON.stringify({...moving,input:{direction:1,crouch:false,guard:false}}));
        await vi.waitFor(()=>expect(messages.some(m=>m.type==='fight:error')).toBe(true),{timeout:2000});
        socket.send(JSON.stringify({...moving,actionId:'00000000-0000-4000-8000-000000000006',seq:3,input:{direction:0,crouch:false,guard:false}}));
        await vi.waitFor(()=>expect(messages.some(m=>m.type==='fight:ack'&&m.ack?.seq===3&&m.ack.accepted===true)).toBe(true),{timeout:2000});

        const finalEngine=(await pool.query('select engine_state from amateur_duel_fight where match_id=$1',[id])).rows[0].engine_state;
        finalEngine.deadlineMs=Date.now()-200;
        await pool.query('update amateur_duel_fight set engine_state=$2 where match_id=$1',[id,JSON.stringify(finalEngine)]);
        const finished=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(finished.json().fight.status).toBe('resolved');
        expect(finished.json().fight.winner_user_id).toBe(userA);
        await pool.query("update amateur_duel_fight set resolved_at=now()-interval '3 seconds' where match_id=$1",[id]);
        const resumedFight=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}/fight/state`,headers:auth(tokenA)});
        expect(resumedFight.json().match.fight_paused_at).toBeNull();
        const tapTime=Date.now()-Date.parse(resumedFight.json().match.period_started_at);
        const shot=await app.inject({method:'POST',url:`/duel/amateur/matches/${id}/shot`,headers:auth(tokenA),payload:{shot_index:1,input:{tapTime},claimed_result:'goal'}});
        expect(shot.statusCode,shot.body).toBe(200);
        const expectedGoals=shot.json().server_result==='goal'?1:0;
        expect(shot.json().participant.goals).toBe(expectedGoals);
        const resumed=await app.inject({method:'GET',url:`/duel/amateur/matches/${id}`,headers:auth(tokenA)});
        expect(resumed.statusCode,resumed.body).toBe(200);
        expect(resumed.json().match.me.goals).toBe(expectedGoals);
      } finally {await Promise.all([socket,otherSocket].map(current=>new Promise<void>(resolve=>{if(current.readyState===WebSocket.CLOSED)resolve();else{current.once('close',resolve);current.close();}})));}
    });

  });

});
