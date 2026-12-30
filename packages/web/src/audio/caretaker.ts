import { blizzardWind, isBlizzard, type DriftState } from '@hockey/game-core';
import type { CaretakerEquipment } from '../game/caretakerEquipment';
import type { CaretakerVenue } from '../game/caretakerPresentation';
import { AMATEUR_DAILY_COURT_BACKGROUND } from '../game/matchCourt';
import { venue } from './hockey';
import { useScene } from './world';

export function useCaretakerAudio(
  place: CaretakerVenue,
  active: boolean,
  equipment?: CaretakerEquipment,
) {
  const stadium = place === 'stadium';
  const { layers, extras } = venue(stadium ? AMATEUR_DAILY_COURT_BACKGROUND : undefined);
  if (equipment === 'machine') layers.push(['motor', 0.14]);
  const loop = useScene(layers, extras, active, 'work');
  return (state: DriftState) => {
    const moving = !state.fallTicks && Math.hypot(state.vx, state.vy) > 15;
    if (equipment === 'shovel') loop('scrape', 0.08, moving);
    if (isBlizzard(state)) {
      loop(stadium ? 'ventilation' : 'blizzard', 0.12, blizzardWind(state).strength > 0);
    } else if (equipment === 'machine') {
      loop('water', 0.09, moving);
    }
  };
}
