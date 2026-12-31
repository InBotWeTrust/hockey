import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import type { InventoryState } from '../api/inventory.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { lockerCabinetAppearance } from './lockerCabinetAppearance.js';
import type { LockerUniformRegistration } from './lockerCabinetPlacement.js';
import uniforms from './locker-uniform-registration.json';
const registrations: Record<string, LockerUniformRegistration> = uniforms;

export function useGoalieKit(owner: string, state: InventoryState) {
  const cosmetics = useCosmeticsStore((s) => (s.ownerId === owner ? s.data : null));
  const { uniform } = lockerCabinetAppearance('amateur', cosmetics, state);
  const kit = uniform === 'uniforms/default' || uniform === 'uniforms/yard' ? undefined : registrations[uniform];
  const team = kit ? uniform.slice('uniforms/'.length) : 'club';
  function teamArt(part: 'mask' | 'glove' | 'stick' | 'pads') {
    return cosmeticArtworkUrl(`/locker-room/career/gear/${team}/${part}.webp`);
  }
  return { cosmetics, kit, teamArt };
}
