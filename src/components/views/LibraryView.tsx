import React, { useState } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Library,
  ListMusic,
  Heart,
  Clock,
  Download,
  Video,
  Bookmark,
  Play,
  Plus,
  Trash2,
  Users,
  Disc,
  Mic,
  CheckCircle2,
  Share2,
} from 'lucide-react';
import { useZedvevo, makeContentSlug } from '../../context/ZedvevoContext';
import { AdSlot } from '../AdSlot';
import { SmartImage } from '../SmartImage';
import { formatFollowersMetric } from '../../utils/formatMetrics';
import { formatBytes } from '../../services/downloadMetaService';
import { isZedvevoHostedMediaUrl } from '../../utils/mediaMetadata';

interface LibraryViewProps {
  setActiveTab: (tab: string) => void;
  onSelectArtist: (uid: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectPodcast?: (podcastId: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  setActiveTab,
  onSelectArtist,
  onSelectAlbum,
  onSelectPodcast,
}) => {
  const {
    firebaseUser,
    openAuthModal,
    profiles,
    tracks,
    videos,
    albums,
    podcasts,
    podcastEpisodes,
    myPlaylists,
    playlists,
    followedArtistIds,
    toggleFollowArtist,
    likedTrackIds,
    likedAlbumIds,
    likedPodcastIds,
    likedEpisodeIds,
    streamingHistory,
    recentTrackIds,
    downloadRecords,
    watchHistory,
    likedVideoBookmarks,
    savedVideoBookmarks,
    shareContent,
    playTrack,
    playPodcastEpisode,
    openVideoInPlayer,
    createPlaylist,
    removeTrackFromPlaylist,
    deletePlaylist,
    openDownloadCenter,
  } = useZedvevo();

  const [tab, setTab] = useState<
    | 'playlists'
    | 'followed'
    | 'favourites'
    | 'liked_albums'
    | 'liked_podcasts'
    | 'recent'
    | 'downloads'
    | 'video_history'
    | 'saved_videos'
    | 'liked_videos'
  >('playlists');
  const [newPlTitle, setNewPlTitle] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const followedProfiles = profiles.filter((p) => followedArtistIds.has(p.uid));
  const favouriteTracks = tracks.filter((t) => likedTrackIds.has(t.id));
  const likedAlbumsList = albums.filter((a) => likedAlbumIds.has(a.id));
  const likedShowsList = podcasts.filter((p) => likedPodcastIds.has(p.id));
  const likedEpisodesList = podcastEpisodes.filter((ep) => likedEpisodeIds.has(ep.id));

  const recentIdsCombined = Array.from(new Set([...streamingHistory.map((h) => h.trackId), ...recentTrackIds]));
  const recentTracks = recentIdsCombined
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const visiblePlaylists = firebaseUser ? myPlaylists : playlists;

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlTitle.trim()) return;
    if (!firebaseUser) {
      openAuthModal('login');
      return;
    }
    try {
      await createPlaylist({
        title: newPlTitle.trim(),
        description: newPlDesc.trim(),
        isPublic: true,
      });
      setNewPlTitle('');
      setNewPlDesc('');
      setStatusMsg('Playlist created.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to create playlist.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-[#071B3A] flex items-center gap-2.5">
            <Library className="w-7 h-7 text-[#236BCE]" /> Your Library
          </h2>
          <p className="text-sm text-[#5A6B82] mt-1">
            Followed artists, liked songs, albums, podcasts, playlists, branded MP3 downloads, and saved videos.
          </p>
        </div>

        {!firebaseUser && (
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-5 py-2.5 rounded-2xl text-xs w-max"
          >
            Sign In to Sync Library
          </button>
        )}
      </div>

      <AdSlot placement="library" />

      {statusMsg && (
        <div className="bg-[#EDF3FC] border border-[#236BCE]/30 text-[#071B3A] px-4 py-2.5 rounded-2xl text-xs font-semibold flex justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg('')} className="text-[#236BCE] font-bold">
            Close
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'playlists', label: `Playlists (${visiblePlaylists.length})`, icon: ListMusic },
            { id: 'followed', label: `Followed (${followedProfiles.length})`, icon: Users },
            { id: 'favourites', label: `Liked Songs (${favouriteTracks.length})`, icon: Heart },
            { id: 'liked_albums', label: `Liked Albums (${likedAlbumsList.length})`, icon: Disc },
            { id: 'liked_podcasts', label: `Podcasts (${likedShowsList.length + likedEpisodesList.length})`, icon: Mic },
            { id: 'recent', label: `Recently Played (${recentTracks.length})`, icon: Clock },
            { id: 'downloads', label: `Downloads (${downloadRecords.length})`, icon: Download },
            { id: 'video_history', label: `Video History (${watchHistory.length})`, icon: Video },
            { id: 'saved_videos', label: `Saved Videos (${savedVideoBookmarks.length})`, icon: Bookmark },
            { id: 'liked_videos', label: `Liked Videos (${likedVideoBookmarks.length})`, icon: Heart },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                tab === item.id
                  ? 'bg-[#071B3A] text-white'
                  : 'bg-white text-[#5A6B82] hover:text-[#071B3A] border border-[#DCE6F2]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* Followed Artists */}
      {tab === 'followed' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {followedProfiles.length === 0 ? (
            <div className="col-span-full ios-card p-8 text-center text-xs text-[#5A6B82]">
              You have not followed any artists or creators yet.
            </div>
          ) : (
            followedProfiles.map((person) => (
              <div key={person.uid} className="ios-card p-3.5 card-3d flex flex-col justify-between">
                <button
                  type="button"
                  onClick={() => onSelectArtist(person.uid)}
                  className="text-left block w-full"
                >
                  <div className="aspect-square rounded-2xl overflow-hidden bg-[#F5F7FA] mb-2.5">
                    {person.avatarUrl ? (
                      <SmartImage src={person.avatarUrl} alt={person.displayName} fallbackType="avatar" fallbackLabel={person.displayName} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#071B3A] text-white text-2xl font-bold">
                        {person.displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <h4 className="font-bold text-sm text-[#071B3A] truncate flex items-center gap-1">
                    {person.displayName}
                    {person.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                  </h4>
                  <p className="text-xs text-[#5A6B82] tabular-nums">{formatFollowersMetric(person.followersCount)}</p>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFollowArtist(person.uid)}
                  className="mt-3 w-full py-1.5 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold hover:bg-[#DCEAFE]"
                >
                  Unfollow
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Liked Albums */}
      {tab === 'liked_albums' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {likedAlbumsList.length === 0 ? (
            <div className="col-span-full ios-card p-8 text-center text-xs text-[#5A6B82]">
              Tap the heart icon on any album to save it here.
            </div>
          ) : (
            likedAlbumsList.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onSelectAlbum(album.id)}
                className="text-left ios-card p-3 card-3d"
              >
                <SmartImage
                  src={album.coverUrl}
                  mobileSrc={album.mobileThumbnailUrl}
                  variant="square"
                  alt={album.imageAlt || album.title}
                  fallbackType="music"
                  className="aspect-square w-full rounded-2xl object-cover mb-2.5"
                />
                <h4 className="font-bold text-sm text-[#071B3A] truncate">{album.title}</h4>
                <p className="text-xs text-[#5A6B82] truncate">{album.artistName}</p>
              </button>
            ))
          )}
        </div>
      )}

      {/* Liked Podcasts & Episodes */}
      {tab === 'liked_podcasts' && (
        <div className="space-y-4">
          {likedShowsList.length === 0 && likedEpisodesList.length === 0 ? (
            <div className="ios-card p-8 text-center text-xs text-[#5A6B82]">
              Like shows or podcast episodes in Podcast by Zedvevo to save them here.
            </div>
          ) : (
            <>
              {likedShowsList.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  {likedShowsList.map((show) => (
                    <button
                      key={show.id}
                      type="button"
                      onClick={() => onSelectPodcast && onSelectPodcast(show.id)}
                      className="text-left ios-card p-3 card-3d"
                    >
                      <SmartImage src={show.coverUrl} alt={show.title} fallbackType="music" className="aspect-square w-full rounded-2xl object-cover mb-2" />
                      <h4 className="font-bold text-sm text-[#071B3A] truncate">{show.title}</h4>
                      <p className="text-xs text-[#5A6B82] truncate">{show.hostName}</p>
                    </button>
                  ))}
                </div>
              )}
              {likedEpisodesList.length > 0 && (
                <div className="space-y-2">
                  {likedEpisodesList.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => playPodcastEpisode(ep, likedEpisodesList)}
                      className="w-full text-left ios-card p-3 flex items-center gap-3"
                    >
                      <SmartImage src={ep.coverUrl} alt={ep.title} fallbackType="music" className="w-12 h-12 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-sm text-[#071B3A] truncate">{ep.title}</h4>
                        <p className="text-xs text-[#5A6B82] truncate">{ep.podcastTitle} · {ep.duration}</p>
                      </div>
                      <Play className="w-4 h-4 text-[#236BCE] shrink-0 fill-current" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Playlists */}
      {tab === 'playlists' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreatePlaylist}
            className="ios-card p-5 card-3d flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              required
              value={newPlTitle}
              onChange={(e) => setNewPlTitle(e.target.value)}
              placeholder="New playlist name..."
              className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#236BCE]"
            />
            <input
              type="text"
              value={newPlDesc}
              onChange={(e) => setNewPlDesc(e.target.value)}
              placeholder="Optional description..."
              className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#236BCE]"
            />
            <button
              type="submit"
              className="bg-[#071B3A] hover:bg-[#102D52] text-white font-bold px-5 py-2.5 rounded-xl text-xs inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Create Playlist
            </button>
          </form>

          {visiblePlaylists.length === 0 ? (
            <div className="ios-card p-8 text-center text-xs text-[#5A6B82]">
              No playlists yet. Create your first playlist above or add songs from Zedvevo Music.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visiblePlaylists.map((pl) => {
                const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
                return (
                  <div key={pl.id} className="ios-card p-5 card-3d space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="font-bold text-base text-[#071B3A] truncate">{pl.title}</h4>
                        <p className="text-xs text-[#5A6B82]">
                          {pl.trackIds.length} songs · {pl.isPublic ? 'Public' : 'Private'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {pl.isPublic && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const slug = makeContentSlug(pl.title, pl.id);
                                const res = await shareContent({
                                  type: 'playlist',
                                  id: pl.id,
                                  slug,
                                  title: pl.title,
                                  description: pl.description || `${pl.title} playlist on Zedvevo`,
                                  imageUrl: pl.coverUrl || plTracks[0]?.coverUrl,
                                  ogImageUrl: pl.coverUrl || plTracks[0]?.coverUrl,
                                  authorName: pl.ownerName,
                                  targetUserId: pl.ownerId,
                                });
                                setStatusMsg(
                                  res.method === 'clipboard' ? `Playlist link copied: ${res.url}` : 'Playlist shared!'
                                );
                              } catch {
                                // Ignore cancel
                              }
                            }}
                            className="w-9 h-9 rounded-xl bg-[#F5F7FA] text-[#5A6B82] hover:text-[#236BCE] flex items-center justify-center"
                            title="Share public playlist"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={plTracks.length === 0}
                          onClick={() => plTracks.length > 0 && playTrack(plTracks[0], plTracks)}
                          className="w-9 h-9 rounded-xl bg-[#071B3A] text-white flex items-center justify-center disabled:opacity-40"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                        {firebaseUser && pl.ownerId === firebaseUser.uid && (
                          <button
                            type="button"
                            onClick={() => deletePlaylist(pl.id)}
                            className="w-9 h-9 rounded-xl bg-[#F5F7FA] text-[#5A6B82] hover:text-[#071B3A] flex items-center justify-center"
                            title="Delete playlist"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {plTracks.length === 0 ? (
                      <p className="text-xs text-[#5A6B82]">No tracks added yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {plTracks.map((pt) => (
                          <div
                            key={pt.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#F5F7FA] text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => playTrack(pt, plTracks)}
                              className="flex items-center gap-2 min-w-0 flex-1 text-left font-semibold text-[#071B3A] hover:text-[#236BCE]"
                            >
                              <Play className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
                              <span className="truncate">
                                {pt.title} — {pt.artistName}
                              </span>
                            </button>
                            {firebaseUser && pl.ownerId === firebaseUser.uid && (
                              <button
                                type="button"
                                onClick={() => removeTrackFromPlaylist(pl.id, pt.id)}
                                className="text-[#5A6B82] hover:text-[#071B3A] p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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

      {/* Favourites & Recently Played */}
      {(tab === 'favourites' || tab === 'recent') && (
        <div className="space-y-2.5">
          {(tab === 'favourites' ? favouriteTracks : recentTracks).length === 0 ? (
            <div className="ios-card p-8 text-center text-xs text-[#5A6B82]">
              {tab === 'favourites'
                ? 'Tap the heart button on any song to save it to Liked Songs.'
                : 'Songs you listen to will appear here.'}
            </div>
          ) : (
            (tab === 'favourites' ? favouriteTracks : recentTracks).map((track) => (
              <div
                key={track.id}
                className="ios-card p-3 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => playTrack(track, tab === 'favourites' ? favouriteTracks : recentTracks)}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                >
                  <SmartImage
                    src={track.coverUrl}
                    mobileSrc={track.mobileThumbnailUrl}
                    variant="thumb"
                    alt={track.imageAlt || track.title}
                    fallbackType="music"
                    className="w-12 h-12 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <h4 className="font-bold text-sm text-[#071B3A] truncate">{track.title}</h4>
                    <p
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectArtist(track.artistId);
                      }}
                      className="text-xs text-[#5A6B82] hover:text-[#236BCE] truncate"
                    >
                      {track.artistName} · {track.genre}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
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
                  className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-[#F5F7FA] text-[#071B3A] hover:bg-[#EDF3FC] flex items-center justify-center"
                  title="Open Download Center"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Downloads History */}
      {tab === 'downloads' && (
        <div className="space-y-2.5">
          {downloadRecords.length === 0 ? (
            <div className="ios-card p-8 text-center text-xs text-[#5A6B82]">
              Your completed MP3, MP4, and original quality downloads appear here.
            </div>
          ) : (
            downloadRecords.map((dl) => {
              const isVideoItem = dl.itemType === 'video';
              const foundTrack = !isVideoItem ? tracks.find((t) => t.id === dl.trackId) : undefined;
              const foundVideo = isVideoItem ? videos.find((v) => v.id === dl.trackId) : undefined;
              const expiresMs = dl.expiresAt ? new Date(dl.expiresAt).getTime() : NaN;
              const isExpired =
                dl.status === 'expired' || (Number.isFinite(expiresMs) && expiresMs < Date.now());
              const statusLabel = dl.status === 'failed' ? 'Failed' : isExpired ? 'Expired' : 'Completed';
              const statusClass =
                dl.status === 'failed'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : isExpired
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200';
              const createdRaw = dl.createdAt as { toDate?: () => Date; seconds?: number } | string | number | undefined;
              const createdDate =
                createdRaw && typeof createdRaw === 'object' && typeof createdRaw.toDate === 'function'
                  ? createdRaw.toDate()
                  : createdRaw && typeof createdRaw === 'object' && typeof createdRaw.seconds === 'number'
                    ? new Date(createdRaw.seconds * 1000)
                    : createdRaw
                      ? new Date(createdRaw as string | number)
                      : null;
              const formattedDate =
                createdDate && !Number.isNaN(createdDate.getTime())
                  ? createdDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                  : '';
              const sourceAvailable = Boolean(
                foundTrack
                  ? (foundTrack.brandedAudioUrl || foundTrack.originalAudioUrl || foundTrack.audioUrl) &&
                      foundTrack.downloadPermitted !== false
                  : foundVideo
                    ? isZedvevoHostedMediaUrl(foundVideo.allowedDownloadUrl || foundVideo.videoUrl) &&
                      foundVideo.downloadPermitted !== false
                    : false
              );
              const fmtLabel = (dl.format || 'mp3').toUpperCase();

              return (
                <div
                  key={dl.id}
                  className="ios-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="font-bold text-sm text-[#071B3A] truncate max-w-full">{dl.trackTitle}</h4>
                      <span className="px-2 py-0.5 rounded-md bg-[#EDF3FC] text-[#236BCE] text-[10px] font-extrabold uppercase">
                        {fmtLabel}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${statusClass}`}>
                        {statusLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#5A6B82] truncate">
                      {dl.artistName}
                      {dl.quality ? ` · ${dl.quality}` : ''}
                      {dl.fileSize ? ` · ${formatBytes(dl.fileSize)}` : ''}
                      {formattedDate ? ` · ${formattedDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {foundTrack && (
                      <button
                        type="button"
                        onClick={() => playTrack(foundTrack, tracks)}
                        className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#071B3A] text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play
                      </button>
                    )}
                    {sourceAvailable && !isExpired && dl.status !== 'failed' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (foundTrack) {
                            openDownloadCenter({
                              mediaId: foundTrack.id,
                              mediaType: 'song',
                              title: foundTrack.title,
                              artistName: foundTrack.artistName,
                              thumbnailUrl: foundTrack.coverUrl,
                              coverUrl: foundTrack.coverUrl,
                              fileUrl: foundTrack.brandedAudioUrl || foundTrack.originalAudioUrl || foundTrack.audioUrl,
                              fallbackFileUrls: [foundTrack.originalAudioUrl, foundTrack.audioUrl, foundTrack.brandedAudioUrl].filter(
                                (u): u is string => Boolean(u)
                              ),
                              jingleUrl: foundTrack.jingleUrl,
                              album: foundTrack.album,
                              duration: foundTrack.duration,
                              downloadPermitted: foundTrack.downloadPermitted,
                            });
                          } else if (foundVideo) {
                            openDownloadCenter({
                              mediaId: foundVideo.id,
                              mediaType: 'video',
                              title: foundVideo.title,
                              artistName: foundVideo.artistName,
                              thumbnailUrl: foundVideo.thumbnailUrl,
                              fileUrl: foundVideo.allowedDownloadUrl || foundVideo.videoUrl,
                              duration: foundVideo.duration,
                              downloadPermitted: foundVideo.downloadPermitted,
                              isYouTube: false,
                            });
                          }
                        }}
                        className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCE8FA] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5 text-[#236BCE]" /> Download Again
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Video Watch History, Saved & Liked */}
      {(tab === 'video_history' || tab === 'saved_videos' || tab === 'liked_videos') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(() => {
            const items =
              tab === 'video_history'
                ? watchHistory.map((h) => ({
                    key: h.id,
                    videoId: h.videoId,
                    youtubeId: h.youtubeId,
                    title: h.title,
                    artistName: h.artistName,
                    thumbnailUrl: h.thumbnailUrl,
                  }))
                : (tab === 'saved_videos' ? savedVideoBookmarks : likedVideoBookmarks).map((b) => ({
                    key: b.videoId,
                    videoId: b.videoId,
                    youtubeId: b.youtubeId,
                    title: b.title || 'Video',
                    artistName: b.artistName || 'Creator',
                    thumbnailUrl: b.thumbnailUrl || '',
                  }));

            if (items.length === 0) {
              return (
                <div className="col-span-full ios-card p-8 text-center text-xs text-[#5A6B82]">
                  No videos recorded in this section yet.
                </div>
              );
            }

            return items.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.youtubeId) {
                    openVideoInPlayer({
                      kind: 'youtube',
                      video: {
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
                      },
                    });
                  } else {
                    openVideoInPlayer({ kind: 'zedvevo', id: item.videoId });
                  }
                  setActiveTab('videos');
                }}
                className="text-left ios-card overflow-hidden card-3d"
              >
                <div className="aspect-video bg-[#071B3A]">
                  <SmartImage
                    src={item.thumbnailUrl}
                    variant="landscape"
                    youtubeId={item.youtubeId}
                    alt={item.title}
                    fallbackType="video"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-3.5">
                  <h4 className="font-bold text-sm text-[#071B3A] line-clamp-1">{item.title}</h4>
                  <p className="text-xs text-[#5A6B82] mt-0.5 truncate">{item.artistName}</p>
                </div>
              </button>
            ));
          })()}
        </div>
      )}
    </div>
  );
};
