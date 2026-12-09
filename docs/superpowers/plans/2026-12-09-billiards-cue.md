# Billiards cue implementation plan

**Goal:** Add the agreed consumable carbon-blue cue, server-authoritative equipment and resource accounting, shop purchase, and local preview. No deployment.

**Architecture:** Add a per-user cue account, reuse visitor-shop receipts and payments, and publish equipped cues in the existing game runtime. Gate changed gameplay on bar engine 26; preserve earlier match rules. UI uses shared equipment selection before games and match commands during a player's turn. Add pure guide geometry beside the pool physics.

**Tech stack:** Existing TypeScript / React / Fastify / PostgreSQL / Vitest stack.

## Agreed specification
- Standard cue is unlimited, maximum power .8; slider shows 0–80. Carbon-blue cue maximum 1, slider 0–100; 500 shots per purchase. Rebuy adds 500 without auto-equipping.
- Price 129 RUB equivalent = 6450 coins; stars follow current inventory divisor. Shop uses existing two-currency flow.
- Standard aim length is current .778 minus two dash periods .064; target-ball continuation two periods .064 extra. Carbon uses .778 and existing .18 target continuation plus one short rail rebound, derived from actual spin/power physics. No cue-ball exit guide after ball collision or random miscues.
- Choose before games or during own turn before a stroke; retain angle/spin, clamp power on downgrade without raising it on upgrade. No switching during animation or opponent turn. Standard fallback at zero. Immutable shot cue identity remains visible on last carbon shot.
- Server validates ownership, turn, power, idempotency and resource debit atomically. Opponent sees authoritative cue during aiming and stroke.
- Existing engine matches retain their rules. Bump bar and shared core version, explicitly preserve hockey shot compatibility.

## Tasks
- [x] RED/GREEN core equipment rules, power caps, cue switching, shot identity, guide geometry and version compatibility.
- [x] Add forward-only schema/catalog migration; transaction-safe purchases, selection, consumption, snapshots and route validation. Verify retries, final shot, rollback and opponent state in isolated SQL tests.
- [x] Add shared cue selector and count, lobby/character launch integration, game sprite and guide/power UI, shop artwork/copy. Verify meaningful component behaviors.
- [x] Run appropriate core/server/web checks, isolated local migration and authenticated local preview where available; show browser examples without deploying.

## Review focus
Last shot exhaustion must keep its carbon artwork; duplicate/stale/invalid commands must not debit; current match cannot be changed through pregame API; old engines must not gain a new cap; only the shooting owner pays; account switching must not reuse another user's inventory cache.

## Local verification
- 39 core, 35 server unit, 42 isolated SQL integration and 54 web tests passed (170 total). Root lint, build and server/web typechecks passed.
- Browser: real local purchase for 6450 coins / 129 stars, equip and shot resource 500 to 499; light/dark mobile selector checked. Opponent appearance and bank guide also shown in isolated examples.
- Initial build audit: JS gzip 198011 bytes, CSS gzip 79875 bytes. New carbon game image 13488 bytes and cover 33476 bytes.
- Only local database hockey_cosmetics_20261206 used for preview. No push, merge or deployment. Two-human live network acceptance not exercised; opponent state covered by SQL tests and isolated visual example.
