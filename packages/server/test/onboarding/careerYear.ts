import { exerciseFor, simulateGym } from './gymSimulation.js';
import {
  amateurActivity,
  amateurSkillLevel,
  amateurDuelSpeed,
  applyAmateurLoad,
  classicTeam,
  closeAmateurFormDay,
  effectiveAmateurSkill,
  initialAmateurFatigue,
  initialAmateurForm,
  restAmateur,
  useAmateurRecovery,
  type AmateurActivity,
} from '@hockey/game-core';
import { expect } from 'vitest';
import { awardAt, defaultFunds } from '../../src/duel/amateur/funds.js';
import { slots } from '../../src/progression/economy.js';
import { buildTournamentEconomyPreset } from '../../src/tournament/economyPreset.js';
import { projectBudget, type BudgetMonth, type Input, type MonthDay } from './monthBudget.js';
import { matchWear } from './tournamentBudget.js';
import { activityWear } from './activityWear.js';

const zero = { rank: 99, total: { coins: 0, stars: 0, experience: 0 } };
const cup = buildTournamentEconomyPreset(16);
const round = (v: number) => Number(v.toFixed(1));
type Options = { simulated?: boolean; skipAfterCap?: boolean; recovery?: Input['items'][number] };

function develop(input: Input, options: Options = {}) {
  const { tier, days } = input;
  const skills = Array.from({ length: 6 }, () => ({
    units: 0,
    form: initialAmateurForm(),
    load: 0,
    quality: 0,
  }));
  const kit = Object.fromEntries(slots.map((s) => [s, tier + 1]));
  const credit = (activity: ReturnType<typeof amateurActivity>) => {
    activity.skills.forEach((g, i) => {
      const s = skills[i]!;
      s.units = Math.min(624000, s.units + g.units);
      s.load += g.load;
      s.quality += g.workoutQuality;
    });
  };
  for (let lesson = 1; lesson <= 7; lesson++)
    credit(amateurActivity({ kind: 'lesson', lesson, firstCompletion: true }));
  const levels = () => skills.map((s) => amateurSkillLevel(s.units));
  const forms = () => skills.map((s) => s.form.percent);
  const endurance = (i: number) =>
    Math.round(20 + 0.8 * effectiveAmateurSkill(levels()[i]!, forms()[i]!));
  let cap = 0,
    active = 0;
  const months = [];
  const gym = { barbell: 0, run: 0, completed: 0, attempts: 0 };
  const calendar = new Map(days.map((d, i) => [d.day, { d, i }]));
  for (let m = 0; m < 12; m++) {
    const sessions: MonthDay[] = [];
    let peak = 0,
      kits = 0;
    for (let day = 0; day < 30; day++) {
      const session = calendar.get(day);
      if (session) {
        const { d, i } = session;
        const spent = slots.map(() => 0);
        let player = initialAmateurFatigue(),
          goalie = initialAmateurFatigue();
        const train = !(options.skipAfterCap && cap);
        const play = (event: AmateurActivity) => {
          const levelsNow = levels(),
            formsNow = forms();
          const team = classicTeam(
            { levels: levelsNow.slice(0, 3), forms: formsNow.slice(0, 3), fatigue: player.total },
            { levels: levelsNow.slice(3), forms: formsNow.slice(3), fatigue: goalie.total },
            kit,
          );
          const { need, demand } = activityWear(event, team);
          need.forEach((n, j) => {
            spent[j] = spent[j]! + n;
          });
          const result = amateurActivity(event);
          const discount = [0.03, 0.06, 0.09][tier]!;
          player = applyAmateurLoad(
            player,
            result.player,
            endurance(2),
            demand.playerNutritionMs ? discount : 0,
          );
          goalie = applyAmateurLoad(
            goalie,
            result.goalie,
            endurance(5),
            demand.goalieNutritionMs ? discount : 0,
          );
          peak = Math.max(peak, player.total, goalie.total);
          credit(result);
        };
        play({ kind: 'daily', shots: 90, activeMs: 187000 });
        if (train) {
          play({ kind: 'open', shots: 100, ownGoalie: true, activeMs: 140000 });
          play({
            kind: 'goalie',
            skill: (['speed', 'defense', 'endurance'] as const)[active % 3]!,
            shots: [40, 30, 90][active % 3]!,
            quality: 2 / 3,
            activeMs: 40000,
          });
        }
        const recovery = options.recovery && i % 7 === 6 ? options.recovery : undefined;
        for (const [j, { game }] of d.games.entries()) {
          if (recovery && j === d.games.length - 1) {
            const next = useAmateurRecovery({ player, goalie, recoveries: 1 }, 'player');
            expect(next.recoveries).toBe(0);
            player = next.player;
            kits++;
          }
          play({
            kind: 'duel',
            format: game.format,
            shots: game.shots,
            faced: game.faced,
            activeMs: game.seconds * 1000,
          });
        }
        if (train && options.simulated) {
          const exercise = active % 2 ? 'run' : 'barbell';
          const value = (i: number) => effectiveAmateurSkill(levels()[i]!, forms()[i]!);
          const athlete = {
            strength: value(0),
            endurance: value(2),
            fatigue: player.total,
            local: 0,
            attempts: 0,
          };
          const config = exerciseFor(exercise, athlete);
          const { score } = simulateGym({ config, athlete, seed: active + 1 });
          gym.attempts++;
          if (score) {
            gym[exercise] += score.quality * 13;
            if (score.completed) gym.completed++;
            play({ kind: 'gym', exercise, quality: score.quality });
            goalie = restAmateur(goalie, endurance(5), score.activeMs);
          }
        } else if (train && tier)
          play({ kind: 'gym', exercise: active % 2 ? 'run' : 'barbell', quality: 0.8 });
        // One compact session per active day, no short breaks, at least 16 hours off the ice.
        if (
          restAmateur(player, endurance(2), 16 * 3600000).total ||
          restAmateur(goalie, endurance(5), 16 * 3600000).total
        )
          throw Error('Residual fatigue');
        sessions.push({ ...d, spent, skipOpen: !train, ...(recovery ? { recovery } : {}) });
        active++;
      }
      for (const s of skills) {
        s.form = closeAmateurFormDay(s.form, s.load, s.quality);
        s.load = 0;
        s.quality = 0;
      }
      if (!cap && skills.every((s) => s.units === 624000)) cap = m * 30 + day + 1;
    }
    months.push({
      days: sessions,
      gym: { ...gym },
      levels: levels().map(round),
      forms: forms(),
      peak: round(peak),
      kits,
    });
  }
  return { cap, months };
}

