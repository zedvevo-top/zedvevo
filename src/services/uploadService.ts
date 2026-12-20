import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { getAudioFromVault, putAudioInVault } from '../utils/audioVault';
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
  JingleItem,
  JingleSettings,
  LipilaAdminConfig,
  MobileMoneyNetwork,
  ServerStorageStats,
  ThumbnailVariants,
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
  persisted?: boolean;
  storageBackend?: string;
  persistError?: string;
  storageWarning?: string;
}

function toMediaBlobDocId(filename: string): string {
  return filename
    .split('/')
    .pop()!
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 140);
}

function inferImageExtensionAndMime(file: File): { ext: string; mime: string } | null {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return { ext: '.jpg', mime: 'image/jpeg' };
  if (mime === 'image/png') return { ext: '.png', mime: 'image/png' };
  if (mime === 'image/webp') return { ext: '.webp', mime: 'image/webp' };
  if (mime === 'image/gif') return { ext: '.gif', mime: 'image/gif' };
  if (mime === 'image/avif') return { ext: '.avif', mime: 'image/avif' };
  if (mime === 'image/svg+xml') return { ext: '.svg', mime: 'image/svg+xml' };
  if (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon') return { ext: '.ico', mime: 'image/x-icon' };
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { ext: '.jpg', mime: 'image/jpeg' };
  if (lower.endsWith('.png')) return { ext: '.png', mime: 'image/png' };
  if (lower.endsWith('.webp')) return { ext: '.webp', mime: 'image/webp' };
  if (lower.endsWith('.gif')) return { ext: '.gif', mime: 'image/gif' };
  if (lower.endsWith('.avif')) return { ext: '.avif', mime: 'image/avif' };
  if (lower.endsWith('.svg')) return { ext: '.svg', mime: 'image/svg+xml' };
  if (lower.endsWith('.ico')) return { ext: '.ico', mime: 'image/x-icon' };
  return null;
}

async function renderCanvasBlob(
  img: HTMLImageElement,
  maxDim: number,
  targetMime: string,
  quality: number
): Promise<Blob | null> {
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (!width || !height) return null;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), targetMime, quality);
  });
}

export async function optimizeImageFileForUpload(file: File): Promise<File> {
  const inferred = inferImageExtensionAndMime(file);
  if (!inferred) return file;
  if (inferred.mime === 'image/svg+xml' || inferred.mime === 'image/x-icon' || inferred.mime === 'image/gif') {
    return file;
  }
  if (file.size <= 350 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const targetMime =
          inferred.mime === 'image/png' || inferred.mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const targetExt = targetMime === 'image/webp' ? '.webp' : '.jpg';
        const passes = [
          { maxDim: 1600, quality: 0.85 },
          { maxDim: 1280, quality: 0.78 },
          { maxDim: 960, quality: 0.68 },
        ];
        let bestBlob: Blob | null = null;
        for (const pass of passes) {
          const candidate = await renderCanvasBlob(img, pass.maxDim, targetMime, pass.quality);
          if (candidate && (!bestBlob || candidate.size < bestBlob.size)) {
            bestBlob = candidate;
          }
          if (bestBlob && bestBlob.size <= 1.8 * 1024 * 1024) {
            break;
          }
        }
        URL.revokeObjectURL(objectUrl);
        if (!bestBlob || (bestBlob.size >= file.size && file.size <= 3.5 * 1024 * 1024)) {
          resolve(file);
          return;
        }
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
        resolve(new File([bestBlob], `${baseName}${targetExt}`, { type: targetMime }));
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

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function inferUploadMimeType(file: File): string {
  const rawType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.opus')) return 'audio/opus';
  if (lower.endsWith('.amr')) return 'audio/amr';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.mpg') || lower.endsWith('.mpeg')) return 'video/mpeg';
  return inferImageExtensionAndMime(file)?.mime || 'application/octet-stream';
}

function isQuotaExceededError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units') ||
    msg.includes('http 429')
  );
}

