import type { PoolClient } from 'pg';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError } from '../plugins/errors.js';
import { createAdminPreHandlers } from './guards.js';
import { economySchema, initialEconomy, type Economy } from '../progression/economy.js';
import { estimateEconomy } from './estimateEconomy.js';

const selection = z.object({ id: z.number().int().positive() }).strict();
const stale = () =>
  new AppError('conflict', 'Версия изменилась. Загрузи актуальные параметры.', 409);
export function registerEconomy(app: FastifyInstance) {
  const auth = { preHandler: createAdminPreHandlers(app) };
  // Compare saved recommendations with live receipts without changing an approved snapshot.
  app.get('/admin/economy/tournament-fees', auth, async () => {
    const { rows } = await app.pg.query(`
      select t.id, t.title, count(*) filter(where p.state='approved')::int as participants,
             count(*) filter(where p.entry_fee_state='paid')::int as paid,
             coalesce(sum(p.entry_fee_coins) filter(where p.entry_fee_state='paid'),0)::float8 as coins
        from tournament t left join tournament_participant p on p.tournament_id=t.id
       where t.status not in ('draft','archived')
       group by t.id order by t.created_at desc, t.id`);
    return { tournaments: rows };
  });
  app.get('/admin/economy/tournament-approvals', auth, async () => {
    const { rows } = await app.pg.query(`
      select revision,snapshot->'tour' as tour,snapshot->'tournament' as plans
      from tournament_cost_approval order by revision desc limit 30`);
    return { approvals: rows };
  });
  app.get('/admin/economy', auth, async () => {
    const { rows } = await app.pg
      .query(`select id,author,created_at,checked_at,checked_by,published_at,published_by,effective_month,
    case when latest then config end config,case when latest then report end report
    from (select *,row_number() over(order by id desc)=1 latest from career_economy_revision) r order by id desc limit 30`);
    const current = rows[0];
    return {
      id: current?.id ?? 0,
      config: current?.config ?? initialEconomy(),
      report: current?.report ?? null,
      approvals: (
        await app.pg.query(
          'select revision,approved_at,snapshot from tournament_cost_approval order by revision desc limit 30',
        )
      ).rows,
      history: rows.map(({ config: _c, report: _r, ...entry }) => entry),
    };
  });
  app.post('/admin/economy/draft', auth, async (req) => {
    const parsed = z
      .object({ base: z.number().int().nonnegative(), config: economySchema })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new AppError(
        'bad_request',
        'Проверь параметры · ' + parsed.error.issues[0]?.path.join(' / '),
        400,
      );
    const { base, config } = parsed.data;
    return transaction(app, async (db) => {
      const current = (await db.query('select coalesce(max(id),0) id from career_economy_revision'))
        .rows[0].id;
      if (base !== current) throw stale();
      return (
        await db.query(
          'insert into career_economy_revision(author,config) values($1,$2) returning id',
          [req.user.id, config],
        )
      ).rows[0];
    });
  });
  for (const action of ['check', 'publish', 'approve-tournament'] as const) {
    app.post('/admin/economy/' + action, auth, async (req) => {
      const { id } = selection.parse(req.body);
      return transaction(app, async (db) => {
        const row = (
          await db.query<{
            id: number;
            config: Economy;
            report: unknown;
            published_at: Date | null;
            effective_month: string | null;
          }>('select * from career_economy_revision order by id desc limit 1 for update')
        ).rows[0];
        if (!row || row.id !== id) throw stale();
        if (action === 'check') {
          if (row.report) return row.report;
          const report = estimateEconomy(economySchema.parse(row.config));
          await db.query(
            'update career_economy_revision set checked_at=now(),checked_by=$2,report=$3 where id=$1',
            [id, req.user.id, report],
          );
          return report;
        }
        if (!row.report) throw new AppError('conflict', 'Сначала проверь расчёт.', 409);
        if (action === 'approve-tournament') {
          await db.query(
            `insert into tournament_cost_approval(revision,approved_by,snapshot)
            select id,$2,jsonb_build_object('tour',config->'tour','gear',config->'gear','tournament',report->'tournament')
            from career_economy_revision where id=$1 and report ? 'tournament' on conflict do nothing`,
            [id, req.user.id],
          );
          return { id };
        }
        if (row.published_at) return { id, month: row.effective_month };
        const version = (
          await db.query(
            `insert into duel_fund_version(effective_month,rules)
       values(to_char((clock_timestamp() at time zone 'Europe/Moscow')+interval '1 month','YYYY-MM'),$1)
       returning version,effective_month`,
            [row.config.funds],
          )
        ).rows[0];
        await db.query(
          `update career_economy_revision set published_at=now(),published_by=$2,effective_month=$3,fund_version=$4 where id=$1`,
          [id, req.user.id, version.effective_month, version.version],
        );
        return { id, month: version.effective_month };
      });
    });
  }
}

async function transaction<T>(app: FastifyInstance, run: (db: PoolClient) => Promise<T>) {
  const db = await app.pg.connect();
  try {
    await db.query('begin');
    await db.query("select pg_advisory_xact_lock(hashtext('career_economy_revision'))");
    const result = await run(db);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally {
    db.release();
  }
}
