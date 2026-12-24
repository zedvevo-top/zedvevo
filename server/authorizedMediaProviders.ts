import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';

export type AuthorizedMediaProvider =
  | 'zedvevo'
  | 'supabase'
  | 'internet_archive'
  | 'audius'
  | 'jamendo'
  | 'direct_url'
  | 'youtube'
  | 'unsupported';

export type DownloadAuthorizationStatus =
  | 'authorized_zedvevo'
  | 'authorized_direct'
  | 'licensed_provider'
  | 'preview_only'
  | 'disabled_by_creator'
  | 'missing_source'
  | 'not_supported';

export interface AuthorizedAlternativeItem {
  id: string;
  provider: 'internet_archive' | 'audius' | 'jamendo';
  providerLabel: string;
  title: string;
  artistName: string;
  thumbnailUrl?: string;
  duration?: string;
  durationSec?: number;
  mediaKind: 'audio' | 'video';
  format: string;
  license: string;
  downloadUrl: string;
  sourcePageUrl: string;
  sizeBytes?: number;
}

export interface ResolvedExternalSource {
  ok: boolean;
  provider: AuthorizedMediaProvider;
  authorizationStatus: DownloadAuthorizationStatus;
  title?: string;
  artistName?: string;
  description?: string;
  thumbnailUrl?: string;
  duration?: string;
  mediaKind?: 'audio' | 'video';
  downloadUrl?: string;
  sourcePageUrl?: string;
  license?: string;
  mimeType?: string;
  sizeBytes?: number;
  reason?: string;
  httpStatus?: number;
}

export interface DownloadLogMeta {
  provider: string;
  url?: string;
  status?: number | string;
  reason: string;
  mediaId?: string;
}

const MAX_DOWNLOAD_BYTES = 190 * 1024 * 1024;
const DIRECT_MEDIA_EXT_RE = /\.(mp3|wav|m4a|aac|ogg|flac|mp4|webm|mov|m4v)(\?.*)?$/i;
const AUDIO_EXT_SET = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
const VIDEO_EXT_SET = new Set(['.mp4', '.webm', '.mov', '.m4v']);

const RESTRICTED_DRM_HOSTS = [
  'youtube.com',
  'youtu.be',
  'googlevideo.com',
  'ytimg.com',
  'tiktok.com',
  'vm.tiktok.com',
  'facebook.com',
  'fb.watch',
  'instagram.com',
  'spotify.com',
  'music.apple.com',
  'netflix.com',
  'vimeo.com',
  'dailymotion.com',
  'twitch.tv',
];

