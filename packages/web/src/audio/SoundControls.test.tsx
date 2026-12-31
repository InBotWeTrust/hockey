import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SoundButton, SoundSettings } from './SoundControls';
import { enabled, preferences, change, localChange, readPreferences, volume } from './preferences';
import { readFileSync } from 'node:fs';
const styles = readFileSync('src/audio/sound-controls.css', 'utf8');
const city = readFileSync('src/city/city-map.css', 'utf8');

afterEach(() => {
  vi.useRealTimers();
  change(readPreferences(null));
});
it('keeps both city and bar speakers inside their scrolling docks', () => {
  const style = document.createElement('style');
  style.textContent = city + styles + readFileSync('src/bar/bar-panorama.css', 'utf8');
  document.head.append(style);
  try {
    const { container } = render(
      <>
        <div className="app-shell">
          <section className="section-scene__panel">
            <SoundButton room="shop" />
          </section>
        </div>
        <div className="app-shell district">
          <section className="district-panel">
            <nav className="district-dock"><SoundButton room="city" /></nav>
          </section>
        </div>
        <div className="app-shell bar-space">
          <div className="bar-avatar-dock__slots">
            <SoundButton room="bar" />
          </div>
        </div>
      </>,
    );
    expect(
      getComputedStyle(container.querySelector('.section-scene__panel .sound-button')!).top,
    ).toBe('10px');
    const speaker = getComputedStyle(container.querySelector('.district-dock .sound-button')!);
    expect(speaker.position).not.toBe('absolute');
    expect([speaker.width, speaker.height]).toEqual(['34px', '34px']);
    const bar = getComputedStyle(container.querySelector('.bar-avatar-dock__slots .sound-button')!);
    expect(['absolute','fixed','sticky']).not.toContain(bar.position);
    expect([bar.width, bar.height]).toEqual([speaker.width, speaker.height]);
    expect(bar.marginTop).toBe('0px');
  } finally {
    style.remove();
  }
});
it('keeps individual music and mute values across parent mute and master mute', () => {
  localChange('billiards', { music: 15 });
  localChange('darts', { enabled: false });
  localChange('games', { enabled: false });
  expect(enabled('billiards')).toBe(false);
  expect(enabled('bar')).toBe(true);
  localChange('games', { enabled: true });
  change({ master: false });
  expect(volume('billiards', 'music')).toBe(0);
  change({ master: true });
  expect(volume('billiards', 'music')).toBeCloseTo(0.15);
  expect(enabled('darts')).toBe(false);
  expect(readPreferences(localStorage.getItem('hockey.audio.v1'))).toEqual(preferences());
});
it('offers the global switch instead of silently re-enabling a disabled parent', () => {
  change({ master: false });
  render(<SoundButton room="bar" />);
  fireEvent.click(screen.getByRole('button', { name: 'Настройки звука' }));
  expect(preferences().master).toBe(false);
  fireEvent.click(screen.getByRole('switch', { name: 'Весь звук в игре' }));
  expect(enabled('bar')).toBe(true);
});
it('short tap toggles only one location and a hold opens its mixer without toggling', () => {
  vi.useFakeTimers();
  render(<SoundButton room="billiards" />);
  const button = screen.getByRole('button', { name: 'Выключить звук' });
  fireEvent.click(button);
  expect(enabled('billiards')).toBe(false);
  expect(enabled('bar')).toBe(true);
  fireEvent.pointerDown(button, { button: 0 });
  act(() => vi.advanceTimersByTime(550));
  fireEvent.pointerUp(button);
  fireEvent.click(button, { detail: 1 });
  expect(screen.getByRole('dialog', { name: 'Бильярд' })).toBeTruthy();
  expect(enabled('billiards')).toBe(false);
  expect(screen.queryByRole('slider', { name: 'Разговоры и посуда' })).toBeNull();
});
it('separates effects, interface and vibration', () => {
  render(<SoundSettings />);
  fireEvent.change(screen.getByRole('slider', { name: 'Эффекты' }), { target: { value: '40' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Звуки интерфейса' }));
  expect(volume('bar', 'effects')).toBe(0.5);
  expect(volume('bar', 'effects', true)).toBe(0);
  expect(preferences().vibration).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: 'Вибрация' }));
  expect(preferences().vibration).toBe(false);
});
it('uses the apartment title once and avoids extra glass cards inside its panel', () => {
  const { container } = render(
    <div className="home-apartment-panel--settings">
      <strong>Звук</strong>
      <SoundSettings />
    </div>,
  );
  expect(screen.getAllByText('Звук')).toHaveLength(1);
  expect(container.querySelector('.sound-settings .glass')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Звук по разделам' })).toBeTruthy();
  const music = screen.getByRole('slider', { name: 'Музыка' });
  expect(music.style.getPropertyValue('--fill')).toBe('40%');
  fireEvent.change(music, { target: { value: '65' } });
  expect(music.style.getPropertyValue('--fill')).toBe('65%');
});
it('inherits the same button surface as adjacent game tools', () => {
  const style = document.createElement('style');
  style.textContent = readFileSync('src/bar/games/pool-cue.css', 'utf8') + styles;
  document.head.append(style);
  try {
    const { container } = render(
      <div className="app-shell bar-game-screen">
        <div className="pool-equipment-controls">
          <button className="icon-btn">?</button>
          <SoundButton room="darts" />
        </div>
      </div>,
    );
    const [tool, sound] = container.querySelectorAll('button');
    expect(getComputedStyle(sound!).backgroundColor).toBe(getComputedStyle(tool!).backgroundColor);
  } finally {
    style.remove();
  }
});