type Scenario =
  | 'base'
  | 'equal'
  | 'quarterly'
  | 'leader'
  | 'exit'
  | 'bronze'
  | 'winner'
  | 'recovery'
  | 'combined'
  | 'mixed'
  | 'stop';
function schedule(
  input: Input,
  months: ReturnType<typeof develop>['months'],
  variant: Scenario,
): BudgetMonth[] {
  return months.map(({ days }, m) => {
    const quarterly = (m + 1) % 3 === 0;
    const prize =
      variant === 'leader' ||
      (variant === 'quarterly' && quarterly) ||
      (variant === 'mixed' && m % 3 === 1)
        ? input.prize
        : zero;
    const plan: BudgetMonth = { days, prize };
    if (quarterly && ['exit', 'bronze', 'winner', 'combined', 'mixed'].includes(variant)) {
      plan.fee = cup.entryFeeCoins;
      // Keep tournament volumes from the stand-alone comparison; no ordinary duel rewards.
      const bronze = variant === 'bronze' || (variant === 'mixed' && m % 6 === 5);
      plan.extra = Array.from({ length: bronze || variant === 'winner' ? 25 : 17 }, (_, d) =>
        matchWear(d < 13 ? 'solo' : 'classic'),
      );
      if (bronze || variant === 'winner') plan.playoff = cup.playoffRewards[bronze ? 2 : 0]!;
    }
    return plan;
  });
}

