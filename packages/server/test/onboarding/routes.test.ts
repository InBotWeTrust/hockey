import { once } from 'node:events';
import { visitorState } from '../../src/bar/visitorService.js';
import { effectiveAmateurSkill, barDarts, barPool, barCheckers, barBattleship, durak } from '@hockey/game-core';
import { practiceDrills,practiceDefense,practiceSlalom,practiceRewards,amateurSkillLevel } from '@hockey/game-core';
import * as aimProfile from '../../src/profile/aim.js';
import { getGameplayLockState } from '../../src/duel/gameplayLocks.js';
import { playCareerDay } from './gameDay.js';
import { playCareerWeek } from './gameWeek.js';
import { playCareerMonth } from './gameMonth.js';
import { checkBusyDay, type BusySetup } from './busyDay.js';
import { getUserPublicProfile } from '../../src/chat/service.js';
import { settleVerifiedGym } from '../../src/progression/gym.js';
import type { AmateurActivity } from '@hockey/game-core';
import { recordCareerActivity } from '../../src/progression/career.js';
import { grantStatAchievements } from '../../src/achievements/service.js';
import { assertFullAmateurAccess } from '../../src/profile/amateurAccess.js';
import {DEFAULT_INITIAL_TRAINING_CONFIG} from '../../src/duel/training/initialCourse.js';
import { createHmac, randomUUID } from 'node:crypto';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  classicShot, classicMotion, deriveShotSeed, resolvePerspectiveCourtShot, STICK_NEUTRAL,
  GAME_CORE_VERSION,
  getGoalie,
  getSessionPhaseOffsets,
  resolveEmptyGoalShot,
  type ShotInput,
  type ShotResult,
} from '@hockey/game-core';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJwt } from '../../src/auth/jwt.js';
import { buildApp } from '../../src/app.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  createTestPool,
  createTestRedis,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
  resetRedis,
} from '../helpers/testDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../db/migrations');
const JWT_SECRET = 'onboarding-access-secret-at-least-16';
const REFRESH_SECRET = 'onboarding-refresh-secret-at-least-16';
const DAILY_SEED_SECRET = 'onboarding-daily-seed-at-least-16';

type ChainKey = 'beginner' | 'amateur';

interface StepSpec {
  position: number;
  kind: 'informational' | 'tutorial_shot';
  tutorial?: {
    shooterFrequency: number;
    goalieFrequency: number;
    goalFrequency: number;
  };
}

interface PublishedChain {
  versionId: string;
  stepIds: string[];
}

interface TutorialSpeeds {
  shooterFrequency: number;
  goalieFrequency: number;
  goalFrequency: number;
}

function findTutorialInput(
  seed: string,
  speeds: TutorialSpeeds,
  wanted: ShotResult['type'],
  rejectedSpeeds?: TutorialSpeeds,
): ShotInput {
  const goalie = getGoalie('rookie');
  const phaseOffsets = getSessionPhaseOffsets(seed);
  for (let tapTime = 0; tapTime <= 60_000; tapTime += 5) {
    const input = { tapTime, shooterTapTime: tapTime, ...speeds };
    const serverResult = resolveEmptyGoalShot(input, goalie, phaseOffsets).type;
    const rejectedOverrideResult = rejectedSpeeds
      ? resolveEmptyGoalShot(
          { tapTime, shooterTapTime: tapTime, ...rejectedSpeeds },
          goalie,
          phaseOffsets,
        ).type
      : undefined;
    if (serverResult === wanted && rejectedOverrideResult !== wanted) {
      return input;
    }
  }
  throw new Error(`no ${wanted} tutorial input found`);
}

