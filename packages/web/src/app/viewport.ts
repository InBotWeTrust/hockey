import { isNativeAndroid } from '../platform/runtime.js';
import { isTelegramMiniAppLaunch, loadTelegramMiniAppScript } from '../auth/telegramMiniApp.js';

function installEmbeddedInsets(root: HTMLElement): () => void {
  if (isNativeAndroid()) {
    root.classList.add('app-native-android');
    return () => root.classList.remove('app-native-android');
  }
  if (!isTelegramMiniAppLaunch()) return () => {};
  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  void loadTelegramMiniAppScript().then((app) => {
    if (!app || disposed) return;
    const events = ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged'];
    const update = () => {
      const safe = app.safeAreaInset;
      const content = app.contentSafeAreaInset;
      // Android can temporarily overlay the three-button bar without resizing the Mini App.
      const transient = app.isFullscreen && app.platform === 'android' ? 48 : 0;
      root.style.setProperty('--telegram-top', ((safe?.top ?? 0) + (content?.top ?? 0)) + 'px');
      root.style.setProperty('--telegram-bottom', Math.max(transient, (safe?.bottom ?? 0) + (content?.bottom ?? 0)) + 'px');
    };
    root.classList.add('app-telegram');
    update();
    events.forEach(event => app.onEvent?.(event, update));
    unsubscribe = () => events.forEach(event => app.offEvent?.(event, update));
  });
  return () => {
    disposed = true;
    unsubscribe?.();
    root.classList.remove('app-telegram');
    root.style.removeProperty('--telegram-top');
    root.style.removeProperty('--telegram-bottom');
  };
}

/** Safari can shrink innerHeight with the keyboard while its layout viewport stays tall. */
export function isAppKeyboardOpen(): boolean {
  const visual = window.visualViewport;
  const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
  return Boolean(visual && Math.abs(visual.scale - 1) < 0.01 &&
    visual.height > 0 && layoutHeight - visual.height > 120);
}

/** Keep one viewport contract for application chrome and routed screens. */
export function installAppViewport(): () => void {
  const visual = window.visualViewport;
  const root = document.documentElement;
  const removeInsets = installEmbeddedInsets(root);
  const update = (): void => {
    // Safari's resting visual viewport may exclude browser/safe-area chrome.
    // Use CSS dynamic viewport units there, rather than freezing a shorter px value.
    // Only substantial occlusion at normal scale represents the soft keyboard.
    const keyboardOpen = isAppKeyboardOpen();
    root.style.setProperty('--app-viewport-height', keyboardOpen ? `${visual!.height}px` : '100dvh');
    root.style.setProperty('--app-viewport-top', keyboardOpen ? `${Math.max(0, visual!.offsetTop)}px` : '0px');
    root.classList.toggle('app-keyboard-open', keyboardOpen);
    // Fixed app shells can prevent Safari from revealing a newly occluded field.
    const field = document.activeElement;
    if (keyboardOpen && field instanceof HTMLElement &&
        field.matches('input, textarea, [contenteditable="true"]') &&
        field.closest('.section-scene__scroll')) {
      const bounds = field.getBoundingClientRect();
      const visibleTop = Math.max(0, visual!.offsetTop);
      if (bounds.top < visibleTop || bounds.bottom > visibleTop + visual!.height) {
        field.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    }
  };
  update();
  const visualEvents = ['resize', 'scroll'] as const;
  const windowEvents = ['resize', 'orientationchange', 'pageshow'] as const;
  const documentEvents = ['visibilitychange', 'focusin', 'focusout'] as const;
  visualEvents.forEach((event) => visual?.addEventListener(event, update));
  windowEvents.forEach((event) => window.addEventListener(event, update));
  documentEvents.forEach((event) => document.addEventListener(event, update));
  return () => {
    removeInsets();
    visualEvents.forEach((event) => visual?.removeEventListener(event, update));
    windowEvents.forEach((event) => window.removeEventListener(event, update));
    documentEvents.forEach((event) => document.removeEventListener(event, update));
  };
}
