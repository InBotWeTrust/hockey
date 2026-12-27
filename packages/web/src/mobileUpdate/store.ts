import { createStore, type StoreApi } from 'zustand/vanilla';
import { getApiBaseUrl, isNativeAndroid } from '../platform/runtime.js';
import { fetchVerifiedManifest, verifyReleaseManifest } from './manifest.js';
import { nativeUpdater } from './nativeUpdater.js';
import type { SignedAndroidReleaseManifest, UpdatePolicy } from './types.js';
import { resolveUpdatePolicy } from './versionPolicy.js';

const CACHE_KEY = 'hockey.androidUpdate.verifiedManifest.v1';
const WATERMARK_KEY = 'hockey.androidUpdate.versionWatermark.v1';
const DISMISSED_KEY = 'hockey.androidUpdate.dismissedVersion.v1';
const CHECK_INTERVAL_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 8_000;
export const ANDROID_MANIFEST_PUBLIC_KEYS = {
  'android-manifest-554cef5a349b36e9':
    'MCowBQYDK2VwAyEAUJvxgBwc9GVnKcFkAisnjv+jUudbAq22aO3+YJPmN3M=',
} as const;

export interface AndroidUpdateState {
  status: 'idle' | 'checking' | 'ready' | 'downloading' | 'downloaded' | 'error';
  manifest: SignedAndroidReleaseManifest | null;
  policy: UpdatePolicy | null;
  progress: number;
  error: string | null;
  installedVersionCode: number | null;
  installedVersionName: string | null;
  dismissedVersionCode: number | null;
  check(): Promise<void>;
  dismissOptional(): void;
  download(): Promise<void>;
}

interface Dependencies {
  fetchManifest(): Promise<SignedAndroidReleaseManifest>;
  getInstalledVersion(): Promise<{ versionCode: number; versionName: string }>;
  loadCachedManifest?(): Promise<SignedAndroidReleaseManifest | null>;
  saveCachedManifest?(manifest: SignedAndroidReleaseManifest): Promise<void>;
  loadVersionWatermark?(): Promise<VersionWatermark | null>;
  saveVersionWatermark?(watermark: VersionWatermark): Promise<void>;
}

interface VersionWatermark {
  latestVersionCode: number;
  minimumSupportedVersionCode: number;
}

function isRollback(manifest: SignedAndroidReleaseManifest, watermark: VersionWatermark): boolean {
  return (
    manifest.latestVersionCode < watermark.latestVersionCode ||
    manifest.minimumSupportedVersionCode < watermark.minimumSupportedVersionCode
  );
}

