import { GOALIE_Y, GOAL_OPENING } from '@hockey/game-core';
import {
  PERSPECTIVE_GOAL_OPTIONS as net,
  PERSPECTIVE_GOALIE_OPTIONS as keeper,
} from '../game/perspectiveActors';

export const netWidth = net.gateWidth!;
export const netHeight = netWidth / net.gateAspect!;
export const goalLine = GOAL_OPENING.y * net.visualYScale! + net.visualYOffset!;
export const keeperY = GOALIE_Y * keeper.visualYScale! + keeper.visualYOffset!;
// Use the base sprite sizes from the shared Goalie renderer.
export const idleSize = 69 * keeper.sizeScale! * keeper.idleSizeScale!;
export const saveSize = 88 * keeper.sizeScale! * keeper.saveSizeScale!;
export const saveOffset = keeper.saveVisualYOffset!;
export const postX = (GOAL_OPENING.xMax - GOAL_OPENING.xMin) / 2;
export const contactY = keeperY + idleSize * 0.235;
