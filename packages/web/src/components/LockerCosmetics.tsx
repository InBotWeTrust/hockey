import { sound } from '../audio/world.js';
import { DuelEquipmentSelectionRadio } from './duel/DuelLockerTab.js';
import './locker-cosmetics.css';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, X } from 'lucide-react';
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { selectCosmetic, type CosmeticKind } from '../api/cosmetics.js';
import { AccessibleModal } from './AccessibleModal.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';

const defaults = {
  uniform: { title: 'Исходная форма', cover: cosmeticArtworkUrl('/shop/cosmetics/uniforms/default/locker.webp') },
  arena: { title: 'Стандартный стадион', cover: '/sprites/amateur-central-full-6b9cc1c314c7.webp' },
};

/** Permanent appearance choices share ownership with the shop, without purchasing here. */
export interface LockerCosmeticsControls { open: (kind: CosmeticKind) => void; }
export function LockerCosmetics({ controlsRef, hideControls = false }: {
  controlsRef?: Ref<LockerCosmeticsControls>;
  hideControls?: boolean;
}): JSX.Element {
  const owner = useAuthStore((state) => state.user?.id);
  const data = useCosmeticsStore((state) => (state.ownerId === owner ? state.data : null));
  const loadError = useCosmeticsStore((state) => (state.ownerId === owner ? state.error : null));
  const [kind, setKind] = useState<CosmeticKind | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false),
    mounted = useRef(true);
  const query = useQueryClient();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setKind(null);
    setError(null);
    if (owner) void useCosmeticsStore.getState().load(owner);
  }, [owner]);
  const selected = (type: CosmeticKind) =>
    type === 'uniform' ? data?.selectedUniformId : data?.selectedArenaId;
  function open(type: CosmeticKind) {
    if (!data) return;
    setDraft(selected(type) ?? null);
    setError(null);
    setKind(type);
  }
  useImperativeHandle(controlsRef, () => ({ open }));
  async function save() {
    if (!kind || !owner || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await selectCosmetic(kind, draft);
  if (kind==='uniform') sound('clothes');
      if (useAuthStore.getState().user?.id !== owner) return;
      useCosmeticsStore.getState().accept(owner, result);
      void query.invalidateQueries({ queryKey: ['home-arenas'] });
      void query.invalidateQueries({ queryKey: ['profile'] });
      if (mounted.current) setKind(null);
    } catch (cause) {
      if (mounted.current && useAuthStore.getState().user?.id === owner)
        setError(cause instanceof Error ? cause.message : 'Не удалось сохранить выбор.');
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  if (!data)
    return (
      <section aria-label="Форма и площадка">
        <p role={loadError ? 'alert' : 'status'}>{loadError ?? 'Загружаем форму и площадки…'}</p>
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
  const levelDefaults = data.amateur ? defaults : { ...defaults, arena: { title: 'Двор', cover: '/sprites/training-court.webp' } };
  const options = kind
    ? [
        { id: null, ...levelDefaults[kind] },
        ...data.products.filter((item) => item.kind === kind && item.owned),
      ]
    : [];
  return (
    <>
      {!hideControls && <section className="duel-section" aria-label="Форма и площадка">
        <div className="duel-locker-kind-list">
          {(['uniform', 'arena'] as const).map((type) => {
            const item =
              data.products.find((product) => product.id === selected(type)) ?? levelDefaults[type];
            const label = type === 'uniform' ? 'Форма' : 'Домашняя площадка';
            return (
              <section className="duel-locker-kind-section" key={type}>
                <div className="section-label duel-section-title duel-locker-kind-section__title">
                  {label}
                </div>
                <button
                  type="button"
                  className="glass duel-locker-slot"
                  aria-label={label + ': ' + item.title}
                  onClick={() => open(type)}
                >
                  <span className="duel-locker-slot__artwork" aria-hidden="true">
                    <img
                      src={item.cover}
                      alt=""
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'block',
                        objectFit: 'cover',
                        objectPosition: 'center top',
                      }}
                    />
                  </span>
                  <span className="duel-locker-slot__copy amateur-hub-card__copy">
                    <strong className="duel-locker-slot__title">{item.title}</strong>
                  </span>
                  <ChevronRight
                    className="card-chevron"
                    size={19}
                    strokeWidth={2.7}
                    aria-hidden="true"
                  />
                </button>
              </section>
            );
          })}
        </div>
      </section>}
      {kind && (
        <AccessibleModal
          title={kind === 'uniform' ? 'Выбор формы' : 'Домашняя площадка'}
          onRequestClose={() => {
            if (!saving.current) setKind(null);
          }}
          closeBlocked={busy}
          cardClassName="home-arena-modal-card"
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть"
              disabled={busy}
              onClick={() => setKind(null)}
            >
              <X size={15} />
            </button>
          }
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <fieldset
              className="home-arena-options profile-picker-list locker-cosmetic-options"
              aria-label={kind === 'uniform' ? 'Выбор формы' : 'Выбор домашней площадки'}
              disabled={busy}
            >
              {options.map((item) => (
                <label
                  key={item.id ?? 'default'}
                  className={`glass duel-equipment-option locker-cosmetic-option${draft === item.id ? ' duel-equipment-option--selected' : ''}`}
                  style={{ gridTemplateColumns: '72px minmax(0, 1fr) 22px' }}
                  data-no-drag-scroll="true"
                >
                  <input
                    type="radio"
                    aria-label={item.title}
                    name="locker-cosmetic"
                    checked={draft === item.id}
                    onChange={() => {
                      setDraft(item.id);
                      setError(null);
                    }}
                  />
                  <img
                    src={item.cover}
                    alt=""
                    style={{
                      width: 72,
                      height: 72,
                      objectFit: 'cover',
                      objectPosition: 'center top',
                    }}
                  />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.id === null ? 'Базовый вариант' : 'Куплено'}</small>
                  </span>
                  <DuelEquipmentSelectionRadio selected={draft === item.id} />
                </label>
              ))}
            </fieldset>
            {options.length === 1 && (
              <p className="modal-copy">
                {kind === 'uniform' ? 'Купленной формы пока нет.' : 'Купленных площадок пока нет.'}{' '}
                Другие варианты доступны в магазине.
              </p>
            )}
            {error && (
              <p role="alert" className="home-arena-modal-error">
                {error}
              </p>
            )}
            {busy && <p role="status">Сохраняем выбор…</p>}
            <div className="modal-actions">
              <button
                type="button"
                className="modal-primary btn btn--cta"
                disabled={busy}
                onClick={() => void save()}
              >
                {busy ? 'Сохраняем...' : 'Сохранить'}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => setKind(null)}
              >
                Отмена
              </button>
            </div>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
