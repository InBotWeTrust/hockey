import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { apiFetch } from '../api/apiFetch';
import { HolidayTree } from './HolidayTree';

vi.mock('../api/apiFetch', () => ({ apiFetch: vi.fn() }));
vi.mock('../newYear/Cup.jsx', () => ({
  default: ({
    onProgress,
    close,
    onFinish,
  }: {
    onProgress: (levels: number[]) => void;
    close: () => void;
    onFinish: (levels: number[], ball: number | null) => void;
  }) => (
    <>
      <button
        onClick={() => {
          onProgress([1, 2, 3]);
          close();
        }}
      >
        Finish
      </button>
      <button onClick={() => onFinish([1, 2, 1], 1)}>Win</button>
      <button onClick={() => onFinish([1, 2, 1], null)}>Lose</button>
    </>
  ),
}));

it('shows only earned ornaments and keeps progress after a late map response or replay', async () => {
  let resolve!: (value: unknown) => void;
  vi.mocked(apiFetch)
    .mockResolvedValueOnce({ cleared: [1, 2], ornaments: [1, 1, 2] })
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
  const view = render(<HolidayTree enabled key="a" owner="a" />);
  expect(await screen.findAllByLabelText('Красный шар')).toHaveLength(2);
  expect(screen.getByLabelText('Голубой шар')).toBeTruthy();
  expect(screen.queryByLabelText('Золотой шар')).toBeNull();
  view.rerender(<HolidayTree enabled key="b" owner="b" />);
  expect(screen.queryAllByRole('img')).toHaveLength(0);
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByLabelText('Открыть Кубок Деда Мороза'));
    fireEvent.click(await screen.findByText('Finish'));
    expect(screen.getAllByRole('img')).toHaveLength(3);
  }
  await act(async () => resolve({ cleared: [] }));
  expect(screen.getByLabelText('Золотой шар')).toBeTruthy();
});

it('places twenty ornaments separately before layering the next one', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1], ornaments: Array(21).fill(1) });
  render(<HolidayTree enabled owner="a" />);
  const balls = await screen.findAllByLabelText('Красный шар');
  expect(balls).toHaveLength(21);
  const distance = (a: HTMLElement, b: HTMLElement) =>
    Math.hypot(
      parseFloat(a.style.left) - parseFloat(b.style.left),
      ((parseFloat(a.style.top) - parseFloat(b.style.top)) * 245) / 158,
    );
  balls.slice(0, 20).forEach((ball, i) => {
    for (const other of balls.slice(0, i)) expect(distance(ball, other)).toBeGreaterThan(8);
  });
  const overlap = distance(balls[0]!, balls[20]!);
  expect(overlap).toBeGreaterThan(0);
  expect(overlap).toBeLessThan(8);
});

it('keeps every layer left of the foreground lamp below its cap', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1], ornaments: Array(80).fill(1) });
  render(<HolidayTree enabled owner="a" />);
  const balls = await screen.findAllByLabelText('Красный шар');
  for (const ball of balls) {
    if (parseFloat(ball.style.top) + 5.2 >= 67)
      expect(parseFloat(ball.style.left) + 4).toBeLessThan(72);
  }
});

it('centres the tree and animates only the new ornament on a repeat win', async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce({ cleared: [1, 2], ornaments: [1, 2] });
  render(<HolidayTree enabled owner="a" />);
  const tree = screen.getByLabelText('Открыть Кубок Деда Мороза');
  tree.scrollIntoView = vi.fn();
  await screen.findByLabelText('Голубой шар');
  expect(tree.querySelector('[data-arriving]')).toBeNull();
  fireEvent.click(tree);
  fireEvent.click(await screen.findByText('Win'));
  expect(tree.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ inline: 'center' }));
  expect(tree.querySelectorAll('[data-arriving]')).toHaveLength(1);
  expect(screen.getAllByLabelText('Красный шар')[1]).toHaveAttribute('data-arriving');
  fireEvent.click(tree);
  fireEvent.click(await screen.findByText('Lose'));
  expect(tree.querySelector('[data-arriving]')).toBeNull();
  expect(tree.scrollIntoView).toHaveBeenCalledTimes(2);
});
