import { BarRevealedCharacterGate } from '../bar/BarRevealedCharacterGate.js';
import { ChunkLoadBoundary } from './ChunkLoadBoundary.js';
import { useOwnProfileSummary } from '../profile/useOwnProfileSummary.js';
import {commonRouteModules} from './routeModules.js';
import {scheduleRoutePreload} from './routePreload.js';
import {GameMenuProvider} from '../city/GameMenuContext.js';
import {GlobalGames} from '../city/GlobalGames.js';
import {ChatOverlay} from '../chat/ChatOverlay.js';
import {FloatingChatShortcut} from '../components/FloatingChatShortcut.js';
import {useChatUnreadActivity} from '../components/useChatUnreadActivity.js';
import { SectionLoading } from '../components/SectionLoading.js';
import { VenuePanorama } from '../components/VenuePanorama.js';
import { useLaunchHandoff } from '../onboarding/StartupSplash.js';
import {InitialMapGate} from '../city/InitialMapGate.js';
import {GameEntryRoute} from './GameEntryRoute.js';
import { useApplicationTheme } from './theme.js';
import { BarAccessGate } from '../bar/BarAccessGate.js';
import { useCardInvites } from '../bar/cards/cardInvites.js';
import {GameInvites} from '../bar/games/GameInvites.js';
import { CardInviteToast } from '../bar/cards/CardInviteToast.js';
import { lazy, Suspense, useCallback, useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import './global.css';
import './design-system.css';
import './liquid-glass.css';
import './light-theme.css';
import './classic-light-theme.css';
import '../bar/bar-route-surface.css';
import { LoginScreen } from '../screens/LoginScreen.js';
import { PrivateRoute } from '../auth/PrivateRoute.js';
import { useAuthStore } from '../auth/authStore.js';
import { useCardHistoryDelivery } from '../bar/cards/cardHistoryDelivery.js';
import { isOpenRinkRoute } from '../components/BottomNav.js';
import { DuelInviteToast } from '../components/DuelInviteToast.js';
import { AmateurAccessToast } from '../amateur/AmateurAccessToast.js';
import { UpdatePrompt } from '../components/UpdatePrompt.js';
import { AndroidUpdateBanner } from '../components/AndroidUpdateBanner.js';
import { OfflineBanner } from '../chat/components/OfflineBanner.js';
import { useChatSocket } from '../chat/useChatSocket.js';
import { OnboardingGate } from '../onboarding/OnboardingGate.js';
import { arenaBackgroundClass } from '../screens/lockerRoomBackground.js';
import { queryClient } from './queryClient.js';
import { isNativeAndroid } from '../platform/runtime.js';
import { initializeNativeNotifications } from '../platform/nativeNotifications.js';
import { initializeAndroidUpdateChecks } from '../mobileUpdate/store.js';
import { canAccessAndroidRelease } from '../mobileUpdate/access.js';
import { MandatoryAndroidUpdateModal } from '../components/MandatoryAndroidUpdateModal.js';
import { prepareInitialPlayerExperience } from './playerStartup.js';
import { MARKSMANSHIP_CONSTRUCTOR_ENABLED } from './devOnlyFeatures.js';
import { InviteScreen } from '../screens/InviteScreen.js';

function loadDailyScreen() {
  return import('../screens/DailyScreen.js');
}

const WeeklyChallengeStartModal = lazy(() =>
  import('../components/WeeklyChallengeStartModal.js').then(module => ({ default: module.WeeklyChallengeStartModal })),
);
const GymScreen = lazy(() => import('../gym/GymScreen.js'));
const DailyScreen = lazy(() => loadDailyScreen().then((module) => ({ default: module.DailyScreen })));
const DemoScreen = lazy(() =>
  import('../screens/DailyScreen.js').then((module) => ({ default: module.DemoScreen })),
);
const BarAchievementsPreviewScreen = import.meta.env.DEV
  ? lazy(() => import('../achievements/BarAchievementsPreviewScreen.js').then(module => ({default:module.BarAchievementsPreviewScreen})))
  : null;
const BeginnerOnboardingPreviewScreen = import.meta.env.DEV
  ? lazy(() => import('../onboarding/BeginnerOnboardingPreviewScreen.js').then((module) => ({
      default: module.BeginnerOnboardingPreviewScreen,
    })))
  : null;
const AmateurOnboardingPreviewScreen = import.meta.env.DEV
  ? lazy(() => import('../onboarding/AmateurOnboardingPreviewScreen.js').then(module => ({ default: module.AmateurOnboardingPreviewScreen })))
  : null;
const DestinationIntroductionPreviewScreen = import.meta.env.DEV
  ? lazy(() =>
      import('../arsenich/DestinationIntroductionPreviewScreen.js').then((module) => ({
        default: module.DestinationIntroductionPreviewScreen,
      })),
    )
  : null;

const FansDemoScreen=import.meta.env.DEV?lazy(()=>import('../social/FansDemoScreen.js').then(module=>({default:module.FansDemoScreen}))):null;

const DailyPeriodPreviewScreen = import.meta.env.DEV
  ? lazy(() =>
      import('../screens/DailyScreen.js').then((module) => ({
        default: module.DailyPeriodPreviewScreen,
      })),
    )
  : null;
const TournamentResultPreviewScreen = lazy(() =>
  import('../screens/DailyScreen.js').then((module) => ({
    default: module.TournamentResultPreviewScreen,
  })),
);
const MonthlyRatingRewardPreviewScreen = import.meta.env.DEV
  ? lazy(() =>
      import('../components/duel/MonthlyRatingRewardPreviewScreen.js').then((module) => ({
        default: module.MonthlyRatingRewardPreviewScreen,
      })),
    )
  : null;
const InventoryScreen = lazy(() =>
  commonRouteModules.inventory().then((module) => ({ default: module.InventoryScreen })),
);
const PricesScreen = lazy(() =>
  import('../screens/PricesScreen.js').then((module) => ({ default: module.PricesScreen })),
);
const TermsScreen = lazy(() =>
  import('../screens/TermsScreen.js').then((module) => ({ default: module.TermsScreen })),
);
const OfferScreen = lazy(() =>
  import('../screens/LegalDocuments.js').then((module) => ({ default: module.OfferScreen })),
);
const PrivacyScreen = lazy(() =>
  import('../screens/LegalDocuments.js').then((module) => ({ default: module.PrivacyScreen })),
);
const PersonalDataConsentScreen = lazy(() =>
  import('../screens/LegalDocuments.js').then((module) => ({
    default: module.PersonalDataConsentScreen,
  })),
);
const DailyOverviewScreen = lazy(() =>
  import('../screens/DailyOverviewScreen.js').then((module) => ({
    default: module.DailyOverviewScreen,
  })),
);
const WeeklyChallengeScreen = lazy(() =>
  import('../screens/WeeklyChallengeScreen.js').then((module) => ({
    default: module.WeeklyChallengeScreen,
  })),
);
const ProfileRewardsScreen = lazy(() => import('../screens/ProfileRewardsScreen.js').then(module=>({default:module.ProfileRewardsScreen})));
const ProfileScreen = lazy(() =>
  commonRouteModules.profile().then((module) => ({ default: module.ProfileScreen })),
);
const ReferralsScreen = lazy(() =>
  import('../screens/ReferralsScreen.js').then((module) => ({ default: module.ReferralsScreen })),
);
const MarksmanshipConstructorScreen = MARKSMANSHIP_CONSTRUCTOR_ENABLED
  ? lazy(() => import('../screens/MarksmanshipConstructorScreen.js').then((module) => ({
    default: module.MarksmanshipConstructorScreen,
  })))
  : null;
const ProfileSettingsScreen = lazy(() =>
  import('../screens/ProfileSettingsScreen.js').then((module) => ({
    default: module.ProfileSettingsScreen,
  })),
);
const ProfileStatsScreen = lazy(() =>
  import('../screens/ProfileDestinationScreens.js').then((module) => ({
    default: module.ProfileStatsScreen,
  })),
);
const ProfileFriendsScreen = lazy(() => import('../screens/ProfileFriendsScreen.js').then(module=>({default:module.ProfileFriendsScreen})));
const LockerRoomScreen = lazy(() => import('../screens/LockerRoomScreen.js').then(module => ({ default: module.LockerRoomScreen })));
const ProfileArenaScreen = lazy(() =>
  import('../screens/ProfileDestinationScreens.js').then((module) => ({
    default: module.ProfileArenaScreen,
  })),
);
const ProfileStoryScreen = lazy(() =>
  import('../screens/ProfileDestinationScreens.js').then((module) => ({
    default: module.ProfileStoryScreen,
  })),
);
const ProfileStorySeriesScreen = lazy(() =>
  import('../screens/ProfileStorySeriesScreen.js').then((module) => ({
    default: module.ProfileStorySeriesScreen,
  })),
);
const BarGameScreen = lazy(()=>import('../bar/games/BarGameScreen.js').then(m=>({default:m.BarGameScreen})));
const BarGamesPage = lazy(()=>import('../bar/games/CharacterLaunch.js').then(m=>({default:m.BarGamesPage})));
const PartyInviteScreen = lazy(() =>
  import('../bar/cards/PartyInvite.js').then((m) => ({ default: m.PartyInviteScreen })),
);
const DurakRoomScreen = lazy(() => import('../bar/cards/DurakRoomScreen.js').then(m => ({default:m.DurakRoomScreen})));
const OnlineDurakScreen = lazy(() => import('../bar/cards/OnlineDurakScreen.js').then(m => ({default:m.OnlineDurakScreen})));
const DurakScreen = lazy(() => import('../bar/cards/DurakScreen.js').then((m) => ({ default: m.DurakScreen })));
const BarBroadcastsScreen = lazy(() => commonRouteModules.bar().then((m) => ({ default: m.BarBroadcastsScreen })));
const BarScreen = lazy(() => commonRouteModules.bar().then((m) => ({ default: m.BarScreen })));
const BarStaffRoom = lazy(() => import('../bar/BarStaffRoom.js').then(module => ({default: module.BarStaffRoom})));
const BarMatchScreen = lazy(() => commonRouteModules.bar().then((m) => ({ default: m.BarMatchScreen })));
const SectionsScreen = lazy(() =>
  commonRouteModules.sections().then((module) => ({ default: module.SectionsScreen })),
);
const BonusGamesScreen = lazy(() =>
  commonRouteModules.bonusGames().then((module) => ({ default: module.BonusGamesScreen })),
);
const BonusGamePlayScreen = lazy(() =>
  import('../screens/BonusGamePlayScreen.js').then((module) => ({
    default: module.BonusGamePlayScreen,
  })),
);
const AchievementsScreen = lazy(() =>
  import('../screens/AchievementsScreen.js').then((module) => ({
    default: module.AchievementsScreen,
  })),
);
const TestCourtScreen = lazy(() =>
  import('../screens/TestCourtScreen.js').then((module) => ({ default: module.TestCourtScreen })),
);
const VkAuthCallbackScreen = lazy(() =>
  import('../screens/VkAuthCallbackScreen.js').then((module) => ({
    default: module.VkAuthCallbackScreen,
  })),
);
const MobileTelegramAuthScreen = lazy(() =>
  import('../screens/MobileTelegramAuthScreen.js').then((module) => ({
    default: module.MobileTelegramAuthScreen,
  })),
);
const AdminScreen = lazy(() =>
  import('../admin/AdminScreen.js').then((module) => ({ default: module.AdminScreen })),
);
const ChatListScreen = lazy(() =>
  commonRouteModules.chatList().then((module) => ({
    default: module.ChatListScreen,
  })),
);
const ChatRoomScreen = lazy(() =>
  import('../chat/screens/ChatRoomScreen.js').then((module) => ({
    default: module.ChatRoomScreen,
  })),
);
const ChatInfoScreen = lazy(() =>
  import('../chat/screens/ChatInfoScreen.js').then((module) => ({
    default: module.ChatInfoScreen,
  })),
);
const ChannelPostCommentsScreen = lazy(() =>
  import('../chat/screens/ChannelPostCommentsScreen.js').then((module) => ({
    default: module.ChannelPostCommentsScreen,
  })),
);
const UserProfileScreen = lazy(() =>
  import('../chat/screens/UserProfileScreen.js').then((module) => ({
    default: module.UserProfileScreen,
  })),
);

function NativeNotificationBridge(): null {
  const navigate = useNavigate();
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => Promise<void>) | undefined;
    void initializeNativeNotifications((destination) => navigate(destination))
      .then((value) => {
        if (disposed) {
          void value();
          return;
        }
        cleanup = value;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      void cleanup?.();
    };
  }, [navigate]);
  return null;
}

