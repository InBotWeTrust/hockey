import { describe, expect, it } from 'vitest';
import { amateurActivity, type AmateurActivity } from '../src/amateurActivity.js';
import {
  applyAmateurLoad,
  initialAmateurFatigue,
  restAmateur,
  useAmateurRecovery,
  amateurGoalieWidthFactor,
} from '../src/amateurFatigue.js';
import { closeAmateurFormDay, initialAmateurForm } from '../src/amateurProgression.js';

const classic = {
  kind: 'duel',
  format: 'classic',
  shots: 80,
  faced: 79,
  activeMs: 180000,
} as const;

describe('amateur activity', () => {
  it.each([
    ['classic', [2, 3, 2, 3, 3, 3], 12, 12],
    ['express', [1, 3, 1, 4, 3, 2], 7, 7],
    ['express_plus', [2, 3, 2, 3, 4, 3], 10, 10],
    ['sniper', [2, 2, 1, 2, 5, 2], 10, 12],
    ['marathon', [1, 2, 5, 3, 3, 5], 15, 13],
    ['rhythm', [1, 3, 3, 3, 4, 4], 10, 10],
  ] as const)(
    'uses full form weights and one third credit in %s',
    (format, weights, player, goalie) => {
      const result = amateurActivity({ ...classic, format });
      expect(result.skills.map((s) => s.units)).toEqual(weights.map((n) => n * 100));
      expect(result.skills.map((s) => s.load)).toEqual(weights);
      expect(result.player.total).toBe(player);
      expect(result.goalie.total).toBe(goalie);
      expect(result.goalie.floor).toBeCloseTo(goalie * 0.6);
    },
  );

  it.each(['classic', 'express', 'express_plus'] as const)('uses %s fatigue without tournament skill gains', format => {
    const duel = { ...classic, format };
    const game = { ...duel, tournament: true };
    const normal = amateurActivity(duel);
    const tournament = amateurActivity(game);
    expect(tournament.player).toEqual(normal.player);
    expect(tournament.goalie).toEqual(normal.goalie);
    expect(tournament.skills.every(s => !s.units && !s.load)).toBe(true);
    expect(amateurActivity({ ...game, shots: 0 }).player.total).toBe(0);
    expect(amateurActivity({ ...game, faced: 0 }).goalie.total).toBe(0);
  });

  it('credits each first lesson without form or fatigue', () => {
    const lesson = { kind: 'lesson', lesson: 7, firstCompletion: true } as const;
    const result = amateurActivity(lesson);
    expect(result.skills.map((s) => s.units)).toEqual([600, 600, 600, 0, 0, 0]);
    expect(result.skills.every((s) => !s.load && !s.workoutQuality)).toBe(true);
    expect(result.player.total).toBe(0);
    expect(
      amateurActivity({ ...lesson, firstCompletion: false }).skills.every((s) => !s.units),
    ).toBe(true);
    expect(() => amateurActivity({ ...lesson, lesson: 8 })).toThrow(RangeError);
  });

  it('credits partial daily attempts without involving the goalie', () => {
    const event = { kind: 'daily', shots: 45, activeMs: 90000 } as const;
    const result = amateurActivity(event);
    expect(result.skills.map((s) => s.units)).toEqual([600, 300, 600, 0, 0, 0]);
    expect(result.skills.map((s) => s.load)).toEqual([2, 2, 2, 0, 0, 0]);
    expect(result.goalie.total).toBe(0);
    expect(amateurActivity({ ...event, shots: 91 }).skills[0].units).toBe(1200);
  });

  it('supports speed only and counts actual ice time even after the open practice limit', () => {
    const open = { kind: 'open', shots: 50, ownGoalie: true, activeMs: 150000 } as const;
    const result = amateurActivity(open);
    expect(result.skills.map((s) => s.units)).toEqual([300, 750, 300, 600, 600, 600]);
    expect(result.skills.map((s) => s.load)).toEqual([1, 5, 1, 2, 2, 2]);
    expect(result.skills.map((s) => s.workoutQuality)).toEqual([0, 0.5, 0, 0, 0, 0]);
    expect(result.goalie.total).toBe(1);
    expect(result.player.floor).toBeCloseTo(1 / 6);
    const guest = amateurActivity({ ...open, ownGoalie: false, priorShots: 80 });
    expect(guest.skills.map((s) => s.units)).toEqual([120, 300, 120, 0, 0, 0]);
    expect(guest.goalie.total).toBe(0);
    expect(guest.player.total).toBe(1);
  });

  it.each([
    ['globalRecord', 3],
    ['personalRecord', 2],
    ['firstClear', 1.5],
    ['repeat', 1],
    ['failed', 0.25],
    ['abandoned', 0],
  ] as const)('credits a single bonus outcome %s', (outcome, factor) => {
    const event = { kind: 'bonus', shots: 15, activeMs: 105000, outcome } as const;
    for (const [challenge, weights] of [
      ['speed', [0, 6, 0]],
      ['accuracy', [2, 2, 0]],
      ['marksmanship', [2, 2, 0]],
      ['rhythm', [0, 4, 2]],
      ['endurance', [0, 0, 6]],
    ] as const) {
      const result = amateurActivity({ ...event, challenge });
      expect(result.skills.map((s) => s.units)).toEqual([
        ...weights.map((n) => n * factor * 300),
        0,
        0,
        0,
      ]);
      expect(result.player.total).toBeCloseTo(0.7);
      expect(result.goalie.total).toBe(0);
    }
  });

  it('keeps form work separate from credited points and selects one profile skill', () => {
    const cases: AmateurActivity[] = [
      { kind: 'gym', exercise: 'barbell', quality: 0.9 },
      { kind: 'gym', exercise: 'run', quality: 0.9 },
      ...(['speed', 'defense', 'endurance'] as const).map(
        (skill) => ({ kind: 'goalie', skill, quality: 0.9, shots: 30, activeMs: 150000 }) as const,
      ),
    ];
    for (const [i, event] of cases.entries()) {
      const result = amateurActivity(event);
      const key = [0, 2, 3, 4, 5][i]!;
      const skill = result.skills[key]!;
      expect(skill.units).toBe(3510);
      expect(skill.load).toBeCloseTo(11.7, 12);
      expect(skill.workoutQuality).toBe(0.9);
      expect(result.skills.filter((s) => s.units)).toHaveLength(1);
      expect(
        closeAmateurFormDay(
          { ...initialAmateurForm(), percent: 90 },
          skill.load,
          skill.workoutQuality,
        ).percent,
      ).toBe(94.5);
      expect(result.goalie.total).toBe(i < 2 ? 0 : 1);
      expect(result.player.total).toBe(i < 2 ? 6 : 0);
    }
  });

  it('rejects invalid counts, durations and quality', () => {
    expect(() => amateurActivity({ ...classic, shots: -1 })).toThrow(RangeError);
    expect(() => amateurActivity({ ...classic, faced: 0.5 })).toThrow(RangeError);
    expect(() => amateurActivity({ ...classic, activeMs: NaN })).toThrow(RangeError);
    expect(() => amateurActivity({ kind: 'gym', exercise: 'run', quality: 1.01 })).toThrow(
      RangeError,
    );
  });
});

