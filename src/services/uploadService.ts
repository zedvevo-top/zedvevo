import { auth } from '../firebase';
import type {
  AdminLog,
  AwardReceipt,
  AwardRegistration,
  AwardTransaction,
  AwardVote,
  AwardWebhookEvent,
  AwardsCampaign,
  AwardCategory,
  AwardNominee,
  LipilaAdminConfig,
  MobileMoneyNetwork,
  ServerStorageStats,
  YouTubeAdminConfig,
} from '../types';

export const DEFAULT_YOUTUBE_OAUTH_CLIENT_ID =
  '879962308730-p7nagm1fp266gtsue6n8utitbo8ikcfe.apps.googleusercontent.com';
export const DEFAULT_YOUTUBE_OFFICIAL_HANDLE = '@ZedvevoVideos';

export interface UploadedMediaResult {
  url: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  category: 'audio' | 'video' | 'image' | 'other';
}

export async function optimizeImageFileForUpload(file: File): Promise<File> {
  const compressible = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!compressible.includes(file.type.toLowerCase())) {
    return file;
  }
  if (file.size <= 450 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1600;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const targetMime = file.type.toLowerCase() === 'image/png' ? 'image/webp' : file.type.toLowerCase() === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const targetExt = targetMime === 'image/webp' ? '.webp' : '.jpg';
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
            resolve(new File([blob], `${baseName}${targetExt}`, { type: targetMime }));
          },
          targetMime,
          0.86
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export async function uploadDeviceFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedMediaResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading files from your device.');
  }
  const [token, preparedFile] = await Promise.all([
    user.getIdToken(),
    optimizeImageFileForUpload(file),
  ]);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', preparedFile);

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    });

    xhr.addEventListener('load', () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data as UploadedMediaResult);
        } else {
          reject(new Error(data.error || `Upload failed (HTTP ${xhr.status}).`));
        }
      } catch {
        reject(new Error('Invalid response received from upload server.'));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Network error while uploading file from device.'));
    });

    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.send(formData);
  });
}

export function readMediaDuration(file: File, kind: 'audio' | 'video'): Promise<{ formatted: string; seconds: number }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const element = document.createElement(kind);
    element.preload = 'metadata';

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    element.onloadedmetadata = () => {
      const totalSec = Math.max(1, Math.round(element.duration || 0));
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      cleanup();
      resolve({
        formatted: `${mins}:${secs < 10 ? '0' : ''}${secs}`,
        seconds: totalSec,
      });
    };

    element.onerror = () => {
      cleanup();
      resolve({ formatted: '0:00', seconds: 0 });
    };

    element.src = objectUrl;
  });
}

export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface OfficialYouTubeStatusResponse {
  connected: boolean;
  channelVerified: boolean;
  channelId: string;
  channelHandle: string;
  channelTitle: string;
  avatarUrl: string;
  subscriberCount: number;
  videoCount: number;
  verifiedAt: string;
  connectedByEmail: string;
  autoPublishEnabled?: boolean;
}

export async function fetchOfficialYouTubeStatus(): Promise<OfficialYouTubeStatusResponse> {
  const headers: Record<string, string> = {};
  if (auth.currentUser) {
    try {
      headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    } catch {
      // Fallback to public request
    }
  }
  const res = await fetch('/api/youtube/official/status', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to check official publishing channel status.');
  }
  return data as OfficialYouTubeStatusResponse;
}

export async function authorizeOfficialYouTubeChannel(ytAccessToken: string): Promise<OfficialYouTubeStatusResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/youtube/official/authorize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-youtube-access-token': ytAccessToken,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to verify official channel ownership.');
  }
  return data as OfficialYouTubeStatusResponse;
}

export async function disconnectOfficialYouTube(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/youtube/official/disconnect', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to disconnect official publishing channel.');
  }
}

export async function fetchOfficialZedvevoVideos(refresh = false) {
  const res = await fetch(`/api/youtube/official/videos${refresh ? '?refresh=true' : ''}`);
  const data = await res.json().catch(() => ({}));
  return {
    videos: Array.isArray(data.videos) ? data.videos : [],
    source: data.source || 'official_channel',
    totalCount: typeof data.totalCount === 'number' ? data.totalCount : Array.isArray(data.videos) ? data.videos.length : 0,
  };
}

export interface CentralYouTubeUploadResult {
  youtubeId: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  privacyStatus: string;
  publishedAt: string;
  channelId: string;
  channelHandle: string;
  channelTitle: string;
  fileHash: string;
}

export class CentralUploadError extends Error {
  retryFileUrl?: string;
  fileHash?: string;
  statusCode?: number;

