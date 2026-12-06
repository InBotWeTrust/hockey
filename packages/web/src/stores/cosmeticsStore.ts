import { create } from 'zustand';
import { fetchCosmetics, type CosmeticState } from '../api/cosmetics.js';
interface Store {
  ownerId: string | null;
  data: CosmeticState | null;
  loading: boolean;
  error: string | null;
  revision: number;
  load: (ownerId: string, force?: boolean) => Promise<void>;
  accept: (ownerId: string, data: CosmeticState) => void;
  clear: () => void;
}
export const useCosmeticsStore = create<Store>((set, get) => ({
  ownerId: null,
  data: null,
  loading: false,
  error: null,
  revision: 0,
  async load(ownerId, force = false) {
    const previous = get();
    if (previous.ownerId === ownerId && (previous.loading || (!force && previous.data))) return;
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
      if (get().ownerId === ownerId && get().revision === revision) set({ data, loading: false });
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
    set({ data, loading: false, error: null, revision: get().revision + 1 });
  },
  clear() {
    set({ ownerId: null, data: null, loading: false, error: null, revision: get().revision + 1 });
  },
}));
