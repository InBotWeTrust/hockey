import type { Pool } from 'pg';
import { expect } from 'vitest';
import { claimCurrentAchievementStage } from '../../src/achievements/claimStage.js';
import { careerBarCatalog } from '../../src/achievements/careerBarCatalog.js';
import { duelFormatKey } from '../../src/achievements/duelFormatCatalog.js';
import { satisfiesTarget } from '../../src/achievements/stageProgress.js';
import {
  ordinaryDuelReward,
  type OrdinaryRewardSettings,
} from '../../src/duel/amateur/ordinaryReward.js';
import { profiles } from './careerProfile.js';
import type { Match } from './monthLeague.js';

type Item = { id: string; chargesPerPurchase: number; starPrice: number; currencyPrice: number };
type Pack = { coins: number; rub: number };
type Stage = {
  id: string;
  target: Record<string, number | string | boolean>;
  stars: number;
  coins: number;
  xp: number;
};
type Prize = { rank: number; total: { stars: number; coins: number; experience: number } };
export type MonthDay = { day: number; spent: number[]; games: { game: Match; rivalXp: number }[] };

const proposed = (
  [
    [7500, 149],
    [16000, 299],
    [25000, 449],
    [41500, 699],
    [92000, 1490],
    [190000, 2990],
    [360000, 5490],
    [700000, 9990],
  ] as const
).map(([coins, rub]) => ({ coins, rub }));

// Minimize cash outlay for this month. Keep excess coins for the next one.
export function topUp(shortage: number, packs: Pack[]) {
  const cache = new Map<number, Pack>();
  function solve(left: number): Pack {
    if (left <= 0) return { coins: 0, rub: 0 };
    const known = cache.get(left);
    if (known) return known;
    const best = packs
      .map((p) => {
        const rest = solve(left - p.coins);
        return { coins: p.coins + rest.coins, rub: p.rub + rest.rub };
      })
      .sort((a, b) => a.rub - b.rub || b.coins - a.coins)[0]!;
    cache.set(left, best);
    return best;
  }
  return solve(shortage);
}

// Each whole item uses one currency. No borrowing against tomorrow's wins or monthly prizes.
export function payment(
  days: { items: Pick<Item, 'starPrice' | 'currencyPrice'>[]; income: number }[],
  startingStars: number,
) {
  let available = startingStars;
  let plans = new Map([[0, 0]]);
  for (const { items, income } of days) {
    for (const item of items) {
      const next = new Map<number, number>();
      const add = (stars: number, coins: number) => {
        if (stars <= available && coins < (next.get(stars) ?? Infinity)) next.set(stars, coins);
      };
      for (const [stars, coins] of plans) {
        add(stars, coins + item.currencyPrice);
        add(stars + item.starPrice, coins);
      }
      plans = next;
    }
    available += income;
  }
  const [stars, coins] = [...plans].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]!;
  return { stars, coins };
}

export async function budgetRules(pool: Pool) {
  const { rows } = await pool.query<Stage>(`
    select a.id,s.target,s.reward_stars::int stars,s.reward_currency::int coins,s.reward_experience::int xp
    from achievements a join achievement_stages s on a.id=s.achievement_id
    where a.availability='active' and s.is_enabled order by a.id,s.stage_number`);
  const stages = new Map<string, Stage[]>();
  for (const row of rows) {
    if (!stages.has(row.id)) stages.set(row.id, []);
    stages.get(row.id)!.push(row);
  }
  const first = await pool.query<Stage>(`select id,'{}'::jsonb target,reward_stars::int stars,
    reward_currency::int coins,reward_experience::int xp from achievements
    where id='first-training' and availability='active'`);
  stages.set('first-training', first.rows);
  const { rows: packs } = await pool.query<Pack>(
    'select coin_amount::int coins,price_rub rub from coin_packages where is_active order by sort_order',
  );
  return { stages, packs };
}

type Rules = Awaited<ReturnType<typeof budgetRules>>;
export type Input = {
  starter: Item[];
  tier: number;
  days: MonthDay[];
  items: Item[];
  prize: Prize;
  duel: OrdinaryRewardSettings;
  rules: Rules;
};

