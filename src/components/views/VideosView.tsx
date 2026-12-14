import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  Video as VideoIcon,
  Heart,
  Upload,
  RefreshCw,
  CheckCircle2,
  Search,
  Bookmark,
  Clock,
  Tv,
  Sparkles,
  Share2,
  Check,
  X,
} from 'lucide-react';
import { useZedvevo, toMillis } from '../../context/ZedvevoContext';
import { VideoItem, YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';

interface VideosViewProps {
  setActiveTab: (tab: string) => void;
}

const VIDEO_TOPICS = [
  { label: 'Zambian Music', query: 'Zambian music video official' },
  { label: 'Zed Beats', query: 'Zed beats Zambian hip hop' },
  { label: 'Afrobeats', query: 'African Afrobeats music video official' },
  { label: 'Gospel Zambia', query: 'Zambian gospel music video' },
  { label: 'Live Sessions', query: 'Zambian live performance music' },
];

export const VideosView: React.FC<VideosViewProps> = ({ setActiveTab }) => {
  const {
    videos,
    watchHistory,
    likedVideoIds,
    savedVideoIds,
    likedVideoBookmarks,
    savedVideoBookmarks,
    toggleLikeVideoBookmark,
    toggleSaveVideoBookmark,
    recordVideoView,
    firebaseUser,
    openAuthModal,
    officialZedvevoVideos,
    loadingOfficialVideos,
    fetchOfficialChannelVideos,
    youtubeDiscoverVideos,
    loadingYouTubeDiscover,
    youtubeDiscoverQuery,
    youtubeDiscoverError,
    selectedPlayVideo,
    clearSelectedPlayVideo,
    searchYouTubeDiscover,
    uploadVideoRecord,
  } = useZedvevo();

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedCinemaVideo, setSelectedCinemaVideo] = useState<YouTubeChannelVideo | null>(null);
  const [videoFeedTab, setVideoFeedTab] = useState<
    'discover' | 'trending' | 'latest' | 'music_videos' | 'artist_videos' | 'recommended' | 'channels' | 'history' | 'liked' | 'saved'
  >('discover');
  const [selectedChannelFilter, setSelectedChannelFilter] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [shareModalVideo, setShareModalVideo] = useState<{ title: string; artist: string; youtubeId: string; thumbnailUrl: string } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  useEffect(() => {
    if (!selectedPlayVideo) return;
    if (selectedPlayVideo.kind === 'zedvevo') {
      setSelectedCinemaVideo(null);
      setSelectedVideoId(selectedPlayVideo.id);
    } else {
      setSelectedCinemaVideo(selectedPlayVideo.video);
      setSelectedVideoId(null);
    }
    clearSelectedPlayVideo();
  }, [selectedPlayVideo]);

  const combinedExternalFeed = useMemo(() => {
    const map = new Map<string, YouTubeChannelVideo>();
    officialZedvevoVideos.forEach((v) => map.set(v.youtubeId, v));
    youtubeDiscoverVideos.forEach((v) => {
      if (!map.has(v.youtubeId)) map.set(v.youtubeId, v);
    });
    return Array.from(map.values());
  }, [officialZedvevoVideos, youtubeDiscoverVideos]);

  const activeVideo: VideoItem | null = selectedCinemaVideo
    ? null
    : videos.find((v) => v.id === selectedVideoId) || (selectedVideoId ? null : videos[0] || null);
  const activeEmbedVideo: YouTubeChannelVideo | null =
    selectedCinemaVideo || (!activeVideo && combinedExternalFeed.length > 0 ? combinedExternalFeed[0] : null);

  useEffect(() => {
    if (activeVideo) {
      recordVideoView(activeVideo.id);
    }
  }, [activeVideo?.id]);

  const handleSearchVideos = async (e: React.FormEvent) => {
    e.preventDefault();
    const list = await searchYouTubeDiscover(searchInput || 'Zambian music video official');
    if (list.length > 0) {
      setSelectedCinemaVideo(list[0]);
      setSelectedVideoId(null);
    }
  };

  const handleSelectEmbedVideo = (vid: YouTubeChannelVideo) => {
    setSelectedCinemaVideo(vid);
    setSelectedVideoId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePublishToCatalog = async (vid: YouTubeChannelVideo) => {
    setActionMsg('');
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    setSavingId(vid.youtubeId);
    try {
      await uploadVideoRecord({
        title: vid.title,
        thumbnailUrl: vid.thumbnailUrl,
        youtubeId: vid.youtubeId,
        sourceType: 'youtube',
        category: 'music',
        duration: vid.duration || undefined,
        description: vid.description || undefined,
        channelName: vid.channelTitle || 'Zedvevo Videos',
      });
      setActionMsg(`"${vid.title}" saved to Zedvevo Videos.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to save video to Zedvevo.');
    } finally {
      setSavingId(null);
    }
  };

  const allChannels = Array.from(
    new Set([
      ...videos.map((v) => v.channelName || v.artistName),
      ...combinedExternalFeed.map((v) => v.channelTitle),
    ].filter(Boolean))
  );

  let catalogVideos = [...videos];
  if (videoFeedTab === 'trending') {
    catalogVideos.sort((a, b) => b.views - a.views);
  } else if (videoFeedTab === 'latest') {
    catalogVideos.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } else if (videoFeedTab === 'music_videos') {
    catalogVideos = catalogVideos.filter((v) => v.category === 'music');
  } else if (videoFeedTab === 'artist_videos') {
    catalogVideos = catalogVideos.filter((v) => v.sourceType === 'device' || v.featured || v.channelName === 'Zedvevo Videos');
  } else if (videoFeedTab === 'recommended') {
    const rec = catalogVideos.filter((v) => v.recommended || v.featured);
    catalogVideos = rec.length > 0 ? rec : catalogVideos;
  } else if (videoFeedTab === 'channels' && selectedChannelFilter !== 'All') {
    catalogVideos = catalogVideos.filter(
      (v) => (v.channelName || v.artistName).toLowerCase() === selectedChannelFilter.toLowerCase()
    );
  }

  const embedOrigin = typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';

  const currentVidBookmarkId = activeEmbedVideo
    ? `yt_${activeEmbedVideo.youtubeId}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80)
    : activeVideo
      ? activeVideo.id
      : '';
  const isCurrentLiked = currentVidBookmarkId ? likedVideoIds.has(currentVidBookmarkId) : false;
  const isCurrentSaved = currentVidBookmarkId ? savedVideoIds.has(currentVidBookmarkId) : false;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-[#071B3A] flex items-center gap-2">
            <VideoIcon className="w-7 h-7 text-[#236BCE]" /> Zedvevo Videos
          </h2>
          <p className="text-sm text-[#5A6B82] mt-1">
            Stream music videos, official artist visuals, and live sessions directly inside the Zedvevo Cinema Player.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOfficialChannelVideos()}
            disabled={loadingOfficialVideos}
            className="bg-white hover:bg-[#EDF3FC] text-[#071B3A] border border-[#DCE6F2] font-bold px-4 py-2.5 rounded-2xl text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#236BCE] ${loadingOfficialVideos ? 'animate-spin' : ''}`} />
            Refresh Videos
          </button>

          <button
            type="button"
            onClick={() => (firebaseUser ? setActiveTab('artist_dashboard') : openAuthModal('register'))}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-4 py-2.5 rounded-2xl text-xs flex items-center gap-1.5 shadow-sm"
          >
            <Upload className="w-3.5 h-3.5" /> Upload Video (K12)
          </button>
        </div>
      </div>

      {/* Video Search & Topics */}
      <div className="ios-card p-4 space-y-3">
        <form onSubmit={handleSearchVideos} className="flex items-center gap-2">
          <div className="flex items-center gap-2.5 flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl px-3.5 py-2.5 focus-within:border-[#236BCE]">
            <Search className="w-4 h-4 text-[#5A6B82] shrink-0" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search videos, artists, or live sessions..."
              className="w-full bg-transparent text-xs md:text-sm focus:outline-none text-[#142238]"
            />
          </div>
          <button
            type="submit"
            disabled={loadingYouTubeDiscover}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-4 py-2.5 rounded-2xl text-xs shrink-0"
          >
            {loadingYouTubeDiscover ? 'Searching...' : 'Search'}
          </button>
        </form>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {VIDEO_TOPICS.map((topic) => (
            <button
              key={topic.query}
              type="button"
              onClick={() => {
                setSearchInput(topic.query);
                void searchYouTubeDiscover(topic.query);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                youtubeDiscoverQuery.toLowerCase() === topic.query.toLowerCase()
                  ? 'bg-[#236BCE] text-white'
                  : 'bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A]'
              }`}
            >
              {topic.label}
            </button>
          ))}
        </div>
      </div>

      {/* Zedvevo Navy Cinema Player */}
      {activeEmbedVideo ? (
        <div className="bg-[#071B3A] rounded-[28px] overflow-hidden shadow-2xl border border-[#102D52]">
          <div className="px-5 py-2.5 bg-[#041126] flex items-center justify-between text-xs text-blue-200 border-b border-white/10">
            <span className="font-bold inline-flex items-center gap-1.5 text-white">
              <Tv className="w-4 h-4 text-[#236BCE]" /> Zedvevo Cinema Player
            </span>
            <span className="text-[11px] text-[#8FB8FF] font-semibold">Streaming HD</span>
          </div>
          <div className="relative aspect-video w-full bg-black">
            <iframe
              key={activeEmbedVideo.youtubeId}
              src={`https://www.youtube.com/embed/${activeEmbedVideo.youtubeId}?enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1${embedOrigin ? `&origin=${embedOrigin}` : ''}`}
              title={activeEmbedVideo.title}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
          <div className="p-5 md:p-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#8FB8FF] flex items-center gap-1.5">
                {activeEmbedVideo.channelTitle || 'Zedvevo Videos'}
              </p>
              <h3 className="text-lg md:text-xl font-bold mt-1">{activeEmbedVideo.title}</h3>
              <p className="text-xs text-blue-200/75 mt-1 tabular-nums">
                {activeEmbedVideo.viewCount > 0 ? `${activeEmbedVideo.viewCount.toLocaleString()} views` : 'Streaming on Zedvevo'}
                {activeEmbedVideo.publishedAt ? ` · ${activeEmbedVideo.publishedAt}` : ''}
                {activeEmbedVideo.duration ? ` · ${activeEmbedVideo.duration}` : ''}
              </p>
              {activeEmbedVideo.description && (
                <p className="text-sm text-blue-100/80 mt-2 max-w-2xl line-clamp-2">{activeEmbedVideo.description}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
              <button
                type="button"
                onClick={() =>
                  void toggleLikeVideoBookmark({
                    videoId: currentVidBookmarkId,
                    youtubeId: activeEmbedVideo.youtubeId,
                    title: activeEmbedVideo.title,
                    artistName: activeEmbedVideo.channelTitle,
                    thumbnailUrl: activeEmbedVideo.thumbnailUrl,
                  })
                }
                className={`px-4 py-2.5 rounded-2xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors ${
                  isCurrentLiked ? 'bg-[#236BCE] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${isCurrentLiked ? 'fill-current' : ''}`} />
                {isCurrentLiked ? 'Liked' : 'Like'}
              </button>

              <button
                type="button"
                onClick={() =>
                  void toggleSaveVideoBookmark({
                    videoId: currentVidBookmarkId,
                    youtubeId: activeEmbedVideo.youtubeId,
                    title: activeEmbedVideo.title,
                    artistName: activeEmbedVideo.channelTitle,
                    thumbnailUrl: activeEmbedVideo.thumbnailUrl,
                  })
                }
                className={`px-4 py-2.5 rounded-2xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors ${
                  isCurrentSaved ? 'bg-[#236BCE] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isCurrentSaved ? 'fill-current' : ''}`} />
                {isCurrentSaved ? 'Saved' : 'Save'}
              </button>

              <button
                type="button"
                onClick={() =>
                  setShareModalVideo({
                    title: activeEmbedVideo.title,
                    artist: activeEmbedVideo.channelTitle || 'Zedvevo Videos',
                    youtubeId: activeEmbedVideo.youtubeId,
                    thumbnailUrl: `https://img.youtube.com/vi/${activeEmbedVideo.youtubeId}/hqdefault.jpg`,
                  })
                }
                className="px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>

              {!videos.some((v) => v.youtubeId === activeEmbedVideo.youtubeId) &&
                activeEmbedVideo.privacyStatus !== 'private' && (
                  <button
                    type="button"
                    disabled={savingId === activeEmbedVideo.youtubeId}
                    onClick={() => void handlePublishToCatalog(activeEmbedVideo)}
                    className="px-4 py-2.5 rounded-2xl bg-white text-[#071B3A] hover:bg-blue-50 font-bold text-xs"
                  >
                    {savingId === activeEmbedVideo.youtubeId ? 'Adding...' : '+ Add to Catalog'}
                  </button>
                )}
            </div>
          </div>
        </div>
      ) : activeVideo ? (
        <div className="bg-[#071B3A] rounded-[28px] overflow-hidden shadow-2xl border border-[#102D52]">
          <div className="px-5 py-2.5 bg-[#041126] flex items-center justify-between text-xs text-blue-200 border-b border-white/10">
            <span className="font-bold inline-flex items-center gap-1.5 text-white">
              <Tv className="w-4 h-4 text-[#236BCE]" /> Zedvevo Cinema Player
            </span>
            <span className="text-[11px] text-[#8FB8FF] font-semibold capitalize">Zedvevo HD Video</span>
          </div>
          <div className="relative aspect-video w-full bg-black">
            {activeVideo.sourceType === 'device' && activeVideo.videoUrl ? (
              <video
                key={activeVideo.id}
                src={activeVideo.videoUrl}
                poster={activeVideo.thumbnailUrl}
                controls
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            ) : activeVideo.youtubeId ? (
              <iframe
                key={activeVideo.id}
                src={`https://www.youtube.com/embed/${activeVideo.youtubeId}?enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1${embedOrigin ? `&origin=${embedOrigin}` : ''}`}
                title={activeVideo.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-blue-200 text-sm">
                Video source unavailable
              </div>
            )}
          </div>
          <div className="p-5 md:p-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#8FB8FF] capitalize">
                {activeVideo.category} · {activeVideo.channelName || activeVideo.artistName}
              </p>
              <h3 className="text-lg md:text-xl font-bold mt-1">{activeVideo.title}</h3>
              <p className="text-xs text-blue-200/75 mt-1 tabular-nums">
                {activeVideo.artistName} · {activeVideo.views.toLocaleString()} views · {activeVideo.releaseDate}
              </p>
              {activeVideo.description && <p className="text-sm text-blue-100/80 mt-2 max-w-2xl">{activeVideo.description}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
              <button
                type="button"
                onClick={() =>
                  void toggleLikeVideoBookmark({
                    videoId: activeVideo.id,
                    youtubeId: activeVideo.youtubeId,
                    title: activeVideo.title,
                    artistName: activeVideo.artistName,
                    thumbnailUrl: activeVideo.thumbnailUrl,
                    zedvevoVideoId: activeVideo.id,
                  })
                }
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl font-bold text-xs ${
                  isCurrentLiked ? 'bg-[#236BCE] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${isCurrentLiked ? 'fill-current' : ''}`} />
                <span className="tabular-nums">{activeVideo.likes.toLocaleString()}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void toggleSaveVideoBookmark({
                    videoId: activeVideo.id,
                    youtubeId: activeVideo.youtubeId,
                    title: activeVideo.title,
                    artistName: activeVideo.artistName,
                    thumbnailUrl: activeVideo.thumbnailUrl,
                  })
                }
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl font-bold text-xs ${
                  isCurrentSaved ? 'bg-[#236BCE] text-white' : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isCurrentSaved ? 'fill-current' : ''}`} />
                {isCurrentSaved ? 'Saved' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      ) : loadingYouTubeDiscover ? (
        <div className="ios-card p-10 text-center space-y-2">
          <div className="h-48 rounded-2xl ios-skeleton" />
        </div>
      ) : (
        <div className="ios-card p-10 text-center space-y-3">
          <p className="text-base font-bold text-[#071B3A]">No videos loaded yet</p>
          <p className="text-xs text-[#5A6B82]">
            {youtubeDiscoverError || 'Search above or upload a video from your device in Artist Studio.'}
          </p>
        </div>
      )}

      {actionMsg && (
        <p className="text-xs font-semibold text-[#071B3A] bg-[#EDF3FC] border border-[#236BCE]/30 px-4 py-2.5 rounded-2xl">
          {actionMsg}
        </p>
      )}

      <AdSlot placement="videos" />
      <AdSlot placement="videos_between_collections" />

      {/* Video Section Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'discover', label: 'All Videos' },
            { id: 'trending', label: 'Trending Videos' },
            { id: 'latest', label: 'Latest Uploads' },
            { id: 'music_videos', label: 'Music Videos' },
            { id: 'artist_videos', label: 'Artist Videos' },
            { id: 'recommended', label: 'Recommended' },
            { id: 'channels', label: 'Creator Channels' },
            { id: 'history', label: `Watch History (${watchHistory.length})` },
            { id: 'liked', label: `Liked (${likedVideoBookmarks.length})` },
            { id: 'saved', label: `Saved (${savedVideoBookmarks.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setVideoFeedTab(tab.id)}
            className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-colors ${
              videoFeedTab === tab.id
                ? 'bg-[#071B3A] text-white'
                : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {videoFeedTab === 'history' && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#236BCE]" /> Watch History
          </h3>
          {watchHistory.length === 0 ? (
            <div className="ios-card p-6 text-xs text-[#5A6B82]">
              Videos you watch inside Zedvevo appear here.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {watchHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.youtubeId && !videos.some((v) => v.id === item.videoId)) {
                      handleSelectEmbedVideo({
                        youtubeId: item.youtubeId,
                        title: item.title,
                        description: '',
                        thumbnailUrl: item.thumbnailUrl,
                        channelTitle: item.artistName,
                        publishedAt: '',
                        duration: '',
                        viewCount: 0,
                        likeCount: 0,
                        privacyStatus: 'public',
                      });
                    } else {
                      setSelectedCinemaVideo(null);
                      setSelectedVideoId(item.videoId);
                    }
                  }}
                  className="text-left ios-card overflow-hidden card-3d"
                >
                  <div className="aspect-video bg-[#071B3A]">
                    <img src={item.thumbnailUrl} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  </div>
                  <div className="p-3.5">
                    <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{item.title}</h4>
                    <p className="text-xs text-[#5A6B82] mt-0.5 truncate">{item.artistName}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {(videoFeedTab === 'liked' || videoFeedTab === 'saved') && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#071B3A]">
            {videoFeedTab === 'liked' ? 'Liked Videos' : 'Saved Videos'}
          </h3>
          {(videoFeedTab === 'liked' ? likedVideoBookmarks : savedVideoBookmarks).length === 0 ? (
            <div className="ios-card p-6 text-xs text-[#5A6B82]">
              No {videoFeedTab} videos yet. Tap Like or Save on the video player above.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(videoFeedTab === 'liked' ? likedVideoBookmarks : savedVideoBookmarks).map((bm) => (
                <button
                  key={bm.videoId}
                  type="button"
                  onClick={() => {
                    if (bm.youtubeId && !videos.some((v) => v.id === bm.videoId)) {
                      handleSelectEmbedVideo({
                        youtubeId: bm.youtubeId,
                        title: bm.title || 'Zedvevo Video',
                        description: '',
                        thumbnailUrl: bm.thumbnailUrl || '',
                        channelTitle: bm.artistName || 'Creator',
                        publishedAt: '',
                        duration: '',
                        viewCount: 0,
                        likeCount: 0,
                        privacyStatus: 'public',
                      });
                    } else {
                      setSelectedCinemaVideo(null);
                      setSelectedVideoId(bm.videoId);
                    }
                  }}
                  className="text-left ios-card overflow-hidden card-3d"
                >
                  <div className="aspect-video bg-[#071B3A]">
                    <img
                      src={bm.thumbnailUrl}
                      alt={bm.title || 'Video'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3.5">
                    <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{bm.title}</h4>
                    <p className="text-xs text-[#5A6B82] mt-0.5 truncate">{bm.artistName}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {videoFeedTab === 'channels' && allChannels.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {['All', ...allChannels].map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setSelectedChannelFilter(ch)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                selectedChannelFilter === ch
                  ? 'bg-[#236BCE] text-white'
                  : 'bg-white text-[#5A6B82] border border-[#DCE6F2]'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>
      )}

      {/* Published Zedvevo Video Catalog */}
      {!['history', 'liked', 'saved'].includes(videoFeedTab) && catalogVideos.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#236BCE]" /> Published on Zedvevo
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {catalogVideos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => {
                  setSelectedCinemaVideo(null);
                  setSelectedVideoId(video.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`text-left ios-card overflow-hidden card-3d group ${
                  activeVideo?.id === video.id ? 'ring-2 ring-[#236BCE]/35' : ''
                }`}
              >
                <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-[#071B3A]/25 flex items-center justify-center group-hover:bg-[#071B3A]/45 transition-colors">
                    <span className="w-11 h-11 rounded-full bg-[#236BCE] text-white flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                  </div>
                  {video.duration && (
                    <span className="absolute bottom-2 right-2 bg-[#071B3A]/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums">
                      {video.duration}
                    </span>
                  )}
                </div>
                <div className="p-4">
                  <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{video.title}</h4>
                  <p className="text-xs text-[#5A6B82] mt-1 tabular-nums">
                    {video.channelName || video.artistName} · {video.views.toLocaleString()} views · {video.category}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Official Zedvevo Videos & Featured Streams */}
      {!['history', 'liked', 'saved'].includes(videoFeedTab) && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Tv className="w-5 h-5 text-[#236BCE]" /> Official Zedvevo Videos &amp; Discovery
              </h3>
              <p className="text-xs text-[#5A6B82]">
                Streaming official artist releases and live search for “{youtubeDiscoverQuery}”.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void searchYouTubeDiscover(youtubeDiscoverQuery)}
              disabled={loadingYouTubeDiscover}
              className="text-xs font-bold text-[#071B3A] bg-white border border-[#DCE6F2] px-3.5 py-2 rounded-2xl inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingYouTubeDiscover ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>

          {loadingYouTubeDiscover && combinedExternalFeed.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="ios-card overflow-hidden">
                  <div className="aspect-video ios-skeleton" />
                  <div className="p-4 space-y-2">
                    <div className="h-3.5 ios-skeleton rounded w-3/4" />
                    <div className="h-3 ios-skeleton rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : youtubeDiscoverError && combinedExternalFeed.length === 0 ? (
            <div className="ios-card p-6 text-center space-y-2">
              <p className="text-xs font-semibold text-[#071B3A]">{youtubeDiscoverError}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {combinedExternalFeed
                .filter(
                  (vid) =>
                    videoFeedTab !== 'channels' ||
                    selectedChannelFilter === 'All' ||
                    vid.channelTitle.toLowerCase() === selectedChannelFilter.toLowerCase()
                )
                .map((vid) => {
                  const alreadyOnZedvevo = videos.some((v) => v.youtubeId === vid.youtubeId);
                  const isSelected = activeEmbedVideo?.youtubeId === vid.youtubeId;
                  return (
                    <div
                      key={vid.youtubeId}
                      className={`ios-card overflow-hidden flex flex-col justify-between card-3d ${
                        isSelected ? 'ring-2 ring-[#236BCE]/35' : ''
                      }`}
                    >
                      <button type="button" onClick={() => handleSelectEmbedVideo(vid)} className="text-left group block w-full">
                        <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-[#071B3A]/25 flex items-center justify-center group-hover:bg-[#071B3A]/45 transition-colors">
                            <span className="w-11 h-11 rounded-full bg-[#236BCE] text-white flex items-center justify-center shadow-lg">
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </span>
                          </div>
                          {vid.duration && (
                            <span className="absolute bottom-2 right-2 bg-[#071B3A]/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums">
                              {vid.duration}
                            </span>
                          )}
                        </div>
                        <div className="p-4">
                          <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{vid.title}</h4>
                          <p className="text-xs text-[#5A6B82] mt-1 tabular-nums line-clamp-1">
                            {vid.channelTitle || 'Zedvevo Videos'}
                            {vid.viewCount > 0 ? ` · ${vid.viewCount.toLocaleString()} views` : ''}
                            {vid.publishedAt ? ` · ${vid.publishedAt}` : ''}
                          </p>
                        </div>
                      </button>

                      <div className="px-4 pb-3.5 flex items-center justify-between gap-2">
                        {alreadyOnZedvevo ? (
                          <span className="text-[11px] font-bold text-[#102D52] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#236BCE]" /> In Zedvevo Catalog
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={savingId === vid.youtubeId}
                            onClick={() => void handlePublishToCatalog(vid)}
                            className="text-[11px] font-bold text-[#236BCE] hover:underline"
                          >
                            {savingId === vid.youtubeId ? 'Saving...' : '+ Add to Catalog'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSelectEmbedVideo(vid)}
                          className="text-[11px] font-bold text-[#071B3A] hover:text-[#236BCE]"
                        >
                          Watch Now
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}
      <AdSlot placement="videos_discovery" />

      {shareModalVideo && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 space-y-4 shadow-2xl text-[#071B3A]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold flex items-center gap-2">
                <Share2 className="w-5 h-5 text-[#236BCE]" /> Share Video via Zedvevo Slug
              </h3>
              <button
                type="button"
                onClick={() => setShareModalVideo(null)}
                className="w-8 h-8 rounded-full bg-[#EDF3FC] text-[#071B3A] flex items-center justify-center hover:bg-[#DCE6F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3.5 bg-[#F5F7FA] p-3 rounded-2xl border border-[#DCE6F2]">
              <img
                src={shareModalVideo.thumbnailUrl}
                alt={shareModalVideo.title}
                referrerPolicy="no-referrer"
                className="w-20 h-14 rounded-xl object-cover shrink-0 ring-1 ring-[#DCE6F2]"
              />
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold truncate">{shareModalVideo.title}</h4>
                <p className="text-[11px] text-[#5A6B82] truncate">{shareModalVideo.artist}</p>
                <span className="text-[10px] font-semibold text-[#236BCE] mt-0.5 block">Real YouTube Thumbnail Preview</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#5A6B82]">Zedvevo Shareable Slug Link</label>
              <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-2">
                <input
                  type="text"
                  readOnly
                  value={`${window.location.origin}/?shareVideo=${shareModalVideo.youtubeId}`}
                  className="w-full bg-transparent text-xs text-[#071B3A] font-mono focus:outline-none px-2"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const slugUrl = `${window.location.origin}/?shareVideo=${shareModalVideo.youtubeId}`;
                    try {
                      await navigator.clipboard.writeText(slugUrl);
                      setShareCopied(true);
                      setTimeout(() => setShareCopied(false), 2500);
                    } catch {
                      // ignore
                    }
                  }}
                  className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-3.5 py-2 rounded-xl text-xs shrink-0 flex items-center gap-1.5"
                >
                  {shareCopied ? <Check className="w-3.5 h-3.5" /> : null}
                  {shareCopied ? 'Copied!' : 'Copy Link'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
