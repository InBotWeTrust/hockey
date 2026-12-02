# Achievement Stage Isolation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Do not delegate implementation unless separately authorized.

**Goal:** Keep cumulative milestones continuous, require fresh attempts for repeatable game feats, and precisely reverse proven accidental stage/reward grants across hockey and bar achievements.

**Architecture:** Classify every ladder by its actual condition. Cumulative totals and cross-game/day streaks retain progress. Within-game feats update only the active stage from a new qualifying source; historical peaks cannot complete future stages on reward claim. Reuse stage event receipts, row locks and existing currency ledgers. Reconciliation must be idempotent, backed up, audited and limited to proven invalid grants.

**Tech Stack:** TypeScript, PostgreSQL, Vitest, GitHub Actions.

**Spec:** User request in this chat on 2026-12-02: different sniper techniques must be repeated for the next level; days in a row continue. Inspect all hockey/bar ladders and reverse erroneous grants for all affected players.

## Global Constraints

- Preserve the already committed badge fix and unrelated dev work.
- Preserve valid cumulative progress and independent achievements from the same game.
- Reproduce bugs before fixing, observe RED/GREEN and verify relevant lifecycle tests.
- Production rollback is explicitly authorized. Never infer affected rows solely from level > 1.
- Audit and prepare exact backup/reversal before applying data changes; stop if evidence is ambiguous or balances cannot be reversed exactly.
- Production deployment uses GitHub Actions only and requires approval of exact release notes in AGENTS.md.
- Never expose credentials or publicize player identities/balances in Actions logs.

## Review Focus

- Claims must not replay old maximums into fresh-attempt levels.
- A replayed observation or another revision of the same completed attempt must not credit another stage.
- Counters for lifetime totals and ongoing multi-game/day streaks must retain valid accumulation.
- Invalid claimed rewards, unclaimed stages, later legitimate events and dependent XP milestones need distinct reconciliation evidence.
- Concurrent claims/game events and a rerun of reconciliation must not double grant/deduct or lose valid progression.

## Tasks

- [x] Audit every tiered definition and document cumulative/streak/fresh-attempt/one-off classification.
- [x] Read-only production audit through existing SSH credentials in Actions; retain only anonymous aggregates in logs.
- [x] Add failing lifecycle tests for sniper arsenal and graded bar feats; verify generic hockey replay isolation.
- [x] Fix fresh-attempt observations/claim refresh without resetting legitimate cumulative counters.
- [ ] Prepare reconciliation audit/dry-run/backup/apply/verification with immutable evidence and idempotent adjustment receipts.
- [ ] Verify tests, builds, migration compatibility and independent review.
- [ ] Prepare exact release notes; obtain the required approval before deployment-triggering actions.
- [ ] Deploy approved fix, back up affected data, apply proven reversals and verify runtime/catalog/balances and repeat-run no-op.

## Execution evidence and current hold (2026-12-02)

- Production read-only audit Actions: 46924503314 and 46927576616 (success). No production data was changed.
- Audit found 31 instant completions on fresh bar/duel ladders; reward snapshots agree with the paid currency ledger. The two later bar-40 level-2 completions have fresh source events from different games and are not blanket rollback candidates.
- Classification is documented for all 168 stage-backed cards in `2026-12-02-achievement-progression-audit.md`.
- Initial regression run: 24 failures / 25 passes (before the fix). Expanded stage isolation tests pass after the fix.
- Full achievement suite after runtime fix: 392 passed; server typecheck/build and scoped ESLint passed. Additional replay/evidence tests added afterward require the final combined run.
- Runtime changes: restrict historical refresh to cumulative ladders/one-offs; fresh bar/duel observations use the active stage and stable game source; exact pool margins require exact equality; preserve continuous training/day and duel win streaks on claim.
- Independent runtime review found no remaining actionable defects after clarifying fresh daily shot segments and earned streak milestones.
- Recovery tooling is conservative and remains local: replay every real duel from shots; replay proven fresh bar completions only; refuse unknown later bar gameplay, ambiguous paid ledgers, dependent experience milestones, nonzero token deductions or insufficient balances. Never silently lose a later legitimate attempt.
- Recovery has local tests for dry-run, hash/backup gate, compensated rewards, rebase of a later real sniper game, idempotency, legitimate cumulative streak preservation, and missing evidence failures.
- **User explicitly selected “Пока не выкладывать” for dev and production. No deployment-triggering action is authorized while this hold remains. Do not apply production corrections before the fixed runtime is deployed.**
- The new bundled replay-audit workflow/entry and recovery code have not been pushed or run on production. Existing remote audit is SQL-only and completed.
- Pending: finish independent recovery review, final combined tests, then retain local changes. After an explicit resume: refresh remotes, obtain exact release-note approval, scoped dev/prod releases, full bar evidence reconstruction where needed, production dry-run, verified backup, reviewed manifest and idempotent apply/verification.

Final local combined verification: 29 suites / 403 tests passed; the added exact-margin display assertion also passed in a targeted test. Scoped ESLint, server typecheck and server build passed. No runtime/gameplay changes have been pushed since the hold; no deployment or production correction has occurred.
Independent recovery review completed: previous continuous-streak finding was retracted after inspecting the actual cumulative set and regression test. No confirmed blockers remain in the conservative local recovery implementation; unknown later bar gameplay deliberately blocks any correction. Production replay audit, backup and apply remain unperformed under the user's hold.

## Release resumed

The user explicitly resumed dev and production release on 2026-12-02. Scope includes reward badge refresh, stage isolation/continuous streaks, ten-second duel invite lifecycle, and unified bar player occupancy. Prepare scoped checkouts from current dev/main; do not promote unrelated dev features to production. Exact updated release-note text still requires approval before any deployment-triggering action. Production correction remains authorized but requires fixed runtime, complete evidence, dry-run, backup and idempotent apply.