export function logDownloaderEvent(level: 'info' | 'warn' | 'error', meta: DownloadLogMeta): void {
  let host = 'local';
  if (meta.url) {
    try {
      host = new URL(meta.url).hostname.toLowerCase();
    } catch {
      host = meta.url.startsWith('/') ? 'local' : 'invalid-url';
    }
  }
  const line = `[downloader] provider=${meta.provider} host=${host} status=${meta.status ?? 'n/a'}${meta.mediaId ? ` mediaId=${meta.mediaId}` : ''} reason=${meta.reason}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 (::ffff:127.0.0.1)
  const mappedMatch = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  const checkIp = mappedMatch ? mappedMatch[1] : ip;

  const ipVersion = net.isIP(checkIp);
  if (ipVersion === 4) {
    const parts = checkIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // Private
    if (a === 192 && b === 168) return true; // Private
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (ipVersion === 6) {
    if (checkIp === '::' || checkIp === '::1') return true;
    if (checkIp.startsWith('fc') || checkIp.startsWith('fd')) return true; // Unique local
    if (checkIp.startsWith('fe80') || checkIp.startsWith('fe90') || checkIp.startsWith('fea0') || checkIp.startsWith('feb0')) return true; // Link-local
    if (checkIp.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

export function isRestrictedDrmHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return RESTRICTED_DRM_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

export function detectProviderFromUrl(rawUrl: string): AuthorizedMediaProvider {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'unsupported';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/uploads/')) return 'zedvevo';

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'unsupported';
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host.endsWith('.youtu.be')) {
    return 'youtube';
  }
  if (/^[a-z0-9-]+\.supabase\.co$/i.test(host) && parsed.pathname.includes('/storage/v1/object/')) {
    return 'supabase';
  }
  if (host === 'archive.org' || host.endsWith('.archive.org')) {
    return 'internet_archive';
  }
  if (host === 'audius.co' || host.endsWith('.audius.co')) {
    return 'audius';
  }
  if (host === 'jamendo.com' || host.endsWith('.jamendo.com')) {
    return 'jamendo';
  }
  if (isRestrictedDrmHost(host)) {
    return 'unsupported';
  }
  if (parsed.protocol === 'https:' && DIRECT_MEDIA_EXT_RE.test(parsed.pathname)) {
    return 'direct_url';
  }
  if (parsed.protocol === 'https:') {
    return 'direct_url';
  }
  return 'unsupported';
}

export function hasDirectMediaExtension(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return DIRECT_MEDIA_EXT_RE.test(parsed.pathname);
  } catch {
    return DIRECT_MEDIA_EXT_RE.test(rawUrl);
  }
}

export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  options?: { allowHttpForKnownArchive?: boolean }
): Promise<{ ok: boolean; parsed?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }

  const allowedProto = parsed.protocol === 'https:' || (options?.allowHttpForKnownArchive && parsed.protocol === 'http:');
  if (!allowedProto) {
    return { ok: false, reason: 'Only HTTPS media URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded credentials in media URLs are not allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, reason: 'Local or internal hostnames are blocked for security.' };
  }
  if (isRestrictedDrmHost(host)) {
    return { ok: false, reason: 'This platform restricts direct downloading and is only supported for preview.' };
  }
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, reason: 'Private or loopback IP addresses are blocked for security.' };
    }
    return { ok: true, parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      return { ok: false, reason: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return { ok: false, reason: 'Resolved address points to a restricted network range.' };
      }
    }
  } catch {
    return { ok: false, reason: 'Unable to resolve media host DNS.' };
  }

  return { ok: true, parsed };
}

export async function safePublicFetch(
  rawUrl: string,
  init: RequestInit & { maxRedirects?: number; timeoutMs?: number } = {}
): Promise<Response> {
  const maxRedirects = init.maxRedirects ?? 5;
  const timeoutMs = init.timeoutMs ?? 20_000;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await assertSafePublicHttpsUrl(currentUrl);
    if (!check.ok || !check.parsed) {
      throw new Error(check.reason || 'Blocked outbound media URL.');
    }

    const res = await fetch(check.parsed.toString(), {
      ...init,
      redirect: 'manual',
      signal: init.signal || AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'ZedvevoMediaResolver/1.0 (+https://zedvevo.xyz)',
        ...(init.headers || {}),
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Redirect response (${res.status}) missing Location header.`);
      }
      const nextUrl = new URL(location, check.parsed).toString();
      currentUrl = nextUrl;
      continue;
    }

    return res;
  }

  throw new Error('Too many redirects while fetching remote media.');
}

