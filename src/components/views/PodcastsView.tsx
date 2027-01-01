import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Mic,
  Play,
  Pause,
  Heart,
  Share2,
  ArrowLeft,
  Clock,
  Sparkles,
  TrendingUp,
  Headphones,
  ListPlus,
  Check,
  RefreshCw,
  Tv,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { PodcastEpisode, PodcastShow, YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';
import { SmartImage } from '../SmartImage';
import { formatViewsMetric } from '../../utils/formatMetrics';
import { formatReleasedAgo } from '../../utils/relativeTime';

interface ConnectedPodcastChannelItem {
  id: string;
  channelUrl: string;
  channelId?: string;
  title: string;
  avatarUrl?: string;
  category?: string;
  videoCount: number;
  lastSyncedAt: string;
}

interface PodcastYouTubeVideoItem extends YouTubeChannelVideo {
  connectedChannelId?: string;
  connectedChannelCategory?: string;
}

interface PodcastsViewProps {
  selectedPodcastId: string | null;
  onSelectPodcast: (id: string | null) => void;
  setActiveTab: (tab: string) => void;
}

export const PodcastsView: React.FC<PodcastsViewProps> = ({
  selectedPodcastId,
  onSelectPodcast,
  setActiveTab,
}) => {
  const {
    podcasts,
    podcastEpisodes,
    recentEpisodeIds,
    currentTrack,
    isPlaying,
    playPodcastEpisode,
    togglePlay,
    setPlayerMode,
    toggleLikeItem,
    likedPodcastIds,
    likedEpisodeIds,
    addToQueue,
    loadingCatalog,
    shareContent,
    openVideoInPlayer,
  } = useZedvevo();

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [shareFeedback, setShareFeedback] = useState<string>('');
  const [ytChannels, setYtChannels] = useState<ConnectedPodcastChannelItem[]>([]);
  const [ytVideos, setYtVideos] = useState<PodcastYouTubeVideoItem[]>([]);
  const [selectedYtChannelId, setSelectedYtChannelId] = useState<string>('all');
  const [loadingYtChannels, setLoadingYtChannels] = useState(false);

  const fetchConnectedPodcastChannels = useCallback(async (refresh = false) => {
    setLoadingYtChannels(true);
    try {
      const res = await fetch(`/api/podcasts/youtube-channels${refresh ? '?refresh=true' : ''}`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        channels?: ConnectedPodcastChannelItem[];
        videos?: PodcastYouTubeVideoItem[];
      } | null;
      if (data?.ok) {
        setYtChannels(Array.isArray(data.channels) ? data.channels : []);
        setYtVideos(Array.isArray(data.videos) ? data.videos : []);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingYtChannels(false);
    }
  }, []);

  useEffect(() => {
    void fetchConnectedPodcastChannels(false);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchConnectedPodcastChannels(true);
      }
    }, 90_000);
    return () => window.clearInterval(interval);
  }, [fetchConnectedPodcastChannels]);

  const filteredYtVideos = useMemo(() => {
    return ytVideos.filter((v) => {
      if (selectedYtChannelId !== 'all' && v.connectedChannelId !== selectedYtChannelId) {
        return false;
      }
      if (
        selectedCategory !== 'All' &&
        v.connectedChannelCategory &&
        v.connectedChannelCategory.toLowerCase() !== selectedCategory.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [ytVideos, selectedYtChannelId, selectedCategory]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    podcasts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [podcasts]);

  const filteredShows = useMemo(() => {
    if (selectedCategory === 'All') return podcasts;
    return podcasts.filter((p) => p.category.toLowerCase() === selectedCategory.toLowerCase());
  }, [podcasts, selectedCategory]);

  const featuredPodcasts = useMemo(
    () => filteredShows.filter((p) => p.featured),
    [filteredShows]
  );

  const exclusivePodcasts = useMemo(
    () => filteredShows.filter((p) => p.exclusive),
    [filteredShows]
  );

  const trendingPodcasts = useMemo(
    () => [...filteredShows].sort((a, b) => (b.plays || 0) - (a.plays || 0)),
    [filteredShows]
  );

  const popularHosts = useMemo(() => {
    const map = new Map<
      string,
      { hostName: string; hostAvatarUrl?: string; hostBio?: string; totalPlays: number; showCount: number; firstShowId: string }
    >();
    filteredShows.forEach((show) => {
      const key = show.hostName.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.totalPlays += show.plays || 0;
        existing.showCount += 1;
      } else {
        map.set(key, {
          hostName: show.hostName,
          hostAvatarUrl: show.hostAvatarUrl,
          hostBio: show.hostBio,
          totalPlays: show.plays || 0,
          showCount: 1,
          firstShowId: show.id,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.totalPlays - a.totalPlays);
  }, [filteredShows]);

  const filteredEpisodes = useMemo(() => {
    if (selectedCategory === 'All') return podcastEpisodes;
    return podcastEpisodes.filter((ep) => ep.category.toLowerCase() === selectedCategory.toLowerCase());
  }, [podcastEpisodes, selectedCategory]);

  const latestEpisodes = filteredEpisodes;

  const recommendedEpisodes = useMemo(
    () =>
      [...filteredEpisodes]
        .sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.likes || 0) - (a.likes || 0)),
    [filteredEpisodes]
  );

  const recentEpisodes = useMemo(
    () =>
      recentEpisodeIds
        .map((id) => podcastEpisodes.find((ep) => ep.id === id))
        .filter((ep): ep is PodcastEpisode => Boolean(ep)),
    [recentEpisodeIds, podcastEpisodes]
  );

  const selectedShow: PodcastShow | null = useMemo(
    () => (selectedPodcastId ? podcasts.find((p) => p.id === selectedPodcastId) || null : null),
    [podcasts, selectedPodcastId]
  );

  const selectedShowEpisodes = useMemo(() => {
    if (!selectedShow) return [];
    return podcastEpisodes
      .filter((ep) => ep.podcastId === selectedShow.id)
      .sort((a, b) => (b.episodeNumber || 0) - (a.episodeNumber || 0));
  }, [podcastEpisodes, selectedShow]);

  const handleShare = async (params: {
    type: 'podcast' | 'episode';
    id: string;
    title: string;
    description: string;
    imageUrl?: string;
    authorName?: string;
  }) => {
    try {
      const res = await shareContent({
        type: params.type,
        id: params.id,
        title: params.title,
        description: params.description,
        imageUrl: params.imageUrl,
        authorName: params.authorName,
      });
      setShareFeedback(
        res.method === 'clipboard' ? `Link copied: ${res.url}` : `${params.type === 'episode' ? 'Episode' : 'Show'} link ready to share`
      );
      setTimeout(() => setShareFeedback(''), 3000);
    } catch {
      // Ignore cancelled share sheet
    }
  };

  const renderShowCard = (show: PodcastShow, fluid = false) => {
    const liked = likedPodcastIds.has(show.id);
    return (
      <motion.div
        key={show.id}
        whileHover={{ y: -2 }}
        className={`ios-card p-3 flex flex-col justify-between group ${fluid ? 'w-full' : 'w-48 sm:w-52 shrink-0'}`}
      >
        <button
          type="button"
          onClick={() => onSelectPodcast(show.id)}
          className="text-left focus:outline-none"
        >
          <div className="relative rounded-2xl overflow-hidden aspect-square mb-3 bg-[#181826]">
            <SmartImage
              src={show.coverUrl}
              alt={show.title}
              fallbackType="music"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
            {show.exclusive && (
              <span className="absolute top-2 left-2 bg-black/85 border border-white/15 text-[#C8F900] text-[10px] font-bold px-2 py-0.5 rounded-lg">
                Exclusive
              </span>
            )}
          </div>
          <h3 className="font-bold text-sm text-white truncate">{show.title}</h3>
          <p className="text-xs text-zinc-400 truncate mt-0.5">Hosted by {show.hostName}</p>
        </button>

        <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-white/10">
          <span className="text-[11px] font-semibold text-[#C8F900] truncate">{show.category}</span>
          <button
            type="button"
            aria-label={liked ? 'Unlike podcast' : 'Like podcast'}
            onClick={() =>
              void toggleLikeItem('podcast', show.id, {
                title: show.title,
                subtitle: show.hostName,
                imageUrl: show.coverUrl,
              })
            }
            className={`min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center transition-colors ${
              liked ? 'text-[#C8F900] bg-[#C8F900]/15' : 'text-zinc-400 hover:bg-white/10'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
        </div>
      </motion.div>
    );
  };

  const renderEpisodeRow = (ep: PodcastEpisode, queueSource: PodcastEpisode[]) => {
    const isCurrent = currentTrack?.id === ep.id;
    const isEpPlaying = isCurrent && isPlaying;
    const liked = likedEpisodeIds.has(ep.id);

    const handleEpisodeClick = () => {
      if (isCurrent) {
        setPlayerMode('expanded');
        if (!isPlaying) togglePlay();
      } else {
        playPodcastEpisode(ep, queueSource);
      }
    };

    return (
      <div
        key={ep.id}
        className={`ios-card p-3.5 sm:p-4 flex items-center gap-3.5 transition-colors ${
          isCurrent ? 'ring-2 ring-[#C8F900]/70 bg-[#171726]' : ''
        }`}
      >
        <button
          type="button"
          onClick={handleEpisodeClick}
          className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden shrink-0 bg-[#181826] group"
        >
          <SmartImage src={ep.coverUrl} alt={ep.title} fallbackType="music" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-90 group-hover:opacity-100 transition-opacity">
            {isEpPlaying ? (
              <Pause className="w-5 h-5 text-[#C8F900] fill-current" />
            ) : (
              <Play className="w-5 h-5 text-[#C8F900] fill-current ml-0.5" />
            )}
          </div>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[#C8F900]">
            <button
              type="button"
              onClick={() => onSelectPodcast(ep.podcastId)}
              className="hover:underline truncate"
            >
              {ep.podcastTitle}
            </button>
            <span className="text-zinc-500">·</span>
            <span className="text-zinc-400 tabular-nums shrink-0">Ep. {ep.episodeNumber}</span>
          </div>
          <button
            type="button"
            onClick={handleEpisodeClick}
            className="font-bold text-sm text-white hover:text-[#C8F900] truncate mt-0.5 block w-full text-left"
          >
            {ep.title}
          </button>
          {ep.description && <p className="text-xs text-zinc-400 line-clamp-1 mt-0.5">{ep.description}</p>}
          <div className="flex items-center gap-3 text-[11px] text-zinc-400 mt-1 tabular-nums">
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" /> {ep.duration}
            </span>
            <span>{formatViewsMetric(ep.plays)}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Queue episode"
            title="Add to queue"
            onClick={() =>
              addToQueue({
                id: ep.id,
                title: ep.title,
                artistId: ep.podcastId,
                artistName: ep.hostName,
                album: ep.podcastTitle,
                genre: ep.category,
                duration: ep.duration,
                durationSec: ep.durationSec,
                coverUrl: ep.coverUrl,
                audioUrl: ep.audioUrl,
                description: ep.description,
                releaseDate: '',
                plays: ep.plays,
                likes: ep.likes,
                downloads: 0,
                isPublished: ep.isPublished,
                isPaidPublish: true,
                copyrightConfirmed: true,
                mediaKind: 'podcast_episode',
                podcastId: ep.podcastId,
                podcastTitle: ep.podcastTitle,
              })
            }
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <ListPlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={liked ? 'Unlike episode' : 'Like episode'}
            onClick={() =>
              void toggleLikeItem('podcast_episode', ep.id, {
                title: ep.title,
                subtitle: ep.podcastTitle,
                imageUrl: ep.coverUrl,
              })
            }
            className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
              liked ? 'text-[#C8F900] bg-[#C8F900]/15' : 'text-zinc-400 hover:bg-white/10'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            aria-label="Share episode"
            onClick={() =>
              void handleShare({
                type: 'episode',
                id: ep.id,
                title: ep.title,
                description: ep.description || `Listen to ${ep.title} on ${ep.podcastTitle || 'Podcast by Zedvevo'}`,
                imageUrl: ep.coverUrl,
                authorName: ep.hostName || ep.podcastTitle || 'Zedvevo Podcasts',
              })
            }
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  if (selectedShow) {
    const showLiked = likedPodcastIds.has(selectedShow.id);
    return (
      <div className="max-w-6xl mx-auto px-4 pt-5 pb-36 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectPodcast(null)}
            className="min-h-[44px] px-4 rounded-2xl bg-[#151520] border border-white/10 text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-white/10 shadow-xs"
          >
            <ArrowLeft className="w-4 h-4 text-[#C8F900]" /> All Podcasts
          </button>
          {shareFeedback && (
            <span className="text-xs font-semibold text-[#C8F900] flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> {shareFeedback}
            </span>
          )}
        </div>

        <section className="glass-dark-navy rounded-[28px] p-6 sm:p-8 text-white flex flex-col md:flex-row gap-6 items-center md:items-end">
          <SmartImage
            src={selectedShow.coverUrl}
            alt={selectedShow.title}
            priority
            fallbackType="music"
            className="w-44 h-44 sm:w-52 sm:h-52 rounded-3xl object-cover shadow-2xl ring-2 ring-white/20 shrink-0"
          />
          <div className="flex-1 min-w-0 text-center md:text-left">
            <span className="text-xs font-bold uppercase tracking-wider text-[#F0ABFC]">
              Podcast by Zedvevo · {selectedShow.category}
            </span>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold mt-1">{selectedShow.title}</h1>
            <p className="text-sm text-zinc-200 mt-2 max-w-2xl">{selectedShow.description || 'Original stories, culture, and industry conversations.'}</p>

            <div className="flex items-center justify-center md:justify-start gap-3 mt-4">
              {selectedShow.hostAvatarUrl && (
                <SmartImage
                  src={selectedShow.hostAvatarUrl}
                  alt={selectedShow.hostName}
                  fallbackType="avatar"
                  fallbackLabel={selectedShow.hostName}
                  className="w-8 h-8 rounded-full object-cover ring-1 ring-white/30"
                />
              )}
              <div className="text-xs text-zinc-200">
                <span className="font-bold text-white">Host: {selectedShow.hostName}</span>
                {selectedShow.hostBio && <span className="text-zinc-400"> · {selectedShow.hostBio}</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2.5 mt-5">
              {selectedShowEpisodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => playPodcastEpisode(selectedShowEpisodes[0], selectedShowEpisodes)}
                  className="min-h-[44px] px-5 rounded-2xl zed-btn-gold text-xs font-extrabold inline-flex items-center gap-2 shadow-lg"
                >
                  <Play className="w-4 h-4 fill-current" /> Play Latest Episode
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void toggleLikeItem('podcast', selectedShow.id, {
                    title: selectedShow.title,
                    subtitle: selectedShow.hostName,
                    imageUrl: selectedShow.coverUrl,
                  })
                }
                className={`min-h-[44px] px-4 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                  showLiked
                    ? 'bg-white text-[#05050A] border-white'
                    : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                }`}
              >
                <Heart className={`w-4 h-4 ${showLiked ? 'fill-current text-[#D946EF]' : ''}`} />
                {showLiked ? 'Liked Show' : 'Like Show'}
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleShare({
                    type: 'podcast',
                    id: selectedShow.id,
                    title: selectedShow.title,
                    description: selectedShow.description || `Listen to ${selectedShow.title} hosted by ${selectedShow.hostName} on Zedvevo`,
                    imageUrl: selectedShow.coverUrl,
                    authorName: selectedShow.hostName || 'Zedvevo Podcasts',
                  })
                }
                className="min-h-[44px] px-4 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Share2 className="w-4 h-4" /> Share Show
              </button>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-extrabold text-lg text-white">
              Episodes ({selectedShowEpisodes.length})
            </h2>
          </div>

          {selectedShowEpisodes.length === 0 ? (
            <div className="ios-card p-10 text-center text-sm text-zinc-400">
              No published episodes on this show yet. Check back soon.
            </div>
          ) : (
            <div className="space-y-3">
              {selectedShowEpisodes.map((ep) => renderEpisodeRow(ep, selectedShowEpisodes))}
            </div>
          )}
        </section>

        <AdSlot placement="podcasts" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 pt-5 pb-36 space-y-8">
      {/* Hero Banner */}
      <section className="glass-dark-navy rounded-[28px] p-6 sm:p-8 text-white relative overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F0ABFC]">
              <Mic className="w-4 h-4" /> Podcast by Zedvevo
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold leading-tight">
              African Voices, Culture &amp; Creator Conversations
            </h1>
            <p className="text-sm text-zinc-300">
              Stream all {podcasts.length} shows and {podcastEpisodes.length} episodes with speed control and seamless background playback.
            </p>
          </div>
          {latestEpisodes[0] && (
            <button
              type="button"
              onClick={() => playPodcastEpisode(latestEpisodes[0], latestEpisodes)}
              className="min-h-[48px] px-6 rounded-2xl zed-btn-icon text-sm font-extrabold inline-flex items-center gap-2 shrink-0 self-start md:self-center"
            >
              <Headphones className="w-4 h-4 text-[#FDE047]" /> Listen to Latest Episode
            </button>
          )}
        </div>
      </section>

      {shareFeedback && (
        <div className="ios-card px-4 py-2.5 text-xs font-bold text-[#C8F900] inline-flex items-center gap-2">
          <Check className="w-4 h-4" /> {shareFeedback}
        </div>
      )}

      {/* Categories */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`min-h-[40px] px-4 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
              selectedCategory === cat
                ? 'zed-btn-icon text-white'
                : 'bg-[#151520] text-zinc-300 border border-white/10 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {ytChannels.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tv className="w-4 h-4 text-[#D946EF]" />
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">
                Live YouTube Podcast Channels
              </h2>
              <span className="text-[11px] font-bold text-[#C8F900] bg-[#C8F900]/15 border border-[#C8F900]/30 px-2 py-0.5 rounded-lg">
                Real-Time
              </span>
            </div>
            <button
              type="button"
              disabled={loadingYtChannels}
              onClick={() => void fetchConnectedPodcastChannels(true)}
              className="px-3 py-1.5 rounded-xl bg-[#151520] border border-white/10 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-white/10 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${loadingYtChannels ? 'animate-spin' : ''}`} />
              {loadingYtChannels ? 'Fetching...' : 'Refresh Live'}
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedYtChannelId('all')}
              className={`min-h-[38px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                selectedYtChannelId === 'all'
                  ? 'zed-btn-icon text-white'
                  : 'bg-[#151520] border border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              All Channels ({ytVideos.length})
            </button>
            {ytChannels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setSelectedYtChannelId(ch.id)}
                className={`min-h-[38px] px-3 rounded-full text-xs font-bold whitespace-nowrap inline-flex items-center gap-2 transition-colors ${
                  selectedYtChannelId === ch.id
                    ? 'zed-btn-icon text-white'
                    : 'bg-[#151520] border border-white/10 text-zinc-300 hover:text-white'
                }`}
              >
                <SmartImage
                  src={ch.avatarUrl || ''}
                  alt={ch.title}
                  fallbackType="avatar"
                  fallbackLabel={ch.title}
                  className="w-5 h-5 rounded-full object-cover shrink-0"
                />
                <span>{ch.title}</span>
              </button>
            ))}
          </div>

          {filteredYtVideos.length === 0 ? (
            <div className="ios-card p-6 text-center text-xs text-zinc-400">
              No videos found for this filter yet. Click &ldquo;Refresh Live&rdquo; to fetch the latest uploads.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredYtVideos.slice(0, 24).map((vid) => (
                <button
                  key={`${vid.connectedChannelId || 'ch'}_${vid.youtubeId}`}
                  type="button"
                  onClick={() => {
                    openVideoInPlayer({ kind: 'youtube', video: vid });
                    setActiveTab('videos');
                  }}
                  className="ios-card overflow-hidden text-left group hover:border-[#C8F900]/40 transition-all flex flex-col"
                >
                  <div className="relative aspect-video bg-[#0B0B12] overflow-hidden">
                    <SmartImage
                      src={vid.thumbnailUrl}
                      alt={vid.title}
                      fallbackType="video"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/35 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="w-12 h-12 rounded-full zed-btn-icon ring-1 ring-[#FACC15]/75 text-[#FDE047] flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </div>
                    {vid.duration && (
                      <span className="absolute bottom-2 right-2 bg-black/85 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums">
                        {vid.duration}
                      </span>
                    )}
                  </div>
                  <div className="p-3.5 space-y-1 flex-1 flex flex-col justify-between">
                    <h3 className="font-bold text-sm text-white line-clamp-2 group-hover:text-[#FDE047] transition-colors">
                      {vid.title}
                    </h3>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400 pt-1">
                      <span className="truncate font-semibold">{vid.channelTitle}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatReleasedAgo(vid.publishedAt) || formatViewsMetric(vid.viewCount || 0)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {loadingCatalog ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-56 rounded-[22px] ios-skeleton" />
          ))}
        </div>
      ) : podcasts.length === 0 && podcastEpisodes.length === 0 && ytChannels.length === 0 ? (
        <div className="ios-card p-12 text-center space-y-2">
          <Mic className="w-10 h-10 text-[#C8F900] mx-auto" />
          <h3 className="font-display font-bold text-lg text-white">Podcasts Coming Live</h3>
          <p className="text-sm text-zinc-400 max-w-md mx-auto">
            New shows and episodes are launching soon. Check back shortly!
          </p>
        </div>
      ) : (podcasts.length === 0 && podcastEpisodes.length === 0) ? null : (
        <>
          {/* Featured Podcasts */}
          {featuredPodcasts.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C8F900]" />
                <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">Featured Podcasts</h2>
              </div>
              <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                {featuredPodcasts.map((show) => renderShowCard(show))}
              </div>
            </section>
          )}

          {/* All Podcast Shows Grid */}
          {filteredShows.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">
                All Podcast Shows ({filteredShows.length})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {filteredShows.map((show) => renderShowCard(show, true))}
              </div>
            </section>
          )}

          {/* All Episodes */}
          {latestEpisodes.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">
                All Episodes ({latestEpisodes.length})
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {latestEpisodes.map((ep) => renderEpisodeRow(ep, latestEpisodes))}
              </div>
            </section>
          )}

          <AdSlot placement="podcasts" />
          <AdSlot placement="podcasts_between_collections" />

          {/* Trending Podcasts */}
          {trendingPodcasts.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#C8F900]" />
                <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">Trending Podcasts</h2>
              </div>
              <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                {trendingPodcasts.map((show) => renderShowCard(show))}
              </div>
            </section>
          )}

          {/* Popular Hosts */}
          {popularHosts.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">Popular Hosts</h2>
              <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                {popularHosts.map((host) => (
                  <button
                    key={host.hostName}
                    type="button"
                    onClick={() => onSelectPodcast(host.firstShowId)}
                    className="ios-card p-4 w-48 shrink-0 text-center hover:border-[#C8F900]/40 transition-colors"
                  >
                    {host.hostAvatarUrl ? (
                      <SmartImage
                        src={host.hostAvatarUrl}
                        alt={host.hostName}
                        fallbackType="avatar"
                        fallbackLabel={host.hostName}
                        className="w-16 h-16 rounded-full object-cover mx-auto ring-2 ring-[#C8F900]/35"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-full bg-[#9333EA] text-white font-bold text-lg flex items-center justify-center mx-auto">
                        {host.hostName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <h4 className="font-bold text-sm text-white truncate mt-3">{host.hostName}</h4>
                    <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                      {host.showCount} {host.showCount === 1 ? 'show' : 'shows'} · {formatViewsMetric(host.totalPlays)}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Recently Played Episodes */}
          {recentEpisodes.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">Recently Played Episodes</h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recentEpisodes.map((ep) => renderEpisodeRow(ep, recentEpisodes))}
              </div>
            </section>
          )}

          {/* Recommended Episodes */}
          {recommendedEpisodes.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">Recommended Episodes</h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {recommendedEpisodes.map((ep) => renderEpisodeRow(ep, recommendedEpisodes))}
              </div>
            </section>
          )}

          {/* Exclusive Zedvevo Podcasts */}
          {exclusivePodcasts.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-white">
                Exclusive Zedvevo Podcasts
              </h2>
              <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
                {exclusivePodcasts.map((show) => renderShowCard(show))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
