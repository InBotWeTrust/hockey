import { strict as assert } from 'node:assert';
import type { PoolClient } from 'pg';
import { expect, it } from 'vitest';
import {
  awardAt,
  defaultFunds,
  forecast,
  fundStandings,
  places,
  scopes,
} from '../../src/duel/amateur/funds.js';
import { createTestPool, hasIntegrationEnv } from '../helpers/testDb.js';

const rules = defaultFunds();
const years = 200;
type Scenario = {
  id: string;
  matches: number;
  players: number;
  contenders: number;
  neutral?: boolean;
  specialists?: boolean;
  draws?: number;
  skipOne?: boolean;
  varied?: boolean;
  chasing?: boolean;
};
const standard = { matches: 400, players: 23, contenders: 1 };
const scenarios: Scenario[] = [
  { ...standard, id: 'small', matches: 250 },
  { ...standard, id: 'single' },
  { ...standard, id: 'volume', neutral: true },
  { ...standard, id: 'two', contenders: 2 },
  { ...standard, id: 'three', contenders: 3 },
  { ...standard, id: 'four', contenders: 4 },
  { ...standard, id: 'chasing', contenders: 4, chasing: true },
  { ...standard, id: 'chasingVaried', contenders: 4, chasing: true, varied: true },
  { ...standard, id: 'specialists', specialists: true },
  { ...standard, id: 'fiveFormats', skipOne: true },
  { ...standard, id: 'varied', varied: true },
  { ...standard, id: 'draws', contenders: 3, draws: 0.1 },
  { ...standard, id: 'large', matches: 800, players: 46, contenders: 6 },
];
function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function shuffle(a: number[], random: () => number) {
  for (let i = a.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
type Match = { a: number; b: number; f: number; x: number; y: number };
function play(s: Scenario, random: () => number) {
  // Allocate both seats of every match. Keep the 90-game and 30-game profiles in each field.
  const volumes = [...Array<number>(s.contenders).fill(130), 90, 30];
  if (s.chasing) volumes.splice(0, 4, 130, 120, 110, 100);
  if (s.specialists) volumes.push(...Array<number>(6).fill(26));
  const seats = 2 * s.matches - volumes.reduce((a, b) => a + b, 0);
  const rest = s.players - volumes.length;
  volumes.push(...range(rest).map((i) => Math.floor(seats / rest) + Number(i < seats % rest)));
  const buckets = range(6).map(() => [] as number[]);
  const strength = range(s.players).map((i) =>
    !s.neutral &&
    (i < s.contenders || (s.specialists && i >= s.contenders + 2 && i < s.contenders + 8))
      ? 7 / 3
      : 1,
  );
  const specialist = (i: number) => s.specialists && i >= s.contenders + 2 && i < s.contenders + 8;
  const counts = range(s.players).map(() => new Uint8Array(6));
  for (const [i, n] of volumes.entries()) {
    const order = shuffle(range(6), random);
    for (let k = 0; k < n; k++) {
      let f = order[k % 6]!;
      if (s.varied)
        do {
          f = Math.floor(random() * 6);
        } while (counts[i]![f] === 26);
      if (s.skipOne && i === 0) f = order[k % 5]!;
      if (specialist(i)) f = i - s.contenders - 2;
      counts[i]![f]!++;
      buckets[f]!.push(i);
    }
  }
  // Pair odd buckets by moving a single seat of a casual player.
  const odd = shuffle(
    range(6).filter((f) => buckets[f]!.length % 2),
    random,
  );
  while (odd.length) {
    const from = odd.pop()!,
      to = odd.pop()!;
    const i = buckets[from]!.pop()!;
    assert(volumes[i]! < 90 && !specialist(i));
    buckets[to]!.push(i);
  }
  const games: Match[] = [];
  const days = range(s.players).map(() => new Uint8Array(30));
  const used = range(s.players).map(() => new Uint8Array(6));
  for (const [k, b] of buckets.entries()) {
    shuffle(b, random);
    for (let j = 0; j < b.length; j += 2) {
      const a = b[j]!;
      if (a === b[j + 1]) {
        // Swap with a seat outside this pair without creating another self-match.
        let z = Math.floor(random() * b.length);
        const start = z;
        while (b[z] === a || b[z ^ 1] === a) {
          z = (z + 1) % b.length;
          assert(z !== start, 'Cannot form a distinct pair');
        }
        b[j + 1] = b[z]!;
        b[z] = a;
      }
    }
    for (let j = 0; j < b.length; j += 2) {
      const a = b[j]!,
        c = b[j + 1]!;
      assert(a !== c);
      assert(++used[a]![k]! <= 26 && ++used[c]![k]! <= 26);
      const draw = random() < (s.draws ?? 0);
      const won = random() < strength[a]! / (strength[a]! + strength[c]!);
      games.push({ a, b: c, f: k + 1, x: draw ? 1 : won ? 3 : 0, y: draw ? 1 : won ? 0 : 3 });
    }
  }
  // Realize a legal 30-day calendar. At most five per day also bounds every week by 35.
  for (const i of shuffle(range(games.length), random)) {
    const { a, b } = games[i]!;
    let chosen = -1,
      best = 11;
    const offset = Math.floor(random() * 30);
    for (let j = 0; j < 30; j++) {
      const d = (offset + j) % 30;
      const x = days[a]![d]!,
        y = days[b]![d]!;
      if (x < 5 && y < 5 && x + y < best) {
        best = x + y;
        chosen = d;
        if (best === 0) break;
      }
    }
    assert(chosen >= 0);
    days[a]![chosen]!++;
    days[b]![chosen]!++;
  }
  for (const [i, n] of volumes.entries()) {
    assert(n <= 130 && days[i]!.reduce((v, w) => v + w, 0) === n);
  }
  assert.equal(games.length, s.matches);
  return games;
}

function standings(games: Match[], names: number[]) {
  const awards = names.map(() => 0);
  const podium = names.map(() => 0);
  const wins = names.map(() => 0);
  const overall = new Set<number>();
  const formatWinners = new Set<number>();
  const rows = scopes.map((key, f) => {
    const selected = f === 0 ? games : games.filter((g) => g.f === f);
    const table = names.map((name, i) => ({ i, name, points: 0, h2h: 0, matches: 0, wins: 0 }));
    for (const { a, b, x, y } of selected) {
      table[a]!.points += x;
      table[b]!.points += y;
      table[a]!.matches++;
      table[b]!.matches++;
      table[a]!.wins += Number(x === 3);
      table[b]!.wins += Number(y === 3);
    }
    for (const { a, b, x, y } of selected) {
      if (table[a]!.points === table[b]!.points) {
        table[a]!.h2h += x;
        table[b]!.h2h += y;
      }
    }
    const sorted = table
      .filter((t) => t.matches)
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.h2h - a.h2h ||
          b.matches - a.matches ||
          b.wins - a.wins ||
          a.name - b.name,
      );
    for (let j = 0; j < places(key, sorted.length); j++) {
      const i = sorted[j]!.i;
      awards[i]! += awardAt(rules[key], j + 1, selected.length).stars;
      if (f === 0) overall.add(i);
      else {
        formatWinners.add(i);
        podium[i]!++;
        if (j === 0) wins[i]!++;
      }
    }
    return sorted.map((t) => t.i);
  });
  const lead = rows[0]![0]!;
  const fund = awards.reduce((a, b) => a + b, 0);
  const paid = awards.filter((v) => v > 0).length;
  const extra = [...formatWinners].filter((i) => !overall.has(i)).length;
  assert.equal(paid, overall.size + extra);
  assert(fund > 0);
  return {
    rows,
    lead,
    fund,
    stars: awards[lead]!,
    wins: wins[lead]!,
    podium: podium[lead]!,
    extra,
    paid,
  };
}

function simulate(s: Scenario) {
  const random = generator(20261222);
  const histogram = range(7).map(() => 0);
  let defend = 0,
    sweepYear = 0,
    atLeastFour = 0,
    allPodiums = 0,
    majority = 0,
    total = 0,
    stars = 0,
    share = 0,
    paid = 0,
    extra = 0,
    top = 0;
  for (let y = 0; y < years; y++) {
    const names = shuffle(range(s.players), random);
    const leaders = range(s.players).map(() => 0);
    let sweep = 0;
    for (let m = 0; m < 12; m++) {
      const r = standings(play(s, random), names);
      leaders[r.lead]!++;
      histogram[r.wins]!++;
      if (r.wins === 6) sweep++;
      if (r.podium === 6) allPodiums++;
      if (2 * r.stars > r.fund) majority++;
      total += r.fund;
      stars += r.stars;
      share += r.stars / r.fund;
      paid += r.paid;
      extra += r.extra;
    }
    const best = Math.max(...leaders);
    if (best === 12) defend++;
    if (best === 12 && sweep === 12) sweepYear++;
    if (best >= 4) atLeastFour++;
    top += best;
  }
  const n = 12 * years;
  return {
    id: s.id,
    n,
    years,
    histogram,
    allPodiums,
    majority,
    defend,
    sweepYear,
    atLeastFour,
    top: top / years,
    fund: total / n,
    stars: stars / n,
    share: share / n,
    paid: paid / n,
    extra: extra / n,
  };
}

it.runIf(process.env.CAREER_OVERLAP === '1')(
  'samples competitive monthly fields under the duel caps',
  () => {
    for (const scenario of scenarios) {
      const sample = simulate(scenario);
      expect(sample.histogram.reduce((a, b) => a + b, 0)).toBe(sample.n);
      expect(sample.share).toBeGreaterThan(0);
      expect(sample.share).toBeLessThanOrEqual(1);
      expect(sample.allPodiums).toBeGreaterThanOrEqual(sample.histogram[6]!);
      expect(sample.sweepYear * 12).toBeLessThanOrEqual(sample.histogram[6]!);
      if (scenario.skipOne) expect(sample.histogram[6]).toBe(0);
      if (scenario.id === 'single' || scenario.id === 'three') {
        expect(sample.fund).toBe(810);
        expect(sample.histogram[6]).toBe(scenario.id === 'single' ? 2320 : 14);
      }
      console.log('OVERLAP', JSON.stringify(sample));
    }
  },
  120000,
);

// Use temporary tables with synthetic seats. The live query, tie-breakers and payouts come from the server.
async function compare(client: PoolClient, s: Scenario) {
  const random = generator(20261222);
  const names = shuffle(range(s.players), random);
  const games = play(s, random);
  const result = standings(games, names);
  await client.query('begin');
  try {
    await client.query(
      `create temp table users on commit drop as
      select (id-1)::text id,lpad(name,3,'0') display_name, null::text avatar_url
      from jsonb_array_elements_text($1::jsonb) with ordinality as n(name,id)`,
      [JSON.stringify(names)],
    );
    await client.query(
      `create temp table matches on commit drop as
      select row_number() over () id, a::text, b::text, ($2::text[])[f+1] kind,x,y
      from jsonb_to_recordset($1::jsonb) g(a int,b int,f int,x int,y int)`,
      [JSON.stringify(games), scopes],
    );
    await client.query(`
      create temp table amateur_duel_match on commit drop as
        select id,a challenger_user_id,b opponent_user_id,'settled' status, true ranked, 'ordinary' source,
        '2026-09' season_key,kind duel_kind from matches;
      create temp table amateur_duel_participant on commit drop as
        select id match_id, user_id, 'completed' state, 1 shots_taken
        from matches cross join lateral (values(a),(b)) p(user_id);
      create temp table amateur_duel_rating_match on commit drop as
        select id match_id, user_id, '2026-09' season_key,points,(points=3)::int wins,
        (points=1)::int draws,(points=0)::int losses,0 goals_for,0 goals_against,1 active_duration_seconds
        from matches cross join lateral (values(a,x),(b,y)) p(user_id,points);`);
    const tables = await fundStandings(client, '2026-09', false);
    for (const [f, key] of scopes.entries()) {
      expect(tables.get(key)!.map((r) => Number(r.user_id))).toEqual(result.rows[f]);
    }
    const prizes = names.map((_, i) => forecast(tables, rules, 'overall', String(i), false).total);
    expect(prizes[result.lead]!.stars).toBe(result.stars);
    expect(prizes.reduce((a, b) => a + b.stars, 0)).toBe(result.fund);
    expect(prizes.filter((p) => p.stars > 0)).toHaveLength(result.paid);
    expect(prizes.filter((p) => p.coins > 0)).toHaveLength(3);
  } finally {
    await client.query('rollback');
  }
}
it.runIf(hasIntegrationEnv && process.env.CAREER_OVERLAP === '1')(
  'checks each field against SQL rankings and server forecasts',
  async () => {
    const pool = createTestPool();
    const client = await pool.connect();
    try {
      for (const s of scenarios) await compare(client, s);
    } finally {
      client.release();
      await pool.end();
    }
  },
  30000,
);
