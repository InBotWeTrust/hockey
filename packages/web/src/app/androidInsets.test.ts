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

it('reserves the native navigation overlap on the rink and the map', () => {
  const css = readFileSync('src/app/global.css', 'utf8');
  expect(css).toContain('--app-play-safe-bottom: var(--android-safe-bottom');
  expect(css).toContain('--navigation-safe-area: var(--android-safe-bottom');
});

it('uses the free space above the centered rink before adding Android padding', async () => {
  const { iceTopInset } = await import('../game/usePlayLayout.js');
  expect(iceTopInset(51, 140)).toBe(0);
  expect(iceTopInset(42, -8)).toBe(28);
  expect(iceTopInset(0, -50)).toBe(0);
});
