# Locker Screen Fit Implementation Plan

> Execute inline; no delegation or deployment.

**Goal:** Keep the entire equipped locker and all six shortcuts visible above navigation.
**Architecture:** Reserve a real grid row for navigation. Fit the cabinet background to the remaining stage, while positioning transparent equipment with preserved pixel aspect ratios. Eliminate preview controls and align stock badges to compartment edges.
**Tech Stack:** React, CSS grid, ResizeObserver, Vitest; existing WebP assets.

## Constraints
- Local DEV cabinet only. Preserve existing non-cabinet screens and selection/purchase logic.
- No overlapping menu, cropped equipment, preview status controls, or horizontal dock scrolling.
- Six categories plus back; accessible names remain unchanged.

## Tasks
- [x] Add failing regression for absence of preview controls and all category shortcuts.
- [x] Reserve navigation row; fit cabinet into remaining stage with equipment aspect ratio preserved.
- [x] Remove status switcher; align count indicators on shelf edges.
- [x] Run focused tests, web TypeScript and ESLint.
- [x] Visually verify 430x932, 390x844, 375x667 and 320x568; check lower targets above menu and all seven navigation controls within viewport. Restore browser viewport afterward.

## Local verification
- Regression observed RED: the in-game status switcher was still present.
- GREEN: 26 focused tests; web TypeScript and targeted ESLint pass.
- Browser: 320x568, 375x667, 390x844 and original 430px-wide frame; all seven navigation controls fit and bottom compartment targets/badges stay above the separate navigation row.
- Both light and dark themes checked. Original light preference and default browser viewport restored.
- Background follows stage height; equipment layers retain their original aspect ratios and shelf anchors. Existing artwork files are unchanged.
- No deployment, push, account mutation, or purchase performed.
