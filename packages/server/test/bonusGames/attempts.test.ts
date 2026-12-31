import path from 'node:path';
import { publishTestEquipment } from '../helpers/equipmentRevision.js';
import {createCareerGoalie} from '../../src/progression/career.js';
import { fileURLToPath } from 'node:url';
import { GAME_CORE_VERSION } from '@hockey/game-core';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { bonusOutcome } from '../../src/bonusGames/career.js';
import { reconcileBonusAttempt } from '../../src/bonusGames/reconcile.js';
import {
  BONUS_GAME_CATALOG_LOCK_CLASS_ID,
  BONUS_GAME_CATALOG_LOCK_OBJECT_ID,
  acknowledgeBonusPreview,
  abandonBonusAttempt,
  fetchBonusAttemptAllowances,
  lockBonusGameCatalogForMutation,
  startBonusPeriod,
  startOrResumeBonusAttempt,
} from '../../src/bonusGames/service.js';
import type {
  BonusGameAttemptRow,
  BonusGamePeriodLogRow,
  BonusPeriodRule,
} from '../../src/bonusGames/types.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { deriveBonusAttemptSeed } from '../../src/duel/seed.js';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';
import { trackPoolConnections } from '../helpers/trackPoolClientConcurrency.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');
const NOW = new Date('2026-08-23T12:00:00.000Z');
const SEED_SECRET = 'bonus-attempt-test-secret';

const PERIODS: BonusPeriodRule[] = [
  {
    periodNumber: 1,
    durationMs: 300_000,
    shotsLimit: 2,
    goalFrequency: 0.45,
    goalieFrequency: 0.5,
    shooterFrequency: 0.65,
    puckSpeedPerMs: 1.2,
    goaliePattern: 'linear',
    goalieAmplitude: 1,
    goalAmplitude: 220,
  },
  {
    periodNumber: 2,
    durationMs: 300_000,
    shotsLimit: 2,
    goalFrequency: 0.5,
    goalieFrequency: 0.6,
    shooterFrequency: 0.7,
    puckSpeedPerMs: 1.25,
    goaliePattern: 'sine',
    goalieAmplitude: 0.9,
    goalAmplitude: 200,
  },
];

const ENDURANCE_PERIOD: BonusPeriodRule = {
  periodNumber: 1,
  durationMs: 180_000,
  shotsLimit: null,
  goalFrequency: 0.5,
  goalieFrequency: 0.6,
  shooterFrequency: 0.75,
  puckSpeedPerMs: 1.25,
  goaliePattern: 'linear',
  goalieAmplitude: 1,
  goalAmplitude: 220,
};

interface TestGame {
  id: string;
  slug: string;
  arenaId: string;
}

