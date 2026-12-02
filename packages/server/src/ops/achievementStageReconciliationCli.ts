import { loadMigrationConfig } from '../config.js';
import { loadDotEnv } from '../env.js';
import { createPool } from '../db/pool.js';
import { reconcileAchievementStages } from './achievementStageReconciliation.js';
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const mode = arg('--mode') ?? 'dry-run',
  runId = arg('--run-id');
if (!runId || !['dry-run', 'apply'].includes(mode))
  throw new Error('Expected --run-id and --mode dry-run|apply');
loadDotEnv();
const pool = createPool(loadMigrationConfig().DATABASE_URL);
try {
  const hash = arg('--confirm-hash'),
    backup = arg('--backup-marker');
  const result = await reconcileAchievementStages(pool, {
    mode: mode as 'dry-run' | 'apply',
    runId,
    ...(hash ? { expectedHash: hash } : {}),
    ...(backup ? { backupMarker: backup } : {}),
  });
  process.stdout.write(JSON.stringify(result) + '\n');
} finally {
  await pool.end();
}
