import path from 'node:path';
import { expect, it } from 'vitest';
import { applyMigrations } from '../../src/db/migrations.js';
import { createTestPool, hasIntegrationEnv, resetDatabase } from '../helpers/testDb.js';

it.runIf(hasIntegrationEnv)('validates duel rewards with the empty search path used by pg_restore', async () => {
  const pool = createTestPool();
  try {
    await resetDatabase(pool);
    await applyMigrations(pool, path.resolve('db/migrations'));
    const client = await pool.connect();
    try {
      await client.query("set search_path = ''");
      const { rows } = await client.query(`
        select public.duel_reward_rules_valid(reward_rules) as valid,
          public.duel_reward_storage_valid(reward_rules,0,0,0,0,0) as acceptable,
          public.duel_reward_storage_valid(reward_rules,0,0,0,-1,0) as invalid
        from public.amateur_duel_template limit 1
      `);
      expect(rows).toEqual([{ valid: true, acceptable: true, invalid: false }]);
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});
