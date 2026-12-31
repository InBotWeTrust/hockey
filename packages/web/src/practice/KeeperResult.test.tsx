import { historyRow } from './keeperApi';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { KeeperResult } from './KeeperResult';
import { build, defaults, initial } from './drills';
const plan = build('defense', defaults, 20, 4.2, 30, 0.2);
// Frozen pre-165 plan.
Reflect.deleteProperty(plan.limit, 'series');
Object.assign(plan.limit, { capacity: 5, required: 30 });
const score = {
  ...initial(),
  done: true,
  shots: 5,
  saves: 5,

  longest: 5,
  ms: 12000,
};
const receipt = { before: 2520, gain: 444, score };
vi.mock('../gym/AthleteCondition', () => ({ useAthleteSprite: () => ({ src: '/kit.webp' }) }));
it('celebrates every shot saved even when the load shortens the plan', () => {
  const reset = vi.fn();
  render(<KeeperResult {...{ plan, receipt, reset }} stopped={false} />);
  expect(screen.getByRole('dialog', { name: 'Отличная серия!' })).toBeInTheDocument();
  expect(screen.getByText('5/5')).toBeInTheDocument();
  expect(screen.queryByText('Клюшкой')).toBeNull();
  expect(screen.getByText('Ширина защиты').parentElement?.lastElementChild).toHaveAttribute(
    'data-change',
    'better',
  );
  expect(screen.getByText('Пропущено').parentElement).toHaveTextContent('Пропущено0');
  expect(screen.getByText(/Вратарь выдержал 5 из 10 бросков/)).toHaveTextContent(
    'защита 30 с учётом формы',
  );
  expect(screen.getByText('Защита').parentElement).toHaveTextContent(/4,2.*4,94/);
  expect(screen.queryByText(/Лучшая серия|Новый стиль|Достигнут предел/)).toBeNull();
  fireEvent.click(screen.getByText('Повторить'));
  fireEvent.click(screen.getByText('К настройкам'));
  expect(reset.mock.calls).toEqual([[true], [false]]);
});
it('does not claim progress or a load stop on voluntary exit', () => {
  render(
    <KeeperResult
      plan={plan}
      receipt={{ before: 2520, gain: 0, score: { ...score, saves: 0, focusSaves: 0, shots: 1 } }}
      reset={vi.fn()}
      stopped
    />,
  );
  expect(screen.getByText('Итог тренировки')).toBeInTheDocument();
  expect(screen.queryByText(/Для полной серии|Вратарь выдержал/)).toBeNull();
  expect(document.querySelectorAll('td[data-change="same"]')).toHaveLength(3);
});

it('shows saves in continuous endurance history and preserves older results', () => {
  const entry = {at: '',skill:'endurance' as const,chase:false,target:10,receipt};
  expect(historyRow({...entry,continuous:true})).toMatchObject({details:'Сейвы · 5 из 5',complete:true});
  expect(historyRow(entry).details).toBe('Очки · 0 из 10');
});
