import React, { useState } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  ChevronUp,
  ChevronDown,
  Heart,
  Download,
  ListMusic,
  Shuffle,
  Repeat,
  Music,
  Mic,
  Trash2,
  Sparkles,
  FileText,
  Radio,
  Share2,
  Check,
  AlertCircle,
  X,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { SmartImage } from './SmartImage';
import { AdSlot } from './AdSlot';
import { formatViewsMetric } from '../utils/formatMetrics';
import { formatReleasedAgo } from '../utils/relativeTime';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export const MusicPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    playbackPhase,
    activeJingleTitle,
    togglePlay,
    closePlayer,
    nextTrack,
    previousTrack,
    currentTime,
    duration,
    seekTo,
    skipSeconds,
    volume,
    setVolumeLevel,
    playbackRate,
    setPlaybackRateLevel,
    playerMode,
    setPlayerMode,
    likeTrack,
    toggleLikeItem,
    likedTrackIds,
    likedEpisodeIds,
    openDownloadCenter,
    openFacebookShare,
    buildPublicShareLink,
    downloadProgress,
    queue,
    tracks,
    podcastEpisodes,
    playTrack,
    playPodcastEpisode,
    removeFromQueue,
    clearQueue,
    shuffle,
    repeat,
    toggleShuffle,
    toggleRepeat,
    playbackError,
    clearPlaybackError,
  } = useZedvevo();

  const [expandedPanel, setExpandedPanel] = useState<'lyrics' | 'queue' | 'related'>('lyrics');
  const [lyricsExpanded, setLyricsExpanded] = useState(false);
  const [showMobileVolume, setShowMobileVolume] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState('');
  const [shareCopied, setShareCopied] = useState(false);

  if (!currentTrack || playerMode === 'hidden') return null;

  const isPodcast = currentTrack.mediaKind === 'podcast_episode';
  const isLiked = isPodcast ? likedEpisodeIds.has(currentTrack.id) : likedTrackIds.has(currentTrack.id);
  const dlPct = downloadProgress[currentTrack.id];
  const isJinglePhase = !isPodcast && playbackPhase === 'jingle';
  const hasJingleAttached =
    !isPodcast && Boolean(currentTrack.jingleApplied || currentTrack.jingleUrl || activeJingleTitle);

  const relatedTracks = isPodcast
    ? []
    : tracks
        .filter(
          (t) =>
            t.id !== currentTrack.id &&
            (t.genre.toLowerCase() === currentTrack.genre.toLowerCase() || t.artistId === currentTrack.artistId)
        )
        .slice(0, 8);

  const relatedEpisodes = isPodcast
    ? podcastEpisodes.filter((ep) => ep.id !== currentTrack.id).slice(0, 8)
    : [];

  const formatTime = (secs: number) => {
    if (!Number.isFinite(secs) || secs < 0) return '0:00';
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const remain = Math.floor(secs % 60);
    if (hrs > 0) {
      return `${hrs}:${mins < 10 ? '0' : ''}${mins}:${remain < 10 ? '0' : ''}${remain}`;
    }
    return `${mins}:${remain < 10 ? '0' : ''}${remain}`;
  };

  const effectiveDuration = Math.max(duration || (isJinglePhase ? 5 : currentTrack.durationSec || 100), 1);
  const progressRatio = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));

  const handleToggleLike = () => {
    if (isPodcast) {
      void toggleLikeItem('podcast_episode', currentTrack.id, {
        title: currentTrack.title,
        subtitle: currentTrack.podcastTitle || currentTrack.artistName,
        imageUrl: currentTrack.coverUrl,
      });
    } else {
      void likeTrack(currentTrack.id);
    }
  };

  const handleCycleSpeed = () => {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    const nextRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    setPlaybackRateLevel(nextRate);
  };

  const handleShare = () => {
    openFacebookShare({
      mediaId: currentTrack.id,
      mediaType: 'song',
      slug: currentTrack.slug,
      title: currentTrack.title,
      artistName: currentTrack.artistName,
      description:
        currentTrack.seoDescription || `Listen to ${currentTrack.title} by ${currentTrack.artistName} on Zedvevo`,
      thumbnailUrl: currentTrack.coverUrl,
      ogImageUrl: currentTrack.ogImageUrl || currentTrack.coverUrl,
      shareUrl: buildPublicShareLink('song', currentTrack.slug || currentTrack.id),
    });
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 1800);
  };

  const handleDownload = () => {
    if (isPodcast) return;
    setDownloadMsg('');
    openDownloadCenter({
      mediaId: currentTrack.id,
      mediaType: 'song',
      title: currentTrack.title,
      artistName: currentTrack.artistName,
      thumbnailUrl: currentTrack.coverUrl,
      coverUrl: currentTrack.coverUrl,
      fileUrl: currentTrack.brandedAudioUrl || currentTrack.originalAudioUrl || currentTrack.audioUrl,
      fallbackFileUrls: [currentTrack.originalAudioUrl, currentTrack.audioUrl, currentTrack.brandedAudioUrl].filter(
        (u): u is string => Boolean(u)
      ),
      jingleUrl: currentTrack.jingleUrl,
      album: currentTrack.album,
      duration: currentTrack.duration,
      downloadPermitted: currentTrack.downloadPermitted,
    });
  };

  const lyricsText =
    currentTrack.lyrics ||
    currentTrack.description ||
    (isPodcast ? 'No episode notes provided yet.' : 'No lyrics provided for this release yet.');

  return (
    <>
      {/* Persistent Blue/Navy 3D Glass Floating Mini Player */}
      {playerMode === 'mini' && (
        <div className="fixed bottom-[64px] lg:bottom-4 left-2 right-2 md:left-6 md:right-6 max-w-5xl mx-auto z-40 space-y-1.5">
          {playbackError && (
            <div className="rounded-2xl border border-amber-300/60 bg-amber-950/95 backdrop-blur-md text-amber-100 px-3.5 py-2 shadow-xl flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="truncate font-medium">{playbackError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="px-3 py-1 rounded-full zed-btn-gold font-extrabold"
                  >
                    Next
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearPlaybackError}
                  aria-label="Dismiss playback error"
                  className="p-1 rounded-lg hover:bg-white/10 text-amber-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {downloadMsg && (
            <div className="rounded-2xl border border-[#C8F900]/30 bg-[#11111A]/95 text-[#C8F900] px-3.5 py-2 shadow-lg text-xs font-medium text-center">
              {downloadMsg}
            </div>
          )}

          <AdSlot placement="music_player_art" variant="mini_music" allowAnyActiveFallback />

          <div className="music-player-3d-glass rounded-[22px] overflow-hidden text-white">
            {/* Top Slim 3D Progress Ribbon (reflects separate jingle vs song progress) */}
            <div className="w-full h-1 bg-white/15 relative">
              <div
                className={`h-full transition-all duration-150 ${
                  isJinglePhase
                    ? 'bg-gradient-to-r from-[#D946EF] via-[#A855F7] to-[#C8F900]'
                    : 'bg-gradient-to-r from-[#9333EA] via-[#D946EF] to-[#C8F900]'
                }`}
                style={{ width: `${progressRatio}%` }}
              />
            </div>

            {/* Optional Compact Mobile Volume Drawer */}
            {showMobileVolume && (
              <div className="px-3.5 pt-2 pb-1 flex items-center gap-2 border-b border-white/10 md:hidden">
                <button
                  type="button"
                  onClick={() => setVolumeLevel(volume === 0 ? 0.85 : 0)}
                  className="text-zinc-300 hover:text-white p-1"
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                >
                  {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolumeLevel(Number(e.target.value))}
                  className="flex-1 h-1.5 bg-white/25 rounded-lg appearance-none cursor-pointer accent-[#C8F900]"
                />
                <span className="text-[10px] font-bold text-[#C8F900] tabular-nums w-8 text-right">
                  {Math.round(volume * 100)}%
                </span>
              </div>
            )}

            <div className="px-2.5 sm:px-3.5 py-2 flex items-center justify-between gap-1.5 sm:gap-2.5">
              {/* Cover Art & Metadata */}
              <button
                type="button"
                onClick={() => setPlayerMode('expanded')}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
              >
                {(currentTrack.coverUrl || currentTrack.originalCoverUrl) ? (
                  <SmartImage
                    src={currentTrack.coverUrl || currentTrack.originalCoverUrl}
                    mobileSrc={currentTrack.mobileThumbnailUrl}
                    fallbackSrc={currentTrack.originalCoverUrl || currentTrack.ogImageUrl}
                    variant="thumb"
                    alt={currentTrack.imageAlt || currentTrack.title}
                    priority
                    fallbackType="music"
                    className="w-11 h-11 rounded-2xl object-cover shrink-0 shadow-lg ring-1 ring-white/30"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-2xl bg-white/15 text-white flex items-center justify-center shrink-0 ring-1 ring-white/25">
                    {isPodcast ? <Mic className="w-5 h-5" /> : <Music className="w-5 h-5" />}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h4 className="font-bold text-xs sm:text-sm text-white truncate group-hover:text-[#C8F900] transition-colors">
                      {currentTrack.title}
                    </h4>
                    {isJinglePhase && (
                      <span className="px-1.5 py-0.5 rounded-md bg-purple-500/25 border border-purple-400/45 text-[9px] font-extrabold uppercase tracking-wider text-purple-200 shrink-0">
                        Jingle
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
                    <span className="truncate">
                      {isJinglePhase
                        ? `Playing Intro${activeJingleTitle ? `: ${activeJingleTitle}` : ''}`
                        : isPodcast
                          ? currentTrack.podcastTitle || currentTrack.artistName
                          : currentTrack.artistName}
                    </span>
                    {!isJinglePhase && isPodcast && (
                      <span className="text-[10px] font-semibold text-[#C8F900] hidden sm:inline shrink-0">· Podcast</span>
                    )}
                    {!isJinglePhase && hasJingleAttached && (
                      <span className="text-[10px] font-semibold text-[#E879F9] hidden sm:inline shrink-0">
                        · Zedvevo Mix
                      </span>
                    )}
                  </p>
                </div>
              </button>

              {/* Center Playback Controls */}
              <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
                {isPodcast ? (
                  <button
                    type="button"
                    onClick={() => skipSeconds(-15)}
                    aria-label="Rewind 15 seconds"
                    className="min-h-[40px] min-w-[36px] sm:min-w-[40px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={previousTrack}
                    aria-label="Previous track"
                    className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-10 h-10 rounded-full zed-btn-icon ring-2 ring-[#FACC15]/80 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current text-[#FDE047]" /> : <Play className="w-4 h-4 fill-current ml-0.5 text-[#FDE047]" />}
                </button>

                {isPodcast ? (
                  <button
                    type="button"
                    onClick={() => skipSeconds(15)}
                    aria-label="Forward 15 seconds"
                    className="min-h-[40px] min-w-[36px] sm:min-w-[40px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={nextTrack}
                    aria-label="Next track"
                    className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                )}
              </div>

              {/* Desktop Scrubber & Volume */}
              <div className="hidden md:flex items-center gap-2.5 w-60 lg:w-72">
                <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">{formatTime(currentTime)}</span>
                <input
                  type="range"
                  aria-label="Seek progress"
                  min={0}
                  max={effectiveDuration}
                  value={Math.min(currentTime, effectiveDuration)}
                  disabled={isJinglePhase}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#C8F900] disabled:opacity-60"
                />
                <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                  {formatTime(isJinglePhase ? duration : duration || currentTrack.durationSec)}
                </span>
              </div>

              <div className="hidden lg:flex items-center gap-1.5 w-24 shrink-0">
                <button
                  type="button"
                  onClick={() => setVolumeLevel(volume === 0 ? 0.85 : 0)}
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  className="text-zinc-300 hover:text-white p-1"
                >
                  {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolumeLevel(Number(e.target.value))}
                  className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#C8F900]"
                />
              </div>

              {/* Quick Actions (Volume on mobile, Download visible everywhere, Expand, Close) */}
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMobileVolume((prev) => !prev)}
                  aria-label="Toggle volume control"
                  className="md:hidden min-h-[38px] min-w-[34px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10"
                >
                  {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                {!isPodcast && currentTrack.downloadPermitted !== false && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    aria-label="Download song MP3"
                    title="Download with Zedvevo Jingle"
                    className="min-h-[38px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 hover:text-[#C8F900] relative"
                  >
                    <Download className="w-4 h-4" />
                    {typeof dlPct === 'number' && (
                      <span className="absolute -bottom-0.5 text-[9px] font-bold text-[#C8F900] tabular-nums">
                        {dlPct}%
                      </span>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleLike}
                  aria-label="Like"
                  className={`hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl hover:bg-white/10 ${
                    isLiked ? 'text-[#C8F900]' : 'text-zinc-300'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => setPlayerMode('expanded')}
                  aria-label="Expand player"
                  className="min-h-[38px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={closePlayer}
                  aria-label="Close music player"
                  title="Close player"
                  className="min-h-[38px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:bg-white/15 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Expanded Blue/Navy 3D Glass Player */}
      {playerMode === 'expanded' && (
        <div className="fixed inset-0 z-50 music-player-3d-expanded text-white flex flex-col justify-between p-4 sm:p-6 md:p-8 overflow-y-auto pb-safe">
          {/* Top Navigation Bar */}
          <div className="flex items-center justify-between max-w-5xl mx-auto w-full gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPlayerMode('mini')}
              aria-label="Minimize player"
              className="w-11 h-11 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronDown className="w-5 h-5" />
            </button>

            <div className="text-center min-w-0 px-2 flex-1">
              <span className="text-[11px] text-[#C8F900] font-bold uppercase tracking-wider block">
                {isJinglePhase
                  ? 'Zedvevo Jingle Intro'
                  : isPodcast
                    ? 'Podcast by Zedvevo'
                    : 'Now Playing'}
              </span>
              <h3 className="text-xs text-zinc-400 truncate">
                {isPodcast ? currentTrack.podcastTitle || 'Zedvevo Podcast' : currentTrack.album || 'Single Release'}
              </h3>
            </div>

            <button
              type="button"
              onClick={closePlayer}
              aria-label="Close player"
              className="w-11 h-11 rounded-2xl bg-white/10 hover:bg-rose-500/30 border border-white/15 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Center Stage: Cover Art + Right Drawer */}
          <div className="max-w-5xl mx-auto w-full grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-center my-4 sm:my-6">
            <div className="flex flex-col items-center">
              <div className="relative w-52 h-52 sm:w-64 sm:h-64 md:w-80 md:h-80 rounded-[30px] overflow-hidden shadow-[0_24px_60px_rgba(147,51,234,0.35)] ring-2 ring-white/20 bg-[#11111A]">
                <SmartImage
                  src={currentTrack.coverUrl || currentTrack.originalCoverUrl}
                  mobileSrc={currentTrack.mobileThumbnailUrl}
                  fallbackSrc={currentTrack.originalCoverUrl || currentTrack.ogImageUrl}
                  variant="square"
                  alt={currentTrack.imageAlt || currentTrack.title}
                  priority
                  fallbackType="music"
                  className="w-full h-full object-cover"
                />
                <AdSlot placement="music_player_art" variant="music_art" allowAnyActiveFallback />
              </div>

              <div className="text-center mt-4 sm:mt-5 w-full px-2">
                {isJinglePhase && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[11px] font-bold mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    Playing Zedvevo Jingle · {activeJingleTitle || 'Official Intro'} (Song starts next)
                  </div>
                )}
                <h2 className="font-display text-xl sm:text-2xl font-extrabold truncate">{currentTrack.title}</h2>
                <p className="text-sm text-zinc-300 mt-1 truncate">
                  {currentTrack.artistName}
                  {currentTrack.featuring ? ` ft. ${currentTrack.featuring}` : ''}
                </p>
                <p className="text-xs text-zinc-400 mt-1.5 flex items-center justify-center gap-2 flex-wrap">
                  <span>{currentTrack.genre}</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatViewsMetric(currentTrack.plays)}</span>
                  {formatReleasedAgo(currentTrack.createdAt, currentTrack.releaseDate) && (
                    <>
                      <span>·</span>
                      <span className="text-[#FDE047]/90 font-semibold">
                        {formatReleasedAgo(currentTrack.createdAt, currentTrack.releaseDate)}
                      </span>
                    </>
                  )}
                  {hasJingleAttached && !isJinglePhase && (
                    <span className="inline-flex items-center gap-1 text-[#C8F900] font-semibold">
                      · <Sparkles className="w-3 h-3" /> Zedvevo Branded Mix
                    </span>
                  )}
                </p>

                {playbackError && (
                  <div className="mt-3 max-w-md mx-auto rounded-2xl border border-amber-300/40 bg-amber-500/15 px-3.5 py-2.5 text-left text-xs text-amber-100 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <span className="flex-1">{playbackError}</span>
                    <button
                      type="button"
                      onClick={clearPlaybackError}
                      aria-label="Dismiss playback notice"
                      className="text-amber-200 hover:text-white shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Panel Switcher + Collapsible Lyrics / Queue / Related */}
            <div className="space-y-3 w-full">
              <div className="flex items-center justify-center md:justify-start gap-1 bg-white/10 border border-white/15 p-1 rounded-full w-fit mx-auto md:mx-0">
                <button
                  type="button"
                  onClick={() => setExpandedPanel('lyrics')}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors ${
                    expandedPanel === 'lyrics' ? 'zed-btn-icon text-white' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> {isPodcast ? 'Notes' : 'Lyrics'}
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedPanel('queue')}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors ${
                    expandedPanel === 'queue' ? 'zed-btn-icon text-white' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  <ListMusic className="w-3.5 h-3.5" /> Queue ({queue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedPanel('related')}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold flex items-center gap-1 transition-colors ${
                    expandedPanel === 'related' ? 'zed-btn-icon text-white' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" /> Related
                </button>
              </div>

              {expandedPanel === 'lyrics' && (
                <div className="music-player-3d-glass rounded-[22px] p-4 sm:p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#C8F900]">
                      {isPodcast ? 'Episode Notes & Host' : 'Lyrics & Release Credits'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setLyricsExpanded((prev) => !prev)}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-zinc-200 transition-colors"
                    >
                      {lyricsExpanded ? 'Collapse Lyrics' : 'Expand Lyrics'}
                    </button>
                  </div>
                  <p
                    className={`text-xs sm:text-sm text-zinc-200 whitespace-pre-line leading-relaxed ${
                      lyricsExpanded ? 'max-h-60 overflow-y-auto pr-1' : 'line-clamp-2'
                    }`}
                  >
                    {lyricsText}
                  </p>
                  {currentTrack.producer && (
                    <p className="text-[11px] text-zinc-400">Produced by {currentTrack.producer}</p>
                  )}
                </div>
              )}

              {expandedPanel === 'queue' && (
                <div className="music-player-3d-glass rounded-[22px] p-4 sm:p-5 max-h-72 overflow-y-auto space-y-2">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-bold text-[#C8F900]">Up Next ({queue.length})</h4>
                    {queue.length > 1 && (
                      <button
                        type="button"
                        onClick={clearQueue}
                        className="text-[11px] font-semibold text-zinc-400 hover:text-white"
                      >
                        Clear Queue
                      </button>
                    )}
                  </div>
                  {queue.map((qTrack) => (
                    <div
                      key={qTrack.id}
                      className={`flex items-center gap-2 p-2 rounded-2xl transition-colors ${
                        qTrack.id === currentTrack.id ? 'bg-[#C8F900]/15 border border-[#C8F900]/40' : 'hover:bg-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(qTrack, queue)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left"
                      >
                        <SmartImage
                          src={qTrack.coverUrl || qTrack.originalCoverUrl}
                          mobileSrc={qTrack.mobileThumbnailUrl}
                          fallbackSrc={qTrack.originalCoverUrl || qTrack.ogImageUrl}
                          variant="thumb"
                          alt={qTrack.imageAlt || qTrack.title}
                          fallbackType="music"
                          className="w-10 h-10 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{qTrack.title}</p>
                          <p className="text-[11px] text-zinc-400 truncate">{qTrack.artistName}</p>
                        </div>
                        <span className="text-[11px] text-zinc-400 tabular-nums">{qTrack.duration}</span>
                      </button>
                      {qTrack.id !== currentTrack.id && (
                        <button
                          type="button"
                          onClick={() => removeFromQueue(qTrack.id)}
                          aria-label="Remove from queue"
                          className="p-1.5 text-zinc-400 hover:text-white"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {expandedPanel === 'related' && (
                <div className="music-player-3d-glass rounded-[22px] p-4 sm:p-5 max-h-72 overflow-y-auto space-y-2">
                  <h4 className="text-xs font-bold text-[#C8F900] mb-2">
                    {isPodcast ? 'More Episodes' : 'Recommended Next'}
                  </h4>
                  {isPodcast ? (
                    relatedEpisodes.length === 0 ? (
                      <p className="text-xs text-zinc-400 py-6 text-center">No additional episodes yet.</p>
                    ) : (
                      relatedEpisodes.map((ep) => (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => playPodcastEpisode(ep, [ep, ...relatedEpisodes.filter((x) => x.id !== ep.id)])}
                          className="w-full text-left flex items-center gap-3 p-2 rounded-2xl hover:bg-white/10 transition-colors"
                        >
                          <SmartImage
                            src={ep.coverUrl}
                            alt={ep.title}
                            fallbackType="music"
                            className="w-10 h-10 rounded-xl object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate">{ep.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {ep.podcastTitle} · {ep.duration}
                            </p>
                          </div>
                          <Play className="w-4 h-4 text-[#C8F900] shrink-0" />
                        </button>
                      ))
                    )
                  ) : relatedTracks.length === 0 ? (
                    <p className="text-xs text-zinc-400 py-6 text-center">No related tracks in this genre yet.</p>
                  ) : (
                    relatedTracks.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => playTrack(rel, [rel, ...relatedTracks.filter((x) => x.id !== rel.id)])}
                        className="w-full text-left flex items-center gap-3 p-2 rounded-2xl hover:bg-white/10 transition-colors"
                      >
                        <SmartImage
                          src={rel.coverUrl || rel.originalCoverUrl}
                          mobileSrc={rel.mobileThumbnailUrl}
                          fallbackSrc={rel.originalCoverUrl || rel.ogImageUrl}
                          variant="thumb"
                          alt={rel.imageAlt || rel.title}
                          fallbackType="music"
                          className="w-10 h-10 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{rel.title}</p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {rel.artistName} · {rel.genre}
                          </p>
                        </div>
                        <Play className="w-4 h-4 text-[#C8F900] shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="max-w-3xl mx-auto w-full space-y-3.5 shrink-0 pb-2">
            {downloadMsg && (
              <div className="text-center text-xs font-semibold text-[#C8F900] bg-white/10 border border-white/15 rounded-xl py-2 px-4">
                {downloadMsg}
              </div>
            )}
            {typeof dlPct === 'number' && !isPodcast && (
              <div className="bg-white/10 border border-white/15 rounded-xl p-2.5">
                <div className="flex justify-between text-[11px] text-zinc-200 mb-1">
                  <span>Downloading Zedvevo Mix MP3...</span>
                  <span className="tabular-nums font-bold text-[#C8F900]">{dlPct}%</span>
                </div>
                <div className="w-full h-1.5 bg-white/20 rounded-full overflow-hidden">
                  <div className="h-full bg-[#C8F900] transition-all" style={{ width: `${dlPct}%` }} />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold">
                <span>{isJinglePhase ? 'Jingle Phase' : isPodcast ? 'Episode Progress' : 'Song Progress'}</span>
                {isJinglePhase && <span className="text-[#E879F9]">Full track starts automatically after intro</span>}
              </div>
              <input
                type="range"
                aria-label="Seek audio"
                min={0}
                max={effectiveDuration}
                value={Math.min(currentTime, effectiveDuration)}
                disabled={isJinglePhase}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#C8F900] disabled:opacity-60"
              />
              <div className="flex justify-between text-xs text-zinc-400 tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(isJinglePhase ? duration : duration || currentTrack.durationSec)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={isPodcast ? handleCycleSpeed : toggleShuffle}
                aria-label={isPodcast ? 'Playback speed' : 'Shuffle'}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full transition-colors ${
                  isPodcast
                    ? 'bg-white/15 text-white text-xs font-bold px-3 tabular-nums'
                    : shuffle
                      ? 'zed-btn-gold'
                      : 'text-zinc-400 hover:text-white'
                }`}
              >
                {isPodcast ? `${playbackRate}x` : <Shuffle className="w-4 h-4" />}
              </button>

              <div className="flex items-center gap-1.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleToggleLike}
                  aria-label="Like"
                  className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 ${
                    isLiked ? 'text-[#C8F900]' : 'text-white'
                  }`}
                >
                  <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => skipSeconds(-15)}
                  aria-label="Rewind 15 seconds"
                  title="-15s"
                  disabled={isJinglePhase}
                  className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white disabled:opacity-40"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={previousTrack}
                  aria-label="Previous"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-14 h-14 rounded-full zed-btn-icon ring-2 ring-[#FACC15]/85 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
                >
                  {isPlaying ? <Pause className="w-7 h-7 fill-current text-[#FDE047]" /> : <Play className="w-7 h-7 fill-current ml-0.5 text-[#FDE047]" />}
                </button>

                <button
                  type="button"
                  onClick={nextTrack}
                  aria-label="Next"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => skipSeconds(15)}
                  aria-label="Forward 15 seconds"
                  title="+15s"
                  disabled={isJinglePhase}
                  className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white disabled:opacity-40"
                >
                  <RotateCw className="w-4 h-4" />
                </button>

                {!isPodcast && currentTrack.downloadPermitted !== false ? (
                  <button
                    type="button"
                    onClick={handleDownload}
                    aria-label="Download MP3"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white hover:text-[#C8F900]"
                    title="Download with Zedvevo Jingle"
                  >
                    <Download className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    aria-label="Share"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white"
                    title="Share"
                  >
                    {shareCopied ? <Check className="w-5 h-5 text-[#C8F900]" /> : <Share2 className="w-5 h-5" />}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={toggleRepeat}
                aria-label="Repeat"
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full transition-colors ${
                  repeat ? 'zed-btn-gold' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Repeat className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between max-w-md mx-auto gap-3 pt-1">
              <div className="flex items-center gap-2.5 flex-1">
                <button
                  type="button"
                  onClick={() => setVolumeLevel(volume === 0 ? 0.85 : 0)}
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  className="text-zinc-400 hover:text-white"
                >
                  {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolumeLevel(Number(e.target.value))}
                  className="w-full max-w-[160px] h-1 bg-white/25 rounded-lg appearance-none cursor-pointer accent-[#C8F900]"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!isPodcast && (
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    className="text-xs font-semibold text-zinc-200 hover:text-[#C8F900] inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10"
                  >
                    {shareCopied ? <Check className="w-3.5 h-3.5 text-[#C8F900]" /> : <Share2 className="w-3.5 h-3.5" />}
                    {shareCopied ? 'Copied' : 'Share'}
                  </button>
                )}
                {!isPodcast && (
                  <button
                    type="button"
                    onClick={handleCycleSpeed}
                    className="text-xs font-bold text-zinc-200 bg-white/10 px-3 py-1.5 rounded-full tabular-nums"
                  >
                    {playbackRate}x
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