async function persistMediaBlobFromClient(file: File, filename: string, uid: string): Promise<boolean> {
  if (file.size <= 0 || file.size > 33_554_432) return false;
  const blobId = toMediaBlobDocId(filename);
  if (!blobId || !uid) return false;
  const b64 = await fileToBase64(file);
  // 580 KB base64 chunks (multiple of 4) stay safely below the 900 KB firestore.rules limit
  // while keeping files up to 32 MB under 78 chunks (max 80) and writing much faster.
  const CHUNK_LEN = 580_000;
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += CHUNK_LEN) {
    chunks.push(b64.slice(i, i + CHUNK_LEN));
  }
  const chunkCount = chunks.length;
  if (chunkCount < 1 || chunkCount > 80) return false;
  const mimeType = inferUploadMimeType(file);

  const writeSingleDoc = async (op: { id: string; data: Record<string, unknown> }): Promise<void> => {
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'media_blobs', op.id), op.data);
        await batch.commit();
        return;
      } catch (err) {
        lastErr = err;
        if (isQuotaExceededError(err)) {
          throw err;
        }
        const errCode = (err as { code?: string })?.code || '';
        const errMsg = err instanceof Error ? err.message : String(err);
        if (errCode === 'permission-denied' || errMsg.toLowerCase().includes('permission')) {
          const existing = await getDoc(doc(db, 'media_blobs', op.id)).catch(() => null);
          if (existing?.exists()) {
            const d = existing.data() as { filename?: string; size?: number };
            if (d?.filename === filename && Number(d?.size) === file.size) {
              return;
            }
          }
        }
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 350 * attempt));
        }
      }
    }
    throw lastErr || new Error('Failed to persist media chunk to cloud storage.');
  };

  // Write chunk documents FIRST with bounded concurrency, then commit the parent metadata doc LAST.
  if (chunkCount > 1) {
    const chunkOps = chunks.map((chunkData, i) => {
      const chunkId = `${blobId}__c${i}`;
      return {
        id: chunkId,
        data: {
          id: chunkId,
          filename,
          mimeType,
          size: file.size,
          chunkCount,
          dataBase64: chunkData,
          uploadedBy: uid,
          createdAt: serverTimestamp(),
        },
      };
    });
    const CONCURRENCY = 4;
    for (let i = 0; i < chunkOps.length; i += CONCURRENCY) {
      await Promise.all(chunkOps.slice(i, i + CONCURRENCY).map(writeSingleDoc));
    }
  }

  await writeSingleDoc({
    id: blobId,
    data: {
      id: blobId,
      filename,
      mimeType,
      size: file.size,
      chunkCount,
      dataBase64: chunkCount === 1 ? chunks[0] : '',
      uploadedBy: uid,
      createdAt: serverTimestamp(),
    },
  });

  const verifyParent = await getDoc(doc(db, 'media_blobs', blobId)).catch(() => null);
  return Boolean(verifyParent?.exists());
}

class UploadHttpError extends Error {
  status: number;
  isNonJson: boolean;

  constructor(message: string, status: number, isNonJson = false) {
    super(message);
    this.status = status;
    this.isNonJson = isNonJson;
  }
}

function summarizeNonJsonResponse(rawText: string): string {
  return rawText
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function parseServerJsonResponse(status: number, responseText: string, defaultLabel: string): Record<string, unknown> {
  const trimmed = (responseText || '').trim();
  if (!trimmed) {
    if (status >= 200 && status < 300) {
      return {};
    }
    throw new UploadHttpError(`${defaultLabel} failed (HTTP ${status}, empty server response).`, status, true);
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
    throw new Error('Unexpected JSON shape');
  } catch {
    const snippet = summarizeNonJsonResponse(trimmed);
    throw new UploadHttpError(
      snippet
        ? `${defaultLabel} failed (HTTP ${status}): ${snippet}`
        : `${defaultLabel} failed (HTTP ${status}, non-JSON response).`,
      status,
      true
    );
  }
}

async function waitForAuthUser(errorMessage: string) {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => undefined);
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error(errorMessage);
  }
  return user;
}

function createUploadSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

async function sendSingleXhrUpload(
  file: File,
  token: string,
  onProgress?: (percent: number) => void
): Promise<UploadedMediaResult> {
  return new Promise<UploadedMediaResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);
    xhr.timeout = 120_000;

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 90);
        onProgress(percent);
      }
    });

    xhr.addEventListener('load', () => {
      try {
        const data = parseServerJsonResponse(xhr.status, xhr.responseText, 'Upload');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data as unknown as UploadedMediaResult);
        } else {
          const msg =
            (typeof data.error === 'string' && data.error.trim()) ||
            `Upload failed (HTTP ${xhr.status}).`;
          reject(new UploadHttpError(msg, xhr.status, false));
        }
      } catch (err) {
        reject(err);
      }
    });

    xhr.addEventListener('error', () => {
      reject(new UploadHttpError('Network error while uploading file from device.', 0, false));
    });

    xhr.addEventListener('timeout', () => {
      reject(new UploadHttpError('Upload request timed out while communicating with server.', 408, false));
    });

    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.send(formData);
  });
}

