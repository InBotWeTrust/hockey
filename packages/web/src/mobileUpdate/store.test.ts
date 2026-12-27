import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  androidUpdateStore,
  createAndroidUpdateStore,
  initializeAndroidUpdateChecks,
} from './store.js';
import { nativeUpdater } from './nativeUpdater.js';
import type { SignedAndroidReleaseManifest } from './types.js';

const manifest: SignedAndroidReleaseManifest = {
  versionName: '2.0',
  latestVersionCode: 2,
  minimumSupportedVersionCode: 2,
  apkUrl: 'https://ultimatehockey.ru/mobile/android/app-2.apk',
  apkSizeBytes: 42,
  apkSha256: 'a'.repeat(64),
  releaseNotes: '',
  publishedAt: '2026-09-13T12:00:00.000Z',
  keyId: 'test',
  signature: 'x',
};

describe('Android update store', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps an already verified mandatory gate after a network failure', async () => {
    const fetchManifest = vi
      .fn<[], Promise<SignedAndroidReleaseManifest>>()
      .mockResolvedValueOnce(manifest)
      .mockRejectedValueOnce(new Error('offline'));
    const store = createAndroidUpdateStore({
      fetchManifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    await store.getState().check();
    expect(store.getState().policy).toBe('mandatory');
    await store.getState().check();
    expect(store.getState()).toMatchObject({ policy: 'mandatory', manifest });
  });

  it('dismisses only one optional release and shows the next release', async () => {
    const fetchManifest = vi
      .fn<[], Promise<SignedAndroidReleaseManifest>>()
      .mockResolvedValueOnce({ ...manifest, minimumSupportedVersionCode: 1 })
      .mockResolvedValueOnce({
        ...manifest,
        latestVersionCode: 3,
        minimumSupportedVersionCode: 1,
      });
    const store = createAndroidUpdateStore({
      fetchManifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    await store.getState().check();
    store.getState().dismissOptional();
    expect(store.getState().dismissedVersionCode).toBe(2);
    await store.getState().check();
    expect(store.getState().dismissedVersionCode).toBeNull();
    expect(store.getState().policy).toBe('optional');
  });

  it('restores a verified cached mandatory release while offline', async () => {
    const store = createAndroidUpdateStore({
      fetchManifest: async () => {
        throw new Error('offline');
      },
      loadCachedManifest: async () => manifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    await store.getState().check();
    expect(store.getState()).toMatchObject({ manifest, policy: 'mandatory', status: 'ready' });
  });

  it('rejects a signed rollback after a cold start and keeps the highest verified manifest', async () => {
    let watermark: { latestVersionCode: number; minimumSupportedVersionCode: number } | null = null;
    let cachedManifest: SignedAndroidReleaseManifest | null = null;
    const persistence = {
      loadVersionWatermark: async () => watermark,
      saveVersionWatermark: async (next: NonNullable<typeof watermark>) => {
        watermark = next;
      },
      loadCachedManifest: async () => cachedManifest,
      saveCachedManifest: async (next: SignedAndroidReleaseManifest) => {
        cachedManifest = next;
      },
    };
    const getInstalledVersion = async () => ({ versionCode: 1, versionName: '1.0' });
    const firstStore = createAndroidUpdateStore({
      ...persistence,
      fetchManifest: async () => ({ ...manifest, latestVersionCode: 3 }),
      getInstalledVersion,
    });
    await firstStore.getState().check();

    const coldStartedStore = createAndroidUpdateStore({
      ...persistence,
      fetchManifest: async () => ({
        ...manifest,
        latestVersionCode: 2,
        minimumSupportedVersionCode: 1,
      }),
      getInstalledVersion,
    });
    await coldStartedStore.getState().check();

    expect(coldStartedStore.getState()).toMatchObject({
      manifest: { latestVersionCode: 3, minimumSupportedVersionCode: 2 },
      policy: 'mandatory',
      status: 'ready',
    });
    expect(watermark).toEqual({ latestVersionCode: 3, minimumSupportedVersionCode: 2 });
    expect((cachedManifest as SignedAndroidReleaseManifest | null)?.latestVersionCode).toBe(3);
  });

  it('coalesces overlapping checks', async () => {
    let resolve!: (value: SignedAndroidReleaseManifest) => void;
    const fetchManifest = vi.fn(
      () => new Promise<SignedAndroidReleaseManifest>((done) => (resolve = done)),
    );
    const store = createAndroidUpdateStore({
      fetchManifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    const first = store.getState().check();
    const second = store.getState().check();
    await vi.waitFor(() => expect(fetchManifest).toHaveBeenCalledTimes(1));
    resolve(manifest);
    await Promise.all([first, second]);
    expect(fetchManifest).toHaveBeenCalledTimes(1);
  });

  it('leaves downloading state when progress listener registration fails', async () => {
    vi.spyOn(nativeUpdater, 'onProgress').mockRejectedValue(new Error('bridge unavailable'));
    const store = createAndroidUpdateStore({
      fetchManifest: async () => manifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    await store.getState().check();
    await store.getState().download();
    expect(store.getState()).toMatchObject({ status: 'error', error: 'Error: bridge unavailable' });
  });

  it('coalesces overlapping downloads', async () => {
    let finish!: () => void;
    const remove = vi.fn(async () => undefined);
    vi.spyOn(nativeUpdater, 'onProgress').mockResolvedValue({ remove });
    const download = vi.spyOn(nativeUpdater, 'download').mockImplementation(
      () =>
        new Promise<{ path: string }>((resolve) => {
          finish = () => resolve({ path: 'updates/app.apk' });
        }),
    );
    const store = createAndroidUpdateStore({
      fetchManifest: async () => manifest,
      getInstalledVersion: async () => ({ versionCode: 1, versionName: '1.0' }),
    });
    await store.getState().check();
    const first = store.getState().download();
    const second = store.getState().download();
    await vi.waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    finish();
    await Promise.all([first, second]);
    expect(store.getState().status).toBe('downloaded');
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('Android update checks on game entry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setup(addListener: (...args: unknown[]) => unknown) {
    vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
    vi.stubGlobal('Capacitor', { Plugins: { App: { addListener } } });
    return vi.spyOn(androidUpdateStore.getState(), 'check').mockResolvedValue(undefined);
  }

  it('handles the synchronous listener returned by the APK and checks again on resume', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const addListener = vi.fn().mockReturnValue({ remove });
    const check = setup(addListener);
    const stop = initializeAndroidUpdateChecks();
    try {
      expect(check).toHaveBeenCalledOnce();
      expect(addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function));
      const resume = addListener.mock.calls[0]![1];
      resume({ isActive: false });
      resume({ isActive: true });
      expect(check).toHaveBeenCalledTimes(2);
      await Promise.resolve();
    } finally {
      stop();
    }
    expect(remove).toHaveBeenCalledOnce();
  });

  it('removes a promised listener even if the screen already closed', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    setup(() => Promise.resolve({ remove }));
    const stop = initializeAndroidUpdateChecks();
    stop();
    await Promise.resolve();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('keeps startup working when the native listener throws', () => {
    const check = setup(() => {
      throw new Error('bridge unavailable');
    });
    const stop = initializeAndroidUpdateChecks();
    stop();
    expect(check).toHaveBeenCalledOnce();
  });
});

it('keeps installed version visible even if the release service is unavailable', async () => {
  const store = createAndroidUpdateStore({
    getInstalledVersion: async () => ({ versionName: '1.0.8', versionCode: 9 }),
    fetchManifest: async () => {
      throw new Error('offline');
    },
  });
  await store.getState().check();
  expect(store.getState()).toMatchObject({ status: 'error', installedVersionName: '1.0.8' });
});

it('preserves a completed download on resume for the same verified release only', async () => {
  const store = createAndroidUpdateStore({
    getInstalledVersion: async () => ({ versionName: '1.0', versionCode: 1 }),
    fetchManifest: async () => manifest,
  });
  await store.getState().check();
  store.setState({ status: 'downloaded' });
  await store.getState().check();
  expect(store.getState().status).toBe('downloaded');
  store.setState({ manifest: { ...manifest, apkSha256: 'f'.repeat(64) } });
  await store.getState().check();
  expect(store.getState().status).toBe('ready');
});
