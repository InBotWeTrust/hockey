# Duel cosmetic regression fix plan

**Goal:** Correct opponent goalie appearance and selected home venue in ordinary duels, preserving tournament scheduling and frozen venue snapshots.
**Spec:** User-adopted tester report: each participant sees the opposing keeper in the opponent's selected kit; purchased/selected home arenas appear in duels.
**Execution:** Inline, no delegation. Preserve unrelated local artwork and release receipts.

- [x] Reproduce venue defaults through actual challenge/matchmaking APIs and assert snapshot stability; observe RED.
- [x] Connect existing venue resolver at ordinary match creation; honor explicit neutral/random matchmaking policies and expose actual home/away roles. Preserve tournament-supplied venue and legacy snapshots.
- [x] Add server opponent appearance data from selected owned kit, with a single batched read; assert A/B independence and null/default fallback. Observe RED then GREEN.
- [x] Pass opponent goalie sprites through both active/inactive duel scenes, keeping own player kit independent; preserve non-duel and courtyard behavior, city fallback and URL versions. Observe RED then GREEN.
- [x] Run focused server integration/client/renderer checks, typecheck and builds. Inspect actual rendered integration where locally reproducible; report any missing live-device acceptance.

Confirmed fallback: use the opponent kit keeper if both poses exist; otherwise use the match court keeper; otherwise keep the ordinary amateur keeper. No new keeper images or products are needed. All thirteen ordinary kits and fifty city courts are covered by asset-backed tests.

This completes the already approved cosmetics behavior and existing dev scope. Reuse the previously approved release-notes.json text without changing its wording; user explicitly said the text was approved in advance. Dev deployment was authorized for this continuing task; production remains out of scope.

- [ ] Commit and deploy the verified corrections to dev; verify Actions migration/restart/smoke and deployed client/API presence.
