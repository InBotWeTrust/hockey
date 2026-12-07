# Shop cosmetics implementation plan

Goal: connect the approved 15 uniforms and 50 city arenas to the existing shop, locally only.
Architecture: additive PostgreSQL ownership and product catalog; authenticated API; existing purchase currency modal; shared rendering appearance resolution. Native execution in this session, without delegation. No push or deployment.

Constraints: permanent purchases; original uniform/default stadium free; amateur access required; city arena purchase requires city completion; all modes except courtyard use selected uniform; city home arena includes its goalie. Preserve tournament seeding and home/away schedule. No gameplay balance or simulation changes.

- [x] Add failing server purchase/access/concurrency/ownership tests and rendering resolution tests; observe RED.
- [x] Seed 65 approved products, add atomic idempotent purchases and selection APIs. Use existing balance and amateur access policies.
- [x] Add shop categories and image gallery with the existing currency chooser, ownership/selection actions, beginner gate and errors.
- [x] Apply selected uniform sprites to game renderers, preserve courtyard appearance and city goalie priority. Check tournament venue resolution without changing fixture ownership.
- [x] Run targeted server/web tests, typecheck, lint/build as relevant; inspect actual local shop in browser. Report missing acceptance separately.

Review focus: duplicate taps and concurrent purchase; insufficient coins/stars; unowned selection; unfinished city; stale asynchronous appearance loads and account changes.


## Local verification

- API integration: 7 cosmetic tests passed against a task-owned PostgreSQL database and Redis. Purchase authentication, currency pricing, concurrency/idempotency, ownership, beginner/city access, insufficient funds, city purchase/equip and default venue fallback covered.
- Existing arena API: 14 tests passed. Tournament scheduling: 48 playoff and 5 pair scheduling tests passed. No tournament seeding or home/away policy changes.
- Client: 222 tests passed before subsequent UI revisions. After revisions, 161 targeted tests passed; the final caption removal passed all 4 catalogue tests again. PlayView (65), ice (4), purchase modal (3) were covered earlier. These are targeted suites, not a full monorepo run.
- Server/client typechecking and builds passed. ESLint passed for changed runtime files. Build warnings: large chunks, mixed static/dynamic profile imports and outdated Browserslist data.
- 65 approved covers copied. All 94 player/retro goalie WebPs compare pixel-identically with approved sources. All 50 original gameplay ice files and goalie pairs exist.
- Actual browser, isolated local profile: coins purchase of uniform, equip and persisted reload; arena purchase for stars; purchased arena selection and persistence through profile; retro goalie gallery; arena completion gate; light/dark shop and details; onboarding chevrons/progress dots; captions removed.
- Arena selection controls/default stadium removed from the shop as requested. Existing profile arena chooser remains authoritative. Local development theme controls are excluded from release builds.
- Actual two-player duel and tournament matches were not played in the browser. Their venue/rendering contracts are covered by targeted tests and code inspection; no real-device acceptance or CI/deployed runtime verification claimed.
- No push, merge, PR or deployment performed. Local app: http://127.0.0.1:5177/inventory?category=arena .


## Locker room follow-up

Added permanent uniform and home arena slots to the existing locker room. Both selectors show purchased products and a free original/default option, share authoritative cosmetic selection state, prevent duplicate saves and expose retryable errors. Existing profile arena selection remains available. Removed uniform equip/reset actions from the shop as well: both shop categories now only sell and preview products.

Verification: 13 targeted tests passed (locker selectors, locker screen, shop catalogue), web typecheck and changed-file ESLint passed. In the actual local browser, selected original/default options, verified persistence after reload, and selected purchased Toronto and Start again. No deployment.


## Approved locker-room uniform cover series

Generated and locally integrated 16 final covers: 15 paid uniforms plus the free original. The approved Red Line composition is reused: a real hockey helmet with visor/strap and transparent ear guard, gloves resting on their sides, a low folded adult sweater on top of shorts with both lower legs visible, and folded socks. Earlier rejected helmet/proportion attempts are not used. New square 640px WebP assets are named locker.webp; the old cover.webp ice layouts and all gameplay sprite bytes remain unchanged.

Migration 276 updates only paid uniform cover/gallery metadata: locker cover first, original ice layout second, existing poses after those. The original form uses its new cover in the locker picker and slot. Retro recognition now uses the goalie sprite instead of a fixed gallery length.

Local verification: 91 targeted tests passed, TypeScript and changed-file ESLint passed. All 16 assets have square dimensions. The isolated preview database has all 15 galleries in the correct order, with 8 slides for ordinary sets and 10 for retro sets. Browser verified all 15 paid covers loaded, Red Line's first and second images, and the original/owned form images in the locker room. No push or deployment.