describe.skipIf(!hasIntegrationEnv)('onboarding lifecycle routes', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  let mediaOwnerId: string;

  beforeAll(async () => {
    const initPool = createTestPool();
    await resetDatabase(initPool);
    await applyMigrations(initPool, MIGRATIONS_DIR);
    await initPool.end();
    const redis = createTestRedis();
    await resetRedis(redis);
    redis.disconnect();

    app = await buildApp({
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
    });
    pool = app.pg;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await pool.query('truncate users restart identity cascade');
    await pool.query(
      `insert into onboarding_chain (key, enforcement_enabled)
       values ('beginner', false), ('amateur', false)
       on conflict (key) do nothing`,
    );
    await pool.query(
      'update onboarding_chain set enforcement_enabled = false, current_published_version_id = null',
    );
    await pool.query('delete from onboarding_version');
    await pool.query(`delete from media_objects where purpose = 'onboarding_image'`);
    const mediaOwner = await pool.query<{ id: string }>(
      `insert into users
         (id, display_name, timezone, beginner_onboarding_completed, amateur_onboarding_completed)
       values ($1, 'Onboarding media owner', 'Europe/Moscow', true, true)
       returning id`,
      [randomUUID()],
    );
    mediaOwnerId = mediaOwner.rows[0]!.id;
  });

  async function createUser(level: 1 | 2 = 1) {
    const user = await pool.query<{ id: string }>(
      `insert into users
         (id, display_name, timezone, level, beginner_onboarding_completed, amateur_onboarding_completed)
       values ($1, $2, 'Europe/Moscow', $3, false, false)
       returning id`,
      [randomUUID(), `Onboarding ${randomUUID()}`, level],
    );
    const userId = user.rows[0]!.id;
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    return {
      userId,
      authorization: `Bearer ${await jwt.issueAccessToken({ sub: userId })}`,
    };
  }

  async function publishChain(
    chain: ChainKey,
    steps: StepSpec[] = [{ position: 1, kind: 'informational' }],
  ): Promise<PublishedChain> {
    const version = await pool.query<{ id: string }>(
      `insert into onboarding_version (chain_key, status, published_at)
       values ($1, 'published', now())
       returning id`,
      [chain],
    );
    const versionId = version.rows[0]!.id;
    const stepIds: string[] = [];

    for (const step of steps) {
      if (step.kind === 'informational') {
        const media = await pool.query<{ id: string }>(
          `insert into media_objects
             (owner_user_id, purpose, object_key, url, content_type, size_bytes)
           values ($1, 'onboarding_image', $2, $3, 'image/webp', 1)
           returning id`,
          [mediaOwnerId, `onboarding/${randomUUID()}.webp`, `/onboarding-${randomUUID()}.webp`],
        );
        const inserted = await pool.query<{ id: string }>(
          `insert into onboarding_step
             (version_id, position, kind, title, description, cta_label, media_object_id)
           values ($1, $2, 'informational', $3, $4, 'Далее', $5)
           returning id`,
          [
            versionId,
            step.position,
            `${chain} info ${step.position}`,
            `Описание ${step.position}`,
            media.rows[0]!.id,
          ],
        );
        stepIds.push(inserted.rows[0]!.id);
      } else {
        const inserted = await pool.query<{ id: string }>(
          `insert into onboarding_step
             (version_id, position, kind, title, description, cta_label, tutorial_config)
           values ($1, $2, 'tutorial_shot', $3, $4, 'Бросить', $5::jsonb)
           returning id`,
          [
            versionId,
            step.position,
            `${chain} tutorial ${step.position}`,
            `Тренировка ${step.position}`,
            JSON.stringify(
              step.tutorial ?? {
                shooterFrequency: 0.5,
                goalieFrequency: 0.6,
                goalFrequency: 0.7,
              },
            ),
          ],
        );
        stepIds.push(inserted.rows[0]!.id);
      }
    }

    await pool.query(
      `update onboarding_chain
          set enforcement_enabled = true, current_published_version_id = $2
        where key = $1`,
      [chain, versionId],
    );
    return { versionId, stepIds };
  }

  async function start(authorization: string, clientSessionId: string) {
    return app.inject({
      method: 'POST',
      url: '/onboarding/start',
      headers: { authorization },
      payload: { clientSessionId },
    });
  }

  async function view(authorization: string, runId: string, stepId: string) {
    return app.inject({
      method: 'POST',
      url: `/onboarding/runs/${runId}/steps/${stepId}/view`,
      headers: { authorization },
    });
  }

  async function complete(authorization: string, runId: string) {
    return app.inject({
      method: 'POST',
      url: `/onboarding/runs/${runId}/complete`,
      headers: { authorization },
    });
  }

  async function startTutorial(authorization: string, runId: string) {
    return app.inject({
      method: 'POST',
      url: `/onboarding/runs/${runId}/tutorial/start`,
      headers: { authorization },
    });
  }

  async function submitTutorialShot(
    authorization: string,
    runId: string,
    payload: {
      shotIndex: number;
      input: ShotInput;
      claimedResult: ShotResult['type'];
    },
  ) {
    return app.inject({
      method: 'POST',
      url: `/onboarding/runs/${runId}/tutorial/shot`,
      headers: { authorization },
      payload,
    });
  }

  async function gameStateSnapshot(userId: string) {
    const { rows } = await pool.query(
      `select u.level,
              u.xp,
              u.experience,
              u.lifetime_shots_total,
              u.lifetime_goals_total,
              (select to_jsonb(currency) - array['created_at', 'updated_at']::text[]
                 from user_currency_account currency where currency.user_id = u.id) as currency,
              (select count(*)::int from goalie_progress where user_id = u.id) as goalie_progress,
              (select count(*)::int from user_achievements where user_id = u.id) as achievements,
              (select count(*)::int from achievement_progress where user_id = u.id) as achievement_progress,
              (select count(*)::int from shot_session where user_id = u.id) as shots,
              (select count(*)::int from day_pool where user_id = u.id) as daily_sessions,
              (select count(*)::int from period_log log
                join day_pool daily on daily.id = log.day_pool_id
               where daily.user_id = u.id) as daily_periods,
              (select count(*)::int from training_session where user_id = u.id) as training_sessions,
              (select count(*)::int from bonus_game_attempt where user_id = u.id) as bonus_attempts,
              (select count(*)::int from bonus_game_period_log log
                join bonus_game_attempt attempt on attempt.id = log.attempt_id
               where attempt.user_id = u.id) as bonus_periods,
              (select count(*)::int from bonus_game_economy_event where user_id = u.id) as bonus_economy,
              (select count(*)::int from user_bonus_game_completion where user_id = u.id) as bonus_completions,
              (select count(*)::int from amateur_duel_match
                where challenger_user_id = u.id or opponent_user_id = u.id) as duel_matches,
              (select count(*)::int from amateur_duel_participant where user_id = u.id) as duel_participations,
              (select count(*)::int from amateur_duel_period_log where user_id = u.id) as duel_periods,
              (select count(*)::int from amateur_duel_rating where user_id = u.id) as duel_ratings,
              (select count(*)::int from amateur_duel_matchmaking_ticket where user_id = u.id) as duel_tickets,
              (select count(*)::int from currency_ledger where user_id = u.id) as currency_events
         from users u
        where u.id = $1`,
      [userId],
    );
    return rows[0];
  }

  async function addTutorialAttempt(input: {
    runId: string;
    userId: string;
    versionId: string;
    stepId: string;
  }) {
    await pool.query(
      `insert into onboarding_event
         (run_id, user_id, chain_key, version_id, step_id, kind, result, attempt_number)
       values ($1, $2, 'beginner', $3, $4, 'tutorial_attempt', 'goal', 1)`,
      [input.runId, input.userId, input.versionId, input.stepId],
    );
  }

  it('requires authentication for every public lifecycle endpoint', async () => {
    const runId = randomUUID();
    const stepId = randomUUID();
    const requests = [
      app.inject({ method: 'GET', url: '/onboarding/required' }),
      app.inject({
        method: 'POST',
        url: '/onboarding/start',
        payload: { clientSessionId: randomUUID() },
      }),
      app.inject({ method: 'POST', url: `/onboarding/runs/${runId}/steps/${stepId}/view` }),
      app.inject({ method: 'POST', url: `/onboarding/runs/${runId}/tutorial/start` }),
      app.inject({
        method: 'POST',
        url: `/onboarding/runs/${runId}/tutorial/shot`,
        payload: {
          shotIndex: 1,
          input: { tapTime: 0, shooterTapTime: 0 },
          claimedResult: 'miss',
        },
      }),
      app.inject({ method: 'POST', url: `/onboarding/runs/${runId}/complete` }),
    ];

    for (const response of await Promise.all(requests)) {
      expect(response.statusCode).toBe(401);
    }
  });

  it('validates tutorial shots authoritatively without changing game progress', async () => {
    const speeds = {
      shooterFrequency: 0.12,
      goalieFrequency: 0.1,
      goalFrequency: 0.08,
    };
    const published = await publishChain('beginner', [
      { position: 1, kind: 'tutorial_shot', tutorial: speeds },
    ]);
    const user = await createUser();
    await pool.query(
      `insert into user_currency_account (user_id, balance, reserved_balance)
       values ($1, 29, 7)`,
      [user.userId],
    );
    const started = await start(user.authorization, randomUUID());
    const runId = started.json().runId as string;

    const tutorial = await startTutorial(user.authorization, runId);
    expect(tutorial.statusCode).toBe(200);
    expect(tutorial.json()).toMatchObject({
      shotIndex: 1,
      goalieId: 'rookie',
      gameCoreVersion: GAME_CORE_VERSION,
      speeds,
      goalConfirmed: false,
    });
    expect(tutorial.json().seed).toMatch(/^[0-9a-f]{64}$/);
    expect(tutorial.json().seed).not.toBe(DAILY_SEED_SECRET);
    expect(tutorial.json().seed).toBe(
      createHmac('sha256', DAILY_SEED_SECRET)
        .update(`${user.userId}:${runId}:${published.versionId}`)
        .digest('hex'),
    );

    await pool.query(
      `update onboarding_step
          set tutorial_config = $2::jsonb
        where id = $1`,
      [
        published.stepIds[0],
        JSON.stringify({ shooterFrequency: 1.9, goalieFrequency: 1.8, goalFrequency: 1.7 }),
      ],
    );
    const repeatedStart = await startTutorial(user.authorization, runId);
    expect(repeatedStart.statusCode).toBe(200);
    expect(repeatedStart.json()).toMatchObject({
      seed: tutorial.json().seed,
      shotIndex: 1,
      speeds,
      goalConfirmed: false,
    });

    const before = await gameStateSnapshot(user.userId);
    const rejectedSpeeds = {
      shooterFrequency: 2,
      goalieFrequency: 2,
      goalFrequency: 2,
    };
    const missInput = findTutorialInput(
      tutorial.json().seed,
      { ...speeds, goalFrequency: 0 },
      'miss',
      speeds,
    );
    const miss = await submitTutorialShot(user.authorization, runId, {
      shotIndex: 1,
      input: {
        tapTime: missInput.tapTime,
        shooterTapTime: missInput.shooterTapTime!,
        ...rejectedSpeeds,
      },
      claimedResult: 'goal',
    });
    expect(miss.statusCode).toBe(200);
    expect(miss.json()).toEqual({
      serverResult: 'miss',
      nextShotIndex: 2,
      result: 'miss',
      goalConfirmed: false,
    });

    const repeatedShot = await submitTutorialShot(user.authorization, runId, {
      shotIndex: 1,
      input: { tapTime: missInput.tapTime, shooterTapTime: missInput.shooterTapTime! },
      claimedResult: 'miss',
    });
    expect(repeatedShot.statusCode).toBe(409);

    const secondShot = await submitTutorialShot(user.authorization, runId, {
      shotIndex: 2,
      input: {
        tapTime: missInput.tapTime,
        shooterTapTime: missInput.shooterTapTime!,
        ...rejectedSpeeds,
      },
      claimedResult: 'miss',
    });
    expect(secondShot.statusCode).toBe(409);

    const events = await pool.query<{
      kind: string;
      result: string;
      attempt_number: number;
    }>(
      `select kind, result, attempt_number
         from onboarding_event
        where run_id = $1 and kind = 'tutorial_attempt'
        order by created_at, kind`,
      [runId],
    );
    expect(events.rows).toEqual([
      { kind: 'tutorial_attempt', result: 'miss', attempt_number: 1 },
    ]);
    expect(await gameStateSnapshot(user.userId)).toEqual(before);
  });

  it('returns the highest-priority applicable chain with ordered public steps', async () => {
    const beginner = await publishChain('beginner', [
      { position: 2, kind: 'informational' },
      { position: 1, kind: 'tutorial_shot' },
    ]);
    await publishChain('amateur');
    const user = await createUser(2);

    const response = await app.inject({
      method: 'GET',
      url: '/onboarding/required',
      headers: { authorization: user.authorization },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      required: {
        chain: 'beginner',
        versionId: beginner.versionId,
        steps: [
          {
            id: beginner.stepIds[1],
            position: 1,
            kind: 'tutorial_shot',
            title: 'beginner tutorial 1',
            description: 'Тренировка 1',
            ctaLabel: 'Бросить',
            tutorial: { shooterFrequency: 0.5, goalieFrequency: 0.6, goalFrequency: 0.7 },
          },
          {
            id: beginner.stepIds[0],
            position: 2,
            kind: 'informational',
            title: 'beginner info 2',
            description: 'Описание 2',
            ctaLabel: 'Далее',
          },
        ],
      },
    });
    expect(response.json().required.steps[1].imageUrl).toMatch(
      /^\/api\/media\/[0-9a-f-]{36}\?t=[A-Za-z0-9_-]+$/,
    );

    await pool.query('update users set beginner_onboarding_completed = true where id = $1', [
      user.userId,
    ]);
    const amateur = await app.inject({
      method: 'GET',
      url: '/onboarding/required',
      headers: { authorization: user.authorization },
    });
    expect(amateur.statusCode).toBe(200);
    expect(amateur.json().required.chain).toBe('amateur');
  });

  it('starts idempotently per client session and restarts from step one for a new session', async () => {
    const published = await publishChain('beginner', [
      { position: 1, kind: 'informational' },
      { position: 2, kind: 'tutorial_shot' },
    ]);
    const user = await createUser();
    const firstSessionId = randomUUID();

    const first = await start(user.authorization, firstSessionId);
    const repeated = await start(user.authorization, firstSessionId);
    const restarted = await start(user.authorization, randomUUID());

    expect(first.statusCode).toBe(200);
    expect(first.json().required.steps[0].position).toBe(1);
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json().runId).toBe(first.json().runId);
    expect(restarted.statusCode).toBe(200);
    expect(restarted.json().runId).not.toBe(first.json().runId);
    expect(restarted.json().required.versionId).toBe(published.versionId);

    expect(await view(user.authorization, first.json().runId, published.stepIds[0]!)).toMatchObject(
      { statusCode: 200 },
    );
    expect(await view(user.authorization, first.json().runId, published.stepIds[0]!)).toMatchObject(
      { statusCode: 200 },
    );

    const eventCounts = await pool.query<{ run_id: string; count: number }>(
      `select run_id, count(*)::int as count
         from onboarding_event
        where kind = 'step_viewed'
        group by run_id`,
    );
    expect(eventCounts.rows).toEqual([{ run_id: first.json().runId, count: 1 }]);
  });

  it('requires every viewed step and an authoritative tutorial shot before idempotent completion', async () => {
    const published = await publishChain('beginner', [
      { position: 1, kind: 'informational' },
      { position: 2, kind: 'tutorial_shot' },
    ]);
    const user = await createUser();
    const started = await start(user.authorization, randomUUID());
    const stale = await start(user.authorization, randomUUID());
    const runId = started.json().runId as string;

    await addTutorialAttempt({
      runId,
      userId: user.userId,
      versionId: published.versionId,
      stepId: published.stepIds[1]!,
    });
    const missingViews = await complete(user.authorization, runId);
    expect(missingViews.statusCode).toBe(409);

    for (const stepId of published.stepIds) {
      expect((await view(user.authorization, runId, stepId)).statusCode).toBe(200);
    }
    await pool.query(`delete from onboarding_event where run_id = $1 and kind = 'tutorial_attempt'`, [
      runId,
    ]);
    const missingShot = await complete(user.authorization, runId);
    expect(missingShot.statusCode).toBe(409);

    await addTutorialAttempt({
      runId,
      userId: user.userId,
      versionId: published.versionId,
      stepId: published.stepIds[1]!,
    });
    const completed = await complete(user.authorization, runId);
    const secondComplete = await complete(user.authorization, runId);

    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toEqual({ required: null });
    expect(secondComplete.statusCode).toBe(200);
    expect(secondComplete.json()).toEqual({ required: null });

    const state = await pool.query<{
      beginner_onboarding_completed: boolean;
      completed_at: Date | null;
      completed_events: number;
    }>(
      `select u.beginner_onboarding_completed,
              r.completed_at,
              count(e.id)::int as completed_events
         from users u
         join onboarding_run r on r.user_id = u.id
         left join onboarding_event e on e.run_id = r.id and e.kind = 'completed'
        where u.id = $1 and r.id = $2
        group by u.beginner_onboarding_completed, r.completed_at`,
      [user.userId, runId],
    );
    expect(state.rows[0]?.beginner_onboarding_completed).toBe(true);
    expect(state.rows[0]?.completed_at).toBeInstanceOf(Date);
    expect(state.rows[0]?.completed_events).toBe(1);

    for (const stepId of published.stepIds) {
      await view(user.authorization, stale.json().runId, stepId);
    }
    await addTutorialAttempt({
      runId: stale.json().runId,
      userId: user.userId,
      versionId: published.versionId,
      stepId: published.stepIds[1]!,
    });
    expect((await complete(user.authorization, stale.json().runId)).statusCode).toBe(409);
  });

  it('enforces run ownership and the version snapshot on every mutation', async () => {
    const original = await publishChain('beginner');
    const owner = await createUser();
    const outsider = await createUser();
    const started = await start(owner.authorization, randomUUID());
    const runId = started.json().runId as string;

    expect((await view(outsider.authorization, runId, original.stepIds[0]!)).statusCode).toBe(404);
    expect((await complete(outsider.authorization, runId)).statusCode).toBe(404);

    const replacement = await publishChain('beginner');
    expect((await view(owner.authorization, runId, replacement.stepIds[0]!)).statusCode).toBe(404);
    expect((await view(owner.authorization, runId, original.stepIds[0]!)).statusCode).toBe(200);

    const completed = await complete(owner.authorization, runId);
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toEqual({ required: null });
  });

  it('rejects completion when the snapshotted chain is no longer applicable', async () => {
    const published = await publishChain('beginner');
    const user = await createUser();
    const started = await start(user.authorization, randomUUID());
    await pool.query(
      `update onboarding_chain set enforcement_enabled = false where key = 'beginner'`,
    );

    const inapplicableView = await view(
      user.authorization,
      started.json().runId,
      published.stepIds[0]!,
    );
    expect(inapplicableView.statusCode).toBe(409);

    await pool.query(
      `update onboarding_chain set enforcement_enabled = true where key = 'beginner'`,
    );
    await view(user.authorization, started.json().runId, published.stepIds[0]!);
    await pool.query(
      `update onboarding_chain set enforcement_enabled = false where key = 'beginner'`,
    );

    const response = await complete(user.authorization, started.json().runId);

    expect(response.statusCode).toBe(409);
    const state = await pool.query<{ beginner_onboarding_completed: boolean }>(
      'select beginner_onboarding_completed from users where id = $1',
      [user.userId],
    );
    expect(state.rows[0]?.beginner_onboarding_completed).toBe(false);
  });

  it('connects the novice journey from onboarding through first rewards to amateur entry',async()=>{
    const beginner=await publishChain('beginner');
    const amateur=await publishChain('amateur');
    await pool.query("insert into game_settings(key,value,label,description) values('amateur.unlock_goals_required','100'::jsonb,'Threshold','Journey fixture') on conflict(key) do update set value=excluded.value");
    await pool.query("insert into game_settings(key,value,label,description) values('training.initial_course.config',$1,'Course','Journey fixture') on conflict(key) do update set value=excluded.value",[JSON.stringify({...DEFAULT_INITIAL_TRAINING_CONFIG,enabled:true})]);
    const user=await createUser(1),headers={authorization:user.authorization};
    const inject=(method:'GET'|'POST',url:string)=>app.inject({method,url,headers});
    const first=await start(user.authorization,randomUUID());
    expect(first.json().required.chain).toBe('beginner');
    await view(user.authorization,first.json().runId,beginner.stepIds[0]!);
    expect((await complete(user.authorization,first.json().runId)).statusCode).toBe(200);
    expect((await inject('POST','/city-tour/open')).json().eligible).toBe(true);
    expect((await inject('POST','/duel/daily/period/start')).statusCode).toBe(200);
    expect((await inject('POST','/city-tour/open')).json().gameStarted).toBe(true);
    await pool.query("update day_pool set period_started_at=now()-interval '21 minutes' where user_id=$1",[user.userId]);
    expect((await inject('GET','/duel/daily/state')).json().state).toBe('break_active');
    expect((await inject('POST','/achievements/first-period/claim')).statusCode).toBe(200);
    expect((await inject('POST','/achievements/first-period/claim')).statusCode).toBe(409);
    expect((await inject('POST','/duel/training/course/invitation')).json().exercise).toBeNull();
    // Advance the session clocks through every remaining period. The account
    // predates these simulated timeouts, including the rollout boundary.
    await pool.query("update users set initial_training_invitation_eligible_after=now()-interval '1 day' where id=$1",[user.userId]);
    for (let period = 2; period <= 3; period++) {
      await pool.query("update day_pool set break_started_at=now()-interval '16 minutes' where user_id=$1",[user.userId]);
      expect((await inject('POST','/duel/daily/period/start')).statusCode).toBe(200);
      await pool.query("update day_pool set period_started_at=now()-interval '21 minutes' where user_id=$1",[user.userId]);
      expect((await inject('GET','/duel/daily/state')).json().state).toBe(period === 3 ? 'closed' : 'break_active');
    }
    const invitation=await inject('POST','/duel/training/course/invitation');
    expect(invitation.statusCode).toBe(200);expect(invitation.json().exercise.key).toBe('first-shot');
    expect((await inject('POST','/duel/training/course/invitation')).json().exercise).toBeNull();
    // Retained completion fixtures model the seven validated exercise routes without replaying their UI.
    for(const key of ['first-shot','three-positions','follow-the-goal','moving-goal','find-the-gap','pressure-window','game-pace'])
      await pool.query('insert into initial_training_completion(user_id,exercise_key,reward_stars,reward_experience) values($1,$2,1,1)',[user.userId,key]);
    expect((await inject('POST','/achievements/hockey-school/claim')).statusCode).toBe(200);
    await pool.query('update users set daily_goals_total=99 where id=$1',[user.userId]);
    expect((await inject('GET','/me')).json().amateurTransitionStatus).toBe('qualifying');
    const day=(await pool.query('select id from day_pool where user_id=$1',[user.userId])).rows[0];
    // A confirmed daily goal fixture exercises the qualification INSERT trigger at the 99/100 boundary.
    await pool.query("insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version) values($1,'daily',$2,2,1,'journey','{}','goal',117)",[user.userId,day.id]);
    expect((await inject('GET','/me')).json().amateurTransitionStatus).toBe('onboarding_pending');
    const second=await start(user.authorization,randomUUID());expect(second.json().required.chain).toBe('amateur');
    await view(user.authorization,second.json().runId,amateur.stepIds[0]!);
    expect((await complete(user.authorization,second.json().runId)).statusCode).toBe(200);
    expect((await complete(user.authorization,second.json().runId)).statusCode).toBe(200);
    expect((await inject('GET','/me')).json().amateurTransitionStatus).toBe('complete');
    expect((await pool.query('select id from user_inventory_instance where user_id=$1',[user.userId])).rows).toHaveLength(3);
    expect((await inject('GET','/bar/layout')).json().novice).toBe(false);
  });

  describe('career v1', () => {
    beforeEach(async () => {
      await pool.query(
        "insert into game_settings(key,value,label,description) values('amateur.unlock_goals_required','100','Threshold','Career fixture') on conflict(key) do update set value=excluded.value",
      );
      await pool.query('update amateur_career_rules set enabled = true');
    });
    afterEach(async () => {
      await pool.query('update amateur_career_rules set enabled = false');
    });

    async function prepare() {
      const published = await publishChain('amateur');
      const user = await createUser();
      await pool.query(
        'update users set beginner_onboarding_completed=true, daily_goals_total=99, lifetime_goals_total=300, xp=47, experience=55 where id=$1',
        [user.userId],
      );
      const request = (url: string, method: 'GET' | 'POST' = 'GET') =>
        app.inject({ method, url, headers: { authorization: user.authorization } });
      const ticket = async () =>
        (await request('/achievements'))
          .json()
          .achievements.find((x: { id: string }) => x.id === 'amateur-ticket');
      return { ...user, request, ticket, step: published.stepIds[0]! };
    }

    async function promoteCareer() {
      const u = await prepare();
      await pool.query('update users set daily_goals_total=100 where id=$1', [u.userId]);
      const run = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, run, u.step);
      expect((await complete(u.authorization, run)).statusCode).toBe(200);
      return u;
    }

    it('uses the career threshold in idle, playing and resumed daily states alongside legacy players', async () => {
      await pool.query("update game_settings set value='300' where key='amateur.unlock_goals_required'");
      const u = await prepare();
      await pool.query('update amateur_career_rules set enabled=false');
      const legacy = await createUser();
      await pool.query('update users set beginner_onboarding_completed=true where id=$1', [legacy.userId]);
      const state = async (authorization: string) =>
        (await app.inject({ method: 'GET', url: '/duel/daily/state', headers: { authorization } })).json();
      const threshold = (await u.request('/me')).json().amateurUnlockGoalsRequired;
      expect(threshold).toBe(100);
      expect((await state(legacy.authorization)).amateur_unlock_goals_required).toBe(300);
      expect((await state(u.authorization)).amateur_unlock_goals_required).toBe(threshold);
      const entry = await u.request('/duel/daily/period/start', 'POST');
      expect(entry.json().amateur_unlock_goals_required).toBe(threshold);
      expect((await state(u.authorization)).amateur_unlock_goals_required).toBe(threshold);
      expect((await state(legacy.authorization)).amateur_unlock_goals_required).toBe(300);
    });

    it('keeps the career journey consistent from the qualifying shot through a ranked duel and reconnect', async ({
      onTestFinished,
    }) => {
      const beginner = await publishChain('beginner');
      const amateur = await publishChain('amateur');
      const player = await createUser();
      const rival = await createUser();
      const headers = { authorization: player.authorization };
      const read = async (url: string) => {
        const res = await app.inject({ method: 'GET', url, headers });
        expect(res.statusCode, url).toBe(200);
        return res.json();
      };
      const finish = async (authorization: string, step: string) => {
        const run = (await start(authorization, randomUUID())).json().runId;
        await view(authorization, run, step);
        expect((await complete(authorization, run)).statusCode).toBe(200);
        return run;
      };
      await finish(player.authorization, beginner.stepIds[0]!);
      await pool.query('update users set daily_goals_total=99, xp=47 where id=$1', [player.userId]);
      await pool.query(
        'update users set beginner_onboarding_completed=true,daily_goals_total=100 where id=$1',
        [rival.userId],
      );
      await finish(rival.authorization, amateur.stepIds[0]!);
      // Keep the seeded template intact for the rest of the suite.
      const saved = (
        await pool.query(`select to_jsonb(t) as original from amateur_duel_template t
        where duel_kind='classic' and is_active and deleted_at is null`)
      ).rows[0].original;
      onTestFinished(async () => {
        await pool.query(
          `update amateur_duel_template t set
          (starts_at,ends_at,total_periods,shots_per_period,period_duration_ms,period_speed_presets,
           period_rules,stake_amount,entry_fee_amount,ranked_enabled,win_star_reward)=
          (s.starts_at,s.ends_at,s.total_periods,s.shots_per_period,s.period_duration_ms,s.period_speed_presets,
           s.period_rules,s.stake_amount,s.entry_fee_amount,s.ranked_enabled,s.win_star_reward)
          from jsonb_populate_record(null::amateur_duel_template,$1) s where t.id=s.id`,
          [saved],
        );
      });
      const template = await pool.query(
        `update amateur_duel_template set
        starts_at=now()-interval '1 day', ends_at=now()+interval '1 day',total_periods=1,
        shots_per_period=3,period_duration_ms=60000,period_speed_presets=$1,period_rules=$2,
        stake_amount=0,entry_fee_amount=0,ranked_enabled=true,win_star_reward=0
        where duel_kind='classic' and is_active and deleted_at is null returning id`,
        [
          JSON.stringify([
            {
              periodNumber: 1,
              goalFrequency: 0.55,
              goalieFrequency: 0.65,
              shooterFrequency: 0.8,
              puckSpeedPerMs: 1.3,
            },
          ]),
          JSON.stringify([{ periodNumber: 1, mode: 'quota', shotsLimit: 3, durationMs: 60000 }]),
        ],
      );
      const challenge = () =>
        app.inject({
          method: 'POST',
          url: '/duel/amateur/challenge',
          headers,
          payload: { template_id: template.rows[0].id, opponent_user_id: rival.userId },
        });
      expect((await challenge()).statusCode).toBe(403);
      const daily = (
        await app.inject({ method: 'POST', url: '/duel/daily/period/start', headers })
      ).json();
      expect(daily.career.amateur).toBe(false);
      const speeds = daily.period_speed_presets[0];
      expect(speeds).toMatchObject({ goalFrequency: 0.35, goalieFrequency: 0.52 });
      const seed = deriveShotSeed(daily.daily_seed, 1, 1);
      const offsets = getSessionPhaseOffsets(daily.daily_seed);
      let tapTime = 100;
      for (; tapTime < 30000; tapTime += 10) {
        const motion = classicMotion(daily.career, tapTime);
        if (
          motion.canShoot &&
          resolvePerspectiveCourtShot(
            { ...speeds, tapTime, shooterTapTime: tapTime, shooterMotionTime: motion.motion },
            getGoalie(daily.goalie_id),
            seed,
            1,
            { ...STICK_NEUTRAL, aim: daily.aim },
            offsets,
          ).type === 'goal'
        )
          break;
      }
      expect(tapTime).toBeLessThan(30000);
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(Date.now() + tapTime);
        const shoot = () =>
          app.inject({
            method: 'POST',
            url: '/duel/daily/shot',
            headers,
            payload: {
              shot_index: 1,
              input: { tapTime, shooterTapTime: tapTime },
              claimed_result: 'goal',
            },
          });
        expect((await shoot()).json().server_result).toBe('goal');
        expect((await shoot()).statusCode).toBe(409);
        expect((await read('/me')).amateurTransitionStatus).toBe('onboarding_pending');
        expect((await read('/duel/daily/state')).amateur_qualifying_goals).toBe(100);
        await pool.query(
          "update day_pool set period_started_at=now()-interval '21 minutes' where user_id=$1",
          [player.userId],
        );
        expect((await read('/duel/daily/state')).state).toBe('break_active');
        expect((await challenge()).statusCode).toBe(403);
        const balance = async () =>
          (await pool.query('select xp from users where id=$1', [player.userId])).rows[0].xp;
        const before = await balance();
        const run = await finish(player.authorization, amateur.stepIds[0]!);
        expect((await complete(player.authorization, run)).statusCode).toBe(200);
        expect(await balance()).toBe(before);
        const goalie = (await read('/me/career')).goalie.id;
        expect(goalie).toBeTruthy();
        const inv = await read('/inventory/me');
        const items = [...inv.goalieItems, ...Object.values(inv.items).flat()].filter(
          (i) => i.chargesAvailable > 0,
        );
        expect(items).toHaveLength(5);
        const id = (kind: string) => items.find((i) => i.kind === kind).id;
        const loadout = { stick: id('stick'), skates: id('skates'), nutrition: id('nutrition') };
        const equip = await app.inject({
          method: 'PATCH',
          url: '/inventory/equipment',
          headers,
          payload: {
            stickItemId: loadout.stick,
            skatesItemId: loadout.skates,
            nutritionItemId: loadout.nutrition,
            goalieSkatesItemId: id('goalie_skates'),
            goalieProtectionItemId: id('goalie_protection'),
            replacementRules: { stick: 'sameOrLower' },
          },
        });
        expect(equip.statusCode).toBe(200);
        // Model the last paid shot on the original stick before buying its replacement.
        await pool.query('update user_inventory_instance set charges_available=1 where id=$1', [
          loadout.stick,
        ]);
        const offer = inv.careerCatalog.find(
          (i: { kind: string; rarity: string }) => i.kind === 'stick' && i.rarity === 'common',
        );
        const key = randomUUID();
        const buy = () =>
          app.inject({
            method: 'POST',
            url: '/inventory/items/' + offer.id + '/purchase',
            headers,
            payload: {
              currency: 'stars',
              expected_price_stars: offer.starPrice,
              catalog_version: 1,
              idempotency_key: key,
            },
          });
        const purchases = await Promise.all([buy(), buy()]);
        expect(purchases.map((r) => r.statusCode)).toEqual([200, 200]);
        expect(await balance()).toBe(before - offer.starPrice);
        const created = await challenge();
        expect(created.statusCode).toBe(200);
        const matchId = created.json().match.id;
        const url = '/duel/amateur/matches/' + matchId;
        const post = (authorization: string, path: string, payload: object = {}) =>
          app.inject({
            method: 'POST',
            url: url + '/' + path,
            headers: { authorization },
            payload,
          });
        expect((await post(rival.authorization, 'accept')).statusCode).toBe(200);
        expect((await post(player.authorization, 'ready', { loadout })).statusCode).toBe(200);
        const reconnect = async (authorization: string) =>
          (await app.inject({ method: 'GET', url, headers: { authorization } })).json().match;
        const preview = await reconnect(rival.authorization);
        expect(preview.opponent.loadout.items).toEqual([]);
        expect(preview.head_to_head.me.played).toBe(0);
        expect((await post(rival.authorization, 'ready', { loadout: {} })).statusCode).toBe(200);
        const players = [player.authorization, rival.authorization];
        for (const token of players)
          expect((await post(token, 'period/start')).statusCode).toBe(200);
        const spectator = await barScenario(true);
        const startedAt = Date.now();
        for (let i = 1; i <= 3; i++) {
          vi.setSystemTime(startedAt + 2000 * i);
          for (const token of players) {
            const m = await reconnect(token);
            const p = m.me;
            const input = {
              tapTime: p.scene_elapsed_ms,
              periodTapTime: p.clock.periodElapsedMs,
              shooterTapTime: p.shooter_elapsed_ms,
            };
            const predicted = classicShot({
              attack: p.classic,
              defense: m.opponent.classic,
              aim: m.stick_effects.aim,
              sceneMs: input.tapTime,
              shooterMs: input.shooterTapTime,
              seed: deriveShotSeed(m.match_seed, 1, i),
              index: i,
              offsets: getSessionPhaseOffsets(m.match_seed),
            }).result.type;
            const shot = { shot_index: i, input, claimed_result: predicted };
            const res = await post(token, 'shot', shot);
            expect(res.statusCode).toBe(200);
            expect(res.json().server_result).toBe(predicted);
            if (i === 1 && token === player.authorization) {
              const changes = res.json().participant.gear_changes;
              expect(changes).toEqual([{ slot: 'stick', from: loadout.stick, tier: 1 }]);
              expect((await reconnect(token)).me.gear_changes).toEqual(changes);
              expect((await reconnect(rival.authorization)).opponent.gear_changes).toBeUndefined();
            }
            if (i === 3) expect((await post(token, 'shot', shot)).statusCode).toBe(409);
          }
        }
        for (const token of players) {
          const settled = await reconnect(token);
          expect(settled.status).toBe('settled');
          if (token === player.authorization) {
            expect(settled.me.gear_changes).toEqual([{ slot: 'stick', from: loadout.stick, tier: 1 }]);
          }
          expect(settled.head_to_head.me).toMatchObject({ played: 1, shots: 3 });
          expect(settled.head_to_head.opponent).toMatchObject({ played: 1, shots: 3 });
        }
        expect((await read('/duel/amateur/rating')).rating).toContainEqual(
          expect.objectContaining({ user_id: player.userId, matches_played: 1 }),
        );
        const career = await read('/me/career');
        expect(career.goalie.id).toBe(goalie);
        expect(career.goalie.skills.map((s: { units: number }) => s.units)).toEqual([
          300, 300, 300,
        ]);
        expect((await read('/users/' + rival.userId + '?summary=true&countersOnly=true')).duelStats).toMatchObject({
          played: 1,
          shots: 3,
        });
        const remaining = (await read('/inventory/me')).items.stick.filter(
          (i: { chargesAvailable: number }) => i.chargesAvailable > 0,
        );
        expect(remaining).toHaveLength(1);
        expect(remaining[0].id).not.toBe(loadout.stick);
        expect(remaining[0].chargesAvailable).toBe(1798);
        const events = await pool.query(
          "select user_id from amateur_career_event where source='duel' and attempt_id=$1",
          [matchId],
        );
        expect(events.rows.map((r) => r.user_id).sort()).toEqual(
          [player.userId, rival.userId].sort(),
        );
        // Allow the last shots to clear the spectator delay before reconnecting.
        await spectator.tick(6000);
        const token = (await spectator.headers()).authorization.slice('Bearer '.length);
        for (let connection = 0; connection < 2; connection++) {
          const ws = await app.injectWS('/bar/ws?kind=duel&id=' + matchId + '&token=' + token);
          try {
            const [frame] = await once(ws, 'message', { signal: AbortSignal.timeout(3000) });
            const replay = JSON.parse(String(frame));
            expect(replay.match?.id).toBe(matchId);
            expect(replay.shots).toHaveLength(6);
            expect(new Set(replay.shots.map((shot: { id: string }) => shot.id)).size).toBe(6);
          } finally {
            ws.close();
          }
        }
        expect((await spectator.verify()).bonus).toBeCloseTo(0.04, 6);
      } finally {
        vi.useRealTimers();
      }
    });

    it.runIf(process.env.CAREER_DAY_DUELS)(
      'plays a connected career day across modes',
      () => runCareerScenario('day'),
      180_000,
    );
    it.runIf(process.env.CAREER_WEEK === '1')(
      'plays a connected career week',
      () => runCareerScenario('week'),
      300_000,
    );

    async function runCareerScenario(mode: 'day' | 'week') {
      const play = mode === 'week' ? playCareerWeek : playCareerDay;
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const offset = mode === 'week' ? 6 * 86400000 : 0;
        const date = new Date(Date.now() + 3 * 3600000 - offset).toISOString().slice(0, 10);
        vi.setSystemTime(new Date(date + 'T18:00:00+03:00'));
        const { u, id, patch } = await wearSetup();
        expect((await patch({
          nutritionFor: 'both',
          replacementRules: { stick: 'sameOrLower', nutrition: 'same' },
        })).statusCode).toBe(200);
        const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
        const opponent = async () => {
          const rival = await createUser();
          await pool.query(
            'update users set beginner_onboarding_completed=true,daily_goals_total=100 where id=$1',
            [rival.userId],
          );
          const run = (await start(rival.authorization, randomUUID())).json().runId;
          await view(rival.authorization, run, u.step);
          expect((await complete(rival.authorization, run)).statusCode).toBe(200);
          return rival.userId;
        };
        await play({
          app, pool, user: u.userId, id, opponent,
          token: (sub) => jwt.issueAccessToken({ sub }),
        });
      } finally {
        vi.useRealTimers();
      }
    }
    it.runIf(process.env.CAREER_MONTH === '1').each([250, 400])(
      'replays a career month across all rating formats with %i matches',
      async (count) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          await playCareerMonth(pool, count, inventoryScenario);
        } finally {
          vi.useRealTimers();
        }
      },
      180_000,
    );

    it.runIf(process.env.CAREER_BUSY_DAY === '1').each([0, 1, 2])(
      'checks concentrated career load for tier %i',
      async (tier) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          await checkBusyDay(pool, tier, inventoryScenario);
        } finally {
          vi.useRealTimers();
        }
      },
      60_000,
    );

    async function inventoryScenario(): Promise<BusySetup> {
      const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
      const { u, patch } = await wearSetup();
      const post = async (url: string, payload: object) => {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: { authorization: 'Bearer ' + (await jwt.issueAccessToken({ sub: u.userId })) },
          payload,
        });
        expect(response.statusCode, response.json().error?.message).toBe(200);
        return response.json();
      };
      return {
        user: u.userId,
        buy: async (item, currency) => {
          await post('/inventory/items/' + item.id + '/purchase', {
            currency,
            ...(currency === 'stars'
              ? { expected_price_stars: item.starPrice }
              : { expected_price_coins: item.currencyPrice }),
            catalog_version: item.catalogVersion,
            idempotency_key: randomUUID(),
          });
        },
        equip: async (fields) => {
          expect((await patch(fields)).statusCode).toBe(200);
        },
        fatigue: async () => {
          const response = await app.inject({
            method: 'GET',
            url: '/me/career',
            headers: { authorization: 'Bearer ' + (await jwt.issueAccessToken({ sub: u.userId })) },
          });
          expect(response.statusCode).toBe(200);
          return response.json().player.fatigue;
        },
        recover: async (itemId, role) => {
          const result = await post('/inventory/recovery/use', {
            action: 'recover', itemId, role, idempotencyKey: randomUUID(),
          });
          expect(result).toMatchObject({ role, appliedPoints: 20 });
        },
      };
    }

    async function wearSetup() {
      const u = await promoteCareer();
      const read = async () => (await u.request('/inventory/me')).json();
      const inv = await read();
      const id = (kind: string) =>
        [...inv.goalieItems, ...Object.values(inv.items).flat()].find(
          (i) => i.kind === kind && i.chargesAvailable > 0,
        ).id;
      const patch = (payload: object) =>
        app.inject({
          method: 'PATCH',
          url: '/inventory/equipment',
          headers: { authorization: u.authorization },
          payload,
        });
      expect(
        (
          await patch({
            stickItemId: id('stick'),
            skatesItemId: id('skates'),
            nutritionItemId: id('nutrition'),
            goalieSkatesItemId: id('goalie_skates'),
            goalieProtectionItemId: id('goalie_protection'),
            replacementRules: { stick: 'sameOrLower' },
          })
        ).statusCode,
      ).toBe(200);
      const settle = async (key: string, event: AmateurActivity) => {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const result = await recordCareerActivity(c, u.userId, key, event, {
            movement: { playerDistance: 11.5, goalieDistance: 5, playerHz: 0.75 },
          });
          await c.query('commit');
          return result;
        } catch (e) {
          await c.query('rollback');
          throw e;
        } finally {
          c.release();
        }
      };
      return { u, settle, read, id, patch };
    }

    async function recoverySetup() {
      const { u, read, settle } = await wearSetup();
      const offer = (await read()).careerCatalog.find(
        (i: { kind: string }) => i.kind === 'recovery',
      );
      const headers = { authorization: u.authorization };
      const purchase = await app.inject({
        method: 'POST',
        url: '/inventory/items/' + offer.id + '/purchase',
        headers,
        payload: {
          currency: 'stars',
          expected_price_stars: 40,
          catalog_version: offer.catalogVersion,
          idempotency_key: randomUUID(),
        },
      });
      expect(purchase.statusCode).toBe(200);
      const use = (role: string, key = randomUUID(), itemId = offer.id) =>
        app.inject({
          method: 'POST',
          url: '/inventory/recovery/use',
          headers,
          payload: { action: 'recover', role, itemId, idempotencyKey: key },
        });
      const load = () =>
        settle(randomUUID(), {
          kind: 'duel',
          format: 'classic',
          shots: 90,
          faced: 90,
          activeMs: 120000,
        });
      const state = async () => (await u.request('/me/career')).json();
      return { u, read, use, load, state, offer };
    }

    async function barRestSetup() {
      const { u, load } = await recoverySetup();
      const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
      const headers = async () => ({
        authorization: 'Bearer ' + (await jwt.issueAccessToken({ sub: u.userId })),
      });
      const visit = async (visitId: string, step: number) => {
        const response = await app.inject({
          method: 'POST', url: '/bar/access', headers: await headers(), payload: { visitId, step },
        });
        expect(response.statusCode).toBe(200);
        return response.json();
      };
      const state = async () =>
        (await app.inject({ url: '/me/career', headers: await headers() })).json();
      for (let i = 0; i < 7; i++) await load();
      return { user: u.userId, visit, state, headers };
    }

    async function barScenario(syncFixtureClock = false) {
      const { user, visit, state, headers } = await barRestSetup();
      if (syncFixtureClock) {
        // The qualifying shot advances fake Date beyond PostgreSQL now().
        // All seven setup duels must already count before the spectator enters the bar.
        await pool.query(
          "update amateur_career_event set occurred_at=now() where user_id=$1 and source='duel' and occurred_at>now()",
          [user],
        );
      }
      const request = async (url: string, payload?: object) => {
        const res = await app.inject({
          url, method: payload ? 'POST' : 'GET', headers: await headers(), ...(payload ? { payload } : {}),
        });
        expect(res.statusCode, url + ' ' + (res.statusCode === 200 ? '' : res.body)).toBe(200);
        return res.json();
      };
      const snapshot = async () => (await pool.query(
        `select (select count(*) from amateur_career_event where user_id=$1) events,
           (select count(*) from shot_session where user_id=$1) shots,
           (select jsonb_agg(jsonb_build_array(id,charges_available,career_debt) order by id)
             from user_inventory_instance where user_id=$1) stock,
           (select daily_goals_total from users where id=$1) goals`, [user],
      )).rows[0];
      const before = await state();
      const stock = await snapshot();
      const start = Date.now();
      let last = start, step = 0;
      const id = randomUUID();
      await visit(id, step);
      const pulse = async () => {
        expect(await visit(id, ++step)).toMatchObject({ blockedUntil: null, fightId: null });
        last = Date.now();
      };
      const tick = async (ms: number) => {
        const end = Date.now() + ms;
        while (last + 30000 <= end) {
          vi.setSystemTime(last + 30000);
          await pulse();
        }
        vi.setSystemTime(end);
      };
      const verify = async () => {
        if (last < Date.now()) await pulse();
        const ms = Date.now() - start;
        const after = await state();
        expect(after.discipline).toEqual(before.discipline);
        expect(after.player.fatigue.barBonus).toBeCloseTo(Math.min(10, ms / 300000), 6);
        expect(after.goalie.fatigue.barBonus).toBe(0);
        for (const role of ['player', 'goalie']) {
          expect(after[role].fatigue.restMs).toBe(before[role].fatigue.restMs + ms);
          expect(after[role].skills).toEqual(before[role].skills);
          const skill = before[role].skills[2];
          const endurance = Math.round(20 + 0.8 * effectiveAmateurSkill(amateurSkillLevel(skill.units), skill.form.percent));
          const ordinary = (6 + (endurance - 20) / 40) * ms / 3600000;
          const expected = before[role].fatigue.total - ordinary - after[role].fatigue.barBonus;
          expect(after[role].fatigue.total).toBeCloseTo(Math.max(before[role].fatigue.floor, expected), 6);
        }
        expect(await snapshot()).toEqual(stock);
        return { bonus: after.player.fatigue.barBonus };
      };
      return { user, request, tick, verify, state, visit, id, headers };
    }

    it.each(['daria', 'veronika', 'arsenich', 'grigory', 'oleg', 'timofey', 'maria'])(
      'keeps one visible bar visit during a game with %s', async character => {
        // PostgreSQL timestamps the start of Maria's game with its wall clock.
        const noon = new Date();
        noon.setUTCDate(noon.getUTCDate() + 1);
        noon.setUTCHours(9, 0, 0, 0);
        vi.useFakeTimers({ toFake: ['Date'], now: noon });
        try {
          const { user, request, tick, verify } = await barScenario();
          const base = '/bar/games/';
          let view;
          if (character === 'grigory') {
            const { offerId } = await request(base + 'ochko/offer', {});
            view = await request(base + 'ochko/start', { offerId, requestId: randomUUID(), stars: 2 });
          } else if (character === 'maria') {
            view = await request('/bar/cards/maria', {});
          } else {
            view = await request(base + 'computer', { character, requestId: randomUUID() });
          }
          const url = character === 'maria' ? '/bar/cards/maria/' + view.id : base + 'matches/' + view.id;
          const act = async (action: object) => {
            view = await request(url, { requestId: randomUUID(), revision: view.runtime.revision, action });
          };
          if (character === 'timofey') {
            await act({ type: 'naval-shuffle', seed: 777 });
            await act({ type: 'ready' });
          }
          const cardActive = async () => {
            const db = await pool.connect();
            try { return (await visitorState(db, user, Date.now())).card.active; }
            finally { db.release(); }
          };
          if (character === 'daria' || character === 'arsenich') {
            await pool.query('update bar_visitor_accounts set purchased_at=$2, expires_at=$3 where user_id=$1',
              [user, new Date(), new Date(Date.now() + (character === 'daria' ? 15000 : 3600000))]);
            expect(await cardActive()).toBe(true);
          }
          const finished = () => character === 'maria' ? view.result !== null : view.runtime.game.winner !== null;
          for (let turn = 1; turn <= 450 && !finished(); turn++) {
            await tick(character === 'oleg' ? 1000 : 3000);
            view = await request(url);
            if (turn === 5 && character === 'daria') {
              expect(finished()).toBe(false);
              expect(await cardActive()).toBe(false);
            }
            if (finished() || view.ready) continue;
            if (character === 'maria') {
              const action = durak.legalActions({ ...view, hands: [view.hand, []] }, 0)[0];
              if (action) view = await request(url, { revision: view.revision, action });
              continue;
            }
            const game = view.runtime.game;
            if (game.kind === 'ochko') {
              const { phase, round } = game.series;
              if (phase === 'review') await act({ type: 'ochko-next', round });
              if (phase === 'play' && !game.done[0] && game.dealUntil[0] <= Date.now())
                await act({ type: 'ochko-stand', seq: game.actionSeq[0] + 1, round });
            } else if (game.kind === 'armwrestling') {
              if (Date.now() > game.startedAt)
                await act({ type: 'arm-input', seq: turn, supportHeld: true, support: 0.6, pressing: true, wrist: 'straight' });
            } else if (game.turn === 0 && view.runtime.animationUntil <= Date.now()) {
              if (game.kind === 'darts') {
                const target = barDarts.rotatePoint(barDarts.botTarget(game.scores[0]), game.boardAngle);
                const dy = (target.y - 1.6) * 400 / barDarts.SWIPE_GAIN;
                await act({ type: 'dart', gesture: { dy, dx: -dy * target.x / 1.4, durationMs: 400 } });
              } else if (game.kind === 'checkers') {
                await act({ type: 'checkers', path: barCheckers.bot(game, 2) });
              } else if (game.kind === 'battleship') {
                await act({ type: 'naval-attack', ...barBattleship.bot(game, turn) });
              } else if (game.kind === 'billiards') {
                const shot = barPool.bot(game, true, 0.5, turn, true, 0.8);
                if (shot.placement) await act({ type: 'place', point: shot.placement });
                await act({ type: 'shot', ...shot.shot });
              }
            }
          }
          expect(finished()).toBe(true);
          expect(await cardActive()).toBe(character === 'arsenich');
          expect(view.runtime?.reason).not.toBe('inactivity');
          if (character === 'grigory') expect(view.stake.payout).not.toBeNull();
          await verify();
        } finally { vi.useRealTimers(); }
      }, 60000,
    );

    it('does not bridge a missing bar confirmation or consume the same interval on late delivery', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { visit, state } = await barRestSetup();
        const id = randomUUID();
        await visit(id, 0);
        // The confirmation at 30 s was lost. The tab closes at 40 s.
        vi.setSystemTime(Date.now() + 40000);
        await visit(id, 2);
        expect((await state()).player.fatigue.barBonus).toBe(0);
        vi.setSystemTime(Date.now() + 1000);
        await visit(id, 1);
        await visit(id, 2);
        vi.setSystemTime(Date.now() + 29000);
        await visit(id, 3);
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.1, 7);
      } finally { vi.useRealTimers(); }
    });

    it('stops recovery at an unresolved Oleg fight after visiting conversations and the office', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { request, tick, verify, state, visit, id } = await barScenario();
        for (const name of ['daria', 'grigory', 'maria']) {
          await request('/bar/conversations/' + name);
          await tick(10000);
        }
        const entryId = randomUUID();
        await request('/bar/staff-room', { action: 'enter', entryId });
        await tick(10000);
        await request('/bar/staff-room', { action: 'leave', entryId });
        await tick(20000);
        expect((await verify()).bonus).toBeCloseTo(0.2, 7);
        const fight = await request('/bar/fights/oleg', {});
        vi.setSystemTime(Date.now() + 30000);
        expect((await visit(id, 3)).fightId).toBe(fight.id);
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.2, 7);
      } finally { vi.useRealTimers(); }
    });

    it.each(['darts', 'billiards', 'checkers', 'ochko', 'armwrestling', 'battleship', 'durak'])(
      'keeps online bar recovery independent of surrender and retries in %s', async kind => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
        try {
          const a = await barScenario();
          const b = await barScenario();
          const cards = kind === 'durak';
          const root = cards ? '/bar/cards/' : '/bar/games/';
          await a.request(root + 'queue', cards ? {} : { kind });
          const { matchId } = await b.request(root + 'queue', cards ? {} : { kind });
          expect(matchId).toBeTruthy();
          const path = root + 'matches/' + matchId;
          for (const [seat, player] of [a, b].entries()) {
            let view = await player.request(path);
            if (kind === 'battleship') view = await player.request(path, {
              revision: view.runtime.revision, requestId: randomUUID(),
              action: { type: 'naval-shuffle', seed: 777 + seat },
            });
            await player.request(path, cards ? { revision: view.revision, action: 'ready' } : {
              revision: view.runtime.revision, requestId: randomUUID(), action: { type: 'ready' },
            });
          }
          // Both tabs are open throughout setup, play, a lost response and replay.
          await a.tick(5500);
          await b.request(path);
          await a.tick(500);
          const view = await a.request(path);
          const final = cards ? { revision: view.revision, action: 'surrender' } : {
            revision: view.runtime.revision, requestId: randomUUID(), action: { type: 'surrender' },
          };
          const replies = await Promise.all([a.request(path, final), a.request(path, final)]);
          for (const reply of replies) {
            if (cards) expect(reply.result).toBe(1);
            else expect(reply.runtime.game.winner).not.toBe(reply.player);
          }
          const other = await b.request(path);
          if (cards) expect(other.result).toBe(0);
          else expect(other.runtime.game.winner).toBe(other.player);
          await a.tick(24000);
          for (const player of [a, b]) expect((await player.verify()).bonus).toBeCloseTo(0.1, 7);
        } finally { vi.useRealTimers(); }
      },
    );

    it('never replaces a newer keeper attempt when a lost start response is retried in another tab', async () => {
      const { u } = await wearSetup();
      const send = (payload: object) => app.inject({
        method: 'POST', url: '/duel/training/keeper', headers: { authorization: u.authorization }, payload,
      });
      const first = { action: 'start', skill: 'defense', requestId: randomUUID(), settings: practiceDrills.defaults };
      const next = { ...first, skill: 'speed', requestId: randomUUID() };
      const a = await send(first);
      expect(a.statusCode).toBe(200);
      const b = await send(next);
      expect(b.statusCode).toBe(200);
      const [old, current] = await Promise.all([send(first), send(next)]);
      expect(old.statusCode).toBe(409);
      expect(old.json().error.code).toBe('keeper_superseded');
      expect(current.json()).toEqual(b.json());
      const finish = { action: 'finish', ms: 1000, moves: [[0, 1, 0]] };
      const outdated = await send({ ...finish, id: a.json().id });
      expect(outdated.statusCode).toBe(409);
      expect(outdated.json().error.code).toBe('keeper_superseded');
      await pool.query("update keeper_practice set started_at=now()-interval '2 seconds' where id=$1", [b.json().id]);
      const result = await send({ ...finish, id: b.json().id });
      expect(result.statusCode).toBe(200);
      expect((await send({ ...finish, id: b.json().id })).json()).toEqual(result.json());
      const history = (await send({ action: 'state' })).json().history;
      expect(history).toHaveLength(1);
      expect(history[0].skill).toBe('speed');
    });

    it('lets the free skater rest at the bar during individual keeper practice', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { visit, state, headers } = await barRestSetup();
        const id = randomUUID();
        await visit(id, 0);
        const started = await app.inject({
          method: 'POST', url: '/duel/training/keeper', headers: await headers(),
          payload: { action: 'start', skill: 'speed', settings: { ...practiceDrills.defaults, seconds: 45 }, requestId: randomUUID() },
        });
        expect(started.statusCode, started.body).toBe(200);
        vi.setSystemTime(Date.now() + 30000);
        await visit(id, 1);
        const after = await state();
        expect(after.player.fatigue.barBonus).toBeCloseTo(0.1, 7);
        expect(after.goalie.fatigue.barBonus).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(['open', 'run', 'barbell'])('blocks bar recovery during %s and releases stale attempts', async mode => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { visit, state, headers } = await barRestSetup();
        const post = async (url: string, payload: object) => {
          const res = await app.inject({ method: 'POST', url, headers: await headers(), payload });
          expect(res.statusCode, res.body).toBe(200);
          return res.json();
        };
        const id = randomUUID();
        const tick = (ms: number) => vi.setSystemTime(Date.now() + ms);
        const open = () => post('/duel/training/start', { goalie: 'guest', period_number: 1 });
        const presence = (training_seed: string, active: boolean) =>
          post('/duel/training/presence', { training_seed, active });
        await visit(id, 0);
        const started = mode === 'open' ? await open() : await post('/gym/start', mode === 'run'
          ? { exercise: mode, program: 0, seconds: 60, pace: 8 }
          : { exercise: mode, weight: 40, goal: 12 });
        tick(mode === 'barbell' ? 500 : 30000);
        await visit(id, 1);
        expect((await state()).player.fatigue.barBonus).toBe(0);
        if (mode === 'open') {
          const next = await open();
          await presence(started.training_seed, false);
          tick(25000);
          await presence(next.training_seed, true);
          await visit(id, 2);
          tick(25000);
          await visit(id, 3);
          expect((await state()).player.fatigue.barBonus).toBe(0);
          tick(15000);
          await presence(next.training_seed, false);
          await presence(next.training_seed, true);
          tick(15000);
          await visit(id, 4);
          expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.05, 7);
          expect((await open()).shots_taken).toBe(0);
        }
        tick(181000);
        const later = randomUUID();
        await visit(later, 0);
        tick(30000);
        await visit(later, 1);
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(mode === 'open' ? 0.15 : 0.1, 7);
      } finally { vi.useRealTimers(); }
    });

    it('credits only time after leaving the gym and ignores a delayed cancellation', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { visit, state, headers } = await barRestSetup();
        const post = async (url: string, payload: object) =>
          app.inject({ method: 'POST', url, headers: await headers(), payload });
        const id = randomUUID();
        await visit(id, 0);
        const first = (await post('/gym/start', {exercise:'run', program:0, seconds:60, pace:8})).json();
        vi.setSystemTime(Date.now() + 15000);
        const leave = () => post('/gym/cancel', {id:first.id});
        expect((await leave()).statusCode).toBe(200);
        vi.setSystemTime(Date.now() + 15000);
        await visit(id, 1);
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.05, 7);
        expect((await post('/gym/start', {exercise:'barbell', weight:40, goal:5})).statusCode).toBe(200);
        expect((await leave()).statusCode).toBe(200);
        vi.setSystemTime(Date.now() + 1000);
        await visit(id, 2);
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.05, 7);
      } finally { vi.useRealTimers(); }
    });

    it.each(['reset', 'floor', 'midnight', 'cap'])('charges only effective bar recovery across the %s boundary', async mode => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(mode === 'midnight' ?
        '2026-06-02T23:59:45+03:00' : '2026-06-02T18:00:00+03:00') });
      try {
        const { user, visit, state } = await barRestSetup();
        const start = Date.now();
        const original = (await state()).player;
        original.skills[2].units = 0;
        const reset = mode === 'reset';
        original.fatigue = {
          initial: reset ? 96 : 20.1, total: reset ? 56 : 20.1, floor: reset ? 56 : 20,
          restMs: reset ? 8 * 3600000 - 15000 : 0,
          barBonus: mode === 'midnight' ? 10 : mode === 'cap' ? 9.97 : 0,
        };
        for (const n of [1, 2, 3, 6]) {
          vi.setSystemTime(start);
          await pool.query('update amateur_career set player=$2 where user_id=$1', [user, original]);
          const id = randomUUID();
          await visit(id, 0);
          for (let i = 1; i <= n; i++) {
            vi.setSystemTime(start + i * 30000 / n);
            await Promise.all([visit(id, i), visit(id, i)]);
          }
          const { player, goalie } = await state();
          expect(player.fatigue.total).toBeCloseTo(reset ? 5.125 : mode === 'cap' ? 20.02 : 20, 7);
          expect(player.fatigue.barBonus).toBeCloseTo(mode === 'cap' ? 10 : 0.05, 7);
          expect(player.fatigue.restMs).toBe(original.fatigue.restMs + 30000);
          expect(goalie.fatigue.barBonus).toBe(0);
          if (mode === 'cap') {
            // The first short pulse still uses the cap. Later ordinary rest catches up.
            vi.setSystemTime(start + 35000);
            await visit(id, n + 1);
            vi.setSystemTime(start + 60000);
            await visit(id, n + 2);
            expect((await state()).player.fatigue.barBonus).toBeCloseTo(9.97, 7);
          }
        }
      } finally { vi.useRealTimers(); }
    });

    it.each([false, true])('carries effective bar recovery into the next daily period (exit at eight hours: %s)', async exit => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { user, visit, state, headers } = await barRestSetup();
        const player = (await state()).player;
        player.skills[2].units = 0;
        player.fatigue = { initial: 96, total: 56, floor: 56, restMs: 8 * 3600000 - 300000, barBonus: 0 };
        await pool.query('update amateur_career set player=$2 where user_id=$1', [user, player]);
        let id = randomUUID(), step = 0;
        await visit(id, step);
        for (let i = 1; i <= 20; i++) {
          vi.setSystemTime(Date.now() + 30000);
          await visit(id, ++step);
          if (i === 10 && exit) {
            id = randomUUID();
            step = 0;
            await visit(id, step);
          }
        }
        // 5.2 after eight hours, then 0.5 ordinary and 1 extra over five minutes.
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(1, 7);
        const daily = await app.inject({
          method: 'POST', url: '/duel/daily/period/start', headers: await headers(), payload: {},
        });
        expect(daily.statusCode).toBe(200);
        expect(daily.json().career.player.fatigue).toBeCloseTo(3.7, 7);
        expect(daily.json().career).toMatchObject({ first: 7000, stop: 2600 });
      } finally { vi.useRealTimers(); }
    });

    it('counts bar rest once across clients and limits the daily skater bonus', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T18:00:00+03:00') });
      try {
        const { visit, state, headers } = await barRestSetup();
        const a = randomUUID(), b = randomUUID();
        const initial = await state();
        // Read-only projections include the endurance earned during the seven matches.
        const start = Date.now();
        vi.setSystemTime(start + 300000);
        const fiveMinutesAway = await state();
        vi.setSystemTime(start + 3600000);
        const hourAway = await state();
        vi.setSystemTime(start);
        expect((await app.inject({ method: 'POST', url: '/bar/access', payload: { visitId: a, step: 0 } })).statusCode).toBe(401);
        expect((await app.inject({ method: 'POST', url: '/bar/access', headers: await headers(),
          payload: { visitId: a, step: 0, elapsedMs: 300000 } })).statusCode).toBe(400);
        await Promise.all([visit(a, 0), visit(b, 0)]);
        for (let step = 1; step <= 10; step++) {
          vi.setSystemTime(Date.now() + 30000);
          await Promise.all([visit(a, step), visit(a, step), visit(b, step)]);
        }
        const after = await state();
        expect(after.player.fatigue.barBonus).toBeCloseTo(1, 6);
        expect(after.player.fatigue.total).toBeCloseTo(fiveMinutesAway.player.fatigue.total - 1, 6);
        expect(after.goalie.fatigue.total).toBeCloseTo(fiveMinutesAway.goalie.fatigue.total, 6);
        expect(after.goalie.fatigue.barBonus).toBe(0);
        for (const role of ['player', 'goalie']) {
          expect(after[role].fatigue.restMs).toBe(300000);
          expect(after[role].skills).toEqual(initial[role].skills);
        }
        for (let step = 11; step <= 120; step++) {
          vi.setSystemTime(Date.now() + 30000);
          await visit(a, step);
        }
        const hour = await state();
        expect(hour.player.fatigue.barBonus).toBe(10);
        expect(hour.player.fatigue.total).toBeCloseTo(hourAway.player.fatigue.total - 10, 5);
        vi.setSystemTime(Date.now() + 7 * 3600000);
        const night = await state();
        expect(night.player.fatigue.restMs).toBe(8 * 3600000);
        expect(night.player.fatigue.total).toBeCloseTo((initial.player.fatigue.total - 70) * 0.2, 5);
      } finally {
        vi.useRealTimers();
      }
    }, 30000);

    it('splits bar rest at Moscow midnight and ignores stale, offline and blocked visits', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-02T23:59:45+03:00') });
      try {
        const { user, visit, state, headers } = await barRestSetup();
        const id = randomUUID();
        await visit(id, 0);
        vi.setSystemTime(Date.now() + 30000);
        await visit(id, 1);
        const midnight = await state();
        expect(midnight.player.fatigue.barBonus).toBeCloseTo(0.05, 6);
        expect(midnight.player.fatigue.restMs).toBe(30000);
        vi.setSystemTime(Date.now() + 20000);
        await visit(id, 1);
        await visit(id, 0);
        await app.inject({ url: '/bar/access', headers: await headers() });
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.05, 6);
        vi.setSystemTime(Date.now() + 60000);
        await visit(id, 2);
        await pool.query("insert into bar_conflicts(user_id,day,blocked_until) values ($1,current_date,now()+interval '1 hour')", [user]);
        vi.setSystemTime(Date.now() + 30000);
        expect((await visit(id, 3)).blockedUntil).toBeTruthy();
        expect((await state()).player.fatigue.barBonus).toBeCloseTo(0.05, 6);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not apply bar rest during a daily period or enroll a legacy player', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const { visit, state, headers } = await barRestSetup();
        const id = randomUUID();
        await visit(id, 0);
        const start = await app.inject({
          method: 'POST', url: '/duel/daily/period/start', headers: await headers(),
        });
        expect(start.statusCode).toBe(200);
        vi.setSystemTime(Date.now() + 30000);
        await visit(id, 1);
        expect((await state()).player.fatigue.barBonus).toBe(0);
        await pool.query('update amateur_career_rules set enabled=false');
        const legacy = await createUser();
        for (const step of [0, 1]) {
          vi.setSystemTime(Date.now() + 30000);
          const response = await app.inject({
            method: 'POST', url: '/bar/access', headers: { authorization: legacy.authorization },
            payload: { visitId: id, step },
          });
          expect(response.statusCode).toBe(200);
        }
        expect((await pool.query('select 1 from amateur_career where user_id=$1', [legacy.userId])).rowCount).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('applies career recovery once under concurrent retries and binds the recipient', async () => {
      const { u, use, load, state, read, offer } = await recoverySetup();
      await load();
      await load();
      const before = await state();
      const key = randomUUID();
      const requests = await Promise.all([use('player', key), use('player', key)]);
      for (const response of requests) {
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ role: 'player', appliedPoints: 20 });
      }
      const after = await state();
      expect(after.player.fatigue.total).toBeCloseTo(before.player.fatigue.total - 20, 2);
      expect(after.player.fatigue.floor).toBeLessThanOrEqual(after.player.fatigue.total);
      expect(after.goalie.fatigue.total).toBeCloseTo(before.goalie.fatigue.total, 2);
      expect(after.player.skills).toEqual(before.player.skills);
      expect((await use('goalie', key)).statusCode).toBe(409);
      expect((await use('player', key, randomUUID())).statusCode).toBe(409);
      expect((await use('goalie')).statusCode).toBe(409);
      expect((await read()).balances.stars).toBe(7);
      const check = await pool.query(
        `select charges_available, (select count(*)::int from currency_ledger
           where user_id=$1 and reason='recovery_kit_use') as uses
         from user_inventory_item where user_id=$1 and inventory_item_id=$2`,
        [u.userId, offer.id],
      );
      expect(check.rows).toEqual([{ charges_available: 0, uses: 1 }]);
    });

    it('limits career recovery to actual goalie fatigue and preserves stock on rejection', async () => {
      const { u, use, load, state, offer } = await recoverySetup();
      expect((await use('goalie')).statusCode).toBe(409);
      expect((await use('both')).statusCode).toBe(400);
      await load();
      const before = await state();
      expect((await use('player', randomUUID(), randomUUID())).statusCode).toBe(409);
      const payload = {
        action: 'recover',
        role: 'goalie',
        itemId: offer.id,
        idempotencyKey: randomUUID(),
      };
      const url = '/inventory/recovery/use';
      expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(401);
      const stranger = await createUser();
      expect(
        (
          await app.inject({
            method: 'POST',
            url,
            payload,
            headers: { authorization: stranger.authorization },
          })
        ).statusCode,
      ).toBe(403);
      const response = await use('goalie');
      expect(response.statusCode).toBe(200);
      expect(response.json().appliedPoints).toBeCloseTo(before.goalie.fatigue.total, 2);
      const after = await state();
      expect(after.goalie.fatigue).toMatchObject({ total: 0, floor: 0, initial: 0 });
      expect(after.player.fatigue.total).toBeCloseTo(before.player.fatigue.total, 2);
      expect(after.goalie.skills).toEqual(before.goalie.skills);
      expect(
        (await pool.query('select 1 from recovery_kit_application where user_id=$1', [u.userId]))
          .rowCount,
      ).toBe(0);
    });

    it('serializes competing career recovery requests for the last shared kit', async () => {
      const { use, load, state } = await recoverySetup();
      await load();
      const results = await Promise.all([use('player'), use('goalie')]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const after = await state();
      const totals = [after.player.fatigue.total, after.goalie.fatigue.total];
      expect(totals.filter((n) => n === 0)).toHaveLength(1);
      expect(totals.filter((n) => n > 0)).toHaveLength(1);
    });

    it('skips legacy timers after training for career recovery without spending the kit', async () => {
      const { u, read, offer } = await recoverySetup();
      const session = await pool.query(
        `insert into training_session
           (user_id, day_date, selected_period, state, game_core_version, training_seed)
         values ($1, (now() at time zone 'Europe/Moscow')::date, 1, 'closed', 1, 'career-rest')
         returning id`,
        [u.userId],
      );
      await pool.query(
        `insert into shot_session
           (user_id, mode, training_session_id, period_number, shot_index, seed,
            input_payload, server_result, game_core_version)
         values ($1, 'training', $2, 1, 1, 'career-rest', '{}', 'save', 1)`,
        [u.userId, session.rows[0].id],
      );
      const client = await pool.connect();
      try {
        for (const action of ['start_daily_period', 'start_classic'] as const) {
          const lock = await getGameplayLockState(client, {
            userId: u.userId,
            action,
            now: new Date(),
          });
          expect(lock.blocked).toBe(false);
          const oldClient = await app.inject({
            method: 'POST',
            url: '/inventory/recovery/use',
            headers: { authorization: u.authorization },
            payload: { itemId: offer.id, action, idempotencyKey: randomUUID() },
          });
          expect(oldClient.statusCode).toBe(409);
        }
      } finally {
        client.release();
      }
      expect((await read()).items.recovery).toContainEqual(
        expect.objectContaining({ itemId: offer.id, chargesAvailable: 1 }),
      );
      expect((await u.request('/duel/daily/period/start', 'POST')).statusCode).toBe(200);
    });

    it.each(['player','goalie','both','none'] as const)(
      'charges tournament fatigue once per played attempt with %s nutrition for one of two periods',
      async nutritionFor => {
        const { u, id } = await wearSetup();
        const food = id('nutrition');
        const occurredAt = new Date();
        const settle = async (attempt: string) => {
          const client = await pool.connect();
          try {
            await client.query('begin');
            const receipt = await recordCareerActivity(client, u.userId, attempt, {
              kind: 'duel', format: 'express_plus', tournament: true, shots: 2, faced: 2, activeMs: 2000,
            }, {
              occurredAt, plan: { selected: { goalie_protection: null }, nutritionFor, replacementRules: {} },
              stickPaid: true, goalieMs: 2000, nutritionMs: 2000,
              meals: [{id: food, playerMs: 1000, goalieMs: 1000}, {id: null, playerMs: 1000, goalieMs: 1000}],
            });
            await client.query('commit');
            return receipt;
          } catch (e) {
            await client.query('rollback');
            throw e;
          } finally {
            client.release();
          }
        };
        const state = async () => (await pool.query(
          'select c.player,c.goalie,i.charges_available from amateur_career c join user_inventory_instance i using(user_id) where i.id=$1', [food],
        )).rows[0];
        const before = await state();
        const receipts = await Promise.all([settle('scheduled'), settle('scheduled')]);
        expect(receipts[0]).toEqual(receipts[1]);
        expect(receipts[0]).not.toHaveProperty('gainedUnits');
        for (const count of [1,2]) {
          if (count === 2) await settle('replay');
          const after = await state();
          const fed = (role: 'player' | 'goalie') => nutritionFor === 'both' || nutritionFor === role;
          for (const role of ['player', 'goalie'] as const)
            expect(after[role].fatigue.total).toBeCloseTo(count * 10 * (fed(role) ? 0.985 : 1), 6);
          expect(before.charges_available - after.charges_available)
            .toBe(count * 1000 * (Number(fed('player')) + Number(fed('goalie'))));
        }
      },
    );

    it.each(['off', 'same', 'sameOrLower', 'best'] as const)(
      'reconciles all five slots after concurrent settlement with %s replacements', async rule => {
        const { u, settle, read, id, patch } = await wearSetup();
        const slots = ['stick', 'skates', 'goalie_skates', 'goalie_protection', 'nutrition'];
        const replacementRules = Object.fromEntries(slots.map(slot => [slot, rule]));
        expect((await patch({ replacementRules })).statusCode).toBe(200);
        // Keep a tenth on each shot item. A full-price shot uses it without
        // borrowing the missing nine tenths from the spare.
        await pool.query(
          `update user_inventory_instance set charges_available=1,
            career_debt=case when id in ($2,$3) then 0.9 else 0 end where id=any($1::uuid[])`,
          [slots.map(id), id('stick'), id('goalie_protection')],
        );
        await pool.query(
          `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
            select $1,id,10000,10000 from admin_inventory_items where deleted_at is null
              and item_kind=any($2::text[]) and rarity in ('common','legendary')`,
          [u.userId, slots],
        );
        const before = await read();
        const event = { kind: 'duel', format: 'classic', shots: 4, faced: 3, activeMs: 1000 } as const;
        const receipts = await Promise.all([settle('retry', event), settle('retry', event)]);
        expect(receipts[0]).toEqual(receipts[1]);
        const after = await read();
        expect(after.balances).toEqual(before.balances);
        expect(after.preferences.replacementRules).toEqual(replacementRules);
        expect(after.lastWear.changes).toHaveLength(5);
        const remains = (await pool.query(
          `select a.id,i.item_kind as slot,i.rarity,(a.charges_available-a.career_debt)::float8 as stock
            from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
            where a.user_id=$1 and i.item_kind=any($2::text[])`, [u.userId, slots],
        )).rows;
        const spareCost = [3, 10.5, 4, 2, 1999];
        for (const [i, slot] of slots.entries()) {
          const start = id(slot);
          expect(remains.find(row => row.id === start).stock).toBe(0);
          const spares = remains.filter(row => row.slot === slot && row.id !== start);
          expect(spares).toHaveLength(2);
          const chosen = rule === 'off' ? null : rule === 'best' ? 'legendary' : 'common';
          const next = spares.find(row => row.rarity === chosen)?.id ?? null;
          expect(after.lastWear.changes).toContainEqual(expect.objectContaining({ slot, from: start, to: next }));
          for (const item of spares)
            expect(item.stock).toBe(10000 - (item.id === next ? spareCost[i]! : 0));
        }
        expect(await read()).toEqual(after);
      },
    );

    it('settles career wear once with a spare, shared shortage and a partial skate distance', async () => {
      const { u, settle, read, id } = await wearSetup();
      const reserve = await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
       select $1,id,case rarity when 'common' then 1800 else 3600 end,case rarity when 'common' then 1800 else 3600 end
       from admin_inventory_items where item_kind='stick' and rarity in ('common','legendary') and deleted_at is null returning id,charges_available`,
        [u.userId],
      );
      const spare = reserve.rows.find((i) => i.charges_available === 1800).id;
      await pool.query(
        'update user_inventory_instance set charges_available=case when id=$1 then 3 else 1000 end where id in ($1,$2)',
        [id('stick'), id('nutrition')],
      );
      const event = {
        kind: 'duel',
        format: 'classic',
        shots: 80,
        faced: 80,
        activeMs: 1000,
      } as const;
      const results = await Promise.all([settle('match', event), settle('match', event)]);
      expect(results[0]).toEqual(results[1]);
      const after = await read();
      expect(after.equipped.stickItemId).toBe(spare);
      expect(after.items.stick).toContainEqual(
        expect.objectContaining({ id: spare, chargesAvailable: 1723 }),
      );
      expect(after.items.stick).toContainEqual(expect.objectContaining({ chargesAvailable: 3600 }));
      expect(after.goalieItems).toContainEqual(
        expect.objectContaining({ kind: 'goalie_protection', chargesAvailable: 2320 }),
      );
      expect(after.items.skates).toContainEqual(
        expect.objectContaining({ chargesAvailable: 7188.5 }),
      );
      expect(after.equipped.nutritionItemId).toBeNull();
      expect(after.lastWear).toMatchObject({
        source: 'duel',
        playerReduction: 0.015,
        goalieReduction: 0.015,
      });
      expect(after.lastWear.changes).toContainEqual(
        expect.objectContaining({ slot: 'stick', from: id('stick'), to: spare }),
      );
      expect(
        (
          await pool.query(
            'select charges_available from user_inventory_item where user_id=$1 and inventory_item_id=(select inventory_item_id from user_inventory_instance where id=$2)',
            [u.userId, spare],
          )
        ).rows[0].charges_available,
      ).toBe(1723);
    });

    it('preserves career wear tenths, separates guest saves and only feeds the selected athlete', async () => {
      const { settle, read, patch } = await wearSetup();
      expect((await patch({ nutritionFor: 'goalie' })).statusCode).toBe(200);
      const event = { kind: 'open', ownGoalie: true, shots: 1, activeMs: 1000 } as const;
      for (let n = 0; n < 10; n++) await settle('practice-' + n, event);
      const ten = await read();
      expect(ten.goalieItems).toContainEqual(
        expect.objectContaining({ kind: 'goalie_protection', chargesAvailable: 2399 }),
      );
      expect(ten.lastWear).toMatchObject({ playerReduction: 0, goalieReduction: 0.03 });
      await settle('guest', { ...event, shots: 80, ownGoalie: false });
      expect((await read()).goalieItems).toEqual(ten.goalieItems);
      await settle('goalie', { ...event, shots: 80 });
      expect((await read()).goalieItems).toContainEqual(
        expect.objectContaining({ kind: 'goalie_protection', chargesAvailable: 2391 }),
      );
      const before = await read();
      await settle('cancel', { ...event, shots: 0, activeMs: 0 });
      expect(await read()).toEqual(before);
    });

    it('rolls discipline across local midnight and drops older receipts at day 29', async()=>{
      const {u}=await wearSetup();
      const get=async()=>(await u.request('/me/career')).json().discipline;
      await pool.query("update users set timezone='Asia/Tokyo' where id=$1",[u.userId]);
      await pool.query("update amateur_onboarding_starter_grant set granted_at=now()-interval '35 days' where user_id=$1",[u.userId]);
      await pool.query(`insert into amateur_career_event(user_id,source,attempt_id,version,occurred_at,activity,result)
        select $1,'bonus',n::text,1,
          (date_trunc('day',now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo')-delta,
          jsonb_build_object('outcome',outcome),jsonb_build_object('halfway',true)
        from (values (1,interval '0 seconds','failed'),(2,interval '1 second','repeat'),
          (3,interval '27 days','repeat'),(4,interval '27 days 1 second','repeat'),
          (5,interval '0 seconds','abandoned')) v(n,delta,outcome)`,[u.userId]);
      expect(await get()).toMatchObject({days:28,points:2.5,target:48,today:0.5,activeDays:3});
    });

    it('calculates discipline from local promotion day, closing periods and best daily progress', async () => {
      const {u,settle}=await wearSetup();
      const get=async()=>(await u.request('/me/career')).json().discipline;
      expect(await get()).toMatchObject({days:1,points:0,activeDays:0});
      await pool.query("update amateur_onboarding_starter_grant set granted_at=now()-interval '6 days' where user_id=$1",[u.userId]);
      const day=(await pool.query(`insert into day_pool(user_id,day_date,state,current_period,game_core_version,daily_seed)
        select id,(now() at time zone timezone)::date,'closed',3,1,'discipline' from users where id=$1 returning id`,[u.userId])).rows[0].id;
      const periods=(start:number,end:number)=>pool.query(`insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
        select $1,n,now()-interval '1 minute',now(),30,1,'quota' from generate_series($2::int,$3::int) n`,[day,start,end]);
      await periods(1,2);
      expect(await get()).toMatchObject({days:7,points:0.5,target:12,activeDays:1});
      await periods(3,3);
      await settle('half-open',{kind:'open',ownGoalie:false,shots:50,activeMs:2000});
      expect(await get()).toMatchObject({points:1.5});
      await settle('full-open',{kind:'open',ownGoalie:false,priorShots:50,shots:50,activeMs:2000});
      await settle('bonus-a',{kind:'bonus',challenge:'speed',outcome:'firstClear',shots:5,activeMs:2000});
      await settle('bonus-b',{kind:'bonus',challenge:'speed',outcome:'repeat',shots:5,activeMs:2000});
      expect(await get()).toMatchObject({points:3,value:25,today:3});
      expect((await getUserPublicProfile(pool,u.userId))?.discipline).toBe(25);
      await pool.query("update amateur_career_event set occurred_at=now()-interval '1 day' where user_id=$1 and source='bonus'",[u.userId]);
      expect(await get()).toMatchObject({points:3,today:2,activeDays:2});
      await pool.query("update amateur_career_event set occurred_at=now()-interval '8 days' where user_id=$1 and source='bonus'",[u.userId]);
      expect(await get()).toMatchObject({points:2,today:2,activeDays:1});
    });

    it('checks treadmill touches, time, ownership, journal and concurrent retry', async () => {
      const u = await promoteCareer();
      const other = await createUser();
      const post = (path: string, payload: object, authorization = u.authorization) =>
        app.inject({ method: 'POST', url: '/gym/' + path, headers: { authorization }, payload });
      const cfg = { exercise: 'run', program: 0, pace: 12, seconds: 15 };
      expect((await post('start', { ...cfg, seconds: 13 })).statusCode).toBe(400);
      const started = await post('start', cfg);
      expect(started.statusCode).toBe(200);
      const { id } = started.json();
      const replay = {
        id,
        touches: [
          { at: 0, x: 143, y: 401 },
          { at: 400, x: 250, y: 369 },
        ],
      };
      expect((await post('finish', { ...replay, quality: 1 })).statusCode).toBe(400);
      expect((await post('finish', replay)).statusCode).toBe(400);
      expect((await post('finish', replay, other.authorization)).statusCode).toBeGreaterThanOrEqual(
        400,
      );
      await pool.query(
        "update career_gym_attempt set started_at=started_at-interval '15 seconds' where user_id=$1",
        [u.userId],
      );
      const results = await Promise.all([post('finish', replay), post('finish', replay)]);
      expect(results[0]!.json().workout).toMatchObject({
        activeMs: 15000,
        completed: false,
        config: cfg,
      });
      expect(results[1]!.json()).toEqual(results[0]!.json());
      const state = (await u.request('/gym')).json();
      expect(state.history).toHaveLength(1);
      expect(state.run.local).toBeGreaterThan(0);
      expect(state.barbell.local).toBe(0);
      expect(state.player.fatigue).toBeGreaterThan(5);
      expect(state.units[2]).toBeGreaterThan(0);
      const previous = (await u.request('/gym?month=2001-01')).json();
      expect(previous.history).toHaveLength(0);
      expect(state.history[0].levelGain).toBeGreaterThan(0);
      expect(previous.totals.run.levelGain).toBe(state.history[0].levelGain);
      expect(previous.totals).toMatchObject({
        run: { count: 1, volume: Math.floor(state.history[0].workout.volume), units: state.history[0].units[2] },
        barbell: { count: 0, volume: 0, units: 0 },
      });
      expect(state.conditions[2].workoutQuality).toBeGreaterThan(0);
      expect(state.conditions[2].form.percent).toBe(state.player.form.endurance);
      expect(state.totals).toBeUndefined();
    });

    it.each([152, 160])('credits one set on core %i, keeps exercises independent and clears local load at Moscow midnight', async version => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(new Date('2027-01-31T20:59:49Z'));
        const u = await promoteCareer();
        const post = (path: string, payload: object) =>
          app.inject({
            method: 'POST',
            url: '/gym/' + path,
            headers: { authorization: u.authorization },
            payload,
          });
        const cfg = { exercise: 'barbell', weight: 40, goal: 1 };
        const taps = Array.from({ length: 9 }, (_, i) => ({ at: i * 100, x: 20, y: 20 }));
        for (const invalid of [{ weight: 41 }, { weight: 125 }, { goal: 13 }, { sets: 3 }])
          expect((await post('start', { ...cfg, ...invalid })).statusCode).toBe(400);
        const stale = (await post('start', cfg)).json();
        const { id } = (await post('start', cfg)).json();
        vi.setSystemTime(Date.now() + 3000);
        expect((await post('finish', { id: stale.id, touches: taps })).statusCode).toBe(409);
        // Replay both the original gym release and the last pre-merge release.
        await pool.query("update career_gym_attempt set attempt=jsonb_set(attempt,'{version}',to_jsonb($2::int)) where user_id=$1", [u.userId, version]);
        const first = (await post('finish', { id, touches: taps })).json();
        expect(first.workout).toMatchObject({ volume: 1, targetVolume: 1, completed: true });
        expect(first.gainedUnits[0]).toBeGreaterThan(0);
        expect(first.gainedUnits[2]).toBe(0);
        expect(first.gainedLevels[0]).toBeGreaterThan(0);
        const state = (await u.request('/gym')).json();
        expect(state.run.local).toBe(0);
        expect(state.barbell.local).toBeGreaterThan(0);
        await pool.query(
          `update amateur_career_event set result=jsonb_set(result,'{workout,local}','90') where user_id=$1 and source='gym'`,
          [u.userId],
        );
        expect((await post('start', cfg)).statusCode).toBe(409);
        vi.setSystemTime(Date.now() + 10000);
        const next = (await u.request('/gym')).json();
        expect(next.history).toHaveLength(0);
        expect(next.player.fatigue).toBeGreaterThan(5);
        expect(next.barbell.local).toBe(0);
        expect((await u.request('/gym?month=2027-01')).json().history).toHaveLength(1);
        const empty = await post('start', cfg);
        expect((await post('finish', { id: empty.json().id, touches: [] })).json()).toEqual({
          workout: null,
        });
        expect((await u.request('/gym')).json().history).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('settles verified gym volume and quality separately and ignores repeat attempts', async () => {
      const {u,read}=await wearSetup();
      const before=(await u.request('/me/career')).json();
      expect(before.gym).toMatchObject({strength:0,endurance:0,form:{strength:80,endurance:80},fatigue:0});
      const stock=await read();
      const submit=async(input:unknown)=>{
        const client=await pool.connect();
        try {
          await client.query('begin');
          const receipt=await settleVerifiedGym(client,u.userId,input);
          await client.query('commit');
          return receipt;
        }catch(error){
          await client.query('rollback');
          throw error;
        }finally{client.release()}
      };
      const part={attemptId:'lift-1',exercise:'barbell',volume:5,targetVolume:10,quality:0.4,completed:false,activeMs:10000};
      await expect(submit({...part,quality:2})).rejects.toThrow();
      await expect(submit({...part,volume:-1})).rejects.toThrow();
      await expect(submit({...part,activeMs:0})).rejects.toThrow();
      const attempts=await Promise.all([submit(part),submit(part)]);
      expect(attempts[0]).toEqual(attempts[1]);
      expect(attempts[0]?.gainedUnits).toEqual([1560,0,0]);
      const run=await submit({...part,attemptId:'run-1',exercise:'run',volume:10,quality:1,completed:true});
      expect(run?.gainedUnits).toEqual([0,0,3900]);
      const after=(await u.request('/me/career')).json();
      expect(after.discipline.today).toBe(1.5);
      expect(after.gym.strength).toBeGreaterThan(0);
      expect(after.gym.endurance).toBeGreaterThan(0);
      expect(after.gym.fatigue).toBeGreaterThan(10);
      expect(after.goalie.skills).toEqual(before.goalie.skills);
      expect((await read()).items).toEqual(stock.items);
      expect((await pool.query("select count(*)::int as n from amateur_career_event where user_id=$1 and source='gym'",[u.userId])).rows[0].n).toBe(2);
    });

    it('validates continuous endurance and stores a full timer only once', async () => {
      const {u}=await wearSetup();
      const send=(payload:object)=>app.inject({method:'POST',url:'/duel/training/keeper',headers:{authorization:u.authorization},payload});
      const start=(seconds:number,series=1)=>send({
        action:'start',skill:'endurance',requestId:randomUUID(),
        settings:{...practiceDrills.defaults,seconds,series},
      });
      for(const seconds of [15,31,361]) expect((await start(seconds)).statusCode).toBe(400);
      expect((await start(120,3)).statusCode).toBe(400);
      const opened=await start(360);
      expect(opened.statusCode).toBe(200);
      const {id,plan}=opened.json();
      expect(plan).toMatchObject({duration:360000,series:1});
      await pool.query("update keeper_practice set started_at=now()-interval '7 minutes' where id=$1",[id]);
      const finish={action:'finish',id,moves:[],ms:360000};
      const first=await send(finish);
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({score:{saves:0,ms:360000,done:true},gain:0});
      expect((await send(finish)).json()).toEqual(first.json());
      const history=(await send({action:'state'})).json().history;
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({skill:'endurance',continuous:true});
    });

    it.each(['cones', 'slalom', 'defense', 'endurance', 'legacy'])(
      'settles keeper skate wear from the replay for %s', async mode => {
        const { u, id } = await wearSetup();
        const send = async (payload: object) => {
          const res = await app.inject({
            method: 'POST', url: '/duel/training/keeper', headers: { authorization: u.authorization }, payload,
          });
          expect(res.statusCode, res.body).toBe(200);
          return res.json();
        };
        const balance = async () => Number((await pool.query(
          'select charges_available - career_debt as stock from user_inventory_instance where id=$1',
          [id('goalie_skates')],
        )).rows[0].stock);
        const manual = mode !== 'legacy' && mode !== 'endurance';
        const skill = mode === 'defense' || mode === 'endurance' ? mode : 'speed';
        for (const move of manual ? [false, true] : [false]) {
          const before = await balance();
          const { id: run, plan, seed } = await send({
            action: 'start', skill, requestId: randomUUID(),
            settings: { ...practiceDrills.defaults, exercise: Number(mode === 'slalom') },
          });
          await pool.query("update keeper_practice set started_at=now()-interval '10 seconds' where id=$1", [run]);
          if (mode === 'legacy') await pool.query(
            "update keeper_practice set version=158, plan=plan-'manualSpeed' where id=$1", [run],
          );
          // A pre-168 route has no frozen pace and keeps its original gate cutoff.
          if (move && mode === 'slalom') {
            delete plan.limit.slalomPace;
            await pool.query("update keeper_practice set plan=plan #- '{limit,slalomPace}' where id=$1", [run]);
          }
          if (move) await pool.query('update keeper_practice set version=160 where id=$1', [run]);
          const ms = 1000;
          const moves = skill === 'speed' ? (move ? [[0, 1, 0], [12, 2, 0]] : [[0, 2, 0]])
            : move ? [[0, 1, 0]] : [];
          let cost = 0;
          if (!manual) cost = 2 * plan.team.keeperHz / 10;
          else if (move && skill === 'defense') cost = practiceDefense.goalLimit / 472 / 10;
          else if (move) {
            const sim = practiceSlalom.slalom(plan, practiceSlalom.course(plan, seed), seed);
            for (let i = 0; i < 60; i++) sim.step({ x: Number(i < 12), y: 0, held: true });
            cost = (sim.position.x - 286) / 472 / 10;
            expect(cost).toBeGreaterThan(0);
          }
          const finish = { action: 'finish', id: run, ms, moves };
          const result = await send(finish);
          expect(await send(finish)).toEqual(result);
          expect(before - await balance()).toBeCloseTo(cost, 5);
        }
      },
    );

    it('settles actual slalom gates and travel on timeout and manual finish', async () => {
      const { u } = await wearSetup();
      const send = async (payload: object) => {
        const res = await app.inject({
          method: 'POST', url: '/duel/training/keeper', headers: { authorization: u.authorization }, payload,
        });
        expect(res.statusCode, res.body).toBe(200);
        return res.json();
      };
      for (const full of [true, false]) {
        const preview = await send({ action: 'state' });
        const settings = { ...practiceDrills.defaults, exercise: 1, route: 2, gap: full ? 2 : 1, laps: full ? 3 : 2 };
        const expected = practiceDrills.build('speed', settings, undefined, undefined, undefined, 0, preview.team, preview.routeSeed);
        const start = { action: 'start', requestId: randomUUID(), skill: 'speed', settings };
        const { id, plan, seed } = await send(start);
        expect(seed).toBe(preview.routeSeed);
        expect(plan.limit.slalomMs).toBe(expected.limit!.slalomMs);
        expect(await send(start)).toMatchObject({ id, plan, seed });
        if (full) expect(plan.limit.capacity).toBeLessThan(plan.target);
        const gates = full ? plan.target : Math.floor(plan.limit.capacity / 2);
        const course = practiceSlalom.course(plan, seed);
        const run = practiceSlalom.slalom(plan, course, seed);
        const moves = [];
        let path = 0;
        for (let tick = 0; tick < 3600 && !run.score.done && run.score.passed < gates; tick++) {
          const { x, y } = run.position;
          const target = course[run.score.passed % course.length]!;
          const dx = target.x - x, dy = target.y - y;
          const length = Math.hypot(dx, dy) || 1;
          moves.push([tick, dx / length, dy / length]);
          run.step({ held: true, x: dx / length, y: dy / length });
          path += Math.hypot(run.position.x - x, run.position.y - y);
        }
        if (full) expect(run.ms).toBe(plan.limit.slalomMs);
        else expect(run.score.passed).toBe(gates);
        await pool.query("update keeper_practice set started_at=now()-interval '2 minutes' where id=$1", [id]);
        const earned = practiceRewards.fullReward(plan, 0, run.score.passed);
        const receipt = await send({ action: 'finish', id, ms: run.ms, moves });
        expect(receipt.gain).toBeGreaterThan(0);
        expect(receipt.gain).toBe(earned);
        const { rows } = await pool.query('select last_wear from amateur_career where user_id=$1', [u.userId]);
        const skates = rows[0].last_wear.spent.find((item: { slot: string }) => item.slot === 'goalie_skates');
        expect(skates.amount).toBeCloseTo(path / 472 / 10, 7);
      }
    });

    it('credits all saves once and ignores obsolete preferences from an older client', async () => {
      const {u}=await wearSetup();
      const send=(payload:object)=>app.inject({method:'POST',url:'/duel/training/keeper',headers:{authorization:u.authorization},payload});
      const settings={...practiceDrills.defaults,focus:'glove',puck:0,shooters:2,shots:10};
      const start={action:'start',skill:'defense',requestId:randomUUID(),settings};
      expect((await send({...start,settings:{...settings,focus:'other'}})).statusCode).toBe(400);
      const opened=await send(start);
      expect(opened.statusCode).toBe(200);
      const {id,plan,seed}=opened.json();
      expect(plan.focus).toBe('balanced');
      const frame=practiceDefense.defense(plan,seed);
      let pos=frame(0);
      const moves=[];
      while(!pos.done){
        const at=pos.impact-800;
        const x=Math.max(0, Math.min(1,(pos.aim-(moves.length < 3 ? 0 : 14)-practiceDefense.middle)/(2*practiceDefense.goalLimit)+0.5));
        moves.push([at,x,0]);
        frame(at,x);
        pos=frame(pos.impact+700);
      }
      await pool.query("update keeper_practice set started_at=now()-interval '10 minutes' where id=$1",[id]);
      const body={action:'finish',id,moves,ms:pos.impact+700};
      expect((await send({...body,style:{bias:1}})).statusCode).toBe(400);
      const [a,b]=await Promise.all([send(body),send(body)]);
      expect(a.statusCode).toBe(200);
      expect(a.json()).toEqual(b.json());
      expect(a.json().style).toBeUndefined();
      const state=(await send({action:'state'})).json();
      expect(state.team.goalie.style).toBeUndefined();
      const {score,gain}=a.json();
      expect(score.saves).toBeGreaterThan(0);
      expect(gain).toBe(practiceRewards.reward(plan,0,score));
      expect(state.remaining.defense).toBe(3900-gain);
    });

    it('checks keeper replays, daily skill budgets, retries, owner and independent inventory',async()=>{
      const {u,read}=await wearSetup();
      const url='/duel/training/keeper';
      const send=(payload:object)=>app.inject({method:'POST',url,headers:{authorization:u.authorization},payload});
      expect((await app.inject({method:'POST',url,payload:{action:'state'}})).statusCode).toBe(401);
      const state=async()=> (await send({action:'state'})).json();
      const before=(await u.request('/me/career')).json();
      const stock=await read();
      const start={action:'start',skill:'defense',requestId:randomUUID(),settings:{...practiceDrills.defaults,puck:2,shooters:5,shots:30}};
      expect((await send({...start,settings:{...start.settings,shots:31}})).statusCode).toBe(400);
      expect((await state()).remaining).toEqual({speed:3900,defense:3900,endurance:3900});
      const offset=async(id:string)=>pool.query("update keeper_practice set started_at=now()-interval '10 minutes' where id=$1",[id]);
      expect((await state()).protectionBonus).toEqual(expect.any(Number));
      for(let i=0;i<2;i++){
        const cmd={...start,requestId:randomUUID()};
        const opened=await send(cmd);
        expect(opened.statusCode).toBe(200);
        const {id,plan,seed}=opened.json();
        if (i === 0) {
          delete plan.limit;
          delete plan.manualSpeed;
          await pool.query("update keeper_practice set version=156, plan=plan-'manualSpeed'-'limit' where id=$1", [id]);
        }
        expect((await send(cmd)).json().id).toBe(id);
        const frame=practiceDefense.defense(plan,seed);
        let pos=frame(0);
        const moves=[];
        while(!pos.done){
          const at=pos.impact-650;
          const x=(pos.aim-practiceDefense.middle)/(2*practiceDefense.goalLimit)+0.5;
          moves.push([at,x,0]);
          frame(at,x);
          pos=frame(pos.impact+700);
        }
        const body={action:'finish',id,moves,ms:pos.impact+700};
        expect((await send({...body,id:randomUUID()})).statusCode).toBe(409);
        expect((await send({...body,quality:1})).statusCode).toBe(400);
        expect((await send(body)).statusCode).toBe(409);
        await offset(id);
        const [one,two]=await Promise.all([send(body),send(body)]);
        expect(one.statusCode).toBe(200);
        expect(one.json()).toEqual(two.json());
        expect(one.json().score.saves).toBe(pos.score.saves);
        expect(one.json().gain).toBe(i===0?3900:0);
      }
      expect((await state()).remaining).toEqual({speed:3900,defense:0,endurance:3900});
      for(const exercise of [0,1]){
        const {id,plan,seed}=(await send({...start,skill:'speed',requestId:randomUUID(),settings:{...start.settings,exercise}})).json();
        await offset(id);
        const course=practiceSlalom.course(plan,seed);
        const run=practiceSlalom.slalom(plan,course,seed);
        const moves=[];
        for(let tick=0;tick<600&&!run.score.done;tick++){
          const to=run.target??course[run.score.passed%6]!;
          const x=to.x-run.position.x,y=to.y-run.position.y;
          const len=Math.hypot(x,y)||1;
          moves.push([tick,x/len,y/len]);
          run.step({held:true,x:x/len,y:y/len});
        }
        expect((await send({action:'finish',id,ms:run.ms,moves:[[0,1,1]]})).statusCode).toBe(400);
        const res=await send({action:'finish',id,ms:run.ms,moves});
        expect(res.statusCode).toBe(200);
        expect(res.json().score.passed).toBe(run.score.passed);
        if(!exercise) expect(res.json().gain).toBeGreaterThan(0);
      }
      const {id,plan,seed}=(await send({...start,skill:'endurance',requestId:randomUUID()})).json();
      await offset(id);
      let t=100;
      while(t<30000&&classicShot({attack:plan.team,defense:plan.team,sceneMs:t,shooterMs:t,index:1,seed:deriveShotSeed(seed,1,1),offsets:getSessionPhaseOffsets(seed)}).result.type!=='save') t+=10;
      const settled=await send({action:'finish',id,ms:t+500,moves:[[t,t,0]]});
      expect(settled.json().gain).toBeGreaterThan(0);
      const after=(await u.request('/me/career')).json();
      expect(after.player.skills).toEqual(before.player.skills);
      expect(after.player.fatigue.total).toBe(before.player.fatigue.total);
      expect(after.goalie.skills[1].units-before.goalie.skills[1].units).toBe(3900);
      expect(after.goalie.fatigue.total).toBeGreaterThan(0);
      expect((await read()).items.stick).toEqual(stock.items.stick);
      expect((await state()).history).toHaveLength(5);
      const old=await send({...start,requestId:randomUUID()});
      const newer=await send({...start,requestId:randomUUID()});
      const exit={action:'finish',ms:0,moves:[]};
      expect((await send({...exit,id:old.json().id})).statusCode).toBe(409);
      await pool.query("update keeper_practice set day_date=day_date-1 where id=$1",[newer.json().id]);
      expect((await send({...exit,id:newer.json().id})).statusCode).toBe(409);
      await pool.query("update amateur_career_event set occurred_at=occurred_at-interval '1 day' where source='goalie' and user_id=$1",[u.userId]);
      expect((await state()).remaining).toEqual({speed:3900,defense:3900,endurance:3900});
    });

    it.each(['speed', 'defense', 'endurance'] as const)('settles partial goalie progress once on exit for %s', async skill => {
      const { u, read } = await wearSetup();
      const send = async (payload: object) => {
        const res = await app.inject({ method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization }, payload });
        expect(res.statusCode).toBe(200);
        return res.json();
      };
      const entry = await send({ action: 'start', skill });
      const { id, seed, team } = entry;
      const key = deriveShotSeed(seed, 1, 1);
      const offsets = getSessionPhaseOffsets(seed);
      let tapTime = 20;
      for (; tapTime < 39000; tapTime += 20) {
        if (classicMotion(team, tapTime).canShoot && classicShot({ attack: team, defense: team, sceneMs: tapTime, shooterMs: tapTime, seed: key, index: 1, offsets }).result.type === 'save') break;
      }
      await pool.query("update goalie_drill set started_at=now()-$2::int*interval '1 millisecond' where user_id=$1", [u.userId, tapTime]);
      const first = await send({ action: 'shot', id, index: 1, tapTime, shooterMs: tapTime });
      expect(first.earned).toBe(1);
      const before = await read();
      const exit = { action: 'leave', id };
      const [a, b] = await Promise.all([send(exit), send(exit)]);
      const gains = [0, 0, 0];
      gains[['speed','defense','endurance'].indexOf(skill)] = Math.round(3900 / first.target);
      for (const receipt of [a, b, await send({ action: 'state' })]) {
        expect(receipt).toMatchObject({ state: 'closed', id, gains, earned: 1, shots: 1 });
      }
      const career = (await u.request('/me/career')).json();
      expect(career.goalie.skills.map((s: {units:number}) => s.units)).toEqual(gains);
      expect(career.player.skills.map((s: {units:number}) => s.units)).toEqual([0,0,0]);
      expect((await read()).goalieItems).toEqual(before.goalieItems);
    });

    it.each([false, true])('awards the endurance streak once, split=%s', async split => {
      const { u } = await wearSetup();
      const send = (path: string, payload: object) => app.inject({
        method: 'POST', url: '/duel/training/' + path,
        headers: { authorization: u.authorization }, payload,
      });
      const entry = async (goalie: string) => {
        const response = await send('start', { period_number: 1, goalie });
        expect(response.statusCode).toBe(200);
        return response.json().training_seed;
      };
      const before = (await u.request('/me/career')).json().player.skills[2].units;
      let seed = await entry('own');
      const shoot = (index: number) => send('shot', {
        shot_index: index, training_seed: seed, input: { tapTime: index * 10 },
        claimed_result: 'miss', priorEntryShots: 99,
      });
      let keeperUnits=0;
      for (let i=1;i<=100;i++) {
        if (split && i===31) {
          seed = await entry('guest');
          const state = (await u.request('/duel/training/state')).json();
          expect(state.preparation.playerRewards[2]).toBe(504);
        }
        const responses = await Promise.all(i===26 ? [shoot(i),shoot(i)] : [shoot(i)]);
        if (i===26) expect(responses.map(r=>r.statusCode).sort()).toEqual([200,409]);
        const response = responses.find(r=>r.statusCode===200);
        expect(response?.statusCode).toBe(200);
        const state = response!.json().state;
        if(!split||i<=30) keeperUnits+=({save:12,goal:6,miss:0} as Record<string,number>)[response!.json().server_result]!;
        if(i===25) expect(state.career.gainedUnits[2]).toBe(150);
        if(i===26) expect(state.career.gainedUnits[2]).toBe(172);
        if(i===31 && split) expect(state.career.gainedUnits[2]).toBe(204);
        if(i===100) {
          expect(state.career.gainedUnits.slice(0,3)).toEqual([600,1500,split?702:900]);
          expect(state.career.gainedUnits.slice(3)).toEqual([keeperUnits,keeperUnits,keeperUnits]);
          expect(state.career.gainedLevels[5]).toBeCloseTo(amateurSkillLevel(keeperUnits));
          expect(state.career.gainedLevels[2]).toBeCloseTo(amateurSkillLevel(before + (split ? 702 : 900)) - amateurSkillLevel(before));
          expect(state.completion_reward).toEqual({stars:1,experience:1});
        }
      }
      expect((await shoot(100)).statusCode).toBe(409);
      const after = (await u.request('/me/career')).json().player.skills[2].units;
      expect(after-before).toBe(split?702:900);
    });

    it('projects remaining open practice points for both athletes with skill caps', async () => {
      const { u } = await wearSetup();
      await pool.query("update amateur_career set goalie=jsonb_set(goalie,'{skills,1,units}','623700') where user_id=$1",[u.userId]);
      const state = (await u.request('/duel/training/state')).json();
      expect(state.preparation.playerRewards).toEqual([600,1500,900]);
      expect(state.preparation.goalieRewards).toEqual([1200,300,1200]);
      const career = (await u.request('/me/career')).json();
      expect(state.preparation.skillUnits).toEqual(
        [...career.player.skills, ...career.goalie.skills].map((s: {units:number}) => s.units),
      );
    });

    it('freezes the adaptive goalie drill independently of form, fatigue, gear and later gains', async () => {
      const { u } = await wearSetup();
      const send = async (payload: object) => {
        const res = await app.inject({
          method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization }, payload,
        });
        expect(res.statusCode).toBe(200);
        return res.json();
      };
      const goalie = (await u.request('/me/career')).json().goalie;
      goalie.skills[0].units = 624 * 300;
      goalie.skills[0].form.percent = 75;
      goalie.fatigue.total = goalie.fatigue.initial = 80;
      await pool.query('update amateur_career set goalie=$2 where user_id=$1', [u.userId, goalie]);
      const idle = await send({ action: 'state' });
      expect(idle.rules.speed).toMatchObject({ goal: 16, rewardUnits: 3900 });
      const entry = await send({
        action: 'start', skill: 'speed', goal: 1,
        gear: { goalieSkatesItemId: null, goalieProtectionItemId: null },
      });
      expect(entry.rules).toEqual(idle.rules);
      expect(entry.target).toBe(16);
      await pool.query(
        "update amateur_career set goalie=jsonb_set(goalie,'{skills,0,units}','0') where user_id=$1",
        [u.userId],
      );
      expect((await send({ action: 'state' })).target).toBe(16);
      expect((await send({ action: 'leave', id: entry.id })).rules.speed.goal).toBe(14);
      const next = await send({ action: 'start', skill: 'speed' });
      expect(next.target).toBe(14);
      await pool.query(
        "update goalie_drill set run=run-'rules' where user_id=$1", [u.userId],
      );
      expect((await send({ action: 'state' })).target).toBe(18);
    });

    it.each([[0, 15], [624, 17], [2078, 18]] as const)(
      'awards only defense at %i points after %i saves and locks the individual drill for the day',
      async (points, target) => {
        const {u}=await wearSetup();
        if (points) await pool.query(
          "update amateur_career set goalie=jsonb_set(goalie,'{skills,1,units}',to_jsonb($2::int)) where user_id=$1",
          [u.userId, points * 300],
        );
        const send=async(payload:object)=>{
          const res=await app.inject({method:'POST',url:'/duel/training/goalie',headers:{authorization:u.authorization},payload});
          expect(res.statusCode).toBe(200);
          return res.json();
        };
        const start={action:'start',skill:'defense'};
        const {id,seed,team,rules}=await send(start);
        const reward = Math.min(13, 2080 - points) * 300;
        expect(rules.defense).toMatchObject({ goal: target, rewardUnits: reward });
        const offsets=getSessionPhaseOffsets(seed);
        let tapTime=0;
        let flight=0;
        for(let index=1;index<=target;index++){
          const key=deriveShotSeed(seed,1,index);
          for(let tries=0;tries<3000;tries++){
            tapTime+=20;
            const shooterMs=tapTime-flight;
            if(!classicMotion(team,shooterMs).canShoot)continue;
            const shot=classicShot({attack:team,defense:team,sceneMs:tapTime,shooterMs,seed:key,index,offsets});
            if(shot.result.type!=='save')continue;
            await pool.query("update goalie_drill set started_at=now()-$2::int*interval '1 millisecond' where user_id=$1",
              [u.userId,Math.round(tapTime+1000*(index-1))]);
            const next=await send({action:'shot',id,index,tapTime,shooterMs});
            expect(next.saves).toEqual([index]);
            expect(next.state).toBe(index < target ? 'active' : 'closed');
            flight+=shot.flightMs;
            tapTime+=shot.flightMs;
            break;
          }
        }
        const result=await send({action:'state'});
        expect(result).toMatchObject({state:'closed',gains:[0,reward,0],quality:1,shots:target,target});
        expect((await send(start)).id).toBe(id);
        const history = await u.request('/duel/training/history?athlete=goalie&limit=1');
        expect(history.statusCode).toBe(200);
        expect(history.json()).toMatchObject({
          sessions: [{ skill: 'defense', total_shots: target, total_saves: target, shots_limit: 30, completed: true }],
          summary: { played_trainings: 1, completed_trainings: 1, total_shots: target, total_saves: target },
          nextOffset: null,
        });
        expect((await u.request('/duel/training/history')).json().sessions).toEqual([]);
        expect((await pool.query("select count(*)::int as n from amateur_career_event where user_id=$1 and source='goalie'",[u.userId])).rows[0].n).toBe(target);
      },
    );

    it.each(['player', 'both', 'goalie', 'none'] as const)(
      'uses a neutral coach and only keeper equipment with nutrition for %s',
      async nutritionFor => {
        const { u, read, patch, id } = await wearSetup();
        expect((await patch({ nutritionFor })).statusCode).toBe(200);
        const before = await read();
        const send = async (payload: object) => {
          const res = await app.inject({
            method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization }, payload,
          });
          expect(res.statusCode).toBe(200);
          return res.json();
        };
        const career = async () => (await u.request('/me/career')).json();
        const athlete = (await career()).player;
        athlete.skills[0].units = 60000;
        athlete.skills[1].units = 30000;
        athlete.fatigue.initial = athlete.fatigue.total = 80;
        await pool.query('update amateur_career set player=$2 where user_id=$1', [u.userId, athlete]);
        const start = await send({ action: 'start', skill: 'defense' });
        expect(start.team.player).toEqual({ levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 });
        expect(start.team.puck).toBe(0.7);
        expect(start.speeds.shooterFrequency).toBe(start.team.shooterHz);
        for (const ms of [8000, 17500, 38000, 180000])
          expect(classicMotion(start.team, ms)).toEqual({ motion: ms, speed: 1, canShoot: true });
        const fed = nutritionFor === 'both' || nutritionFor === 'goalie';
        const { plan } = (await pool.query('select run from goalie_drill where user_id=$1', [u.userId])).rows[0].run;
        expect(plan.selected).toEqual({
          goalie_skates: id('goalie_skates'), goalie_protection: id('goalie_protection'),
          nutrition: fed ? id('nutrition') : null,
        });
        expect(plan.nutritionFor).toBe(fed ? 'goalie' : 'none');
        await pool.query("update goalie_drill set started_at=now()-interval '17.5 seconds' where user_id=$1", [u.userId]);
        await send({ action: 'shot', id: start.id, index: 1, tapTime: 17500, shooterMs: 17500 });
        const after = await read();
        expect(after.items.stick).toEqual(before.items.stick);
        expect(after.items.skates).toEqual(before.items.skates);
        expect(after.equipped).toEqual(before.equipped);
        const saved = await career();
        expect(saved.player.skills).toEqual(athlete.skills);
        expect(saved.player.fatigue.total).toBeLessThanOrEqual(80);
        expect(saved.goalie.fatigue.total).toBeGreaterThan(0);
        const receipt = (await pool.query(
          "select result from amateur_career_event where user_id=$1 and source='goalie'", [u.userId],
        )).rows[0].result;
        expect(receipt.wear.spent.map((x: {slot: string}) => x.slot).sort()).toEqual(
          ['goalie_protection', 'goalie_skates', ...(fed ? ['nutrition'] : [])],
        );
        expect(receipt.wear.playerReduction).toBe(0);
      },
    );

    it('keeps the neutral coach after the last use of goalie protection', async () => {
      const { u, id } = await wearSetup();
      const send = async (payload: object) => {
        const res = await app.inject({
          method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization }, payload,
        });
        expect(res.statusCode).toBe(200);
        return res.json();
      };
      await pool.query(
        'update user_inventory_instance set charges_available=1,career_debt=0.9 where id=$1',
        [id('goalie_protection')],
      );
      const start = await send({
        action: 'start', skill: 'endurance', gear: { replacementRules: { goalie_protection: 'off' } },
      });
      const next = await send({ action: 'shot', id: start.id, index: 1, tapTime: 50, shooterMs: 50 });
      expect(next.team.width).toBeLessThan(start.team.width);
      expect(next.team.player).toEqual(start.team.player);
      expect(next.speeds).toEqual(start.speeds);
      expect(classicMotion(next.team, 17500).canShoot).toBe(true);
      expect((await send({ action: 'state' })).team).toEqual(next.team);
    });

    it('keeps goalie preparation available after the skater closes open practice', async () => {
      const { u } = await wearSetup();
      const start = await app.inject({
        method: 'POST', url: '/duel/training/start', headers: { authorization: u.authorization },
        payload: { period_number: 1, goalie: 'guest' },
      });
      expect(start.statusCode).toBe(200);
      await pool.query("update training_session set state='closed',closed_at=now() where user_id=$1", [u.userId]);
      const state = (await u.request('/duel/training/state')).json();
      expect(state.state).toBe('closed');
      expect(state.preparation?.goalie).toBe(0);
    });

    it('checks keeper gear and applies it only to the individual drill', async () => {
      const { u, read } = await wearSetup();
      const other = await wearSetup();
      const before = await read();
      const start = (gear: object) => app.inject({
        method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization },
        payload: { action: 'start', skill: 'defense', gear },
      });
      expect((await start({ stickItemId: null })).statusCode).toBe(400);
      expect((await start({ goalieSkatesItemId: other.id('goalie_skates') })).statusCode).toBe(409);
      const gear = { goalieSkatesItemId: null, nutritionFor: 'none', replacementRules: { goalie_protection: 'best' } };
      const entry = await start(gear);
      expect(entry.statusCode).toBe(200);
      expect((await start({})).json().id).toBe(entry.json().id);
      const { rows } = await pool.query('select run from goalie_drill where user_id=$1', [u.userId]);
      expect(rows[0].run.plan).toMatchObject({
        selected: { goalie_skates: null, goalie_protection: before.equipped.goalieProtectionItemId },
        nutritionFor: 'none', replacementRules: gear.replacementRules,
      });
      expect((await read()).equipped).toEqual(before.equipped);
    });

    it('protects the individual drill and keeps only goalie wear on exit', async () => {
      const post = (authorization: string, payload: object) => app.inject({
        method:'POST',url:'/duel/training/goalie',headers:{authorization},payload,
      });
      const start = {action:'start',skill:'defense'};
      expect((await post((await prepare()).authorization,start)).statusCode).toBe(403);
      const {u,read}=await wearSetup();
      const send=(payload:object)=>post(u.authorization,payload);
      const before=await read();
      const entry=await send(start);
      expect(entry.statusCode).toBe(200);
      const {id}=entry.json();
      const shot={action:'shot',id,index:1,tapTime:10,shooterMs:10};
      const pair=await Promise.all([send(shot),send(shot)]);
      expect(pair.map(r=>r.statusCode).sort()).toEqual([200,409]);
      const saved = pair.find(r => r.statusCode === 200)!.json().earned;
      const exit = (await send({action:'leave',id})).json();
      expect(exit.state).toBe(saved ? 'closed' : 'idle');
      const after=await read();
      expect(after.items.stick).toEqual(before.items.stick);
      expect(after.goalieItems).toContainEqual(expect.objectContaining({kind:'goalie_protection',chargesAvailable:2399.9}));
      if (saved) {
        expect(exit.gains[1]).toBeGreaterThan(0);
        expect((await send(start)).json().id).toBe(id);
        return;
      }
      const replay=await send({action:'start',skill:'speed'});
      expect(replay.json().id).not.toBe(id);
      expect((await send(shot)).statusCode).toBe(409);
      await pool.query("update goalie_drill set started_at=now()-interval '45 seconds' where user_id=$1",[u.userId]);
      const done=await send({action:'state'});
      expect(done.json()).toMatchObject({state:'closed',quality:0,activeMs:40000});
      expect((await send(start)).json()).toMatchObject({state:'closed',id:replay.json().id});
    });

    it.each(['own','guest'] as const)('pins open practice pad geometry for the %s keeper without changing official aim',async goalie=>{
      const {u}=await wearSetup();
      const read=vi.spyOn(aimProfile,'readAim').mockResolvedValue({aim:100,aimShots:1000});
      try {
        const send=(path:string,payload?:object)=>app.inject({method:payload?'POST':'GET',url:'/duel/training/'+path,headers:{authorization:u.authorization},...(payload?{payload}:{})});
        const entry={period_number:1,goalie,gear:{stickItemId:null,skatesItemId:null,...(goalie==='own'?{goalieSkatesItemId:null,goalieProtectionItemId:null}:{})}};
        const start=(await send('start',entry)).json();
        expect(start.career.aim).toBe(100);
        read.mockResolvedValue({aim:0,aimShots:1000});
        const seed=goalie==='own'?'pads-3':'pads-0';
        await pool.query("update training_session set training_seed=$2,career_resumed_at=now()-interval '1 second' where user_id=$1",[u.userId,seed]);
        expect((await send('state')).json().career.aim).toBe(100);
        const shot={training_seed:seed,shot_index:1,input:{tapTime:goalie==='own'?613:352},claimed_result:'save'};
        const reply=await send('shot',shot);
        expect(reply.statusCode).toBe(200);
        expect(reply.json().server_result).toBe('goal');
        expect(reply.json().state.career.gainedUnits.slice(3)).toEqual(goalie==='own'?[6,6,6]:[0,0,0]);
        expect((await send('shot',shot)).statusCode).toBe(409);
        expect(read).toHaveBeenCalledTimes(1);
        expect((await send('start',entry)).json().career.aim).toBe(0);
      } finally { read.mockRestore(); }
    });

    it.each(['own', 'guest'] as const)('keeps practice outside official statistics with %s goalie across retries and a new entry',async goalie=>{
      const {u}=await wearSetup();
      const before=(await pool.query('select lifetime_shots_total from users where id=$1',[u.userId])).rows;
      const send=(path:string,payload?:object)=>app.inject({method:payload?'POST':'GET',url:'/duel/training/'+path,headers:{authorization:u.authorization},...(payload?{payload}:{})});
      const start=(await send('start',{period_number:1,goalie})).json();
      const shot={training_seed:start.training_seed,shot_index:1,input:{tapTime:50},claimed_result:'goal'};
      const reply=await send('shot',shot);
      expect(reply.statusCode).toBe(200);
      const {server_result,state}=reply.json();
      expect(state.career).not.toHaveProperty('technique');
      expect(state).toMatchObject({shots_taken:1, goals:Number(server_result==='goal')});
      expect((await send('shot',shot)).statusCode).toBe(409);
      expect((await send('state')).json().shots_taken).toBe(1);
      const resumed=(await send('start',{period_number:1,goalie:goalie==='own'?'guest':'own'})).json();
      expect(resumed.shots_taken).toBe(1);
      const next=await send('shot',{...shot,shot_index:2,training_seed:resumed.training_seed});
      expect(next.json().state.shots_taken).toBe(2);
      const history=(await send('history')).json();
      expect(history.sessions[0]).not.toHaveProperty('technique');
      expect(history.sessions[0].total_shots).toBe(2);
      expect((await u.request('/me/shot-statistics')).json().shots).toBe(0);
      expect((await pool.query('select lifetime_shots_total from users where id=$1',[u.userId])).rows).toEqual(before);
    });

    it.each(['own', 'guest'] as const)('keeps the %s open practice snapshot across a core upgrade', async goalie => {
      const { u } = await wearSetup();
      const send = (path: string, payload?: object) => app.inject({
        method: payload ? 'POST' : 'GET', url: '/duel/training/' + path,
        headers: { authorization: u.authorization }, ...(payload ? { payload } : {}),
      });
      const entry = { period_number: 1, goalie };
      const initial = (await send('start', entry)).json();
      expect(initial.career.ownGoalie).toBe(goalie === 'own');
      expect(initial.career.gearVersion).toBe(GAME_CORE_VERSION);
      const legacy = { ...initial.career };
      delete legacy.aim;
      const seed = initial.training_seed;
      const shot = { training_seed: seed, shot_index: 1, input: { tapTime: 50 }, claimed_result: 'miss' };
      await pool.query("update training_session set game_core_version=142,career_plan=career_plan-'entryShots'-'aim' where user_id=$1", [u.userId]);
      const resumed = (await send('state')).json();
      expect(resumed.career).not.toHaveProperty('aim');
      expect(resumed).toMatchObject({
        career: { ...legacy, gearVersion: 142 }, training_seed: seed, period_speed_presets: initial.period_speed_presets,
      });
      expect((await send('shot', shot)).statusCode).toBe(200);
      expect((await send('shot', shot)).statusCode).toBe(409);
      const next = await send('start', entry);
      expect(next.statusCode).toBe(200);
      expect(next.json().training_seed).not.toBe(seed);
      expect(next.json().shots_taken).toBe(1);
      expect(next.json().career.gainedUnits).toEqual([6,15,6,...(goalie==='own'?[12,12,12]:[0,0,0])]);
      const remaining = (await send('state')).json().preparation;
      expect(remaining.playerRewards).toEqual([594,1485,772]);
      expect(remaining.goalieRewards).toEqual([1188,1188,1188]);
      expect((await send('shot', { ...shot, shot_index: 2 })).statusCode).toBe(409);
      expect((await send('shot', { ...shot, training_seed: next.json().training_seed, shot_index: 2 })).statusCode).toBe(200);
      const versions = await pool.query(
        "select game_core_version from shot_session where user_id=$1 and mode='training' order by shot_index",
        [u.userId],
      );
      expect(versions.rows.map(r => r.game_core_version)).toEqual([142, GAME_CORE_VERSION]);
      await pool.query('update training_session set game_core_version=999 where user_id=$1', [u.userId]);
      expect((await send('shot', { ...shot, training_seed: next.json().training_seed, shot_index: 3 })).statusCode).toBe(409);
      expect((await send('start', entry)).statusCode).toBe(409);
      expect((await pool.query("select 1 from amateur_career_event where source='open' and user_id=$1", [u.userId])).rowCount).toBe(2);
    });

    it('continues a goalie drill after a compatible core upgrade without spending twice', async () => {
      const { u, read } = await wearSetup();
      const send = (payload: object) => app.inject({
        method: 'POST', url: '/duel/training/goalie', headers: { authorization: u.authorization }, payload,
      });
      const initial = (await send({ action: 'start', skill: 'defense' })).json();
      const setVersion = (version: number) => pool.query(
        "update goalie_drill set run=jsonb_set(run,'{version}',to_jsonb($2::int)) where user_id=$1",
        [u.userId, version],
      );
      const shot = { action: 'shot', id: initial.id, index: 1, tapTime: 10, shooterMs: 10 };
      await setVersion(999);
      expect((await send(shot)).statusCode).toBe(409);
      await setVersion(142);
      expect((await send({ action: 'state' })).json()).toMatchObject({ id: initial.id, team: initial.team });
      expect((await send(shot)).statusCode).toBe(200);
      expect((await send(shot)).statusCode).toBe(409);
      expect((await send({ action: 'state' })).json().shots).toBe(1);
      expect((await read()).goalieItems).toContainEqual(expect.objectContaining({
        kind: 'goalie_protection', chargesAvailable: 2399.9,
      }));
    });

    it.each([['daily',150],['training',150],['daily',151],['training',151]] as const)(
      'uses both career tolerances in %s v%i against the guest keeper', async (mode,version) => {
      const { u } = await wearSetup();
      const headers = {authorization: u.authorization};
      const items = (await pool.query(
        `insert into user_inventory_instance(user_id,inventory_item_id,charges_available)
         select $1,id,100 from admin_inventory_items where item_kind in ('stick','skates') and rarity='legendary'
         and deleted_at is null returning id,(select item_kind from admin_inventory_items where id=inventory_item_id) as kind`,
        [u.userId],
      )).rows;
      const gear = Object.fromEntries(items.map(i => [i.kind+'ItemId', i.id]));
      const daily = mode === 'daily';
      const url = '/duel/'+mode+'/';
      const start = await app.inject({method:'POST',url:url+(daily?'period/start':'start'),headers,
        payload:daily ? {gear} : {gear,goalie:'guest',period_number:1}});
      expect(start.statusCode).toBe(200);
      const state = start.json();
      const skater = daily ? state.career : state.career.skater;
      expect(skater).toMatchObject({edge:1,postCut:0.25});
      const seed = 'gear-3';
      await pool.query(daily ? 'update day_pool set daily_seed=$2,game_core_version=$3 where user_id=$1' :
        'update training_session set training_seed=$2,game_core_version=$3 where user_id=$1', [u.userId,seed,version]);
      vi.useFakeTimers({toFake:['Date']});
      const now = Date.now();
      try {
        for (const [index,tapTime] of [2724,4691.8].entries()) {
          vi.setSystemTime(now+Math.ceil(tapTime));
          const res = await app.inject({method:'POST',url:url+'shot',headers,payload:{
            ...(daily ? {} : {training_seed:seed}),shot_index:index+1,input:{tapTime},claimed_result:'goal',
          }});
          expect(res.statusCode).toBe(200);
          expect(res.json().server_result).toBe(version >= 151 ? 'goal' : index ? 'miss' : 'save');
        }
      } finally { vi.useRealTimers(); }
      if (version >= 151) expect(state.career.gearVersion).toBe(GAME_CORE_VERSION);
    });

    it('validates temporary gear on open training and keeps the locker selection',async()=>{
      const {u,id,read}=await wearSetup();
      const start=(gear:object,goalie='own')=>app.inject({method:'POST',url:'/duel/training/start',
        headers:{authorization:u.authorization},payload:{goalie,period_number:1,gear}});
      expect((await start({stickItemId:id('goalie_protection')})).statusCode).toBe(409);
      expect((await start({goalieProtectionItemId:id('stick')})).statusCode).toBe(409);
      expect((await start({goalieProtectionItemId:id('goalie_protection')},'guest')).statusCode).toBe(400);
      const entry=await start({goalieSkatesItemId:null,stickItemId:null,goalieProtectionItemId:null,nutritionFor:'none'});
      expect(entry.json().career.team).toMatchObject({keeperHz:0.52,puck:0.7});
      const shot=await app.inject({method:'POST',url:'/duel/training/shot',headers:{authorization:u.authorization},
        payload:{training_seed:entry.json().training_seed,shot_index:1,input:{tapTime:1},claimed_result:'miss'}});
      expect(shot.statusCode).toBe(200);
      const inv=await read();
      expect(inv.equipped.stickItemId).toBe(id('stick'));
      expect(inv.goalieItems).toContainEqual(expect.objectContaining({kind:'goalie_protection',chargesAvailable:2400}));
      const speed={save:0.54102,goal:0.54101,miss:0.541};
      expect((await start({})).json().career.team.keeperHz).toBeCloseTo(speed[shot.json().server_result as keyof typeof speed],5);
    });

    it('allows only a guest until promotion and charges a personal keeper only while facing shots',async()=>{
      const post=(authorization:string,path:string,payload:object)=>app.inject({method:'POST',
        url:'/duel/training/'+path,headers:{authorization},payload});
      const own={period_number:1,goalie:'own'};
      const guest={period_number:1,goalie:'guest'};
      const {u,read}=await wearSetup();
      const start=await post(u.authorization,'start',own);
      expect(start.statusCode).toBe(200);
      expect(start.json().shots_limit).toBe(100);
      expect(start.json().career).toMatchObject({ownGoalie:true,amateur:true,team:{keeperHz:0.541}});
      const shoot=(n:number,training_seed=start.json().training_seed)=>post(u.authorization,'shot',{training_seed,shot_index:n,input:{tapTime:200},claimed_result:'miss'});
      const shot=await shoot(1);
      expect(shot.statusCode).toBe(200);
      const credit=shot.json().server_result==='save'?12:shot.json().server_result==='goal'?6:0;
      expect(shot.json().state.career.gainedUnits).toEqual([6,15,6,credit,credit,credit]);
      expect((await shoot(1)).statusCode).toBe(409);
      const resume=await post(u.authorization,'start',guest);
      expect(resume.json().career.ownGoalie).toBe(false);
      expect(resume.json().shots_taken).toBe(1);
      expect(resume.json().training_seed).not.toBe(start.json().training_seed);
      expect((await shoot(2)).statusCode).toBe(409);
      const second=await shoot(2,resume.json().training_seed);
      expect(second.statusCode).toBe(200);
      expect(second.json().state.career.gainedUnits).toEqual([12,30,12,credit,credit,credit]);
      expect((await read()).goalieItems).toContainEqual(expect.objectContaining({kind:'goalie_protection',chargesAvailable:2399.9}));
    });

    it('blocks personal goalie practice for a novice and offers street speeds',async()=>{
      const u=await prepare();
      const start=(goalie:string)=>app.inject({method:'POST',url:'/duel/training/start',headers:{authorization:u.authorization},payload:{period_number:1,goalie}});
      expect((await start('own')).statusCode).toBe(403);
      for(const path of ['keeper','goalie']){
        const call=(payload:object)=>app.inject({method:'POST',url:'/duel/training/'+path,headers:{authorization:u.authorization},payload});
        expect((await call({action:'state'})).statusCode).toBe(403);
        expect((await call(path==='keeper'?{action:'start',skill:'speed',requestId:randomUUID(),settings:practiceDrills.defaults}:{action:'start',skill:'speed'})).statusCode).toBe(403);
      }
      const entry=await start('guest');
      expect(entry.statusCode).toBe(200);
      expect(entry.json().career.amateur).toBe(false);
      expect(entry.json().period_speed_presets).toMatchObject([{periodNumber:1,goalFrequency:0.35,goalieFrequency:0.52}]);
    });

    it('excludes time outside a resumed training from career wear', async () => {
      const { u, read } = await wearSetup();
      const post = (path: string, payload: object) =>
        app.inject({
          method: 'POST',
          url: '/duel/training/' + path,
          headers: { authorization: u.authorization },
          payload,
        });
      expect((await post('start', { period_number: 1 })).json().shots_limit).toBe(100);
      await pool.query(
        "update training_session set started_at=now()-interval '1 hour' where user_id=$1",
        [u.userId],
      );
      expect((await post('start', { period_number: 1 })).statusCode).toBe(200);
      expect(
        (await post('shot', { shot_index: 1, input: { tapTime: 3600000 }, claimed_result: 'miss' }))
          .statusCode,
      ).toBe(200);
      expect(
        (await read()).items.nutrition.find(
          (i: { chargesAvailable: number }) => i.chargesAvailable > 0,
        ).chargesAvailable,
      ).toBeGreaterThan(7199000);
    });

    it('charges career wear for an accepted training shot even on early exit', async () => {
      const { u, read, id } = await wearSetup();
      const post = (path: string, payload: object) =>
        app.inject({
          method: 'POST',
          url: '/duel/training/' + path,
          headers: { authorization: u.authorization },
          payload,
        });
      expect((await post('start', { period_number: 1 })).statusCode).toBe(200);
      const shot = { shot_index: 1, input: { tapTime: 1 }, claimed_result: 'miss' };
      expect((await post('shot', shot)).statusCode).toBe(200);
      expect((await post('shot', shot)).statusCode).toBe(409);
      const after = await read();
      expect(after.items.stick).toContainEqual(
        expect.objectContaining({ id: id('stick'), chargesAvailable: 1799.9 }),
      );
      expect(after.goalieItems).toContainEqual(
        expect.objectContaining({ kind: 'goalie_protection', chargesAvailable: 2400 }),
      );
    });

    it('honors published gear capacity, availability and the new price on a repeated purchase',async()=>{
      const u=await promoteCareer();
      const {initialEconomy}=await import('../../src/progression/economy.js');
      const config=initialEconomy();
      config.gear.stick[0]!.available=false;
      config.gear.goalie_protection[2]!.replacement=false;
      Object.assign(config.gear.nutrition[0]!,{resource:125,stars:5});
      const {rows}=await pool.query(`insert into duel_fund_version(effective_month,rules) values('2000-01',$1) returning version`,[config.funds]);
      try{
        const revision=(await pool.query(`insert into career_economy_revision(config,checked_at,published_at,effective_month,fund_version) values($1,now(),now(),'2000-01',$2) returning id`,[config,rows[0].version])).rows[0].id;
        const before=(await u.request('/inventory/me')).json();
        const common=(kind:string)=>before.careerCatalog.find((r:{kind:string;rarity:string})=>r.kind===kind&&r.rarity==='common');
        expect(common('stick')).toBeUndefined();
        expect(before.replacementAllowed.goalie_protection).toEqual([true,true,false]);
        const food=common('nutrition');
        expect(food).toMatchObject({catalogVersion:revision+1,starPrice:5,chargesPerPurchase:7500000});
        const key=randomUUID();
        const buy=(version:number)=>app.inject({method:'POST',url:'/inventory/items/'+food.id+'/purchase',headers:{authorization:u.authorization},payload:{currency:'stars',expected_price_stars:5,catalog_version:version,idempotency_key:key}});
        expect((await buy(1)).statusCode).toBe(409);
        const first=await buy(revision+1);
        expect(first.statusCode).toBe(200);
        const repeated=(await buy(revision+1)).json();
        expect(repeated.balances.stars).toBe(before.balances.stars-5);
        expect(repeated.items.nutrition.filter((i:{resourceCapacity:number})=>i.resourceCapacity===7500000)).toHaveLength(1);
      }finally{
        await pool.query('delete from career_economy_revision where fund_version=$1',[rows[0].version]);
        await pool.query('delete from duel_fund_version where version=$1',[rows[0].version]);
      }
    });
    it('checks both currencies and versions and awards one career shop item under concurrent retries', async () => {
      const u = await promoteCareer();
      const read = async () => (await u.request('/inventory/me')).json();
      const before = await read();
      expect(before.careerCatalog).toHaveLength(16);
      const offer = (kind: string, rarity: string) =>
        before.careerCatalog.find(
          (item: { kind: string; rarity: string }) => item.kind === kind && item.rarity === rarity,
        );
      const pads = offer('goalie_protection', 'common');
      const nutrition = offer('nutrition', 'legendary');
      expect(nutrition).toMatchObject({
        starPrice: 135,
        currencyPrice: 11990,
        chargesPerPurchase: 24000000,
      });
      expect(offer('recovery', 'common')).toMatchObject({
        starPrice: 40,
        currencyPrice: 4990,
        chargesPerPurchase: 1,
      });
      const buy = (id: string, data: object) =>
        app.inject({
          method: 'POST',
          url: `/inventory/items/${id}/purchase`,
          headers: { authorization: u.authorization },
          payload: data,
        });
      const key = randomUUID();
      const request = {
        currency: 'stars',
        expected_price_stars: 8,
        catalog_version: 1,
        idempotency_key: key,
      };
      for (const payload of [
        { ...request, catalog_version: 2 },
        { ...request, expected_price_stars: 7 },
        { currency: 'coins', idempotency_key: key, catalog_version: 1, expected_price_coins: 6000 },
        {},
      ]) {
        expect((await buy(pads.id, payload)).statusCode).toBe(409);
      }
      expect(await read()).toEqual(before);
      await pool.query('alter table user_inventory_instance add constraint fail_shop_grant check (charges_available <> 2400) not valid');
      try {
        expect((await buy(pads.id, request)).statusCode).toBe(500);
        expect(await read()).toEqual(before);
      } finally {
        await pool.query('alter table user_inventory_instance drop constraint fail_shop_grant');
      }
      const pair = await Promise.all([buy(pads.id, request), buy(pads.id, request)]);
      expect(pair.map((r) => r.statusCode)).toEqual([200, 200]);
      const after = await read();
      expect(after.balances).toEqual({ ...before.balances, stars: before.balances.stars - 8 });
      expect(after.goalieItems).toHaveLength(3);
      expect(after.equipped).toEqual(before.equipped);
      expect((await buy(nutrition.id, request)).statusCode).toBe(409);
      expect(
        (
          await buy(nutrition.id, {
            ...request,
            idempotency_key: randomUUID(),
            expected_price_stars: 135,
          })
        ).statusCode,
      ).toBe(409);
      await pool.query('update user_currency_account set balance=11990 where user_id=$1', [
        u.userId,
      ]);
      const coins = {
        currency: 'coins',
        catalog_version: 1,
        idempotency_key: randomUUID(),
        expected_price_coins: 11990,
      };
      expect((await buy(nutrition.id, { ...coins, expected_price_coins: 11989 })).statusCode).toBe(
        409,
      );
      for (let i = 0; i < 2; i++) expect((await buy(nutrition.id, coins)).statusCode).toBe(200);
      const last = await read();
      expect(last.balances).toEqual({ tokens: 0, stars: after.balances.stars });
      expect(last.items.nutrition).toContainEqual(
        expect.objectContaining({ resourceCapacity: 24000000, chargesAvailable: 24000000 }),
      );
    });

    it('persists career preferences independently without buying or changing gear', async () => {
      const patch = (authorization: string, payload: object) =>
        app.inject({
          method: 'PATCH',
          url: '/inventory/equipment',
          headers: { authorization },
          payload,
        });
      const u = await promoteCareer();
      const before = (await u.request('/inventory/me')).json();
      expect(before.preferences).toEqual({ replacementRules: {}, nutritionFor: 'both' });
      for (const payload of [
        { replacementRules: { helmet: 'best' } },
        { replacementRules: { stick: 'buy' } },
        { nutritionFor: 'all' },
      ]) {
        expect((await patch(u.authorization, payload)).statusCode).toBe(400);
      }
      const rules = {
        stick: 'sameOrLower',
        goalie_skates: 'same',
        nutrition: 'off',
        goalie_protection: 'best',
      };
      await Promise.all(
        [{ replacementRules: rules }, { nutritionFor: 'goalie' }].map(async (payload) => {
          expect((await patch(u.authorization, payload)).statusCode).toBe(200);
        }),
      );
      const after = (await u.request('/inventory/me')).json();
      expect(after).toEqual({
        ...before,
        preferences: { replacementRules: rules, nutritionFor: 'goalie' },
      });
      const beginner = await createUser();
      expect((await patch(beginner.authorization, { nutritionFor: 'goalie' })).statusCode).toBe(
        403,
      );
      expect(
        (await patch(beginner.authorization, { replacementRules: { goalie_skates: 'best' } }))
          .statusCode,
      ).toBe(403);
    });

    it('saves only owned, compatible goalie instances and never charges for switching', async () => {
      const u = await prepare();
      const equip = (payload: Record<string, string | null>, authorization = u.authorization) =>
        app.inject({
          method: 'PATCH',
          url: '/inventory/equipment',
          payload,
          headers: { authorization },
        });
      expect((await equip({ goalieSkatesItemId: null })).statusCode).toBe(403);
      await pool.query('update users set daily_goals_total=100 where id=$1', [u.userId]);
      const run = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, run, u.step);
      await complete(u.authorization, run);
      const read = async () => (await u.request('/inventory/me')).json();
      const before = await read();
      const skates = before.goalieItems.find((i: { kind: string }) => i.kind === 'goalie_skates');
      const protection = before.goalieItems.find(
        (i: { kind: string }) => i.kind === 'goalie_protection',
      );
      const stick = before.items.stick.find(
        (i: { chargesAvailable: number }) => i.chargesAvailable > 0,
      );
      expect(
        before.items.nutrition.find((i: { chargesAvailable: number }) => i.chargesAvailable > 0)
          .resourceCapacity,
      ).toBe(7200000);
      expect(skates.resourceCapacity).toBe(6000);
      const selection = {
        goalieSkatesItemId: skates.id,
        goalieProtectionItemId: protection.id,
        stickItemId: stick.id,
      };
      expect((await equip(selection)).statusCode).toBe(200);
      expect((await equip(selection)).json().equipped).toMatchObject(selection);
      expect((await read()).equipped).toMatchObject(selection);
      expect(
        (await equip({ goalieProtectionItemId: skates.id, stickItemId: null })).statusCode,
      ).toBe(409);
      expect((await equip({ goalieSkatesItemId: skates.itemId })).statusCode).toBe(409);
      expect((await equip({ goalieSkatesItemId: 'invalid' })).statusCode).toBe(400);
      expect((await read()).equipped).toMatchObject(selection);
      const other = await createUser();
      await pool.query(
        'update users set daily_goals_total=100, beginner_onboarding_completed=true where id=$1',
        [other.userId],
      );
      const otherRun = (await start(other.authorization, randomUUID())).json().runId;
      await view(other.authorization, otherRun, u.step);
      expect((await complete(other.authorization, otherRun)).statusCode).toBe(200);
      expect((await equip({ goalieSkatesItemId: skates.id }, other.authorization)).statusCode).toBe(
        409,
      );
      const cleared = await equip({ goalieProtectionItemId: null });
      expect(cleared.json().equipped).toMatchObject({ ...selection, goalieProtectionItemId: null });
      expect(cleared.json().balances).toEqual(before.balances);
      expect(cleared.json().goalieItems).toEqual(before.goalieItems);
      const simultaneous = await Promise.all([
        equip({ goalieProtectionItemId: protection.id }),
        equip({ goalieSkatesItemId: null }),
      ]);
      expect(simultaneous.map((result) => result.statusCode)).toEqual([200, 200]);
      expect((await read()).equipped).toMatchObject({ ...selection, goalieSkatesItemId: null });
      expect((await equip({ goalieSkatesItemId: skates.id })).statusCode).toBe(200);
      expect(
        (await app.inject({ method: 'PATCH', url: '/inventory/equipment', payload: selection }))
          .statusCode,
      ).toBe(401);
      await pool.query('update user_inventory_instance set charges_available=0 where id=$1', [
        skates.id,
      ]);
      expect((await read()).equipped.goalieSkatesItemId).toBeNull();
      expect((await equip({ goalieSkatesItemId: skates.id })).statusCode).toBe(409);
    });

    it('keeps the mentor anonymous before and during qualification', async () => {
      const u = await prepare();
      for (const goals of [99, 100]) {
        await pool.query('update users set daily_goals_total=$2 where id=$1', [u.userId, goals]);
        const ticket = await u.ticket();
        expect(ticket.starterSet.pending).toBe(goals === 100);
        expect(JSON.stringify(ticket)).not.toMatch(/Арсенич|Арсеньевич/i);
        const claim = await u.request('/achievements/amateur-ticket/claim', 'POST');
        expect(claim.statusCode).toBe(409);
        expect(claim.body).not.toMatch(/Арсенич|Арсеньевич/i);
      }
    });

    it('qualifies only on confirmed daily goals, resumes the story and settles exactly once', async () => {
      const u = await prepare();
      await grantStatAchievements(pool, u.userId, {
        lifetimeGoals: 300,
        lifetimeShots: 480,
        level: 1,
      });
      expect(await u.ticket()).toMatchObject({
        status: 'locked',
        isClaimable: false,
        rewardStars: 0,
        rewardExperience: 0,
        rewardCurrency: 0,
      });
      expect((await u.request('/onboarding/required')).json().required).toBeNull();
      expect((await u.request('/duel/daily/period/start', 'POST')).statusCode).toBe(200);
      const day = (await pool.query('select id from day_pool where user_id=$1', [u.userId]))
        .rows[0];
      await pool.query(
        "insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version) values($1,'daily',$2,1,1,'confirmed','{}','goal',141)",
        [u.userId, day.id],
      );
      expect((await u.request('/me')).json().amateurTransitionStatus).toBe('onboarding_pending');
      expect((await u.ticket()).starterSet.pending).toBe(true);
      await expect(assertFullAmateurAccess(pool, u.userId)).rejects.toMatchObject({
        statusCode: 403,
      });
      const run = await start(u.authorization, randomUUID());
      expect(run.json().required.starterSet).toBe(true);
      const runId = run.json().runId;
      expect((await complete(u.authorization, runId)).statusCode).toBe(409);
      expect((await u.request('/onboarding/required')).json().required.chain).toBe('amateur');
      expect((await u.request('/achievements/amateur-ticket/claim', 'POST')).statusCode).toBe(409);
      const other = await createUser();
      expect((await complete(other.authorization, runId)).statusCode).toBe(404);
      await view(u.authorization, runId, u.step);
      const settled = await Promise.all([
        complete(u.authorization, runId),
        complete(u.authorization, runId),
        u.request('/achievements/amateur-ticket/claim', 'POST'),
      ]);
      expect(settled.map((x) => x.statusCode)).toEqual([200, 200, 409]);
      const ticket = await u.ticket();
      expect(ticket).toMatchObject({
        status: 'claimed',
        isClaimable: false,
        rewardStars: 0,
        rewardCurrency: 0,
        rewardExperience: 0,
        rewardTokens: 0,
      });
      expect(ticket.starterSet.items).toHaveLength(5);
      const state = (await u.request('/inventory/me')).json();
      expect(Object.values(state.equipped).every((x) => x === null)).toBe(true);
      expect(state.goalieItems.map((x: { kind: string }) => x.kind).sort()).toEqual([
        'goalie_protection',
        'goalie_skates',
      ]);
      const items = await pool.query(
        `select i.item_kind, i.rarity, a.charges_available as amount, a.charges_available=b.charges_available as synced
        from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
        join user_inventory_item b using(user_id,inventory_item_id) where a.user_id=$1 order by i.item_kind`,
        [u.userId],
      );
      expect(items.rows.map((r) => [r.item_kind, r.amount, r.rarity, r.synced])).toEqual([
        ['goalie_protection', 2400, 'common', true],
        ['goalie_skates', 6000, 'common', true],
        ['nutrition', 7200000, 'common', true],
        ['skates', 7200, 'common', true],
        ['stick', 1800, 'common', true],
      ]);
      expect(
        (await pool.query('select xp,experience from users where id=$1', [u.userId])).rows[0],
      ).toEqual({ xp: 47, experience: 55 });
      expect(
        (
          await pool.query('select count(*)::int as n from currency_ledger where user_id=$1', [
            u.userId,
          ])
        ).rows[0].n,
      ).toBe(0);
      expect((await assertFullAmateurAccess(pool, u.userId)).hasFullAccess).toBe(true);
      const career = (await u.request('/me/career')).json();
      expect(career.goalie.id).toBeTruthy();
      const replay = (await u.request('/me?summary=true&countersOnly=true')).json();
      expect(replay).toMatchObject({ amateurOnboardingCompleted: true, amateurStarterSet: true });
      expect(career.goalie.skills).toHaveLength(3);
      expect((await u.request('/me/career?userId=' + other.userId)).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: '/me/career' })).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/me/career',
            headers: { authorization: other.authorization },
          })
        ).json().goalie,
      ).toBeNull();
      await pool.query(
        'update users set amateur_onboarding_completed=false, amateur_onboarding_reset_at=now() where id=$1',
        [u.userId],
      );
      const repeated = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, repeated, u.step);
      expect((await complete(u.authorization, repeated)).statusCode).toBe(200);
      expect((await u.request('/me/career')).json().goalie.id).toBe(career.goalie.id);
      expect(
        (await pool.query('select id from user_inventory_instance where user_id=$1', [u.userId]))
          .rows,
      ).toHaveLength(5);
    });

    it('debits only moving distance, excluding flight and fatigue stops',async()=>{
      const {u,read,id}=await wearSetup();
      const started=(await u.request('/duel/daily/period/start','POST')).json();
      expect(started.career.stick).toMatchObject({remaining:1800,capacity:1800});
      const poolId=(await pool.query("update day_pool set state='closed',current_period=3,period_started_at=null,closed_at=now() where user_id=$1 returning id",[u.userId])).rows[0].id;
      await pool.query("insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason) values($1,3,now()-interval '22 seconds',now(),1,0,'timeout')",[poolId]);
      await pool.query(`insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
        values($1,'daily',$2,3,1,'test','{"shooterFrequency":0.502,"flightMs":1000,"stickPaid":true}','miss',142)`,[u.userId,poolId]);
      const {recordCareerDaily}=await import('../../src/progression/career.js');
      const c=await pool.connect();
      try{
        await c.query('begin');
        await recordCareerDaily(c,u.userId,poolId);
        await recordCareerDaily(c,u.userId,poolId);
        await c.query('commit');
      }finally{c.release()}
      const after=await read();
      expect(after.items.skates.find((item:{id:string})=>item.id===id('skates')).chargesAvailable).toBeCloseTo(7200-2*14.9*0.502,5);
    });

    it('locks solo equipment for the day and replaces a worn stick after its final shot', async () => {
      const {u, id, read} = await wearSetup();
      const post = (url:string, payload:object) => app.inject({method:'POST',url:'/duel/daily/'+url,
        headers:{authorization:u.authorization},payload});
      const start = (gear:object) => post('period/start',{gear});
      expect((await start({stickItemId:id('skates')})).statusCode).toBe(409);
      expect((await start({goalieSkatesItemId:id('goalie_skates')})).statusCode).toBe(400);
      await pool.query('update user_inventory_instance set charges_available=1 where id=$1',[id('stick')]);
      const first = await start({skatesItemId:null,replacementRules:{stick:'off'}});
      expect(first.statusCode).toBe(200);
      expect(first.json().career.amateur).toBe(true);
      expect(first.json().period_speed_presets[0]).toMatchObject({goalFrequency:0.5,goalieFrequency:0.6,
        shooterFrequency:0.45,puckSpeedPerMs:0.812});
      const shoot = (n:number) => post('shot',{shot_index:n,input:{tapTime:500+n*50},claimed_result:'miss'});
      const shot = await shoot(1);
      expect(shot.statusCode).toBe(200);
      expect(shot.json().state.period_speed_presets[0].puckSpeedPerMs).toBe(0.7);
      expect((await shoot(1)).statusCode).toBe(409);
      expect((await shoot(2)).statusCode).toBe(200);
      const shots = await pool.query('select input_payload from shot_session where user_id=$1 order by shot_index',[u.userId]);
      expect(shots.rows.map(r=>r.input_payload.puckSpeedPerMs)).toEqual([0.812,0.7]);
      expect((await read()).equipped.skatesItemId).toBe(id('skates'));
    });

    it('locks career wear to the daily starter selection across changes and repeated closes', async () => {
      const { u, patch, read, id } = await wearSetup();
      expect((await u.request('/duel/daily/period/start', 'POST')).statusCode).toBe(200);
      const shot=await app.inject({method:'POST',url:'/duel/daily/shot',headers:{authorization:u.authorization},
        payload:{shot_index:1,input:{tapTime:100},claimed_result:'goal'}});
      expect(shot.statusCode).toBe(200);
      expect((await read()).items.stick.find((item:{id:string})=>item.id===id('stick')).chargesAvailable).toBe(1799);
      expect((await patch({ stickItemId: null })).statusCode).toBe(200);
      expect((await u.request('/duel/daily/state')).json().period_speed_presets[0].puckSpeedPerMs).toBe(0.812);
      await pool.query("insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason) select id,1,period_started_at,now(),1,0,'timeout' from day_pool where user_id=$1",[u.userId]);
      const poolId = (
        await pool.query(
          "update day_pool set current_period=3,period_started_at=now()-interval '21 minutes' where user_id=$1 returning id",
          [u.userId],
        )
      ).rows[0].id;
      await pool.query(
        `insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
        select $1,'daily',$2,3,n,'shot-'||n,'{"shooterFrequency":0.5}','miss',141 from generate_series(1,9) n`,
        [u.userId, poolId],
      );
      for (let i = 0; i < 2; i++)
        expect((await u.request('/duel/daily/state')).statusCode).toBe(200);
      const after = await read();
      expect(after.equipped.stickItemId).toBeNull();
      expect(after.items.stick).toContainEqual(
        expect.objectContaining({ id: id('stick'), chargesAvailable: 1790 }),
      );
      expect(after.goalieItems).toContainEqual(
        expect.objectContaining({ kind: 'goalie_protection', chargesAvailable: 2400 }),
      );
    });

    it('saves daily work from confirmed shots even when the period times out', async () => {
      const u = await prepare();
      expect((await u.request('/duel/daily/period/start', 'POST')).statusCode).toBe(200);
      const poolId = (
        await pool.query(
          "update day_pool set current_period=3,period_started_at=now()-interval '21 minutes' where user_id=$1 returning id",
          [u.userId],
        )
      ).rows[0].id;
      await pool.query(
        `insert into shot_session(user_id,mode,day_pool_id,period_number,shot_index,seed,input_payload,server_result,game_core_version)
        select $1,'daily',$2,3,n,'shot-'||n,'{}','miss',141 from generate_series(1,9) n`,
        [u.userId, poolId],
      );
      for (let i = 0; i < 2; i++)
        expect((await u.request('/duel/daily/state')).statusCode).toBe(200);
      const state = (await u.request('/me/career')).json();
      expect(state.player.skills.map((s: { units: number }) => s.units)).toEqual([120, 60, 120]);
      expect(state.goalie).toBeNull();
      expect(
        (
          await pool.query('select attempt_id from amateur_career_event where user_id=$1', [
            u.userId,
          ])
        ).rows,
      ).toEqual([{ attempt_id: poolId }]);
    });

    it('serializes competing events, ages skills at Moscow midnight and preserves the player on promotion', async () => {
      const u = await prepare();
      const lesson = { kind: 'lesson', lesson: 1, firstCompletion: true } as const;
      async function settle(id: string, event: AmateurActivity, time: string) {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const result = await recordCareerActivity(c, u.userId, id, event, {
            occurredAt: new Date(time),
          });
          await c.query('commit');
          return result;
        } catch (e) {
          await c.query('rollback');
          throw e;
        } finally {
          c.release();
        }
      }
      const date = '2026-03-01T20:59:59Z';
      const results = await Promise.all(
        Array.from({ length: 8 }, () => settle('lesson-1', lesson, date)),
      );
      expect(results.every((x) => x?.skills[0].units === 600)).toBe(true);
      await settle('daily-1', { kind: 'daily', shots: 90, activeMs: 180000 }, date);
      const read = async () =>
        (await pool.query('select player from amateur_career where user_id=$1', [u.userId])).rows[0]
          .player;
      expect((await read()).skills[0].form.percent).toBe(80);
      await settle('lesson-2', { ...lesson, lesson: 2 }, '2026-03-01T21:00:00Z');
      const first = await read();
      expect(first.skills[0]).toMatchObject({ units: 2400, form: { percent: 81 }, load: 0 });
      expect(first.fatigue.total).toBeGreaterThan(9);
      await settle('lesson-3', { ...lesson, lesson: 3 }, '2026-03-09T21:00:00Z');
      expect((await read()).skills[0].form.percent).toBe(80.5);
      await expect(
        settle(
          'duel-1',
          { kind: 'duel', format: 'classic', shots: 2, faced: 2, activeMs: 1000 },
          date,
        ),
      ).rejects.toMatchObject({ code: 'amateur_goalie_required' });
      expect(
        (await pool.query('select * from amateur_career_event where user_id=$1', [u.userId]))
          .rowCount,
      ).toBe(4);
      const before = await read();
      await pool.query('update users set daily_goals_total=100 where id=$1', [u.userId]);
      const runId = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, runId, u.step);
      expect((await complete(u.authorization, runId)).statusCode).toBe(200);
      expect(await read()).toEqual(before);
    });

    it('keeps the assigned rules when registration switches on and off', async () => {
      await pool.query('update amateur_career_rules set enabled=false');
      const existing = await createUser();
      await pool.query('update amateur_career_rules set enabled=true');
      const enrolled = await prepare();
      await pool.query('update amateur_career_rules set enabled=false');
      const later = await createUser();
      for (const legacy of [existing, later]) {
        const headers = { authorization: legacy.authorization };
        expect((await app.inject({ method: 'GET', url: '/me/career', headers })).statusCode).toBe(
          404,
        );
        const catalogue = (
          await app.inject({ method: 'GET', url: '/achievements', headers })
        ).json();
        const ticket = catalogue.achievements.find(
          (a: { id: string }) => a.id === 'amateur-ticket',
        );
        expect(ticket).not.toHaveProperty('starterSet');
        expect(ticket.rewardStars).toBe(250);
      }
      expect((await enrolled.request('/me/career')).json().version).toBe(1);
      expect((await enrolled.ticket()).starterSet.items).toHaveLength(5);
    });

    it('rolls back the entire promotion if the final item fails and permits a retry', async () => {
      const u = await prepare();
      await pool.query('update users set daily_goals_total=100 where id=$1', [u.userId]);
      const runId = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, runId, u.step);
      // The grant inserts the stick last, after creating the goalie, ticket and other items.
      const stick = (
        await pool.query(
          "select id from admin_inventory_items where item_kind='stick' and rarity='common' and deleted_at is null",
        )
      ).rows[0].id;
      await pool.query(`alter table user_inventory_instance add constraint fail_last_starter_item
        check (user_id <> '${u.userId}'::uuid or inventory_item_id <> '${stick}'::uuid) not valid`);
      try {
        expect((await complete(u.authorization, runId)).statusCode).toBe(500);
      } finally {
        await pool.query(
          'alter table user_inventory_instance drop constraint fail_last_starter_item',
        );
      }
      expect((await u.request('/me/career')).json().goalie).toBeNull();
      expect((await u.request('/onboarding/required')).json().required.chain).toBe('amateur');
      expect((await u.ticket()).starterSet.pending).toBe(true);
      expect(
        (
          await pool.query(
            "select 1 from user_achievements where user_id=$1 and achievement_id='amateur-ticket'",
            [u.userId],
          )
        ).rowCount,
      ).toBe(0);
      for (const table of [
        'amateur_onboarding_starter_grant',
        'user_inventory_instance',
        'user_inventory_item',
      ]) {
        expect(
          (await pool.query('select user_id from ' + table + ' where user_id=$1', [u.userId]))
            .rowCount,
        ).toBe(0);
      }
      expect((await complete(u.authorization, runId)).statusCode).toBe(200);
      expect((await u.ticket()).status).toBe('claimed');
      expect(
        (await pool.query('select 1 from user_inventory_instance where user_id=$1', [u.userId]))
          .rowCount,
      ).toBe(5);
    });

    it('rolls back the receipt, ticket and goalie when the catalogue is incomplete', async () => {
      const u = await prepare();
      await pool.query('update users set daily_goals_total=102 where id=$1', [u.userId]);
      const runId = (await start(u.authorization, randomUUID())).json().runId;
      await view(u.authorization, runId, u.step);
      const deleted = await pool.query(
        "update admin_inventory_items set deleted_at=now() where item_kind='goalie_protection' and deleted_at is null returning id",
      );
      try {
        expect((await complete(u.authorization, runId)).statusCode).toBe(409);
        expect((await u.request('/me/career')).json().goalie).toBeNull();
        expect((await u.ticket()).isClaimable).toBe(false);
        for (const table of [
          'amateur_onboarding_starter_grant',
          'user_inventory_instance',
          'user_inventory_item',
        ]) {
          expect(
            (await pool.query('select user_id from ' + table + ' where user_id=$1', [u.userId]))
              .rows,
          ).toHaveLength(0);
        }
      } finally {
        await pool.query('update admin_inventory_items set deleted_at=null where id=$1', [
          deleted.rows[0].id,
        ]);
      }
      expect((await complete(u.authorization, runId)).statusCode).toBe(200);
    });
  });

  it('grants one medium-tier starter set atomically and never repeats it after retries or reset', async () => {
    const published = await publishChain('amateur');
    const user = await createUser(2);
    await pool.query('update users set beginner_onboarding_completed = true where id = $1', [user.userId]);
    const started = await start(user.authorization, randomUUID());
    const runId = started.json().runId as string;
    expect((await complete(user.authorization, runId)).statusCode).toBe(409);
    expect((await pool.query('select id from user_inventory_instance where user_id = $1', [user.userId])).rows).toHaveLength(0);
    await view(user.authorization, runId, published.stepIds[0]!);
    const results = await Promise.all([complete(user.authorization, runId), complete(user.authorization, runId)]);
    expect(results.map(result => result.statusCode)).toEqual([200, 200]);
    const inventory = await pool.query(`select item.item_kind, item.rarity,
      instance.charges_available = item.charges_per_purchase as full_resource
      from user_inventory_instance instance join admin_inventory_items item on item.id = instance.inventory_item_id
      where instance.user_id = $1 order by item.item_kind`, [user.userId]);
    expect(inventory.rows).toEqual([
      { item_kind: 'nutrition', rarity: 'rare', full_resource: true },
      { item_kind: 'skates', rarity: 'rare', full_resource: true },
      { item_kind: 'stick', rarity: 'rare', full_resource: true },
    ]);
    const aggregates = await pool.query(`select aggregate.charges_available = instance.charges_available as in_sync
      from user_inventory_item aggregate join user_inventory_instance instance
      on instance.user_id = aggregate.user_id and instance.inventory_item_id = aggregate.inventory_item_id
      where aggregate.user_id = $1`, [user.userId]);
    expect(aggregates.rows).toEqual([{ in_sync: true }, { in_sync: true }, { in_sync: true }]);
    await pool.query(`update users set amateur_onboarding_completed = false,
      amateur_onboarding_reset_at = now() where id = $1`, [user.userId]);
    const reset = await start(user.authorization, randomUUID());
    await view(user.authorization, reset.json().runId, published.stepIds[0]!);
    expect((await complete(user.authorization, reset.json().runId)).statusCode).toBe(200);
    expect((await pool.query('select id from user_inventory_instance where user_id = $1', [user.userId])).rows).toHaveLength(3);
  });

  it('rolls back completion and the grant receipt if a starter item is unavailable', async () => {
    const published = await publishChain('amateur');
    const user = await createUser(2);
    await pool.query('update users set beginner_onboarding_completed = true where id = $1', [user.userId]);
    const runId = (await start(user.authorization, randomUUID())).json().runId as string;
    await view(user.authorization, runId, published.stepIds[0]!);
    const removed = await pool.query(`update admin_inventory_items set deleted_at = now()
      where item_kind = 'nutrition' and rarity = 'rare' and deleted_at is null returning id`);
    try {
      const result = await complete(user.authorization, runId);
      expect(result.statusCode).toBe(409);
      expect((await pool.query('select amateur_onboarding_completed from users where id = $1', [user.userId])).rows[0]).toEqual({ amateur_onboarding_completed: false });
      expect((await pool.query('select user_id from amateur_onboarding_starter_grant where user_id = $1', [user.userId])).rows).toHaveLength(0);
      expect((await pool.query('select id from user_inventory_instance where user_id = $1', [user.userId])).rows).toHaveLength(0);
    } finally {
      await pool.query('update admin_inventory_items set deleted_at = null where id = any($1::uuid[])', [removed.rows.map(row => row.id)]);
    }
    expect((await complete(user.authorization, runId)).statusCode).toBe(200);
    expect((await pool.query('select id from user_inventory_instance where user_id = $1', [user.userId])).rows).toHaveLength(3);
  });

  it('migration excludes previously completed players without awarding retroactive inventory', async () => {
    const user = await createUser(2);
    await pool.query('update users set amateur_onboarding_completed = true where id = $1', [user.userId]);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('drop table amateur_onboarding_starter_grant');
      await client.query(await readFile(path.join(MIGRATIONS_DIR, '245_amateur_onboarding_starter_grant.sql'), 'utf8'));
      expect((await client.query('select granted_at, items from amateur_onboarding_starter_grant where user_id = $1', [user.userId])).rows).toEqual([{ granted_at: null, items: [] }]);
      expect((await client.query('select id from user_inventory_instance where user_id = $1', [user.userId])).rows).toHaveLength(0);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('rejects malformed lifecycle identifiers and start bodies', async () => {
    await publishChain('beginner');
    const user = await createUser();

    expect((await start(user.authorization, 'not-a-uuid')).statusCode).toBe(400);
    expect((await view(user.authorization, 'not-a-uuid', randomUUID())).statusCode).toBe(400);
    expect((await view(user.authorization, randomUUID(), 'not-a-uuid')).statusCode).toBe(400);
    expect((await complete(user.authorization, 'not-a-uuid')).statusCode).toBe(400);
  });
});
