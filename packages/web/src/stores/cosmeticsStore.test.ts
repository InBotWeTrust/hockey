import { beforeEach, expect, it, vi } from 'vitest';
import { useCosmeticsStore } from './cosmeticsStore.js';
import { fetchCosmetics, type CosmeticState } from '../api/cosmetics.js';
vi.mock('../api/cosmetics.js', () => ({ fetchCosmetics: vi.fn() }));
const state = (id: string): CosmeticState => ({
  products: [],
  selectedUniformId: id,
  selectedArenaId: null,
  balances: { coins: 0, stars: 0 },
  amateur: true,
});
beforeEach(() => {
  vi.clearAllMocks();
  useCosmeticsStore.getState().clear();
});
it('rejects a response belonging to the previous account', async () => {
  let old!: (s: CosmeticState) => void;
  vi.mocked(fetchCosmetics)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          old = resolve;
        }),
    )
    .mockResolvedValueOnce(state('new'));
  const first = useCosmeticsStore.getState().load('old');
  await useCosmeticsStore.getState().load('new');
  old(state('old'));
  await first;
  expect(useCosmeticsStore.getState().ownerId).toBe('new');
  expect(useCosmeticsStore.getState().data?.selectedUniformId).toBe('new');
});
it('does not let a pending catalogue request undo a successful purchase or selection', async () => {
  let reply!: (s: CosmeticState) => void;
  vi.mocked(fetchCosmetics).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        reply = resolve;
      }),
  );
  const loading = useCosmeticsStore.getState().load('owner');
  useCosmeticsStore.getState().accept('owner', state('bought'));
  reply(state('old'));
  await loading;
  expect(useCosmeticsStore.getState().data?.selectedUniformId).toBe('bought');
});
it('allows a retry after failure and deduplicates simultaneous loads', async () => {
  vi.mocked(fetchCosmetics)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(state('retry'));
  await Promise.all([
    useCosmeticsStore.getState().load('owner'),
    useCosmeticsStore.getState().load('owner'),
  ]);
  expect(fetchCosmetics).toHaveBeenCalledTimes(1);
  expect(useCosmeticsStore.getState().error).toBe('offline');
  await useCosmeticsStore.getState().load('owner');
  expect(useCosmeticsStore.getState().data?.selectedUniformId).toBe('retry');
});
