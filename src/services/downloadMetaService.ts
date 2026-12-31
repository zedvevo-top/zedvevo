import { auth } from '../lib/supabaseAuthCompat';
import type {
  AdsterraLiveStatsPayload,
  DownloadFormatOption,
  DownloadJobInfo,
  DownloadSettingsConfig,
  DownloadEventLogItem,
  MediaProbeResponse,
  MetaAdminConfig,
  MetaPublicConfig,
  MetaPublishHistoryItem,
} from '../types';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

export async function probeDownloadMedia(params: {
  fileUrl: string;
  mediaType: 'song' | 'video';
  mediaId: string;
}): Promise<MediaProbeResponse> {
  const qs = new URLSearchParams({
    file: params.fileUrl,
    type: params.mediaType,
    mediaId: params.mediaId,
  });
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/downloads/probe?${qs.toString()}`, { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as MediaProbeResponse;
  return data;
}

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

export interface ResolvedVideoDownloadPayload {
  ok: boolean;
  recognized: boolean;
  authorized: boolean;
  previewAvailable?: boolean;
  provider?: string;
  authorizationStatus?:
    | 'authorized_zedvevo'
    | 'authorized_direct'
    | 'licensed_provider'
    | 'preview_only'
    | 'disabled_by_creator'
    | 'missing_source'
    | 'not_supported';
  license?: string;
  reason?: string;
  error?: string;
  canonicalUrl?: string;
  alternatives?: AuthorizedAlternativeItem[];
  video?: {
    id: string;
    slug?: string;
    title: string;
    artistName: string;
    thumbnailUrl: string;
    duration?: string;
    description?: string;
    youtubeId?: string;
    sourceType: 'device' | 'youtube';
    videoUrl?: string;
    resolvedFileUrl?: string;
    downloadPermitted?: boolean;
  };
  probe?: MediaProbeResponse | null;
}

export async function resolveVideoDownloadUrl(params: {
  url?: string;
  id?: string;
}): Promise<ResolvedVideoDownloadPayload> {
  const qs = new URLSearchParams();
  if (params.url?.trim()) qs.set('url', params.url.trim());
  if (params.id?.trim()) qs.set('id', params.id.trim());
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/downloads/resolve-video?${qs.toString()}`, { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as ResolvedVideoDownloadPayload;
  if (!data || typeof data !== 'object') {
    throw new Error('Unable to resolve video link.');
  }
  return data;
}

export async function searchAuthorizedAlternatives(query: string, limit = 6): Promise<AuthorizedAlternativeItem[]> {
  const q = query.trim();
  if (!q) return [];
  const qs = new URLSearchParams({ q, limit: String(limit) });
  const res = await fetch(`/api/downloads/alternatives?${qs.toString()}`, { cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; alternatives?: AuthorizedAlternativeItem[] };
  return Array.isArray(data.alternatives) ? data.alternatives : [];
}

export async function fetchPublicDownloadSettings(): Promise<Partial<DownloadSettingsConfig>> {
  const res = await fetch('/api/downloads/settings', { cache: 'no-store' });
  if (!res.ok) return {};
  return (await res.json().catch(() => ({}))) as Partial<DownloadSettingsConfig>;
}

export async function startDownloadConversionJob(payload: {
  mediaId: string;
  mediaType: 'song' | 'video';
  title: string;
  artistName: string;
  albumArtist?: string;
  fileUrl: string;
  coverUrl?: string;
  jingleUrl?: string;
  album?: string;
  genre?: string;
  year?: string;
  format: DownloadFormatOption;
  qualityId: string;
  bitrateKbps?: number;
  height?: number;
}): Promise<DownloadJobInfo> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/downloads/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; job?: DownloadJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'Could not start media conversion.');
  }
  return data.job;
}

