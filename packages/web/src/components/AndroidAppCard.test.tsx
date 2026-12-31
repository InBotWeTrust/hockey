import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AndroidAppCard } from './AndroidAppCard.js';
import { androidUpdateStore } from '../mobileUpdate/store.js';

const initial = androidUpdateStore.getState();
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  androidUpdateStore.setState(initial, true);
});

it('allows retrying an unpublished release and downloading from the Android PWA', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15)');
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ versionName: '1.0.9' }));
  vi.stubGlobal('fetch', fetch);
  render(<AndroidAppCard />);
  expect(await screen.findByText('APK пока недоступен. Попробуйте позже.')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  const link = await screen.findByRole('link', { name: 'Скачать APK' });
  expect(link).toHaveAttribute('href', '/api/mobile/android/download');
  expect(link).toHaveAttribute('download', 'ultimate-hockey.apk');
  expect(screen.getByText(/1\.0\.9/)).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('reports failed checks and the installed version, then confirms a current version', async () => {
  vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
  vi.stubGlobal('Capacitor', {
    Plugins: {
      ApkUpdater: { getInstalledVersion: async () => ({ versionName: '1.0.8', versionCode: 9 }) },
    },
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
  render(<AndroidAppCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Проверить обновления' }));
  expect(await screen.findByText(/Не удалось проверить обновления/)).toBeInTheDocument();
  expect(screen.getByText(/Установлена 1.0.8/)).toBeInTheDocument();
  act(() =>
    androidUpdateStore.setState({
      check: async () => {
        androidUpdateStore.setState({ status: 'ready', policy: 'current', error: null });
      },
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Проверить обновления' }));
  expect(await screen.findByText('Установлена последняя версия.')).toBeInTheDocument();
});

it('resumes installation after permission without downloading the APK twice', async () => {
  vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
  const plugin = {
    addListener: vi.fn().mockResolvedValue({ remove: async () => {} }),
    downloadApk: vi.fn().mockResolvedValue({ path: 'test.apk' }),
    canInstallPackages: vi
      .fn()
      .mockResolvedValueOnce({ allowed: false })
      .mockResolvedValueOnce({ allowed: true }),
    openInstallPermission: vi.fn().mockResolvedValue(undefined),
    installDownloadedApk: vi.fn().mockResolvedValue(undefined),
  };
  vi.stubGlobal('Capacitor', { Plugins: { ApkUpdater: plugin } });
  androidUpdateStore.setState({
    status: 'ready',
    policy: 'optional',
    installedVersionName: '1.0.8',
    manifest: {
      versionName: '1.0.9',
      latestVersionCode: 10,
      minimumSupportedVersionCode: 1,
      apkUrl: 'https://ultimatehockey.ru/mobile/android/test.apk',
      apkSizeBytes: 123,
      apkSha256: 'a'.repeat(64),
      releaseNotes: 'Тест',
      publishedAt: '2026-12-27T00:00:00Z',
      keyId: 'test',
      signature: 'test',
    },
  });
  render(<AndroidAppCard />);
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  expect(await screen.findByText(/Разрешите установку/)).toBeInTheDocument();
  expect(plugin.installDownloadedApk).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Установить' })));
  expect(plugin.downloadApk).toHaveBeenCalledTimes(1);
  expect(plugin.installDownloadedApk).toHaveBeenCalledTimes(1);
});
