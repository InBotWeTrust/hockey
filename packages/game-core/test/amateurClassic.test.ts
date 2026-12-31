import { describe, expect, it } from 'vitest';
import {
  classicTeam,
  classicMotion,
  bonusSkaterClocks,
  classicRhythmPosition,
  classicShot,
  soloShotEffects,
  classicKeeperTime,
  classicKeeperSlowdown,
  classicStageRemaining,
  classicKeeperRemaining,
} from '../src/amateurClassic.js';
import { resolvePerspectiveCourtShot } from '../src/court/perspective.js';
import { STICK_NEUTRAL } from '../src/shot/types.js';
import { getGoalie } from '../src/balance/goalies.js';
import { classifyMarksmanshipShot, DEFAULT_MARKSMANSHIP_V6_SCORING_RULES } from '../src/marksmanship.js';
import { getSessionPhaseOffsets } from '../src/session.js';

describe('career classic', () => {
  const base = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
  const max = { levels: [100, 100, 100], forms: [100, 100, 100], fatigue: 0 };
  const club = classicTeam(base, base, {});
  const elite = classicTeam(max, max, {
    stick: 3,
    skates: 3,
    goalie_skates: 3,
    goalie_protection: 3,
  });
  it('drains each speed stage and refills during rest on the actual athlete clocks', () => {
    for (const team of [club, elite]) {
      const cycle = team.first + 10000 + team.stop;
      for (const offset of [0, cycle, cycle * 4]) {
        expect(classicStageRemaining(team, offset)).toBe(1);
        expect(classicStageRemaining(team, offset + team.first / 2)).toBeCloseTo(0.5);
        for (const extra of [0, 5000]) {
          expect(classicStageRemaining(team, offset + team.first + extra)).toBe(1);
          expect(classicStageRemaining(team, offset + team.first + extra + 2500)).toBe(0.5);
        }
        expect(classicStageRemaining(team, offset + team.first + 10000)).toBe(0);
        expect(classicStageRemaining(team, offset + cycle - team.stop / 2)).toBeCloseTo(0.5);
      }
      expect(classicKeeperRemaining(team, team.goalieFirst / 2)).toBe(0.5);
      expect(classicKeeperRemaining(team, team.goalieFirst)).toBe(0.85);
      expect(classicKeeperRemaining(team, cycle * 4)).toBe(0.85);
    }
  });
  it('reports the exact keeper slowdown on the same boundary as movement', () => {
    for (const team of [club, elite]) {
      for (const delta of [-1, 0, 1000]) {
        const ms = team.goalieFirst + delta;
        const loss = classicKeeperSlowdown(team, ms);
        expect(loss).toBe(delta < 0 ? 0 : 0.15);
        expect(classicKeeperTime(team, ms + 1) - classicKeeperTime(team, ms)).toBeCloseTo(1 - loss);
      }
    }
  });
  it.each([
    [1, 0.812, 0, 0, 70, 1],
    [2, 0.868, 0.5, 0.125, 72, 0.5],
    [3, 0.896, 1, 0.25, 74, 0],
  ] as const)('projects both athletes with tier %i equipment', (tier, puck, edge, postCut, width, slowLoss) => {
    const team = classicTeam(base, base, {
      stick: tier, skates: tier, goalie_skates: tier, goalie_protection: tier,
    });
    expect(team).toMatchObject({ shooterHz: 0.502, keeperHz: 0.541, puck, edge, postCut, width, slowLoss });
  });

  // Fixed movement isolates the two tolerances from changes in puck and skating speed.
  it.each([
    [1253.7, 'save', 'goal', 'goal'], // 0.093 inside the keeper
    [1254.2, 'save', 'save', 'goal'], // 0.580 inside the keeper
    [1255, 'save', 'save', 'save'],
    [210.3, 'miss', 'goal', 'goal'], // 0.102 outside the opening
    [210.2, 'miss', 'miss', 'goal'], // 0.188 outside the opening
    [210, 'miss', 'miss', 'miss'],
  ] as const)('bonus gear boundaries at %f ms match V6 scoring', (tapTime, common, rare, legendary) => {
    const seed = 'fixed-bonus-attempt-seed';
    const phaseOffsets = getSessionPhaseOffsets(seed);
    const goalie = { ...getGoalie('rookie'), pattern: 'linear' as const, frequency: 0.6,
      goalFrequency: 0.5, amplitude: 1, goalAmplitude: 220 };
    const shotInput = { tapTime, shooterTapTime: tapTime, shooterMotionTime: tapTime,
      puckSpeedPerMs: 0.896, shooterFrequency: 0.502 };
    for (const [tier, expected] of [common, rare, legendary].entries()) {
      const team = classicTeam(base, base, { stick: tier + 1, skates: tier + 1 });
      const { edge, postCut } = team;
      const stickEffects = soloShotEffects(151, team);
      expect(stickEffects.career).toEqual({edge,postCut});
      expect(soloShotEffects(150, team)).toEqual(STICK_NEUTRAL);
      expect(resolvePerspectiveCourtShot(shotInput, goalie, seed, 1, stickEffects, phaseOffsets).type).toBe(expected);
      const scored = classifyMarksmanshipShot({
        shotInput, goalie, seed, shotIndex: 1, phaseOffsets, earliestTapTime: 0, stickEffects,
        shooterMotionAt: t => t, scoring: DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
      });
      expect(scored.result.type).toBe(expected);
      expect(scored.awardedPoints > 0).toBe(expected === 'goal');
    }
  });

  it('counts contacts at the same board turns as the skater, including fatigue and stops', () => {
    const team = { ...club, shooterHz: 1 };
    const position = (ms: number) => classicRhythmPosition(team, ms, 125);
    expect(position(374)).toEqual({ travel: 0.748, boardContacts: 0 });
    expect(position(375)).toEqual({ travel: 0.75, boardContacts: 1 });
    expect(position(1375).boardContacts).toBe(3);
    expect(position(8000)).toEqual({ travel: 15.7, boardContacts: 15 });
    expect(position(18000)).toEqual(position(17000));
    expect(position(1375)).toEqual(position(1375));
    expect(classicRhythmPosition({ ...team, shooterHz: 0.5 }, 1375, 125).boardContacts).toBe(1);
  });

  it.each([700, 1000])('resumes a bonus period with a %i ms pause and no extra movement', resultMs => {
    const skater = { ...club, puck: 1, resultMs };
    const clocks = (elapsed: number) => bonusSkaterClocks(skater, elapsed, 2, 2000);
    expect(clocks(2200 + resultMs)).toMatchObject({ sceneMs: 2200, shooterMs: 1480 });
    expect(clocks(2520 + resultMs + 250)).toEqual({ sceneMs: 2520, shooterMs: 1480, pauseMs: 2520 + resultMs });
    expect(clocks(2520 + resultMs * 2 + 100)).toMatchObject({ sceneMs: 2620, shooterMs: 1580 });
    expect(bonusSkaterClocks(skater, 500, 0, null)).toEqual({ sceneMs: 500, shooterMs: 500, pauseMs: null });
  });

  it('applies explicit bonuses deterministically without changing old snapshots',()=>{
    const kit={stick:3,skates:3,goalie_skates:3,goalie_protection:3};
    const bonuses={stick:[16,24,25],skates:[0,0.5,0.75],goalie_skates:[1,0.5,0.25],goalie_protection:[0,2,3],nutrition:[3,6,9]};
    const team=classicTeam(max,max,{...kit,bonuses});
    expect(team).toMatchObject({puck:1.375,edge:0.75,slowLoss:0.25,width:elite.width-0.75});
    expect(classicTeam(max,max,{...kit,bonuses})).toEqual(team);
    expect(classicTeam(max,max,kit)).toEqual(elite);
  });
  it('derives separate role values and keeps timing independent of skates', () => {
    expect(club).toMatchObject({
      resultMs: 1000,
      shooterHz: 0.45,
      keeperHz: 0.52,
      width: 64,
      puck: 0.7,
    });
    expect(elite).toMatchObject({
      resultMs: 700,
      shooterHz: 0.85,
      keeperHz: 0.75,
      width: 120,
      puck: 1.408,
    });
    expect(classicTeam({ ...max, forms: [90, 90, 90] }, base, {}).resultMs).toBe(760);
    expect(classicTeam(base, { ...base, fatigue: 100 }, {}).width).toBeCloseTo(62.08);
  });
  it('slows continuously and stops only the tired shooter', () => {
    expect(classicMotion(club, 8000).motion).toBe(7850);
    expect(classicMotion(club, 17000).canShoot).toBe(false);
    expect(classicMotion(club, 19600).canShoot).toBe(true);
    expect(classicMotion(elite, 17000).canShoot).toBe(true);
    expect(classicKeeperTime(club, 8000)).toBe(7850);
    expect(
      classicMotion(classicTeam({ ...base, fatigue: 100 }, base, {}), 6000).motion,
    ).toBeLessThan(6000);
  });
  it('scores Sniper only on goals using the same geometry and the opposing keeper', () => {
    const techniques = new Set<string>();
    let blocked = 0;
    for (let ms = 0; ms < 30000; ms += 11) {
      const input = {
        attack: elite, defense: club, sceneMs: ms + 1850, shooterMs: ms,
        seed: 'sniper', index: 4, offsets: getSessionPhaseOffsets('sniper'), sniper: true,
      };
      const shot = classicShot(input);
      const plain = classicShot({ ...input, sniper: false });
      expect(shot.result).toEqual(plain.result);
      expect(shot.flightMs).toBe(plain.flightMs);
      expect(plain.v6Score).toBeUndefined();
      if (shot.result.type !== 'goal') {
        expect(shot.v6Score).toBeUndefined();
        continue;
      }
      expect(shot.v6Score?.points).toBeGreaterThanOrEqual(10);
      expect(shot.v6Score?.points).toBeLessThanOrEqual(20);
      techniques.add(shot.v6Score!.technique);
      expect(classicShot(input)).toEqual(shot);
      const wider = classicShot({ ...input, defense: { ...club, width: elite.width } });
      if (wider.result.type === 'save') {
        expect(wider.saveBox?.xMin).toBeLessThanOrEqual(wider.result.goalieContact.x);
        expect(wider.saveBox?.xMax).toBeGreaterThanOrEqual(wider.result.goalieContact.x);
        expect(wider.v6Score).toBeUndefined();
        blocked++;
      }
      expect(classicShot({ ...input, attack: { ...elite, width: club.width, keeperHz: club.keeperHz } })).toEqual(shot);
    }
    expect(blocked).toBeGreaterThan(0);
    expect(techniques).toContain('ordinary');
    expect(techniques).toContain('precise');
    expect(techniques).toContain('edge');
  });

  it('replays goals, saves, posts and misses from the same clock and phases', () => {
    const kinds = new Set();
    for (let ms = 0; ms < 16000; ms += 10) {
      const args = {
        attack: club,
        defense: club,
        sceneMs: ms,
        shooterMs: ms,
        seed: 'a',
        index: 1,
        offsets: getSessionPhaseOffsets('b'),
      };
      const shot = classicShot(args);
      expect(classicShot(args)).toEqual(shot);
      kinds.add(shot.post ? 'post' : shot.result.type);
    }
    expect(kinds).toEqual(new Set(['goal', 'miss', 'save', 'post']));
  });
});
