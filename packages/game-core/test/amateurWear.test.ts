import { describe, expect, it } from 'vitest';
import { amateurActivity } from '../src/amateurActivity.js';
import { applyAmateurLoad, initialAmateurFatigue } from '../src/amateurFatigue.js';
import { amateurWear, spendAmateurSlot, spendAmateurNutrition } from '../src/amateurWear.js';

const duel = { kind: 'duel', format: 'classic', shots: 15, faced: 81, activeMs: 180000 } as const;
const movement = { playerDistance: 200, goalieDistance: 180, playerHz: 0.75 };
const open = { kind: 'open', shots: 80, ownGoalie: true, activeMs: 150000 } as const;
const first = { id: 'a', tier: 2, remaining: 3 } as const;
const same = { id: 'b', tier: 2, remaining: 1800 } as const;
const lower = { id: 'c', tier: 1, remaining: 900 } as const;
const elite = { id: 'd', tier: 3, remaining: 3600 } as const;

describe('amateur equipment demand', () => {
  it('scales a custom nutrition bonus by the covered share',()=>{
    const result=spendAmateurNutrition({playerNutritionMs:3,goalieNutritionMs:3},first,[],'off',[2,4,8]);
    expect(result.playerReduction).toBeCloseTo(0.02);
    expect(result.goalieReduction).toBeCloseTo(0.02);
  });
  it('uses opponent shots and actual distance for a duel', () => {
    expect(amateurWear(duel, movement, 'both')).toMatchObject({
      stick: 15,
      protection: 81,
      skates: 200,
      goalieSkates: 180,
      playerNutritionMs: 180000,
      goalieNutritionMs: 180000,
    });
  });
  it('charges only a standalone tournament match, never a reused daily result', () => {
    const event = { ...duel, kind: 'tournament', reusedDaily: false } as const;
    expect(amateurWear(event, movement, 'both')).toEqual(amateurWear(duel, movement, 'both'));
    expect(amateurWear({ ...event, reusedDaily: true }, movement, 'both')).toMatchObject({
      stick: 0,
      protection: 0,
      skates: 0,
      goalieSkates: 0,
      playerNutritionMs: 0,
      goalieNutritionMs: 0,
    });
  });
  it('bills only participating athletes at training rates', () => {
    expect(amateurWear(open, movement, 'both')).toMatchObject({
      stick: 8,
      protection: 8,
      skates: 20,
      goalieSkates: 18,
      playerNutritionMs: 15000,
      goalieNutritionMs: 15000,
    });
    for (const event of [
      { ...open, ownGoalie: false },
      { ...open, kind: 'bonus', challenge: 'speed', outcome: 'failed' },
      { ...open, kind: 'daily' },
    ] as const) {
      expect(amateurWear(event, movement, 'both')).toMatchObject({
        stick: event.kind === 'daily' ? 80 : 8,
        protection: 0,
        goalieSkates: 0,
        goalieNutritionMs: 0,
      });
    }
    const drill = { ...open, kind: 'goalie', quality: 0, skill: 'defense' } as const;
    expect(amateurWear(drill, movement, 'both')).toMatchObject({
      stick: 0,
      skates: 0,
      playerNutritionMs: 0,
      protection: 8,
      goalieSkates: 18,
    });
    expect(amateurWear({ kind: 'gym', exercise: 'run', quality: 1 }, movement, 'both').stick).toBe(
      0,
    );
    expect(() => amateurWear(duel, { ...movement, playerDistance: -1 }, 'both')).toThrow(
      RangeError,
    );
  });
});

