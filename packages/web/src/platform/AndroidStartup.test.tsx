import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AndroidStartup, installAndroidUuid } from './AndroidStartup.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Android startup', () => {
  it('supports WebViews without randomUUID while keeping the platform random source', () => {
    const source = { getRandomValues: vi.fn((bytes: Uint8Array) => bytes.fill(255)) };
    Object.defineProperty(source, 'randomUUID', { configurable: true, value: undefined });
    installAndroidUuid(source as unknown as Crypto);
    expect((source as unknown as Crypto).randomUUID()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(source.getRandomValues).toHaveBeenCalledOnce();
  });

  it('keeps the existing native UUID function', () => {
    const source = { randomUUID: vi.fn() };
    installAndroidUuid(source as unknown as Crypto);
    expect(vi.isMockFunction(source.randomUUID)).toBe(true);
  });

  it('recovers from a crash after returning from login without showing private details', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = true;
    function Screen() {
      if (broken) throw new TypeError('private auth details');
      return <div>Игра</div>;
    }
    const view = render(
      <AndroidStartup>
        <Screen />
      </AndroidStartup>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось открыть игру');
    expect(screen.getByRole('alert')).toHaveTextContent(/Код ошибки A-T-\d+-\d+/);
    expect(view.container.textContent).not.toContain('private auth details');
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(screen.getByText('Игра')).toBeInTheDocument();
  });
});