async function uploadDeviceFileChunked(
  file: File,
  onProgress?: (percent: number) => void,
  chunkSizeBytes = 512 * 1024
): Promise<UploadedMediaResult> {
  const user = await waitForAuthUser('Please sign in before uploading files from your device.');

  let token = await user.getIdToken();
  const uploadSessionId = createUploadSessionId();
  const effectiveChunkSize = Math.max(256 * 1024, chunkSizeBytes);
  const totalChunks = Math.max(1, Math.ceil(file.size / effectiveChunkSize));
  const mimeType = inferUploadMimeType(file);
  const originalName = file.name || 'media.bin';

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * effectiveChunkSize;
    const end = Math.min(file.size, start + effectiveChunkSize);
    const slice = file.slice(start, end, mimeType);

    let attempt = 0;
    while (attempt < 2) {
      attempt += 1;
      try {
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          const formData = new FormData();
          formData.append('uploadSessionId', uploadSessionId);
          formData.append('chunkIndex', String(chunkIndex));
          formData.append('totalChunks', String(totalChunks));
          formData.append('originalName', originalName);
          formData.append('mimeType', mimeType);
          formData.append('chunk', slice, `${originalName}.part${chunkIndex}`);
          xhr.timeout = 120_000;

          xhr.upload.addEventListener('progress', (event) => {
            if (event.lengthComputable && onProgress) {
              const overallBytes = start + event.loaded;
              const percent = Math.min(88, Math.round((overallBytes / Math.max(1, file.size)) * 88));
              onProgress(percent);
            }
          });

          xhr.addEventListener('load', () => {
            try {
              const data = parseServerJsonResponse(xhr.status, xhr.responseText, 'Chunk upload');
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve();
              } else {
                const msg =
                  (typeof data.error === 'string' && data.error.trim()) ||
                  `Chunk upload failed (HTTP ${xhr.status}).`;
                reject(new UploadHttpError(msg, xhr.status, false));
              }
            } catch (err) {
              reject(err);
            }
          });

          xhr.addEventListener('error', () => {
            reject(new UploadHttpError('Network error while uploading file chunk.', 0, false));
          });

          xhr.addEventListener('timeout', () => {
            reject(new UploadHttpError('Chunk upload request timed out.', 408, false));
          });

          xhr.open('POST', '/api/upload/chunk');
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          xhr.send(formData);
        });
        break;
      } catch (chunkErr) {
        const httpErr = chunkErr instanceof UploadHttpError ? chunkErr : null;
        if (httpErr?.status === 401 && attempt === 1) {
          token = await user.getIdToken(true);
          continue;
        }
        if (
          chunkIndex === 0 &&
          effectiveChunkSize > 512 * 1024 &&
          httpErr &&
          (httpErr.status === 413 || httpErr.isNonJson)
        ) {
          return await uploadDeviceFileChunked(file, onProgress, 512 * 1024);
        }
        const canRetryTransient =
          attempt === 1 &&
          (httpErr?.status === 0 || httpErr?.status === 408 || (httpErr && httpErr.status >= 500));
        if (canRetryTransient) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw chunkErr;
      }
    }
  }

  if (onProgress) onProgress(92);

  const uploadSingleChunk = async (chunkIndex: number): Promise<void> => {
    const start = chunkIndex * effectiveChunkSize;
    const end = Math.min(file.size, start + effectiveChunkSize);
    const slice = file.slice(start, end, mimeType);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append('uploadSessionId', uploadSessionId);
      formData.append('chunkIndex', String(chunkIndex));
      formData.append('totalChunks', String(totalChunks));
      formData.append('originalName', originalName);
      formData.append('mimeType', mimeType);
      formData.append('chunk', slice, `${originalName}.part${chunkIndex}`);
      xhr.timeout = 120_000;
      xhr.addEventListener('load', () => {
        try {
          const data = parseServerJsonResponse(xhr.status, xhr.responseText, 'Chunk upload');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            const msg =
              (typeof data.error === 'string' && data.error.trim()) ||
              `Chunk upload failed (HTTP ${xhr.status}).`;
            reject(new UploadHttpError(msg, xhr.status, false));
          }
        } catch (err) {
          reject(err);
        }
      });
      xhr.addEventListener('error', () => {
        reject(new UploadHttpError('Network error while uploading file chunk.', 0, false));
      });
      xhr.addEventListener('timeout', () => {
        reject(new UploadHttpError('Chunk upload request timed out.', 408, false));
      });
      xhr.open('POST', '/api/upload/chunk');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.send(formData);
    });
  };

  const callComplete = async (): Promise<{ status: number; data: Record<string, unknown> }> => {
    let res = await fetch('/api/upload/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        uploadSessionId,
        totalChunks,
        originalName,
        mimeType,
      }),
    });
    if (res.status === 401) {
      token = await user.getIdToken(true);
      res = await fetch('/api/upload/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          uploadSessionId,
          totalChunks,
          originalName,
          mimeType,
        }),
      });
    }
    const raw = await res.text().catch(() => '');
    const data = parseServerJsonResponse(res.status, raw, 'Upload assembly');
    return { status: res.status, data };
  };

  let complete = await callComplete();

  // If the server reported missing chunks (e.g., transient write or multi-instance routing),
  // resend the exact missing chunks once and re-attempt assembly.
  if (complete.status === 409) {
    const missingRaw = complete.data.missingChunkIndices;
    const missingIndices = Array.isArray(missingRaw)
      ? missingRaw
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n < totalChunks)
      : Array.from({ length: totalChunks }, (_v, idx) => idx);
    for (const idx of missingIndices) {
      try {
        await uploadSingleChunk(idx);
      } catch (resendErr) {
        console.warn(`[uploadService] Resend chunk ${idx + 1}/${totalChunks} failed:`, resendErr);
      }
    }
    complete = await callComplete();
  }

  if (complete.status === 409 && file.size <= 28 * 1024 * 1024) {
    // Safety fallback: send the entire file atomically in one request so multi-instance routing cannot split chunks
    return await sendSingleXhrUpload(file, token, onProgress);
  }

  if (complete.status < 200 || complete.status >= 300) {
    const msg =
      (typeof complete.data.error === 'string' && complete.data.error.trim()) ||
      `Upload assembly failed (HTTP ${complete.status}).`;
    throw new UploadHttpError(msg, complete.status, false);
  }
  return complete.data as unknown as UploadedMediaResult;
}

