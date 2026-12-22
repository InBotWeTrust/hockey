import { describe, expect, it } from 'vitest';
import {
  classicTeam,
  classicMotion,
  bonusSkaterClocks,
  classicRhythmPosition,
  classicShot,
  classicKeeperTime,
} from '../src/amateurClassic.js';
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
