import { starText } from '../../components/starText.js';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { isNativeAndroid } from '../../platform/runtime.js';
import { copyText } from '../../platform/clipboard.js';
import { useLongPress } from '../useLongPress.js';

function ChatLink({ text, url }: { text: string; url: URL }) {
  const navigate = useNavigate();
  const held = useRef(false);
  const [notice, setNotice] = useState('');
  const press = useLongPress(() => {
    held.current = true;
    void copyText(text).then((ok) =>
      setNotice(ok ? 'Ссылка скопирована' : 'Не удалось скопировать'),
    );
  });
  const internal =
    (url.origin === window.location.origin || url.origin === 'https://ultimatehockey.ru') &&
    !url.pathname.startsWith('//');
  return (
    <>
      <a
        {...press}
        className="chat-inline-link"
        href={url.href}
        target={internal ? '_self' : '_blank'}
        rel="noopener noreferrer"
        draggable={false}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          held.current = false;
          setNotice('');
          press.onPointerDown(e);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (held.current) {
            e.preventDefault();
            held.current = false;
            return;
          }
          if (internal) {
            e.preventDefault();
            navigate(url.pathname + url.search + url.hash);
          } else if (isNativeAndroid()) {
            const plugins = (
              globalThis.Capacitor as
                | {
                    Plugins?: { Browser?: { open(options: { url: string }): Promise<void> } };
                  }
                | undefined
            )?.Plugins;
            if (plugins?.Browser) {
              e.preventDefault();
              void plugins.Browser.open({ url: url.href }).catch(() =>
                setNotice('Не удалось открыть ссылку'),
              );
            }
          }
        }}
      >
        {text}
      </a>
      {notice && <small role="status"> {notice}</small>}
    </>
  );
}
export function ChatLinks({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"«»]+/giu)) {
    const raw = match[0].replace(/[.,!?;:…\])]+$/u, '');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    parts.push(
      <Fragment key={'text-' + cursor}>{starText(text.slice(cursor, match.index))}</Fragment>,
      <ChatLink key={match.index} text={raw} url={url} />,
    );
    cursor = match.index! + raw.length;
  }
  parts.push(<Fragment key={'text-' + cursor}>{starText(text.slice(cursor))}</Fragment>);
  return <>{parts}</>;
}
