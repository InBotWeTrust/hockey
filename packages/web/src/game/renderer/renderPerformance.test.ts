import { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { Goal } from './Goal.js';

describe('animated rink renderers', () => {
  it('renders only the net sprite without a goal flash layer', () => {
    const goal = new Goal();
    goal.update({ factor: 1, offsetX: 0, offsetY: 0 });
    goal.setSlipRotation(0.1);
    expect(goal.container.children).toHaveLength(1);
    const net = goal.container.children[0];
    expect(net).toBeInstanceOf(Sprite);
    expect(net?.rotation).toBeCloseTo(0.1);
    expect(net?.filters).toBeUndefined();
    goal.destroy();
  });
});
