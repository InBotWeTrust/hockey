import { readDuelReplayEvidence } from './achievementDuelReplayEvidence.js';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { BAR_CUMULATIVE_NUMBERS } from '../achievements/barCatalog.js';
import {
  replayAchievementStages,
  type ReplayEvent,
  type StageReward,
} from './achievementStageReplay.js';

const rewardKeys = ['currency', 'stars', 'experience', 'tokens'] as const;
const zero = (): StageReward => ({ currency: 0, stars: 0, experience: 0, tokens: 0 });
interface StoredStage {
  stage_number: number;
  is_instant: boolean;
  opened_at: Date;
  completed_at: Date | null;
  claimed_at: Date | null;
  progress: { total?: number };
  reward_snapshot: StageReward | null;
}
function fresh(id: string) {
  return id.startsWith('bar-')
    ? !BAR_CUMULATIVE_NUMBERS.has(Number(id.split('-')[1])) && !id.endsWith('-social')
    : id.startsWith('duel-') && !id.startsWith('duel-format-') && id !== 'duel-universal';
}
async function readPlan(c: PoolClient, lock: boolean) {
  const candidates = await c.query<{ user_id: string; achievement_id: string }>(
    `select distinct s.user_id,s.achievement_id from user_achievement_stages s
     where s.stage_number>1 and s.completed_at=s.opened_at
       and (s.achievement_id like 'bar-%' or s.achievement_id like 'duel-%')
     order by s.user_id,s.achievement_id`,
  );
  const chains = [];
  for (const candidate of candidates.rows.filter((row) => fresh(row.achievement_id))) {
    const { user_id: user, achievement_id: id } = candidate;
    if (lock) await c.query('select id from users where id=$1 for update', [user]);
    const { rows: stages } = await c.query<StoredStage>(
      `select *,completed_at=opened_at as is_instant from user_achievement_stages where user_id=$1 and achievement_id=$2 order by stage_number ${lock ? 'for update' : ''}`,
      [user, id],
    );
    const { rows: definitions } = await c.query<{
      stage_number: number;
      target: { total: number };
      reward_currency: number;
      reward_stars: number;
      reward_experience: number;
      reward_tokens: number;
    }>(
      'select * from achievement_stages where achievement_id=$1 and is_enabled order by stage_number',
      [id],
    );
    const events: ReplayEvent[] = [];
    const paid = zero();
    for (const s of stages) {
      if (s.claimed_at) {
        if (!s.reward_snapshot) throw new Error('Missing paid reward snapshot');
        const ledger = await c.query(
          `select 1 from currency_ledger where user_id=$1 and reason='achievement_reward'
          and metadata->>'achievement_id'=$2 and (metadata->>'stage_number')::int=$3
          and available_delta=$4 and coalesce((metadata->>'stars')::int,0)=$5
          and coalesce((metadata->>'experience')::int,0)=$6 and coalesce((metadata->>'tokens')::int,0)=$7`,
          [user, id, s.stage_number, ...rewardKeys.map((k) => s.reward_snapshot![k])],
        );
        if (ledger.rowCount !== 1) throw new Error('Reward ledger evidence is ambiguous');
        for (const k of rewardKeys) paid[k] += Number(s.reward_snapshot[k]);
        events.push({ kind: 'claim', at: s.claimed_at.getTime() });
      }
      if (!s.completed_at || (s.stage_number > 1 && s.is_instant)) continue;
      let key: string, startedAt: Date;
      const value = Number(s.progress.total);
      if (id.startsWith('duel-')) {
        continue; // Full shot telemetry is replayed below, including later incomplete milestones.
      } else {
        const sources = await c.query<{ key: string }>(
          `select distinct substring(event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})') as key
          from bar_achievement_events where user_id=$1 and occurred_at=$2 and (event_key like 'feat:%' or event_key like 'result:%')`,
          [user, s.completed_at],
        );
        if (sources.rows.length !== 1 || !sources.rows[0]?.key)
          throw new Error('Cannot prove original bar source');
        key = sources.rows[0].key;
        const game = await c.query<{ started_at: Date }>(
          `select created_at as started_at from bar_game_matches where id=$1
          union all select started_at from bar_maria_matches where id=$1`,
          [key],
        );
        if (game.rows.length !== 1) throw new Error('Missing original bar match');
        startedAt = game.rows[0]!.started_at;
        if (s.stage_number > 1) throw new Error('Additional bar feat telemetry replay is required');
      }
      if (!Number.isSafeInteger(value)) throw new Error('Missing original feat value');
      events.push({
        kind: 'attempt',
        key,
        startedAt: startedAt.getTime(),
        at: s.completed_at.getTime(),
        value,
      });
    }
    if (id.startsWith('duel-'))
      events.push(...(await readDuelReplayEvidence(c, user, id, stages[0]!.opened_at)));
    const replay = replayAchievementStages(
      definitions.map((d) => ({
        stage: d.stage_number,
        target: Number(d.target.total),
        reward: {
          currency: Number(d.reward_currency),
          stars: Number(d.reward_stars),
          experience: Number(d.reward_experience),
          tokens: Number(d.reward_tokens),
        },
      })),
      events,
      stages[0]!.opened_at.getTime(),
      id.startsWith('bar-9-'),
    );
    // A lower rebased target may have been met by a later attempt which never
    // completed the old, higher target. Never silently discard that gameplay.
    const claimedSources = replay.claimed
      .map((s) => s.sourceKey!)
      .concat(replay.active?.sourceKey ? [replay.active.sourceKey] : []);
    const lastClaim = replay.claimed.at(-1)?.claimedAt;
    if (id.startsWith('bar-') && lastClaim !== null && lastClaim !== undefined) {
      const unseen = id.startsWith('bar-')
        ? await c.query(
            `select 1 from bar_achievement_events where user_id=$1 and occurred_at>$2
          and (event_key like 'feat:%' or event_key like 'result:%')
          and coalesce(substring(event_key from '([0-9a-f]{8}-[0-9a-f-]{27,})'),'')<>all($3::text[]) limit 1`,
            [user, new Date(lastClaim), claimedSources],
          )
        : await c.query(
            `select 1 from amateur_duel_match m join amateur_duel_participant p on p.match_id=m.id and p.user_id=$1
          where m.status='settled' and m.settled_at>$2 and ('duel:'||m.id::text)<>all($3::text[]) limit 1`,
            [user, new Date(lastClaim), claimedSources],
          );
      if (unseen.rowCount)
        throw new Error('Later gameplay requires full observation replay before correction');
    }
    const deduction = zero();
    for (const k of rewardKeys) {
      deduction[k] = paid[k] - replay.expectedPaid[k];
      if (deduction[k] < 0) throw new Error('Replay would grant an unaudited additional reward');
    }
    chains.push({ user, id, before: stages, replay, deduction });
  }
  return chains;
}
export async function reconcileAchievementStages(
  pool: Pool,
  options: {
    mode: 'dry-run' | 'apply';
    runId: string;
    expectedHash?: string;
    backupMarker?: string;
  },
) {
  const c = await pool.connect();
  try {
    await c.query(
      `begin isolation level repeatable read ${options.mode === 'dry-run' ? 'read only' : ''}`,
    );
    if (options.mode === 'apply')
      await c.query("select pg_advisory_xact_lock(hashtext('achievement-stage-isolation'))");
    const exists = await c.query(
      "select to_regclass('achievement_stage_reconciliation') is not null as present",
    );
    const receipt = exists.rows[0].present
      ? await c.query('select report from achievement_stage_reconciliation where run_id=$1', [
          options.runId,
        ])
      : { rows: [] };
    if (receipt.rows[0]) {
      await c.query('rollback');
      return { alreadyApplied: true, report: receipt.rows[0].report };
    }
    const chains = await readPlan(c, options.mode === 'apply');
    const users = [...new Set(chains.map((x) => x.user))];
    const accounts = [];
    for (const user of users) {
      const deduction = zero();
      for (const chain of chains.filter((x) => x.user === user))
        for (const k of rewardKeys) deduction[k] += chain.deduction[k];
      if (options.mode === 'apply') {
        await c.query('select user_id from user_currency_account where user_id=$1 for update', [
          user,
        ]);
        await c.query('select user_id from user_reward_token_account where user_id=$1 for update', [
          user,
        ]);
      }
      const { rows } = await c.query<{
        xp: number;
        experience: number;
        currency: number;
        reserved: number;
        tokens: number;
      }>(
        `select u.xp,u.experience,coalesce(a.balance,0)::int as currency,coalesce(a.reserved_balance,0)::int as reserved,coalesce(t.balance,0)::int as tokens
         from users u left join user_currency_account a on a.user_id=u.id left join user_reward_token_account t on t.user_id=u.id where u.id=$1`,
        [user],
      );
      const before = rows[0]!;
      if (
        before.xp < deduction.stars ||
        before.experience < deduction.experience ||
        before.currency < deduction.currency ||
        before.tokens < deduction.tokens
      )
        throw new Error('Insufficient balances for exact reversal; no changes applied');
      if (deduction.tokens !== 0) throw new Error('Separate token compensation ledger required');
      const dependent = await c.query(
        `select 1 from user_achievement_stages s join achievement_stages d using(achievement_id,stage_number)
        where s.user_id=$1 and s.achievement_id='career-experience' and s.completed_at is not null
          and (d.target->>'total')::int>$2`,
        [user, before.experience - deduction.experience],
      );
      if (dependent.rowCount)
        throw new Error('Dependent experience milestones require separate audited replay');
      const careerProgress = await c.query(
        "select * from user_achievement_stages where user_id=$1 and achievement_id='career-experience' and claimed_at is null",
        [user],
      );
      accounts.push({ user, before, deduction, careerProgress: careerProgress.rows });
    }
    const manifest = { chains, accounts };
    const hash = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
    const totals = zero();
    for (const chain of chains) for (const k of rewardKeys) totals[k] += chain.deduction[k];
    const report = {
      hash,
      users: users.length,
      chains: chains.length,
      removedClaims: chains.reduce(
        (n, x) => n + x.before.filter((s) => s.claimed_at).length - x.replay.claimed.length,
        0,
      ),
      deductions: totals,
    };
    if (options.mode === 'apply') {
      if (!options.backupMarker || options.expectedHash !== hash)
        throw new Error('Apply requires a verified backup and exact dry-run hash');
      await c.query(
        'insert into achievement_stage_reconciliation(run_id,manifest_hash,backup_marker,backup,report) values($1,$2,$3,$4,$5)',
        [
          options.runId,
          hash,
          options.backupMarker,
          JSON.stringify(manifest),
          JSON.stringify(report),
        ],
      );
      for (const account of accounts) {
        const { user, before, deduction: d } = account;
        await c.query('update users set xp=xp-$2,experience=experience-$3 where id=$1', [
          user,
          d.stars,
          d.experience,
        ]);
        await c.query(
          "update user_achievement_stages set progress=jsonb_build_object('total',$2::int) where user_id=$1 and achievement_id='career-experience' and claimed_at is null",
          [user, before.experience - d.experience],
        );
        await c.query(
          'update user_currency_account set balance=balance-$2,updated_at=now() where user_id=$1',
          [user, d.currency],
        );
        await c.query(
          'update user_reward_token_account set balance=balance-$2,updated_at=now() where user_id=$1',
          [user, d.tokens],
        );
        await c.query(
          `insert into currency_ledger(user_id,reason,available_delta,reserved_delta,balance_after,reserved_after,metadata)
          values($1,'achievement_reward',$2,0,$3,$4,$5)`,
          [
            user,
            -d.currency,
            before.currency - d.currency,
            before.reserved,
            JSON.stringify({
              source: 'achievement_stage_reversal',
              runId: options.runId,
              stars: -d.stars,
              experience: -d.experience,
              tokens: -d.tokens,
            }),
          ],
        );
      }
      for (const chain of chains) {
        await c.query(
          'delete from user_achievement_stages where user_id=$1 and achievement_id=$2',
          [chain.user, chain.id],
        );
        for (const s of [
          ...chain.replay.claimed,
          ...(chain.replay.active ? [chain.replay.active] : []),
        ]) {
          await c.query(
            `insert into user_achievement_stages(user_id,achievement_id,stage_number,opened_at,progress,completed_at,claimed_at,completion_context,reward_snapshot)
            values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              chain.user,
              chain.id,
              s.stage,
              new Date(s.openedAt),
              JSON.stringify({ total: s.progress }),
              s.completedAt === null ? null : new Date(s.completedAt),
              s.claimedAt === null ? null : new Date(s.claimedAt),
              JSON.stringify({
                source: 'verified_stage_replay',
                sourceKey: s.sourceKey,
                runId: options.runId,
              }),
              s.claimedAt === null ? null : JSON.stringify(s.reward),
            ],
          );
        }
      }
      await c.query('commit');
    } else await c.query('rollback');
    return { alreadyApplied: false, report };
  } catch (error) {
    await c.query('rollback');
    throw error;
  } finally {
    c.release();
  }
}
