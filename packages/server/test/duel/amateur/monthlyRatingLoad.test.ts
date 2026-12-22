import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { it } from 'vitest';
import { applyMigrations } from '../../../src/db/migrations.js';
import {
  announcedFunds,
  defaultFunds,
  forecast,
  matchesPlayed,
  places,
  previewTables,
  scopes,
} from '../../../src/duel/amateur/funds.js';
import { reconcileCompletedMonthlyRating } from '../../../src/duel/amateur/monthlyRewards.js';
import { nextRatingMonthBoundary } from '../../../src/duel/amateur/ratingLock.js';
import { createTestPool, getTestUrls } from '../../helpers/testDb.js';

const rules = defaultFunds();
const scenarios = [
  ['2025-09', 20, 40],
  ['2025-10', 200, 40],
  ['2025-11', 200, 130],
  ['2025-12', 1000, 40],
] as const;

// Each round pairs both halves of the field with a rotating opponent.
// Keep every prior month in the same database. No identities or sessions are needed.
async function seed(pool: Pool, season: string, ids: string[], rounds: number) {
  const half = ids.length / 2;
  const start = Date.parse(season + '-01T10:00:00+03:00');
  const games = [];
  for (let r = 0; r < rounds; r++) {
    const at = new Date(start + Math.floor(r / 5) * 86400000 + (r % 5) * 3600000);
    for (let i = 0; i < half; i++) {
      const outcome = (i * 37 + r * 11 + Math.floor(r / 6)) % 17;
      const a = ids[i]!,
        b = ids[half + ((i + r) % half)]!;
      games.push({
        a,
        b,
        at,
        kind: scopes[1 + (r % 6)],
        winner: outcome === 0 ? null : outcome < 9 ? a : b,
      });
    }
  }
  await pool.query(
    `
    insert into amateur_duel_match(challenger_user_id,opponent_user_id,status,season_key,
      rules_snapshot,match_seed,starts_at,ends_at,game_core_version,duel_kind,winner_user_id,
      outcome,settled_reason,settled_at)
    select a,b,'settled',$1,'{}','sample',at,at+interval '3 minutes',1,kind,winner,
      case when winner=a then 'challenger_win' when winner=b then 'opponent_win' else 'draw' end,
      'completed',at+interval '3 minutes'
    from jsonb_to_recordset($2::jsonb) g(a uuid,b uuid,at timestamptz,kind text,winner uuid)`,
    [season, JSON.stringify(games)],
  );
  await pool.query(
    `
    insert into amateur_duel_participant(match_id,user_id,side,state,shots_taken,goals,result_points)
    select m.id,p.id,p.side,'completed',60,30+(m.winner_user_id is not distinct from p.id)::int,
      case when m.winner_user_id=p.id then 3 when m.winner_user_id is null then 1 else 0 end
    from amateur_duel_match m cross join lateral
      (values(m.challenger_user_id,'challenger'),(m.opponent_user_id,'opponent')) p(id,side)
    where season_key=$1`,
    [season],
  );
  const entries = await pool.query(
    `
    insert into amateur_duel_rating_match(match_id,user_id,season_key,points,wins,draws,losses,
      goals_for,goals_against,active_duration_seconds)
    select match_id,user_id,season_key,result_points,(result_points=3)::int,
      (result_points=1)::int,(result_points=0)::int,goals,30+(result_points=0)::int,180
    from amateur_duel_participant p join amateur_duel_match m on m.id=p.match_id
    where m.season_key=$1`,
    [season],
  );
  assert.equal(entries.rowCount, 2 * games.length);
  await pool.query(
    'analyze amateur_duel_match; analyze amateur_duel_participant; analyze amateur_duel_rating_match',
  );
  return games.length;
}

async function balances(pool: Pool, ids: string[]) {
  const { rows } = await pool.query<{
    id: string;
    stars: number;
    coins: number;
    experience: number;
    tokens: number;
  }>(
    `
    select u.id,u.xp stars,u.experience,coalesce(c.balance,0)::int coins,coalesce(t.balance,0)::int tokens
    from users u left join user_currency_account c on c.user_id=u.id
    left join user_reward_token_account t on t.user_id=u.id where u.id=any($1::uuid[])`,
    [ids],
  );
  assert.equal(rows.length, ids.length);
  return new Map(rows.map((row) => [row.id, row]));
}

