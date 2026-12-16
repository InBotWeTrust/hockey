import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { cupRulesVersion, replayCup, duration, ticksPerSecond } from '@hockey/game-core/newYear';
import { NEW_YEAR_MODE } from '../duel/gameSettings.js';
import { AppError } from '../plugins/errors.js';
import { observeCareerExperience } from '../achievements/service.js';

type Attempt = {
  id: string;
  level: number;
  rules_version: number;
  started_at: Date;
  won_at: Date | null;
  first_clear: boolean;
};
const start = z
  .object({
    rulesVersion: z.literal(cupRulesVersion),
    level: z.number().int().min(1).max(3),
    requestId: z.string().uuid(),
  })
  .strict();
const finish = z
  .object({
    id: z.string().uuid(),
    shots: z
      .array(
        z
          .number()
          .int()
          .min(0)
          .max(duration * ticksPerSecond),
      )
      .min(27)
      .max(600),
  })
  .strict();

async function progress(client: PoolClient, user: string, limit: number) {
  const { rows } = await client.query<{ cleared: number[]; ornaments: number[]; used: number }>(
    `select coalesce(array_agg(a.level order by a.level) filter (where first_clear),'{}') as cleared,
       coalesce(array_agg(a.level order by a.won_at, a.id) filter (where a.won_at is not null),'{}') as ornaments,
       count(*) filter (where play_day=(now() at time zone u.timezone)::date)::int as used
     from new_year_cup_attempt a join users u on u.id=a.user_id where a.user_id=$1`,
    [user],
  );
  const { cleared, ornaments, used } = rows[0]!;
  return { cleared, ornaments, remaining: Math.max(0, limit - used), limit };
}

async function grant(client: PoolClient, user: string, attempt: Attempt) {
  const amount = attempt.level * 5;
  const { rows } = await client.query<{ experience: number }>(
    'update users set xp=xp+$2, experience=experience+$2 where id=$1 returning experience',
    [user, amount],
  );
  await observeCareerExperience(client, user, {
    eventKey: 'new-year-2027:' + attempt.id,
    occurredAt: new Date(),
    lifetimeTotal: Number(rows[0]!.experience),
  });
  await client.query(
    `insert into currency_ledger(user_id,reason,available_delta,reserved_delta,balance_after,reserved_after,metadata)
     select user_id,'bonus_game_reward',0,0,balance,reserved_balance,$2::jsonb
       from user_currency_account where user_id=$1`,
    [
      user,
      JSON.stringify({
        event: 'new_year_2027',
        attempt: attempt.id,
        stars: amount,
        experience: amount,
      }),
    ],
  );
  if (attempt.level === 3) {
    await client.query(
      `insert into user_arena_unlock(user_id,arena_theme_id,source_type)
       select $1,id,'new_year_2027' from arena_theme where slug='ustyug-2027'
       on conflict(user_id,arena_theme_id) do nothing`,
      [user],
    );
  }
}

async function isEnabled(db: Pick<PoolClient, 'query'>) {
  const { rows } = await db.query<{ value: unknown }>(
    'select value from game_settings where key=$1',
    [NEW_YEAR_MODE],
  );
  return rows[0]?.value === 'enabled';
}

async function requireEnabled(db: Pick<PoolClient, 'query'>) {
  if (!(await isEnabled(db))) throw new AppError('event_closed', 'Кубок Деда Мороза закрыт', 403);
}

export const newYearRoutes: FastifyPluginAsync<{ limit: number }> = async (app, { limit }) => {
  async function locked<T>(user: string, fn: (client: PoolClient) => Promise<T>) {
    const client = await app.pg.connect();
    try {
      await client.query('begin');
      await client.query('select id from users where id=$1 for update', [user]);
      const value = await fn(client);
      await client.query('commit');
      return value;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }
  app.get('/new-year/mode', { preHandler: [app.authenticate] }, async () => ({
    enabled: await isEnabled(app.pg),
  }));
  app.get('/new-year', { preHandler: [app.authenticate] }, async (req) => {
    const client = await app.pg.connect();
    try {
      await requireEnabled(client);
      return await progress(client, req.user.id, limit);
    } finally {
      client.release();
    }
  });
  app.post('/new-year/start', { preHandler: [app.authenticate] }, async (req) => {
    const { level, requestId } = start.parse(req.body);
    const user = req.user.id;
    return locked(user, async (client) => {
      await requireEnabled(client);
      const current = await progress(client, user, limit);
      const old = (
        await client.query<Attempt>(
          'select * from new_year_cup_attempt where user_id=$1 and request_id=$2',
          [user, requestId],
        )
      ).rows[0];
      if (old) {
        if (old.level !== level || old.rules_version !== cupRulesVersion)
          throw new AppError('conflict', 'Попытка уже начата', 409);
        return { ...current, id: old.id };
      }
      if (!current.remaining) throw new AppError('limit', 'На сегодня попытки закончились', 409);
      if (level > 1 && !current.cleared.includes(level - 1))
        throw new AppError('locked', 'Сначала пройди предыдущий уровень', 409);
      const { rows } = await client.query<Attempt>(
        `insert into new_year_cup_attempt(user_id, request_id, level, play_day, rules_version)
         select id,$2,$3,(now() at time zone timezone)::date,$4 from users where id=$1 returning id`,
        [user, requestId, level, cupRulesVersion],
      );
      return { ...current, remaining: current.remaining - 1, id: rows[0]!.id };
    });
  });
  // Allow attempts started before shutdown to finish within their existing deadline.
  app.post('/new-year/finish', { preHandler: [app.authenticate] }, async (req) => {
    const { id, shots } = finish.parse(req.body);
    const user = req.user.id;
    return locked(user, async (client) => {
      const attempt = (
        await client.query<Attempt>(
          'select * from new_year_cup_attempt where id=$1 and user_id=$2 for update',
          [id, user],
        )
      ).rows[0];
      if (!attempt) throw new AppError('not_found', 'Попытка не найдена', 404);
      if (attempt.won_at)
        return { ...(await progress(client, user, limit)), firstClear: attempt.first_clear };
      const elapsed = Date.now() - attempt.started_at.getTime();
      const game = replayCup(attempt.level, id, shots, attempt.rules_version);
      if (game?.status !== 'won' || elapsed + 500 < game.t * 1000 || elapsed > 600000)
        throw new AppError('invalid_result', 'Не удалось подтвердить победу', 409);
      const current = await progress(client, user, limit);
      const firstClear = !current.cleared.includes(attempt.level);
      await client.query(
        'update new_year_cup_attempt set won_at=now(), first_clear=$2, shots=$3 where id=$1',
        [id, firstClear, shots],
      );
      if (firstClear) await grant(client, user, attempt);
      return { ...(await progress(client, user, limit)), firstClear };
    });
  });
};
