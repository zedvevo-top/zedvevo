import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Settings,
  PictureInPicture2,
  Captions,
  Check,
  ExternalLink,
  SkipForward,
  AlertCircle,
} from 'lucide-react';
import { SmartImage } from '../SmartImage';
import { UserVideoPreferences } from '../../types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId?: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number | undefined>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setPlaybackRate: (rate: number) => void;
  getAvailableQualityLevels?: () => string[];
  setPlaybackQuality?: (quality: string) => void;
  getDuration: () => number;
  getCurrentTime: () => number;
  loadModule?: (moduleName: string) => void;
  unloadModule?: (moduleName: string) => void;
  setOption?: (moduleName: string, option: string, value: unknown) => void;
  destroy: () => void;
}

let ytApiPromise: Promise<NonNullable<Window['YT']>> | null = null;

function loadYouTubeIframeApi(): Promise<NonNullable<Window['YT']>> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prevCallback) prevCallback();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => reject(new Error('Failed to load YouTube Player API'));
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const QUALITY_LABELS: Record<string, string> = {
  auto: 'Auto (HD)',
  highres: '4K / High',
  hd1080: '1080p HD',
  hd720: '720p HD',
  large: '480p',
  medium: '360p',
  small: '240p',
  tiny: '144p',
};

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export interface ZedvevoVideoPlayerProps {
  sourceType: 'youtube' | 'device';
  youtubeId?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  title: string;
  durationLabel?: string;
  brandName?: string;
  brandLogoUrl?: string;
  primaryColor?: string;
  accentColor?: string;
  preferences: UserVideoPreferences;
  defaultAutoplay: boolean;
  autoPlayOnOpen?: boolean;
  onUpdatePreferences: (updates: Partial<UserVideoPreferences>) => Promise<void>;
  onVideoStarted?: () => void;
  onVideoEnded?: () => void;
  hasNextVideo?: boolean;
  onNextVideo?: () => void;
}

