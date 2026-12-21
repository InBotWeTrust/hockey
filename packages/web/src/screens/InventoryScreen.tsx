import { AmateurPurchaseRequirement } from '../shop/AmateurPurchaseRequirement.js';
import { useOwnProfileSummary } from '../profile/useOwnProfileSummary.js';
import { LocalShopThemeSwitch } from '../shop/LocalShopThemeSwitch.js';
import { CosmeticsCatalog } from '../shop/CosmeticsCatalog.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { ShopCatalogHeading } from '../shop/ShopCatalogHeading.js';
import {SectionLoading} from '../components/SectionLoading.js';
import { CurrencyAmount } from '../shop/PurchaseAction.js';
import { SectionPanorama } from '../components/SectionPanorama.js';
import { ShopProductCard } from '../shop/ShopProductCard.js';
import { ShopPurchaseModal } from '../shop/ShopPurchaseModal.js';
import { VisitorShop } from '../bar/VisitorShop.js';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { triggerHaptic } from '../feedback/haptics.js';
import type { UseMutationResult } from '@tanstack/react-query';
import {
  ArrowLeft,
  CircleDollarSign,
  Gift,
  Landmark,
  RussianRuble,
  ShoppingBag,
  Sparkles,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { rewardColor, type RewardTone } from '../app/rewardColors.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import {
  fetchMyInventory,
  fetchInventoryTransactions,
  purchaseInventoryItem,
  type InventoryItem,
  type CareerOffer,
  type InventoryState,
  type InventoryTransaction,
  type InventoryTransactionAmount,
  type InventoryTransactionCurrency,
  type InventoryTransactionFilter,
} from '../api/inventory.js';
import { goalieSkates } from './careerLockerItems.js';
import { artworkForInventoryItem } from './inventoryArtwork.js';
import {
  parseShopCategory,
  SHOP_CATEGORY_META,
  SHOP_CATEGORY_ORDER,
  type ShopCategory,
} from './inventoryShopCategories.js';
import { formatInventoryResourceAmount } from './inventoryResourceLabels.js';
import { updateCachedProfileBalances } from '../app/queryClient.js';
import { preloadArtwork, shopArtworkUrls } from '../app/artworkCache.js';
import { useAuthStore } from '../auth/authStore.js';
import { ApiError } from '../api/apiFetch.js';
import {
  completePaymentAttempt,
  getOrCreatePaymentAttempt,
  rememberAttemptPayment,
} from '../api/paymentAttempts.js';
import {
  createCoinPayment,
  fetchCoinPackages,
  fetchCoinPaymentStatus,
  fetchReceiptEmail,
  redirectToPaymentConfirmation,
  type CoinPackage,
  type CoinPaymentStatus,
} from '../api/payments.js';

type ShopTab = 'goods' | 'bank' | 'history';
type ShopItem = InventoryItem | CareerOffer;

function shopArt(item: ShopItem) {
  if (item.kind === 'goalie_protection') return '/locker-room/career/goalie-pads.webp';
  if (item.kind === 'goalie_skates') return goalieSkates(item);
  return artworkForInventoryItem({ ...item, kind: item.kind });
}

function gradeColor(item: ShopItem) {
  return item.rarity === 'common' ? '#d89b5345' : item.rarity === 'rare' ? '#a4bcde66' : '#ffbe1859';
}

function shopItems(inventory: InventoryState | undefined, category: InventoryItem['kind'] | 'goalie'): ShopItem[] {
  if (inventory?.careerCatalog)
    return inventory.careerCatalog.filter(item => category === 'goalie' ? item.kind.startsWith('goalie_') : item.kind === category);
  return category === 'goalie' ? [] : uniqueShopItems(inventory?.items[category] ?? []);
}

type InventoryPurchaseInput = { item: ShopItem; currency: 'coins' | 'stars'; ownerId: string | undefined };
const inventoryStarPrice = (item: ShopItem) => item.starPrice ?? Math.ceil(item.currencyPrice / 25);
type HistoryFilter = InventoryTransactionFilter;

const HISTORY_FILTERS: Array<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'credit', label: 'Начисления' },
  { id: 'debit', label: 'Списания' },
  { id: 'ruble', label: 'Рубли' },
];

const PAYMENT_ID_STORAGE_KEY = 'hockey.bank.paymentId';

function isTerminalPaymentStatus(status: CoinPaymentStatus): boolean {
  return ['paid', 'canceled', 'failed', 'refunded'].includes(status);
}

function paymentMarkerLabel(marker: CoinPackage['marker']): string | null {
  if (marker === 'hit') return 'Хит';
  if (marker === 'top') return 'Топ';
  if (marker === 'premium') return 'Премиум';
  return null;
}

function numberText(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}

function rubText(value: number): string {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
  }).format(value);
}

function purchaseBundleLabel(item: ShopItem): string {
  if ('catalogVersion' in item) {
    if (item.kind === 'recovery') return '1 применение';
    if (item.kind === 'nutrition') return numberText(item.chargesPerPurchase / 60000) + ' мин питания';
    return formatInventoryResourceAmount(null, item.chargesPerPurchase, item.resourceUnit);
  }
  if (item.kind === 'recovery') {
    const minutes = item.effectRecoveryMinutes ?? 0;
    return minutes === 60 ? 'Снимает 1 час' : `Снимает ${minutes} минут`;
  }
  const count = item.chargesPerPurchase || item.chargesAvailable || 5;
  return formatInventoryResourceAmount(item.kind, count, item.resourceUnit);
}

function addedInventoryTitle(item: ShopItem): string {
  if (item.kind === 'recovery') return `${item.title} добавлен`;
  if (item.kind === 'skates' || item.kind === 'goalie_skates') return `${item.title} добавлены`;
  if (item.kind === 'nutrition') return `${item.title} добавлено`;
  return `${item.title} добавлена`;
}

