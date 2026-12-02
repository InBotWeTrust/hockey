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

- [ ] Audit every tiered definition and document cumulative/streak/fresh-attempt/one-off classification.
- [ ] Read-only production audit through existing SSH credentials in Actions; retain only anonymous aggregates in logs.
- [ ] Add failing lifecycle tests for sniper arsenal and graded bar feats; verify generic hockey replay isolation.
- [ ] Fix fresh-attempt observations/claim refresh without resetting legitimate cumulative counters.
- [ ] Prepare reconciliation audit/dry-run/backup/apply/verification with immutable evidence and idempotent adjustment receipts.
- [ ] Verify tests, builds, migration compatibility and independent review.
- [ ] Prepare exact release notes; obtain the required approval before deployment-triggering actions.
- [ ] Deploy approved fix, back up affected data, apply proven reversals and verify runtime/catalog/balances and repeat-run no-op.
