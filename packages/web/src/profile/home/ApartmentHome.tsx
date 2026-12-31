import { SoundButton } from '../../audio/SoundControls.js';
import { useScene } from '../../audio/world.js';
import { panelBounds, panelImage } from './panelRoom.js';
import { AvatarImage } from '../../components/AvatarImage.js';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CircleDollarSign,
  Settings,
  Star,
  Trophy,
  UserRound,
  Users,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react';
import { PublicExperienceBadge } from '../../chat/components/UserProfileSheet.js';
import { apiFetch } from '../../api/apiFetch.js';
import { fetchReferralSummary } from '../../api/referrals.js';
import { MapExitLink } from '../../components/MapExitLink.js';
import { SectionNavigationIcon } from '../../components/SectionNavigationIcon.js';
import '../../components/navigation-geometry.css';
import '../../components/section-panorama.css';
import { getLevelLabel } from '../../screens/profileSections.js';
import type { ProfileData } from '../../screens/profileTypes.js';
import './apartment-home.css';
import {
  ApartmentSettingsContext,
  ApartmentClassicPassportContext,
  apartmentSettingsSections,
  type ApartmentSettingsSection,
} from './ApartmentSettingsContext.js';
import { useHorizontalPan } from '../../bar/useHorizontalPan.js';
import { ApartmentObjects } from './ApartmentObjects.js';

const pages = [
  { id: 'profile', title: 'Профиль', path: '/profile', icon: UserRound },
  { id: 'rewards', title: 'Награды', path: '/profile/rewards', icon: Trophy },
  { id: 'friends', title: 'Друзья', path: '/profile/friends', icon: Users },
  { id: 'settings', title: 'Настройки', path: '/profile/settings', icon: Settings },
  { id: 'story', title: 'Сюжет', path: '/profile/story', icon: BookOpen },
] as const;
type PageId = (typeof pages)[number]['id'];

