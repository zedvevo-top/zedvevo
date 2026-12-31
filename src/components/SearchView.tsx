import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MetaVerifiedBadge } from './MetaVerifiedBadge';
import {
  Search,
  Play,
  Music,
  Video,
  Mic,
  User,
  X,
  Disc,
  ListMusic,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { AdSlot } from './AdSlot';
import { SmartImage } from './SmartImage';
import { formatFollowersMetric, formatViewsMetric } from '../utils/formatMetrics';

interface SearchViewProps {
  initialQuery?: string;
  onClose: () => void;
  setActiveTab: (tab: string) => void;
  onSelectArtist: (uid: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectPodcast?: (podcastId: string) => void;
}

type SearchFilter =
  | 'all'
  | 'tracks'
  | 'podcasts'
  | 'artists'
  | 'albums'
  | 'videos'
  | 'creators'
  | 'playlists'
  | 'genres';

export const SearchView: React.FC<SearchViewProps> = ({
  initialQuery = '',
  onClose,
  setActiveTab,
  onSelectArtist,
  onSelectAlbum,
  onSelectPodcast,
}) => {
  const {
    tracks,
    albums,
    playlists,
    videos,
    podcasts,
    podcastEpisodes,
    officialZedvevoVideos,
    youtubeDiscoverVideos,
    loadingYouTubeDiscover,
    loadingMoreYouTubeDiscover,
    youtubeDiscoverHasMore,
    searchYouTubeDiscover,
    loadMoreYouTubeDiscover,
    openVideoInPlayer,
    profiles,
    playTrack,
    playPodcastEpisode,
  } = useZedvevo();

  const [query, setQuery] = useState(initialQuery);
  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const [filter, setFilter] = useState<SearchFilter>('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [deepFetching, setDeepFetching] = useState(false);
  const lastFetchedQueryRef = useRef<string>('');

  const trimmedQuery = query.trim();
  const q = trimmedQuery.toLowerCase();

  // Always deep-fetch real live results & suggestions automatically when searching
  useEffect(() => {
    if (trimmedQuery.length < 2) {
      setDeepFetching(false);
      return;
    }
    const normalized = trimmedQuery.toLowerCase();
    if (lastFetchedQueryRef.current === normalized) return;
    const timer = window.setTimeout(() => {
      lastFetchedQueryRef.current = normalized;
      setDeepFetching(true);
      void searchYouTubeDiscover(trimmedQuery, false, { random: false }).finally(() => {
        setDeepFetching(false);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [trimmedQuery, searchYouTubeDiscover]);

  const triggerManualDeepSearch = (raw?: string) => {
    const target = (raw ?? query).trim();
    if (target.length < 1) return;
    lastFetchedQueryRef.current = target.toLowerCase();
    setDeepFetching(true);
    void searchYouTubeDiscover(target, true, { random: false }).finally(() => {
      setDeepFetching(false);
    });
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerManualDeepSearch();
  };

  const shouldShowAll = (group: string) => filter !== 'all' || Boolean(q) || Boolean(expandedGroups[group]);

  const matchingTracks = useMemo(
    () =>
      tracks.filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          t.artistName.toLowerCase().includes(q) ||
          (t.featuring || '').toLowerCase().includes(q) ||
          (t.genre || '').toLowerCase().includes(q) ||
          (t.album || '').toLowerCase().includes(q)
      ),
    [tracks, q]
  );

  const matchingPodcastShows = useMemo(
    () =>
      podcasts.filter(
        (p) =>
          !q ||
          p.title.toLowerCase().includes(q) ||
          p.hostName.toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
      ),
    [podcasts, q]
  );

  const matchingPodcastEpisodes = useMemo(
    () =>
      podcastEpisodes.filter(
        (ep) =>
          !q ||
          ep.title.toLowerCase().includes(q) ||
          ep.podcastTitle.toLowerCase().includes(q) ||
          ep.hostName.toLowerCase().includes(q)
      ),
    [podcastEpisodes, q]
  );

  const matchingAlbums = useMemo(
    () =>
      albums.filter(
        (a) =>
          !q ||
          a.title.toLowerCase().includes(q) ||
          a.artistName.toLowerCase().includes(q) ||
          (a.genre || '').toLowerCase().includes(q)
      ),
    [albums, q]
  );

  const matchingPlaylists = useMemo(
    () =>
      playlists.filter(
        (p) =>
          !q ||
          p.title.toLowerCase().includes(q) ||
          p.ownerName.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
      ),
    [playlists, q]
  );

  const matchingVideos = useMemo(
    () =>
      videos.filter(
        (v) =>
          !q ||
          v.title.toLowerCase().includes(q) ||
          v.artistName.toLowerCase().includes(q) ||
          (v.channelName || '').toLowerCase().includes(q)
      ),
    [videos, q]
  );

  const matchingStreamVideos = useMemo(() => {
    const existingYtIds = new Set(videos.map((v) => v.youtubeId).filter(Boolean));
    const combined = [
      ...officialZedvevoVideos,
      ...youtubeDiscoverVideos.filter((d) => !officialZedvevoVideos.some((o) => o.youtubeId === d.youtubeId)),
    ];
    return combined.filter(
      (vid) =>
        !existingYtIds.has(vid.youtubeId) &&
        (!q || vid.title.toLowerCase().includes(q) || (vid.channelTitle || '').toLowerCase().includes(q))
    );
  }, [videos, officialZedvevoVideos, youtubeDiscoverVideos, q]);

  const matchingArtists = useMemo(
    () =>
      profiles.filter(
        (p) =>
          p.role === 'artist' &&
          (!q || p.displayName.toLowerCase().includes(q) || (p.genre || '').toLowerCase().includes(q))
      ),
    [profiles, q]
  );

  const matchingCreators = useMemo(
    () =>
      profiles.filter(
        (p) =>
          p.role === 'creator' &&
          (!q || p.displayName.toLowerCase().includes(q) || (p.genre || '').toLowerCase().includes(q))
      ),
    [profiles, q]
  );

  const allGenres = useMemo(
    () =>
      Array.from(
        new Set([...tracks.map((t) => t.genre), ...albums.map((a) => a.genre)].filter(Boolean))
      ).filter((g) => !q || g.toLowerCase().includes(q)),
    [tracks, albums, q]
  );

  const liveSuggestions = useMemo(() => {
    if (!q || q.length < 2) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (val?: string) => {
      const clean = (val || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (key === q || seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    matchingArtists.slice(0, 3).forEach((a) => push(a.displayName));
    matchingTracks.slice(0, 3).forEach((t) => push(t.title));
    matchingStreamVideos.slice(0, 3).forEach((v) => push(v.channelTitle));
    allGenres.slice(0, 2).forEach((g) => push(g));
    return list.slice(0, 8);
  }, [q, matchingArtists, matchingTracks, matchingStreamVideos, allGenres]);

  const podcastCount = matchingPodcastShows.length + matchingPodcastEpisodes.length;
  const videoCount = matchingVideos.length + matchingStreamVideos.length;

  const showPodcasts = (filter === 'all' || filter === 'podcasts') && podcastCount > 0;
  const showGenres = (filter === 'all' || filter === 'genres') && allGenres.length > 0;
  const showArtists = (filter === 'all' || filter === 'artists') && matchingArtists.length > 0;
  const showCreators = (filter === 'all' || filter === 'creators') && matchingCreators.length > 0;
  const showTracks = (filter === 'all' || filter === 'tracks') && matchingTracks.length > 0;
  const showAlbums = (filter === 'all' || filter === 'albums') && matchingAlbums.length > 0;
  const showPlaylists = (filter === 'all' || filter === 'playlists') && matchingPlaylists.length > 0;
  const showVideos = (filter === 'all' || filter === 'videos') && videoCount > 0;

  const visibleSectionsCount = [
    showPodcasts,
    showGenres,
    showArtists,
    showCreators,
    showTracks,
    showAlbums,
    showPlaylists,
    showVideos,
  ].filter(Boolean).length;

  const isSearchingLive = loadingYouTubeDiscover || deepFetching;

  const filterChips: Array<{ id: SearchFilter; label: string; count: number }> = [
    {
      id: 'all',
      label: 'All',
      count:
        matchingTracks.length +
        podcastCount +
        matchingArtists.length +
        matchingAlbums.length +
        videoCount +
        matchingCreators.length +
        matchingPlaylists.length +
        allGenres.length,
    },
    { id: 'tracks', label: 'Songs', count: matchingTracks.length },
    { id: 'videos', label: 'Videos', count: videoCount },
    { id: 'artists', label: 'Artists', count: matchingArtists.length },
    { id: 'albums', label: 'Albums', count: matchingAlbums.length },
    { id: 'podcasts', label: 'Podcasts', count: podcastCount },
    { id: 'creators', label: 'Creators', count: matchingCreators.length },
    { id: 'playlists', label: 'Playlists', count: matchingPlaylists.length },
    { id: 'genres', label: 'Genres', count: allGenres.length },
  ];

  // When actively searching, hide empty zero-count filter pills (keep All & active selection)
  const visibleFilterChips = q
    ? filterChips.filter((c) => c.id === 'all' || c.id === filter || c.count > 0)
    : filterChips.filter((c) => c.id === 'all' || c.id === filter || c.count > 0);

  return (
    <div className="fixed inset-0 z-50 bg-[#F5F7FA]/95 backdrop-blur-xl p-4 md:p-10 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex items-center gap-2.5">
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2.5 flex-1 bg-white border border-[#DCE6F2] rounded-2xl px-4 py-2.5 focus-within:border-[#236BCE] shadow-xs"
          >
            {isSearchingLive ? (
              <Loader2 className="w-5 h-5 text-[#236BCE] animate-spin shrink-0" />
            ) : (
              <Search className="w-5 h-5 text-[#236BCE] shrink-0" />
            )}
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Zambian Music, videos, podcasts, artists..."
              className="w-full min-w-0 bg-transparent text-sm md:text-base focus:outline-none font-medium text-[#071B3A]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  lastFetchedQueryRef.current = '';
                  setFilter('all');
                }}
                className="text-xs text-[#5A6B82] hover:text-[#071B3A] font-semibold shrink-0"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              disabled={!trimmedQuery || isSearchingLive}
              className="px-3.5 py-1.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1.5"
            >
              {isSearchingLive ? 'Searching...' : 'Search'}
            </button>
          </form>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] flex items-center justify-center text-[#071B3A] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live suggestions strip when typing */}
        {liveSuggestions.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <span className="text-[11px] font-bold text-[#5A6B82] shrink-0 pr-1">Suggestions:</span>
            {liveSuggestions.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setQuery(term);
                  triggerManualDeepSearch(term);
                }}
                className="px-3 py-1 rounded-full bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] text-[11px] font-semibold text-[#071B3A] whitespace-nowrap shrink-0 transition-colors"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        {/* Filter pills: only show categories that actually have matching content */}
        {visibleFilterChips.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {visibleFilterChips.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                  filter === f.id
                    ? 'bg-[#071B3A] text-white'
                    : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
                }`}
              >
                {f.label}
                {q && f.count > 0 ? ` (${f.count})` : ''}
              </button>
            ))}
          </div>
        )}

        {isSearchingLive && trimmedQuery.length >= 2 && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#EDF3FC] border border-[#236BCE]/25 text-xs font-bold text-[#071B3A]">
            <Loader2 className="w-4 h-4 text-[#236BCE] animate-spin shrink-0" />
            <span>Deep fetching live videos, songs &amp; suggestions for “{trimmedQuery}”...</span>
          </div>
        )}

        <AdSlot placement="search" />

        <div className="space-y-7 pb-10">
          {/* Podcasts */}
          {showPodcasts && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Mic className="w-4 h-4 text-[#236BCE]" /> Podcasts ({podcastCount})
                </h3>
                {!shouldShowAll('podcasts') && (matchingPodcastShows.length > 6 || matchingPodcastEpisodes.length > 6) && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, podcasts: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(shouldShowAll('podcasts') ? matchingPodcastShows : matchingPodcastShows.slice(0, 6)).map((show) => (
                  <button
                    key={show.id}
                    type="button"
                    onClick={() => {
                      if (onSelectPodcast) {
                        onSelectPodcast(show.id);
                      } else {
                        setActiveTab('podcasts');
                      }
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2]"
                  >
                    <SmartImage src={show.coverUrl} alt={show.title} fallbackType="music" fallbackLabel={show.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{show.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">Show · {show.hostName}</p>
                    </div>
                  </button>
                ))}
                {(shouldShowAll('podcasts') ? matchingPodcastEpisodes : matchingPodcastEpisodes.slice(0, 6)).map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      playPodcastEpisode(ep, matchingPodcastEpisodes);
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2]"
                  >
                    <SmartImage src={ep.coverUrl} alt={ep.title} fallbackType="music" fallbackLabel={ep.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{ep.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">Episode · {ep.podcastTitle}</p>
                    </div>
                    <Play className="w-4 h-4 text-[#236BCE] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Genres */}
          {showGenres && (
            <div>
              <h3 className="text-xs font-bold text-[#5A6B82] mb-3 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#236BCE]" /> Genres ({allGenres.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {allGenres.map((genre) => (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => {
                      setQuery(genre);
                      setFilter('tracks');
                    }}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-[#071B3A] hover:text-white border border-[#DCE6F2] text-xs font-bold text-[#071B3A] transition-colors"
                  >
                    {genre}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Artists */}
          {showArtists && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[#236BCE]" /> Artists ({matchingArtists.length})
                </h3>
                {!shouldShowAll('artists') && matchingArtists.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, artists: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All ({matchingArtists.length})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(shouldShowAll('artists') ? matchingArtists : matchingArtists.slice(0, 9)).map((artist) => (
                  <button
                    key={artist.uid}
                    type="button"
                    onClick={() => {
                      onSelectArtist(artist.uid);
                      setActiveTab('artists');
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={artist.avatarUrl}
                      alt={artist.displayName}
                      fallbackType="avatar"
                      fallbackLabel={artist.displayName}
                      className="w-11 h-11 rounded-full object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-[#071B3A] truncate flex items-center gap-1">
                        <span className="truncate">{artist.displayName}</span>
                        {artist.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                      </p>
                      <p className="text-xs text-[#5A6B82] truncate">
                        {artist.genre || 'Artist'} · {formatFollowersMetric(artist.followersCount)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {visibleSectionsCount > 1 && <AdSlot placement="search_between_groups" />}

          {/* Creators */}
          {showCreators && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#236BCE]" /> Creators ({matchingCreators.length})
                </h3>
                {!shouldShowAll('creators') && matchingCreators.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, creators: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All ({matchingCreators.length})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(shouldShowAll('creators') ? matchingCreators : matchingCreators.slice(0, 9)).map((creator) => (
                  <button
                    key={creator.uid}
                    type="button"
                    onClick={() => {
                      onSelectArtist(creator.uid);
                      setActiveTab('artists');
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={creator.avatarUrl}
                      alt={creator.displayName}
                      fallbackType="avatar"
                      fallbackLabel={creator.displayName}
                      className="w-11 h-11 rounded-full object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-[#071B3A] truncate flex items-center gap-1">
                        <span className="truncate">{creator.displayName}</span>
                        {creator.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                      </p>
                      <p className="text-xs text-[#5A6B82] truncate">
                        Creator · {formatFollowersMetric(creator.followersCount)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Songs */}
          {showTracks && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Music className="w-4 h-4 text-[#236BCE]" /> Songs ({matchingTracks.length})
                </h3>
                {!shouldShowAll('tracks') && matchingTracks.length > 12 && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, tracks: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All ({matchingTracks.length})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {(shouldShowAll('tracks') ? matchingTracks : matchingTracks.slice(0, 12)).map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      playTrack(track, matchingTracks);
                      onClose();
                    }}
                    className="w-full text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={track.coverUrl}
                      mobileSrc={track.mobileThumbnailUrl}
                      variant="thumb"
                      alt={track.imageAlt || track.title}
                      fallbackType="music"
                      fallbackLabel={track.title}
                      className="w-12 h-12 rounded-xl object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{track.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        {track.artistName} · {track.genre}
                      </p>
                    </div>
                    <Play className="w-5 h-5 text-[#236BCE] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Albums */}
          {showAlbums && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Disc className="w-4 h-4 text-[#236BCE]" /> Albums ({matchingAlbums.length})
                </h3>
                {!shouldShowAll('albums') && matchingAlbums.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, albums: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All ({matchingAlbums.length})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(shouldShowAll('albums') ? matchingAlbums : matchingAlbums.slice(0, 9)).map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => {
                      onSelectAlbum(album.id);
                      setActiveTab('music');
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={album.coverUrl}
                      mobileSrc={album.mobileThumbnailUrl}
                      variant="thumb"
                      alt={album.imageAlt || album.title}
                      fallbackType="music"
                      fallbackLabel={album.title}
                      className="w-12 h-12 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{album.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        {album.artistName} · {album.trackIds.length} tracks
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Playlists */}
          {showPlaylists && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <ListMusic className="w-4 h-4 text-[#236BCE]" /> Playlists ({matchingPlaylists.length})
                </h3>
                {!shouldShowAll('playlists') && matchingPlaylists.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setExpandedGroups((p) => ({ ...p, playlists: true }))}
                    className="text-xs font-bold text-[#236BCE] hover:underline"
                  >
                    Show All ({matchingPlaylists.length})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(shouldShowAll('playlists') ? matchingPlaylists : matchingPlaylists.slice(0, 9)).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
                      if (plTracks.length > 0) {
                        playTrack(plTracks[0], plTracks);
                      } else {
                        setActiveTab('music');
                      }
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#071B3A] to-[#236BCE] text-white flex items-center justify-center shrink-0">
                      <ListMusic className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{pl.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        By {pl.ownerName} · {pl.trackIds.length} songs
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Videos */}
          {showVideos && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#236BCE]" /> Videos ({videoCount})
                </h3>
                <div className="flex items-center gap-3">
                  {!shouldShowAll('videos') && (matchingVideos.length > 12 || matchingStreamVideos.length > 12) && (
                    <button
                      type="button"
                      onClick={() => setExpandedGroups((p) => ({ ...p, videos: true }))}
                      className="text-xs font-bold text-[#236BCE] hover:underline"
                    >
                      Show All ({videoCount})
                    </button>
                  )}
                  {trimmedQuery.length > 1 && (
                    <button
                      type="button"
                      disabled={isSearchingLive}
                      onClick={() => triggerManualDeepSearch()}
                      className="text-xs font-bold text-[#236BCE] hover:underline inline-flex items-center gap-1"
                    >
                      <Search className="w-3.5 h-3.5" />
                      {isSearchingLive ? 'Searching...' : 'Refresh Live Results'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(shouldShowAll('videos') ? matchingVideos : matchingVideos.slice(0, 12)).map((video) => (
                  <button
                    key={video.id}
                    type="button"
                    onClick={() => {
                      openVideoInPlayer({ kind: 'zedvevo', id: video.id });
                      setActiveTab('videos');
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={video.thumbnailUrl}
                      mobileSrc={video.mobileThumbnailUrl}
                      variant="thumb"
                      alt={video.imageAlt || video.title}
                      youtubeId={video.youtubeId}
                      fallbackType="video"
                      className="w-16 h-11 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{video.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        {video.artistName} · {formatViewsMetric(video.views)}
                      </p>
                    </div>
                  </button>
                ))}

                {(shouldShowAll('videos') ? matchingStreamVideos : matchingStreamVideos.slice(0, 12)).map((vid) => (
                  <button
                    key={vid.youtubeId}
                    type="button"
                    onClick={() => {
                      openVideoInPlayer({ kind: 'youtube', video: vid });
                      setActiveTab('videos');
                      onClose();
                    }}
                    className="text-left flex items-center gap-3 p-3 rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] transition-colors"
                  >
                    <SmartImage
                      src={vid.thumbnailUrl}
                      alt={vid.title}
                      youtubeId={vid.youtubeId}
                      fallbackType="video"
                      className="w-16 h-11 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{vid.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">
                        {vid.channelTitle || 'Zedvevo Videos'}
                        {vid.viewCount > 0 ? ` · ${formatViewsMetric(vid.viewCount)}` : ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              {youtubeDiscoverHasMore && (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreYouTubeDiscover}
                    onClick={() => void loadMoreYouTubeDiscover()}
                    className="px-5 py-2.5 rounded-2xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Search className="w-3.5 h-3.5" />
                    {loadingMoreYouTubeDiscover ? 'Loading More Videos...' : 'Load More Videos from YouTube'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Single clean empty state ONLY when ALL visible categories are empty and live search has finished */}
          {visibleSectionsCount === 0 && !isSearchingLive && (
            <div className="rounded-3xl bg-white border border-[#DCE6F2] p-8 text-center space-y-3">
              <Search className="w-8 h-8 text-[#236BCE] mx-auto opacity-80" />
              <div className="space-y-1">
                <h3 className="font-display text-base font-extrabold text-[#071B3A]">
                  {trimmedQuery ? `No results found for “${trimmedQuery}”` : 'Start searching Zedvevo'}
                </h3>
                <p className="text-xs text-[#5A6B82]">
                  {trimmedQuery
                    ? 'Try a different song title, artist name, or search live videos again.'
                    : 'Type a song, artist, album, podcast, or video to search everything.'}
                </p>
              </div>
              {trimmedQuery.length >= 2 && (
                <button
                  type="button"
                  onClick={() => triggerManualDeepSearch()}
                  className="px-5 py-2.5 rounded-2xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" /> Search Live Again
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