export async function uploadDeviceFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedMediaResult> {
  const user = await waitForAuthUser('Please sign in before uploading files from your device.');
  const [initialToken, preparedFile] = await Promise.all([
    user.getIdToken(),
    optimizeImageFileForUpload(file),
  ]);
  const inferredImg = inferImageExtensionAndMime(preparedFile);
  // Upload files up to 28 MB in one atomic HTTP request to prevent multi-instance missing-chunk 409 errors;
  // proxies enforcing smaller limits (HTTP 413 / non-JSON) automatically fall back to chunked upload below.
  const SINGLE_UPLOAD_THRESHOLD = 28 * 1024 * 1024;

  const attemptUpload = async (): Promise<UploadedMediaResult> => {
    if (preparedFile.size > SINGLE_UPLOAD_THRESHOLD) {
      return await uploadDeviceFileChunked(preparedFile, onProgress);
    }

    try {
      return await sendSingleXhrUpload(preparedFile, initialToken, onProgress);
    } catch (firstErr) {
      const httpErr = firstErr instanceof UploadHttpError ? firstErr : null;
      if (httpErr?.status === 401) {
        const refreshedToken = await user.getIdToken(true);
        try {
          return await sendSingleXhrUpload(preparedFile, refreshedToken, onProgress);
        } catch (retryErr) {
          const retryHttp = retryErr instanceof UploadHttpError ? retryErr : null;
          if (
            retryHttp &&
            (retryHttp.isNonJson ||
              retryHttp.status === 413 ||
              retryHttp.status === 408 ||
              retryHttp.status >= 500 ||
              retryHttp.status === 0)
          ) {
            return await uploadDeviceFileChunked(preparedFile, onProgress, 512 * 1024);
          }
          throw retryErr;
        }
      }
      if (
        httpErr &&
        (httpErr.isNonJson ||
          httpErr.status === 413 ||
          httpErr.status === 408 ||
          httpErr.status >= 500 ||
          httpErr.status === 0)
      ) {
        return await uploadDeviceFileChunked(preparedFile, onProgress, 512 * 1024);
      }
      throw firstErr;
    }
  };

  const buildFallbackExt = (f: File, fallbackMime: string): string => {
    const lower = (f.name || '').toLowerCase();
    const match = lower.match(/\.(mp3|wav|flac|ogg|opus|amr|m4a|aac|mp4|mov|webm|mkv|jpg|jpeg|png|webp|gif|svg|ico)$/);
    if (match) return match[1] === 'jpeg' ? '.jpg' : `.${match[1]}`;
    if (fallbackMime === 'audio/mpeg') return '.mp3';
    if (fallbackMime === 'audio/wav') return '.wav';
    if (fallbackMime === 'audio/flac') return '.flac';
    if (fallbackMime === 'audio/mp4') return '.m4a';
    if (fallbackMime === 'audio/aac') return '.aac';
    if (fallbackMime === 'audio/ogg' || fallbackMime === 'audio/opus') return '.ogg';
    if (fallbackMime === 'audio/amr') return '.amr';
    if (fallbackMime === 'video/mp4') return '.mp4';
    return inferredImg?.ext || '.bin';
  };

  const makeFallbackFilename = (f: File, mime: string): string => {
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return `${randomPart}${buildFallbackExt(f, mime)}`;
  };

  const preparedMime = inferUploadMimeType(preparedFile);
  const preparedIsAudio = preparedMime.startsWith('audio/');

  const serverResult: UploadedMediaResult = await attemptUpload().catch(async (err): Promise<UploadedMediaResult> => {
    const canClientPersistFallback =
      (Boolean(inferredImg) && preparedFile.size <= 4_000_000) ||
      (preparedIsAudio && preparedFile.size <= 33_554_432);
    if (canClientPersistFallback) {
      const fallbackFilename = makeFallbackFilename(preparedFile, preparedMime);
      const saved = await persistMediaBlobFromClient(preparedFile, fallbackFilename, user.uid).catch((persistErr) => {
        console.warn('[uploadService] Direct cloud fallback failed:', persistErr);
        return false;
      });
      if (saved) {
        if (onProgress) onProgress(100);
        return {
          url: `/uploads/${fallbackFilename}`,
          filename: fallbackFilename,
          originalName: file.name,
          mimeType: preparedIsAudio ? preparedMime : inferredImg?.mime || preparedMime,
          size: preparedFile.size,
          category: preparedIsAudio ? 'audio' : 'image',
          persisted: true,
          storageBackend: 'firestore_media_blobs',
        };
      }
    }
    throw err;
  });

  const isAudioUpload =
    serverResult.category === 'audio' || preparedIsAudio;

  if (isAudioUpload && serverResult.filename) {
    void putAudioInVault({
      filename: serverResult.filename,
      url: serverResult.url,
      blob: preparedFile,
      mimeType: serverResult.mimeType || preparedMime,
      originalName: file.name,
    }).catch(() => undefined);
  }

  if (
    (serverResult.category === 'image' || isAudioUpload || Boolean(inferredImg)) &&
    serverResult.persisted !== true &&
    serverResult.filename &&
    preparedFile.size <= 33_554_432
  ) {
    const serverHitQuota =
      Boolean((serverResult as UploadedMediaResult & { quotaExceeded?: boolean }).quotaExceeded) ||
      isQuotaExceededError(serverResult.persistError || '');

    if (serverHitQuota && isAudioUpload) {
      throw new Error(
        serverResult.persistError ||
          'Audio storage fallback quota exceeded (Firestore free daily limit reached, resets midnight Pacific). Enable Firebase Storage or configure S3/R2 for unlimited persistent audio storage.'
      );
    }

    let clientErrMsg = '';
    let clientHitQuota = false;
    let clientPersisted = serverHitQuota
      ? false
      : await persistMediaBlobFromClient(preparedFile, serverResult.filename, user.uid).catch((err) => {
          clientErrMsg = err instanceof Error ? err.message : '';
          clientHitQuota = isQuotaExceededError(err);
          return false;
        });

    // If reusing the server filename failed (e.g., partial immutable chunk conflict), retry once with a fresh filename.
    // Skip retry immediately if Firestore daily quota is exhausted.
    if (!clientPersisted && !clientHitQuota && !serverHitQuota && isAudioUpload) {
      const freshFilename = makeFallbackFilename(preparedFile, serverResult.mimeType || preparedMime);
      const freshSaved = await persistMediaBlobFromClient(preparedFile, freshFilename, user.uid).catch((err) => {
        if (!clientErrMsg) clientErrMsg = err instanceof Error ? err.message : '';
        return false;
      });
      if (freshSaved) {
        clientPersisted = true;
        serverResult.filename = freshFilename;
        serverResult.url = `/uploads/${freshFilename}`;
        void putAudioInVault({
          filename: freshFilename,
          url: serverResult.url,
          blob: preparedFile,
          mimeType: serverResult.mimeType || preparedMime,
          originalName: file.name,
        }).catch(() => undefined);
      }
    }
    if (clientPersisted) {
      serverResult.persisted = true;
      serverResult.storageBackend = 'firestore_media_blobs';
    } else if (isAudioUpload) {
      const detail = serverResult.persistError || clientErrMsg;
      if (clientHitQuota || isQuotaExceededError(detail)) {
        throw new Error(
          'Audio storage fallback quota exceeded (Firestore free daily limit reached, resets midnight Pacific). Enable Firebase Storage or configure S3/R2 for unlimited persistent audio storage.'
        );
      }
      throw new Error(
        detail
          ? `Audio file could not be saved permanently to Zedvevo storage (${detail}). Please retry uploading.`
          : 'Audio file could not be saved permanently to Zedvevo storage. Please check your connection and retry uploading.'
      );
    }
  } else if (isAudioUpload && serverResult.persisted !== true && preparedFile.size > 33_554_432) {
    throw new Error(
      'Audio file exceeds the 32 MB cloud storage limit. Please compress it to MP3 under 32 MB (or configure S3/R2 or Firebase Storage) and retry.'
    );
  }

  if (onProgress) onProgress(100);
  return serverResult;
}