  constructor(message: string, opts?: { retryFileUrl?: string; fileHash?: string; statusCode?: number }) {
    super(message);
    this.retryFileUrl = opts?.retryFileUrl;
    this.fileHash = opts?.fileHash;
    this.statusCode = opts?.statusCode;
  }
}

export async function uploadVideoToOfficialZedvevo(params: {
  file: File;
  thumbnailFile?: File | null;
  thumbnailUrl?: string;
  title: string;
  description: string;
  category?: string;
  privacyStatus: 'public' | 'unlisted' | 'private';
  existingHashes?: string[];
  uploadAuthToken?: string;
  adminDirect?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<CentralYouTubeUploadResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading a video to Zedvevo.');
  }
  const token = await user.getIdToken();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', params.file);
    if (params.thumbnailFile) {
      formData.append('thumbnail', params.thumbnailFile);
    }
    if (params.thumbnailUrl) {
      formData.append('thumbnailUrl', params.thumbnailUrl);
    }
    if (params.category) {
      formData.append('category', params.category);
    }
    formData.append('title', params.title);
    formData.append('description', params.description);
    formData.append('privacyStatus', params.privacyStatus);
    if (params.uploadAuthToken) {
      formData.append('uploadAuthToken', params.uploadAuthToken);
    }
    if (params.adminDirect) {
      formData.append('adminDirect', 'true');
    }
    if (params.existingHashes && params.existingHashes.length > 0) {
      formData.append('existingHashes', JSON.stringify(params.existingHashes));
    }

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && params.onProgress) {
        const percent = Math.round((event.loaded / event.total) * 90);
        params.onProgress(percent);
      }
    });

    xhr.addEventListener('load', () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          if (params.onProgress) params.onProgress(100);
          resolve(data as CentralYouTubeUploadResult);
        } else {
          reject(
            new CentralUploadError(data.error || `Central video publish failed (HTTP ${xhr.status}).`, {
              retryFileUrl: data.retryFileUrl,
              fileHash: data.fileHash,
              statusCode: xhr.status,
            })
          );
        }
      } catch {
        reject(new Error('Invalid response received from Zedvevo central publishing server.'));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Network error while uploading video to Zedvevo.'));
    });

    xhr.open('POST', '/api/youtube/central-upload');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.send(formData);
  });
}

export async function retryOfficialYouTubeUpload(params: {
  retryFileUrl: string;
  thumbnailUrl?: string;
  title: string;
  description: string;
  privacyStatus: 'public' | 'unlisted' | 'private';
  fileHash?: string;
}): Promise<CentralYouTubeUploadResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator sign-in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/youtube/central-retry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to retry publishing video.');
  }
  return data as CentralYouTubeUploadResult;
}

export interface JingleProcessingResult {
  status: 'completed' | 'pending_jingle';
  jingleApplied: boolean;
  originalAudioUrl: string;
  brandedAudioUrl: string;
  durationSec: number;
  duration: string;
  message: string;
}

export async function processTrackJingle(params: {
  originalAudioUrl: string;
  coverUrl?: string;
  title: string;
  artistName: string;
  album?: string;
  jingleUrl?: string;
  enabled: boolean;
  position: 'beginning' | 'end';
  offsetSec: number;
  volume: number;
  uploadAuthToken?: string;
  mode?: 'admin_reprocess';
}): Promise<JingleProcessingResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in required to process audio.');
  }
  const token = await user.getIdToken();
  const res = await fetch('/api/audio/process-jingle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to process audio jingle.');
  }
  return data as JingleProcessingResult;
}

export async function generateDefaultJingle(): Promise<{ url: string; filename: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/audio/generate-default-jingle', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to generate default jingle.');
  }
  return data as { url: string; filename: string };
}

export function getBrandedDownloadUrl(brandedAudioUrl: string, trackTitle: string, artistName: string): string {
  const name = `${trackTitle} - ${artistName}`.trim();
  return `/api/audio/download?file=${encodeURIComponent(brandedAudioUrl)}&name=${encodeURIComponent(name)}`;
}

export function getAuthorizedVideoDownloadUrl(
  fileUrl: string,
  format: 'mp4' | 'mp3',
  title: string,
  artistName: string
): string {
  const name = `${title} - ${artistName}`.trim();
  return `/api/video/download?file=${encodeURIComponent(fileUrl)}&format=${encodeURIComponent(format)}&name=${encodeURIComponent(name)}`;
}

