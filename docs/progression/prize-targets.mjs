// Offline design comparison only. No database or live settings are involved.
import {
  classicTeam,
  amateurActivity,
  initialAmateurFatigue,
  applyAmateurLoad,
} from '../../packages/game-core/dist/index.js';
import { activityWear } from '../../packages/server/test/onboarding/activityWear.ts';
import { slots, initialEconomy } from '../../packages/server/src/progression/economy.ts';
import {
  ordinaryDuelReward,
  DEFAULT_ORDINARY_REWARD_SETTINGS,
} from '../../packages/server/src/duel/amateur/ordinaryReward.ts';
import assert from 'node:assert/strict';
import { tournamentEstimate } from '../../packages/server/src/admin/estimateEconomy.ts';
import { defaultFunds, awardAt } from '../../packages/server/src/duel/amateur/funds.ts';
const gear = initialEconomy().gear;
const formats = ['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'];
const cadence = [
  [90, 180],
  [72, 180],
  [102, 240],
  [60, 150],
  [96, 240],
  [60, 150],
];
function simulate(n, level) {
  let played = 0,
    stars = 0,
    coins = 0,
    xp = 2200,
    duelXP = 0,
    earned = 0,
    wins = 0;
  for (let day = 0; day < 30; day++) {
    let player = initialAmateurFatigue(),
      keeper = initialAmateurFatigue();
    const athlete = (load) => ({
      levels: [level, level, level],
      forms: [100, 100, 100],
      fatigue: load.total,
    });
    function play(event) {
      const team = classicTeam(
        athlete(player),
        athlete(keeper),
        Object.fromEntries(slots.map((s) => [s, 3])),
      );
      const { need, demand } = activityWear(event, team);
      slots.forEach((s, i) => {
        const item = gear[s][2],
          q = need[i] / item.resource / (s === 'nutrition' ? 60000 : 1);
        if (event.kind === 'duel') {
          stars += q * item.stars;
          coins += q * item.coins;
        }
      });
      const activity = amateurActivity(event);
      player = applyAmateurLoad(
        player,
        activity.player,
        20 + 0.8 * level,
        demand.playerNutritionMs ? 0.09 : 0,
      );
      keeper = applyAmateurLoad(
        keeper,
        activity.goalie,
        20 + 0.8 * level,
        demand.goalieNutritionMs ? 0.09 : 0,
      );
    }
    play({ kind: 'daily', shots: 90, activeMs: 187000 });
    play({ kind: 'open', shots: 100, ownGoalie: true, activeMs: 140000 });
    play({
      kind: 'goalie',
      skill: ['speed', 'defense', 'endurance'][day % 3],
      shots: [40, 30, 90][day % 3],
      quality: 2 / 3,
      activeMs: 40000,
    });
    xp += 3;
    while (played < Math.floor(((day + 1) * n) / 30)) {
      const i = played % 6,
        [shots, seconds] = cadence[i],
        win = (played * 37 + 9) % n < Math.round(n * 0.7);
      if (win) wins++;
      const r = ordinaryDuelReward(
        DEFAULT_ORDINARY_REWARD_SETTINGS,
        win ? 'win' : 'loss',
        xp,
        (((played * 7 + 6) % 20) + 1) * 100,
        true,
      );
      earned += r.stars;
      xp += r.experience;
      duelXP += r.experience;
      play({ kind: 'duel', format: formats[i], shots, faced: shots, activeMs: seconds * 1000 });
      played++;
    }
  }
  return {
    level,
    played,
    wins,
    duelXP,
    earned,
    stars,
    coins,
    rate: coins / stars,
    net: coins * (1 - earned / stars),
  };
}

