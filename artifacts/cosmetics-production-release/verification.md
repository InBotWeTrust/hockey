# Scoped cosmetics production release

## Scope and provenance

Prepared from current origin/main 37dc18fe in an isolated managed worktree. Source behavior: dev feature 7e00f0ef, duel fixes eb2e280c, swipe fix 535c57d0 and locker menu sizing from d9959439. A full dev merge would change 980 files and carry unrelated unreleased work; this branch ports only cosmetics and its fixes. Dev-only transfer/smoke workflow changes are excluded. Existing production workflows, game-core, allowlists, other modes and authentication configuration are unchanged.

Conflict resolution preserves production-only behavior. Navigation icons are opt-in for the cosmetic shop and cabinet; every other SectionPanorama retains existing thumbnail navigation. Added regression verifies default thumbnail behavior. Removed dev-only adjacent imports from app/DailyScreen conflicts. Existing cabinet/swipe/duel tests are retained. The approved normal navigation size is restored.

## Database and assets

Migrations 275–278 create permanent cosmetic product/ownership/request tables, add a nullable selected uniform reference, expand the existing arena unlock constraint to include shop, and seed/update product metadata. They are transactional and do not delete user inventory, balances or progress. Read-only production verification found all fifty exact catalog bonus slugs active and linked to arenas (50 expected, 50 matched, 50 eligible). The cosmetic_product table is not yet installed there. No production DB mutation has occurred.

Local artifact audit passes: sixteen uniforms, fifty arenas, eighteen cabinet outfits, 340 runtime references, valid image hashes and no local previews. Image size tests pass. Production initial JS gzip is 188465 bytes and CSS gzip 78890 bytes, within the existing performance budget.

## Local verification

Workspace typecheck and lint passed. Server and production web builds passed. All twenty-one changed/new client suites pass: 655 tests, with two workers. An earlier broad local web invocation was interrupted after overloading the machine and exposing one old decorative-thumbnail assertion; that assertion was updated for aria-hidden SVG icons. It is not claimed as a full passing run. Concurrent initial server setup exceeded ten-second hook limits; the isolated server regression was rerun after removing the broad web load. Final result: 278 passed and 32 skipped for duels/arenas/schedules, then all eight cosmetic purchase/selection tests passed. Those cosmetic fixtures originally referenced dev-only access columns; fixtures now use existing production level/lifetime_goals_total. Production access logic and schema outside the cosmetic migrations remain unchanged. The final notes-bearing production web build also passed.

Release notes were expanded from the dev hotfix text to the full production feature scope and checked with humanizer-ru: zero errors; one advisory rhythm warning, acceptable for a changelog. This text is a draft pending explicit production approval. No merge, push to main or deploy dispatch is authorized by this draft.

## Pending gates

- Local checks complete; draft main PR https://github.com/InBotWeTrust/hockey/pull/580 created for CI only.
- Complete exact-head CI before production merge.
- Obtain explicit approval of the five production release-note items before merging/deployment.
- After approval, require passing CI and observe Actions build/migrations/restart/smoke and exact runtime assets.
