import { presence,settle,type Duel } from '../duelStakes.js';
import { queueDuelResult } from '../inviteChat.js';
import { updateCharacterReactions } from './characterReactions.js';
import type { CharacterReactionPlan } from '../characterReactions.js';
import { hiddenNoviceCharacters } from '../noviceAccess.js';
import { refundVisitorReceipt } from '../visitorService.js';
import type { PoolClient } from 'pg';
import { createPrivateOchko } from './ochkoDeck.js';
import {
  advanceWithTransitions,
  barBattleship,
  createMatch,
  type Runtime,
  type PoolReactions,
  type GameReady,
  type BarGameId,
  type GameCharacter,
} from '@hockey/game-core';
import { settleOchko } from './ochkoEconomy.js';
import { observeNonDurakTransition, type NonDurakTelemetry } from './achievementObservations.js';
import { AppError } from '../../plugins/errors.js';
export interface MatchData {
  duel?:Duel;
  runtime: Runtime;
  poolReactions?: PoolReactions;
  characterReactions?: CharacterReactionPlan;
  rulesClock?: { elapsed: number; pausedAt: number | null; stats?: boolean };
  ready: GameReady | null;
  starter: 0 | 1;
  stake?: { amount: number; payout: number | null };
  stakeOfferId?: string;
  inputRate?: [number[], number[]];
  achievementTelemetry?: NonDurakTelemetry;
  achievementStartedAt?: number | null;
}
export interface MatchRow {
  id: string;
  kind: BarGameId;
  player_a: string;
  player_b: string | null;
  character: GameCharacter | null;
  data: MatchData;
  ended_at: Date | null;
  created_at?: Date;
}
export async function persist(client: PoolClient, row: MatchRow, now: number, before?: Runtime, transitions?: Array<[Runtime, Runtime]>) {
  if (row.data.poolReactions && before) {
    const changes = transitions?.length ? transitions : [[before, row.data.runtime]];
    if (changes.some(([from, to]) => from!.game.turn !== to!.game.turn)) {
      row.data.poolReactions = { ...row.data.poolReactions, sequence: row.data.poolReactions.sequence + 1, used: [0, 0] };
    }
  }
  updateCharacterReactions(row,now,matchTime(row,now),before,transitions);
  const ended = row.data.ready ? row.data.ready.cancelled : row.data.runtime.game.winner !== null;
  if (before && before !== row.data.runtime) {
    const observedTransitions = transitions?.length ? transitions : [[before, row.data.runtime] as [Runtime, Runtime]];
    const observations = [] as ReturnType<typeof observeNonDurakTransition>[];
    let observation = observeNonDurakTransition(observedTransitions[0]![0], observedTransitions[0]![1], row.data.achievementTelemetry);
    observations.push(observation);
    for (const [from, to] of observedTransitions.slice(1)) {
      observation = observeNonDurakTransition(from, to, observation.telemetry);
      observations.push(observation);
    }
    row.data.achievementTelemetry = observation.telemetry;
    const startedAt = row.data.achievementStartedAt;
    if (startedAt !== null && startedAt !== undefined) {
      const progressModule = '../../achievements/' + 'barProgress.js';
      const { observeBarFeats } = await import(progressModule) as {
        observeBarFeats: (db: PoolClient, userId: string, eventKey: string, occurredAt: Date, qualifiers: Record<number, number>, mode: 'character' | 'online', source: { key: string; startedAt: Date }) => Promise<void>;
      };
      const mode = row.character ? 'character' as const : 'online' as const;
      for (let index = 0; index < observations.length; index++) for (const player of [0, 1] as const) {
        const userId = player === 0 ? row.player_a : row.player_b;
        const revision = observedTransitions[index]![1].revision;
        const terminal = observedTransitions[index]![1].game.winner !== null;
        if (userId && (!terminal || observedTransitions[index]![1].reason === 'played')) await observeBarFeats(client, userId, `${row.id}:${revision}`, new Date(now), observations[index]!.qualifiers[player], mode, { key: row.id, startedAt: new Date(startedAt) });
      }
      if (ended) {
        const { recordBarGameResult } = await import(progressModule) as {
          recordBarGameResult: (db: PoolClient, event: { eventId: string; game: string; occurredAt: Date; startedAt: Date; participants: Array<{ userId: string; opponentId: string; won: boolean; qualifiers: Record<number, number> }>; eligible?: boolean; outcome?: 'win'|'loss'|'draw'; mode?: 'character' | 'online' }) => Promise<void>;
        };
        const winner = row.data.runtime.game.winner;
        const opponentFor = (player: 0 | 1) => row.character ?? (player === 0 ? row.player_b : row.player_a);
        const participants = ([0, 1] as const).flatMap(player => {
          const userId = player === 0 ? row.player_a : row.player_b, opponentId = opponentFor(player);
          return userId && opponentId ? [{ userId, opponentId, won: winner === player, qualifiers: observation.qualifiers[player] }] : [];
        });
        const outcome = winner === 'draw' ? 'draw' : winner === 0 ? 'win' : 'loss';
        await recordBarGameResult(client, { eventId: row.id, game: row.kind, occurredAt: new Date(now), startedAt: new Date(startedAt), participants, mode, outcome, eligible: row.data.runtime.reason === 'played' });
      }
    }
  }
  if (ended) {
    if(row.character)await settleOchko(client, row, now);
    const winner=row.data.runtime.game.winner;
    if(row.player_b&&winner!==null&&!row.data.ready&&!row.ended_at){
      const stars=row.data.duel?.stars??0;
      if(!stars||await settle(client,row.id,winner,now)){
        queueDuelResult(client,{id:row.id,kind:row.kind,a:row.player_a,b:row.player_b,winner,stars});
      }
    }
    if (row.character && (row.data.ready?.cancelled || row.data.runtime.reason === 'technical'))
      await refundVisitorReceipt(client, row.player_a, row.id, 'game');
  }
  await client.query('update bar_game_matches set data=$2,ended_at=$3 where id=$1', [
    row.id,
    JSON.stringify(row.data),
    ended ? new Date(now) : null,
  ]);
  row.ended_at = ended ? new Date(now) : null;
}
export function matchTime(row: MatchRow, now: number): number {
  const d=row.data.duel;
  if(d?.seen)return (d.paused??now)-(d.elapsed??0);
  const clock = row.character ? row.data.rulesClock : undefined;
  return clock ? (clock.pausedAt ?? now) - clock.elapsed : now;
}
export async function reconcile(client: PoolClient, row: MatchRow, now: number,player?:0|1): Promise<MatchRow> {
  if (row.ended_at) {
    if(updateCharacterReactions(row,now,matchTime(row,now)))await client.query('update bar_game_matches set data=$2 where id=$1',[row.id,JSON.stringify(row.data)]);
    return row;
  }
  if (hiddenNoviceCharacters.has(row.character ?? '') || ['checkers', 'battleship'].includes(row.kind)) {
    const access = await client.query<{ novice: boolean }>(
      'select bool_or(not (amateur_onboarding_completed or amateur_access_preserved)) as novice from users where id=any($1::uuid[])',
      [[row.player_a, ...(row.player_b ? [row.player_b] : [])]],
    );
    if (access.rows[0]?.novice === true) {
      // The restriction makes the old game unreachable. Preserve its history and return paid resources.
      row.data.ready = null;
      row.data.runtime = {
        ...row.data.runtime,
        game: { ...row.data.runtime.game, winner: 'draw' },
        reason: 'technical',
        animationUntil: now,
        revision: row.data.runtime.revision + 1,
      };
      await persist(client, row, now);
      return row;
    }
  }
  if (row.character && row.data.rulesClock?.pausedAt != null) return row;
  const wallNow = now;
  now = matchTime(row, now);
  const ready = row.data.ready;
  if (ready) {
    if (ready.startsAt !== null && now >= ready.startsAt) {
      const prior = row.data.runtime;
      row.data.runtime = createMatch(
        row.kind,
        row.data.starter,
        ready.startsAt,
        row.character !== null,
        prior.seed,
        prior.engineVersion,
      );
      if (row.kind === 'billiards' && prior.poolCues)
        row.data.runtime.poolCues = [...prior.poolCues];
      if (row.data.achievementStartedAt === null || row.data.achievementStartedAt === undefined)
        row.data.achievementStartedAt = ready.startsAt;
      if (row.kind === 'ochko')
        row.data.runtime.game = createPrivateOchko(
          ready.startsAt,
          prior.engineVersion,
          row.character !== null,
        );
      if (row.kind === 'battleship')
        row.data.runtime.game = barBattleship.start(
          prior.game as unknown as barBattleship.State,
        ) as unknown as typeof prior.game;
      row.data.runtime.revision = prior.revision + 1;
      if(row.data.duel?.stars)row.data.duel.seen=[ready.startsAt,ready.startsAt];
      row.data.ready = null;
    } else if (ready.startsAt === null && now >= ready.expiresAt) {
      ready.cancelled = true;
      await persist(client, row, wallNow);
      return row;
    } else return row;
  }
  const duel=row.data.duel;
  if(duel?.seen){
    const previous=JSON.stringify(duel);
    const pool = row.kind === 'billiards';
    const elapsed = duel.elapsed ?? 0;
    const runtime = row.data.runtime;
    const winner = presence(duel, wallNow, player, pool ? runtime.animationStart + elapsed : undefined);
    if(winner!==null){
      duel.disconnected=true;
      const prior=row.data.runtime;
      row.data.runtime={...prior,game:{...prior.game,winner},reason:winner==='draw'?'technical':'inactivity',
        animationUntil:matchTime(row,wallNow),revision:prior.revision+1};
      await persist(client,row,wallNow,prior);
      return row;
    }
    now = matchTime(row, wallNow);
    if (pool && duel.paused === undefined && (duel.elapsed ?? 0) > elapsed &&
        runtime.deadline < now + 3000) {
      // Keep at least three seconds to aim, without stacking time on repeated reads.
      row.data.runtime = { ...runtime, deadline: now + 3000 };
      await persist(client, row, wallNow);
      return row;
    }
    if(!ready&&previous!==JSON.stringify(duel))
      await client.query("update bar_game_matches set data=jsonb_set(data,'{duel}',$2::jsonb) where id=$1",[row.id,JSON.stringify(duel)]);
    if(duel.paused!==undefined){
      if(ready)await persist(client,row,wallNow);
      return row;
    }
    // A tick can hit the deadline before the five-second disconnect threshold.
    // Wait for both seats to confirm the deadline or for presence to detect a gap.
    if (pool && now >= runtime.deadline && Math.min(...duel.seen) < runtime.deadline + elapsed)
      return row;
  }
  const before = row.data.runtime;
  const transitions: Array<[Runtime, Runtime]> = [];
  try {
    const advanced=advanceWithTransitions(before,now);
    row.data.runtime=advanced.runtime;transitions.push(...advanced.transitions);
  } catch (error) {
    if (
      !row.character &&
      (!(row.data.duel?.stars || (row.kind==='ochko'&&row.data.stake)) ||
        !(error instanceof Error) ||
        error.message !== 'Unsupported game version')
    )
      throw error;
    row.data.runtime = {
      ...before,
      game: { ...before.game, winner: 'draw' },
      reason: 'technical',
      animationUntil: now,
      revision: before.revision + 1,
    };
  }
  if (row.data.runtime !== before || ready) await persist(client, row, wallNow, before, transitions);
  else if(updateCharacterReactions(row,wallNow,now))await client.query('update bar_game_matches set data=$2 where id=$1',[row.id,JSON.stringify(row.data)]);
  return row;
}
export async function assertNewGamesFree(client: PoolClient, user: string, now: number) {
  const { rows } = await client.query<MatchRow>(
    'select * from bar_game_matches where ended_at is null and (player_a=$1 or player_b=$1)',
    [user],
  );
  for (const r of rows) {
    const row = await reconcile(client, r, now);
    if (!row.ended_at)
      throw new AppError('bar_game_busy', 'Сначала заверши текущую партию.', 409, {
        matchId: row.id,
      });
  }
  const local = await client.query<{ session_id: string }>(
    'select session_id from bar_local_card_sessions where user_id=$1 and expires_at>$2',
    [user, new Date(now)],
  );
  if (local.rows.length) {
    const access = await client.query<{ novice: boolean }>(
      'select not (amateur_onboarding_completed or amateur_access_preserved) as novice from users where id=$1',
      [user],
    );
    if (access.rows[0]?.novice === true) {
      for (const session of local.rows) {
        await refundVisitorReceipt(client, user, session.session_id, 'game');
        await client.query(
          'delete from bar_local_card_sessions where user_id=$1 and session_id=$2',
          [user, session.session_id],
        );
      }
    } else throw new AppError('bar_game_busy', 'Сначала заверши текущую партию в карты.', 409);
  }
}
