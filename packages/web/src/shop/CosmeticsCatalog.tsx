import { StoryProgress } from '../onboarding/StoryProgress.js';
import type { ReactNode } from 'react';
import { ShopCatalogHeading } from './ShopCatalogHeading.js';
import { StoryReplayNavigation } from '../onboarding/StoryReplayNavigation.js';
import './cosmetic-gallery.css';
import { LocalShopThemeSwitch } from './LocalShopThemeSwitch.js';
import { ShopProductCard } from './ShopProductCard.js';
import { ApiError } from '../api/apiFetch.js';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useAuthStore } from '../auth/authStore.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import {
  purchaseCosmetic,
  type CosmeticState,
  type CosmeticKind,
  type CosmeticProduct,
} from '../api/cosmetics.js';
import { ShopPurchaseModal } from './ShopPurchaseModal.js';
import { CurrencyAmount } from './PurchaseAction.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';

const arenaFilters = [
  { id: 'all', label: 'Все' },
  { id: 'speed', label: 'Скорость' },
  { id: 'accuracy', label: 'Точность' },
  { id: 'marksmanship', label: 'Меткость' },
  { id: 'endurance', label: 'Выносливость' },
  { id: 'rhythm', label: 'Ритм' },
];
const uniformFilters = [
  { id: 'all', label: 'Все' },
  { id: 'regular', label: 'Комплекты' },
  { id: 'retro', label: 'Ретро' },
];
function isRetro(item: CosmeticProduct): boolean {
  return item.id.startsWith('uniform-retro-') || item.id === 'uniform-red-machine';
}