function readDismissed(): number | null {
  const value = Number(localStorage.getItem(DISMISSED_KEY));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function createAndroidUpdateStore(dependencies: Dependencies): StoreApi<AndroidUpdateState> {
  let inFlight: Promise<void> | null = null;
  let downloadInFlight: Promise<void> | null = null;
  return createStore<AndroidUpdateState>((set, get) => ({
    status: 'idle',
    manifest: null,
    policy: null,
    progress: 0,
    error: null,
    installedVersionCode: null,
    installedVersionName: null,
    dismissedVersionCode: readDismissed(),
    async check() {
      if (downloadInFlight !== null) return;
      if (inFlight !== null) return inFlight;
      inFlight = (async () => {
        const downloaded = get().status === 'downloaded' ? get().manifest : null;
        set({ status: 'checking', error: null });
        try {
          const installed = await dependencies.getInstalledVersion();
          set({
            installedVersionCode: installed.versionCode,
            installedVersionName: installed.versionName,
          });
          let stale = false;
          let manifest: SignedAndroidReleaseManifest;
          try {
            manifest = await dependencies.fetchManifest();
          } catch (networkError) {
            const cached = await dependencies.loadCachedManifest?.();
            if (cached === null || cached === undefined) throw networkError;
            stale = true;
            manifest = cached;
          }
          const watermark = await dependencies.loadVersionWatermark?.();
          if (watermark !== null && watermark !== undefined && isRollback(manifest, watermark)) {
            const cached = await dependencies.loadCachedManifest?.();
            if (cached === null || cached === undefined || isRollback(cached, watermark)) {
              throw new Error('Android release manifest rollback rejected');
            }
            stale = true;
            manifest = cached;
          }
          const current = get().manifest;
          if (current !== null && manifest.latestVersionCode < current.latestVersionCode) {
            set({ status: 'ready', error: 'Stale release' });
            return;
          }
          const policy = resolveUpdatePolicy(installed.versionCode, manifest);
          await dependencies.saveVersionWatermark?.({
            latestVersionCode: Math.max(
              watermark?.latestVersionCode ?? 0,
              manifest.latestVersionCode,
            ),
            minimumSupportedVersionCode: Math.max(
              watermark?.minimumSupportedVersionCode ?? 0,
              manifest.minimumSupportedVersionCode,
            ),
          });
          if (dependencies.saveCachedManifest === undefined) {
            localStorage.setItem(CACHE_KEY, JSON.stringify(manifest));
          } else {
            await dependencies.saveCachedManifest(manifest);
          }
          const dismissedVersionCode =
            get().dismissedVersionCode === manifest.latestVersionCode
              ? get().dismissedVersionCode
              : null;
          if (dismissedVersionCode === null) localStorage.removeItem(DISMISSED_KEY);
          set({
            status:
              policy !== 'current' &&
              downloaded?.latestVersionCode === manifest.latestVersionCode &&
              downloaded.apkSha256 === manifest.apkSha256
                ? 'downloaded'
                : 'ready',
            error: stale ? 'Stale release' : null,
            manifest,
            policy,
            dismissedVersionCode,
          });
        } catch (error) {
          set({
            status: downloaded ? 'downloaded' : get().manifest === null ? 'error' : 'ready',
            error: String(error),
          });
        } finally {
          inFlight = null;
        }
      })();
      return inFlight;
    },
    dismissOptional() {
      const { manifest, policy } = get();
      if (manifest === null || policy !== 'optional') return;
      localStorage.setItem(DISMISSED_KEY, String(manifest.latestVersionCode));
      set({ dismissedVersionCode: manifest.latestVersionCode });
    },
    async download() {
      if (downloadInFlight !== null) return downloadInFlight;
      const manifest = get().manifest;
      if (manifest === null) return;
      downloadInFlight = (async () => {
        set({ status: 'downloading', progress: 0, error: null });
        let listener: { remove(): Promise<void> } | null = null;
        try {
          listener = await nativeUpdater.onProgress(({ bytesDownloaded, totalBytes }) => {
            set({
              progress: totalBytes > 0 ? Math.floor((bytesDownloaded / totalBytes) * 100) : 0,
            });
          });
          await nativeUpdater.download(manifest);
          set({ status: 'downloaded', progress: 100 });
        } catch (error) {
          set({ status: 'error', error: String(error) });
        } finally {
          try {
            await listener?.remove();
          } catch {
            // Listener cleanup must not replace the download outcome.
          }
          downloadInFlight = null;
        }
      })();
      return downloadInFlight;
    },
  }));
}

async function fetchProductionManifest(): Promise<SignedAndroidReleaseManifest> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchVerifiedManifest(
      `${getApiBaseUrl()}/mobile/android/release`,
      ANDROID_MANIFEST_PUBLIC_KEYS,
      controller.signal,
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

async function loadCachedProductionManifest(): Promise<SignedAndroidReleaseManifest | null> {
  const raw = localStorage.getItem(CACHE_KEY);
  if (raw === null) return null;
  try {
    return await verifyReleaseManifest(JSON.parse(raw), ANDROID_MANIFEST_PUBLIC_KEYS);
  } catch {
    localStorage.removeItem(CACHE_KEY);
    return null;
  }
}

interface SecureStorageBridge {
  load(options: { slot: 'updateWatermark' }): Promise<{ value?: string }>;
  save(options: { slot: 'updateWatermark'; value: string }): Promise<void>;
}

function secureStorageBridge(): SecureStorageBridge | null {
  return (
    (
      globalThis as typeof globalThis & {
        Capacitor?: { Plugins?: { SecureSession?: SecureStorageBridge } };
      }
    ).Capacitor?.Plugins?.SecureSession ?? null
  );
}

function parseVersionWatermark(value: string | null | undefined): VersionWatermark | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<VersionWatermark>;
    if (
      !Number.isSafeInteger(parsed.latestVersionCode) ||
      !Number.isSafeInteger(parsed.minimumSupportedVersionCode) ||
      (parsed.latestVersionCode ?? 0) < 1 ||
      (parsed.minimumSupportedVersionCode ?? 0) < 1
    ) {
      return null;
    }
    return parsed as VersionWatermark;
  } catch {
    return null;
  }
}

