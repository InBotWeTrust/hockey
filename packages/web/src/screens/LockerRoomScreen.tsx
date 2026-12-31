import { CareerLockerRoom } from './CareerLockerRoom.js';
import { sound, useScene } from '../audio/world.js';
import { LockerCosmetics, type LockerCosmeticsControls } from '../components/LockerCosmetics.js';
import { LocalLockerCabinet, type LockerCategory } from '../components/LocalLockerCabinet.js';
import {SectionLoading} from '../components/SectionLoading.js';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useOwnProfileSummary } from '../profile/useOwnProfileSummary.js';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../auth/authStore.js';
import { SectionPanorama } from '../components/SectionPanorama.js';
import { DuelLockerTab, type DuelLockerControls } from '../components/duel/DuelLockerTab.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import './locker-room-screen.css';

const backgrounds = {
  beginner: '/backgrounds/locker-room-beginner.webp',
  amateur: '/backgrounds/locker-room-amateur.webp',
  professional: '/backgrounds/locker-room-detailed.webp',
} as const;

export function LockerRoomScreen(): JSX.Element {
  const navigate = useNavigate();
  const owner = useAuthStore((state) => state.user?.id);
  const [infoOpen, setInfoOpen] = useState(false);
  const [category, setCategory] = useState<LockerCategory>('uniform');
  const cosmeticsControls = useRef<LockerCosmeticsControls>(null);
  const equipmentControls = useRef<DuelLockerControls>(null);
  const profile = useOwnProfileSummary();
  const level = profile.data?.competitionLevel ?? 'beginner';
  const background = backgrounds[level];
  useScene([['locker',.12]],[],true,'locker');
  function openCategory(kind: LockerCategory) {
    sound('door',.32);
    setCategory(kind);
    if (kind === 'uniform' || kind === 'arena') cosmeticsControls.current?.open(kind);
    else equipmentControls.current?.open(kind);
  }
  if (profile.data?.amateurStarterSet && owner) {
    return <CareerLockerRoom key={owner} owner={owner} level={level} />;
  }
  return (
    <SectionPanorama soundRoom="locker"
      label="Раздевалка"
      className={`locker-room-scene locker-room-scene--cabinet${profile.data ? '' : ' locker-room-scene--pending'}`}

      pages={[
        { id: 'uniform', label: 'Форма', image: background, position: 0 },
        { id: 'stick', label: 'Клюшки', image: background, position: 0 },
        { id: 'skates', label: 'Коньки', image: background, position: 0 },
        { id: 'nutrition', label: 'Питание', image: background, position: 0 },
        { id: 'recovery', label: 'Восстановление', shortLabel: 'Аптечка', image: background, position: 0 },
        { id: 'arena', label: 'Площадка', image: background, position: 0 },
      ]}
      columns={1}
      swipeEnabled={false}
      selected={category}
      onSelect={id => openCategory(id as LockerCategory)}
      panorama={null}
      storageKey={`section-scroll:${owner ?? 'guest'}:locker-room`}
      overlays={
        infoOpen ? (
          <AccessibleModal
            title="Раздевалка"
            onClose={() => setInfoOpen(false)}
            headerAction={
              <button
                type="button"
                className="icon-btn"
                aria-label="Закрыть"
                onClick={() => setInfoOpen(false)}
              >
                <X size={16} />
              </button>
            }
          >
            <p className="modal-copy">
              Здесь выбираются форма, домашняя площадка и купленный инвентарь: одна клюшка, одна пара
              коньков и одно питание.
              Условия применения и расхода зависят от режима игры.
            </p>
          </AccessibleModal>
        ) : undefined
      }
    >
      <section className="locker-room-content">
        <h1 className="bonus-games-catalog__title screen-title-on-arena">Раздевалка</h1>
        {profile.isPending ? (
          <SectionLoading />
        ) : !profile.data ? (
          <section role="alert">
            <p>Не удалось загрузить раздевалку.</p>
            <button type="button" className="btn btn--cta" onClick={() => void profile.refetch()}>
              Повторить
            </button>
          </section>
        ) : (
          <>
            <LocalLockerCabinet level={level} onOpen={openCategory} />
            <LockerCosmetics key={owner ?? 'guest'} controlsRef={cosmeticsControls} hideControls />
            <DuelLockerTab
              controlsRef={equipmentControls}
              hideControls
              onInfo={() => setInfoOpen(true)}
              onOpenInventory={() => navigate('/inventory')}
            />
          </>
        )}
      </section>
    </SectionPanorama>
  );
}
