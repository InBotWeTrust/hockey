import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  getDailyPeriodSpeedPreset,
  getSessionPhaseOffsets,
  resolvePerspectiveCourtEmptyGoalShot,
  simulateShooter,
} from '@hockey/game-core';
import { buildApp } from '../../src/app.js';
import { findOrCreateTelegramUser } from '../../src/auth/users.js';
import { createJwt } from '../../src/auth/jwt.js';
import { applyMigrations } from '../../src/db/migrations.js';
import {
  DEFAULT_INITIAL_TRAINING_CONFIG,
  INITIAL_TRAINING_EXERCISE_KEYS,
  isInitialTrainingCompleted,
} from '../../src/duel/training/initialCourse.js';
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
const JWT_SECRET = 'access-secret-at-least-16-chars';
const REFRESH_SECRET = 'refresh-secret-at-least-16-chars';
const DAILY_SEED_SECRET = 'daily-seed-secret-at-least-16!!';

describe.skipIf(!hasIntegrationEnv)('/duel/training/course/*', () => {
  const { databaseUrl, redisUrl } = hasIntegrationEnv
    ? getTestUrls()
    : { databaseUrl: '', redisUrl: '' };
  let app: FastifyInstance;
  let pool: Pool;
  let userId: string;
  let accessToken: string;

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

  afterAll(async () => app.close());

  beforeEach(async () => {
    await pool.query(
      `truncate users, auth_providers, initial_training_run,
                initial_training_completion, initial_training_open_access,
                training_session, day_pool, period_log, shot_session, event_log
         restart identity cascade`,
    );
    const user = await findOrCreateTelegramUser(pool, {
      providerUid: `initial-training-${Date.now()}-${Math.random()}`,
      displayName: 'Student',
      timezone: 'Europe/Moscow',
    });
    userId = user.id;
    const jwt = createJwt({ accessSecret: JWT_SECRET, refreshSecret: REFRESH_SECRET });
    accessToken = await jwt.issueAccessToken({ sub: userId });
    await pool.query(
      `insert into game_settings (key, value, label, description)
       values ('training.initial_course.config', $1::jsonb, 'Начальное обучение', 'Test config')
       on conflict (key) do update set value = excluded.value`,
      [
        JSON.stringify({
          ...DEFAULT_INITIAL_TRAINING_CONFIG,
          enabled: true,
          targetGoals: { ...DEFAULT_INITIAL_TRAINING_CONFIG.targetGoals, 'first-shot': 1 },
        }),
      ],
    );
  });

  const headers = () => ({ authorization: `Bearer ${accessToken}` });

  async function prepareDailyResult(completed = true) {
    await app.inject({method:'POST',url:'/duel/daily/period/start',headers:headers()});
    await pool.query(`insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
      select dp.id,n,now()-interval '20 minutes',now(),5,2,'timeout'
      from day_pool dp cross join generate_series(1,$2::int) n where dp.user_id=$1`,[userId,completed?3:1]);
    await pool.query(`update day_pool set state=$2,current_period=$3,closed_at=case when $2='closed' then now() else null end,
      period_started_at=null,break_started_at=case when $2='break_active' then now() else null end where user_id=$1`,[userId,completed?'closed':'break_active',completed?3:1]);
  }
  const claimInvitation=()=>app.inject({method:'POST',url:'/duel/training/course/invitation',headers:headers()});

  it('offers the next incomplete exercise once after the first full daily game across concurrent requests',async()=>{
    await prepareDailyResult();
    await pool.query(`insert into initial_training_completion(user_id,exercise_key,reward_stars,reward_experience) values($1,'first-shot',1,1)`,[userId]);
    const responses=await Promise.all([claimInvitation(),claimInvitation()]);
    expect(responses.map(r=>r.statusCode)).toEqual([200,200]);
    expect(responses.map(r=>r.json().exercise?.key??null).sort()).toEqual(['three-positions',null].sort());
    expect((await claimInvitation()).json()).toEqual({exercise:null});
  });
  it('does not consume the invitation during a period or an intermission',async()=>{
    await prepareDailyResult(false);
    expect((await claimInvitation()).json()).toEqual({exercise:null});
    await pool.query(`update day_pool set state='period_active',period_started_at=now() where user_id=$1`,[userId]);
    expect((await claimInvitation()).json()).toEqual({exercise:null});
  });
  it('does not consume the invitation when the course is disabled',async()=>{
    await prepareDailyResult();
    await pool.query(`update game_settings set value=jsonb_set(value,'{enabled}','false') where key='training.initial_course.config'`);
    expect((await claimInvitation()).json()).toEqual({exercise:null});
    await pool.query(`update game_settings set value=jsonb_set(value,'{enabled}','true') where key='training.initial_course.config'`);
    expect((await claimInvitation()).json().exercise?.key).toBe('first-shot');
  });
  it('does not offer a completed course',async()=>{
    await prepareDailyResult();
    for(const key of INITIAL_TRAINING_EXERCISE_KEYS) await pool.query(`insert into initial_training_completion(user_id,exercise_key,reward_stars,reward_experience) values($1,$2,1,1)`,[userId,key]);
    expect((await claimInvitation()).json()).toEqual({exercise:null});
  });
  it.each(['amateur','day_end','previous_day','before_update','earlier_completed_game'] as const)('does not invite for %s',async reason=>{
    await prepareDailyResult();
    if(reason==='amateur') await pool.query('update users set level=2 where id=$1',[userId]);
    if(reason==='day_end') await pool.query(`update period_log set closed_reason='day_end' where day_pool_id in(select id from day_pool where user_id=$1)`,[userId]);
    if(reason==='previous_day') await pool.query(`update day_pool set day_date=day_date-1 where user_id=$1`,[userId]);
    if(reason==='before_update') await pool.query(`update users set initial_training_invitation_eligible_after=now()+interval '1 minute' where id=$1`,[userId]);
    if(reason==='earlier_completed_game'){
      const previous=await pool.query(`insert into day_pool(user_id,day_date,state,current_period,game_core_version,daily_seed,closed_at)
        values($1,(now() at time zone 'Europe/Moscow')::date-1,'closed',3,133,'old-game',now()-interval '1 day') returning id`,[userId]);
      await pool.query(`insert into period_log(day_pool_id,period_number,started_at,ended_at,shots_taken,goals,closed_reason)
        select $1,n,now()-interval '2 days',now()-interval '1 day',5,2,'timeout' from generate_series(1,3) n`,[previous.rows[0].id]);
    }
    expect((await claimInvitation()).json()).toEqual({exercise:null});
    expect((await pool.query('select initial_training_invitation_offered_at from users where id=$1',[userId])).rows[0].initial_training_invitation_offered_at).toBeNull();
  });

  it('requires authentication for claiming an invitation', async () => {
    const response = await app.inject({ method: 'POST', url: '/duel/training/course/invitation' });
    expect(response.statusCode).toBe(401);
  });

  it('returns seven sequential cards without requiring them for open training', async () => {
    const catalog = await app.inject({
      method: 'GET',
      url: '/duel/training/course',
      headers: headers(),
    });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json()).toMatchObject({
      enabled: true,
      beginner_training_completed: false,
      completed_count: 0,
      open_training_unlocked: true,
      exercises: [
        { key: 'first-shot', state: 'available' },
        { key: 'three-positions', state: 'locked' },
        { key: 'follow-the-goal', state: 'locked' },
        { key: 'moving-goal', state: 'locked' },
        { key: 'find-the-gap', state: 'locked' },
        { key: 'pressure-window', state: 'locked' },
        { key: 'game-pace', state: 'locked' },
      ],
    });

    const openTraining = await app.inject({
      method: 'POST',
      url: '/duel/training/start',
      headers: headers(),
      payload: { period_number: 1 },
    });
    expect(openTraining.statusCode).toBe(200);
  });

  it.each(['break_active', 'idle', 'closed'] as const)(
    'allows the course during daily %s without spending open-training shots',
    async (state) => {
      const daily = await app.inject({
        method: 'POST',
        url: '/duel/daily/period/start',
        headers: headers(),
      });
      expect(daily.statusCode).toBe(200);
      const shot = await app.inject({
        method: 'POST',
        url: '/duel/daily/shot',
        headers: headers(),
        payload: { shot_index: 1, input: { tapTime: 0 }, claimed_result: 'miss' },
      });
      expect(shot.statusCode).toBe(200);
      await pool.query(
        `update day_pool set state = $2, period_started_at = null,
        break_started_at = now(), closed_at = case when $2 = 'closed' then now() else null end
        where user_id = $1`,
        [userId, state],
      );
      const catalog = await app.inject({
        method: 'GET',
        url: '/duel/training/course',
        headers: headers(),
      });
      expect(catalog.json().initial_course_gameplay_lock).toBeNull();
      const start = await app.inject({
        method: 'POST',
        url: '/duel/training/course/first-shot/start',
        headers: headers(),
      });
      expect(start.statusCode).toBe(200);
      const courseShot = await app.inject({
        method: 'POST',
        url: '/duel/training/course/first-shot/shot',
        headers: headers(),
        payload: {
          run_id: start.json().run_id,
          shot_index: 1,
          input: { tapTime: 0 },
          claimed_result: 'miss',
        },
      });
      expect(courseShot.statusCode).toBe(200);
      const repeatedShot = await app.inject({
        method: 'POST',
        url: '/duel/training/course/first-shot/shot',
        headers: headers(),
        payload: {
          run_id: start.json().run_id,
          shot_index: 1,
          input: { tapTime: 0 },
          claimed_result: 'miss',
        },
      });
      expect(repeatedShot.statusCode).toBe(200);
      expect(repeatedShot.json()).toEqual(courseShot.json());
      const open = await app.inject({
        method: 'POST',
        url: '/duel/training/start',
        headers: headers(),
        payload: { period_number: 1 },
      });
      expect(open.statusCode).toBe(state === 'closed' ? 200 : 409);
      const usage = await pool.query(
        "select count(*)::int as n from shot_session where user_id = $1 and mode = 'training'",
        [userId],
      );
      expect(usage.rows[0].n).toBe(0);
    },
  );

  it('blocks course entry during an active daily period even before its first shot', async () => {
    const daily = await app.inject({
      method: 'POST',
      url: '/duel/daily/period/start',
      headers: headers(),
    });
    expect(daily.statusCode).toBe(200);
    const catalog = await app.inject({
      method: 'GET',
      url: '/duel/training/course',
      headers: headers(),
    });
    expect(catalog.json().initial_course_gameplay_lock).toMatchObject({ reason: 'active_daily' });
    const start = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/start',
      headers: headers(),
    });
    expect(start.statusCode).toBe(409);
  });

  it('blocks a previously opened exercise when the daily period starts', async () => {
    const start = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/start',
      headers: headers(),
    });
    expect(start.statusCode).toBe(200);
    const daily = await app.inject({
      method: 'POST',
      url: '/duel/daily/period/start',
      headers: headers(),
    });
    expect(daily.statusCode).toBe(200);
    const shot = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/shot',
      headers: headers(),
      payload: {
        run_id: start.json().run_id,
        shot_index: 1,
        input: { tapTime: 0 },
        claimed_result: 'miss',
      },
    });
    expect(shot.statusCode).toBe(409);
  });

  it('allows course entry after a daily period expires without requiring a daily poll', async () => {
    const daily = await app.inject({
      method: 'POST',
      url: '/duel/daily/period/start',
      headers: headers(),
    });
    expect(daily.statusCode).toBe(200);
    await pool.query(
      "update day_pool set period_started_at = now() - interval '21 minutes' where user_id = $1",
      [userId],
    );
    const start = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/start',
      headers: headers(),
    });
    expect(start.statusCode).toBe(200);
  });

  it('publishes completion from the seven durable exercise rows', async () => {
    expect(await isInitialTrainingCompleted(pool, userId)).toBe(false);
    for (const exerciseKey of INITIAL_TRAINING_EXERCISE_KEYS) {
      await pool.query(
        `insert into initial_training_completion
           (user_id, exercise_key, reward_stars, reward_experience)
         values ($1, $2, 1, 1)`,
        [userId, exerciseKey],
      );
    }

    expect(await isInitialTrainingCompleted(pool, userId)).toBe(true);
    const catalog = await app.inject({
      method: 'GET',
      url: '/duel/training/course',
      headers: headers(),
    });
    expect(catalog.json()).toMatchObject({ beginner_training_completed: true });
  });

  it('rejects a locked exercise', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/duel/training/course/three-positions/start',
      headers: headers(),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('initial_training_exercise_locked');
  });

  it('unlocks game pace after the preceding exercises and uses rookie speed without career equipment', async () => {
    for (const exerciseKey of INITIAL_TRAINING_EXERCISE_KEYS.slice(0, 6)) {
      await pool.query(
        `insert into initial_training_completion
           (user_id, exercise_key, reward_stars, reward_experience)
         values ($1, $2, 1, 1)`,
        [userId, exerciseKey],
      );
    }

    const started = await app.inject({
      method: 'POST',
      url: '/duel/training/course/game-pace/start',
      headers: headers(),
    });

    expect(started.statusCode).toBe(200);
    expect(started.json().scene).toMatchObject({
      has_goalie: true,
      speeds: {
        shooter_frequency: 0.45,
        goalie_frequency: 0.52,
        goal_frequency: 0.35,
        puck_speed_per_ms: 0.7,
      },
    });
  });

  it('does not advance the right-side stage for a verified goal from the center', async () => {
    for (const exerciseKey of INITIAL_TRAINING_EXERCISE_KEYS.slice(0, 3)) {
      await pool.query(
        `insert into initial_training_completion
           (user_id, exercise_key, reward_stars, reward_experience)
         values ($1, $2, 1, 1)`,
        [userId, exerciseKey],
      );
    }
    const started = await app.inject({
      method: 'POST',
      url: '/duel/training/course/moving-goal/start',
      headers: headers(),
    });
    expect(started.statusCode).toBe(200);
    const session = started.json();
    expect(session).toMatchObject({
      target_goals: 9,
      required_zone: 'right',
      scene: {
        has_goalie: false,
        speeds: { goal_frequency: 0.35 },
      },
    });
    const offsets = getSessionPhaseOffsets(session.seed);
    const speeds = session.scene.speeds;
    let centerGoalTime: number | null = null;
    for (let time = 0; time < 20_000; time += 5) {
      const shooterX = simulateShooter(time + offsets.shooter, speeds.shooter_frequency).x;
      if (shooterX < 209 || shooterX >= 363) continue;
      const result = resolvePerspectiveCourtEmptyGoalShot(
        {
          tapTime: time,
          shooterTapTime: time,
          puckSpeedPerMs: speeds.puck_speed_per_ms,
          shooterFrequency: speeds.shooter_frequency,
          goalieFrequency: speeds.goalie_frequency,
          goalFrequency: speeds.goal_frequency,
        },
        session.scene.goalie_config,
        offsets,
      );
      if (result.type === 'goal') {
        centerGoalTime = time;
        break;
      }
    }
    expect(centerGoalTime).not.toBeNull();
    const shot = await app.inject({
      method: 'POST',
      url: '/duel/training/course/moving-goal/shot',
      headers: headers(),
      payload: {
        run_id: session.run_id,
        shot_index: 1,
        input: { tapTime: centerGoalTime, shooterTapTime: centerGoalTime },
        claimed_result: 'goal',
      },
    });
    expect(shot.statusCode).toBe(200);
    expect(shot.json()).toMatchObject({
      server_result: 'goal',
      credited_goal: false,
      feedback_code: 'goal_wrong_zone',
      completed: false,
      state: { shots_taken: 1, goals: 0, required_zone: 'right' },
    });

    let rightGoalTime: number | null = null;
    for (let time = 0; time < 20_000; time += 5) {
      const shooterX = simulateShooter(time + offsets.shooter, speeds.shooter_frequency).x;
      if (shooterX < 363) continue;
      const result = resolvePerspectiveCourtEmptyGoalShot(
        {
          tapTime: time,
          shooterTapTime: time,
          puckSpeedPerMs: speeds.puck_speed_per_ms,
          shooterFrequency: speeds.shooter_frequency,
          goalieFrequency: speeds.goalie_frequency,
          goalFrequency: speeds.goal_frequency,
        },
        session.scene.goalie_config,
        offsets,
      );
      if (result.type === 'goal') {
        rightGoalTime = time;
        break;
      }
    }
    expect(rightGoalTime).not.toBeNull();
    const rightShot = await app.inject({
      method: 'POST',
      url: '/duel/training/course/moving-goal/shot',
      headers: headers(),
      payload: {
        run_id: session.run_id,
        shot_index: 2,
        input: { tapTime: rightGoalTime, shooterTapTime: rightGoalTime },
        claimed_result: 'goal',
      },
    });
    expect(rightShot.statusCode).toBe(200);
    expect(rightShot.json()).toMatchObject({
      credited_goal: true,
      state: { shots_taken: 2, goals: 1, required_zone: 'right' },
    });
  });

  it('prioritizes the required zone over miss direction only when the shot starts elsewhere', async () => {
    for (const exerciseKey of INITIAL_TRAINING_EXERCISE_KEYS.slice(0, 3)) {
      await pool.query(
        `insert into initial_training_completion
           (user_id, exercise_key, reward_stars, reward_experience)
         values ($1, $2, 1, 1)`,
        [userId, exerciseKey],
      );
    }
    const started = await app.inject({
      method: 'POST',
      url: '/duel/training/course/moving-goal/start',
      headers: headers(),
    });
    expect(started.statusCode).toBe(200);
    const session = started.json();
    const offsets = getSessionPhaseOffsets(session.seed);
    const speeds = session.scene.speeds;
    const findMiss = (fromRight: boolean): number | null => {
      for (let time = 0; time < 20_000; time += 5) {
        const shooterX = simulateShooter(time + offsets.shooter, speeds.shooter_frequency).x;
        if (fromRight ? shooterX < 363 : shooterX < 209 || shooterX >= 363) continue;
        const result = resolvePerspectiveCourtEmptyGoalShot(
          {
            tapTime: time,
            shooterTapTime: time,
            puckSpeedPerMs: speeds.puck_speed_per_ms,
            shooterFrequency: speeds.shooter_frequency,
            goalieFrequency: speeds.goalie_frequency,
            goalFrequency: speeds.goal_frequency,
          },
          session.scene.goalie_config,
          offsets,
        );
        if (result.type === 'miss') return time;
      }
      return null;
    };
    const centerMissTime = findMiss(false);
    const rightMissTime = findMiss(true);
    expect(centerMissTime).not.toBeNull();
    expect(rightMissTime).not.toBeNull();
    for (const [shotIndex, tapTime, wrongZone] of [
      [1, centerMissTime, true],
      [2, rightMissTime, false],
    ] as const) {
      const shot = await app.inject({
        method: 'POST',
        url: '/duel/training/course/moving-goal/shot',
        headers: headers(),
        payload: {
          run_id: session.run_id,
          shot_index: shotIndex,
          input: { tapTime, shooterTapTime: tapTime },
          claimed_result: 'miss',
        },
      });
      expect(shot.statusCode).toBe(200);
      expect(shot.json()).toMatchObject({
        server_result: 'miss',
        credited_goal: false,
        feedback_code: wrongZone ? 'shot_wrong_zone' : expect.stringMatching(/^miss_(left|right)$/),
        state: { shots_taken: shotIndex, goals: 0, required_zone: 'right' },
      });
    }
  });

  it('keeps partial lesson progress without paying twice on a replay, restart or first clear', async () => {
    await pool.query('insert into amateur_career(user_id,version) values($1,1)', [userId]);
    await pool.query(`update game_settings set value=jsonb_set(value,'{targetGoals,first-shot}','3') where key='training.initial_course.config'`);
    const start = async () => (await app.inject({method:'POST',url:'/duel/training/course/first-shot/start',headers:headers()})).json();
    const shot = async (session: ReturnType<typeof JSON.parse>, index: number) => {
      const offsets=getSessionPhaseOffsets(session.seed);
      let t=0;
      for (;t<20000;t+=5) if (Math.abs(simulateShooter(t+offsets.shooter,session.scene.speeds.shooter_frequency).x-286)<2)break;
      const response=await app.inject({method:'POST',url:'/duel/training/course/first-shot/shot',headers:headers(),
        payload:{run_id:session.run_id,shot_index:index,input:{tapTime:t,shooterTapTime:t},claimed_result:'goal'}});
      expect(response.statusCode).toBe(200);
      return response.json();
    };
    const first = await start();
    expect(first.skill_units).toEqual([0,0,0]);
    expect(first.skill_rewards).toEqual([600,600,600]);
    const one=await shot(first,1);
    expect(one).toMatchObject({credited_goal:true,skill_gains:[200,200,200],reward_granted:null});
    expect(await shot(first,1)).toEqual(one);
    const second=await start();
    expect(second.skill_units).toEqual([200,200,200]);
    expect(second.skill_rewards).toEqual([400,400,400]);
    expect((await shot(second,1)).skill_gains).toBeUndefined();
    expect((await shot(second,2)).skill_gains).toEqual([200,200,200]);
    expect(await shot(second,3)).toMatchObject({skill_gains:[200,200,200],reward_granted:{stars:1,experience:1}});
    const retry=await start();
    expect(retry.skill_units).toBeUndefined();
    expect(retry.skill_rewards).toBeUndefined();
    expect((await shot(retry,1)).skill_gains).toBeUndefined();
    const player=(await pool.query('select player from amateur_career where user_id=$1',[userId])).rows[0].player;
    expect(player.skills.map((s:{units:number})=>s.units)).toEqual([600,600,600]);
  });

  it('grants the first-clear reward once and unlocks the next exercise', async () => {
    await pool.query('insert into amateur_career(user_id,version) values($1,1)',[userId]);
    await pool.query(
      `update game_settings set value = to_jsonb('wall'::text) where key = 'training.goalie_id'`,
    );
    const started = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/start',
      headers: headers(),
    });
    expect(started.statusCode).toBe(200);
    const session = started.json();
    await pool.query('update initial_training_run set game_core_version=142 where id=$1', [session.run_id]);
    expect(session.scene.goalie_id).toBe('rookie');
    const preset = getDailyPeriodSpeedPreset(1);
    const offsets = getSessionPhaseOffsets(session.seed);
    let tapTime = 0;
    for (; tapTime < 20_000; tapTime += 5) {
      if (
        Math.abs(simulateShooter(tapTime + offsets.shooter, preset.shooterFrequency).x - 286) < 2
      ) {
        break;
      }
    }

    const completed = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/shot',
      headers: headers(),
      payload: {
        run_id: session.run_id,
        shot_index: 1,
        input: { tapTime, shooterTapTime: tapTime },
        claimed_result: 'goal',
      },
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({
      server_result: 'goal',
      completed: true,
      reward_granted: { stars: 1, experience: 1 },
    });

    const replayedCompleted = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/shot',
      headers: headers(),
      payload: {
        run_id: session.run_id,
        shot_index: 1,
        input: { tapTime, shooterTapTime: tapTime },
        claimed_result: 'goal',
      },
    });
    expect(replayedCompleted.statusCode).toBe(200);
    expect(replayedCompleted.json()).toEqual(completed.json());
    expect((await pool.query('select game_core_version from initial_training_shot where run_id=$1',
      [session.run_id])).rows).toEqual([{ game_core_version: 142 }]);

    const repeated = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/start',
      headers: headers(),
    });
    const repeatSession = repeated.json();
    const repeatShot = await app.inject({
      method: 'POST',
      url: '/duel/training/course/first-shot/shot',
      headers: headers(),
      payload: {
        run_id: repeatSession.run_id,
        shot_index: 1,
        input: { tapTime, shooterTapTime: tapTime },
        claimed_result: 'goal',
      },
    });
    expect(repeatShot.statusCode).toBe(200);
    expect(repeatShot.json().reward_granted).toBeNull();
    const career = (await pool.query('select player from amateur_career where user_id=$1',[userId])).rows[0];
    expect(career.player.skills.map((s:{units:number})=>s.units)).toEqual([600,600,600]);

    const { rows } = await pool.query<{ xp: number; experience: number }>(
      'select xp, experience from users where id = $1',
      [userId],
    );
    expect(rows[0]).toMatchObject({ xp: 1, experience: 1 });

    const catalog = await app.inject({
      method: 'GET',
      url: '/duel/training/course',
      headers: headers(),
    });
    expect(catalog.json().exercises.slice(0, 2)).toMatchObject([
      { state: 'completed' },
      { state: 'available' },
    ]);
  });
});
