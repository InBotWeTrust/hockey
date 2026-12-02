import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { observeAchievementStage } from '../../src/achievements/stageProgress.js';
import { claimCurrentAchievementStage } from '../../src/achievements/claimStage.js';
import { reconcileAchievementStages } from '../../src/ops/achievementStageReconciliation.js';
describe.skipIf(!hasIntegrationEnv)('stage reward correction with immutable evidence', () => {
  let pool: Pool;
  const base = new Date('2027-01-02T00:00:00Z');
  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, fileURLToPath(new URL('../../db/migrations', import.meta.url)));
  }, 60000);
  afterAll(async () => {
    await pool?.end();
  });
  async function seed() {
    const user = randomUUID(),
      source = randomUUID();
    await pool.query(
      "insert into users(id,display_name,timezone,level,amateur_onboarding_completed) values($1,'Reversal test','UTC',2,true)",
      [user],
    );
    await pool.query(
      "insert into bar_game_matches(id,kind,player_a,character,data,created_at) values($1,'billiards',$2,'veronika','{}',$3)",
      [source, user, base],
    );
    await pool.query(
      'insert into bar_achievement_events(user_id,event_key,occurred_at) values($1,$2,$3)',
      [user, `feat:${source}:1`, base],
    );
    await observeAchievementStage(pool, user, 'bar-11-character', {
      eventKey: `original:${source}`,
      occurredAt: base,
      progress: { total: 4 },
    });
    for (let n = 1; n <= 4; n++) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        if (n > 1)
          await c.query(
            "update user_achievement_stages set progress='{\"total\":4}',completed_at=opened_at where user_id=$1 and achievement_id='bar-11-character' and stage_number=$2",
            [user, n],
          );
        await claimCurrentAchievementStage(
          c,
          user,
          'bar-11-character',
          new Date(base.getTime() + n * 1000),
        );
        await c.query('commit');
      } catch (e) {
        await c.query('rollback');
        throw e;
      } finally {
        c.release();
      }
    }
    return user;
  }
  it('dry-runs without changes, requires the hash and backup, reverses only excess rewards, and applies once', async () => {
    const user = await seed(),
      runId = randomUUID();
    const before = (await pool.query('select xp,experience from users where id=$1', [user]))
      .rows[0];
    const dry = await reconcileAchievementStages(pool, { mode: 'dry-run', runId });
    expect(dry.report).toMatchObject({ users: 1, chains: 1, removedClaims: 3 });
    expect(
      (await pool.query('select xp,experience from users where id=$1', [user])).rows[0],
    ).toEqual(before);
    expect(
      (await pool.query('select count(*)::int as n from achievement_stage_reconciliation')).rows[0]
        .n,
    ).toBe(0);
    const hash = (dry.report as { hash: string }).hash;
    await expect(
      reconcileAchievementStages(pool, { mode: 'apply', runId, expectedHash: hash }),
    ).rejects.toThrow('verified backup');
    await reconcileAchievementStages(pool, {
      mode: 'apply',
      runId,
      expectedHash: hash,
      backupMarker: 'local-test-backup',
    });
    expect(
      (await pool.query('select xp,experience from users where id=$1', [user])).rows[0],
    ).toEqual({ xp: 3, experience: 3 });
    expect(
      (
        await pool.query(
          "select stage_number,claimed_at is not null as claimed,completed_at is not null as completed from user_achievement_stages where user_id=$1 and achievement_id='bar-11-character' order by stage_number",
          [user],
        )
      ).rows,
    ).toEqual([
      { stage_number: 1, claimed: true, completed: true },
      { stage_number: 2, claimed: false, completed: false },
    ]);
    expect(
      (
        await pool.query(
          "select count(*)::int as n from currency_ledger where user_id=$1 and metadata->>'source'='achievement_stage_reversal'",
          [user],
        )
      ).rows[0].n,
    ).toBe(1);
    const repeat = await reconcileAchievementStages(pool, {
      mode: 'apply',
      runId,
      expectedHash: hash,
      backupMarker: 'local-test-backup',
    });
    expect(repeat.alreadyApplied).toBe(true);
    expect((await pool.query('select xp from users where id=$1', [user])).rows[0].xp).toBe(3);
  });
  it('preserves legitimate carry-forward stages for continuous bar and duel streaks', async () => {
    const user = randomUUID();
    await pool.query(
      "insert into users(id,display_name,timezone,level,amateur_onboarding_completed) values($1,'Continuous test','UTC',2,true)",
      [user],
    );
    for (const id of ['bar-2-character', 'duel-format-express-streak', 'hunter-streak']) {
      await observeAchievementStage(pool, user, id, {
        eventKey: 'earned-streak',
        occurredAt: base,
        progress: { total: 50, wins: 50 },
      });
      if (id.startsWith('bar-'))
        await pool.query(
          'insert into bar_achievement_totals(user_id,achievement_id,value,updated_at) values($1,$2,50,$3)',
          [user, id, base],
        );
      if (id.startsWith('duel-format-'))
        await pool.query(
          'insert into duel_format_achievement_totals(user_id,achievement_id,value,updated_at) values($1,$2,50,$3)',
          [user, id, base],
        );
      const c = await pool.connect();
      try {
        await c.query('begin');
        await claimCurrentAchievementStage(c, user, id, new Date(base.getTime() + 1000));
        await c.query('commit');
      } catch (e) {
        await c.query('rollback');
        throw e;
      } finally {
        c.release();
      }
      expect(
        (
          await pool.query(
            'select completed_at=opened_at as instant from user_achievement_stages where user_id=$1 and achievement_id=$2 and stage_number=2',
            [user, id],
          )
        ).rows[0].instant,
      ).toBe(true);
    }
    const dry = await reconcileAchievementStages(pool, { mode: 'dry-run', runId: randomUUID() });
    expect(dry.report).toMatchObject({ users: 0, chains: 0, removedClaims: 0 });
  });
  it('refuses to discard later bar gameplay which has not been reconstructed', async () => {
    const user = await seed(),
      key = `feat:${randomUUID()}:1`;
    await pool.query(
      'insert into bar_achievement_events(user_id,event_key,occurred_at) values($1,$2,$3)',
      [user, key, new Date(base.getTime() + 10000)],
    );
    await expect(
      reconcileAchievementStages(pool, { mode: 'dry-run', runId: randomUUID() }),
    ).rejects.toThrow('Later gameplay');
    expect(
      (
        await pool.query(
          "select count(*)::int as n from user_achievement_stages where user_id=$1 and achievement_id='bar-11-character' and claimed_at is not null",
          [user],
        )
      ).rows[0].n,
    ).toBe(4);
    await pool.query('delete from bar_achievement_events where user_id=$1 and event_key=$2', [
      user,
      key,
    ]);
    const runId = randomUUID(),
      dry = await reconcileAchievementStages(pool, { mode: 'dry-run', runId });
    await reconcileAchievementStages(pool, {
      mode: 'apply',
      runId,
      expectedHash: (dry.report as { hash: string }).hash,
      backupMarker: 'local-test-backup',
    });
  });
  it('fails atomically when a paid ledger cannot prove the reward snapshot', async () => {
    const user = await seed();
    await pool.query(
      "delete from currency_ledger where user_id=$1 and metadata->>'stage_number'='2'",
      [user],
    );
    await expect(
      reconcileAchievementStages(pool, { mode: 'dry-run', runId: randomUUID() }),
    ).rejects.toThrow('ledger evidence');
    expect(
      (
        await pool.query(
          "select count(*)::int as n from user_achievement_stages where user_id=$1 and achievement_id='bar-11-character' and claimed_at is not null",
          [user],
        )
      ).rows[0].n,
    ).toBe(4);
  });
});
