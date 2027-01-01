import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TrainingPage } from '../practice/TrainingPage';
import { ExerciseGuide, FirstGuide } from './ExerciseGuide';

it('remembers dismissal separately per athlete account and exercise', () => {
  const view = render(<FirstGuide key="a" owner="one" id="cones" />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('complementary')).toHaveClass('city-tour', 'guide-bubble');
  expect(screen.getByRole('complementary')).toHaveAttribute('data-tip', 'top');
  expect(screen.getByRole('complementary')).toHaveTextContent(/скорость/);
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
    ['Подъём', 'Потяни'],
    ['Прыжок', 'двумя пальцами'],
    ['Шаги', 'зелёного кольца'],
  ] as const) {
    fireEvent.click(screen.getByText(tab));
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  }
  expect(close).not.toHaveBeenCalled();
});

it('keeps the ice page interactive and shows the demonstration only on request', () => {
  render(
    <TrainingPage
      owner="guide-demo"
      guide="defense"
      role="goalie"
      switchRole={undefined}
      enter={vi.fn()}
      history={[]}
      stats={{ fatigue: 0, units: [0, 0, 0], forms: [80, 80, 80] }}
    >
      {null}
    </TrainingPage>,
  );
  expect(screen.getByRole('complementary', { name: 'Последний рубеж' })).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'На лёд' })).toBeEnabled();
  const info = screen.getByRole('button', { name: 'Как играть' });
  expect(info.closest('header')).toBeNull();
  expect(info.closest('.ice-task')).toHaveTextContent('Последний рубеж');
  fireEvent.click(info);
  expect(screen.getByRole('dialog')).toHaveTextContent('Последний рубеж');
  fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('dismisses the hint when scrolling away from the highlighted help button', () => {
  render(
    <div className="section-scene__scroll" data-testid="training-scroll">
      <FirstGuide owner="scroll-test" id="barbell" />
    </div>,
  );
  expect(screen.getByRole('complementary')).toBeVisible();
  fireEvent.scroll(screen.getByTestId('training-scroll'), { target: { scrollTop: 80 } });
  expect(screen.queryByRole('complementary')).toBeNull();
});
