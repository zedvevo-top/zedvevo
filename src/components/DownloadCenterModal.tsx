import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  X,
  Film,
  Music2,
  FileAudio,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Share2,
  Lock,
  Smartphone,
  HardDrive,
  Upload,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { SmartImage } from './SmartImage';
import {
  fetchDownloadJobStatus,
  formatBytes,
  isAndroidDevice,
  isIosDevice,
  logDownloadEvent,
  probeDownloadMedia,
  retryDownloadJob,
  startDownloadConversionJob,
} from '../services/downloadMetaService';
import {
  disarmDownloadPopunderScripts,
  preloadDownloadPopunderScripts,
  triggerAdsterraPopunderOnDownload,
} from '../utils/adsterraPopunder';
import { getAudioFromVault } from '../utils/audioVault';
import {
  getBrandedDownloadUrl,
  processTrackJingle,
  rehydrateMissingAudioFromVault,
  uploadDeviceFile,
} from '../services/uploadService';
import { isZedvevoHostedMediaUrl } from '../utils/mediaMetadata';
import type {
  DownloadFormatOption,
  DownloadJobInfo,
  MediaProbeResponse,
  MediaQualityOption,
} from '../types';

export const DownloadCenterModal: React.FC = () => {
  const {
    downloadCenterTarget,
    closeDownloadCenter,
    recordCompletedDownloadMetadata,
    openFacebookShare,
    buildPublicShareLink,
    adminSettings,
    advertisements,
    isAdmin,
    firebaseUser,
    tracks,
    allTracksAdmin,
    jingleSettings,
    updateTrackDetails,
  } = useZedvevo();

  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<MediaProbeResponse | null>(null);
  const [resolvedFileUrl, setResolvedFileUrl] = useState<string>('');
  const [selectedFormat, setSelectedFormat] = useState<DownloadFormatOption>('mp3');
  const [selectedQualityId, setSelectedQualityId] = useState<string>('');
  const [job, setJob] = useState<DownloadJobInfo | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);
  const [savingToDevice, setSavingToDevice] = useState(false);
  const [savedBlob, setSavedBlob] = useState<{ blob: Blob; filename: string; mime: string } | null>(null);
  const [vaultRecovery, setVaultRecovery] = useState<{
    blob: Blob;
    mime: string;
    filename: string;
    sourceUrl: string;
  } | null>(null);
  const [doneMessage, setDoneMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [repairingAudio, setRepairingAudio] = useState(false);
  const [repairPct, setRepairPct] = useState(0);
  const repairInputRef = useRef<HTMLInputElement | null>(null);
  const pollRef = useRef<number | null>(null);

  const ios = useMemo(() => isIosDevice(), []);
  const android = useMemo(() => isAndroidDevice(), []);

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    if (!downloadCenterTarget) {
      disarmDownloadPopunderScripts();
      if (pollRef.current) window.clearInterval(pollRef.current);
      setProbe(null);
      setResolvedFileUrl('');
      setJob(null);
      setErrorMessage('');
      setDoneMessage('');
      setDownloadPct(0);
      setSavedBlob(null);
      setVaultRecovery(null);
      return;
    }

    let cancelled = false;
    setProbe(null);
    setResolvedFileUrl('');
    setJob(null);
    setErrorMessage('');
    setDoneMessage('');
    setDownloadPct(0);
    setSavedBlob(null);
    setVaultRecovery(null);
    setProbing(true);

    if (downloadCenterTarget.downloadPermitted !== false) {
      preloadDownloadPopunderScripts({
        adsterraConfig: adminSettings.adsterraConfig,
        adNetworksConfig: adminSettings.adNetworksConfig,
        legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
        advertisements,
      });
    } else {
      disarmDownloadPopunderScripts();
    }

    const isCandidateMediaUrl = (u: string) =>
      isZedvevoHostedMediaUrl(u) ||
      (downloadCenterTarget.mediaType === 'song' && /^https?:\/\//i.test(u) && !/youtu\.?be/i.test(u));

    const candidates = Array.from(
      new Set(
        [downloadCenterTarget.fileUrl, ...(downloadCenterTarget.fallbackFileUrls || [])]
          .map((u) => (typeof u === 'string' ? u.trim() : ''))
          .filter(isCandidateMediaUrl)
      )
    );
    const isPermitted = downloadCenterTarget.downloadPermitted !== false && candidates.length > 0;

    if (!isPermitted) {
      setProbing(false);
      setProbe({
        ok: false,
        authorized: false,
        qualities: [],
        error: downloadCenterTarget.downloadPermitted === false
          ? 'Downloads have been disabled by the rights holder for this release.'
          : downloadCenterTarget.isYouTube
            ? 'Streaming available inside Zedvevo. YouTube downloads are only permitted when the rights holder directly uploads the source file to Zedvevo.'
            : 'No downloadable audio file is attached to this release yet.',
      });
      return;
    }

    void (async () => {
      let lastRes: MediaProbeResponse | null = null;
      let winningUrl = candidates[0];
      for (const candidateUrl of candidates) {
        try {
          const res = await probeDownloadMedia({
            fileUrl: candidateUrl,
            mediaType: downloadCenterTarget.mediaType,
            mediaId: downloadCenterTarget.mediaId,
          });
          lastRes = res;
          if (res.ok && res.authorized && Array.isArray(res.qualities) && res.qualities.length > 0) {
            winningUrl = res.resolvedFileUrl || candidateUrl;
            break;
          }
          if (res && !res.missingFile && !res.authorized && res.error && downloadCenterTarget.downloadPermitted === false) {
            break;
          }
        } catch (err) {
          lastRes = {
            ok: false,
            authorized: false,
            qualities: [],
            error: err instanceof Error ? err.message : 'Unable to inspect source media file.',
          };
        }
      }
      if (cancelled) return;
      let finalRes: MediaProbeResponse = lastRes || {
        ok: false,
        authorized: false,
        missingFile: true,
        qualities: [],
        error: 'The source media file is missing from Zedvevo storage. Please ask the artist or admin to re-upload it.',
      };

      // Guarantee direct song downloads remain available whenever the song is permitted and has a valid hosted audio URL
      if (
        downloadCenterTarget.mediaType === 'song' &&
        downloadCenterTarget.downloadPermitted !== false &&
        candidates.length > 0 &&
        (!finalRes.ok || !finalRes.authorized || !Array.isArray(finalRes.qualities) || finalRes.qualities.length === 0) &&
        !finalRes.missingFile
      ) {
        winningUrl = candidates[0];
        finalRes = {
          ok: true,
          authorized: true,
          mediaKind: 'audio',
          resolvedFileUrl: winningUrl,
          durationFormatted: downloadCenterTarget.duration,
          qualities: [
            {
              id: 'mp3-320',
              format: 'mp3',
              label: 'MP3 Audio (High Quality 320 kbps)',
              bitrateKbps: 320,
              recommended: true,
            },
            {
              id: 'original',
              format: 'original',
              label: 'Original Quality Audio',
            },
          ],
        };
      }

      // If the server is missing the file, check this browser's IndexedDB Audio Vault
      if (finalRes.missingFile && downloadCenterTarget.mediaType !== 'video') {
        for (const candidateUrl of candidates) {
          const rec = await getAudioFromVault(candidateUrl).catch(() => null);
          if (rec && rec.blob && rec.blob.size >= 128) {
            if (cancelled) return;
            const extMatch = (rec.filename || candidateUrl).match(/\.([a-z0-9]{2,5})$/i);
            const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
            const cleanBase = `${downloadCenterTarget.artistName} - ${downloadCenterTarget.title}`
              .replace(/[<>:"/\\|?*]+/g, ' ')
              .trim();
            setVaultRecovery({
              blob: rec.blob,
              mime: rec.mimeType || 'audio/mpeg',
              filename: `${cleanBase || 'Zedvevo-Audio'}.${ext}`,
              sourceUrl: candidateUrl,
            });
            winningUrl = candidateUrl;
            finalRes = {
              ok: true,
              authorized: true,
              mediaKind: 'audio',
              resolvedFileUrl: candidateUrl,
              sizeBytes: rec.blob.size,
              durationFormatted: downloadCenterTarget.duration,
              qualities: [
                {
                  id: 'vault-original',
                  format: 'original',
                  label: `Original Quality (${ext.toUpperCase()}) · Local Vault`,
                  estimatedBytes: rec.blob.size,
                  recommended: true,
                },
              ],
            };
            void rehydrateMissingAudioFromVault(candidateUrl);
            break;
          }
        }
      }

      setProbe(finalRes);
      setResolvedFileUrl(winningUrl);
      if (finalRes.ok && finalRes.qualities.length > 0) {
        const defaultFormat: DownloadFormatOption =
          downloadCenterTarget.mediaType === 'video' && finalRes.qualities.some((q) => q.format === 'mp4')
            ? 'mp4'
            : finalRes.qualities.some((q) => q.format === 'mp3')
              ? 'mp3'
              : finalRes.qualities[0].format;
        setSelectedFormat(defaultFormat);
        const matching = finalRes.qualities.filter((q) => q.format === defaultFormat);
        const rec = matching.find((q) => q.recommended) || matching[0];
        setSelectedQualityId(rec?.id || '');
      }
    })().finally(() => {
      if (!cancelled) setProbing(false);
    });

    return () => {
      cancelled = true;
      disarmDownloadPopunderScripts();
    };
  }, [downloadCenterTarget]);

  if (!downloadCenterTarget) return null;

  const availableFormats: DownloadFormatOption[] = probe?.qualities
    ? Array.from(new Set(probe.qualities.map((q) => q.format)))
    : [];
  const filteredQualities: MediaQualityOption[] = (probe?.qualities || []).filter(
    (q) => q.format === selectedFormat
  );
  const activeQuality =
    filteredQualities.find((q) => q.id === selectedQualityId) || filteredQualities[0] || null;

  const stopPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const triggerDeviceDownload = async (finishedJob: DownloadJobInfo) => {
    if (!finishedJob.downloadUrl) {
      setErrorMessage('Converted file is not ready yet. Please try again.');
      return;
    }
    setSavingToDevice(true);
    setDownloadPct(5);
    setErrorMessage('');
    try {
      const response = await fetch(finishedJob.downloadUrl);
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to download converted file.');
      }
      const totalBytes = Number(response.headers.get('content-length') || finishedJob.outputSizeBytes || 0);
      const mime =
        finishedJob.outputMimeType ||
        response.headers.get('content-type') ||
        (finishedJob.format === 'mp4' ? 'video/mp4' : 'audio/mpeg');
      const filename =
        finishedJob.outputFilename ||
        `${downloadCenterTarget.artistName} - ${downloadCenterTarget.title}.${finishedJob.format === 'mp4' ? 'mp4' : 'mp3'}`;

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
        throw new Error('The downloaded file was empty or incomplete. Please retry or ask the artist to re-upload the track.');
      }

      setDownloadPct(100);
      setSavedBlob({ blob, filename, mime });

      // Direct browser save (works on Android Chrome, desktop, and iOS Safari 13+)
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
        mediaId: downloadCenterTarget.mediaId,
        mediaType: downloadCenterTarget.mediaType,
        title: downloadCenterTarget.title,
        artistName: downloadCenterTarget.artistName,
        audioUrl: downloadCenterTarget.fileUrl || '',
        format: finishedJob.format,
        fileSize: finishedJob.outputSizeBytes || blob.size,
        quality: finishedJob.qualityLabel,
        jobId: finishedJob.id,
        expiresAt: finishedJob.expiresAt,
      });

      void logDownloadEvent({
        eventType: 'download_completed',
        mediaId: downloadCenterTarget.mediaId,
        mediaTitle: downloadCenterTarget.title,
        format: finishedJob.format,
        detail: `${finishedJob.qualityLabel} · ${formatBytes(blob.size)}${finishedJob.jingleMixed ? ' · Jingle mixed' : ''}`,
      });

      setDoneMessage(
        ios
          ? 'Download Complete! Tap "Save to Files / Share" below if Safari did not open the download dialog automatically.'
          : android
            ? `Download Complete — "${filename}" (${formatBytes(blob.size)}) saved to your device Downloads folder.`
            : `Download Complete — "${filename}" (${formatBytes(blob.size)}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save file to device.';
      void logDownloadEvent({
        eventType: 'download_failed',
        mediaId: downloadCenterTarget.mediaId,
        mediaTitle: downloadCenterTarget.title,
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
      setErrorMessage(initialJob.errorMessage || 'Media conversion failed.');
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
            setErrorMessage(latest.errorMessage || 'Media conversion failed.');
          }
        })
        .catch(() => {
          // Keep polling briefly on transient network hiccups
        });
    }, 800);
  };

  const handleStartDownload = async () => {
    const targetUrl = resolvedFileUrl || downloadCenterTarget.fileUrl || '';
    if (!targetUrl || !activeQuality || isBusy) return;
    setErrorMessage('');
    setDoneMessage('');
    setSavedBlob(null);
    setDownloadPct(0);

    const firePopunder = () => {
      triggerAdsterraPopunderOnDownload({
        mediaType: downloadCenterTarget.mediaType || 'download',
        adsterraConfig: adminSettings.adsterraConfig,
        adNetworksConfig: adminSettings.adNetworksConfig,
        legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
        advertisements,
        mediaId: downloadCenterTarget.mediaId,
        mediaTitle: downloadCenterTarget.title,
        format: activeQuality.format,
        logFn: (evt) => {
          void logDownloadEvent(evt);
        },
      });
    };

    if (vaultRecovery && activeQuality.id === 'vault-original') {
      setSavingToDevice(true);
      setDownloadPct(100);
      try {
        const { blob, filename, mime, sourceUrl } = vaultRecovery;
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
        // Fire pop-under strictly AFTER device download has been initiated
        firePopunder();
        void rehydrateMissingAudioFromVault(sourceUrl);
        setDoneMessage(
          `Recovered from browser Audio Vault & downloaded "${filename}" (${formatBytes(blob.size)}). Re-syncing copy to Zedvevo storage.`
        );
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to save vault file.');
      } finally {
        setSavingToDevice(false);
      }
      return;
    }

    // For songs in standard MP3/original quality, start the native device download IMMEDIATELY
    // before firing the pop-under redirect so the browser begins saving the file right away.
    const isDirectSongDownload =
      downloadCenterTarget.mediaType === 'song' &&
      (activeQuality.format === 'mp3' ||
        activeQuality.format === 'original' ||
        activeQuality.id === 'original');
    if (isDirectSongDownload) {
      const cleanBaseName = `${downloadCenterTarget.artistName || matchedTrack?.artistName || 'Zedvevo Artist'} - ${downloadCenterTarget.title || matchedTrack?.title || 'Zedvevo Track'}`
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const filename = `${cleanBaseName}.mp3`;
      const directSongUrl = getBrandedDownloadUrl(
        targetUrl,
        downloadCenterTarget.title || matchedTrack?.title || 'Zedvevo Track',
        downloadCenterTarget.artistName || matchedTrack?.artistName || 'Zedvevo Artist',
        {
          trackId: downloadCenterTarget.mediaId,
          jingleUrl: downloadCenterTarget.jingleUrl,
          coverUrl:
            downloadCenterTarget.coverUrl ||
            downloadCenterTarget.thumbnailUrl ||
            matchedTrack?.coverUrl ||
            '',
          album: downloadCenterTarget.album || matchedTrack?.album || 'Zedvevo Release',
        }
      );
      const a = document.createElement('a');
      a.href = directSongUrl;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      // Fire pop-under right after starting the download, still inside the user click gesture
      firePopunder();

      setDownloadPct(100);
      setDoneMessage(
        ios
          ? `Download started for "${filename}". Check Safari downloads if prompted.`
          : `Download started — "${filename}" is saving to your device Downloads folder.`
      );
      void recordCompletedDownloadMetadata({
        mediaId: downloadCenterTarget.mediaId,
        mediaType: downloadCenterTarget.mediaType,
        title: downloadCenterTarget.title,
        artistName: downloadCenterTarget.artistName,
        audioUrl: targetUrl,
        format: activeQuality.format,
        fileSize: activeQuality.estimatedBytes || 0,
        quality: activeQuality.label,
      });
      void logDownloadEvent({
        eventType: 'download_completed',
        mediaId: downloadCenterTarget.mediaId,
        mediaTitle: downloadCenterTarget.title,
        format: activeQuality.format,
        detail: `${activeQuality.label} · Direct device download`,
      });
      return;
    }

    try {
      const releaseRaw = matchedTrack?.releaseDate || matchedTrack?.createdAt || '';
      const yearMatch = typeof releaseRaw === 'string' ? releaseRaw.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/) : null;
      const created = await startDownloadConversionJob({
        mediaId: downloadCenterTarget.mediaId,
        mediaType: downloadCenterTarget.mediaType,
        title: downloadCenterTarget.title || matchedTrack?.title || 'Zedvevo Track',
        artistName: downloadCenterTarget.artistName || matchedTrack?.artistName || 'Zedvevo Artist',
        albumArtist: downloadCenterTarget.artistName || matchedTrack?.artistName || 'Zedvevo Artist',
        fileUrl: targetUrl,
        coverUrl:
          downloadCenterTarget.coverUrl ||
          downloadCenterTarget.thumbnailUrl ||
          matchedTrack?.coverUrl ||
          '',
        jingleUrl: downloadCenterTarget.jingleUrl,
        album: downloadCenterTarget.album || matchedTrack?.album || 'Zedvevo Release',
        genre: matchedTrack?.genre || undefined,
        year: yearMatch?.[1] || undefined,
        format: activeQuality.format,
        qualityId: activeQuality.id,
        bitrateKbps: activeQuality.bitrateKbps,
        height: activeQuality.height,
      });
      // Fire pop-under right after starting the download job
      firePopunder();
      watchJobUntilDone(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start conversion.';
      void logDownloadEvent({
        eventType: 'download_failed',
        mediaId: downloadCenterTarget.mediaId,
        mediaTitle: downloadCenterTarget.title,
        format: activeQuality.format,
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
    if (!savedBlob) return;
    try {
      const file = new File([savedBlob.blob], savedBlob.filename, { type: savedBlob.mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: downloadCenterTarget.title,
          text: `${downloadCenterTarget.title} — ${downloadCenterTarget.artistName} (Zedvevo)`,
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

  const matchedTrack =
    downloadCenterTarget.mediaType === 'song'
      ? [...allTracksAdmin, ...tracks].find((t) => t.id === downloadCenterTarget.mediaId)
      : undefined;
  const canRepairMissingAudio = Boolean(
    probe?.missingFile &&
      downloadCenterTarget.mediaType === 'song' &&
      (isAdmin || (firebaseUser?.uid && matchedTrack?.artistId === firebaseUser.uid))
  );

  const handleRepairAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = e.target.files?.[0];
    window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
    if (!file || repairingAudio) return;
    setRepairingAudio(true);
    setRepairPct(5);
    setErrorMessage('');
    setDoneMessage('');
    try {
      const uploaded = await uploadDeviceFile(file, (pct) => setRepairPct(Math.max(5, Math.round(pct * 0.78))));
      let durableBrandedUrl: string | undefined;
      if (isAdmin) {
        try {
          const mixed = await processTrackJingle({
            originalAudioUrl: uploaded.url,
            coverUrl: downloadCenterTarget.coverUrl || downloadCenterTarget.thumbnailUrl,
            title: downloadCenterTarget.title,
            artistName: downloadCenterTarget.artistName,
            album: downloadCenterTarget.album,
            jingleUrl: downloadCenterTarget.jingleUrl || jingleSettings.jingleUrl || '',
            enabled: jingleSettings.enabled,
            position: jingleSettings.position || 'beginning',
            offsetSec: Number(jingleSettings.offsetSec || 0),
            volume: Number(jingleSettings.volume ?? 0.72),
            mode: 'admin_reprocess',
            adminDirect: true,
          });
          if (mixed.brandedAudioUrl && mixed.persisted !== false) {
            durableBrandedUrl = mixed.brandedAudioUrl;
          }
        } catch {
          // Non-fatal: keep durably persisted original uploaded audio URL
        }
      }
      setRepairPct(90);
      const nextPrimaryUrl = durableBrandedUrl || uploaded.url;
      await updateTrackDetails(downloadCenterTarget.mediaId, {
        audioUrl: nextPrimaryUrl,
        originalAudioUrl: uploaded.url,
        ...(durableBrandedUrl ? { brandedAudioUrl: durableBrandedUrl } : {}),
      });
      const freshProbe = await probeDownloadMedia({
        fileUrl: nextPrimaryUrl,
        mediaType: 'song',
        mediaId: downloadCenterTarget.mediaId,
      });
      setProbe(freshProbe);
      setResolvedFileUrl(freshProbe.resolvedFileUrl || nextPrimaryUrl);
      if (freshProbe.ok && freshProbe.qualities.length > 0) {
        const defaultFormat: DownloadFormatOption = freshProbe.qualities.some((q) => q.format === 'mp3')
          ? 'mp3'
          : freshProbe.qualities[0].format;
        setSelectedFormat(defaultFormat);
        const matching = freshProbe.qualities.filter((q) => q.format === defaultFormat);
        setSelectedQualityId((matching.find((q) => q.recommended) || matching[0])?.id || '');
      }
      setRepairPct(100);
      setDoneMessage('Audio file re-uploaded and restored to Zedvevo cloud storage.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to re-upload audio file.');
    } finally {
      setRepairingAudio(false);
    }
  };

  const isBusy =
    savingToDevice || repairingAudio || job?.status === 'queued' || job?.status === 'processing';

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#020A17]/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={closeDownloadCenter}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#071B3A] text-white border border-[#236BCE]/45 shadow-[0_28px_72px_rgba(0,0,0,0.75)] pb-safe"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[#071B3A]/95 backdrop-blur-xl px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#236BCE] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-extrabold truncate">
                Zedvevo Download Center
              </h3>
              <p className="text-[11px] text-blue-200/75 truncate">
                Real-time conversion &amp; direct device download
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDownloadCenter}
            aria-label="Close download center"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Media Card */}
          <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-white/[0.06] border border-white/10">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-[#041126] shrink-0">
              <SmartImage
                src={downloadCenterTarget.thumbnailUrl || downloadCenterTarget.coverUrl}
                youtubeId={downloadCenterTarget.youtubeId}
                alt={downloadCenterTarget.title}
                fallbackType={downloadCenterTarget.mediaType === 'video' ? 'video' : 'music'}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-bold text-sm text-white line-clamp-2 leading-snug">
                {downloadCenterTarget.title}
              </p>
              <p className="text-xs text-blue-200/85 truncate">{downloadCenterTarget.artistName}</p>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-blue-200/70 tabular-nums">
                <span className="uppercase font-bold text-[#6BA8FF]">
                  {downloadCenterTarget.mediaType === 'video' ? 'Video' : 'Audio'}
                </span>
                {(probe?.durationFormatted || downloadCenterTarget.duration) && (
                  <span>· {probe?.durationFormatted || downloadCenterTarget.duration}</span>
                )}
                {probe?.sizeBytes ? <span>· {formatBytes(probe.sizeBytes)}</span> : null}
                {probe?.width && probe?.height ? (
                  <span>· {probe.width}×{probe.height}</span>
                ) : null}
              </div>
            </div>
          </div>

          {probing && (
            <div className="p-6 rounded-2xl bg-white/[0.05] border border-white/10 flex flex-col items-center gap-2 text-xs text-blue-100">
              <Loader2 className="w-6 h-6 animate-spin text-[#4B92FF]" />
              <span>Checking source file quality &amp; permissions...</span>
            </div>
          )}

          {!probing && (!probe || !probe.authorized || probe.qualities.length === 0) && (
            <div className="p-4 rounded-2xl bg-white/[0.06] border border-white/15 space-y-3">
              <div className="flex items-start gap-2.5">
                {probe?.missingFile ? (
                  <AlertCircle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                ) : (
                  <Lock className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <p className="text-xs font-bold text-white">
                    {probe?.missingFile
                      ? 'Audio File Unavailable'
                      : probe?.authorized && probe.qualities.length === 0
                        ? 'No Download Formats Available'
                        : downloadCenterTarget.downloadPermitted === false
                          ? 'Downloads Disabled'
                          : downloadCenterTarget.isYouTube
                            ? 'YouTube Streaming Only'
                            : 'Download Unavailable'}
                  </p>
                  <p className="text-xs text-blue-100/80 leading-relaxed">
                    {probe?.error ||
                      (probe?.authorized && probe.qualities.length === 0
                        ? 'No download formats are currently enabled for this file.'
                        : downloadCenterTarget.downloadPermitted === false
                          ? 'Downloads have been disabled by the rights holder for this release.'
                          : 'Please ask the artist or admin to re-upload the media file.')}
                  </p>
                </div>
              </div>
              {canRepairMissingAudio && (
                <div className="space-y-2">
                  <input
                    ref={repairInputRef}
                    type="file"
                    accept="audio/*,.mp3,.mpga,.mp2,.wav,.wave,.bwf,.flac,.m4a,.aac,.ogg,.opus,.amr"
                    onChange={handleRepairAudioFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={repairingAudio}
                    onClick={() => repairInputRef.current?.click()}
                    className="w-full min-h-[44px] rounded-xl bg-[#236BCE] hover:bg-[#3B82F6] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {repairingAudio ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Restoring Audio ({repairPct}%)...
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        Re-upload Audio File
                      </>
                    )}
                  </button>
                  {errorMessage && (
                    <p className="text-[11px] text-rose-200 bg-rose-500/20 border border-rose-300/30 rounded-xl px-3 py-2">
                      {errorMessage}
                    </p>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  const shareUrl = buildPublicShareLink(
                    downloadCenterTarget.mediaType,
                    downloadCenterTarget.mediaId
                  );
                  closeDownloadCenter();
                  openFacebookShare({
                    mediaId: downloadCenterTarget.mediaId,
                    mediaType: downloadCenterTarget.mediaType,
                    title: downloadCenterTarget.title,
                    artistName: downloadCenterTarget.artistName,
                    thumbnailUrl: downloadCenterTarget.thumbnailUrl || downloadCenterTarget.coverUrl,
                    youtubeId: downloadCenterTarget.youtubeId,
                    shareUrl,
                  });
                }}
                className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <Share2 className="w-4 h-4" /> Share Instead
              </button>
            </div>
          )}

          {!probing && probe?.authorized && probe.qualities.length > 0 && (
            <>
              {vaultRecovery && (
                <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-300/35 text-[11px] text-amber-100 leading-relaxed">
                  Recovered directly from this browser&apos;s Audio Vault while syncing back to Zedvevo cloud storage.
                </div>
              )}
              {/* Format Selector */}
              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-blue-200/80">
                  1. Choose Format
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availableFormats.map((fmt) => {
                    const active = selectedFormat === fmt;
                    const Icon = fmt === 'mp4' ? Film : fmt === 'mp3' ? Music2 : FileAudio;
                    const label =
                      fmt === 'mp3' ? 'MP3 Audio' : fmt === 'mp4' ? 'MP4 Video' : 'Original';
                    return (
                      <button
                        key={fmt}
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setSelectedFormat(fmt);
                          const matches = probe.qualities.filter((q) => q.format === fmt);
                          setSelectedQualityId((matches.find((q) => q.recommended) || matches[0])?.id || '');
                        }}
                        className={`min-h-[46px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                          active
                            ? 'bg-[#236BCE] border-[#6BA8FF] text-white shadow-[0_0_18px_rgba(35,107,206,0.45)]'
                            : 'bg-white/[0.06] border-white/10 text-blue-100 hover:bg-white/[0.12]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quality Selector */}
              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-blue-200/80">
                  2. Select Available Quality
                </label>
                <div className="space-y-1.5">
                  {filteredQualities.map((q) => {
                    const active = (activeQuality?.id || '') === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() => setSelectedQualityId(q.id)}
                        className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 text-left transition-all ${
                          active
                            ? 'bg-[#236BCE]/25 border-[#6BA8FF] text-white'
                            : 'bg-white/[0.04] border-white/10 text-blue-100 hover:bg-white/[0.09]'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-bold block truncate">{q.label}</span>
                          {q.recommended && (
                            <span className="text-[10px] font-semibold text-[#6BA8FF]">
                              Recommended for mobile &amp; desktop
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-blue-200/85 tabular-nums shrink-0">
                          {q.estimatedBytes ? `~${formatBytes(q.estimatedBytes)}` : 'Source'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Conversion & Download Progress */}
              {job && (job.status === 'queued' || job.status === 'processing' || savingToDevice) && (
                <div className="p-4 rounded-2xl bg-[#041126] border border-[#236BCE]/45 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white flex items-center gap-2 truncate">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#60A5FA] shrink-0" />
                      {savingToDevice ? 'Downloading to device...' : job.stage}
                    </span>
                    <span className="font-mono font-bold text-[#6BA8FF] tabular-nums shrink-0">
                      {savingToDevice ? `${downloadPct}%` : `${job.progress}%`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#236BCE] to-[#60A5FA] transition-all duration-200"
                      style={{ width: `${Math.max(4, savingToDevice ? downloadPct : job.progress)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error & Retry */}
              {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-100 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{errorMessage}</span>
                  </div>
                  {job?.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => void handleRetry()}
                      className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retry Conversion
                    </button>
                  )}
                </div>
              )}

              {/* Success + iOS Save to Files */}
              {doneMessage && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-100 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{doneMessage}</span>
                  </div>
                  {savedBlob && (
                    <button
                      type="button"
                      onClick={() => void handleIosShareOrSave()}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-600 text-[#041126] font-extrabold text-xs inline-flex items-center justify-center gap-2"
                    >
                      {ios ? <Smartphone className="w-4 h-4" /> : <HardDrive className="w-4 h-4" />}
                      {ios ? 'Save to Files / Share Sheet' : 'Save File Again'}
                    </button>
                  )}
                </div>
              )}

              {/* Main CTA */}
              <button
                type="button"
                data-zedvevo-download-cta="true"
                disabled={isBusy || !activeQuality}
                onClick={() => void handleStartDownload()}
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5EC2] hover:to-[#2563EB] disabled:opacity-50 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-[0_12px_28px_-8px_rgba(35,107,206,0.75)] transition-all active:scale-[0.98]"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {savingToDevice
                        ? `Downloading ${downloadPct}%`
                        : `${job?.stage || 'Preparing audio...'} ${job?.progress || 0}%`}
                    </span>
                  </>
                ) : doneMessage ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Download Complete</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Download {activeQuality?.format.toUpperCase()} ({activeQuality?.label.replace(/\s*\(MP4\)/i, '')})</span>
                  </>
                )}
              </button>

              <p className="text-[11px] text-blue-200/70 text-center leading-relaxed">
                Direct browser download for Android Chrome, iOS Safari (Files app), and desktop. No redirects.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
