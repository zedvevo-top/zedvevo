import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import {
  buildId3v23Tag,
  concatenateMp3WithId3,
  extractCleanMp3Frames,
  probeMp3DurationSync,
} from './mp3Concat.ts';

const execFileAsync = promisify(execFile);

const FFMPEG_CANDIDATE_PATHS = ['ffmpeg', '/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/bin/ffmpeg'];
const FFPROBE_CANDIDATE_PATHS = ['ffprobe', '/usr/bin/ffprobe', '/usr/local/bin/ffprobe', '/bin/ffprobe'];
const FFMPEG_RETRY_TTL_MS = 30_000;

export type DownloadFormatOption = 'mp3' | 'mp4' | 'original';

export interface MediaQualityOption {
  id: string;
  label: string;
  format: DownloadFormatOption;
  bitrateKbps?: number;
  width?: number;
  height?: number;
  estimatedBytes?: number;
  recommended?: boolean;
}

export interface MediaProbeResult {
  ok: boolean;
  filename: string;
  mediaKind: 'audio' | 'video';
  ext: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  durationFormatted: string;
  width?: number;
  height?: number;
  videoCodec?: string;
  audioCodec?: string;
  audioBitrateKbps?: number;
  ffmpegAvailable: boolean;
  qualities: MediaQualityOption[];
  error?: string;
}

export interface DownloadSettingsConfig {
  mp3Enabled: boolean;
  mp4Enabled: boolean;
  originalEnabled: boolean;
  requireAuth: boolean;
  defaultAudioBitrateKbps: 128 | 192 | 320;
  defaultVideoPreset: 'veryfast' | 'fast' | 'medium';
  maxFileSizeMb: number;
  dailyUserLimit: number;
  artifactTtlMinutes: number;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettingsConfig = {
  mp3Enabled: true,
  mp4Enabled: true,
  originalEnabled: true,
  requireAuth: false,
  defaultAudioBitrateKbps: 192,
  defaultVideoPreset: 'veryfast',
  maxFileSizeMb: 250,
  dailyUserLimit: 30,
  artifactTtlMinutes: 60,
};

export type ConversionJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface ConversionJobRecord {
  id: string;
  mediaId: string;
  mediaType: 'song' | 'video';
  title: string;
  artistName: string;
  albumArtist?: string;
  sourceFilePath: string;
  sourceUrl: string;
  coverPath?: string | null;
  jinglePath?: string | null;
  jingleVolume?: number;
  jinglePosition?: 'beginning' | 'end' | 'both';
  alreadyHasJingle?: boolean;
  album?: string;
  genre?: string;
  year?: string;
  copyright?: string;
  format: DownloadFormatOption;
  qualityId: string;
  qualityLabel: string;
  targetBitrateKbps?: number;
  targetHeight?: number;
  status: ConversionJobStatus;
  progress: number;
  stage: string;
  outputPath?: string;
  outputFilename?: string;
  outputMimeType?: string;
  outputSizeBytes?: number;
  outputDurationSec?: number;
  jingleMixed?: boolean;
  signedToken?: string;
  expiresAt?: string;
  errorMessage?: string;
  requestedByUid?: string;
  requestedByIp?: string;
  downloadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadEventLogRecord {
  id: string;
  eventType:
    | 'download_started'
    | 'download_completed'
    | 'download_failed'
    | 'popunder_triggered'
    | 'popunder_blocked'
    | 'popunder_skipped_cap'
    | 'popunder_disabled';
  mediaId?: string;
  mediaTitle?: string;
  format?: string;
  detail?: string;
  userUid?: string;
  createdAt: string;
}

export interface DownloadStatsRecord {
  totalDownloads: number;
  mp3Downloads: number;
  mp4Downloads: number;
  originalDownloads: number;
  totalBytesServed: number;
  failedConversions: number;
  completedConversions: number;
  dailyByUser: Record<string, { dayKey: string; count: number }>;
  updatedAt: string;
}

const DEFAULT_STATS: DownloadStatsRecord = {
  totalDownloads: 0,
  mp3Downloads: 0,
  mp4Downloads: 0,
  originalDownloads: 0,
  totalBytesServed: 0,
  failedConversions: 0,
  completedConversions: 0,
  dailyByUser: {},
  updatedAt: new Date().toISOString(),
};

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.webm', '.opus', '.amr']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mpeg', '.mpg', '.mkv']);

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
};

