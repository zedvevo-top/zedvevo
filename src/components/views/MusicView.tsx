import React, { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  Heart,
  Download,
  Disc,
  Upload,
  ListPlus,
  Plus,
  CheckCircle2,
  ArrowLeft,
  FileText,
  Radio,
  ListMusic,
  Lock,
  Share2,
  Flag,
} from 'lucide-react';
import { useZedvevo, toMillis, makeContentSlug, getEffectiveUploadFee } from '../../context/ZedvevoContext';
import { AlbumItem, MusicTrack, PlaylistItem } from '../../types';
import { AdSlot } from '../AdSlot';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import { SmartImage } from '../SmartImage';
import { formatLikesMetric, formatViewsMetric } from '../../utils/formatMetrics';

interface MusicViewProps {
  setActiveTab: (tab: string) => void;
  selectedAlbumId?: string | null;
  onSelectAlbum?: (albumId: string) => void;
  onClearSelectedAlbum?: () => void;
  selectedPlaylistId?: string | null;
  onClearSelectedPlaylist?: () => void;
  onSelectArtist: (uid: string) => void;
}

export const MusicView: React.FC<MusicViewProps> = ({
  setActiveTab,
  selectedAlbumId,
  onSelectAlbum,
  onClearSelectedAlbum,
  selectedPlaylistId,
  onClearSelectedPlaylist,
  onSelectArtist,
}) => {
  const {
    tracks,
    albums,
    playlists,
    myPlaylists,
    streamingHistory,
    recentTrackIds,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    likeTrack,
    toggleLikeItem,
    likedTrackIds,
    likedAlbumIds,
    openDownloadCenter,
    openFacebookShare,
    shareContent,
    buildPublicShareLink,
    downloadProgress,
    addToQueue,
    createPlaylist,
    addTrackToPlaylist,
    submitContentReport,
    firebaseUser,
    isAdmin,
    adminSettings,
    openAuthModal,
    loadingCatalog,
  } = useZedvevo();
  const songFeeZmw = getEffectiveUploadFee(adminSettings, 'song');

  const [activeSubTab, setLocalTab] = useState<
    'for_you' | 'trending' | 'top_charts' | 'albums' | 'playlists' | 'favourites' | 'recent'
  >(selectedAlbumId ? 'albums' : selectedPlaylistId ? 'playlists' : 'for_you');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [inspectTrack, setInspectTrack] = useState<MusicTrack | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<MusicTrack | null>(null);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  useEffect(() => {
    if (selectedAlbumId) {
      setLocalTab('albums');
    } else if (selectedPlaylistId) {
      setLocalTab('playlists');
      const timer = window.setTimeout(() => {
        const el = document.getElementById(`playlist-card-${selectedPlaylistId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [selectedAlbumId, selectedPlaylistId]);

  const dynamicGenres = ['All', ...Array.from(new Set(tracks.map((t) => t.genre).filter(Boolean)))];

  let list = tracks.filter(
    (t) => selectedGenre === 'All' || t.genre.toLowerCase() === selectedGenre.toLowerCase()
  );

  if (activeSubTab === 'trending' || activeSubTab === 'top_charts') {
    list = [...list].sort((a, b) => b.plays - a.plays || b.likes - a.likes);
  } else if (activeSubTab === 'favourites') {
    list = list.filter((t) => likedTrackIds.has(t.id));
  } else if (activeSubTab === 'recent') {
    const recentIds = Array.from(new Set([...streamingHistory.map((h) => h.trackId), ...recentTrackIds]));
    list = recentIds
      .map((id) => list.find((t) => t.id === id))
      .filter((t): t is MusicTrack => Boolean(t));
  } else {
    list = [...list].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  }

  const allAvailablePlaylists = Array.from(
    new Map([...myPlaylists, ...playlists].map((p) => [p.id, p])).values()
  ).filter(
    (pl) =>
      Array.isArray(pl.trackIds) &&
      pl.trackIds.length > 0 &&
      pl.trackIds.some((id) => tracks.some((t) => t.id === id))
  );

  useEffect(() => {
    if (activeSubTab === 'albums' && albums.length === 0 && !selectedAlbumId) {
      setLocalTab('for_you');
    } else if (activeSubTab === 'playlists' && allAvailablePlaylists.length === 0 && !selectedPlaylistId) {
      setLocalTab('for_you');
    }
  }, [activeSubTab, albums.length, allAvailablePlaylists.length, selectedAlbumId, selectedPlaylistId]);

  const selectedAlbum = selectedAlbumId ? albums.find((a) => a.id === selectedAlbumId) || null : null;
  const selectedAlbumTracks = selectedAlbum
    ? tracks.filter((t) => selectedAlbum.trackIds.includes(t.id) || t.albumId === selectedAlbum.id)
    : [];

  useEffect(() => {
    if (!selectedAlbum) return;
    const prevTitle = document.title;
    document.title = selectedAlbum.seoTitle || `${selectedAlbum.title} — ${selectedAlbum.artistName} | Zedvevo`;
    return () => {
      document.title = prevTitle;
    };
  }, [selectedAlbum?.id, selectedAlbum?.title, selectedAlbum?.artistName, selectedAlbum?.seoTitle]);

  const handleDownloadClick = (track: MusicTrack) => {
    setActionMsg('');
    openDownloadCenter({
      mediaId: track.id,
      mediaType: 'song',
      title: track.title,
      artistName: track.artistName,
      thumbnailUrl: track.coverUrl,
      coverUrl: track.coverUrl,
      fileUrl: track.brandedAudioUrl || track.originalAudioUrl || track.audioUrl,
      fallbackFileUrls: [track.originalAudioUrl, track.audioUrl, track.brandedAudioUrl].filter(
        (u): u is string => Boolean(u)
      ),
      jingleUrl: track.jingleUrl,
      album: track.album,
      duration: track.duration,
      downloadPermitted: track.downloadPermitted,
    });
  };

  const handleCreatePlaylistAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistTitle.trim() || !playlistModalTrack) return;
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    try {
      await createPlaylist({
        title: newPlaylistTitle.trim(),
        trackIds: [playlistModalTrack.id],
        isPublic: true,
      });
      setNewPlaylistTitle('');
      setActionMsg(`Added "${playlistModalTrack.title}" to new playlist.`);
      setPlaylistModalTrack(null);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to create playlist.');
    }
  };

  const handleShareTrack = (track: MusicTrack) => {
    const shareUrl = buildPublicShareLink('song', track.slug || track.id);
    openFacebookShare({
      mediaId: track.id,
      mediaType: 'song',
      slug: track.slug,
      title: track.title,
      artistName: track.artistName,
      description: track.seoDescription || `Stream ${track.title} by ${track.artistName} (${track.genre}) on Zedvevo`,
      thumbnailUrl: track.coverUrl,
      ogImageUrl: track.ogImageUrl || track.coverUrl,
      shareUrl,
    });
  };

  const handleShareAlbum = async (album: AlbumItem) => {
    try {
      const slug = makeContentSlug(album.title, album.id);
      const res = await shareContent({
        type: 'album',
        id: album.id,
        slug,
        title: album.title,
        description: album.description || `${album.title} by ${album.artistName} — Listen on Zedvevo`,
        imageUrl: album.ogImageUrl || album.coverUrl,
        ogImageUrl: album.ogImageUrl || album.coverUrl,
        authorName: album.artistName,
        targetUserId: album.artistId,
      });
      setActionMsg(res.method === 'clipboard' ? `Album link copied: ${res.url}` : 'Album link shared!');
    } catch {
      // User cancelled share
    }
  };

  const handleSharePlaylist = async (pl: PlaylistItem) => {
    try {
      const slug = makeContentSlug(pl.title, pl.id);
      const firstTrack = tracks.find((t) => pl.trackIds.includes(t.id));
      const res = await shareContent({
        type: 'playlist',
        id: pl.id,
        slug,
        title: pl.title,
        description: pl.description || `${pl.title} playlist curated by ${pl.ownerName} on Zedvevo`,
        imageUrl: pl.coverUrl || firstTrack?.coverUrl,
        ogImageUrl: pl.coverUrl || firstTrack?.coverUrl,
        authorName: pl.ownerName,
        targetUserId: pl.ownerId,
      });
      setActionMsg(res.method === 'clipboard' ? `Playlist link copied: ${res.url}` : 'Playlist link shared!');
    } catch {
      // User cancelled share
    }
  };

  const handleReportTrack = async (track: MusicTrack) => {
    const reason = 'Copyright or policy violation';
    try {
      await submitContentReport({
        targetType: 'song',
        targetId: track.id,
        targetTitle: `${track.title} — ${track.artistName}`,
        reason,
      });
      setActionMsg(`Reported "${track.title}" to Zedvevo moderation.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to submit report.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-[#071B3A] flex items-center gap-2.5">
            <Disc className="w-7 h-7 text-[#236BCE]" /> Zedvevo Music
          </h2>
          <p className="text-sm text-[#5A6B82] mt-1">
            Stream branded artist releases, browse albums, build playlists, and download official MP3s.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (firebaseUser ? setActiveTab('upload') : openAuthModal('register'))}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-4 py-2.5 rounded-2xl text-xs flex items-center gap-1.5 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />{' '}
            {isAdmin || songFeeZmw <= 0 ? 'Upload Song (Free)' : `Upload Song (K${songFeeZmw} Mobile Money)`}
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="bg-[#EDF3FC] border border-[#236BCE]/30 text-[#071B3A] rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg('')} className="text-[#236BCE] font-bold">
            Dismiss
          </button>
        </div>
      )}

      {/* Music Sub-tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'for_you' as const, label: 'For You', show: true },
            { id: 'trending' as const, label: 'Trending', show: tracks.length > 0 },
            { id: 'top_charts' as const, label: 'Top Charts', show: tracks.length > 0 },
            { id: 'albums' as const, label: `Albums (${albums.length})`, show: albums.length > 0 },
            { id: 'playlists' as const, label: `Playlists (${allAvailablePlaylists.length})`, show: allAvailablePlaylists.length > 0 },
            { id: 'favourites' as const, label: 'Favourites', show: likedTrackIds.size > 0 },
            { id: 'recent' as const, label: 'Recently Played', show: recentTrackIds.length > 0 || streamingHistory.length > 0 },
          ].filter((t) => t.show)
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setLocalTab(tab.id);
              if (tab.id !== 'albums' && onClearSelectedAlbum) onClearSelectedAlbum();
              if (tab.id !== 'playlists' && onClearSelectedPlaylist) onClearSelectedPlaylist();
            }}
            className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-colors ${
              activeSubTab === tab.id
                ? 'bg-[#071B3A] text-white'
                : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <AdSlot placement="music" />

      {/* Album Detail View */}
      {activeSubTab === 'albums' && selectedAlbum ? (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => onClearSelectedAlbum && onClearSelectedAlbum()}
            className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" /> Back to All Albums
          </button>

          <div className="bg-gradient-to-br from-[#071B3A] to-[#102D52] text-white rounded-[28px] p-6 md:p-8 flex flex-col sm:flex-row items-center sm:items-end gap-6 shadow-xl">
            <SmartImage
              src={selectedAlbum.coverUrl}
              mobileSrc={selectedAlbum.mobileThumbnailUrl}
              variant="square"
              alt={selectedAlbum.imageAlt || selectedAlbum.title}
              priority
              fallbackLabel={selectedAlbum.title}
              fallbackType="music"
              className="w-40 h-40 md:w-48 md:h-48 rounded-2xl object-cover shadow-2xl ring-2 ring-white/20"
            />
            <div className="text-center sm:text-left space-y-2 flex-1">
              <span className="text-xs font-bold text-[#8FB8FF]">
                {selectedAlbum.albumType || 'Album'} · {selectedAlbum.genre}
              </span>
              <h3 className="font-display text-2xl md:text-4xl font-extrabold">{selectedAlbum.title}</h3>
              <button
                type="button"
                onClick={() => onSelectArtist(selectedAlbum.artistId)}
                className="text-sm font-semibold text-blue-100 hover:underline"
              >
                {selectedAlbum.artistName}
              </button>
              <p className="text-xs text-blue-200/80 tabular-nums">
                Released {selectedAlbum.releaseDate} · {selectedAlbumTracks.length} {selectedAlbumTracks.length === 1 ? 'track' : 'tracks'}
                {' · '}{formatViewsMetric(selectedAlbum.plays ?? selectedAlbumTracks.reduce((sum, tr) => sum + (Number(tr.plays) || 0), 0))}
                {' · '}{formatLikesMetric(selectedAlbum.likes ?? 0)}
              </p>
              {(selectedAlbum.featuredArtists || selectedAlbum.producerCredits) && (
                <p className="text-xs text-blue-200/90 max-w-xl">
                  {selectedAlbum.featuredArtists && <span>Feat. {selectedAlbum.featuredArtists}</span>}
                  {selectedAlbum.featuredArtists && selectedAlbum.producerCredits && <span> · </span>}
                  {selectedAlbum.producerCredits && <span>Prod. {selectedAlbum.producerCredits}</span>}
                </p>
              )}
              {selectedAlbum.description && (
                <p className="text-xs text-blue-100/90 max-w-xl">{selectedAlbum.description}</p>
              )}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-2">
                {selectedAlbumTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => playTrack(selectedAlbumTracks[0], selectedAlbumTracks)}
                    className="bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold px-5 py-2.5 rounded-2xl text-xs inline-flex items-center gap-2 shadow-md"
                  >
                    <Play className="w-4 h-4 fill-current" /> Play All ({selectedAlbumTracks.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void toggleLikeItem('album', selectedAlbum.id, {
                      title: selectedAlbum.title,
                      subtitle: selectedAlbum.artistName,
                      imageUrl: selectedAlbum.coverUrl,
                    })
                  }
                  className={`px-4 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                    likedAlbumIds.has(selectedAlbum.id)
                      ? 'bg-white text-[#071B3A] border-white'
                      : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${likedAlbumIds.has(selectedAlbum.id) ? 'fill-current text-[#236BCE]' : ''}`} />
                  {likedAlbumIds.has(selectedAlbum.id) ? 'Liked Album' : 'Like Album'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareAlbum(selectedAlbum)}
                  className="px-4 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 border bg-white/10 text-white border-white/20 hover:bg-white/20 transition-colors"
                >
                  <Share2 className="w-4 h-4" /> Share Album
                </button>
              </div>
            </div>
          </div>

          {selectedAlbumTracks.length === 0 ? (
            <div className="ios-card p-8 text-center text-xs text-[#5A6B82]">
              No tracks attached to this album yet.
            </div>
          ) : (
            <div className="space-y-2">
              {selectedAlbumTracks.map((t, i) => {
                const isTrackActive = currentTrack?.id === t.id;
                return (
                  <div
                    key={t.id}
                    className="ios-card p-3.5 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => (isTrackActive ? togglePlay() : playTrack(t, selectedAlbumTracks))}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <span className="w-6 text-xs font-bold text-[#5A6B82] tabular-nums">{i + 1}</span>
                      <div className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0">
                        <SmartImage
                          src={t.coverUrl || t.originalCoverUrl}
                          mobileSrc={t.mobileThumbnailUrl}
                          fallbackSrc={t.originalCoverUrl || t.ogImageUrl}
                          variant="thumb"
                          alt={t.imageAlt || t.title}
                          fallbackLabel={t.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                        {isTrackActive && (
                          <span className="absolute inset-0 bg-[#071B3A]/55 flex items-center justify-center text-white">
                            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm text-[#071B3A] truncate">{t.title}</h4>
                        <p className="text-xs text-[#5A6B82] truncate tabular-nums">
                          {t.artistName} · {formatViewsMetric(t.plays)} · {formatLikesMetric(t.likes)}
                        </p>
                      </div>
                    </button>
                    <span className="text-xs text-[#5A6B82] tabular-nums hidden sm:inline">{t.duration}</span>
                    <button
                      type="button"
                      onClick={() => void handleShareTrack(t)}
                      className="p-2 rounded-xl text-[#5A6B82] hover:text-[#236BCE] hover:bg-[#F5F7FA]"
                      title="Share Song"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadClick(t)}
                      className="p-2 rounded-xl text-[#5A6B82] hover:text-[#071B3A] hover:bg-[#F5F7FA]"
                      title="Download Branded MP3"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeSubTab === 'albums' ? (
        albums.length === 0 ? (
          <div className="ios-card p-10 text-center space-y-2">
            <p className="text-base font-bold text-[#071B3A]">No albums published yet</p>
            <p className="text-xs text-[#5A6B82]">Artists can create and publish albums in the Artist &amp; Creator Studio.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {albums.map((album) => {
                const albumLiked = likedAlbumIds.has(album.id);
                return (
                  <div
                    key={album.id}
                    className="ios-card p-3 card-3d flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAlbum && onSelectAlbum(album.id)}
                      className="text-left block w-full"
                    >
                      <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5 cursor-pointer">
                        <SmartImage
                          src={album.coverUrl}
                          mobileSrc={album.mobileThumbnailUrl}
                          fallbackSrc={album.ogImageUrl}
                          variant="square"
                          alt={album.imageAlt || album.title}
                          fallbackLabel={album.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                        <ZedvevoWatermark position="top-left" size="xs" />
                      </div>
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{album.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">{album.artistName}</p>
                      <p className="text-[11px] text-[#5A6B82] mt-1 tabular-nums">
                        {album.trackIds.length} songs · {album.releaseDate}
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 mt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          const albumTracks = tracks.filter(
                            (t) => album.trackIds.includes(t.id) || t.albumId === album.id
                          );
                          if (albumTracks.length > 0) {
                            playTrack(albumTracks[0], albumTracks);
                          }
                        }}
                        className="flex-1 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play
                      </button>
                      <button
                        type="button"
                        aria-label={albumLiked ? 'Unlike album' : 'Like album'}
                        onClick={() =>
                          void toggleLikeItem('album', album.id, {
                            title: album.title,
                            subtitle: album.artistName,
                            imageUrl: album.coverUrl,
                          })
                        }
                        className={`p-2 rounded-xl transition-colors ${
                          albumLiked ? 'bg-[#EDF3FC] text-[#236BCE]' : 'bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A]'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${albumLiked ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        aria-label="Share album"
                        title="Share Album Link"
                        onClick={() => void handleShareAlbum(album)}
                        className="p-2 rounded-xl bg-[#F5F7FA] text-[#5A6B82] hover:text-[#236BCE] transition-colors"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <AdSlot placement="music_between_albums" />
          </div>
        )
      ) : activeSubTab === 'playlists' ? (
        allAvailablePlaylists.length === 0 ? (
          <div className="ios-card p-10 text-center space-y-2">
            <p className="text-base font-bold text-[#071B3A]">No playlists created yet</p>
            <p className="text-xs text-[#5A6B82]">Tap the "+" playlist icon on any song or visit Library to build playlists.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {allAvailablePlaylists.map((pl) => {
              const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
              const isHighlighted = selectedPlaylistId === pl.id;
              return (
                <div
                  key={pl.id}
                  id={`playlist-card-${pl.id}`}
                  className={`ios-card p-4 card-3d space-y-3 transition-all ${
                    isHighlighted ? 'ring-2 ring-[#236BCE]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {pl.coverUrl || plTracks[0]?.coverUrl ? (
                      <SmartImage
                        src={pl.coverUrl || plTracks[0].coverUrl}
                        variant="thumb"
                        alt={pl.title}
                        fallbackLabel={pl.title}
                        fallbackType="music"
                        className="w-14 h-14 rounded-2xl object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#071B3A] to-[#236BCE] text-white flex items-center justify-center shrink-0">
                        <ListMusic className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{pl.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        By {pl.ownerName} · {pl.trackIds.length} songs
                      </p>
                    </div>
                    {pl.isPublic && (
                      <button
                        type="button"
                        aria-label="Share playlist"
                        title="Share Playlist Link"
                        onClick={() => void handleSharePlaylist(pl)}
                        className="w-9 h-9 rounded-full bg-[#F5F7FA] hover:bg-[#EDF3FC] text-[#5A6B82] hover:text-[#236BCE] flex items-center justify-center shrink-0"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={plTracks.length === 0}
                      onClick={() => plTracks.length > 0 && playTrack(plTracks[0], plTracks)}
                      className="w-10 h-10 rounded-full bg-[#071B3A] text-white flex items-center justify-center disabled:opacity-40 shrink-0"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                  </div>
                  {plTracks.slice(0, 3).map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => playTrack(pt, plTracks)}
                      className="w-full text-left flex items-center justify-between text-xs py-1 border-t border-[#F5F7FA] text-[#142238] hover:text-[#236BCE]"
                    >
                      <span className="truncate">{pt.title} — {pt.artistName}</span>
                      <span className="text-[#5A6B82] tabular-nums shrink-0 ml-2">{pt.duration}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <>
          {/* Genre Filters */}
          {dynamicGenres.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {dynamicGenres.map((genre) => (
                <button
                  key={genre}
                  type="button"
                  onClick={() => setSelectedGenre(genre)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedGenre === genre
                      ? 'bg-[#236BCE] text-white'
                      : 'bg-white text-[#5A6B82] border border-[#DCE6F2] hover:text-[#071B3A]'
                  }`}
                >
                  {genre}
                </button>
              ))}
            </div>
          )}

          {/* Track Cards */}
          {list.length === 0 ? (
            loadingCatalog && activeSubTab !== 'favourites' && activeSubTab !== 'recent' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="ios-card p-4 flex items-center gap-3">
                    <div className="w-16 h-16 rounded-2xl bg-[#DCE6F2] shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-3/4 rounded bg-[#DCE6F2]" />
                      <div className="h-3 w-1/2 rounded bg-[#E9EFF7]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
            <div className="ios-card p-10 text-center space-y-3">
              <p className="text-base font-bold text-[#071B3A]">
                {activeSubTab === 'favourites'
                  ? 'No favourite tracks yet'
                  : activeSubTab === 'recent'
                    ? 'No recently played songs yet'
                    : 'No songs published yet'}
              </p>
              <p className="text-xs text-[#5A6B82] max-w-md mx-auto">
                {activeSubTab === 'favourites'
                  ? 'Tap the heart icon on any song to save it to your Favourites.'
                  : activeSubTab === 'recent'
                    ? 'Play any song to track your listening history.'
                    : 'Upload MP3, WAV, or FLAC audio in the Artist Studio.'}
              </p>
            </div>
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {list.map((track, idx) => {
                const isLiked = likedTrackIds.has(track.id);
                const isTrackActive = currentTrack?.id === track.id;
                const dlPct = downloadProgress[track.id];
                const canDownload = track.downloadPermitted !== false;
                return (
                  <div
                    key={track.id}
                    className={`ios-card p-3.5 card-3d flex items-center gap-3 group ${
                      isTrackActive ? 'ring-2 ring-[#236BCE]/35' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => (isTrackActive ? togglePlay() : playTrack(track, list))}
                      className="relative w-16 h-16 rounded-2xl overflow-hidden shrink-0 bg-[#F5F7FA]"
                    >
                      <SmartImage
                        src={track.coverUrl || track.originalCoverUrl}
                        mobileSrc={track.mobileThumbnailUrl}
                        fallbackSrc={track.originalCoverUrl || track.ogImageUrl}
                        variant="thumb"
                        priority={idx < 3}
                        alt={track.imageAlt || track.title}
                        fallbackLabel={track.title}
                        fallbackType="music"
                        className="w-full h-full object-cover"
                      />
                      <ZedvevoWatermark position="top-left" size="xs" />
                      <span
                        className={`absolute inset-0 bg-[#071B3A]/45 flex items-center justify-center transition-opacity ${
                          isTrackActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isTrackActive && isPlaying ? (
                          <Pause className="w-6 h-6 text-white fill-current" />
                        ) : (
                          <Play className="w-6 h-6 text-white fill-current ml-0.5" />
                        )}
                      </span>
                    </button>

                    <div className="flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => (isTrackActive ? togglePlay() : playTrack(track, list))}
                        className="font-bold text-sm text-[#071B3A] hover:text-[#236BCE] truncate block w-full text-left"
                      >
                        #{idx + 1} · {track.title}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectArtist(track.artistId)}
                        className="text-xs text-[#5A6B82] hover:text-[#236BCE] truncate block text-left"
                      >
                        {track.artistName}
                        {track.featuring ? ` ft. ${track.featuring}` : ''}
                      </button>
                      <p className="text-[11px] text-[#5A6B82] mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>{formatViewsMetric(track.plays)}</span>
                        <span>·</span>
                        <span>{formatLikesMetric(track.likes)}</span>
                        {track.releaseDate && (
                          <>
                            <span>·</span>
                            <span>{track.releaseDate}</span>
                          </>
                        )}
                        {(track.jingleApplied || track.jingleUrl) && (
                          <span title="Zedvevo Jingle Mix" className="inline-flex">
                            <CheckCircle2 className="w-3 h-3 text-[#236BCE] shrink-0" />
                          </span>
                        )}
                      </p>
                      {typeof dlPct === 'number' && (
                        <div className="mt-1.5 w-full h-1 bg-[#EDF3FC] rounded-full overflow-hidden">
                          <div className="h-full bg-[#236BCE]" style={{ width: `${dlPct}%` }} />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void likeTrack(track.id)}
                        aria-label="Like track"
                        className={`min-h-[38px] min-w-[34px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-[#EDF3FC] ${
                          isLiked ? 'text-[#236BCE]' : 'text-[#5A6B82]'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShareTrack(track)}
                        aria-label="Share track"
                        title="Share Song Link"
                        className="min-h-[38px] min-w-[34px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#236BCE]"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlaylistModalTrack(track)}
                        aria-label="Add to playlist"
                        title="Add to Playlist"
                        className="hidden sm:flex min-h-[38px] min-w-[36px] rounded-xl items-center justify-center text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A]"
                      >
                        <ListPlus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectTrack(track)}
                        aria-label="Lyrics & Info"
                        title="Lyrics & Related"
                        className="min-h-[38px] min-w-[34px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A]"
                      >
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadClick(track)}
                        disabled={!canDownload}
                        aria-label="Download track"
                        title={canDownload ? 'Download MP3 with Zedvevo Jingle' : 'Downloads disabled by artist'}
                        className={`min-h-[38px] min-w-[34px] sm:min-w-[36px] rounded-xl flex items-center justify-center relative ${
                          !canDownload
                            ? 'text-[#94A3B8] hover:bg-[#F5F7FA] cursor-not-allowed'
                            : 'text-[#071B3A] hover:bg-[#EDF3FC]'
                        }`}
                      >
                        {!canDownload ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            {typeof dlPct === 'number' && (
                              <span className="absolute -bottom-0.5 text-[8px] font-bold text-[#236BCE] tabular-nums">
                                {dlPct}%
                              </span>
                            )}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <AdSlot placement="music_discovery" />
        </>
      )}

      {/* Track Lyrics, Queue & Related Modal */}
      {inspectTrack && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-lg w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center gap-3">
              <SmartImage
                src={inspectTrack.coverUrl}
                mobileSrc={inspectTrack.mobileThumbnailUrl}
                variant="thumb"
                alt={inspectTrack.imageAlt || inspectTrack.title}
                fallbackLabel={inspectTrack.title}
                fallbackType="music"
                className="w-16 h-16 rounded-2xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-lg text-[#071B3A] truncate">{inspectTrack.title}</h3>
                <p className="text-xs text-[#5A6B82]">
                  {inspectTrack.artistName} · {inspectTrack.genre} · {inspectTrack.duration}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTrack(null)}
                className="text-xs font-bold text-[#5A6B82] hover:text-[#071B3A]"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  playTrack(inspectTrack, list);
                  setInspectTrack(null);
                }}
                className="bg-[#071B3A] text-white text-xs font-bold px-4 py-2 rounded-xl inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Play Now
              </button>
              <button
                type="button"
                onClick={() => {
                  addToQueue(inspectTrack);
                  setActionMsg(`Added "${inspectTrack.title}" to playback queue.`);
                  setInspectTrack(null);
                }}
                className="bg-[#EDF3FC] text-[#071B3A] text-xs font-bold px-4 py-2 rounded-xl inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add to Queue
              </button>
              <button
                type="button"
                onClick={() => void handleShareTrack(inspectTrack)}
                className="bg-[#F5F7FA] border border-[#DCE6F2] text-[#071B3A] text-xs font-bold px-4 py-2 rounded-xl inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 text-[#236BCE]" /> Share Song
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleReportTrack(inspectTrack);
                  setInspectTrack(null);
                }}
                className="bg-amber-50 text-amber-800 text-xs font-bold px-3 py-2 rounded-xl inline-flex items-center gap-1.5"
              >
                <Flag className="w-3.5 h-3.5" /> Report
              </button>
            </div>

            <div className="bg-[#F5F7FA] rounded-2xl p-4 space-y-1.5">
              <h4 className="text-xs font-bold text-[#071B3A]">Lyrics &amp; Credits</h4>
              <p className="text-xs text-[#142238] whitespace-pre-line leading-relaxed">
                {inspectTrack.lyrics || inspectTrack.description || 'No lyrics added for this release.'}
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#071B3A] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#236BCE]" /> Related Songs
              </h4>
              {tracks
                .filter(
                  (t) =>
                    t.id !== inspectTrack.id &&
                    (t.genre === inspectTrack.genre || t.artistId === inspectTrack.artistId)
                )
                .slice(0, 4)
                .map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => {
                      playTrack(rel, tracks);
                      setInspectTrack(null);
                    }}
                    className="w-full text-left flex items-center justify-between p-2.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC]"
                  >
                    <span className="text-xs font-bold text-[#071B3A] truncate">
                      {rel.title} — {rel.artistName}
                    </span>
                    <Play className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Add to Playlist Modal */}
      {playlistModalTrack && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ios-sheet max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#071B3A]">Save to Playlist</h3>
              <button
                type="button"
                onClick={() => setPlaylistModalTrack(null)}
                className="text-xs font-bold text-[#5A6B82]"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-[#5A6B82]">
              Track: <strong className="text-[#071B3A]">{playlistModalTrack.title}</strong>
            </p>

            {myPlaylists.length > 0 && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {myPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={async () => {
                      await addTrackToPlaylist(pl.id, playlistModalTrack.id);
                      setActionMsg(`Added "${playlistModalTrack.title}" to "${pl.title}".`);
                      setPlaylistModalTrack(null);
                    }}
                    className="w-full text-left flex items-center justify-between p-3 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] text-xs font-bold text-[#071B3A]"
                  >
                    <span className="truncate">{pl.title}</span>
                    <span className="text-[#236BCE]">+ Add</span>
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleCreatePlaylistAndAdd} className="pt-2 border-t border-[#DCE6F2] space-y-2">
              <label className="text-xs font-bold text-[#071B3A] block">Or Create New Playlist</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newPlaylistTitle}
                  onChange={(e) => setNewPlaylistTitle(e.target.value)}
                  placeholder="Playlist name..."
                  className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#236BCE]"
                />
                <button
                  type="submit"
                  className="bg-[#071B3A] text-white font-bold px-4 py-2 rounded-xl text-xs"
                >
                  Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
