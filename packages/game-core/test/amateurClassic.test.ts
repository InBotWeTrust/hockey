import { describe, expect, it } from 'vitest';
import {
  classicTeam,
  classicMotion,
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
