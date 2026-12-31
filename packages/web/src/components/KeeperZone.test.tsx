import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { classicTeam, zoneFor } from '@hockey/game-core';
import { ZoneGraphic, ZonePanel } from './KeeperZone';
vi.mock('../gym/AthleteCondition', () => ({
  useAthleteSprite: () => ({ src: '/kit.webp', fallback: '/club.webp' }),
}));
it('previews kit effects without modifying the saved goalie', () => {
  const a = { levels: [100, 100, 100], forms: [100, 100, 100], fatigue: 0 };
  const team = classicTeam(a, { ...a, style: { bias: 0, pads: 0 } }, { goalie_protection: 1 });
  const original = JSON.stringify(team);
  render(<ZonePanel team={team} />);
  const zone = () => screen.getByRole('img').getAttribute('aria-label');
  const current = zone();
  fireEvent.click(screen.getByRole('tab', { name: 'Без экипировки' }));
  expect(zone()).toBe('Ширина защиты 90, максимальный просвет 2');
  fireEvent.click(screen.getByRole('tab', { name: 'Максимум' }));
  expect(zone()).toBe('Ширина защиты 120, максимальный просвет 1,82');
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Сейчас' }));
  expect(zone()).toBe(current);
  expect(JSON.stringify(team)).toBe(original);
});

it('renders both sprites and offset save edges in a single rink coordinate system', () => {
  const { container } = render(
    <ZoneGraphic zone={zoneFor(90, 3, { bias: 1, pads: 0 })} sprite="/kit.webp" />,
  );
  const [net, keeper] = container.querySelectorAll('svg image');
  expect(net?.getAttribute('href')).toBe('/sprites/test-goal-clean.webp');
  const n = (el: Element | undefined, key: string) => Number(el?.getAttribute(key));
  expect(n(net, 'width')).toBe(92);
  expect(n(net, 'height')).toBeCloseTo((92 * 734) / 1097);
  expect(n(net, 'y') + n(net, 'height')).toBeCloseTo(60 * 0.72 + 88);
  expect(keeper?.getAttribute('href')).toBe('/kit.webp');
  expect(n(keeper, 'width')).toBeCloseTo(69 * 1.134 * 1.22);
  expect(n(keeper, 'y') + n(keeper, 'height') / 2).toBeCloseTo(78 * 0.72 + 62);
  const [left, , right] = container.querySelectorAll('svg rect');
  expect(n(left, 'x')).toBe(-30);
  expect(n(left, 'width')).toBe(28.5);
  expect(n(right, 'x')).toBe(1.5);
  expect(n(right, 'width')).toBe(58.5);
});
