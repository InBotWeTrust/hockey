import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('uses the Android overlap when available and retains browser safe areas', () => {
  const css = readFileSync('src/app/global.css', 'utf8');
  expect(css).toContain(
    '--app-safe-top-raw: var(--android-safe-top, env(safe-area-inset-top, 0px))',
  );
});

it('keeps the map controls between the system bar and the bottom dock', () => {
  const css = readFileSync('src/city/map-actions.css', 'utf8');
  expect(css).toContain('--city-tour-safe-top: calc(var(--android-safe-top, 12px) + 4px)');
  const rail = css.match(/\.map-action-rail\s*\{([^}]+)\}/)?.[1]?.replaceAll(/\s/g, '');
  expect(rail).toContain('top:calc(var(--city-tour-safe-top,16px)+4px)');
  expect(rail).toContain(
    'max-height:calc(100%-var(--map-actions-bottom,200px)-var(--city-tour-safe-top,16px)-8px)',
  );
});
