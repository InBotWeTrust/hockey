import type { Pool, PoolClient } from 'pg';
import { hasAmateurAchievementAccess, AMATEUR_ACHIEVEMENT_CATEGORIES } from './amateurAccess.js';
import { BAR_IDS } from './barCatalog.js';
import { careerBarCatalog } from './careerBarCatalog.js';
import { claimCurrentAchievementStage, claimSingleAchievement } from './claimStage.js';
import { TIERED_ACHIEVEMENT_IDS } from './stageCatalog.js';

interface TransitionReport {
  players: number;
  rewards: number;
  currency: number;
  stars: number;
  tokens: number;
  experience: number;
}

// Ignore legacy duplicates of tasks migrated to levels and the story-only career ticket.
const pending = `
 select u.user_id,u.achievement_id,a.category,0 as stage_number from user_achievements u
 join achievements a on a.id=u.achievement_id and a.availability='active'
 where u.claimed_at is null and not (u.achievement_id=any($1::text[]))
   and u.achievement_id !~ '^fans-[0-9]+$'
   and not exists(select 1 from achievement_stages d where d.achievement_id=u.achievement_id)
   and (u.achievement_id<>'amateur-ticket' or not exists(select 1 from amateur_career where user_id=u.user_id))
 union all
 select s.user_id,s.achievement_id,a.category,s.stage_number from user_achievement_stages s
 join achievements a on a.id=s.achievement_id and a.availability='active'
 where s.completed_at is not null and s.claimed_at is null`;

async function settlePending(client: PoolClient, now: Date) {
  const report: TransitionReport = {
    players: 0,
    rewards: 0,
    currency: 0,
    stars: 0,
    tokens: 0,
    experience: 0,
  };
  const { rows } = await client.query<{ user_id: string }>(
    `
 select id user_id from users where id in (select user_id from (${pending}) due)
 order by id for update nowait`,
    [[...TIERED_ACHIEVEMENT_IDS]],
  );
  for (const { user_id: id } of rows) {
    // A locked duel or tournament reward keeps its snapshot until normal access opens.
    // Never skip bar rewards here: retiring a task would make a skipped claim unreachable.
    const amateur = await hasAmateurAchievementAccess(client, id);
    let paid = false;
    // A claim can unlock another already-earned level. Stop at the first unmet target.
    for (;;) {
      const due = await client.query<{ achievement_id: string; stage_number: number }>(
        `
       select achievement_id,stage_number from (${pending}) due where user_id=$2
         and not (category=any($3::text[]))
       order by achievement_id,stage_number desc limit 1`,
        [[...TIERED_ACHIEVEMENT_IDS], id, amateur ? [] : AMATEUR_ACHIEVEMENT_CATEGORIES],
      );
      const next = due.rows[0];
      if (!next) break;
      const result = next.stage_number
        ? await claimCurrentAchievementStage(client, id, next.achievement_id, now)
        : await claimSingleAchievement(client, id, next.achievement_id, now);
      await client.query(
        `update achievement_notifications set shown_at=$4
       where user_id=$1 and achievement_id=$2 and stage_number=$3 and shown_at is null`,
        [id, next.achievement_id, next.stage_number, now],
      );
      if (!paid) report.players++;
      paid = true;
      report.rewards++;
      for (const key of ['currency', 'stars', 'tokens', 'experience'] as const)
        report[key] += result.rewards[key];
    }
  }
  return report;
}

async function switchBarCatalogue(client: PoolClient) {
  const catalogue = careerBarCatalog();
  const ids = catalogue.map((a) => a.id);
  const levels = catalogue.flatMap((a) =>
    a.levels.map((l) => ({ id: a.id, n: l.level, stars: l.stars })),
  );
  const updated = await client.query(
    `
   update achievement_stages s set reward_stars=v.stars,updated_at=now()
    from jsonb_to_recordset($1::jsonb) v(id text,n int,stars int)
    where s.achievement_id=v.id and s.stage_number=v.n and s.is_enabled`,
    [JSON.stringify(levels)],
  );
  const active = await client.query(
    `
   update achievements a set reward_stars=s.reward_stars,updated_at=now()
   from achievement_stages s where a.id=any($1::text[]) and a.category='bar'
    and a.availability='active' and s.achievement_id=a.id and s.stage_number=1`,
    [ids],
  );
  if (updated.rowCount !== levels.length || active.rowCount !== ids.length)
    throw Error('Missing career bar definitions');
  const retired = [...BAR_IDS].filter((id) => !ids.includes(id));
  await client.query(
    `update achievement_stages set is_enabled=false,updated_at=now()
   where achievement_id=any($1::text[]) and is_enabled`,
    [retired],
  );
  await client.query(
    `update achievements set availability='hidden',updated_at=now()
   where category='bar' and id=any($1::text[]) and availability<>'hidden'`,
    [retired],
  );
  const { rows } =
    await client.query(`select count(distinct a.id)::int tasks,count(s.stage_number)::int levels
   from achievements a left join achievement_stages s on a.id=s.achievement_id and s.is_enabled
   where a.category='bar' and a.availability='active'`);
  if (rows[0].tasks !== ids.length || rows[0].levels !== levels.length)
    throw Error('Unexpected active bar catalogue');
}

// Explicit maintenance operation only. No startup hook, HTTP endpoint or login side effects.
export async function transitionAchievementRewards(pool: Pool, options: { apply: boolean }) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("set local lock_timeout='5s'");
    await client.query('lock table career_achievement_transition in exclusive mode');
    const prior = await client.query<{ report: TransitionReport }>(
      'select report from career_achievement_transition where version=1',
    );
    if (prior.rows[0]) {
      await client.query('rollback');
      return { applied: false, alreadyApplied: true, report: prior.rows[0].report };
    }
    // Require quiet writers during the switch. Never split the payout and catalogue commits.
    await client.query(`lock table achievements, achievement_stages, user_achievements,
     user_achievement_stages in share row exclusive mode nowait`);
    const report = await settlePending(client, new Date());
    await switchBarCatalogue(client);
    await client.query('insert into career_achievement_transition(version,report) values(1,$1)', [
      report,
    ]);
    await client.query('set constraints all immediate');
    await client.query(options.apply ? 'commit' : 'rollback');
    return { applied: options.apply, alreadyApplied: false, report };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
