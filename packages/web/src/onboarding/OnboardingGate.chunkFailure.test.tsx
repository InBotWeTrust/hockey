import { useContext } from 'react';
import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { OnboardingGate, OnboardingGateContext } from './OnboardingGate.js';
import { fetchRequiredOnboarding } from '../api/onboarding.js';
import type * as OnboardingApi from '../api/onboarding.js';
import { apiFetch } from '../api/apiFetch.js';
vi.mock('../stores/cosmeticsStore.js', () => ({ get useCosmeticsStore() { throw new TypeError('Failed to fetch dynamically imported module: cosmeticsStore.js'); } }));
vi.mock('../api/apiFetch.js', () => ({ apiFetch: vi.fn().mockResolvedValue({ beginnerOnboardingCompleted: true }) }));
vi.mock('../api/onboarding.js', async original => ({ ...await original<typeof OnboardingApi>(), fetchRequiredOnboarding: vi.fn().mockResolvedValue({ required: null }) }));
it('refreshes authoritative game-exit state even if the optional cosmetic cache chunk fails', async () => {
  let refresh!: () => Promise<void>;
  function Harness() { refresh = useContext(OnboardingGateContext).refreshAfterGameExit; return <p>Готово</p>; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['inventory'], { remaining: 1 });
  render(<QueryClientProvider client={client}><OnboardingGate><Harness /></OnboardingGate></QueryClientProvider>);
  await screen.findByText('Готово');
  await act(async () => { await expect(refresh()).resolves.toBeUndefined(); });
  expect(fetchRequiredOnboarding).toHaveBeenCalledTimes(2);
  expect(apiFetch).toHaveBeenCalledWith('/me?summary=true', { cache: 'no-store' });
  expect(client.getQueryState(['inventory'])?.isInvalidated).toBe(true);
  client.clear();
});
