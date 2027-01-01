import { useState, useEffect, lazy, Suspense } from 'react';
import { MotionConfig } from 'motion/react';
import { ZedvevoProvider, useZedvevo } from './context/ZedvevoContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { MusicPlayer } from './components/MusicPlayer';
import { AuthModal } from './components/AuthModal';
import { HomeView } from './components/views/HomeView';
import type { VideoDownloadNavParams } from './components/views/VideosView';
import { AdsterraGlobalScripts } from './components/AdsterraGlobalScripts';
import { HelpWhatsAppButton } from './components/HelpWhatsAppButton';
import { PushNotificationPrompt } from './components/PushNotificationPrompt';
import {
  installZedvevoAppCreatorWindowBridge,
  pingAppCreator24Connect,
} from './utils/appCreatorBridge';
import { getSupabaseAccessToken, hasOAuthCallbackInUrl } from './lib/supabase';

const MusicView = lazy(() => import('./components/views/MusicView').then((m) => ({ default: m.MusicView })));
const VideosView = lazy(() => import('./components/views/VideosView').then((m) => ({ default: m.VideosView })));
const VideoDownloadView = lazy(() => import('./components/views/VideoDownloadView').then((m) => ({ default: m.VideoDownloadView })));
const PodcastsView = lazy(() => import('./components/views/PodcastsView').then((m) => ({ default: m.PodcastsView })));
const ArtistsView = lazy(() => import('./components/views/ArtistsView').then((m) => ({ default: m.ArtistsView })));
const LibraryView = lazy(() => import('./components/views/LibraryView').then((m) => ({ default: m.LibraryView })));
const FeedView = lazy(() => import('./components/views/FeedView').then((m) => ({ default: m.FeedView })));
const ArtistDashboard = lazy(() => import('./components/views/ArtistDashboard').then((m) => ({ default: m.ArtistDashboard })));
const AdminDashboard = lazy(() => import('./components/views/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const ProfileView = lazy(() => import('./components/views/ProfileView').then((m) => ({ default: m.ProfileView })));
const LocalAwardsView = lazy(() => import('./components/views/LocalAwardsView').then((m) => ({ default: m.LocalAwardsView })));
const SearchView = lazy(() => import('./components/SearchView').then((m) => ({ default: m.SearchView })));
const DownloadCenterModal = lazy(() => import('./components/DownloadCenterModal').then((m) => ({ default: m.DownloadCenterModal })));
const FacebookShareModal = lazy(() => import('./components/FacebookShareModal').then((m) => ({ default: m.FacebookShareModal })));
const ContributeModal = lazy(() => import('./components/ContributeModal').then((m) => ({ default: m.ContributeModal })));
const RouteNoteDistributionView = lazy(() => import('./components/views/RouteNoteDistributionView').then((m) => ({ default: m.RouteNoteDistributionView })));
const ContributePageView = lazy(() => import('./components/views/ContributePageView').then((m) => ({ default: m.ContributePageView })));

const ViewFallback = () => (
  <div className="max-w-5xl mx-auto px-4 py-10 space-y-4 animate-pulse">
    <div className="h-7 w-48 rounded-xl bg-[#1A1A26]" />
    <div className="h-44 w-full rounded-2xl bg-[#11111A] border border-white/5" />
    <div className="h-32 w-full rounded-2xl bg-[#11111A] border border-white/5" />
  </div>
);

function scrollWindowToTop() {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  } catch {
    window.scrollTo(0, 0);
  }
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
}

const TAB_TO_PATH: Record<string, string> = {
  home: '/',
  music: '/music',
  videos: '/videos',
  podcasts: '/podcasts',
  artists: '/artists',
  awards: '/awards',
  feed: '/feed',
  upload: '/upload',
  artist_dashboard: '/studio',
  library: '/library',
  video_download: '/video-download',
  profile: '/profile',
  routenote: '/distribution',
  contribute: '/contribute',
  admin_dashboard: '/admin',
};

const TAB_PAGE_TITLES: Record<string, string> = {
  home: 'Zedvevo — Stream Zambian Music, Videos, Podcasts & Creators',
  music: 'Zedvevo Music — Stream & Download Zambian MP3 Songs',
  videos: 'Zedvevo Videos — Watch Zambian Music Videos',
  podcasts: 'Zedvevo Podcasts — Listen to Zambian Shows & Episodes',
  artists: 'Zedvevo Artists & Creators Directory',
  awards: 'Zedvevo Local Music Awards — Vote & View Nominees',
  feed: 'Zedvevo Creator Feed — Updates, Reels & Releases',
  upload: 'Upload Song or Video on Zedvevo',
  artist_dashboard: 'Zedvevo Artist & Creator Studio',
  library: 'My Library & Downloads — Zedvevo',
  video_download: 'Zedvevo Video Download Center',
  profile: 'Profile & Account — Zedvevo',
  routenote: 'Music Distribution — Zedvevo',
  contribute: 'Support & Contribute — Zedvevo',
  admin_dashboard: 'Zedvevo Admin Control Panel',
};

const PATH_TO_TAB: Record<string, string> = {
  ...Object.entries(TAB_TO_PATH).reduce(
    (acc, [tab, path]) => {
      acc[path] = tab;
      return acc;
    },
    {} as Record<string, string>
  ),
  '/routenote': 'routenote',
};

const ENTITY_PATH_PREFIXES = [
  '/song/',
  '/video/',
  '/artist/',
  '/album/',
  '/playlist/',
  '/podcast/',
  '/episode/',
  '/post/',
  '/nominee/',
  '/profile/',
  '/awards/',
];

function isEntityDeepLinkLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.toLowerCase();
  if (ENTITY_PATH_PREFIXES.some((prefix) => p.startsWith(prefix))) return true;
  const qs = new URLSearchParams(window.location.search);
  return Boolean(
    qs.get('shareTrack') ||
      qs.get('track') ||
      qs.get('song') ||
      qs.get('shareVideo') ||
      qs.get('video') ||
      qs.get('yt') ||
      qs.get('sharePost') ||
      qs.get('post') ||
      qs.get('shareArtist') ||
      qs.get('artist') ||
      qs.get('shareAlbum') ||
      qs.get('album') ||
      qs.get('sharePlaylist') ||
      qs.get('playlist') ||
      qs.get('sharePodcast') ||
      qs.get('podcast') ||
      qs.get('shareEpisode') ||
      qs.get('episode') ||
      qs.get('shareNominee') ||
      qs.get('nominee')
  );
}

function getTabFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
  if (cleanPath !== '/' && PATH_TO_TAB[cleanPath]) {
    return PATH_TO_TAB[cleanPath];
  }
  const qs = new URLSearchParams(window.location.search);
  if (qs.get('rnRef')) return 'routenote';
  if (qs.get('contributionRef')) return 'contribute';
  const paymentRefParam = (qs.get('paymentRef') || '').trim();
  if (paymentRefParam.startsWith('ZED-RN-')) {
    return 'routenote';
  }
  if (
    paymentRefParam &&
    (paymentRefParam.startsWith('ZED-SONG-') ||
      paymentRefParam.startsWith('ZED-VIDEO-') ||
      paymentRefParam.startsWith('ZED-MEM-'))
  ) {
    return 'artist_dashboard';
  }
  const tabParam = (qs.get('tab') || '').trim();
  const pageParam = (qs.get('page') || '').trim();
  if (tabParam === 'video_download' || pageParam === 'download') return 'video_download';
  if (tabParam === 'distribution' || tabParam === 'routenote') return 'routenote';
  if (tabParam === 'contribute') return 'contribute';
  if (tabParam && TAB_TO_PATH[tabParam]) return tabParam;
  if (cleanPath === '/' && !isEntityDeepLinkLocation()) return 'home';
  return null;
}

function getInitialVideoDownloadRoute(): { isDownloadRoute: boolean; url: string; id: string } {
  if (typeof window === 'undefined') return { isDownloadRoute: false, url: '', id: '' };
  const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const qs = new URLSearchParams(window.location.search);
  const tab = qs.get('tab');
  const page = qs.get('page');
  const isDownloadRoute = cleanPath === '/video-download' || tab === 'video_download' || page === 'download';
  return {
    isDownloadRoute,
    url: (qs.get('url') || '').trim(),
    id: (qs.get('id') || '').trim(),
  };
}

