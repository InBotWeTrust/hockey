import { lockBackground } from '../components/backgroundLock.js';
import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import './onboarding.css';
import './launch.css';

// The HTML shield lives outside #root. A commit can release the player gate
// and mount the map gate together, so check ownership only after that commit.
let launchOwners = 0;

function finishLaunch() {
  const screen = document.getElementById('initial-launch');
  if (!screen || launchOwners) return;
  screen.removeAttribute('id');
  screen.setAttribute('aria-hidden', 'true');
  screen.style.pointerEvents = 'none';
  const fill = screen.querySelector<HTMLElement>('.snow-launch__track span');
  if (screen.style.visibility === 'hidden' || !fill?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    screen.remove();
    return;
  }
  fill.animate(
    [{ transform: getComputedStyle(fill).transform }, { transform: 'scaleX(1)' }],
    { duration: 140, easing: 'ease-out', fill: 'forwards' },
  );
  const fade = screen.animate([{ opacity: 1 }, { opacity: 0 }], {
    delay: 140, duration: 180, easing: 'ease-out', fill: 'forwards',
  });
  const remove = () => screen.remove();
  void fade.finished.then(remove, remove);
}

// Public routes can mount without any StartupSplash.
export function useLaunchHandoff() {
  useLayoutEffect(() => {
    queueMicrotask(finishLaunch);
    // Keep the embedded preview visible until the full-size shield has decoded.
    const logo = document.querySelector<HTMLImageElement>('#initial-launch img');
    if (!logo?.decode || !launchOwners) return;
    const sharp = new Image();
    sharp.src = '/icons/app-logo.webp';
    void sharp.decode().then(() => {
      if (logo.isConnected) logo.src = sharp.src;
    }).catch(() => {});
  }, []);
}

export function StartupSplash({
  message,
  retry,
}: {
  message?: string;
  retry?: () => void;
}): JSX.Element | null {
  useLayoutEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    return lockBackground(root);
  }, []);
  const initial = document.getElementById('initial-launch');
  const loading = !message && !retry;
  useLayoutEffect(() => {
    if (!initial) return;
    // display:none would reset every CSS animation when the player retries.
    initial.style.visibility = loading ? '' : 'hidden';
    launchOwners++;
    return () => {
      launchOwners--;
      queueMicrotask(finishLaunch);
    };
  }, [initial, loading]);

  if (loading) {
    if (initial) return null;
    return createPortal(
      <main className="snow-launch" role="status" aria-label="Загрузка приложения">
        <div className="snow-launch__shield"><img src="/icons/app-logo.webp" alt="" /></div>
        <div className="snow-launch__track"><span /></div>
      </main>,
      document.body,
    );
  }
  const messageLines = (message ?? 'Не удалось подготовить игру.').split('. ').map((line, index, lines) =>
    index < lines.length - 1 ? `${line}.` : line);
  return createPortal(
    <main className="onboarding-flow onboarding-flow--startup" aria-label="Загрузка приложения">
      <div className="onboarding-flow__startup" role={retry ? 'alert' : 'status'}>
        <p>
          {messageLines.map((line) => (
            <span className="onboarding-flow__startup-message-line" key={line}>{line}</span>
          ))}
        </p>
        {retry && (
          <button className="btn btn--cta" type="button" onClick={retry}>
            Повторить
          </button>
        )}
      </div>
    </main>,
    document.body,
  );
}
