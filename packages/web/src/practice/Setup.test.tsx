import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { build, defaults } from './drills';
import { Setup } from './Setup';

it.each(['speed', 'slalom', 'defense', 'endurance'] as const)(
  'shows the gym scale and a concrete forecast in %s',
  (mode) => {
    const settings = { ...defaults, exercise: mode === 'slalom' ? 1 : 0, shots: 22, puck: 2 };
    const plan = build(mode === 'slalom' ? 'speed' : mode, settings);
    render(<Setup plan={plan} settings={settings} change={() => {}} />);
    expect(screen.queryByText('Сложность')).toBeNull();
    expect(document.querySelector('.paceScale strong[data-capacity]')).toBeVisible();
    expect(screen.queryByText(/максимум|можно пройти|твой предел/i)).toBeNull();
    expect(screen.queryByText(/Серии подряд|Серия, сек/i)).toBeNull();
    if (mode === 'endurance')
      expect(screen.getByRole('slider', { name: 'Длительность' })).toHaveAttribute('max', '360');
  },
);

it('warns of overload without giving away the achievable target', () => {
  const settings = { ...defaults, cones: 49 };
  const plan = build('speed', settings);
  render(<Setup plan={plan} settings={settings} change={() => {}} />);
  expect(screen.getByText('Может не хватить сил')).toBeVisible();
  expect(screen.queryByText(/24 фишки/)).toBeNull();
});

it.each([[1, 1, 2, 12], [2, 2, 3, 15]])(
  'shows the planned time for slalom route %i',
  (route, gap, laps, seconds) => {
    const settings = { ...defaults, exercise: 1, route, gap, laps };
    const plan = build('speed', settings);
    render(<Setup plan={plan} settings={settings} change={() => {}} />);
    expect(screen.getByText(`Пройди ${laps * 6} ворот за ${seconds} с.`)).toBeVisible();
  },
);

it('keeps the slalom timer visible when fewer gates earn the daily limit', () => {
  const settings = { ...defaults, exercise: 1, route: 2, gap: 2, laps: 3 };
  const plan = build('speed', settings);
  render(<Setup plan={plan} settings={settings} dailyLimit={1} change={() => {}} />);
  expect(screen.getByText('Пройди 18 ворот за 15 с. Для дневного лимита хватит 1 из 18.')).toBeVisible();
});
