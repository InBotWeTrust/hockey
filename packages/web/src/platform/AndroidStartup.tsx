import { Component, type ReactNode } from 'react';

// Older Android WebViews have getRandomValues but lack the UUID helper used on game entry.
export function installAndroidUuid(source: Crypto): void {
  if (typeof source.randomUUID === 'function') return;
  const randomUUID: Crypto['randomUUID'] = () => {
    const bytes = source.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  Object.defineProperty(source, 'randomUUID', {
    configurable: true,
    writable: true,
    value: randomUUID,
  });
}

export class AndroidStartup extends Component<{ children: ReactNode }, { code: string }> {
  override state = { code: '' };
  static getDerivedStateFromError(error: unknown) {
    const kind = error instanceof TypeError ? 'T' : error instanceof ReferenceError ? 'R' : 'E';
    const frame =
      error instanceof Error
        ? error.stack
            ?.split('\n')
            .slice(1)
            .join('\n')
            .match(/\.js:(\d{1,7}):(\d{1,9})\b/)
        : null;
    return { code: 'A-' + kind + '-' + (frame?.[1] ?? 0) + '-' + (frame?.[2] ?? 0) };
  }
  override render(): ReactNode {
    if (!this.state.code) return this.props.children;
    return (
      <main className="modal-backdrop" role="alert">
        <section className="modal-card">
          <h1 className="modal-title">Не удалось открыть игру</h1>
          <p className="modal-copy">Попробуйте загрузить экран ещё раз.</p>
          <p className="modal-copy">Код ошибки {this.state.code}</p>
          <div className="modal-actions">
            <button
              type="button"
              className="modal-primary btn btn--cta"
              onClick={() => this.setState({ code: '' })}
            >
              Повторить
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => window.location.replace('/')}
            >
              Перезапустить игру
            </button>
          </div>
        </section>
      </main>
    );
  }
}