async function loadProductionVersionWatermark(): Promise<VersionWatermark | null> {
  if (!isNativeAndroid()) return parseVersionWatermark(localStorage.getItem(WATERMARK_KEY));
  const bridge = secureStorageBridge();
  if (bridge === null) throw new Error('SecureSession native bridge is unavailable');
  return parseVersionWatermark((await bridge.load({ slot: 'updateWatermark' })).value);
}

async function saveProductionVersionWatermark(watermark: VersionWatermark): Promise<void> {
  const value = JSON.stringify(watermark);
  if (!isNativeAndroid()) {
    localStorage.setItem(WATERMARK_KEY, value);
    return;
  }
  const bridge = secureStorageBridge();
  if (bridge === null) throw new Error('SecureSession native bridge is unavailable');
  await bridge.save({ slot: 'updateWatermark', value });
}

export const androidUpdateStore = createAndroidUpdateStore({
  fetchManifest: fetchProductionManifest,
  getInstalledVersion: nativeUpdater.getInstalledVersion,
  loadCachedManifest: loadCachedProductionManifest,
  loadVersionWatermark: loadProductionVersionWatermark,
  saveVersionWatermark: saveProductionVersionWatermark,
});

export function initializeAndroidUpdateChecks(): () => void {
  if (!isNativeAndroid()) return () => undefined;
  void androidUpdateStore.getState().check();
  const interval = window.setInterval(
    () => void androidUpdateStore.getState().check(),
    CHECK_INTERVAL_MS,
  );
  const onResume = () => {
    if (document.visibilityState === 'visible') void androidUpdateStore.getState().check();
  };
  document.addEventListener('visibilitychange', onResume);
  let disposed = false;
  type Listener = { remove(): Promise<void> };
  let appListener: Listener | undefined;
  const appPlugin = (
    globalThis as typeof globalThis & {
      Capacitor?: {
        Plugins?: {
          App?: {
            addListener(
              event: 'appStateChange',
              callback: (state: { isActive: boolean }) => void,
            ): Listener | Promise<Listener>;
          };
        };
      };
    }
  ).Capacitor?.Plugins?.App;
  async function listenForResume() {
    if (!appPlugin) return;
    // The injected Android bridge returns a handle directly, the JS wrapper returns a promise.
    const listener = await appPlugin.addListener('appStateChange', ({ isActive }) => {
      if (!disposed && isActive) void androidUpdateStore.getState().check();
    });
    if (disposed) await listener.remove();
    else appListener = listener;
  }
  // Periodic and visibility checks still work if the native listener is unavailable.
  void listenForResume().catch(() => undefined);
  return () => {
    disposed = true;
    window.clearInterval(interval);
    document.removeEventListener('visibilitychange', onResume);
    void appListener?.remove().catch(() => undefined);
  };
}
