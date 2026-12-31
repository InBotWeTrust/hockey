import { isShotCoreVersionCompatible } from '@hockey/game-core';
import { AppError } from '../plugins/errors.js';

// Career snapshots start at 142. In 143 absent gear coefficients reproduce 142.
export function supportsCareerShot(version: number): boolean {
  return version >= 142 && isShotCoreVersionCompatible(version);
}

export function assertShotVersion(version: number, career = false): void {
  if (!(career ? supportsCareerShot(version) : isShotCoreVersionCompatible(version))) {
    throw new AppError('conflict', 'Версия игры недоступна.', 409);
  }
}