describe('slot wear', () => {
  it('switches only after the last shot, including a partial charge', () => {
    const stock = [elite, lower, same];
    const next = spendAmateurSlot(first, stock, 80, 'sameOrLower', 1);
    expect(next.equipped).toEqual({ ...same, remaining: 1723 });
    expect(next.reserve).toEqual([elite, lower]);
    expect(next.spent.map((s) => s.amount)).toEqual([3, 77]);
    expect(spendAmateurSlot({ ...first, remaining: 0.2 }, [same], 1, 'same', 1).equipped).toEqual(
      same,
    );
    expect(spendAmateurSlot(first, [same], 3, 'same', 1).equipped).toEqual(same);
    expect(first.remaining).toBe(3);
  });
  it('keeps tenths exact across individual training attempts', () => {
    let equipped = { ...first, remaining: 2400 };
    for (let i = 0; i < 10; i++) {
      const cost = amateurWear({ ...open, shots: 1 }, movement, 'none');
      const result = spendAmateurSlot(equipped, [], cost.protection, 'off', cost.shotCost);
      equipped = { ...equipped, remaining: result.equipped!.remaining };
    }
    expect(equipped.remaining).toBe(2399);
  });
  it('rejects duplicate stock, invalid units and unknown policies', () => {
    expect(() => spendAmateurSlot(first, [first], 5, 'best')).toThrow(RangeError);
    expect(() => spendAmateurSlot(first, [same], 0.15, 'same', 0.1)).toThrow(RangeError);
    expect(() => spendAmateurSlot(first, [same], 4, 'invalid' as never)).toThrow(RangeError);
    expect(() => spendAmateurSlot(first, [{ ...same, remaining: -1 }], 3, 'same')).toThrow(
      RangeError,
    );
    expect(() =>
      spendAmateurNutrition({ playerNutritionMs: -1, goalieNutritionMs: 100 }, first, []),
    ).toThrow(RangeError);
  });
  it('only spends a more expensive item with explicit permission and never replaces club gear', () => {
    const reserve = [lower, elite];
    expect(spendAmateurSlot(first, reserve, 4).equipped).toBeNull();
    expect(spendAmateurSlot(first, reserve, 4, 'same').equipped).toBeNull();
    expect(spendAmateurSlot(first, reserve, 4, 'sameOrLower').equipped?.remaining).toBe(899);
    expect(spendAmateurSlot(first, reserve, 4, 'best').equipped?.remaining).toBe(3599);
    expect(spendAmateurSlot(null, reserve, 4, 'best').reserve).toEqual(reserve);
    expect(spendAmateurSlot(first, [lower, elite], 910, 'best').equipped?.remaining).toBe(2693);
    expect(spendAmateurSlot(first, [lower, elite], 910, 'sameOrLower').reserve).toEqual([elite]);
  });
});

describe('shared nutrition', () => {
  it('shares a short supply in proportion to need and reduces both fatigue components', () => {
    const demand = amateurWear(duel, movement, 'both');
    const food = spendAmateurNutrition(demand, { ...elite, remaining: 180000 }, []);
    expect(food.playerReduction).toBeCloseTo(0.045);
    expect(food.goalieReduction).toBeCloseTo(0.045);
    const after = applyAmateurLoad(
      initialAmateurFatigue(),
      amateurActivity(duel).player,
      20,
      food.playerReduction,
    );
    expect(after.total).toBeCloseTo(12 * 0.955);
    expect(after.floor).toBeCloseTo(7 * 0.955);
    expect(food.equipped).toBeNull();
  });
  it('weights different portions and only feeds the selected athlete', () => {
    const demand = amateurWear(duel, { ...movement, playerHz: 0.85 }, 'player');
    expect(demand.playerNutritionMs).toBeCloseTo(204000);
    const food = spendAmateurNutrition(
      demand,
      { ...first, remaining: 102000 },
      [{ ...lower, remaining: 102000 }],
      'sameOrLower',
    );
    expect(food.playerReduction).toBeCloseTo(0.045);
    expect(food.goalieReduction).toBe(0);
    const idle = spendAmateurNutrition(amateurWear(open, movement, 'none'), first, []);
    expect(idle.spent).toEqual([]);
    expect(idle.playerReduction).toBe(0);
  });
});
