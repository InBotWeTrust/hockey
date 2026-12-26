import { afterEach, describe, expect, it, vi } from 'vitest';
import { installAppViewport } from './viewport.js';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (document.documentElement as unknown as { clientHeight?: number }).clientHeight;
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('app-keyboard-open');
});
function viewport(height = 784, offsetTop = 0, scale = 1) {
  const vv = Object.assign(new EventTarget(), { height, offsetTop, scale });
  vi.stubGlobal('visualViewport', vv);
  vi.stubGlobal('innerHeight', 844);
  return vv;
}
const height = () => document.documentElement.style.getPropertyValue('--app-viewport-height');
const top = () => document.documentElement.style.getPropertyValue('--app-viewport-top');
describe('application viewport', () => {
  it('reveals a focused panorama field after the keyboard reduces the viewport', () => {
    const vv = viewport(844);
    document.body.innerHTML = '<div class="section-scene__scroll"><textarea></textarea></div>';
    const field = document.querySelector('textarea')!;
    field.focus();
    const scroll = vi.fn();
    field.scrollIntoView = scroll;
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue({ top: 457, bottom: 542 } as DOMRect);
    stop = installAppViewport();
    expect(scroll).not.toHaveBeenCalled();
    vv.height = 441;
    vv.dispatchEvent(new Event('resize'));
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    scroll.mockClear();
    vi.mocked(field.getBoundingClientRect).mockReturnValue({ top: 200, bottom: 285 } as DOMRect);
    vv.dispatchEvent(new Event('resize'));
    expect(scroll).not.toHaveBeenCalled();
  });

  it('detects the iOS keyboard when innerHeight shrinks with the visual viewport', () => {
    const vv = viewport(471, 341);
    vi.stubGlobal('innerHeight', 471);
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 812 });
    stop = installAppViewport();
    expect(height()).toBe('471px');
    expect(document.documentElement.classList.contains('app-keyboard-open')).toBe(true);
    vv.height = 874; vv.offsetTop = 0;
    vi.stubGlobal('innerHeight', 874);
    vv.dispatchEvent(new Event('resize'));
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
    expect(document.documentElement.classList.contains('app-keyboard-open')).toBe(false);
  });

  it('fills the dynamic viewport despite a smaller resting visual viewport', () => {
    viewport();
    stop = installAppViewport();
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
  });
  it('follows keyboard panning and restores full height after closing', () => {
    const vv = viewport(400, 120);
    stop = installAppViewport();
    expect(height()).toBe('400px');
    expect(top()).toBe('120px');
    vv.offsetTop = 180;
    vv.dispatchEvent(new Event('scroll'));
    expect(top()).toBe('180px');
    vv.height = 784; vv.offsetTop = 0;
    vv.dispatchEvent(new Event('resize'));
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
  });
  it('refreshes after returning from the background with no resize event', () => {
    const vv = viewport(400, 100);
    stop = installAppViewport();
    vv.height = 844; vv.offsetTop = 0;
    window.dispatchEvent(new Event('pageshow'));
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
  });
  it('does not mistake zoom for the keyboard', () => {
    viewport(400, 100, 2);
    stop = installAppViewport();
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
  });
  it('supports browsers without visualViewport', () => {
    vi.stubGlobal('visualViewport', undefined);
    stop = installAppViewport();
    expect(height()).toBe('100dvh');
    expect(top()).toBe('0px');
  });
  it('refreshes visibility and orientation changes', () => {
    const vv = viewport(400, 100);
    stop = installAppViewport();
    vv.height = 844; vv.offsetTop = 0;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(height()).toBe('100dvh');
    vv.height = 400; vv.offsetTop = 90;
    window.dispatchEvent(new Event('orientationchange'));
    expect(height()).toBe('400px');
    expect(top()).toBe('90px');
  });
  it('removes lifecycle listeners on cleanup', () => {
    const vv = viewport(400, 100);
    stop = installAppViewport(); stop();
    vv.height = 844; vv.offsetTop = 0;
    vv.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('pageshow'));
    expect(height()).toBe('400px');
  });
});

it('keeps space for transient Android navigation during Telegram fullscreen and tracks changes', async () => {
  const handlers = new Map<string, () => void>();
  const app = {
    initData: 'fixture', platform: 'android', isFullscreen: true,
    safeAreaInset: { top: 24, bottom: 0 }, contentSafeAreaInset: { top: 32, bottom: 0 },
    onEvent: (name: string, fn: () => void) => handlers.set(name, fn),
    offEvent: (name: string) => handlers.delete(name),
  };
  vi.stubGlobal('Telegram', { WebApp: app });
  stop = installAppViewport();
  await Promise.resolve();
  const style = document.documentElement.style;
  expect(style.getPropertyValue('--telegram-bottom')).toBe('48px');
  expect(style.getPropertyValue('--telegram-top')).toBe('56px');
  app.isFullscreen = false;
  app.safeAreaInset.bottom = 20;
  app.contentSafeAreaInset.bottom = 4;
  handlers.get('safeAreaChanged')?.();
  expect(style.getPropertyValue('--telegram-bottom')).toBe('24px');
  stop();
  expect(handlers.size).toBe(0);
  expect(style.getPropertyValue('--telegram-bottom')).toBe('');
});

it('marks only the native Android shell for platform-specific styles', () => {
  const root = document.documentElement;
  root.classList.add('app-standalone');
  try {
    stop = installAppViewport();
    expect(root.classList.contains('app-native-android')).toBe(false);
    stop();
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    stop = installAppViewport();
    expect(root.classList.contains('app-native-android')).toBe(true);
    stop();
    expect(root.classList.contains('app-native-android')).toBe(false);
  } finally {
    root.classList.remove('app-standalone');
  }
});
