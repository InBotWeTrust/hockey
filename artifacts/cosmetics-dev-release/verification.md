# Cosmetics dev release verification

Scope: 16 permanent uniforms, 50 city arenas, three cabinet backgrounds, independent equipment, existing ownership and match appearance integration. Dev only. Release notes approval remains pending.

## Observed checks
- Full workspace lint passed.
- Server typecheck/build passed; web typecheck passed after correcting new hook callback return types.
- Cosmetic/arena API integration: 22 passed in isolated checks DB. Initial concurrent run timed out during migration hooks; serial rerun with 60-second preparation limit passed in 11 seconds.
- Tournament home/away scheduling: 59 passed.
- Related web screen regressions: 123 passed. Tests now reflect six equipment tabs, the two additional shop categories and versioned artwork URLs.
- Focused cosmetic/placement/renderer/store suites: 53 passed.
- Daily game screen: 341 passed.
- Cache versioning tests observed RED for all three API actions, then GREEN after integrating URL digests.
- Equipment instance lookup observed RED, then GREEN with the rest of the screen regressions.

## Existing full-suite failures
The broad web command reported 3660 passed and 11 failed before updating the affected expectations. Seven additional suites use node:test but are collected by Vitest and report no Vitest tests. These script files and the runner are unchanged.

The remaining unrelated test failures were reproduced from a clean archive of current dev commit 4ef0eea0, using the same installed dependencies: two mapLayout expectations (outdated coordinates/rounding) and one ReferralsScreen mock missing PublicExperienceBadge. Baseline result: 3 failed, 7 passed. No map/referral runtime changes were made for this feature. Full-suite green is not claimed.

## Known visual limitation
Red Machine game sprites are generation-only drafts. The earlier requirement for original silhouette alignment within one pixel remains unmet (IoU 94.5-98.8%). This scope does not regenerate or recolor them. No real-device or real two-player match acceptance is claimed.

## Release gate
No dev push, merge or deploy until the exact Russian release notes text has explicit user approval per AGENTS.md. Production is out of scope.

## Final build and browser evidence
- Web dev-target build succeeded; generated worker has a 160-entry on-demand cosmetics cache covering images and Pixi fetch requests. Precache remains 28 shell entries; local preview pages are absent.
- All 339 catalog/cabinet/game asset references and their content versions resolve in the build.
- WebP compression: 324 files, 212,269,484 to 67,179,566 bytes (68.35% saved). Exact dimensions and alpha channels verified for every re-encoded image. Originals retained locally under /tmp/hockey-cosmetics-before-compression-20261206.
- Browser inspected real local profile without purchases or equipment changes: 16 shop items, Red Machine cover version and 640-square decode, light/dark details, selected cabinet with all 12 images decoded and content-versioned, equipment clear of bottom navigation. Built app login rendered on local port 5188; no new login performed.
- Startup performance budget fails on clean dev as well: baseline JS gzip 241,326 + CSS gzip 83,886 bytes; final JS gzip 241,982 + CSS gzip 84,037. Full artwork manifest kept out of startup; added compressed startup bytes limited to 807 bytes total. Existing budget failure is not presented as green.
- No CI/deployed runtime verification yet; no push, merge or deployment performed.

## Display-sized artwork follow-up (2026-12-07)
Final shipped image set: 290 WebPs, 19,819,816 bytes versus the earlier 67,179,566 bytes. Thirty-four superseded local files (7,433,044 bytes) are excluded by the build plugin; local sources remain available. Cabinet parts use 256/320/384/896px role limits, game/gallery sprites use an 832px maximum edge, covers remain 640-square. Logical cabinet registration and Pixi display dimensions are unchanged. Object size/aspect/alpha checks observed RED then GREEN; 20 placement tests passed. Browser inspected decoded smaller artwork in the real selected cabinet and an 832px game sprite in the shop gallery. A new built-asset audit checks both all runtime references and the absence of unused output images. Earlier exact native-dimension/alpha QA describes the pre-resize stage; resizing intentionally resamples alpha. The Red Machine original-silhouette acceptance gap remains.

## Release authorization (2026-12-07)
User confirmed: "потом грузи на дев, текст согласован заранее". Existing release-notes.json text is approved for the exact cosmetics/cabinet dev scope. Dev release authorized; production remains out of scope.
