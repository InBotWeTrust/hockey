import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import { duelCapacity, reserveDuelCapacity } from '../../src/duel/amateur/admission.js';
import {
  defaultFunds,
  forecast,
  fundStandings,
  matchesPlayed,
  scopes,
} from '../../src/duel/amateur/funds.js';
import { reconcileCompletedMonthlyRating } from '../../src/duel/amateur/monthlyRewards.js';
import {
  DEFAULT_ORDINARY_REWARD_SETTINGS,
  ordinaryDuelReward,
} from '../../src/duel/amateur/ordinaryReward.js';
import { getGameSettings } from '../../src/duel/gameSettings.js';

export const formats = [
  'classic',
  'express',
  'express_plus',
  'sniper',
  'marathon',
  'rhythm',
] as const;
export type Match = {
  id: string;
  start: number;
  player: string;
  rival: string;
  format: (typeof formats)[number];
  won: boolean;
  shots: number;
  faced: number;
  seconds: number;
};

// Stage completed results, not live shot requests. A match contributes exactly two rating rows.
async function stage(pool: Pool, games: Match[], season: string) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { limits } = (await getGameSettings(client)).amateur;
    for (const g of games.sort((a, b) => a.start - b.start)) {
      const at = new Date(g.start);
      await client.query(
        `insert into amateur_duel_match
       (id,challenger_user_id,opponent_user_id,status,season_key,rules_snapshot,match_seed,starts_at,ends_at,game_core_version,duel_kind)
       values ($1,$2,$3,'settled',$4,'{}','month',$5,$5::timestamptz+$7::int*interval '1 second',1,$6)`,
        [g.id, g.player, g.rival, season, at, g.format, g.seconds],
      );
      await reserveDuelCapacity(client, g.id, [g.player, g.rival], g.format, limits, at);
      await client.query(
        `insert into amateur_duel_participant(match_id,user_id,side,state,shots_taken)
      values ($1,$2,'challenger','completed',$4),($1,$3,'opponent','completed',$5)`,
        [g.id, g.player, g.rival, g.shots, g.faced],
      );
      await client.query(
        `insert into amateur_duel_rating_match(match_id,user_id,season_key,points,wins,losses,active_duration_seconds)
      values ($1,$2,$4,3*$5::int,$5,$6,$7),($1,$3,$4,3*$6::int,$6,$5,$7)`,
        [g.id, g.player, g.rival, season, Number(g.won), Number(!g.won), g.seconds],
      );
    }
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

export async function checkLeague(
  pool: Pool,
  players: string[],
  rivals: string[],
  games: Match[],
  season: string,
  count: number,
) {
  const monthStart = Date.parse(season + '-01T18:00:00+03:00');
  const boundary = new Date(monthStart + 30 * 86400000 - 18 * 3600000);
  const rules = defaultFunds();
  const version = await pool.query(
    'insert into duel_fund_version(effective_month,rules) values ($1,$2) returning version',
    [season, rules],
  );
  try {
    const background = Array.from(
      { length: count - games.length },
      (_, i): Match => ({
        id: randomUUID(),
        start: monthStart + 86400000 * Math.floor(i / 5) - 3600000 * (1 + (i % 5)),
        player: rivals[(i * 2) % 20]!,
        rival: rivals[(i * 2 + 1 + 2 * Math.floor(i / 10)) % 20]!,
        format: formats[i % 6]!,
        won: i % 3 === 0,
        shots: 60,
        faced: 60,
        seconds: 180,
      }),
    );
    await stage(pool, [...games, ...background], season);
    const client = await pool.connect();
    try {
      const { limits } = (await getGameSettings(client)).amateur;
      const end = new Date(boundary.getTime() - 1);
      expect((await duelCapacity(client, players[2]!, 'classic', limits, end)).reason).toBe(
        'monthly',
      );
      expect((await duelCapacity(client, players[2]!, 'classic', limits, boundary)).available).toBe(
        8,
      );
    } finally {
      client.release();
    }
    const preview = async (closed: boolean) => {
      const tables = await fundStandings(pool, season, closed);
      const totals = scopes.map((scope) => matchesPlayed(tables.get(scope)!));
      expect(totals[0]).toBe(count);
      expect(totals.slice(1).reduce((a, b) => a + b, 0)).toBe(count);
      const results = players.map((user, index) => {
        const row = tables.get('overall')!.find((r) => r.user_id === user)!;
        expect(row.matches_played).toBe([30, 90, 130][index]);
        expect(row.wins).toBe([12, 45, 91][index]);
        const { personal, total } = forecast(tables, rules, 'overall', user, closed);
        return {
          rank: row.place,
          total,
          awards: personal.map((p) => [p.scope, p.place, p.value.stars]),
        };
      });
      console.log('MONTHTEST league', JSON.stringify({ closed, totals, results }));
      return results;
    };
    const full = await preview(false);
    expect(full.map((p) => p.total.stars)).toEqual(count === 250 ? [49, 157, 313] : [0, 200, 440]);
    expect(full.map((p) => p.total.coins)).toEqual(
      count === 250 ? [33800, 61300, 110600] : [0, 98000, 177000],
    );
    expect(full[2]!.total.experience).toBe(count === 250 ? 48 : 60);
    const balances = async () =>
      Promise.all(
        players.map(async (user) => {
          const { rows } = await pool.query(
            `select u.xp stars,u.experience,coalesce(c.balance,0) coins,coalesce(t.balance,0) tokens
         from users u left join user_currency_account c on c.user_id=u.id
         left join user_reward_token_account t on t.user_id=u.id where u.id=$1`,
            [user],
          );
          return rows[0] as (typeof full)[number]['total'];
        }),
      );
    const before = await balances();
    await reconcileCompletedMonthlyRating(pool, new Date(boundary.getTime() - 1));
    expect(await balances()).toEqual(before);
    await reconcileCompletedMonthlyRating(pool, boundary);
    await reconcileCompletedMonthlyRating(pool, boundary);
    expect(await preview(true)).toEqual(full);
    const after = await balances();
    for (const [i, result] of full.entries()) {
      for (const field of ['coins', 'stars', 'tokens', 'experience'] as const) {
        expect(after[i]![field] - before[i]![field]).toBe(result.total[field]);
      }
    }
    // Use the winner's actual credited difference to replay the next matchup.
    const delta = after[2]!.experience - before[2]!.experience;
    const next = (bonus: number) =>
      ordinaryDuelReward(DEFAULT_ORDINARY_REWARD_SETTINGS, 'win', 2200 + bonus, 2100, true);
    expect(next(delta)).toEqual({ category: 'equal', stars: 3, experience: 3 });
    expect(next(180)).toEqual({ category: 'weaker', stars: 2, experience: 2 });
    return full;
  } finally {
    await pool.query('delete from duel_fund_month where version=$1', [version.rows[0].version]);
    await pool.query('delete from duel_fund_version where version=$1', [version.rows[0].version]);
  }
}
