# Red Machine local collection

Approved: sixteenth purchasable uniform, 99,500 coins, amateur access, no bonus completion gate. At the current divisor of 50 the price is 1,990 stars. No dev/production release, account changes, or purchases on the local preview profile.

## Outputs
- Eight generated game sprites and two 640-square covers: `packages/web/public/shop/cosmetics/uniforms/red-machine/`.
- Five independent generated locker items: `packages/web/public/locker-room/v1/uniforms/separate-v7/red-machine/`.
- Product migration: `packages/server/db/migrations/278_red_machine_uniform.sql`.
- Local previews: `/previews/red-machine-v1.html`, `/previews/red-machine-locker-v1.html` and the existing all-outfit gallery.
- Source paths and comparison metrics: `assets.json`; locker sources are recorded in `../locker-separate-collection-v7/manifest.json` under `uniforms/red-machine`.
- Prompts: `locker-prompts.json`, `cover-prompts.json`, `sprite-prompts.json`. All art used the built-in generation tool; no code recoloring. Normalization only crops, sizes and places the generated sprite on the original-size transparent canvas.

## Acceptance status
Shop integration is local and verified. Eight server cosmetic tests passed after two observed RED failures before migration. Sixteen focused web placement/appearance tests passed. Web and server TypeScript and targeted ESLint passed. All fifteen referenced images decode, required transparent images have alpha, and no files are missing. Description humanizer-ru lint: zero errors/warnings. Browser checked sixteen products, premium order, both themes, all ten product slides, and currency-choice modal without a purchase.

The strict original-sprite silhouette requirement is NOT met. After canvas/bounds normalization, silhouette intersection-over-union ranges from approximately 94.5% to 98.8%. User declined code recoloring and explicitly requested continuing only with generation. These generated sprites remain visual-review drafts; do not describe them as matching the originals within one pixel or as approved for release. No claim is made about real-match acceptance.

## Historical design references
- https://commons.wikimedia.org/wiki/File:URS_ice_hockey_red_jersey_1976-1981_single.png
- https://lelands.com/past-auctions/2023-summer-classic/early-1980s-soviet-union-mens-national-ice-hockey-game-worn-jersey

The artwork is a generated red/white Soviet-inspired game kit with white Cyrillic СССР on the front abdomen, rather than a photographed historical garment. Player back views naturally hide the front inscription.

## Generation retry
Both shooting poses were regenerated from a single original reference. Silhouette IoU improved from 93.86% to 94.47% for left and from 92.80% to 94.88% for right. Only generated artwork was normalized; no recoloring or original-silhouette compositing. Strict one-pixel acceptance remains unresolved.

Runtime delivery update (2026-12-07): assets are now resized for display; game sprites have an 832px maximum edge, locker parts have role-specific sizes. The original source/canvas normalization records above document generation, not final decoded delivery dimensions. Runtime sizes and digests are recorded in ../cosmetics-dev-release/display-sized-compression.json. Logical display geometry is unchanged.