const inFlightRehydrates = new Map<string, Promise<{ restored: boolean; blob?: Blob; url?: string }>>();

export async function rehydrateMissingAudioFromVault(
  urlOrFilename: string
): Promise<{ restored: boolean; blob?: Blob; url?: string }> {
  const key = (urlOrFilename || '').trim();
  if (!key) return { restored: false };
  const existing = inFlightRehydrates.get(key);
  if (existing) return existing;

  const task = (async (): Promise<{ restored: boolean; blob?: Blob; url?: string }> => {
    const rec = await getAudioFromVault(key);
    if (!rec || !rec.blob || rec.blob.size < 128) {
      return { restored: false };
    }
    const targetUrl = rec.url || (rec.filename ? `/uploads/${rec.filename}` : key);
    const user = auth.currentUser;
    if (!user) {
      return { restored: false, blob: rec.blob, url: targetUrl };
    }
    try {
      const token = await user.getIdToken();
      const formData = new FormData();
      formData.append('filename', rec.filename);
      formData.append(
        'file',
        rec.blob,
        rec.originalName || rec.filename || 'restored-audio.mp3'
      );
      const res = await fetch('/api/upload/rehydrate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!res.ok) {
        return { restored: false, blob: rec.blob, url: targetUrl };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        persisted?: boolean;
        url?: string;
      };
      return {
        restored: Boolean(data.ok && data.persisted !== false),
        blob: rec.blob,
        url: data.url || targetUrl,
      };
    } catch {
      return { restored: false, blob: rec.blob, url: targetUrl };
    } finally {
      inFlightRehydrates.delete(key);
    }
  })();

  inFlightRehydrates.set(key, task);
  return task;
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
  const res = await fetch('/api/youtube/official/status', { headers, cache: 'no-store' });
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
  const res = await fetch(`/api/youtube/official/videos${refresh ? '?refresh=true' : ''}`, { cache: 'no-store' });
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
  allowedDownloadUrl?: string;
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
  const user = await waitForAuthUser('Please sign in before uploading a video to Zedvevo.');

  // Stage larger videos through chunked /api/upload so reverse proxies never reject with HTTP 413
  if (params.file.size > 3.5 * 1024 * 1024) {
    let resolvedThumbUrl = params.thumbnailUrl;
    if (!resolvedThumbUrl && params.thumbnailFile) {
      const upThumb = await uploadDeviceFile(params.thumbnailFile, (pct) => {
        params.onProgress?.(Math.round(pct * 0.1));
      });
      resolvedThumbUrl = upThumb.url;
    }
    const upVid = await uploadDeviceFile(params.file, (pct) => {
      const base = resolvedThumbUrl ? 10 : 0;
      const span = 82 - base;
      params.onProgress?.(base + Math.round((pct / 100) * span));
    });

    let token = await user.getIdToken();
    const jsonBody = JSON.stringify({
      videoUrl: upVid.url,
      mimeType: upVid.mimeType,
      thumbnailUrl: resolvedThumbUrl,
      title: params.title,
      description: params.description,
      category: params.category,
      privacyStatus: params.privacyStatus,
      existingHashes: params.existingHashes || [],
      uploadAuthToken: params.uploadAuthToken,
      adminDirect: Boolean(params.adminDirect),
    });

    let res = await fetch('/api/youtube/central-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: jsonBody,
    });
    if (res.status === 401) {
      token = await user.getIdToken(true);
      res = await fetch('/api/youtube/central-upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: jsonBody,
      });
    }
    const rawText = await res.text().catch(() => '');
    const data = parseServerJsonResponse(res.status, rawText, 'Central video publish');
    if (!res.ok) {
      throw new CentralUploadError(
        (typeof data.error === 'string' && data.error) || `Central video publish failed (HTTP ${res.status}).`,
        {
          retryFileUrl: typeof data.retryFileUrl === 'string' ? data.retryFileUrl : undefined,
          fileHash: typeof data.fileHash === 'string' ? data.fileHash : undefined,
          statusCode: res.status,
        }
      );
    }
    params.onProgress?.(100);
    return data as unknown as CentralYouTubeUploadResult;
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
        const data = parseServerJsonResponse(xhr.status, xhr.responseText, 'Central video publish');
        if (xhr.status >= 200 && xhr.status < 300) {
          if (params.onProgress) params.onProgress(100);
          resolve(data as unknown as CentralYouTubeUploadResult);
        } else {
          reject(
            new CentralUploadError(
              (typeof data.error === 'string' && data.error) || `Central video publish failed (HTTP ${xhr.status}).`,
              {
                retryFileUrl: typeof data.retryFileUrl === 'string' ? data.retryFileUrl : undefined,
                fileHash: typeof data.fileHash === 'string' ? data.fileHash : undefined,
                statusCode: xhr.status,
              }
            )
          );
        }
      } catch (err) {
        reject(err);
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
  const user = await waitForAuthUser('Administrator sign-in required.');
  let token = await user.getIdToken();
  let res = await fetch('/api/youtube/central-retry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  if (res.status === 401) {
    token = await user.getIdToken(true);
    res = await fetch('/api/youtube/central-retry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
  }
  const rawText = await res.text().catch(() => '');
  const data = parseServerJsonResponse(res.status, rawText, 'Video retry publish');
  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Failed to retry publishing video (HTTP ${res.status}).`
    );
  }
  return data as unknown as CentralYouTubeUploadResult;
}

export interface JingleProcessingResult {
  status: 'completed' | 'pending_jingle';
  jingleApplied: boolean;
  jingleId?: string;
  jingleUrl?: string;
  jingleTitle?: string;
  originalAudioUrl: string;
  brandedAudioUrl: string;
  persisted?: boolean;
  storageBackend?: string;
  storageWarning?: string;
  durationSec: number;
  duration: string;
  processingEngine?: string;
  message: string;
}

export async function processTrackJingle(params: {
  originalAudioUrl: string;
  coverUrl?: string;
  title: string;
  artistName: string;
  album?: string;
  jingleId?: string;
  jingleUrl?: string;
  enabled: boolean;
  position: 'beginning' | 'end' | 'both';
  offsetSec: number;
  volume: number;
  uploadAuthToken?: string;
  mode?: 'admin_reprocess' | 'admin_direct';
  adminDirect?: boolean;
}): Promise<JingleProcessingResult> {
  const user = await waitForAuthUser('Sign in required to process audio.');
  let token = await user.getIdToken();
  let res = await fetch('/api/audio/process-jingle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  if (res.status === 401) {
    token = await user.getIdToken(true);
    res = await fetch('/api/audio/process-jingle', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
  }
  const rawText = await res.text().catch(() => '');
  const data = parseServerJsonResponse(res.status, rawText, 'Audio mastering');
  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Failed to process audio jingle (HTTP ${res.status}).`
    );
  }
  return data as unknown as JingleProcessingResult;
}

