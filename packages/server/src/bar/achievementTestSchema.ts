import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';
/** Existing isolated game tests do not seed the achievement catalogue. */
export async function installInactiveBarAchievementSchema(pool: Pool) {
  await pool.query(`alter table users add column if not exists amateur_onboarding_completed boolean not null default true;
    alter table users add column if not exists amateur_access_preserved boolean not null default false;`);
  await pool.query(`create table if not exists bar_achievement_launch(singleton boolean,started_at timestamptz);
    create table if not exists bar_maria_matches(id uuid,user_id uuid,state jsonb,deadline_at timestamptz,ended_at timestamptz,started_at timestamptz);`);
  await pool.query(await readFile(new URL('../../db/migrations/283_card_reactions.sql', import.meta.url), 'utf8'));
}