export interface LipilaInitiateResponse {
  configured: boolean;
  alreadyPaid?: boolean;
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  paymentReference: string;
  providerTransactionId?: string;
  amount: number;
  currency: 'ZMW';
  method: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money';
  phoneNumber?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  uploadAuthToken?: string;
  gatewayResponse?: unknown;
  message?: string;
  error?: string;
}

export interface LipilaStatusResponse {
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  verified: boolean;
  paymentReference: string;
  providerTransactionId?: string;
  amount: number;
  currency: 'ZMW';
  method: string;
  verifiedAt?: string;
  uploadAuthToken?: string;
  message?: string;
  error?: string;
}

export async function initiateLipilaUploadPaymentApi(params: {
  uploadType: 'song' | 'video';
  uploadId: string;
  method: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money';
  phoneNumber: string;
  narration?: string;
}): Promise<LipilaInitiateResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in with a verified account before initiating payment.');
  const token = await user.getIdToken();
  const res = await fetch('/api/payments/lipila/initiate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as LipilaInitiateResponse;
  if (!res.ok) {
    if (data.status === 'insufficient_funds') {
      return data;
    }
    throw new Error(data.error || 'Unable to start Lipila Mobile Money checkout.');
  }
  return data;
}

export async function pollLipilaPaymentStatusApi(
  referenceId: string,
  meta?: {
    uploadId?: string;
    uploadType?: 'song' | 'video';
    method?: 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money';
    phoneNumber?: string;
  }
): Promise<LipilaStatusResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const token = await user.getIdToken();
  const qs = new URLSearchParams();
  if (meta?.uploadId) qs.set('uploadId', meta.uploadId);
  if (meta?.uploadType) qs.set('uploadType', meta.uploadType);
  if (meta?.method) qs.set('method', meta.method);
  if (meta?.phoneNumber) qs.set('phoneNumber', meta.phoneNumber);
  const querySuffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/payments/lipila/status/${encodeURIComponent(referenceId)}${querySuffix}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as LipilaStatusResponse;
  if (!res.ok && !data.status) {
    throw new Error(data.error || 'Could not verify payment status with Lipila.');
  }
  return data;
}

export async function consumeVideoPaymentProof(uploadAuthToken: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/payments/lipila/consume-video-proof', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ uploadAuthToken }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not verify K12 payment receipt for video publish.');
  }
}