export async function checkDuplicateSongApi(params: {
  audioHash?: string;
  title?: string;
}): Promise<{ duplicate: boolean; reason?: 'hash' | 'title'; match?: { id: string; title: string; artistName: string } }> {
  const user = auth.currentUser;
  if (!user) return { duplicate: false };
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/audio/check-duplicate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return { duplicate: false };
    return (await res.json().catch(() => ({ duplicate: false }))) as {
      duplicate: boolean;
      reason?: 'hash' | 'title';
      match?: { id: string; title: string; artistName: string };
    };
  } catch {
    return { duplicate: false };
  }
}

export async function fetchJinglesConfigApi(): Promise<JingleSettings | null> {
  try {
    const headers: Record<string, string> = {};
    if (auth.currentUser) {
      headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
    }
    const res = await fetch('/api/jingles', { headers, cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as JingleSettings | null;
  } catch {
    return null;
  }
}

export async function saveJinglesConfigApi(
  payload: Partial<JingleSettings> & { jingles?: JingleItem[] }
): Promise<JingleSettings> {
  const res = await fetchWithAdminTokenRetry('/api/jingles', (token) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }));
  const data = await parseAdminApiResponse<{ ok: boolean; config: JingleSettings }>(res, 'Failed to save jingle config');
  return data.config;
}

