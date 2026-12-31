import path from 'node:path';
import {createCareerGoalie} from '../../src/progression/career.js';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MARKSMANSHIP_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V3_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V4_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V5_SCORING_RULES,
  DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  deriveShotSeed,
  GAME_CORE_VERSION,
  GOAL_OPENING,
  getSessionPhaseOffsets,
  PUCK_START,
  resolvePerspectiveCourtShot,
  STICK_NEUTRAL,
  type ShotInput,
} from '@hockey/game-core';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import {
  acknowledgeBonusPreview,
  abandonBonusAttempt,
  reconcileOwnedBonusAttempt,
  startBonusPeriod,
  startOrResumeBonusAttempt,
  submitBonusShot,
  type SubmitBonusShotInput,
} from '../../src/bonusGames/service.js';
import { buildBonusGoalieConfig, type BonusPeriodRule } from '../../src/bonusGames/types.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');
const NOW = new Date('2026-08-23T12:00:00.000Z');
const SHOT_AT = new Date('2026-08-23T12:00:01.000Z');
const SEED_SECRET = 'bonus-shot-test-secret';
const ATTEMPT_SEED = 'fixed-bonus-attempt-seed';
const RECORDED_ATTEMPT_SEED = '478567b225fa179b20d47bc27ee0658aa321572f4eada383a91c4e101f66d4d8';
const RECORDED_SHOT_AT = new Date('2026-08-23T12:01:45.816Z');

const PERIODS: BonusPeriodRule[] = [
  {
    periodNumber: 1,
    durationMs: 300_000,
    shotsLimit: 3,
    goalFrequency: 0.45,
    goalieFrequency: 0.5,
    shooterFrequency: 0.65,
    puckSpeedPerMs: 1.2,
    goaliePattern: 'linear',
    goalieAmplitude: 1,
    goalAmplitude: 220,
  },
];

// Hand-checked against the fixed attempt seed and perspective period snapshot: 854 ms is
// a goal. The hostile optional overrides intentionally produce a non-goal if
// the server trusts them instead of rebuilding the authoritative input.
const GOAL_INPUT: ShotInput = {
  tapTime: 854,
  shooterTapTime: 854,
  puckSpeedPerMs: 0.2,
  shooterFrequency: 3,
  goalieFrequency: 3,
  goalFrequency: 3,
};

const SECOND_SHOT_INPUT: ShotInput = {
  ...GOAL_INPUT,
  tapTime: 2_023,
  shooterTapTime: 1_589.666_666_666_666_5,
};

const THIRD_SHOT_INPUT: ShotInput = {
  ...GOAL_INPUT,
  tapTime: 3_000,
  shooterTapTime: 2_133.333_333_333_333,
};

const FOURTH_SHOT_INPUT: ShotInput = {
  ...GOAL_INPUT,
  tapTime: 4_000,
  shooterTapTime: 2_700,
};

const RECORDED_CLIENT_SAVE_INPUT: ShotInput = {
  tapTime: 105_815.999_999_880_79,
  shooterTapTime: 105_815.999_999_880_79,
  puckSpeedPerMs: 1.2,
  shooterFrequency: 0.65,
  goalieFrequency: 0.5,
  goalFrequency: 0.45,
};

const SECOND_SHOT_AT = new Date('2026-08-23T12:00:03.000Z');
const THIRD_SHOT_AT = new Date('2026-08-23T12:00:05.000Z');
const FOURTH_SHOT_AT = new Date('2026-08-23T12:00:07.000Z');

const MARKSMANSHIP_PERIOD: BonusPeriodRule = {
  periodNumber: 1,
  durationMs: 30_000,
  shotsLimit: null,
  goalFrequency: 0.5,
  goalieFrequency: 0.6,
  shooterFrequency: 0.75,
  puckSpeedPerMs: 1.25,
  goaliePattern: 'linear',
  goalieAmplitude: 1,
  goalAmplitude: 220,
};

const ENDURANCE_PERIOD: BonusPeriodRule = {
  ...MARKSMANSHIP_PERIOD,
  durationMs: 180_000,
  goalFrequency: 0.45,
  goalieFrequency: 0.5,
  shooterFrequency: 0.65,
  puckSpeedPerMs: 1.2,
};

function marksmanshipInput(tapTime: number): SubmitBonusShotInput['input'] {
  return {
    tapTime,
    shooterTapTime: tapTime,
    puckSpeedPerMs: MARKSMANSHIP_PERIOD.puckSpeedPerMs,
    shooterFrequency: MARKSMANSHIP_PERIOD.shooterFrequency,
    goalieFrequency: MARKSMANSHIP_PERIOD.goalieFrequency,
    goalFrequency: MARKSMANSHIP_PERIOD.goalFrequency,
  };
}

function withoutShooterTime(): SubmitBonusShotInput['input'] {
  const input: Partial<typeof GOAL_INPUT> = { ...GOAL_INPUT };
  Reflect.deleteProperty(input,'shooterTapTime');
  return input as SubmitBonusShotInput['input'];
}

interface TestGame {
  id: string;
  arenaId: string;
}

interface BalanceRow {
  coins: number;
  stars: number;
  experience: number;
}

interface MutationSnapshot extends BalanceRow {
  status: string;
  state: string;
  shotsTaken: number;
  goals: number;
  updatedAt: Date;
  shots: number;
  periodLogs: number;
  completions: number;
  arenaUnlocks: number;
  ledgerEvents: number;
  economyEvents: number;
  auditEvents: number;
  currencyAccounts: number;
}