export function ApartmentHome({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const panRef = useRef<HTMLDivElement>(null);
  const pan = useHorizontalPan(panRef);
  const dockRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate(),
    location = useLocation();
  const [panSize, setPanSize] = useState({ width: 450, height: 840 });
  const panScale = Math.max(panSize.height, panSize.width, Math.min(2 * panSize.width, 1.18 * panSize.height)) / panelBounds.width;
  useEffect(() => {
    const viewport = panRef.current;
    if (!viewport) return;
    const measure = () => {
      const bounds = viewport.getBoundingClientRect();
      setPanSize({ width: bounds.width || 450, height: bounds.height || 840 });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(viewport);
    return () => observer?.disconnect();
  }, []);
  const previousScale = useRef(panScale);
  useLayoutEffect(() => {
    const viewport = panRef.current;
    if (viewport && previousScale.current !== panScale) {
      viewport.scrollLeft *= panScale / previousScale.current;
    }
    previousScale.current = panScale;
  }, [panScale]);
  const clampLeft = (left: number): number => Math.max(0, Math.min(panelBounds.width * panScale - panSize.width, left));
  const centerObject = (id: PageId) => {
    const surface = panRef.current;
    const target = surface?.querySelector<SVGGElement>(`[data-apartment-page="${id}"]`);
    if (!surface || !target) return;
    const left = clampLeft((Number(target.dataset.centerX) - panelBounds.left) * panScale - panSize.width / 2);
    surface.scrollTo?.({ left, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const [profileOpen, setProfileOpen] = useState(location.pathname !== '/profile');
  const [settingsFromObject, setSettingsFromObject] = useState(false);
  const [settingsSection, setSettingsSection] = useState<ApartmentSettingsSection>('menu');
  const [visited, setVisited] = useState(location.pathname !== '/profile');
  const panelRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | SVGElement | null>(null);
  const scrollPositions = useRef<Record<string, number>>({});
  const previousPath = useRef(location.pathname);
  useScene([['home',.09]],[],true,'home');
  const profile = useQuery<ProfileData>({
    queryKey: ['profile'],
    queryFn: () => apiFetch<ProfileData>('/me?summary=true'),
  });
  const referrals = useQuery({ queryKey: ['referrals', 'summary'], queryFn: fetchReferralSummary });
  const referralRewards =
    referrals.data?.unclaimedRewardsCount ?? profile.data?.unclaimedReferralRewardsCount ?? 0;
  const page =
    pages.find(
      (p) =>
        (p.id === 'friends' && location.pathname === '/referrals') ||
        location.pathname === p.path ||
        (p.path !== '/profile' && location.pathname.startsWith(p.path + '/')),
    ) ?? pages[0];
  useEffect(() => {
    dockRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [page.id]);
  const panelOpen = profileOpen;
  const panelTitle = page.id === 'settings' && settingsSection !== 'menu'
      ? settingsSection === 'theme' ? 'Тема приложения' : apartmentSettingsSections.find((s) => s.id === settingsSection)!.title
      : page.title;
  useEffect(() => {
    if (previousPath.current !== location.pathname) {
      previousPath.current = location.pathname;
      setProfileOpen(true);
      setVisited(true);
    }
  }, [location.pathname]);
  useEffect(() => {
    panelRef.current?.toggleAttribute('inert', !panelOpen);
    if (panelOpen && panelRef.current && triggerRef.current) {
      const panel = panelRef.current.getBoundingClientRect();
      const trigger = triggerRef.current.getBoundingClientRect();
      panelRef.current.style.setProperty(
        '--home-origin-x',
        `${trigger.x + trigger.width / 2 - panel.x}px`,
      );
      panelRef.current.style.setProperty(
        '--home-origin-y',
        `${trigger.y + trigger.height / 2 - panel.y}px`,
      );
    }
    if (panelOpen && contentRef.current)
      contentRef.current.scrollTop = scrollPositions.current[page.id] ?? 0;
  }, [panelOpen, page.id]);
  useEffect(() => {
    if (panelOpen) panelRef.current?.focus({ preventScroll: true });
  }, [panelOpen, page.id, settingsSection]);
  const openPage = (id: PageId, trigger?: HTMLElement | SVGElement, shortcut?: ApartmentSettingsSection): void => {
    const sameShortcut = shortcut === (settingsSection === 'menu' ? undefined : settingsSection);
    if (panelOpen && page.id === id && sameShortcut && trigger?.closest('.home-apartment__object')) {
      setProfileOpen(false);
      return;
    }
    if (contentRef.current) scrollPositions.current[page.id] = contentRef.current.scrollTop;
    triggerRef.current = trigger ?? null;
    setVisited(true);
    setSettingsFromObject(shortcut !== undefined);
    setSettingsSection(shortcut ?? 'menu');
    setProfileOpen(true);
    navigate(pages.find((p) => p.id === id)!.path);
  };
  const closePanel = (): void => {
    setProfileOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!panelOpen) return;
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !document.querySelector('[role=dialog]')) closePanel();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [panelOpen]);
  const number = (value: number | undefined): string =>
    typeof value === 'number' && Number.isFinite(value)
      ? new Intl.NumberFormat('ru-RU').format(value)
      : '—';
  return (
    <section
      className={`home-apartment${panelOpen ? ' home-apartment--reading' : ''}`}
      aria-label="Дом игрока"
    >
      <div
        ref={panRef}
        className="home-apartment__pan"
        role="group"
        aria-label="Перемещение по квартире"
        tabIndex={0}
        {...pan}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.currentTarget.scrollLeft = clampLeft(e.currentTarget.scrollLeft + (e.key === 'ArrowLeft' ? -80 : 80) * panScale);
          }
        }}
        onClickCapture={(e) => {
          pan.onClickCapture?.(e);
          if (e.defaultPrevented) return;
          if ((e.target as Element).closest('.home-apartment__object')) return;
          if (panelOpen) {
            e.preventDefault();
            e.stopPropagation();
            closePanel();
          }
        }}
      >
        <div className="home-apartment__scroll-world" style={{ width: panelBounds.width * panScale }}>
          <div className="home-apartment__scroll-stage" style={{ height: panelBounds.height * panScale, top: (panSize.height - panelBounds.height * panScale) / 2 }}>
            <img className="home-apartment__scene" src={panelImage} draggable={false} alt="Квартира: Панельный дом" />
          <ApartmentObjects
            active={panelOpen ? page.id : null}
            activeShortcut={settingsSection === 'menu' ? undefined : settingsSection}
            onOpen={openPage}
            onExit={() => navigate('/sections')}
          />
          </div>
        </div>
      </div>
      <header className="home-apartment__header" hidden={panelOpen}>
        <div className="home-apartment__identity">
          <div className="public-profile-avatar home-apartment__avatar-wrap">
            <button
              className="home-apartment__avatar"
              aria-label="Открыть паспорт игрока"
              onClick={(e) => openPage('profile', e.currentTarget)}
            >
              {profile.data?.avatarUrl ? (
                <AvatarImage src={profile.data.avatarUrl} alt="Аватар игрока" />
              ) : (
                <span>{profile.data?.displayName.trim().charAt(0) || <UserRound size={20} />}</span>
              )}
            </button>
            <PublicExperienceBadge experience={profile.data?.experienceBalance ?? 0} />
          </div>
          <div className="home-apartment__name">
            <strong className="profile-identity__name">{profile.data?.displayName ?? 'Мой дом'}</strong>
            <span className="profile-identity__level">
              {profile.data ? getLevelLabel(profile.data.competitionLevel) : 'Загружаем профиль…'}
            </span>
          </div>
          <div className="home-apartment__wallet" aria-label="Баланс игрока">
            {[
              {
                label: 'Монеты',
                value: profile.data?.currencyBalance,
                icon: CircleDollarSign,
                tone: 'coins',
              },
              { label: 'Звёзды', value: profile.data?.starBalance, icon: Star, tone: 'stars' },
            ].map(({ label, value, icon: Icon, tone }) => (
              <div
                key={label}
                className={`profile-balance__amount profile-balance__amount--${tone}`}
                aria-label={`${label}: ${number(value)}`}
              >
                <Icon
                  size={15}
                  aria-hidden="true"
                  {...(tone === 'stars' ? { fill: 'currentColor' } : {})}
                />
                <strong>{number(value)}</strong>
              </div>
            ))}
          </div>
        </div>
        {profile.isError && (
          <div className="home-apartment__error" role="alert">
            Не удалось загрузить профиль.{' '}
            <button onClick={() => void profile.refetch()}>Повторить</button>
          </div>
        )}
      </header>
      <section
        className="section-scene__panel home-apartment__navigation"
        aria-label="Навигация: Квартира"
      >
        <SoundButton room="home" />
        <div className="section-scene__navigation">
          <MapExitLink className="section-scene__exit">
            <span><ArrowLeft size={22} aria-hidden="true" /></span>
            <small>Назад</small>
          </MapExitLink>
          <div
            ref={dockRef}
            className="section-scene__dock"
            role="tablist"
            aria-label="Разделы: Квартира"
          >
            {pages.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-label={p.title}
                aria-selected={panelOpen && page.id === p.id}
                onClick={(e) => {
                  if (panelOpen && page.id === p.id) closePanel();
                  else {
                    centerObject(p.id);
                    openPage(p.id, e.currentTarget);
                  }
                }}
              >
                <SectionNavigationIcon id={p.id} label={p.title} />
                <span>{p.title}</span>
                {p.id === 'friends' && referralRewards > 0 && (
                  <span className="section-scene__attention" aria-label="Есть награды за приглашения">
                    {referralRewards}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </section>
      {visited && (
        <section
          ref={panelRef}
          tabIndex={-1}
          className={`home-apartment-panel${page.id === 'profile' ? ' home-apartment-panel--passport' : ''}${page.id === 'settings' ? ' home-apartment-panel--settings' : ''}${page.id === 'story' ? ' home-apartment-panel--story' : ''}${panelOpen ? ' is-open' : ''}`}
          aria-label={panelTitle}
          aria-hidden={!panelOpen}
        >
          {page.id === 'settings' && settingsSection !== 'menu' && (
            <div className="home-apartment-panel__header">
              <button
                className="icon-btn"
                aria-label={settingsFromObject ? 'Закрыть раздел' : 'К настройкам'}
                onClick={() => {
                  if (settingsFromObject) closePanel();
                  else setSettingsSection('menu');
                }}
              >
                <ArrowLeft size={18} />
              </button>
              <strong className="home-apartment__settings-title">{panelTitle}</strong>
            </div>
          )}
          <div
            ref={contentRef}
            className="home-apartment-panel__scroll"
            onScroll={(e) => {
              scrollPositions.current[page.id] = e.currentTarget.scrollTop;
            }}
          >
            <div className="home-apartment-panel__content apartment-scene">
              {page.id === 'settings' && settingsSection === 'menu' && (
                <nav className="home-apartment__settings-menu" aria-label="Разделы настроек">
                  {apartmentSettingsSections.map((s) => (
                    <button key={s.id} onClick={() => setSettingsSection(s.id)}>
                      <strong>{s.title}</strong>
                      <span>{s.hint}</span>
                      <ChevronRight className="home-apartment__settings-chevron" size={20} aria-hidden="true" />
                    </button>
                  ))}
                </nav>
              )}
              <ApartmentSettingsContext.Provider
                value={page.id === 'settings' ? settingsSection : null}
              >
                <ApartmentClassicPassportContext.Provider value={page.id === 'profile'}>
                  {children}
                </ApartmentClassicPassportContext.Provider>
              </ApartmentSettingsContext.Provider>
            </div>
          </div>
        </section>
      )}
    </section>
  );
}
