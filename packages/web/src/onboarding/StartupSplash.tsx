import {lockBackground} from '../components/backgroundLock.js';
import {useLayoutEffect} from 'react';
import {createPortal} from 'react-dom';
import './onboarding.css';
import './launch.css';


export function StartupSplash({
  message,
  retry,
}: {
  message?: string;
  retry?: () => void;
}): JSX.Element {
  useLayoutEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    return lockBackground(root);
  }, []);
  if (!message && !retry) {
    return createPortal(
      <main className="snow-launch snow-launch--ready" role="status" aria-label="Загрузка приложения">
        <div className="snow-launch__shield"><img src="/icons/app-logo.webp" alt="" /></div>
        <div className="snow-launch__track" />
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
