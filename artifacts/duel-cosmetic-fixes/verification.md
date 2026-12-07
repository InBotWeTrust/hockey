# Duel venue and opponent appearance regression fixes

## Evidence and changes
- Ordinary match creation bypassed resolveDuelVenue and persisted neutral_default for all challenges and matchmaking policies. Actual challenge/matchmaking API tests observed four failing assertions before correction.
- Direct challenges now snapshot the challenger's effective home arena. Matchmaking honors neutral_default/random_participant_home/random_unselected; tournament-provided venue stays authoritative. Legacy/created snapshots remain immutable. Home/away roles now reflect the saved owner for ordinary duels too; calendar expectations were updated for newly created home challenges.
- The client used its own selected uniform for both the shooter and keeper. Three appearance regression tests observed RED, then GREEN after separating opponent keeper input.
- Match DTO now exposes only selected owned uniform sprites in one batched query for the two participants, without inventory or balances. The API test reproduced the missing field, then caught the detailed match-state builder overwriting it with null; both response paths are corrected. Tested A/B perspectives, selection reset, and an unowned selection fallback.
- Both active and inactive duel scenes pass opponent sprites explicitly; null prevents falling back to the shooter's retro uniform. A selected opponent keeper takes priority over city art in duels; the city keeper remains the fallback when the opponent has no keeper assets. Non-duel city/retro behavior and courtyard assets remain unchanged. URL content versions apply to opponent keeper assets too.

## Verification
- Server integration/regression: 273 passed, 32 skipped across ordinary duels, venue roles, arena API and tournament scheduling.
- Client regression: 433 passed across DailyScreen, PlayView, cosmetic resolution, renderers and match backgrounds. Includes two real scene-prop integration cases (period_active and inactive accepted state).
- Workspace typecheck passed; targeted ESLint passed. Server and dev-target web builds passed; final built asset graph checked separately.
- No live Sirius/Arkaim account reads or mutations, no balances/equipment changed, no real invitations sent outside isolated test DB/Redis. No real-device multiplayer acceptance claimed.
- No push or deployment performed for this fix scope.

## Confirmed fallback
User clarified: kits with dedicated keeper sprites use them; otherwise the keeper comes from the court; with neither, the ordinary amateur keeper remains. No new generation required. Asset-backed resolution tests cover all thirteen ordinary kits across all fifty cities, verify both keeper files exist, and verify both standard amateur poses for the default court. Existing sixteen kit/player images remain unchanged.

## Release scope
This corrects the existing approved cosmetic integration: no new assets, products, prices, gameplay rules or tournament scheduling changes. Reuse the unchanged approved release notes and continuing user authorization for dev. No production deployment.
