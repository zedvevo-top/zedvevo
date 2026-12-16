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
  MessageSquare,
  CornerDownRight,
  Flag,
  UserPlus,
  UserCheck,
  ChevronDown,
} from 'lucide-react';
import { useZedvevo, toMillis, buildPublicShareUrl, makeContentSlug } from '../../context/ZedvevoContext';
import { VideoComment, VideoItem, YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import { registerShareMetadata } from '../../services/uploadService';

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
    profiles,
    watchHistory,
    likedVideoIds,
    savedVideoIds,
    likedVideoBookmarks,
    savedVideoBookmarks,
    followedArtistIds,
    toggleFollowArtist,
    toggleLikeVideoBookmark,
    toggleSaveVideoBookmark,
    recordVideoView,
    fetchVideoComments,
    addVideoComment,
    shareContent,
    submitContentReport,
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
    adminSettings,
    isAdmin,
  } = useZedvevo();

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedCinemaVideo, setSelectedCinemaVideo] = useState<YouTubeChannelVideo | null>(null);
  const [videoFeedTab, setVideoFeedTab] = useState<
    'discover' | 'most_viewed' | 'trending' | 'latest' | 'following' | 'music_videos' | 'artist_videos' | 'recommended' | 'channels' | 'history' | 'liked' | 'saved'
  >('discover');
  const [selectedChannelFilter, setSelectedChannelFilter] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(24);

  const [shareModalVideo, setShareModalVideo] = useState<{
    id: string;
    slug: string;
    title: string;
    artist: string;
    youtubeId?: string;
    thumbnailUrl: string;
    shareUrl: string;
  } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const [videoComments, setVideoComments] = useState<VideoComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ commentId: string; userName: string; userId: string } | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Copyright infringement');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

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
  }, [selectedPlayVideo, clearSelectedPlayVideo]);

  const combinedExternalFeed = useMemo(() => {
    const map = new Map<string, YouTubeChannelVideo>();
    officialZedvevoVideos.forEach((v) => map.set(v.youtubeId, v));
    if (adminSettings.enableYouTubeDiscovery !== false) {
      youtubeDiscoverVideos.forEach((v) => {
        if (!map.has(v.youtubeId)) map.set(v.youtubeId, v);
      });
    }
    return Array.from(map.values());
  }, [officialZedvevoVideos, youtubeDiscoverVideos, adminSettings.enableYouTubeDiscovery]);

  const activeVideo: VideoItem | null = selectedCinemaVideo
    ? null
    : videos.find((v) => v.id === selectedVideoId) || (selectedVideoId ? null : videos[0] || null);
  const activeEmbedVideo: YouTubeChannelVideo | null =
    selectedCinemaVideo || (!activeVideo && combinedExternalFeed.length > 0 ? combinedExternalFeed[0] : null);

  const currentVidBookmarkId = activeEmbedVideo
    ? `yt_${activeEmbedVideo.youtubeId}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80)
    : activeVideo
      ? activeVideo.id
      : '';

  useEffect(() => {
    if (activeVideo) {
      void recordVideoView(activeVideo.id);
    }
  }, [activeVideo?.id]);

  useEffect(() => {
    let active = true;
    if (!currentVidBookmarkId) {
      setVideoComments([]);
      return;
    }
    setLoadingComments(true);
    setReplyingTo(null);
    void fetchVideoComments(currentVidBookmarkId)
      .then((list) => {
        if (active) setVideoComments(list);
      })
      .finally(() => {
        if (active) setLoadingComments(false);
      });
    return () => {
      active = false;
    };
  }, [currentVidBookmarkId]);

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

  const openShareModal = async (params: {
    id: string;
    slug?: string;
    title: string;
    artist: string;
    youtubeId?: string;
    thumbnailUrl: string;
    description?: string;
  }) => {
    const slug = params.slug || (params.youtubeId ? params.youtubeId : makeContentSlug(params.title, params.id));
    const shareUrl = buildPublicShareUrl('video', slug);
    setShareCopied(false);
    setShareModalVideo({
      id: params.id,
      slug,
      title: params.title,
      artist: params.artist,
      youtubeId: params.youtubeId,
      thumbnailUrl: params.thumbnailUrl,
      shareUrl,
    });
    void registerShareMetadata({
      type: 'video',
      id: params.id,
      slug,
      title: params.title,
      description: params.description || `Watch ${params.title} by ${params.artist} on Zedvevo.`,
      imageUrl: params.thumbnailUrl,
      authorName: params.artist,
      youtubeId: params.youtubeId,
    }).catch(() => undefined);
  };

  const handleAddVideoComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentVidBookmarkId || !commentInput.trim()) return;
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    await addVideoComment(
      currentVidBookmarkId,
      commentInput,
      replyingTo
        ? {
            parentCommentId: replyingTo.commentId,
            replyToUserName: replyingTo.userName,
            replyToUserId: replyingTo.userId,
          }
        : undefined
    );
    setCommentInput('');
    setReplyingTo(null);
    const updated = await fetchVideoComments(currentVidBookmarkId);
    setVideoComments(updated);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentVidBookmarkId) return;
    setReportSubmitting(true);
    try {
      await submitContentReport({
        targetType: 'video',
        targetId: currentVidBookmarkId,
        targetTitle: activeEmbedVideo?.title || activeVideo?.title || 'Video',
        reason: reportReason,
        details: reportDetails,
      });
      setReportModalOpen(false);
      setReportDetails('');
      setActionMsg('Report submitted to Zedvevo moderation.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const allChannels = Array.from(
    new Set(
      [
        ...videos.map((v) => v.channelName || v.artistName),
        ...combinedExternalFeed.map((v) => v.channelTitle),
      ].filter(Boolean)
    )
  );

  const followedProfileNames = useMemo(() => {
    const names = new Set<string>();
    profiles.forEach((p) => {
      if (followedArtistIds.has(p.uid)) {
        names.add(p.displayName.toLowerCase());
      }
    });
    return names;
  }, [profiles, followedArtistIds]);

  let catalogVideos = [...videos];
  if (videoFeedTab === 'trending' || videoFeedTab === 'most_viewed') {
    catalogVideos.sort((a, b) => b.views - a.views);
  } else if (videoFeedTab === 'latest') {
    catalogVideos.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } else if (videoFeedTab === 'following') {
    catalogVideos = catalogVideos.filter(
      (v) =>
        followedArtistIds.has(v.artistId) ||
        followedProfileNames.has((v.artistName || '').toLowerCase()) ||
        followedProfileNames.has((v.channelName || '').toLowerCase())
    );
  } else if (videoFeedTab === 'music_videos') {
    catalogVideos = catalogVideos.filter((v) => v.category === 'music');
  } else if (videoFeedTab === 'artist_videos') {
    catalogVideos = catalogVideos.filter(
      (v) => v.sourceType === 'device' || v.sourceType === 'youtube' || v.featured || v.channelName === 'Zedvevo Videos'
    );
  } else if (videoFeedTab === 'recommended') {
    const rec = catalogVideos.filter((v) => v.recommended || v.featured);
    catalogVideos = rec.length > 0 ? rec : catalogVideos;
  } else if (videoFeedTab === 'channels' && selectedChannelFilter !== 'All') {
    catalogVideos = catalogVideos.filter(
      (v) => (v.channelName || v.artistName).toLowerCase() === selectedChannelFilter.toLowerCase()
    );
  }

  const filteredExternalFeed = useMemo(() => {
    let items = [...combinedExternalFeed];
    if (videoFeedTab === 'channels' && selectedChannelFilter !== 'All') {
      items = items.filter((vid) => vid.channelTitle.toLowerCase() === selectedChannelFilter.toLowerCase());
    } else if (videoFeedTab === 'following') {
      items = items.filter((vid) => followedProfileNames.has((vid.channelTitle || '').toLowerCase()));
    } else if (videoFeedTab === 'trending' || videoFeedTab === 'most_viewed') {
      items.sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
    } else if (videoFeedTab === 'latest') {
      items.sort((a, b) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || ''));
    }
    return items;
  }, [combinedExternalFeed, videoFeedTab, selectedChannelFilter, followedProfileNames]);

  const visibleExternalFeed = filteredExternalFeed.slice(0, visibleCount);
  const remainingExternalCount = Math.max(0, filteredExternalFeed.length - visibleExternalFeed.length);

  const embedOrigin = typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';

  const isCurrentLiked = currentVidBookmarkId ? likedVideoIds.has(currentVidBookmarkId) : false;
  const isCurrentSaved = currentVidBookmarkId ? savedVideoIds.has(currentVidBookmarkId) : false;

  const matchedCreatorProfile = useMemo(() => {
    if (activeVideo) {
      return profiles.find((p) => p.uid === activeVideo.artistId) || null;
    }
    if (activeEmbedVideo) {
      const ch = activeEmbedVideo.channelTitle.toLowerCase();
      return profiles.find((p) => p.displayName.toLowerCase() === ch) || null;
    }
    return null;
  }, [activeVideo, activeEmbedVideo, profiles]);

  const followTargetUid = activeVideo?.artistId || matchedCreatorProfile?.uid || null;
  const isFollowingCreator = followTargetUid ? followedArtistIds.has(followTargetUid) : false;

  const topComments = videoComments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map<string, VideoComment[]>();
  videoComments
    .filter((c) => Boolean(c.parentCommentId))
    .forEach((reply) => {
      const pid = reply.parentCommentId!;
      repliesByParent.set(pid, [...(repliesByParent.get(pid) || []), reply]);
    });

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-[#071B3A] flex items-center gap-2">
            <VideoIcon className="w-7 h-7 text-[#236BCE]" /> Zedvevo Videos
          </h2>
          <p className="text-sm text-[#5A6B82] mt-1 tabular-nums">
            Stream all {videos.length + combinedExternalFeed.length} music videos, official @ZedvevoVideos releases, and live sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOfficialChannelVideos(true)}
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
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-[#8FB8FF] flex items-center gap-1.5">
                  {activeEmbedVideo.channelTitle || 'Zedvevo Videos'}
                </p>
                {followTargetUid && followTargetUid !== firebaseUser?.uid && (
                  <button
                    type="button"
                    onClick={() => void toggleFollowArtist(followTargetUid)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 ${
                      isFollowingCreator ? 'bg-[#236BCE] text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {isFollowingCreator ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                    {isFollowingCreator ? 'Unfollow' : 'Follow Creator'}
                  </button>
                )}
              </div>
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
                  void openShareModal({
                    id: currentVidBookmarkId,
                    title: activeEmbedVideo.title,
                    artist: activeEmbedVideo.channelTitle || 'Zedvevo Videos',
                    youtubeId: activeEmbedVideo.youtubeId,
                    thumbnailUrl:
                      activeEmbedVideo.thumbnailUrl ||
                      `https://img.youtube.com/vi/${activeEmbedVideo.youtubeId}/hqdefault.jpg`,
                    description: activeEmbedVideo.description,
                  })
                }
                className="px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>

              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="px-3 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs inline-flex items-center gap-1.5"
                title="Report Video"
              >
                <Flag className="w-4 h-4" />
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
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-[#8FB8FF] capitalize">
                  {activeVideo.category} · {activeVideo.channelName || activeVideo.artistName}
                </p>
                {followTargetUid && followTargetUid !== firebaseUser?.uid && (
                  <button
                    type="button"
                    onClick={() => void toggleFollowArtist(followTargetUid)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 ${
                      isFollowingCreator ? 'bg-[#236BCE] text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {isFollowingCreator ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                    {isFollowingCreator ? 'Unfollow' : 'Follow Creator'}
                  </button>
                )}
              </div>
              <h3 className="text-lg md:text-xl font-bold mt-1">{activeVideo.title}</h3>
              <p className="text-xs text-blue-200/75 mt-1 tabular-nums">
                {activeVideo.artistName} · {activeVideo.views.toLocaleString()} views · {activeVideo.releaseDate}
              </p>
              {activeVideo.description && <p className="text-sm text-blue-100/80 mt-2 max-w-2xl">{activeVideo.description}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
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
              <button
                type="button"
                onClick={() =>
                  void openShareModal({
                    id: activeVideo.id,
                    slug: activeVideo.slug,
                    title: activeVideo.title,
                    artist: activeVideo.artistName,
                    youtubeId: activeVideo.youtubeId,
                    thumbnailUrl: activeVideo.thumbnailUrl,
                    description: activeVideo.description,
                  })
                }
                className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="px-3 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs inline-flex items-center"
                title="Report Video"
              >
                <Flag className="w-4 h-4" />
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

      {/* Video Comments & Replies Section */}
      {currentVidBookmarkId && (
        <div className="ios-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-extrabold text-[#071B3A] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#236BCE]" /> Video Comments ({videoComments.length})
            </h3>
          </div>

          {replyingTo && (
            <div className="flex items-center justify-between bg-[#EDF3FC] text-[#071B3A] text-xs px-3 py-1.5 rounded-xl">
              <span>
                Replying to <strong>@{replyingTo.userName}</strong>
              </span>
              <button type="button" onClick={() => setReplyingTo(null)} className="text-[#236BCE] font-bold">
                Cancel
              </button>
            </div>
          )}

          {adminSettings.allowComments === false && !isAdmin ? (
            <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              Video comments are temporarily paused by the administrator.
            </p>
          ) : (
            <form onSubmit={handleAddVideoComment} className="flex gap-2">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={replyingTo ? `Reply to @${replyingTo.userName}...` : 'Add a comment on this video...'}
                className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3.5 py-2 text-xs text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#236BCE] min-h-[42px]"
              />
              <button
                type="submit"
                className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold text-xs px-4 py-2 rounded-xl min-h-[42px]"
              >
                {replyingTo ? 'Send Reply' : 'Post Comment'}
              </button>
            </form>
          )}

          {loadingComments ? (
            <p className="text-xs text-[#5A6B82]">Loading comments...</p>
          ) : videoComments.length === 0 ? (
            <p className="text-xs text-[#5A6B82]">No comments yet. Be the first to share your reaction.</p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {topComments.map((c) => {
                const replies = repliesByParent.get(c.id) || [];
                return (
                  <div key={c.id} className="space-y-1.5">
                    <div className="bg-[#F5F7FA] rounded-xl px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#071B3A]">{c.userName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyingTo({ commentId: c.id, userName: c.userName, userId: c.userId })
                          }
                          className="text-[11px] font-bold text-[#236BCE] hover:underline"
                        >
                          Reply
                        </button>
                      </div>
                      <p className="text-xs text-[#142238] mt-1">{c.content}</p>
                    </div>
                    {replies.length > 0 && (
                      <div className="pl-5 space-y-1.5 border-l-2 border-[#DCE6F2] ml-2">
                        {replies.map((r) => (
                          <div key={r.id} className="bg-[#F5F7FA] rounded-xl px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#071B3A] flex items-center gap-1">
                                <CornerDownRight className="w-3 h-3 text-[#236BCE]" />
                                {r.userName}
                                {r.replyToUserName && (
                                  <span className="text-[11px] font-normal text-[#5A6B82]">
                                    to @{r.replyToUserName}
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyingTo({ commentId: c.id, userName: r.userName, userId: r.userId })
                                }
                                className="text-[11px] font-bold text-[#236BCE] hover:underline"
                              >
                                Reply
                              </button>
                            </div>
                            <p className="text-xs text-[#142238] mt-0.5">{r.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
            { id: 'discover', label: `All Videos (${videos.length + combinedExternalFeed.length})` },
            { id: 'most_viewed', label: 'Most Viewed' },
            { id: 'trending', label: 'Trending Videos' },
            { id: 'latest', label: 'Latest Uploads' },
            { id: 'following', label: 'Followed Creators' },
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
            onClick={() => {
              setVideoFeedTab(tab.id);
              setVisibleCount(24);
            }}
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
                  <div className="relative aspect-video bg-[#071B3A]">
                    <img src={item.thumbnailUrl} alt={item.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    <ZedvevoWatermark position="top-left" size="xs" />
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
                  <div className="relative aspect-video bg-[#071B3A]">
                    <img
                      src={bm.thumbnailUrl}
                      alt={bm.title || 'Video'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <ZedvevoWatermark position="top-left" size="xs" />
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
            <Sparkles className="w-5 h-5 text-[#236BCE]" /> Published on Zedvevo ({catalogVideos.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {catalogVideos.map((video) => (
              <div
                key={video.id}
                className={`ios-card overflow-hidden card-3d group flex flex-col justify-between ${
                  activeVideo?.id === video.id ? 'ring-2 ring-[#236BCE]/35' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCinemaVideo(null);
                    setSelectedVideoId(video.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="text-left block w-full"
                >
                  <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <ZedvevoWatermark position="top-left" size="xs" />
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
                  <div className="p-4 pb-2">
                    <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{video.title}</h4>
                    <p className="text-xs text-[#5A6B82] mt-1 tabular-nums">
                      {video.channelName || video.artistName} · {video.views.toLocaleString()} views · {video.category}
                    </p>
                  </div>
                </button>
                <div className="px-4 pb-3 flex items-center justify-between text-[11px] font-bold text-[#5A6B82]">
                  <span>{video.likes.toLocaleString()} likes</span>
                  <button
                    type="button"
                    onClick={() =>
                      void openShareModal({
                        id: video.id,
                        slug: video.slug,
                        title: video.title,
                        artist: video.artistName,
                        youtubeId: video.youtubeId,
                        thumbnailUrl: video.thumbnailUrl,
                        description: video.description,
                      })
                    }
                    className="text-[#236BCE] hover:underline inline-flex items-center gap-1"
                  >
                    <Share2 className="w-3 h-3" /> Share
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Official Zedvevo Videos & Featured Streams (ALL paginated without artificial truncation) */}
      {!['history', 'liked', 'saved'].includes(videoFeedTab) && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Tv className="w-5 h-5 text-[#236BCE]" /> Official @ZedvevoVideos &amp; Discovery
              </h3>
              <p className="text-xs text-[#5A6B82] tabular-nums">
                Showing {visibleExternalFeed.length} of {filteredExternalFeed.length} YouTube videos · Query “{youtubeDiscoverQuery}”.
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
          ) : filteredExternalFeed.length === 0 ? (
            <div className="ios-card p-6 text-center space-y-1">
              <p className="text-xs font-semibold text-[#071B3A]">
                {videoFeedTab === 'following'
                  ? 'Follow creators to see their channel uploads here.'
                  : 'No YouTube videos match this filter.'}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {visibleExternalFeed.map((vid) => {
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
                          <ZedvevoWatermark position="top-left" size="xs" />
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

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              void openShareModal({
                                id: `yt_${vid.youtubeId}`,
                                title: vid.title,
                                artist: vid.channelTitle || 'Zedvevo Videos',
                                youtubeId: vid.youtubeId,
                                thumbnailUrl: vid.thumbnailUrl,
                                description: vid.description,
                              })
                            }
                            className="text-[11px] font-bold text-[#5A6B82] hover:text-[#236BCE] inline-flex items-center gap-1"
                          >
                            <Share2 className="w-3 h-3" /> Share
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectEmbedVideo(vid)}
                            className="text-[11px] font-bold text-[#071B3A] hover:text-[#236BCE]"
                          >
                            Watch Now
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {remainingExternalCount > 0 && (
                <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 24)}
                    className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-6 py-3 rounded-2xl text-xs inline-flex items-center gap-2 shadow-md tabular-nums"
                  >
                    <ChevronDown className="w-4 h-4" />
                    Load More Videos ({remainingExternalCount} remaining)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filteredExternalFeed.length)}
                    className="bg-white hover:bg-[#EDF3FC] text-[#071B3A] border border-[#DCE6F2] font-bold px-5 py-3 rounded-2xl text-xs tabular-nums"
                  >
                    Show All ({filteredExternalFeed.length})
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
      <AdSlot placement="videos_discovery" />

      {/* Share Video Slug Modal */}
      {shareModalVideo && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] max-w-md w-full p-6 space-y-4 shadow-2xl text-[#071B3A]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold flex items-center gap-2">
                <Share2 className="w-5 h-5 text-[#236BCE]" /> Share Zedvevo Video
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
              <div className="relative w-24 h-16 rounded-xl overflow-hidden shrink-0 ring-1 ring-[#DCE6F2]">
                <img
                  src={shareModalVideo.thumbnailUrl}
                  alt={shareModalVideo.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <ZedvevoWatermark position="top-left" size="xs" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-bold truncate">{shareModalVideo.title}</h4>
                <p className="text-[11px] text-[#5A6B82] truncate">{shareModalVideo.artist}</p>
                <span className="text-[10px] font-semibold text-[#236BCE] mt-0.5 block">
                  OpenGraph Preview Ready
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-[#5A6B82]">Public Zedvevo Share Link</label>
              <div className="flex items-center gap-2 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-2">
                <input
                  type="text"
                  readOnly
                  value={shareModalVideo.shareUrl}
                  className="w-full bg-transparent text-xs text-[#071B3A] font-mono focus:outline-none px-2"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await shareContent({
                        type: 'video',
                        id: shareModalVideo.id,
                        slug: shareModalVideo.slug,
                        title: shareModalVideo.title,
                        description: `Watch ${shareModalVideo.title} by ${shareModalVideo.artist} on Zedvevo.`,
                        imageUrl: shareModalVideo.thumbnailUrl,
                        authorName: shareModalVideo.artist,
                        youtubeId: shareModalVideo.youtubeId,
                        targetUserId: followTargetUid || undefined,
                      });
                      setShareCopied(true);
                      setTimeout(() => setShareCopied(false), 2500);
                    } catch {
                      try {
                        await navigator.clipboard.writeText(shareModalVideo.shareUrl);
                        setShareCopied(true);
                        setTimeout(() => setShareCopied(false), 2500);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-3.5 py-2 rounded-xl text-xs shrink-0 flex items-center gap-1.5"
                >
                  {shareCopied ? <Check className="w-3.5 h-3.5" /> : null}
                  {shareCopied ? 'Copied!' : 'Copy / Share'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report Video Modal */}
      {reportModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#071B3A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleReportSubmit} className="ios-sheet max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#071B3A] flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-600" /> Report Video
              </h3>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="text-xs font-bold text-[#5A6B82]"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-[#5A6B82] truncate">
              {activeEmbedVideo?.title || activeVideo?.title}
            </p>
            <div>
              <label className="text-xs font-bold text-[#071B3A] block mb-1">Reason</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#071B3A]"
              >
                <option value="Copyright infringement">Copyright infringement</option>
                <option value="Inappropriate or harmful content">Inappropriate or harmful content</option>
                <option value="Spam or misleading metadata">Spam or misleading metadata</option>
                <option value="Audio/video broken">Audio/video broken</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-[#071B3A] block mb-1">Details (optional)</label>
              <textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                rows={3}
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#071B3A]"
                placeholder="Provide more details..."
              />
            </div>
            <button
              type="submit"
              disabled={reportSubmitting}
              className="w-full bg-[#071B3A] hover:bg-[#102D52] text-white font-bold py-2.5 rounded-xl text-xs"
            >
              {reportSubmitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