async function checkMonth(pool: Pool, season: string, ids: string[], rounds: number) {
  const count = await seed(pool, season, ids, rounds);
  const startBalances = await balances(pool, ids);
  const fund = await announcedFunds(pool, season);
  assert.deepEqual(fund?.rules, rules);
  const started = performance.now();
  const live = await previewTables(pool, season, false);
  const initialMs = Math.round(performance.now() - started);
  assert.equal(matchesPlayed(live.get('overall')!), count);
  assert.equal(
    scopes.slice(1).reduce((sum, key) => sum + matchesPlayed(live.get(key)!), 0),
    count,
  );
  for (const scope of scopes) {
    const rows = live.get(scope)!;
    assert.equal(rows.length, ids.length);
    for (const row of rows) {
      assert(scope === 'overall' ? row.matches_played === rounds : row.matches_played <= 26);
      assert.equal(row.points, row.wins * 3 + row.draws);
    }
  }
  const projections = ids.map((id) => forecast(live, rules, 'overall', id, false));
  const reads = await Promise.all(
    ids.slice(0, 20).map(async (id, i) => {
      const start = performance.now();
      const tables = await previewTables(pool, season, false);
      const result = forecast(tables, rules, scopes[i % scopes.length]!, id, false);
      const elapsed = performance.now() - start;
      assert.deepEqual(result.total, projections[i]!.total);
      assert(tables === live, 'Immediate repeat should reuse the cached standings');
      return elapsed;
    }),
  );
  const close = () => reconcileCompletedMonthlyRating(pool, nextRatingMonthBoundary(season));
  const before = performance.now();
  await Promise.all([close(), close()]);
  const closeMs = Math.round(performance.now() - before);
  await close();
  const archiveStart = performance.now();
  const archive = await previewTables(pool, season, true);
  const archiveMs = Math.round(performance.now() - archiveStart);
  for (const scope of scopes) {
    const final = archive.get(scope)!;
    assert.equal(final.length, ids.length);
    for (const [index, row] of live.get(scope)!.entries()) {
      const paid = final[index]!;
      assert.equal(paid.user_id, row.user_id);
      assert.equal(paid.place, row.place);
      assert.equal(paid.points, row.points);
      assert.equal(paid.matches_played, row.matches_played);
    }
  }
  const endBalances = await balances(pool, ids);
  const payouts = projections.reduce((sum, p) => sum + p.personal.length, 0);
  assert.equal(payouts, places('overall', ids.length) + 18);
  const ledger = await pool.query(
    `
    select user_id,metadata->>'scope' as scope,available_delta::int as coins,
      (metadata->>'stars')::int as stars,(metadata->>'tokens')::int as tokens,
      (metadata->>'experience')::int as experience
    from currency_ledger where reason='monthly_duel_rating_reward' and metadata->>'season_key'=$1`,
    [season],
  );
  assert.equal(ledger.rowCount, payouts);
  const expected = new Map(
    projections.flatMap((p, i) =>
      p.personal.map((a) => [ids[i] + '/' + a.scope, a.value] as const),
    ),
  );
  for (const { user_id, scope, ...reward } of ledger.rows) {
    const key = String(user_id) + '/' + String(scope);
    assert.deepEqual(reward, expected.get(key));
    assert(expected.delete(key));
  }
  assert.equal(expected.size, 0);
  for (const [i, id] of ids.entries()) {
    const prior = startBalances.get(id)!,
      after = endBalances.get(id)!;
    const projected = projections[i]!;
    const frozen = forecast(archive, rules, 'overall', id, true);
    assert.deepEqual(frozen.total, projected.total);
    for (const key of ['coins', 'stars', 'experience', 'tokens'] as const)
      assert.equal(after[key] - prior[key], projected.total[key]);
  }
  console.log(
    'RATINGLOAD',
    JSON.stringify({
      season,
      count,
      players: ids.length,
      rounds,
      payouts,
      recipients: projections.filter((p) => p.personal.length > 0).length,
      initialMs,
      warmP95Ms: Math.round(reads.sort((a, b) => a - b)[18]!),
      closeMs,
      archiveMs,
    }),
  );
}

it.runIf(process.env.CAREER_RATING_LOAD === '1')(
  'reconciles all seven tables with concurrent monthly payouts under load',
  async () => {
    const { databaseUrl } = getTestUrls();
    const db = new URL(databaseUrl);
    assert.equal(db.hostname, '127.0.0.1');
    assert(!db.search && !db.hash);
    assert.match(db.pathname, /^\/uh_career_load_[a-z0-9_]+$/);
    const pool = createTestPool();
    try {
      assert.equal(
        (await pool.query("select 1 from pg_tables where schemaname='public'")).rowCount,
        0,
      );
      await applyMigrations(
        pool,
        fileURLToPath(new URL('../../../db/migrations/', import.meta.url)),
      );
      const ids = Array.from({ length: 1000 }, () => randomUUID());
      await pool.query(
        `insert into users(id,display_name,timezone)
      select id,'Sample '||n,'UTC' from unnest($1::uuid[]) with ordinality u(id,n)`,
        [ids],
      );
      await pool.query(
        "insert into duel_fund_version(effective_month,rules) values ('2025-09',$1)",
        [rules],
      );
      for (const [season, players, rounds] of scenarios)
        await checkMonth(pool, season, ids.slice(0, players), rounds);
    } finally {
      await pool.end();
    }
  },
  180000,
);