export async function fetchDownloadJobStatus(jobId: string): Promise<DownloadJobInfo> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/downloads/jobs/${encodeURIComponent(jobId)}`, { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; job?: DownloadJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'Unable to check conversion status.');
  }
  return data.job;
}

export async function retryDownloadJob(jobId: string): Promise<DownloadJobInfo> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/downloads/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST', headers });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; job?: DownloadJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || 'Unable to retry conversion.');
  }
  return data.job;
}

export async function fetchAdminDownloadConfig(): Promise<DownloadSettingsConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/downloads/config', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as DownloadSettingsConfig & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load download settings.');
  return data;
}

export async function saveAdminDownloadConfig(
  payload: Partial<DownloadSettingsConfig>
): Promise<{ ok: boolean; config: DownloadSettingsConfig; persistedDurably: boolean; persistenceWarning?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/downloads/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to save download settings.');
  return data;
}

export interface AdminDownloadStatsResponse {
  ffmpegAvailable: boolean;
  stats: {
    totalDownloads: number;
    mp3Downloads: number;
    mp4Downloads: number;
    originalDownloads: number;
    totalBytesServed: number;
    failedConversions: number;
    completedConversions: number;
    updatedAt: string;
  };
  tempStorage: { files: number; bytes: number; tempDir: string };
  jobs: DownloadJobInfo[];
  events?: DownloadEventLogItem[];
}

export async function logDownloadEvent(payload: {
  eventType: DownloadEventLogItem['eventType'];
  mediaId?: string;
  mediaTitle?: string;
  format?: string;
  detail?: string;
}): Promise<void> {
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/downloads/log-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function fetchAdminDownloadStats(): Promise<AdminDownloadStatsResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/downloads/stats', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as AdminDownloadStatsResponse & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load download statistics.');
  return data;
}

export async function cleanupAdminDownloadTemp(forceAll = false): Promise<{
  ok: boolean;
  removedFiles: number;
  reclaimedBytes: number;
  tempStorage: { files: number; bytes: number; tempDir: string };
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/downloads/cleanup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ forceAll }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to clean temporary files.');
  return data;
}

// --- Official Meta Facebook Graph API ---
export async function fetchMetaPublicConfig(): Promise<MetaPublicConfig | null> {
  try {
    const res = await fetch('/api/meta/public-config', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as MetaPublicConfig;
  } catch {
    return null;
  }
}

export async function fetchAdminMetaConfig(): Promise<MetaAdminConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/config', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as MetaAdminConfig & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load Meta configuration.');
  return data;
}

export async function saveAdminMetaConfig(
  payload: Record<string, unknown>
): Promise<{ ok: boolean; config: MetaAdminConfig; persistedDurably: boolean; persistenceWarning?: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to save Meta configuration.');
  return data;
}

export async function testAdminMetaConnection(): Promise<{
  ok: boolean;
  pageName?: string;
  pageUrl?: string;
  fanCount?: number;
  tokenExpiresAt?: string;
  isTokenValid?: boolean;
  scopes?: string[];
  message: string;
  config?: MetaAdminConfig;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/test', {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(res.ok && data.ok),
    pageName: data.pageName,
    pageUrl: data.pageUrl,
    fanCount: data.fanCount,
    tokenExpiresAt: data.tokenExpiresAt,
    isTokenValid: data.isTokenValid,
    scopes: data.scopes,
    message: data.message || data.error || 'Meta connection check failed.',
    config: data.config,
  };
}

export async function publishToMetaFacebookPage(payload: {
  mediaId: string;
  mediaType: 'song' | 'video';
  postType: 'feed' | 'photo' | 'video';
  title: string;
  artistName: string;
  caption: string;
  linkUrl: string;
  imageUrl?: string;
  videoUrl?: string;
}): Promise<{ ok: boolean; record: MetaPublishHistoryItem; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.record) {
    throw new Error(data.error || data.message || 'Facebook publishing failed.');
  }
  return data;
}

export async function scheduleMetaFacebookPost(payload: {
  mediaId: string;
  mediaType: 'song' | 'video';
  postType: 'feed' | 'photo' | 'video';
  title: string;
  artistName: string;
  caption: string;
  linkUrl: string;
  imageUrl?: string;
  videoUrl?: string;
  scheduledFor: string;
}): Promise<{ ok: boolean; record: MetaPublishHistoryItem; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/schedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to schedule Facebook Page post.');
  return data;
}

export async function triggerMetaAutoPublish(payload: {
  mediaId: string;
  mediaType: 'song' | 'video';
  title: string;
  artistName: string;
  linkUrl: string;
  imageUrl?: string;
  videoUrl?: string;
}): Promise<{ ok: boolean; skipped?: boolean; record?: MetaPublishHistoryItem; message?: string }> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/meta/auto-publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
    });
    return (await res.json().catch(() => ({ ok: false }))) as {
      ok: boolean;
      skipped?: boolean;
      record?: MetaPublishHistoryItem;
      message?: string;
    };
  } catch {
    return { ok: false, skipped: true };
  }
}

export async function fetchAdminMetaHistory(): Promise<MetaPublishHistoryItem[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/meta/history', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { history?: MetaPublishHistoryItem[]; error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load Facebook publishing history.');
  return data.history || [];
}

export async function retryAdminMetaPublish(id: string): Promise<{ ok: boolean; record: MetaPublishHistoryItem; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/meta/history/${encodeURIComponent(id)}/retry`, {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.record) {
    throw new Error(data.error || data.message || 'Retry failed.');
  }
  return data;
}