export async function deleteJingleApi(jingleId: string): Promise<JingleSettings> {
  const res = await fetchWithAdminTokenRetry(`/api/jingles/${encodeURIComponent(jingleId)}`, (token) => ({
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }));
  const data = await parseAdminApiResponse<{ ok: boolean; config: JingleSettings }>(res, 'Failed to delete jingle');
  return data.config;
}

export async function generateDefaultJingle(): Promise<{ url: string; filename: string; durationSec?: number; generator?: string }> {
  const user = await waitForAuthUser('Sign in required.');
  let token = await user.getIdToken();
  let res = await fetch('/api/audio/generate-default-jingle', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 401) {
    token = await user.getIdToken(true);
    res = await fetch('/api/audio/generate-default-jingle', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
  const rawText = await res.text().catch(() => '');
  const data = parseServerJsonResponse(res.status, rawText, 'Default jingle generation');
  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Failed to generate default jingle (HTTP ${res.status}).`
    );
  }
  return data as { url: string; filename: string; durationSec?: number; generator?: string };
}

export function getBrandedDownloadUrl(
  sourceAudioUrl: string,
  trackTitle: string,
  artistName: string,
  opts?: { trackId?: string; jingleUrl?: string; coverUrl?: string; album?: string }
): string {
  const qs = new URLSearchParams();
  if (sourceAudioUrl) qs.set('file', sourceAudioUrl);
  qs.set('name', trackTitle.trim() || 'Zedvevo-Track');
  if (artistName.trim()) qs.set('artist', artistName.trim());
  if (opts?.trackId) qs.set('trackId', opts.trackId);
  if (opts?.jingleUrl) qs.set('jingle', opts.jingleUrl);
  if (opts?.coverUrl) qs.set('cover', opts.coverUrl);
  if (opts?.album) qs.set('album', opts.album);
  return `/api/audio/download?${qs.toString()}`;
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
    cache: 'no-store',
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

export interface ProcessedMediaThumbnails {
  ok: boolean;
  primaryUrl: string;
  coverUrl: string;
  thumbnailUrl: string;
  ogImageUrl: string;
  mobileThumbnailUrl: string;
  thumbnailVariants: ThumbnailVariants;
  generatedFrom: 'uploaded_image' | 'video_frame' | 'remote_image' | 'studio_artwork';
}

export async function processMediaThumbnailApi(params: {
  mediaType: 'song' | 'video' | 'album' | 'icon' | 'logo';
  sourceImageUrl?: string;
  sourceVideoUrl?: string;
  youtubeId?: string;
  title?: string;
  artistName?: string;
  genre?: string;
}): Promise<ProcessedMediaThumbnails> {
  const user = await waitForAuthUser('Sign in required to process media thumbnails.');
  let token = await user.getIdToken();
  const sendReq = (tok: string) =>
    fetch('/api/media/process-thumbnail', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tok}`,
      },
      body: JSON.stringify(params),
    });

  let res = await sendReq(token);
  if (res.status === 401) {
    token = await user.getIdToken(true);
    res = await sendReq(token);
  }
  const rawText = await res.text().catch(() => '');
  const data = parseServerJsonResponse(res.status, rawText, 'Thumbnail processing');
  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Thumbnail processing failed (HTTP ${res.status}).`
    );
  }
  return data as unknown as ProcessedMediaThumbnails;
}

export interface MediaMigrationAudit {
  ok: boolean;
  totalSongs: number;
  songsMissingThumb: number;
  songsNeedOptimize: number;
  songsNeedMeta: number;
  totalVideos: number;
  videosMissingThumb: number;
  videosNeedOptimize: number;
  videosNeedMeta: number;
}

export async function fetchMediaMigrationAuditApi(): Promise<MediaMigrationAudit> {
  const res = await fetchWithAdminTokenRetry('/api/media/migration-audit', (token) => ({
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse<MediaMigrationAudit>(res, 'Failed to audit media thumbnails');
}

export async function runMediaMigrationApi(params?: {
  mediaType?: 'all' | 'song' | 'video';
  limit?: number;
}): Promise<{
  ok: boolean;
  updatedSongs: number;
  updatedVideos: number;
  skipped: number;
  errors: number;
}> {
  const res = await fetchWithAdminTokenRetry('/api/media/migrate-catalog', (token) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params || {}),
  }));
  return parseAdminApiResponse(res, 'Catalog thumbnail migration failed');
}

export type ShareContentType =
  | 'home'
  | 'video'
  | 'post'
  | 'song'
  | 'album'
  | 'playlist'
  | 'podcast'
  | 'episode'
  | 'artist'
  | 'profile'
  | 'nominee'
  | 'awards';

export async function registerShareMetadata(payload: {
  type: ShareContentType;
  id: string;
  slug?: string;
  title: string;
  description?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  ogImageUrl?: string;
  mobileThumbnailUrl?: string;
  imageAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
  duration?: string;
  genre?: string;
  category?: string;
  categoryName?: string;
  featuring?: string;
  producer?: string;
  releaseDate?: string;
  plays?: number;
  views?: number;
  likes?: number;
  authorName?: string;
  creatorName?: string;
  youtubeId?: string;
  isPublished?: boolean;
  originalAudioUrl?: string;
  brandedAudioUrl?: string;
  jingleId?: string;
  jingleUrl?: string;
  jingleTitle?: string;
  audioHash?: string;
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
      body: JSON.stringify({
        ...payload,
        thumbnailUrl: payload.thumbnailUrl || payload.imageUrl,
        creatorName: payload.creatorName || payload.authorName,
      }),
    });
    return await res.json().catch(() => ({}));
  } catch {
    return null;
  }
}

export async function resolveShareMetadata(type: ShareContentType, slugOrId: string) {
  const res = await fetch(
    `/api/share/meta?type=${encodeURIComponent(type)}&key=${encodeURIComponent(slugOrId)}&slug=${encodeURIComponent(slugOrId)}`,
    { cache: 'no-store' }
  );
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

// --- Local Awards Client API Services ---

export async function uploadAwardNomineePhoto(file: File): Promise<{ url: string; filename: string; mimeType: string; size: number }> {
  const preparedFile = await optimizeImageFileForUpload(file);
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => undefined);
  }

  const sendPhotoUpload = async (token?: string) => {
    const formData = new FormData();
    formData.append('file', preparedFile);
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch('/api/awards/upload-photo', {
      method: 'POST',
      headers,
      body: formData,
    });
  };

  let token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
  let res = await sendPhotoUpload(token || undefined);
  if (res.status === 401 && auth.currentUser) {
    token = await auth.currentUser.getIdToken(true).catch(() => '');
    res = await sendPhotoUpload(token || undefined);
  }
  const rawText = await res.text().catch(() => '');
  const data = parseServerJsonResponse(res.status, rawText, 'Nominee photo upload');
  if (!res.ok) {
    throw new Error(
      (typeof data.error === 'string' && data.error) || `Failed to upload nominee image (HTTP ${res.status}).`
    );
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
  const res = await fetch(`/api/awards/nominees/status/${encodeURIComponent(referenceId)}`, { cache: 'no-store' });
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
  const res = await fetch(`/api/awards/vote/status/${encodeURIComponent(referenceId)}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.status) {
    throw new Error(data.message || data.error || 'Unable to verify vote payment.');
  }
  return data;
}