describe('daily fatigue and rest', () => {
  const match = amateurActivity(classic);
  const hour = 3600000;
  function eight(endurance: number) {
    let state = initialAmateurFatigue();
    for (let i = 0; i < 8; i++) state = applyAmateurLoad(state, match.player, endurance);
    return state;
  }

  it('respects short rest floor and continuous eight-hour rest across midnight', () => {
    const state = eight(20);
    expect(state).toMatchObject({ total: 96, floor: 56 });
    const rested = restAmateur(state, 20, 2 * hour);
    expect(rested.total).toBe(84);
    const before = restAmateur(rested, 20, 6 * hour - 1);
    expect(before.total).toBe(56);
    expect(restAmateur(before, 20, 1).total).toBeCloseTo(5.2);
    expect(restAmateur(state, 20, 9 * hour).total).toBe(0);
    expect(eight(100).total).toBeCloseTo(67.2);
    expect(restAmateur(eight(100), 100, 8 * hour).total).toBe(0);
    expect(applyAmateurLoad(state, match.player, 20).total).toBe(100);
    expect(state.total).toBe(96);
  });

  it('counts rest once and limits extra player recovery at the bar', () => {
    const state = eight(20);
    const bar = restAmateur(state, 20, hour, true);
    expect(bar.total).toBe(80);
    expect(restAmateur(bar, 20, hour, true).total).toBe(74);
    expect(restAmateur(state, 20, hour).total).toBe(90);
    expect(restAmateur({ ...bar, barBonus: 0 }, 20, hour, true).total).toBe(64);
  });

  it('spends a shared recovery only on a tired target without resetting continuous rest', () => {
    const state = restAmateur(eight(20), 20, 7 * hour);
    const squad = { player: initialAmateurFatigue(), goalie: state, recoveries: 1 };
    expect(useAmateurRecovery(squad, 'player')).toBe(squad);
    const next = useAmateurRecovery(squad, 'goalie');
    expect(next.player).toBe(squad.player);
    expect(next.goalie).toMatchObject({ total: 36, floor: 36, restMs: 7 * hour, initial: 76 });
    expect(next.recoveries).toBe(0);
    expect(useAmateurRecovery(next, 'goalie')).toBe(next);
  });

  it('credits each kit once across the long rest boundary without increasing fatigue', () => {
    const start = eight(20);
    const apply = (player: typeof start) =>
      useAmateurRecovery({ player, goalie: initialAmateurFatigue(), recoveries: 1 }, 'player').player;
    for (const ms of [0, hour, 7.5 * hour, 8 * hour - 1]) {
      const current = restAmateur(start, 20, ms);
      const recovered = apply(current);
      expect(recovered).toEqual(apply(current));
      expect(recovered.restMs).toBe(ms);
      expect(recovered.total).toBeCloseTo(current.total - 20);
      expect(restAmateur(recovered, 20, 8 * hour - ms).total).toBeCloseTo(1.2);
      expect(restAmateur(apply(recovered), 20, 8 * hour - ms).total).toBe(0);
    }
    const rested = restAmateur(start, 20, 8 * hour);
    expect(apply(rested)).toMatchObject({ total: 0, initial: 0, restMs: 8 * hour });
    expect(restAmateur(apply(rested), 20, hour).total).toBe(0);
    expect(applyAmateurLoad(apply(rested), match.player, 20).restMs).toBe(0);
  });

  it('does not interrupt rest on zero work or charge the uninvolved athlete', () => {
    const rested = restAmateur(eight(20), 20, hour);
    const empty = amateurActivity({ kind: 'open', shots: 0, ownGoalie: true, activeMs: 0 });
    expect(applyAmateurLoad(rested, empty.player, 20)).toBe(rested);
    expect(() => restAmateur(rested, 20, -1)).toThrow(RangeError);
    expect(() => applyAmateurLoad(rested, match.player, 20, 1)).toThrow(RangeError);
  });

  it('keeps elapsed recovery when endurance changes after the eighth hour', () => {
    const state = restAmateur(eight(20), 20, 8.5 * hour);
    expect(state.total).toBeCloseTo(2.2);
    expect(restAmateur(state, 100, hour / 4).total).toBeCloseTo(0.2);
  });

  it('reduces goalie width only above 40 percent', () => {
    expect(amateurGoalieWidthFactor(40)).toBe(1);
    expect(amateurGoalieWidthFactor(50)).toBeCloseTo(0.995);
    expect(amateurGoalieWidthFactor(100)).toBeCloseTo(0.97);
  });
});
