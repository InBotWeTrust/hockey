import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ChatLinks } from '../components/ChatLinks.js';
import { copyText } from '../../platform/clipboard.js';
vi.mock('../../platform/clipboard.js', () => ({ copyText: vi.fn(async () => true) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function setup() {
  const press = vi.fn();
  render(
    <MemoryRouter>
      <Routes>
        <Route
          path="/"
          element={
            <div onPointerDown={press}>
              <ChatLinks text="Смотри https://ultimatehockey.ru/bar/cards/join/table и https://example.org/a?b=1." />
            </div>
          }
        />
        <Route path="/bar/cards/join/table" element={<p>Стол</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return press;
}
it('opens an internal address on tap and gives external links a browser target', () => {
  setup();
  expect(screen.getAllByRole('link')[1]).toHaveAttribute('target', '_blank');
  expect(screen.getAllByRole('link')[1]).toHaveAttribute('href', 'https://example.org/a?b=1');
  fireEvent.click(screen.getAllByRole('link')[0]!);
  expect(screen.getByText('Стол')).toBeVisible();
});
it('opens an external address using the Android browser plugin', () => {
  const open = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
  vi.stubGlobal('Capacitor', { Plugins: { Browser: { open } } });
  setup();
  expect(fireEvent.click(screen.getAllByRole('link')[1]!)).toBe(false);
  expect(open).toHaveBeenCalledWith({ url: 'https://example.org/a?b=1' });
});
it('copies just the link on hold, consumes the follow-up click, and never starts the message gesture', async () => {
  vi.useFakeTimers();
  const press = setup();
  const link = screen.getAllByRole('link')[0]!;
  const event = new Event('pointerdown', { bubbles: true });
  Object.assign(event, { isPrimary: true, pointerId: 1, clientX: 2, clientY: 2 });
  fireEvent(link, event);
  await act(async () => {
    vi.advanceTimersByTime(550);
  });
  fireEvent.pointerUp(link);
  fireEvent.click(link);
  expect(copyText).toHaveBeenCalledWith('https://ultimatehockey.ru/bar/cards/join/table');
  expect(press).not.toHaveBeenCalled();
  expect(screen.queryByText('Стол')).toBeNull();
});