export function CosmeticsCatalog({ kind, balance }: { kind: CosmeticKind; balance?: ReactNode }): JSX.Element {
  const owner = useAuthStore((s) => s.user?.id);
  const data = useCosmeticsStore((s) => (s.ownerId === owner ? s.data : null));
  const loadError = useCosmeticsStore((s) => (s.ownerId === owner ? s.error : null));
  const [detail, setDetail] = useState<CosmeticProduct | null>(null),
    [purchase, setPurchase] = useState<CosmeticProduct | null>(null),
    [gate, setGate] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [slide, setSlide] = useState(0);
  const busyRef = useRef(false),
    requestRef = useRef<{ productId: string; currency: 'coins' | 'stars'; key: string } | null>(
      null,
    );
  const query = useQueryClient();
  const [filters, setFilters] = useState({ uniform: 'all', arena: 'all' });
  const filter = filters[kind];
  useEffect(() => {
    setDetail(null);
    setPurchase(null);
    setGate(null);
    setError(null);
    requestRef.current = null;
    if (owner) void useCosmeticsStore.getState().load(owner);
  }, [owner, kind]);
  async function act(action: () => Promise<CosmeticState>) {
    if (!owner || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (useAuthStore.getState().user?.id !== owner) return;
      useCosmeticsStore.getState().accept(owner, result);
      setPurchase(null);
      requestRef.current = null;
      void query.invalidateQueries({ queryKey: ['inventory'] });
      void query.invalidateQueries({ queryKey: ['profile'] });
      void query.invalidateQueries({ queryKey: ['home-arenas'] });
    } catch (e) {
      if (useAuthStore.getState().user?.id === owner) {
        setError(e instanceof Error ? e.message : 'Не удалось сохранить выбор.');
        if (e instanceof ApiError && e.code === 'cosmetic_price_changed') {
          setPurchase(null);
          requestRef.current = null;
          await useCosmeticsStore.getState().load(owner, true);
        }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function buy(item: CosmeticProduct) {
    if (busyRef.current) return;
    setError(null);
    if (!item.available) {
      setGate(
        item.lockedReason === 'amateur_required'
          ? 'Для покупки требуется статус любителя.'
          : 'Откроется после прохождения бонусной игры.',
      );
      return;
    }
    requestRef.current = null;
    setDetail(null);
    setPurchase(item);
  }
  function confirm(currency: 'coins' | 'stars') {
    if (!purchase || busyRef.current) return;
    const previous = requestRef.current;
    if (!previous || previous.productId !== purchase.id || previous.currency !== currency)
      requestRef.current = { productId: purchase.id, currency, key: crypto.randomUUID() };
    const key = requestRef.current!.key;
    void act(() => purchaseCosmetic(purchase, currency, key));
  }
  const title = kind === 'uniform' ? 'Форма' : 'Домашние площадки';
  const products = data?.products.filter((item) => {
    if (item.kind !== kind) return false;
    if (filter === 'all') return true;
    if (kind === 'arena') return item.bonusSlug?.split('-')[0] === filter;
    return filter === 'retro' ? isRetro(item) : !isRetro(item);
  }) ?? [];
  if (!data)
    return (
      <section aria-label={title}>
        <p>{loadError ?? 'Загружаем товары...'}</p>
        {loadError && (
          <button
            className="btn btn--ghost"
            onClick={() => owner && void useCosmeticsStore.getState().load(owner, true)}
          >
            Повторить
          </button>
        )}
      </section>
    );
  return (
    <section aria-label={title} className="inventory-category-catalog">
      <ShopCatalogHeading label={kind === 'uniform' ? 'Комплекты' : 'Площадки'} count={products.length} balance={balance} />
      <div className="cosmetic-catalog-filters" data-no-section-swipe="true">
        <SegmentedTabs
          items={kind === 'arena' ? arenaFilters : uniformFilters}
          activeTab={filter}
          ariaLabel={kind === 'arena' ? 'Фильтр площадок' : 'Фильтр формы'}
          onChange={value => setFilters(previous => ({ ...previous, [kind]: value }))}
          scrollable={kind === 'arena'}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {products.length === 0 && <p role="status">Пока нет товаров в этом разделе.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {products.map((item) => (
            <ShopProductCard
              key={item.id}
              title={item.title}
              artworkUrl={item.cover}
              description={
                item.kind === 'arena'
                  ? item.description
                  : item.sprites['goalie-ready']
                    ? 'Комплект формы с вратарём'
                    : 'Комплект формы'
              }
              singleLineDescription={item.kind === 'arena'}
              coinPrice={item.coins}
              starPrice={item.starPrice}
              canBuy={!busy && !item.owned}
              coinAffordable={data.balances.coins >= item.coins}
              isBuying={false}
              {...(item.owned ? { actionLabel: 'Куплено' } : {})}
              actionAriaLabel={(item.owned ? 'Куплено ' : 'Купить ') + item.title}
              onDetails={() => {
                setSlide(0);
                setDetail(item);
              }}
              onBuy={() => buy(item)}
            />
          ))}
      </div>
      {detail && (
        <AccessibleModal
          title={detail.title}
          onRequestClose={() => setDetail(null)}
          beforeHeader={import.meta.env.DEV ? <LocalShopThemeSwitch /> : null}
          cardClassName="inventory-item-modal-card"
          backdropStyle={{ zIndex: 420 }}
          cardStyle={{
            width: 'min(430px, calc(100vw - 28px))',
            maxHeight: 'calc(100dvh - 48px - var(--app-safe-top) - var(--app-safe-bottom))',
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
          }}
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={() => setDetail(null)}>
              <X size={15} />
            </button>
          }
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <div
              className="cosmetic-gallery"
              style={{
                position: 'relative',
                width: '100%',
                height: 'auto',
                aspectRatio: '1 / 1',
                borderRadius: 22,
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.78)',
                background: 'var(--liquid-inset-bg)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.78), 0 10px 18px rgba(15,23,42,0.1)',
              }}
            >
              <img
                src={detail.kind === 'arena' ? detail.cover : detail.images[slide]?.src}
                alt={detail.kind === 'arena' ? detail.title : detail.images[slide]?.label}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  display: 'block',
                  objectFit: detail.kind === 'arena' || slide === 0 ? 'cover' : 'contain',
                }}
              />
              {detail.kind === 'uniform' && (
                <>
                  <StoryProgress index={slide} count={detail.images.length} />
                  <StoryReplayNavigation
                    previousDisabled={slide === 0}
                    nextDisabled={slide === detail.images.length - 1}
                    onPrevious={() => setSlide((value) => Math.max(0, value - 1))}
                    onNext={() =>
                      setSlide((value) => Math.min(detail.images.length - 1, value + 1))
                    }
                  />
                </>
              )}
            </div>
            <div
              className="glass"
              style={{ borderRadius: 18, padding: 14, display: 'grid', gap: 9 }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <span style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 800 }}>Цена</span>
                <span
                  style={{
                    display: 'inline-flex',
                    gap: 5,
                    alignItems: 'center',
                    fontSize: 12,
                    fontWeight: 900,
                  }}
                >
                  <CurrencyAmount amount={detail.coins} currency="coins" />
                  <span style={{ color: 'var(--muted)' }}>или</span>
                  <CurrencyAmount amount={detail.starPrice} currency="stars" />
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                <span style={{ color: 'var(--muted)' }}>Срок</span>
                <span>Навсегда</span>
              </div>
            </div>
            <p
              style={{
                margin: 0,
                color: 'var(--muted)',
                fontSize: 13,
                fontWeight: 750,
                lineHeight: 1.4,
              }}
            >
              {detail.description}
            </p>
            {!detail.owned && !detail.available && (
              <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12 }}>
                {detail.lockedReason === 'amateur_required'
                  ? 'Требуется статус любителя'
                  : 'Откроется после прохождения бонусной игры'}
              </p>
            )}
            <button
              type="button"
              className="modal-primary btn btn--cta purchase-action"
              disabled={busy}
              onClick={() => (detail.owned || !detail.available ? setDetail(null) : buy(detail))}
            >
              {detail.owned ? 'Куплено' : !detail.available ? 'Понятно' : 'Купить'}
            </button>
          </div>
        </AccessibleModal>
      )}
      {purchase && (
        <ShopPurchaseModal
          title={'Купить «' + purchase.title + '»?'}
          copy="Товар останется у вас навсегда. Менять выбранную форму и домашнюю площадку можно бесплатно."
          coinPrice={purchase.coins}
          starPrice={purchase.starPrice}
          canBuyCoins={data.balances.coins >= purchase.coins}
          canBuyStars={data.balances.stars >= purchase.starPrice}
          isSaving={busy}
          error={error}
          onClose={() => {
            if (!busy) setPurchase(null);
          }}
          onConfirm={confirm}
        />
      )}
      {gate && (
        <AccessibleModal
          title="Покупка пока недоступна"
          copy={gate}
          onRequestClose={() => setGate(null)}
          headerAction={
            <button className="icon-btn" aria-label="Закрыть" onClick={() => setGate(null)}>
              <X size={15} />
            </button>
          }
        >
          <button className="modal-primary btn btn--cta" onClick={() => setGate(null)}>
            Понятно
          </button>
        </AccessibleModal>
      )}
    </section>
  );
}
