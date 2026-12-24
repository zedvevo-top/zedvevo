import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Film,
  HardDrive,
  Link2,
  Loader2,
  Lock,
  Music2,
  Play,
  RotateCcw,
  Share2,
  Smartphone,
  AlertCircle,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { SmartImage } from '../SmartImage';
import { ZedvevoVideoPlayer } from '../video/ZedvevoVideoPlayer';
import {
  fetchDownloadJobStatus,
  formatBytes,
  isAndroidDevice,
  isIosDevice,
  logDownloadEvent,
  resolveVideoDownloadUrl,
  retryDownloadJob,
  startDownloadConversionJob,
  type ResolvedVideoDownloadPayload,
} from '../../services/downloadMetaService';
import {
  disarmDownloadPopunderScripts,
  preloadDownloadPopunderScripts,
  triggerAdsterraPopunderOnDownload,
} from '../../utils/adsterraPopunder';
import { isAndroidWebView } from '../../utils/appCreatorBridge';
import { isZedvevoHostedMediaUrl } from '../../utils/mediaMetadata';
import type { DownloadJobInfo, MediaQualityOption } from '../../types';

interface VideoDownloadViewProps {
  initialUrl?: string;
  initialVideoId?: string;
  onBack: () => void;
  onWatchInPlayer?: (params: { videoId?: string; youtubeId?: string; title?: string; artistName?: string; thumbnailUrl?: string }) => void;
}

