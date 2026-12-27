import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { isNativeAndroid } from '../platform/runtime.js';
import { androidUpdateStore } from '../mobileUpdate/store.js';
import { nativeUpdater } from '../mobileUpdate/nativeUpdater.js';

const actionClass = 'btn btn--cta android-app-card__action';

function BrowserDownload(): JSX.Element {
  const [attempt, setAttempt] = useState(0);
  const [version, setVersion] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setFailure('Не удалось проверить доступность APK.');
    }, 8000);
    async function check() {
      try {
        const response = await fetch('/api/mobile/android/release', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 503) {
          setFailure('APK пока недоступен. Попробуйте позже.');
          return;
        }
        if (!response.ok) throw new Error('Release unavailable');
        const release = await response.json();
        if (typeof release?.versionName !== 'string' || !release.versionName.trim()) {
          throw new Error('Invalid release');
        }
        if (!controller.signal.aborted) setVersion(release.versionName);
      } catch {
        if (!controller.signal.aborted) setFailure('Не удалось проверить доступность APK.');
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [attempt]);

  return (
    <>
      <p role="status">
        {version ? `Версия ${version}` : (failure ?? 'Проверяем доступность APK…')}
      </p>
      {version ? (
        <a className={actionClass} href="/api/mobile/android/download" download="ultimate-hockey.apk">
          Скачать APK
        </a>
      ) : (
        <button
          type="button"
          className={actionClass}
          disabled={!failure}
          onClick={() => {
            setFailure(null);
            setAttempt((value) => value + 1);
          }}
        >
          {failure ? 'Повторить' : 'Скачать APK'}
        </button>
      )}
    </>
  );
}

function NativeUpdate(): JSX.Element {
  const state = useStore(androidUpdateStore);
  const [message, setMessage] = useState('');
  const [installing, setInstalling] = useState(false);
  const outdated = state.policy === 'optional' || state.policy === 'mandatory';
  const checking = state.status === 'checking';
  const downloading = state.status === 'downloading';
  const downloaded = state.status === 'downloaded';
  const update = async () => {
    setMessage('');
    if (!outdated) return state.check();
    setInstalling(true);
    try {
      if (!downloaded) await state.download();
      if (androidUpdateStore.getState().status !== 'downloaded') return;
      if (!(await nativeUpdater.ensureInstallPermission())) {
        setMessage('Разрешите установку в настройках Android и нажмите «Установить».');
        return;
      }
      await nativeUpdater.install();
    } catch {
      setMessage('Не удалось открыть установку. Попробуйте ещё раз.');
    } finally {
      setInstalling(false);
    }
  };

  let status = '';
  if (checking) status = 'Проверяем обновления…';
  else if (downloading) status = `Скачиваем обновление · ${state.progress}%`;
  else if (message) status = message;
  else if (state.error && outdated && state.status === 'error')
    status = 'Не удалось скачать обновление. Попробуйте ещё раз.';
  else if (state.error) status = 'Не удалось проверить обновления. Попробуйте позже.';
  else if (downloaded) status = 'Обновление скачано.';
  else if (outdated) status = `Доступна версия ${state.manifest?.versionName}`;
  else if (state.policy === 'current') status = 'Установлена последняя версия.';

  return (
    <>
      {state.installedVersionName && <p>Установлена {state.installedVersionName}</p>}
      <p role="status">{status}</p>
      <button
        type="button"
        className={actionClass}
        disabled={checking || downloading || installing}
        onClick={() => void update()}
      >
        {downloaded ? 'Установить' : outdated ? 'Обновить' : 'Проверить обновления'}
      </button>
    </>
  );
}

export function AndroidAppCard(): JSX.Element {
  return (
    <section className="glass android-app-card" aria-labelledby="android-app-card-title">
      <h3 id="android-app-card-title">Приложение для Android</h3>
      {isNativeAndroid() ? <NativeUpdate /> : <BrowserDownload />}
    </section>
  );
}
