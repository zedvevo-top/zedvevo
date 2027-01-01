import React, { useState, useEffect } from 'react';
import { MetaVerifiedBadge } from '../MetaVerifiedBadge';
import {
  Users,
  CheckCircle2,
  Play,
  Music,
  Video,
  Disc,
  ArrowLeft,
  MapPin,
  Crown,
  Sparkles,
  Download,
  Heart,
  Mail,
  Phone,
  Globe,
  ListMusic,
  X,
  Building2,
  Share2,
  Check,
  ExternalLink,
  RefreshCw,
  Youtube,
} from 'lucide-react';
import { useZedvevo, makeContentSlug } from '../../context/ZedvevoContext';
import { PublicProfile, YouTubeChannelVideo } from '../../types';
import { AdSlot } from '../AdSlot';
import { SmartImage } from '../SmartImage';
import { ZedvevoWatermark } from '../ZedvevoWatermark';
import { formatCompactMetric, formatFollowersMetric, formatViewsMetric } from '../../utils/formatMetrics';
import { formatReleasedAgo } from '../../utils/relativeTime';
import heroStudioImg from '../../assets/images/hero_zedvevo_studio_1797167435758.jpg';

interface ArtistsViewProps {
  selectedArtistId: string | null;
  onSelectArtist: (uid: string | null) => void;
  setActiveTab: (tab: string) => void;
  onSelectAlbum: (albumId: string) => void;
}