function formatClock(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0:00';
  const clean = Math.round(totalSec);
  const h = Math.floor(clean / 3600);
  const m = Math.floor((clean % 3600) / 60);
  const s = clean % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function sanitizeDownloadFilename(raw: string, fallback = 'zedvevo-media'): string {
  const cleaned = (raw || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
  return cleaned || fallback;
}

export function createDownloadManager(options: {
  dataDir: string;
  signingSecret: string;
  tempDir?: string;
}) {
  const tempDir = path.resolve(options.tempDir || path.join(os.tmpdir(), 'zedvevo-dl-jobs'));
  const jobsFile = path.resolve(options.dataDir, 'download-jobs.json');
  const settingsFile = path.resolve(options.dataDir, 'download-settings.json');
  const statsFile = path.resolve(options.dataDir, 'download-stats.json');

  try {
    fs.mkdirSync(tempDir, { recursive: true });
    fs.mkdirSync(options.dataDir, { recursive: true });
  } catch {
    // Best effort on read-only serverless runtimes
  }

  let cachedFfmpeg: boolean | null = null;
  let cachedFfmpegCheckedAt = 0;
  let resolvedFfmpegBin: string | null = null;
  let resolvedFfprobeBin: string | null = null;
  const jobsMap = new Map<string, ConversionJobRecord>();
  let statsCache: DownloadStatsRecord | null = null;
  let settingsCache: DownloadSettingsConfig | null = null;

  async function resolveBinary(candidates: string[], checkArg = '-version'): Promise<string | null> {
    for (const candidate of candidates) {
      try {
        if (candidate.startsWith('/') && !fs.existsSync(candidate)) continue;
        await execFileAsync(candidate, [checkArg], { timeout: 4_000 });
        return candidate;
      } catch {
        // Try next candidate path
      }
    }
    return null;
  }

  async function isFfmpegAvailable(): Promise<boolean> {
    if (cachedFfmpeg === true && resolvedFfmpegBin) return true;
    if (cachedFfmpeg === false && Date.now() - cachedFfmpegCheckedAt < FFMPEG_RETRY_TTL_MS) {
      return false;
    }
    const found = await resolveBinary(FFMPEG_CANDIDATE_PATHS, '-version');
    cachedFfmpegCheckedAt = Date.now();
    if (found) {
      resolvedFfmpegBin = found;
      cachedFfmpeg = true;
      if (!resolvedFfprobeBin) {
        resolvedFfprobeBin = await resolveBinary(FFPROBE_CANDIDATE_PATHS, '-version');
      }
      return true;
    }
    cachedFfmpeg = false;
    resolvedFfmpegBin = null;
    return false;
  }

  function isFfmpegUnavailableError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const code = (err as { code?: string }).code;
    const msg = err instanceof Error ? err.message : String(err);
    return (
      code === 'ENOENT' ||
      code === 'EACCES' ||
      /\bENOENT\b/i.test(msg) ||
      /ffmpeg.*(not found|unavailable|cannot find)/i.test(msg)
    );
  }

  function loadJobsFromDisk(): void {
    try {
      if (!fs.existsSync(jobsFile)) return;
      const parsed = JSON.parse(fs.readFileSync(jobsFile, 'utf8')) as ConversionJobRecord[];
      if (Array.isArray(parsed)) {
        for (const job of parsed) {
          if (job?.id) jobsMap.set(job.id, job);
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  function persistJobsToDisk(): void {
    try {
      const list = Array.from(jobsMap.values()).slice(-200);
      const tmp = `${jobsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, jobsFile);
    } catch {
      // Non-fatal
    }
  }

  loadJobsFromDisk();

  function readSettings(): DownloadSettingsConfig {
    try {
      if (fs.existsSync(settingsFile)) {
        const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Partial<DownloadSettingsConfig>;
        const normalized: DownloadSettingsConfig = {
          mp3Enabled: raw.mp3Enabled !== false,
          mp4Enabled: raw.mp4Enabled !== false,
          originalEnabled: raw.originalEnabled !== false,
          requireAuth: Boolean(raw.requireAuth),
          defaultAudioBitrateKbps:
            raw.defaultAudioBitrateKbps === 128 || raw.defaultAudioBitrateKbps === 320
              ? raw.defaultAudioBitrateKbps
              : 192,
          defaultVideoPreset:
            raw.defaultVideoPreset === 'fast' || raw.defaultVideoPreset === 'medium'
              ? raw.defaultVideoPreset
              : 'veryfast',
          maxFileSizeMb: Number.isFinite(Number(raw.maxFileSizeMb))
            ? Math.max(10, Math.min(1024, Math.round(Number(raw.maxFileSizeMb))))
            : DEFAULT_DOWNLOAD_SETTINGS.maxFileSizeMb,
          dailyUserLimit: Number.isFinite(Number(raw.dailyUserLimit))
            ? Math.max(1, Math.min(500, Math.round(Number(raw.dailyUserLimit))))
            : DEFAULT_DOWNLOAD_SETTINGS.dailyUserLimit,
          artifactTtlMinutes: Number.isFinite(Number(raw.artifactTtlMinutes))
            ? Math.max(5, Math.min(720, Math.round(Number(raw.artifactTtlMinutes))))
            : DEFAULT_DOWNLOAD_SETTINGS.artifactTtlMinutes,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
          updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
        };
        settingsCache = normalized;
        return normalized;
      }
    } catch {
      // Fallback
    }
    return settingsCache ? { ...settingsCache } : { ...DEFAULT_DOWNLOAD_SETTINGS };
  }

  function writeSettings(next: DownloadSettingsConfig): DownloadSettingsConfig {
    settingsCache = { ...next };
    try {
      fs.mkdirSync(options.dataDir, { recursive: true });
      const tmp = `${settingsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, settingsFile);
    } catch {
      // Non-fatal
    }
    return next;
  }

  function readStats(): DownloadStatsRecord {
    try {
      if (fs.existsSync(statsFile)) {
        const raw = JSON.parse(fs.readFileSync(statsFile, 'utf8')) as Partial<DownloadStatsRecord>;
        const merged: DownloadStatsRecord = {
          totalDownloads: Number(raw.totalDownloads || 0),
          mp3Downloads: Number(raw.mp3Downloads || 0),
          mp4Downloads: Number(raw.mp4Downloads || 0),
          originalDownloads: Number(raw.originalDownloads || 0),
          totalBytesServed: Number(raw.totalBytesServed || 0),
          failedConversions: Number(raw.failedConversions || 0),
          completedConversions: Number(raw.completedConversions || 0),
          dailyByUser: raw.dailyByUser && typeof raw.dailyByUser === 'object' ? raw.dailyByUser : {},
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        };
        statsCache = merged;
        return merged;
      }
    } catch {
      // Fallback
    }
    return statsCache ? { ...statsCache, dailyByUser: { ...statsCache.dailyByUser } } : { ...DEFAULT_STATS, dailyByUser: {} };
  }

  function writeStats(stats: DownloadStatsRecord): void {
    stats.updatedAt = new Date().toISOString();
    statsCache = stats;
    try {
      fs.mkdirSync(options.dataDir, { recursive: true });
      const tmp = `${statsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(stats, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, statsFile);
    } catch {
      // Non-fatal
    }
  }

  function checkAndRecordDailyLimit(userKey: string, maxPerDay: number): { allowed: boolean; used: number } {
    const dayKey = new Date().toISOString().slice(0, 10);
    const stats = readStats();
    const existing = stats.dailyByUser[userKey];
    const used = existing && existing.dayKey === dayKey ? existing.count : 0;
    if (used >= maxPerDay) {
      return { allowed: false, used };
    }
    return { allowed: true, used };
  }

  function incrementDownloadStat(params: {
    userKey?: string;
    format: DownloadFormatOption;
    bytesServed: number;
  }): void {
    const dayKey = new Date().toISOString().slice(0, 10);
    const stats = readStats();
    stats.totalDownloads += 1;
    if (params.format === 'mp3') stats.mp3Downloads += 1;
    else if (params.format === 'mp4') stats.mp4Downloads += 1;
    else stats.originalDownloads += 1;
    stats.totalBytesServed += Math.max(0, Math.round(params.bytesServed || 0));
    if (params.userKey) {
      const prev = stats.dailyByUser[params.userKey];
      stats.dailyByUser[params.userKey] = {
        dayKey,
        count: prev && prev.dayKey === dayKey ? prev.count + 1 : 1,
      };
      // Prune stale entries beyond 2000 users
      const keys = Object.keys(stats.dailyByUser);
      if (keys.length > 2000) {
        for (const k of keys) {
          if (stats.dailyByUser[k]?.dayKey !== dayKey) delete stats.dailyByUser[k];
        }
      }
    }
    writeStats(stats);
  }

  function signDownloadToken(jobId: string, expiresAtMs: number): string {
    const payload = `${jobId}.${expiresAtMs}`;
    const sig = crypto
      .createHmac('sha256', options.signingSecret)
      .update(`zedvevo-dl:${payload}`)
      .digest('hex');
    return `${expiresAtMs}.${sig}`;
  }

  function verifyDownloadToken(jobId: string, token: string): { ok: boolean; error?: string } {
    if (!token || !token.includes('.')) {
      return { ok: false, error: 'Missing download authorization signature.' };
    }
    const [expRaw, providedSig] = token.split('.');
    const expiresAtMs = Number(expRaw);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      return { ok: false, error: 'This download link has expired. Please start a fresh download.' };
    }
    const expectedSig = crypto
      .createHmac('sha256', options.signingSecret)
      .update(`zedvevo-dl:${jobId}.${expiresAtMs}`)
      .digest('hex');
    const a = Buffer.from(providedSig || '', 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, error: 'Invalid download authorization token.' };
    }
    return { ok: true };
  }

  async function probeMediaFile(filePath: string, settings?: DownloadSettingsConfig): Promise<MediaProbeResult> {
    const cfg = settings || readSettings();
    const stat = await fs.promises.stat(filePath);
    const filename = path.basename(filePath);
    const ext = path.extname(filename).toLowerCase() || '.mp3';
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const isVideo = VIDEO_EXTS.has(ext) && ext !== '.webm' ? true : VIDEO_EXTS.has(ext) && !AUDIO_EXTS.has(ext);
    const ffmpegAvailable = await isFfmpegAvailable();

    let durationSec = 0;
    let width: number | undefined;
    let height: number | undefined;
    let videoCodec: string | undefined;
    let audioCodec: string | undefined;
    let audioBitrateKbps: number | undefined;
    let detectedVideo = isVideo;

    try {
      const ffprobeCmd = resolvedFfprobeBin || 'ffprobe';
      const { stdout } = await execFileAsync(
        ffprobeCmd,
        [
          '-v',
          'error',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          filePath,
        ],
        { timeout: 12_000 }
      );
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string; bit_rate?: string };
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          bit_rate?: string;
        }>;
      };
      if (parsed.format?.duration) {
        const d = parseFloat(parsed.format.duration);
        if (Number.isFinite(d) && d > 0) durationSec = d;
      }
      const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video' && (s.codec_name || '') !== 'mjpeg' && (s.codec_name || '') !== 'png');
      const aStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
      if (vStream) {
        detectedVideo = true;
        width = Number(vStream.width || 0) || undefined;
        height = Number(vStream.height || 0) || undefined;
        videoCodec = vStream.codec_name;
      } else if (aStream) {
        detectedVideo = false;
      }
      if (aStream) {
        audioCodec = aStream.codec_name;
        const br = Number(aStream.bit_rate || parsed.format?.bit_rate || 0);
        if (Number.isFinite(br) && br > 0) {
          audioBitrateKbps = Math.min(320, Math.max(64, Math.round(br / 1000)));
        }
      }
    } catch {
      // Fallback to pure-Node MP3 frame inspection when ffprobe is unavailable
      if (!detectedVideo && ext === '.mp3' && stat.size <= 40 * 1024 * 1024) {
        try {
          const buf = await fs.promises.readFile(filePath);
          const extracted = extractCleanMp3Frames(buf);
          if (extracted.isValidMp3) {
            durationSec = extracted.durationSec;
            audioCodec = 'mp3';
            audioBitrateKbps = Math.min(320, Math.max(64, extracted.bitrateKbps || 128));
          }
        } catch {
          // Non-fatal fallback
        }
      }
    }

    const qualities: MediaQualityOption[] = [];
    const safeDur = durationSec > 0 ? durationSec : 180;

    if (detectedVideo) {
      if (cfg.mp4Enabled) {
        if (height && height > 0) {
          const tiers: Array<{ h: number; label: string; vbrMbps: number }> = [
            { h: 1080, label: '1080p Full HD', vbrMbps: 4.5 },
            { h: 720, label: '720p HD', vbrMbps: 2.2 },
            { h: 480, label: '480p SD', vbrMbps: 1.1 },
            { h: 360, label: '360p Data Saver', vbrMbps: 0.65 },
          ];
          const supported = tiers.filter((t) => height! >= t.h);
          if (supported.length === 0) {
            qualities.push({
              id: `mp4_${height}p`,
              label: `${height}p Source MP4`,
              format: 'mp4',
              width,
              height,
              estimatedBytes: stat.size,
              recommended: true,
            });
          } else {
            supported.forEach((tier, idx) => {
              const estBytes =
                tier.h === height
                  ? stat.size
                  : Math.round(((tier.vbrMbps * 1_000_000) / 8) * safeDur);
              qualities.push({
                id: `mp4_${tier.h}p`,
                label: `${tier.label} (MP4)`,
                format: 'mp4',
                height: tier.h,
                estimatedBytes: estBytes,
                recommended: idx === 0,
              });
            });
          }
        } else {
          qualities.push({
            id: 'mp4_source',
            label: 'Standard MP4 Video',
            format: 'mp4',
            estimatedBytes: stat.size,
            recommended: true,
          });
        }
      }

      if (cfg.mp3Enabled && ffmpegAvailable) {
        const audioTiers: Array<{ kbps: 320 | 192 | 128; label: string }> = [
          { kbps: 320, label: 'MP3 320 kbps (Studio)' },
          { kbps: 192, label: 'MP3 192 kbps (High)' },
          { kbps: 128, label: 'MP3 128 kbps (Compact)' },
        ];
        audioTiers.forEach((t) => {
          qualities.push({
            id: `mp3_${t.kbps}`,
            label: t.label,
            format: 'mp3',
            bitrateKbps: t.kbps,
            estimatedBytes: Math.round(((t.kbps * 1000) / 8) * safeDur),
            recommended: t.kbps === cfg.defaultAudioBitrateKbps,
          });
        });
      }
    } else if (cfg.mp3Enabled) {
      const sourceCap = audioBitrateKbps || 320;
      const tiers: Array<{ kbps: 320 | 192 | 128; label: string }> = [
        { kbps: 320, label: 'MP3 320 kbps (Best)' },
        { kbps: 192, label: 'MP3 192 kbps (High)' },
        { kbps: 128, label: 'MP3 128 kbps (Data Saver)' },
      ];
      tiers
        .filter((t) => ffmpegAvailable ? t.kbps <= Math.max(192, sourceCap + 32) : t.kbps === 192)
        .forEach((t, idx) => {
          qualities.push({
            id: `mp3_${t.kbps}`,
            label: t.label,
            format: 'mp3',
            bitrateKbps: t.kbps,
            estimatedBytes: ffmpegAvailable
              ? Math.round(((t.kbps * 1000) / 8) * safeDur)
              : stat.size,
            recommended: t.kbps === cfg.defaultAudioBitrateKbps || (!ffmpegAvailable && idx === 0),
          });
        });
    }

    if (cfg.originalEnabled) {
      qualities.push({
        id: 'original',
        label: `Original File (${ext.replace('.', '').toUpperCase()})`,
        format: 'original',
        width,
        height,
        bitrateKbps: audioBitrateKbps,
        estimatedBytes: stat.size,
        recommended: qualities.length === 0,
      });
    }

    return {
      ok: true,
      filename,
      mediaKind: detectedVideo ? 'video' : 'audio',
      ext,
      mimeType,
      sizeBytes: stat.size,
      durationSec,
      durationFormatted: formatClock(durationSec),
      width,
      height,
      videoCodec,
      audioCodec,
      audioBitrateKbps,
      ffmpegAvailable,
      qualities,
    };
  }

  function runFfmpegWithProgress(args: string[], durationSec: number, onProgress: (pct: number, stage: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const fullArgs = ['-y', '-progress', 'pipe:1', '-nostats', ...args];
      const bin = resolvedFfmpegBin || 'ffmpeg';
      const proc = spawn(bin, fullArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderrTail = '';
      let stdoutBuf = '';
      const timeoutHandle = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        reject(new Error('Media conversion timed out. Please try a smaller quality option.'));
      }, 240_000);

      proc.stdout.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf8');
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('out_time_us=') || line.startsWith('out_time_ms=')) {
            const raw = Number(line.split('=')[1]);
            if (Number.isFinite(raw) && raw > 0 && durationSec > 0) {
              const sec = raw / 1_000_000;
              const pct = Math.min(96, Math.max(8, Math.round((sec / durationSec) * 100)));
              onProgress(pct, 'Encoding media stream...');
            }
          } else if (line.startsWith('progress=end')) {
            onProgress(98, 'Finalizing downloadable file...');
          }
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1600);
      });

      proc.on('error', (err) => {
        clearTimeout(timeoutHandle);
        reject(err);
      });

      proc.on('close', (code) => {
        clearTimeout(timeoutHandle);
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg conversion exited with code ${code}: ${stderrTail.trim().slice(-240)}`));
      });
    });
  }

  async function processJob(job: ConversionJobRecord): Promise<void> {
    const cfg = readSettings();
    const ttlMs = Math.max(5, cfg.artifactTtlMinutes) * 60_000;
    const baseName = sanitizeDownloadFilename(
      job.artistName && !job.title.toLowerCase().includes(job.artistName.toLowerCase())
        ? `${job.artistName} - ${job.title}`
        : job.title
    );

    job.status = 'processing';
    job.progress = 5;
    job.stage = 'Preparing audio...';
    job.errorMessage = undefined;
    job.updatedAt = new Date().toISOString();
    persistJobsToDisk();

    try {
      const srcStat = await fs.promises.stat(job.sourceFilePath);
      if (!srcStat.isFile() || srcStat.size <= 0) {
        throw new Error('Source media file is unavailable on server storage.');
      }

      const maxBytes = cfg.maxFileSizeMb * 1024 * 1024;
      if (srcStat.size > maxBytes) {
        throw new Error(`Source file exceeds the ${cfg.maxFileSizeMb} MB download processing limit.`);
      }

      // Case 1: Original quality download — stream directly without re-encoding,
      // except embed fresh ID3v2.3 metadata & cover art for MP3 songs (zero audio re-encode).
      if (job.format === 'original') {
        const srcExt = path.extname(job.sourceFilePath).toLowerCase() || '.mp3';
        const mime = MIME_BY_EXT[srcExt] || 'application/octet-stream';
        let finalPath = job.sourceFilePath;
        let finalSize = srcStat.size;
        let finalDuration: number | undefined;

        if (job.mediaType === 'song' && srcExt === '.mp3' && srcStat.size <= 40 * 1024 * 1024) {
          try {
            fs.mkdirSync(tempDir, { recursive: true });
            const outPath = path.resolve(tempDir, `${job.id}-orig.mp3`);
            if (outPath.startsWith(tempDir + path.sep)) {
              const songBuf = await fs.promises.readFile(job.sourceFilePath);
              const coverBuf = job.coverPath && fs.existsSync(job.coverPath)
                ? await fs.promises.readFile(job.coverPath).catch(() => null)
                : null;
              const coverMime =
                job.coverPath && path.extname(job.coverPath).toLowerCase() === '.png'
                  ? 'image/png'
                  : 'image/jpeg';
              const tagged = concatenateMp3WithId3({
                songBuffer: songBuf,
                title: job.title,
                artist: job.artistName || 'Zedvevo',
                albumArtist: job.albumArtist || job.artistName || 'Zedvevo',
                album: job.album || 'Zedvevo Release',
                genre: job.genre,
                year: job.year,
                copyright: job.copyright || 'Zedvevo',
                comment: job.alreadyHasJingle ? 'Zedvevo Branded Audio' : 'Zedvevo Authorized Download',
                coverBuffer: coverBuf,
                coverMime,
              });
              if (tagged.ok && tagged.buffer.length >= 512) {
                await fs.promises.writeFile(outPath, tagged.buffer);
                finalPath = outPath;
                finalSize = tagged.buffer.length;
                finalDuration = tagged.durationSec || undefined;
              }
            }
          } catch {
            // Fall back cleanly to original untouched file
          }
        }

        const expiresAtMs = Date.now() + ttlMs;
        job.outputPath = finalPath;
        job.outputFilename = `${baseName}${srcExt}`;
        job.outputMimeType = mime;
        job.outputSizeBytes = finalSize;
        if (finalDuration) job.outputDurationSec = finalDuration;
        job.signedToken = signDownloadToken(job.id, expiresAtMs);
        job.expiresAt = new Date(expiresAtMs).toISOString();
        job.progress = 100;
        job.stage = 'Ready to download';
        job.status = 'completed';
        job.updatedAt = new Date().toISOString();
        const stats = readStats();
        stats.completedConversions += 1;
        writeStats(stats);
        persistJobsToDisk();
        return;
      }

      fs.mkdirSync(tempDir, { recursive: true });
      const ffmpegOk = await isFfmpegAvailable();
      const probe = await probeMediaFile(job.sourceFilePath, cfg);
      const durationSec = probe.durationSec > 0 ? probe.durationSec : 180;

      // Case 2: MP3 Audio Output (from song with jingle OR video audio extraction)
      if (job.format === 'mp3') {
        const outPath = path.resolve(tempDir, `${job.id}.mp3`);
        if (!outPath.startsWith(tempDir + path.sep)) {
          throw new Error('Invalid output destination path.');
        }
        const bitrate = `${job.targetBitrateKbps || cfg.defaultAudioBitrateKbps || 192}k`;

        const hasJingle = Boolean(
          !job.alreadyHasJingle &&
            job.jinglePath &&
            fs.existsSync(job.jinglePath) &&
            job.mediaType === 'song'
        );
        const jingleVol =
          typeof job.jingleVolume === 'number' && Number.isFinite(job.jingleVolume)
            ? Math.min(1.5, Math.max(0.1, job.jingleVolume))
            : 0.92;
        const jinglePos: 'beginning' | 'end' | 'both' =
          job.jinglePosition === 'end' || job.jinglePosition === 'both'
            ? job.jinglePosition
            : 'beginning';

        const hasCover = Boolean(
          job.coverPath &&
            fs.existsSync(job.coverPath) &&
            ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(job.coverPath).toLowerCase())
        );

        const completePureNodeSongMp3 = async (): Promise<void> => {
          job.stage = hasJingle ? 'Mixing Zedvevo jingle...' : 'Preparing final MP3...';
          job.progress = 25;
          job.updatedAt = new Date().toISOString();
          persistJobsToDisk();

          const songBuf = await fs.promises.readFile(job.sourceFilePath);
          const jingleBuf = hasJingle && job.jinglePath
            ? await fs.promises.readFile(job.jinglePath).catch(() => null)
            : null;
          const coverBuf = hasCover && job.coverPath
            ? await fs.promises.readFile(job.coverPath).catch(() => null)
            : null;
          const coverMime =
            job.coverPath && path.extname(job.coverPath).toLowerCase() === '.png'
              ? 'image/png'
              : 'image/jpeg';

          let outBuffer: Buffer | null = null;
          let outDuration = durationSec;
          let jingleApplied = Boolean(job.alreadyHasJingle);

          const songFrames = extractCleanMp3Frames(songBuf);
          if (songFrames.isValidMp3 && songFrames.framesBuffer.length > 0) {
            job.progress = 65;
            job.stage = 'Preparing final MP3...';
            job.updatedAt = new Date().toISOString();

            if (jinglePos === 'beginning' || !jingleBuf) {
              const concat = concatenateMp3WithId3({
                jingleBuffer: jingleBuf,
                songBuffer: songBuf,
                title: job.title,
                artist: job.artistName || 'Zedvevo',
                albumArtist: job.albumArtist || job.artistName || 'Zedvevo',
                album: job.album || 'Zedvevo Release',
                genre: job.genre,
                year: job.year,
                copyright: job.copyright || 'Zedvevo',
                comment: jingleBuf || job.alreadyHasJingle ? 'Zedvevo Branded Audio' : 'Zedvevo Audio',
                coverBuffer: coverBuf,
                coverMime,
              });
              if (concat.ok && concat.buffer.length >= 512) {
                outBuffer = concat.buffer;
                outDuration = concat.durationSec || songFrames.durationSec || durationSec;
                jingleApplied = concat.jingleApplied || Boolean(job.alreadyHasJingle);
              }
            } else {
              const jingleFrames = extractCleanMp3Frames(jingleBuf);
              const id3 = buildId3v23Tag({
                title: job.title,
                artist: job.artistName || 'Zedvevo',
                albumArtist: job.albumArtist || job.artistName || 'Zedvevo',
                album: job.album || 'Zedvevo Release',
                genre: job.genre,
                year: job.year,
                copyright: job.copyright || 'Zedvevo',
                comment: jingleFrames.isValidMp3 || job.alreadyHasJingle ? 'Zedvevo Branded Audio' : 'Zedvevo Audio',
                coverBuffer: coverBuf,
                coverMime,
              });
              const parts: Buffer[] = [];
              if (id3.length > 0) parts.push(id3);
              if (jingleFrames.isValidMp3 && jingleFrames.framesBuffer.length > 0) {
                if (jinglePos === 'both') {
                  parts.push(jingleFrames.framesBuffer, songFrames.framesBuffer, jingleFrames.framesBuffer);
                  outDuration = songFrames.durationSec + jingleFrames.durationSec * 2;
                } else {
                  parts.push(songFrames.framesBuffer, jingleFrames.framesBuffer);
                  outDuration = songFrames.durationSec + jingleFrames.durationSec;
                }
                jingleApplied = true;
              } else {
                parts.push(songFrames.framesBuffer);
                outDuration = songFrames.durationSec;
              }
              outBuffer = Buffer.concat(parts);
            }
          }

          if (outBuffer && outBuffer.length >= 512) {
            await fs.promises.writeFile(outPath, outBuffer);
            const verifiedDur = probeMp3DurationSync(outBuffer) || outDuration;
            const expiresAtMs = Date.now() + ttlMs;
            job.outputPath = outPath;
            job.outputFilename = `${baseName} (${job.targetBitrateKbps || cfg.defaultAudioBitrateKbps}kbps).mp3`;
            job.outputMimeType = 'audio/mpeg';
            job.outputSizeBytes = outBuffer.length;
            job.outputDurationSec = verifiedDur;
            job.jingleMixed = jingleApplied;
            job.signedToken = signDownloadToken(job.id, expiresAtMs);
            job.expiresAt = new Date(expiresAtMs).toISOString();
            job.progress = 100;
            job.stage = 'Ready to download';
            job.status = 'completed';
            job.updatedAt = new Date().toISOString();
            const stats = readStats();
            stats.completedConversions += 1;
            writeStats(stats);
            persistJobsToDisk();
            return;
          }

          // Non-MP3 audio source when FFmpeg is absent: serve original audio cleanly instead of failing
          const srcExt = path.extname(job.sourceFilePath).toLowerCase() || '.mp3';
          const mime = MIME_BY_EXT[srcExt] || 'audio/mpeg';
          const expiresAtMs = Date.now() + ttlMs;
          job.outputPath = job.sourceFilePath;
          job.outputFilename = `${baseName}${srcExt}`;
          job.outputMimeType = mime;
          job.outputSizeBytes = srcStat.size;
          job.outputDurationSec = durationSec;
          job.jingleMixed = Boolean(job.alreadyHasJingle);
          job.signedToken = signDownloadToken(job.id, expiresAtMs);
          job.expiresAt = new Date(expiresAtMs).toISOString();
          job.progress = 100;
          job.stage = 'Ready to download (Original format)';
          job.status = 'completed';
          job.updatedAt = new Date().toISOString();
          const stats = readStats();
          stats.completedConversions += 1;
          writeStats(stats);
          persistJobsToDisk();
        };

        if (!ffmpegOk) {
          if (job.mediaType === 'video') {
            throw new Error('Video-to-MP3 extraction requires FFmpeg, which is unavailable on this server. Please download the MP4 video instead.');
          }
          await completePureNodeSongMp3();
          return;
        }

        const args: string[] = [];
        let expectedDurationSec = durationSec;
        if (job.mediaType === 'video') {
          job.stage = 'Preparing final MP3...';
          job.updatedAt = new Date().toISOString();
          args.push(
            '-i',
            job.sourceFilePath,
            '-vn',
            '-c:a',
            'libmp3lame',
            '-b:a',
            bitrate,
            '-ar',
            '44100',
            '-ac',
            '2',
            '-id3v2_version',
            '3',
            '-metadata',
            `title=${job.title}`,
            '-metadata',
            `artist=${job.artistName || 'Zedvevo'}`,
            '-metadata',
            `album=${job.album || 'Zedvevo Release'}`,
            '-metadata',
            'comment=Zedvevo Authorized Download',
            outPath
          );
        } else {
          job.stage = hasJingle ? 'Mixing Zedvevo jingle...' : 'Preparing final MP3...';
          job.progress = 12;
          job.updatedAt = new Date().toISOString();
          persistJobsToDisk();

          args.push('-i', job.sourceFilePath);
          let jingleIdx = -1;
          let coverIdx = -1;
          if (hasJingle && job.jinglePath) {
            jingleIdx = 1;
            args.push('-i', job.jinglePath);
            try {
              const jProbe = await probeMediaFile(job.jinglePath, cfg);
              if (jProbe.durationSec > 0) {
                expectedDurationSec += jinglePos === 'both' ? jProbe.durationSec * 2 : jProbe.durationSec;
              }
            } catch {
              // ignore probe error; FFmpeg handles stream duration
            }
          }
          if (hasCover && job.coverPath) {
            coverIdx = jingleIdx === 1 ? 2 : 1;
            args.push('-i', job.coverPath);
          }
          if (hasJingle && jingleIdx === 1) {
            const volStr = jingleVol.toFixed(2);
            const filterExpr =
              jinglePos === 'end'
                ? `[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[s];[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr}[j];[s][j]concat=n=2:v=0:a=1[aout]`
                : jinglePos === 'both'
                  ? `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr},asplit=2[j1][j2];[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[s];[j1][s][j2]concat=n=3:v=0:a=1[aout]`
                  : `[1:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr}[j];[0:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[s];[j][s]concat=n=2:v=0:a=1[aout]`;
            args.push('-filter_complex', filterExpr, '-map', '[aout]');
          } else {
            args.push('-map', '0:a:0');
          }
          if (hasCover && coverIdx > 0) {
            args.push(
              '-map',
              `${coverIdx}:0`,
              '-c:v',
              'mjpeg',
              '-q:v',
              '2',
              '-metadata:s:v',
              'title=Album cover',
              '-metadata:s:v',
              'comment=Cover (front)',
              '-disposition:v',
              'attached_pic'
            );
          }
          const cleanYear = (job.year || '').match(/\b(19\d{2}|20\d{2}|21\d{2})\b/)?.[1] || '';
          args.push(
            '-c:a',
            'libmp3lame',
            '-b:a',
            bitrate,
            '-ar',
            '44100',
            '-ac',
            '2',
            '-id3v2_version',
            '3',
            '-write_id3v1',
            '1',
            '-metadata',
            `title=${job.title}`,
            '-metadata',
            `artist=${job.artistName || 'Zedvevo'}`,
            '-metadata',
            `album_artist=${job.albumArtist || job.artistName || 'Zedvevo'}`,
            '-metadata',
            `album=${job.album || 'Zedvevo Release'}`,
            ...(job.genre ? ['-metadata', `genre=${job.genre}`] : []),
            ...(cleanYear ? ['-metadata', `date=${cleanYear}`, '-metadata', `year=${cleanYear}`] : []),
            '-metadata',
            `copyright=${job.copyright || 'Zedvevo'}`,
            '-metadata',
            `comment=${hasJingle || job.alreadyHasJingle ? 'Zedvevo Branded Audio' : 'Zedvevo Audio'}`,
            outPath
          );
        }

        try {
          await runFfmpegWithProgress(args, expectedDurationSec, (pct) => {
            job.progress = pct;
            job.stage =
              pct >= 88
                ? 'Preparing final MP3...'
                : hasJingle
                  ? 'Mixing Zedvevo jingle...'
                  : 'Preparing final MP3...';
            job.updatedAt = new Date().toISOString();
          });
        } catch (ffmpegErr) {
          if (job.mediaType === 'song' && isFfmpegUnavailableError(ffmpegErr)) {
            cachedFfmpeg = false;
            cachedFfmpegCheckedAt = Date.now();
            resolvedFfmpegBin = null;
            await completePureNodeSongMp3();
            return;
          }
          throw ffmpegErr;
        }

        const outStat = await fs.promises.stat(outPath);
        if (!outStat.isFile() || outStat.size < 1024) {
          throw new Error('Converted MP3 file is empty or invalid.');
        }
        // Verify resulting output is genuinely playable (ffprobe or pure-Node MP3 parser)
        const outProbe = await probeMediaFile(outPath, cfg);
        let verifiedDurationSec = outProbe.durationSec;
        if (verifiedDurationSec <= 0 && outStat.size <= 40 * 1024 * 1024) {
          try {
            verifiedDurationSec = probeMp3DurationSync(await fs.promises.readFile(outPath));
          } catch {
            // ignore
          }
        }
        if (!outProbe.ok || (verifiedDurationSec <= 0 && durationSec > 2)) {
          throw new Error('Output audio verification failed. Please retry.');
        }

        const expiresAtMs = Date.now() + ttlMs;
        job.outputPath = outPath;
        job.outputFilename = `${baseName} (${job.targetBitrateKbps || cfg.defaultAudioBitrateKbps}kbps).mp3`;
        job.outputMimeType = 'audio/mpeg';
        job.outputSizeBytes = outStat.size;
        job.outputDurationSec = verifiedDurationSec || expectedDurationSec;
        job.jingleMixed = hasJingle || Boolean(job.alreadyHasJingle);
        job.signedToken = signDownloadToken(job.id, expiresAtMs);
        job.expiresAt = new Date(expiresAtMs).toISOString();
        job.progress = 100;
        job.stage = 'Ready to download';
        job.status = 'completed';
        job.updatedAt = new Date().toISOString();
        const stats = readStats();
        stats.completedConversions += 1;
        writeStats(stats);
        persistJobsToDisk();
        return;
      }

      // Case 3: MP4 Video Output (Android Chrome & iOS Safari compatible H.264/AAC +faststart)
      const outPath = path.resolve(tempDir, `${job.id}.mp4`);
      if (!outPath.startsWith(tempDir + path.sep)) {
        throw new Error('Invalid output destination path.');
      }

      const srcExt = path.extname(job.sourceFilePath).toLowerCase();
      const needsTranscode =
        srcExt !== '.mp4' ||
        (job.targetHeight && probe.height && job.targetHeight < probe.height) ||
        (probe.videoCodec && probe.videoCodec !== 'h264');

      if (!needsTranscode) {
        const expiresAtMs = Date.now() + ttlMs;
        job.outputPath = job.sourceFilePath;
        job.outputFilename = `${baseName} (${probe.height ? `${probe.height}p` : 'HD'}).mp4`;
        job.outputMimeType = 'video/mp4';
        job.outputSizeBytes = srcStat.size;
        job.signedToken = signDownloadToken(job.id, expiresAtMs);
        job.expiresAt = new Date(expiresAtMs).toISOString();
        job.progress = 100;
        job.stage = 'Ready to download';
        job.status = 'completed';
        job.updatedAt = new Date().toISOString();
        const stats = readStats();
        stats.completedConversions += 1;
        writeStats(stats);
        persistJobsToDisk();
        return;
      }

      if (!ffmpegOk) {
        if (srcExt === '.mp4') {
          const expiresAtMs = Date.now() + ttlMs;
          job.outputPath = job.sourceFilePath;
          job.outputFilename = `${baseName} (${probe.height ? `${probe.height}p` : 'HD'}).mp4`;
          job.outputMimeType = 'video/mp4';
          job.outputSizeBytes = srcStat.size;
          job.signedToken = signDownloadToken(job.id, expiresAtMs);
          job.expiresAt = new Date(expiresAtMs).toISOString();
          job.progress = 100;
          job.stage = 'Ready to download (Original MP4)';
          job.status = 'completed';
          job.updatedAt = new Date().toISOString();
          const stats = readStats();
          stats.completedConversions += 1;
          writeStats(stats);
          persistJobsToDisk();
          return;
        }
        throw new Error('Video transcoding to MP4 requires FFmpeg on the server. Please download the Original file option instead.');
      }

      const videoArgs: string[] = ['-i', job.sourceFilePath];
      if (job.targetHeight && job.targetHeight > 0) {
        videoArgs.push('-vf', `scale=-2:${Math.min(1080, Math.max(240, job.targetHeight))}`);
      }
      videoArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        cfg.defaultVideoPreset || 'veryfast',
        '-crf',
        job.targetHeight && job.targetHeight <= 480 ? '25' : '22',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-ac',
        '2',
        '-metadata',
        `title=${job.title}`,
        '-metadata',
        `artist=${job.artistName || 'Zedvevo'}`,
        '-metadata',
        'comment=Zedvevo Authorized Video',
        outPath
      );

      await runFfmpegWithProgress(videoArgs, durationSec, (pct, stage) => {
        job.progress = pct;
        job.stage = stage;
        job.updatedAt = new Date().toISOString();
      });

      const outStat = await fs.promises.stat(outPath);
      if (!outStat.isFile() || outStat.size < 1024) {
        throw new Error('Converted MP4 file is empty or invalid.');
      }

      const expiresAtMs = Date.now() + ttlMs;
      job.outputPath = outPath;
      job.outputFilename = `${baseName} (${job.targetHeight ? `${job.targetHeight}p` : 'HD'}).mp4`;
      job.outputMimeType = 'video/mp4';
      job.outputSizeBytes = outStat.size;
      job.signedToken = signDownloadToken(job.id, expiresAtMs);
      job.expiresAt = new Date(expiresAtMs).toISOString();
      job.progress = 100;
      job.stage = 'Ready to download';
      job.status = 'completed';
      job.updatedAt = new Date().toISOString();
      const stats = readStats();
      stats.completedConversions += 1;
      writeStats(stats);
      persistJobsToDisk();
    } catch (err) {
      job.status = 'failed';
      job.progress = 0;
      job.stage = 'Conversion failed';
      job.errorMessage = err instanceof Error ? err.message : 'Media conversion failed.';
      job.updatedAt = new Date().toISOString();
      const stats = readStats();
      stats.failedConversions += 1;
      writeStats(stats);
      persistJobsToDisk();
    }
  }

  function createJob(params: Omit<ConversionJobRecord, 'id' | 'status' | 'progress' | 'stage' | 'downloadCount' | 'createdAt' | 'updatedAt'>): ConversionJobRecord {
    const job: ConversionJobRecord = {
      ...params,
      id: `dlj_${crypto.randomBytes(10).toString('hex')}`,
      status: 'queued',
      progress: 0,
      stage: 'Queued for processing...',
      downloadCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    jobsMap.set(job.id, job);
    persistJobsToDisk();
    // Run asynchronously so client can poll live FFmpeg progress immediately
    void processJob(job);
    return job;
  }

  function retryJob(jobId: string): ConversionJobRecord | null {
    const job = jobsMap.get(jobId);
    if (!job) return null;
    if (job.status === 'processing') return job;
    job.status = 'queued';
    job.progress = 0;
    job.stage = 'Retrying conversion...';
    job.errorMessage = undefined;
    job.updatedAt = new Date().toISOString();
    persistJobsToDisk();
    void processJob(job);
    return job;
  }

  function getJob(jobId: string): ConversionJobRecord | null {
    return jobsMap.get(jobId) || null;
  }

  function listJobs(limit = 60): ConversionJobRecord[] {
    return Array.from(jobsMap.values())
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }

  function serializePublicJob(job: ConversionJobRecord) {
    const isExpired = Boolean(job.expiresAt && Date.parse(job.expiresAt) <= Date.now());
    const outputExists = Boolean(job.outputPath && fs.existsSync(job.outputPath));
    const downloadUrl =
      job.status === 'completed' && !isExpired && outputExists && job.signedToken
        ? `/api/downloads/stream/${encodeURIComponent(job.id)}?token=${encodeURIComponent(job.signedToken)}`
        : undefined;

    return {
      id: job.id,
      mediaId: job.mediaId,
      mediaType: job.mediaType,
      title: job.title,
      artistName: job.artistName,
      format: job.format,
      qualityId: job.qualityId,
      qualityLabel: job.qualityLabel,
      status: isExpired ? 'failed' : job.status,
      progress: job.progress,
      stage: isExpired ? 'Download link expired' : job.stage,
      outputFilename: job.outputFilename,
      outputMimeType: job.outputMimeType,
      outputSizeBytes: job.outputSizeBytes,
      outputDurationSec: job.outputDurationSec,
      jingleMixed: Boolean(job.jingleMixed),
      downloadUrl,
      expiresAt: job.expiresAt,
      errorMessage: isExpired ? 'This temporary file has expired. Click Retry to regenerate it.' : job.errorMessage,
      downloadCount: job.downloadCount,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  }

  const eventsFile = path.resolve(options.dataDir, 'download-events.json');
  let memoryEvents: DownloadEventLogRecord[] | null = null;

  function readEvents(limit = 100): DownloadEventLogRecord[] {
    try {
      if (fs.existsSync(eventsFile)) {
        const parsed = JSON.parse(fs.readFileSync(eventsFile, 'utf8')) as DownloadEventLogRecord[];
        if (Array.isArray(parsed)) {
          memoryEvents = parsed;
          return parsed.slice(0, limit);
        }
      }
    } catch {
      // ignore
    }
    return (memoryEvents || []).slice(0, limit);
  }

  function logEvent(input: Omit<DownloadEventLogRecord, 'id' | 'createdAt'>): DownloadEventLogRecord {
    const rec: DownloadEventLogRecord = {
      ...input,
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date().toISOString(),
    };
    const next = [rec, ...readEvents(200)].slice(0, 200);
    memoryEvents = next;
    try {
      fs.mkdirSync(options.dataDir, { recursive: true });
      const tmp = `${eventsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, eventsFile);
    } catch {
      // non-fatal
    }
    return rec;
  }

  async function cleanupExpiredArtifacts(forceAllTemp = false): Promise<{ removedFiles: number; reclaimedBytes: number }> {
    let removedFiles = 0;
    let reclaimedBytes = 0;
    const now = Date.now();
    try {
      if (!fs.existsSync(tempDir)) return { removedFiles: 0, reclaimedBytes: 0 };
      const files = await fs.promises.readdir(tempDir);
      const activePaths = new Set<string>();
      for (const job of jobsMap.values()) {
        const expMs = job.expiresAt ? Date.parse(job.expiresAt) : 0;
        if (!forceAllTemp && job.outputPath && expMs > now && job.outputPath.startsWith(tempDir + path.sep)) {
          activePaths.add(job.outputPath);
        } else if (job.outputPath && job.outputPath.startsWith(tempDir + path.sep) && (forceAllTemp || (expMs > 0 && expMs <= now))) {
          job.outputPath = undefined;
          job.signedToken = undefined;
        }
      }
      for (const file of files) {
        const full = path.resolve(tempDir, file);
        if (!full.startsWith(tempDir + path.sep)) continue;
        if (!forceAllTemp && activePaths.has(full)) continue;
        try {
          const st = await fs.promises.stat(full);
          if (st.isFile() && (forceAllTemp || now - st.mtimeMs > 15 * 60_000)) {
            await fs.promises.unlink(full);
            removedFiles += 1;
            reclaimedBytes += st.size;
          }
        } catch {
          // ignore
        }
      }
      persistJobsToDisk();
    } catch {
      // ignore
    }
    return { removedFiles, reclaimedBytes };
  }

  async function getTempStorageUsage(): Promise<{ files: number; bytes: number; tempDir: string }> {
    let files = 0;
    let bytes = 0;
    try {
      if (!fs.existsSync(tempDir)) return { files: 0, bytes: 0, tempDir };
      const entries = await fs.promises.readdir(tempDir);
      for (const entry of entries) {
        const full = path.resolve(tempDir, entry);
        if (!full.startsWith(tempDir + path.sep)) continue;
        try {
          const st = await fs.promises.stat(full);
          if (st.isFile()) {
            files += 1;
            bytes += st.size;
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    return { files, bytes, tempDir };
  }

  // Automatic periodic cleanup of temporary conversion artifacts
  const cleanupTimer = setInterval(() => {
    void cleanupExpiredArtifacts(false);
  }, 10 * 60_000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  return {
    isFfmpegAvailable,
    readSettings,
    writeSettings,
    readStats,
    checkAndRecordDailyLimit,
    incrementDownloadStat,
    verifyDownloadToken,
    probeMediaFile,
    createJob,
    retryJob,
    getJob,
    listJobs,
    serializePublicJob,
    cleanupExpiredArtifacts,
    getTempStorageUsage,
    persistJobsToDisk,
    readEvents,
    logEvent,
  };
}