function NativeUpdateBridge({ enabled }: { enabled: boolean }): null {
  useEffect(() => {
    if (!enabled) return undefined;
    return initializeAndroidUpdateChecks();
  }, [enabled]);
  return null;
}

function ChatRealtime(): JSX.Element {
  const status = useChatSocket();
  return <OfflineBanner status={status} />;
}

export function RouteLoading(): JSX.Element {
  return <SectionLoading />;
}

export function appBackdropClassName(pathname: string, search = ''): string {
  if (pathname === '/bar' || pathname.startsWith('/bar/')) {
    return 'app-shell--arena app-shell--bar';
  }

  if (pathname === '/login') {
    return 'app-shell--login';
  }

  if (
    pathname === '/prices' ||
    pathname === '/terms' ||
    pathname === '/offer' ||
    pathname === '/privacy' ||
    pathname === '/personal-data-consent'
  )
    return '';

  if (pathname === '/admin') {
    return 'app-shell--arena app-shell--arena-admin';
  }

  if (
    (pathname === '/' && new URLSearchParams(search).get('view') === 'daily') ||
    (pathname === '/' && new URLSearchParams(search).get('view') === 'classic') ||
    (pathname === '/' &&
      new URLSearchParams(search).get('view') === 'training' &&
      new URLSearchParams(search).get('play') === '1') ||
    (pathname === '/' &&
      new URLSearchParams(search).get('view') === 'amateur' &&
      new URLSearchParams(search).has('match') &&
      new URLSearchParams(search).get('play') === '1') ||
    pathname === '/test-court' ||
    pathname === '/demo' ||
    (import.meta.env.DEV && pathname === '/dev/daily-period-preview') ||
    pathname.startsWith('/duel/') ||
    /^\/bonus-games\/[^/]+\/play$/.test(pathname)
  ) {
    return '';
  }

  const view = pathname === '/' ? new URLSearchParams(search).get('view') : null;
  if (
    /^\/(sections|daily|bonus-games)\/?$/.test(pathname) ||
    (pathname === '/' &&
      (view === null || view === 'arena' || view === 'hub' || view === 'amateur' || view === 'training'))
  ) {
    return 'app-shell--arena app-shell--venue';
  }

  if (pathname.startsWith('/chat/')) {
    return 'app-shell--arena app-shell--arena-chat';
  }

  return 'app-shell--arena';
}