function uniqueShopItems(items: InventoryItem[]): InventoryItem[] {
  const seen = new Set<string>();
  const result: InventoryItem[] = [];
  for (const item of items) {
    const key = `${item.kind}:${item.rarity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function formatTransactionTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function transactionDateKey(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

function transactionDateLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Без даты';
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function InventoryScreen(): JSX.Element {
  const ownerId = useAuthStore((state) => state.user?.id);
  const authLevel = useAuthStore((state) => state.user?.competitionLevel);
  const profile = useOwnProfileSummary();
  const level = profile.data?.competitionLevel ?? authLevel;
  const amateurAccess = level === 'amateur' || level === 'professional';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const isPaymentReturn = searchParams.get('payment') === 'return';
  const returnedPaymentId = isPaymentReturn
    ? window.sessionStorage.getItem(PAYMENT_ID_STORAGE_KEY)
    : null;
  const activeTab: ShopTab = isPaymentReturn || searchParams.get('tab') === 'bank' ? 'bank' : searchParams.get('tab') === 'history' ? 'history' : 'goods';
  const [detailsItem, setDetailsItem] = useState<ShopItem | null>(null);
  const [purchaseItem, setPurchaseItem] = useState<ShopItem | null>(null);
  const purchaseRequestIds = useRef<{ coins: string | null; stars: string | null }>({ coins: null, stars: null });
  const [purchaseNotice, setPurchaseNotice] = useState<{
    title: string;
    amount: string;
    imageUrl: string;
  } | null>(null);
  const [paymentRedirectError, setPaymentRedirectError] = useState<string | null>(null);
  const [returnedPaymentResult, setReturnedPaymentResult] = useState<CoinPaymentStatus | null>(
    null,
  );
  const paymentInFlightRef = useRef<string | null>(null);
  const [paymentPackageId, setPaymentPackageId] = useState<string | null>(null);
  const [receiptPackage, setReceiptPackage] = useState<CoinPackage | null>(null);
  const inventoryQuery = useQuery<InventoryState>({
    queryKey: ['inventory', 'me'],
    queryFn: fetchMyInventory,
  });
  const receiptEmailQuery = useQuery({
    queryKey: ['bank', 'receipt-email', ownerId],
    queryFn: fetchReceiptEmail,
    enabled: ownerId !== undefined,
  });
  const purchaseMutation = useMutation<InventoryState, Error, InventoryPurchaseInput>({
    mutationFn: ({ item, currency }) => {
      if (!amateurAccess) throw new Error('Требуется статус «Любитель»');
      const key = purchaseRequestIds.current[currency] ?? crypto.randomUUID();
      purchaseRequestIds.current[currency] = key;
      return purchaseInventoryItem('catalogVersion' in item ? item.id : item.itemId ?? item.id, {
        currency,
        idempotencyKey: key,
        ...('catalogVersion' in item ? {
          catalogVersion: item.catalogVersion,
          ...(currency === 'coins' ? { expectedPriceCoins: item.currencyPrice } : {}),
        } : {}),
        ...(currency === 'stars' ? { expectedPriceStars: inventoryStarPrice(item) } : {}),
      });
    },
    onSuccess: (inventory, { item, ownerId: purchaseOwnerId }) => {
      if (purchaseOwnerId !== useAuthStore.getState().user?.id) return;
      useCosmeticsStore.getState().invalidate(purchaseOwnerId);
      triggerHaptic('success');
      queryClient.setQueryData(['inventory', 'me'], inventory);
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'transactions'] });
      updateCachedProfileBalances(queryClient, {
        currencyBalance: inventory.balances.tokens,
        starBalance: inventory.balances.stars,
        ...(inventory.balances.experience === undefined
          ? {}
          : { experienceBalance: inventory.balances.experience }),
      });
      setPurchaseItem(null);
      setPurchaseNotice({
        title: addedInventoryTitle(item),
        amount: `+${purchaseBundleLabel(item)} в инвентарь`,
        imageUrl: shopArt(item),
      });
      window.setTimeout(() => setPurchaseNotice(null), 2800);
    },
    onError: (error, input) => {
      triggerHaptic('error');
      if (error instanceof ApiError && error.code === 'catalog_changed' && input.ownerId === useAuthStore.getState().user?.id) {
        setPurchaseItem(null);
        void queryClient.invalidateQueries({queryKey:['inventory','me']});
      }
    },
  });
  const paymentMutation = useMutation({
    mutationFn: ({
      packageId,
      attemptId,
      receiptEmail,
    }: {
      ownerId: string;
      packageId: string;
      attemptId: string;
      receiptEmail: string;
    }) => createCoinPayment(packageId, attemptId, receiptEmail),
    onSuccess: (payment, attempt) => {
      rememberAttemptPayment(
        attempt.ownerId,
        attempt.packageId,
        attempt.attemptId,
        payment.paymentId,
      );
      if (isTerminalPaymentStatus(payment.status)) {
        completePaymentAttempt(attempt.ownerId, payment.paymentId);
      }
      // A response belonging to a previous login must not redirect the new owner.
      if (useAuthStore.getState().user?.id !== attempt.ownerId) return;
      if (isTerminalPaymentStatus(payment.status)) {
        useCosmeticsStore.getState().invalidate(ownerId);
        setReturnedPaymentResult(payment.status);
        void queryClient.invalidateQueries({ queryKey: ['profile'] });
        void queryClient.invalidateQueries({ queryKey: ['inventory', 'me'] });
        void queryClient.invalidateQueries({ queryKey: ['inventory', 'transactions'] });
        return;
      }
      if (
        payment.confirmationUrl === null ||
        !redirectToPaymentConfirmation(payment.confirmationUrl)
      ) {
        setPaymentRedirectError('Не удалось перейти к оплате. Попробуйте ещё раз.');
        return;
      }
      window.sessionStorage.setItem(PAYMENT_ID_STORAGE_KEY, payment.paymentId);
    },
    onSettled: () => {
      paymentInFlightRef.current = null;
      setPaymentPackageId(null);
    },
  });
  const paymentStatusQuery = useQuery({
    queryKey: ['bank', 'payments', ownerId, returnedPaymentId],
    queryFn: () => fetchCoinPaymentStatus(returnedPaymentId!),
    enabled: returnedPaymentId !== null,
    refetchInterval: (query) =>
      query.state.data && isTerminalPaymentStatus(query.state.data.status) ? false : 2_000,
  });

  const inventory = inventoryQuery.data;
  const tokens = inventory?.balances.tokens ?? 0;
  const department = parseShopCategory(searchParams.get('category')) ?? 'stick';
  const selectedCategory = activeTab !== 'goods' ? null :
    department === 'goalie' && !inventory?.careerCatalog ? 'stick' : department;
  useEffect(() => {
    if (inventory === undefined || activeTab !== 'goods') return;
    return preloadArtwork(shopArtworkUrls(inventory, selectedCategory));
  }, [activeTab, inventory, selectedCategory]);
  useEffect(() => {
    if (
      paymentStatusQuery.data === undefined ||
      !isTerminalPaymentStatus(paymentStatusQuery.data.status)
    ) {
      return;
    }
    useCosmeticsStore.getState().invalidate(ownerId);
    setReturnedPaymentResult(paymentStatusQuery.data.status);
    if (ownerId && returnedPaymentId) {
      try {
        completePaymentAttempt(ownerId, returnedPaymentId);
      } catch {
        // Retaining the old identity is safe; never replace it on storage errors.
      }
    }
    window.sessionStorage.removeItem(PAYMENT_ID_STORAGE_KEY);
    const next = new URLSearchParams(searchParams);
    next.delete('payment');
    next.set('tab', 'bank');
    setSearchParams(next, { replace: true });
    void queryClient.invalidateQueries({ queryKey: ['profile'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'me'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'transactions'] });
  }, [
    paymentStatusQuery.data?.status,
    ownerId,
    returnedPaymentId,
    queryClient,
    searchParams,
    setSearchParams,
  ]);
  const hasSelectedCategoryItems =
    selectedCategory !== null && (selectedCategory === 'bar' || selectedCategory === 'uniform' || selectedCategory === 'arena' || shopItems(inventory, selectedCategory).length > 0);
  const bankScene = activeTab !== 'goods';
  const scenePages = bankScene ? [
    {id:'bank',label:'Банк',image:'/section-panoramas/bank-0.webp'},
    {id:'history',label:'История',image:'/section-panoramas/bank-1.webp'},
  ] : SHOP_CATEGORY_ORDER.filter(category => category !== 'goalie' || inventory?.careerCatalog).map((category,index)=>({id:category,position:category === 'goalie' ? 1 : Math.min(index,4),label:SHOP_CATEGORY_META[category].title,image:index<5?`/section-panoramas/shop-${index}.webp`:SHOP_CATEGORY_META[category].artworkUrl}));
  const selectScenePage = (id:string):void => {
    const next=new URLSearchParams(searchParams);
    if(bankScene){next.set('tab',id);next.delete('category');}
    else {next.delete('tab');next.set('category',id);}
    setSearchParams(next,{replace:true});
  };

  const openPurchase = (item: ShopItem): void => {
    if (!amateurAccess) { setDetailsItem(item); return; }
    purchaseMutation.reset();
    purchaseRequestIds.current = { coins: null, stars: null };
    setDetailsItem(null);
    setPurchaseItem(item);
  };
  const startPayment = (pack: CoinPackage, receiptEmail: string): void => {
    if (paymentInFlightRef.current !== null || !ownerId) return;
    let attemptId: string;
    try {
      attemptId = getOrCreatePaymentAttempt(ownerId, pack.id);
    } catch {
      setPaymentRedirectError(
        'Не удалось сохранить попытку оплаты. Проверьте доступ к хранилищу браузера или обратитесь в поддержку.',
      );
      return;
    }
    paymentInFlightRef.current = pack.id;
    setPaymentPackageId(pack.id);
    setPaymentRedirectError(null);
    setReturnedPaymentResult(null);
    paymentMutation.reset();
    setReceiptPackage(null);
    queryClient.setQueryData(['bank', 'receipt-email', ownerId], { receiptEmail });
    paymentMutation.mutate({ ownerId, packageId: pack.id, attemptId, receiptEmail });
  };

  return (
    <SectionPanorama
      columns={bankScene?2:5} label={bankScene?'Банк':'Магазин'} pages={scenePages} selected={bankScene?activeTab:selectedCategory!}
      onSelect={selectScenePage} panorama={`/section-panoramas/${bankScene?'bank':'shop'}-v1.webp`}
      storageKey={`section-scroll:${ownerId??'guest'}:${bankScene?'bank':'shop'}`}
      disabled={detailsItem!==null||purchaseItem!==null||receiptPackage!==null}
      overlays={<>
      {detailsItem !== null && (
        <InventoryItemModal
          item={detailsItem}
          amateurAccess={amateurAccess}
          canBuy={tokens >= detailsItem.currencyPrice || (inventory?.balances.stars ?? 0) >= inventoryStarPrice(detailsItem)}
          isBuying={purchaseMutation.isPending && purchaseMutation.variables?.item.id === detailsItem.id}
          error={purchaseMutation.isError ? purchaseMutation.error.message : null}
          onClose={() => {
            purchaseMutation.reset();
            setDetailsItem(null);
          }}
          onBuy={() => openPurchase(detailsItem)}
        />
      )}

      {purchaseItem !== null && (
        <PurchaseConfirmModal
          item={purchaseItem}
          canBuyCoins={tokens >= purchaseItem.currencyPrice}
          canBuyStars={(inventory?.balances.stars ?? 0) >= inventoryStarPrice(purchaseItem)}
          isSaving={purchaseMutation.isPending}
          error={purchaseMutation.isError ? purchaseMutation.error.message : null}
          onClose={() => {
            purchaseMutation.reset();
            setPurchaseItem(null);
          }}
          onConfirm={(currency) => purchaseMutation.mutate({ item: purchaseItem, currency, ownerId })}
        />
      )}

      {receiptPackage !== null && (
        <ReceiptEmailModal
          pack={receiptPackage}
          initialEmail={receiptEmailQuery.data?.receiptEmail ?? ''}
          onClose={() => setReceiptPackage(null)}
          onConfirm={(receiptEmail) => startPayment(receiptPackage, receiptEmail)}
        />
      )}

      {purchaseNotice && (
        <div role="status" aria-live="polite" className="inventory-purchase-toast">
          <img
            className="inventory-purchase-toast__artwork"
            src={purchaseNotice.imageUrl}
            alt={purchaseNotice.title.replace(/ (добавлен|добавлена|добавлены|добавлено)$/, '')}
          />
          <div className="inventory-purchase-toast__content">
            <span className="inventory-purchase-toast__status">Покупка добавлена</span>
            <strong>{purchaseNotice.title}</strong>
            <span className="inventory-purchase-toast__amount">{purchaseNotice.amount}</span>
          </div>
        </div>
      )}
      </>}
    >
      <section
        style={{
          width: '100%',
          maxWidth: 760,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {import.meta.env.DEV && <LocalShopThemeSwitch />}
        <div
          className={`inventory-shop-header${selectedCategory === null ? '' : ' inventory-shop-header--category'}`}
        >
          <button
            type="button"
            className="icon-btn icon-btn--page-back"
            onClick={() => navigate('/sections')}
            aria-label="Назад" title="Назад"
            style={{
              width: 40,
              height: 40,
              minWidth: 40,
              minHeight: 40,
              borderRadius: 999,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={16} />
          </button>
          <h1
            className="screen-title-on-arena"
            style={{ margin: 0, minWidth: 0, fontSize: 24, fontWeight: 800 }}
          >
            {bankScene ? activeTab === 'history' ? 'История' : 'Банк' : SHOP_CATEGORY_META[selectedCategory!].title}
          </h1>
        </div>


        {(isPaymentReturn || returnedPaymentResult !== null) && (
          <PaymentReturnNotice
            missingPaymentId={
              isPaymentReturn && returnedPaymentResult === null && returnedPaymentId === null
            }
            isLoading={
              isPaymentReturn && returnedPaymentResult === null && paymentStatusQuery.isLoading
            }
            isError={
              isPaymentReturn && returnedPaymentResult === null && paymentStatusQuery.isError
            }
            status={returnedPaymentResult ?? paymentStatusQuery.data?.status}
          />
        )}

        {purchaseMutation.error instanceof ApiError && purchaseMutation.error.code === 'catalog_changed' &&
          <p role="alert" className="glass modal-copy" style={{padding:12,borderRadius:16,margin:0}}>Условия покупки изменились. Проверь цену и выбери товар ещё раз.</p>}
        {inventoryQuery.isLoading ? (
          <SectionLoading />
        ) : activeTab === 'goods' && selectedCategory === 'bar' ? (
          <VisitorShop balance={<ShopBalanceBar tokens={tokens} stars={inventory?.balances.stars ?? 0} />} />
        ) : activeTab === 'goods' && (selectedCategory === 'uniform' || selectedCategory === 'arena') ? (
          <CosmeticsCatalog kind={selectedCategory} balance={<ShopBalanceBar tokens={tokens} stars={inventory?.balances.stars ?? 0} />} />
        ) : activeTab === 'goods' && selectedCategory !== null && !hasSelectedCategoryItems ? (
          <div>
            <ShopCatalogHeading
              label={selectedCategory === 'nutrition' ? 'Продукты' : selectedCategory === 'recovery' ? 'Наборы' : 'Модели'}
              count={0}
              balance={<ShopBalanceBar tokens={tokens} stars={inventory?.balances.stars ?? 0} />}
            />
            <InventoryEmptyState category />
          </div>
        ) : activeTab === 'goods' && selectedCategory !== null && selectedCategory !== 'bar' && selectedCategory !== 'uniform' && selectedCategory !== 'arena' ? (
          <GoodsCategoryCatalog
            category={selectedCategory}
            amateurAccess={amateurAccess}
            inventory={inventory}
          tokens={tokens}
          stars={inventory?.balances.stars ?? 0}
            purchaseMutation={purchaseMutation}
            onDetails={setDetailsItem}
            onBuy={openPurchase}
          />
        ) : activeTab === 'bank' ? (
          <BankTab
            balance={<ShopBalanceBar tokens={tokens} stars={inventory?.balances.stars ?? 0} />}
            activePackageId={paymentPackageId}
            error={
              paymentRedirectError ??
              (paymentMutation.isError
                ? paymentMutation.error instanceof ApiError
                  ? paymentMutation.error.message
                  : 'Не удалось получить ответ об оплате. Повторное нажатие продолжит ту же оплату.'
                : null)
            }
            onPurchase={setReceiptPackage}
          />
        ) : (
          <TransactionHistorySection balance={<ShopBalanceBar tokens={tokens} stars={inventory?.balances.stars ?? 0} />} />
        )}
      </section>

    </SectionPanorama>
  );
}

function GoodsCategoryCatalog({
  category,
  amateurAccess,
  inventory,
  tokens,
  stars,
  purchaseMutation,
  onDetails,
  onBuy,
}: {
  category: Exclude<ShopCategory, 'bar' | 'uniform' | 'arena'>;
  amateurAccess: boolean;
  inventory: InventoryState | undefined;
  tokens: number;
  stars: number;
  purchaseMutation: UseMutationResult<InventoryState, Error, InventoryPurchaseInput>;
  onDetails: (item: ShopItem) => void;
  onBuy: (item: ShopItem) => void;
}): JSX.Element {
  const meta = SHOP_CATEGORY_META[category];
  const items = shopItems(inventory,category);

  return (
    <section className="inventory-category-catalog" aria-label={meta.title}>
      <ShopCatalogHeading
        label={category === 'nutrition' ? 'Продукты' : category === 'recovery' ? 'Наборы' : 'Модели'}
        count={items.length}
        balance={<ShopBalanceBar tokens={tokens} stars={stars} />}
      />
      <div
        className="inventory-shop-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 8,
        }}
      >
        {items.map((item) => {
          const canBuy = tokens >= item.currencyPrice || stars >= inventoryStarPrice(item);
          return (
            <InventoryProductCard
              key={item.id}
              item={item}
              canBuy={canBuy}
              amateurAccess={amateurAccess}
              coinAffordable={tokens >= item.currencyPrice}
              isBuying={purchaseMutation.isPending && purchaseMutation.variables?.item.id === item.id}
              onDetails={() => onDetails(item)}
              onBuy={() => onBuy(item)}
            />
          );
        })}
      </div>
    </section>
  );
}

function BankTab({
  balance,
  activePackageId,
  error,
  onPurchase,
}: {
  balance: ReactNode;
  activePackageId: string | null;
  error: string | null;
  onPurchase: (pack: CoinPackage) => void;
}): JSX.Element {
  const packagesQuery = useQuery({
    queryKey: ['bank', 'packages'],
    queryFn: fetchCoinPackages,
  });

  return (
    <section aria-label="Банк" style={{ display: 'grid', gap: 8 }}>
      <ShopCatalogHeading label="Банк" balance={balance} />
      {packagesQuery.isLoading ? (
        <SectionLoading />
      ) : null}
      {packagesQuery.isError ? (
        <div className="inventory-history-empty" role="alert">
          Не удалось загрузить пакеты. Попробуйте ещё раз.
        </div>
      ) : null}
      {error !== null ? (
        <div className="inventory-history-empty" role="alert">
          {error}
        </div>
      ) : null}
      {packagesQuery.data ? (
        <div className="inventory-bank-grid">
          {packagesQuery.data.packages.map((pack) => (
            <BankPackageCard
              key={pack.id}
              pack={pack}
              isBuying={activePackageId === pack.id}
              onPurchase={() => onPurchase(pack)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function BankPackageCard({
  pack,
  isBuying,
  onPurchase,
}: {
  pack: CoinPackage;
  isBuying: boolean;
  onPurchase: () => void;
}): JSX.Element {
  const marker = paymentMarkerLabel(pack.marker);
  return (
    <article
      className="glass inventory-bank-card"
      style={{
        minWidth: 0,
        minHeight: 104,
        padding: 10,
        borderRadius: 22,
        display: 'grid',
        gridTemplateColumns: '52px minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 10,
        overflow: 'hidden',
      }}
    >
      <div className="inventory-bank-card__icon" aria-hidden="true">
        <CircleDollarSign size={24} strokeWidth={2.35} />
        {marker !== null ? (
          <span
            className={`inventory-bank-card__marker${pack.marker === 'premium' ? ' inventory-bank-card__marker--premium' : ''}`}
          >
            {marker}
          </span>
        ) : null}
      </div>
      <div className="inventory-bank-card__copy">
        <h2
          style={{
            margin: 0,
            color: 'var(--ink)',
            fontSize: 13,
            fontWeight: 950,
            lineHeight: 1.1,
          }}
        >
          {pack.title}
        </h2>
        <div style={{ color: rewardColor('coin'), fontSize: 19, fontWeight: 950, lineHeight: 1 }}>
          {numberText(pack.coinAmount)} монет
        </div>
        <div className="inventory-bank-card__meta">
          <span className="inventory-bank-card__note">{pack.description}</span>
          {pack.badgeText ? (
            <span className="inventory-bank-card__bonus">{pack.badgeText}</span>
          ) : null}
        </div>
      </div>
      <div className="inventory-bank-card__action">
        <strong>{rubText(pack.priceRub)}</strong>
        <button
          type="button"
          className="btn btn--cta"
          disabled={isBuying}
          onClick={onPurchase}
          aria-label={`Купить ${numberText(pack.coinAmount)} монет за ${rubText(pack.priceRub)}`}
        >
          {isBuying ? 'Переходим…' : 'Купить'}
        </button>
      </div>
    </article>
  );
}

function PaymentReturnNotice({
  missingPaymentId,
  isLoading,
  isError,
  status,
}: {
  missingPaymentId: boolean;
  isLoading: boolean;
  isError: boolean;
  status: CoinPaymentStatus | undefined;
}): JSX.Element {
  let copy = 'Проверяем статус оплаты…';
  let role: 'status' | 'alert' = 'status';

  if (missingPaymentId) {
    copy = 'Не удалось определить платёж для проверки.';
    role = 'alert';
  } else if (isError) {
    copy = 'Не удалось проверить статус оплаты. Обновите страницу и попробуйте ещё раз.';
    role = 'alert';
  } else if (!isLoading && status === 'pending') {
    copy = 'Платёж ожидает подтверждения. Монеты будут зачислены после оплаты.';
  } else if (!isLoading && status === 'paid') {
    copy = 'Оплата подтверждена. Монеты зачислены.';
  } else if (!isLoading && status === 'canceled') {
    copy = 'Оплата отменена. Монеты не зачислены.';
    role = 'alert';
  } else if (!isLoading && (status === 'failed' || status === 'refunded')) {
    copy = 'Оплата не завершена. Монеты не зачислены.';
    role = 'alert';
  }

  return (
    <div className="glass" role={role} style={{ borderRadius: 18, padding: '12px 14px' }}>
      {copy}
    </div>
  );
}

function ShopBalanceBar({ tokens, stars }: { tokens: number; stars: number }): JSX.Element {
  return (
    <div
      className="glass inventory-shop-balance"
      style={{
        width: 'fit-content',
        maxWidth: '100%',
        borderRadius: 999,
        padding: '9px 12px',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 14,
        justifySelf: 'end',
      }}
    >
      <BalanceChip
        label="Монеты"
        value={tokens}
        icon={<CircleDollarSign size={15} strokeWidth={2.45} />}
        tone="coin"
      />
      <BalanceChip
        label="Звёзды"
        value={stars}
        icon={<Star size={15} strokeWidth={2.45} fill="currentColor" />}
        tone="star"
      />
    </div>
  );
}

function BalanceChip({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: JSX.Element;
  tone: RewardTone;
}): JSX.Element {
  return (
    <span
      aria-label={`${label}: ${numberText(value)}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        color: rewardColor(tone),
        fontSize: 13,
        fontWeight: 950,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </span>
      <span>{numberText(value)}</span>
    </span>
  );
}

