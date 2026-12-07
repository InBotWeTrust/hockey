# National retro catalogue implementation plan

> Execute inline with superpowers:executing-plans; preserve existing shop filters/cache changes and unrelated release receipts.

**Goal:** Add the five approved national retro collections, priced at 74500 coins each, to the existing shop, cabinet and appearance selection. Include the approved shop filters/cache fix. Prepare dev and production release after checks and explicit release-text approval.

**Architecture:** Add five catalogue rows through a forward-only migration. Use the existing cosmetic purchase/equip and keeper fallback paths. Deliver bounded WebP sprites, five independent cabinet parts per kit and two generated square covers per kit, all with content digests. Reuse cabinet logical registration from the artwork templates.

**Tech stack:** PostgreSQL migrations, React/Zustand, Pixi, Sharp, built-in image_gen, Vitest, GitHub Actions.

- [x] Observe failing catalogue/filter/registration acceptance tests.
- [x] Generate ten covers from approved layouts and national jerseys; copy and register all artwork, descriptions and migration. Preserve original draft provenance.
- [ ] Pass targeted tests, size/digest/build audits, local shop/cabinet/game checks and independent final review.
- [ ] Agree exact dev/prod Russian release text; run dev CI/deployment and verify runtime, then dev-to-main production release and verify runtime.

**Known acceptance gap:** Generated player contours do not meet the previously requested maximum-one-pixel invariant. Record measured differences honestly; local integration does not waive this requirement. Do not silently declare gameplay art fully accepted for deployment.