function ZedvevoAppContent() {
  const {
    adminSettings,
    isAdmin,
    authVerifying,
    openAuthModal,
    sharedRouteTab,
    sharedRoutePostId,
    sharedRouteEntity,
    clearSharedRoute,
    selectedPlayVideo,
    openVideoInPlayer,
  } = useZedvevo();
  const initialDlRoute = getInitialVideoDownloadRoute();
  const initialTabFromUrl = getTabFromLocation();
  const [activeTab, setActiveTabState] = useState<string>(
    initialDlRoute.isDownloadRoute ? 'video_download' : initialTabFromUrl || 'home'
  );
  const [videoDownloadUrl, setVideoDownloadUrl] = useState<string>(initialDlRoute.url);
  const [videoDownloadId, setVideoDownloadId] = useState<string>(initialDlRoute.id);
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [initialSearchQuery, setInitialSearchQuery] = useState('');
  const [showContribute, setShowContribute] = useState(false);

  useEffect(() => {
    const onOpenContribute = () => setShowContribute(true);
    window.addEventListener('zedvevo:open-contribute', onOpenContribute);
    return () => window.removeEventListener('zedvevo:open-contribute', onOpenContribute);
  }, []);

  useEffect(() => {
    const onAuthRedirect = (ev: Event) => {
      const detail = (ev as CustomEvent<{ role?: string; isAdmin?: boolean }>).detail || {};
      const role = String(detail.role || '').toLowerCase();
      if (detail.isAdmin || role === 'admin') {
        setActiveTab('admin_dashboard');
      } else if (role === 'artist' || role === 'creator' || role === 'label' || role === 'influencer') {
        setActiveTab('artist_dashboard');
      } else {
        setActiveTab('profile');
      }
    };
    window.addEventListener('zedvevo:auth-redirect', onAuthRedirect);
    return () => window.removeEventListener('zedvevo:auth-redirect', onAuthRedirect);
  }, []);

  const setActiveTab = (nextTab: string, opts?: { skipHistory?: boolean }) => {
    setActiveTabState(nextTab);
    if (typeof window !== 'undefined' && !opts?.skipHistory && nextTab !== 'video_download') {
      // Never strip OAuth callback query/hash params before Supabase finishes exchanging them
      if (hasOAuthCallbackInUrl()) {
        scrollWindowToTop();
        return;
      }
      const targetPath = TAB_TO_PATH[nextTab] || '/';
      const currentCleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
      const qs = new URLSearchParams(window.location.search);
      const hasDownloadQs = qs.get('tab') === 'video_download' || qs.get('page') === 'download';
      if (hasDownloadQs || currentCleanPath !== targetPath || window.location.search) {
        window.history.pushState({ tab: nextTab }, '', targetPath);
      }
    }
    scrollWindowToTop();
  };

  useEffect(() => {
    installZedvevoAppCreatorWindowBridge((nextTab) => setActiveTab(nextTab));
    let ac24BootSent = false;
    try {
      ac24BootSent = sessionStorage.getItem('zedvevo_ac24_boot_sent') === '1';
      if (!ac24BootSent) sessionStorage.setItem('zedvevo_ac24_boot_sent', '1');
    } catch {
      ac24BootSent = false;
    }
    void pingAppCreator24Connect({ currentTab: activeTab, increment: !ac24BootSent });
    if (typeof document !== 'undefined') {
      document.title = TAB_PAGE_TITLES[activeTab] || TAB_PAGE_TITLES.home;
    }
    if (typeof window !== 'undefined') {
      const pagePath = TAB_TO_PATH[activeTab] || window.location.pathname || '/';
      const shortLabel = (TAB_PAGE_TITLES[activeTab] || activeTab).split('—')[0].replace(/^Zedvevo\s+/i, '').trim() || 'Home';
      const DEDUPE_MS = 30 * 60 * 1000;
      const now = Date.now();
      let visitorId = '';
      let recentlyTracked = false;
      try {
        visitorId = localStorage.getItem('zedvevo_visitor_id') || '';
        if (!visitorId) {
          visitorId =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? `v_${crypto.randomUUID()}`
              : `v_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
          localStorage.setItem('zedvevo_visitor_id', visitorId);
        }
        const rawMap = sessionStorage.getItem('zedvevo_tracked_pages_v2');
        const parsed = rawMap ? (JSON.parse(rawMap) as Record<string, number>) : {};
        const trackedMap: Record<string, number> = parsed && typeof parsed === 'object' ? parsed : {};
        const lastTs = Number(trackedMap[pagePath] || 0);
        if (lastTs > 0 && now - lastTs < DEDUPE_MS) {
          recentlyTracked = true;
        } else {
          trackedMap[pagePath] = now;
          const entries = Object.entries(trackedMap)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 60);
          sessionStorage.setItem('zedvevo_tracked_pages_v2', JSON.stringify(Object.fromEntries(entries)));
        }
      } catch {
        const lastKey = '__zedvevoLastTrackedPathTs';
        const win = window as unknown as Record<string, { path: string; ts: number } | undefined>;
        const prev = win[lastKey];
        if (prev && prev.path === pagePath && now - prev.ts < DEDUPE_MS) recentlyTracked = true;
        win[lastKey] = { path: pagePath, ts: now };
      }
      if (!recentlyTracked) {
        void (async () => {
          const sbToken = await getSupabaseAccessToken().catch(() => null);
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (sbToken) headers['X-Supabase-Access-Token'] = sbToken;
          await fetch('/api/analytics/page-visit', {
            method: 'POST',
            headers,
            body: JSON.stringify({ path: pagePath, label: shortLabel, visitorId }),
            keepalive: true,
          });
        })().catch(() => {});
      }
    }
  }, [activeTab]);

  useEffect(() => {
    const onPopState = () => {
      const dlRoute = getInitialVideoDownloadRoute();
      if (dlRoute.isDownloadRoute) {
        setVideoDownloadUrl(dlRoute.url);
        setVideoDownloadId(dlRoute.id);
        setActiveTabState('video_download');
        return;
      }
      const nextFromUrl = getTabFromLocation();
      if (nextFromUrl) {
        setActiveTabState(nextFromUrl);
      } else {
        setActiveTabState((prev) => (prev === 'video_download' ? 'videos' : 'home'));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleOpenVideoDownloadPage = (params: VideoDownloadNavParams) => {
    const autoUrl =
      (params.youtubeId
        ? `https://www.youtube.com/watch?v=${params.youtubeId}`
        : params.url ||
          params.fileUrl ||
          (params.id ? `${window.location.origin}/?shareVideo=${encodeURIComponent(params.id)}` : '')) || '';
    const cleanId = (params.id || '').trim();
    const qs = new URLSearchParams();
    qs.set('tab', 'video_download');
    if (autoUrl) qs.set('url', autoUrl);
    if (cleanId) qs.set('id', cleanId);
    if (params.title) qs.set('title', params.title);
    if (params.artistName) qs.set('artist', params.artistName);
    if (params.thumbnailUrl) qs.set('thumb', params.thumbnailUrl);

    if (typeof window !== 'undefined') {
      window.history.pushState({ tab: 'video_download', url: autoUrl, id: cleanId }, '', `/?${qs.toString()}`);
    }
    setVideoDownloadUrl(autoUrl);
    setVideoDownloadId(cleanId);
    setActiveTabState('video_download');
    scrollWindowToTop();
  };

  const handleBackFromVideoDownload = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({ tab: 'videos' }, '', '/?tab=videos');
    }
    setActiveTabState('videos');
    scrollWindowToTop();
  };

  useEffect(() => {
    try {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
    } catch {
      // Ignore unsupported environments
    }
    scrollWindowToTop();
  }, []);

  useEffect(() => {
    scrollWindowToTop();
  }, [activeTab, selectedArtistId, selectedAlbumId, selectedPlaylistId, selectedPodcastId, sharedRouteTab, selectedPlayVideo]);

  useEffect(() => {
    if (sharedRouteTab) {
      setActiveTab(sharedRouteTab, { skipHistory: isEntityDeepLinkLocation() });
    }
  }, [sharedRouteTab]);

  useEffect(() => {
    if (!sharedRouteEntity) return;
    if (sharedRouteEntity.type === 'podcast') {
      setSelectedPodcastId(sharedRouteEntity.id);
    } else if (sharedRouteEntity.type === 'album') {
      setSelectedAlbumId(sharedRouteEntity.id);
    } else if (sharedRouteEntity.type === 'playlist') {
      setSelectedPlaylistId(sharedRouteEntity.id);
    } else if (sharedRouteEntity.type === 'artist' || sharedRouteEntity.type === 'profile') {
      setSelectedArtistId(sharedRouteEntity.id);
    }
  }, [sharedRouteEntity]);

  useEffect(() => {
    if (activeTab === 'admin_dashboard' && !isAdmin) {
      setActiveTab('home');
    }
  }, [activeTab, isAdmin]);

  const handleSelectArtist = (uid: string) => {
    setSelectedArtistId(uid);
    setActiveTab('artists');
  };

  const handleSelectAlbum = (albumId: string) => {
    setSelectedAlbumId(albumId);
    setActiveTab('music');
  };

  const handleSelectPodcast = (podcastId: string) => {
    setSelectedPodcastId(podcastId);
    setActiveTab('podcasts');
  };

  const handleOpenSearch = (queryText?: string) => {
    setInitialSearchQuery(typeof queryText === 'string' ? queryText : '');
    setIsSearchOpen(true);
    scrollWindowToTop();
  };

  if (adminSettings.maintenanceMode && !isAdmin) {
    return (
      <div className="min-h-screen bg-[#05050A] zed-obsidian-backdrop text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#11111A] border border-white/10 rounded-3xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#D946EF] to-[#7C3AED] flex items-center justify-center mx-auto shadow-lg">
            <span className="font-display text-2xl font-extrabold text-[#FACC15]">Z</span>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#C8F900]">
              {adminSettings.appName || 'Zedvevo'} System Update
            </p>
            <h1 className="font-display text-2xl font-extrabold">Platform Maintenance in Progress</h1>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {adminSettings.maintenanceMessage ||
                'Zedvevo is undergoing scheduled system upgrades. We will be back online shortly.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="w-full bg-[#C8F900] text-[#05050A] hover:bg-[#D8FF33] font-extrabold py-3 rounded-2xl text-xs transition-colors"
          >
            Sign In
          </button>
        </div>
        <AuthModal />
      </div>
    );
  }

  const rootStyle: React.CSSProperties & Record<string, string | undefined> = {
    '--player-primary': adminSettings.playerPrimaryColor || '#05050A',
    '--player-accent': adminSettings.playerAccentColor || '#C8F900',
    ...(adminSettings.backgroundImageUrl
      ? {
          backgroundImage: `linear-gradient(to bottom, rgba(5,5,10,0.92), rgba(5,5,10,0.97)), url(${adminSettings.backgroundImageUrl})`,
          backgroundSize: 'cover',
          backgroundAttachment: 'fixed',
        }
      : {}),
  };

  return (
    <div
      className="min-h-screen bg-[#05050A] zed-obsidian-backdrop text-white antialiased selection:bg-[#C8F900] selection:text-[#05050A] relative"
      style={rootStyle}
    >
      <Header activeTab={activeTab} setActiveTab={setActiveTab} onOpenSearch={handleOpenSearch} />

      <main className="min-h-[calc(100vh-120px)]">
        <Suspense fallback={<ViewFallback />}>
        {activeTab === 'home' && (
          <HomeView
            setActiveTab={setActiveTab}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            onSelectPodcast={handleSelectPodcast}
          />
        )}
        {activeTab === 'music' && (
          <MusicView
            setActiveTab={setActiveTab}
            selectedAlbumId={selectedAlbumId}
            onSelectAlbum={handleSelectAlbum}
            onClearSelectedAlbum={() => setSelectedAlbumId(null)}
            selectedPlaylistId={selectedPlaylistId}
            onClearSelectedPlaylist={() => setSelectedPlaylistId(null)}
            onSelectArtist={handleSelectArtist}
          />
        )}
        {activeTab === 'videos' && (
          <VideosView
            setActiveTab={setActiveTab}
            onSelectArtist={handleSelectArtist}
            onOpenVideoDownloadPage={handleOpenVideoDownloadPage}
          />
        )}
        {activeTab === 'video_download' && (
          <VideoDownloadView
            initialUrl={videoDownloadUrl}
            initialVideoId={videoDownloadId}
            onBack={handleBackFromVideoDownload}
            onWatchInPlayer={(target) => {
              if (target.videoId) {
                openVideoInPlayer({ kind: 'zedvevo', id: target.videoId });
              } else if (target.youtubeId) {
                openVideoInPlayer({
                  kind: 'youtube',
                  video: {
                    youtubeId: target.youtubeId,
                    title: target.title || 'Zedvevo Video',
                    description: '',
                    thumbnailUrl: target.thumbnailUrl || `https://i.ytimg.com/vi/${target.youtubeId}/hqdefault.jpg`,
                    channelTitle: target.artistName || 'Zedvevo Videos',
                    publishedAt: '',
                    duration: '',
                    viewCount: 0,
                    likeCount: 0,
                    privacyStatus: 'public',
                  },
                });
              }
              handleBackFromVideoDownload();
            }}
          />
        )}
        {activeTab === 'podcasts' && (
          <PodcastsView
            selectedPodcastId={selectedPodcastId}
            onSelectPodcast={setSelectedPodcastId}
            setActiveTab={setActiveTab}
          />
        )}
        {activeTab === 'artists' && (
          <ArtistsView
            selectedArtistId={selectedArtistId}
            onSelectArtist={setSelectedArtistId}
            setActiveTab={setActiveTab}
            onSelectAlbum={handleSelectAlbum}
          />
        )}
        {activeTab === 'library' && (
          <LibraryView
            setActiveTab={setActiveTab}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            onSelectPodcast={handleSelectPodcast}
          />
        )}
        {activeTab === 'feed' && (
          <FeedView
            onSelectArtist={handleSelectArtist}
            highlightedPostId={sharedRoutePostId}
            onClearHighlight={clearSharedRoute}
          />
        )}
        {activeTab === 'awards' && <LocalAwardsView />}
        {activeTab === 'upload' && <ArtistDashboard setActiveTab={setActiveTab} defaultTab="upload_music" />}
        {activeTab === 'artist_dashboard' && <ArtistDashboard setActiveTab={setActiveTab} defaultTab="overview" />}
        {activeTab === 'admin_dashboard' && isAdmin && <AdminDashboard />}
        {activeTab === 'routenote' && <RouteNoteDistributionView setActiveTab={setActiveTab} />}
        {activeTab === 'contribute' && <ContributePageView />}
        {activeTab === 'profile' && <ProfileView setActiveTab={setActiveTab} />}
        </Suspense>
      </main>

      <MusicPlayer />
      <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />

      <Suspense fallback={null}>
        {isSearchOpen && (
          <SearchView
            initialQuery={initialSearchQuery}
            onClose={() => setIsSearchOpen(false)}
            setActiveTab={setActiveTab}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            onSelectPodcast={handleSelectPodcast}
          />
        )}

        <DownloadCenterModal />
        <FacebookShareModal />
        {showContribute && <ContributeModal onClose={() => setShowContribute(false)} />}
      </Suspense>
      <AuthModal />
      {authVerifying && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="status"
          aria-live="polite"
        >
          <div className="bg-[#11111A] border border-white/15 rounded-2xl px-6 py-5 flex items-center gap-3.5 shadow-2xl">
            <span className="w-5 h-5 rounded-full border-2 border-[#C8F900] border-t-transparent animate-spin shrink-0" />
            <div>
              <p className="text-sm font-extrabold text-white">Completing sign-in...</p>
              <p className="text-[11px] text-zinc-400">Verifying your Zedvevo account session</p>
            </div>
          </div>
        </div>
      )}
      <HelpWhatsAppButton />
      <PushNotificationPrompt />
      <AdsterraGlobalScripts activeTab={activeTab} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ZedvevoProvider>
          <ZedvevoAppContent />
        </ZedvevoProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
