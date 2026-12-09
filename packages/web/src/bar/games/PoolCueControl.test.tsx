import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PoolCueControl } from './PoolCueControl.js';
function show(remainingShots = 500, disabled = false) {
  const select = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <PoolCueControl
          inventory={{ selected: 'standard', remainingShots }}
          disabled={disabled}
          onSelect={select}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return select;
}
it('shows both owned cues, saves explicit selection and displays its resource', async () => {
  const select = show();
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать кий' }));
  expect(screen.getByRole('radio', { name: /Базовый кий/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  fireEvent.click(screen.getByRole('radio', { name: /Карбоновый кий/ }));
  await waitFor(() => expect(screen.getByText('500 ударов · Сила до 100%')).toBeVisible());
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(select).toHaveBeenCalledWith('carbon'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('keeps the standard cue and shop access when the carbon cue is empty', () => {
  show(0);
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать кий' }));
  expect(screen.getByRole('radio', { name: /Карбоновый кий/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'В магазин' })).toBeEnabled();
});
it('blocks equipment changes while it is not the players turn', () => {
  show(500, true);
  expect(screen.getByRole('button', { name: 'Выбрать кий' })).toBeDisabled();
});
it('uses duel equipment rows and a full width shop action in the modal footer', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Выбрать кий' }));
  const base = screen.getByRole('radio', { name: /Базовый кий/ });
  expect(base).toHaveClass('duel-equipment-option', 'duel-equipment-option--selected');
  expect(base.querySelector('.duel-equipment-option__check--selected')).not.toBeNull();
  const shop = screen.getByRole('button', { name: 'В магазин' });
  expect(shop.parentElement).toHaveClass('modal-actions');
  expect(shop).toHaveClass('duel-equipment-empty__action');
});