function InventoryProductCard({
  item,
  amateurAccess,
  canBuy,
  coinAffordable,
  isBuying,
  onDetails,
  onBuy,
}: {
  item: ShopItem;
  amateurAccess: boolean;
  canBuy: boolean;
  coinAffordable: boolean;
  isBuying: boolean;
  onDetails: () => void;
  onBuy: () => void;
}): JSX.Element {
  return <ShopProductCard {...('catalogVersion' in item ? {gradeColor:gradeColor(item)} : {})} title={item.title} artworkUrl={shopArt(item)} description={purchaseBundleLabel(item)} coinPrice={item.currencyPrice} starPrice={inventoryStarPrice(item)} canBuy={amateurAccess ? canBuy : true} coinAffordable={coinAffordable} isBuying={isBuying} onDetails={onDetails} onBuy={amateurAccess ? onBuy : onDetails} {...(!amateurAccess ? {actionLabel:'Подробнее',actionAriaLabel:'Подробнее: '+item.title} : {})}/>;
}

function InventoryEmptyState({ category = false }: { category?: boolean }): JSX.Element {
  return (
    <section
      aria-label={category ? 'Пустой раздел магазина' : 'Пустой магазин'}
      className="glass"
      style={{
        borderRadius: 26,
        padding: '22px 18px',
        minHeight: 180,
        display: 'grid',
        alignContent: 'center',
        justifyItems: 'center',
        gap: 8,
        textAlign: 'center',
      }}
    >
      <h2 style={{ margin: 0, color: 'var(--ink)', fontSize: 18, fontWeight: 950 }}>
        {category ? 'В разделе пока нет товаров' : 'Товары скоро появятся'}
      </h2>
      <p
        style={{ margin: 0, color: 'var(--muted)', fontSize: 13, fontWeight: 750, lineHeight: 1.4 }}
      >
        {category
          ? 'Загляните позже или выберите другой раздел магазина.'
          : 'Загляните позже — мы пополняем ассортимент магазина.'}
      </p>
    </section>
  );
}

