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

it('reuses fresh data but refreshes expired catalogue data', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
  try {
    vi.mocked(fetchCosmetics).mockResolvedValue(state('fresh'));
    await useCosmeticsStore.getState().load('owner');
    now.mockReturnValue(130_000);
    await useCosmeticsStore.getState().load('owner');
    expect(fetchCosmetics).toHaveBeenCalledTimes(1);
    now.mockReturnValue(160_001);
    await useCosmeticsStore.getState().load('owner');
    expect(fetchCosmetics).toHaveBeenCalledTimes(2);
  } finally { now.mockRestore(); }
});

it('invalidates cached eligibility without letting an old in-flight read restore it', async () => {
  vi.mocked(fetchCosmetics).mockResolvedValue(state('initial'));
  await useCosmeticsStore.getState().load('owner');
  let reply!: (s: CosmeticState) => void;
  vi.mocked(fetchCosmetics).mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
  const pending = useCosmeticsStore.getState().load('owner', true);
  useCosmeticsStore.getState().invalidate('owner');
  reply(state('stale'));
  await pending;
  expect(useCosmeticsStore.getState().data?.selectedUniformId).toBe('initial');
  await useCosmeticsStore.getState().load('owner');
  expect(fetchCosmetics).toHaveBeenCalledTimes(3);
});

it('keeps the current account cache fresh when a previous account operation completes', async () => {
  vi.mocked(fetchCosmetics).mockResolvedValue(state('new'));
  await useCosmeticsStore.getState().load('new');
  const before = useCosmeticsStore.getState().fetchedAt;
  useCosmeticsStore.getState().invalidate('old');
  expect(useCosmeticsStore.getState().fetchedAt).toBe(before);
  await useCosmeticsStore.getState().load('new');
  expect(fetchCosmetics).toHaveBeenCalledTimes(1);
});
