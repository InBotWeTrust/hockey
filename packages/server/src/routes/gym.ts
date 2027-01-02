import { randomInt, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { gymIntensity, replayGym, GAME_CORE_VERSION, type GymAttempt } from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';
import { assertGameplayActionAllowed } from '../duel/gameplayLocks.js';
import { gymAttemptLifetimeMs, readCareer } from '../progression/career.js';
import { gymInput, settleVerifiedGym } from '../progression/gym.js';

const run = z
  .object({
    exercise: z.literal('run'),
    program: z.number().int().min(0).max(2),
    seconds: z.number().int().min(15).max(60).multipleOf(15),
    pace: z.number().int().min(8).max(24),
  })
  .strict();
const barbell = z
  .object({
    exercise: z.literal('barbell'),
    goal: z.number().int().min(1).max(12),
    weight: z.number().int().min(40).max(120).multipleOf(5),
  })
  .strict();
const touch = z
  .object({
    at: z.number().int().min(0).max(60000),
    x: z.number().min(0).max(400),
    y: z.number().min(0).max(650),
    swipe: z.literal(true).optional(),
  })
  .strict();
const finish = z.object({ id: z.string().uuid(), touches: z.array(touch).max(900) }).strict();
const day = (now: Date) => new Date(now.getTime() + 10800000).toISOString().slice(0, 10);
const unavailable = () =>
  new AppError('gym_unavailable', 'Спортзал доступен в новой карьере.', 403);
const conflict = () => new AppError('gym_changed', 'Попытка устарела. Начни заново.', 409);
async function profile(db: PoolClient, user: string, now: Date) {
  const career = await readCareer(db, user);
  if (!career) throw unavailable();
  const player = gymInput(career.player);
  const { rows } = await db.query<{ exercise: string; local: number; attempts: number }>(
    `
 select activity->>'exercise' as exercise, sum((result->'workout'->>'local')::float8) as local, count(*)::int attempts
 from amateur_career_event where user_id=$1 and source='gym' and occurred_at>=($2::date::timestamp at time zone 'Europe/Moscow') group by 1`,
    [user, day(now)],
  );
  const load = (exercise: string) => {
    const row = rows.find((r) => r.exercise === exercise);
    return { local: Math.min(100, row?.local ?? 0), attempts: row?.attempts ?? 0 };
  };
  return {
    player,
    units: career.player.skills.map((s) => s.units),
    conditions: career.player.skills.map(({ form, load, workoutQuality }) => ({
      form,
      load,
      workoutQuality,
    })),
    run: load('run'),
    barbell: load('barbell'),
    today: day(now),
  };
}
export const gymRoutes: FastifyPluginAsync = async (app) => {
  const auth = { preHandler: [app.authenticate] };
  async function transaction<T>(user: string, work: (db: PoolClient, now: Date) => Promise<T>) {
    const db = await app.pg.connect();
    try {
      await db.query('begin');
      if (
        !(await db.query('select 1 from amateur_career where user_id=$1 for update', [user]))
          .rowCount
      )
        throw unavailable();
      const result = await work(db, new Date());
      await db.query('commit');
      return result;
    } catch (e) {
      await db.query('rollback');
      throw e;
    } finally {
      db.release();
    }
  }
  app.get('/gym', auth, async (req) => {
    const user = req.user.id;
    const { month } = z
      .object({
        month: z
          .string()
          .regex(/^20\d\d-(0[1-9]|1[0-2])$/)
          .optional(),
      })
      .strict()
      .parse(req.query);
    const db = await app.pg.connect();
    try {
      const state = await profile(db, user, new Date());
      const { rows } = await db.query(
        `select occurred_at as at,activity->>'exercise' as exercise,result->'workout' as workout,result->'gainedUnits' as units,
 (result->'gainedLevels'->>(case when activity->>'exercise'='run' then 2 else 0 end))::float8 as "levelGain"
 from amateur_career_event where user_id=$1 and source='gym'
 and occurred_at>=($2::date::timestamp at time zone 'Europe/Moscow')
 and occurred_at<(($2::date+interval '1 month') at time zone 'Europe/Moscow') order by occurred_at desc`,
        [user, (month ?? state.today.slice(0, 7)) + '-01'],
      );
      // Only the history tab requests a month. Keep the all-time scan off the setup poll.
      if (!month) return { ...state, history: rows };
      const totals = {
        run: { count: 0, volume: 0, units: 0 },
        barbell: { count: 0, volume: 0, units: 0 },
      };
      const summary = await db.query<{
        exercise: keyof typeof totals;
        count: number;
        volume: number;
        units: number;
        levelGain: number | null;
      }>(
        `select activity->>'exercise' as exercise, count(*)::int as count,
                sum(floor((result->'workout'->>'volume')::float8))::float8 as volume,
                coalesce(sum((result->'gainedUnits'->>(case when activity->>'exercise'='run'
                  then 2 else 0 end))::int),0)::float8 as units,
                case when bool_and(result ? 'gainedLevels')
                  then sum((result->'gainedLevels'->>(case when activity->>'exercise'='run'
                    then 2 else 0 end))::float8) end as "levelGain"
         from amateur_career_event
         where user_id=$1 and source='gym' and activity->>'exercise' in ('barbell','run')
         group by 1`,
        [user],
      );
      for (const { exercise, ...total } of summary.rows) totals[exercise] = total;
      return { ...state, history: rows, totals };
    } finally {
      db.release();
    }
  });
  app.post('/gym/start', auth, async (req) => {
    const config = z.discriminatedUnion('exercise', [run, barbell]).parse(req.body);
    const user = req.user.id;
    return transaction(user, async (db, now) => {
      await assertGameplayActionAllowed(db, { userId: user, now, action: 'start_training' });
      const state = await profile(db, user, now);
      const athlete = { ...state.player, ...state[config.exercise] };
      if (athlete.local >= 90)
        throw new AppError('gym_rest', 'Отдохни от упражнения до полуночи по Москве.', 409);
      const attempt = {
        id: randomUUID(),
        config,
        athlete,
        seed: randomInt(0x7fffffff),
        version: GAME_CORE_VERSION,
      };
      await db.query(
        `insert into career_gym_attempt(user_id,id,started_at,attempt) values($1,$2,$3,$4)
 on conflict(user_id) do update set id=excluded.id,started_at=excluded.started_at,attempt=excluded.attempt`,
        [user, attempt.id, now, attempt],
      );
      return attempt;
    });
  });
  async function discardAttempt(db: PoolClient, user: string, id: string) {
    const removed = await db.query(
      'delete from career_gym_attempt where user_id=$1 and id=$2',
      [user, id],
    );
    if (!removed.rowCount) return;
    // Keep ordinary recovery, but never let a later bar pulse cover the cancelled workout.
    const career = await readCareer(db, user);
    if (career) await db.query(
      'update amateur_career set player=$2 where user_id=$1 and player is not null',
      [user, career.player],
    );
  }
  app.post('/gym/cancel', auth, async (req) => {
    const { id } = finish.pick({ id: true }).parse(req.body);
    const user = req.user.id;
    return transaction(user, async (db) => {
      await discardAttempt(db, user, id);
      return { ok: true };
    });
  });
  app.post('/gym/finish', auth, async (req) => {
    const { id, touches } = finish.parse(req.body);
    const user = req.user.id;
    return transaction(user, async (db, now) => {
      const {
        rows: [row],
      } = await db.query<{ started_at: Date; attempt: GymAttempt & { version: number } }>(
        'select started_at,attempt from career_gym_attempt where user_id=$1 and id=$2',
        [user, id],
      );
      if (!row) {
        const saved = await db.query(
          "select result from amateur_career_event where user_id=$1 and source='gym' and attempt_id=$2",
          [user, id],
        );
        if (saved.rows[0]) return saved.rows[0].result;
        throw conflict();
      }
      const { attempt, started_at } = row;
      const elapsed = now.getTime() - started_at.getTime();
      // Core changes in 153–167 preserve the gym replay rules from 152.
      const compatible = attempt.version === GAME_CORE_VERSION ||
        (GAME_CORE_VERSION === 172 && [152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171].includes(attempt.version));
      if (!compatible || elapsed > gymAttemptLifetimeMs) throw conflict();
      let score;
      try {
        score = replayGym(attempt, touches);
      } catch (e) {
        if (e instanceof RangeError)
          throw new AppError('bad_request', 'Некорректное время нажатий');
        throw e;
      }
      if (score && elapsed < score.activeMs)
        throw new AppError('bad_request', 'Упражнение ещё не завершено');
      if (!score) {
        await discardAttempt(db, user, id);
        return { workout: null };
      }
      await db.query('delete from career_gym_attempt where user_id=$1', [user]);
      return settleVerifiedGym(db, user, {
        ...score,
        ...(attempt.version >= 167 ? { intensity: gymIntensity(attempt.config) } : {}),
        attemptId: id,
        exercise: attempt.config.exercise,
        config: attempt.config,
      });
    });
  });
};
