import type { PoolClient } from 'pg';
import { PUCK_START, GOAL_OPENING } from '@hockey/game-core';
import { duelFormatKey } from '../achievements/duelFormatCatalog.js';
import {
  deriveDuelFormatFeats,
  isCompletedDuelFormat,
  type DuelFormatShot,
} from '../achievements/duelFormatObservations.js';
import type { ReplayEvent } from './achievementStageReplay.js';
const obj = (x: unknown): Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const num = (x: unknown, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
/** Reconstruct every qualifying attempt, including attempts below the formerly active target. */
export async function readDuelReplayEvidence(
  c: PoolClient,
  user: string,
  id: string,
  since: Date,
): Promise<ReplayEvent[]> {
  const { rows: matches } = await c.query<{
    id: string;
    duel_kind: string;
    rules_snapshot: unknown;
    settled_reason: string;
    winner_user_id: string | null;
    settled_at: Date;
    created_at: Date;
  }>(
    `select m.* from amateur_duel_match m join amateur_duel_participant p on p.match_id=m.id and p.user_id=$1
   cross join duel_format_achievement_launch launch
   where m.status='settled' and m.settled_at>=$2 and m.created_at>=launch.started_at order by m.settled_at,m.id`,
    [user, since],
  );
  const events: ReplayEvent[] = [];
  for (const m of matches) {
    const rules = obj(m.rules_snapshot),
      format = duelFormatKey(m.duel_kind, rules);
    if (!format || !id.startsWith(`duel-${format}-`)) continue;
    const { rows: players } = await c.query<{
      user_id: string;
      state: string;
      goals: number;
      shots_taken: number;
    }>('select user_id,state,goals,shots_taken from amateur_duel_participant where match_id=$1', [
      m.id,
    ]);
    if (
      !isCompletedDuelFormat(
        m.settled_reason,
        players.map((p) => p.state),
      )
    )
      continue;
    const { rows: shots } = await c.query<{
      user_id: string;
      server_result: 'goal' | 'save' | 'miss';
      awarded_points: number;
      input_payload: unknown;
    }>(
      "select user_id,server_result,awarded_points,input_payload from shot_session where mode='amateur_duel' and amateur_duel_match_id=$1 order by user_id,period_number,shot_index",
      [m.id],
    );
    const participants = players.map((p) => ({
      userId: p.user_id,
      goals: Number(p.goals),
      shots: shots
        .filter((s) => s.user_id === p.user_id)
        .map((s): DuelFormatShot => {
          const payload = obj(s.input_payload),
            speed = num(payload.puckSpeedPerMs);
          return {
            result: s.server_result,
            points: Number(s.awarded_points),
            technique: typeof payload.sniperTechnique === 'string' ? payload.sniperTechnique : '',
            startedMs: num(
              format.startsWith('marathon')
                ? (payload.periodTapTime ?? payload.tapTime)
                : payload.tapTime,
            ),
            flightMs: speed > 0 ? (PUCK_START.y - GOAL_OPENING.y) / speed : 0,
            travel: num(payload.rhythmTravel),
            boardContacts: num(payload.rhythmBoardContacts),
          };
        }),
    }));
    if (
      participants.some(
        (p) => p.shots.length !== Number(players.find((x) => x.user_id === p.userId)!.shots_taken),
      )
    )
      throw new Error('Duel replay telemetry is incomplete');
    const periods = Array.isArray(rules.periodRules) ? rules.periodRules : [],
      version = num(rules.rhythmVersion, 4);
    const feats = deriveDuelFormatFeats({
      format,
      durationMs: num(
        obj(periods[0]).durationMs,
        num(rules.periodDurationMs, format.startsWith('marathon') ? 240000 : 180000),
      ),
      scoredClockVersion: num(rules.scoredClockVersion),
      rhythmVersion: ([1, 2, 3, 4].includes(version) ? version : 4) as 1 | 2 | 3 | 4,
      winnerUserId: m.winner_user_id,
      participants,
    });
    events.push({
      kind: 'attempt',
      key: `duel:${m.id}`,
      startedAt: m.created_at.getTime(),
      at: m.settled_at.getTime(),
      value: feats[user]?.[id] ?? 0,
    });
  }
  return events;
}
