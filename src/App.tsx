import { useState, useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import { ZedvevoProvider, useZedvevo } from './context/ZedvevoContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { MusicPlayer } from './components/MusicPlayer';
import { AuthModal } from './components/AuthModal';
import { HomeView } from './components/views/HomeView';
import { MusicView } from './components/views/MusicView';
import { VideosView } from './components/views/VideosView';
import { PodcastsView } from './components/views/PodcastsView';
import { ArtistsView } from './components/views/ArtistsView';
import { LibraryView } from './components/views/LibraryView';
import { FeedView } from './components/views/FeedView';
import { ArtistDashboard } from './components/views/ArtistDashboard';
import { AdminDashboard } from './components/views/AdminDashboard';
import { ProfileView } from './components/views/ProfileView';
import { LocalAwardsView } from './components/views/LocalAwardsView';
import { SearchView } from './components/SearchView';
import { AdsterraGlobalScripts } from './components/AdsterraGlobalScripts';
import { DownloadCenterModal } from './components/DownloadCenterModal';
import { FacebookShareModal } from './components/FacebookShareModal';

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

function ZedvevoAppContent() {
  const {
    adminSettings,
    isAdmin,
    openAuthModal,
    sharedRouteTab,
    sharedRoutePostId,
    sharedRouteEntity,
    clearSharedRoute,
    selectedPlayVideo,
  } = useZedvevo();
  const [activeTab, setActiveTabState] = useState<string>('home');
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [initialSearchQuery, setInitialSearchQuery] = useState('');

  const setActiveTab = (nextTab: string) => {
    setActiveTabState(nextTab);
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
      setActiveTab(sharedRouteTab);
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
      <div className="min-h-screen bg-[#071B3A] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#102D52] border border-white/15 rounded-3xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-[#236BCE] flex items-center justify-center mx-auto shadow-lg">
            <span className="font-display text-2xl font-extrabold">Z</span>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-[#8FB8FF]">
              {adminSettings.appName || 'Zedvevo'} System Update
            </p>
            <h1 className="font-display text-2xl font-extrabold">Platform Maintenance in Progress</h1>
            <p className="text-xs text-blue-100 leading-relaxed">
              {adminSettings.maintenanceMessage ||
                'Zedvevo is undergoing scheduled system upgrades. We will be back online shortly.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="w-full bg-white text-[#071B3A] hover:bg-blue-50 font-bold py-3 rounded-2xl text-xs transition-colors"
          >
            Administrator Sign In
          </button>
        </div>
        <AuthModal />
      </div>
    );
  }

  const rootStyle: React.CSSProperties & Record<string, string | undefined> = {
    '--player-primary': adminSettings.playerPrimaryColor || '#071B3A',
    '--player-accent': adminSettings.playerAccentColor || '#236BCE',
    ...(adminSettings.backgroundImageUrl
      ? {
          backgroundImage: `linear-gradient(to bottom, rgba(245,247,250,0.93), rgba(255,255,255,0.97)), url(${adminSettings.backgroundImageUrl})`,
          backgroundSize: 'cover',
          backgroundAttachment: 'fixed',
        }
      : {}),
  };

  return (
    <div
      className="min-h-screen bg-[#F5F7FA] text-[#142238] antialiased selection:bg-[#236BCE] selection:text-white relative"
      style={rootStyle}
    >
      <Header activeTab={activeTab} setActiveTab={setActiveTab} onOpenSearch={handleOpenSearch} />

      <main className="min-h-[calc(100vh-120px)]">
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
        {activeTab === 'videos' && <VideosView setActiveTab={setActiveTab} onSelectArtist={handleSelectArtist} />}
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
        {activeTab === 'artist_dashboard' && <ArtistDashboard setActiveTab={setActiveTab} />}
        {activeTab === 'admin_dashboard' && isAdmin && <AdminDashboard />}
        {activeTab === 'profile' && <ProfileView setActiveTab={setActiveTab} />}
      </main>

      <MusicPlayer />
      <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />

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

      <AuthModal />
      <DownloadCenterModal />
      <FacebookShareModal />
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
