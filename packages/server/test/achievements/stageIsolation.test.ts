import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';
import { applyMigrations } from '../../src/db/migrations.js';
import { ACHIEVEMENT_STAGE_DEFINITIONS } from '../../src/achievements/stageCatalog.js';
import { BAR_CUMULATIVE_NUMBERS } from '../../src/achievements/barCatalog.js';
import { observeAchievementStage } from '../../src/achievements/stageProgress.js';
import { claimCurrentAchievementStage } from '../../src/achievements/claimStage.js';
import { fetchAchievementCatalogueForUser } from '../../src/achievements/service.js';
import { observeBarFeats } from '../../src/achievements/barProgress.js';

const cumulative = new Set([
  'fans-support',
  'career-goals',
  'career-experience',
  'career-streak',
  'stable-student',
  'hunter-streak',
  'dangerous-host',
  'dangerous-guest',
  'monthly-top-1',
  'monthly-top-3',
  'regular-season-champion',
  'regular-season-medalist',
  'playoff-semifinal',
  'playoff-final',
  'tournament-cup',
  'duel-universal',
]);
const ids = [...new Set(ACHIEVEMENT_STAGE_DEFINITIONS.map((s) => s.achievementId))];
const fresh = ids.filter((id) => {
  if (cumulative.has(id) || /^duel-format-.*-(wins|streak)$/.test(id)) return false;
  if (id.startsWith('bar-') && BAR_CUMULATIVE_NUMBERS.has(Number(id.split('-')[1]))) return false;
  return ACHIEVEMENT_STAGE_DEFINITIONS.filter((s) => s.achievementId === id).length > 1;
});
describe.skipIf(!hasIntegrationEnv)('fresh attempts never reuse a previous stage result', () => {
  let pool: Pool;
  const base = new Date('2027-01-02T00:00:00Z');
  beforeAll(async () => {
    pool = createTestPool();
    await resetDatabase(pool);
    await applyMigrations(pool, fileURLToPath(new URL('../../db/migrations', import.meta.url)));
    await pool.query("update bar_achievement_launch set started_at='2027-01-01Z'");
  }, 60000);
  afterAll(async () => {
    await pool?.end();
  });
  async function user() {
    const id = randomUUID();
    await pool.query(
      "insert into users(id,display_name,timezone,level,amateur_onboarding_completed) values($1,'Stage isolation','UTC',2,true)",
      [id],
    );
    return id;
  }
  async function tx<T>(fn: (c: PoolClient) => Promise<T>) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const v = await fn(c);
      await c.query('commit');
      return v;
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  }
  const card = async (userId: string, id: string) =>
    (await fetchAchievementCatalogueForUser(pool, userId)).find((c) => c.id === id)!;
  it.each(fresh)(
    '%s requires a new qualifying observation after claiming an overfulfilled level',
    async (id) => {
      const u = await user(),
        stages = ACHIEVEMENT_STAGE_DEFINITIONS.filter((s) => s.achievementId === id),
        peak = stages.at(-1)!;
      if (id.startsWith('bar-'))
        await pool.query(
          'insert into bar_achievement_totals(user_id,achievement_id,value,updated_at) values($1,$2,$3,$4)',
          [u, id, Number(peak.target.total), base],
        );
      if (id.startsWith('duel-'))
        await pool.query(
          'insert into duel_format_achievement_totals(user_id,achievement_id,value,updated_at) values($1,$2,$3,$4)',
          [u, id, Number(peak.target.total), base],
        );
      await observeAchievementStage(pool, u, id, {
        eventKey: 'first-trial',
        occurredAt: base,
        progress: peak.target,
      });
      expect((await card(u, id)).isClaimable).toBe(true);
      await tx((c) => claimCurrentAchievementStage(c, u, id, new Date(base.getTime() + 1000)));
      expect((await card(u, id)).isClaimable).toBe(false);
      await expect(
        tx((c) => claimCurrentAchievementStage(c, u, id, new Date(base.getTime() + 1001))),
      ).rejects.toMatchObject({ code: 'conflict' });
      await observeAchievementStage(pool, u, id, {
        eventKey: 'second-trial',
        occurredAt: new Date(base.getTime() + 2000),
        progress: peak.target,
      });
      expect((await card(u, id)).isClaimable).toBe(true);
    },
  );

  it.each(['bar-11-character', 'bar-33-online', 'bar-40-character'])(
    '%s does not reuse another revision or settlement of the same game',
    async (id) => {
      const u = await user(),
        number = Number(id.split('-')[1]),
        mode = id.endsWith('online') ? 'online' : 'character';
      const peak = ACHIEVEMENT_STAGE_DEFINITIONS.filter((s) => s.achievementId === id).at(-1)!;
      const source = { key: randomUUID(), startedAt: base };
      await tx((c) =>
        observeBarFeats(
          c,
          u,
          `${source.key}:1`,
          base,
          { [number]: Number(peak.target.total) },
          mode,
          source,
        ),
      );
      await tx((c) => claimCurrentAchievementStage(c, u, id, new Date(base.getTime() + 1000)));
      await tx((c) =>
        observeBarFeats(
          c,
          u,
          `${source.key}:2`,
          new Date(base.getTime() + 2000),
          { [number]: Number(peak.target.total) },
          mode,
          source,
        ),
      );
      expect((await card(u, id)).isClaimable).toBe(false);
      const next = { key: randomUUID(), startedAt: new Date(base.getTime() + 3000) };
      await tx((c) =>
        observeBarFeats(
          c,
          u,
          `${next.key}:1`,
          next.startedAt,
          { [number]: Number(peak.target.total) },
          mode,
          next,
        ),
      );
      expect((await card(u, id)).isClaimable).toBe(true);
    },
  );
  it('does not use a previous exact pool margin after its level becomes active', async () => {
    const u = await user();
    await tx((c) => observeBarFeats(c, u, 'old-four-ball-win', base, { 9: 2 }, 'character'));
    await tx((c) =>
      observeBarFeats(
        c,
        u,
        'new-three-ball-win',
        new Date(base.getTime() + 1000),
        { 9: 1 },
        'character',
      ),
    );
    await tx((c) =>
      claimCurrentAchievementStage(c, u, 'bar-9-character', new Date(base.getTime() + 2000)),
    );
    expect((await card(u, 'bar-9-character')).isClaimable).toBe(false);
  });
  it('keeps ongoing day streak progress when a milestone reward is claimed', async () => {
    const u = await user();
    await observeAchievementStage(pool, u, 'stable-student', {
      eventKey: 'day-5',
      occurredAt: base,
      progress: { days: 5, minimumAccuracyPercent: 90 },
    });
    await tx((c) =>
      claimCurrentAchievementStage(c, u, 'stable-student', new Date(base.getTime() + 1000)),
    );
    expect((await card(u, 'stable-student')).stage?.progressValue).toBe(5);
  });
});