function InventoryItemModal({
  item,
  amateurAccess,
  canBuy,
  isBuying,
  error,
  onClose,
  onBuy,
}: {
  item: ShopItem;
  amateurAccess: boolean;
  canBuy: boolean;
  isBuying: boolean;
  error: string | null;
  onClose: () => void;
  onBuy: () => void;
}): JSX.Element {
  return (
    <AccessibleModal
      title={item.title}
      onRequestClose={onClose}
      closeBlocked={isBuying}
      cardClassName="inventory-item-modal-card"
      backdropStyle={{ zIndex: 420 }}
      cardStyle={{
        width: 'min(430px, calc(100vw - 28px))',
        maxHeight: 'calc(100dvh - 48px - var(--app-safe-top) - var(--app-safe-bottom))',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
      }}
      headerAction={
        <button
          type="button"
          className="icon-btn"
          aria-label="Закрыть"
          disabled={isBuying}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      }
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div
          style={{
            width: '100%',
            height: 'var(--inventory-item-art-height, auto)',
            ...('catalogVersion' in item ? {background:gradeColor(item),padding:10,boxSizing:'border-box'} : {}),
            aspectRatio: '1 / 1',
            borderRadius: 22,
            overflow: 'hidden',
            border: '1px solid rgba(255,255,255,0.78)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.78), 0 10px 18px rgba(15,23,42,0.1)',
          }}
        >
          <img
            src={shopArt(item)}
            alt=""
            style={{ width: '100%', height: '100%', display: 'block', objectFit: 'catalogVersion' in item ? 'contain' : 'cover', borderRadius:14 }}
          />
        </div>

        <div className="glass" style={{ borderRadius: 18, padding: 14, display: 'grid', gap: 9 }}>
          {'catalogVersion' in item && item.kind !== 'recovery' &&
            <DetailRow label="Класс" value={item.rarity === 'common' ? 'Обычный' : item.rarity === 'rare' ? 'Улучшенный' : 'Элитный'} />}
          <DetailRow label="Цена" value={<PurchasePrice item={item} />} />
          <DetailRow label="Ресурс" value={purchaseBundleLabel(item)} />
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
          {item.description}
        </p>

        {!amateurAccess && <AmateurPurchaseRequirement />}
        {error !== null && (
          <div role="alert" style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 800 }}>
            {error}
          </div>
        )}

        <button
          type="button"
          className="modal-primary btn btn--cta purchase-action"
          disabled={amateurAccess && (!canBuy || isBuying)}
          onClick={amateurAccess ? onBuy : onClose}
        >
          {!amateurAccess ? 'Понятно' : isBuying ? 'Покупка...' : canBuy ? 'Купить' : 'Не хватает средств'}
        </button>
      </div>
    </AccessibleModal>
  );
}