function extractClientYouTubeId(input: string): string | null {
  const clean = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const VideoDownloadView: React.FC<VideoDownloadViewProps> = ({
  initialUrl = '',
  initialVideoId = '',
  onBack,
  onWatchInPlayer,
}) => {
  const {
    videos,
    youtubeDiscoverVideos,
    adminSettings,
    advertisements,
    userVideoPreferences,
    updateUserVideoPreferences,
    recordCompletedDownloadMetadata,
    openFacebookShare,
    buildPublicShareLink,
  } = useZedvevo();

  const readParamsFromLocation = useCallback(() => {
    if (typeof window === 'undefined') {
      return { url: initialUrl, id: initialVideoId, titleHint: '', artistHint: '', thumbHint: '' };
    }
    const qs = new URLSearchParams(window.location.search);
    return {
      url: (qs.get('url') || initialUrl || '').trim(),
      id: (qs.get('id') || initialVideoId || '').trim(),
      titleHint: (qs.get('title') || '').trim(),
      artistHint: (qs.get('artist') || '').trim(),
      thumbHint: (qs.get('thumb') || '').trim(),
    };
  }, [initialUrl, initialVideoId]);

  const bootParams = useMemo(() => readParamsFromLocation(), [readParamsFromLocation]);

  const [urlInput, setUrlInput] = useState<string>(bootParams.url);
  const [targetId, setTargetId] = useState<string>(bootParams.id);
  const [resolving, setResolving] = useState<boolean>(Boolean(bootParams.url || bootParams.id));
  const [resolved, setResolved] = useState<ResolvedVideoDownloadPayload | null>(null);
  const [resolveError, setResolveError] = useState<string>('');

  const [selectedMp4QualityId, setSelectedMp4QualityId] = useState<string>('');
  const [selectedMp3QualityId, setSelectedMp3QualityId] = useState<string>('');

  const [activeFormatJob, setActiveFormatJob] = useState<'mp4' | 'mp3' | null>(null);
  const [job, setJob] = useState<DownloadJobInfo | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);
  const [savingToDevice, setSavingToDevice] = useState<boolean>(false);
  const [savedBlob, setSavedBlob] = useState<{ blob: Blob; filename: string; mime: string } | null>(null);
  const [doneMessage, setDoneMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [showLivePreview, setShowLivePreview] = useState<boolean>(true);

  const pollRef = useRef<number | null>(null);
  const ios = useMemo(() => isIosDevice(), []);
  const android = useMemo(() => isAndroidDevice(), []);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
      disarmDownloadPopunderScripts();
    };
  }, [stopPolling]);

  // Keep URL parameters synced automatically if user navigates to another video download link
  useEffect(() => {
    const syncFromUrl = () => {
      const next = readParamsFromLocation();
      if (next.url && next.url !== urlInput) setUrlInput(next.url);
      if (next.id && next.id !== targetId) setTargetId(next.id);
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [readParamsFromLocation, initialUrl, initialVideoId]);

  const runResolve = useCallback(
    async (rawUrl: string, rawId?: string) => {
      const trimmedUrl = rawUrl.trim();
      const trimmedId = (rawId || '').trim();
      if (!trimmedUrl && !trimmedId) {
        setResolved(null);
        setResolveError('');
        setResolving(false);
        return;
      }

      stopPolling();
      setJob(null);
      setActiveFormatJob(null);
      setDownloadPct(0);
      setSavingToDevice(false);
      setSavedBlob(null);
      setDoneMessage('');
      setErrorMessage('');
      setResolveError('');
      setResolving(true);

      try {
        const res = await resolveVideoDownloadUrl({ url: trimmedUrl, id: trimmedId });
        setResolved(res);
        if (!res.recognized) {
          setResolveError(res.error || 'Could not recognize a valid YouTube or Zedvevo video URL.');
        } else if (res.authorized && res.probe?.qualities?.length) {
          const mp4List = res.probe.qualities.filter((q) => q.format === 'mp4');
          const mp3List = res.probe.qualities.filter((q) => q.format === 'mp3');
          setSelectedMp4QualityId((mp4List.find((q) => q.recommended) || mp4List[0])?.id || '');
          setSelectedMp3QualityId((mp3List.find((q) => q.recommended) || mp3List[0])?.id || '');
        }
      } catch (err) {
        setResolved(null);
        setResolveError(err instanceof Error ? err.message : 'Unable to process video URL.');
      } finally {
        setResolving(false);
      }
    },
    [stopPolling]
  );

  // Automatic processing when URL parameter or targetId is passed
  useEffect(() => {
    const initialTarget = (urlInput || '').trim();
    const idTarget = (targetId || '').trim();
    if (!initialTarget && !idTarget) {
      setResolving(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runResolve(initialTarget, idTarget);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [urlInput, targetId, runResolve]);

  // Fast client-side fallback recognition from loaded Zedvevo catalog while server resolves
  const localMatchedCatalog = useMemo(() => {
    const ytId = extractClientYouTubeId(urlInput);
    const cleanId = targetId.replace(/^yt_/, '').trim();
    const zedMatch = videos.find(
      (v) =>
        (cleanId && (v.id === cleanId || v.slug === cleanId)) ||
        (ytId && v.youtubeId === ytId) ||
        (isZedvevoHostedMediaUrl(urlInput.trim()) &&
          (v.allowedDownloadUrl === urlInput.trim() || v.videoUrl === urlInput.trim()))
    );
    if (zedMatch) {
      return {
        id: zedMatch.id,
        title: zedMatch.title,
        artistName: zedMatch.artistName || zedMatch.channelName || 'Zedvevo Creator',
        thumbnailUrl: zedMatch.thumbnailUrl,
        duration: zedMatch.duration || '',
        description: zedMatch.description || '',
        youtubeId: zedMatch.youtubeId,
        sourceType: zedMatch.sourceType,
        videoUrl: zedMatch.allowedDownloadUrl || zedMatch.videoUrl,
        downloadPermitted: zedMatch.downloadPermitted,
      };
    }
    if (ytId) {
      const ytDiscoverMatch = youtubeDiscoverVideos.find((v) => v.youtubeId === ytId);
      if (ytDiscoverMatch) {
        return {
          id: `yt_${ytDiscoverMatch.youtubeId}`,
          title: ytDiscoverMatch.title,
          artistName: ytDiscoverMatch.channelTitle || 'Zedvevo Videos',
          thumbnailUrl: ytDiscoverMatch.thumbnailUrl,
          duration: ytDiscoverMatch.duration || '',
          description: ytDiscoverMatch.description || '',
          youtubeId: ytDiscoverMatch.youtubeId,
          sourceType: 'youtube' as const,
          videoUrl: undefined,
          downloadPermitted: false,
        };
      }
      return {
        id: `yt_${ytId}`,
        title: bootParams.titleHint || `YouTube Video (${ytId})`,
        artistName: bootParams.artistHint || 'Zedvevo Video',
        thumbnailUrl: bootParams.thumbHint || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        duration: '',
        description: '',
        youtubeId: ytId,
        sourceType: 'youtube' as const,
        videoUrl: undefined,
        downloadPermitted: false,
      };
    }
    return null;
  }, [urlInput, targetId, videos, youtubeDiscoverVideos, bootParams]);

  const activeVideoMeta = resolved?.video || localMatchedCatalog;

  // Arm download-action Adsterra pop-under scripts strictly while a video is open on the Video Download page
  useEffect(() => {
    if (activeVideoMeta && activeVideoMeta.downloadPermitted !== false) {
      preloadDownloadPopunderScripts({
        adsterraConfig: adminSettings.adsterraConfig,
        adNetworksConfig: adminSettings.adNetworksConfig,
        legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
        advertisements,
      });
    } else {
      disarmDownloadPopunderScripts();
    }
  }, [activeVideoMeta, adminSettings, advertisements]);

  const mp4Qualities: MediaQualityOption[] = useMemo(
    () => (resolved?.probe?.qualities || []).filter((q) => q.format === 'mp4'),
    [resolved?.probe?.qualities]
  );
  const mp3Qualities: MediaQualityOption[] = useMemo(
    () => (resolved?.probe?.qualities || []).filter((q) => q.format === 'mp3'),
    [resolved?.probe?.qualities]
  );

  const activeMp4Quality =
    mp4Qualities.find((q) => q.id === selectedMp4QualityId) || mp4Qualities[0] || null;
  const activeMp3Quality =
    mp3Qualities.find((q) => q.id === selectedMp3QualityId) || mp3Qualities[0] || null;

  const canDownloadAuthorized = Boolean(
    resolved?.authorized &&
      resolved.video?.resolvedFileUrl &&
      adminSettings.playerDefaultDownloadsEnabled !== false &&
      adminSettings.defaultDownloadsEnabled !== false
  );

  const isBusy =
    savingToDevice || job?.status === 'queued' || job?.status === 'processing';

  const triggerDeviceDownload = async (finishedJob: DownloadJobInfo) => {
    if (!finishedJob.downloadUrl || !activeVideoMeta) {
      setErrorMessage('Converted file is not ready yet. Please try again.');
      return;
    }
    setSavingToDevice(true);
    setDownloadPct(5);
    setErrorMessage('');
    try {
      if (isAndroidWebView() && finishedJob.downloadUrl.startsWith('/')) {
        const filename =
          finishedJob.outputFilename ||
          `${activeVideoMeta.artistName} - ${activeVideoMeta.title}.${finishedJob.format === 'mp4' ? 'mp4' : 'mp3'}`;
        const a = document.createElement('a');
        a.href = finishedJob.downloadUrl;
        a.download = filename;
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setDownloadPct(100);
        void recordCompletedDownloadMetadata({
          mediaId: activeVideoMeta.id,
          mediaType: 'video',
          title: activeVideoMeta.title,
          artistName: activeVideoMeta.artistName,
          audioUrl: resolved?.video?.resolvedFileUrl || '',
          format: finishedJob.format,
          fileSize: finishedJob.outputSizeBytes || 0,
          quality: finishedJob.qualityLabel,
          jobId: finishedJob.id,
          expiresAt: finishedJob.expiresAt,
        });
        void logDownloadEvent({
          eventType: 'download_completed',
          mediaId: activeVideoMeta.id,
          mediaTitle: activeVideoMeta.title,
          format: finishedJob.format,
          detail: `${finishedJob.qualityLabel} · Android App WebView`,
        });
        setDoneMessage(`Download Started — "${filename}" sent to your phone Downloads.`);
        return;
      }
      const response = await fetch(finishedJob.downloadUrl);
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to stream converted media file.');
      }
      const totalBytes = Number(response.headers.get('content-length') || finishedJob.outputSizeBytes || 0);
      const mime =
        finishedJob.outputMimeType ||
        response.headers.get('content-type') ||
        (finishedJob.format === 'mp4' ? 'video/mp4' : 'audio/mpeg');
      const filename =
        finishedJob.outputFilename ||
        `${activeVideoMeta.artistName} - ${activeVideoMeta.title}.${finishedJob.format === 'mp4' ? 'mp4' : 'mp3'}`;

      let blob: Blob;
      if (response.body && totalBytes > 0) {
        const reader = response.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            setDownloadPct(Math.min(99, Math.max(8, Math.round((received / totalBytes) * 100))));
          }
        }
        blob = new Blob(chunks, { type: mime });
      } else {
        setDownloadPct(60);
        blob = await response.blob();
      }

      if (blob.size < 128) {
        throw new Error('The generated file was empty or incomplete. Please retry.');
      }

      setDownloadPct(100);
      setSavedBlob({ blob, filename, mime });

      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);

      void recordCompletedDownloadMetadata({
        mediaId: activeVideoMeta.id,
        mediaType: 'video',
        title: activeVideoMeta.title,
        artistName: activeVideoMeta.artistName,
        audioUrl: resolved?.video?.resolvedFileUrl || '',
        format: finishedJob.format,
        fileSize: finishedJob.outputSizeBytes || blob.size,
        quality: finishedJob.qualityLabel,
        jobId: finishedJob.id,
        expiresAt: finishedJob.expiresAt,
      });

      void logDownloadEvent({
        eventType: 'download_completed',
        mediaId: activeVideoMeta.id,
        mediaTitle: activeVideoMeta.title,
        format: finishedJob.format,
        detail: `${finishedJob.qualityLabel} · ${formatBytes(blob.size)}`,
      });

      setDoneMessage(
        ios
          ? `Download Complete — "${filename}" (${formatBytes(blob.size)}). Tap "Save to Files / Share Sheet" below if Safari did not prompt automatically.`
          : android
            ? `Download Complete — "${filename}" (${formatBytes(blob.size)}) saved to your device Downloads.`
            : `Download Complete — "${filename}" (${formatBytes(blob.size)}) saved to your computer.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save file to device.';
      void logDownloadEvent({
        eventType: 'download_failed',
        mediaId: activeVideoMeta?.id,
        mediaTitle: activeVideoMeta?.title,
        format: finishedJob.format,
        detail: msg,
      });
      setErrorMessage(msg);
    } finally {
      setSavingToDevice(false);
    }
  };

  const watchJobUntilDone = (initialJob: DownloadJobInfo) => {
    stopPolling();
    setJob(initialJob);
    if (initialJob.status === 'completed' && initialJob.downloadUrl) {
      void triggerDeviceDownload(initialJob);
      return;
    }
    if (initialJob.status === 'failed') {
      setErrorMessage(initialJob.errorMessage || 'FFmpeg media processing failed.');
      return;
    }
    pollRef.current = window.setInterval(() => {
      void fetchDownloadJobStatus(initialJob.id)
        .then((latest) => {
          setJob(latest);
          if (latest.status === 'completed' && latest.downloadUrl) {
            stopPolling();
            void triggerDeviceDownload(latest);
          } else if (latest.status === 'failed') {
            stopPolling();
            setErrorMessage(latest.errorMessage || 'FFmpeg media processing failed.');
          }
        })
        .catch(() => {
          // Keep polling on transient connection drop
        });
    }, 800);
  };

  const handleDownloadFormat = async (format: 'mp4' | 'mp3') => {
    if (!canDownloadAuthorized || !resolved?.video?.resolvedFileUrl || !activeVideoMeta || isBusy) {
      return;
    }
    const chosenQuality = format === 'mp4' ? activeMp4Quality : activeMp3Quality;
    if (!chosenQuality) {
      setErrorMessage(
        format === 'mp3'
          ? 'MP3 audio extraction is unavailable for this video.'
          : 'MP4 video format is unavailable for this video.'
      );
      return;
    }

    setActiveFormatJob(format);
    setErrorMessage('');
    setDoneMessage('');
    setSavedBlob(null);
    setDownloadPct(0);

    // Pop-under runs only from this genuine user Download click without blocking conversion/download
    triggerAdsterraPopunderOnDownload({
      mediaType: 'video',
      adsterraConfig: adminSettings.adsterraConfig,
      adNetworksConfig: adminSettings.adNetworksConfig,
      legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
      advertisements,
      mediaId: activeVideoMeta.id,
      mediaTitle: activeVideoMeta.title,
      format,
      logFn: (evt) => {
        void logDownloadEvent(evt);
      },
    });

    try {
      const created = await startDownloadConversionJob({
        mediaId: activeVideoMeta.id,
        mediaType: resolved.probe?.mediaKind === 'audio' ? 'song' : 'video',
        title: activeVideoMeta.title,
        artistName: activeVideoMeta.artistName,
        albumArtist: activeVideoMeta.artistName,
        fileUrl: resolved.video.resolvedFileUrl,
        coverUrl: activeVideoMeta.thumbnailUrl || '',
        album: resolved.license || 'Zedvevo Video',
        format: chosenQuality.format,
        qualityId: chosenQuality.id,
        bitrateKbps: chosenQuality.bitrateKbps,
        height: chosenQuality.height,
      });
      watchJobUntilDone(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Unable to start ${format.toUpperCase()} download.`;
      void logDownloadEvent({
        eventType: 'download_failed',
        mediaId: activeVideoMeta.id,
        mediaTitle: activeVideoMeta.title,
        format,
        detail: msg,
      });
      setErrorMessage(msg);
    }
  };

  const handleRetry = async () => {
    if (!job) return;
    setErrorMessage('');
    setDoneMessage('');
    try {
      const retried = await retryDownloadJob(job.id);
      watchJobUntilDone(retried);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const handleIosShareOrSave = async () => {
    if (!savedBlob || !activeVideoMeta) return;
    try {
      const file = new File([savedBlob.blob], savedBlob.filename, { type: savedBlob.mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: activeVideoMeta.title,
          text: `${activeVideoMeta.title} — ${activeVideoMeta.artistName} (Zedvevo)`,
        });
        return;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    }
    if (job?.downloadUrl) {
      const a = document.createElement('a');
      a.href = job.downloadUrl;
      a.download = savedBlob.filename;
      a.target = '_blank';
      a.rel = 'noopener';
      a.click();
    }
  };

  const handleUrlInputChange = (val: string) => {
    setUrlInput(val);
    setTargetId('');
    if (typeof window !== 'undefined') {
      const next = new URLSearchParams(window.location.search);
      next.set('tab', 'video_download');
      if (val.trim()) next.set('url', val.trim());
      else next.delete('url');
      next.delete('id');
      window.history.replaceState(null, '', `/?${next.toString()}`);
    }
  };

  const primaryPlayerColor = adminSettings.playerPrimaryColor || '#071B3A';
  const accentPlayerColor = adminSettings.playerAccentColor || '#236BCE';

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-5 py-5 sm:py-7 space-y-6 pb-36">
      {/* Top Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-md transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to Zedvevo</span>
        </button>

        <div className="text-right">
          <h1 className="font-display text-lg sm:text-2xl font-extrabold text-[#071B3A]">
            Zedvevo Video Downloader
          </h1>
          <p className="text-xs text-[#5A6B82]">
            Automatic video detection · MP4 video &amp; FFmpeg MP3 audio extraction
          </p>
        </div>
      </div>

      {/* Automatic URL Field Card */}
      <section className="rounded-[26px] bg-[#071B3A] text-white border border-[#236BCE]/45 shadow-[0_24px_60px_-18px_rgba(4,17,38,0.7)] p-4 sm:p-6 space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="zedvevo-video-download-url"
            className="text-xs font-bold uppercase tracking-wider text-[#93C5FD] flex items-center gap-1.5"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Selected Video URL (Auto-filled)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="zedvevo-video-download-url"
              type="url"
              value={urlInput}
              onChange={(e) => handleUrlInputChange(e.target.value)}
              placeholder="Select Download on any Zedvevo video or enter a YouTube video link..."
              className="flex-1 min-h-[46px] rounded-2xl bg-[#041126] border border-[#236BCE]/50 px-4 py-2.5 text-xs sm:text-sm font-medium text-white placeholder:text-blue-200/45 focus:outline-none focus:border-[#60A5FA]"
            />
            <button
              type="button"
              disabled={resolving || (!urlInput.trim() && !targetId.trim())}
              onClick={() => void runResolve(urlInput, targetId)}
              className="min-h-[46px] px-5 rounded-2xl bg-[#236BCE] hover:bg-[#3B82F6] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              {resolving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <span>Detect Options</span>
              )}
            </button>
          </div>
        </div>

        {resolving && (
          <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center gap-3 text-xs text-blue-100">
            <Loader2 className="w-5 h-5 animate-spin text-[#60A5FA] shrink-0" />
            <span>Automatically recognizing video link, thumbnail, and authorized download formats...</span>
          </div>
        )}

        {!resolving && resolveError && (
          <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/35 flex items-start gap-2.5 text-xs text-rose-100">
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{resolveError}</span>
          </div>
        )}

        {!urlInput.trim() && !targetId.trim() && !resolving && (
          <div className="p-5 rounded-2xl bg-white/[0.05] border border-white/10 text-center space-y-2">
            <p className="text-sm font-bold text-white">No Video Selected Yet</p>
            <p className="text-xs text-blue-100/75 max-w-lg mx-auto">
              Click Download on any video in Zedvevo Videos to pass its URL automatically into this page.
            </p>
          </div>
        )}
      </section>

      {/* Recognized Video Card, Preview, and Download Actions */}
      {activeVideoMeta && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Column: Thumbnail & Embedded Video Preview */}
          <div className="lg:col-span-7 ios-card p-4 sm:p-5 bg-white border border-[#DCE6F2] flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#071B3A] uppercase tracking-wider">
                  Video Preview &amp; Thumbnail
                </span>
                <button
                  type="button"
                  onClick={() => setShowLivePreview((prev) => !prev)}
                  className="px-3 py-1.5 rounded-xl bg-[#EDF3FC] hover:bg-[#DCE8FA] text-[#1D5EC2] text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  {showLivePreview ? 'Show Thumbnail' : 'Play Video Preview'}
                </button>
              </div>

              {showLivePreview && (activeVideoMeta.youtubeId || resolved?.video?.resolvedFileUrl || activeVideoMeta.videoUrl) ? (
                <ZedvevoVideoPlayer
                  sourceType={
                    resolved?.video?.resolvedFileUrl || activeVideoMeta.sourceType === 'device'
                      ? 'device'
                      : 'youtube'
                  }
                  youtubeId={activeVideoMeta.youtubeId}
                  videoUrl={resolved?.video?.resolvedFileUrl || activeVideoMeta.videoUrl}
                  thumbnailUrl={activeVideoMeta.thumbnailUrl}
                  title={activeVideoMeta.title}
                  durationLabel={activeVideoMeta.duration || resolved?.probe?.durationFormatted}
                  brandName={adminSettings.playerBrandName || adminSettings.appName || 'Zedvevo'}
                  brandLogoUrl={adminSettings.playerLogoUrl || adminSettings.logoUrl}
                  primaryColor={primaryPlayerColor}
                  accentColor={accentPlayerColor}
                  preferences={userVideoPreferences}
                  defaultAutoplay={false}
                  onUpdatePreferences={updateUserVideoPreferences}
                />
              ) : (
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-[#041126]">
                  <SmartImage
                    src={activeVideoMeta.thumbnailUrl}
                    youtubeId={activeVideoMeta.youtubeId}
                    alt={activeVideoMeta.title}
                    fallbackType="video"
                    className="w-full h-full object-cover"
                  />
                  {(activeVideoMeta.duration || resolved?.probe?.durationFormatted) && (
                    <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-[#071B3A]/90 text-white text-xs font-bold tabular-nums">
                      {activeVideoMeta.duration || resolved?.probe?.durationFormatted}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#E6EEF8] space-y-1.5">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#071B3A] leading-snug">
                {activeVideoMeta.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6B82] tabular-nums">
                <span className="font-semibold text-[#1D5EC2]">{activeVideoMeta.artistName}</span>
                {(activeVideoMeta.duration || resolved?.probe?.durationFormatted) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeVideoMeta.duration || resolved?.probe?.durationFormatted}</span>
                  </>
                )}
                {resolved?.probe?.sizeBytes ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(resolved.probe.sizeBytes)}</span>
                  </>
                ) : null}
                {resolved?.probe?.width && resolved?.probe?.height ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {resolved.probe.width}×{resolved.probe.height}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {/* Right Column: MP4 & MP3 Download Controls + Live Progress */}
          <div className="lg:col-span-5 ios-card p-4 sm:p-5 bg-white border border-[#DCE6F2] flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#E6EEF8] pb-3">
                <div>
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-[#071B3A]">
                    Download Formats
                  </h3>
                  <p className="text-xs text-[#5A6B82]">
                    Choose video or FFmpeg-converted audio
                  </p>
                </div>
                <span
                  className={`text-xs font-bold ${
                    canDownloadAuthorized ? 'text-emerald-700' : 'text-[#5A6B82]'
                  }`}
                >
                  {resolving
                    ? 'Checking...'
                    : canDownloadAuthorized
                      ? resolved?.authorizationStatus === 'licensed_provider'
                        ? 'Licensed Download'
                        : resolved?.authorizationStatus === 'authorized_direct'
                          ? 'Authorized Source'
                          : 'Authorized'
                      : resolved?.authorizationStatus === 'disabled_by_creator'
                        ? 'Disabled'
                        : 'Preview Only'}
                </span>
              </div>

              {!resolving && !canDownloadAuthorized && (
                <div className="p-4 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-[#236BCE] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-[#071B3A]">
                        {resolved?.authorizationStatus === 'disabled_by_creator'
                          ? 'Downloads Disabled by Rights Holder'
                          : 'Preview Available · Direct Download Not Authorized'}
                      </p>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        {resolved?.reason ||
                          'MP4 and MP3 offline downloads are enabled only for authorized Zedvevo uploads, licensed providers (Audius / Internet Archive), or direct creator-authorized HTTPS MP3/MP4 URLs.'}
                      </p>
                    </div>
                  </div>
                  {Array.isArray(resolved?.alternatives) && resolved.alternatives.length > 0 && (
                    <div className="pt-2.5 border-t border-[#DCE6F2] space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#1D5EC2]">
                        Authorized Downloadable Alternatives
                      </p>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {resolved.alternatives.map((alt) => (
                          <button
                            key={alt.id}
                            type="button"
                            onClick={() => handleUrlInputChange(alt.downloadUrl)}
                            className="w-full text-left p-2.5 rounded-xl bg-white hover:bg-[#EDF3FC] border border-[#DCE6F2] flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#071B3A] truncate">{alt.title}</p>
                              <p className="text-[11px] text-[#5A6B82] truncate">
                                {alt.artistName} · {alt.providerLabel}
                              </p>
                            </div>
                            <span className="shrink-0 px-2 py-1 rounded-lg bg-[#236BCE]/10 text-[#1D5EC2] text-[10px] font-extrabold">
                              {alt.format}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Quality Selectors when authorized */}
              {canDownloadAuthorized && (
                <div className="space-y-3">
                  {mp4Qualities.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#334155] block">
                        MP4 Video Quality
                      </label>
                      <select
                        value={activeMp4Quality?.id || ''}
                        disabled={isBusy}
                        onChange={(e) => setSelectedMp4QualityId(e.target.value)}
                        aria-label="Select MP4 quality"
                        className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#C6D6EA] px-3 py-2 text-xs font-bold text-[#071B3A]"
                      >
                        {mp4Qualities.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.label} {q.estimatedBytes ? `(~${formatBytes(q.estimatedBytes)})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {mp3Qualities.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#334155] block">
                        MP3 Audio Bitrate (FFmpeg)
                      </label>
                      <select
                        value={activeMp3Quality?.id || ''}
                        disabled={isBusy}
                        onChange={(e) => setSelectedMp3QualityId(e.target.value)}
                        aria-label="Select MP3 bitrate"
                        className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#C6D6EA] px-3 py-2 text-xs font-bold text-[#071B3A]"
                      >
                        {mp3Qualities.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.label} {q.estimatedBytes ? `(~${formatBytes(q.estimatedBytes)})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Primary Download Buttons — shown only for authorized downloadable media */}
              {canDownloadAuthorized && (
                <div className="space-y-2.5">
                  {activeMp4Quality && (
                    <button
                      type="button"
                      data-zedvevo-download-cta="true"
                      disabled={isBusy}
                      onClick={() => void handleDownloadFormat('mp4')}
                      className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-gradient-to-r from-[#071B3A] to-[#236BCE] hover:from-[#0E2B5C] hover:to-[#3B82F6] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-extrabold flex items-center justify-between gap-2 shadow-md transition-all"
                    >
                      <span className="inline-flex items-center gap-2">
                        {isBusy && activeFormatJob === 'mp4' ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <Film className="w-4 h-4 shrink-0" />
                        )}
                        <span>MP4 – Download Video</span>
                      </span>
                      <span className="text-xs font-mono text-blue-100 tabular-nums shrink-0">
                        {activeMp4Quality.estimatedBytes ? formatBytes(activeMp4Quality.estimatedBytes) : 'HD'}
                      </span>
                    </button>
                  )}

                  {activeMp3Quality && (
                    <button
                      type="button"
                      data-zedvevo-download-cta="true"
                      disabled={isBusy}
                      onClick={() => void handleDownloadFormat('mp3')}
                      className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-[#EDF3FC] hover:bg-[#DCE8FA] disabled:opacity-45 disabled:cursor-not-allowed border border-[#B9D2F5] text-[#071B3A] text-sm font-extrabold flex items-center justify-between gap-2 transition-all"
                    >
                      <span className="inline-flex items-center gap-2">
                        {isBusy && activeFormatJob === 'mp3' ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#236BCE] shrink-0" />
                        ) : (
                          <Music2 className="w-4 h-4 text-[#236BCE] shrink-0" />
                        )}
                        <span>MP3 – Download Audio</span>
                      </span>
                      <span className="text-xs font-mono text-[#1D5EC2] tabular-nums shrink-0">
                        {activeMp3Quality.estimatedBytes
                          ? formatBytes(activeMp3Quality.estimatedBytes)
                          : `${activeMp3Quality.bitrateKbps || 192} kbps`}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Real-time Processing & Download Progress */}
              {job && (job.status === 'queued' || job.status === 'processing' || savingToDevice) && (
                <div className="p-4 rounded-2xl bg-[#071B3A] text-white border border-[#236BCE]/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold flex items-center gap-2 truncate">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#60A5FA] shrink-0" />
                      {savingToDevice ? 'Saving file to your device...' : job.stage}
                    </span>
                    <span className="font-mono font-bold text-[#93C5FD] tabular-nums shrink-0">
                      {savingToDevice ? `${downloadPct}%` : `${job.progress}%`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#236BCE] to-[#60A5FA] transition-all duration-200"
                      style={{ width: `${Math.max(5, savingToDevice ? downloadPct : job.progress)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error & Retry */}
              {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                  {job?.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => void handleRetry()}
                      className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retry Conversion
                    </button>
                  )}
                </div>
              )}

              {/* Success & iOS / Android Save */}
              {doneMessage && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-950 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <span className="leading-relaxed font-medium">{doneMessage}</span>
                  </div>
                  {savedBlob && (
                    <button
                      type="button"
                      onClick={() => void handleIosShareOrSave()}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs inline-flex items-center justify-center gap-2"
                    >
                      {ios ? <Smartphone className="w-4 h-4" /> : <HardDrive className="w-4 h-4" />}
                      {ios ? 'Save to Files / Share Sheet' : 'Download File Again'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Secondary Actions */}
            <div className="pt-3 border-t border-[#E6EEF8] grid grid-cols-2 gap-2">
              {onWatchInPlayer && (
                <button
                  type="button"
                  onClick={() =>
                    onWatchInPlayer({
                      videoId: activeVideoMeta.id.startsWith('yt_') ? undefined : activeVideoMeta.id,
                      youtubeId: activeVideoMeta.youtubeId,
                      title: activeVideoMeta.title,
                      artistName: activeVideoMeta.artistName,
                      thumbnailUrl: activeVideoMeta.thumbnailUrl,
                    })
                  }
                  className="min-h-[40px] px-3 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-xs font-bold text-[#071B3A] inline-flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 text-[#236BCE]" />
                  <span>Watch Player</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const shareUrl = buildPublicShareLink('video', activeVideoMeta.id);
                  openFacebookShare({
                    mediaId: activeVideoMeta.id,
                    mediaType: 'video',
                    title: activeVideoMeta.title,
                    artistName: activeVideoMeta.artistName,
                    thumbnailUrl: activeVideoMeta.thumbnailUrl,
                    youtubeId: activeVideoMeta.youtubeId,
                    shareUrl,
                  });
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-xs font-bold text-[#071B3A] inline-flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 text-[#236BCE]" />
                <span>Share Video</span>
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
