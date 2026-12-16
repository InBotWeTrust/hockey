import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CityCelebration } from './CityCelebration';

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const scene = () =>
  render(
    <div className="district-viewport">
      <CityCelebration />
    </div>,
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('district-viewport')
      ? new DOMRect(0, 0, 390, 800)
      : new DOMRect(-900, 0, 2400, 800);
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('assembles the snowman after a tap and lets the player tap again', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.1);
  scene();
  advance(5000);
  const snow = screen.getByRole('button', { name: 'Рассыпать снеговика' });
  const center = parseFloat(snow.parentElement!.style.left) * 24 - 900;
  expect(center - 44 / 2).toBeGreaterThan(0);
  expect(center + 44 / 2).toBeLessThan(390);
  fireEvent.click(snow);
  expect(snow.parentElement).toHaveClass('is-break');
  advance(3200);
  expect(snow).toBeEnabled();
});

it('bursts the flake on tap, celebrates, then ends the visit', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.8);
  scene();
  advance(11000);
  fireEvent.click(screen.getByRole('button', { name: /Снегурочку/ }));
  advance(1800);
  fireEvent.click(screen.getByRole('button', { name: 'Поймать снежинку' }));
  expect(screen.getByRole('button', { name: /Снегурочку/ }).parentElement).toHaveClass('is-cheer');
  expect(screen.queryByRole('button', { name: 'Поймать снежинку' })).toBeNull();
  advance(2200);
  expect(screen.queryByRole('button')).toBeNull();
});

it.each([
  [0, 3],
  [0.5, 5],
  [0.99, 7],
] as const)('finishes every salvo for random value %s', (random, count) => {
  vi.spyOn(Math, 'random').mockReturnValue(random);
  const view = scene();
  advance(9000 + random * 24000);
  const canvas = view.container.querySelector('canvas');
  expect(canvas).toHaveAttribute('data-launches', String(count));
  advance((count - 1) * 560 + 2000);
  expect(canvas).toBeInTheDocument();
  advance(250);
  expect(canvas).not.toBeInTheDocument();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
