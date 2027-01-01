import { expect, it } from 'vitest';
import { guideIce } from './guideGeometry';
import { PERSPECTIVE_GOAL_OPTIONS, PERSPECTIVE_PLAYER_OPTIONS } from '../game/perspectiveActors';
import { idleSize } from '../practice/geometry';

it('keeps the same relative sprite widths as the training rink', () => {
  const scale = guideIce.gate / PERSPECTIVE_GOAL_OPTIONS.gateWidth!;
  expect(guideIce.keeper).toBeCloseTo(idleSize * scale, 0);
  expect(guideIce.player).toBeCloseTo(PERSPECTIVE_PLAYER_OPTIONS.spriteWidth! * scale, 0);
});
