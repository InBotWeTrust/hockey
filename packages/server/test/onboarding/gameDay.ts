import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { expect, vi } from 'vitest';
import {
  amateurSkillLevel,
  effectiveAmateurSkill,
  getGoalie,
  bonusShotEffects,
  classicMotion,
  classicShot,
  deriveShotSeed,
  getSessionPhaseOffsets,
  PUCK_START,
  GOAL_OPENING,
  openShotEffects,
  soloShotEffects,
  resolvePerspectiveCourtShot,
  type ClassicTeam,
  useAmateurRecovery,
} from '@hockey/game-core';
import { buildBonusGoalieConfig } from '../../src/bonusGames/types.js';
import { drainDuelShotProgress } from '../../src/duel/amateur/shotProgress.js';
import { exerciseFor, simulateGym } from './gymSimulation.js';

export type DaySetup = {
  app: FastifyInstance;
  pool: Pool;
  user: string;
  id: (slot: string) => string;
  token: (user: string) => Promise<string>;
  opponent: () => Promise<string>;
};

export function careerSession({ app, pool, user, id, token, opponent }: DaySetup) {
  const advance = (ms: number) => vi.setSystemTime(Date.now() + Math.round(ms));
  const send = async (url: string, payload?: object, sub = user) => {
    const response = await app.inject({
      method: payload ? 'POST' : 'GET',
      url,
      headers: { authorization: 'Bearer ' + (await token(sub)) },
      ...(payload ? { payload } : {}),
    });
    if (response.statusCode >= 300)
      throw new Error(url + ' ' + response.statusCode + ' ' + response.json().error?.message);
    return response.json();
  };
  function waitForShot(team: ClassicTeam, time: () => number) {
    for (let retry = 0; retry < 250; retry++) {
      if (classicMotion(team, time()).canShoot) return;
      advance(20);
    }
    throw new Error('Shooter still blocked after 5 seconds');
  }
  const gear = { stick: id('stick'), skates: id('skates'), nutrition: id('nutrition') };
  const snapshot = async (label: string) => {
    const { player, goalie, discipline } = await send('/me/career');
    const {
      rows: [row],
    } = await pool.query(
      `select xp,experience,daily_goals_total,
     (select jsonb_object_agg(item_kind,remaining) from (
      select i.item_kind,round(sum(a.charges_available-a.career_debt)::numeric,3) remaining
      from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
      where a.user_id=u.id group by i.item_kind) totals) stock from users u where id=$1`,
      [user],
    );
    const fatigue = [player.fatigue.total, goalie.fatigue.total];
    const floor = [player.fatigue.floor, goalie.fatigue.floor];
    const skills = [...player.skills, ...goalie.skills].map((s) => s.units);
    const forms = [...player.skills, ...goalie.skills].map((s) => s.form.percent);
    const report = {
      label,
      time: new Date(Date.now() + 3 * 3600000).toISOString().slice(11, 19),
      ...row,
      fatigue,
      floor,
      skills,
      forms,
      discipline,
    };
    console.log('DAYTEST', JSON.stringify(report));
    return report;
  };

  async function playDaily() {
    let dailyGoals = 0;
    for (let period = 1; period <= 3; period++) {
      const m = await send('/duel/daily/period/start', {});
      expect(m.current_period).toBe(period);
      const speed = m.period_speed_presets[period - 1];
      const flight = (PUCK_START.y - GOAL_OPENING.y) / speed.puckSpeedPerMs;
      const start = Date.now();
      for (let i = 1; i <= 30; i++) {
        advance(3000);
        waitForShot(m.career, () => Date.now() - start - (i - 1) * (1000 + flight));
        const tapTime = Date.now() - start - (i - 1) * 1000;
        const shooterTapTime = tapTime - (i - 1) * flight;
        const predicted = resolvePerspectiveCourtShot(
          {
            ...speed,
            tapTime,
            shooterTapTime,
            shooterMotionTime: classicMotion(m.career, shooterTapTime).motion,
          },
          getGoalie(m.goalie_id),
          deriveShotSeed(m.daily_seed, period, i),
          i,
          { ...soloShotEffects(m.career.gearVersion, m.career), aim: m.aim },
          getSessionPhaseOffsets(m.daily_seed),
        ).type;
        const result = await send('/duel/daily/shot', {
          shot_index: i,
          input: { tapTime, shooterTapTime },
          claimed_result: predicted,
        });
        expect(result.server_result).toBe(predicted);
        if (predicted === 'goal') dailyGoals++;
      }
      const state = await send('/duel/daily/state');
      if (period < 3) vi.setSystemTime(Date.parse(state.break_ends_at) + 10);
      else expect(state.state).toBe('closed');
    }
    return dailyGoals;
  }

  async function playBonus() {
    // No bonus levels are seeded by migrations. Use two accuracy challenges with different targets.
    const rule = {
      periodNumber: 1,
      durationMs: 180000,
      shotsLimit: 10,
      goalFrequency: 0.45,
      goalieFrequency: 0.5,
      shooterFrequency: 0.65,
      puckSpeedPerMs: 1.2,
      goaliePattern: 'linear' as const,
      goalieAmplitude: 1,
      goalAmplitude: 220,
    };
    for (const target of [3, 9]) {
      advance(10000);
      const slug = 'career-day-' + target + '-' + randomUUID();
      const game = await pool.query(
        `insert into bonus_game
    (slug,title,skill_code,description,sort_order,status,access_type,unlock_price_stars,target_goals,qualification_rules,total_periods,break_duration_ms,period_rules,use_inventory,preview_revision,reward_coins,reward_stars,reward_experience,arena_theme_id,goalkeeper_ready_url,goalkeeper_save_url,revision)
    select $1,$1,'accuracy','', $2,'active','free',0,$2,$3,1,0,$4,true,1,100,1,50,id,'/ready.webp','/save.webp',1
    from arena_theme where status='active' order by id limit 1 returning id`,
        [
          slug,
          target,
          { type: 'goals_from_shots', targetGoals: target, shotsLimit: 10 },
          JSON.stringify([rule]),
        ],
      );
      const { attempt } = await send('/bonus-games/' + game.rows[0].id + '/attempts', {});
      const path = '/bonus-games/attempts/' + attempt.id;
      await send(path + '/preview/acknowledge', {});
      const { attempt: playing } = await send(path + '/period/start', { loadout: gear });
      const skater = playing.career.skater;
      const speed = skater.puck;
      const goalie = buildBonusGoalieConfig(slug, slug, rule);
      const flight = (PUCK_START.y - GOAL_OPENING.y) / speed;
      const start = Date.now();
      for (let i = 1; i <= 10; i++) {
        let tapTime = Date.now() - start - (i - 1) * skater.resultMs + 1800;
        const motion = () => classicMotion(skater, tapTime - (i - 1) * flight);
        const seed = deriveShotSeed(playing.attempt_seed, 1, i);
        const predict = () =>
          resolvePerspectiveCourtShot(
            {
              ...rule,
              puckSpeedPerMs: speed,
              shooterFrequency: skater.shooterHz,
              tapTime,
              shooterTapTime: tapTime - (i - 1) * flight,
              shooterMotionTime: motion().motion,
            },
            goalie,
            seed,
            i,
            bonusShotEffects(playing.game_core_version, skater),
            getSessionPhaseOffsets(playing.attempt_seed),
          ).type;
        const aimForGoal = i <= 4;
        for (
          let step = 0;
          step < 1500 && (!motion().canShoot || (predict() === 'goal') !== aimForGoal);
          step++
        )
          tapTime += 10;
        vi.setSystemTime(start + Math.ceil(tapTime + (i - 1) * skater.resultMs));
        const shot = await send(path + '/shot', {
          claimed_shot_index: i,
          input: { tapTime, shooterTapTime: tapTime - (i - 1) * flight },
          claimed_result: predict(),
        });
        if (shot.attempt.state === 'closed') break;
      }
      const end = (await send(path)).attempt;
      console.log(
        'DAYTEST bonus',
        target,
        end.state,
        end.status,
        end.goals,
        end.shots_taken,
        end.reward_granted,
      );
      expect(end.state).toBe('closed');
      expect(end.reward_granted).toBe(target === 3);
      expect(end.goals >= target).toBe(target === 3);
    }
  }

  async function playOpen(limit = 100) {
    advance(10000);
    const training = await send('/duel/training/start', { period_number: 1, goalie: 'own' });
    expect(training.shots_limit).toBe(100);
    const { team, gearVersion, skater, aim } = training.career;
    const { practiceGap } = openShotEffects(gearVersion, skater, aim, team);
    let flights = 0;
    const trainingStart = Date.now();
    for (let i = 1; i <= limit; i++) {
      advance(3000);
      waitForShot(team, () => Date.now() - trainingStart - (i - 1) * 1000 - flights);
      const tapTime = Date.now() - trainingStart - (i - 1) * 1000;
      const shooterTapTime = tapTime - flights;
      const shot = classicShot({
        attack: team,
        defense: team,
        practiceGap,
        sceneMs: tapTime,
        shooterMs: shooterTapTime,
        seed: deriveShotSeed(training.training_seed, 1, i),
        index: i,
        offsets: getSessionPhaseOffsets(training.training_seed),
      });
      const res = await send('/duel/training/shot', {
        training_seed: training.training_seed,
        shot_index: i,
        input: { tapTime, shooterTapTime },
        claimed_result: shot.result.type,
      });
      expect(res.server_result).toBe(shot.result.type);
      flights += shot.flightMs;
    }
  }

  async function playGoalie() {
    advance(10000);
    const drill = (payload: object) => send('/duel/training/goalie', payload);
    const keeper = await drill({ action: 'start', skill: 'defense' });
    const drillStart = Date.now();
    let scene = 0;
    let flights = 0;
    for (let index = 1; index <= 15; index++) {
      const seed = deriveShotSeed(keeper.seed, 1, index);
      for (let n = 0; n < 3000; n++) {
        scene += 20;
        const shooterMs = scene - flights;
        if (!classicMotion(keeper.team, shooterMs).canShoot) continue;
        const shot = classicShot({
          attack: keeper.team,
          defense: keeper.team,
          sceneMs: scene,
          shooterMs,
          seed,
          index,
          offsets: getSessionPhaseOffsets(keeper.seed),
        });
        if (shot.result.type !== 'save') continue;
        vi.setSystemTime(drillStart + Math.round(scene) + (index - 1) * 1000);
        const saved = await drill({
          action: 'shot',
          id: keeper.id,
          index,
          tapTime: scene,
          shooterMs,
        });
        expect(saved.saves).toEqual([index]);
        flights += shot.flightMs;
        scene += shot.flightMs;
        break;
      }
    }
    expect((await drill({ action: 'state' })).state).toBe('closed');
  }

  async function playDuel(number: number, loadout = gear, intervalMs = 2800) {
    const changes: { shot: number; stick: string; remaining: number; next?: number }[] = [];
    const template = (
      await pool.query(
        "select id from amateur_duel_template where is_active and deleted_at is null and duel_kind='classic'",
      )
    ).rows[0].id;
    advance(15000);
    const rival = await opponent();
    const challenge = await send('/duel/amateur/challenge', {
      template_id: template,
      opponent_user_id: rival,
    });
    const path = '/duel/amateur/matches/' + challenge.match.id;
    await send(path + '/accept', {}, rival);
    await send(path + '/ready', { loadout });
    const active = (await send(path + '/ready', { loadout: {} }, rival)).match;
    expect(active.status).toBe('active');
    expect(active.ranked).toBe(true);
    const pair = [user, rival];
    for (let p = 1; p <= 3; p++) {
      const teams: ClassicTeam[] = [];
      const effects: { aim?: number; adaptiveGap?: boolean }[] = [];
      for (const sub of pair) {
        const { match } = await send(path + '/period/start', {}, sub);
        expect(match.me.current_period).toBe(p);
        teams.push(match.me.classic);
        effects.push(match.stick_effects);
      }
      const start = Date.now();
      const air = [0, 0];
      for (let i = 1; i <= 30; i++) {
        advance(intervalMs);
        for (const [side, attack] of teams.entries()) {
          const elapsed = () =>
            Math.floor(Date.now() - start - (i - 1) * attack.resultMs - air[side]!);
          waitForShot(attack, elapsed);
          const wall = Date.now() - start;
          const scene = wall - (i - 1) * attack.resultMs;
          const shot = classicShot({
            attack,
            defense: teams[1 - side]!,
            aim: effects[side]!.aim,
            adaptiveGap: effects[side]!.adaptiveGap,
            sceneMs: scene,
            shooterMs: elapsed(),
            seed: deriveShotSeed(active.match_seed, p, i),
            index: i,
            offsets: getSessionPhaseOffsets(active.match_seed),
          });
          const res = await send(
            path + '/shot',
            {
              shot_index: i,
              input: { tapTime: scene, periodTapTime: wall, shooterTapTime: elapsed() },
              claimed_result: shot.result.type,
            },
            pair[side]!,
          );
          expect(res.server_result).toBe(shot.result.type);
          if (side === 0) {
            const index = (p - 1) * 30 + i;
            const last = changes.at(-1);
            if (res.updated_loadout || last?.shot === index - 1) {
              const inv = await send('/inventory/me');
              const stick = inv.equipped.stickItemId;
              const remaining = inv.items.stick.find(
                (item: { id: string }) => item.id === stick,
              )?.chargesAvailable;
              if (res.updated_loadout) {
                expect(res.updated_loadout.items).toContainEqual(
                  expect.objectContaining({ kind: 'stick', id: stick }),
                );
                changes.push({ shot: index, stick, remaining });
              } else if (last) {
                expect(stick).toBe(last.stick);
                last.next = remaining;
              }
            }
          }
          air[side] = air[side]! + shot.flightMs;
        }
      }
      if (p < 3) advance(active.rules.breakDurationMs + 100);
    }
    const result = (await send(path)).match;
    expect(result.status).toBe('settled');
    expect(result.me.shots_taken).toBe(90);
    expect(result.opponent.shots_taken).toBe(90);
    expect((await send(path)).match.gainedUnits).toEqual(result.gainedUnits);
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(true);
    expect(await drainDuelShotProgress(pool)).toBe(false);
    console.log(
      'DAYTEST result',
      number,
      result.me.goals,
      result.opponent.goals,
      result.earned_reward,
    );
    return { result, changes };
  }

  async function playGym() {
    const gains = [0, 0, 0];
    let duration = 0;
    for (const exercise of ['barbell', 'run'] as const) {
      const { player } = await send('/gym');
      const attempt = await send('/gym/start', exerciseFor(exercise, player));
      const { touches, score } = simulateGym(attempt);
      advance(score?.activeMs ?? 4000);
      duration += score?.activeMs ?? 4000;
      const input = { id: attempt.id, touches };
      const first = await send('/gym/finish', input);
      if (!score) {
        expect(first.workout).toBeNull();
        continue;
      }
      expect(await send('/gym/finish', input)).toEqual(first);
      expect(first.workout).toMatchObject({
        volume: score.volume,
        completed: score.completed,
        activeMs: score.activeMs,
      });
      const index = exercise === 'run' ? 2 : 0;
      gains[index] = Math.round(3900 * score.quality);
      expect(first.gainedUnits[index]).toBe(gains[index]);
      console.log('DAYGYM', JSON.stringify({ exercise, ...score }));
    }
    return { duration, gains };
  }

  async function purchase(offer: { id: string; starPrice: number; catalogVersion: number }) {
    const buy = {
      currency: 'stars',
      expected_price_stars: offer.starPrice,
      catalog_version: offer.catalogVersion,
      idempotency_key: randomUUID(),
    };
    await send('/inventory/items/' + offer.id + '/purchase', buy);
    await send('/inventory/items/' + offer.id + '/purchase', buy);
  }

  return {
    advance,
    send,
    snapshot,
    playDaily,
    playBonus,
    playOpen,
    playGoalie,
    playDuel,
    playGym,
    purchase,
  };
}

