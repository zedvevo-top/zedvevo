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
import { SearchView } from './components/SearchView';

function ZedvevoAppContent() {
  const { adminSettings, isAdmin, sharedRouteTab, sharedRoutePostId, clearSharedRoute } = useZedvevo();
  const [activeTab, setActiveTab] = useState<string>('home');
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    if (sharedRouteTab) {
      setActiveTab(sharedRouteTab);
    }
  }, [sharedRouteTab]);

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

  return (
    <div
      className="min-h-screen bg-[#F5F7FA] text-[#142238] antialiased selection:bg-[#236BCE] selection:text-white relative"
      style={
        adminSettings.backgroundImageUrl
          ? {
              backgroundImage: `linear-gradient(to bottom, rgba(245,247,250,0.93), rgba(255,255,255,0.97)), url(${adminSettings.backgroundImageUrl})`,
              backgroundSize: 'cover',
              backgroundAttachment: 'fixed',
            }
          : undefined
      }
    >
      <Header activeTab={activeTab} setActiveTab={setActiveTab} onOpenSearch={() => setIsSearchOpen(true)} />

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
            onSelectArtist={handleSelectArtist}
          />
        )}
        {activeTab === 'videos' && <VideosView setActiveTab={setActiveTab} />}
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
        {activeTab === 'artist_dashboard' && <ArtistDashboard setActiveTab={setActiveTab} />}
        {activeTab === 'admin_dashboard' && isAdmin && <AdminDashboard />}
        {activeTab === 'profile' && <ProfileView setActiveTab={setActiveTab} />}
      </main>

      <MusicPlayer />
      <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />

      {isSearchOpen && (
        <SearchView
          onClose={() => setIsSearchOpen(false)}
          setActiveTab={setActiveTab}
          onSelectArtist={handleSelectArtist}
          onSelectAlbum={handleSelectAlbum}
          onSelectPodcast={handleSelectPodcast}
        />
      )}

      <AuthModal />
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