function formatDurationSeconds(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseDurationLike(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const parts = trimmed.split(':').map(Number);
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) return parts[0] * 60 + parts[1];
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

function looksLikeValidMediaMagicBytes(buf: Buffer, ext: string, contentType: string): boolean {
  if (buf.length < 16) return false;
  const headText = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<!doctype') || headText.startsWith('<html') || headText.startsWith('{') || headText.startsWith('[')) {
    return false;
  }
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain') || ct.includes('text/xml')) {
    return false;
  }
  // Common audio/video magic signatures
  if (buf.subarray(0, 3).toString('ascii') === 'ID3') return true; // MP3 ID3v2
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true; // MP3/AAC ADTS sync
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return true; // WAV
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') return true; // OGG
  if (buf.subarray(0, 4).toString('ascii') === 'fLaC') return true; // FLAC
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return true; // MP4 / M4A / MOV
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return true; // WebM/MKV
  // Accept octet-stream only if known media extension and not text/markup
  if (AUDIO_EXT_SET.has(ext) || VIDEO_EXT_SET.has(ext)) {
    return ct.startsWith('audio/') || ct.startsWith('video/') || ct === '' || ct.includes('octet-stream');
  }
  return ct.startsWith('audio/') || ct.startsWith('video/');
}

function inferMediaExt(urlStr: string, contentType: string): string {
  try {
    const pathname = new URL(urlStr).pathname;
    const match = pathname.match(/\.(mp3|wav|m4a|aac|ogg|flac|mp4|webm|mov|m4v)$/i);
    if (match) return `.${match[1].toLowerCase()}`;
  } catch {
    // ignore
  }
  const ct = contentType.toLowerCase();
  if (ct.includes('audio/mpeg') || ct.includes('audio/mp3')) return '.mp3';
  if (ct.includes('audio/wav') || ct.includes('audio/x-wav')) return '.wav';
  if (ct.includes('audio/mp4') || ct.includes('audio/m4a') || ct.includes('audio/aac')) return '.m4a';
  if (ct.includes('audio/ogg')) return '.ogg';
  if (ct.includes('audio/flac')) return '.flac';
  if (ct.includes('video/webm')) return '.webm';
  if (ct.includes('video/quicktime')) return '.mov';
  if (ct.includes('video/mp4')) return '.mp4';
  return '.mp3';
}

export async function downloadAuthorizedRemoteMediaToDir(params: {
  url: string;
  targetDir: string;
  provider: string;
  mediaId?: string;
}): Promise<{ ok: boolean; filePath?: string; mimeType?: string; sizeBytes?: number; httpStatus?: number; error?: string }> {
  const { url, targetDir, provider, mediaId } = params;
  const safety = await assertSafePublicHttpsUrl(url);
  if (!safety.ok) {
    logDownloaderEvent('warn', { provider, url, status: 'blocked', reason: safety.reason || 'URL blocked', mediaId });
    return { ok: false, httpStatus: 403, error: safety.reason || 'Media URL is blocked for security reasons.' };
  }

  const cacheHash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 18);
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const existingEntries = fs.readdirSync(targetDir).filter((f) => f.startsWith(`ext_${cacheHash}.`) && !f.endsWith('.tmp'));
    if (existingEntries.length > 0) {
      const candidate = path.resolve(targetDir, existingEntries[0]);
      if (candidate.startsWith(path.resolve(targetDir) + path.sep)) {
        const st = fs.statSync(candidate);
        if (st.isFile() && st.size > 512) {
          const ext = path.extname(candidate).toLowerCase();
          return {
            ok: true,
            filePath: candidate,
            sizeBytes: st.size,
            mimeType: VIDEO_EXT_SET.has(ext) ? 'video/mp4' : 'audio/mpeg',
          };
        }
      }
    }
  } catch {
    // proceed to download
  }

  try {
    const res = await safePublicFetch(url, {
      method: 'GET',
      timeoutMs: 90_000,
    });
    if (!res.ok) {
      const reason = `Upstream returned HTTP ${res.status}`;
      logDownloaderEvent('warn', { provider, url, status: res.status, reason, mediaId });
      return { ok: false, httpStatus: res.status, error: reason };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/xml')) {
      const reason = `Upstream returned non-media content-type (${ct || 'unknown'})`;
      logDownloaderEvent('warn', { provider, url, status: res.status, reason, mediaId });
      return { ok: false, httpStatus: 415, error: reason };
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_DOWNLOAD_BYTES) {
      const reason = `Remote media exceeds 190 MB limit (${Math.round(contentLength / (1024 * 1024))} MB)`;
      logDownloaderEvent('warn', { provider, url, status: 413, reason, mediaId });
      return { ok: false, httpStatus: 413, error: reason };
    }

    if (!res.body) {
      return { ok: false, httpStatus: 502, error: 'Upstream response body was empty.' };
    }

    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_DOWNLOAD_BYTES) {
          await reader.cancel().catch(() => {});
          logDownloaderEvent('warn', { provider, url, status: 413, reason: 'Stream exceeded 190 MB limit', mediaId });
          return { ok: false, httpStatus: 413, error: 'Remote media file exceeds the 190 MB size limit.' };
        }
        chunks.push(Buffer.from(value));
      }
    }

    const buf = Buffer.concat(chunks);
    const ext = inferMediaExt(url, ct);
    if (!looksLikeValidMediaMagicBytes(buf, ext, ct)) {
      const reason = 'Downloaded payload did not match valid audio/video file format.';
      logDownloaderEvent('warn', { provider, url, status: 415, reason, mediaId });
      return { ok: false, httpStatus: 415, error: reason };
    }

    fs.mkdirSync(targetDir, { recursive: true });
    const cacheFile = path.resolve(targetDir, `ext_${cacheHash}${ext}`);
    if (!cacheFile.startsWith(path.resolve(targetDir) + path.sep)) {
      return { ok: false, httpStatus: 400, error: 'Invalid cache target path.' };
    }
    const tmpPath = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpPath, buf);
    await fs.promises.rename(tmpPath, cacheFile);

    logDownloaderEvent('info', { provider, url, status: res.status, reason: `Downloaded ${buf.length} bytes (${ext})`, mediaId });
    return {
      ok: true,
      filePath: cacheFile,
      sizeBytes: buf.length,
      httpStatus: res.status,
      mimeType: ct.split(';')[0] || (VIDEO_EXT_SET.has(ext) ? 'video/mp4' : 'audio/mpeg'),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Remote download failed.';
    logDownloaderEvent('error', { provider, url, status: 'error', reason, mediaId });
    return { ok: false, httpStatus: 502, error: reason };
  }
}

// --- Audius Public Discovery API (artist-authorized downloadable tracks) ---
let cachedAudiusHost = '';
let cachedAudiusHostAt = 0;

