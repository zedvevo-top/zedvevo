import { auth } from '../firebase';
import type { YouTubeAdminConfig } from '../types';

export interface UploadedMediaResult {
  url: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  category: 'audio' | 'video' | 'image' | 'other';
}

export async function uploadDeviceFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedMediaResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading files from your device.');
  }
  const token = await user.getIdToken();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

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

export async function pollLipilaPaymentStatusApi(referenceId: string): Promise<LipilaStatusResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const token = await user.getIdToken();
  const res = await fetch(`/api/payments/lipila/status/${encodeURIComponent(referenceId)}`, {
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
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/payments/lipila/ledger', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load Lipila transaction ledger.');
  }
  return data as {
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
  };
}

export async function adminReconcileLipilaReference(referenceId: string) {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch(`/api/payments/lipila/reconcile/${encodeURIComponent(referenceId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Lipila reconciliation failed.');
  }
  return data;
}

export async function fetchAdminLipilaConfig() {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/lipila/config', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to load Lipila gateway configuration.');
  return data;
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
}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/lipila/config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to save Lipila gateway configuration.');
  return data;
}

export async function testAdminLipilaConnection() {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/lipila/test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Lipila connection test failed.');
  return data as { ok: boolean; reachable: boolean; authenticated: boolean; message: string; endpoint?: string };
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

export async function fetchAdminStorageStats() {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/storage-stats', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to read server storage statistics.');
  return data;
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
  const res = await fetch(`/api/share/meta?type=${encodeURIComponent(type)}&slug=${encodeURIComponent(slugOrId)}`);
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}


