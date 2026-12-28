import { initializeTheme } from './app/theme.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import { App } from './app/App.js';
import { initializeApplicationAuth } from './auth/bootstrap.js';
import { AndroidStartup, installAndroidUuid } from './platform/AndroidStartup.js';
import { isNativeAndroid } from './platform/runtime.js';
import { installAppViewport } from './app/viewport.js';

const LOCAL_DEV_CACHE_RESET_KEY = 'hockey.localDevCacheReset.v1';

const android = isNativeAndroid();
if (android) installAndroidUuid(window.crypto);
initializeTheme();
installAppViewport();

if (import.meta.env.DEV && window.location.hostname === '127.0.0.1') {
  void (async () => {
    if (window.sessionStorage.getItem(LOCAL_DEV_CACHE_RESET_KEY) === 'done') return;
    window.sessionStorage.setItem(LOCAL_DEV_CACHE_RESET_KEY, 'done');

    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
    window.location.reload();
  })();
}

const standaloneMedia = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
const fullscreenMedia = window.matchMedia?.('(display-mode: fullscreen)').matches ?? false;
const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
const iosLike =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
  iosStandalone;
if (iosLike) {
  document.documentElement.classList.add('app-ios');
}
if (standaloneMedia || fullscreenMedia || iosStandalone) {
  document.documentElement.classList.add('app-standalone');
}
if (iosStandalone || (iosLike && (standaloneMedia || fullscreenMedia))) {
  document.documentElement.classList.add('app-ios-standalone');
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

function activateApplicationStyles(): Promise<void> {
  const styles = document.getElementById('hockey-app-styles');
  if (!(styles instanceof HTMLLinkElement) || styles.media !== 'print') return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    let retries = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const loaded = () => finish();
    const retry = () => {
      if (settled) return;
      if (retries === 1) {
        // The application can surface its regular startup error instead of
        // leaving the initial splash on screen forever when CSS is unavailable.
        finish();
        return;
      }
      retries += 1;
      const url = new URL(styles.href, window.location.href);
      url.searchParams.set('retry', String(retries));
      styles.href = url.toString();
    };
    const failed = () => retry();
    const completedBeforeSubscription = () => {
      if (settled || styles.sheet) {
        finish();
        return;
      }
      const entries = performance.getEntriesByName(styles.href);
      const resource = entries[entries.length - 1];
      if (resource instanceof PerformanceResourceTiming && resource.responseEnd > 0) retry();
    };

    styles.addEventListener('load', loaded, { once: true });
    styles.addEventListener('error', failed);
    styles.media = 'all';
    completedBeforeSubscription();
    queueMicrotask(completedBeforeSubscription);
  });
}

void Promise.allSettled([initializeApplicationAuth(), activateApplicationStyles()]).then(() => {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <MotionConfig reducedMotion="user">
        {android ? (
          <AndroidStartup>
            <App />
          </AndroidStartup>
        ) : (
          <App />
        )}
      </MotionConfig>
    </React.StrictMode>,
  );
});