export function projectBudget(
  { tier, days, items, prize, duel, rules, starter }: Input,
  packs: Pack[],
  bar: 'draft' | 'current' | 'none' | 'exhausted',
  tournament?: { fee: number; extra: number[][] },
) {
  const profile = profiles[tier]!;
  const catalog = new Map(rules.stages);
  if (bar === 'draft') {
    for (const d of careerBarCatalog()) {
      catalog.set(
        d.id,
        d.levels.map((l) => ({
          id: d.id,
          target: { total: l.target },
          stars: l.stars,
          coins: 0,
          xp: l.experience,
        })),
      );
    }
  }
  const claimed = new Map<string, number>();
  const formats = new Map<string, { wins: number; streak: number }>();
  let experience: number = profile.xp;
  // Account experience predating this equipment scenario has already paid its milestones.
  claimed.set(
    'career-experience',
    catalog
      .get('career-experience')!
      .filter((s) => satisfiesTarget({ total: experience }, s.target)).length,
  );
  let goals = 100,
    streak = 0,
    previous = -2,
    fitness = 0,
    consecutiveWins = 0,
    visits = 0;
  let stars = 0,
    coins = 0;
  const stock = items.map((item, i) => (item.id === starter[i]!.id ? item.chargesPerPurchase : 0));
  const accuracy = [0.45, 0.6, 2 / 3][tier]!;
  const periods = [];
  const calendar = new Map(days.map((d) => [d.day, d]));
  for (let month = 0; month < (tournament ? 1 : 2); month++) {
    const start = { stars, coins };
    const receipts: Record<string, number> = {};
    const orders = [];
    let earned = 0,
      duels = 0,
      awardCoins = 0;
    const claim = (id: string, progress: Stage['target']) => {
      if (bar === 'exhausted') return false;
      const list = catalog.get(id);
      if (!list?.length) throw Error('Missing achievement: ' + id);
      const n = claimed.get(id) ?? 0;
      const stage = list[n];
      if (!stage || !satisfiesTarget(progress, stage.target)) return false;
      claimed.set(id, n + 1);
      earned += stage.stars;
      experience += stage.xp;
      awardCoins += stage.coins;
      receipts[id] = (receipts[id] ?? 0) + stage.stars;
      return true;
    };
    for (let day = 0; day < 30; day++) {
      const session = calendar.get(day);
      const additional = tournament?.extra[day];
      if (!session && !additional) continue;
      const before = earned;
      const needed: Item[] = [];
      for (const [index, item] of items.entries()) {
        stock[index] = stock[index]! - (session?.spent[index] ?? 0) - (additional?.[index] ?? 0);
        while (stock[index]! < -1e-6) {
          needed.push(item);
          stock[index] = stock[index]! + item.chargesPerPurchase;
        }
      }
      // Isolate tournament costs without inventing shot outcomes or bonus milestones.
      if (!session) {
        orders.push({ items: needed, income: 0 });
        continue;
      }
      const { games } = session;
      const date = month * 30 + day;
      if (date !== previous + 1) {
        streak = 0;
        fitness = 0;
      }
      previous = date;
      goals += Math.round(90 * accuracy);
      earned += 3;
      experience += 3;
      claim('first-training', {});
      claim('career-streak', { days: ++streak });
      if (claim('keeping-fit', { days: ++fitness, minimumAccuracyPercent: accuracy * 100 }))
        fitness = 0;
      let training = true,
        afterTraining = 0;
      for (const { game, rivalXp } of games) {
        const reward = ordinaryDuelReward(
          duel,
          game.won ? 'win' : 'loss',
          experience,
          rivalXp,
          true,
        );
        const gap = rivalXp - experience;
        experience += reward.experience;
        earned += reward.stars;
        duels += reward.stars;
        goals += Math.round(game.shots * accuracy);
        const format = duelFormatKey(game.format, {})!;
        const state = formats.get(format) ?? { wins: 0, streak: 0 };
        formats.set(format, state);
        if (!game.won) {
          training = false;
          consecutiveWins = state.streak = 0;
          continue;
        }
        claim('duel-format-' + format + '-wins', { total: ++state.wins });
        claim('duel-format-' + format + '-streak', { total: ++state.streak });
        claim('underdog', { minimumExperienceDifference: gap });
        claim('hunter-streak', { wins: ++consecutiveWins });
        claim('dangerous-host', { wins: consecutiveWins, role: 'host' });
        if (
          training &&
          claim('training-before-battle', {
            wins: ++afterTraining,
            requiresCompletedTraining: true,
          })
        )
          training = false;
      }
      if (bar !== 'none') {
        claim('bar-44-social', { total: ++visits });
        claim('bar-1-online', { total: Math.floor(visits / 2) });
      }
      claim('career-goals', { total: goals });
      claim('career-experience', { total: experience });
      orders.push({ items: needed, income: earned - before });
    }
    const beforeClose = earned;
    const cost = orders.flatMap((d) => d.items).reduce((sum, i) => sum + i.starPrice, 0);
    const paid = payment(orders, stars);
    const fee = tournament?.fee ?? 0;
    const bought = topUp(paid.coins + fee - coins, packs);
    const place = prize.rank;
    if (place <= 3)
      claim(place === 1 ? 'monthly-top-1' : 'monthly-top-3', { placements: month + 1 });
    experience += prize.total.experience;
    claim('career-experience', { total: experience });
    const income = earned + prize.total.stars;
    stars += income - paid.stars;
    coins += awardCoins + prize.total.coins + bought.coins - paid.coins - fee;
    expect(Math.min(stars, coins)).toBeGreaterThanOrEqual(0);
    expect(paid.stars).toBeLessThanOrEqual(start.stars + beforeClose);
    const milestones = Object.values(receipts).reduce((a, b) => a + b, 0);
    expect(income).toBe(3 * days.length + duels + milestones + prize.total.stars);
    periods.push({
      cost,
      duels,
      milestones,
      beforeClose,
      prizes: prize.total.stars,
      income,
      net: income - cost,
      coinIncome: awardCoins + prize.total.coins,
      paid,
      bought,
      end: { stars, coins },
      receipts,
    });
  }
  return periods;
}

