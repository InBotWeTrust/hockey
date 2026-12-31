import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  classicMotion,
  classicShot,
  deriveShotSeed,
  getSessionPhaseOffsets,
  type ClassicTeam,
} from '@hockey/game-core';
import { expect, it, vi } from 'vitest';
import postgres from 'pg';
import { loadConfig } from '../../../src/config.js';
import { buildApp } from '../../../src/app.js';
import { createJwt } from '../../../src/auth/jwt.js';
import { findOrCreateTelegramUser } from '../../../src/auth/users.js';
import { applyMigrations } from '../../../src/db/migrations.js';
import { startDuelShotProgressWorker } from '../../../src/duel/amateur/shotProgress.js';
import { createCareerGoalie } from '../../../src/progression/career.js';
import { initialEconomy } from '../../../src/progression/economy.js';
import { createTestPool, getTestUrls } from '../../helpers/testDb.js';

const pairs = Number(process.env.CAREER_LOAD_PAIRS);
const spread = Number(process.env.CAREER_LOAD_SPREAD_MS ?? 0);
const quota = 8;
const cadence = 2500;
const poll = 2000;
const base = '/duel/amateur/';
const now = () => performance.now();
const until = (deadline: number) => sleep(Math.max(0, deadline - now()));

function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction: number) => Math.round(sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0);
  return {
    n: values.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1),
    over1s: sorted.filter((n) => n > 1000).length,
    over12s: sorted.filter((n) => n >= 12000).length,
  };
}

async function batch<T>(count: number, job: (i: number) => Promise<T>) {
  const result: T[] = [];
  for (let i = 0; i < count; i += 5)
    result.push(
      ...(await Promise.all(Array.from({ length: Math.min(count - i, 5) }, (_, j) => job(i + j)))),
    );
  return result;
}

