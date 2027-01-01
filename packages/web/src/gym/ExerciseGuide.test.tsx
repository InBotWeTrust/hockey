import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExerciseGuide, FirstGuide } from './ExerciseGuide';

it('remembers dismissal separately per athlete account and exercise', () => {
  const view = render(<FirstGuide key="a" owner="one" id="cones" />);
  fireEvent.click(screen.getByText('Понятно'));
  view.rerender(<FirstGuide key="b" owner="one" id="cones" />);
  expect(screen.queryByText('Сбей фишки')).toBeNull();
  view.rerender(<FirstGuide key="c" owner="one" id="slalom" />);
  expect(screen.getByText('Вратарский слалом')).toBeTruthy();
  view.rerender(<FirstGuide key="d" owner="two" id="cones" />);
  expect(screen.getByText('Сбей фишки')).toBeTruthy();
});

it('allows viewing each running gesture without starting an attempt', () => {
  const close = vi.fn();
  render(<ExerciseGuide id="run" close={close} />);
  for (const [tab, text] of [
    ['Рывок', 'золотой'],
    ['Подъём', 'потяните'],
    ['Прыжок', 'двумя пальцами'],
    ['Шаги', 'кольцо'],
  ] as const) {
    fireEvent.click(screen.getByText(tab));
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  }
  expect(close).not.toHaveBeenCalled();
});
