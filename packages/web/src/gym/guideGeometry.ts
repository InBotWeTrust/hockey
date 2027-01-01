import { PERSPECTIVE_PLAYER_OPTIONS as player } from '../game/perspectiveActors';
import { idleSize, netHeight, netWidth, saveOffset, saveSize } from '../practice/geometry';

// One scale for all actors, with space below the rink for the illustrated action.
const zoom = 1.12;
export const guideIce = {
  gate: netWidth * zoom,
  gateHeight: netHeight * zoom,
  keeper: idleSize * zoom,
  save: saveSize * zoom,
  saveShift: saveOffset * zoom,
  player: player.spriteWidth! * zoom,
  playerHeight: (player.spriteWidth! * zoom) / player.spriteAspect!,
};