async function getAudiusDiscoveryHost(): Promise<string> {
  if (cachedAudiusHost && Date.now() - cachedAudiusHostAt < 10 * 60_000) {
    return cachedAudiusHost;
  }
  const res = await safePublicFetch('https://api.audius.co', { timeoutMs: 5_000 });
  if (!res.ok) throw new Error(`Audius directory HTTP ${res.status}`);
  const data = (await res.json().catch(() => ({}))) as { data?: string[] };
  const host = Array.isArray(data?.data) ? data.data.find((h) => typeof h === 'string' && h.startsWith('https://')) : '';
  if (!host) throw new Error('No healthy Audius discovery host found.');
  cachedAudiusHost = host.replace(/\/$/, '');
  cachedAudiusHostAt = Date.now();
  return cachedAudiusHost;
}

export async function searchAudiusDownloadableTracks(query: string, limit = 4): Promise<AuthorizedAlternativeItem[]> {
  const cleanQ = query.trim().slice(0, 100);
  if (!cleanQ) return [];
  try {
    const host = await getAudiusDiscoveryHost();
    const url = `${host}/v1/tracks/search?query=${encodeURIComponent(cleanQ)}&app_name=zedvevo`;
    const res = await safePublicFetch(url, { timeoutMs: 6_500 });
    if (!res.ok) {
      logDownloaderEvent('warn', { provider: 'audius', url, status: res.status, reason: 'Search request failed' });
      return [];
    }
    const json = (await res.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        title?: string;
        permalink?: string;
        duration?: number;
        is_downloadable?: boolean;
        is_stream_gated?: boolean;
        download_conditions?: unknown;
        download?: { is_downloadable?: boolean; cid?: string; url?: string } | null;
        stream?: { url?: string } | null;
        user?: { name?: string; handle?: string };
        artwork?: { '480x480'?: string; '1000x1000'?: string; '150x150'?: string };
      }>;
    };
    const items = Array.isArray(json.data) ? json.data : [];
    const results: AuthorizedAlternativeItem[] = [];
    for (const track of items) {
      const isUnlockedDownload = Boolean(
        (track.is_downloadable || track.download?.is_downloadable) &&
          !track.download_conditions &&
          !track.is_stream_gated
      );
      if (!isUnlockedDownload || !track.id || !track.title) continue;
      // Only use Audius /download endpoint when Audius supplies download.url; otherwise use /stream
      // strictly because the creator explicitly enabled is_downloadable with no gating.
      const dlUrl = track.download?.url
        ? `${host}/v1/tracks/${encodeURIComponent(track.id)}/download?app_name=zedvevo`
        : `${host}/v1/tracks/${encodeURIComponent(track.id)}/stream?app_name=zedvevo`;
      results.push({
        id: `audius_${track.id}`,
        provider: 'audius',
        providerLabel: 'Audius (Creator Download)',
        title: String(track.title).slice(0, 140),
        artistName: String(track.user?.name || track.user?.handle || 'Audius Artist').slice(0, 100),
        thumbnailUrl: track.artwork?.['480x480'] || track.artwork?.['1000x1000'] || track.artwork?.['150x150'],
        duration: formatDurationSeconds(track.duration),
        durationSec: typeof track.duration === 'number' ? track.duration : undefined,
        mediaKind: 'audio',
        format: 'MP3',
        license: 'Artist-authorized direct download',
        downloadUrl: dlUrl,
        sourcePageUrl: track.permalink ? `https://audius.co${track.permalink}` : `https://audius.co`,
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch (err) {
    logDownloaderEvent('warn', { provider: 'audius', reason: err instanceof Error ? err.message : 'Audius search error' });
    return [];
  }
}

export async function resolveAudiusTrackUrl(rawUrl: string): Promise<ResolvedExternalSource | null> {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.toLowerCase().includes('audius.co')) return null;
    const host = await getAudiusDiscoveryHost();

    // Direct discovery API download/stream URL
    const directIdMatch = parsed.pathname.match(/^\/v1\/tracks\/([^/?#]+)(?:\/download|\/stream)?/i);
    if (directIdMatch) {
      const trackId = decodeURIComponent(directIdMatch[1]);
      const metaRes = await safePublicFetch(`${host}/v1/tracks/${encodeURIComponent(trackId)}?app_name=zedvevo`, {
        timeoutMs: 6_000,
      });
      if (!metaRes.ok) {
        return {
          ok: false,
          provider: 'audius',
          authorizationStatus: 'not_supported',
          httpStatus: metaRes.status,
          reason: `Audius API returned HTTP ${metaRes.status} for this track.`,
        };
      }
      const metaJson = (await metaRes.json().catch(() => ({}))) as {
        data?: {
          id?: string;
          title?: string;
          description?: string;
          duration?: number;
          is_downloadable?: boolean;
          is_stream_gated?: boolean;
          download_conditions?: unknown;
          download?: { is_downloadable?: boolean; url?: string } | null;
          user?: { name?: string };
          artwork?: { '480x480'?: string; '1000x1000'?: string };
          permalink?: string;
        };
      };
      const t = metaJson.data;
      if (!t?.id) return null;
      const dlAllowed = Boolean(
        (t.is_downloadable || t.download?.is_downloadable) &&
          !t.download_conditions &&
          !t.is_stream_gated
      );
      const resolvedAudUrl = t.download?.url
        ? `${host}/v1/tracks/${encodeURIComponent(t.id)}/download?app_name=zedvevo`
        : `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=zedvevo`;
      return {
        ok: dlAllowed,
        provider: 'audius',
        authorizationStatus: dlAllowed ? 'licensed_provider' : 'disabled_by_creator',
        title: t.title,
        artistName: t.user?.name || 'Audius Artist',
        description: t.description || '',
        thumbnailUrl: t.artwork?.['1000x1000'] || t.artwork?.['480x480'],
        duration: formatDurationSeconds(t.duration),
        mediaKind: 'audio',
        downloadUrl: dlAllowed ? resolvedAudUrl : undefined,
        sourcePageUrl: t.permalink ? `https://audius.co${t.permalink}` : rawUrl,
        license: 'Audius Creator Download',
        reason: dlAllowed ? undefined : 'The artist has disabled or restricted downloads for this Audius track.',
      };
    }

    // Standard audius.co/<handle>/<slug> permalink
    if (parsed.hostname.toLowerCase() === 'audius.co' || parsed.hostname.toLowerCase() === 'www.audius.co') {
      const resolveUrl = `${host}/v1/resolve?url=${encodeURIComponent(rawUrl)}&app_name=zedvevo`;
      const res = await safePublicFetch(resolveUrl, { timeoutMs: 7_000 });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => ({}))) as {
        data?: {
          id?: string;
          title?: string;
          description?: string;
          duration?: number;
          is_downloadable?: boolean;
          is_stream_gated?: boolean;
          download_conditions?: unknown;
          download?: { is_downloadable?: boolean; url?: string } | null;
          user?: { name?: string };
          artwork?: { '480x480'?: string; '1000x1000'?: string };
        };
      };
      const t = json.data;
      if (!t?.id) return null;
      const dlAllowed = Boolean(
        (t.is_downloadable || t.download?.is_downloadable) &&
          !t.download_conditions &&
          !t.is_stream_gated
      );
      const resolvedAudUrl = t.download?.url
        ? `${host}/v1/tracks/${encodeURIComponent(t.id)}/download?app_name=zedvevo`
        : `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=zedvevo`;
      return {
        ok: dlAllowed,
        provider: 'audius',
        authorizationStatus: dlAllowed ? 'licensed_provider' : 'disabled_by_creator',
        title: t.title,
        artistName: t.user?.name || 'Audius Artist',
        description: t.description || '',
        thumbnailUrl: t.artwork?.['1000x1000'] || t.artwork?.['480x480'],
        duration: formatDurationSeconds(t.duration),
        mediaKind: 'audio',
        downloadUrl: dlAllowed ? resolvedAudUrl : undefined,
        sourcePageUrl: rawUrl,
        license: 'Audius Creator Download',
        reason: dlAllowed ? undefined : 'The artist has disabled or restricted downloads for this Audius track.',
      };
    }
  } catch (err) {
    logDownloaderEvent('warn', { provider: 'audius', url: rawUrl, reason: err instanceof Error ? err.message : 'resolve failed' });
  }
  return null;
}

// --- Internet Archive (Public Domain & Creative Commons Audio/Video) ---
export async function searchInternetArchiveMedia(query: string, limit = 4): Promise<AuthorizedAlternativeItem[]> {
  const cleanQ = query.replace(/[^\w\s-]/g, ' ').trim().slice(0, 80);
  if (!cleanQ) return [];
  try {
    const lucene = `(${cleanQ.split(/\s+/).filter(Boolean).slice(0, 5).map((w) => `title:${w}`).join(' OR ')}) AND (mediatype:audio OR mediatype:movies) AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=mediatype&fl[]=licenseurl&rows=${Math.min(limit * 3, 12)}&page=1&output=json`;
    const res = await safePublicFetch(url, { timeoutMs: 7_000 });
    if (!res.ok) {
      logDownloaderEvent('warn', { provider: 'internet_archive', url, status: res.status, reason: 'Search failed' });
      return [];
    }
    const json = (await res.json().catch(() => ({}))) as {
      response?: {
        docs?: Array<{
          identifier?: string;
          title?: string;
          creator?: string | string[];
          mediatype?: string;
          licenseurl?: string;
        }>;
      };
    };
    const docs = Array.isArray(json.response?.docs) ? json.response!.docs! : [];
    const results: AuthorizedAlternativeItem[] = [];
    for (const doc of docs.slice(0, Math.min(docs.length, 6))) {
      if (!doc.identifier) continue;
      const resolved = await resolveInternetArchiveIdentifier(doc.identifier);
      if (!resolved?.ok || !resolved.downloadUrl) continue;
      results.push({
        id: `ia_${doc.identifier}`,
        provider: 'internet_archive',
        providerLabel: 'Internet Archive (CC / Public Domain)',
        title: String(resolved.title || doc.title || doc.identifier).slice(0, 140),
        artistName: String(
          resolved.artistName ||
            (Array.isArray(doc.creator) ? doc.creator[0] : doc.creator) ||
            'Internet Archive'
        ).slice(0, 100),
        thumbnailUrl: resolved.thumbnailUrl || `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
        duration: resolved.duration,
        durationSec: parseDurationLike(resolved.duration),
        mediaKind: resolved.mediaKind || (doc.mediatype === 'movies' ? 'video' : 'audio'),
        format: resolved.mediaKind === 'video' ? 'MP4' : 'MP3',
        license: resolved.license || 'Public Domain / Creative Commons',
        downloadUrl: resolved.downloadUrl,
        sourcePageUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
        sizeBytes: resolved.sizeBytes,
      });
      if (results.length >= limit) break;
    }
    return results;
  } catch (err) {
    logDownloaderEvent('warn', { provider: 'internet_archive', reason: err instanceof Error ? err.message : 'search error' });
    return [];
  }
}

export async function resolveInternetArchiveIdentifier(identifier: string): Promise<ResolvedExternalSource | null> {
  const cleanId = identifier.trim().replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleanId) return null;
  try {
    const metaUrl = `https://archive.org/metadata/${encodeURIComponent(cleanId)}`;
    const res = await safePublicFetch(metaUrl, { timeoutMs: 7_000 });
    if (!res.ok) {
      logDownloaderEvent('warn', { provider: 'internet_archive', url: metaUrl, status: res.status, reason: 'Metadata fetch failed' });
      return null;
    }
    const json = (await res.json().catch(() => ({}))) as {
      metadata?: {
        title?: string | string[];
        creator?: string | string[];
        description?: string | string[];
        licenseurl?: string;
        mediatype?: string;
        'access-restricted-item'?: string;
      };
      files?: Array<{
        name?: string;
        format?: string;
        size?: string;
        length?: string;
        private?: string;
      }>;
    };
    const meta = json.metadata || {};
    if (meta['access-restricted-item'] === 'true') {
      return {
        ok: false,
        provider: 'internet_archive',
        authorizationStatus: 'disabled_by_creator',
        title: Array.isArray(meta.title) ? meta.title[0] : meta.title,
        reason: 'This Internet Archive item is access-restricted and cannot be downloaded.',
      };
    }

    const files = Array.isArray(json.files) ? json.files.filter((f) => f.name && f.private !== 'true') : [];
    const mp4File = files.find((f) => /\.mp4$/i.test(f.name || '') && Number(f.size || 0) < MAX_DOWNLOAD_BYTES);
    const mp3File = files.find((f) => /\.mp3$/i.test(f.name || '') && Number(f.size || 0) < MAX_DOWNLOAD_BYTES);
    const chosen = meta.mediatype === 'movies' ? mp4File || mp3File : mp3File || mp4File;
    if (!chosen || !chosen.name) {
      return {
        ok: false,
        provider: 'internet_archive',
        authorizationStatus: 'missing_source',
        title: Array.isArray(meta.title) ? meta.title[0] : meta.title,
        reason: 'No public MP3 or MP4 file is available for this Internet Archive item.',
      };
    }

    const isVideo = /\.mp4$/i.test(chosen.name);
    const encodedName = chosen.name.split('/').map(encodeURIComponent).join('/');
    const downloadUrl = `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodedName}`;
    const rawDesc = Array.isArray(meta.description) ? meta.description.join(' ') : meta.description || '';
    return {
      ok: true,
      provider: 'internet_archive',
      authorizationStatus: 'licensed_provider',
      title: String(Array.isArray(meta.title) ? meta.title[0] : meta.title || cleanId),
      artistName: String(Array.isArray(meta.creator) ? meta.creator[0] : meta.creator || 'Internet Archive'),
      description: String(rawDesc).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400),
      thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(cleanId)}`,
      duration: formatDurationSeconds(parseDurationLike(chosen.length)),
      mediaKind: isVideo ? 'video' : 'audio',
      downloadUrl,
      sourcePageUrl: `https://archive.org/details/${encodeURIComponent(cleanId)}`,
      license: meta.licenseurl || 'Public Domain / Creative Commons',
      mimeType: isVideo ? 'video/mp4' : 'audio/mpeg',
      sizeBytes: Number(chosen.size || 0) || undefined,
    };
  } catch (err) {
    logDownloaderEvent('warn', { provider: 'internet_archive', reason: err instanceof Error ? err.message : 'metadata error' });
    return null;
  }
}

export async function resolveInternetArchiveUrl(rawUrl: string): Promise<ResolvedExternalSource | null> {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.toLowerCase().includes('archive.org')) return null;
    const downloadMatch = parsed.pathname.match(/^\/download\/([^/]+)\/(.+)$/i);
    if (downloadMatch && DIRECT_MEDIA_EXT_RE.test(downloadMatch[2])) {
      const identifier = decodeURIComponent(downloadMatch[1]);
      const meta = await resolveInternetArchiveIdentifier(identifier);
      const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(downloadMatch[2]);
      return {
        ok: true,
        provider: 'internet_archive',
        authorizationStatus: 'licensed_provider',
        title: meta?.title || decodeURIComponent(path.basename(downloadMatch[2])).replace(/\.[^.]+$/, ''),
        artistName: meta?.artistName || 'Internet Archive',
        description: meta?.description || '',
        thumbnailUrl: meta?.thumbnailUrl || `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        duration: meta?.duration,
        mediaKind: isVideo ? 'video' : 'audio',
        downloadUrl: parsed.toString(),
        sourcePageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        license: meta?.license || 'Public Domain / Creative Commons',
        mimeType: isVideo ? 'video/mp4' : 'audio/mpeg',
        sizeBytes: meta?.sizeBytes,
      };
    }
    const detailsMatch = parsed.pathname.match(/^\/(?:details|metadata|embed)\/([^/?#]+)/i);
    if (detailsMatch) {
      return await resolveInternetArchiveIdentifier(decodeURIComponent(detailsMatch[1]));
    }
  } catch {
    return null;
  }
  return null;
}

// --- Jamendo API (optional server-side JAMENDO_CLIENT_ID for CC music) ---
export async function searchJamendoTracks(query: string, limit = 4): Promise<AuthorizedAlternativeItem[]> {
  const clientId = (process.env.JAMENDO_CLIENT_ID || '').trim();
  if (!clientId || !query.trim()) return [];
  try {
    const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=${limit}&search=${encodeURIComponent(query.trim())}&audioformat=mp32&include=licenses`;
    const res = await safePublicFetch(url, { timeoutMs: 6_500 });
    if (!res.ok) {
      logDownloaderEvent('warn', { provider: 'jamendo', url, status: res.status, reason: 'Jamendo search failed' });
      return [];
    }
    const json = (await res.json().catch(() => ({}))) as {
      results?: Array<{
        id?: string;
        name?: string;
        artist_name?: string;
        duration?: number;
        image?: string;
        audiodownload?: string;
        audiodownload_allowed?: boolean;
        shareurl?: string;
        license_ccurl?: string;
      }>;
    };
    return (json.results || [])
      .filter((t) => t.audiodownload_allowed && t.audiodownload)
      .map((t) => ({
        id: `jamendo_${t.id}`,
        provider: 'jamendo' as const,
        providerLabel: 'Jamendo (Creative Commons)',
        title: String(t.name || 'Jamendo Track'),
        artistName: String(t.artist_name || 'Jamendo Artist'),
        thumbnailUrl: t.image,
        duration: formatDurationSeconds(t.duration),
        durationSec: t.duration,
        mediaKind: 'audio' as const,
        format: 'MP3',
        license: t.license_ccurl || 'Creative Commons',
        downloadUrl: String(t.audiodownload),
        sourcePageUrl: String(t.shareurl || 'https://www.jamendo.com'),
      }));
  } catch (err) {
    logDownloaderEvent('warn', { provider: 'jamendo', reason: err instanceof Error ? err.message : 'search error' });
    return [];
  }
}

// --- Direct creator-authorized HTTPS media URL verification ---
export async function probeDirectAuthorizedMediaUrl(rawUrl: string): Promise<ResolvedExternalSource> {
  const safety = await assertSafePublicHttpsUrl(rawUrl);
  if (!safety.ok || !safety.parsed) {
    return {
      ok: false,
      provider: 'direct_url',
      authorizationStatus: 'not_supported',
      httpStatus: 403,
      reason: safety.reason || 'This URL cannot be accessed for downloading.',
    };
  }

  try {
    let res = await safePublicFetch(safety.parsed.toString(), { method: 'HEAD', timeoutMs: 7_000 });
    if (res.status === 405 || res.status === 403) {
      // Some CDNs block HEAD; verify with a tiny ranged GET
      res = await safePublicFetch(safety.parsed.toString(), {
        method: 'GET',
        headers: { Range: 'bytes=0-2047' },
        timeoutMs: 7_000,
      });
    }
    if (!res.ok && res.status !== 206) {
      logDownloaderEvent('warn', { provider: 'direct_url', url: rawUrl, status: res.status, reason: 'HEAD/Range check rejected' });
      return {
        ok: false,
        provider: 'direct_url',
        authorizationStatus: 'not_supported',
        httpStatus: res.status,
        reason:
          res.status === 401 || res.status === 403
            ? `The source server returned HTTP ${res.status} (access denied). Only public or creator-authorized media URLs can be downloaded.`
            : `The source server returned HTTP ${res.status} when verifying this media file.`,
      };
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const isMediaMime =
      ct.startsWith('audio/') ||
      ct.startsWith('video/') ||
      (ct.includes('octet-stream') && hasDirectMediaExtension(rawUrl));
    if (!isMediaMime) {
      return {
        ok: false,
        provider: 'direct_url',
        authorizationStatus: 'not_supported',
        httpStatus: 415,
        reason: `This URL returned "${ct || 'unknown'}" instead of a direct MP3/MP4 media file.`,
      };
    }

    const totalLen =
      Number(res.headers.get('content-length') || 0) ||
      Number((res.headers.get('content-range') || '').split('/')[1] || 0) ||
      undefined;
    const isVideo = ct.startsWith('video/') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(safety.parsed.pathname);
    const filename = decodeURIComponent(path.basename(safety.parsed.pathname)).replace(/\.[^.]+$/, '') || 'Authorized Media';
    return {
      ok: true,
      provider: 'direct_url',
      authorizationStatus: 'authorized_direct',
      title: filename.replace(/[-_]+/g, ' ').trim().slice(0, 140),
      artistName: safety.parsed.hostname.replace(/^www\./, ''),
      mediaKind: isVideo ? 'video' : 'audio',
      downloadUrl: safety.parsed.toString(),
      sourcePageUrl: safety.parsed.toString(),
      license: 'Direct creator-authorized source URL',
      mimeType: ct.split(';')[0],
      sizeBytes: totalLen,
      httpStatus: res.status,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unable to verify remote media URL.';
    logDownloaderEvent('warn', { provider: 'direct_url', url: rawUrl, status: 'error', reason });
    return {
      ok: false,
      provider: 'direct_url',
      authorizationStatus: 'not_supported',
      httpStatus: 502,
      reason,
    };
  }
}

export async function resolveExternalAuthorizedSource(rawUrl: string): Promise<ResolvedExternalSource | null> {
  const provider = detectProviderFromUrl(rawUrl);
  if (provider === 'audius') return await resolveAudiusTrackUrl(rawUrl);
  if (provider === 'internet_archive') return await resolveInternetArchiveUrl(rawUrl);
  if (provider === 'direct_url') return await probeDirectAuthorizedMediaUrl(rawUrl);
  return null;
}

export async function searchAuthorizedDownloadAlternatives(
  query: string,
  limit = 6
): Promise<AuthorizedAlternativeItem[]> {
  const cleanQ = query
    .replace(/\(official.*?\)|\[official.*?\]|\b(official video|official audio|music video|lyric video|lyrics|ft\.|feat\.|hd|4k)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleanQ) return [];

  const [audius, archive, jamendo] = await Promise.all([
    searchAudiusDownloadableTracks(cleanQ, Math.min(4, limit)),
    searchInternetArchiveMedia(cleanQ, Math.min(3, limit)),
    searchJamendoTracks(cleanQ, Math.min(3, limit)),
  ]);

  // Interleave providers so users see both Audius and Internet Archive/Jamendo options
  const combined: AuthorizedAlternativeItem[] = [];
  const maxLen = Math.max(audius.length, archive.length, jamendo.length);
  for (let i = 0; i < maxLen; i++) {
    if (audius[i]) combined.push(audius[i]);
    if (archive[i]) combined.push(archive[i]);
    if (jamendo[i]) combined.push(jamendo[i]);
  }
  const seen = new Set<string>();
  const deduped: AuthorizedAlternativeItem[] = [];
  for (const item of combined) {
    if (seen.has(item.downloadUrl)) continue;
    seen.add(item.downloadUrl);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }
  return deduped;
}