type Ledger = ReturnType<typeof projectBudget>;
function totals(rows: Ledger) {
  const sum = (f: (r: Ledger[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  return {
    rub: sum((r) => r.bought.rub),
    cost: sum((r) => r.cost),
    regular: sum((r) => r.regular),
    duels: sum((r) => r.duels),
    milestones: sum((r) => r.milestones),
    prizes: sum((r) => r.prizes),
    income: sum((r) => r.income),
    fee: sum((r) => r.fee),
    coinIncome: sum((r) => r.coinIncome),
    paidStars: sum((r) => r.paid.stars),
    paidCoins: sum((r) => r.paid.coins),
    topUpCoins: sum((r) => r.bought.coins),
    end: rows.at(-1)!.end,
  };
}

export function checkYear(input: Input, recovery: Input['items'][number], count: number) {
  const { tier, rules, items } = input;
  const base = develop(input);
  // Preserve the published budget control and compare it with actual exercise inputs.
  if (count === 400) {
    const live = develop(input, { simulated: true });
    const half = live.months[5]!;
    expect(half.gym.attempts).toBe(tier ? 180 : 120);
    expect(half.gym.completed).toBeGreaterThan(0);
    expect(half.gym.run).toBeGreaterThan(0);
    expect(half.gym.barbell).toBeGreaterThan(0);
    expect(half.levels.slice(3)).toEqual(base.months[5]!.levels.slice(3));
    console.log(
      'GYM180',
      JSON.stringify({
        tier,
        cap: live.cap,
        control: base.months[5]!.levels,
        levels: half.levels,
        forms: half.forms,
        peak: half.peak,
        gym: half.gym,
      }),
    );
  }
  const variants: Scenario[] =
    count === 250
      ? ['leader']
      : [
          'base',
          'equal',
          'quarterly',
          'leader',
          'exit',
          'bronze',
          'winner',
          'recovery',
          'combined',
          'mixed',
          'stop',
        ];
  const recovered = count === 400 ? develop(input, { recovery }) : base;
  for (const variant of variants) {
    const year =
      variant === 'recovery' || variant === 'combined' || variant === 'mixed'
        ? recovered
        : variant === 'stop'
          ? develop(input, { skipAfterCap: true })
          : base;
    const plans = schedule(input, year.months, variant);
    const ledger = projectBudget(input, rules.packs, 'draft', plans, 55, variant === 'equal');
    expect(ledger).toHaveLength(12);
    expect(year.cap).toBe([0, 214, 191][tier]);
    expect(year.months.at(-1)!.levels).toEqual(
      tier ? Array(6).fill(100) : [86.6, 98, 89.6, 98, 100, 98.6],
    );
    const kits = year === recovered && count === 400 ? (tier ? 4 : 2) : 0;
    expect(year.months.every((m) => m.kits === kits)).toBe(true);
    if (tier) {
      const last = year.months.at(-1)!;
      if (variant === 'stop') expect(last.forms).toEqual(Array(6).fill(90));
      expect(amateurDuelSpeed(last.levels[1]!, last.forms[1]!)).toMatchObject(
        variant === 'stop'
          ? { resultMs: 760, equippedHz: 0.793 }
          : { resultMs: 700, equippedHz: 0.85 },
      );
    }
    const first = totals(ledger.slice(0, 6)),
      second = totals(ledger.slice(6)),
      full = totals(ledger);
    if (variant === 'base') {
      expect([first.rub, second.rub, full.cost, full.income]).toEqual(
        [
          [0, 0, 779, 1547],
          [7632, 8264, 10375, 3687],
          [19421, 18462, 38248, 5401],
        ][tier],
      );
    }
    if (variant === 'leader')
      expect(full.rub).toBe((count === 250 ? [0, 1146, 12159] : [0, 1146, 3288])[tier]);
    if (tier === 2 && (variant === 'leader' || variant === 'quarterly' || variant === 'mixed')) {
      // Only the format experience changes between these otherwise identical calendars.
      const legacyPlans = plans.map((plan) => {
        if (plan.prize?.rank !== 1) return plan;
        const total = { ...plan.prize.total, experience: count === 250 ? 150 : 180 };
        return { ...plan, prize: { rank: 1, total } };
      });
      const legacy = totals(projectBudget(input, rules.packs, 'draft', legacyPlans, 55));
      const prior = { leader: count === 250 ? 12112 : 3288, quarterly: 26734, mixed: 26835 };
      expect(legacy.rub).toBe(prior[variant]);
      expect(full.cost).toBe(legacy.cost);
      expect(full.prizes).toBe(legacy.prizes);
      expect(full.coinIncome).toBe(legacy.coinIncome);
      console.log('FORMATXP', JSON.stringify({ count, variant, legacy, full }));
    }
    if (variant === 'quarterly') {
      expect(full.prizes).toBe(4 * input.prize.total.stars);
      expect(full.coinIncome).toBe([0, 409250, 753000][tier]);
    }
    if (variant === 'mixed') {
      expect(full.rub).toBe([894, 11499, 26985][tier]);
      expect(full.fee).toBe(40000);
      expect(full.prizes).toBe(4 * input.prize.total.stars + 240);
      expect(ledger.flatMap((r) => r.receipts['playoff-semifinal'] ?? [])).toEqual([50, 55]);
      expect(ledger.every((r) => !r.receipts['playoff-final'])).toBe(true);
    }
    if (variant === 'stop') expect(full.rub).toBe([0, 15803, 37652][tier]);
    if (variant === 'combined') expect(full.rub).toBe([1639, 21135, 42188][tier]);
    expect(full.income - full.paidStars).toBe(full.end.stars);
    expect(full.coinIncome + full.topUpCoins - full.paidCoins - full.fee).toBe(full.end.coins);
    expect(ledger.reduce((n, r) => n + (r.receipts['first-training'] ?? 0), 0)).toBe(2);
    for (const [index, r] of ledger.entries()) {
      const start = ledger[index - 1]?.end ?? { stars: 0, coins: 0 };
      expect(r.paid.coins + r.fee).toBeLessThanOrEqual(start.coins + r.bought.coins);
      expect(r.paid.stars).toBeLessThanOrEqual(start.stars + r.beforeClose);
      // Independently reconcile the remaining resources and the value of whole purchases.
      const plan = plans[index]!;
      let cost = kits * recovery.starPrice;
      r.stock.forEach((v, i) => {
        const item = items[i]!;
        const starting = ledger[index - 1]?.stock[i] ?? (tier === 0 ? item.chargesPerPurchase : 0);
        const consumed =
          plan.days!.reduce((sum, d) => sum + d.spent[i]!, 0) +
          (plan.extra ?? []).reduce((sum, d) => sum + d[i]!, 0);
        const orders = (consumed + v - starting) / item.chargesPerPurchase;
        expect(orders).toBeCloseTo(Math.round(orders), 7);
        cost += Math.round(orders) * item.starPrice;
        expect(v).toBeGreaterThanOrEqual(-1e-6);
        expect(v).toBeLessThanOrEqual(item.chargesPerPurchase);
      });
      expect(cost).toBe(r.cost);
    }
    if (variant === 'leader' && tier === 2 && count === 400) {
      // Hold the 91 wins and spending schedule fixed to isolate each source of prize income.
      for (const frequency of [4, 12]) {
        for (const formats of [0, 3, 6]) {
          const general = awardAt(defaultFunds().overall, 1, count);
          const format = awardAt(defaultFunds().classic, 1, 66);
          const prize = {
            rank: 1,
            total: {
              coins: general.coins + formats * format.coins,
              stars: general.stars + formats * format.stars,
              experience: general.experience + formats * format.experience,
            },
          };
          const calendar = plans.map((p, m) => ({
            ...p,
            prize: frequency === 12 || (m + 1) % 3 === 0 ? prize : zero,
          }));
          const control = projectBudget(input, rules.packs, 'draft', calendar, 55);
          const full = totals(control);
          expect(full.coinIncome).toBe(frequency === 12 ? totals(ledger).coinIncome : 753000);
          expect(full.prizes).toBe(frequency * (260 + 30 * formats));
          expect(full.rub).toBe(frequency === 12 ? 3288 : [27340, 26938, 26835][formats / 3]);
          if (frequency === 12) expect(totals(control.slice(6)).rub).toBe(0);
          console.log(
            'SPLITFUND',
            JSON.stringify({
              frequency,
              formats,
              full,
              second: totals(control.slice(6)),
              monthly: control.map((r) => r.bought.rub),
            }),
          );
        }
      }
    }
    const trajectory = year.months.map(({ levels, forms, peak, kits }, i) => {
      const r = ledger[i]!;
      return {
        levels,
        forms,
        peak,
        kits,
        rub: r.bought.rub,
        cost: r.cost,
        regular: r.regular,
        duels: r.duels,
        milestones: r.milestones,
        prizes: r.prizes,
        income: r.income,
        coinIncome: r.coinIncome,
        fee: r.fee,
        paid: r.paid,
        bought: r.bought.coins,
        end: r.end,
        xp: r.experience,
      };
    });
    console.log(
      'CAREERYEAR',
      JSON.stringify({ tier, count, variant, cap: year.cap, first, second, full, trajectory }),
    );
  }
}
