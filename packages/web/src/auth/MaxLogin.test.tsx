import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MaxLogin } from './MaxLogin.js';

it('keeps the existing profile and retries a mistyped link PIN', async () => {
  const done = vi.fn();
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ id: 'a'.repeat(32), proof: 'b'.repeat(43) }))
    .mockResolvedValueOnce(Response.json({ state: 'wrong_pin' }))
    .mockResolvedValueOnce(Response.json({ state: 'linked' }));
  try {
    render(<MaxLogin owner="player" onComplete={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Привязать MAX' }));
    const input = await screen.findByLabelText('Код из MAX');
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить привязку' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Проверьте код');
    expect(done).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '012345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить привязку' }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({
      id: 'a'.repeat(32),
      proof: 'b'.repeat(43),
      pin: '012345',
    });
    expect(sessionStorage.getItem('hockey.max.player')).toBeNull();
  } finally {
    fetch.mockRestore();
  }
});
