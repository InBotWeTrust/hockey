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

## Approval and independent checks

The user explicitly approved the exact five production release-note items and instructed deployment after CI succeeds. The approved JSON remains unchanged (worker release-notes-eea16f6c0f01814f.js). Draft PR #580 head dc9deb6aff18ef4ad29fb558f111c91facedcabe is under full CI run 47783908458. No main merge or deployment yet.

An independent read-only review of 37dc18fe..dc9deb6a found no substantive issues or production merge blockers. It inspected migrations, atomic/idempotent purchases, challenge/tournament venue precedence, keeper fallback, courtyard preservation, swipe guards, and scoped icon navigation. A separate blind humanizer-ru text check reported no substantial findings; linear structure is appropriate for a changelog. Neither reviewer changed code or accessed live DB/UI.

The current CI passed types, lint, both builds, initial-load budget, game-core tests, mobile tests and the complete web suite. Server tests remain in progress. For context, the last successful main CI (46946175120) spent approximately 34 minutes in server tests, so the current long stage is not by itself evidence of a hang.

## Full CI historical fixture correction

CI 47783908458 passed all prior stages and completed the full server suite with 2904 passed, 87 skipped, and only three failures in historicalRewards. Those fixtures intentionally create a pre-121 DB plus selected additive relations for modern readers. Local reproduction observed all three RED; a direct local test-schema query confirmed SQL42P01 for missing user_cosmetic_ownership. Actual production migration order is unaffected: cosmetic schema is installed before new API startup.

The fixture now reuses only the DDL prefix of migration275, found with an explicit guarded first cosmetic INSERT boundary. It deliberately omits later city catalog data/selection updates/count invariants absent from a pre121 DB. Existing reward/snapshot/balance/ledger assertions remain untouched. Two new assertions require me/opponent sprites null for historical users without ownership. Observed GREEN: three historical cases and eight cosmetic cases pass. Independent read-only re-review found no blocker. Runtime application code, SQL migrations, assets and approved production text are unchanged by this correction. Full CI will be repeated on the updated head before merge.

Current authorized release candidate: ef0bee476408a187812b28283623e5fde3d7a744 on co_dex/cosmetics-production-20261207; full CI https://github.com/InBotWeTrust/hockey/actions/runs/47792448376 is running. Approved five-item release text and worker eea16f6c0f01814f are unchanged. After green CI: verify current main, ready/merge PR580 with exact-head guard, observe production Deploy workflow and run /private/tmp/hockey-verify-cosmetics-production.py against this worktree. No main merge or production mutation has yet occurred.

## CI runner isolation recovery

Run47792448376 was terminated at the65-minute job limit. Completed-job logs confirmed historicalRewards cases passed. Server progress continued to cancellation, but several fixtureAttempts setup hooks exceeded the default10s, followed by deadlocks, plus a push/queue setup timeout. No final full-server passing result is claimed for this run.

The full server suite is now a three-way matrix, with one fresh PostgreSQL and Redis service pair per GitHub job. File execution remains sequential inside each shard. Per-test timeout remains20000ms; only async database setup/teardown receives30000ms, preventing a timed-out-but-still-running schema reset from racing subsequent cases. The build/core/mobile/web job remains intact. Docker requires both build-and-test and the entire server-tests matrix; fail-fast:false preserves diagnostics without allowing a failed shard to pass the gate. There are no test filters, removed cases or new skips.

Real Vitest createVitest/BaseSequencer validation confirms all334 files covered exactly once (112/112/110), no duplicates or missing files; see ci-shard-coverage.json. YAML parser validates the matrix, service isolation, shard command and Docker dependencies. Independent read-only review found no blockers. Local regression across the previous failing fixtureAttempts60, push queue7, historical3 and cosmetics8 cases: all78 pass. Runtime code, SQL migrations, assets and approved five-item release text are unchanged by this infrastructure correction. Production deployment workflow is unchanged; only CI orchestration and hook setup timeout change.