export async function fetchAdminLipilaLedger() {
  const res = await fetchWithAdminTokenRetry('/api/payments/lipila/ledger', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<{
    transactions: Array<{
      id: string;
      paymentReference: string;
      providerTransactionId?: string;
      userId: string;
      userEmail: string;
      uploadId: string;
      uploadType: 'song' | 'video';
      amount: number;
      currency: string;
      paymentMethod: string;
      phoneNumber: string;
      status: string;
      statusMessage?: string;
      consumedByMedia?: boolean;
      mediaProcessingFailed?: boolean;
      createdAt: string;
      updatedAt: string;
      verifiedAt?: string;
    }>;
    webhooks: Array<{
      id: string;
      paymentReference: string;
      providerTransactionId?: string;
      eventType: string;
      status: string;
      verified: boolean;
      receivedAt: string;
    }>;
  }>(res, 'Failed to load Lipila transaction ledger');
}

export async function adminReconcileLipilaReference(referenceId: string) {
  const res = await fetchWithAdminTokenRetry(
    `/api/payments/lipila/reconcile/${encodeURIComponent(referenceId)}`,
    (token) => ({
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  );
  return parseAdminApiResponse(res, 'Lipila reconciliation failed');
}

export async function fetchAdminLipilaConfig(): Promise<LipilaAdminConfig> {
  const res = await fetchWithAdminTokenRetry('/api/admin/lipila/config', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<LipilaAdminConfig>(res, 'Failed to load Lipila gateway configuration');
}

export async function saveAdminLipilaConfig(payload: {
  enabled: boolean;
  apiUrl: string;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  webhookUrl?: string;
  merchantChatId?: string;
  merchantId?: string;
  currency?: string;
  verificationMode?: 'gateway_and_webhook' | 'gateway_poll_only' | 'strict_webhook';
}): Promise<LipilaAdminConfig> {
  const res = await fetchWithAdminTokenRetry('/api/admin/lipila/config', (token) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }));
  return parseAdminApiResponse<LipilaAdminConfig>(res, 'Failed to save Lipila gateway configuration');
}

export async function testAdminLipilaConnection() {
  const res = await fetchWithAdminTokenRetry('/api/admin/lipila/test', (token) => ({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<{
    ok: boolean;
    reachable: boolean;
    authenticated: boolean;
    message: string;
    endpoint?: string;
  }>(res, 'Lipila connection test failed');
}

async function parseAdminApiResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackMessage: string
): Promise<T> {
  const rawText = await res.text().catch(() => '');
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const candidate = JSON.parse(rawText);
      if (candidate && typeof candidate === 'object') {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    const jsonErr =
      (typeof parsed?.error === 'string' && parsed.error.trim()) ||
      (typeof parsed?.message === 'string' && parsed.message.trim()) ||
      '';
    if (jsonErr) {
      throw new Error(jsonErr);
    }
    const stripped = rawText
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);
    throw new Error(
      stripped
        ? `${fallbackMessage} (HTTP ${res.status}: ${stripped}).`
        : `${fallbackMessage} (HTTP ${res.status}).`
    );
  }
  return (parsed ?? {}) as T;
}

async function fetchWithAdminTokenRetry(
  url: string,
  initFactory: (token: string) => RequestInit
): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  let res = await fetch(url, initFactory(token));
  if (res.status === 401) {
    const freshToken = await user.getIdToken(true).catch(() => '');
    if (freshToken && freshToken !== token) {
      res = await fetch(url, initFactory(freshToken));
    }
  }
  return res;
}

export async function fetchAdminYouTubeConfig(): Promise<YouTubeAdminConfig> {
  const res = await fetchWithAdminTokenRetry('/api/admin/youtube/config', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<YouTubeAdminConfig>(res, 'Failed to load YouTube publishing configuration');
}

export async function saveAdminYouTubeConfig(
  payload:
    | boolean
    | {
        force?: boolean;
        autoPublishEnabled?: boolean;
        autoPublishYouTube?: boolean;
        officialHandle?: string;
        oauthClientId?: string;
        apiKey?: string;
        oauthClientSecret?: string;
        refreshToken?: string;
      }
): Promise<YouTubeAdminConfig & { ok: boolean }> {
  const body =
    typeof payload === 'boolean'
      ? { autoPublishYouTube: payload, autoPublishEnabled: payload }
      : {
          ...payload,
          autoPublishYouTube: payload.autoPublishYouTube ?? payload.autoPublishEnabled,
        };
  const res = await fetchWithAdminTokenRetry('/api/admin/youtube/config', (token) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  }));
  return parseAdminApiResponse<YouTubeAdminConfig & { ok: boolean }>(
    res,
    'Failed to update YouTube configuration'
  );
}

export async function testAdminYouTubeConnection() {
  const res = await fetchWithAdminTokenRetry('/api/admin/youtube/test', (token) => ({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<{
    ok: boolean;
    httpStatus?: number;
    oauthClientConfigured?: boolean;
    channelId?: string;
    channelTitle?: string;
    videoCount?: number;
    subscriberCount?: number;
    message: string;
  }>(res, 'YouTube API connection test failed');
}

export async function fetchAdminStorageStats(): Promise<ServerStorageStats> {
  const res = await fetchWithAdminTokenRetry('/api/admin/storage-stats', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<ServerStorageStats>(res, 'Failed to read server storage statistics');
}

export async function registerShareMetadata(payload: {
  type: 'video' | 'post' | 'song';
  id: string;
  slug?: string;
  title: string;
  description?: string;
  imageUrl?: string;
  authorName?: string;
  youtubeId?: string;
  isPublished?: boolean;
}) {
  try {
    const user = auth.currentUser;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (user) {
      headers.Authorization = `Bearer ${await user.getIdToken()}`;
    }
    const res = await fetch('/api/share/register', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return await res.json().catch(() => ({}));
  } catch {
    return null;
  }
}

export async function resolveShareMetadata(type: 'video' | 'post' | 'song', slugOrId: string) {
  const res = await fetch(
    `/api/share/meta?type=${encodeURIComponent(type)}&key=${encodeURIComponent(slugOrId)}&slug=${encodeURIComponent(slugOrId)}`
  );
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

// --- Local Awards Client API Services ---

export async function uploadAwardNomineePhoto(file: File): Promise<{ url: string; filename: string; mimeType: string; size: number }> {
  const preparedFile = await optimizeImageFileForUpload(file);
  const formData = new FormData();
  formData.append('file', preparedFile);
  const res = await fetch('/api/awards/upload-photo', {
    method: 'POST',
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to upload nominee image.');
  }
  return data as { url: string; filename: string; mimeType: string; size: number };
}

export interface AwardNomineeRegisterResponse {
  ok?: boolean;
  configured?: boolean;
  free: boolean;
  approved: boolean;
  status: string;
  paymentReference: string;
  nomineeId?: string;
  providerTransactionId?: string;
  amount: number;
  currency: string;
  method?: MobileMoneyNetwork;
  phoneNumber?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  receipt?: AwardReceipt;
  message?: string;
  error?: string;
}

export async function registerAwardNomineeApi(payload: {
  campaignId: string;
  categoryId: string;
  fullName: string;
  phoneNumber: string;
  email?: string;
  bio?: string;
  photoUrl?: string;
  promoImageUrl?: string;
  location: string;
  socialLinks?: Record<string, string>;
  paymentMethod?: MobileMoneyNetwork;
}): Promise<AwardNomineeRegisterResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.currentUser) {
    try {
      headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    } catch {
      // Public unauthenticated submission is supported
    }
  }
  const res = await fetch('/api/awards/nominees/register', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as AwardNomineeRegisterResponse;
  if (!res.ok) {
    throw new Error(data.error || 'Could not submit nominee registration.');
  }
  return data;
}

export async function pollAwardNomineeRegistrationStatus(referenceId: string): Promise<{
  ok: boolean;
  status: string;
  verified: boolean;
  approved: boolean;
  nomineeId?: string;
  receipt?: AwardReceipt;
  message: string;
}> {
  const res = await fetch(`/api/awards/nominees/status/${encodeURIComponent(referenceId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.status) {
    throw new Error(data.message || data.error || 'Failed to check nomination payment status.');
  }
  return data;
}

export interface AwardVoteInitiateResponse {
  ok?: boolean;
  configured?: boolean;
  free: boolean;
  verified: boolean;
  status: string;
  paymentReference: string;
  providerTransactionId?: string;
  voteQuantity: number;
  unitPriceZmw: number;
  amount: number;
  currency: string;
  method?: MobileMoneyNetwork;
  phoneNumber?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  receipt?: AwardReceipt;
  message?: string;
  error?: string;
}

export async function initiatePublicAwardVoteApi(payload: {
  campaignId: string;
  categoryId: string;
  nomineeId: string;
  voteQuantity: number;
  phoneNumber?: string;
  paymentMethod?: MobileMoneyNetwork;
  voterName?: string;
}): Promise<AwardVoteInitiateResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.currentUser) {
    try {
      headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    } catch {
      // No login required for public voting
    }
  }
  const res = await fetch('/api/awards/vote/initiate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as AwardVoteInitiateResponse;
  if (!res.ok) {
    throw new Error(data.error || 'Unable to initiate voting checkout.');
  }
  return data;
}

export async function pollPublicAwardVoteStatus(referenceId: string): Promise<{
  ok: boolean;
  status: string;
  verified: boolean;
  receipt?: AwardReceipt;
  message: string;
}> {
  const res = await fetch(`/api/awards/vote/status/${encodeURIComponent(referenceId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.status) {
    throw new Error(data.message || data.error || 'Unable to verify vote payment.');
  }
  return data;
}

export async function fetchAwardReceiptApi(referenceId: string): Promise<AwardReceipt | null> {
  const res = await fetch(`/api/awards/receipt/${encodeURIComponent(referenceId)}`);
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as AwardReceipt | null;
}

export async function fetchAdminAwardsLedger(): Promise<{
  campaigns: AwardsCampaign[];
  categories: AwardCategory[];
  nominees: AwardNominee[];
  transactions: AwardTransaction[];
  payments: AwardTransaction[];
  votes: AwardVote[];
  registrations: AwardRegistration[];
  webhooks: AwardWebhookEvent[];
  auditLogs: AdminLog[];
}> {
  const res = await fetchWithAdminTokenRetry('/api/admin/awards/transactions', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse(res, 'Failed to load Local Awards transactions ledger');
}

export async function reconcileAwardTransactionApi(referenceId: string) {
  const res = await fetchWithAdminTokenRetry(`/api/admin/awards/reconcile/${encodeURIComponent(referenceId)}`, (token) => ({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<{
    ok: boolean;
    status: string;
    verified: boolean;
    approved?: boolean;
    receipt?: AwardReceipt;
    message: string;
  }>(res, 'Failed to reconcile award transaction');
}

export async function downloadAdminAwardsCsvReport(campaignId?: string, kind?: string): Promise<void> {
  const qs = new URLSearchParams();
  if (campaignId) qs.set('campaignId', campaignId);
  if (kind) qs.set('kind', kind);
  const res = await fetchWithAdminTokenRetry(
    `/api/admin/awards/export${qs.toString() ? `?${qs.toString()}` : ''}`,
    (token) => ({
      headers: { Authorization: `Bearer ${token}` },
    })
  );
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to export awards CSV report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `zedvevo-awards-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