describe.skipIf(!hasIntegrationEnv)('bonus game deterministic shots and rewards', () => {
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

  async function createUser(): Promise<string> {
    userSequence += 1;
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: `bonus-shot-${userSequence}`,
      displayName: `Bonus Shooter ${userSequence}`,
      timezone: 'Europe/Moscow',
    });
    await pool.query(
      `update users
          set level = 2, xp = 5, experience = 10
        where id = $1`,
      [user.id],
    );
    await pool.query(
      `insert into user_currency_account (user_id, balance)
       values ($1, 20)`,
      [user.id],
    );
    return user.id;
  }

  async function createGame({
    targetGoals,
    periods = PERIODS,
    requiredGoalStreak = 0,
  }: {
    targetGoals: number;
    periods?: BonusPeriodRule[];
    requiredGoalStreak?: number;
  }): Promise<TestGame> {
    gameSequence += 1;
    const slug = `shot-game-${gameSequence}`;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          reward_coins, reward_stars, reward_experience, arena_theme_id,
          goalkeeper_ready_url, goalkeeper_save_url, revision)
       values ($1, $2, 'accuracy', '', $3, 'active', 'free', 0,
               $4, $5::jsonb, $6, 30000, $7::jsonb,
               100, 1, 50, $8, $9, $10, 3)
       returning id`,
      [
        slug,
        `Игра ${gameSequence}`,
        gameSequence,
        targetGoals,
        JSON.stringify({
          type: 'goals_from_shots',
          targetGoals,
          shotsLimit: periods.reduce((sum, period) => sum + (period.shotsLimit ?? 0), 0),
          ...(requiredGoalStreak > 0 ? { requiredGoalStreak } : {}),
        }),
        periods.length,
        JSON.stringify(periods),
        defaultArenaId,
        `/goalies/${slug}-ready.webp`,
        `/goalies/${slug}-save.webp`,
      ],
    );
    return { id: game.rows[0]!.id, arenaId: defaultArenaId };
  }

  async function createMarksmanshipGame(targetPoints: number, v3 = false, v4 = false,
    v5 = false, v6 = false): Promise<TestGame> {
    gameSequence += 1;
    const slug = `shot-game-${gameSequence}`;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          use_inventory, reward_coins, reward_stars, reward_experience, arena_theme_id,
          goalkeeper_ready_url, goalkeeper_save_url, revision)
       values ($1, $2, 'marksmanship', '', $3, 'active', 'free', 0,
               1, $4::jsonb, 1, 0, $5::jsonb,
               false, 100, 1, 50, $6, $7, $8, 3)
       returning id`,
      [
        slug,
        `Игра ${gameSequence}`,
        gameSequence,
        JSON.stringify({
          type: 'points_in_time',
          targetPoints,
          activeTimeMs: MARKSMANSHIP_PERIOD.durationMs,
          scoring: v6 ? DEFAULT_MARKSMANSHIP_V6_SCORING_RULES
            : v5 ? DEFAULT_MARKSMANSHIP_V5_SCORING_RULES
            : v4 ? DEFAULT_MARKSMANSHIP_V4_SCORING_RULES
            : v3 ? DEFAULT_MARKSMANSHIP_V3_SCORING_RULES : DEFAULT_MARKSMANSHIP_SCORING_RULES,
        }),
        JSON.stringify([MARKSMANSHIP_PERIOD]),
        defaultArenaId,
        `/goalies/${slug}-ready.webp`,
        `/goalies/${slug}-save.webp`,
      ],
    );
    return { id: game.rows[0]!.id, arenaId: defaultArenaId };
  }

  async function createEnduranceGame(): Promise<TestGame> {
    gameSequence += 1;
    const slug = `shot-game-${gameSequence}`;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          use_inventory, reward_coins, reward_stars, reward_experience, arena_theme_id,
          goalkeeper_ready_url, goalkeeper_save_url, revision)
       values ($1, $2, 'endurance', '', $3, 'active', 'free', 0,
               1, $4::jsonb, 1, 0, $5::jsonb,
               false, 100, 1, 50, $6, $7, $8, 3)
       returning id`,
      [
        slug,
        `Игра ${gameSequence}`,
        gameSequence,
        JSON.stringify({
          type: 'survive_goal_windows',
          activeTimeMs: ENDURANCE_PERIOD.durationMs,
          goalWindowMs: 7_000,
        }),
        JSON.stringify([ENDURANCE_PERIOD]),
        defaultArenaId,
        `/goalies/${slug}-ready.webp`,
        `/goalies/${slug}-save.webp`,
      ],
    );
    return { id: game.rows[0]!.id, arenaId: defaultArenaId };
  }

  async function createFatigueChallengeGame(): Promise<TestGame> {
    gameSequence += 1;
    const slug = `shot-game-${gameSequence}`;
    const game = await pool.query<{ id: string }>(
      `insert into bonus_game
         (slug, title, skill_code, description, sort_order, status, access_type, unlock_price_stars,
          target_goals, qualification_rules, total_periods, break_duration_ms, period_rules,
          challenge_environment, use_inventory, reward_coins, reward_stars, reward_experience,
          arena_theme_id, goalkeeper_ready_url, goalkeeper_save_url, revision)
       values ($1, $2, 'challenge', '', $3, 'active', 'free', 0,
               25, $4::jsonb, 1, 0, $5::jsonb,
               $6::jsonb, false, 0, 5, 5, $7, $8, $9, 1)
       returning id`,
      [
        slug,
        `Испытание ${gameSequence}`,
        gameSequence,
        JSON.stringify({ type: 'goals_in_time', targetGoals: 25, activeTimeMs: 150_000 }),
        JSON.stringify([{ ...PERIODS[0]!, durationMs: 150_000, shotsLimit: null }]),
        JSON.stringify({
          fatigue: {
            slowdownStartMs: 10_000,
            heavyStartMs: 25_000,
            stopStartMs: 40_000,
            stopDurationMs: 4_000,
            recoveryDurationMs: 10_000,
            slowMultiplier: 0.85,
            heavyMultiplier: 0.65,
          },
        }),
        defaultArenaId,
        `/goalies/${slug}-ready.webp`,
        `/goalies/${slug}-save.webp`,
      ],
    );
    return { id: game.rows[0]!.id, arenaId: defaultArenaId };
  }

  async function storedMarksmanshipState(attemptId: string) {
    const { rows } = await pool.query<{
      total_points: number;
      shots: number;
      completions: number;
      economy_events: number;
      period_total: number;
    }>(
      `select attempt.total_points::int,
              (select count(*)::int from shot_session where bonus_game_attempt_id = attempt.id) as shots,
              (select count(*)::int from user_bonus_game_completion where attempt_id = attempt.id) as completions,
              (select count(*)::int from bonus_game_economy_event where attempt_id = attempt.id) as economy_events,
              coalesce((select max(total_points)::int from bonus_game_period_log where attempt_id = attempt.id), 0) as period_total
         from bonus_game_attempt attempt
        where attempt.id = $1`,
      [attemptId],
    );
    return rows[0]!;
  }

  async function createActiveAttempt(
    userId: string,
    gameId: string,
    startedAt = NOW,
    attemptSeed = ATTEMPT_SEED,
    version = GAME_CORE_VERSION as number,
    loadout: { stick?: string; skates?: string } = {},
  ): Promise<string> {
    const created = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId,
      now: startedAt,
      seedSecret: SEED_SECRET,
    });
    await pool.query(
      `update bonus_game_attempt
          set attempt_seed = $2, game_core_version = $3
        where id = $1`,
      [created.attempt.id, attemptSeed, version],
    );
    await acknowledgeBonusPreview(pool, {
      userId,
      attemptId: created.attempt.id,
      dismissFuture: false,
      now: startedAt,
    });
    await startBonusPeriod(pool, { userId, attemptId: created.attempt.id, now: startedAt, loadout });
    return created.attempt.id;
  }

  async function balances(userId: string): Promise<BalanceRow> {
    const { rows } = await pool.query<BalanceRow>(
      `select account.balance::int as coins,
              users.xp::int as stars,
              users.experience::int as experience
         from users
         join user_currency_account account on account.user_id = users.id
        where users.id = $1`,
      [userId],
    );
    return rows[0]!;
  }

  async function countRows(table: string, where: string, values: unknown[]): Promise<number> {
    const { rows } = await pool.query<{ count: number }>(
      `select count(*)::int as count from ${table} where ${where}`,
      values,
    );
    return rows[0]!.count;
  }

  async function mutationSnapshot(userId: string, attemptId: string): Promise<MutationSnapshot> {
    const { rows } = await pool.query<{
      status: string;
      state: string;
      shots_taken: number;
      goals: number;
      updated_at: Date;
      coins: number;
      stars: number;
      experience: number;
      shots: number;
      period_logs: number;
      completions: number;
      arena_unlocks: number;
      ledger_events: number;
      economy_events: number;
      audit_events: number;
      currency_accounts: number;
    }>(
      `select attempt.status,
              attempt.state,
              attempt.shots_taken::int,
              attempt.goals::int,
              attempt.updated_at,
              coalesce(account.balance, 0)::int as coins,
              users.xp::int as stars,
              users.experience::int,
              (select count(*)::int from shot_session where bonus_game_attempt_id = attempt.id) as shots,
              (select count(*)::int from bonus_game_period_log where attempt_id = attempt.id) as period_logs,
              (select count(*)::int from user_bonus_game_completion where attempt_id = attempt.id) as completions,
              (select count(*)::int from user_arena_unlock where user_id = users.id) as arena_unlocks,
              (select count(*)::int from currency_ledger where user_id = users.id) as ledger_events,
              (select count(*)::int from bonus_game_economy_event where attempt_id = attempt.id) as economy_events,
              (select count(*)::int from event_log where user_id = users.id) as audit_events,
              (select count(*)::int from user_currency_account where user_id = users.id) as currency_accounts
         from bonus_game_attempt attempt
         join users on users.id = attempt.user_id
         left join user_currency_account account on account.user_id = users.id
        where attempt.id = $1 and users.id = $2`,
      [attemptId, userId],
    );
    const snapshot = rows[0]!;
    return {
      status: snapshot.status,
      state: snapshot.state,
      shotsTaken: Number(snapshot.shots_taken),
      goals: Number(snapshot.goals),
      updatedAt: snapshot.updated_at,
      coins: Number(snapshot.coins),
      stars: Number(snapshot.stars),
      experience: Number(snapshot.experience),
      shots: Number(snapshot.shots),
      periodLogs: Number(snapshot.period_logs),
      completions: Number(snapshot.completions),
      arenaUnlocks: Number(snapshot.arena_unlocks),
      ledgerEvents: Number(snapshot.ledger_events),
      economyEvents: Number(snapshot.economy_events),
      auditEvents: Number(snapshot.audit_events),
      currencyAccounts: Number(snapshot.currency_accounts),
    };
  }

  it('accepts the snapshot-derived result and ignores inventory and client speed overrides', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await pool.query('delete from user_sticks where user_id = $1', [userId]);
    await pool.query('delete from user_equipment where user_id = $1', [userId]);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });

    expect(response).toMatchObject({
      serverResult: 'goal',
      rewardGranted: null,
      attempt: { status: 'active', state: 'period_active', shotsTaken: 1, goals: 1 },
    });
    const shot = await pool.query<{
      seed: string;
      input_payload: ShotInput;
      server_result: string;
      game_core_version: number;
    }>(
      `select seed, input_payload, server_result, game_core_version
         from shot_session
        where bonus_game_attempt_id = $1`,
      [attemptId],
    );
    expect(shot.rows[0]).toEqual({
      seed: deriveShotSeed(ATTEMPT_SEED, 1, 1),
      input_payload: {
        tapTime: 854,
        shooterTapTime: 854,
        puckSpeedPerMs: 1.2,
        shooterFrequency: 0.65,
        goalieFrequency: 0.5,
        goalFrequency: 0.45,
      },
      server_result: 'goal',
      game_core_version: GAME_CORE_VERSION,
    });
  });

  it('settles marksmanship points once and returns the stored classification on retry', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);
    const input = {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(11_060),
      claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };

    const first = await submitBonusShot(pool, input);
    const retry = await submitBonusShot(pool, input);

    expect(first).toMatchObject({
      serverResult: 'goal',
      awardedPoints: 155,
      totalPoints: 155,
      difficultyCode: 'very_narrow',
      counterDirection: false,
      scoreDetails: {
        version: 2,
        opportunity: 'scored',
        timingErrorMs: 0,
        geometry: {
          boardSide: false,
          closeToGoalie: false,
          counterDirection: false,
          behindGoalie: false,
        },
        series: { type: 'single', index: 1, multiplier: 1, passId: 25 },
        situationBonus: 0,
        seriesBonus: 0,
      },
      attempt: { totalPoints: 155 },
    });
    expect(retry).toEqual(first);
    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: 155,
      shots: 1,
    });
    const storedShot = await pool.query<{
      awarded_points: number;
      score_details: Record<string, unknown>;
    }>(
      `select awarded_points::int, score_details
         from shot_session
        where bonus_game_attempt_id = $1 and shot_index = 1`,
      [attemptId],
    );
    expect(storedShot.rows[0]).toEqual({
      awarded_points: 155,
      score_details: {
        version: 2,
        windowDurationMs: 60,
        difficultyCode: 'very_narrow',
        counterDirection: false,
        opportunity: 'scored',
        timingErrorMs: 0,
        geometry: {
          boardSide: false,
          closeToGoalie: false,
          counterDirection: false,
          behindGoalie: false,
        },
        series: { type: 'single', index: 1, multiplier: 1, passId: 25 },
        situationBonus: 0,
        seriesBonus: 0,
      },
    });
  });

  it('settles one V3 category once and retains the V2 snapshot calculation', async () => {
    const userId = await createUser();
    const v3Game = await createMarksmanshipGame(4, true);
    const v3AttemptId = await createActiveAttempt(userId, v3Game.id);
    const request = {
      userId, attemptId: v3AttemptId, claimedShotIndex: 1,
      input: marksmanshipInput(11_060), claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };
    const first = await submitBonusShot(pool, request);
    expect(first).toMatchObject({
      serverResult: 'goal', awardedPoints: 4, totalPoints: 4,
      scoreDetails: { version: 3, category: 4, reason: 'instant' },
    });
    expect(await submitBonusShot(pool, request)).toMatchObject({
      serverResult: 'goal',
      awardedPoints: 4,
      totalPoints: 4,
      rewardGranted: null,
      scoreDetails: { version: 3, category: 4, reason: 'instant' },
    });
    expect(await storedMarksmanshipState(v3AttemptId)).toMatchObject({ total_points: 4, shots: 1 });

    const v2Game = await createMarksmanshipGame(1_000);
    const v2AttemptId = await createActiveAttempt(userId, v2Game.id);
    await pool.query('update bonus_game_attempt set game_core_version = 63 where id = $1', [v2AttemptId]);
    const old = await submitBonusShot(pool, { ...request, attemptId: v2AttemptId });
    expect(old).toMatchObject({ awardedPoints: 155, scoreDetails: { version: 2 } });
  });

  it('settles one V4 technique in tenths once and replays the stored answer on retry', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000, false, true);
    const attemptId = await createActiveAttempt(userId, game.id);
    const request = {
      userId, attemptId, claimedShotIndex: 1,
      input: marksmanshipInput(11_060), claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };
    const first = await submitBonusShot(pool, request);
    expect(first.serverResult).toBe('goal');
    expect([10, 12, 13, 14, 15, 20]).toContain(first.awardedPoints);
    expect(first.scoreDetails).toMatchObject({
      version: 4, result: 'goal', pointsTenths: first.awardedPoints,
      technique: expect.any(String), availableTechniques: expect.any(Array),
    });
    expect(await submitBonusShot(pool, request)).toEqual(first);
    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: first.awardedPoints, shots: 1,
    });
  });

  it('persists one V5 technique and awards its tenths only once', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000, false, false, true);
    const attemptId = await createActiveAttempt(userId, game.id);
    const request = {
      userId, attemptId, claimedShotIndex: 1,
      input: marksmanshipInput(11_060), claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };

    const first = await submitBonusShot(pool, request);
    expect(first.serverResult).toBe('goal');
    expect([10, 12, 13, 14, 16, 17, 18, 20]).toContain(first.awardedPoints);
    expect(first.scoreDetails).toMatchObject({
      version: 5, result: 'goal', pointsTenths: first.awardedPoints,
      technique: expect.any(String), availableTechniques: expect.any(Array),
      measurements: expect.objectContaining({ puckX: expect.any(Number) }),
    });
    expect(await submitBonusShot(pool, request)).toEqual(first);
    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: first.awardedPoints, shots: 1,
    });
  });

  it('persists one V6 technique and awards its tenths only once', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000, false, false, false, true);
    const attemptId = await createActiveAttempt(userId, game.id);
    const request = {
      userId, attemptId, claimedShotIndex: 1,
      input: marksmanshipInput(11_060), claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };
    const first = await submitBonusShot(pool, request);
    expect(first.serverResult).toBe('goal');
    expect(first.scoreDetails).toMatchObject({
      version: 6, result: 'goal', pointsTenths: first.awardedPoints,
      technique: expect.any(String), availableTechniques: expect.any(Array),
    });
    expect(await submitBonusShot(pool, request)).toEqual(first);
    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: first.awardedPoints, shots: 1,
    });
  });

  it('continues a core-65 V5 snapshot with V5 points after the V6 release', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000, false, false, true);
    const attemptId = await createActiveAttempt(userId, game.id);
    await pool.query('update bonus_game_attempt set game_core_version = 65 where id = $1', [attemptId]);
    const first = await submitBonusShot(pool, {
      userId, attemptId, claimedShotIndex: 1,
      input: marksmanshipInput(11_060), claimedResult: 'goal',
      now: new Date(NOW.getTime() + 11_060),
    });
    expect(first.scoreDetails).toMatchObject({
      version: 5, result: 'goal', pointsTenths: first.awardedPoints,
    });
    expect(first.awardedPoints).toBeGreaterThan(0);
  });

  it.each([
    ['save', 0],
    ['miss', 60],
  ] as const)('awards zero marksmanship points for a %s', async (claimedResult, tapTime) => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(tapTime),
      claimedResult,
      now: new Date(NOW.getTime() + 1_000),
    });

    expect(response).toMatchObject({
      serverResult: claimedResult,
      awardedPoints: 0,
      totalPoints: 0,
      difficultyCode: null,
      counterDirection: false,
      attempt: { totalPoints: 0 },
    });
  });

  it('scores rapid pairs and three goals in one uninterrupted shooter pass', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(5_000);
    const attemptId = await createActiveAttempt(userId, game.id);
    const shots = [
      { tapTime: 1_480, shooterTapTime: 1_480, points: 180, type: 'single', index: 1 },
      { tapTime: 2_370, shooterTapTime: 1_954, points: 258, type: 'double', index: 2 },
      { tapTime: 2_790, shooterTapTime: 1_958, points: 326, type: 'triple', index: 3 },
    ] as const;

    for (const [index, shot] of shots.entries()) {
      const response = await submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: index + 1,
        input: {
          ...marksmanshipInput(shot.tapTime),
          shooterTapTime: shot.shooterTapTime,
        },
        claimedResult: 'goal',
        now: new Date(NOW.getTime() + shot.tapTime + index * 1_000),
      });

      expect(response).toMatchObject({
        awardedPoints: shot.points,
        scoreDetails: {
          version: 2,
          series: { type: shot.type, index: shot.index, passId: 11 },
        },
      });
    }

    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: 764,
      shots: 3,
    });
  });

  it('pauses the endurance goal window for a miss and does not repeat the pause on retry', async () => {
    const userId = await createUser();
    const game = await createEnduranceGame();
    const attemptId = await createActiveAttempt(userId, game.id);
    const request = {
      userId, attemptId, claimedShotIndex: 1,
      input: { ...GOAL_INPUT, tapTime: 0, shooterTapTime: 0 },
      claimedResult: 'miss' as const,
      now: new Date(NOW.getTime() + 1_000),
    };
    const response = await submitBonusShot(pool, request);
    expect(response.serverResult).toBe('miss');
    expect(response.attempt.goalWindowEndsAt).toBe(new Date(NOW.getTime() + 8_000).toISOString());
    const retry = await submitBonusShot(pool, request);
    expect(retry.attempt.goalWindowEndsAt).toBe(response.attempt.goalWindowEndsAt);
    expect(retry.attempt.shotsTaken).toBe(1);
  });

  it('does not extend an expired endurance window with a non-goal', async () => {
    const userId = await createUser();
    const game = await createEnduranceGame();
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: { ...GOAL_INPUT, tapTime: 0, shooterTapTime: 0 },
      claimedResult: 'miss',
      now: new Date(NOW.getTime() + 8_000),
    });

    expect(response.attempt).toMatchObject({
      status: 'failed',
      state: 'closed',
      shotsTaken: 1,
    });
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(1);
  });

  it('returns one stored final endurance shot and one reward on duplicate retry', async () => {
    const userId = await createUser();
    const game = await createEnduranceGame();
    const attemptId = await createActiveAttempt(userId, game.id);
    const totalDeadline = new Date(NOW.getTime() + ENDURANCE_PERIOD.durationMs);
    await pool.query(
      `update bonus_game_attempt
          set goal_window_ends_at = $2
        where id = $1`,
      [attemptId, totalDeadline],
    );
    const input = {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: {
        ...GOAL_INPUT,
        tapTime: ENDURANCE_PERIOD.durationMs,
        shooterTapTime: ENDURANCE_PERIOD.durationMs,
      },
      claimedResult: 'miss' as const,
      now: new Date(totalDeadline.getTime() + 1_000),
    };

    const first = await submitBonusShot(pool, input);
    const retry = await submitBonusShot(pool, input);

    expect(first.attempt).toMatchObject({ status: 'completed', rewardGranted: true });
    expect(retry).toEqual(first);
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(1);
    expect(await countRows('user_bonus_game_completion', 'attempt_id = $1', [attemptId])).toBe(1);
    expect(
      await countRows(
        'bonus_game_economy_event',
        "attempt_id = $1 and kind = 'first_clear_reward'",
        [attemptId],
      ),
    ).toBe(1);
  });

  it('adds all detected situation bonuses to the authoritative shot score', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(630),
      claimedResult: 'goal',
      now: new Date(NOW.getTime() + 1_000),
    });

    expect(response).toMatchObject({
      awardedPoints: 235,
      totalPoints: 235,
      difficultyCode: 'instant',
      counterDirection: true,
      scoreDetails: {
        geometry: {
          closeToGoalie: true,
          counterDirection: true,
          behindGoalie: true,
        },
        situationBonus: 65,
      },
    });
  });

  it('clips a repeated-shot goal window to the moment control returns after puck flight', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(500),
      claimedResult: 'miss',
      now: new Date(NOW.getTime() + 500),
    });

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: { ...marksmanshipInput(916), shooterTapTime: 500 },
      claimedResult: 'goal',
      now: new Date(NOW.getTime() + 1_916),
    });

    expect(response).toMatchObject({
      awardedPoints: 155,
      difficultyCode: 'very_narrow',
      counterDirection: false,
    });
  });

  it('settles a shot started at the deadline after wall time expires', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(30_000),
      claimedResult: 'miss',
      now: new Date(NOW.getTime() + 31_000),
    });

    expect(response).toMatchObject({
      serverResult: 'miss',
      awardedPoints: 0,
      totalPoints: 0,
      attempt: { status: 'failed', state: 'closed', shotsTaken: 1 },
    });
    expect((await storedMarksmanshipState(attemptId)).shots).toBe(1);
  });

  it('starts a full endurance window when the goal visual ends', async () => {
    const userId = await createUser();
    const game = await createEnduranceGame();
    const attemptId = await createActiveAttempt(userId, game.id);
    const expectedReadyAt = new Date('2026-08-23T12:00:08.433Z');

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: { ...GOAL_INPUT, tapTime: 7_000, shooterTapTime: 7_000 },
      claimedResult: 'goal',
      now: new Date(NOW.getTime() + 8_000),
    });

    expect(response).toMatchObject({
      serverResult: 'goal',
      attempt: {
        status: 'active',
        goalWindowStartedAt: expectedReadyAt.toISOString(),
        goalWindowEndsAt: new Date(expectedReadyAt.getTime() + 7_000).toISOString(),
      },
    });
  });

  it('rejects an endurance shot started one millisecond after the goal deadline', async () => {
    const userId = await createUser();
    const game = await createEnduranceGame();
    const attemptId = await createActiveAttempt(userId, game.id);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: { ...GOAL_INPUT, tapTime: 7_001, shooterTapTime: 7_001 },
        claimedResult: 'goal',
        now: new Date(NOW.getTime() + 8_001),
      }),
    ).rejects.toMatchObject({ code: 'bonus_period_not_ready', statusCode: 409 });
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(0);
  });

  it.each([
    ['save', 500],
    ['miss', 0],
  ] as const)(
    'pauses the unspent endurance goal window after a %s',
    async (claimedResult, tapTime) => {
      const userId = await createUser();
      const game = await createEnduranceGame();
      const attemptId = await createActiveAttempt(userId, game.id);

      const response = await submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: { ...GOAL_INPUT, tapTime, shooterTapTime: tapTime },
        claimedResult,
        now: new Date(NOW.getTime() + 1_000),
      });

      expect(response.attempt).toMatchObject({
        status: 'active',
        goalWindowStartedAt: new Date(
          NOW.getTime() + tapTime + (PUCK_START.y - GOAL_OPENING.y) / ENDURANCE_PERIOD.puckSpeedPerMs + 1_000,
        ).toISOString(),
        goalWindowEndsAt: new Date(NOW.getTime() + 8_000).toISOString(),
      });
    },
  );

  it('rejects a marksmanship tap after the deadline without storing it', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(1_000);
    const attemptId = await createActiveAttempt(userId, game.id);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: marksmanshipInput(30_010),
        claimedResult: 'miss',
        now: new Date(NOW.getTime() + 31_000),
      }),
    ).rejects.toMatchObject({ code: 'bonus_period_not_ready', statusCode: 409 });
    expect(await storedMarksmanshipState(attemptId)).toMatchObject({
      total_points: 0,
      shots: 0,
    });
  });

  it.each([
    ['speed', 1254.2, 150, 'goal'],
    ['accuracy', 210.2, 150, 'goal'],
    ['endurance', 210.2, 150, 'goal'],
    ['rhythm', 1254.2, 150, 'goal'],
    ['marksmanship', 1254.2, 150, 'goal'],
    ['marksmanship', 210.2, 150, 'goal'],
    ['marksmanship', 1254.2, 149, 'save'],
    ['accuracy', 210.2, 149, 'miss'],
  ] as const)('uses frozen bonus gear in %s at %f ms (core %i)', async (skill, tapTime, version, claimedResult) => {
    const userId = await createUser();
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
    await pool.query('update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1', [userId]);
    const client = await pool.connect();
    try { await createCareerGoalie(client, userId); } finally { client.release(); }
    const game = skill === 'marksmanship' ? await createMarksmanshipGame(1000, false, false, false, true)
      : skill === 'endurance' ? await createEnduranceGame() : await createGame({ targetGoals: 3 });
    const period = { ...MARKSMANSHIP_PERIOD, durationMs: skill === 'marksmanship' ? 30000 : 180000,
      shotsLimit: skill === 'accuracy' ? 3 : null };
    const qualification = skill === 'speed' ? { type: 'goals_in_time', targetGoals: 3, activeTimeMs: period.durationMs }
      : skill === 'rhythm' ? { type: 'rhythm_in_time', targetPoints: 3, minimumSeries: 2,
          boardContactLimit: 3, breakOnMiss: true, activeTimeMs: period.durationMs } : null;
    await pool.query(`update bonus_game set use_inventory=true, skill_code=$2, period_rules=$3,
      qualification_rules=coalesce($4::jsonb,qualification_rules) where id=$1`,
    [game.id, skill, JSON.stringify([period]), qualification]);
    const equip = async (kind: 'stick' | 'skates') => (await pool.query<{id:string}>(
      `insert into user_inventory_instance(user_id, inventory_item_id, charges_available)
       select $1,id,100 from admin_inventory_items where item_kind=$2 and rarity='legendary'
         and deleted_at is null limit 1 returning id`, [userId, kind],
    )).rows[0]!.id;
    const loadout = { stick: await equip('stick'), skates: await equip('skates') };
    const attemptId = await createActiveAttempt(userId, game.id, NOW, ATTEMPT_SEED, version, loadout);
    const shot = await submitBonusShot(pool, {
      userId, attemptId, claimedShotIndex: 1, claimedResult, now: new Date(+NOW + Math.ceil(tapTime)),
      input: { ...GOAL_INPUT, tapTime, shooterTapTime: tapTime },
    });
    expect(shot.serverResult).toBe(claimedResult);
    expect(shot.attempt.goals).toBe(claimedResult === 'goal' ? 1 : 0);
    if (skill === 'marksmanship') expect(shot.awardedPoints > 0).toBe(claimedResult === 'goal');
    if (skill === 'rhythm') expect(shot.attempt.rhythmShots?.[0]?.goal).toBe(true);
    if (skill === 'endurance') expect(Date.parse(shot.attempt.goalWindowEndsAt!)).toBeGreaterThan(+NOW + 8000);
  });

  it.each(['speed', 'accuracy', 'marksmanship', 'endurance', 'rhythm', 'challenge'] as const)(
    'career bonus %s pins only the shooter and preserves the task goalie', async skill => {
      const userId = await createUser();
      await pool.query('insert into amateur_career(user_id,version) values ($1,1)', [userId]);
      await pool.query('update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1', [userId]);
      const client = await pool.connect();
      try { await createCareerGoalie(client, userId); } finally { client.release(); }
      await pool.query(
        "update amateur_career set player=jsonb_set(jsonb_set(goalie,'{skills,1,units}','624000'),'{skills,1,form,percent}','100') where user_id=$1",
        [userId],
      );
      const game = skill === 'marksmanship' ? await createMarksmanshipGame(1000, false, false, false, true)
        : skill === 'endurance' ? await createEnduranceGame()
        : skill === 'challenge' ? await createFatigueChallengeGame()
        : await createGame({ targetGoals: 3 });
      if (skill === 'speed' || skill === 'rhythm') {
        const qualification = skill === 'speed' ? { type: 'goals_in_time', targetGoals: 3 }
          : { type: 'rhythm_in_time', targetPoints: 3, minimumSeries: 2, boardContactLimit: 3, breakOnMiss: true };
        await pool.query('update bonus_game set skill_code=$2,qualification_rules=$3,period_rules=$4 where id=$1',
          [game.id, skill, { ...qualification, activeTimeMs: 180000 }, JSON.stringify([ENDURANCE_PERIOD])]);
      }
      const attemptId = await createActiveAttempt(userId, game.id);
      const read = (ms: number) => reconcileOwnedBonusAttempt(pool, { userId, attemptId, now: new Date(+NOW + ms) });
      const active = await read(0);
      const rule = active.rules.periods[0]!;
      expect(active.rules).not.toHaveProperty('careerSkaters');
      if (skill === 'challenge') {
        expect(active.career).toBeUndefined();
      } else {
        expect(active.career?.skater).toMatchObject({ resultMs: 700, puck: 0.7, shooterHz: 0.65 });
        expect(active.career).not.toHaveProperty('goalie');
      }
      await pool.query('update amateur_career set player=goalie,goalie=player where user_id=$1', [userId]);
      const play = (index: number, tapTime: number, wallMs = tapTime + (index - 1) * 700) => submitBonusShot(pool, {
        userId, attemptId, claimedShotIndex: index, claimedResult: index === 2 && skill !== 'marksmanship' ? 'save' : 'miss',
        input: { ...GOAL_INPUT, tapTime, shooterTapTime: tapTime - (index - 1) * 520 / 0.7 },
        now: new Date(+NOW + wallMs),
      });
      const first = await play(1, 1000);
      const saved = async () => (await pool.query(
        'select input_payload from shot_session where bonus_game_attempt_id=$1 order by shot_index', [attemptId],
      )).rows.map(row => row.input_payload);
      expect((await saved())[0]).toMatchObject({ goalieFrequency: rule.goalieFrequency, goalFrequency: rule.goalFrequency,
        puckSpeedPerMs: skill === 'challenge' ? rule.puckSpeedPerMs : 0.7 });
      if (skill === 'challenge') return;
      expect((await read(1900)).career?.skater).toEqual(active.career?.skater);
      if (skill === 'endurance') {
        const next = first.serverResult === 'goal' ? 1000 + 520 / 0.7 + 700 + 7000 : 7700;
        expect(first.attempt.goalWindowEndsAt).toBe(new Date(+NOW + next).toISOString());
      }
      await expect(play(2, 3100, 1900)).rejects.toMatchObject({ code: 'bonus_shot_time_invalid' });
      await play(2, 3100);
      const shots = await saved();
      expect(shots[1].shooterMotionTime).toBeCloseTo(3100 - 520 / 0.7);
      if (skill === 'rhythm') expect((await read(4500)).rhythmShots[1]!.travel).toBeCloseTo((3100 - 520 / 0.7) * 0.0013);
      if (skill !== 'endurance') {
        await expect(play(3, 19500)).rejects.toMatchObject({ code: 'bonus_shot_time_invalid' });
        expect(await saved()).toHaveLength(2);
      }
      if (skill === 'endurance') expect((await read(8400)).status).toBe('failed');
      else await abandonBonusAttempt(pool, { userId, attemptId, now: new Date(+NOW + 21000) });
      const result = await pool.query(
        "select activity, result from amateur_career_event where user_id=$1 and source='bonus'", [userId],
      );
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].activity.shots).toBe(2);
      expect(result.rows[0].activity.activeMs).toBe(skill === 'endurance' ? 7000 : 19600);
      expect(result.rows[0].result.goalie).toEqual({ total: 0, floor: 0 });
    },
  );

  it('settles concurrent retries of a target-reaching marksmanship shot exactly once', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(155);
    await pool.query('insert into amateur_career(user_id,version) values ($1,1)',[userId]);
    await pool.query('update users set daily_goals_total=100,amateur_onboarding_completed=true where id=$1',[userId]);
    const client=await pool.connect();
    try { await createCareerGoalie(client,userId); } finally { client.release(); }
    const attemptId = await createActiveAttempt(userId, game.id, NOW, ATTEMPT_SEED, 142);
    const input = {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(11_060),
      claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 11_060),
    };

    const responses = await Promise.all([
      submitBonusShot(pool, input),
      submitBonusShot(pool, input),
    ]);

    expect((await pool.query('select game_core_version from shot_session where bonus_game_attempt_id=$1',
      [attemptId])).rows).toEqual([{ game_core_version: 142 }]);
    expect(responses.map(r=>r.attempt.career?.gainedUnits)).toEqual([[900,900,0],[900,900,0]]);
    expect(responses.map(r=>r.attempt.career?.gainedLevels)).toEqual([[1.5,1.5,0],[1.5,1.5,0]]);
    expect(responses).toEqual([
      expect.objectContaining({ awardedPoints: 155, totalPoints: 155 }),
      expect.objectContaining({ awardedPoints: 155, totalPoints: 155 }),
    ]);
    expect(await storedMarksmanshipState(attemptId)).toEqual({
      total_points: 155,
      shots: 1,
      completions: 1,
      economy_events: 1,
      period_total: 155,
    });
  });

  it('accepts the recorded PlayView save using the same perspective session offsets', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id, NOW, RECORDED_ATTEMPT_SEED);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: RECORDED_CLIENT_SAVE_INPUT as SubmitBonusShotInput['input'],
      claimedResult: 'save',
      now: RECORDED_SHOT_AT,
    });

    expect(response).toMatchObject({
      serverResult: 'save',
      rewardGranted: null,
      attempt: { status: 'active', state: 'period_active', shotsTaken: 1, goals: 0 },
    });
    expect(
      resolvePerspectiveCourtShot(
        RECORDED_CLIENT_SAVE_INPUT,
        {
          id: 'bonus:shot-game-1:p1',
          name: 'Игра 1',
          pattern: 'linear',
          hp: 0,
          baseReward: 0,
          firstClearBonus: 0,
          speed: 0,
          amplitude: 1,
          frequency: 0.5,
          goalAmplitude: 220,
          goalFrequency: 0.45,
        },
        deriveShotSeed(RECORDED_ATTEMPT_SEED, 1, 1),
        1,
        STICK_NEUTRAL,
        getSessionPhaseOffsets(RECORDED_ATTEMPT_SEED),
      ).type,
    ).toBe('save');
  });

  it('rejects any shot index other than the authoritative period count plus one', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 2,
        input: GOAL_INPUT,
        claimedResult: 'goal',
        now: SHOT_AT,
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_index_mismatch', statusCode: 409 });
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(0);
  });

  it('rejects a challenge shot while the immutable fatigue snapshot is resting', async () => {
    const userId = await createUser();
    const game = await createFatigueChallengeGame();
    const attemptId = await createActiveAttempt(userId, game.id);

    await expect(submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: { ...GOAL_INPUT, tapTime: 40_500, shooterTapTime: 40_500 },
      claimedResult: 'miss',
      now: new Date(NOW.getTime() + 40_500),
    })).rejects.toMatchObject({ code: 'bonus_shot_time_invalid', statusCode: 409 });

    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(0);
  });

  it('accepts raw clocks after fatigue and derives motion from rules rather than client phase', async () => {
    const userId = await createUser();
    const game = await createFatigueChallengeGame();
    await pool.query(`update bonus_game set challenge_environment = challenge_environment || $2::jsonb where id = $1`,
      [game.id, JSON.stringify({ speedPhases: [
        { durationMs: 20_000, shooterMultiplier: 1, puckSpeedMultiplier: 1 },
        { durationMs: 20_000, shooterMultiplier: 1, puckSpeedMultiplier: 2 },
      ] })]);
    const attemptId = await createActiveAttempt(userId, game.id);
    const motionInput = { ...GOAL_INPUT, tapTime: 15_000, shooterTapTime: 15_000,
      shooterMotionTime: 14_250, shooterFrequency: 0.65, puckSpeedPerMs: 1.2,
      goalFrequency: 0.45, goalieFrequency: 0.5 };
    const result = resolvePerspectiveCourtShot(motionInput,
      buildBonusGoalieConfig('test', 'test', PERIODS[0]!),
      deriveShotSeed(ATTEMPT_SEED, 1, 1), 1, STICK_NEUTRAL,
      getSessionPhaseOffsets(ATTEMPT_SEED)).type;
    const response = await submitBonusShot(pool, { userId, attemptId, claimedShotIndex: 1,
      input: { ...motionInput, shooterMotionTime: 999_999 } as SubmitBonusShotInput['input'],
      claimedResult: result, now: new Date(NOW.getTime() + 15_000) });
    expect(response.attempt.currentPeriodShotsTaken).toBe(1);
    const stored = await pool.query('select input_payload from shot_session where bonus_game_attempt_id = $1', [attemptId]);
    expect(stored.rows[0].input_payload).toMatchObject({ shooterTapTime: 15_000,
      shooterMotionTime: 14_250, shooterFrequency: 0.65 });
    expect(response.attempt.currentPeriodShotPauses).toEqual([{ tapTime: 15_000, flightMs: 520 / 1.2 }]);
    const secondInput = { ...motionInput, tapTime: 26_000, shooterTapTime: 26_000 - 520 / 1.2,
      shooterMotionTime: 23_031.666666666668, puckSpeedPerMs: 2.4 };
    const secondResult = resolvePerspectiveCourtShot(secondInput,
      buildBonusGoalieConfig('test', 'test', PERIODS[0]!), deriveShotSeed(ATTEMPT_SEED, 1, 2),
      2, STICK_NEUTRAL, getSessionPhaseOffsets(ATTEMPT_SEED)).type;
    const second = await submitBonusShot(pool, { userId, attemptId, claimedShotIndex: 2,
      input: secondInput, claimedResult: secondResult, now: new Date(NOW.getTime() + 27_000) });
    expect(second.attempt.currentPeriodShotsTaken).toBe(2);
    expect(second.attempt.currentPeriodShotPauses).toEqual([
      { tapTime: 15_000, flightMs: 520 / 1.2 }, { tapTime: 26_000, flightMs: 520 / 2.4 },
    ]);
    await expect(submitBonusShot(pool, { userId, attemptId, claimedShotIndex: 3,
      input: { ...motionInput, tapTime: 1e12, shooterTapTime: 1e12 },
      claimedResult: 'miss', now: new Date(NOW.getTime() + 30_000) })).rejects.toMatchObject({
      code: 'bonus_shot_time_stale',
    });
  });

  it.each([
    {
      name: 'negative tap time',
      shotInput: { ...GOAL_INPUT, tapTime: -1 },
      now: SHOT_AT,
      code: 'bonus_shot_time_invalid',
      statusCode: 400,
    },
    {
      name: 'non-finite shooter time',
      shotInput: { ...GOAL_INPUT, shooterTapTime: Number.POSITIVE_INFINITY },
      now: SHOT_AT,
      code: 'bonus_shot_time_invalid',
      statusCode: 400,
    },
    {
      name: 'stale tap time',
      shotInput: { ...GOAL_INPUT, tapTime: 0, shooterTapTime: 0 },
      now: new Date('2026-08-23T12:00:20.000Z'),
      code: 'bonus_shot_time_stale',
      statusCode: 409,
    },
    {
      name: 'future tap time',
      shotInput: { ...GOAL_INPUT, tapTime: 4_000, shooterTapTime: 4_000 },
      now: SHOT_AT,
      code: 'bonus_shot_time_stale',
      statusCode: 409,
    },
    {
      name: 'independently forged shooter time',
      shotInput: { ...GOAL_INPUT, shooterTapTime: 0 },
      now: SHOT_AT,
      code: 'bonus_shot_time_invalid',
      statusCode: 400,
    },
  ])('rejects $name before any shot, aggregate, or reward mutation', async (testCase) => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: testCase.shotInput,
        claimedResult: 'goal',
        now: testCase.now,
      }),
    ).rejects.toMatchObject({ code: testCase.code, statusCode: testCase.statusCode });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('requires shooter time at the service boundary before any mutation', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: withoutShooterTime(),
        claimedResult: 'goal',
        now: SHOT_AT,
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_time_invalid', statusCode: 400 });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('rejects missing clocks before an expired attempt can reconcile or write a period log', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: withoutShooterTime(),
        claimedResult: 'goal',
        now: new Date('2026-08-23T12:05:01.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_time_invalid', statusCode: 400 });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it.each([
    { name: 'missing shooter time', shotInput: withoutShooterTime() },
    {
      name: 'non-finite tap time',
      shotInput: { ...GOAL_INPUT, tapTime: Number.POSITIVE_INFINITY },
    },
  ])('rejects $name on a completed duplicate before any mutation', async ({ shotInput }) => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: shotInput,
        claimedResult: 'goal',
        now: new Date('2026-08-23T12:00:10.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_time_invalid', statusCode: 400 });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('keeps speed, rhythm and endurance bonuses out of accuracy and adds only endurance to the index',async()=>{
    const {readShotStatistics}=await import('../../src/profile/shotStatistics.js');
    const userId=await createUser();
    const game=await createGame({targetGoals:1});
    const attemptId=await createActiveAttempt(userId,game.id);
    await submitBonusShot(pool,{userId,attemptId,claimedShotIndex:1,input:GOAL_INPUT,claimedResult:'goal',now:SHOT_AT});
    await pool.query('update bonus_game_period_log set duration_ms=180000 where attempt_id=$1',[attemptId]);
    const stats=()=>readShotStatistics(pool,userId);
    expect(await stats()).toMatchObject({index:null,indexGames:0,rateShots:0,rate:null});
    for(const skill of ['marksmanship','challenge','speed','rhythm']){
      await pool.query(`update bonus_game_attempt set rules_snapshot=jsonb_set(rules_snapshot,'{skillCode}',to_jsonb($2::text)) where id=$1`,[attemptId,skill]);
      const allowed=skill==='speed'||skill==='rhythm';
      const result=await stats();
      expect(result).toMatchObject({rateShots:allowed?1:0,index:null,recentShots:0,aimShots:0});
      if(allowed) expect(result.perMinute).toBeCloseTo(60000/(854+(PUCK_START.y-GOAL_OPENING.y)/PERIODS[0]!.puckSpeedPerMs));
    }
    await pool.query(`update bonus_game_attempt set rules_snapshot=jsonb_set(rules_snapshot,'{skillCode}','"endurance"') where id=$1`,[attemptId]);
    expect(await stats()).toMatchObject({indexGames:1,shots:0,aimShots:0,recentShots:0,rhythmPercent:null,rateShots:1,rateGoals:1});
    expect((await stats()).index).toBeCloseTo(7/180);
    const {rows}=await pool.query(`insert into day_pool(user_id,day_date,state,current_period,game_core_version,daily_seed)
      values ($1,current_date-2,'closed',1,156,'daily') returning id`,[userId]);
    const day=rows[0].id;
    await pool.query(`insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
      values ($1,1,now()-interval '2 hours',now(),1000,0,'quota')`,[day]);
    await pool.query(`insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version,created_at)
      select $1,'daily',$2,1,i,'cut',jsonb_build_object('official',jsonb_build_object('points',0,'elapsedMs',20000+2000*i)),
      'save',156,$3::timestamptz-interval '2 hours'+interval '2 seconds'*i from generate_series(1,1000) as i`,[userId,day,SHOT_AT]);
    const mixed=await stats();
    expect(mixed).toMatchObject({rateShots:1000,rateGoals:1,recentShots:1000,recentGoals:0});
    expect(mixed.rateMs).toBeCloseTo(999*2000+854+(PUCK_START.y-GOAL_OPENING.y)/PERIODS[0]!.puckSpeedPerMs);
  });

  it('keeps a valid completed-shot duplicate idempotently successful', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const before = await mutationSnapshot(userId, attemptId);

    const duplicate = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: new Date('2026-08-23T12:00:10.000Z'),
    });

    expect(duplicate).toMatchObject({
      serverResult: 'goal',
      rewardGranted: null,
      attempt: { status: 'completed', state: 'closed', shotsTaken: 1, goals: 1 },
    });
    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('rejects jointly forged first-shot clocks far behind the authoritative period timeline', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: { ...GOAL_INPUT, tapTime: 730, shooterTapTime: 730 },
        claimedResult: 'goal',
        now: new Date('2026-08-23T12:00:30.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_time_stale', statusCode: 409 });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('rejects a forged shooter phase after an accepted shot', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 3 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const before = await mutationSnapshot(userId, attemptId);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 2,
        input: { ...GOAL_INPUT, tapTime: 1_000, shooterTapTime: 800 },
        claimedResult: 'goal',
        now: new Date('2026-08-23T12:00:02.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_time_invalid', statusCode: 400 });

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
  });

  it('accepts the continuous scene and shooter clocks after one completed flight pause', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 3 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: SECOND_SHOT_INPUT,
      claimedResult: 'miss',
      now: new Date('2026-08-23T12:00:03.000Z'),
    });

    expect(response).toMatchObject({
      serverResult: 'miss',
      attempt: { status: 'active', state: 'period_active', shotsTaken: 2, goals: 1 },
    });
  });

  it('accepts the fourth shot after three daily-style result pauses', async () => {
    const userId = await createUser();
    const period = { ...PERIODS[0]!, shotsLimit: 10 };
    const game = await createGame({ targetGoals: 10, periods: [period] });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: SECOND_SHOT_INPUT,
      claimedResult: 'miss',
      now: SECOND_SHOT_AT,
    });
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 3,
      input: THIRD_SHOT_INPUT,
      claimedResult: 'miss',
      now: THIRD_SHOT_AT,
    });
    const fourthResult = resolvePerspectiveCourtShot(
      FOURTH_SHOT_INPUT,
      buildBonusGoalieConfig('shot-game-1', 'Игра 1', period),
      deriveShotSeed(ATTEMPT_SEED, 1, 4),
      4,
      STICK_NEUTRAL,
      getSessionPhaseOffsets(ATTEMPT_SEED),
    ).type;

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 4,
      input: FOURTH_SHOT_INPUT,
      claimedResult: fourthResult,
      now: FOURTH_SHOT_AT,
    });

    expect(response.attempt).toMatchObject({
      status: 'active',
      state: 'period_active',
      shotsTaken: 4,
    });
  });

  it('accepts thirty shots when real browser result pauses run slightly longer than one second', async () => {
    const userId = await createUser();
    const period = { ...PERIODS[0]!, shotsLimit: 40 };
    const game = await createGame({ targetGoals: 40, periods: [period] });
    const attemptId = await createActiveAttempt(userId, game.id);
    const flightMs = (PUCK_START.y - GOAL_OPENING.y) / period.puckSpeedPerMs;

    for (let shotIndex = 1; shotIndex <= 30; shotIndex += 1) {
      const previousShots = shotIndex - 1;
      const wallElapsedMs = shotIndex * 3_000;
      const tapTime = wallElapsedMs - previousShots * 1_150;
      const input: ShotInput = {
        tapTime,
        shooterTapTime: tapTime - previousShots * (flightMs + 10),
        puckSpeedPerMs: period.puckSpeedPerMs,
        shooterFrequency: period.shooterFrequency,
        goalieFrequency: period.goalieFrequency,
        goalFrequency: period.goalFrequency,
      };
      const claimedResult = resolvePerspectiveCourtShot(
        input,
        buildBonusGoalieConfig('shot-game-1', 'Игра 1', period),
        deriveShotSeed(ATTEMPT_SEED, 1, shotIndex),
        shotIndex,
        STICK_NEUTRAL,
        getSessionPhaseOffsets(ATTEMPT_SEED),
      ).type;

      await submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: shotIndex,
        input,
        claimedResult,
        now: new Date(NOW.getTime() + wallElapsedMs),
      });
    }

    const attempt = await pool.query<{ shots_taken: number }>(
      'select shots_taken::int from bonus_game_attempt where id = $1',
      [attemptId],
    );
    expect(attempt.rows[0]?.shots_taken).toBe(30);
  });

  it('keeps accepting an admin-sized period when browser rendering delays accumulate like daily play', async () => {
    // A location image decode, background tab, or slow phone may stretch the visual result pause.
    // Daily play tolerates that drift; bonus rules edited to longer periods must not become
    // unplayable only because the client clock falls behind the wall clock over many shots.
    const userId = await createUser();
    const period = { ...PERIODS[0]!, durationMs: 300_000, shotsLimit: 50 };
    const game = await createGame({ targetGoals: 50, periods: [period] });
    const attemptId = await createActiveAttempt(userId, game.id);
    const flightMs = (PUCK_START.y - GOAL_OPENING.y) / period.puckSpeedPerMs;

    for (let shotIndex = 1; shotIndex <= 30; shotIndex += 1) {
      const previousShots = shotIndex - 1;
      const wallElapsedMs = shotIndex * 3_000;
      const tapTime = wallElapsedMs - previousShots * 1_600;
      const input: ShotInput = {
        tapTime,
        shooterTapTime: tapTime - previousShots * flightMs,
        puckSpeedPerMs: period.puckSpeedPerMs,
        shooterFrequency: period.shooterFrequency,
        goalieFrequency: period.goalieFrequency,
        goalFrequency: period.goalFrequency,
      };
      const claimedResult = resolvePerspectiveCourtShot(
        input,
        buildBonusGoalieConfig('shot-game-1', 'Игра 1', period),
        deriveShotSeed(ATTEMPT_SEED, 1, shotIndex),
        shotIndex,
        STICK_NEUTRAL,
        getSessionPhaseOffsets(ATTEMPT_SEED),
      ).type;

      await submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: shotIndex,
        input,
        claimedResult,
        now: new Date(NOW.getTime() + wallElapsedMs),
      });
    }

    const attempt = await pool.query<{ shots_taken: number }>(
      'select shots_taken::int from bonus_game_attempt where id = $1',
      [attemptId],
    );
    expect(attempt.rows[0]?.shots_taken).toBe(30);
  });

  it('keeps accepting any admin-sized shot count with small per-shot renderer drift', async () => {
    const userId = await createUser();
    const period = { ...PERIODS[0]!, durationMs: 600_000, shotsLimit: 100 };
    const game = await createGame({ targetGoals: 100, periods: [period] });
    const attemptId = await createActiveAttempt(userId, game.id);
    const flightMs = (PUCK_START.y - GOAL_OPENING.y) / period.puckSpeedPerMs;

    for (let shotIndex = 1; shotIndex <= 100; shotIndex += 1) {
      const previousShots = shotIndex - 1;
      const wallElapsedMs = shotIndex * 3_000;
      const tapTime = wallElapsedMs - previousShots * 1_000;
      const input: ShotInput = {
        tapTime,
        // A late animation frame adds a few milliseconds to every rendered
        // flight. That drift must not become an index-dependent rejection.
        shooterTapTime: tapTime - previousShots * (flightMs + 25),
        puckSpeedPerMs: period.puckSpeedPerMs,
        shooterFrequency: period.shooterFrequency,
        goalieFrequency: period.goalieFrequency,
        goalFrequency: period.goalFrequency,
      };
      const claimedResult = resolvePerspectiveCourtShot(
        input,
        buildBonusGoalieConfig('shot-game-1', 'Игра 1', period),
        deriveShotSeed(ATTEMPT_SEED, 1, shotIndex),
        shotIndex,
        STICK_NEUTRAL,
        getSessionPhaseOffsets(ATTEMPT_SEED),
      ).type;

      await submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: shotIndex,
        input,
        claimedResult,
        now: new Date(NOW.getTime() + wallElapsedMs),
      });
    }

    const attempt = await pool.query<{ shots_taken: number }>(
      'select shots_taken::int from bonus_game_attempt where id = $1',
      [attemptId],
    );
    expect(attempt.rows[0]?.shots_taken).toBe(100);
  });

  it('accepts resumed clocks derived from authoritative elapsed time and accepted pauses', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 3 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const resumed = await startOrResumeBonusAttempt(pool, {
      userId,
      gameId: game.id,
      now: new Date('2026-08-23T12:00:10.000Z'),
      seedSecret: SEED_SECRET,
    });
    expect(resumed).toMatchObject({ created: false, attempt: { id: attemptId, shotsTaken: 1 } });

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: { ...GOAL_INPUT, tapTime: 9_000, shooterTapTime: 8_566.666_666_666_666 },
      claimedResult: 'miss',
      now: new Date('2026-08-23T12:00:10.000Z'),
    });

    expect(response).toMatchObject({
      serverResult: 'miss',
      attempt: { status: 'active', state: 'period_active', shotsTaken: 2, goals: 1 },
    });
  });

  it('closes a nonfinal period at quota in the accepted-shot transaction and keeps duplicate retry idempotent', async () => {
    const userId = await createUser();
    const secondPeriod: BonusPeriodRule = { ...PERIODS[0]!, periodNumber: 2 };
    const game = await createGame({ targetGoals: 5, periods: [PERIODS[0]!, secondPeriod] });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: SECOND_SHOT_INPUT,
      claimedResult: 'miss',
      now: SECOND_SHOT_AT,
    });

    const finalInput = {
      userId,
      attemptId,
      claimedShotIndex: 3,
      input: THIRD_SHOT_INPUT,
      claimedResult: 'miss' as const,
      now: THIRD_SHOT_AT,
    };
    const response = await submitBonusShot(pool, finalInput);

    expect(response).toMatchObject({
      serverResult: 'miss',
      rewardGranted: null,
      attempt: {
        status: 'active',
        state: 'break_active',
        currentPeriod: 1,
        periodStartedAt: null,
        breakStartedAt: THIRD_SHOT_AT.toISOString(),
        closedAt: null,
        shotsTaken: 3,
        currentPeriodShotsTaken: 3,
        goals: 1,
      },
    });
    const period = await pool.query<{
      shots_taken: number;
      goals: number;
      closed_reason: string;
      ended_at: Date;
    }>(
      `select shots_taken, goals, closed_reason, ended_at
         from bonus_game_period_log
        where attempt_id = $1`,
      [attemptId],
    );
    expect(period.rows).toEqual([
      { shots_taken: 3, goals: 1, closed_reason: 'quota', ended_at: THIRD_SHOT_AT },
    ]);
    const beforeDuplicate = await mutationSnapshot(userId, attemptId);

    const duplicate = await submitBonusShot(pool, finalInput);

    expect(duplicate).toMatchObject({
      serverResult: 'miss',
      rewardGranted: null,
      attempt: { status: 'active', state: 'break_active', currentPeriodShotsTaken: 3 },
    });
    expect(await mutationSnapshot(userId, attemptId)).toEqual(beforeDuplicate);
  });

  it('keeps the current and best goal streak when the next period starts', async () => {
    const userId = await createUser();
    const periods: BonusPeriodRule[] = [
      { ...PERIODS[0]!, shotsLimit: 1 },
      { ...PERIODS[0]!, periodNumber: 2, shotsLimit: 1 },
    ];
    const game = await createGame({ targetGoals: 2, periods, requiredGoalStreak: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);

    const firstPeriod = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    expect(firstPeriod.attempt).toMatchObject({
      state: 'break_active',
      currentGoalStreak: 1,
      bestGoalStreak: 1,
    });

    const secondPeriod = await startBonusPeriod(pool, {
      userId,
      attemptId,
      now: new Date('2026-08-23T12:00:32.000Z'),
    });
    expect(secondPeriod).toMatchObject({
      state: 'period_active',
      currentPeriod: 2,
      currentGoalStreak: 1,
      bestGoalStreak: 1,
    });
  });

  it('fails the attempt at final-period quota in the accepted-shot transaction and keeps duplicate retry idempotent', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: SECOND_SHOT_INPUT,
      claimedResult: 'miss',
      now: SECOND_SHOT_AT,
    });
    const finalInput = {
      userId,
      attemptId,
      claimedShotIndex: 3,
      input: THIRD_SHOT_INPUT,
      claimedResult: 'miss' as const,
      now: THIRD_SHOT_AT,
    };

    const response = await submitBonusShot(pool, finalInput);

    expect(response).toMatchObject({
      serverResult: 'miss',
      rewardGranted: null,
      attempt: {
        status: 'failed',
        state: 'closed',
        currentPeriod: 1,
        periodStartedAt: null,
        breakStartedAt: null,
        closedAt: THIRD_SHOT_AT.toISOString(),
        shotsTaken: 3,
        currentPeriodShotsTaken: 3,
        goals: 1,
      },
    });
    const beforeDuplicate = await mutationSnapshot(userId, attemptId);

    const duplicate = await submitBonusShot(pool, finalInput);

    expect(duplicate).toMatchObject({
      serverResult: 'miss',
      rewardGranted: null,
      attempt: { status: 'failed', state: 'closed', currentPeriodShotsTaken: 3 },
    });
    expect(await mutationSnapshot(userId, attemptId)).toEqual(beforeDuplicate);
    expect(beforeDuplicate.periodLogs).toBe(1);
    expect(beforeDuplicate.economyEvents).toBe(0);
  });

  it('completes instead of failing when the target is reached on the quota-edge shot', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 3 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: {
        ...SECOND_SHOT_INPUT,
        tapTime: 1_940,
        shooterTapTime: 1_506.666_666_666_666_5,
      },
      claimedResult: 'goal',
      now: new Date('2026-08-23T12:00:02.854Z'),
    });
    const quotaEdgeInput = {
      userId,
      attemptId,
      claimedShotIndex: 3,
      input: {
        ...THIRD_SHOT_INPUT,
        tapTime: 2_212,
        shooterTapTime: 1_345.333_333_333_333_5,
      },
      claimedResult: 'goal' as const,
      now: new Date('2026-08-23T12:00:04.117Z'),
    };

    const response = await submitBonusShot(pool, quotaEdgeInput);

    expect(response).toMatchObject({
      serverResult: 'goal',
      rewardGranted: { coins: 100, stars: 1, experience: 50 },
      attempt: {
        status: 'completed',
        state: 'closed',
        shotsTaken: 3,
        currentPeriodShotsTaken: 3,
        goals: 3,
      },
    });
    const period = await pool.query<{ closed_reason: string }>(
      'select closed_reason from bonus_game_period_log where attempt_id = $1',
      [attemptId],
    );
    expect(period.rows).toEqual([{ closed_reason: 'target_reached' }]);
    const beforeDuplicate = await mutationSnapshot(userId, attemptId);

    const duplicate = await submitBonusShot(pool, quotaEdgeInput);

    expect(duplicate).toMatchObject({
      serverResult: 'goal',
      rewardGranted: null,
      attempt: { status: 'completed', state: 'closed', rewardGranted: true },
    });
    expect(await mutationSnapshot(userId, attemptId)).toEqual(beforeDuplicate);
    expect(beforeDuplicate.periodLogs).toBe(1);
    expect(beforeDuplicate.economyEvents).toBe(1);
  });

  it('rejects an unsupported game-core version before mutating shot or reward state', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await pool.query(
      `update bonus_game_attempt
          set game_core_version = $2
        where id = $1`,
      [attemptId, GAME_CORE_VERSION + 1],
    );
    await pool.query('delete from user_currency_account where user_id = $1', [userId]);
    const before = await mutationSnapshot(userId, attemptId);

    const [submission] = await Promise.allSettled([
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: GOAL_INPUT,
        claimedResult: 'goal',
        now: SHOT_AT,
      }),
    ]);

    expect(await mutationSnapshot(userId, attemptId)).toEqual(before);
    expect(submission).toMatchObject({
      status: 'rejected',
      reason: { code: 'bonus_game_core_version_mismatch', statusCode: 409 },
    });
  });

  it('settles and retries a legacy marksmanship attempt after the scoring-v2 release', async () => {
    const userId = await createUser();
    const game = await createMarksmanshipGame(155);
    const legacyScoring = {
      scanStepMs: 10,
      counterDirectionBonus: 15,
      counterDirectionGoalDistance: 24,
      brackets: DEFAULT_MARKSMANSHIP_SCORING_RULES.brackets,
    };
    await pool.query(
      `update bonus_game
          set qualification_rules = jsonb_set(qualification_rules, '{scoring}', $2::jsonb)
        where id = $1`,
      [game.id, JSON.stringify(legacyScoring)],
    );
    const attemptId = await createActiveAttempt(userId, game.id);
    await pool.query(
      `update bonus_game_attempt
          set game_core_version = 62
        where id = $1`,
      [attemptId],
    );

    const miss = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: marksmanshipInput(500),
      claimedResult: 'miss',
      now: new Date(NOW.getTime() + 500),
    });
    expect(miss).toMatchObject({
      serverResult: 'miss',
      awardedPoints: 0,
      attempt: { status: 'active', gameCoreVersion: 62 },
    });

    const goalInput = { ...marksmanshipInput(916), shooterTapTime: 500 };
    const goalRequest = {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: goalInput,
      claimedResult: 'goal' as const,
      now: new Date(NOW.getTime() + 1_916),
    };
    const response = await submitBonusShot(pool, goalRequest);
    const retry = await submitBonusShot(pool, goalRequest);

    expect(response).toMatchObject({
      serverResult: 'goal',
      awardedPoints: 155,
      scoreDetails: { situationBonus: 0, seriesBonus: 0 },
      attempt: { status: 'completed', gameCoreVersion: 62 },
    });
    expect(retry).toMatchObject({
      serverResult: response.serverResult,
      awardedPoints: response.awardedPoints,
      totalPoints: response.totalPoints,
      scoreDetails: response.scoreDetails,
      rewardGranted: null,
      attempt: { status: 'completed', gameCoreVersion: 62 },
    });
  });

  it('persists mismatch audit while rejecting the unaccepted shot', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: GOAL_INPUT,
        claimedResult: 'save',
        now: SHOT_AT,
      }),
    ).rejects.toMatchObject({ code: 'bonus_shot_result_mismatch', statusCode: 409 });

    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(0);
    const audit = await pool.query<{ payload: Record<string, unknown>; created_at: Date }>(
      `select payload, created_at
         from event_log
        where user_id = $1 and type = 'shot_mismatch'`,
      [userId],
    );
    expect(audit.rows[0]?.payload).toEqual({
      mode: 'bonus',
      bonus_game_attempt_id: attemptId,
      period_number: 1,
      shot_index: 1,
      claimed_result: 'save',
      server_result: 'goal',
    });
    expect(audit.rows[0]?.created_at).toEqual(SHOT_AT);
  });

  it('grants first-clear currencies atomically without unlocking a home arena', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });

    expect(response).toMatchObject({
      serverResult: 'goal',
      rewardGranted: { coins: 100, stars: 1, experience: 50 },
      attempt: {
        status: 'completed',
        state: 'closed',
        closedAt: SHOT_AT.toISOString(),
        shotsTaken: 1,
        goals: 1,
      },
    });
    expect(await balances(userId)).toEqual({ coins: 120, stars: 6, experience: 60 });
    expect(
      await countRows('user_bonus_game_completion', 'user_id = $1 and bonus_game_id = $2', [
        userId,
        game.id,
      ]),
    ).toBe(1);
    expect(
      await countRows('user_arena_unlock', 'user_id = $1 and arena_theme_id = $2', [
        userId,
        game.arenaId,
      ]),
    ).toBe(0);
    expect(
      await countRows('currency_ledger', "user_id = $1 and reason = 'bonus_game_reward'", [userId]),
    ).toBe(1);
    const period = await pool.query<{
      shots_taken: number;
      goals: number;
      closed_reason: string;
      ended_at: Date;
    }>(
      `select shots_taken, goals, closed_reason, ended_at
         from bonus_game_period_log
        where attempt_id = $1`,
      [attemptId],
    );
    expect(period.rows[0]).toEqual({
      shots_taken: 1,
      goals: 1,
      closed_reason: 'target_reached',
      ended_at: SHOT_AT,
    });
  });

  it('rolls back the final shot and partial balances if first-clear persistence fails', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await pool.query(
      `update bonus_game_attempt
          set reward_snapshot = '{"coins":100,"stars":-1000,"experience":50}'::jsonb
        where id = $1`,
      [attemptId],
    );

    await expect(
      submitBonusShot(pool, {
        userId,
        attemptId,
        claimedShotIndex: 1,
        input: GOAL_INPUT,
        claimedResult: 'goal',
        now: SHOT_AT,
      }),
    ).rejects.toMatchObject({ code: '23514' });

    expect(await balances(userId)).toEqual({ coins: 20, stars: 5, experience: 10 });
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(0);
    expect(await countRows('user_bonus_game_completion', 'attempt_id = $1', [attemptId])).toBe(0);
    const attempt = await pool.query<{ status: string; state: string; shots_taken: number }>(
      `select status, state, shots_taken
         from bonus_game_attempt
        where id = $1`,
      [attemptId],
    );
    expect(attempt.rows[0]).toEqual({
      status: 'active',
      state: 'period_active',
      shots_taken: 0,
    });
  });

  it('completes a replay with zero newly granted reward', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    const firstAttemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId: firstAttemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const afterFirstClear = await balances(userId);

    const replayStartedAt = new Date('2026-08-23T12:01:00.000Z');
    const replayAttemptId = await createActiveAttempt(userId, game.id, replayStartedAt);
    const replay = await submitBonusShot(pool, {
      userId,
      attemptId: replayAttemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: new Date('2026-08-23T12:01:01.000Z'),
    });

    expect(replay).toMatchObject({
      serverResult: 'goal',
      rewardGranted: null,
      attempt: { status: 'completed', state: 'closed' },
    });
    expect(await balances(userId)).toEqual(afterFirstClear);
    expect(
      await countRows(
        'bonus_game_economy_event',
        "user_id = $1 and bonus_game_id = $2 and kind = 'first_clear_reward'",
        [userId, game.id],
      ),
    ).toBe(1);
  });

  it('completes after a catalogue reset preserved the reward event but removed completion', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 1 });
    await pool.query(
      `update users
          set xp = 6, experience = 60
        where id = $1`,
      [userId],
    );
    await pool.query(
      `update user_currency_account
          set balance = 120
        where user_id = $1`,
      [userId],
    );
    await pool.query(
      `insert into currency_ledger
         (user_id, reason, available_delta, reserved_delta,
          balance_after, reserved_after, metadata, created_at)
       values ($1, 'bonus_game_reward', 100, 0, 120, 0,
               jsonb_build_object('bonus_game_id', $2::text), $3)`,
      [userId, game.id, NOW],
    );
    await pool.query(
      `insert into bonus_game_economy_event
         (user_id, bonus_game_id, attempt_id, kind,
          coins_delta, stars_delta, experience_delta,
          coins_after, stars_after, experience_after, snapshot, created_at)
       values ($1, $2, null, 'first_clear_reward',
               100, 1, 50, 120, 6, 60,
               '{"coins":100,"stars":1,"experience":50}'::jsonb, $3)`,
      [userId, game.id, NOW],
    );
    const attemptId = await createActiveAttempt(userId, game.id);

    const response = await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });

    expect(response).toMatchObject({
      serverResult: 'goal',
      rewardGranted: null,
      attempt: {
        status: 'completed',
        state: 'closed',
        rewardGranted: false,
        shotsTaken: 1,
        goals: 1,
      },
    });
    expect(await balances(userId)).toEqual({ coins: 120, stars: 6, experience: 60 });
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(1);
    expect(await countRows('user_bonus_game_completion', 'attempt_id = $1', [attemptId])).toBe(1);
    expect(
      await countRows(
        'bonus_game_economy_event',
        "user_id = $1 and bonus_game_id = $2 and kind = 'first_clear_reward'",
        [userId, game.id],
      ),
    ).toBe(1);
    expect(
      await countRows('currency_ledger', "user_id = $1 and reason = 'bonus_game_reward'", [userId]),
    ).toBe(1);
  });

  it('grants the first-clear reward once when the final shot is submitted concurrently', async () => {
    const userId = await createUser();
    const game = await createGame({ targetGoals: 2 });
    const attemptId = await createActiveAttempt(userId, game.id);
    await submitBonusShot(pool, {
      userId,
      attemptId,
      claimedShotIndex: 1,
      input: GOAL_INPUT,
      claimedResult: 'goal',
      now: SHOT_AT,
    });
    const finalShotInput = {
      userId,
      attemptId,
      claimedShotIndex: 2,
      input: {
        ...GOAL_INPUT,
        tapTime: 1_940,
        shooterTapTime: 1_506.666_666_666_666_5,
      },
      claimedResult: 'goal' as const,
      now: new Date('2026-08-23T12:00:02.854Z'),
    };

    const results = await Promise.allSettled([
      submitBonusShot(pool, finalShotInput),
      submitBonusShot(pool, finalShotInput),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    const rewards = results.map((result) =>
      result.status === 'fulfilled' ? result.value.rewardGranted : undefined,
    );
    expect(rewards).toContainEqual({ coins: 100, stars: 1, experience: 50 });
    expect(rewards).toContain(null);
    expect(
      await countRows(
        'bonus_game_economy_event',
        "user_id = $1 and bonus_game_id = $2 and kind = 'first_clear_reward'",
        [userId, game.id],
      ),
    ).toBe(1);
    expect(await countRows('shot_session', 'bonus_game_attempt_id = $1', [attemptId])).toBe(2);
    expect(await balances(userId)).toEqual({ coins: 120, stars: 6, experience: 60 });
  });
});
