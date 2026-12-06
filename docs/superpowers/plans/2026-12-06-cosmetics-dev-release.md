# Cosmetics dev release implementation plan

> Execute inline with superpowers:executing-plans. No delegation. Existing isolated shop-cosmetics-local worktree.

**Goal:** Integrate the complete approved shop and cabinet collection, optimize runtime artwork and prepare the authorized dev release.
**Architecture:** Keep existing product migrations and appearance resolution. Content-version all shop/cabinet URLs using a generated digest manifest, with bounded on-demand Workbox caching covering image and Pixi fetch requests. Preserve geometry and alpha during WebP compression. Strip local preview pages from the build.
**Tech Stack:** React, TypeScript, Fastify/PostgreSQL, sharp/WebP, Vite/Workbox, GitHub Actions.
**Spec:** User's current request and the previously approved shop/locker plans. Deployment target is dev only; release notes require explicit approval before triggering deployment.

## Global constraints
- Preserve unrelated edits, existing ownership, balances, authentication and production.
- No recoloring or regenerated artwork in this task. Compression keeps dimensions and alpha exact.
- Original one-pixel silhouette acceptance for Red Machine remains unmet, recorded as a known visual limitation.
- Runtime files must be WebP; cache only requested assets, never all cosmetics at startup; never cache API responses.

## Review focus
- New release changes image URL when file content changes; old caches do not hide new art.
- Both regular img and Pixi fetch textures are eligible for bounded caching.
- Compression must preserve alpha byte-for-byte, canvas and cabinet contact coordinates.
- Every catalog/gallery/sprite/cabinet URL must resolve in built output, with 16 paid uniforms and 50 arenas.
- Local HTML previews and source generation artifacts must not ship or precache.

## Tasks
- [x] Audit runtime asset references, sizes and upstream changes; retain existing local preview sources.
- [x] Add cache/versioning regression tests, observe RED, implement manifest consumer and Workbox rule, observe GREEN.
- [x] Compress WebPs with exact alpha/dimensions, retain only smaller results, generate hashes and asset report.
- [x] Build and test server/web integration, asset graph, generated service worker and image metadata; inspect local browser.
- [x] Review complete diff and migrations, prepare exact Russian release notes, obtain approval.
- [ ] After approval only: integrate current dev through PR, monitor CI/Actions, verify deployed dev runtime and report evidence.
