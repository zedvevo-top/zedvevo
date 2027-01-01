import React, { useState, useEffect } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Play,
  Pause,
  Star,
  Music,
  Video,
  Mic,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Upload,
  Disc,
  ListMusic,
  Clock,
  Sparkles,
  Flame,
  Heart,
  Users,
  Share2,
  TrendingUp,
  Trophy,
  Download,
  Copy,
  Check,
  X,
  Eye,
  Smartphone,
} from 'lucide-react';
import { useZedvevo, DEFAULT_HOMEPAGE_SECTIONS, toMillis } from '../../context/ZedvevoContext';
import { detectAppCreator24Context } from '../../utils/appCreatorBridge';
import {
  clearPostUploadShareCard,
  copyTextWithFallback,
  readPostUploadShareCard,
  type PostUploadShareCard,
} from '../../utils/refreshHelper';
import { YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import { SmartImage } from '../SmartImage';
import { formatReleasedAgo } from '../../utils/relativeTime';
import {
  formatCompactMetric,
  formatFollowersMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';
import heroStageImg from '../../assets/images/hero_zedvevo_stage_1797167434927.jpg';
import heroStudioImg from '../../assets/images/hero_zedvevo_studio_1797167435758.jpg';
import heroAwardsImg from '../../assets/images/hero_zedvevo_awards_1797167435757.jpg';
import discoverWeeklyHeadphonesImg from '../../assets/images/discover_weekly_headphones_1798767591921.jpg';

interface HomeViewProps {
  setActiveTab: (tab: string) => void;
  onSelectArtist: (uid: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectPodcast: (podcastId: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  setActiveTab,
  onSelectArtist,
  onSelectAlbum,
  onSelectPodcast,
}) => {
  const {
    profiles,
    currentProfile,
    tracks,
    albums,
    playlists,
    videos,
    podcasts,
    podcastEpisodes,
    weeklyTop5,
    computedWeeklyRankings,
    weeklyPeriodInfo,
    officialZedvevoVideos,
    streamingHistory,
    recentTrackIds,
    youtubeDiscoverVideos,
    heroBanners,
    adminSettings,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
    setPlayerMode,
    playPodcastEpisode,
    likeTrack,
    likedTrackIds,
    openDownloadCenter,
    openFacebookShare,
    buildPublicShareLink,
    openVideoInPlayer,
    toggleFollowArtist,
    followedArtistIds,
    firebaseUser,
    openAuthModal,
    loadingCatalog,
    awardsCampaigns,
    awardNominees,
    siteMetrics,
  } = useZedvevo();
  const ac24Ctx = detectAppCreator24Context();

  const [bannerIdx, setBannerIdx] = useState(0);
  const [discoverFilter, setDiscoverFilter] = useState<'all' | 'new_release' | 'trending' | 'top'>('all');
  const [expandedRails, setExpandedRails] = useState<Record<string, boolean>>({});
  const [postUploadCard, setPostUploadCard] = useState<PostUploadShareCard | null>(() =>
    readPostUploadShareCard()
  );
  const [copiedPostUploadLink, setCopiedPostUploadLink] = useState(false);

  useEffect(() => {
    const fresh = readPostUploadShareCard();
    if (fresh) {
      setPostUploadCard(fresh);
    }
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('share_uploaded') === '1') {
        window.scrollTo({ top: 0, behavior: 'auto' });
        qs.delete('share_uploaded');
        const nextQs = qs.toString();
        const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    }
  }, []);

  const toggleRailExpanded = (key: string) =>
    setExpandedRails((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleCopyPostUploadLink = async () => {
    if (!postUploadCard) return;
    const copied = await copyTextWithFallback(postUploadCard.shareUrl);
    if (copied) {
      setCopiedPostUploadLink(true);
      window.setTimeout(() => setCopiedPostUploadLink(false), 2600);
    }
  };

  const handleDismissPostUploadCard = () => {
    clearPostUploadShareCard();
    setPostUploadCard(null);
  };

  const artistsOnly = profiles
    .filter((p) => p.role === 'artist')
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.followersCount - a.followersCount);

  const creatorsOnly = profiles
    .filter((p) => p.role === 'creator' || p.role === 'influencer' || p.role === 'label')
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.followersCount - a.followersCount);

  const activeHeroBanners = heroBanners.filter((b) => b.active);

  const existingYtIds = new Set(videos.map((v) => v.youtubeId).filter(Boolean));
  type HomeVideoCard =
    | {
        kind: 'zedvevo';
        key: string;
        id: string;
        title: string;
        imageAlt?: string;
        subtitle: string;
        thumbnailUrl: string;
        mobileThumbnailUrl?: string;
        duration?: string;
        views: number;
      }
    | {
        kind: 'youtube';
        key: string;
        title: string;
        imageAlt?: string;
        subtitle: string;
        thumbnailUrl: string;
        mobileThumbnailUrl?: string;
        duration?: string;
        views: number;
        video: YouTubeChannelVideo;
      };

  const mergedChannelAndDiscover = [
    ...officialZedvevoVideos,
    ...(adminSettings.enableYouTubeDiscovery === false
      ? []
      : youtubeDiscoverVideos.filter(
          (d) => !officialZedvevoVideos.some((o) => o.youtubeId === d.youtubeId)
        )),
  ];

  const popularVideoCards: HomeVideoCard[] = [
    ...videos.map((v) => ({
      kind: 'zedvevo' as const,
      key: v.id,
      id: v.id,
      title: v.title,
      imageAlt: v.imageAlt || `${v.title} by ${v.artistName} — Zedvevo video thumbnail`,
      subtitle: `${v.artistName} · ${formatViewsMetric(v.views)}`,
      thumbnailUrl: v.thumbnailUrl,
      mobileThumbnailUrl: v.mobileThumbnailUrl,
      duration: v.duration,
      views: v.views,
    })),
    ...mergedChannelAndDiscover
      .filter((yt) => !existingYtIds.has(yt.youtubeId))
      .map((yt) => ({
        kind: 'youtube' as const,
        key: `vid_${yt.youtubeId}`,
        title: yt.title,
        imageAlt: `${yt.title} — ${yt.channelTitle || 'Zedvevo Videos'} video thumbnail`,
        subtitle: `${yt.channelTitle || 'Zedvevo Videos'}${yt.viewCount > 0 ? ` · ${formatViewsMetric(yt.viewCount)}` : ''}`,
        thumbnailUrl: yt.thumbnailUrl,
        duration: yt.duration,
        views: yt.viewCount || 0,
        video: yt,
      })),
  ];

  const mostViewedVideos = [...popularVideoCards].sort((a, b) => (b.views || 0) - (a.views || 0));
  const top5Chart = (weeklyTop5.length > 0 ? weeklyTop5 : computedWeeklyRankings).slice(0, 5);
  const trendingMusic = [...tracks].sort((a, b) => b.plays - a.plays || b.likes - a.likes);
  const latestReleases = [...tracks].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  const exclusiveTracks = tracks.filter((t) => t.exclusive || t.jingleApplied);
  const popularAlbums = [...albums].sort(
    (a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.trackIds.length - a.trackIds.length
  );
  const recommendedPlaylists = [...playlists]
    .filter(
      (pl) =>
        Array.isArray(pl.trackIds) &&
        pl.trackIds.length > 0 &&
        pl.trackIds.some((id) => tracks.some((t) => t.id === id))
    )
    .sort(
      (a, b) => Number(Boolean(b.isEditorial)) - Number(Boolean(a.isEditorial)) || b.trackIds.length - a.trackIds.length
    );

  const recentIdsCombined = Array.from(
    new Set([
      ...streamingHistory.map((h) => h.trackId),
      ...recentTrackIds,
    ])
  );
  const recentlyPlayedTracks = recentIdsCombined
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  useEffect(() => {
    if (activeHeroBanners.length <= 1) return;
    const timer = setInterval(() => {
      setBannerIdx((prev) => (prev + 1) % activeHeroBanners.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeHeroBanners.length]);

  const activeBanner = activeHeroBanners.length > 0 ? activeHeroBanners[bannerIdx % activeHeroBanners.length] : null;
  const sectionsConfig =
    adminSettings.homepageSections && adminSettings.homepageSections.length > 0
      ? adminSettings.homepageSections
      : DEFAULT_HOMEPAGE_SECTIONS;

  const renderTrackRail = (
    railKey: string,
    title: string,
    icon: React.ReactNode,
    items: typeof tracks,
    _emptyText: string,
    seeAllTab = 'music'
  ) => {
    if (items.length === 0) return null;
    const isExpanded = Boolean(expandedRails[railKey]);
    const displayItems = isExpanded ? items : items.slice(0, 20);
    return (
    <section>
      <div className="flex items-center justify-between mb-3.5">
        <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
          {icon} {title} <span className="text-xs font-bold text-zinc-400 tabular-nums">({items.length})</span>
        </h3>
        <div className="flex items-center gap-3">
          {items.length > 20 && (
            <button
              type="button"
              onClick={() => toggleRailExpanded(railKey)}
              className="text-xs font-bold text-zinc-300 hover:text-[#C8F900]"
            >
              {isExpanded ? 'Show Fewer' : `Show All (${items.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab(seeAllTab)}
            className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
          >
            See all <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {false ? null : (
        <div className={isExpanded ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4' : 'flex gap-4 overflow-x-auto pb-2 no-scrollbar'}>
          {displayItems.map((track) => {
            const active = currentTrack?.id === track.id;
            const handleSongClick = () => {
              if (active) {
                setPlayerMode('expanded');
                if (!isPlaying) togglePlay();
              } else {
                playTrack(track, items);
              }
            };
            return (
              <div
                key={track.id}
                className={`${isExpanded ? 'w-full' : 'min-w-[162px] max-w-[175px] shrink-0'} ios-card p-2.5 card-3d group ${
                  active ? 'ring-2 ring-[#C8F900]/70' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={handleSongClick}
                  className="relative aspect-square w-full rounded-2xl overflow-hidden bg-[#181826] mb-2.5 block"
                >
                  <SmartImage
                    src={track.coverUrl || track.originalCoverUrl}
                    mobileSrc={track.mobileThumbnailUrl}
                    fallbackSrc={track.originalCoverUrl || track.ogImageUrl}
                    variant="square"
                    alt={track.imageAlt || track.title}
                    fallbackLabel={track.title}
                    fallbackType="music"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <ZedvevoWatermark position="top-left" size="xs" />
                  <span className={`absolute bottom-2 right-2 w-9 h-9 rounded-full flex items-center justify-center shadow-lg transition-all ${
                    active
                      ? 'zed-btn-gold'
                      : 'zed-btn-icon ring-1 ring-[#FACC15]/50 text-[#FDE047] group-hover:scale-105'
                  }`}>
                    {active && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleSongClick}
                  className="font-bold text-sm text-white hover:text-[#C8F900] truncate block w-full text-left"
                >
                  {track.title}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectArtist(track.artistId)}
                  className="text-xs text-zinc-400 hover:text-[#C8F900] truncate block w-full text-left"
                >
                  {track.artistName}
                </button>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 mt-1 tabular-nums">
                  <span className="truncate">{formatViewsMetric(track.plays)} · {formatLikesMetric(track.likes)}</span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {track.downloadPermitted !== false && (
                      <button
                        type="button"
                        aria-label={`Download ${track.title}`}
                        title="Open Download Center"
                        onClick={() =>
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
                          })
                        }
                        className="text-zinc-400 hover:text-[#C8F900] p-1"
                      >
                        <Download className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Share ${track.title}`}
                      onClick={() =>
                        openFacebookShare({
                          mediaId: track.id,
                          mediaType: 'song',
                          slug: track.slug,
                          title: track.title,
                          artistName: track.artistName,
                          description: track.seoDescription || `Stream ${track.title} by ${track.artistName} on Zedvevo.`,
                          thumbnailUrl: track.coverUrl,
                          ogImageUrl: track.ogImageUrl || track.coverUrl,
                          shareUrl: buildPublicShareLink('song', track.slug || track.id),
                        })
                      }
                      className="text-zinc-400 hover:text-[#C8F900] p-1"
                    >
                      <Share2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {(track.createdAt || track.releaseDate) && (
                  <p className="text-[10px] text-zinc-400 truncate tabular-nums">
                    {formatReleasedAgo(track.createdAt, track.releaseDate)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
    );
  };

  const renderSection = (section: { id: string; title: string; enabled: boolean }) => {
    if (!section.enabled) return null;

    switch (section.id) {
      case 'featured_artists':
        if (artistsOnly.length === 0) return null;
        return (
          <React.Fragment key={section.id}>
          <section>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Star className="w-5 h-5 text-[#C8F900] fill-current" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('artists')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                See all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {(
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {artistsOnly.slice(0, 24).map((artist) => {
                  const isFollowing = followedArtistIds.has(artist.uid);
                  return (
                    <div
                      key={artist.uid}
                      className="min-w-[162px] max-w-[175px] shrink-0 ios-card p-3 card-3d flex flex-col justify-between"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectArtist(artist.uid)}
                        className="text-left block w-full"
                      >
                        <div className="aspect-square rounded-2xl overflow-hidden bg-[#181826] mb-2.5">
                          <SmartImage
                            src={artist.avatarUrl}
                            alt={artist.displayName}
                            fallbackLabel={artist.displayName}
                            fallbackType="avatar"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <h4 className="font-bold text-sm text-white flex items-center gap-1 truncate">
                          <span className="truncate">{artist.displayName}</span>
                          {artist.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </h4>
                        <p className="text-xs text-zinc-400 tabular-nums mt-0.5 truncate">
                          {artist.genre || 'Artist'} · {formatFollowersMetric(artist.followersCount)}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleFollowArtist(artist.uid)}
                        className={`mt-3 w-full py-2 rounded-xl text-xs font-bold transition-colors ${
                          isFollowing
                            ? 'bg-white/10 text-zinc-200 hover:bg-white/15'
                            : 'zed-btn-icon text-white'
                        }`}
                      >
                        {isFollowing ? 'Unfollow' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          <AdSlot placement="home_below_featured" />
        </React.Fragment>
        );

      case 'top5_weekly':
        if (top5Chart.length === 0) return null;
        return (
          <section key={section.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
                  <Flame className="w-5 h-5 text-[#C8F900]" /> Top 5 Songs of the Week
                </h3>
                <p className="text-xs text-zinc-400">
                  Official weekly chart ({weeklyPeriodInfo.weekStart} – {weeklyPeriodInfo.weekEnd})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('music')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                Full Charts <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {(
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
                {top5Chart.map((entry, idx) => {
                  const fullTrack = tracks.find((t) => t.id === entry.trackId);
                  const isLiked = likedTrackIds.has(entry.trackId);
                  const isTopActive = Boolean(fullTrack && currentTrack?.id === fullTrack.id);
                  const handlePlayTop = () => {
                    if (!fullTrack) return;
                    if (isTopActive) {
                      setPlayerMode('expanded');
                      if (!isPlaying) togglePlay();
                    } else {
                      const topTracks = top5Chart
                        .map((e) => tracks.find((t) => t.id === e.trackId))
                        .filter((t): t is NonNullable<typeof t> => Boolean(t));
                      playTrack(fullTrack, topTracks);
                    }
                  };
                  return (
                    <div
                      key={entry.trackId}
                      className={`ios-card p-3.5 card-3d flex md:flex-col items-center md:items-stretch gap-3 justify-between ${
                        isTopActive ? 'ring-2 ring-[#C8F900]/70' : ''
                      }`}
                    >
                      <div className="flex md:block items-center gap-3 min-w-0 flex-1">
                        <div className="relative w-16 h-16 md:w-full md:aspect-square rounded-2xl overflow-hidden bg-[#181826] shrink-0 md:mb-2.5">
                          <SmartImage
                            src={fullTrack?.coverUrl || entry.coverUrl}
                            mobileSrc={fullTrack?.mobileThumbnailUrl}
                            variant="square"
                            priority={idx < 2}
                            alt={fullTrack?.imageAlt || entry.title}
                            fallbackLabel={entry.title}
                            fallbackType="music"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 min-w-[26px] h-[26px] px-1.5 rounded-xl bg-[#05050A]/90 border border-white/15 text-[#C8F900] text-xs font-extrabold flex items-center justify-center tabular-nums shadow">
                            #{entry.rank || idx + 1}
                          </span>
                          <button
                            type="button"
                            aria-label={`Play ${entry.title}`}
                            onClick={handlePlayTop}
                            className="absolute bottom-2 right-2 w-8 h-8 rounded-full zed-btn-icon ring-1 ring-[#FACC15]/70 text-[#FDE047] flex items-center justify-center shadow-md hover:scale-105 transition-transform"
                          >
                            {isTopActive && isPlaying ? (
                              <Pause className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            )}
                          </button>
                        </div>

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={handlePlayTop}
                            className="font-bold text-sm text-white hover:text-[#C8F900] truncate block w-full text-left"
                          >
                            {entry.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectArtist(entry.artistId)}
                            className="text-xs text-zinc-400 hover:text-[#C8F900] truncate block text-left"
                          >
                            {entry.artistName}
                          </button>
                          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums truncate">
                            {formatCompactMetric(entry.weeklyStreams)} wk · {formatViewsMetric(entry.totalStreams)}
                          </p>
                          {(() => {
                            const rel = formatReleasedAgo(
                              fullTrack?.createdAt || entry.updatedAt,
                              fullTrack?.releaseDate
                            );
                            if (!rel) return null;
                            return (
                              <p className="text-[10px] font-semibold text-[#FACC15] mt-0.5 truncate tabular-nums">
                                {rel}
                              </p>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:pt-2 md:border-t md:border-white/10 shrink-0">
                        <span className="hidden md:inline text-[11px] font-bold text-[#C8F900] tabular-nums">
                          Top #{entry.rank || idx + 1}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {fullTrack && fullTrack.downloadPermitted !== false && (
                            <button
                              type="button"
                              aria-label={`Download ${entry.title}`}
                              title="Open Download Center"
                              onClick={() =>
                                openDownloadCenter({
                                  mediaId: fullTrack.id,
                                  mediaType: 'song',
                                  title: fullTrack.title,
                                  artistName: fullTrack.artistName,
                                  thumbnailUrl: fullTrack.coverUrl,
                                  coverUrl: fullTrack.coverUrl,
                                  fileUrl: fullTrack.brandedAudioUrl || fullTrack.originalAudioUrl || fullTrack.audioUrl,
                                  fallbackFileUrls: [fullTrack.originalAudioUrl, fullTrack.audioUrl, fullTrack.brandedAudioUrl].filter(
                                    (u): u is string => Boolean(u)
                                  ),
                                  jingleUrl: fullTrack.jingleUrl,
                                  album: fullTrack.album,
                                  duration: fullTrack.duration,
                                  downloadPermitted: fullTrack.downloadPermitted,
                                })
                              }
                              className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-zinc-400 hover:bg-white/10 hover:text-white"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void likeTrack(entry.trackId)}
                            aria-label="Like song"
                            className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors ${
                              isLiked ? 'text-[#C8F900] bg-[#C8F900]/15' : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );

      case 'podcasts':
        if (podcasts.length === 0 && podcastEpisodes.length === 0) return null;
        return (
          <section key={section.id} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Mic className="w-5 h-5 text-[#D946EF]" /> Podcast by Zedvevo
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('podcasts')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                All Podcasts <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {(
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {podcasts.map((show) => (
                  <button
                    key={show.id}
                    type="button"
                    onClick={() => onSelectPodcast(show.id)}
                    className="min-w-[172px] max-w-[185px] shrink-0 text-left ios-card p-3 card-3d group"
                  >
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#181826] mb-2.5 relative">
                      <SmartImage
                        src={show.coverUrl}
                        alt={show.title}
                        fallbackLabel={show.title}
                        fallbackType="music"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <h4 className="font-bold text-sm text-white truncate">{show.title}</h4>
                    <p className="text-xs text-zinc-400 truncate">
                      {show.hostName} · {show.category}
                    </p>
                  </button>
                ))}
                {podcasts.length === 0 &&
                  podcastEpisodes.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => playPodcastEpisode(ep, podcastEpisodes)}
                      className="min-w-[172px] max-w-[185px] shrink-0 text-left ios-card p-3 card-3d"
                    >
                      <div className="aspect-square rounded-2xl overflow-hidden bg-[#181826] mb-2.5">
                        <SmartImage
                          src={ep.coverUrl}
                          alt={ep.title}
                          fallbackLabel={ep.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <h4 className="font-bold text-sm text-white truncate">{ep.title}</h4>
                      <p className="text-xs text-zinc-400 truncate">{ep.podcastTitle}</p>
                    </button>
                  ))}
              </div>
            )}
          </section>
        );

      case 'trending_music':
        return (
          <React.Fragment key={section.id}>
            {renderTrackRail(
              'trending_music',
              section.title,
              <Music className="w-5 h-5 text-[#C8F900]" />,
              trendingMusic,
              'Upload tracks from your device to populate Trending Music.'
            )}
          </React.Fragment>
        );

      case 'latest_releases':
        return (
          <React.Fragment key={section.id}>
            {renderTrackRail(
              'latest_releases',
              section.title,
              <Disc className="w-5 h-5 text-[#D946EF]" />,
              latestReleases,
              'New song releases will appear here as soon as artists publish them.'
            )}
          </React.Fragment>
        );

      case 'trending_videos':
        if (adminSettings.playerShowHomeSection === false) return null;
        if (popularVideoCards.length === 0) return null;
        return (
          <React.Fragment key={section.id}>
            <section>
              <div className="flex items-center justify-between mb-3.5">
                <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                  <Video className="w-5 h-5 text-[#D946EF]" /> {section.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('videos')}
                  className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1 tabular-nums"
                >
                  View All ({popularVideoCards.length}) <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {(
                <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                  {popularVideoCards.slice(0, 60).map((card, vIdx) => (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => {
                        openVideoInPlayer(
                          card.kind === 'zedvevo'
                            ? { kind: 'zedvevo', id: card.id }
                            : { kind: 'youtube', video: card.video }
                        );
                        setActiveTab('videos');
                      }}
                      className="min-w-[245px] max-w-[260px] shrink-0 text-left ios-card overflow-hidden card-3d group"
                    >
                      <div className="relative aspect-video bg-[#0B0B12] overflow-hidden">
                        <SmartImage
                          src={card.thumbnailUrl}
                          mobileSrc={card.mobileThumbnailUrl}
                          variant="landscape"
                          priority={vIdx < 2}
                          alt={card.imageAlt || card.title}
                          youtubeId={card.kind === 'youtube' ? card.video.youtubeId : undefined}
                          fallbackLabel={card.title}
                          fallbackType="video"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <ZedvevoWatermark position="top-left" size="xs" />
                        <div className="absolute inset-0 bg-black/35 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="w-10 h-10 rounded-full zed-btn-icon ring-1 ring-[#FACC15]/75 text-[#FDE047] flex items-center justify-center shadow-lg">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        {card.duration && (
                          <span className="absolute bottom-2 right-2 bg-black/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums">
                            {card.duration}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <h4 className="font-bold text-xs md:text-sm text-white line-clamp-1">{card.title}</h4>
                        <p className="text-xs text-zinc-400 mt-0.5 tabular-nums line-clamp-1">{card.subtitle}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
            <AdSlot placement="between_collections" sectionId="trending_videos" />
          </React.Fragment>
        );

      case 'popular_albums':
        if (popularAlbums.length === 0) return null;
        return (
          <React.Fragment key={section.id}>
          <section>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Disc className="w-5 h-5 text-[#C8F900]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('music')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                See all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {popularAlbums.map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => onSelectAlbum(album.id)}
                    className="min-w-[165px] max-w-[180px] shrink-0 text-left ios-card p-2.5 card-3d group"
                  >
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#181826] mb-2.5">
                      <SmartImage
                        src={album.coverUrl}
                        mobileSrc={album.mobileThumbnailUrl}
                        variant="square"
                        alt={album.imageAlt || album.title}
                        fallbackLabel={album.title}
                        fallbackType="music"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <h4 className="font-bold text-sm text-white truncate">{album.title}</h4>
                    <p className="text-xs text-zinc-400 truncate">
                      {album.artistName} · {album.trackIds.length} songs
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
          <AdSlot placement="home_between_collections" sectionId="popular_albums" />
        </React.Fragment>
        );

      case 'new_music':
        return (
          <React.Fragment key={section.id}>
            {renderTrackRail(
              'new_music',
              section.title,
              <Sparkles className="w-5 h-5 text-[#C8F900]" />,
              latestReleases,
              'Freshly uploaded music will appear here.'
            )}
          </React.Fragment>
        );

      case 'recommended_playlists':
        if (recommendedPlaylists.length === 0) return null;
        return (
          <section key={section.id}>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <ListMusic className="w-5 h-5 text-[#D946EF]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                Playlists <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {recommendedPlaylists.map((pl) => {
                  const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        if (plTracks.length > 0) {
                          playTrack(plTracks[0], plTracks);
                        } else {
                          setActiveTab('library');
                        }
                      }}
                      className="min-w-[180px] max-w-[200px] shrink-0 text-left ios-card p-3 card-3d group"
                    >
                      <div className="aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-[#9333EA] to-[#D946EF] text-white flex items-center justify-center mb-2.5">
                        {pl.coverUrl ? (
                          <SmartImage
                            src={pl.coverUrl}
                            alt={pl.title}
                            fallbackLabel={pl.title}
                            fallbackType="music"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ListMusic className="w-9 h-9 opacity-90" />
                        )}
                      </div>
                      <h4 className="font-bold text-sm text-white truncate">{pl.title}</h4>
                      <p className="text-xs text-zinc-400 truncate">
                        {pl.ownerName} · {pl.trackIds.length} tracks
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );

      case 'recently_played':
        if (recentlyPlayedTracks.length === 0) return null;
        return (
          <React.Fragment key={section.id}>
            {renderTrackRail(
              'recently_played',
              section.title,
              <Clock className="w-5 h-5 text-[#C8F900]" />,
              recentlyPlayedTracks,
              'Start listening to build your Recently Played history.',
              'library'
            )}
          </React.Fragment>
        );

      case 'featured_creators':
        if (creatorsOnly.length === 0) return null;
        return (
          <section key={section.id}>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-[#D946EF]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('artists')}
                className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
              >
                See all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {creatorsOnly.slice(0, 24).map((creator) => {
                  const isFollowing = followedArtistIds.has(creator.uid);
                  return (
                    <div
                      key={creator.uid}
                      className="min-w-[162px] max-w-[175px] shrink-0 ios-card p-3 card-3d flex flex-col justify-between"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectArtist(creator.uid)}
                        className="text-left block w-full"
                      >
                        <div className="aspect-square rounded-2xl overflow-hidden bg-[#181826] mb-2.5">
                          <SmartImage
                            src={creator.avatarUrl}
                            alt={creator.displayName}
                            fallbackLabel={creator.displayName}
                            fallbackType="avatar"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <h4 className="font-bold text-sm text-white truncate flex items-center gap-1">
                          <span className="truncate">{creator.displayName}</span>
                          {creator.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </h4>
                        <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          {creator.role === 'label'
                            ? 'Record Label'
                            : creator.role === 'influencer'
                              ? 'Influencer'
                              : 'Creator'}{' '}
                          · {formatFollowersMetric(creator.followersCount)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFollowArtist(creator.uid)}
                        className={`mt-3 w-full py-2 rounded-xl text-xs font-bold transition-colors ${
                          isFollowing ? 'bg-white/10 text-zinc-200 hover:bg-white/15' : 'zed-btn-icon text-white'
                        }`}
                      >
                        {isFollowing ? 'Unfollow' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );

      case 'zedvevo_exclusive':
        return (
          <React.Fragment key={section.id}>
            {renderTrackRail(
              'zedvevo_exclusive',
              section.title,
              <Sparkles className="w-5 h-5 text-[#D946EF]" />,
              exclusiveTracks.length > 0 ? exclusiveTracks : latestReleases,
              'Zedvevo-branded exclusives will appear here.'
            )}
          </React.Fragment>
        );

      default:
        return null;
    }
  };

  const featuredDiscoverTrack = trendingMusic[0] || latestReleases[0] || null;
  const firstName =
    (currentProfile?.displayName || firebaseUser?.displayName || 'Listener')
      .trim()
      .split(/\s+/)[0] || 'Listener';
  const greetingAvatar = currentProfile?.avatarUrl || firebaseUser?.photoURL || '';
  const filteredQuickTracks =
    discoverFilter === 'new_release'
      ? latestReleases
      : discoverFilter === 'trending'
        ? trendingMusic
        : discoverFilter === 'top'
          ? (top5Chart
              .map((c) => tracks.find((t) => t.id === c.trackId))
              .filter((t): t is NonNullable<typeof t> => Boolean(t)).length > 0
              ? top5Chart
                  .map((c) => tracks.find((t) => t.id === c.trackId))
                  .filter((t): t is NonNullable<typeof t> => Boolean(t))
              : trendingMusic)
          : [];

  return (
    <div className="max-w-7xl mx-auto px-4 pt-4 pb-36 space-y-7">
      {postUploadCard && (
        <section
          aria-label="Upload published share card"
          className="ios-card p-4 sm:p-5 border border-[#C8F900]/35 bg-[#121912]/90 shadow-lg rounded-3xl"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#181826] shrink-0">
              <SmartImage
                src={postUploadCard.imageUrl}
                alt={postUploadCard.title}
                fallbackLabel={postUploadCard.title}
                fallbackType={postUploadCard.type === 'video' ? 'video' : 'music'}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-[#C8F900] text-xs font-extrabold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Your {postUploadCard.type === 'video' ? 'video' : 'song'} is live! Share link ready
                </span>
              </div>
              <h3 className="font-display text-base font-extrabold text-white truncate">
                {postUploadCard.title}
              </h3>
              <p className="text-xs text-zinc-400 truncate">
                {postUploadCard.artistName}
                {postUploadCard.featuring ? ` ft. ${postUploadCard.featuring}` : ''} •{' '}
                {postUploadCard.views.toLocaleString()} views
              </p>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                  value={postUploadCard.shareUrl}
                  aria-label="Published share link"
                  className="flex-1 min-w-0 h-9 rounded-xl bg-[#0B0B12] border border-white/15 px-3 text-[11px] font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPostUploadLink()}
                  className="h-9 px-3.5 rounded-xl zed-btn-icon text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedPostUploadLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPostUploadLink ? 'Copied' : 'Copy Link'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openFacebookShare({
                      mediaId: postUploadCard.id,
                      mediaType: postUploadCard.type,
                      slug: postUploadCard.slug,
                      title: postUploadCard.title,
                      artistName: postUploadCard.artistName,
                      description: `${postUploadCard.artistName}${
                        postUploadCard.featuring ? ` ft. ${postUploadCard.featuring}` : ''
                      } • ${postUploadCard.title} • ${postUploadCard.views.toLocaleString()} views`,
                      thumbnailUrl: postUploadCard.imageUrl || '',
                      ogImageUrl: postUploadCard.imageUrl || '',
                      shareUrl: postUploadCard.shareUrl,
                    })
                  }
                  className="h-9 px-3.5 rounded-xl bg-[#D946EF] hover:bg-[#E879F9] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
                <button
                  type="button"
                  onClick={handleDismissPostUploadCard}
                  aria-label="Dismiss upload link card"
                  className="h-9 w-9 rounded-xl bg-[#181826] border border-white/10 text-zinc-400 hover:text-white inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Reference Greeting, Filter Bar, Curated Discover Weekly & Top Daily Playlists */}
      <section aria-label="Discover showcase" className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => (firebaseUser ? setActiveTab('profile') : openAuthModal('login'))}
              className="w-12 h-12 rounded-full overflow-hidden border-2 border-[#C8F900]/45 bg-[#151520] shrink-0 flex items-center justify-center"
              aria-label="Open profile"
            >
              {greetingAvatar ? (
                <SmartImage
                  src={greetingAvatar}
                  alt={firstName}
                  fallbackLabel={firstName}
                  fallbackType="avatar"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display font-extrabold text-base text-[#C8F900]">
                  {firstName.charAt(0).toUpperCase()}
                </span>
              )}
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white truncate">
                Hi, {firstName}
              </h1>
            </div>
          </div>

          {currentTrack && (
            <button
              type="button"
              onClick={() => setPlayerMode('expanded')}
              className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#151520] border border-white/10 hover:border-[#C8F900]/50 text-xs font-bold text-white transition-colors shrink-0"
            >
              <span className="w-2 h-2 rounded-full bg-[#C8F900] animate-pulse" />
              <span className="max-w-[160px] truncate">{currentTrack.title}</span>
            </button>
          )}
        </div>

        {/* Category Pills matching reference */}
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'new_release', label: 'New Release' },
              { id: 'trending', label: 'Trending' },
              { id: 'top', label: 'Top' },
            ] as const
          ).map((pill) => {
            const isSelected = discoverFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setDiscoverFilter(pill.id)}
                className={`px-5 py-2 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
                  isSelected
                    ? 'zed-btn-icon text-white'
                    : 'bg-[#151520] text-zinc-200 border border-white/10 hover:border-[#A855F7]/50 hover:text-white'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {discoverFilter !== 'all' && filteredQuickTracks.length > 0 && (
          <div className="space-y-3">
            {renderTrackRail(
              `quick_${discoverFilter}`,
              discoverFilter === 'new_release'
                ? 'New Release'
                : discoverFilter === 'trending'
                  ? 'Trending Songs'
                  : 'Top Songs',
              <Sparkles className="w-5 h-5 text-[#C8F900]" />,
              filteredQuickTracks,
              'No tracks available yet.'
            )}
          </div>
        )}

        {/* Curated & trending + Discover weekly showcase */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white">
              Curated &amp; trending
            </h2>
            <div className="relative rounded-[28px] overflow-hidden zed-discover-gradient min-h-[205px] sm:min-h-[225px] flex items-stretch">
              <div className="relative z-10 flex-1 p-5 sm:p-7 flex flex-col justify-between max-w-[68%] sm:max-w-[60%]">
                <div className="space-y-1.5">
                  <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#05050A] tracking-tight">
                    Discover weekly
                  </h3>
                  <p className="text-xs sm:text-sm font-medium text-[#1F0B35]/90 leading-snug max-w-[235px]">
                    Your weekly mixtape of fresh tracks &amp; hidden gems.
                  </p>
                </div>

                <div className="flex items-center gap-4 pt-5">
                  <button
                    type="button"
                    aria-label="Play Discover weekly"
                    onClick={() => {
                      if (featuredDiscoverTrack) {
                        playTrack(featuredDiscoverTrack, trendingMusic.length > 0 ? trendingMusic : tracks);
                      } else {
                        setActiveTab('music');
                      }
                    }}
                    className="w-11 h-11 rounded-full bg-[#05050A] text-white flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-transform"
                  >
                    {featuredDiscoverTrack && currentTrack?.id === featuredDiscoverTrack.id && isPlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="Like featured track"
                    onClick={() => {
                      if (featuredDiscoverTrack) void likeTrack(featuredDiscoverTrack.id);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#05050A] hover:bg-black/10 transition-colors"
                  >
                    <Heart
                      className={`w-5 h-5 ${
                        featuredDiscoverTrack && likedTrackIds.has(featuredDiscoverTrack.id) ? 'fill-current' : ''
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    aria-label="Download featured track"
                    onClick={() => {
                      if (featuredDiscoverTrack) {
                        openDownloadCenter({
                          mediaId: featuredDiscoverTrack.id,
                          mediaType: 'song',
                          title: featuredDiscoverTrack.title,
                          artistName: featuredDiscoverTrack.artistName,
                          thumbnailUrl: featuredDiscoverTrack.coverUrl,
                          coverUrl: featuredDiscoverTrack.coverUrl,
                          fileUrl:
                            featuredDiscoverTrack.brandedAudioUrl ||
                            featuredDiscoverTrack.originalAudioUrl ||
                            featuredDiscoverTrack.audioUrl,
                          fallbackFileUrls: [
                            featuredDiscoverTrack.originalAudioUrl,
                            featuredDiscoverTrack.audioUrl,
                            featuredDiscoverTrack.brandedAudioUrl,
                          ].filter((u): u is string => Boolean(u)),
                          jingleUrl: featuredDiscoverTrack.jingleUrl,
                          album: featuredDiscoverTrack.album,
                          duration: featuredDiscoverTrack.duration,
                          downloadPermitted: featuredDiscoverTrack.downloadPermitted,
                        });
                      } else {
                        setActiveTab('music');
                      }
                    }}
                    className="w-9 h-9 rounded-full border border-[#05050A]/65 flex items-center justify-center text-[#05050A] hover:bg-black/10 transition-colors"
                  >
                    <Download className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    aria-label="Share Discover weekly"
                    onClick={() => {
                      if (featuredDiscoverTrack) {
                        openFacebookShare({
                          mediaId: featuredDiscoverTrack.id,
                          mediaType: 'song',
                          slug: featuredDiscoverTrack.slug,
                          title: featuredDiscoverTrack.title,
                          artistName: featuredDiscoverTrack.artistName,
                          description: `Stream ${featuredDiscoverTrack.title} by ${featuredDiscoverTrack.artistName} on Zedvevo.`,
                          thumbnailUrl: featuredDiscoverTrack.coverUrl,
                          ogImageUrl: featuredDiscoverTrack.ogImageUrl || featuredDiscoverTrack.coverUrl,
                          shareUrl: buildPublicShareLink('song', featuredDiscoverTrack.slug || featuredDiscoverTrack.id),
                        });
                      } else {
                        setActiveTab('music');
                      }
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[#05050A] hover:bg-black/10 transition-colors"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="absolute right-0 top-0 bottom-0 w-[44%] sm:w-[46%] pointer-events-none select-none overflow-hidden">
                <img
                  src={discoverWeeklyHeadphonesImg}
                  alt="Discover weekly music listener with headphones"
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-[#D946EF]/80 via-[#9333EA]/35 to-transparent" />
              </div>
              <div className="hidden sm:block absolute right-0 top-3 bottom-3 w-1.5 rounded-l-full bg-[#C8F900]" />
            </div>
          </div>

          {/* Top daily playlists matching reference */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-white">
                Top daily playlists
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('music')}
                className="text-xs font-bold text-[#C8F900] hover:text-white inline-flex items-center gap-1"
              >
                See all <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {recommendedPlaylists.length > 0
                ? recommendedPlaylists.slice(0, 3).map((pl) => {
                    const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
                    const plCover = pl.coverUrl || plTracks[0]?.coverUrl || '';
                    return (
                      <div
                        key={`top_pl_${pl.id}`}
                        className="ios-card px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-[#C8F900]/35 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (plTracks.length > 0) playTrack(plTracks[0], plTracks);
                            else setActiveTab('music');
                          }}
                          className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                        >
                          <div className="w-13 h-13 rounded-2xl overflow-hidden bg-[#1B1B29] shrink-0">
                            <SmartImage
                              src={plCover}
                              alt={pl.title}
                              fallbackLabel={pl.title}
                              fallbackType="music"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-sm text-white truncate">{pl.title}</h3>
                            <p className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                              By {pl.ownerName} · {pl.trackIds.length} Songs
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Play ${pl.title}`}
                          onClick={() => {
                            if (plTracks.length > 0) playTrack(plTracks[0], plTracks);
                            else setActiveTab('music');
                          }}
                          className="w-9 h-9 rounded-full zed-btn-icon-surface hover:border-[#FACC15]/80 text-[#FDE047] flex items-center justify-center shrink-0 transition-all"
                        >
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </button>
                      </div>
                    );
                  })
                : trendingMusic.slice(0, 3).map((tr) => {
                    const isActive = currentTrack?.id === tr.id;
                    const handleRowClick = () => {
                      if (isActive) {
                        setPlayerMode('expanded');
                        if (!isPlaying) togglePlay();
                      } else {
                        playTrack(tr, trendingMusic);
                      }
                    };
                    return (
                      <div
                        key={`top_tr_${tr.id}`}
                        className={`ios-card px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          isActive ? 'border-[#C8F900]/65' : 'hover:border-[#C8F900]/35'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={handleRowClick}
                          className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                        >
                          <div className="w-13 h-13 rounded-2xl overflow-hidden bg-[#1B1B29] shrink-0">
                            <SmartImage
                              src={tr.coverUrl || tr.originalCoverUrl}
                              alt={tr.title}
                              fallbackLabel={tr.title}
                              fallbackType="music"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-sm text-white truncate">{tr.title}</h3>
                            <p className="text-xs text-zinc-400 truncate mt-0.5 tabular-nums">
                              By {tr.artistName} · {formatViewsMetric(tr.plays)}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Play ${tr.title}`}
                          onClick={handleRowClick}
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all ${
                            isActive
                              ? 'zed-btn-gold'
                              : 'zed-btn-icon-surface hover:border-[#FACC15]/80 text-[#FDE047]'
                          }`}
                        >
                          {isActive && isPlaying ? (
                            <Pause className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </button>
                      </div>
                    );
                  })}
            </div>
          </div>
        </div>
      </section>

      {/* Hero Sliding Banner */}
      {loadingCatalog && tracks.length === 0 && profiles.length === 0 && videos.length === 0 ? (
        <section aria-label="Loading live content" className="space-y-6 animate-pulse">
          <div className="h-64 md:h-[360px] rounded-[28px] ios-skeleton" />
          <div className="h-14 rounded-2xl ios-skeleton" />
          <div className="space-y-3">
            <div className="h-6 w-48 rounded-lg ios-skeleton" />
            <div className="flex gap-4 overflow-hidden">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="min-w-[162px] h-52 rounded-2xl ios-skeleton shrink-0" />
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="h-6 w-44 rounded-lg ios-skeleton" />
            <div className="flex gap-4 overflow-hidden">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="min-w-[235px] h-40 rounded-2xl ios-skeleton shrink-0" />
              ))}
            </div>
          </div>
        </section>
      ) : (
      <>
      {adminSettings.showHeroBanner !== false && (
      <section aria-label="Featured Showcase">
        {activeBanner ? (
          <div className="relative h-64 md:h-[360px] rounded-[28px] overflow-hidden shadow-2xl border border-white/10 bg-[#0D0D16]">
            <SmartImage
              src={activeBanner.imageUrl}
              fallbackSrc={adminSettings.heroBannerUrl || [heroStageImg, heroStudioImg, heroAwardsImg][bannerIdx % 3]}
              alt={activeBanner.title}
              priority
              fallbackLabel={activeBanner.title}
              fallbackType="banner"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#05050A]/92 via-[#05050A]/45 to-transparent flex flex-col justify-end p-6 md:p-10">
              {activeBanner.badge && (
                <span className="bg-[#C8F900] text-[#05050A] text-xs font-extrabold px-3 py-1 rounded-xl w-max mb-2.5">
                  {activeBanner.badge}
                </span>
              )}
              <h2 className="font-display text-2xl md:text-4xl font-extrabold text-white max-w-2xl text-balance">
                {activeBanner.title}
              </h2>
              {activeBanner.subtitle && (
                <p className="text-xs md:text-sm text-zinc-200 mt-1.5 max-w-xl">{activeBanner.subtitle}</p>
              )}
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setActiveTab(activeBanner.targetTab)}
                  className="zed-btn-icon font-extrabold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-2 transition-transform active:scale-95"
                >
                  <Play className="w-4 h-4 fill-current text-[#FDE047]" /> Explore Now
                </button>
              </div>
            </div>

            {activeHeroBanners.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() => setBannerIdx((bannerIdx - 1 + activeHeroBanners.length) % activeHeroBanners.length)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 border border-white/15 text-white hover:text-[#C8F900] flex items-center justify-center shadow"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => setBannerIdx((bannerIdx + 1) % activeHeroBanners.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/75 border border-white/15 text-white hover:text-[#C8F900] flex items-center justify-center shadow"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                  {activeHeroBanners.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-label={`Slide ${i + 1}`}
                      onClick={() => setBannerIdx(i)}
                      className={`h-2 rounded-full transition-all ${
                        i === bannerIdx % activeHeroBanners.length ? 'w-5 bg-[#C8F900]' : 'w-2 bg-white/50'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="relative rounded-[28px] overflow-hidden border border-white/10 bg-gradient-to-br from-[#0B0B14] via-[#1B1035] to-[#4C1D95] text-white p-7 md:p-10 shadow-2xl">
            <SmartImage
              src={adminSettings.heroBannerUrl || heroStageImg}
              fallbackSrc={heroStageImg}
              alt={adminSettings.appName || 'Zedvevo Featured Showcase'}
              priority
              fallbackType="banner"
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#05050A]/95 via-[#0F0920]/75 to-[#9333EA]/25" />
            <div className="relative z-10 max-w-2xl space-y-3">
              <p className="text-xs font-bold text-[#C8F900]">Zambia &amp; Africa Streaming Network</p>
              <h2 className="font-display text-2xl md:text-4xl font-extrabold leading-tight text-balance">
                Stream Authentic Music, Videos &amp; Podcasts on {adminSettings.appName || 'Zedvevo'}
              </h2>
              <p className="text-sm text-zinc-200 max-w-xl">
                Upload music with automatic Zedvevo audio branding, watch HD music videos, listen to Podcast by Zedvevo, and follow your favorite creators.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => (firebaseUser ? setActiveTab('artist_dashboard') : openAuthModal('register'))}
                  className="zed-btn-icon font-extrabold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-2 transition-colors"
                >
                  <Upload className="w-4 h-4 text-[#FDE047]" /> {firebaseUser ? 'Upload From Device' : 'Register / Upload'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('music')}
                  className="bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold text-xs md:text-sm px-5 py-2.5 rounded-2xl transition-colors"
                >
                  Browse Music
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('podcasts')}
                  className="bg-white/10 hover:bg-white/20 border border-white/10 text-white font-semibold text-xs md:text-sm px-5 py-2.5 rounded-2xl transition-colors"
                >
                  Listen to Podcasts
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('awards')}
                  className="bg-[#D946EF] hover:bg-[#E879F9] text-white font-extrabold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-1.5 shadow-lg transition-colors"
                >
                  <Trophy className="w-4 h-4" /> Local Awards
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* Live Site Views, Unique Visitors & Active Now Bar */}
      {adminSettings.showSiteViewsCounter !== false && (
        <section className="rounded-2xl bg-gradient-to-r from-[#11111A] via-[#19122B] to-[#11111A] text-white px-4 py-3.5 shadow-md border border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#C8F900]/15 border border-[#C8F900]/35 text-[#C8F900] text-xs font-extrabold tabular-nums">
                <span className="w-2 h-2 rounded-full bg-[#C8F900] animate-pulse" />
                {(siteMetrics.activeVisitors ?? 0).toLocaleString()} Active Now
              </span>
              {ac24Ctx.isAppCreator24 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/10 border border-white/15 text-zinc-200 text-[11px] font-bold">
                  <Smartphone className="w-3 h-3 text-[#C8F900]" /> App Connected
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#D946EF]" />
                <span className="text-zinc-400 font-medium">Total Views:</span>
                <span className="font-extrabold tabular-nums text-white">
                  {siteMetrics.totalViews.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[#C8F900]" />
                <span className="text-zinc-400 font-medium">Today:</span>
                <span className="font-extrabold tabular-nums text-white">
                  {siteMetrics.dailyViews.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#D946EF]" />
                <span className="text-zinc-400 font-medium">Visitors:</span>
                <span className="font-extrabold tabular-nums text-white">
                  {(siteMetrics.uniqueVisitors ?? siteMetrics.registeredVisitors ?? 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Immediate Top Homepage Ad Placement */}
      <AdSlot placement="home_above" allowAnyActiveFallback />

      {/* Local Awards Live Spotlight Strip (only shown when active awards campaigns exist) */}
      {(() => {
        const featuredAward =
          awardsCampaigns.find((c) => c.status === 'active') || awardsCampaigns[0] || null;
        if (!featuredAward) return null;
        return (
          <section className="rounded-[24px] bg-gradient-to-r from-[#141024] via-[#261144] to-[#4C1D95] border border-white/12 text-white p-5 md:p-6 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[#C8F900]/15 border border-[#C8F900]/40 flex items-center justify-center shrink-0">
                <Trophy className="w-6 h-6 text-[#C8F900]" />
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F0ABFC]">
                  {featuredAward ? `Local Awards · ${featuredAward.status.toUpperCase()}` : 'Zedvevo Local Awards'}
                </p>
                <h3 className="font-display text-base md:text-lg font-extrabold">
                  {featuredAward?.title || 'Vote for Your Favorite Local Artists & Register Now'}
                </h3>
                <p className="text-xs text-zinc-200">
                  {featuredAward
                    ? `${awardNominees.filter((n) => n.campaignId === featuredAward.id && n.status === 'approved').length} nominees · ${(featuredAward.totalVotes || 0).toLocaleString()} votes · Vote instantly without login`
                    : 'Celebrate top Zambian artists & creators with verified Mobile Money voting.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('awards')}
              className="zed-btn-gold font-extrabold text-xs px-5 py-3 rounded-2xl inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
            >
              <Trophy className="w-4 h-4" /> Open Local Awards
            </button>
          </section>
        );
      })()}

      {/* Most Viewed Videos & Most Played Songs ("Most Viewed") */}
      {adminSettings.showMostViewedHome !== false && (mostViewedVideos.length > 0 || trendingMusic.length > 0) && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#C8F900]" /> Most Viewed &amp; Most Played
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className="text-xs font-bold text-[#C8F900] hover:text-white flex items-center gap-1"
            >
              Explore All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
            {mostViewedVideos.slice(0, 12).map((card, index) => (
              <button
                key={`mv_${card.key}`}
                type="button"
                onClick={() => {
                  openVideoInPlayer(
                    card.kind === 'zedvevo'
                      ? { kind: 'zedvevo', id: card.id }
                      : { kind: 'youtube', video: card.video }
                  );
                  setActiveTab('videos');
                }}
                className="min-w-[235px] max-w-[250px] shrink-0 text-left ios-card overflow-hidden card-3d group"
              >
                <div className="relative aspect-video bg-[#0B0B12] overflow-hidden">
                  <SmartImage
                    src={card.thumbnailUrl}
                    mobileSrc={card.mobileThumbnailUrl}
                    variant="landscape"
                    priority={index < 2}
                    alt={card.imageAlt || card.title}
                    youtubeId={card.kind === 'youtube' ? card.video.youtubeId : undefined}
                    fallbackLabel={card.title}
                    fallbackType="video"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-black/85 border border-white/10 text-[#C8F900] text-[10px] font-extrabold tabular-nums">
                    #{index + 1} Most Viewed
                  </span>
                  {card.duration && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold tabular-nums">
                      {card.duration}
                    </span>
                  )}
                </div>
                <div className="p-3">
                  <h4 className="font-bold text-xs text-white line-clamp-1">{card.title}</h4>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5 tabular-nums">{card.subtitle}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Homepage Hero Ad Placement */}
      <AdSlot placement="homepage_hero" allowAnyActiveFallback />

      {/* Dynamic Admin-Ordered Homepage Sections */}
      {sectionsConfig.map((section, idx) => (
        <React.Fragment key={section.id}>
          {renderSection(section)}
          {idx === 3 && <AdSlot placement="home_between_sections" />}
        </React.Fragment>
      ))}

      {/* Bottom Promotional Banner Ad Placement */}
      <AdSlot placement="promotional_banner" />
      </>
      )}
    </div>
  );
};
