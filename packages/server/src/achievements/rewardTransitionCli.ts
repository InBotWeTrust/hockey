import { Pool } from 'pg';
import { loadMigrationConfig } from '../config.js';
import { transitionAchievementRewards } from './rewardTransition.js';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--dry-run', '--apply'].includes(args[0]!))
  throw Error('Specify --dry-run or --apply');
const apply = args[0] === '--apply';
if (apply && process.env.CAREER_ACHIEVEMENT_TRANSITION !== '1')
  throw Error('CAREER_ACHIEVEMENT_TRANSITION=1 required to apply');
const pool = new Pool({ connectionString: loadMigrationConfig().DATABASE_URL });
try {
  const result = await transitionAchievementRewards(pool, { apply });
  console.log(JSON.stringify({ mode: args[0], ...result }));
} finally {
  await pool.end();
}
