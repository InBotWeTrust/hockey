import { create } from 'zustand';
import { fetchCosmetics, type CosmeticState } from '../api/cosmetics.js';
const CATALOG_FRESH_MS = 60_000;
interface Store {
  ownerId: string | null;
  data: CosmeticState | null;
  loading: boolean;
  error: string | null;
  revision: number;
  fetchedAt: number | null;
  load: (ownerId: string, force?: boolean) => Promise<void>;
  accept: (ownerId: string, data: CosmeticState) => void;
  clear: () => void;
  invalidate: (ownerId: string | undefined) => void;
}
export const useCosmeticsStore = create<Store>((set, get) => ({
  ownerId: null,
  data: null,
  loading: false,
  error: null,
  revision: 0,
  fetchedAt: null,
  async load(ownerId, force = false) {
    const previous = get();
    const fresh = previous.data && previous.fetchedAt !== null && Date.now() - previous.fetchedAt < CATALOG_FRESH_MS;
    if (previous.ownerId === ownerId && (previous.loading || (!force && fresh))) return;
    const revision = previous.revision + 1;
    set({
      ownerId,
      data: previous.ownerId === ownerId ? previous.data : null,
      loading: true,
      error: null,
      revision,
    });
    try {
      const data = await fetchCosmetics();
      if (get().ownerId === ownerId && get().revision === revision) set({ data, loading: false, fetchedAt: Date.now() });
    } catch (error) {
      if (get().ownerId === ownerId && get().revision === revision)
        set({
          loading: false,
          error: error instanceof Error ? error.message : 'Не удалось загрузить магазин.',
        });
    }
  },
  accept(ownerId, data) {
    if (get().ownerId !== ownerId) return;
    set({ data, loading: false, error: null, fetchedAt: Date.now(), revision: get().revision + 1 });
  },
  invalidate(ownerId) {
    if (!ownerId || get().ownerId !== ownerId) return;
    set({ fetchedAt: null, loading: false, revision: get().revision + 1 });
  },
  clear() {
    set({ ownerId: null, data: null, loading: false, error: null, fetchedAt: null, revision: get().revision + 1 });
  },
}));
