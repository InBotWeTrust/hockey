export const GAME_CORE_VERSION = 172 as const;

// Versions 89–140 add bar games, Rhythm, caretaker games, private submarine rescues and billiards bot and aiming-guide updates, and New Year Cup snowman gear and ricochets. Version 141 clears shared aim on cue changes. Standard hockey shot simulation remains identical to 88.
// 142 on dev updated Grigory without career snapshots. Local 142 opted into career Classic
// only with frozen team snapshots. The version alone never selects career physics.
// 143 supports explicit equipment coefficients. Missing snapshots keep all 142 defaults.
// 144 changes career recovery and tournament fatigue only. Frozen shot inputs remain valid.
// 145 enables personal shot physics in new Express and Mix matches. Existing snapshots keep their path.
// 146 scores new career Sniper matches against the opposing keeper. Older snapshots keep template scoring.
// 147 uses personal clocks and contact times for new career Marathon matches.
// 148 measures new career Rhythm series from the skater's actual motion. Older matches retain their sampler.
// 149 pins the career skater for ordinary bonus periods. Earlier attempts retain their template physics.
// 150 applies skate and stick tolerances only to new career bonus attempts.
// 151 adds career gear to new solo shots and tournament Classic. Existing snapshots keep their physics.
// 152 introduces gym replays without changing any shot path.
// 153 rewards uninterrupted open practice. Shot physics and gym replays are unchanged.
// 154 records official shot quality without changing outcomes or old shot paths.
// 155 pins aim for new official matches. Missing aim preserves the previous geometry.
// 156 scales pad openings for personal keepers and adds replayable goalie practice.
// 157 enables pad openings on new open-practice entries with a frozen aim rating.
// 158 splits bar recovery at the eight-hour reset. Shot paths and replays are unchanged.
// 159 personalizes manual keeper drills and measures travel. Match shot physics are unchanged.
// 160 changes bar recovery only. Shot paths, gym and keeper replays are unchanged.
// 161 integrates Grigory (bar runtime 27). Hockey shots, gym and keeper replays are unchanged.
// 164 uses symmetric new snapshots and kit-based gap reduction. Older snapshots keep their style.
// 163 adds asymmetric keeper zones to new snapshots. Absent styles stay symmetric.
// 162 freezes keeper workload limits and fatigue timing on new plans. Existing shots use frozen teams.
// 165 stores full defense series and recovery parameters only on new plans.
// 166 opts new timed keeper drills into continuous play. Frozen plans keep their rounds.
// 167 adds training intensity at settlement only. Shot and movement replay are unchanged.
// 168 freezes slalom pace for new drills. Older plans retain their gate cutoff. Shots are unchanged.
// 172 increases keeper training load only for new sessions. Shot physics is unchanged.
// 171 adapts treadmill steps. Earlier attempts retain their original timing.
// 169 freezes endurance recovery on new plans. Previous shot physics and drills remain valid.
// Reassess this compatibility explicitly on the next engine version bump.
export function isShotCoreVersionCompatible(version: number): boolean {
  return (
    version === GAME_CORE_VERSION ||
    (GAME_CORE_VERSION === 172 && [88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171].includes(version))
  );
}
