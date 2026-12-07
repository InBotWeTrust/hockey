import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { VenuePanorama } from './VenuePanorama.js';
vi.mock('../profile/home/ApartmentHome.js', () => ({ get ApartmentHome() { throw new TypeError('Failed to fetch dynamically imported module: ApartmentHome.js'); } }));
it('keeps a failed apartment chunk recoverable instead of crashing the app', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/profile']}><VenuePanorama level="amateur" owner={null}><p>Профиль</p></VenuePanorama></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole('alertdialog', { name: 'Обновление приложения' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Обновить приложение' })).toBeEnabled();
  } finally { log.mockRestore(); client.clear(); }
});
