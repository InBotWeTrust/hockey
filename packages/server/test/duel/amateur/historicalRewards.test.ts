import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config.js';
import { createJwt } from '../../../src/auth/jwt.js';
import { applyMigrations } from '../../../src/db/migrations.js';
import { applyMigrationsThrough } from '../../helpers/migrations.js';
import { makeRulesSnapshot } from '../../../src/duel/amateur/routes.js';
import { getGameSettings } from '../../../src/duel/gameSettings.js';
import {
  createTestPool,
  getTestUrls,
  hasIntegrationEnv,
  resetDatabase,
} from '../../helpers/testDb.js';

const migrations = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../db/migrations',
);
const userId = '00000000-0000-4000-8000-000000000901';
const opponentId = '00000000-0000-4000-8000-000000000902';
const secret = 'historical-rewards-test-secret';

describe.skipIf(!hasIntegrationEnv)('historical duel reward API compatibility', () => {
  let previous: string;
  let app: FastifyInstance;
  let headers: { authorization: string };
  beforeAll(async () => {
    previous = await fs.mkdtemp(path.join(os.tmpdir(), 'hockey-residual-pre121-'));
    const files = (await fs.readdir(migrations)).filter(
      (name) => name.endsWith('.sql') && name < '121_',
    );
    await Promise.all(
      files.map((name) => fs.copyFile(path.join(migrations, name), path.join(previous, name))),
    );
  });
  beforeEach(async () => {
    const pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, previous);
    // Current gameplay-lock readers require this additive relation. It is empty
    // and does not migrate or normalize the historical reward snapshots below.
    await pool.query(
      await fs.readFile(path.join(migrations, '177_playoff_pair_day_schedule.sql'), 'utf8'),
    );
    // Current snapshot readers need additive fight clocks and tables, while
    // the migration under test must retain all historical reward values.
    for (const name of ['183_ordinary_duel_fight_clocks.sql', '184_ordinary_duel_fights.sql']) {
      await pool.query(await fs.readFile(path.join(migrations, name), 'utf8'));
    }
    // Match readers also select the nullable rating. Old snapshots keep a null aim.
    await pool.query(await fs.readFile(path.join(migrations, '302_match_aim.sql'), 'utf8'));
    // Current appearance readers require empty cosmetic relations. Reuse only
    // migration 275's schema: its catalog seed expects fifty later city games
    // that deliberately do not exist in this pre-121 fixture.
    const cosmetics = await fs.readFile(path.join(migrations, '275_shop_cosmetics.sql'), 'utf8');
    const seedStart = cosmetics.search(/^\s*insert\s+into\s+cosmetic_product\b/im);
    if (seedStart < 0) throw new Error('Cosmetic migration catalog boundary is missing');
    await pool.query(cosmetics.slice(0, seedStart));
    // Current readers select these additive format fields; leave historical
    // rules, rewards and balances untouched for the migration-121 assertions.
    await pool.query(`alter table amateur_duel_template
      add column marathon_window_ms integer not null default 7000,
      add column sniper_scoring_rules jsonb,
      add column marathon_speed_stages jsonb`);
    await pool.query(`alter table amateur_duel_participant
      add column sniper_points integer not null default 0,
      add column career_plan jsonb,
      add column tournament_keeper jsonb,
      add column fight_aid_until timestamptz,
      add column result_paused_ms integer not null default 0,
      add column result_pause_starts_at timestamptz,
      add column result_pause_ends_at timestamptz`);
    // The background reconciliation scan expects an empty fight index in this fixture.
    await pool.query('create table bar_oleg_fights (id uuid primary key, user_id uuid, status text)');
    // Access checks only need an empty career lookup for these legacy players.
    await pool.query('create table amateur_career (user_id uuid primary key, goalie_id uuid)');
    await pool.query('alter table users add column daily_goals_total integer not null default 0, add column amateur_access_preserved boolean not null default true');
    await pool.end();
    const { databaseUrl, redisUrl } = getTestUrls();
    app = await buildApp({
      config: loadConfig({
        DEPLOYMENT_ENV: 'dev',
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: databaseUrl,
        REDIS_URL: redisUrl,
        JWT_SECRET: secret,
        REFRESH_SECRET: secret,
        TELEGRAM_BOT_TOKEN: 'test-token',
        DAILY_SEED_SECRET: secret,
      }),
      pushSchedulerEnabled: false,
      pushWorkerEnabled: false,
    });
    await app.pg.query(
      "insert into users(id,display_name,timezone,level,role) values($1,'Historical admin','Europe/Moscow',2,'admin'),($2,'Opponent','Europe/Moscow',2,'player')",
      [userId, opponentId],
    );
    headers = {
      authorization: `Bearer ${await createJwt({ accessSecret: secret, refreshSecret: secret }).issueAccessToken({ sub: userId })}`,
    };
  });
  afterEach(async () => {
    await app.close();
  });
  afterAll(async () => {
    await fs.rm(previous, { recursive: true, force: true });
  });

  it.each(['settled-materialized', 'settled-legacy-venue', 'active'] as const)(
    'preserves and exposes oversized %s snapshots after migration 121',
    async (scenario) => {
      await app.pg.query('update amateur_duel_template set is_active=false');
      const template = await app.pg.query<{
        id: string;
      }>(`insert into amateur_duel_template(title,starts_at,ends_at,total_periods,period_speed_presets)
      values('Historical rules','2026-01-01','2100-01-01',1,'[{"periodNumber":1,"goalFrequency":0.55,"goalieFrequency":0.65,"shooterFrequency":0.8,"puckSpeedPerMs":1.3}]') returning id`);
      const templateId = template.rows[0]!.id;
      // The current challenge route requires post-121 admission tables. Seed the
      // pre-121 fixture directly so this test stays focused on migration 121.
      const templateRow = (
        await app.pg.query('select * from amateur_duel_template where id=$1', [templateId])
      ).rows[0];
      const rules = makeRulesSnapshot(templateRow, await getGameSettings(app.pg));
      const seeded = await app.pg.query<{ id: string }>(
        `insert into amateur_duel_match
         (template_id, challenger_user_id, opponent_user_id, status, season_key,
          rules_snapshot, reward_rules, match_seed, starts_at, ends_at, game_core_version)
         values ($1,$2,$3,'invited','2026-08',$4,$5,'history',now(),now() + interval '1 hour',1)
         returning id`,
        [templateId, userId, opponentId, rules, rules.rewardRules],
      );
      const matchId = seeded.rows[0]!.id;
      await app.pg.query(
        `insert into amateur_duel_participant (match_id, user_id, side, state)
         values ($1,$2,'challenger','loadout_pending'),($1,$3,'opponent','invited')`,
        [matchId, userId, opponentId],
      );
      const historical = {
        ...rules.rewardRules,
        equalWin: { coins: 2147483648, stars: 0, tokens: 0 },
      };
      await app.pg.query(
        'update amateur_duel_template set reward_rules=$2,is_active=false where id=$1',
        [templateId, historical],
      );
      await app.pg.query(
        `update amateur_duel_match set status=$2,reward_rules=$3,rules_snapshot=jsonb_set(rules_snapshot,'{rewardRules}',$3),
      starts_at='2026-08-31T19:00:00Z',ends_at='2026-08-31T20:00:00Z',season_key='2026-08',settled_at=case when $2='settled' then now() else null end,
      arena_snapshot=case when $4 then null else arena_snapshot end,
      arena_theme_id=case when $4 then null else arena_theme_id end,
      venue_policy=case when $4 then null else venue_policy end where id=$1`,
        [
          matchId,
          scenario === 'active' ? 'active' : 'settled',
          historical,
          scenario === 'settled-legacy-venue',
        ],
      );
      await app.pg.query(
        "update amateur_duel_participant set state='completed',current_period=1,shots_taken=1,goals=case when user_id=$2 then 1 else 0 end,completed_at='2026-08-31T19:59:00Z' where match_id=$1",
        [matchId, userId],
      );
      const readState = async () => ({
        matches: (await app.pg.query('select * from amateur_duel_match order by id')).rows,
        participants: (
          await app.pg.query('select * from amateur_duel_participant order by user_id')
        ).rows,
        balances: (await app.pg.query('select * from user_currency_account order by user_id')).rows,
        ledger: (await app.pg.query('select * from currency_ledger order by id')).rows,
        stars: (await app.pg.query('select id,xp from users order by id')).rows,
      });
      const before = await readState();
      expect(
        (await applyMigrationsThrough(app.pg, migrations, '121_duel_reward_storage_limits.sql'))
          .applied,
      ).toEqual(['121_duel_reward_storage_limits.sql']);
      const catalog = await app.inject({ method: 'GET', url: '/admin/duel-templates', headers });
      expect(catalog.statusCode).toBe(200);
      expect(
        catalog.json().templates.find((row: { id: string }) => row.id === templateId).rewardRules,
      ).toEqual(historical);
      expect(catalog.json().rewardAmountLimit).toBe(2147483647);
      for (const url of scenario === 'active' ? [] : ['/duel/amateur/history']) {
        const response = await app.inject({ method: 'GET', url, headers });
        expect(response.statusCode).toBe(200);
        expect(
          response.json().matches.find((row: { id: string }) => row.id === matchId).rules
            .rewardRules,
        ).toEqual(historical);
      }
      const detail = await app.inject({
        method: 'GET',
        url: `/duel/amateur/matches/${matchId}`,
        headers,
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json().match.rules.rewardRules).toEqual(historical);
      expect(detail.json().match.me.uniform_sprites).toBeNull();
      expect(detail.json().match.opponent.uniform_sprites).toBeNull();
      if (scenario === 'active') {
        for (let retry = 0; retry < 2; retry += 1) {
          const settled = await app.inject({
            method: 'POST',
            url: `/duel/amateur/matches/${matchId}/settle`,
            headers,
          });
          expect(settled.statusCode).toBe(409);
          expect(settled.json()).toMatchObject({
            error: { code: 'reward_configuration_capacity' },
          });
        }
      }
      expect(await readState()).toEqual(before);
      const rejected = await app.inject({
        method: 'PATCH',
        url: `/admin/duel-templates/${templateId}`,
        headers,
        payload: { rewardRules: historical },
      });
      expect(rejected.statusCode).toBe(400);
      const newUnsafe = await app.inject({
        method: 'POST',
        url: '/admin/duel-templates',
        headers,
        payload: {
          title: 'Reject new oversized configuration',
          isActive: false,
          startsAt: '2026-01-01T00:00:00Z',
          endsAt: '2100-01-01T00:00:00Z',
          totalPeriods: 1,
          periodSpeedPresets: rules.periodSpeedPresets,
          rewardRules: historical,
        },
      });
      expect(newUnsafe.statusCode).toBe(400);
      const corrected = await app.inject({
        method: 'PATCH',
        url: `/admin/duel-templates/${templateId}`,
        headers,
        payload: { rewardRules: { ...historical, equalWin: { coins: 777, stars: 0, tokens: 0 } } },
      });
      expect(corrected.statusCode).toBe(200);
      expect(corrected.json().template.rewardRules.equalWin.coins).toBe(777);
      expect(await readState()).toEqual(before);
    },
  );
});
