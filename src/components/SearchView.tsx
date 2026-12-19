import React, { useEffect, useState } from 'react';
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
  CheckCircle2,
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
    searchYouTubeDiscover,
    openVideoInPlayer,
    profiles,
    playTrack,
    playPodcastEpisode,
  } = useZedvevo();

  const [query, setQuery] = useState(initialQuery);
  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);
  const [filter, setFilter] = useState<
    'all' | 'tracks' | 'podcasts' | 'artists' | 'albums' | 'videos' | 'creators' | 'playlists' | 'genres'
  >('all');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const shouldShowAll = (group: string) => filter !== 'all' || Boolean(q) || Boolean(expandedGroups[group]);

  const q = query.trim().toLowerCase();

  const matchingTracks = tracks.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.artistName.toLowerCase().includes(q) ||
      t.genre.toLowerCase().includes(q) ||
      (t.album || '').toLowerCase().includes(q)
  );

  const matchingPodcastShows = podcasts.filter(
    (p) =>
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.hostName.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
  );

  const matchingPodcastEpisodes = podcastEpisodes.filter(
    (ep) =>
      !q ||
      ep.title.toLowerCase().includes(q) ||
      ep.podcastTitle.toLowerCase().includes(q) ||
      ep.hostName.toLowerCase().includes(q)
  );

  const matchingAlbums = albums.filter(
    (a) =>
      !q ||
      a.title.toLowerCase().includes(q) ||
      a.artistName.toLowerCase().includes(q) ||
      a.genre.toLowerCase().includes(q)
  );

  const matchingPlaylists = playlists.filter(
    (p) =>
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.ownerName.toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q)
  );

  const matchingVideos = videos.filter(
    (v) =>
      !q ||
      v.title.toLowerCase().includes(q) ||
      v.artistName.toLowerCase().includes(q) ||
      (v.channelName || '').toLowerCase().includes(q)
  );

  const existingYtIds = new Set(videos.map((v) => v.youtubeId).filter(Boolean));
  const combinedStreamVideos = [
    ...officialZedvevoVideos,
    ...youtubeDiscoverVideos.filter((d) => !officialZedvevoVideos.some((o) => o.youtubeId === d.youtubeId)),
  ];
  const matchingStreamVideos = combinedStreamVideos.filter(
    (vid) =>
      !existingYtIds.has(vid.youtubeId) &&
      (!q || vid.title.toLowerCase().includes(q) || vid.channelTitle.toLowerCase().includes(q))
  );

  const matchingArtists = profiles.filter(
    (p) =>
      p.role === 'artist' &&
      (!q || p.displayName.toLowerCase().includes(q) || (p.genre || '').toLowerCase().includes(q))
  );

  const matchingCreators = profiles.filter(
    (p) =>
      p.role === 'creator' &&
      (!q || p.displayName.toLowerCase().includes(q) || (p.genre || '').toLowerCase().includes(q))
  );

  const allGenres = Array.from(
    new Set([
      ...tracks.map((t) => t.genre),
      ...albums.map((a) => a.genre),
    ].filter(Boolean))
  ).filter((g) => !q || g.toLowerCase().includes(q));

  return (
    <div className="fixed inset-0 z-50 bg-[#F5F7FA]/95 backdrop-blur-xl p-4 md:p-10 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 flex-1 bg-white border border-[#DCE6F2] rounded-2xl px-4 py-3 focus-within:border-[#236BCE] shadow-xs">
            <Search className="w-5 h-5 text-[#236BCE]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Zambian Music, videos, podcasts, artists..."
              className="w-full bg-transparent text-sm md:text-base focus:outline-none font-medium text-[#071B3A]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-xs text-[#5A6B82] hover:text-[#071B3A] font-semibold"
              >
                Clear
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] flex items-center justify-center text-[#071B3A]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'tracks', label: 'Songs' },
              { id: 'podcasts', label: 'Podcasts' },
              { id: 'artists', label: 'Artists' },
              { id: 'albums', label: 'Albums' },
              { id: 'videos', label: 'Videos' },
              { id: 'creators', label: 'Creators' },
              { id: 'playlists', label: 'Playlists' },
              { id: 'genres', label: 'Genres' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors whitespace-nowrap ${
                filter === f.id
                  ? 'bg-[#071B3A] text-white'
                  : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <AdSlot placement="search" />

        <div className="space-y-7 pb-10">
          {/* Podcasts */}
          {(filter === 'all' || filter === 'podcasts') &&
            (matchingPodcastShows.length > 0 || matchingPodcastEpisodes.length > 0) && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                    <Mic className="w-4 h-4 text-[#236BCE]" /> Podcasts ({matchingPodcastShows.length + matchingPodcastEpisodes.length})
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
          {(filter === 'all' || filter === 'genres') && allGenres.length > 0 && (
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
          {(filter === 'all' || filter === 'artists') && (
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
              {matchingArtists.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No matching artists found.</p>
              ) : (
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
              )}
            </div>
          )}

          <AdSlot placement="search_between_groups" />

          {/* Creators */}
          {(filter === 'all' || filter === 'creators') && (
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
              {matchingCreators.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No matching creators found.</p>
              ) : (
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
              )}
            </div>
          )}

          {/* Songs */}
          {(filter === 'all' || filter === 'tracks') && (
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
              {matchingTracks.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No matching songs found.</p>
              ) : (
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
              )}
            </div>
          )}

          {/* Albums */}
          {(filter === 'all' || filter === 'albums') && (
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
              {matchingAlbums.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No matching albums found.</p>
              ) : (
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
              )}
            </div>
          )}

          {/* Playlists */}
          {(filter === 'all' || filter === 'playlists') && (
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
              {matchingPlaylists.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">No matching playlists found.</p>
              ) : (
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
              )}
            </div>
          )}

          {/* Videos */}
          {(filter === 'all' || filter === 'videos') && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A6B82] flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-[#236BCE]" /> Videos ({matchingVideos.length + matchingStreamVideos.length})
                </h3>
                <div className="flex items-center gap-3">
                  {!shouldShowAll('videos') && (matchingVideos.length > 12 || matchingStreamVideos.length > 12) && (
                    <button
                      type="button"
                      onClick={() => setExpandedGroups((p) => ({ ...p, videos: true }))}
                      className="text-xs font-bold text-[#236BCE] hover:underline"
                    >
                      Show All ({matchingVideos.length + matchingStreamVideos.length})
                    </button>
                  )}
                  {query.trim().length > 1 && (
                    <button
                      type="button"
                      disabled={loadingYouTubeDiscover}
                      onClick={() => void searchYouTubeDiscover(query.trim())}
                      className="text-xs font-bold text-[#236BCE] hover:underline inline-flex items-center gap-1"
                    >
                      <Search className="w-3.5 h-3.5" />
                      {loadingYouTubeDiscover ? 'Searching Videos...' : `Search Videos for "${query.trim()}"`}
                    </button>
                  )}
                </div>
              </div>

              {matchingVideos.length === 0 && matchingStreamVideos.length === 0 ? (
                <p className="text-xs text-[#5A6B82]">
                  No matching videos found locally. Click Search Videos above to fetch live results.
                </p>
              ) : (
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
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
