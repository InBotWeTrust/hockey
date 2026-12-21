import { GAME_CORE_VERSION, isShotCoreVersionCompatible } from '@hockey/game-core';

// Career snapshots start at 142. In 143 absent gear coefficients reproduce 142.
export function supportsCareerShot(version: number): boolean {
  return version >= 142 && isShotCoreVersionCompatible(version) &&
    (version === GAME_CORE_VERSION || (GAME_CORE_VERSION === 143 && version === 142));
}
