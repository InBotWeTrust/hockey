import { apiFetch } from './apiFetch.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
export type CosmeticKind = 'uniform' | 'arena';
export interface CosmeticProduct {
  id: string;
  kind: CosmeticKind;
  title: string;
  description: string;
  coins: number;
  starPrice: number;
  cover: string;
  images: Array<{ src: string; label: string }>;
  sprites: Record<string, string>;
  owned: boolean;
  available: boolean;
  lockedReason: 'amateur_required' | 'city_required' | null;
  bonusSlug?: string;
}
export interface CosmeticState {
  products: CosmeticProduct[];
  selectedUniformId: string | null;
  selectedArenaId: string | null;
  balances: { coins: number; stars: number };
  amateur: boolean;
}
function versionArtwork(state: CosmeticState): CosmeticState {
  return {
    ...state,
    products: state.products.map(product => ({
      ...product,
      cover: cosmeticArtworkUrl(product.cover),
      images: product.images.map(image => ({...image, src: cosmeticArtworkUrl(image.src)})),
      sprites: Object.fromEntries(Object.entries(product.sprites).map(([role, url]) => [role, cosmeticArtworkUrl(url)])),
    })),
  };
}
export const fetchCosmetics = () => apiFetch<CosmeticState>('/cosmetics').then(versionArtwork);
export const purchaseCosmetic = (
  product: CosmeticProduct,
  currency: 'coins' | 'stars',
  requestKey: string,
) =>
  apiFetch<CosmeticState>('/cosmetics/purchase', {
    method: 'POST',
    body: JSON.stringify({
      product_id: product.id,
      currency,
      request_key: requestKey,
      expected_price: currency === 'coins' ? product.coins : product.starPrice,
    }),
  }).then(versionArtwork);
export const selectCosmetic = (kind: CosmeticKind, productId: string | null) =>
  apiFetch<CosmeticState>('/cosmetics/selection', {
    method: 'PATCH',
    body: JSON.stringify({ kind, product_id: productId }),
  }).then(versionArtwork);
