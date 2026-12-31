import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IceIndicator } from './IceIndicator.js';

it('toggles the fatigue details on repeated taps', () => {
  render(<IceIndicator value={60} fatigue={{start:18, slowdown:15}} label={'Хоккеист\nОбщая усталость на старте 18%\nЗамедление 15%'} />);
  const button = screen.getByRole('button', {name: /Хоккеист/});
  fireEvent.click(button);
  expect(button.querySelector('.career-ring-tip')).toHaveStyle({background:'rgba(172, 184, 198, 0.74)'});
  expect(screen.getByText('18%')).toBeVisible();
  expect(screen.getByText('15%')).toBeVisible();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('15%')).toBeNull();
});

it('starts a new three-second timeout on every fatigue tap that opens the card', () => {
  vi.useFakeTimers();
  try {
    render(<IceIndicator value={60} fatigue={{start:18, slowdown:15}} label="Вратарь" goalie />);
    const button = screen.getByRole('button', {name:'Вратарь'});
    fireEvent.click(button);
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(button);
    fireEvent.click(button);
    act(() => vi.advanceTimersByTime(2999));
    expect(button).toHaveAttribute('aria-expanded', 'true');
    act(() => vi.advanceTimersByTime(1));
    expect(button).toHaveAttribute('aria-expanded', 'false');
  } finally {
    vi.useRealTimers();
  }
});