export const ArtistsView: React.FC<ArtistsViewProps> = ({
  selectedArtistId,
  onSelectArtist,
  setActiveTab,
  onSelectAlbum,
}) => {
  const {
    profiles,
    tracks,
    albums,
    videos,
    playlists,
    followedArtistIds,
    likedTrackIds,
    likedAlbumIds,
    toggleFollowArtist,
    toggleLikeItem,
    fetchProfileFollowers,
    fetchProfileFollowing,
    likeTrack,
    playTrack,
    openVideoInPlayer,
    openDownloadCenter,
    firebaseUser,
    shareContent,
    loadingCatalog,
  } = useZedvevo();
  const [profileShareCopied, setProfileShareCopied] = useState(false);

  const [roleFilter, setRoleFilter] = useState<'all' | 'artist' | 'creator' | 'label' | 'influencer'>('all');
  const [profileSectionTab, setProfileSectionTab] = useState<'popular' | 'songs' | 'albums' | 'videos' | 'playlists'>('popular');
  const [downloadNote, setDownloadNote] = useState('');
  const [socialListModal, setSocialListModal] = useState<{
    type: 'followers' | 'following';
    users: PublicProfile[];
    loading: boolean;
  } | null>(null);
  const [profileFollowers, setProfileFollowers] = useState<PublicProfile[]>([]);
  const [channelVideos, setChannelVideos] = useState<YouTubeChannelVideo[]>([]);
  const [channelVideosLoading, setChannelVideosLoading] = useState(false);
  const [channelVideosError, setChannelVideosError] = useState('');
  const [channelMeta, setChannelMeta] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    setProfileSectionTab('popular');
  }, [selectedArtistId]);

  const selectedFollowersCount = selectedArtistId
    ? profiles.find((p) => p.uid === selectedArtistId)?.followersCount ?? 0
    : 0;

  useEffect(() => {
    if (!selectedArtistId) {
      setProfileFollowers([]);
      return;
    }
    let cancelled = false;
    fetchProfileFollowers(selectedArtistId)
      .then((list) => {
        if (!cancelled) setProfileFollowers(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedArtistId, selectedFollowersCount, fetchProfileFollowers]);

  const talent = profiles
    .filter(
      (p) =>
        (p.role === 'artist' || p.role === 'creator' || p.role === 'label' || p.role === 'influencer') &&
        (roleFilter === 'all' || p.role === roleFilter)
    )
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.followersCount - a.followersCount);

  const selectedProfile = selectedArtistId ? profiles.find((p) => p.uid === selectedArtistId) || null : null;
  const selectedLinkedYouTubeUrl =
    selectedProfile?.youtubeChannelUrl || selectedProfile?.socialLinks?.youtube || '';

  const loadArtistChannelVideos = async (uid: string, channelUrl: string, forceRefresh = false) => {
    if (!uid || !channelUrl.trim()) {
      setChannelVideos([]);
      setChannelMeta(null);
      setChannelVideosError('');
      return;
    }
    setChannelVideosLoading(true);
    setChannelVideosError('');
    try {
      const res = await fetch(
        `/api/youtube/channel-videos?channel=${encodeURIComponent(channelUrl.trim())}&uid=${encodeURIComponent(uid)}${
          forceRefresh ? '&refresh=1' : ''
        }`
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        setChannelVideos([]);
        setChannelVideosError(json?.error || 'Could not load YouTube channel videos right now.');
      } else {
        setChannelMeta(json.channel ? { title: json.channel.title, url: json.channel.url } : null);
        setChannelVideos(Array.isArray(json.videos) ? json.videos : []);
      }
    } catch {
      setChannelVideosError('Unable to sync live YouTube channel videos right now.');
    } finally {
      setChannelVideosLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedProfile?.uid || !selectedLinkedYouTubeUrl) {
      setChannelVideos([]);
      setChannelMeta(null);
      setChannelVideosError('');
      return;
    }
    let cancelled = false;
    setChannelVideosLoading(true);
    setChannelVideosError('');
    fetch(
      `/api/youtube/channel-videos?channel=${encodeURIComponent(selectedLinkedYouTubeUrl)}&uid=${encodeURIComponent(
        selectedProfile.uid
      )}`
    )
      .then((res) => res.json().catch(() => ({})).then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json?.ok) {
          setChannelVideos([]);
          setChannelVideosError(json?.error || 'Could not load YouTube channel videos.');
        } else {
          setChannelMeta(json.channel ? { title: json.channel.title, url: json.channel.url } : null);
          setChannelVideos(Array.isArray(json.videos) ? json.videos : []);
        }
      })
      .catch(() => {
        if (!cancelled) setChannelVideosError('Unable to sync live YouTube channel videos.');
      })
      .finally(() => {
        if (!cancelled) setChannelVideosLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProfile?.uid, selectedLinkedYouTubeUrl]);

  const openSocialModal = async (uid: string, type: 'followers' | 'following') => {
    setSocialListModal({ type, users: [], loading: true });
    try {
      const list =
        type === 'followers' ? await fetchProfileFollowers(uid) : await fetchProfileFollowing(uid);
      setSocialListModal({ type, users: list, loading: false });
    } catch {
      setSocialListModal({ type, users: [], loading: false });
    }
  };

  if (selectedProfile) {
    const artistTracks = tracks.filter((t) => t.artistId === selectedProfile.uid);
    const popularTracks = [...artistTracks].sort((a, b) => b.plays - a.plays || b.likes - a.likes);
    const artistAlbums = albums.filter((a) => a.artistId === selectedProfile.uid);
    const artistVideos = videos.filter((v) => v.artistId === selectedProfile.uid);
    const artistPlaylists = playlists.filter(
      (p) =>
        p.ownerId === selectedProfile.uid ||
        p.trackIds.some((tid) => artistTracks.some((at) => at.id === tid))
    );
    const isFollowing = followedArtistIds.has(selectedProfile.uid);
    const isSelf = firebaseUser?.uid === selectedProfile.uid;
    const socials = selectedProfile.socialLinks || {};

    return (
      <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
        <button
          type="button"
          onClick={() => onSelectArtist(null)}
          className="text-xs font-bold text-[#C8F900] hover:text-white inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Artists &amp; Creators
        </button>

        {/* Artist / Creator Cover Profile Header */}
        <div className="ios-card overflow-hidden shadow-lg">
          <div className="h-44 md:h-60 bg-gradient-to-r from-[#11111A] via-[#26123E] to-[#9333EA] relative overflow-hidden">
            <SmartImage
              src={selectedProfile.coverUrl || heroStudioImg}
              fallbackSrc={heroStudioImg}
              alt={`${selectedProfile.displayName} cover`}
              priority
              fallbackType="banner"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#11111A]/90 via-[#11111A]/35 to-transparent" />
          </div>
          <div className="px-6 pb-6 -mt-12 relative flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <SmartImage
                src={selectedProfile.avatarUrl}
                alt={selectedProfile.displayName}
                priority
                fallbackType="avatar"
                fallbackLabel={selectedProfile.displayName}
                className="w-24 h-24 md:w-28 md:h-28 rounded-3xl object-cover ring-4 ring-[#11111A] shadow-xl bg-[#151520]"
              />

              <div className="space-y-1 pt-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-2xl md:text-3xl font-extrabold text-white">
                    {selectedProfile.displayName}
                  </h2>
                  {selectedProfile.verified && <MetaVerifiedBadge className="w-5 h-5 shrink-0 inline-block" />}
                  <span className="px-2.5 py-0.5 rounded-full bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC] text-[11px] font-bold capitalize">
                    {selectedProfile.role}
                  </span>
                </div>
                {selectedProfile.username && (
                  <p className="text-xs font-semibold text-[#C8F900]">@{selectedProfile.username}</p>
                )}
                <div className="text-xs text-zinc-400 flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void openSocialModal(selectedProfile.uid, 'followers')}
                    className="font-bold text-white hover:text-[#C8F900] tabular-nums"
                  >
                    {formatFollowersMetric(
                      Array.isArray(selectedProfile.followerIds)
                        ? profileFollowers.length
                        : Math.max(selectedProfile.followersCount || 0, profileFollowers.length)
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openSocialModal(selectedProfile.uid, 'following')}
                    className="font-bold text-white hover:text-[#C8F900] tabular-nums"
                  >
                    {formatCompactMetric(
                      Array.isArray(selectedProfile.followingIds)
                        ? selectedProfile.followingIds.length
                        : selectedProfile.followingCount || 0
                    )}{' '}
                    Following
                  </button>
                  {selectedProfile.genre && <span>· {selectedProfile.genre}</span>}
                  {selectedProfile.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#C8F900]" /> {selectedProfile.location}
                    </span>
                  )}
                </div>
                {profileFollowers.length > 0 && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                    <span className="font-semibold text-zinc-200">Followers:</span>
                    {profileFollowers.slice(0, 6).map((follower) => (
                      <button
                        key={follower.uid}
                        type="button"
                        onClick={() => onSelectArtist(follower.uid)}
                        className="px-2 py-0.5 rounded-full bg-[#151520] hover:bg-white/10 text-zinc-200 border border-white/10 font-semibold truncate max-w-[140px]"
                      >
                        {follower.displayName}
                      </button>
                    ))}
                    {profileFollowers.length > 6 && (
                      <button
                        type="button"
                        onClick={() => void openSocialModal(selectedProfile.uid, 'followers')}
                        className="text-[#C8F900] font-bold hover:underline"
                      >
                        +{profileFollowers.length - 6} more
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {popularTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => playTrack(popularTracks[0], popularTracks)}
                  className="zed-btn-icon font-extrabold px-4 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5"
                >
                  <Play className="w-4 h-4 fill-current text-[#FDE047]" /> Play Top Song
                </button>
              )}
              {!isSelf && (
                <button
                  type="button"
                  onClick={() => void toggleFollowArtist(selectedProfile.uid)}
                  className={`px-5 py-2.5 rounded-full text-xs font-extrabold transition-colors ${
                    isFollowing ? 'bg-[#151520] text-zinc-200 border border-white/15 hover:bg-white/10' : 'zed-btn-gold'
                  }`}
                >
                  {isFollowing ? 'Unfollow' : 'Follow'}
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const slug = selectedProfile.username || makeContentSlug(selectedProfile.displayName, selectedProfile.uid);
                  const res = await shareContent({
                    type: 'artist',
                    id: selectedProfile.uid,
                    slug,
                    title: selectedProfile.displayName,
                    description:
                      selectedProfile.bio ||
                      `Stream music, videos & updates from ${selectedProfile.displayName} on Zedvevo.`,
                    imageUrl: selectedProfile.avatarUrl || selectedProfile.coverUrl,
                    authorName: selectedProfile.displayName,
                    targetUserId: selectedProfile.uid,
                  });
                  if (res.method === 'clipboard') {
                    setProfileShareCopied(true);
                    setTimeout(() => setProfileShareCopied(false), 2400);
                  }
                }}
                aria-label="Share artist profile"
                className="px-4 py-2.5 rounded-full bg-[#151520] hover:bg-white/10 text-white text-xs font-bold inline-flex items-center gap-1.5 border border-white/15"
              >
                {profileShareCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4 text-[#C8F900]" />}
                {profileShareCopied ? 'Copied' : 'Share'}
              </button>
            </div>
          </div>

          {(selectedProfile.bio ||
            selectedProfile.contactEmail ||
            selectedProfile.contactPhone ||
            selectedLinkedYouTubeUrl ||
            Object.values(socials).some(Boolean)) && (
            <div className="px-6 pb-6 space-y-3">
              {selectedProfile.bio && (
                <p className="text-sm text-zinc-200 bg-[#151520] rounded-2xl p-4 border border-white/10">
                  {selectedProfile.bio}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                {selectedProfile.contactEmail && (
                  <a
                    href={`mailto:${selectedProfile.contactEmail}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151520] hover:bg-white/10 text-zinc-200 border border-white/10 font-semibold"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#C8F900]" /> {selectedProfile.contactEmail}
                  </a>
                )}
                {selectedProfile.contactPhone && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151520] text-zinc-200 border border-white/10 font-semibold">
                    <Phone className="w-3.5 h-3.5 text-[#C8F900]" /> {selectedProfile.contactPhone}
                  </span>
                )}
                {selectedLinkedYouTubeUrl && (
                  <a
                    href={channelMeta?.url || selectedLinkedYouTubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 font-bold border border-rose-400/35"
                  >
                    <Youtube className="w-3.5 h-3.5" />
                    {channelMeta?.title ? `YouTube · ${channelMeta.title}` : 'YouTube Channel'}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {socials.website && (
                  <a
                    href={socials.website.startsWith('http') ? socials.website : `https://${socials.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151520] hover:bg-white/10 text-[#C8F900] border border-white/10 font-bold"
                  >
                    <Globe className="w-3.5 h-3.5" /> Website
                  </a>
                )}
                {socials.instagram && (
                  <span className="px-3 py-1.5 rounded-xl bg-[#151520] text-zinc-200 border border-white/10 font-semibold">
                    IG: {socials.instagram}
                  </span>
                )}
                {socials.tiktok && (
                  <span className="px-3 py-1.5 rounded-xl bg-[#151520] text-zinc-200 border border-white/10 font-semibold">
                    TikTok: {socials.tiktok}
                  </span>
                )}
                {socials.facebook && (
                  <span className="px-3 py-1.5 rounded-xl bg-[#151520] text-zinc-200 border border-white/10 font-semibold">
                    FB: {socials.facebook}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {downloadNote && (
          <div className="bg-[#C8F900]/10 border border-[#C8F900]/30 text-[#C8F900] px-4 py-2.5 rounded-xl text-xs font-semibold">
            {downloadNote}
          </div>
        )}

        {selectedProfile.role === 'label' && (selectedProfile.managedArtistIds?.length || 0) > 0 && (
          <div className="ios-card p-5 space-y-3">
            <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#C8F900]" /> Signed Label Roster ({selectedProfile.managedArtistIds?.length})
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {profiles
                .filter((p) => selectedProfile.managedArtistIds?.includes(p.uid))
                .map((rosterArtist) => (
                  <button
                    key={rosterArtist.uid}
                    type="button"
                    onClick={() => onSelectArtist(rosterArtist.uid)}
                    className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-[#151520] hover:bg-white/10 border border-white/10 text-left"
                  >
                    {rosterArtist.avatarUrl ? (
                      <SmartImage
                        src={rosterArtist.avatarUrl}
                        alt={rosterArtist.displayName}
                        fallbackType="avatar"
                        fallbackLabel={rosterArtist.displayName}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-bold flex items-center justify-center shrink-0">
                        {rosterArtist.displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{rosterArtist.displayName}</p>
                      <p className="text-[10px] text-zinc-400 tabular-nums">
                        {formatFollowersMetric(rosterArtist.followersCount)}
                      </p>
                    </div>
                  </button>
                ))}
            </div>
          </div>
        )}

        <AdSlot placement="artist_profile" />

        {/* Artist Profile Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'popular' as const, label: `Popular Releases (${popularTracks.length})`, show: popularTracks.length > 0 },
              { id: 'songs' as const, label: `Songs (${artistTracks.length})`, show: artistTracks.length > 0 },
              { id: 'albums' as const, label: `Albums (${artistAlbums.length})`, show: artistAlbums.length > 0 },
              {
                id: 'videos' as const,
                label: `Videos (${artistVideos.length + channelVideos.length})`,
                show: artistVideos.length > 0 || channelVideos.length > 0 || Boolean(selectedLinkedYouTubeUrl),
              },
              { id: 'playlists' as const, label: `Playlists (${artistPlaylists.length})`, show: artistPlaylists.length > 0 },
            ].filter((t) => t.show)
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setProfileSectionTab(t.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                profileSectionTab === t.id
                  ? 'zed-btn-icon text-white'
                  : 'bg-[#151520] text-zinc-300 hover:text-white border border-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Popular Releases or Songs */}
        {(profileSectionTab === 'popular' || profileSectionTab === 'songs') && artistTracks.length > 0 && (
          <section className="space-y-3">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <Music className="w-5 h-5 text-[#C8F900]" />
              {profileSectionTab === 'popular' ? 'Popular Releases' : `All Songs (${artistTracks.length})`}
            </h3>
            {(
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(profileSectionTab === 'popular' ? popularTracks : artistTracks).map((track, idx) => {
                  const liked = likedTrackIds.has(track.id);
                  return (
                    <div
                      key={track.id}
                      className="ios-card p-3 flex items-center gap-3 card-3d"
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(track, artistTracks)}
                        className="w-14 h-14 rounded-2xl overflow-hidden shrink-0"
                      >
                        <SmartImage
                          src={track.coverUrl}
                          mobileSrc={track.mobileThumbnailUrl}
                          variant="thumb"
                          alt={track.imageAlt || track.title}
                          fallbackType="music"
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => playTrack(track, artistTracks)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <h4 className="font-bold text-sm text-white truncate">
                          {profileSectionTab === 'popular' ? `#${idx + 1} · ` : ''}
                          {track.title}
                        </h4>
                        <p className="text-xs text-zinc-400 tabular-nums">
                          {track.genre} · {formatViewsMetric(track.plays)} · {track.duration}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void likeTrack(track.id)}
                        className={`p-2 rounded-xl ${liked ? 'text-[#D946EF] bg-[#D946EF]/15' : 'text-zinc-400 hover:bg-white/10'}`}
                        aria-label="Like song"
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDownloadNote('');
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
                        }}
                        className="p-2 rounded-xl text-zinc-300 hover:bg-white/10 hover:text-[#C8F900]"
                        title="Open Download Center"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Artist Albums */}
        {(profileSectionTab === 'popular' || profileSectionTab === 'albums') && artistAlbums.length > 0 && (
          <section className="space-y-3">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <Disc className="w-5 h-5 text-[#D946EF]" /> Albums ({artistAlbums.length})
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-4">
              {artistAlbums.map((album) => {
                const liked = likedAlbumIds.has(album.id);
                return (
                  <div key={album.id} className="ios-card p-2.5 card-3d flex flex-col justify-between">
                    <button
                      type="button"
                      onClick={() => onSelectAlbum(album.id)}
                      className="text-left block w-full"
                    >
                      <SmartImage
                        src={album.coverUrl}
                        mobileSrc={album.mobileThumbnailUrl}
                        variant="square"
                        alt={album.imageAlt || album.title}
                        fallbackType="music"
                        className="aspect-square w-full rounded-2xl object-cover mb-2"
                      />
                      <h4 className="font-bold text-sm text-white truncate">{album.title}</h4>
                      <p className="text-xs text-zinc-400 tabular-nums">{album.trackIds.length} songs</p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleLikeItem('album', album.id, {
                          title: album.title,
                          subtitle: album.artistName,
                          imageUrl: album.coverUrl,
                        })
                      }
                      className={`mt-2 w-full py-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 ${
                        liked ? 'bg-[#D946EF]/15 text-[#F0ABFC]' : 'bg-[#151520] text-zinc-300'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                      {liked ? 'Liked' : 'Like'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Artist / Creator Videos & Real-Time Linked YouTube Channel Feed */}
        {(profileSectionTab === 'popular' || profileSectionTab === 'videos') &&
          (artistVideos.length > 0 || channelVideos.length > 0 || Boolean(selectedLinkedYouTubeUrl)) && (
          <section className="space-y-4">
            {artistVideos.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                  <Video className="w-5 h-5 text-[#C8F900]" /> Videos ({artistVideos.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {artistVideos.map((vid) => (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => {
                        openVideoInPlayer({ kind: 'zedvevo', id: vid.id });
                        setActiveTab('videos');
                      }}
                      className="text-left ios-card overflow-hidden card-3d"
                    >
                      <div className="relative aspect-video bg-[#0B0B12]">
                        <SmartImage
                          src={vid.thumbnailUrl}
                          mobileSrc={vid.mobileThumbnailUrl}
                          variant="landscape"
                          youtubeId={vid.youtubeId}
                          alt={vid.imageAlt || vid.title}
                          fallbackType="video"
                          className="w-full h-full object-cover"
                        />
                        <ZedvevoWatermark position="top-left" size="xs" />
                      </div>
                      <div className="p-3.5">
                        <h4 className="font-bold text-sm text-white line-clamp-1">{vid.title}</h4>
                        <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                          {formatViewsMetric(vid.views)} · {vid.category}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedLinkedYouTubeUrl && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                    <Youtube className="w-5 h-5 text-rose-400" />
                    {channelMeta?.title ? `${channelMeta.title} on YouTube` : 'YouTube Channel Videos'}
                    <span className="text-xs font-bold text-zinc-400">({channelVideos.length})</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={channelVideosLoading}
                      onClick={() => void loadArtistChannelVideos(selectedProfile.uid, selectedLinkedYouTubeUrl, true)}
                      className="px-3 py-1.5 rounded-full bg-[#151520] hover:bg-white/10 text-white border border-white/15 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${channelVideosLoading ? 'animate-spin' : ''}`} />
                      {channelVideosLoading ? 'Syncing...' : 'Refresh'}
                    </button>
                    <a
                      href={channelMeta?.url || selectedLinkedYouTubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/35 text-xs font-bold inline-flex items-center gap-1"
                    >
                      Channel <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {channelVideosError && (
                  <p className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded-xl px-3 py-2">
                    {channelVideosError}
                  </p>
                )}

                {channelVideosLoading && channelVideos.length === 0 ? (
                  <div className="ios-card p-6 text-center text-xs text-zinc-400">
                    Syncing live videos from YouTube channel...
                  </div>
                ) : channelVideos.length === 0 ? (
                  <div className="ios-card p-6 text-center text-xs text-zinc-400">
                    No public videos returned yet from this linked YouTube channel.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {channelVideos.map((yt) => (
                      <button
                        key={yt.youtubeId}
                        type="button"
                        onClick={() => {
                          openVideoInPlayer({ kind: 'youtube', video: yt });
                          setActiveTab('videos');
                        }}
                        className="text-left ios-card overflow-hidden card-3d"
                      >
                        <div className="relative aspect-video bg-[#0B0B12]">
                          <SmartImage
                            src={yt.thumbnailUrl}
                            variant="landscape"
                            youtubeId={yt.youtubeId}
                            alt={yt.title}
                            fallbackType="video"
                            className="w-full h-full object-cover"
                          />
                          {yt.duration && (
                            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-bold tabular-nums">
                              {yt.duration}
                            </span>
                          )}
                        </div>
                        <div className="p-3.5">
                          <h4 className="font-bold text-sm text-white line-clamp-1">{yt.title}</h4>
                          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                            {formatViewsMetric(yt.viewCount || 0)}
                            {formatReleasedAgo(yt.publishedAt) ? ` · ${formatReleasedAgo(yt.publishedAt)}` : ''}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Playlists featuring or owned by artist */}
        {profileSectionTab === 'playlists' && artistPlaylists.length > 0 && (
          <section className="space-y-3">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <ListMusic className="w-5 h-5 text-[#C8F900]" /> Playlists ({artistPlaylists.length})
            </h3>
            {(
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {artistPlaylists.map((pl) => {
                  const plTracks = tracks.filter((t) => pl.trackIds.includes(t.id));
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => plTracks.length > 0 && playTrack(plTracks[0], plTracks)}
                      className="text-left ios-card p-4 card-3d flex items-center gap-3"
                    >
                      <div className="w-12 h-12 rounded-2xl zed-discover-gradient text-white flex items-center justify-center shrink-0">
                        <ListMusic className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-sm text-white truncate">{pl.title}</h4>
                        <p className="text-xs text-zinc-400 truncate">
                          {pl.ownerName} · {pl.trackIds.length} tracks
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Followers / Following Modal */}
        {socialListModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="ios-sheet max-w-md w-full p-5 space-y-4 max-h-[80vh] flex flex-col">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="font-display font-bold text-base text-white capitalize">
                  {selectedProfile.displayName} — {socialListModal.type}
                </h3>
                <button
                  type="button"
                  onClick={() => setSocialListModal(null)}
                  className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto space-y-2.5 flex-1">
                {socialListModal.loading ? (
                  <p className="text-xs text-center text-zinc-400 py-6">Loading...</p>
                ) : socialListModal.users.length === 0 ? (
                  <p className="text-xs text-center text-zinc-400 py-6">
                    No {socialListModal.type} yet.
                  </p>
                ) : (
                  socialListModal.users.map((u) => {
                    const isF = followedArtistIds.has(u.uid);
                    const selfUser = firebaseUser?.uid === u.uid;
                    return (
                      <div key={u.uid} className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[#151520] border border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            setSocialListModal(null);
                            onSelectArtist(u.uid);
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left"
                        >
                          {u.avatarUrl ? (
                            <SmartImage src={u.avatarUrl} alt={u.displayName} fallbackType="avatar" fallbackLabel={u.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[#C8F900] text-[#05050A] font-bold flex items-center justify-center shrink-0">
                              {u.displayName.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-white truncate flex items-center gap-1">
                              {u.displayName}
                              {u.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                            </p>
                            <p className="text-[11px] text-zinc-400 capitalize">
                              {u.role} · {formatFollowersMetric(u.followersCount)}
                            </p>
                          </div>
                        </button>
                        {!selfUser && (
                          <button
                            type="button"
                            onClick={() => void toggleFollowArtist(u.uid)}
                            className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                              isF ? 'bg-white/10 text-white border border-white/15' : 'bg-[#C8F900] text-[#05050A]'
                            }`}
                          >
                            {isF ? 'Unfollow' : 'Follow'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-6 pb-36">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl md:text-3xl font-extrabold text-white flex items-center gap-2.5">
            <Users className="w-7 h-7 text-[#C8F900]" /> Artists &amp; Creators
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            Discover musicians, producers, and video creators across Zambia and Africa.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#11111A] p-1 rounded-full border border-white/10 overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All Talent' },
              { id: 'artist', label: 'Artists' },
              { id: 'creator', label: 'Creators' },
              { id: 'label', label: 'Record Labels' },
              { id: 'influencer', label: 'Influencers' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id)}
              className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                roleFilter === tab.id ? 'bg-[#C8F900] text-[#05050A]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <AdSlot placement="artists_discovery" />
      <AdSlot placement="artist_profile" />

      {talent.length === 0 ? (
        loadingCatalog ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 animate-pulse">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="ios-card p-3 space-y-3">
                <div className="aspect-square rounded-2xl ios-skeleton" />
                <div className="h-4 w-3/4 rounded ios-skeleton" />
                <div className="h-3 w-1/2 rounded ios-skeleton" />
              </div>
            ))}
          </div>
        ) : (
        <div className="ios-card p-10 text-center space-y-2">
          <p className="text-base font-bold text-white">No artists or creators registered in this filter yet</p>
          <p className="text-xs text-zinc-400">
            Artists and Creators can activate their role inside Profile or Artist &amp; Creator Studio.
          </p>
        </div>
        )
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {talent.map((person) => {
            const isFollowing = followedArtistIds.has(person.uid);
            const personTracks = tracks.filter((t) => t.artistId === person.uid);
            const songCount = personTracks.length;
            const videoCount = videos.filter((v) => v.artistId === person.uid).length;

            return (
              <div
                key={person.uid}
                className="ios-card p-3.5 card-3d flex flex-col justify-between"
              >
                <button
                  type="button"
                  onClick={() => onSelectArtist(person.uid)}
                  className="text-left block w-full"
                >
                  <div className="aspect-square rounded-2xl overflow-hidden bg-[#151520] mb-3 relative">
                    <SmartImage
                      src={person.avatarUrl}
                      alt={person.displayName}
                      fallbackType="avatar"
                      fallbackLabel={person.displayName}
                      className="w-full h-full object-cover"
                    />
                    {person.featured && (
                      <span className="absolute top-2 left-2 bg-black/80 text-[#C8F900] text-[10px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 border border-[#C8F900]/30">
                        <Sparkles className="w-2.5 h-2.5 text-[#C8F900]" /> Featured
                      </span>
                    )}
                  </div>
                  <h4 className="font-bold text-sm text-white flex items-center gap-1 truncate">
                    <span className="truncate">{person.displayName}</span>
                    {person.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                  </h4>
                  <p className="text-[11px] text-[#C8F900] font-semibold flex items-center gap-1 mt-0.5">
                    {person.role === 'artist' ? (
                      <Crown className="w-3 h-3 shrink-0" />
                    ) : person.role === 'label' ? (
                      <Building2 className="w-3 h-3 shrink-0" />
                    ) : person.role === 'influencer' ? (
                      <Sparkles className="w-3 h-3 shrink-0" />
                    ) : (
                      <Video className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {person.role === 'label'
                        ? 'Record Label'
                        : person.role === 'influencer'
                          ? 'Influencer'
                          : person.role === 'creator'
                            ? 'Creator'
                            : 'Artist'}
                      {person.genre ? ` · ${person.genre}` : ''}
                    </span>
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
                    {formatFollowersMetric(person.followersCount)} · {songCount} songs · {videoCount} videos
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleFollowArtist(person.uid)}
                  className={`mt-3 w-full py-2 rounded-full text-xs font-extrabold transition-colors ${
                    isFollowing
                      ? 'bg-[#151520] text-zinc-200 border border-white/15 hover:bg-white/10'
                      : 'bg-[#C8F900] text-[#05050A] hover:bg-[#D4FF26]'
                  }`}
                >
                  {isFollowing ? 'Unfollow' : 'Follow'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