function PurchaseConfirmModal({
  item,
  canBuyCoins,
  canBuyStars,
  isSaving,
  error,
  onClose,
  onConfirm,
}: {
  item: ShopItem;
  canBuyCoins: boolean;
  canBuyStars: boolean;
  isSaving: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (currency: 'coins' | 'stars') => void;
}): JSX.Element {
  return <ShopPurchaseModal title={`Купить ${item.kind === 'stick' ? 'клюшку ' : item.kind === 'skates' ? 'коньки ' : ''}«${item.title}»?`} copy={`В инвентарь добавится ${purchaseBundleLabel(item)}.`} coinPrice={item.currencyPrice} starPrice={inventoryStarPrice(item)} canBuyCoins={canBuyCoins} canBuyStars={canBuyStars} isSaving={isSaving} error={error} onClose={onClose} onConfirm={onConfirm}/>;
}

function ReceiptEmailModal({
  pack,
  initialEmail,
  onClose,
  onConfirm,
}: {
  pack: CoinPackage;
  initialEmail: string;
  onClose: () => void;
  onConfirm: (receiptEmail: string) => void;
}): JSX.Element {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (email === '' && initialEmail !== '') setEmail(initialEmail);
  }, [email, initialEmail]);

  const submit = (): void => {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Введите корректный email');
      return;
    }
    onConfirm(normalizedEmail);
  };

  return (
    <AccessibleModal
      title={
        <>
          Введите почту для
          <br />
          получения чека
        </>
      }
      onRequestClose={onClose}
      initialFocusRef={inputRef}
      backdropStyle={{ zIndex: 440 }}
      cardStyle={{ width: 'min(390px, calc(100vw - 28px))' }}
      headerAction={
        <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
          <X size={16} />
        </button>
      }
    >
      <form
        noValidate
        style={{ display: 'grid', gap: 14 }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label style={{ display: 'grid', gap: 7, color: 'var(--text)' }}>
          <span className="section-label" style={{ padding: 0 }}>
            Электронная почта
          </span>
          <input
            ref={inputRef}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            maxLength={254}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : 'receipt-email-error'}
            onChange={(event) => {
              setEmail(event.target.value);
              if (error !== null) setError(null);
            }}
            style={{
              width: '100%',
              minHeight: 46,
              borderRadius: 14,
              border: `1px solid ${error === null ? 'var(--border)' : 'var(--red-deep)'}`,
              background: 'var(--liquid-inset-bg)',
              padding: '0 14px',
              color: 'var(--text)',
              font: 'inherit',
              boxSizing: 'border-box',
            }}
          />
        </label>
        {error !== null && (
          <div
            id="receipt-email-error"
            role="alert"
            style={{ color: 'var(--red-deep)', fontSize: 13, fontWeight: 800 }}
          >
            {error}
          </div>
        )}
        <div
          className="receipt-payment-summary"
          aria-label={`${numberText(pack.coinAmount)} монет за ${numberText(pack.priceRub)} рублей`}
        >
          <span className="receipt-payment-summary__coins">
            <CurrencyAmount amount={pack.coinAmount} currency="coins"/>
          </span>
          <span className="receipt-payment-summary__separator">·</span>
          <span className="receipt-payment-summary__rubles">{rubText(pack.priceRub)}</span>
        </div>
        <div className="modal-actions receipt-payment-actions">
          <button type="submit" className="modal-primary btn btn--cta purchase-action">
            Перейти к оплате
          </button>
        </div>
      </form>
    </AccessibleModal>
  );
}

