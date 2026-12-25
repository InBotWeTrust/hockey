import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { usePlayLayout } from './usePlayLayout.js';

it('keeps the PWA rink size when Android reclaims space above the scoreboard', () => {
  const { result, unmount, rerender } = renderHook((active: boolean) => usePlayLayout(1212 / 2000, { adaptIceTop: true, active }), { initialProps: false });
  const root = document.createElement('main');
  const area = document.createElement('div');
  const controls = document.createElement('div');
  result.current.playRootRef.current = root;
  result.current.rinkAreaRef.current = area;
  result.current.controlsRef.current = controls;
  area.style.padding = '0 14px';
  controls.style.margin = '0';
  controls.getBoundingClientRect = () => new DOMRect(0, 0, 412, 68);
  area.getBoundingClientRect = () => new DOMRect(0, 0, 412, 600);
  document.body.append(root);
  root.style.top = '6px';
  const measure = (height: number) => {
    root.getBoundingClientRect = () => new DOMRect(0, 0, 412, height);
    act(() => { window.dispatchEvent(new Event('resize')); });
    return result.current.playLayout;
  };
  try {
    rerender(true);
    const pwa = measure(672 - 6);
    expect(pwa?.rinkHeight).toBeCloseTo(592);
    document.documentElement.classList.add('app-native-android');
    root.style.setProperty('--android-safe-top', '42px');
    for (const top of [42, 28, 28]) {
      root.style.top = top + 6 + 'px';
      const native = measure(762 - 48 - top - 6);
      expect(native?.rinkHeight).toBeCloseTo(592);
      expect(native?.rinkWidth).toBeCloseTo(pwa!.rinkWidth);
      expect(root.style.getPropertyValue('--app-safe-top')).toBe('28px');
    }
  } finally {
    document.documentElement.classList.remove('app-native-android');
    unmount();
    root.remove();
  }
});
