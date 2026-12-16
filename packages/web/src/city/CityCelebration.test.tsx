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
      <div className="district-world">
        <CityCelebration />
      </div>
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
  expect(snow.parentElement).toHaveClass('city-guest-local');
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

it.each([0, 0.5, 0.9999])('waits 30–90 seconds after a guest leaves (roll %s)', (roll) => {
  vi.spyOn(Math, 'random').mockReturnValue(roll);
  scene();
  advance(3500 + roll * 7500);
  expect(screen.getByRole('button')).toBeVisible();
  advance(18000);
  expect(screen.queryByRole('button')).toBeNull();
  advance(Math.floor(30000 + roll * 60000) - 1);
  expect(screen.queryByRole('button')).toBeNull();
  advance(1);
  expect(screen.getByRole('button')).toBeVisible();
});

it.each([0, 0.5, 0.9999])('waits 40–120 seconds after the last sparks (roll %s)', (roll) => {
  vi.spyOn(Math, 'random').mockReturnValue(roll);
  const view = scene();
  advance(9000 + roll * 24000);
  const first = view.container.querySelector('canvas')!;
  advance((Number(first.dataset.launches) - 1) * 560 + 2200);
  expect(first).not.toBeInTheDocument();
  advance(Math.floor(40000 + roll * 80000) - 1);
  expect(view.container.querySelector('canvas')).toBeNull();
  advance(1);
  expect(view.container.querySelector('canvas')).toBeInTheDocument();
});

it('skates from outside the viewport, survives two taps and leaves only at the map edge', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.35);
  scene();
  advance(7000);
  const snow = screen.getByRole('button', { name: 'Рассыпать снеговика' });
  const guest = snow.parentElement!;
  expect(guest).toHaveClass('city-guest-skating');
  expect(guest).not.toHaveClass('city-guest-local');
  expect(guest.style.left).toBe('35.5%');
  expect(guest.style.top).toBe('76%');
  for (let i = 0; i < 2; i++) {
    fireEvent.click(snow);
    expect(guest).toHaveClass('is-break');
    expect(snow).toBeDisabled();
    advance(3200);
    expect(snow).toBeEnabled();
  }
  advance(19000);
  expect(snow).toBeInTheDocument();
  const end = new Event('animationend', { bubbles: true });
  Object.defineProperty(end, 'animationName', { value: 'guest-skate' });
  fireEvent(guest, end);
  expect(screen.queryByRole('button')).toBeNull();
});

it.each([0.1, 0.35])('shakes the map once per snowman collapse (roll %s)', (roll) => {
  vi.spyOn(Math, 'random').mockReturnValue(roll);
  const world = scene().container.querySelector<HTMLElement>('.district-world')!;
  world.animate = vi.fn();
  advance(7000);
  const snow = screen.getByRole('button', { name: 'Рассыпать снеговика' });
  for (let n = 1; n <= 2; n++) {
    fireEvent.click(snow);
    fireEvent.click(snow);
    expect(document.querySelectorAll('.city-snow-dust')).toHaveLength(1);
    expect(world.animate).toHaveBeenCalledTimes(n);
    expect(world.animate).toHaveBeenCalledWith(
      expect.arrayContaining([{ transform: 'translateX(-5px)' }]),
      200,
    );
    advance(3200);
    expect(document.querySelector('.city-snow-dust')).toBeNull();
    expect(world.animate).toHaveBeenCalledTimes(n);
  }
});
it('keeps the map steady with reduced motion', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.1);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  try {
    const world = scene().container.querySelector<HTMLElement>('.district-world')!;
    world.animate = vi.fn();
    advance(5000);
    fireEvent.click(screen.getByRole('button', { name: 'Рассыпать снеговика' }));
    expect(world.animate).not.toHaveBeenCalled();
    expect(document.querySelector('.city-snow-dust')).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([0.1, 0.35])(
  'scatters a fallen guest once, then resumes its original route (%s)',
  (roll) => {
    vi.spyOn(Math, 'random').mockReturnValue(roll);
    scene();
    advance(7000);
    const snow = screen.getByRole('button', { name: 'Рассыпать снеговика' });
    fireEvent.click(snow);
    advance(1200);
    const pile = screen.getByRole('button', { name: 'Разбросать части снеговика' });
    fireEvent.click(pile);
    expect(snow.parentElement).toHaveClass('is-scatter');
    expect(snow.parentElement?.querySelectorAll('.city-snow-piece')).toHaveLength(5);
    expect(snow).toBeDisabled();
    advance(2200);
    expect(snow.parentElement).toHaveClass('is-scatter');
    advance(1400);
    expect(snow.parentElement).toHaveClass('is-idle');
    expect(snow).toBeEnabled();
    expect(snow.parentElement?.querySelector('.city-snow-piece')).toBeNull();
  },
);
