# Locker room swipe correction

- Reproduced locally: a horizontal drag across the cabinet switched SectionPanorama categories and opened the stick modal. Dragging an object could also synthesize a click.
- Added an opt-out for section swiping, enabled only for the locker room. Other sections retain their default swipe behavior. Cabinet clicks after pointer movement greater than eight pixels are suppressed; fresh taps and keyboard activation remain available.
- Regression tests observed RED before each correction, then GREEN. The seven relevant web suites pass: 129 tests. Targeted ESLint and diff whitespace checks pass.
- Browser verification on the isolated local profile: floor swipe and drag across skates do not open modals; clicking skates and the stick dock tab still opens their modals. No equipment or balances changed.
- Release scope includes the previously committed duel venue/opponent keeper correction (eb2e280c), this swipe correction, and the newly approved three-item Russian release notes. The user resumed dev deployment with "грузи на дев" after reviewing the exact text. Production is outside scope.
- Untracked artwork, previews and unrelated local release receipts are excluded.

## Deployment

Pending exact-commit CI, PR merge, Actions deployment and runtime verification.