describe.skipIf(!hasIntegrationEnv)('bonus game attempt lifecycle', () => {
  let pool: Pool;
  let defaultArenaId: string;
  let userSequence = 0;
  let gameSequence = 0;

  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, MIGRATIONS_DIR);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('truncate users, arena_theme restart identity cascade');
    userSequence = 0;
    gameSequence = 0;
    const arena = await pool.query<{ id: string }>(
      `insert into arena_theme
         (slug, title, artwork_url, thumbnail_url, status, is_selectable)
       values ('default', 'Стандартная', '/arenas/default.webp',
               '/arenas/default-thumb.webp', 'active', true)
       returning id`,
    );
    defaultArenaId = arena.rows[0]!.id;
  });

  async function createUser({ level = 2 }: { level?: number } = {}): Promise<string> {
    userSequence += 1;
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: `bonus-attempt-${userSequence}`,
      displayName: `Bonus Player ${userSequence}`,
      timezone: 'Europe/Moscow',
    });
    await pool.query('update users set level = $2 where id = $1', [user.id, level]);
    return user.id;
  }

  async function createGame({
    sortOrder,
    status = 'active',
    accessType = 'free',
    price = accessType === 'paid' ? 1 : 0,
    targetGoals = 4,
    periods = PERIODS,
    breakDurationMs = 30_000,
    arenaId = defaultArenaId,
    useInventory = false,
    previewRevision = 1,
    skillCode = 'accuracy',
  }: {
    sortOrder: number;
    status?: 'draft' | 'active' | 'archived';
    accessType?: 'free' | 'paid';
    price?: number;
    targetGoals?: number;
    periods?: BonusPeriodRule[];
    breakDurationMs?: number;
    arenaId?: string;
    useInventory?: boolean;
    previewRevision?: number;
    skillCode?: 'speed' | 'accuracy' | 'endurance';
  }): Promise<TestGame> {
    gameSequence += 1;
    const slug = `attempt-game-${gameSequence}`;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          use_inventory, preview_revision,
          reward_coins, reward_stars, reward_experience, arena_theme_id,
          goalkeeper_ready_url, goalkeeper_save_url, revision)
       values ($1, $2, $3, $4, $5, $6, $7, $8,
               $9, $10::jsonb, $11, $12, $13::jsonb,
               $14, $15,
               100, 1, 50, $16, $17, $18, 3)
       returning id`,
      [
        slug,
        `Игра ${gameSequence}`,
        skillCode,
        `Описание ${gameSequence}`,
        sortOrder,
        status,
        accessType,
        price,
        targetGoals,
        JSON.stringify(
          skillCode === 'speed'
            ? {
                type: 'goals_in_time',
                targetGoals,
                activeTimeMs: periods.reduce((sum, period) => sum + period.durationMs, 0),
              }
            : skillCode === 'endurance'
              ? {
                  type: 'survive_goal_windows',
                  activeTimeMs: periods[0]!.durationMs,
                  goalWindowMs: 7_000,
                }
              : {
                  type: 'goals_from_shots',
                  targetGoals,
                  shotsLimit: periods.reduce((sum, period) => sum + (period.shotsLimit ?? 0), 0),
                },
        ),
        periods.length,
        breakDurationMs,
        JSON.stringify(periods),
        useInventory,
        previewRevision,
        arenaId,
        `/goalies/${slug}-ready.webp`,
        `/goalies/${slug}-save.webp`,
      ],
    );
    return { id: game.rows[0]!.id, slug, arenaId };
  }

  async function createInventoryItem(kind: 'stick' | 'skates' | 'nutrition'): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `insert into admin_inventory_items
         (photo_url, title, description, price_rub, item_kind, charges_per_purchase,
          duel_period_cost, power_score, rarity)
       values ('', $1, '', 0, $1, 10, 1, 10, 'epic')
       returning id`,
      [kind],
    );
    return rows[0]!.id;
  }

  async function createInventoryInstance(
    userId: string,
    itemId: string,
    chargesAvailable: number,
  ): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `insert into user_inventory_instance (user_id, inventory_item_id, charges_available)
       values ($1, $2, $3)
       returning id`,
      [userId, itemId, chargesAvailable],
    );
    return rows[0]!.id;
  }

  async function fetchAttempt(attemptId: string): Promise<BonusGameAttemptRow> {
    const { rows } = await pool.query<BonusGameAttemptRow>(
      'select * from bonus_game_attempt where id = $1',
      [attemptId],
    );
    return rows[0]!;
  }

  async function reconcile(attemptId: string, now: Date): Promise<BonusGameAttemptRow> {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const next = await reconcileBonusAttempt(client, await fetchAttempt(attemptId), now);
      await client.query('commit');
      return next;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async function startAcknowledgedPeriod(userId: string, attemptId: string, now: Date) {
    await acknowledgeBonusPreview(pool, {
      userId,
      attemptId,
      dismissFuture: false,
      now,
    });
    return startBonusPeriod(pool, { userId, attemptId, now });
  }

  async function insertShot(
    client: Pool | PoolClient,
    input: {
      userId: string;
      attemptId: string;
      periodNumber: number;
      shotIndex: number;
      result: 'goal' | 'save' | 'miss';
      createdAt: Date;
    },
  ): Promise<void> {
    await client.query(
      `insert into shot_session
         (user_id, mode, bonus_game_attempt_id, period_number, shot_index,
          seed, input_payload, server_result, game_core_version, created_at)
       values ($1, 'bonus', $2, $3, $4, $5, '{}'::jsonb, $6, $7, $8)`,
      [
        input.userId,
        input.attemptId,
        input.periodNumber,
        input.shotIndex,
        `shot-${input.shotIndex}`,
        input.result,
        GAME_CORE_VERSION,
        input.createdAt,
      ],
    );
    await client.query(
      `update bonus_game_attempt
          set shots_taken = shots_taken + 1,
              goals = goals + $2
        where id = $1`,
      [input.attemptId, input.result === 'goal' ? 1 : 0],
    );
  }

  async function periodLogs(attemptId: string): Promise<BonusGamePeriodLogRow[]> {
    const { rows } = await pool.query<BonusGamePeriodLogRow>(
      `select * from bonus_game_period_log
        where attempt_id = $1
        order by period_number`,
      [attemptId],
    );
    return rows;
  }

  async function waitForBlockedCatalogReader(): Promise<void> {
    for (let attempt = 0; attempt < 1_000; attempt += 1) {
      const { rows } = await pool.query<{ waiting: boolean }>(
        `select exists (
           select 1
             from pg_locks
            where locktype = 'advisory'
              and classid = $1::int::oid
              and objid = $2::int::oid
              and mode = 'ShareLock'
              and not granted
         ) as waiting`,
        [BONUS_GAME_CATALOG_LOCK_CLASS_ID, BONUS_GAME_CATALOG_LOCK_OBJECT_ID],
      );
      if (rows[0]?.waiting === true) return;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    throw new Error('start did not wait for the shared bonus catalog lock');
  }

  it('returns the same active attempt for the same game', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const input = { userId, gameId: game.id, now: NOW, seedSecret: SEED_SECRET };

    const first = await startOrResumeBonusAttempt(pool, input);
    const second = await startOrResumeBonusAttempt(pool, input);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.attempt.id).toBe(first.attempt.id);
  });

  it('does not spend the daily allowance until the first period starts', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });

    expect((await fetchBonusAttemptAllowances(pool, userId, NOW)).accuracy).toMatchObject({
      used: 0,
      remaining: 2,
    });

    await acknowledgeBonusPreview(pool, {
      userId,
      attemptId: created.attempt.id,
      dismissFuture: false,
      now: NOW,
    });
    await startBonusPeriod(pool, {
      userId,
      attemptId: created.attempt.id,
      now: NOW,
    });

    expect((await fetchBonusAttemptAllowances(pool, userId, NOW)).accuracy).toMatchObject({
      used: 1,
      remaining: 1,
    });
  });

  it('reuses a dismissed preview only until the game preview revision changes', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1, previewRevision: 4 });
    const first = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    expect(first.attempt.previewRequired).toBe(true);

    const acknowledged = await acknowledgeBonusPreview(pool, {
      userId,
      attemptId: first.attempt.id,
      dismissFuture: true,
      now: NOW,
    });
    expect(acknowledged.previewRequired).toBe(false);
    await abandonBonusAttempt(pool, {
      userId,
      attemptId: first.attempt.id,
      now: new Date('2026-08-23T12:00:01Z'),
    });

    // Dismissal survives the local-day reset; the two following starts must fit
    // within the daily allowance while still distinguishing preview revisions.
    const second = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: new Date('2026-08-24T12:00:02Z'),
      seedSecret: SEED_SECRET,
    });
    expect(second.attempt.previewRequired).toBe(false);
    await abandonBonusAttempt(pool, {
      userId,
      attemptId: second.attempt.id,
      now: new Date('2026-08-24T12:00:03Z'),
    });
    await pool.query('update bonus_game set preview_revision = 5 where id = $1', [game.id]);

    const revised = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: new Date('2026-08-24T12:00:04Z'),
      seedSecret: SEED_SECRET,
    });
    expect(revised.attempt.previewRequired).toBe(true);
  });

  it('uses the highest confirmed bonus result even on the first clear',()=>{
    const both = {personalImproved:true,globalImproved:true};
    expect(bonusOutcome('completed',true,both)).toBe('globalRecord');
    expect(bonusOutcome('completed',true,{...both,globalImproved:false})).toBe('personalRecord');
    expect(bonusOutcome('completed',true,null)).toBe('firstClear');
    expect(bonusOutcome('completed',false,null)).toBe('repeat');
    expect(bonusOutcome('failed',true,both)).toBe('failed');
    expect(bonusOutcome('abandoned',true,both)).toBe('abandoned');
  });

  it.each([false, true])('pins nutrition until the attempt ends with a published catalog at start=%s', async published => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1, useInventory: true });
    const nutrition = await createInventoryInstance(userId, await createInventoryItem('nutrition'), 5000);
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    let cleanup = published ? await publishTestEquipment(pool) : undefined;
    try {
      const { attempt } = await startOrResumeBonusAttempt(pool, {
        userId, gameId: game.id, now: NOW, seedSecret: SEED_SECRET,
      });
      const attemptId = attempt.id;
      expect(attempt.rules).not.toHaveProperty('careerGear');
      if (cleanup) {
        await cleanup();
        cleanup = undefined;
      } else {
        cleanup = await publishTestEquipment(pool);
      }
      await acknowledgeBonusPreview(pool, { userId, attemptId, dismissFuture: false, now: NOW });
      await startBonusPeriod(pool, { userId, attemptId, loadout: { nutrition }, now: NOW });
      await insertShot(pool, {
        userId, attemptId, periodNumber: 1, shotIndex: 1, result: 'save', createdAt: NOW,
      });
      await abandonBonusAttempt(pool, { userId, attemptId, now: new Date(NOW.getTime() + 2000) });
      const events = await pool.query(
        "select result from amateur_career_event where user_id=$1 and source='bonus_period'", [userId],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0].result.wear.playerReduction).toBeCloseTo(published ? 0.07 : 0.09);
    } finally {
      await cleanup?.();
    }
  });

  it('pins career bonus kit per period without changing the configured goalie', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1, useInventory: true });
    const item = (await pool.query(
      "select id from admin_inventory_items where item_kind='stick' and rarity='legendary' and deleted_at is null",
    )).rows[0].id;
    const stick = await createInventoryInstance(userId, item, 10);
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    const { attempt } = await startOrResumeBonusAttempt(pool, { userId, gameId: game.id, now: NOW, seedSecret: SEED_SECRET });
    const params = { userId, attemptId: attempt.id, now: NOW };
    await acknowledgeBonusPreview(pool, { ...params, dismissFuture: false });
    const first = await startBonusPeriod(pool, { ...params, loadout: { stick } });
    expect(first.career?.skater).toMatchObject({ puck: 0.896, shooterHz: 0.45, resultMs: 1000 });
    expect(first.rules.periods[0]).toEqual(PERIODS[0]);
    expect(first.rules).not.toHaveProperty('careerSkaters');
    const next = new Date(+NOW + PERIODS[0]!.durationMs + 30001);
    const second = await startBonusPeriod(pool, { ...params, now: next, loadout: {} });
    expect(second.career?.skater?.puck).toBe(0.7);
    expect(second.rules.periods[1]).toEqual(PERIODS[1]);
  });

  it('applies career wear only to confirmed bonus shots on abandonment', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1, useInventory: true });
    const stick = await createInventoryInstance(userId, await createInventoryItem('stick'), 2);
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    const attemptId = created.attempt.id;
    await acknowledgeBonusPreview(pool, { userId, attemptId, dismissFuture: false, now: NOW });
    const started = await startBonusPeriod(pool, {
      userId,
      attemptId,
      loadout: { stick },
      now: NOW,
    });
    expect(started.currentLoadout?.items[0]?.chargesConsumed).toBe(0);
    await insertShot(pool, {
      userId,
      attemptId,
      periodNumber: 1,
      shotIndex: 1,
      result: 'save',
      createdAt: NOW,
    });
    const abandoned = await abandonBonusAttempt(pool, { userId, attemptId, now: new Date(NOW.getTime() + 2000) });
    expect(abandoned.career?.gainedUnits).toEqual([0,0,0]);
    const events = await pool.query("select activity from amateur_career_event where user_id=$1 and source='bonus'",[userId]);
    expect(events.rows).toMatchObject([{activity:{shots:1,outcome:'abandoned',activeMs:2000}}]);
    expect(
      (
        await pool.query(
          'select (charges_available-career_debt)::float8 as remaining from user_inventory_instance where id=$1',
          [stick],
        )
      ).rows[0].remaining,
    ).toBe(1.9);
  });

  it('consumes an owned period loadout once and returns its immutable snapshot', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1, useInventory: true });
    const stickId = await createInventoryItem('stick');
    const instanceId = await createInventoryInstance(userId, stickId, 2);
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await acknowledgeBonusPreview(pool, {
      userId,
      attemptId: created.attempt.id,
      dismissFuture: false,
      now: NOW,
    });

    const started = await startBonusPeriod(pool, {
      userId,
      attemptId: created.attempt.id,
      loadout: { stick: instanceId },
      now: NOW,
    });
    expect(started.currentLoadout).toMatchObject({
      items: [{ instanceId, itemId: stickId, kind: 'stick', chargesConsumed: 1 }],
    });
    await expect(
      startBonusPeriod(pool, {
        userId,
        attemptId: created.attempt.id,
        loadout: { stick: instanceId },
        now: new Date('2026-08-23T12:00:01Z'),
      }),
    ).rejects.toMatchObject({ code: 'bonus_period_not_ready' });

    const inventory = await pool.query<{ charges: number; loadouts: number }>(
      `select instance.charges_available::int as charges,
              (select count(*)::int from bonus_game_period_loadout
                where attempt_id = $2) as loadouts
         from user_inventory_instance instance
        where instance.id = $1`,
      [instanceId, created.attempt.id],
    );
    expect(inventory.rows[0]).toEqual({ charges: 1, loadouts: 1 });
  });

  it('rejects a period loadout owned by another player without consuming it', async () => {
    const userId = await createUser();
    const otherUserId = await createUser();
    const game = await createGame({ sortOrder: 1, useInventory: true });
    const stickId = await createInventoryItem('stick');
    const otherInstanceId = await createInventoryInstance(otherUserId, stickId, 2);
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await acknowledgeBonusPreview(pool, {
      userId,
      attemptId: created.attempt.id,
      dismissFuture: false,
      now: NOW,
    });

    await expect(
      startBonusPeriod(pool, {
        userId,
        attemptId: created.attempt.id,
        loadout: { stick: otherInstanceId },
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'bonus_inventory_invalid' });

    const state = await pool.query<{ state: string; charges: number; loadouts: number }>(
      `select attempt.state, instance.charges_available::int as charges,
              (select count(*)::int from bonus_game_period_loadout
                where attempt_id = attempt.id) as loadouts
         from bonus_game_attempt attempt
         cross join user_inventory_instance instance
        where attempt.id = $1 and instance.id = $2`,
      [created.attempt.id, otherInstanceId],
    );
    expect(state.rows[0]).toEqual({ state: 'idle', charges: 2, loadouts: 0 });
  });

  it('runs attempt-start transaction queries sequentially on its PoolClient', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const tracked = trackPoolConnections(pool);

    await startOrResumeBonusAttempt(tracked.pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });

    expect(tracked.tracker.maxConcurrentQueries).toBe(1);
  });

  it('closes an expired period and waits for the next explicit start', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);

    const next = await reconcile(created.attempt.id, new Date('2026-08-23T12:05:00Z'));
    expect(next.state).toBe('break_active');
    expect(next.break_started_at).toEqual(new Date('2026-08-23T12:05:00Z'));
    const afterBreak = await reconcile(created.attempt.id, new Date('2026-08-23T12:05:31Z'));
    expect(afterBreak.state).toBe('idle');
    expect(afterBreak.current_period).toBe(1);
    expect(await periodLogs(created.attempt.id)).toMatchObject([
      {
        period_number: 1,
        ended_at: new Date('2026-08-23T12:05:00Z'),
        duration_ms: 300_000,
        closed_reason: 'timeout',
      },
    ]);
  });

  it('starts endurance with an authoritative goal window and leaves other skills null', async () => {
    const enduranceUserId = await createUser();
    const accuracyUserId = await createUser();
    const endurance = await createGame({
      sortOrder: 1,
      skillCode: 'endurance',
      targetGoals: 1,
      periods: [ENDURANCE_PERIOD],
      breakDurationMs: 0,
    });
    const accuracy = await createGame({ sortOrder: 1 });

    const enduranceAttempt = await startOrResumeBonusAttempt(pool, {
      userId: enduranceUserId,
      gameId: endurance.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    const accuracyAttempt = await startOrResumeBonusAttempt(pool, {
      userId: accuracyUserId,
      gameId: accuracy.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });

    const startedEndurance = await startAcknowledgedPeriod(
      enduranceUserId,
      enduranceAttempt.attempt.id,
      NOW,
    );
    const startedAccuracy = await startAcknowledgedPeriod(
      accuracyUserId,
      accuracyAttempt.attempt.id,
      NOW,
    );

    expect(startedEndurance).toMatchObject({
      state: 'period_active',
      periodStartedAt: NOW.toISOString(),
      goalWindowStartedAt: NOW.toISOString(),
      goalWindowEndsAt: new Date(NOW.getTime() + 7_000).toISOString(),
    });
    expect(startedAccuracy).toMatchObject({
      goalWindowStartedAt: null,
      goalWindowEndsAt: null,
    });
  });

  it('settles a failed endurance attempt once without awarding qualification goals',async()=>{
    const userId=await createUser();
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)',[userId]);
    await pool.query('update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',[userId]);
    const client=await pool.connect();
    try { await createCareerGoalie(client,userId); } finally { client.release(); }
    const game=await createGame({sortOrder:1,skillCode:'endurance',targetGoals:1,periods:[ENDURANCE_PERIOD],breakDurationMs:0});
    const {attempt}=await startOrResumeBonusAttempt(pool,{userId,gameId:game.id,now:NOW,seedSecret:SEED_SECRET});
    expect(attempt.career?.player.fatigue).toBe(0);
    await startAcknowledgedPeriod(userId,attempt.id,NOW);
    await insertShot(pool,{userId,attemptId:attempt.id,periodNumber:1,shotIndex:1,result:'save',createdAt:NOW});
    const end=new Date(NOW.getTime()+7000);
    await Promise.all([reconcile(attempt.id,end),reconcile(attempt.id,end)]);
    const events=await pool.query(`select activity,result,daily_goals_total from amateur_career_event e join users u on u.id=e.user_id
      where e.attempt_id=$1 and e.source='bonus'`,[attempt.id]);
    expect(events.rows).toMatchObject([{activity:{outcome:'failed',challenge:'endurance',activeMs:7000},
      result:{gainedUnits:[0,0,450]},daily_goals_total:100}]);
    expect(events.rows[0].result.player.total).toBeCloseTo(7000/150000);
  });

  it('fails endurance at the earlier goal deadline and clears its window', async () => {
    const userId = await createUser();
    const game = await createGame({
      sortOrder: 1,
      skillCode: 'endurance',
      targetGoals: 1,
      periods: [ENDURANCE_PERIOD],
      breakDurationMs: 0,
    });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);

    const failed = await reconcile(created.attempt.id, new Date(NOW.getTime() + 7_000));

    expect(failed).toMatchObject({
      status: 'failed',
      state: 'closed',
      period_started_at: NOW,
      closed_at: new Date(NOW.getTime() + 7_000),
      goal_window_started_at: null,
      goal_window_ends_at: null,
    });
    expect(await periodLogs(created.attempt.id)).toMatchObject([
      { closed_reason: 'goal_window_timeout', duration_ms: 7_000 },
    ]);
  });

  it('completes endurance on an exact total/window tie and grants one reward concurrently', async () => {
    const userId = await createUser();
    const game = await createGame({
      sortOrder: 1,
      skillCode: 'endurance',
      targetGoals: 1,
      periods: [ENDURANCE_PERIOD],
      breakDurationMs: 0,
    });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    const totalDeadline = new Date(NOW.getTime() + ENDURANCE_PERIOD.durationMs);
    await pool.query(
      `update bonus_game_attempt
          set goal_window_ends_at = $2
        where id = $1`,
      [created.attempt.id, totalDeadline],
    );

    const reconciled = await Promise.all([
      reconcile(created.attempt.id, totalDeadline),
      reconcile(created.attempt.id, totalDeadline),
    ]);

    expect(reconciled).toEqual([
      expect.objectContaining({ status: 'completed', state: 'closed', period_started_at: NOW }),
      expect.objectContaining({ status: 'completed', state: 'closed', period_started_at: NOW }),
    ]);
    const settlement = await pool.query<{
      completions: number;
      rewards: number;
      period_logs: number;
    }>(
      `select
         (select count(*)::int from user_bonus_game_completion where attempt_id = $1) as completions,
         (select count(*)::int from bonus_game_economy_event
           where attempt_id = $1 and kind = 'first_clear_reward') as rewards,
         (select count(*)::int from bonus_game_period_log where attempt_id = $1) as period_logs`,
      [created.attempt.id],
    );
    expect(settlement.rows[0]).toEqual({ completions: 1, rewards: 1, period_logs: 1 });
  });

  it('serializes concurrent same-game starts into one active attempt', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const input = { userId, gameId: game.id, now: NOW, seedSecret: SEED_SECRET };

    const results = await Promise.all([
      startOrResumeBonusAttempt(pool, input),
      startOrResumeBonusAttempt(pool, input),
    ]);

    expect(results.map((result) => result.created).sort()).toEqual([false, true]);
    expect(new Set(results.map((result) => result.attempt.id)).size).toBe(1);
    const active = await pool.query<{ count: number }>(
      `select count(*)::int as count from bonus_game_attempt
        where user_id = $1 and status = 'active'`,
      [userId],
    );
    expect(active.rows[0]?.count).toBe(1);
  });

  it('conflicts safely when another game owns the active attempt', async () => {
    const userId = await createUser();
    const firstGame = await createGame({ sortOrder: 1 });
    const secondGame = await createGame({ sortOrder: 2 });
    const active = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: firstGame.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });

    await expect(
      startOrResumeBonusAttempt(pool, {
        userId,
        gameId: secondGame.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({
      code: 'bonus_attempt_already_active',
      activeAttempt: {
        id: active.attempt.id,
        gameId: firstGame.id,
      },
    });
  });

  it('checks level, active progression, and paid access when creating', async () => {
    const beginnerId = await createUser({ level: 1 });
    const amateurId = await createUser();
    const first = await createGame({ sortOrder: 1 });
    const paid = await createGame({ sortOrder: 2, accessType: 'paid', price: 2 });

    const beginnerAttempt = await startOrResumeBonusAttempt(pool, {
      userId: beginnerId,
      gameId: first.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    expect(beginnerAttempt).toMatchObject({ created: true, attempt: { gameId: first.id } });
    await abandonBonusAttempt(pool, {
      userId: beginnerId,
      attemptId: beginnerAttempt.attempt.id,
      now: new Date('2026-08-23T12:00:01Z'),
    });
    await expect(
      startOrResumeBonusAttempt(pool, {
        userId: amateurId,
        gameId: paid.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({ code: 'bonus_previous_game_required' });

    const completedAttempt = await pool.query<{ id: string }>(
      `insert into bonus_game_attempt
         (user_id, bonus_game_id, status, state, current_period, closed_at,
          attempt_seed, game_core_version, definition_revision, rules_snapshot,
          reward_snapshot, arena_theme_id_snapshot, arena_snapshot,
          goalkeeper_ready_url, goalkeeper_save_url)
       select $1, game.id, 'completed', 'closed', game.total_periods, $3,
              'completed-seed', $4, game.revision,
              jsonb_build_object(
                'gameId', game.id, 'slug', game.slug, 'title', game.title,
                'revision', game.revision, 'targetGoals', game.target_goals,
                'totalPeriods', game.total_periods,
                'breakDurationMs', game.break_duration_ms,
                'periods', game.period_rules,
                'goalkeeperReadyUrl', game.goalkeeper_ready_url,
                'goalkeeperSaveUrl', game.goalkeeper_save_url,
                'arena', jsonb_build_object(
                  'id', arena.id, 'slug', arena.slug, 'title', arena.title,
                  'artworkUrl', arena.artwork_url,
                  'thumbnailUrl', arena.thumbnail_url
                )
              ),
              jsonb_build_object('coins', 100, 'stars', 1, 'experience', 50),
              arena.id,
              jsonb_build_object(
                'id', arena.id, 'slug', arena.slug, 'title', arena.title,
                'artworkUrl', arena.artwork_url,
                'thumbnailUrl', arena.thumbnail_url
              ),
              game.goalkeeper_ready_url, game.goalkeeper_save_url
         from bonus_game game
         join arena_theme arena on arena.id = game.arena_theme_id
        where game.id = $2
       returning id`,
      [amateurId, first.id, NOW, GAME_CORE_VERSION],
    );
    await pool.query(
      `insert into user_bonus_game_completion
         (user_id, bonus_game_id, attempt_id, reward_snapshot, completed_at)
       values ($1, $2, $3, $4::jsonb, $5)`,
      [
        amateurId,
        first.id,
        completedAttempt.rows[0]!.id,
        JSON.stringify({ coins: 100, stars: 1, experience: 50 }),
        NOW,
      ],
    );
    await expect(
      startOrResumeBonusAttempt(pool, {
        userId: amateurId,
        gameId: paid.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({ code: 'bonus_purchase_required' });

    await pool
      .query(
        `insert into bonus_game_economy_event
         (user_id, bonus_game_id, kind, stars_delta,
          coins_after, stars_after, experience_after, snapshot, created_at)
       values ($1, $2, 'unlock_purchase', -2, 0, 0, 0, $3::jsonb, $4)
       returning id`,
        [amateurId, paid.id, JSON.stringify({ priceStars: 2 }), NOW],
      )
      .then(async ({ rows }) => {
        await pool.query(
          `insert into user_bonus_game_unlock
           (user_id, bonus_game_id, paid_price_stars, economy_event_id, unlocked_at)
         values ($1, $2, 2, $3, $4)`,
          [amateurId, paid.id, rows[0]!.id, NOW],
        );
      });
    await expect(
      startOrResumeBonusAttempt(pool, {
        userId: amateurId,
        gameId: paid.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      }),
    ).resolves.toMatchObject({ created: true, attempt: { gameId: paid.id } });
  });

  it('keeps both beginner preview games replayable and blocks game three before state changes', async () => {
    const userId = await createUser({ level: 1 });
    const first = await createGame({ sortOrder: 10 });
    const second = await createGame({ sortOrder: 40 });
    const third = await createGame({ sortOrder: 90 });

    await expect(
      startOrResumeBonusAttempt(pool, {
        userId,
        gameId: second.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({ code: 'bonus_previous_game_required' });

    const complete = async (game: TestGame, now: Date) => {
      const created = await startOrResumeBonusAttempt(pool, {
        userId,
        gameId: game.id,
        now,
        seedSecret: SEED_SECRET,
      });
      await pool.query(
        `update bonus_game_attempt
            set status = 'completed', state = 'closed', current_period = 2,
                closed_at = $2, updated_at = $2
          where id = $1`,
        [created.attempt.id, now],
      );
      await pool.query(
        `insert into user_bonus_game_completion
           (user_id, bonus_game_id, attempt_id, reward_snapshot, completed_at)
         values ($1, $2, $3, $4::jsonb, $5)`,
        [
          userId,
          game.id,
          created.attempt.id,
          JSON.stringify({ coins: 100, stars: 1, experience: 50 }),
          now,
        ],
      );
    };

    await complete(first, NOW);
    await complete(second, new Date('2026-08-24T12:00:00Z'));

    const replayFirst = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: first.id,
      now: new Date('2026-08-25T12:00:00Z'),
      seedSecret: SEED_SECRET,
    });
    expect(replayFirst).toMatchObject({ created: true, attempt: { gameId: first.id } });
    await abandonBonusAttempt(pool, {
      userId,
      attemptId: replayFirst.attempt.id,
      now: new Date('2026-08-25T12:00:01Z'),
    });

    const replaySecond = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: second.id,
      now: new Date('2026-08-26T12:00:00Z'),
      seedSecret: SEED_SECRET,
    });
    expect(replaySecond).toMatchObject({ created: true, attempt: { gameId: second.id } });
    await abandonBonusAttempt(pool, {
      userId,
      attemptId: replaySecond.attempt.id,
      now: new Date('2026-08-26T12:00:01Z'),
    });

    await expect(
      startOrResumeBonusAttempt(pool, {
        userId,
        gameId: third.id,
        now: new Date('2026-08-27T12:00:00Z'),
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({
      code: 'amateur_level_required',
      details: { goalsRemaining: 300, unlockGoalsRequired: 300 },
    });
    const thirdState = await pool.query<{ attempts: number; slots: number }>(
      `select
         (select count(*)::int from bonus_game_attempt
           where user_id = $1 and bonus_game_id = $2) as attempts,
         (select count(*)::int from bonus_game_daily_attempt_slot slot
           join bonus_game_attempt attempt on attempt.id = slot.attempt_id
          where slot.user_id = $1 and attempt.bonus_game_id = $2) as slots`,
      [userId, third.id],
    );
    expect(thirdState.rows[0]).toEqual({ attempts: 0, slots: 0 });
  });

  it('snapshots rules, reward, arena, media, revision, core version, and secret seed', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });

    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    const persisted = await fetchAttempt(created.attempt.id);
    const resumed = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: new Date('2026-08-23T12:00:01Z'),
      seedSecret: SEED_SECRET,
    });

    expect(persisted).toMatchObject({
      definition_revision: 3,
      game_core_version: GAME_CORE_VERSION,
      arena_theme_id_snapshot: defaultArenaId,
      goalkeeper_ready_url: `/goalies/${game.slug}-ready.webp`,
      goalkeeper_save_url: `/goalies/${game.slug}-save.webp`,
      reward_snapshot: { coins: 100, stars: 1, experience: 50 },
      arena_snapshot: {
        id: defaultArenaId,
        slug: 'default',
        title: 'Стандартная',
        artworkUrl: '/arenas/default.webp',
        thumbnailUrl: '/arenas/default-thumb.webp',
      },
      rules_snapshot: {
        gameId: game.id,
        slug: game.slug,
        revision: 3,
        targetGoals: 4,
        totalPeriods: 2,
        breakDurationMs: 30_000,
        periods: PERIODS,
        goalkeeperReadyUrl: `/goalies/${game.slug}-ready.webp`,
        goalkeeperSaveUrl: `/goalies/${game.slug}-save.webp`,
      },
    });
    expect(persisted.attempt_seed).toBe(
      deriveBonusAttemptSeed(created.attempt.id, userId, game.id, SEED_SECRET),
    );
    expect(created.attempt.attemptSeed).toBe(persisted.attempt_seed);
    expect(resumed).toMatchObject({
      created: false,
      attempt: { id: created.attempt.id, attemptSeed: persisted.attempt_seed },
    });
  });

  it('continues an archived active attempt from its stable snapshot but blocks a new one', async () => {
    const userId = await createUser();
    const otherUserId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await pool.query(
      `update bonus_game
          set status = 'archived', archived_at = $2, title = 'Новое имя',
              target_goals = 1, reward_stars = 9, revision = revision + 1,
              goalkeeper_ready_url = '/goalies/new-ready.webp'
        where id = $1`,
      [game.id, new Date('2026-08-23T12:01:00Z')],
    );

    const resumed = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: new Date('2026-08-23T12:02:00Z'),
      seedSecret: SEED_SECRET,
    });
    expect(resumed).toMatchObject({
      created: false,
      attempt: {
        id: created.attempt.id,
        rules: {
          title: 'Игра 1',
          targetGoals: 4,
          revision: 3,
          goalkeeperReadyUrl: `/goalies/${game.slug}-ready.webp`,
        },
        reward: { stars: 1 },
      },
    });
    await expect(
      startOrResumeBonusAttempt(pool, {
        userId: otherUserId,
        gameId: game.id,
        now: new Date('2026-08-23T12:02:00Z'),
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({ code: 'bonus_game_inactive' });
  });

  it('commits final timeout reconciliation before returning an archived-game error', async () => {
    const userId = await createUser();
    const game = await createGame({
      sortOrder: 1,
      targetGoals: 1,
      periods: [PERIODS[0]!],
    });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    await pool.query(
      `update bonus_game
          set status = 'archived', archived_at = $2
        where id = $1`,
      [game.id, new Date('2026-08-23T12:01:00Z')],
    );

    await expect(
      startOrResumeBonusAttempt(pool, {
        userId,
        gameId: game.id,
        now: new Date('2026-08-23T12:05:00Z'),
        seedSecret: SEED_SECRET,
      }),
    ).rejects.toMatchObject({ code: 'bonus_game_inactive' });

    expect(await fetchAttempt(created.attempt.id)).toMatchObject({
      status: 'failed',
      state: 'closed',
      current_period: 1,
      period_started_at: null,
      closed_at: new Date('2026-08-23T12:05:00Z'),
    });
    expect(await periodLogs(created.attempt.id)).toMatchObject([
      {
        period_number: 1,
        ended_at: new Date('2026-08-23T12:05:00Z'),
        duration_ms: 300_000,
        closed_reason: 'timeout',
      },
    ]);
  });

  it('does not create from a definition archived concurrently with start', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const admin = await pool.connect();
    let starting: ReturnType<typeof startOrResumeBonusAttempt> | null = null;
    try {
      await admin.query('begin');
      await lockBonusGameCatalogForMutation(admin);
      await admin.query(
        `update bonus_game
            set status = 'archived', archived_at = $2
          where id = $1`,
        [game.id, NOW],
      );

      starting = startOrResumeBonusAttempt(pool, {
        userId,
        gameId: game.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      });
      void starting.catch(() => undefined);
      await waitForBlockedCatalogReader();
      await admin.query('commit');

      await expect(starting).rejects.toMatchObject({ code: 'bonus_game_inactive' });
      const attempts = await pool.query<{ count: number }>(
        `select count(*)::int as count
           from bonus_game_attempt
          where user_id = $1`,
        [userId],
      );
      expect(attempts.rows[0]?.count).toBe(0);
    } catch (error) {
      await admin.query('rollback').catch(() => undefined);
      await starting?.catch(() => undefined);
      throw error;
    } finally {
      admin.release();
    }
  });

  it('revalidates the active predecessor chain after a concurrent catalog mutation', async () => {
    const userId = await createUser();
    const predecessor = await createGame({ sortOrder: 1, status: 'archived' });
    const target = await createGame({ sortOrder: 2 });
    const admin = await pool.connect();
    let starting: ReturnType<typeof startOrResumeBonusAttempt> | null = null;
    try {
      await admin.query('begin');
      await lockBonusGameCatalogForMutation(admin);
      await admin.query(
        `update bonus_game
            set status = 'active', archived_at = null
          where id = $1`,
        [predecessor.id],
      );

      starting = startOrResumeBonusAttempt(pool, {
        userId,
        gameId: target.id,
        now: NOW,
        seedSecret: SEED_SECRET,
      });
      void starting.catch(() => undefined);
      await waitForBlockedCatalogReader();
      await admin.query('commit');

      await expect(starting).rejects.toMatchObject({
        code: 'bonus_previous_game_required',
      });
      const attempts = await pool.query<{ count: number }>(
        `select count(*)::int as count
           from bonus_game_attempt
          where user_id = $1`,
        [userId],
      );
      expect(attempts.rows[0]?.count).toBe(0);
    } catch (error) {
      await admin.query('rollback').catch(() => undefined);
      await starting?.catch(() => undefined);
      throw error;
    } finally {
      admin.release();
    }
  });

  it('starts periods only by explicit action', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });

    expect(created.attempt).toMatchObject({ state: 'idle', currentPeriod: 0 });
    expect(await reconcile(created.attempt.id, new Date('2026-08-23T12:01:00Z'))).toMatchObject({
      state: 'idle',
      current_period: 0,
      period_started_at: null,
    });
    const started = await startAcknowledgedPeriod(
      userId,
      created.attempt.id,
      new Date('2026-08-23T12:01:00Z'),
    );
    expect(started).toMatchObject({
      state: 'period_active',
      currentPeriod: 1,
      periodStartedAt: '2026-08-23T12:01:00.000Z',
    });
  });

  it('keeps a speed period active regardless of shot count until its timer expires', async () => {
    const userId = await createUser();
    const speedPeriod: BonusPeriodRule = {
      ...PERIODS[0]!,
      durationMs: 120_000,
      shotsLimit: null,
    };
    const game = await createGame({
      sortOrder: 1,
      skillCode: 'speed',
      targetGoals: 200,
      periods: [speedPeriod],
    });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    for (let shotIndex = 1; shotIndex <= 5; shotIndex += 1) {
      await insertShot(pool, {
        userId,
        attemptId: created.attempt.id,
        periodNumber: 1,
        shotIndex,
        result: 'save',
        createdAt: new Date(NOW.getTime() + shotIndex * 1_000),
      });
    }

    const beforeTimeout = await reconcile(created.attempt.id, new Date('2026-08-23T12:01:00Z'));
    expect(beforeTimeout).toMatchObject({
      status: 'active',
      state: 'period_active',
      shots_taken: 5,
    });
    expect(await periodLogs(created.attempt.id)).toEqual([]);

    const timedOut = await reconcile(created.attempt.id, new Date('2026-08-23T12:02:00Z'));
    expect(timedOut).toMatchObject({ status: 'failed', state: 'closed', shots_taken: 5 });
  });

  it('closes a shot quota once and enters intermission', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    await insertShot(pool, {
      userId,
      attemptId: created.attempt.id,
      periodNumber: 1,
      shotIndex: 1,
      result: 'goal',
      createdAt: new Date('2026-08-23T12:00:01Z'),
    });
    await insertShot(pool, {
      userId,
      attemptId: created.attempt.id,
      periodNumber: 1,
      shotIndex: 2,
      result: 'save',
      createdAt: new Date('2026-08-23T12:00:02Z'),
    });

    const closed = await reconcile(created.attempt.id, new Date('2026-08-23T12:00:03Z'));
    const again = await reconcile(created.attempt.id, new Date('2026-08-23T12:00:04Z'));

    expect(closed).toMatchObject({ state: 'break_active', current_period: 1 });
    expect(again).toMatchObject({ state: 'break_active', current_period: 1 });
    expect(await periodLogs(created.attempt.id)).toMatchObject([
      { period_number: 1, shots_taken: 2, goals: 1, closed_reason: 'quota' },
    ]);
  });

  it('fails after the exhausted final period without target completion', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    await reconcile(created.attempt.id, new Date('2026-08-23T12:05:00Z'));
    await reconcile(created.attempt.id, new Date('2026-08-23T12:05:31Z'));
    await startAcknowledgedPeriod(userId, created.attempt.id, new Date('2026-08-23T12:06:00Z'));

    const failed = await reconcile(created.attempt.id, new Date('2026-08-23T12:11:00Z'));

    expect(failed).toMatchObject({ status: 'failed', state: 'closed', current_period: 2 });
    expect(failed.closed_at).toEqual(new Date('2026-08-23T12:11:00Z'));
    expect((await periodLogs(created.attempt.id)).map((log) => log.closed_reason)).toEqual([
      'timeout',
      'timeout',
    ]);
  });

  it('logs the active period before abandoning and allows a fresh attempt', async () => {
    const userId = await createUser();
    const game = await createGame({ sortOrder: 1 });
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: NOW,
      seedSecret: SEED_SECRET,
    });
    await startAcknowledgedPeriod(userId, created.attempt.id, NOW);
    await insertShot(pool, {
      userId,
      attemptId: created.attempt.id,
      periodNumber: 1,
      shotIndex: 1,
      result: 'goal',
      createdAt: new Date('2026-08-23T12:00:01Z'),
    });

    const abandoned = await abandonBonusAttempt(pool, {
      userId,
      attemptId: created.attempt.id,
      now: new Date('2026-08-23T12:00:10Z'),
    });

    expect(abandoned).toMatchObject({
      status: 'abandoned',
      state: 'closed',
      closedAt: '2026-08-23T12:00:10.000Z',
    });
    expect(await periodLogs(created.attempt.id)).toMatchObject([
      {
        period_number: 1,
        shots_taken: 1,
        goals: 1,
        duration_ms: 10_000,
        closed_reason: 'attempt_abandoned',
      },
    ]);
    await expect(
      startOrResumeBonusAttempt(pool, {
        userId,
        gameId: game.id,
        now: new Date('2026-08-23T12:01:00Z'),
        seedSecret: SEED_SECRET,
      }),
    ).resolves.toMatchObject({ created: true });
  });
});
