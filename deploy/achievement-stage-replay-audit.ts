// Read-only entry point: no caller-controlled mode and no production writes.
import pg from 'pg';
import { reconcileAchievementStages } from '../packages/server/src/ops/achievementStageReconciliation.js';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const result = await reconcileAchievementStages(pool, {
    mode: 'dry-run',
    runId: 'achievement-stage-isolation-2026-12-02',
  });
  process.stdout.write(JSON.stringify(result) + '\n');
} finally {
  await pool.end();
}
