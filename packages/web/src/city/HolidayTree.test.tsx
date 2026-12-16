import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { apiFetch } from '../api/apiFetch';
import { HolidayTree } from './HolidayTree';

vi.mock('../api/apiFetch', () => ({ apiFetch: vi.fn() }));
vi.mock('../newYear/Cup.jsx', () => ({
  default: ({
    onProgress,
    close,
  }: {
    onProgress: (levels: number[]) => void;
    close: () => void;
  }) => (
    <button
      onClick={() => {
        onProgress([1, 2, 3]);
        close();
      }}
    >
      Finish
    </button>
  ),
}));

it('shows only earned ornaments and keeps progress after a late map response or replay', async () => {
  let resolve!: (value: unknown) => void;
  vi.mocked(apiFetch)
    .mockResolvedValueOnce({ cleared: [1, 1, 2] })
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
  const view = render(<HolidayTree key="a" owner="a" />);
  expect(await screen.findByLabelText('Красный шар')).toBeTruthy();
  expect(screen.getByLabelText('Голубой шар')).toBeTruthy();
  expect(screen.queryByLabelText('Золотой шар')).toBeNull();
  view.rerender(<HolidayTree key="b" owner="b" />);
  expect(screen.queryAllByRole('img')).toHaveLength(0);
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByLabelText('Открыть Кубок Деда Мороза'));
    fireEvent.click(await screen.findByText('Finish'));
    expect(screen.getAllByRole('img')).toHaveLength(3);
  }
  await act(async () => resolve({ cleared: [] }));
  expect(screen.getByLabelText('Золотой шар')).toBeTruthy();
});
