import { reachedHalf } from '../progression/discipline.js';
import type { PoolClient } from 'pg';
import type { BonusGameAttemptRow } from './types.js';
import { readCareer, recordCareerActivity } from '../progression/career.js';
import { getBonusRecordResult } from './records.js';
import { BONUS_SHOT_RESULT_PAUSE_MS } from './endurance.js';

type Status = BonusGameAttemptRow['status'];
export function bonusOutcome(
  status: Status,
  first: boolean,
  record: { personalImproved: boolean; globalImproved: boolean } | null,
) {
  if (status === 'abandoned') return 'abandoned';
  if (status !== 'completed') return 'failed';
  if (record?.globalImproved) return 'globalRecord';
  if (record?.personalImproved) return 'personalRecord';
  return first ? 'firstClear' : 'repeat';
}

// Call once on the transition to closed, after the reward and record outcomes are stored.
// Per-period wear was already committed by closeBonusPeriod in this transaction.
export async function settleBonusCareer(client: PoolClient, attempt: BonusGameAttemptRow) {
  const challenge = attempt.rules_snapshot.skillCode;
  if (!attempt.closed_at || attempt.status === 'active' || challenge === 'challenge') return;
  const rows = (
    await client.query<{ shots: number; ms: number; reduction: number; first: boolean }>(
      `select p.shots_taken as shots,
       greatest(0,p.duration_ms-greatest(0,p.shots_taken-1)*$3::int)::int as ms,
       coalesce((e.result->'wear'->>'playerReduction')::float8,0) as reduction,
       exists(select 1 from user_bonus_game_completion where attempt_id=p.attempt_id) as first
     from bonus_game_period_log p join amateur_career c on c.user_id=$1
     left join amateur_career_event e on e.user_id=$1 and e.source='bonus_period'
        and e.attempt_id=p.attempt_id::text||':'||p.period_number::text
     where p.attempt_id=$2 order by p.period_number`,
      [attempt.user_id, attempt.id, BONUS_SHOT_RESULT_PAUSE_MS],
    )
  ).rows;
  if (!rows.length) return;
  const shots = rows.reduce((n, p) => n + p.shots, 0);
  const activeMs = rows.reduce((n, p) => n + p.ms, 0);
  if (!shots && !activeMs) return;
  const reduction = activeMs
    ? Math.min(0.09, rows.reduce((n, p) => n + p.reduction * p.ms, 0) / activeMs)
    : 0;
  const record =
    attempt.status === 'completed' ? await getBonusRecordResult(client, attempt.id) : null;
  const outcome = bonusOutcome(attempt.status, rows[0]!.first, record);
  await recordCareerActivity(
    client,
    attempt.user_id,
    attempt.id,
    { kind: 'bonus', challenge, outcome, shots, activeMs: Math.max(1, activeMs) },
    {
      occurredAt: attempt.closed_at,
      settledBonusReduction: reduction,
      halfway:
        outcome === 'failed' &&
        shots > 0 &&
        reachedHalf(
          attempt.rules_snapshot.qualificationRules ?? {
            type: 'goals_from_shots',
            targetGoals: attempt.rules_snapshot.targetGoals,
            shotsLimit: shots,
          },
          Number(attempt.goals),
          Number(attempt.total_points),
          activeMs,
        ),
    },
  );
}

export async function bonusCareerView(client: PoolClient, attempt: BonusGameAttemptRow) {
  if (attempt.rules_snapshot.skillCode === 'challenge' || attempt.state === 'period_active') return;
  const career = await readCareer(client, attempt.user_id);
  if (!career) return;
  const player = { fatigue: career.player.fatigue.total };
  if (attempt.state !== 'closed') return { player };
  const receipt = (
    await client.query<{ units: number[] }>(
      "select result->'gainedUnits' as units from amateur_career_event where user_id=$1 and source='bonus' and attempt_id=$2",
      [attempt.user_id, attempt.id],
    )
  ).rows[0];
  return receipt?.units ? { player, gainedUnits: receipt.units } : undefined;
}
