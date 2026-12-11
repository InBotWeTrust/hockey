# Goalkeeper release implementation plan

**Goal:** Release accumulated local goalkeeper, billiards guide and bar-transition fixes to dev then production. All 21 kits, including eight retro kits, remain available. No player selections are reset.

**Execution:** Inline without delegation; preserve unrelated changes and preview sources.

- [x] Generate 26 ordinary-kit goalie sprites, compress, version and normalize.
- [x] Connect every kit and enforce kit > opponent arena > amateur goalie priority in relevant modes.
- [x] Add standard cue continuation and bar transition fixes, verify locally.
- [ ] Prepare scoped candidates based on current dev and main, keeping environment-specific work.
- [ ] Obtain explicit approval of exact release notes before triggering deployment.
- [ ] Verify CI, deploy dev and verify runtime, then deploy production and verify runtime.

User cancelled the temporary retro suspension before any remote push or deployment. Local experimental disabled flags are removed; no retro suspension migration is included.