export async function fetchAwardReceiptApi(referenceId: string): Promise<AwardReceipt | null> {
  const res = await fetch(`/api/awards/receipt/${encodeURIComponent(referenceId)}`, { cache: 'no-store' });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as AwardReceipt | null;
}

export async function fetchPublicAwardsApi(): Promise<{
  campaigns: AwardsCampaign[];
  categories: AwardCategory[];
  nominees: AwardNominee[];
  settings?: { defaultNominationFeeZmw?: number; defaultVotePriceZmw?: number; currency?: string };
}> {
  const res = await fetch('/api/awards/public', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Unable to refresh public awards standings.');
  }
  const data = (await res.json().catch(() => ({}))) as {
    campaigns?: AwardsCampaign[];
    categories?: AwardCategory[];
    nominees?: AwardNominee[];
    settings?: { defaultNominationFeeZmw?: number; defaultVotePriceZmw?: number; currency?: string };
  };
  return {
    campaigns: Array.isArray(data.campaigns) ? data.campaigns : [],
    categories: Array.isArray(data.categories) ? data.categories : [],
    nominees: Array.isArray(data.nominees) ? data.nominees : [],
    settings: data.settings,
  };
}

export async function syncAwardsLedgerApi(): Promise<{
  ok: boolean;
  syncedNominees: number;
  syncedVotes: number;
  errors: string[];
}> {
  const res = await fetchWithAdminTokenRetry('/api/admin/awards/sync-ledger', (token) => ({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }));
  return parseAdminApiResponse(res, 'Failed to sync public awards ledger');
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
    cache: 'no-store',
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


