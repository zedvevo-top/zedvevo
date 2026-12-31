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
import {
  formatCompactMetric,
  formatFollowersMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';
import heroStageImg from '../../assets/images/hero_zedvevo_stage_1797167434927.jpg';
import heroStudioImg from '../../assets/images/hero_zedvevo_studio_1797167435758.jpg';
import heroAwardsImg from '../../assets/images/hero_zedvevo_awards_1797167435757.jpg';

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
    loadingYouTubeDiscover,
    heroBanners,
    adminSettings,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlay,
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
        <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
          {icon} {title} <span className="text-xs font-bold text-[#5A6B82] tabular-nums">({items.length})</span>
        </h3>
        <div className="flex items-center gap-3">
          {items.length > 20 && (
            <button
              type="button"
              onClick={() => toggleRailExpanded(railKey)}
              className="text-xs font-bold text-[#071B3A] hover:text-[#236BCE]"
            >
              {isExpanded ? 'Show Fewer' : `Show All (${items.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab(seeAllTab)}
            className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
          >
            See All <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {false ? null : (
        <div className={isExpanded ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4' : 'flex gap-4 overflow-x-auto pb-2 no-scrollbar'}>
          {displayItems.map((track) => {
            const active = currentTrack?.id === track.id;
            return (
              <div
                key={track.id}
                className={`${isExpanded ? 'w-full' : 'min-w-[162px] max-w-[175px] shrink-0'} ios-card p-2.5 card-3d group ${
                  active ? 'ring-2 ring-[#236BCE]/35' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => (active ? togglePlay() : playTrack(track, items))}
                  className="relative aspect-square w-full rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5 block"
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
                  <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-white text-[#071B3A] flex items-center justify-center shadow-md group-hover:bg-[#236BCE] group-hover:text-white transition-colors">
                    {active && isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => (active ? togglePlay() : playTrack(track, items))}
                  className="font-bold text-sm text-[#071B3A] hover:text-[#236BCE] truncate block w-full text-left"
                >
                  {track.title}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectArtist(track.artistId)}
                  className="text-xs text-[#5A6B82] hover:text-[#236BCE] truncate block w-full text-left"
                >
                  {track.artistName}
                </button>
                <div className="flex items-center justify-between text-[11px] text-[#5A6B82] mt-1 tabular-nums">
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
                        className="text-[#5A6B82] hover:text-[#236BCE] p-1"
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
                      className="text-[#5A6B82] hover:text-[#236BCE] p-1"
                    >
                      <Share2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {track.releaseDate && (
                  <p className="text-[10px] text-[#5A6B82]/85 truncate tabular-nums">{track.releaseDate}</p>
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
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Star className="w-5 h-5 text-[#236BCE] fill-current" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('artists')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
              >
                See All <ArrowRight className="w-3.5 h-3.5" />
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
                        <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5">
                          <SmartImage
                            src={artist.avatarUrl}
                            alt={artist.displayName}
                            fallbackLabel={artist.displayName}
                            fallbackType="avatar"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-1 truncate">
                          <span className="truncate">{artist.displayName}</span>
                          {artist.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </h4>
                        <p className="text-xs text-[#5A6B82] tabular-nums mt-0.5 truncate">
                          {artist.genre || 'Artist'} · {formatFollowersMetric(artist.followersCount)}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleFollowArtist(artist.uid)}
                        className={`mt-3 w-full py-2 rounded-xl text-xs font-bold transition-colors ${
                          isFollowing
                            ? 'bg-[#EDF3FC] text-[#071B3A] hover:bg-[#DCEAFE]'
                            : 'bg-[#071B3A] text-white hover:bg-[#102D52]'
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
                <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#071B3A] flex items-center gap-2">
                  <Flame className="w-5 h-5 text-[#236BCE]" /> Top 5 Songs of the Week
                </h3>
                <p className="text-xs text-[#5A6B82]">
                  Official weekly chart ({weeklyPeriodInfo.weekStart} – {weeklyPeriodInfo.weekEnd})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('music')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
              >
                Full Charts <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {(
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
                {top5Chart.map((entry, idx) => {
                  const fullTrack = tracks.find((t) => t.id === entry.trackId);
                  const isLiked = likedTrackIds.has(entry.trackId);
                  return (
                    <div
                      key={entry.trackId}
                      className="ios-card p-3.5 card-3d flex md:flex-col items-center md:items-stretch gap-3 justify-between"
                    >
                      <div className="flex md:block items-center gap-3 min-w-0 flex-1">
                        <div className="relative w-16 h-16 md:w-full md:aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] shrink-0 md:mb-2.5">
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
                          <span className="absolute top-2 left-2 min-w-[26px] h-[26px] px-1.5 rounded-xl bg-[#071B3A]/90 text-white text-xs font-extrabold flex items-center justify-center tabular-nums shadow">
                            #{entry.rank || idx + 1}
                          </span>
                          <button
                            type="button"
                            aria-label={`Play ${entry.title}`}
                            onClick={() => {
                              if (fullTrack) {
                                const topTracks = top5Chart
                                  .map((e) => tracks.find((t) => t.id === e.trackId))
                                  .filter((t): t is NonNullable<typeof t> => Boolean(t));
                                playTrack(fullTrack, topTracks);
                              }
                            }}
                            className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-[#236BCE] text-white flex items-center justify-center shadow-md hover:scale-105 transition-transform"
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </button>
                        </div>

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => fullTrack && playTrack(fullTrack, tracks)}
                            className="font-bold text-sm text-[#071B3A] hover:text-[#236BCE] truncate block w-full text-left"
                          >
                            {entry.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectArtist(entry.artistId)}
                            className="text-xs text-[#5A6B82] hover:text-[#236BCE] truncate block text-left"
                          >
                            {entry.artistName}
                          </button>
                          <p className="text-[11px] text-[#5A6B82] mt-1 tabular-nums truncate">
                            {formatCompactMetric(entry.weeklyStreams)} wk · {formatViewsMetric(entry.totalStreams)}
                          </p>
                          {(() => {
                            const rawDate = fullTrack?.createdAt || fullTrack?.releaseDate || entry.updatedAt;
                            let dt: Date | null = null;
                            if (typeof rawDate === 'string' && rawDate.trim()) {
                              const trimmed = rawDate.trim();
                              if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
                                const [y, m, d] = trimmed.split('-').map(Number);
                                dt = new Date(y, m - 1, d);
                              } else {
                                const parsed = new Date(trimmed);
                                if (!Number.isNaN(parsed.getTime())) dt = parsed;
                              }
                            } else if (typeof rawDate === 'number' && Number.isFinite(rawDate)) {
                              const parsed = new Date(rawDate);
                              if (!Number.isNaN(parsed.getTime())) dt = parsed;
                            } else if (rawDate && typeof rawDate === 'object') {
                              const secs = Number(
                                (rawDate as { seconds?: number; _seconds?: number }).seconds ??
                                  (rawDate as { seconds?: number; _seconds?: number })._seconds
                              );
                              if (Number.isFinite(secs) && secs > 0) dt = new Date(secs * 1000);
                            }
                            if (!dt) return null;
                            const label = dt.toLocaleDateString('en-US', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                            });
                            return (
                              <p className="text-[10px] font-semibold text-[#236BCE] mt-0.5 truncate tabular-nums">
                                Uploaded {label}
                              </p>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:pt-2 md:border-t md:border-[#EFF4FA] shrink-0">
                        <span className="hidden md:inline text-[11px] font-bold text-[#236BCE] tabular-nums">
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
                              className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A]"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void likeTrack(entry.trackId)}
                            aria-label="Like song"
                            className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors ${
                              isLiked ? 'text-[#236BCE] bg-[#EDF3FC]' : 'text-[#5A6B82] hover:bg-[#F5F7FA]'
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
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Mic className="w-5 h-5 text-[#236BCE]" /> Podcast by Zedvevo
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('podcasts')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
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
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#EDF3FC] mb-2.5 relative">
                      <SmartImage
                        src={show.coverUrl}
                        alt={show.title}
                        fallbackLabel={show.title}
                        fallbackType="music"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <h4 className="font-bold text-sm text-[#071B3A] truncate">{show.title}</h4>
                    <p className="text-xs text-[#5A6B82] truncate">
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
                      <div className="aspect-square rounded-2xl overflow-hidden bg-[#EDF3FC] mb-2.5">
                        <SmartImage
                          src={ep.coverUrl}
                          alt={ep.title}
                          fallbackLabel={ep.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{ep.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">{ep.podcastTitle}</p>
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
              <Music className="w-5 h-5 text-[#236BCE]" />,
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
              <Disc className="w-5 h-5 text-[#102D52]" />,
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
                <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                  <Video className="w-5 h-5 text-[#236BCE]" /> {section.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('videos')}
                  className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1 tabular-nums"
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
                      <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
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
                        <div className="absolute inset-0 bg-[#071B3A]/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="w-10 h-10 rounded-full bg-[#236BCE] text-white flex items-center justify-center shadow-lg">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                        </div>
                        {card.duration && (
                          <span className="absolute bottom-2 right-2 bg-[#071B3A]/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums">
                            {card.duration}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <h4 className="font-bold text-xs md:text-sm text-[#071B3A] line-clamp-1">{card.title}</h4>
                        <p className="text-xs text-[#5A6B82] mt-0.5 tabular-nums line-clamp-1">{card.subtitle}</p>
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
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Disc className="w-5 h-5 text-[#236BCE]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('music')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
              >
                See All <ArrowRight className="w-3.5 h-3.5" />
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
                    <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5">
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
                    <h4 className="font-bold text-sm text-[#071B3A] truncate">{album.title}</h4>
                    <p className="text-xs text-[#5A6B82] truncate">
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
              <Sparkles className="w-5 h-5 text-[#236BCE]" />,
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
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <ListMusic className="w-5 h-5 text-[#236BCE]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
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
                      <div className="aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-[#071B3A] to-[#236BCE] text-white flex items-center justify-center mb-2.5">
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
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{pl.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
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
              <Clock className="w-5 h-5 text-[#102D52]" />,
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
              <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
                <Users className="w-5 h-5 text-[#236BCE]" /> {section.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab('artists')}
                className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
              >
                See All <ArrowRight className="w-3.5 h-3.5" />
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
                        <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5">
                          <SmartImage
                            src={creator.avatarUrl}
                            alt={creator.displayName}
                            fallbackLabel={creator.displayName}
                            fallbackType="avatar"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <h4 className="font-bold text-sm text-[#071B3A] truncate flex items-center gap-1">
                          <span className="truncate">{creator.displayName}</span>
                          {creator.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </h4>
                        <p className="text-xs text-[#5A6B82] tabular-nums mt-0.5">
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
                          isFollowing ? 'bg-[#EDF3FC] text-[#071B3A]' : 'bg-[#102D52] text-white hover:bg-[#071B3A]'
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
              <Sparkles className="w-5 h-5 text-[#071B3A]" />,
              exclusiveTracks.length > 0 ? exclusiveTracks : latestReleases,
              'Zedvevo-branded exclusives will appear here.'
            )}
          </React.Fragment>
        );

      default:
        return null;
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 pt-4 pb-36 space-y-8">
      {postUploadCard && (
        <section
          aria-label="Upload published share card"
          className="ios-card p-4 sm:p-5 border border-emerald-200 bg-emerald-50/75 shadow-lg rounded-3xl"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#071B3A] shrink-0">
              <SmartImage
                src={postUploadCard.imageUrl}
                alt={postUploadCard.title}
                fallbackLabel={postUploadCard.title}
                fallbackType={postUploadCard.type === 'video' ? 'video' : 'music'}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-emerald-700 text-xs font-extrabold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Your {postUploadCard.type === 'video' ? 'video' : 'song'} is live! Share link ready
                </span>
              </div>
              <h3 className="font-display text-base font-extrabold text-[#071B3A] truncate">
                {postUploadCard.title}
              </h3>
              <p className="text-xs text-[#5A6B82] truncate">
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
                  className="flex-1 min-w-0 h-9 rounded-xl bg-white border border-emerald-200 px-3 text-[11px] font-mono text-[#071B3A]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPostUploadLink()}
                  className="h-9 px-3.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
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
                  className="h-9 px-3.5 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
                <button
                  type="button"
                  onClick={handleDismissPostUploadCard}
                  aria-label="Dismiss upload link card"
                  className="h-9 w-9 rounded-xl bg-white border border-[#DCE6F2] text-[#5A6B82] hover:text-[#071B3A] inline-flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
      {/* Hero Sliding Banner */}
      {loadingCatalog && tracks.length === 0 && profiles.length === 0 && videos.length === 0 ? (
        <section aria-label="Loading live content" className="space-y-6 animate-pulse">
          <div className="h-64 md:h-[360px] rounded-[28px] bg-[#DCE6F2]" />
          <div className="h-14 rounded-2xl bg-[#E9EFF7]" />
          <div className="space-y-3">
            <div className="h-6 w-48 rounded-lg bg-[#DCE6F2]" />
            <div className="flex gap-4 overflow-hidden">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="min-w-[162px] h-52 rounded-2xl bg-[#E9EFF7] shrink-0" />
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="h-6 w-44 rounded-lg bg-[#DCE6F2]" />
            <div className="flex gap-4 overflow-hidden">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="min-w-[235px] h-40 rounded-2xl bg-[#E9EFF7] shrink-0" />
              ))}
            </div>
          </div>
        </section>
      ) : (
      <>
      {adminSettings.showHeroBanner !== false && (
      <section aria-label="Featured Showcase">
        {activeBanner ? (
          <div className="relative h-64 md:h-[360px] rounded-[28px] overflow-hidden shadow-xl bg-[#071B3A]">
            <SmartImage
              src={activeBanner.imageUrl}
              fallbackSrc={adminSettings.heroBannerUrl || [heroStageImg, heroStudioImg, heroAwardsImg][bannerIdx % 3]}
              alt={activeBanner.title}
              priority
              fallbackLabel={activeBanner.title}
              fallbackType="banner"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#071B3A]/85 via-[#071B3A]/30 to-transparent flex flex-col justify-end p-6 md:p-10">
              {activeBanner.badge && (
                <span className="bg-[#236BCE] text-white text-xs font-bold px-3 py-1 rounded-xl w-max mb-2.5">
                  {activeBanner.badge}
                </span>
              )}
              <h2 className="font-display text-2xl md:text-4xl font-extrabold text-white max-w-2xl text-balance">
                {activeBanner.title}
              </h2>
              {activeBanner.subtitle && (
                <p className="text-xs md:text-sm text-blue-100 mt-1.5 max-w-xl">{activeBanner.subtitle}</p>
              )}
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setActiveTab(activeBanner.targetTab)}
                  className="bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-2 shadow-lg shadow-[#236BCE]/30 transition-transform active:scale-95"
                >
                  <Play className="w-4 h-4 fill-current" /> Explore Now
                </button>
              </div>
            </div>

            {activeHeroBanners.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() => setBannerIdx((bannerIdx - 1 + activeHeroBanners.length) % activeHeroBanners.length)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-[#071B3A] flex items-center justify-center shadow"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => setBannerIdx((bannerIdx + 1) % activeHeroBanners.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-[#071B3A] flex items-center justify-center shadow"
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
                        i === bannerIdx % activeHeroBanners.length ? 'w-5 bg-[#236BCE]' : 'w-2 bg-white/60'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="relative rounded-[28px] overflow-hidden bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#236BCE] text-white p-7 md:p-10 shadow-xl">
            <SmartImage
              src={adminSettings.heroBannerUrl || heroStageImg}
              fallbackSrc={heroStageImg}
              alt={adminSettings.appName || 'Zedvevo Featured Showcase'}
              priority
              fallbackType="banner"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#041126]/88 via-[#071B3A]/55 to-[#236BCE]/25" />
            <div className="relative z-10 max-w-2xl space-y-3">
              <p className="text-xs font-bold text-[#8FB8FF]">Zambia & Africa Streaming Network</p>
              <h2 className="font-display text-2xl md:text-4xl font-extrabold leading-tight text-balance">
                Stream Authentic Music, Videos &amp; Podcasts on {adminSettings.appName || 'Zedvevo'}
              </h2>
              <p className="text-sm text-blue-100 max-w-xl">
                Upload music with automatic Zedvevo audio branding, watch HD music videos, listen to Podcast by Zedvevo, and follow your favorite creators.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => (firebaseUser ? setActiveTab('artist_dashboard') : openAuthModal('register'))}
                  className="bg-[#236BCE] hover:bg-[#1D5BB3] text-white font-bold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-2 shadow-lg shadow-[#236BCE]/30 transition-colors"
                >
                  <Upload className="w-4 h-4" /> {firebaseUser ? 'Upload From Device' : 'Register / Upload'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('music')}
                  className="bg-white/15 hover:bg-white/25 text-white font-semibold text-xs md:text-sm px-5 py-2.5 rounded-2xl transition-colors"
                >
                  Browse Music
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('podcasts')}
                  className="bg-white/15 hover:bg-white/25 text-white font-semibold text-xs md:text-sm px-5 py-2.5 rounded-2xl transition-colors"
                >
                  Listen to Podcasts
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('awards')}
                  className="bg-amber-400 hover:bg-amber-300 text-[#071B3A] font-extrabold text-xs md:text-sm px-5 py-2.5 rounded-2xl inline-flex items-center gap-1.5 shadow-lg transition-colors"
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
        <section className="rounded-2xl bg-gradient-to-r from-[#071B3A] via-[#0E2B57] to-[#1D5BB3] text-white px-4 py-3.5 shadow-md border border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-extrabold tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {(siteMetrics.activeVisitors ?? 0).toLocaleString()} Active Now
              </span>
              {ac24Ctx.isAppCreator24 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/10 border border-white/15 text-blue-100 text-[11px] font-bold">
                  <Smartphone className="w-3 h-3 text-emerald-300" /> App Connected
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#93C5FD]" />
                <span className="text-blue-200 font-medium">Total Views:</span>
                <span className="font-extrabold tabular-nums text-white">
                  {siteMetrics.totalViews.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[#93C5FD]" />
                <span className="text-blue-200 font-medium">Today:</span>
                <span className="font-extrabold tabular-nums text-white">
                  {siteMetrics.dailyViews.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#93C5FD]" />
                <span className="text-blue-200 font-medium">Visitors:</span>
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
          <section className="rounded-[24px] bg-gradient-to-r from-[#071B3A] via-[#102D52] to-[#236BCE] text-white p-5 md:p-6 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
                <Trophy className="w-6 h-6 text-amber-300" />
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8FB8FF]">
                  {featuredAward ? `Local Awards · ${featuredAward.status.toUpperCase()}` : 'Zedvevo Local Awards'}
                </p>
                <h3 className="font-display text-base md:text-lg font-extrabold">
                  {featuredAward?.title || 'Vote for Your Favorite Local Artists & Register Now'}
                </h3>
                <p className="text-xs text-blue-100">
                  {featuredAward
                    ? `${awardNominees.filter((n) => n.campaignId === featuredAward.id && n.status === 'approved').length} nominees · ${(featuredAward.totalVotes || 0).toLocaleString()} votes · Vote instantly without login`
                    : 'Celebrate top Zambian artists & creators with verified Mobile Money voting.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('awards')}
              className="bg-white text-[#071B3A] hover:bg-blue-50 font-extrabold text-xs px-5 py-3 rounded-2xl inline-flex items-center justify-center gap-2 shrink-0 shadow transition-colors"
            >
              <Trophy className="w-4 h-4 text-[#236BCE]" /> Open Local Awards
            </button>
          </section>
        );
      })()}

      {/* Most Viewed Videos & Most Played Songs ("Most Viewed") */}
      {adminSettings.showMostViewedHome !== false && (mostViewedVideos.length > 0 || trendingMusic.length > 0) && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#236BCE]" /> Most Viewed &amp; Most Played
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className="text-xs font-bold text-[#236BCE] hover:text-[#071B3A] flex items-center gap-1"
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
                <div className="relative aspect-video bg-[#071B3A] overflow-hidden">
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
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-[#071B3A]/90 text-white text-[10px] font-extrabold tabular-nums">
                    #{index + 1} Most Viewed
                  </span>
                  {card.duration && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold tabular-nums">
                      {card.duration}
                    </span>
                  )}
                </div>
                <div className="p-3">
                  <h4 className="font-bold text-xs text-[#071B3A] line-clamp-1">{card.title}</h4>
                  <p className="text-[11px] text-[#5A6B82] truncate mt-0.5 tabular-nums">{card.subtitle}</p>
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