export const ZedvevoVideoPlayer: React.FC<ZedvevoVideoPlayerProps> = ({
  sourceType,
  youtubeId,
  videoUrl,
  thumbnailUrl,
  title,
  durationLabel,
  brandName = 'Zedvevo',
  brandLogoUrl,
  primaryColor = '#071B3A',
  accentColor = '#236BCE',
  preferences,
  defaultAutoplay,
  autoPlayOnOpen = true,
  onUpdatePreferences,
  onVideoStarted,
  onVideoEnded,
  hasNextVideo,
  onNextVideo,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const ytHostRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const hideHudTimerRef = useRef<number | null>(null);
  const autoPlayFallbackTimerRef = useRef<number | null>(null);
  const startedLoggedRef = useRef(false);
  const autoMutedForPolicyRef = useRef(false);
  const playbackConfirmedRef = useRef(false);

  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(Boolean(preferences.muted));
  const [volume, setVolume] = useState(typeof preferences.volume === 'number' ? preferences.volume : 0.85);
  const [playbackRate, setPlaybackRate] = useState(preferences.playbackRate || 1);
  const [selectedQuality, setSelectedQuality] = useState(preferences.preferredQuality || 'auto');
  const [availableQualities, setAvailableQualities] = useState<string[]>(['auto', 'hd1080', 'hd720', 'large', 'medium']);
  const [captionsEnabled, setCaptionsEnabled] = useState(Boolean(preferences.captionsEnabled));
  const [autoplayEnabled, setAutoplayEnabled] = useState(
    typeof preferences.autoplay === 'boolean' ? preferences.autoplay : defaultAutoplay
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMiniTheater, setIsMiniTheater] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [ytReady, setYtReady] = useState(false);

  const effectiveEndedCallbackRef = useRef(onVideoEnded);
  effectiveEndedCallbackRef.current = onVideoEnded;

  const effectiveStartedCallbackRef = useRef(onVideoStarted);
  effectiveStartedCallbackRef.current = onVideoStarted;

  useEffect(() => {
    setAutoplayEnabled(typeof preferences.autoplay === 'boolean' ? preferences.autoplay : defaultAutoplay);
  }, [preferences.autoplay, defaultAutoplay]);

  const scheduleHideHud = useCallback(() => {
    if (hideHudTimerRef.current) {
      window.clearTimeout(hideHudTimerRef.current);
    }
    setHudVisible(true);
    if (isPlaying && !showSettings) {
      hideHudTimerRef.current = window.setTimeout(() => {
        setHudVisible(false);
      }, 2800);
    }
  }, [isPlaying, showSettings]);

  useEffect(() => {
    return () => {
      if (hideHudTimerRef.current) window.clearTimeout(hideHudTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const handleGlobalPauseVideo = () => {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // Ignore YT pause errors
        }
      }
      if (videoElRef.current && !videoElRef.current.paused) {
        videoElRef.current.pause();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('zedvevo:pause-video', handleGlobalPauseVideo);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('zedvevo:pause-video', handleGlobalPauseVideo);
    };
  }, []);

  // Reset per video change
  useEffect(() => {
    startedLoggedRef.current = false;
    playbackConfirmedRef.current = false;
    if (autoPlayFallbackTimerRef.current) {
      window.clearTimeout(autoPlayFallbackTimerRef.current);
      autoPlayFallbackTimerRef.current = null;
    }
    setHasStarted(Boolean(autoPlayOnOpen));
    setIsPlaying(false);
    setIsBuffering(Boolean(autoPlayOnOpen));
    setCurrentTime(0);
    setDuration(0);
    setEmbedError(null);
    setShowSettings(false);
    setHudVisible(true);
    setYtReady(false);
  }, [sourceType, youtubeId, videoUrl, autoPlayOnOpen]);

  // Official YouTube IFrame Player lifecycle
  useEffect(() => {
    if (sourceType !== 'youtube' || !youtubeId) return;
    let cancelled = false;
    let pollTimer: number | null = null;

    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // Ignore cleanup errors
      }
      ytPlayerRef.current = null;
    }

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !ytHostRef.current) return;
        ytHostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        ytHostRef.current.appendChild(mountNode);

        const player = new YT.Player(mountNode, {
          videoId: youtubeId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: autoPlayOnOpen ? 1 : 0,
            enablejsapi: 1,
            controls: 0,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            playsinline: 1,
            fs: 0,
            cc_load_policy: captionsEnabled ? 1 : 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              const p = ev.target;
              ytPlayerRef.current = p;
              setYtReady(true);
              try {
                p.setVolume(Math.round(volume * 100));
                if (isMuted) p.mute();
                else p.unMute();
                p.setPlaybackRate(playbackRate);
                const d = p.getDuration();
                if (d > 0) setDuration(d);
                const qLevels = p.getAvailableQualityLevels?.() || [];
                if (qLevels.length > 0) {
                  setAvailableQualities(['auto', ...qLevels.filter((q) => q !== 'auto')]);
                }
                if (autoPlayOnOpen) {
                  window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
                  setHasStarted(true);
                  setIsBuffering(true);
                  p.playVideo();
                  // Fallback: if browser blocks unmuted autoplay on direct link open, retry muted
                  autoPlayFallbackTimerRef.current = window.setTimeout(() => {
                    if (cancelled || playbackConfirmedRef.current) return;
                    try {
                      autoMutedForPolicyRef.current = true;
                      p.mute();
                      setIsMuted(true);
                      p.playVideo();
                    } catch {
                      // Ignore fallback failure
                    }
                  }, 1200);
                }
              } catch {
                // Ignore capability errors
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const p = ev.target;
              const state = ev.data;
              if (state === 1) {
                playbackConfirmedRef.current = true;
                if (autoPlayFallbackTimerRef.current) {
                  window.clearTimeout(autoPlayFallbackTimerRef.current);
                  autoPlayFallbackTimerRef.current = null;
                }
                window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
                setHasStarted(true);
                setIsPlaying(true);
                setIsBuffering(false);
                if (!startedLoggedRef.current) {
                  startedLoggedRef.current = true;
                  effectiveStartedCallbackRef.current?.();
                }
                try {
                  const d = p.getDuration();
                  if (d > 0) setDuration(d);
                  const qLevels = p.getAvailableQualityLevels?.() || [];
                  if (qLevels.length > 0) {
                    setAvailableQualities(['auto', ...qLevels.filter((q) => q !== 'auto')]);
                  }
                } catch {
                  // Ignore
                }
              } else if (state === 2) {
                setIsPlaying(false);
                setIsBuffering(false);
                setHudVisible(true);
              } else if (state === 3) {
                playbackConfirmedRef.current = true;
                if (autoPlayFallbackTimerRef.current) {
                  window.clearTimeout(autoPlayFallbackTimerRef.current);
                  autoPlayFallbackTimerRef.current = null;
                }
                setHasStarted(true);
                setIsBuffering(true);
              } else if (state === 0) {
                setIsPlaying(false);
                setIsBuffering(false);
                setHudVisible(true);
                effectiveEndedCallbackRef.current?.();
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              const code = ev.data;
              if (code === 101 || code === 150 || code === 100) {
                setEmbedError('The rights holder restricted embedded playback for this video.');
              } else {
                setEmbedError('Unable to initialize YouTube playback for this stream.');
              }
              setIsPlaying(false);
              setIsBuffering(false);
            },
          },
        });
        ytPlayerRef.current = player;

        pollTimer = window.setInterval(() => {
          const active = ytPlayerRef.current;
          if (!active) return;
          try {
            const t = active.getCurrentTime?.() || 0;
            const d = active.getDuration?.() || 0;
            if (Number.isFinite(t)) setCurrentTime(t);
            if (Number.isFinite(d) && d > 0) setDuration(d);
          } catch {
            // Ignore transient polling failures
          }
        }, 250);
      })
      .catch(() => {
        if (!cancelled) {
          setEmbedError('YouTube player script could not load.');
        }
      });

    return () => {
      cancelled = true;
      if (pollTimer) window.clearInterval(pollTimer);
      if (autoPlayFallbackTimerRef.current) {
        window.clearTimeout(autoPlayFallbackTimerRef.current);
        autoPlayFallbackTimerRef.current = null;
      }
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        ytPlayerRef.current = null;
      }
    };
  }, [sourceType, youtubeId, autoPlayOnOpen]);

  // Sync device HTML5 volume/speed
  useEffect(() => {
    if (sourceType === 'device' && videoElRef.current) {
      videoElRef.current.volume = volume;
      videoElRef.current.muted = isMuted;
      videoElRef.current.playbackRate = playbackRate;
    }
  }, [sourceType, volume, isMuted, playbackRate]);

  // Autoplay newly opened HTML5 device videos (with muted fallback if blocked by browser policy)
  useEffect(() => {
    if (sourceType !== 'device' || !videoUrl || !autoPlayOnOpen) return;
    const el = videoElRef.current;
    if (!el) return;
    window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
    el.play().catch(() => {
      autoMutedForPolicyRef.current = true;
      el.muted = true;
      setIsMuted(true);
      el.play().catch(() => {
        setIsBuffering(false);
      });
    });
  }, [sourceType, videoUrl, autoPlayOnOpen]);

  const togglePlayPause = () => {
    scheduleHideHud();
    if (sourceType === 'youtube') {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        if (isPlaying) {
          p.pauseVideo();
        } else {
          window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
          setHasStarted(true);
          p.playVideo();
        }
      } catch {
        // Ignore
      }
    } else if (videoElRef.current) {
      const el = videoElRef.current;
      if (el.paused) {
        window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
        setHasStarted(true);
        void el.play().catch(() => {});
      } else {
        el.pause();
      }
    }
  };

  const handleSeek = (nextTime: number) => {
    scheduleHideHud();
    setCurrentTime(nextTime);
    if (sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(nextTime, true);
      } catch {
        // Ignore
      }
    } else if (videoElRef.current) {
      videoElRef.current.currentTime = nextTime;
    }
  };

  const handleToggleMute = () => {
    scheduleHideHud();
    const nextMuted = !isMuted;
    autoMutedForPolicyRef.current = false;
    setIsMuted(nextMuted);
    if (sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        if (nextMuted) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // Ignore
      }
    } else if (videoElRef.current) {
      videoElRef.current.muted = nextMuted;
    }
    void onUpdatePreferences({ muted: nextMuted });
  };

  const handleVolumeChange = (nextVol: number) => {
    scheduleHideHud();
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    const shouldMute = clamped === 0;
    setIsMuted(shouldMute);
    if (sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(Math.round(clamped * 100));
        if (shouldMute) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // Ignore
      }
    } else if (videoElRef.current) {
      videoElRef.current.volume = clamped;
      videoElRef.current.muted = shouldMute;
    }
    void onUpdatePreferences({ volume: clamped, muted: shouldMute });
  };

  const handleChangeSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate(rate);
      } catch {
        // Ignore
      }
    } else if (videoElRef.current) {
      videoElRef.current.playbackRate = rate;
    }
    void onUpdatePreferences({ playbackRate: rate });
  };

  const handleChangeQuality = (quality: string) => {
    setSelectedQuality(quality);
    if (sourceType === 'youtube' && ytPlayerRef.current && ytPlayerRef.current.setPlaybackQuality) {
      try {
        ytPlayerRef.current.setPlaybackQuality(quality);
      } catch {
        // Ignore
      }
    }
    void onUpdatePreferences({ preferredQuality: quality });
  };

  const handleToggleCaptions = () => {
    const next = !captionsEnabled;
    setCaptionsEnabled(next);
    if (sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        if (next) {
          ytPlayerRef.current.loadModule?.('captions');
          ytPlayerRef.current.setOption?.('captions', 'reload', true);
        } else {
          ytPlayerRef.current.unloadModule?.('captions');
        }
      } catch {
        // Ignore if video lacks captions
      }
    } else if (videoElRef.current) {
      const tracks = videoElRef.current.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = next ? 'showing' : 'hidden';
      }
    }
    void onUpdatePreferences({ captionsEnabled: next });
  };

  const handleToggleAutoplay = () => {
    const next = !autoplayEnabled;
    setAutoplayEnabled(next);
    void onUpdatePreferences({ autoplay: next });
  };

  const handlePictureInPicture = async () => {
    if (sourceType === 'device' && videoElRef.current && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await videoElRef.current.requestPictureInPicture();
        }
        return;
      } catch {
        // Fallback to compact theater toggle
      }
    }
    setIsMiniTheater((prev) => !prev);
  };

  const handleToggleFullscreen = async () => {
    const wrapper = containerRef.current;
    if (!wrapper) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        try {
          (screen.orientation as { unlock?: () => void })?.unlock?.();
        } catch {
          // Ignore orientation unlock errors
        }
      } else {
        await wrapper.requestFullscreen();
        try {
          const orientation = screen.orientation as { lock?: (o: string) => Promise<void> };
          await orientation?.lock?.('landscape');
        } catch {
          // Desktop / unsupported orientation lock
        }
      }
    } catch {
      // Fallback for mobile Safari HTML5 video fullscreen
      const vid = videoElRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      if (vid?.webkitEnterFullscreen) {
        vid.webkitEnterFullscreen();
      }
    }
  };

  const progressPct = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.min(100, Math.max(0, (currentTime / duration) * 100));
  }, [currentTime, duration]);

  const qualityBadgeLabel = useMemo(() => {
    if (selectedQuality === 'hd1080' || selectedQuality === 'highres') return 'HD';
    if (selectedQuality === 'hd720') return 'HD';
    return 'HD';
  }, [selectedQuality]);

  return (
    <div
      ref={containerRef}
      data-zedvevo-video-player="true"
      onMouseMove={scheduleHideHud}
      onTouchStart={scheduleHideHud}
      className={`relative w-full overflow-hidden select-none transition-all duration-300 ${
        isFullscreen
          ? 'h-screen w-screen rounded-none bg-black'
          : isMiniTheater
            ? 'fixed bottom-20 right-4 z-40 w-[330px] sm:w-[400px] aspect-video rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.75)] border-2'
            : 'aspect-video rounded-[24px] sm:rounded-[28px] shadow-[0_24px_65px_-14px_rgba(12,56,128,0.65)] border'
      }`}
      style={{
        backgroundColor: '#020A17',
        borderColor: `${accentColor}66`,
      }}
    >
      {/* Underlying Real Playback Engine */}
      {sourceType === 'youtube' && youtubeId ? (
        <div
          ref={ytHostRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-label={title}
        />
      ) : sourceType === 'device' && videoUrl ? (
        <video
          ref={videoElRef}
          key={videoUrl}
          src={videoUrl}
          poster={thumbnailUrl}
          autoPlay={autoPlayOnOpen}
          playsInline
          preload="auto"
          onClick={togglePlayPause}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime || 0);
          }}
          onPlay={() => {
            window.dispatchEvent(new CustomEvent('zedvevo:pause-audio'));
            setHasStarted(true);
            setIsPlaying(true);
            setIsBuffering(false);
            if (!startedLoggedRef.current) {
              startedLoggedRef.current = true;
              effectiveStartedCallbackRef.current?.();
            }
          }}
          onPause={() => {
            setIsPlaying(false);
            setHudVisible(true);
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onEnded={() => {
            setIsPlaying(false);
            setHudVisible(true);
            effectiveEndedCallbackRef.current?.();
          }}
          onError={() => {
            setEmbedError('Unable to play this video file.');
            setIsPlaying(false);
          }}
          className="absolute inset-0 w-full h-full object-contain bg-black cursor-pointer"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-blue-200 text-xs">
          Video source unavailable
        </div>
      )}

      {/* Initial Poster Cover before first Play */}
      {!hasStarted && (
        <div className="absolute inset-0 z-10 cursor-pointer" onClick={togglePlayPause}>
          <SmartImage
            src={thumbnailUrl}
            alt={title}
            youtubeId={youtubeId}
            priority
            fallbackType="video"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#041126]/85 via-[#041126]/20 to-[#041126]/55" />
        </div>
      )}

      {/* Tap surface for YouTube container when started */}
      {sourceType === 'youtube' && hasStarted && !embedError && (
        <button
          type="button"
          aria-label={isPlaying ? 'Pause video' : 'Play video'}
          onClick={togglePlayPause}
          className="absolute inset-0 z-10 w-full h-full cursor-pointer bg-transparent focus:outline-none"
        />
      )}

      {/* Embed / Source Error State */}
      {embedError && (
        <div className="absolute inset-0 z-30 bg-[#041126]/92 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
          <AlertCircle className="w-9 h-9 text-[#4B92FF]" />
          <p className="text-sm font-bold text-white max-w-md">{embedError}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {youtubeId && (
              <a
                href={`https://www.youtube.com/watch?v=${youtubeId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-full bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open on YouTube
              </a>
            )}
            {hasNextVideo && onNextVideo && (
              <button
                type="button"
                onClick={onNextVideo}
                className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <SkipForward className="w-3.5 h-3.5" /> Next Video
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Glass HUD */}
      <div
        className={`absolute top-0 left-0 right-0 z-20 p-3 sm:p-4 flex items-center justify-between gap-2 transition-opacity duration-200 ${
          hudVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#041126]/75 backdrop-blur-md border border-white/15 shadow-lg text-xs font-bold text-white"
            style={{ backgroundColor: `${primaryColor}CC` }}
          >
            {brandLogoUrl && (
              <SmartImage
                src={brandLogoUrl}
                alt={brandName}
                fallbackType="banner"
                className="w-4 h-4 rounded-full object-cover"
              />
            )}
            {isPlaying && (
              <span
                className="w-2 h-2 rounded-full animate-pulse"
                style={{ backgroundColor: '#60A5FA' }}
              />
            )}
            <span>{isPlaying ? 'Now Playing' : isBuffering ? 'Buffering...' : 'Ready to Stream'}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {isMiniTheater && (
            <button
              type="button"
              onClick={() => setIsMiniTheater(false)}
              className="min-h-[38px] px-2.5 rounded-xl bg-[#041126]/80 backdrop-blur-md border border-white/15 text-white text-[11px] font-bold hover:bg-white/15"
            >
              Dock
            </button>
          )}
          <button
            type="button"
            aria-label="Toggle Captions"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleCaptions();
            }}
            className={`min-h-[38px] min-w-[38px] rounded-xl backdrop-blur-md border flex items-center justify-center transition-colors ${
              captionsEnabled
                ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                : 'bg-[#041126]/75 border-white/15 text-white/90 hover:bg-white/15'
            }`}
          >
            <Captions className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="Player Settings"
              onClick={(e) => {
                e.stopPropagation();
                setShowSettings((prev) => !prev);
                setHudVisible(true);
              }}
              className={`min-h-[38px] min-w-[38px] rounded-xl backdrop-blur-md border flex items-center justify-center transition-colors ${
                showSettings
                  ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                  : 'bg-[#041126]/75 border-white/15 text-white/90 hover:bg-white/15'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            {showSettings && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 mt-2 w-64 max-h-[260px] overflow-y-auto rounded-2xl bg-[#041126]/95 backdrop-blur-2xl border border-[#236BCE]/50 shadow-2xl p-3 space-y-3 text-white z-40"
              >
                <div>
                  <p className="text-[11px] font-bold text-blue-200/80 mb-1.5">Quality</p>
                  <div className="flex flex-wrap gap-1.5">
                    {availableQualities.slice(0, 5).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleChangeQuality(q)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          selectedQuality === q
                            ? 'bg-[#236BCE] text-white'
                            : 'bg-white/10 text-blue-100 hover:bg-white/20'
                        }`}
                      >
                        {QUALITY_LABELS[q] || q.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold text-blue-200/80 mb-1.5">Playback Speed</p>
                  <div className="flex flex-wrap gap-1">
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handleChangeSpeed(rate)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                          playbackRate === rate
                            ? 'bg-[#236BCE] text-white'
                            : 'bg-white/10 text-blue-100 hover:bg-white/20'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1 border-t border-white/10 pt-2">
                  <button
                    type="button"
                    onClick={handleToggleAutoplay}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/10 text-xs font-semibold"
                  >
                    <span>Autoplay Next</span>
                    <span className={`text-[11px] font-bold ${autoplayEnabled ? 'text-[#60A5FA]' : 'text-blue-200/60'}`}>
                      {autoplayEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCaptions}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/10 text-xs font-semibold"
                  >
                    <span>Subtitles / CC</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#60A5FA]">
                      {captionsEnabled ? <Check className="w-3 h-3" /> : null}
                      {captionsEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      void handlePictureInPicture();
                    }}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/10 text-xs font-semibold"
                  >
                    <span>Picture-in-Picture</span>
                    <PictureInPicture2 className="w-3.5 h-3.5 text-blue-200" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      void handleToggleFullscreen();
                    }}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/10 text-xs font-semibold"
                  >
                    <span>Fullscreen</span>
                    <Maximize className="w-3.5 h-3.5 text-blue-200" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label="Fullscreen"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleFullscreen();
            }}
            className="min-h-[38px] min-w-[38px] rounded-xl bg-[#041126]/75 backdrop-blur-md border border-white/15 text-white hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Center Play / Pause Button */}
      {(!hasStarted || !isPlaying) && !embedError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            disabled={sourceType === 'youtube' && !ytReady && hasStarted}
            onClick={(e) => {
              e.stopPropagation();
              togglePlayPause();
            }}
            className="pointer-events-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#071B3A]/75 hover:bg-[#236BCE] backdrop-blur-md border-2 border-white/75 text-white flex items-center justify-center shadow-[0_0_32px_rgba(35,107,206,0.65)] transition-all active:scale-95"
          >
            <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-1" />
          </button>
        </div>
      )}

      {/* Bottom Glass Controls Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute bottom-0 left-0 right-0 z-20 px-3 sm:px-4 pt-6 pb-2.5 sm:pb-3 bg-gradient-to-t from-[#020A17]/95 via-[#041126]/80 to-transparent transition-opacity duration-200 ${
          hudVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Timeline Scrubber */}
        <div className="relative flex items-center h-4 mb-1.5 group">
          <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-100"
              style={{
                width: `${progressPct}%`,
                background: `linear-gradient(90deg, ${accentColor}, #60A5FA)`,
                boxShadow: `0 0 12px ${accentColor}`,
              }}
            />
          </div>
          <div
            className="absolute w-3.5 h-3.5 rounded-full bg-white shadow-[0_0_10px_#60A5FA] pointer-events-none -translate-x-1/2"
            style={{ left: `${progressPct}%` }}
          />
          <input
            type="range"
            aria-label="Seek video timeline"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.5}
            value={Math.min(currentTime, duration > 0 ? duration : 100)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        {/* Bottom Action Row */}
        <div className="flex items-center justify-between gap-2 text-white">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              onClick={togglePlayPause}
              className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            {hasNextVideo && onNextVideo && (
              <button
                type="button"
                aria-label="Play Next Video"
                onClick={onNextVideo}
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-white/15 hidden sm:flex items-center justify-center transition-colors"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                onClick={handleToggleMute}
                className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors"
              >
                {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="hidden sm:block w-16 md:w-20 accent-[#4B92FF] cursor-pointer h-1"
              />
            </div>

            <span className="text-[11px] sm:text-xs font-mono font-medium text-blue-100 tabular-nums whitespace-nowrap">
              {formatSeconds(currentTime)} / {duration > 0 ? formatSeconds(duration) : durationLabel || '00:00'}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <span
              className="px-2 py-0.5 rounded-md text-[10px] font-extrabold tracking-wide text-white border border-white/20"
              style={{ backgroundColor: accentColor }}
            >
              {qualityBadgeLabel}
            </span>

            <button
              type="button"
              aria-label="Picture in Picture"
              onClick={() => void handlePictureInPicture()}
              className="min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label="Toggle Fullscreen"
              onClick={() => void handleToggleFullscreen()}
              className="min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
