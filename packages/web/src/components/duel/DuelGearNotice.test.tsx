import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { DuelGearChange } from '../../api/amateurDuel.js';
import { DuelGearNotice, DuelGearSummary, useDuelGearNotice } from './DuelGearNotice.js';

const stick = { slot: 'stick', tier: 2, from: 'a' } as const;
const other = { ...stick, from: 'b' };
const empty = { slot: 'nutrition', tier: null, from: 'c' } as const;
function Demo({changes, id = '1'}: {changes: DuelGearChange[]; id?: string}) {
  const change = useDuelGearNotice(id, {id, status:'active', me:{gear_changes:changes}});
  return change ? <DuelGearNotice change={change}/> : null;
}
afterEach(() => { vi.useRealTimers(); });
it('queues each instance once, even at the same grade, without restarting on polls', () => {
  vi.useFakeTimers();
  const view = render(<Demo changes={[]}/>);
  view.rerender(<Demo changes={[stick, other, empty]}/>);
  expect(screen.getByRole('status')).toHaveTextContent('Новая клюшка · серебро');
  expect(screen.getByRole('status')).toHaveClass('duel-condition-notice--ice', 'duel-fatigue-notice');
  expect(screen.getByRole('img',{name:'Серебро'})).toBeVisible();
  act(() => vi.advanceTimersByTime(2999));
  view.rerender(<Demo changes={[{...stick}]}/>);
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('status')).toHaveTextContent('Новая клюшка · серебро');
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByRole('status')).toHaveTextContent('Спортпитание закончилось');
  act(() => vi.advanceTimersByTime(3000));
  view.rerender(<Demo changes={[stick, other, empty]}/>);
  expect(screen.queryByRole('status')).toBeNull();
});
it('does not replay the initial snapshot or carry a pending notice into another duel', () => {
  const view = render(<Demo changes={[stick]}/>);
  expect(screen.queryByRole('status')).toBeNull();
  view.rerender(<Demo changes={[stick, other]}/>);
  expect(screen.getByRole('status')).toBeVisible();
  view.rerender(<Demo changes={[]} id="2"/>);
  expect(screen.queryByRole('status')).toBeNull();
});
it('includes the last shot and both roles in the result without a popup', () => {
  render(<DuelGearSummary changes={[{...stick,tier:null},empty,
    {slot:'skates',from:'d',tier:1},{slot:'goalie_skates',from:'e',tier:null},
    {slot:'goalie_protection',from:'f',tier:3}]} />);
  const result = screen.getByLabelText('Замены за дуэль');
  for (const text of ['Играешь клубной','Спортпитание закончилось','Новые коньки · бронза',
    'Вратарь перешёл на клубные коньки','Новая защита вратаря · золото']) expect(result).toHaveTextContent(text);
  expect(screen.queryByRole('status')).toBeNull();
});
