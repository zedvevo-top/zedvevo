import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type ActiveStorageBackend = 's3_compatible' | 'firebase_storage' | 'firestore_media_blobs' | 'ephemeral_disk';

export interface ObjectStoragePutResult {
  ok: boolean;
  backend: 's3_compatible' | 'firebase_storage' | null;
  error?: string;
}

export interface ObjectStorageGetResult {
  buffer: Buffer;
  mimeType: string;
  backend: 's3_compatible' | 'firebase_storage';
}

export interface ObjectStorageStatus {
  s3Configured: boolean;
  s3Bucket: string;
  s3EndpointHost: string;
  firebaseStorageBucket: string;
  firebaseStorageReachable: boolean;
  firebaseStorageStatus: string;
  recommendedBackend: ActiveStorageBackend;
}

function getS3Config() {
  const endpoint = (process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.S3_BUCKET || '').trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.S3_REGION || 'auto').trim();
  const configured = Boolean(endpoint && bucket && accessKeyId && secretAccessKey);
  let endpointHost = '';
  if (endpoint) {
    try {
      endpointHost = new URL(endpoint).host;
    } catch {
      endpointHost = '';
    }
  }
  return { endpoint, endpointHost, bucket, accessKeyId, secretAccessKey, region, configured };
}

function getFirebaseStorageBucket(): string {
  const fromEnv = (process.env.FIREBASE_STORAGE_BUCKET || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { storageBucket?: string };
      if (parsed.storageBucket) return parsed.storageBucket.trim();
    }
  } catch {
    // Ignore missing config
  }
  return '';
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function buildAwsV4Headers(params: {
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
  endpoint: string;
  bucket: string;
  objectKey: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
}): { url: string; headers: Record<string, string> } {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const encodedKey = params.objectKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const parsedEndpoint = new URL(params.endpoint);
  const canonicalUri = `/${encodeURIComponent(params.bucket)}/${encodedKey}`;
  const url = `${parsedEndpoint.origin}${canonicalUri}`;

  const canonicalHeadersMap: Record<string, string> = {
    host: parsedEndpoint.host,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    canonicalHeadersMap['content-type'] = params.contentType;
  }
  const sortedKeys = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${canonicalHeadersMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const headers: Record<string, string> = {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': params.payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.contentType) {
    headers['Content-Type'] = params.contentType;
  }
  return { url, headers };
}

let cachedFbProbe: { checkedAt: number; reachable: boolean; status: string } | null = null;

export async function probeFirebaseStorageBucket(force = false): Promise<{ reachable: boolean; status: string }> {
  const bucket = getFirebaseStorageBucket();
  if (!bucket) return { reachable: false, status: 'No storageBucket configured' };
  const now = Date.now();
  if (!force && cachedFbProbe && now - cachedFbProbe.checkedAt < 60_000) {
    return { reachable: cachedFbProbe.reachable, status: cachedFbProbe.status };
  }
  try {
    const res = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
      { signal: AbortSignal.timeout(5_000) }
    );
    if (res.status === 404) {
      cachedFbProbe = { checkedAt: now, reachable: false, status: 'Not activated (HTTP 404)' };
    } else if (res.ok || res.status === 401 || res.status === 403) {
      // Bucket exists (401/403 just means anonymous listing is restricted by Storage rules)
      cachedFbProbe = { checkedAt: now, reachable: true, status: res.ok ? 'Active' : `Active (auth required, HTTP ${res.status})` };
    } else {
      cachedFbProbe = { checkedAt: now, reachable: false, status: `HTTP ${res.status}` };
    }
  } catch (err) {
    cachedFbProbe = {
      checkedAt: now,
      reachable: false,
      status: err instanceof Error ? err.message : 'Unreachable',
    };
  }
  return { reachable: cachedFbProbe.reachable, status: cachedFbProbe.status };
}

export async function getObjectStorageStatus(): Promise<ObjectStorageStatus> {
  const s3 = getS3Config();
  const fbBucket = getFirebaseStorageBucket();
  const fbProbe = await probeFirebaseStorageBucket();
  const recommendedBackend: ActiveStorageBackend = s3.configured
    ? 's3_compatible'
    : fbProbe.reachable
      ? 'firebase_storage'
      : 'firestore_media_blobs';
  return {
    s3Configured: s3.configured,
    s3Bucket: s3.configured ? s3.bucket : '',
    s3EndpointHost: s3.configured ? s3.endpointHost : '',
    firebaseStorageBucket: fbBucket,
    firebaseStorageReachable: fbProbe.reachable,
    firebaseStorageStatus: fbProbe.status,
    recommendedBackend,
  };
}