const choices = [
  null,
  [
    [100, 55, 30],
    [100, 55, 30],
  ],
  [
    [100, 60, 40],
    [100, 60, 40],
  ],
];
// null keeps the unmodified admin recommendation. Proposed playoff targets
// cover both stages from seed eight. Stars can replace wear but not the entry fee.
function scenario(cfg, len, kind, seed = 8, tier = 2) {
  const plan = cfg.plans[len - 3],
    fee = cfg.tour.fee,
    [r, p] = plan.stages;
  function combine(a, b) {
    return { coins: a.coins + b.coins, stars: a.stars + b.stars };
  }
  const wear = combine(r.tiers[2], p.tiers[2]),
    target = wear.coins + fee;
  const actual = combine(r.tiers[tier], p.tiers[tier]);
  const val = (w, s) => (w.stars > 0 ? w.coins * Math.min(1, s / w.stars) : 0);
  const prize = (stars, coins) => ({
    stars,
    coins: Math.max(0, 100 * Math.ceil(coins / 100 - 1e-8)),
  });
  let R = r.prizes,
    P = p.prizes;
  if (kind) {
    const [regular, playoff] = kind;
    R = R.map((t, i) =>
      prize(
        t.stars,
        ((regular[i] || 0) * (r.tiers[2].coins + fee)) / 100 - val(r.tiers[2], t.stars),
      ),
    );
    const prior = R[7];
    P = P.map((t, i) =>
      prize(
        t.stars,
        ((playoff[i] || 0) * target) / 100 - val(wear, t.stars + prior.stars) - prior.coins,
      ),
    );
  }
  const budget = [...R, ...P].reduce(combine);
  const results = P.map((t) => {
    const both = combine(R[seed - 1], t),
      cost = actual.coins + fee;
    const covered = both.coins + val(actual, both.stars);
    return {
      ...both,
      cost,
      covered,
      percent: Math.round((1000 * covered) / cost) / 10,
      gap: Math.max(0, Math.ceil(cost - covered - 1e-8)),
    };
  });
  return {
    regular: R,
    playoff: P,
    budget,
    total: budget.coins + 50 * budget.stars,
    min: Math.ceil((budget.coins + 50 * budget.stars) / fee),
    results,
  };
}
const f = defaultFunds();
const duels = [50, 100].flatMap((level) => [60, 90, 130].map((n) => simulate(n, level)));
const elite = duels.at(-1);
assert.equal(elite.wins, 91);
assert.equal(elite.earned, 182);
assert.equal(elite.duelXP, 221);
for (const games of [200, 250, 400, 800]) {
  const total = Array.from({ length: 6 }, (_, i) => Math.floor((games + i) / 6));
  assert.equal(
    total.reduce((x, y) => x + y),
    games,
  );
  const awards = [1, 2, 3].map((p) => awardAt(f.overall, p, games));
  const sweep = total.reduce((sum, n) => sum + awardAt(f.classic, 1, n).stars, 0);
  const coverage = duels.map((d) =>
    [...awards, { ...awards[0], stars: awards[0].stars + sweep }].map(
      (t) => +((100 * (t.coins + t.stars * d.rate)) / d.net).toFixed(1),
    ),
  );
  console.log('RATING', JSON.stringify({ games, awards, sweep, coverage }));
}
console.log('WEAR', JSON.stringify(duels));
for (const xp of [0, 10, 15, 30]) {
  const scale = {
    ...f.classic,
    awards: f.classic.awards.map((a, i) => ({ ...a, experience: i === 0 ? xp : 0 })),
  };
  const byGames = [0, 10, 25, 41, 42, 50, 100].map((n) => awardAt(scale, 1, n).experience);
  assert.equal(byGames.at(-1), xp);
  const next = ordinaryDuelReward(
    DEFAULT_ORDINARY_REWARD_SETTINGS,
    'win',
    2200 + 6 * xp,
    2100,
    true,
  );
  console.log('XP', JSON.stringify({ xp, byGames, sweep: 6 * xp, next }));
}
for (const [participantLimit, fee, headToHead] of [
  [16, 10000, false],
  [8, 5000, false],
  [16, 10000, true],
  [32, 12500, false],
]) {
  const input = initialEconomy();
  const tour = {
    ...input.tour,
    fullPath: false,
    cover: [150, 80, 50],
    participantLimit,
    fee,
    headToHead,
    days: headToHead ? 15 : 13,
  };
  const cfg = { tour, plans: tournamentEstimate({ ...input, tour }) };
  const current = tournamentEstimate({
    ...input,
    tour: { ...tour, fullPath: true, cover: [100, 55, 30] },
  });
  for (const len of [3, 4, 5]) {
    const proposed = scenario(cfg, len, choices[1]);
    const actual = current[len - 3];
    assert.deepEqual(
      actual.stages.map((stage) => stage.prizes.map(({ coins, stars }) => ({ coins, stars }))),
      [proposed.regular, proposed.playoff],
    );
    const rows = choices.map((k) => {
      const s = scenario(cfg, len, k);
      if (k) assert.equal(s.results[0].gap, 0);
      assert.equal(s.budget.stars, 273);
      return {
        cost: s.total,
        paid: s.min,
        regular: s.regular.slice(0, 3).map((t) => t.coins),
        playoff: s.playoff.map((t) => t.coins),
        percent: s.results.map((t) => t.percent),
        short: s.results[0].gap,
        both: scenario(cfg, len, k, 1).results[0].percent,
      };
    });
    if (!headToHead && participantLimit === 16) {
      const award = scenario(cfg, len, choices[1]).results[0];
      const pct = cfg.plans.map(({ stages: [r, p] }) => {
        const wear = r.tiers[2].coins + p.tiers[2].coins;
        const stars = r.tiers[2].stars + p.tiers[2].stars;
        const covered = award.coins + wear * Math.min(1, award.stars / stars);
        return +((100 * covered) / (fee + wear)).toFixed(1);
      });
      if (len === 4) assert.equal(pct[2], 89.7);
      if (len === 5) assert.equal(pct[1], 111.6);
      console.log('FIXED', JSON.stringify({ planned: len, coverageByActualLength: pct }));
    }
    if (!headToHead && participantLimit === 16 && len === 4) {
      assert.equal(rows[0].short, 12683);
      assert.equal(rows[1].cost, 117750);
      assert.equal(rows[1].playoff[0], 37900);
    }
    console.log('CUP', JSON.stringify({ participantLimit, fee, headToHead, len, rows }));
  }
}
