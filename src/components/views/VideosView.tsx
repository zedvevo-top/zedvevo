import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Play,
  Video as VideoIcon,
  Heart,
  ThumbsUp,
  ThumbsDown,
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
  ChevronDown,
  ChevronRight,
  Download,
  MoreHorizontal,
  Bell,
  BellRing,
  Film,
  Music2,
  Lock,
  Flame,
  Star,
  LayoutGrid,
  Users,
} from 'lucide-react';
import { useZedvevo, toMillis, buildPublicShareUrl, makeContentSlug, getEffectiveUploadFee } from '../../context/ZedvevoContext';
import { VideoComment, VideoItem, YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import { SmartImage } from '../SmartImage';
import { ZedvevoVideoPlayer } from '../video/ZedvevoVideoPlayer';
import { registerShareMetadata } from '../../services/uploadService';
import {
  disarmVideoSectionPopunderScripts,
  preloadVideoSectionPopunderScripts,
  triggerAdsterraPopunderOnDownload,
  triggerAdsterraPopunderOnVideoSection,
} from '../../utils/adsterraPopunder';
import { logDownloadEvent } from '../../services/downloadMetaService';
import {
  formatCompactMetric,
  formatFollowersMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';

export interface VideoDownloadNavParams {
  url?: string;
  id?: string;
  youtubeId?: string;
  title?: string;
  artistName?: string;
  thumbnailUrl?: string;
  fileUrl?: string;
}

interface VideosViewProps {
  setActiveTab: (tab: string) => void;
  onSelectArtist?: (uid: string) => void;
  onOpenVideoDownloadPage?: (params: VideoDownloadNavParams) => void;
}

const VIDEO_TOPICS = [
  { label: 'Zambian Music', query: 'Zambian music video official' },
  { label: 'Zed Beats', query: 'Zed beats Zambian hip hop' },
  { label: 'Kalindula & Afro', query: 'Zambian Afrobeats music video' },
  { label: 'Gospel Zambia', query: 'Zambian gospel music video' },
  { label: 'Live Sessions', query: 'Zambian live performance music' },
];

type RecommendationTab = 'Up Next' | 'Related' | 'Top Zambian' | 'Trending' | 'More Videos';

interface UnifiedCarouselItem {
  key: string;
  kind: 'zedvevo' | 'youtube';
  title: string;
  imageAlt?: string;
  artistName: string;
  thumbnailUrl: string;
  mobileThumbnailUrl?: string;
  youtubeId?: string;
  views: number;
  duration?: string;
  zedvevoVideo?: VideoItem;
  youtubeVideo?: YouTubeChannelVideo;
}


export const VideosView: React.FC<VideosViewProps> = ({
  setActiveTab,
  onSelectArtist,
  onOpenVideoDownloadPage,
}) => {
  const {
    videos,
    profiles,
    watchHistory,
    likedVideoIds,
    dislikedVideoIds,
    savedVideoIds,
    likedVideoBookmarks,
    savedVideoBookmarks,
    followedArtistIds,
    userVideoPreferences,
    downloadProgress,
    toggleFollowArtist,
    toggleLikeVideoBookmark,
    toggleDislikeVideoBookmark,
    toggleSaveVideoBookmark,
    updateUserVideoPreferences,
    toggleVideoChannelNotification,
    downloadVideoMedia,
    openDownloadCenter,
    openFacebookShare,
    recordVideoWatch,
    recordVideoView,
    fetchVideoComments,
    addVideoComment,
    shareContent,
    submitContentReport,
    firebaseUser,
    openAuthModal,
    officialZedvevoVideos,
    fetchOfficialChannelVideos,
    youtubeDiscoverVideos,
    loadingYouTubeDiscover,
    loadingMoreYouTubeDiscover,
    youtubeDiscoverHasMore,
    youtubeDiscoverQuery,
    youtubeDiscoverError,
    selectedPlayVideo,
    clearSelectedPlayVideo,
    searchYouTubeDiscover,
    loadMoreYouTubeDiscover,
    uploadVideoRecord,
    adminSettings,
    advertisements,
    isAdmin,
  } = useZedvevo();

  const playerSectionRef = useRef<HTMLDivElement>(null);
  const carouselScrollRef = useRef<HTMLDivElement>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedCinemaVideo, setSelectedCinemaVideo] = useState<YouTubeChannelVideo | null>(null);
  const [recommendationTab, setRecommendationTab] = useState<RecommendationTab>('Up Next');
  const [videoFeedTab, setVideoFeedTab] = useState<
    'discover' | 'most_viewed' | 'trending' | 'latest' | 'following' | 'music_videos' | 'artist_videos' | 'recommended' | 'channels' | 'history' | 'liked' | 'saved'
  >('discover');
  const [selectedChannelFilter, setSelectedChannelFilter] = useState<string>('All');
  const [searchInput, setSearchInput] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(48);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [downloadErrorMsg, setDownloadErrorMsg] = useState('');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [shareModalVideo, setShareModalVideo] = useState<{
    id: string;
    slug: string;
    title: string;
    artist: string;
    youtubeId?: string;
    thumbnailUrl: string;
    ogImageUrl?: string;
    imageAlt?: string;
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
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(target)) {
        setDownloadMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    if (!selectedPlayVideo) return;
    if (selectedPlayVideo.kind === 'zedvevo') {
      setSelectedCinemaVideo(null);
      setSelectedVideoId(selectedPlayVideo.id);
    } else {
      setSelectedCinemaVideo(selectedPlayVideo.video);
      setSelectedVideoId(null);
    }
    setDescriptionExpanded(false);
    setDownloadMenuOpen(false);
    setDownloadErrorMsg('');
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

  // Real-time fetch of newly uploaded official & discovery videos when viewing Videos
  useEffect(() => {
    void fetchOfficialChannelVideos(true).catch(() => {});
    if (youtubeDiscoverVideos.length < 48) {
      void searchYouTubeDiscover(youtubeDiscoverQuery || 'Zambian music video official', true, { random: true }).catch(() => {});
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchOfficialChannelVideos(true).catch(() => {});
        void searchYouTubeDiscover(youtubeDiscoverQuery || 'Zambian music video official', true, { random: false }).catch(() => {});
      }
    }, 45_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const matchedCreatorProfile = useMemo(() => {
    if (activeVideo) {
      return profiles.find((p) => p.uid === activeVideo.artistId) || null;
    }
    if (activeEmbedVideo) {
      const ch = (activeEmbedVideo.channelTitle || '').toLowerCase();
      return profiles.find((p) => p.displayName.toLowerCase() === ch) || null;
    }
    return null;
  }, [activeVideo, activeEmbedVideo, profiles]);

  const followTargetUid = activeVideo?.artistId || matchedCreatorProfile?.uid || null;
  const isFollowingCreator = followTargetUid ? followedArtistIds.has(followTargetUid) : false;

  const [hydratedYouTubeStats, setHydratedYouTubeStats] = useState<
    Record<string, { views: number; likes: number; duration?: string }>
  >({});

  const isZedvevoHostedDownloadUrl = (raw?: string): boolean => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/uploads/')) return true;
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        return (
          parsed.pathname.startsWith('/uploads/') ||
          parsed.pathname.startsWith('/api/uploads/') ||
          /\/storage\/v1\/object\/(public|sign|authenticated)\//i.test(parsed.pathname)
        );
      } catch {
        return false;
      }
    }
    return false;
  };

  const currentTitle = activeEmbedVideo?.title || activeVideo?.title || 'Zedvevo Stream';
  const currentArtistName =
    activeEmbedVideo?.channelTitle || activeVideo?.channelName || activeVideo?.artistName || 'Zedvevo Videos';
  const currentThumbnail =
    activeEmbedVideo?.thumbnailUrl ||
    activeVideo?.thumbnailUrl ||
    (activeEmbedVideo?.youtubeId ? `https://i.ytimg.com/vi/${activeEmbedVideo.youtubeId}/hqdefault.jpg` : '');
  const currentYoutubeId = activeEmbedVideo?.youtubeId || activeVideo?.youtubeId;
  const baseVideoViews = activeEmbedVideo?.viewCount ?? activeVideo?.views ?? 0;
  const hydratedYt = currentYoutubeId ? hydratedYouTubeStats[currentYoutubeId] : undefined;
  const currentViews =
    baseVideoViews > 0 ? baseVideoViews : hydratedYt?.views ?? 0;
  const currentPublishedAt = activeEmbedVideo?.publishedAt || activeVideo?.releaseDate || '';
  const currentDescription = activeEmbedVideo?.description || activeVideo?.description || '';
  const currentLikesCount =
    (activeVideo?.likes ?? activeEmbedVideo?.likeCount ?? 0) > 0
      ? (activeVideo?.likes ?? activeEmbedVideo?.likeCount ?? 0)
      : (hydratedYt?.likes ?? 0);
  const currentDislikesCount = activeVideo?.dislikes ?? 0;

  useEffect(() => {
    const ytId = currentYoutubeId;
    if (!ytId || baseVideoViews > 0 || hydratedYouTubeStats[ytId]) return;
    let cancelled = false;
    void fetch(`/api/share/meta?type=video&key=${encodeURIComponent(ytId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((meta: { views?: number; plays?: number; likes?: number; duration?: string } | null) => {
        if (cancelled || !meta) return;
        const vCount = Number(meta.views ?? meta.plays ?? 0);
        const lCount = Number(meta.likes ?? 0);
        if (vCount > 0 || lCount > 0) {
          setHydratedYouTubeStats((prev) => ({
            ...prev,
            [ytId]: {
              views: Number.isFinite(vCount) ? vCount : 0,
              likes: Number.isFinite(lCount) ? lCount : 0,
              duration: meta.duration,
            },
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentYoutubeId, baseVideoViews]);
  const currentArtistAvatar = activeVideo?.authorAvatarUrl || matchedCreatorProfile?.avatarUrl || adminSettings.playerLogoUrl || adminSettings.logoUrl;
  const currentVerified = Boolean(activeVideo?.verified || matchedCreatorProfile?.verified || currentArtistName.toLowerCase().includes('zedvevo'));
  const currentChannelKey = followTargetUid || `yt_ch_${currentArtistName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const isChannelNotified = (userVideoPreferences.notificationsChannelIds || []).includes(currentChannelKey);

  const isCurrentLiked = currentVidBookmarkId ? likedVideoIds.has(currentVidBookmarkId) : false;
  const isCurrentDisliked = currentVidBookmarkId ? dislikedVideoIds.has(currentVidBookmarkId) : false;
  const isCurrentSaved = currentVidBookmarkId ? savedVideoIds.has(currentVidBookmarkId) : false;

  const effectiveLikes = currentLikesCount + (isCurrentLiked ? 1 : 0);
  const effectiveDislikes = currentDislikesCount + (isCurrentDisliked ? 1 : 0);
  const likeRatioPct =
    effectiveLikes + effectiveDislikes > 0
      ? Math.round((effectiveLikes / (effectiveLikes + effectiveDislikes)) * 100)
      : 92;

  const availableRecTabs: RecommendationTab[] = useMemo(() => {
    const configured = adminSettings.playerRecommendationCategories;
    const valid: RecommendationTab[] = ['Up Next', 'Related', 'Top Zambian', 'Trending', 'More Videos'];
    if (Array.isArray(configured) && configured.length > 0) {
      const filtered = configured.filter((c): c is RecommendationTab => valid.includes(c as RecommendationTab));
      if (filtered.length > 0) return filtered;
    }
    return valid;
  }, [adminSettings.playerRecommendationCategories]);

  useEffect(() => {
    if (!availableRecTabs.includes(recommendationTab)) {
      setRecommendationTab(availableRecTabs[0]);
    }
  }, [availableRecTabs, recommendationTab]);

  // Build Up Next / Recommendation carousel items cleanly avoiding repeats of current video
  const carouselItems: UnifiedCarouselItem[] = useMemo(() => {
    const allItems: UnifiedCarouselItem[] = [];
    const seenYt = new Set<string>();

    videos.forEach((v) => {
      if (activeVideo && v.id === activeVideo.id) return;
      if (v.youtubeId && currentYoutubeId && v.youtubeId === currentYoutubeId) return;
      if (v.youtubeId) seenYt.add(v.youtubeId);
      allItems.push({
        key: `zed_${v.id}`,
        kind: 'zedvevo',
        title: v.title,
        imageAlt: v.imageAlt,
        artistName: v.channelName || v.artistName,
        thumbnailUrl: v.thumbnailUrl,
        mobileThumbnailUrl: v.mobileThumbnailUrl,
        youtubeId: v.youtubeId,
        views: v.views || 0,
        duration: v.duration,
        zedvevoVideo: v,
      });
    });

    combinedExternalFeed.forEach((yt) => {
      if (currentYoutubeId && yt.youtubeId === currentYoutubeId) return;
      if (seenYt.has(yt.youtubeId)) return;
      seenYt.add(yt.youtubeId);
      allItems.push({
        key: `yt_${yt.youtubeId}`,
        kind: 'youtube',
        title: yt.title,
        artistName: yt.channelTitle || 'Zedvevo Videos',
        thumbnailUrl: yt.thumbnailUrl,
        youtubeId: yt.youtubeId,
        views: yt.viewCount || 0,
        duration: yt.duration,
        youtubeVideo: yt,
      });
    });

    const recentWatchedYt = new Set(watchHistory.slice(0, 6).map((w) => w.youtubeId || w.videoId));

    const maxSuggestions = allItems.length;

    if (recommendationTab === 'Trending') {
      return [...allItems].sort((a, b) => b.views - a.views).slice(0, maxSuggestions);
    }

    if (recommendationTab === 'Related') {
      const keywords = currentTitle
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 3);
      const artistLow = currentArtistName.toLowerCase();
      return [...allItems]
        .sort((a, b) => {
          const score = (item: UnifiedCarouselItem) => {
            let s = 0;
            if (item.artistName.toLowerCase() === artistLow) s += 5;
            const tLow = item.title.toLowerCase();
            keywords.forEach((kw) => {
              if (tLow.includes(kw)) s += 2;
            });
            return s;
          };
          return score(b) - score(a);
        })
        .slice(0, maxSuggestions);
    }

    if (recommendationTab === 'Top Zambian') {
      return [...allItems]
        .sort((a, b) => {
          const az =
            a.title.toLowerCase().includes('zambia') || a.artistName.toLowerCase().includes('zedvevo') ? 1 : 0;
          const bz =
            b.title.toLowerCase().includes('zambia') || b.artistName.toLowerCase().includes('zedvevo') ? 1 : 0;
          if (az !== bz) return bz - az;
          return b.views - a.views;
        })
        .slice(0, maxSuggestions);
    }

    if (recommendationTab === 'More Videos') {
      return [...allItems].reverse().slice(0, maxSuggestions);
    }

    // 'Up Next': prioritize un-watched items first for fresh discovery
    return [...allItems]
      .sort((a, b) => {
        const aWatched = recentWatchedYt.has(a.youtubeId || a.zedvevoVideo?.id || '') ? 1 : 0;
        const bWatched = recentWatchedYt.has(b.youtubeId || b.zedvevoVideo?.id || '') ? 1 : 0;
        return aWatched - bWatched;
      })
      .slice(0, maxSuggestions);
  }, [
    videos,
    combinedExternalFeed,
    activeVideo,
    currentYoutubeId,
    recommendationTab,
    currentTitle,
    currentArtistName,
    watchHistory,
  ]);

  const handlePlayCarouselItem = (item: UnifiedCarouselItem) => {
    setDownloadMenuOpen(false);
    setDownloadErrorMsg('');
    setDescriptionExpanded(false);
    if (item.kind === 'zedvevo' && item.zedvevoVideo) {
      setSelectedCinemaVideo(null);
      setSelectedVideoId(item.zedvevoVideo.id);
      recordVideoWatch({ kind: 'zedvevo', id: item.zedvevoVideo.id });
    } else if (item.youtubeVideo) {
      setSelectedCinemaVideo(item.youtubeVideo);
      setSelectedVideoId(null);
      recordVideoWatch({ kind: 'youtube', video: item.youtubeVideo });
    }
    playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePlayNextFromQueue = () => {
    if (carouselItems.length > 0) {
      handlePlayCarouselItem(carouselItems[0]);
    }
  };

  const lastVideoSearchRef = useRef<string>('');
  useEffect(() => {
    const cleaned = searchInput.trim();
    if (cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (lastVideoSearchRef.current === key || youtubeDiscoverQuery.trim().toLowerCase() === key) return;
    const timer = window.setTimeout(() => {
      lastVideoSearchRef.current = key;
      void searchYouTubeDiscover(cleaned, false, { random: false });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchInput, youtubeDiscoverQuery, searchYouTubeDiscover]);

  const handleSearchVideos = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = searchInput.trim() || 'Zambian music video official';
    lastVideoSearchRef.current = target.toLowerCase();
    const list = await searchYouTubeDiscover(target, true, { random: false });
    if (list.length > 0) {
      setSelectedCinemaVideo(list[0]);
      setSelectedVideoId(null);
      recordVideoWatch({ kind: 'youtube', video: list[0] });
    }
  };

  const handleSelectEmbedVideo = (vid: YouTubeChannelVideo) => {
    setSelectedCinemaVideo(vid);
    setSelectedVideoId(null);
    setDownloadMenuOpen(false);
    setDownloadErrorMsg('');
    recordVideoWatch({ kind: 'youtube', video: vid });
    playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  const canDownloadCurrent = Boolean(
    activeVideo &&
      isZedvevoHostedDownloadUrl(activeVideo.allowedDownloadUrl || activeVideo.videoUrl) &&
      activeVideo.downloadPermitted !== false &&
      adminSettings.playerDefaultDownloadsEnabled !== false &&
      adminSettings.defaultDownloadsEnabled !== false
  );

  useEffect(() => {
    preloadVideoSectionPopunderScripts({
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
    });
    return () => {
      disarmVideoSectionPopunderScripts();
    };
  }, [
    adminSettings.adsterraConfig,
    adminSettings.adNetworksConfig,
    adminSettings.adsterraPopunderUrl,
    advertisements,
  ]);

  const handleVideoSectionClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Never hijack clicks inside the video player so playback/controls always respond instantly
    if (target.closest('[data-zedvevo-video-player="true"], video, iframe')) return;
    // Let dedicated Download buttons run fireVideoDownloadPopunder without double-triggering
    if (target.closest('[data-zedvevo-download-cta="true"]')) return;
    const interactive = target.closest('button, a, [role="button"]');
    if (!interactive) return;
    if ((interactive as HTMLButtonElement).disabled) return;
    triggerAdsterraPopunderOnVideoSection({
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: activeVideo?.id || activeEmbedVideo?.youtubeId || undefined,
      mediaTitle: activeVideo?.title || activeEmbedVideo?.title || 'Zedvevo Videos',
    });
  };

  const fireVideoDownloadPopunder = (target: { id?: string; title?: string }) => {
    triggerAdsterraPopunderOnDownload({
      mediaType: 'video',
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: target.id,
      mediaTitle: target.title,
      format: 'mp4',
      logFn: (evt) => {
        void logDownloadEvent(evt);
      },
    });
  };

  const handleTriggerDownload = async (format: 'mp4' | 'mp3') => {
    setDownloadErrorMsg('');
    if (!canDownloadCurrent || !activeVideo) {
      setDownloadErrorMsg('Streaming available – Download not authorized.');
      return;
    }
    try {
      await downloadVideoMedia({
        videoId: activeVideo.id,
        title: activeVideo.title,
        artistName: activeVideo.artistName,
        fileUrl: activeVideo.allowedDownloadUrl || activeVideo.videoUrl,
        authorizedUrl: activeVideo.allowedDownloadUrl,
        format,
        downloadPermitted: activeVideo.downloadPermitted,
        isYouTube: false,
      });
      setActionMsg(`Download complete: "${activeVideo.title}" (${format.toUpperCase()}) saved.`);
      setTimeout(() => setDownloadMenuOpen(false), 1200);
    } catch (err) {
      setDownloadErrorMsg(err instanceof Error ? err.message : 'Streaming available – Download not authorized.');
    }
  };

  const openShareModal = async (params: {
    id: string;
    slug?: string;
    title: string;
    artist: string;
    youtubeId?: string;
    thumbnailUrl: string;
    ogImageUrl?: string;
    imageAlt?: string;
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
      ogImageUrl: params.ogImageUrl,
      imageAlt: params.imageAlt,
      shareUrl,
    });
    void registerShareMetadata({
      type: 'video',
      id: params.id,
      slug,
      title: params.title,
      description: params.description || `Watch ${params.title} by ${params.artist} on Zedvevo.`,
      imageUrl: params.thumbnailUrl,
      ogImageUrl: params.ogImageUrl,
      imageAlt: params.imageAlt,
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
        targetTitle: currentTitle,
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

  const topComments = videoComments.filter((c) => !c.parentCommentId);
  const repliesByParent = new Map<string, VideoComment[]>();
  videoComments
    .filter((c) => Boolean(c.parentCommentId))
    .forEach((reply) => {
      const pid = reply.parentCommentId!;
      repliesByParent.set(pid, [...(repliesByParent.get(pid) || []), reply]);
    });

  const mp4Progress = activeVideo ? downloadProgress[`${activeVideo.id}_mp4`] || 0 : 0;
  const mp3Progress = activeVideo ? downloadProgress[`${activeVideo.id}_mp3`] || 0 : 0;

  const primaryPlayerColor = adminSettings.playerPrimaryColor || '#071B3A';
  const accentPlayerColor = adminSettings.playerAccentColor || '#236BCE';

  const tabIcon = (tab: RecommendationTab) => {
    switch (tab) {
      case 'Up Next':
        return <Tv className="w-3.5 h-3.5" />;
      case 'Related':
        return <Music2 className="w-3.5 h-3.5" />;
      case 'Top Zambian':
        return <Star className="w-3.5 h-3.5" />;
      case 'Trending':
        return <Flame className="w-3.5 h-3.5" />;
      default:
        return <LayoutGrid className="w-3.5 h-3.5" />;
    }
  };

  return (
    <div
      data-zedvevo-video-section="true"
      onClick={handleVideoSectionClick}
      className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-6 pb-36"
    >
      {/* Dark Navy & Electric-Blue Theater Card */}
      <section
        ref={playerSectionRef}
        className="rounded-[28px] overflow-hidden border shadow-[0_28px_72px_-18px_rgba(4,17,38,0.85)] text-white p-3 sm:p-5 space-y-4"
        style={{
          background: `radial-gradient(120% 100% at 50% 0%, #0E2B5C 0%, ${primaryPlayerColor} 45%, #041126 100%)`,
          borderColor: `${accentPlayerColor}55`,
        }}
      >
        {/* Widescreen Video Player */}
        {activeEmbedVideo || activeVideo ? (
          <ZedvevoVideoPlayer
            sourceType={activeEmbedVideo ? 'youtube' : activeVideo?.sourceType || 'youtube'}
            youtubeId={currentYoutubeId}
            videoUrl={activeVideo?.videoUrl}
            thumbnailUrl={currentThumbnail}
            title={currentTitle}
            durationLabel={activeEmbedVideo?.duration || activeVideo?.duration}
            brandName={adminSettings.playerBrandName || adminSettings.appName || 'Zedvevo'}
            brandLogoUrl={adminSettings.playerLogoUrl || adminSettings.logoUrl}
            primaryColor={primaryPlayerColor}
            accentColor={accentPlayerColor}
            preferences={userVideoPreferences}
            defaultAutoplay={adminSettings.playerAutoplayDefault ?? true}
            autoPlayOnOpen={true}
            onUpdatePreferences={updateUserVideoPreferences}
            onVideoStarted={() => {
              if (activeEmbedVideo) {
                recordVideoWatch({ kind: 'youtube', video: activeEmbedVideo });
              } else if (activeVideo) {
                recordVideoWatch({ kind: 'zedvevo', id: activeVideo.id });
              }
            }}
            onVideoEnded={() => {
              const autoEnabled =
                typeof userVideoPreferences.autoplay === 'boolean'
                  ? userVideoPreferences.autoplay
                  : adminSettings.playerAutoplayDefault ?? true;
              if (autoEnabled && carouselItems.length > 0) {
                handlePlayNextFromQueue();
              }
            }}
            hasNextVideo={carouselItems.length > 0}
            onNextVideo={handlePlayNextFromQueue}
          />
        ) : loadingYouTubeDiscover ? (
          <div className="aspect-video rounded-[24px] bg-[#041126] border border-white/10 flex flex-col items-center justify-center gap-2 text-blue-200">
            <RefreshCw className="w-7 h-7 animate-spin text-[#4B92FF]" />
            <p className="text-xs font-semibold">Loading Zambian music videos...</p>
          </div>
        ) : (
          <div className="aspect-video rounded-[24px] bg-[#041126] border border-white/10 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <Film className="w-8 h-8 text-[#4B92FF]" />
            <p className="text-sm font-bold text-white">No video selected yet</p>
            <p className="text-xs text-blue-200/75">
              {youtubeDiscoverError || 'Refresh recommendations or upload a video from Artist Studio.'}
            </p>
          </div>
        )}

        {(activeEmbedVideo || activeVideo) && (
          <AdSlot
            placement="video_player_below"
            variant="video_below"
            allowAnyActiveFallback
          />
        )}

        {/* Video Info & Action Controls */}
        {(activeEmbedVideo || activeVideo) && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              {/* Left: Avatar, Title, Channel, Date, Description */}
              <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    if (followTargetUid && onSelectArtist) {
                      onSelectArtist(followTargetUid);
                    }
                  }}
                  className="shrink-0 rounded-full p-0.5 ring-2 ring-[#236BCE] shadow-[0_0_20px_rgba(35,107,206,0.55)]"
                >
                  <SmartImage
                    src={currentArtistAvatar}
                    alt={currentArtistName}
                    fallbackType="avatar"
                    fallbackLabel={currentArtistName}
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full object-cover"
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-base sm:text-xl font-extrabold text-white leading-snug line-clamp-2">
                    {currentTitle}
                  </h2>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-blue-100/80 mt-1 tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        if (followTargetUid && onSelectArtist) {
                          onSelectArtist(followTargetUid);
                        } else {
                          setActiveTab('artists');
                        }
                      }}
                      className="font-bold text-white hover:text-[#6BA8FF] inline-flex items-center gap-1 transition-colors"
                    >
                      <span>{currentArtistName}</span>
                      {currentVerified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                    </button>
                    {currentViews > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatViewsMetric(currentViews)}</span>
                      </>
                    )}
                    {currentPublishedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{currentPublishedAt}</span>
                      </>
                    )}
                  </div>

                  {currentDescription && (
                    <button
                      type="button"
                      onClick={() => setDescriptionExpanded((p) => !p)}
                      className={`text-left text-xs text-blue-100/75 mt-1.5 hover:text-white transition-colors ${
                        descriptionExpanded ? '' : 'line-clamp-1 sm:line-clamp-2'
                      }`}
                    >
                      {currentDescription}
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Engagement Buttons (Like/Dislike Pill, Share, Floating Download Menu, More) */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {/* Like + Dislike Glass Pill */}
                <div className="inline-flex items-center rounded-full bg-white/[0.08] backdrop-blur-md border border-white/15 overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      void toggleLikeVideoBookmark({
                        videoId: currentVidBookmarkId,
                        youtubeId: currentYoutubeId,
                        title: currentTitle,
                        artistName: currentArtistName,
                        thumbnailUrl: currentThumbnail,
                        zedvevoVideoId: activeVideo?.id,
                      })
                    }
                    className={`min-h-[40px] px-3.5 flex items-center gap-1.5 text-xs font-bold transition-colors ${
                      isCurrentLiked ? 'bg-[#236BCE] text-white' : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <ThumbsUp className={`w-4 h-4 ${isCurrentLiked ? 'fill-current' : ''}`} />
                    <span className="tabular-nums">{effectiveLikes > 0 ? formatCompactMetric(effectiveLikes) : 'Like'}</span>
                  </button>
                  <div className="w-px h-5 bg-white/15" />
                  <button
                    type="button"
                    aria-label="Dislike video"
                    onClick={() =>
                      void toggleDislikeVideoBookmark({
                        videoId: currentVidBookmarkId,
                        youtubeId: currentYoutubeId,
                        title: currentTitle,
                        artistName: currentArtistName,
                        thumbnailUrl: currentThumbnail,
                        zedvevoVideoId: activeVideo?.id,
                      })
                    }
                    className={`min-h-[40px] px-3 flex items-center justify-center transition-colors ${
                      isCurrentDisliked ? 'bg-[#1D4ED8] text-white' : 'text-blue-100/85 hover:bg-white/10'
                    }`}
                  >
                    <ThumbsDown className={`w-4 h-4 ${isCurrentDisliked ? 'fill-current' : ''}`} />
                  </button>
                </div>

                {/* Share Pill */}
                <button
                  type="button"
                  onClick={() =>
                    void openShareModal({
                      id: currentVidBookmarkId,
                      slug: activeVideo?.slug,
                      title: currentTitle,
                      artist: currentArtistName,
                      youtubeId: currentYoutubeId,
                      thumbnailUrl: currentThumbnail,
                      ogImageUrl: activeVideo?.ogImageUrl,
                      imageAlt: activeVideo?.imageAlt,
                      description: currentDescription,
                    })
                  }
                  className="min-h-[40px] px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.16] backdrop-blur-md border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>

                {/* Floating Glass Download Menu — shown only for authorized downloadable videos */}
                {adminSettings.playerShowDownloadMenu !== false && canDownloadCurrent && (
                  <div ref={downloadMenuRef} className="relative">
                    <button
                      type="button"
                      data-zedvevo-download-cta="true"
                      onClick={() => {
                        setDownloadMenuOpen(false);
                        setDownloadErrorMsg('');
                        setMoreMenuOpen(false);
                        const navParams: VideoDownloadNavParams = {
                          id: activeVideo?.id || currentVidBookmarkId,
                          youtubeId: currentYoutubeId,
                          title: currentTitle,
                          artistName: currentArtistName,
                          thumbnailUrl: currentThumbnail,
                          fileUrl: activeVideo ? (activeVideo.allowedDownloadUrl || activeVideo.videoUrl) : undefined,
                          url: currentYoutubeId
                            ? `https://www.youtube.com/watch?v=${currentYoutubeId}`
                            : activeVideo
                              ? buildPublicShareUrl('video', activeVideo.slug || activeVideo.id)
                              : undefined,
                        };
                        fireVideoDownloadPopunder({ id: navParams.id, title: navParams.title });
                        openDownloadCenter({
                          mediaId: activeVideo?.id || currentVidBookmarkId,
                          mediaType: 'video',
                          title: currentTitle,
                          artistName: currentArtistName,
                          thumbnailUrl: currentThumbnail,
                          fileUrl: navParams.fileUrl,
                          duration: activeVideo?.duration,
                          downloadPermitted: canDownloadCurrent,
                          isYouTube: !activeVideo || activeVideo.sourceType !== 'device',
                          youtubeId: currentYoutubeId,
                        });
                      }}
                      style={{
                        background: `linear-gradient(135deg, ${accentPlayerColor}, #3B82F6)`,
                        boxShadow: `0 0 22px ${accentPlayerColor}80`,
                      }}
                      className="min-h-[44px] px-4 rounded-full border border-[#6BA8FF]/60 text-xs font-bold text-white inline-flex items-center gap-1.5 transition-transform active:scale-95"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download</span>
                    </button>

                    {downloadMenuOpen && (
                      <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-[#041126]/96 backdrop-blur-2xl border border-[#236BCE]/55 shadow-[0_24px_48px_rgba(0,0,0,0.75)] p-2.5 z-40 space-y-1.5">
                        {canDownloadCurrent ? (
                          <>
                            <button
                              type="button"
                              data-zedvevo-download-cta="true"
                              onClick={() => void handleTriggerDownload('mp4')}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl hover:bg-white/10 text-left transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Film className="w-4 h-4 text-[#60A5FA] shrink-0" />
                                <span className="text-xs font-bold text-white truncate">Download MP4 Video</span>
                              </div>
                              <span className="px-2 py-0.5 rounded-md bg-[#236BCE] text-white text-[10px] font-extrabold shrink-0">
                                HD
                              </span>
                            </button>
                            {mp4Progress > 0 && mp4Progress < 100 && (
                              <div className="px-3 pb-1">
                                <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                                  <div
                                    className="h-full bg-[#4B92FF] transition-all"
                                    style={{ width: `${mp4Progress}%` }}
                                  />
                                </div>
                                <p className="text-[10px] text-blue-200 mt-1 tabular-nums">Downloading MP4... {mp4Progress}%</p>
                              </div>
                            )}

                            <button
                              type="button"
                              data-zedvevo-download-cta="true"
                              onClick={() => void handleTriggerDownload('mp3')}
                              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl hover:bg-white/10 text-left transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Music2 className="w-4 h-4 text-[#60A5FA] shrink-0" />
                                <span className="text-xs font-bold text-white truncate">Download MP3 Audio</span>
                              </div>
                              <span className="px-2 py-0.5 rounded-md bg-[#236BCE] text-white text-[10px] font-extrabold shrink-0">
                                320kbps
                              </span>
                            </button>
                            {mp3Progress > 0 && mp3Progress < 100 && (
                              <div className="px-3 pb-1">
                                <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                                  <div
                                    className="h-full bg-[#4B92FF] transition-all"
                                    style={{ width: `${mp3Progress}%` }}
                                  />
                                </div>
                                <p className="text-[10px] text-blue-200 mt-1 tabular-nums">Converting MP3... {mp3Progress}%</p>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-white/[0.06] border border-white/10 space-y-1.5">
                            <div className="flex items-center gap-2 text-xs font-bold text-blue-100">
                              <Lock className="w-4 h-4 text-[#60A5FA] shrink-0" />
                              <span>Streaming available – Download not authorized.</span>
                            </div>
                            <p className="text-[11px] text-blue-200/75 leading-relaxed">
                              Downloads are available only for Zedvevo creator uploads where the rights holder enabled offline saving.
                            </p>
                          </div>
                        )}

                        {downloadErrorMsg && (
                          <p className="text-[11px] font-semibold text-blue-200 px-2 pt-1">{downloadErrorMsg}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* More Options Menu */}
                <div ref={moreMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="More options"
                    onClick={() => {
                      setMoreMenuOpen((prev) => !prev);
                      setDownloadMenuOpen(false);
                    }}
                    className="min-h-[40px] min-w-[40px] rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-white flex items-center justify-center transition-colors"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {moreMenuOpen && (
                    <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#041126]/96 backdrop-blur-2xl border border-[#236BCE]/45 shadow-2xl p-1.5 z-40 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void toggleSaveVideoBookmark({
                            videoId: currentVidBookmarkId,
                            youtubeId: currentYoutubeId,
                            title: currentTitle,
                            artistName: currentArtistName,
                            thumbnailUrl: currentThumbnail,
                          });
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-white font-semibold flex items-center gap-2.5"
                      >
                        <Bookmark className={`w-4 h-4 text-[#60A5FA] ${isCurrentSaved ? 'fill-current' : ''}`} />
                        <span>{isCurrentSaved ? 'Saved in Library' : 'Save Video'}</span>
                      </button>

                      {activeEmbedVideo &&
                        !videos.some((v) => v.youtubeId === activeEmbedVideo.youtubeId) &&
                        activeEmbedVideo.privacyStatus !== 'private' && (
                          <button
                            type="button"
                            disabled={savingId === activeEmbedVideo.youtubeId}
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void handlePublishToCatalog(activeEmbedVideo);
                            }}
                            className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-white font-semibold flex items-center gap-2.5"
                          >
                            <Sparkles className="w-4 h-4 text-[#60A5FA]" />
                            <span>{savingId === activeEmbedVideo.youtubeId ? 'Adding...' : 'Add to Zedvevo Catalog'}</span>
                          </button>
                        )}

                      {followTargetUid && onSelectArtist && (
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            onSelectArtist(followTargetUid);
                          }}
                          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-white font-semibold flex items-center gap-2.5"
                        >
                          <Users className="w-4 h-4 text-blue-200" />
                          <span>View Artist Profile</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setReportModalOpen(true);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 text-blue-200 hover:text-white font-semibold flex items-center gap-2.5"
                      >
                        <Flag className="w-4 h-4" />
                        <span>Report Video</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Subscribe / Notification Bell / View & Follower Counts / Glow Ratio Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-2">
                {followTargetUid ? (
                  followTargetUid !== firebaseUser?.uid && (
                    <button
                      type="button"
                      onClick={() => void toggleFollowArtist(followTargetUid)}
                      style={
                        !isFollowingCreator
                          ? {
                              background: `linear-gradient(135deg, ${accentPlayerColor}, #3B82F6)`,
                              boxShadow: `0 0 18px ${accentPlayerColor}70`,
                            }
                          : undefined
                      }
                      className={`min-h-[38px] px-5 rounded-full text-xs font-extrabold transition-all ${
                        isFollowingCreator
                          ? 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
                          : 'text-white border border-[#6BA8FF]/50'
                      }`}
                    >
                      {isFollowingCreator ? 'Subscribed' : 'Subscribe'}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('artists')}
                    style={{
                      background: `linear-gradient(135deg, ${accentPlayerColor}, #3B82F6)`,
                    }}
                    className="min-h-[38px] px-5 rounded-full text-xs font-extrabold text-white border border-[#6BA8FF]/50"
                  >
                    Explore Artists
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Channel notifications"
                  onClick={() => void toggleVideoChannelNotification(currentChannelKey)}
                  className={`min-h-[38px] min-w-[38px] rounded-full border flex items-center justify-center transition-colors ${
                    isChannelNotified
                      ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                      : 'bg-white/[0.08] hover:bg-white/15 border-white/15 text-blue-100'
                  }`}
                >
                  {isChannelNotified ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                </button>

                {currentViews > 0 && (
                  <span className="min-h-[38px] px-3.5 rounded-full bg-white/[0.08] border border-white/15 text-xs font-bold text-blue-100 inline-flex items-center gap-1.5 tabular-nums">
                    <span>{formatViewsMetric(currentViews)}</span>
                  </span>
                )}

                {matchedCreatorProfile && (
                  <span className="text-xs font-semibold text-blue-200/85 tabular-nums">
                    {formatFollowersMetric(matchedCreatorProfile.followersCount)}
                  </span>
                )}
              </div>

              {/* Electric-Blue Like / Dislike Glow Indicator */}
              <div className="flex items-center gap-3 min-w-[160px] sm:min-w-[200px]">
                <span className="text-xs font-bold text-[#60A5FA] inline-flex items-center gap-1 tabular-nums">
                  <ThumbsUp className="w-3.5 h-3.5 fill-current" />
                  {formatCompactMetric(effectiveLikes)}
                </span>
                <div className="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${likeRatioPct}%`,
                      background: `linear-gradient(90deg, ${accentPlayerColor}, #60A5FA)`,
                      boxShadow: `0 0 10px ${accentPlayerColor}`,
                    }}
                  />
                </div>
                <span className="text-xs font-semibold text-blue-200/70 inline-flex items-center gap-1 tabular-nums">
                  <ThumbsDown className="w-3.5 h-3.5" />
                  {formatCompactMetric(effectiveDislikes)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Up Next Horizontally Scrollable Carousel */}
        <div className="pt-2 border-t border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {availableRecTabs.map((tab) => {
                const active = recommendationTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setRecommendationTab(tab)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-all border-b-2 ${
                      active
                        ? 'bg-[#236BCE]/25 text-white border-[#4B92FF]'
                        : 'text-blue-200/75 hover:text-white hover:bg-white/[0.06] border-transparent'
                    }`}
                  >
                    {tabIcon(tab)}
                    <span>{tab}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void fetchOfficialChannelVideos(true);
                  void searchYouTubeDiscover(
                    youtubeDiscoverQuery || 'Zambian music video official',
                    true,
                    { random: true }
                  );
                }}
                disabled={loadingYouTubeDiscover}
                className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] border border-white/15 text-[11px] font-bold text-white inline-flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#60A5FA] ${loadingYouTubeDiscover ? 'animate-spin' : ''}`} />
                <span>Refresh Videos</span>
              </button>

              <button
                type="button"
                aria-label="Scroll Up Next"
                onClick={() => {
                  carouselScrollRef.current?.scrollBy({ left: 320, behavior: 'smooth' });
                }}
                className="min-h-[34px] min-w-[34px] rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {carouselItems.length === 0 ? (
            <p className="text-xs text-blue-200/75 py-4 text-center">
              Tap Refresh Videos above to discover randomized Zambian music videos.
            </p>
          ) : (
            <div
              ref={carouselScrollRef}
              className="flex items-stretch gap-3 overflow-x-auto no-scrollbar scroll-smooth pb-1 snap-x snap-mandatory"
            >
              {carouselItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handlePlayCarouselItem(item)}
                  className="w-[205px] sm:w-[230px] shrink-0 snap-start text-left group rounded-2xl bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 hover:border-[#4B92FF]/60 overflow-hidden transition-all"
                >
                  <div className="relative aspect-video bg-[#020A17] overflow-hidden">
                    <SmartImage
                      src={item.thumbnailUrl}
                      mobileSrc={item.mobileThumbnailUrl}
                      variant="landscape"
                      alt={item.imageAlt || item.title}
                      youtubeId={item.youtubeId}
                      fallbackType="video"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 flex items-center justify-center">
                      <span className="w-9 h-9 rounded-full bg-[#236BCE]/90 text-white flex items-center justify-center shadow-lg opacity-90 group-hover:scale-110 transition-transform">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </div>
                    {item.views > 0 && (
                      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-black/75 text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                        <Play className="w-2.5 h-2.5 fill-current" />
                        {formatViewsMetric(item.views)}
                      </span>
                    )}
                    {item.duration && (
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/80 text-white text-[10px] font-bold tabular-nums">
                        {item.duration}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <p className="text-xs font-bold text-white line-clamp-1">{item.title}</p>
                    <p className="text-[11px] text-blue-200/75 truncate">{item.artistName}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Search & Genre Discovery Bar */}
      <div className="ios-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <VideoIcon className="w-5 h-5 text-[#236BCE]" />
            <h2 className="font-display text-lg font-extrabold text-[#071B3A]">
              Explore Videos &amp; Official Releases
            </h2>
          </div>

          <button
            type="button"
            onClick={() => (firebaseUser ? setActiveTab('upload') : openAuthModal('register'))}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-4 py-2 rounded-2xl text-xs inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Upload className="w-3.5 h-3.5" />{' '}
            {isAdmin || getEffectiveUploadFee(adminSettings, 'video') <= 0
              ? 'Upload Video (Free)'
              : `Upload Video (K${getEffectiveUploadFee(adminSettings, 'video')})`}
          </button>
        </div>

        <form onSubmit={handleSearchVideos} className="flex items-center gap-2">
          <div className="flex items-center gap-2.5 flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl px-3.5 py-2.5 focus-within:border-[#236BCE]">
            <Search className="w-4 h-4 text-[#5A6B82] shrink-0" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Zambian Music videos, artists, or live sessions..."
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
                void searchYouTubeDiscover(topic.query, true, { random: true });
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
              Video comments are temporarily paused.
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
              setVisibleCount(48);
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
                <div key={item.id} className="ios-card overflow-hidden card-3d flex flex-col justify-between">
                  <button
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
                          duration: item.duration || '',
                          viewCount: item.views || 0,
                          likeCount: 0,
                          privacyStatus: 'public',
                        });
                      } else {
                        setSelectedCinemaVideo(null);
                        setSelectedVideoId(item.videoId);
                        playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }}
                    className="text-left block w-full"
                  >
                    <div className="relative aspect-video bg-[#071B3A]">
                      <SmartImage
                        src={item.thumbnailUrl}
                        alt={item.title}
                        youtubeId={item.youtubeId}
                        fallbackType="video"
                        className="w-full h-full object-cover"
                      />
                      <ZedvevoWatermark position="top-left" size="xs" />
                    </div>
                    <div className="p-3.5 pb-2">
                      <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{item.title}</h4>
                      <p className="text-xs text-[#5A6B82] mt-0.5 truncate">{item.artistName}</p>
                    </div>
                  </button>
                  {(() => {
                    if (adminSettings.playerShowDownloadMenu === false) return null;
                    const matched = videos.find((v) => v.id === item.videoId);
                    const fileUrl = matched ? (matched.allowedDownloadUrl || matched.videoUrl) : undefined;
                    const canDl = Boolean(
                      fileUrl &&
                        isZedvevoHostedDownloadUrl(fileUrl) &&
                        matched?.downloadPermitted !== false &&
                        adminSettings.playerDefaultDownloadsEnabled !== false &&
                        adminSettings.defaultDownloadsEnabled !== false
                    );
                    if (!canDl) return null;
                    return (
                      <div className="px-3.5 pb-3 flex items-center justify-end">
                        <button
                          type="button"
                          data-zedvevo-download-cta="true"
                          onClick={() => {
                            fireVideoDownloadPopunder({ id: item.videoId, title: item.title });
                            openDownloadCenter({
                              mediaId: item.videoId,
                              mediaType: 'video',
                              title: item.title,
                              artistName: item.artistName,
                              thumbnailUrl: item.thumbnailUrl,
                              fileUrl,
                              downloadPermitted: true,
                              isYouTube: false,
                              youtubeId: item.youtubeId,
                            });
                          }}
                          className="text-[11px] font-bold text-[#1D5EC2] hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> Download
                        </button>
                      </div>
                    );
                  })()}
                </div>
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
                <div key={bm.videoId} className="ios-card overflow-hidden card-3d flex flex-col justify-between">
                  <button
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
                        playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }}
                    className="text-left block w-full"
                  >
                    <div className="relative aspect-video bg-[#071B3A]">
                      <SmartImage
                        src={bm.thumbnailUrl}
                        alt={bm.title || 'Video'}
                        youtubeId={bm.youtubeId}
                        fallbackType="video"
                        className="w-full h-full object-cover"
                      />
                      <ZedvevoWatermark position="top-left" size="xs" />
                    </div>
                    <div className="p-3.5 pb-2">
                      <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{bm.title}</h4>
                      <p className="text-xs text-[#5A6B82] mt-0.5 truncate">{bm.artistName}</p>
                    </div>
                  </button>
                  {(() => {
                    if (adminSettings.playerShowDownloadMenu === false) return null;
                    const matched = videos.find((v) => v.id === bm.videoId);
                    const fileUrl = matched ? (matched.allowedDownloadUrl || matched.videoUrl) : undefined;
                    const canDl = Boolean(
                      fileUrl &&
                        isZedvevoHostedDownloadUrl(fileUrl) &&
                        matched?.downloadPermitted !== false &&
                        adminSettings.playerDefaultDownloadsEnabled !== false &&
                        adminSettings.defaultDownloadsEnabled !== false
                    );
                    if (!canDl) return null;
                    return (
                      <div className="px-3.5 pb-3 flex items-center justify-end">
                        <button
                          type="button"
                          data-zedvevo-download-cta="true"
                          onClick={() => {
                            fireVideoDownloadPopunder({ id: bm.videoId, title: bm.title });
                            openDownloadCenter({
                              mediaId: bm.videoId,
                              mediaType: 'video',
                              title: bm.title || 'Zedvevo Video',
                              artistName: bm.artistName || 'Creator',
                              thumbnailUrl: bm.thumbnailUrl,
                              fileUrl,
                              downloadPermitted: true,
                              isYouTube: false,
                              youtubeId: bm.youtubeId,
                            });
                          }}
                          className="text-[11px] font-bold text-[#1D5EC2] hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" /> Download
                        </button>
                      </div>
                    );
                  })()}
                </div>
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
            {catalogVideos.map((video, idx) => (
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
                    recordVideoWatch({ kind: 'zedvevo', id: video.id });
                    playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="text-left block w-full"
                >
                  <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
                    <SmartImage
                      src={video.thumbnailUrl}
                      mobileSrc={video.mobileThumbnailUrl}
                      variant="landscape"
                      priority={idx < 3}
                      alt={video.imageAlt || video.title}
                      youtubeId={video.youtubeId}
                      fallbackType="video"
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
                      {video.channelName || video.artistName} · {formatViewsMetric(video.views)} · {video.category}
                    </p>
                  </div>
                </button>
                <div className="px-4 pb-3 flex items-center justify-between gap-2 text-[11px] font-bold text-[#5A6B82]">
                  <span>{formatLikesMetric(video.likes)}</span>
                  <div className="flex items-center gap-3">
                    {(() => {
                      if (adminSettings.playerShowDownloadMenu === false) return null;
                      const fileUrl = video.allowedDownloadUrl || video.videoUrl;
                      const canDl = Boolean(
                        fileUrl &&
                          isZedvevoHostedDownloadUrl(fileUrl) &&
                          video.downloadPermitted !== false &&
                          adminSettings.playerDefaultDownloadsEnabled !== false &&
                          adminSettings.defaultDownloadsEnabled !== false
                      );
                      if (!canDl) return null;
                      return (
                        <button
                          type="button"
                          data-zedvevo-download-cta="true"
                          onClick={() => {
                            fireVideoDownloadPopunder({ id: video.id, title: video.title });
                            openDownloadCenter({
                              mediaId: video.id,
                              mediaType: 'video',
                              title: video.title,
                              artistName: video.artistName,
                              thumbnailUrl: video.thumbnailUrl,
                              fileUrl,
                              duration: video.duration,
                              downloadPermitted: true,
                              isYouTube: false,
                              youtubeId: video.youtubeId,
                            });
                          }}
                          className="text-[#071B3A] hover:text-[#236BCE] inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3 text-[#236BCE]" /> Download
                        </button>
                      );
                    })()}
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
                          ogImageUrl: video.ogImageUrl,
                          imageAlt: video.imageAlt,
                          description: video.description,
                        })
                      }
                      className="text-[#236BCE] hover:underline inline-flex items-center gap-1"
                    >
                      <Share2 className="w-3 h-3" /> Share
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Official Zedvevo Videos & YouTube Discovery */}
      {!['history', 'liked', 'saved'].includes(videoFeedTab) && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Tv className="w-5 h-5 text-[#236BCE]" /> Official @ZedvevoVideos &amp; Discovery
              </h3>
              <p className="text-xs text-[#5A6B82] tabular-nums">
                Showing {visibleExternalFeed.length} of {filteredExternalFeed.length}{youtubeDiscoverHasMore ? '+' : ''} YouTube videos · Query “{youtubeDiscoverQuery}”.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void searchYouTubeDiscover(youtubeDiscoverQuery, true, { random: true })}
              disabled={loadingYouTubeDiscover}
              className="text-xs font-bold text-[#071B3A] bg-white border border-[#DCE6F2] px-3.5 py-2 rounded-2xl inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingYouTubeDiscover ? 'animate-spin' : ''}`} /> Refresh Videos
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
                          <SmartImage
                            src={vid.thumbnailUrl}
                            alt={vid.title}
                            youtubeId={vid.youtubeId}
                            fallbackType="video"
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
                            {vid.viewCount > 0 ? ` · ${formatViewsMetric(vid.viewCount)}` : ''}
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

              {(remainingExternalCount > 0 || youtubeDiscoverHasMore) && (
                <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={loadingMoreYouTubeDiscover}
                    onClick={async () => {
                      if (remainingExternalCount > 0) {
                        setVisibleCount((prev) => prev + 48);
                        if (remainingExternalCount <= 48 && youtubeDiscoverHasMore) {
                          void loadMoreYouTubeDiscover();
                        }
                      } else if (youtubeDiscoverHasMore) {
                        const extra = await loadMoreYouTubeDiscover();
                        if (extra.length > 0) {
                          setVisibleCount((prev) => prev + extra.length + 24);
                        }
                      }
                    }}
                    className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold px-6 py-3 rounded-2xl text-xs inline-flex items-center gap-2 shadow-md tabular-nums"
                  >
                    {loadingMoreYouTubeDiscover ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                    {loadingMoreYouTubeDiscover
                      ? 'Loading More from YouTube...'
                      : remainingExternalCount > 0
                        ? `Load More Videos (${remainingExternalCount}${youtubeDiscoverHasMore ? '+' : ''} more)`
                        : 'Load More Videos from YouTube'}
                  </button>
                  {remainingExternalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount(filteredExternalFeed.length)}
                      className="bg-white hover:bg-[#EDF3FC] text-[#071B3A] border border-[#DCE6F2] font-bold px-5 py-3 rounded-2xl text-xs tabular-nums"
                    >
                      Show All Loaded ({filteredExternalFeed.length})
                    </button>
                  )}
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
                <SmartImage
                  src={shareModalVideo.thumbnailUrl}
                  alt={shareModalVideo.title}
                  youtubeId={shareModalVideo.youtubeId}
                  fallbackType="video"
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
                        ogImageUrl: shareModalVideo.ogImageUrl,
                        imageAlt: shareModalVideo.imageAlt,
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
              <button
                type="button"
                onClick={() => {
                  const target = shareModalVideo;
                  setShareModalVideo(null);
                  openFacebookShare({
                    mediaId: target.id,
                    mediaType: 'video',
                    slug: target.slug,
                    title: target.title,
                    artistName: target.artist,
                    description: `Watch ${target.title} by ${target.artist} on Zedvevo.`,
                    thumbnailUrl: target.thumbnailUrl,
                    ogImageUrl: target.ogImageUrl || target.thumbnailUrl,
                    videoUrl: activeVideo?.id === target.id && activeVideo.sourceType === 'device' ? activeVideo.videoUrl : undefined,
                    youtubeId: target.youtubeId,
                    shareUrl: target.shareUrl,
                  });
                }}
                className="w-full min-h-[44px] bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold px-4 py-2.5 rounded-2xl text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                Share to Facebook & Promo Kit
              </button>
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
              {currentTitle}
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
