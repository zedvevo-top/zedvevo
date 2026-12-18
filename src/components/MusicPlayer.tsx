import React, { useState } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  RotateCw,
  Volume2,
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

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export const MusicPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    togglePlay,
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
    recordTrackDownload,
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
    shareContent,
    playbackError,
    clearPlaybackError,
  } = useZedvevo();

  const [expandedPanel, setExpandedPanel] = useState<'lyrics' | 'queue' | 'related'>('lyrics');
  const [downloadMsg, setDownloadMsg] = useState('');
  const [shareCopied, setShareCopied] = useState(false);

  if (!currentTrack || playerMode === 'hidden') return null;

  const isPodcast = currentTrack.mediaKind === 'podcast_episode';
  const isLiked = isPodcast ? likedEpisodeIds.has(currentTrack.id) : likedTrackIds.has(currentTrack.id);
  const dlPct = downloadProgress[currentTrack.id];
  const isBranded = !isPodcast && Boolean(currentTrack.jingleApplied && currentTrack.brandedAudioUrl);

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

  const handleShare = async () => {
    try {
      await shareContent({
        type: 'song',
        id: currentTrack.id,
        slug: currentTrack.slug,
        title: `${currentTrack.title} — ${currentTrack.artistName}`,
        description: currentTrack.seoDescription || `Listen to ${currentTrack.title} by ${currentTrack.artistName} on Zedvevo`,
        imageUrl: currentTrack.coverUrl,
        ogImageUrl: currentTrack.ogImageUrl,
        imageAlt: currentTrack.imageAlt,
        authorName: currentTrack.artistName,
        targetUserId: currentTrack.artistId,
      });
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2200);
    } catch {
      // Ignore user cancel
    }
  };

  const handleDownload = async () => {
    if (isPodcast) return;
    setDownloadMsg('');
    try {
      await recordTrackDownload(currentTrack);
    } catch (err) {
      setDownloadMsg(err instanceof Error ? err.message : 'Download unavailable.');
      setTimeout(() => setDownloadMsg(''), 4000);
    }
  };

  return (
    <>
      {/* Persistent iOS Glass Mini Player */}
      {playerMode === 'mini' && (
        <div className="fixed bottom-[66px] lg:bottom-4 left-2 right-2 md:left-6 md:right-6 max-w-5xl mx-auto z-40 space-y-1.5">
          {playbackError && (
            <div className="glass-navy border border-amber-300/80 bg-amber-50/95 text-amber-950 rounded-2xl px-3.5 py-2 shadow-lg flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="truncate font-medium">{playbackError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="px-2 py-1 rounded-lg bg-[#071B3A] text-white font-semibold hover:bg-[#102D52]"
                  >
                    Next
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearPlaybackError}
                  aria-label="Dismiss playback error"
                  className="p-1 rounded-lg hover:bg-amber-200/60 text-amber-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          <AdSlot placement="music_player_art" variant="mini_music" allowAnyActiveFallback />
          <div className="glass-navy shadow-2xl rounded-[22px] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setPlayerMode('expanded')}
              className="flex items-center gap-3 min-w-0 flex-1 text-left"
            >
            {currentTrack.coverUrl ? (
              <SmartImage
                src={currentTrack.coverUrl}
                mobileSrc={currentTrack.mobileThumbnailUrl}
                variant="thumb"
                alt={currentTrack.imageAlt || currentTrack.title}
                priority
                fallbackType="music"
                className="w-11 h-11 rounded-2xl object-cover shrink-0 shadow-xs ring-1 ring-[#DCE6F2]"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[#EDF3FC] text-[#071B3A] flex items-center justify-center shrink-0">
                {isPodcast ? <Mic className="w-5 h-5" /> : <Music className="w-5 h-5" />}
              </div>
            )}
            <div className="min-w-0">
              <h4 className="font-bold text-xs md:text-sm text-[#071B3A] truncate">{currentTrack.title}</h4>
              <p className="text-[11px] text-[#5A6B82] truncate flex items-center gap-1.5">
                <span>{isPodcast ? currentTrack.podcastTitle || currentTrack.artistName : currentTrack.artistName}</span>
                {isPodcast && (
                  <span className="text-[10px] font-semibold text-[#236BCE] hidden sm:inline">· Podcast</span>
                )}
                {isBranded && (
                  <span className="text-[10px] font-semibold text-[#236BCE] hidden sm:inline">· Zedvevo Audio</span>
                )}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {isPodcast ? (
              <button
                type="button"
                onClick={() => skipSeconds(-15)}
                aria-label="Rewind 15 seconds"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#071B3A] hover:text-[#236BCE] transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={previousTrack}
                aria-label="Previous track"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#071B3A] hover:text-[#236BCE] transition-colors"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
            )}

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full bg-[#071B3A] text-white flex items-center justify-center shadow-md shadow-[#071B3A]/25 hover:bg-[#102D52] transition-colors"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>

            {isPodcast ? (
              <button
                type="button"
                onClick={() => skipSeconds(15)}
                aria-label="Forward 15 seconds"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#071B3A] hover:text-[#236BCE] transition-colors"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={nextTrack}
                aria-label="Next track"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#071B3A] hover:text-[#236BCE] transition-colors"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2.5 w-60">
            <span className="text-[11px] text-[#5A6B82] tabular-nums">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || currentTrack.durationSec || 100}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="w-full h-1.5 bg-[#DCE6F2] rounded-lg appearance-none cursor-pointer accent-[#236BCE]"
            />
            <span className="text-[11px] text-[#5A6B82] tabular-nums">
              {formatTime(duration || currentTrack.durationSec)}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isPodcast && (
              <button
                type="button"
                onClick={handleCycleSpeed}
                title="Playback speed"
                className="hidden sm:flex min-h-[36px] px-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-[11px] font-bold items-center justify-center tabular-nums"
              >
                {playbackRate}x
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleLike}
              aria-label="Like"
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#EDF3FC] ${
                isLiked ? 'text-[#236BCE]' : 'text-[#5A6B82]'
              }`}
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
            </button>
            {!isPodcast && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label="Download branded MP3"
                title="Download Zedvevo Branded MP3"
                className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A] relative"
              >
                <Download className="w-4 h-4" />
                {typeof dlPct === 'number' && (
                  <span className="absolute -bottom-1 text-[9px] font-bold text-[#236BCE] tabular-nums">{dlPct}%</span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPlayerMode('expanded')}
              aria-label="Expand player"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A]"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>
        </div>
        </div>
      )}

      {/* Full-Screen Expanded iOS Navy Player */}
      {playerMode === 'expanded' && (
        <div className="fixed inset-0 z-50 bg-gradient-to-b from-[#071B3A] via-[#102D52] to-[#040D1E] text-white flex flex-col justify-between p-5 md:p-10 overflow-y-auto">
          <div className="flex items-center justify-between max-w-5xl mx-auto w-full gap-2">
            <button
              type="button"
              onClick={() => setPlayerMode('mini')}
              aria-label="Minimize player"
              className="w-11 h-11 rounded-2xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronDown className="w-5 h-5" />
            </button>

            <div className="text-center min-w-0 px-2">
              <span className="text-[11px] text-[#8FB8FF] font-semibold block">
                {isPodcast ? 'Podcast by Zedvevo' : 'Now Playing'}
              </span>
              <h3 className="text-xs text-blue-100/80 truncate">
                {isPodcast ? currentTrack.podcastTitle || 'Zedvevo Podcast' : currentTrack.album || 'Single Release'}
              </h3>
            </div>

            <div className="flex items-center gap-1 bg-white/10 p-1 rounded-2xl shrink-0">
              <button
                type="button"
                onClick={() => setExpandedPanel('lyrics')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                  expandedPanel === 'lyrics' ? 'bg-[#236BCE] text-white' : 'text-blue-100/80 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> {isPodcast ? 'Notes' : 'Lyrics'}
              </button>
              <button
                type="button"
                onClick={() => setExpandedPanel('queue')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                  expandedPanel === 'queue' ? 'bg-[#236BCE] text-white' : 'text-blue-100/80 hover:text-white'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" /> Queue ({queue.length})
              </button>
              <button
                type="button"
                onClick={() => setExpandedPanel('related')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                  expandedPanel === 'related' ? 'bg-[#236BCE] text-white' : 'text-blue-100/80 hover:text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5" /> Related
              </button>
            </div>
          </div>

          <div className="max-w-5xl mx-auto w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-center my-6">
            <div className="flex flex-col items-center">
              <div className="relative w-60 h-60 md:w-80 md:h-80 rounded-[28px] overflow-hidden shadow-2xl ring-2 ring-white/20 bg-[#071B3A]">
                <SmartImage
                  src={currentTrack.coverUrl}
                  mobileSrc={currentTrack.mobileThumbnailUrl}
                  variant="square"
                  alt={currentTrack.imageAlt || currentTrack.title}
                  priority
                  fallbackType="music"
                  className="w-full h-full object-cover"
                />
                <AdSlot placement="music_player_art" variant="music_art" allowAnyActiveFallback />
              </div>
              <div className="text-center mt-5">
                <h2 className="font-display text-2xl font-extrabold">{currentTrack.title}</h2>
                <p className="text-sm text-blue-100 mt-1">
                  {currentTrack.artistName}
                  {currentTrack.featuring ? ` ft. ${currentTrack.featuring}` : ''}
                </p>
                <p className="text-xs text-blue-200/75 mt-2 flex items-center justify-center gap-2 flex-wrap">
                  <span>{currentTrack.genre}</span>
                  <span>·</span>
                  <span className="tabular-nums">{formatViewsMetric(currentTrack.plays)}</span>
                  {isBranded && (
                    <span className="inline-flex items-center gap-1 text-[#8FB8FF] font-semibold">
                      · <Sparkles className="w-3 h-3" /> Official Zedvevo Mix
                    </span>
                  )}
                </p>
                {playbackError && (
                  <div className="mt-4 max-w-md mx-auto rounded-2xl border border-amber-300/40 bg-amber-500/15 px-3.5 py-2.5 text-left text-xs text-amber-100 flex items-start gap-2">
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

            {expandedPanel === 'queue' && (
              <div className="bg-white/5 border border-white/10 rounded-[24px] p-5 h-80 overflow-y-auto space-y-2">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-[#8FB8FF]">Up Next ({queue.length})</h4>
                  {queue.length > 1 && (
                    <button
                      type="button"
                      onClick={clearQueue}
                      className="text-[11px] font-semibold text-blue-200 hover:text-white"
                    >
                      Clear Queue
                    </button>
                  )}
                </div>
                {queue.map((qTrack) => (
                  <div
                    key={qTrack.id}
                    className={`flex items-center gap-2 p-2 rounded-2xl transition-colors ${
                      qTrack.id === currentTrack.id ? 'bg-[#236BCE]/30 border border-[#236BCE]/50' : 'hover:bg-white/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => playTrack(qTrack, queue)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <SmartImage
                        src={qTrack.coverUrl}
                        mobileSrc={qTrack.mobileThumbnailUrl}
                        variant="thumb"
                        alt={qTrack.imageAlt || qTrack.title}
                        fallbackType="music"
                        className="w-10 h-10 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{qTrack.title}</p>
                        <p className="text-[11px] text-blue-200/75 truncate">{qTrack.artistName}</p>
                      </div>
                      <span className="text-[11px] text-blue-200/75 tabular-nums">{qTrack.duration}</span>
                    </button>
                    {qTrack.id !== currentTrack.id && (
                      <button
                        type="button"
                        onClick={() => removeFromQueue(qTrack.id)}
                        aria-label="Remove from queue"
                        className="p-1.5 text-blue-200/70 hover:text-white"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {expandedPanel === 'lyrics' && (
              <div className="bg-white/5 border border-white/10 rounded-[24px] p-6 h-80 overflow-y-auto flex flex-col justify-center text-center">
                <h4 className="text-xs font-bold text-[#8FB8FF] mb-3">
                  {isPodcast ? 'Episode Notes & Host' : 'Lyrics & Release Credits'}
                </h4>
                <p className="text-sm text-blue-50 whitespace-pre-line leading-relaxed">
                  {currentTrack.lyrics ||
                    currentTrack.description ||
                    (isPodcast ? 'No episode notes provided yet.' : 'No lyrics provided for this release yet.')}
                </p>
                {currentTrack.producer && (
                  <p className="text-xs text-blue-200/75 mt-4">Produced by {currentTrack.producer}</p>
                )}
              </div>
            )}

            {expandedPanel === 'related' && (
              <div className="bg-white/5 border border-white/10 rounded-[24px] p-5 h-80 overflow-y-auto space-y-2">
                <h4 className="text-xs font-bold text-[#8FB8FF] mb-3">
                  {isPodcast ? 'More Episodes' : 'Recommended Next'}
                </h4>
                {isPodcast ? (
                  relatedEpisodes.length === 0 ? (
                    <p className="text-xs text-blue-200/75 py-8 text-center">No additional episodes yet.</p>
                  ) : (
                    relatedEpisodes.map((ep) => (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => playPodcastEpisode(ep, [ep, ...relatedEpisodes.filter((x) => x.id !== ep.id)])}
                        className="w-full text-left flex items-center gap-3 p-2.5 rounded-2xl hover:bg-white/10 transition-colors"
                      >
                        <SmartImage
                          src={ep.coverUrl}
                          alt={ep.title}
                          fallbackType="music"
                          className="w-10 h-10 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold truncate">{ep.title}</p>
                          <p className="text-[11px] text-blue-200/75 truncate">
                            {ep.podcastTitle} · {ep.duration}
                          </p>
                        </div>
                        <Play className="w-4 h-4 text-[#8FB8FF] shrink-0" />
                      </button>
                    ))
                  )
                ) : relatedTracks.length === 0 ? (
                  <p className="text-xs text-blue-200/75 py-8 text-center">No related tracks in this genre yet.</p>
                ) : (
                  relatedTracks.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => playTrack(rel, [rel, ...relatedTracks.filter((x) => x.id !== rel.id)])}
                      className="w-full text-left flex items-center gap-3 p-2.5 rounded-2xl hover:bg-white/10 transition-colors"
                    >
                      <SmartImage
                        src={rel.coverUrl}
                        mobileSrc={rel.mobileThumbnailUrl}
                        variant="thumb"
                        alt={rel.imageAlt || rel.title}
                        fallbackType="music"
                        className="w-10 h-10 rounded-xl object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{rel.title}</p>
                        <p className="text-[11px] text-blue-200/75 truncate">
                          {rel.artistName} · {rel.genre}
                        </p>
                      </div>
                      <Play className="w-4 h-4 text-[#8FB8FF] shrink-0" />
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="max-w-3xl mx-auto w-full space-y-4">
            {downloadMsg && (
              <div className="text-center text-xs font-semibold text-blue-100 bg-white/10 border border-white/15 rounded-xl py-2 px-4">
                {downloadMsg}
              </div>
            )}
            {typeof dlPct === 'number' && !isPodcast && (
              <div className="bg-white/10 rounded-xl p-2.5">
                <div className="flex justify-between text-[11px] text-blue-100 mb-1">
                  <span>Downloading Zedvevo Branded MP3...</span>
                  <span className="tabular-nums font-bold">{dlPct}%</span>
                </div>
                <div className="w-full h-1.5 bg-white/20 rounded-full overflow-hidden">
                  <div className="h-full bg-[#236BCE] transition-all" style={{ width: `${dlPct}%` }} />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={duration || currentTrack.durationSec || 100}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#236BCE]"
              />
              <div className="flex justify-between text-xs text-blue-200/80 tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration || currentTrack.durationSec)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={isPodcast ? handleCycleSpeed : toggleShuffle}
                aria-label={isPodcast ? 'Playback speed' : 'Shuffle'}
                className={`p-2.5 rounded-full transition-colors ${
                  isPodcast
                    ? 'bg-white/15 text-white text-xs font-bold px-3 tabular-nums'
                    : shuffle
                    ? 'text-[#8FB8FF] bg-white/15'
                    : 'text-blue-200/70 hover:text-white'
                }`}
              >
                {isPodcast ? `${playbackRate}x` : <Shuffle className="w-4 h-4" />}
              </button>

              <div className="flex items-center gap-2 sm:gap-4">
                <button
                  type="button"
                  onClick={handleToggleLike}
                  aria-label="Like"
                  className={`p-2.5 rounded-full bg-white/10 hover:bg-white/20 ${isLiked ? 'text-[#8FB8FF]' : 'text-white'}`}
                >
                  <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => skipSeconds(-15)}
                  aria-label="Rewind 15 seconds"
                  title="-15s"
                  className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={previousTrack}
                  aria-label="Previous"
                  className="p-3 rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-14 h-14 rounded-full bg-[#236BCE] text-white flex items-center justify-center shadow-xl shadow-[#236BCE]/40 hover:scale-105 transition-transform"
                >
                  {isPlaying ? <Pause className="w-7 h-7 fill-current" /> : <Play className="w-7 h-7 fill-current ml-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={nextTrack}
                  aria-label="Next"
                  className="p-3 rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => skipSeconds(15)}
                  aria-label="Forward 15 seconds"
                  title="+15s"
                  className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <RotateCw className="w-4 h-4" />
                </button>

                {!isPodcast ? (
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
                    title="Download Branded MP3"
                  >
                    <Download className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
                    title="Share episode"
                  >
                    {shareCopied ? <Check className="w-5 h-5 text-[#8FB8FF]" /> : <Share2 className="w-5 h-5" />}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={toggleRepeat}
                aria-label="Repeat"
                className={`p-2.5 rounded-full transition-colors ${repeat ? 'text-[#8FB8FF] bg-white/15' : 'text-blue-200/70 hover:text-white'}`}
              >
                <Repeat className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between max-w-md mx-auto gap-3 pt-1">
              <div className="flex items-center gap-2.5">
                <Volume2 className="w-4 h-4 text-blue-200/75" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => setVolumeLevel(Number(e.target.value))}
                  className="w-32 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#236BCE]"
                />
              </div>
              <div className="flex items-center gap-2">
                {!isPodcast && (
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    className="text-xs font-semibold text-blue-100 hover:text-white inline-flex items-center gap-1"
                  >
                    {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                    {shareCopied ? 'Copied' : 'Share'}
                  </button>
                )}
                {!isPodcast && (
                  <button
                    type="button"
                    onClick={handleCycleSpeed}
                    className="text-xs font-bold text-blue-100 bg-white/10 px-2.5 py-1 rounded-lg tabular-nums"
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
