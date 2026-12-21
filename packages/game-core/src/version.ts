export const GAME_CORE_VERSION = 142 as const;

// Versions 89–140 add bar games, Rhythm, caretaker games, private submarine rescues and billiards bot and aiming-guide updates, and New Year Cup snowman gear and ricochets. Version 141 clears shared aim on cue changes. Standard hockey shot simulation remains identical to 88.
// 142 opts into career classic via a frozen pair of team snapshots. Old sessions retain their shot path.
// Reassess this compatibility explicitly on the next engine version bump.
export function isShotCoreVersionCompatible(version: number): boolean {
  return (
    version === GAME_CORE_VERSION ||
    (GAME_CORE_VERSION === 142 && [88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141].includes(version))
  );
}