export function checkBudget(input: Input, initial: number, next: number, count: number) {
  const { rules, tier } = input;
  const noPrize = { ...input, prize: { rank: 99, total: { stars: 0, coins: 0, experience: 0 } } };
  for (const [mode, scenario] of [
    ['outside', noPrize],
    ['placed', input],
  ] as const) {
    const months = projectBudget(scenario, rules.packs, 'draft');
    const proposedRub = projectBudget(scenario, proposed, 'draft').map((m) => m.bought.rub);
    const exhausted = projectBudget(scenario, rules.packs, 'exhausted').map((m) => [
      m.income,
      m.bought.rub,
    ]);
    const common = projectBudget({ ...scenario, items: input.starter }, rules.packs, 'draft').map(
      (m) => [m.cost, m.bought.rub],
    );
    const current = projectBudget(scenario, rules.packs, 'current').map((m) => m.income);
    const withoutBar = projectBudget(scenario, rules.packs, 'none').map((m) => m.income);
    expect(months.map((m) => m.cost)).toEqual([initial, next]);
    expect(months[0]!.beforeClose).toBe([225, 470, 605][tier]);
    expect(months[0]!.bought.rub).toBe([0, 1297, 3587][tier]);
    expect(months[1]!.bought.rub).toBe(
      (mode === 'outside' ? [0, 1146, 3139] : [0, 0, count === 250 ? 848 : 0])[tier],
    );
    expect(months.map((m) => m.receipts['first-training'] ?? 0)).toEqual([2, 0]);
    expect(months.map((m) => m.receipts['bar-44-social'] ?? 0)).toEqual([4, tier === 0 ? 0 : 5]);
    expect(months.map((m) => m.receipts['amateur-ticket'] ?? 0)).toEqual([0, 0]);
    expect(months[0]!.income - months[0]!.beforeClose).toBeGreaterThanOrEqual(
      scenario.prize.total.stars,
    );
    console.log(
      'BUDGET',
      JSON.stringify({
        tier,
        count,
        mode,
        months,
        proposedRub,
        current,
        withoutBar,
        exhausted,
        common,
      }),
    );
  }
}

// Compare the placement component to a real claim after the rating has closed.
export async function verifyPlacement(pool: Pool, user: string, prize: Prize, rules: Rules) {
  const id = prize.rank === 1 ? 'monthly-top-1' : 'monthly-top-3';
  const client = await pool.connect();
  try {
    await client.query('begin');
    const before = await client.query(
      `select xp, balance::int coins from users u join user_currency_account c on c.user_id=u.id where u.id=$1`,
      [user],
    );
    const eligible = await client.query(
      `select achievement_id from user_achievement_stages where user_id=$1
      and achievement_id in ('monthly-top-1','monthly-top-3') and completed_at is not null and claimed_at is null`,
      [user],
    );
    expect(eligible.rows.map((r) => r.achievement_id)).toEqual(prize.rank <= 3 ? [id] : []);
    if (prize.rank <= 3) {
      const result = await claimCurrentAchievementStage(client, user, id, new Date());
      const level = rules.stages.get(id)![0]!;
      expect(result.rewards).toMatchObject({
        stars: level.stars,
        currency: level.coins,
        experience: level.xp,
      });
      expect(result.balances.starBalance).toBe(before.rows[0].xp + level.stars);
      expect(result.balances.currencyBalance).toBe(before.rows[0].coins + level.coins);
    }
  } finally {
    await client.query('rollback');
    client.release();
  }
}