export function appSurfaceClassName(pathname: string): string {
  if (
    pathname === '/login' ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/mobile-auth/')
  ) {
    return 'app-shell--auth-surfaces';
  }
  return 'app-shell--unified-glass';
}

export function appThemeColor(pathname:string,search=''):string {
  const informationPage = ['/prices', '/terms', '/offer', '/privacy', '/personal-data-consent'].includes(pathname);
  return !informationPage && appBackdropClassName(pathname,search)===''?'#9cbfdf':'#08182b';
}

function AppExperience(): JSX.Element {
  const authenticated=useAuthStore(s=>Boolean(s.user&&s.accessToken));
  const owner=useAuthStore(s=>s.user?.id);
  return <ChatOverlay enabled={authenticated} owner={owner}><GameMenuProvider><AppScene/></GameMenuProvider></ChatOverlay>;
}

function AppScene(): JSX.Element {
  useCardHistoryDelivery();
  const hasCardInvite = useCardInvites(s => s.incoming.length > 0);
  const location = useLocation();
  useEffect(()=>{
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content',appThemeColor(location.pathname,location.search));
  },[location.pathname,location.search]);
  const user = useAuthStore((s) => s.user);
  const {unreadMessageCount}=useChatUnreadActivity(Boolean(user));
  const androidReleaseAccess = canAccessAndroidRelease(user?.role);
  const playing = isOpenRinkRoute(location);
  useEffect(() => {
    if (!user?.id || playing) return;
    return scheduleRoutePreload(Object.values(commonRouteModules));
  }, [user?.id, playing]);

  const backdropClassName = appBackdropClassName(location.pathname, location.search);
  const surfaceClassName = appSurfaceClassName(location.pathname);
  const weeklyStartModalEnabled =
    (user?.competitionLevel === 'amateur' || user?.competitionLevel === 'professional') &&
    location.pathname !== '/admin' &&
    !location.pathname.startsWith('/auth/') &&
    ![
      '/login',
      '/prices',
      '/terms',
      '/offer',
      '/privacy',
      '/personal-data-consent',
      '/demo',
    ].includes(location.pathname);
  const hasArenaBackdrop = backdropClassName.split(' ').includes('app-shell--arena');
  const profileQuery = useOwnProfileSummary(user !== null && hasArenaBackdrop);
  const showArena = hasArenaBackdrop && !backdropClassName.includes('app-shell--venue');
  const levelBackdropClassName = showArena
    ? arenaBackgroundClass(profileQuery.data?.competitionLevel)
    : '';

  return (
    <>
      <ChatRealtime />
      <NativeNotificationBridge />
      <NativeUpdateBridge enabled={androidReleaseAccess} />
      <DuelInviteToast suppressed={isOpenRinkRoute(location) || hasCardInvite} />
      <GameInvites suppressed={location.pathname==='/sections'}/>
      <CardInviteToast suppressed={isOpenRinkRoute(location)||location.pathname==='/sections'} />
      <AmateurAccessToast />
      {weeklyStartModalEnabled && (
        <ChunkLoadBoundary>
          <Suspense fallback={null}><WeeklyChallengeStartModal enabled /></Suspense>
        </ChunkLoadBoundary>
      )}
      {androidReleaseAccess && <MandatoryAndroidUpdateModal />}
      {androidReleaseAccess && <AndroidUpdateBanner />}
      <div
        className={`app-shell ${surfaceClassName}${appThemeColor(location.pathname,location.search)==='#9cbfdf' ? ' app-shell--gameplay' : ''}${backdropClassName ? ` ${backdropClassName}` : ''}${levelBackdropClassName ? ` ${levelBackdropClassName}` : ''}`}
        style={{
          maxWidth: 430,
          margin: '0 auto',
          width: '100%',
          height: 'var(--app-viewport-height, 100dvh)',
          minHeight: 'var(--app-viewport-height, 100dvh)',
          position: 'relative',
          top: 'var(--app-viewport-top, 0px)',
          transform: 'translateZ(0)',
          overflow: 'hidden',
          boxShadow: '0 0 0 1px rgba(15,23,42,0.08), 0 8px 48px rgba(15,23,42,0.14)',
        }}
      >
        {showArena && (
          <div
            className="arena-ambient-lights"
            data-testid="arena-ambient-lights"
            aria-hidden="true"
          >
            {Array.from({ length: 10 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        )}
        <div className="app-content">
          <ChunkLoadBoundary><InitialMapGate authenticated={Boolean(user)}>
          <VenuePanorama level={user ? profileQuery.data?.competitionLevel ?? user.competitionLevel ?? null : null} owner={user?.id ?? null}>
          <Suspense fallback={<RouteLoading />}>
            <Routes>
              <Route path="/profile/friends" element={<PrivateRoute><ProfileFriendsScreen /></PrivateRoute>} />
              <Route path="/gym" element={<PrivateRoute><GymScreen /></PrivateRoute>} />
              <Route path="/locker-room" element={<PrivateRoute><LockerRoomScreen /></PrivateRoute>} />
              <Route path="/profile/rewards" element={<PrivateRoute><ProfileRewardsScreen /></PrivateRoute>} />
              <Route path="/bar/games" element={<PrivateRoute><BarAccessGate><BarGamesPage/></BarAccessGate></PrivateRoute>}/>
              <Route path="/bar/games/match/:id" element={<PrivateRoute><BarAccessGate><BarGameScreen/></BarAccessGate></PrivateRoute>}/>
              <Route path="/bar/cards/online" element={<PrivateRoute><BarAccessGate><Navigate to="/bar" replace /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/cards/join/:id" element={<PrivateRoute><BarAccessGate><PartyInviteScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/cards/room/:id" element={<PrivateRoute><BarAccessGate><DurakRoomScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/cards/match/:id" element={<PrivateRoute><BarAccessGate><OnlineDurakScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/cards/computer/:opponentId" element={<PrivateRoute><BarAccessGate><BarRevealedCharacterGate><DurakScreen /></BarRevealedCharacterGate></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/cards/maria" element={<PrivateRoute><BarAccessGate><BarRevealedCharacterGate><DurakScreen /></BarRevealedCharacterGate></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/broadcasts" element={<PrivateRoute><BarAccessGate><BarBroadcastsScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/staff-room" element={<PrivateRoute><BarAccessGate><BarRevealedCharacterGate character="elina"><BarStaffRoom /></BarRevealedCharacterGate></BarAccessGate></PrivateRoute>} />
              <Route path="/bar" element={<PrivateRoute><BarAccessGate><BarScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/bar/:kind/:id" element={<PrivateRoute><BarAccessGate><BarMatchScreen /></BarAccessGate></PrivateRoute>} />
              <Route path="/login" element={<LoginScreen />} />
              <Route path="/invite/:code" element={<InviteScreen />} />
              <Route path="/prices" element={<PricesScreen />} />
              <Route path="/terms" element={<TermsScreen />} />
              <Route path="/offer" element={<OfferScreen />} />
              <Route path="/privacy" element={<PrivacyScreen />} />
              <Route path="/personal-data-consent" element={<PersonalDataConsentScreen />} />
              <Route path="/demo" element={<DemoScreen />} />
              {DailyPeriodPreviewScreen && (
                <Route
                  path="/dev/daily-period-preview"
                  element={<DailyPeriodPreviewScreen />}
                />
              )}
              {MonthlyRatingRewardPreviewScreen && (
                <Route
                  path="/dev/monthly-rating-reward-preview"
                  element={<MonthlyRatingRewardPreviewScreen />}
                />
              )}
              <Route
                path="/dev/tournament-result-preview"
                element={
                  <PrivateRoute>
                    <TournamentResultPreviewScreen />
                  </PrivateRoute>
                }
              />
              <Route path="/auth/vk/callback" element={<VkAuthCallbackScreen />} />
              <Route path="/mobile-auth/telegram" element={<MobileTelegramAuthScreen />} />
              <Route
                path="/"
                element={
                  <PrivateRoute>
                    <GameEntryRoute><DailyScreen /></GameEntryRoute>
                  </PrivateRoute>
                }
              />
              <Route
                path="/duel/:goalieId"
                element={
                  <PrivateRoute>
                    <DailyScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/sections"
                element={
                  <PrivateRoute>
                    <SectionsScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/bonus-games"
                element={
                  <PrivateRoute>
                    <BonusGamesScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/bonus-games/:gameId/play"
                element={
                  <PrivateRoute>
                    <BonusGamePlayScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/achievements"
                element={
                  <PrivateRoute>
                    <AchievementsScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/inventory"
                element={
                  <PrivateRoute>
                    <InventoryScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/daily"
                element={
                  <PrivateRoute>
                    <DailyOverviewScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/achievements/weekly-challenge"
                element={
                  <PrivateRoute>
                    <WeeklyChallengeScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/weekly-challenge"
                element={<Navigate to="/achievements/weekly-challenge" replace />}
              />
              <Route
                path="/profile"
                element={
                  <PrivateRoute>
                    <ProfileScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/referrals"
                element={<PrivateRoute><ReferralsScreen /></PrivateRoute>}
              />
              {MARKSMANSHIP_CONSTRUCTOR_ENABLED && MarksmanshipConstructorScreen !== null && (
                <Route
                  path="/profile/marksmanship-constructor"
                  element={<PrivateRoute><MarksmanshipConstructorScreen /></PrivateRoute>}
                />
              )}
              <Route
                path="/profile/settings"
                element={
                  <PrivateRoute>
                    <ProfileSettingsScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/stats"
                element={
                  <PrivateRoute>
                    <ProfileStatsScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/equipment"
                element={
                  <PrivateRoute>
                    <Navigate to="/locker-room" replace />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/arena"
                element={
                  <PrivateRoute>
                    <ProfileArenaScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/story"
                element={
                  <PrivateRoute>
                    <ProfileStoryScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/story/series-1"
                element={
                  <PrivateRoute>
                    <ProfileStorySeriesScreen />
                  </PrivateRoute>
                }
              />
              <Route path="/profile/story/series-2" element={<PrivateRoute><ProfileStorySeriesScreen series={2} /></PrivateRoute>} />
              <Route
                path="/profile/achievements"
                element={
                  <PrivateRoute>
                    <AchievementsScreen profileContext />
                  </PrivateRoute>
                }
              />
              <Route
                path="/profile/achievements/weekly-challenge"
                element={
                  <PrivateRoute>
                    <WeeklyChallengeScreen profileContext />
                  </PrivateRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <PrivateRoute>
                    <AdminScreen />
                  </PrivateRoute>
                }
              />
              <Route path="/test-court" element={<TestCourtScreen />} />
              <Route
                path="/chat"
                element={
                  <PrivateRoute>
                    <ChatListScreen />
                  </PrivateRoute>
                }
              />
              <Route path="/chat/new" element={<Navigate to="/chat?new=1" replace />} />
              <Route
                path="/chat/:chatId"
                element={
                  <PrivateRoute>
                    <ChatRoomScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/chat/:chatId/info"
                element={
                  <PrivateRoute>
                    <ChatInfoScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/chat/:chatId/posts/:postId/comments"
                element={
                  <PrivateRoute>
                    <ChannelPostCommentsScreen />
                  </PrivateRoute>
                }
              />
              <Route
                path="/users/:userId"
                element={
                  <PrivateRoute>
                    <UserProfileScreen />
                  </PrivateRoute>
                }
              />
            </Routes>
          </Suspense>
          </VenuePanorama>
          </InitialMapGate></ChunkLoadBoundary>
        </div>
        {user&&<GlobalGames/>}
        {user&&<FloatingChatShortcut owner={user.id} unreadCount={unreadMessageCount}/>}
      </div>
    </>
  );
}

function AppFrame(): JSX.Element {
  const location = useLocation();
  const isAuthenticated = useAuthStore((state) => Boolean(state.accessToken));
  const preparePlayer = useCallback(
    () =>
      prepareInitialPlayerExperience(
        queryClient,
        (location.pathname === '/' && isOpenRinkRoute(location))
          ? { preloadRootRoute: () => loadDailyScreen().then(() => undefined) }
          : {},
      ),
    [location.pathname,location.search],
  );
  const isPublicEntry =
    location.pathname === '/login' ||
    location.pathname === '/prices' ||
    location.pathname === '/demo' ||
    (import.meta.env.DEV && location.pathname === '/dev/monthly-rating-reward-preview') ||
    location.pathname === '/auth/vk/callback' ||
    location.pathname === '/mobile-auth/telegram';

  if (BarAchievementsPreviewScreen && location.pathname === '/dev/bar-achievements') {
    return <Suspense fallback={<RouteLoading />}><BarAchievementsPreviewScreen /></Suspense>;
  }
  if (BeginnerOnboardingPreviewScreen && location.pathname === '/dev/beginner-onboarding') {
    return <Suspense fallback={<RouteLoading />}><BeginnerOnboardingPreviewScreen /></Suspense>;
  }
  if (AmateurOnboardingPreviewScreen && location.pathname === '/dev/amateur-onboarding') {
    return <Suspense fallback={<RouteLoading />}><AmateurOnboardingPreviewScreen /></Suspense>;
  }
  if (DestinationIntroductionPreviewScreen && location.pathname === '/dev/arsenich-introductions') {
    return <Suspense fallback={<RouteLoading />}><DestinationIntroductionPreviewScreen /></Suspense>;
  }

  if (FansDemoScreen && location.pathname === '/dev/fans') return <Suspense fallback={<RouteLoading/>}><FansDemoScreen/></Suspense>;
  if (!isAuthenticated || isPublicEntry) return <AppExperience />;

  return (
    <OnboardingGate preparePlayer={preparePlayer}>
      <AppExperience />
    </OnboardingGate>
  );
}

export function App(): JSX.Element {
  useApplicationTheme();
  useLaunchHandoff();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppFrame />
        {!isNativeAndroid() && <UpdatePrompt />}
      </BrowserRouter>
    </QueryClientProvider>
  );
}
