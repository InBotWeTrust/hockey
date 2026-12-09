# Pool reactions — local implementation

Approved UX: ten reactions 👍 👏 🔥 😮 😂 🤝 😡 🎯 👎 😎; tap sends the last one (default 👍), hold opens chooser. Selection sends and remembers it per signed-in profile. Cooldown three seconds, at most two per actual turn; selection during cooldown changes the next emoji without sending. Show each sender's most recent reaction over their avatar for three seconds with rise/fade motion. Preserve aiming; allow during opponent turn and ball animation. No deployment.

Implementation: separate authenticated/idempotent reaction endpoint using the existing match row transaction lock and command receipts, independent of gameplay revisions. Store bounded latest events and per-player quota in match JSON; reset quota on actual turn transitions observed by persist. Expose own quota plus both events in snapshots. Profile-scoped local preference; no new account or credential mutation. Reuse polling for opponent delivery. No automatic character responses in this scope.

- [x] Server limiter, idempotency, authorization and transition reset with unit and SQL tests.
- [x] UI hold/tap, chooser, saved selection, cooldown and avatar animation with tests.
- [x] Local browser preview and appropriate checks; no deploy.

User amendment: display for 3000 ms, cooldown 3000 ms; animated emoji 36px (20% larger than 30px).

## Verification
- Core: 2 reaction limiter tests; server: 43 isolated PostgreSQL integration tests; web: 53 tests across seven files. All passed.
- Root lint/build, server/web typechecks, diff check and initial-load audit passed. Initial JS gzip: 198084 bytes; CSS gzip: 79875 bytes.
- Browser: hold opens 10 choices without tap-send; selection/tap emits; allowance 2 to 1 to 0; next-turn reset; own and opponent avatar bubbles; light/dark palette; computed emoji 36px and animation 3s.
- Browser visual reactions used the clearly labelled isolated example. Real local game launch showed the control, but timed out during implementation before a server-backed reaction was sent. Two-human live network acceptance remains untested; delivery and opponent snapshot are covered by isolated SQL tests.
- Last-used emoji is stored per profile in this browser (localStorage); no cross-device synchronization. No automatic character replies. No push/deployment.

## Extension: every bar game (local only)
- Reactions enabled in darts, checkers, ochko, armwrestling, battleship, billiards, Maria cards, online cards and multi-seat card rooms.
- Left side reserves two 34px slots with 8px gap; right side holds rules then exit. Central notice has equal left/right reservations and width based on content. Billiards retains cue and reaction; other games have reaction and an invisible reserved slot.
- Removed the allowance sentence from the picker; badge remains. Picker measured 102px high. Preserved three-second display/cooldown and two reactions per turn; simultaneous armwrestling has two per match.
- Card delivery uses additive migration 283, separate reaction state/receipts, participant checks, per-seat events and explicit resets on authoritative card turn transitions. No card revision changes. Maria timeout/bot loops and multiplayer card moves use the same limiter.
- Verified 51 isolated SQL integration tests, 78 web tests and three shared limiter tests. Server/web typechecks, root lint/build and final web build passed. Final shared-seat bubble deduplication rechecked with 17 multi-table UI tests.
- Browser at 390x844: darts, checkers, ochko, armwrestling, battleship and Durak notice center deviation 0px; reserved gap at least 8px. Picker displayed above game content without clipping; local Durak reaction sent and animated. Temporary viewport override reset. Added local navigation links to all examples and left billiards picker open.
- Browser examples are isolated UI fixtures; real two-human live network acceptance remains untested. Server delivery/authorization and all card formats are covered by SQL tests. Only hockey_cosmetics_20261206 received migration 283; dev/prod untouched.

## Extension: automatic character reactions (local only)
- Per-match deterministic random budget 0–5, persisted in match JSON; no gameplay/core version changes. Only NPC games create a plan, including Maria's server-authoritative cards.
- Good player actions: darts 40+ points (60 is strong), own pocketed pool balls without a foul, captures in checkers, naval hits, 21 in ochko, human wins, and multi-card successful defence against Maria. Event reactions are probabilistic (65%) except strong events, respect budget/cooldown and wait for animation completion.
- Ambient checks are rare (first at 18–33 seconds; later 22–42 seconds, 45% chance). No ambient reactions on pause, pregame or ended matches. A single pending event, deduplication by action identity, and stale-event expiry prevent replays. The existing per-turn and three-second limits also apply.
- Main match and Maria metadata survive polling/reloads. NPC events use the existing public reaction channel/animation; human allowance is separate.
- Verification: six policy unit tests and 53 isolated SQL integration tests passed; server types/build, root lint and diff check passed. Browser observed a real server-generated ambient 👍 over Veronika's avatar in the isolated local API.
- Created one clearly labelled local preview match for Dev Player in hockey_cosmetics_20261206, with no balance/quota/auth/inventory changes. Preview fixture budget pinned to five only for observation; normal matches retain random 0–5. Local seed script and match-link JSON are preview-only files, not release inputs. No push/deployment.