function TransactionHistorySection({ balance }: { balance: ReactNode }): JSX.Element {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const history = useInfiniteQuery({
    queryKey: ['inventory', 'transactions', filter],
    queryFn: ({ pageParam }) => fetchInventoryTransactions(filter, pageParam, 20),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const transactions = history.data?.pages.flatMap((page) => page.transactions) ?? [];
  const groups = transactions.reduce<
    Array<{ key: string; label: string; entries: InventoryTransaction[] }>
  >((result, entry) => {
    const key = transactionDateKey(entry.createdAt);
    const current = result[result.length - 1];
    if (current?.key === key) {
      current.entries.push(entry);
    } else {
      result.push({ key, label: transactionDateLabel(entry.createdAt), entries: [entry] });
    }
    return result;
  }, []);

  return (
    <section aria-label="История транзакций" style={{ display: 'grid', gap: 8 }}>
      <ShopCatalogHeading label="История" balance={balance} />
      <div className="inventory-history-filters">
        <SegmentedTabs
          items={HISTORY_FILTERS}
          activeTab={filter}
          ariaLabel="Фильтр истории"
          onChange={setFilter}
        />
      </div>
      {groups.length > 0 ? (
        <div className="inventory-history-groups">
          {groups.map((group) => (
            <section key={group.key} className="inventory-history-group">
              <h3 className="section-label">{group.label}</h3>
              <div
                className="inventory-history-list"
                role="list"
                aria-label={`Операции за ${group.label}`}
              >
                {group.entries.map((entry) => (
                  <article key={entry.id} className="glass inventory-history-row" role="listitem">
                    <div
                      className={`inventory-history-row__icon inventory-history-row__icon--${entry.category}`}
                      aria-hidden="true"
                    >
                      {transactionCategoryIcon(entry)}
                    </div>
                    <div className="inventory-history-row__copy">
                      <strong>{entry.title}</strong>
                      <span>
                        {formatTransactionTime(entry.createdAt)} · {transactionSubtitleText(entry)}
                      </span>
                    </div>
                    <div className="inventory-history-row__amounts">
                      {entry.amounts.map((amount) => (
                        <TransactionAmountBadge
                          key={`${entry.id}-${amount.currency}`}
                          amount={amount}
                        />
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
      {history.isLoading ? (
        <div className="inventory-history-empty">Загружаем операции…</div>
      ) : null}
      {history.isError ? (
        <div className="inventory-history-empty" role="alert">
          Не удалось загрузить историю.
        </div>
      ) : null}
      {!history.isLoading && !history.isError && groups.length === 0 ? (
        <div className="inventory-history-empty">Операций пока нет.</div>
      ) : null}
      {history.hasNextPage ? (
        <button
          type="button"
          className="btn btn--ghost inventory-history-load-more"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Загружаем…' : 'Загрузить ещё'}
        </button>
      ) : null}
    </section>
  );
}

function transactionSubtitleText(entry: InventoryTransaction): string {
  const parts = entry.subtitle.split(' · ').filter(Boolean);
  return (parts.length > 1 ? parts.slice(1) : parts).join(' · ');
}

function transactionCategoryIcon(entry: InventoryTransaction): JSX.Element {
  if (entry.category === 'reward') return <Gift size={18} strokeWidth={2.35} />;
  if (entry.category === 'inventory') return <ShoppingBag size={18} strokeWidth={2.35} />;
  if (entry.category === 'bank') return <Landmark size={18} strokeWidth={2.35} />;
  return <Sparkles size={18} strokeWidth={2.35} />;
}

function transactionAmountColor(amount: InventoryTransactionAmount): string {
  if (amount.value < 0) return 'var(--red-deep)';
  if (amount.currency === 'coin') return rewardColor('coin');
  if (amount.currency === 'star') return rewardColor('star');
  if (amount.currency === 'experience') return rewardColor('experience');
  return 'var(--ink)';
}

function transactionAmountIcon(currency: InventoryTransactionCurrency): JSX.Element {
  if (currency === 'coin') return <CircleDollarSign size={13} strokeWidth={2.55} />;
  if (currency === 'star') return <Star size={13} strokeWidth={2.55} fill="currentColor" />;
  if (currency === 'experience') return <TrendingUp size={13} strokeWidth={2.35} />;
  return <RussianRuble size={13} strokeWidth={2.55} />;
}

function transactionAmountLabel(amount: InventoryTransactionAmount): string {
  const action = amount.value > 0 ? 'Начисление' : amount.value < 0 ? 'Списание' : 'Операция';
  const abs = Math.abs(amount.value);
  if (amount.currency === 'coin') return `${action} монет: ${numberText(abs)}`;
  if (amount.currency === 'star') return `${action} звёзд: ${numberText(abs)}`;
  if (amount.currency === 'experience') return `${action} опыта: ${numberText(abs)}`;
  return `${action} рублей: ${numberText(abs)} ₽`;
}

function transactionAmountText(amount: InventoryTransactionAmount): string {
  const prefix = amount.value > 0 ? '+' : amount.value < 0 ? '-' : '';
  const abs = Math.abs(amount.value);
  if (amount.currency === 'ruble') return `${prefix}${numberText(abs)} ₽`;
  return `${prefix}${numberText(abs)}`;
}

function TransactionAmountBadge({ amount }: { amount: InventoryTransactionAmount }): JSX.Element {
  const color = transactionAmountColor(amount);
  return (
    <span
      aria-label={transactionAmountLabel(amount)}
      style={{
        minHeight: 18,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 4,
        color,
        fontSize: 12,
        fontWeight: 950,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden="true" style={{ display: 'inline-flex', color }}>
        {transactionAmountIcon(amount.currency)}
      </span>
      <span>{transactionAmountText(amount)}</span>
    </span>
  );
}

function PurchasePrice({ item }: { item: ShopItem }): JSX.Element {
  return (
    <span aria-label={`${numberText(item.currencyPrice)} монет или ${numberText(inventoryStarPrice(item))} звёзд`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
      <span style={{ color: rewardColor('coin'), display: 'inline-flex', alignItems: 'center', gap: 3 }}>
        <CircleDollarSign size={14} fill="none" stroke="currentColor" aria-hidden="true" />
        {numberText(item.currencyPrice)}
      </span>
      <span style={{ color: 'var(--muted)' }}>или</span>
      <span style={{ color: rewardColor('star'), display: 'inline-flex', alignItems: 'center', gap: 3 }}>
        <Star size={13} fill="currentColor" aria-hidden="true" />
        {numberText(inventoryStarPrice(item))}
      </span>
    </span>
  );
}

function DetailRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: RewardTone;
}): JSX.Element {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <span style={{ color: 'var(--muted)', fontSize: 12, fontWeight: 800 }}>{label}</span>
      <span
        style={{
          color: tone ? rewardColor(tone) : 'var(--ink)',
          fontSize: 12,
          fontWeight: 900,
          textAlign: 'right',
        }}
      >
        {value}
      </span>
    </div>
  );
}