export async function putObjectToCloudStorage(params: {
  filename: string;
  buffer: Buffer;
  mimeType: string;
  authToken?: string;
}): Promise<ObjectStoragePutResult> {
  const cleanName = path.basename(params.filename);
  const objectKey = `uploads/${cleanName}`;
  const s3 = getS3Config();

  // 1. S3 / Cloudflare R2 / Backblaze B2 (true unlimited object storage)
  if (s3.configured) {
    try {
      const signed = buildAwsV4Headers({
        method: 'PUT',
        endpoint: s3.endpoint,
        bucket: s3.bucket,
        objectKey,
        region: s3.region,
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
        payloadHash: sha256Hex(params.buffer),
        contentType: params.mimeType,
      });
      const res = await fetch(signed.url, {
        method: 'PUT',
        headers: {
          ...signed.headers,
          'Content-Length': String(params.buffer.length),
        },
        body: new Uint8Array(params.buffer),
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) {
        return { ok: true, backend: 's3_compatible' };
      }
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        backend: null,
        error: `S3/R2 upload failed (HTTP ${res.status}): ${errText.slice(0, 180)}`,
      };
    } catch (err) {
      return {
        ok: false,
        backend: null,
        error: err instanceof Error ? err.message : 'S3/R2 upload request failed.',
      };
    }
  }

  // 2. Firebase Storage REST API (activates automatically once Storage is enabled in Firebase Console)
  const fbBucket = getFirebaseStorageBucket();
  if (fbBucket && params.authToken) {
    const fbProbe = await probeFirebaseStorageBucket();
    if (fbProbe.reachable) {
      try {
        const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(fbBucket)}/o?uploadType=media&name=${encodeURIComponent(objectKey)}`;
        const res = await fetch(uploadUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.authToken}`,
            'Content-Type': params.mimeType,
            'Content-Length': String(params.buffer.length),
          },
          body: new Uint8Array(params.buffer),
          signal: AbortSignal.timeout(90_000),
        });
        if (res.ok) {
          return { ok: true, backend: 'firebase_storage' };
        }
        const errText = await res.text().catch(() => '');
        return {
          ok: false,
          backend: null,
          error: `Firebase Storage upload failed (HTTP ${res.status}): ${errText.slice(0, 180)}`,
        };
      } catch (err) {
        return {
          ok: false,
          backend: null,
          error: err instanceof Error ? err.message : 'Firebase Storage upload request failed.',
        };
      }
    }
  }

  return { ok: false, backend: null };
}

export async function getObjectFromCloudStorage(filename: string): Promise<ObjectStorageGetResult | null> {
  const cleanName = path.basename(filename);
  const objectKey = `uploads/${cleanName}`;
  const s3 = getS3Config();

  if (s3.configured) {
    try {
      const signed = buildAwsV4Headers({
        method: 'GET',
        endpoint: s3.endpoint,
        bucket: s3.bucket,
        objectKey,
        region: s3.region,
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
        payloadHash: sha256Hex(''),
      });
      const res = await fetch(signed.url, {
        method: 'GET',
        headers: signed.headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.length > 0) {
          return {
            buffer: buf,
            mimeType: res.headers.get('content-type') || 'application/octet-stream',
            backend: 's3_compatible',
          };
        }
      }
    } catch {
      // Fall through to Firebase Storage / Firestore
    }
  }

  const fbBucket = getFirebaseStorageBucket();
  if (fbBucket) {
    const fbProbe = await probeFirebaseStorageBucket();
    if (fbProbe.reachable) {
      try {
        const dlUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(fbBucket)}/o/${encodeURIComponent(objectKey)}?alt=media`;
        const res = await fetch(dlUrl, { signal: AbortSignal.timeout(30_000) });
        if (res.ok) {
          const arr = await res.arrayBuffer();
          const buf = Buffer.from(arr);
          if (buf.length > 0) {
            return {
              buffer: buf,
              mimeType: res.headers.get('content-type') || 'application/octet-stream',
              backend: 'firebase_storage',
            };
          }
        }
      } catch {
        // Fall through to Firestore media_blobs
      }
    }
  }

  return null;
}

export async function deleteObjectFromCloudStorage(params: {
  filename: string;
  authToken?: string;
}): Promise<{ ok: boolean; deletedFrom: string[]; errors: string[] }> {
  const cleanName = path.basename(params.filename.trim());
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    return { ok: false, deletedFrom: [], errors: ['Invalid filename'] };
  }
  const objectKey = `uploads/${cleanName}`;
  const deletedFrom: string[] = [];
  const errors: string[] = [];
  const s3 = getS3Config();

  if (s3.configured) {
    try {
      const signed = buildAwsV4Headers({
        method: 'DELETE',
        endpoint: s3.endpoint,
        bucket: s3.bucket,
        objectKey,
        region: s3.region,
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
        payloadHash: sha256Hex(''),
      });
      const res = await fetch(signed.url, {
        method: 'DELETE',
        headers: signed.headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok || res.status === 204 || res.status === 404) {
        deletedFrom.push('s3_compatible');
      } else {
        errors.push(`S3 DELETE HTTP ${res.status}`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'S3 DELETE failed');
    }
  }

  const fbBucket = getFirebaseStorageBucket();
  if (fbBucket && params.authToken) {
    const fbProbe = await probeFirebaseStorageBucket();
    if (fbProbe.reachable) {
      try {
        const delUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(fbBucket)}/o/${encodeURIComponent(objectKey)}`;
        const res = await fetch(delUrl, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${params.authToken}` },
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok || res.status === 204 || res.status === 404) {
          deletedFrom.push('firebase_storage');
        } else {
          errors.push(`Firebase Storage DELETE HTTP ${res.status}`);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Firebase Storage DELETE failed');
      }
    }
  }

  return { ok: errors.length === 0, deletedFrom, errors };
}

