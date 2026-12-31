import { setImmediate } from 'node:timers/promises';
import type { Pool, PoolClient } from 'pg';
import {
  aimCredit,
  aimRating,
  classifyMarksmanshipV6Score,
  DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  getSessionPhaseOffsets,
  GOALIES,
  resolveMarksmanshipShotContext,
  STICK_NEUTRAL,
  type ShotInput,
} from '@hockey/game-core';

interface HistoryRow {
  mode: string;
  points: number | null;
  replay: {
    input: ShotInput;
    seed: string;
    session: string | null;
    goalie: string;
    multiplier: number | null;
    idx: number;
    personal: boolean;
  } | null;
}

// Reproduce the original V6 calibration only for verifiable legacy template goals.
// Personal keeper dimensions cannot be inferred from a template or today's equipment.
function oldGoal(row: HistoryRow['replay']) {
  if (!row?.session || row.personal || !Number.isFinite(row.input?.tapTime)) return null;
  const goalie = GOALIES.find((g) => g.id === row.goalie);
  if (!goalie) return null;
  const context = resolveMarksmanshipShotContext({
    shotInput: row.input,
    goalie,
    seed: row.seed,
    shotIndex: row.idx,
    phaseOffsets: getSessionPhaseOffsets(row.session),
    earliestTapTime: 0,
    scoring: DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
    stickEffects: {
      ...STICK_NEUTRAL,
      shotZoneMultiplier: Math.max(1, Number(row.multiplier ?? 1)),
    },
    ...(row.input.shooterMotionTime !== undefined
      ? { shooterMotionAt: () => row.input.shooterMotionTime! }
      : {}),
  });
  return context.result.type === 'goal' && context.v6Measurements
    ? classifyMarksmanshipV6Score(context.v6Measurements).points
    : null;
}

// Only memoize deterministic legacy physics. Re-read eligibility, mode, order and
// official scores on every request, including changes inside the caller's transaction.
const legacyResults = new Map<string, number | null>();
const maxEntries = 16_384;
function replayPoints(replay: NonNullable<HistoryRow['replay']>) {
  const key = JSON.stringify(replay);
  if (key.length > 768) return oldGoal(replay);
  const known = legacyResults.get(key);
  if (known !== undefined) return known;
  const points = oldGoal(replay);
  if (legacyResults.size >= maxEntries) legacyResults.delete(legacyResults.keys().next().value!);
  legacyResults.set(key, points);
  return points;
}

// Called at match creation and by the owner's statistics screen, never on a shot or poll.
export async function readAim(db: Pool | PoolClient, userId: string) {
  const { rows } = await db.query<HistoryRow>(
    `select coalesce(m.duel_kind::text,s.mode) as mode,
       case when s.server_result<>'goal' then 0
            when s.input_payload ? 'official' then (s.input_payload#>>'{official,points}')::int
            when m.duel_kind='sniper' and m.rules_snapshot#>>'{sniperScoring,version}'='6'
              then s.awarded_points end as points,
       case when s.server_result='goal' and not (s.input_payload ? 'official') then
         jsonb_build_object('input',s.input_payload,'seed',s.seed,'idx',s.shot_index,
           'session',coalesce(d.daily_seed,t.session_seed,m.match_seed),
           'goalie',coalesce(m.rules_snapshot->>'goalieId',t.rules_snapshot->>'goalieId','rookie'),
           'personal',coalesce(p.career_plan ? 'classic' or p.tournament_keeper ? 'classic',false),
           'multiplier',p.inventory_effects_snapshot->>'shotZoneMultiplier') end as replay
       from shot_session s
       left join amateur_duel_match m on m.id=s.amateur_duel_match_id
       left join amateur_duel_participant p on p.match_id=m.id and p.user_id=s.user_id
         and not (s.input_payload ? 'official')
       left join day_pool d on d.id=s.day_pool_id and not (s.input_payload ? 'official')
       left join tournament_classic_session t on t.id=s.tournament_classic_session_id
         and not (s.input_payload ? 'official')
       where s.user_id=$1 and s.mode in ('daily','amateur_duel','tournament_classic')
         and (s.mode<>'daily' or exists (select 1 from period_log l
            where l.day_pool_id=s.day_pool_id and l.period_number=s.period_number))
       order by s.created_at,s.shot_index,s.id`,
    [userId],
  );
  const credits: number[] = [];
  let replays = 0;
  for (const row of rows) {
    let points = row.points;
    if (points === null && row.replay) {
      // A cold profile can have thousands of goals. Let game timers run between batches.
      if (++replays % 256 === 0) await setImmediate();
      points = replayPoints(row.replay);
    }
    if (points === null) continue;
    const value = aimCredit(row.mode, Number(points));
    if (value !== null) credits.push(value);
  }
  return { aim: aimRating(credits), aimShots: credits.length };
}