// --- Real-Time Adsterra Publisher Earnings API (Admin Only) ---
export interface AdsterraConnectionTestResult {
  configured: boolean;
  connected: boolean;
  connectionStatus: 'connected' | 'failed' | 'not_configured';
  publisherId: string;
  domainsCount: number;
  placementsCount: number;
  availableDomains: Array<{ id: number; title: string }>;
  availablePlacements: Array<{
    id: number;
    domainId: number;
    domainTitle?: string;
    title: string;
    alias?: string;
    directUrl?: string;
  }>;
  latencyMs: number;
  checkedAt: string;
  lastSyncedAt?: string;
  message: string;
}

export interface AdsterraServerConfigSummary {
  configured: boolean;
  source: 'admin_settings' | 'env' | 'none';
  hasStoredToken: boolean;
  hasEnvFallback: boolean;
  maskedToken: string;
  publisherId: string;
  updatedAt?: string;
  updatedBy?: string;
  lastSyncedAt?: string;
  confirmedBalanceUsd?: number | null;
  pendingPaymentsUsd?: number | null;
  paidWithdrawalsTotalUsd?: number | null;
  balanceAsOfDate?: string;
  balanceUpdatedAt?: string;
  saved?: boolean;
  persistedDurably?: boolean;
  storageBackend?: string;
  persistenceWarning?: string;
  testResult?: AdsterraConnectionTestResult;
}

export async function fetchAdminAdsterraConfig(): Promise<AdsterraServerConfigSummary> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/adsterra/config', { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => null)) as (AdsterraServerConfigSummary & { error?: string }) | null;
  if (!res.ok || !data || typeof data !== 'object') {
    throw new Error(data?.error || `Failed to load Adsterra API settings (HTTP ${res.status}).`);
  }
  return data;
}

export async function saveAdminAdsterraConfig(payload: {
  apiToken?: string;
  publisherId?: string;
  clearApiToken?: boolean;
  testConnection?: boolean;
  confirmedBalanceUsd?: number | null;
  pendingPaymentsUsd?: number | null;
  paidWithdrawalsTotalUsd?: number | null;
  balanceAsOfDate?: string;
  clearBalanceSnapshot?: boolean;
}): Promise<AdsterraServerConfigSummary> {
  const headers = {
    ...(await getAuthHeaders()),
    'Content-Type': 'application/json',
  };
  const res = await fetch('/api/admin/adsterra/config', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => null)) as (AdsterraServerConfigSummary & { error?: string }) | null;
  if (!res.ok || !data || typeof data !== 'object') {
    throw new Error(data?.error || `Failed to save Adsterra API settings (HTTP ${res.status}).`);
  }
  return data;
}

export async function testAdminAdsterraConnection(): Promise<AdsterraConnectionTestResult> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/adsterra/test', {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => null)) as AdsterraConnectionTestResult | null;
  if (!data || typeof data !== 'object') {
    throw new Error(`Adsterra connection test failed (HTTP ${res.status}).`);
  }
  return data;
}

export async function fetchAdminAdsterraStats(options?: {
  refresh?: boolean;
  domainId?: number | null;
  placementId?: number | null;
  startDate?: string;
  finishDate?: string;
}): Promise<AdsterraLiveStatsPayload> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (options?.refresh) qs.set('refresh', '1');
  if (typeof options?.domainId === 'number' && options.domainId > 0) {
    qs.set('domainId', String(Math.trunc(options.domainId)));
  }
  if (typeof options?.placementId === 'number' && options.placementId > 0) {
    qs.set('placementId', String(Math.trunc(options.placementId)));
  }
  if (options?.startDate) qs.set('startDate', options.startDate);
  if (options?.finishDate) qs.set('finishDate', options.finishDate);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/admin/adsterra/stats${suffix}`, { headers, cache: 'no-store' });
  const data = (await res.json().catch(() => null)) as AdsterraLiveStatsPayload | null;
  if (!data || typeof data !== 'object') {
    throw new Error(`Failed to fetch Adsterra earnings (HTTP ${res.status}).`);
  }
  if (!res.ok && (!data.summary || !data.error)) {
    throw new Error(data.error || `Failed to fetch Adsterra earnings (HTTP ${res.status}).`);
  }
  return data;
}
