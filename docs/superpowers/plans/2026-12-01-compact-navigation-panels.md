# Compact navigation panels implementation plan

**Goal:** Remove repeated identity headings from bottom navigation while preserving page headings, routes, badges, collapse controls, and independent actions.

**Approved scope:** The user approved keeping the existing map icon row without its title, description or duplicate chevron, then applying this rule to bottom panels throughout the app. No deployment is authorized.

**Base:** Fresh origin/dev b010986ce3be79f217baa01353525a8acfb581a6. Isolated branch feature/compact-navigation-panels; unrelated root-checkout changes stay untouched.

**Architecture:** Remove redundant JSX rather than hiding meaningful content globally. CityMap retains direct place entry, tour access, badges and collapse. Shared SectionPanorama and ApartmentHome retain their named navigation and selection. BarIdentityPanel retains its independent details/talk/game controls and full dialog title.

**Files:** CityMap.tsx/city-map.css and CityMap.test.tsx; SectionPanorama.tsx/section-panorama.css and tests; ApartmentHome.tsx and tests; BarIdentityPanel.tsx and affected bar tests. CSS changes only close the space left by removed headers. Existing preview entry section-panoramas-qa.html renders the actual components with local fixtures.

## Execution

- [x] Build game-core and run affected existing tests as baseline.
- [x] Add failing behavior checks for compact map navigation, heading-free section panels with retained content headings, apartment switching, and preserved bar actions/details.
- [x] Observe RED; remove repeated headers and duplicate map actions; keep tour continuation reachable through place buttons. Adjust obsolete tests to assert retained routes and selected controls.
- [x] Run affected tests, web typecheck/build and focused lint. Review the diff for unused styles/identifiers and lost actions.
- [x] Browser-check real local preview components at 360px, including map collapse, page tabs, apartment and bar actions; verify light/dark. Wider viewport attempted but not accepted due to browser timeout.
- [ ] Commit the scoped change and leave a local branch ready for review. Do not push or deploy.

## Review focus

1. A removed map chevron must duplicate direct place entry, including the guided tour path.
2. Collapse/reopen retains the selected place, counters and scroll restoration.
3. Page headings remain in content; tab changes and keyboard navigation remain functional.
4. Bar details/talk/game actions remain independently discoverable after removing the name button.
5. Reduced panel heights update dynamic content reserves; safe areas and mobile widths remain usable.

## Verification evidence

- Regression checks observed RED before implementation and GREEN afterwards. Independent review identified tour dismissal lost with the removed chevron; a failing CityTour regression was added and the action restored at actual navigation.
- Final affected suite: 8 files, 166 tests passed. BarScreen separately: 4 passed, 1 failed; the same missing `Карты` tab failure was observed before production changes.
- Full web suite before final test updates: 449 files passed, 13 failed; 3543 tests passed, 13 failed. Two SectionsScreen assertions still expected removed lower headings and were updated; that suite now passes. Other failures cover studio-motion files collected without Vitest suites, map coordinates, stale observation fixtures, a ReferralsScreen mock export and the baseline bar failure. They are outside this UI change and were not repaired. No claim is made that the full suite passes or that every remaining failure was reproduced on the base commit. The wrapper stopped before isolated suites.
- Browser: actual production components through fixture-only `section-panoramas-qa.html`, at 360x800. Map collapse/reopen and badges, apartment awards switching, bar details dialog, tasks/challenges and shop switching checked; light and dark viewed. Wide viewport attempt timed out, so wide-layout visual acceptance remains unconfirmed. Temporary viewport override reset.
- No live account/auth mutations, push, CI or deployment.
- Final web typecheck, ESLint of all changed TS/TSX, production build and `git diff --check` passed.

## Approved bar follow-up

The bar keeps the selected name in the unused left side of the existing action row. Only the name is shown, without role/description; section entries use their profile name. The row stays one line, truncating oversized names while preserving action buttons. The page title stays unchanged.

Verification: two name/switching assertions observed RED before implementation; all 37 tests in BarIdentityPanel, BarScene and BarPanorama then passed. Web typecheck, focused ESLint and diff check passed. At 360x800, character name and online section name viewed in both themes; no row was added. No deployment performed.