// Opt in only. A fresh, disposable local database is required for every sample.
it.skipIf(!process.env.CAREER_LOAD_PAIRS)(
  'measures simultaneous ranked career duels',
  async () => {
    expect([1, 10, 50, 100]).toContain(pairs);
    expect([0, 4000]).toContain(spread);
    const { databaseUrl, redisUrl } = getTestUrls();
    const db = new URL(databaseUrl);
    const cache = new URL(redisUrl);
    for (const url of [db, cache]) {
      expect(url.hostname).toBe('127.0.0.1');
      expect(url.search).toBe('');
      expect(url.hash).toBe('');
    }
    expect(db.pathname).toMatch(/^\/uh_career_load_[a-z0-9_]+$/);
    expect(cache.pathname).toBe('/15');
    const pool = createTestPool();
    try {
      expect((await pool.query("select 1 from pg_tables where schemaname='public'")).rowCount).toBe(
        0,
      );
      await applyMigrations(
        pool,
        fileURLToPath(new URL('../../../db/migrations/', import.meta.url)),
      );
      // Audit committed worker batches without adding a write to the shot transaction.
      await pool.query(`
      create unlogged table load_processed (user_id uuid, match_id uuid, payload jsonb);
      create function load_record_progress() returns trigger language plpgsql as $$
        begin
          insert into load_processed values (old.user_id,old.match_id,old.payload);
          return old;
        end; $$;
      create trigger load_progress after delete on duel_shot_progress
        for each row execute function load_record_progress();
    `);
    } finally {
      await pool.end();
    }

    const accessSecret = randomUUID(),
      refreshSecret = randomUUID();
    const jwt = createJwt({ accessSecret, refreshSecret });
    const app = await buildApp({
      config: loadConfig({
        DEPLOYMENT_ENV: 'dev',
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET: accessSecret,
        REFRESH_SECRET: refreshSecret,
        TELEGRAM_BOT_TOKEN: 'test-bot-token',
        DAILY_SEED_SECRET: randomUUID(),
      }),
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
    const pg = app.pg;
    let stopWorker: (() => Promise<void>) | undefined;
    const samples = new Map<string, number[]>();
    const errors: Record<string, number> = {};
    const record = (key: string, value: number) => {
      if (!samples.has(key)) samples.set(key, []);
      samples.get(key)!.push(value);
    };
    async function request(label: string, token: string, path: string, payload?: object) {
      const start = now();
      const response = await app.inject({
        method: payload ? 'POST' : 'GET',
        url: base + path,
        headers: { authorization: 'Bearer ' + token },
        ...(payload ? { payload } : {}),
      });
      const data = response.json();
      record(label, now() - start);
      if (response.statusCode !== 200) {
        const key = [label, response.statusCode, data.error?.code].join('/');
        errors[key] = (errors[key] ?? 0) + 1;
        throw new Error(key + ' ' + data.error?.message);
      }
      return data;
    }

    try {
      await app.ready();
      await pg.query(
        "update game_settings set value='false'::jsonb where key='tournaments.enabled'",
      );
      const config = initialEconomy();
      await pg.query(
        `with fund as (insert into duel_fund_version(effective_month, rules)
      values('2000-01',$1) returning version)
      insert into career_economy_revision(config,checked_at,published_at,effective_month,fund_version)
      select $2,now(),now(),'2000-01',version from fund`,
        [config.funds, config],
      );
      await pg.query("update amateur_duel_template set is_active=false where duel_kind='classic'");
      const template = (
        await pg.query(
          `insert into amateur_duel_template
      (title,description,starts_at,ends_at,duel_kind,total_periods,shots_per_period,period_duration_ms,
       break_duration_ms,goalie_id,period_speed_presets,stake_amount,entry_fee_amount,ranked_enabled,period_rules)
      values ('Load test','',now()-interval '1 hour',now()+interval '1 day','classic',1,$1,180000,
        0,'rookie',$2,0,0,true,$3) returning id`,
          [
            quota,
            JSON.stringify([
              {
                periodNumber: 1,
                goalFrequency: 0.55,
                goalieFrequency: 0.65,
                shooterFrequency: 0.8,
                puckSpeedPerMs: 1.3,
              },
            ]),
            JSON.stringify([
              { periodNumber: 1, mode: 'quota', shotsLimit: quota, durationMs: 180000 },
            ]),
          ],
        )
      ).rows[0].id;

      const players = await batch(pairs * 2, async (i) => {
        const { id } = await findOrCreateTelegramUser(pg, {
          providerUid: 'load-' + i,
          displayName: 'Load ' + i,
          timezone: 'Europe/Moscow',
        });
        const client = await pg.connect();
        try {
          await client.query(
            'update users set level=2,daily_goals_total=100,amateur_onboarding_completed=true where id=$1',
            [id],
          );
          await client.query('insert into amateur_career(user_id,version) values ($1,1)', [id]);
          await createCareerGoalie(client, id);
          const stock = await client.query(
            `insert into user_inventory_instance(user_id,inventory_item_id,charges_available,resource_capacity)
          select $1,id,100,100 from admin_inventory_items where item_kind in ('stick','goalie_protection')
          and rarity='common' and deleted_at is null returning id,inventory_item_id`,
            [id],
          );
          expect(stock.rowCount).toBe(2);
          const gear = (
            await client.query(
              `select i.item_kind, a.id from user_inventory_instance a
          join admin_inventory_items i on i.id=a.inventory_item_id where a.user_id=$1`,
              [id],
            )
          ).rows;
          const byKind = Object.fromEntries(gear.map((row) => [row.item_kind, row.id]));
          const loadout = {
            stick: byKind.stick,
            preferences: { goalie_protection: byKind.goalie_protection },
          };
          return { id, token: await jwt.issueAccessToken({ sub: id }), loadout, path: '' };
        } finally {
          client.release();
        }
      });
      await batch(pairs, async (i) => {
        const a = players[2 * i]!,
          b = players[2 * i + 1]!;
        const challenge = await request('challenge', a.token, 'challenge', {
          template_id: template,
          opponent_user_id: b.id,
        });
        a.path = b.path = 'matches/' + challenge.match.id;
        await request('accept', b.token, b.path + '/accept', {});
      });

      // Test mode normally disables the deferred progress worker.
      stopWorker = startDuelShotProgressWorker(app);
      console.log('PREPARED', pairs, spread);
      for (const phase of ['vs', 'ready'] as const) {
        const sql = pairs === 1 && spread === 0 ? vi.spyOn(postgres.Client.prototype, 'query') : undefined;
        let peakQueue = 0;
        const watch = setInterval(() => {
          peakQueue = Math.max(peakQueue, pg.waitingCount);
        }, 10);
        try {
          await Promise.all(
            players.map(async (p, i) => {
              if (spread) await sleep((i * spread) / players.length);
              if (phase === 'vs') await request(phase, p.token, p.path);
              else await request(phase, p.token, p.path + '/ready', { loadout: p.loadout });
            }),
          );
        } finally {
          clearInterval(watch);
          if (sql) {
            // Profile the single-pair run only. Spying would distort burst timings.
            const calls = sql.mock.calls.length;
            sql.mockRestore();
            console.log('SQL', phase, calls);
            expect.soft(calls, phase).toBeLessThanOrEqual(phase === 'vs' ? 50 : 90);
          }
        }
        console.log('PEAK', phase, peakQueue);
      }
      const lag = monitorEventLoopDelay({ resolution: 10 });
      const waiting: number[] = [];
      let maxBusy = 0,
        skippedPolls = 0,
        mismatches = 0;
      const start = now();
      const util = performance.eventLoopUtilization();
      lag.enable();
      const sampler = setInterval(() => {
        waiting.push(pg.waitingCount);
        maxBusy = Math.max(maxBusy, pg.totalCount - pg.idleCount);
      }, 20);
      const jobs = await Promise.allSettled(
        players.map(async (p, i) => {
          await until(start + (Math.floor(i / 2) * 4000) / pairs + (i % 2) * 120);
          const { match: m } = await request('start', p.token, p.path + '/period/start', {});
          const attack: ClassicTeam = m.me.classic,
            defense: ClassicTeam = m.opponent.classic;
          const periodStart = Date.parse(m.period_started_at);
          expect(Number.isFinite(periodStart)).toBe(true);
          const first = now() + 500 + ((i * 137) % 700);
          let inflight: Promise<void> | undefined;
          let pollError: unknown;
          const timer = setInterval(() => {
            if (inflight) {
              skippedPolls++;
              return;
            }
            inflight = request('poll', p.token, p.path)
              .then(() => {})
              .catch((e) => {
                pollError = e;
              })
              .finally(() => {
                inflight = undefined;
              });
          }, poll);
          let flight = 0;
          try {
            for (let index = 1; index <= quota; index++) {
              const due = first + (index - 1) * cadence;
              await until(due);
              let wall, scene, shooter;
              do {
                wall = Date.now() - periodStart;
                scene = wall - (index - 1) * attack.resultMs;
                shooter = Math.floor(scene - flight);
                if (shooter >= 0 && classicMotion(attack, shooter).canShoot) break;
                await sleep(50);
              } while (now() - start < 90000);
              record('scheduleLag', Math.max(0, now() - due));
              const predicted = classicShot({
                attack,
                defense,
                aim: m.stick_effects.aim,
                adaptiveGap: m.stick_effects.adaptiveGap,
                sceneMs: scene,
                shooterMs: shooter,
                seed: deriveShotSeed(m.match_seed, 1, index),
                index,
                offsets: getSessionPhaseOffsets(m.match_seed),
              });
              const res = await request(
                index === quota ? 'lastShot' : 'shot',
                p.token,
                p.path + '/shot',
                {
                  shot_index: index,
                  input: { tapTime: scene, periodTapTime: wall, shooterTapTime: shooter },
                  claimed_result: predicted.result.type,
                },
              );
              if (res.server_result !== predicted.result.type) mismatches++;
              flight = scene - shooter + predicted.flightMs;
            }
          } finally {
            clearInterval(timer);
            await inflight;
          }
          if (pollError) throw pollError;
        }),
      );
      clearInterval(sampler);
      lag.disable();
      const ended = now();
      const elapsed = ended - start;
      const utilization = performance.eventLoopUtilization(util).utilization;
      const failures = jobs.filter((j) => j.status === 'rejected');
      console.log(
        'PLAY',
        JSON.stringify({
          pairs,
          spread,
          elapsedMs: Math.round(elapsed),
          maxBusy,
          queue: { p95: summary(waiting).p95, max: summary(waiting).max },
          lagP95ms: Math.round(lag.percentile(95) / 1e6),
          utilization: utilization.toFixed(3),
          skippedPolls,
          mismatches,
          errors,
          failures: failures.length,
          timings: Object.fromEntries([...samples].map(([key, v]) => [key, summary(v)])),
        }),
      );
      if (failures[0]) throw failures[0].reason;
      expect(mismatches).toBe(0);
      await Promise.all(
        players.map(async (p) => {
          const { match } = await request('result', p.token, p.path);
          expect(match.status).toBe('settled');
          expect([match.me.shots_taken, match.opponent.shots_taken]).toEqual([quota, quota]);
        }),
      );
      const ratings = await Promise.all(
        players.map((p, i) =>
          request('rating', p.token, 'rating?scope=' + (i % 2 ? 'classic' : 'overall')),
        ),
      );
      for (const result of ratings) {
        expect(result.rating.length).toBe(players.length);
        expect(result.me_rank).toBeGreaterThan(0);
        expect(result.fund.matches).toBe(pairs);
      }
      const backlog = async () =>
        Number((await pg.query('select count(*) n from duel_shot_progress')).rows[0].n);
      const queued = await backlog();
      while (await backlog()) {
        if (now() - ended > 60000) throw new Error('Duel progress still pending after 60s');
        await sleep(200);
      }
      const drainedMs = Math.round(now() - ended);
      const checks = await pg.query(
        `select
      (select count(*)::int from amateur_duel_match where ranked and status='settled') matches,
      (select count(*)::int from shot_session where mode='amateur_duel') shots,
      (select count(*)::int from load_processed) processed,
      (select count(*)::int from amateur_duel_participant p
        join users u on u.id=p.user_id
        join user_achievement_stages goals on goals.user_id=p.user_id
          and goals.achievement_id='career-goals' and goals.stage_number=1
        join user_achievement_stages streak on streak.user_id=p.user_id
          and streak.achievement_id='career-streak' and streak.stage_number=1
        where u.lifetime_shots_total=p.shots_taken and u.lifetime_goals_total=p.goals
          and coalesce((goals.progress->>'total')::int,0)=p.goals and (streak.progress->>'days')::int >= 1) careers,
      (select count(*)::int from (
        select user_id,match_id from load_processed group by user_id,match_id
        having count(*)=$1 and count(distinct payload->>'lifetimeShots')=$1
      ) per_player) batches,
      (select count(*)::int from amateur_career_event where source='duel' and result ? 'gainedUnits' and (activity->>'shots')::int=$1 and (activity->>'faced')::int=$1) receipts,
      (select count(*)::int from user_inventory_instance where charges_available=100-$1 and career_debt=0) gear,
      (select count(*)::int from amateur_duel_rating_match r join amateur_duel_participant p using(match_id,user_id)
        where r.goals_for=p.goals and r.wins+r.losses+r.draws=1) ratings`,
        [quota],
      );
      console.log(
        'AUDIT',
        JSON.stringify({
          pairs,
          queued,
          drainedMs,
          ...checks.rows[0],
          result: summary(samples.get('result')!),
          rating: summary(samples.get('rating')!),
        }),
      );
      expect(checks.rows[0]).toEqual({
        matches: pairs,
        shots: quota * players.length,
        processed: quota * players.length,
        careers: players.length,
        batches: players.length,
        receipts: players.length,
        gear: players.length * 2,
        ratings: players.length,
      });
    } finally {
      await stopWorker?.();
      await app.close();
    }
  },
  300000,
);