export async function playCareerDay(setup: DaySetup) {
  const { pool, user } = setup;
  const {
    advance,
    send,
    snapshot,
    playDaily,
    playBonus,
    playOpen,
    playGoalie,
    playDuel,
    playGym,
    purchase,
  } = careerSession(setup);
  const split = process.env.CAREER_DAY_DUELS === '4+4';
  const games = split ? 8 : Number(process.env.CAREER_DAY_DUELS ?? 3);
  expect([1, 3, 8]).toContain(games);
  const before = await snapshot('begin');
  expect(before.fatigue).toEqual([0, 0]);
  const dailyGoals = await playDaily();
  const daily = await snapshot('daily');
  expect(daily.stock.stick).toBe(before.stock.stick - 90);
  expect(daily.xp - before.xp).toBe(2);
  expect(daily.daily_goals_total - before.daily_goals_total).toBe(dailyGoals);
  expect(daily.fatigue[0]).toBeCloseTo(9.7, 2);
  expect(daily.fatigue[1]).toBe(0);

  await playBonus();
  const bonus = await snapshot('bonuses');
  expect(bonus.xp).toBe(daily.xp + 1);
  expect(bonus.daily_goals_total).toBe(daily.daily_goals_total);
  await playOpen();
  const open = await snapshot('open');
  expect(open.xp).toBe(bonus.xp + 1);
  expect(open.stock.stick).toBeCloseTo(bonus.stock.stick - 10, 3);
  expect(open.stock.goalie_protection).toBeCloseTo(before.stock.goalie_protection - 10, 3);
  await playGoalie();
  const goalie = await snapshot('goalie');
  expect(goalie.stock.stick).toBe(open.stock.stick);
  expect(goalie.stock.goalie_protection).toBeCloseTo(open.stock.goalie_protection - 1.5, 3);
  expect(goalie.skills[4] - open.skills[4]).toBe(3900);
  let stars = goalie.xp;
  let experience = goalie.experience;
  for (let number = 1; number <= games; number++) {
    const { result } = await playDuel(number);
    const after = await snapshot('duel' + number);
    stars += result.earned_reward.stars;
    experience += result.earned_reward.experience;
    expect(after.xp).toBe(stars);
    expect(after.experience).toBe(experience);
    expect(after.stock.stick).toBeCloseTo(goalie.stock.stick - number * 90, 3);
    expect(after.stock.goalie_protection).toBeCloseTo(
      goalie.stock.goalie_protection - number * 90,
      3,
    );
    expect(after.daily_goals_total).toBe(daily.daily_goals_total);
    if (split && number === 4) {
      advance(4 * 3600000);
      const rested = await snapshot('intermission');
      expect(rested.stock).toEqual(after.stock);
      expect(rested.skills).toEqual(after.skills);
      for (let i = 0; i < 2; i++) {
        expect(rested.fatigue[i]).toBeLessThan(after.fatigue[i]);
        expect(rested.fatigue[i]).toBeGreaterThanOrEqual(after.floor[i]);
      }
    }
  }
  const ice = await snapshot('ice');
  const gym = await playGym();
  const end = await snapshot('gym');
  expect(end.stock).toEqual(ice.stock);
  expect(end.skills[0] - ice.skills[0]).toBe(gym.gains[0]);
  expect(end.skills[2] - ice.skills[2]).toBe(gym.gains[2]);
  const career = await send('/me/career');
  const stock = { player: career.player.fatigue, goalie: career.goalie.fatigue, recoveries: 1 };
  for (const role of ['player', 'goalie'] as const) {
    const applied = useAmateurRecovery(stock, role);
    expect(applied.recoveries).toBe(0);
    expect(applied[role].total).toBe(Math.max(0, stock[role].total - 20));
    expect(useAmateurRecovery(applied, role)).toEqual(applied);
  }
  const { careerCatalog } = await send('/inventory/me');
  let wearCost = 0;
  for (const [kind, initial] of Object.entries<number>(before.stock)) {
    const item = careerCatalog.find(
      (entry: { kind: string; rarity: string }) => entry.kind === kind && entry.rarity === 'common',
    );
    expect(item.chargesPerPurchase).toBe(initial);
    const remaining = end.stock[kind];
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(initial);
    wearCost += ((initial - remaining) / initial) * item.starPrice;
  }
  console.log('DAYTEST wear', wearCost, 'earned', end.xp - before.xp);
  const offer = careerCatalog.find((item: { kind: string }) => item.kind === 'recovery');
  expect(offer.starPrice).toBe(40);
  await purchase(offer);
  const purchased = await snapshot('purchase');
  expect(purchased.xp).toBe(end.xp - 40);
  expect(purchased.stock.recovery).toBe(1);
  expect(purchased.fatigue).toEqual(end.fatigue);
  const use = { itemId: offer.id, action: 'recover', role: 'player', idempotencyKey: randomUUID() };
  const response = await send('/inventory/recovery/use', use);
  const replay = await send('/inventory/recovery/use', use);
  expect(response).toMatchObject({ role: 'player', appliedPoints: 20 });
  expect(replay.appliedPoints).toBe(response.appliedPoints);
  const used = await snapshot('used');
  expect(used.stock.recovery).toBe(0);
  const ledger = await pool.query(
    `select sum((metadata->>'stars')::int)::int stars, sum((metadata->>'experience')::int)::int experience,
 count(*) filter(where reason='recovery_kit_use')::int uses from currency_ledger where user_id=$1`,
    [user],
  );
  expect(ledger.rows[0]).toEqual({
    stars: used.xp - before.xp,
    experience: used.experience - before.experience,
    uses: 1,
  });
  expect(used.fatigue).toEqual([purchased.fatigue[0] - 20, purchased.fatigue[1]]);
  expect(used.skills).toEqual(purchased.skills);
  expect(used.forms).toEqual(purchased.forms);
  advance(2 * 3600000);
  const two = await snapshot('2h');
  advance(6 * 3600000);
  const eight = await snapshot('8h');
  for (let i = 0; i < 2; i++) {
    expect(two.fatigue[i]).toBeGreaterThanOrEqual(used.floor[i]);
    if (used.fatigue[i] > used.floor[i]) expect(two.fatigue[i]).toBeLessThan(used.fatigue[i]);
    else expect(two.fatigue[i]).toBe(used.floor[i]);
    expect(eight.floor[i]).toBe(0);
  }
  // The goalie has already rested while the player was in the gym.
  const endurance = Math.round(
    20 + 0.8 * effectiveAmateurSkill(amateurSkillLevel(eight.skills[5]), eight.forms[5]),
  );
  const hourly = 6 + (endurance - 20) / 40;
  expect(eight.fatigue[0]).toBeCloseTo(Math.max(0, (used.fatigue[0] - 70) * 0.2), 3);
  expect(eight.fatigue[1]).toBeCloseTo(
    Math.max(0, (ice.fatigue[1] - 70) * 0.2 - (hourly * gym.duration) / 3600000),
    3,
  );
  expect(eight.forms).not.toEqual(end.forms);
  expect((await send('/duel/daily/state')).state).toBe('idle');
  advance(16 * 3600000);
  const tomorrow = await snapshot('next');
  expect(tomorrow.fatigue).toEqual([0, 0]);
  expect(tomorrow.stock).toEqual(used.stock);
  expect(tomorrow.xp).toBe(used.xp);
  expect(tomorrow.skills).toEqual(end.skills);
  expect((await send('/duel/daily/state')).state).toBe('idle');
}
