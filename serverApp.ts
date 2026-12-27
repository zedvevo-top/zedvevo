import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  getAdminFirestore,
  getAdminSdkStatus,
  recordAdminSdkFailure,
  RESOLVED_FIREBASE_PROJECT_ID,
  RESOLVED_FIRESTORE_DATABASE_ID,
  RESOLVED_FIREBASE_OAUTH_CLIENT_ID,
} from './server/firebaseAdmin.ts';
import {
  concatenateMp3WithId3,
  generateStarterMp3Buffer,
  probeMp3DurationSync,
} from './server/mp3Concat.ts';
import {
  createDownloadManager,
  DEFAULT_DOWNLOAD_SETTINGS,
  type DownloadFormatOption,
  type DownloadSettingsConfig,
} from './server/mediaConverter.ts';
import {
  detectProviderFromUrl,
  downloadAuthorizedRemoteMediaToDir,
  hasDirectMediaExtension,
  isRestrictedDrmHost,
  logDownloaderEvent,
  resolveExternalAuthorizedSource,
  searchAuthorizedDownloadAlternatives,
} from './server/authorizedMediaProviders.ts';
import {
  clearOgImageCache,
  generateBrandedOgCard,
  getOgImageCacheStats,
  inspectImageDimensions,
  loadDefaultLogoBuffer,
  optimizeUploadedImageVariants,
  type ShareContentType,
} from './server/ogImageService.ts';
import {
  createMetaManager,
  type StoredMetaConfig,
} from './server/metaIntegration.ts';
import {
  createAdsterraService,
  getEffectiveAdsterraApiKey,
  getEffectiveAdsterraPublisherId,
} from './server/adsterraService.ts';
import {
  createFacebookPagesManager,
  type StoredFacebookPage,
  type StoredFacebookPost,
  type FacebookSyncLog,
} from './server/facebookPagesManager.ts';
import {
  deleteObjectFromCloudStorage,
  getObjectFromCloudStorage,
  getObjectStorageStatus,
  putObjectToCloudStorage,
  type ActiveStorageBackend,
} from './server/objectStorage.ts';
import {
  fulfillNominationInLedger,
  fulfillVoteInLedger,
  getAdminLedgerSnapshot,
  getLedgerNomineeById,
  getLedgerRegistration,
  getLedgerSyncPendingItems,
  getLedgerTransaction,
  getLedgerUnsyncedNomineeCounts,
  getLedgerUnsyncedVoteCredits,
  getPublicLedgerNominees,
  incrementLedgerNomineeVoteIfPresent,
  isPermissionDeniedError,
  markLedgerNomineeSynced,
  markLedgerVoteSynced,
  recordInstantFreeNominationInLedger,
  recordInstantFreeVoteInLedger,
  recordPendingNominationInLedger,
  recordPendingVoteInLedger,
  updateLedgerRegistrationStatus,
  updateLedgerTransactionStatus,
} from './server/awardsLedger.ts';
import {
  createSignedUploadUrlInSupabase,
  deleteObjectFromSupabaseStorage,
  deleteRowFromSupabase,
  fetchExistingSupabasePayload,
  getBufferFromSupabaseStorage,
  getServerSupabaseConfig,
  getSupabaseAdminStatus,
  getSupabasePublicMediaUrl,
  getSupabaseStorageObjectAtPath,
  getSupabaseWriteClient,
  isServerlessRuntime,
  isValidSupabaseTable,
  listLipilaTransactionRowsFromSupabase,
  listSupabaseRows,
  migrateLocalUploadsToSupabaseStorage,
  pushBatchToSupabase,
  putBufferToSupabaseStorage,
  putSupabaseStorageObjectAtPath,
  readEncryptedServerConfigFromSupabase,
  removeSupabaseStoragePaths,
  resolveWriteClient,
  isSupabaseManualDisconnect,
  setRuntimeSupabaseWriteConfig,
  setSupabaseManualDisconnect,
  SUPABASE_MEDIA_BUCKET,
  SUPABASE_TABLES,
  syncAdminUserToSupabaseAuth,
  verifySupabaseWriteKey,
  writeEncryptedServerConfigToSupabase,
  type SupabaseTableName,
} from './server/supabaseService.ts';
import {
  activateArtistMembership,
  adminUpdateArtistMembership,
  claimFreeArtwork,
  ensureVapidKeys,
  getArtistMembership,
  getMembershipTransaction,
  getPushStats,
  isMembershipRecordActive,
  listAllMemberships,
  listAllMembershipTxs,
  removePushSubscription,
  saveMembershipTransaction,
  savePushSubscription,
  sendWebPushToTopic,
  type PushTopic,
} from './server/pushAndMembership.ts';
import {
  getAllServerAuditLogs,
  getContributionsSummary,
  getContributionTx,
  getTopVisitedPages,
  initiateLipilaCardCheckout,
  listAllContributionTxs,
  recordPageVisit,
  recordServerActivityLog,
  recordServerAdminLog,
  saveContributionTx,
} from './server/activityAndPayments.ts';
import {
  dispatchAppCreatorWebhookEvent,
  getAppCreator24Config,
  getConnectedPhoneDevices,
  registerConnectedPhoneDevice,
  updateAppCreator24Config,
  verifyAppCreator24OptionalKey,
} from './server/appCreator24Service.ts';
import {
  ROUTENOTE_ACCESS_FEE_ZMW,
  ROUTENOTE_CURRENCY,
  ROUTENOTE_PAYMENT_DESCRIPTION,
  ROUTENOTE_PAYMENT_PURPOSE,
  ROUTENOTE_PORTAL_URL,
  adminSetRouteNoteAccess,
  getRouteNoteEntitlement,
  getRouteNoteTransaction,
  grantPermanentRouteNoteAccessFromVerifiedPayment,
  isNativeRouteNoteTableAvailable,
  listAllRouteNoteTransactions,
  listRouteNoteEntitlements,
  listUserRouteNoteTransactions,
  saveRouteNoteTransaction,
} from './server/routenoteAccess.ts';

const execFileAsync = promisify(execFile);

interface AuthenticatedRequest extends Request {
  uid?: string;
  userEmail?: string;
  emailVerified?: boolean;
  authToken?: string;
  isAdmin?: boolean;
}

const ADMIN_EMAILS = new Set([
  'songiezkuchalo@gmail.com',
  'topkuchalo@gmail.com',
  'aluyetaxizambia@gmail.com',
  'bantuplayservice@gmail.com',
  'zedvevopro@gmail.com',
  ...(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
]);

function isAdminEmail(email?: string): boolean {
  return Boolean(email && ADMIN_EMAILS.has(email.trim().toLowerCase()));
}

function isVerifiedAdminRequest(req: AuthenticatedRequest): boolean {
  return Boolean(req.isAdmin || isAdminEmail(req.userEmail));
}

// Use Supabase exclusively for database persistence while keeping Firebase Auth token verification active
const DISABLE_FIRESTORE_DB = true;

const SUPABASE_JWT_HEADER_RE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;

function extractSupabaseToken(req: Request): string | undefined {
  const raw = req.headers['x-supabase-access-token'];
  const token = typeof raw === 'string' ? raw.trim() : Array.isArray(raw) && typeof raw[0] === 'string' ? raw[0].trim() : '';
  if (!token || token.length > 8192 || !SUPABASE_JWT_HEADER_RE.test(token)) return undefined;
  return token;
}

const FIRESTORE_COL_TO_SUPABASE_TABLE: Record<string, SupabaseTableName> = {
  publicProfiles: 'public_profiles',
  public_profiles: 'public_profiles',
  artist_profiles: 'artist_profiles',
  musicTracks: 'music_tracks',
  music_tracks: 'music_tracks',
  albums: 'albums',
  playlists: 'playlists',
  videos: 'videos',
  podcasts: 'podcasts',
  podcast_episodes: 'podcast_episodes',
  weekly_top_songs: 'weekly_top_songs',
  advertisements: 'advertisements',
  advertising_campaigns: 'advertising_campaigns',
  feedPosts: 'feed_posts',
  feed_posts: 'feed_posts',
  heroBanners: 'hero_banners',
  hero_banners: 'hero_banners',
  awards_campaigns: 'awards_campaigns',
  award_categories: 'award_categories',
  award_nominees: 'award_nominees',
};

const DEFAULT_UPLOAD_FEE_ZMW = 12;
const DEFAULT_ANNUAL_MEMBERSHIP_FEE_ZMW = 250;
const ALLOWED_MOBILE_MONEY_METHODS = ['MTN Mobile Money', 'Airtel Money', 'Zamtel Money'] as const;
type MobileMoneyMethod = (typeof ALLOWED_MOBILE_MONEY_METHODS)[number];
type LipilaPaymentMethod = MobileMoneyMethod | 'Visa / Mastercard';

interface DynamicUploadPricing {
  songPublishFeeZmw: number;
  videoPublishFeeZmw: number;
  annualPlanFeeZmw: number;
  requireUploadFee: boolean;
  effectiveSongFeeZmw: number;
  effectiveVideoFeeZmw: number;
  fetchedAt: number;
}

let cachedUploadPricing: DynamicUploadPricing | null = null;
const UPLOAD_PRICING_TTL_MS = 3_000;

async function getDynamicUploadPricing(sbToken?: string, forceRefresh = false): Promise<DynamicUploadPricing> {
  const now = Date.now();
  if (!forceRefresh && cachedUploadPricing && now - cachedUploadPricing.fetchedAt < UPLOAD_PRICING_TTL_MS) {
    return cachedUploadPricing;
  }
  const fallbackSongFee = cachedUploadPricing?.songPublishFeeZmw ?? DEFAULT_UPLOAD_FEE_ZMW;
  const fallbackVideoFee = cachedUploadPricing?.videoPublishFeeZmw ?? fallbackSongFee;
  const fallbackAnnualFee = cachedUploadPricing?.annualPlanFeeZmw ?? DEFAULT_ANNUAL_MEMBERSHIP_FEE_ZMW;
  const fallbackRequire = cachedUploadPricing?.requireUploadFee ?? true;
  try {
    const readOpts = sbToken ? { userAccessToken: sbToken } : undefined;
    const settings = await fetchExistingSupabasePayload('app_settings', 'admin_settings', readOpts).catch(() => null);
    if (settings && typeof settings === 'object') {
      const rawSong = Number((settings as Record<string, unknown>).songPublishFeeZmw);
      const songPublishFeeZmw =
        Number.isFinite(rawSong) && rawSong >= 0 ? Math.round(rawSong * 100) / 100 : fallbackSongFee;
      const rawVideo = Number((settings as Record<string, unknown>).videoPublishFeeZmw);
      const videoPublishFeeZmw =
        Number.isFinite(rawVideo) && rawVideo >= 0 ? Math.round(rawVideo * 100) / 100 : songPublishFeeZmw;
      const rawAnnual = Number((settings as Record<string, unknown>).annualPlanFeeZmw);
      const annualPlanFeeZmw =
        Number.isFinite(rawAnnual) && rawAnnual >= 0 ? Math.round(rawAnnual * 100) / 100 : fallbackAnnualFee;
      const requireUploadFee = (settings as Record<string, unknown>).requireUploadFee !== false;
      cachedUploadPricing = {
        songPublishFeeZmw,
        videoPublishFeeZmw,
        annualPlanFeeZmw,
        requireUploadFee,
        effectiveSongFeeZmw: requireUploadFee ? songPublishFeeZmw : 0,
        effectiveVideoFeeZmw: requireUploadFee ? videoPublishFeeZmw : 0,
        fetchedAt: now,
      };
      return cachedUploadPricing;
    }
  } catch {
    // Fall back to latest known or default pricing
  }
  cachedUploadPricing = {
    songPublishFeeZmw: fallbackSongFee,
    videoPublishFeeZmw: fallbackVideoFee,
    annualPlanFeeZmw: fallbackAnnualFee,
    requireUploadFee: fallbackRequire,
    effectiveSongFeeZmw: fallbackRequire ? fallbackSongFee : 0,
    effectiveVideoFeeZmw: fallbackRequire ? fallbackVideoFee : 0,
    fetchedAt: now,
  };
  return cachedUploadPricing;
}

function resolveWritableRuntimeDir(): string {
  const isServerless = Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
  );
  const preferred = isServerless ? '/tmp/zedvevo' : process.cwd();
  try {
    const preferredDataDir = path.resolve(preferred, '.zedvevo-data');
    const preferredUploadsDir = path.resolve(preferred, 'uploads');
    fs.mkdirSync(preferredDataDir, { recursive: true });
    fs.mkdirSync(preferredUploadsDir, { recursive: true });
    fs.accessSync(preferredDataDir, fs.constants.W_OK);
    fs.accessSync(preferredUploadsDir, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = '/tmp/zedvevo';
    try {
      fs.mkdirSync(path.resolve(fallback, '.zedvevo-data'), { recursive: true });
      fs.mkdirSync(path.resolve(fallback, 'uploads'), { recursive: true });
    } catch {
      // Best effort
    }
    return fallback;
  }
}

const RUNTIME_BASE_DIR = resolveWritableRuntimeDir();
const UPLOADS_DIR = path.resolve(RUNTIME_BASE_DIR, 'uploads');
const DATA_DIR = path.resolve(RUNTIME_BASE_DIR, '.zedvevo-data');
const LEDGER_FILE = path.resolve(DATA_DIR, 'lipila-ledger.json');
const SIGNING_KEY_FILE = path.resolve(DATA_DIR, 'signing.key');
const LIPILA_CONFIG_FILE = path.resolve(DATA_DIR, 'lipila-config.enc.json');
const YT_SETTINGS_FILE = path.resolve(DATA_DIR, 'youtube-settings.json');
const YT_CONFIG_FILE = path.resolve(DATA_DIR, 'youtube-config.enc.json');
const SHARE_META_FILE = path.resolve(DATA_DIR, 'share-meta.json');
const SITE_METRICS_FILE = path.resolve(DATA_DIR, 'site-metrics.json');
const ENGAGEMENT_LEDGER_FILE = path.resolve(DATA_DIR, 'engagement-ledger.json');
const ACTIVITY_LOGS_FILE = path.resolve(DATA_DIR, 'activity-logs.json');
const JINGLE_SETTINGS_FILE = path.resolve(DATA_DIR, 'jingle-settings.json');
const ADSTERRA_CONFIG_FILE = path.resolve(DATA_DIR, 'adsterra-config.enc.json');
const SUPABASE_CONFIG_FILE = path.resolve(DATA_DIR, 'supabase-config.enc.json');
const SUPABASE_DISCONNECTED_FLAG_FILE = path.resolve(DATA_DIR, 'supabase-disconnected.flag');
const PUBLIC_SHARE_BASE_URL = (process.env.PUBLIC_SHARE_BASE_URL || 'https://zedvevo.xyz').replace(/\/$/, '');

const DEFAULT_LIPILA_API_KEY = 'lsk_01a25d62-702d-7c67-9727-abcce7a487b8';
const DEFAULT_LIPILA_WEBHOOK_SECRET = 'ADhCAjfX7jSl8fKG8CWpurNsM5Q63O7IoUd6eJwa4MM=';
const DEFAULT_YOUTUBE_OAUTH_CLIENT_ID = '879962308730-p7nagm1fp266gtsue6n8utitbo8ikcfe.apps.googleusercontent.com';
const DEFAULT_YOUTUBE_API_KEY = '';

function getUploadSigningSecret(): string {
  const fromEnv =
    process.env.UPLOAD_AUTH_SECRET ||
    process.env.LIPILA_WEBHOOK_SECRET ||
    process.env.LIPILA_API_SECRET ||
    process.env.YOUTUBE_OAUTH_CLIENT_SECRET ||
    '';
  if (fromEnv.trim()) return fromEnv.trim();

  const isServerless = Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
  );

  if (!isServerless) {
    try {
      if (fs.existsSync(SIGNING_KEY_FILE)) {
        const saved = fs.readFileSync(SIGNING_KEY_FILE, 'utf8').trim();
        if (saved.length >= 32) return saved;
      }
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(SIGNING_KEY_FILE, generated, { mode: 0o600 });
      return generated;
    } catch {
      // Fall through to deterministic fallback below
    }
  }

  // Deterministic deployment-scoped key so encrypted Firestore serverConfig documents
  // remain readable across Vercel cold-starts even when optional UPLOAD_AUTH_SECRET is unset.
  const projectSeed = process.env.FIREBASE_PROJECT_ID || RESOLVED_FIREBASE_PROJECT_ID || 'gen-lang-client-0523194160';
  const dbSeed = process.env.FIREBASE_DATABASE_ID || RESOLVED_FIRESTORE_DATABASE_ID || 'ai-studio-zedvevo-4d0850e1-74ad-4e0c-8c67-5dcd997b2965';
  return crypto.createHash('sha256').update(`zedvevo-runtime-secret:${projectSeed}:${dbSeed}`).digest('hex');
}

const UPLOAD_SIGNING_SECRET = getUploadSigningSecret();
const CONFIG_AES_KEY = crypto.createHash('sha256').update(`zedvevo-cfg:${UPLOAD_SIGNING_SECRET}`).digest();

function encryptConfigJson(payload: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CONFIG_AES_KEY, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptConfigJson<T>(rawText: string): T | null {
  try {
    const parsed = JSON.parse(rawText) as { v?: number; iv?: string; tag?: string; data?: string };
    if (!parsed?.iv || !parsed?.tag || !parsed?.data) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', CONFIG_AES_KEY, Buffer.from(parsed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(parsed.data, 'base64')), decipher.final()]);
    return JSON.parse(dec.toString('utf8')) as T;
  } catch {
    return null;
  }
}

type LipilaVerificationMode = 'gateway_and_webhook' | 'gateway_poll_only' | 'strict_webhook';

function normalizeVerificationMode(raw: unknown): LipilaVerificationMode {
  if (raw === 'gateway_poll_only' || raw === 'status_only') return 'gateway_poll_only';
  if (raw === 'strict_webhook' || raw === 'strict_status_and_webhook') return 'strict_webhook';
  return 'gateway_and_webhook';
}

function maskSecretKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

interface StoredLipilaAdminConfig {
  enabled?: boolean;
  apiUrl?: string;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  webhookUrl?: string;
  merchantId?: string;
  merchantChatId?: string;
  currency?: string;
  verificationMode?: string;
  updatedAt?: string;
  updatedBy?: string;
}

interface EffectiveLipilaConfig {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
  webhookUrl: string;
  merchantId: string;
  merchantChatId: string;
  currency: string;
  verificationMode: LipilaVerificationMode;
  updatedAt?: string;
  updatedBy?: string;
}

function ensureDataDir(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // Best effort; in-memory fallback handles read-only filesystems
  }
}

function sanitizeCredentialInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeYouTubeHandle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/youtube\.com\/@([a-zA-Z0-9._-]+)/i);
  if (urlMatch?.[1]) {
    trimmed = `@${urlMatch[1]}`;
  } else {
    trimmed = trimmed.replace(/^https?:\/\/(www\.)?youtube\.com\//i, '').split(/[/?#]/)[0].trim();
  }
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

let inMemoryLipilaConfig: StoredLipilaAdminConfig | null = null;

function readStoredLipilaConfig(): StoredLipilaAdminConfig {
  try {
    if (fs.existsSync(LIPILA_CONFIG_FILE)) {
      const dec = decryptConfigJson<StoredLipilaAdminConfig>(fs.readFileSync(LIPILA_CONFIG_FILE, 'utf8'));
      if (dec && typeof dec === 'object') {
        inMemoryLipilaConfig = dec;
        return dec;
      }
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryLipilaConfig ? { ...inMemoryLipilaConfig } : {};
}

const OFFICIAL_LIPILA_PROD_API_URL = 'https://blz.lipila.io/api/v1';

function normalizeLipilaApiUrl(rawUrl?: string): string {
  const cleaned = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return OFFICIAL_LIPILA_PROD_API_URL;
  // Auto-upgrade legacy herokuapp base URL to Lipila's official production API domain
  if (/^https?:\/\/lipila-prod\.herokuapp\.com(\/api\/v1)?$/i.test(cleaned)) {
    return OFFICIAL_LIPILA_PROD_API_URL;
  }
  return cleaned;
}

function writeStoredLipilaConfig(cfg: StoredLipilaAdminConfig) {
  inMemoryLipilaConfig = { ...cfg };
  try {
    ensureDataDir();
    const tmpFile = `${LIPILA_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, encryptConfigJson(cfg), { mode: 0o600 });
    fs.renameSync(tmpFile, LIPILA_CONFIG_FILE);
  } catch (err) {
    console.warn('Unable to persist Lipila config to disk; using in-memory config:', err);
  }
}

function getEffectiveLipilaConfig(): EffectiveLipilaConfig {
  const stored = readStoredLipilaConfig();
  return {
    enabled: typeof stored.enabled === 'boolean' ? stored.enabled : true,
    apiUrl: normalizeLipilaApiUrl(stored.apiUrl || process.env.LIPILA_BASE_URL),
    apiKey: stored.apiKey || process.env.LIPILA_API_KEY || DEFAULT_LIPILA_API_KEY,
    apiSecret: stored.apiSecret || process.env.LIPILA_API_SECRET || '',
    webhookSecret: stored.webhookSecret || process.env.LIPILA_WEBHOOK_SECRET || DEFAULT_LIPILA_WEBHOOK_SECRET,
    webhookUrl: stored.webhookUrl || '',
    merchantId: stored.merchantId || process.env.LIPILA_MERCHANT_ID || '',
    merchantChatId: stored.merchantChatId || process.env.LIPILA_MERCHANT_CHAT_ID || '',
    currency: (stored.currency || 'ZMW').toUpperCase(),
    verificationMode: normalizeVerificationMode(stored.verificationMode),
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
  };
}

interface StoredAdsterraAdminConfig {
  apiKey?: string;
  publisherId?: string;
  updatedAt?: string;
  updatedBy?: string;
  lastSyncedAt?: string;
  confirmedBalanceUsd?: number | null;
  pendingPaymentsUsd?: number | null;
  paidWithdrawalsTotalUsd?: number | null;
  balanceAsOfDate?: string;
  balanceUpdatedAt?: string;
  balanceUpdatedBy?: string;
}

let inMemoryAdsterraConfig: StoredAdsterraAdminConfig | null = null;

function readStoredAdsterraConfig(): StoredAdsterraAdminConfig {
  try {
    if (fs.existsSync(ADSTERRA_CONFIG_FILE)) {
      const dec = decryptConfigJson<StoredAdsterraAdminConfig>(fs.readFileSync(ADSTERRA_CONFIG_FILE, 'utf8'));
      if (dec && typeof dec === 'object') {
        inMemoryAdsterraConfig = dec;
        return dec;
      }
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryAdsterraConfig ? { ...inMemoryAdsterraConfig } : {};
}

function writeStoredAdsterraConfig(cfg: StoredAdsterraAdminConfig) {
  inMemoryAdsterraConfig = { ...cfg };
  try {
    ensureDataDir();
    const tmpFile = `${ADSTERRA_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, encryptConfigJson(cfg), { mode: 0o600 });
    fs.renameSync(tmpFile, ADSTERRA_CONFIG_FILE);
  } catch (err) {
    console.warn('Unable to persist Adsterra config to disk; using in-memory config:', err);
  }
}

function getEffectiveAdsterraConfig(): {
  apiKey: string;
  publisherId: string;
  source: 'admin_settings' | 'env' | 'none';
  hasStoredToken: boolean;
  hasEnvFallback: boolean;
  updatedAt?: string;
  updatedBy?: string;
  lastSyncedAt?: string;
  confirmedBalanceUsd?: number | null;
  pendingPaymentsUsd?: number | null;
  paidWithdrawalsTotalUsd?: number | null;
  balanceAsOfDate?: string;
  balanceUpdatedAt?: string;
  balanceUpdatedBy?: string;
} {
  const stored = readStoredAdsterraConfig();
  const storedKey = typeof stored.apiKey === 'string' ? sanitizeCredentialInput(stored.apiKey) : '';
  const envKey = getEffectiveAdsterraApiKey();
  const effectiveKey = storedKey || envKey;
  const source: 'admin_settings' | 'env' | 'none' = storedKey ? 'admin_settings' : envKey ? 'env' : 'none';
  const storedPub = typeof stored.publisherId === 'string' ? stored.publisherId.trim() : '';
  const publisherId = storedPub || getEffectiveAdsterraPublisherId();
  return {
    apiKey: effectiveKey,
    publisherId,
    source,
    hasStoredToken: Boolean(storedKey),
    hasEnvFallback: Boolean(envKey),
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
    lastSyncedAt: stored.lastSyncedAt,
    confirmedBalanceUsd: typeof stored.confirmedBalanceUsd === 'number' ? stored.confirmedBalanceUsd : null,
    pendingPaymentsUsd: typeof stored.pendingPaymentsUsd === 'number' ? stored.pendingPaymentsUsd : null,
    paidWithdrawalsTotalUsd: typeof stored.paidWithdrawalsTotalUsd === 'number' ? stored.paidWithdrawalsTotalUsd : null,
    balanceAsOfDate: typeof stored.balanceAsOfDate === 'string' ? stored.balanceAsOfDate : undefined,
    balanceUpdatedAt: typeof stored.balanceUpdatedAt === 'string' ? stored.balanceUpdatedAt : undefined,
    balanceUpdatedBy: typeof stored.balanceUpdatedBy === 'string' ? stored.balanceUpdatedBy : undefined,
  };
}

interface StoredYouTubeAdminConfig {
  apiKey?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  refreshToken?: string;
  officialHandle?: string;
  updatedAt?: string;
  updatedBy?: string;
}

interface EffectiveYouTubeConfig {
  apiKey: string;
  oauthClientId: string;
  oauthClientSecret: string;
  refreshToken: string;
  officialHandle: string;
  autoPublishYouTube: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

let inMemoryYouTubeConfig: StoredYouTubeAdminConfig | null = null;
let inMemoryYouTubeFlags: YouTubePublishingFlags | null = null;

function readStoredYouTubeConfig(): StoredYouTubeAdminConfig {
  try {
    if (fs.existsSync(YT_CONFIG_FILE)) {
      const dec = decryptConfigJson<StoredYouTubeAdminConfig>(fs.readFileSync(YT_CONFIG_FILE, 'utf8'));
      if (dec && typeof dec === 'object') {
        inMemoryYouTubeConfig = dec;
        return dec;
      }
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryYouTubeConfig ? { ...inMemoryYouTubeConfig } : {};
}

function writeStoredYouTubeConfig(cfg: StoredYouTubeAdminConfig): boolean {
  inMemoryYouTubeConfig = { ...cfg };
  try {
    ensureDataDir();
    const tmpFile = `${YT_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, encryptConfigJson(cfg), { mode: 0o600 });
    fs.renameSync(tmpFile, YT_CONFIG_FILE);
    return true;
  } catch (err) {
    console.warn('Unable to persist YouTube config to disk; using in-memory config:', err);
    return false;
  }
}

interface YouTubePublishingFlags {
  autoPublishYouTube: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

function readYouTubePublishingFlags(): YouTubePublishingFlags {
  try {
    if (fs.existsSync(YT_SETTINGS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(YT_SETTINGS_FILE, 'utf8')) as Partial<YouTubePublishingFlags>;
      const flags: YouTubePublishingFlags = {
        autoPublishYouTube: typeof raw.autoPublishYouTube === 'boolean' ? raw.autoPublishYouTube : true,
        updatedAt: raw.updatedAt,
        updatedBy: raw.updatedBy,
      };
      inMemoryYouTubeFlags = flags;
      return flags;
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryYouTubeFlags ? { ...inMemoryYouTubeFlags } : { autoPublishYouTube: true };
}

function writeYouTubePublishingFlags(flags: YouTubePublishingFlags): boolean {
  inMemoryYouTubeFlags = { ...flags };
  try {
    ensureDataDir();
    const tmp = `${YT_SETTINGS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(flags, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, YT_SETTINGS_FILE);
    return true;
  } catch (err) {
    console.warn('Unable to persist YouTube flags to disk; using in-memory flags:', err);
    return false;
  }
}

function getEffectiveYouTubeConfig(): EffectiveYouTubeConfig {
  const stored = readStoredYouTubeConfig();
  const flags = readYouTubePublishingFlags();
  return {
    apiKey: stored.apiKey || process.env.YOUTUBE_API_KEY || DEFAULT_YOUTUBE_API_KEY,
    oauthClientId: stored.oauthClientId || process.env.YOUTUBE_OAUTH_CLIENT_ID || DEFAULT_YOUTUBE_OAUTH_CLIENT_ID,
    oauthClientSecret: stored.oauthClientSecret || process.env.YOUTUBE_OAUTH_CLIENT_SECRET || '',
    refreshToken: stored.refreshToken || process.env.YOUTUBE_OFFICIAL_REFRESH_TOKEN || '',
    officialHandle:
      normalizeYouTubeHandle(stored.officialHandle || process.env.YOUTUBE_OFFICIAL_HANDLE || '@ZedvevoVideos') ||
      '@ZedvevoVideos',
    autoPublishYouTube: flags.autoPublishYouTube,
    updatedAt: stored.updatedAt || flags.updatedAt,
    updatedBy: stored.updatedBy || flags.updatedBy,
  };
}

interface ShareMetaRecord {
  type: ShareContentType;
  id: string;
  slug: string;
  title: string;
  description: string;
  creatorName: string;
  thumbnailUrl: string;
  originalCoverUrl?: string;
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
  mediaType?: string;
  views?: number;
  plays?: number;
  likes?: number;
  youtubeId?: string;
  originalAudioUrl?: string;
  brandedAudioUrl?: string;
  jingleId?: string;
  jingleUrl?: string;
  jingleTitle?: string;
  audioHash?: string;
  updatedAt: string;
}

interface ServerJingleItem {
  id: string;
  title: string;
  url: string;
  durationSec?: number;
  priority?: number;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
}

interface ServerJingleConfig {
  enabled: boolean;
  jingleUrl: string;
  jingleName: string;
  position: 'beginning' | 'end' | 'both';
  offsetSec: number;
  volume: number;
  rotationMode: 'random' | 'fixed';
  activeJingleId?: string;
  jingles: ServerJingleItem[];
  workerUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
}

let inMemoryJingleConfig: ServerJingleConfig | null = null;

function normalizeJingleConfig(raw: Partial<ServerJingleConfig> | null | undefined): ServerJingleConfig {
  const rawList = Array.isArray(raw?.jingles) ? raw.jingles : [];
  const jingles: ServerJingleItem[] = rawList
    .filter((item): item is ServerJingleItem => Boolean(item && typeof item.url === 'string' && item.url.trim()))
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : `jingle_${idx + 1}`,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 120) : `Zedvevo Jingle ${idx + 1}`,
      url: item.url.trim().slice(0, 1024),
      durationSec: typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) ? item.durationSec : undefined,
      active: item.active !== false,
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
    }));

  const legacyUrl = typeof raw?.jingleUrl === 'string' ? raw.jingleUrl.trim() : '';
  const legacyName = typeof raw?.jingleName === 'string' && raw.jingleName.trim() ? raw.jingleName.trim() : 'Zedvevo Official Jingle';
  if (legacyUrl && !jingles.some((j) => j.url === legacyUrl)) {
    jingles.unshift({
      id: raw?.activeJingleId || 'jingle_primary',
      title: legacyName,
      url: legacyUrl,
      active: true,
      createdAt: new Date().toISOString(),
    });
  }

  const activePool = jingles.filter((j) => j.active && j.url);
  const firstActive = activePool[0] || jingles[0];
  const resolvedUrl = legacyUrl || firstActive?.url || '';
  const resolvedName = (typeof raw?.jingleName === 'string' && raw.jingleName.trim()) || firstActive?.title || '';

  return {
    enabled: raw?.enabled !== false,
    jingleUrl: resolvedUrl,
    jingleName: resolvedName,
    position: raw?.position === 'end' || raw?.position === 'both' ? raw.position : 'beginning',
    offsetSec: Number.isFinite(Number(raw?.offsetSec)) ? Math.max(0, Math.min(30, Number(raw?.offsetSec))) : 0,
    volume: Number.isFinite(Number(raw?.volume)) ? Math.max(0.05, Math.min(2, Number(raw?.volume))) : 0.9,
    rotationMode: raw?.rotationMode === 'fixed' ? 'fixed' : 'random',
    activeJingleId: typeof raw?.activeJingleId === 'string' && raw.activeJingleId ? raw.activeJingleId : firstActive?.id,
    jingles,
    workerUrl: typeof raw?.workerUrl === 'string' ? raw.workerUrl.trim().slice(0, 512) : undefined,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

function readLocalJingleConfig(): ServerJingleConfig {
  try {
    if (fs.existsSync(JINGLE_SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(JINGLE_SETTINGS_FILE, 'utf8')) as Partial<ServerJingleConfig>;
      const normalized = normalizeJingleConfig(parsed);
      inMemoryJingleConfig = normalized;
      return normalized;
    }
  } catch {
    // Fallback
  }
  return inMemoryJingleConfig ? { ...inMemoryJingleConfig, jingles: [...inMemoryJingleConfig.jingles] } : normalizeJingleConfig(null);
}

function writeLocalJingleConfig(cfg: ServerJingleConfig) {
  const normalized = normalizeJingleConfig(cfg);
  inMemoryJingleConfig = normalized;
  try {
    ensureDataDir();
    const tmp = `${JINGLE_SETTINGS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(normalized, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, JINGLE_SETTINGS_FILE);
  } catch {
    // Ephemeral runtime fallback
  }
}

function slugifySharePart(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'release';
}

let inMemoryShareMeta: Record<string, ShareMetaRecord> | null = null;

function readShareMetaStore(): Record<string, ShareMetaRecord> {
  try {
    if (fs.existsSync(SHARE_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHARE_META_FILE, 'utf8')) as Record<string, ShareMetaRecord>;
      if (parsed && typeof parsed === 'object') {
        inMemoryShareMeta = parsed;
        return parsed;
      }
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryShareMeta ? { ...inMemoryShareMeta } : {};
}

function writeShareMetaStore(store: Record<string, ShareMetaRecord>) {
  const keys = Object.keys(store);
  if (keys.length > 2000) {
    const trimmed: Record<string, ShareMetaRecord> = {};
    for (const k of keys.slice(-1500)) {
      trimmed[k] = store[k];
    }
    store = trimmed;
  }
  inMemoryShareMeta = { ...store };
  try {
    ensureDataDir();
    const tmp = `${SHARE_META_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, SHARE_META_FILE);
  } catch (err) {
    console.warn('Unable to persist share metadata to disk; using in-memory store:', err);
  }
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const buckets = new Map<string, number[]>();
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const key = `${options.label}:${req.uid || req.ip || 'anon'}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const list = (buckets.get(key) || []).filter((ts) => ts > cutoff);
    if (list.length >= options.max) {
      res.status(429).json({
        error: `Too many ${options.label} requests. Please wait a moment and try again.`,
      });
      return;
    }
    list.push(now);
    buckets.set(key, list);
    if (buckets.size > 4000) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
    next();
  };
}

const paymentRateLimiter = createRateLimiter({ windowMs: 60_000, max: 25, label: 'payment' });
const uploadRateLimiter = createRateLimiter({ windowMs: 60_000, max: 120, label: 'upload' });
const chunkUploadRateLimiter = createRateLimiter({ windowMs: 60_000, max: 600, label: 'chunked upload' });
const adminRateLimiter = createRateLimiter({ windowMs: 60_000, max: 45, label: 'admin configuration' });
const shareRateLimiter = createRateLimiter({ windowMs: 60_000, max: 60, label: 'share metadata' });
const awardsVoteRateLimiter = createRateLimiter({ windowMs: 60_000, max: 15, label: 'awards voting' });
const awardsNominationRateLimiter = createRateLimiter({ windowMs: 60_000, max: 10, label: 'nominee registration' });

type LipilaPaymentStatus =
  | 'pending'
  | 'paid'
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'failed';

type PaymentUploadWorkflowStatus =
  | 'PENDING_PAYMENT'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_SUCCESSFUL'
  | 'UPLOAD_PROCESSING'
  | 'UPLOAD_COMPLETED'
  | 'UPLOAD_FAILED';

interface LipilaLedgerTransaction {
  id: string;
  paymentReference: string;
  providerTransactionId?: string;
  userId: string;
  userEmail: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  title?: string;
  amount: number;
  currency: 'ZMW';
  paymentMethod: LipilaPaymentMethod;
  phoneNumber: string;
  status: LipilaPaymentStatus;
  workflowStatus?: PaymentUploadWorkflowStatus;
  failureReason?: string;
  statusMessage?: string;
  merchantAccount?: string;
  merchantInstructions?: string;
  gatewayResponse?: unknown;
  uploadAuthProof?: string;
  contentId?: string;
  uploadProgress?: number;
  consumedByMedia?: boolean;
  mediaProcessingFailed?: boolean;
  mediaError?: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

function derivePaymentWorkflowStatus(tx: Partial<LipilaLedgerTransaction>): PaymentUploadWorkflowStatus {
  if (tx.status === 'paid') {
    if (tx.consumedByMedia && !tx.mediaProcessingFailed) return 'UPLOAD_COMPLETED';
    if (tx.mediaProcessingFailed) return 'UPLOAD_FAILED';
    if (tx.workflowStatus === 'UPLOAD_PROCESSING') return 'UPLOAD_PROCESSING';
    if (tx.workflowStatus === 'UPLOAD_COMPLETED') return 'UPLOAD_COMPLETED';
    if (tx.workflowStatus === 'UPLOAD_FAILED') return 'UPLOAD_FAILED';
    return 'PAYMENT_SUCCESSFUL';
  }
  if (tx.status === 'pending') return 'PENDING_PAYMENT';
  return 'PAYMENT_FAILED';
}

interface LipilaWebhookLog {
  id: string;
  dedupeKey: string;
  paymentReference: string;
  providerTransactionId?: string;
  eventType: string;
  status: string;
  verified: boolean;
  payload: unknown;
  receivedAt: string;
}

interface LipilaLedgerStore {
  transactions: Record<string, LipilaLedgerTransaction>;
  webhooks: LipilaWebhookLog[];
}

let inMemoryLedger: LipilaLedgerStore | null = null;

function readLedger(): LipilaLedgerStore {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const raw = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8')) as Partial<LipilaLedgerStore>;
      const store: LipilaLedgerStore = {
        transactions: raw.transactions && typeof raw.transactions === 'object' ? raw.transactions : {},
        webhooks: Array.isArray(raw.webhooks) ? raw.webhooks : [],
      };
      inMemoryLedger = store;
      return store;
    }
  } catch {
    // Fall back to in-memory copy
  }
  return inMemoryLedger
    ? { transactions: { ...inMemoryLedger.transactions }, webhooks: [...inMemoryLedger.webhooks] }
    : { transactions: {}, webhooks: [] };
}

function writeLedger(store: LipilaLedgerStore) {
  inMemoryLedger = { transactions: { ...store.transactions }, webhooks: [...store.webhooks] };
  try {
    ensureDataDir();
    const tmpFile = `${LEDGER_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, LEDGER_FILE);
  } catch (err) {
    console.warn('Unable to persist Lipila ledger to disk; using in-memory store:', err);
  }
}

interface UploadAuthTokenPayload {
  paymentReference: string;
  uploadId: string;
  uploadType: 'song' | 'video';
  userId: string;
  providerTransactionId: string;
  amount: number;
  currency: 'ZMW';
  verifiedAt: string;
  adminFree?: boolean;
  freeUpload?: boolean;
}

function mintUploadAuthToken(payload: UploadAuthTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', UPLOAD_SIGNING_SECRET).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

function toMediaBlobDocId(filename: string): string {
  return path.basename(filename).replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 140);
}

export interface PersistMediaResult {
  persisted: boolean;
  backend: ActiveStorageBackend;
  publicUrl?: string;
  error?: string;
}

async function persistUploadToMediaStoreDetailed(params: {
  filename: string;
  filePath: string;
  mimeType: string;
  uploadedBy?: string;
  authToken?: string;
  supabaseAccessToken?: string;
}): Promise<PersistMediaResult> {
  const MAX_FIRESTORE_PERSIST_BYTES = 32 * 1024 * 1024;
  try {
    const stat = await fs.promises.stat(params.filePath);
    if (!stat.isFile() || stat.size <= 0) {
      return { persisted: false, backend: 'ephemeral_disk', error: 'Uploaded file is empty or unreadable.' };
    }
    const raw = await fs.promises.readFile(params.filePath);

    // 0. Try Supabase Storage first (public CDN URL works seamlessly across server restarts & Vercel)
    const sbPut = await putBufferToSupabaseStorage(
      params.filename,
      raw,
      params.mimeType,
      params.supabaseAccessToken ? { userAccessToken: params.supabaseAccessToken } : undefined
    );
    if (sbPut.ok) {
      return { persisted: true, backend: 'supabase_storage', publicUrl: sbPut.publicUrl };
    }

    // 1. Optional S3 / Cloudflare R2 / Backblaze B2 object storage
    const objPut = await putObjectToCloudStorage({
      filename: params.filename,
      buffer: raw,
      mimeType: params.mimeType,
    });
    if (objPut.ok && objPut.backend) {
      return { persisted: true, backend: objPut.backend };
    }
    let lastError = objPut.error || sbPut.error || '';

    return {
      persisted: false,
      backend: 'ephemeral_disk',
      error: lastError || 'Supabase Storage write key (SUPABASE_SECRET_KEY) is not configured on the server.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[media_store] persistUploadToMediaStoreDetailed error:', msg);
    return { persisted: false, backend: 'ephemeral_disk', error: msg };
  }
}

async function persistUploadToMediaStore(params: {
  filename: string;
  filePath: string;
  mimeType: string;
  uploadedBy?: string;
  authToken?: string;
}): Promise<boolean> {
  const res = await persistUploadToMediaStoreDetailed(params);
  return res.persisted;
}

async function readMediaBlobDoc(_docId: string): Promise<{
  mimeType?: string;
  chunkCount?: number;
  dataBase64?: string;
} | null> {
  return null;
}

async function readUploadFromMediaStore(filename: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const cleanName = path.basename(filename);
  const ext = path.extname(cleanName).toLowerCase();

  // 0. Check Supabase Storage public CDN first (zero secrets needed even on Vercel)
  const fromSupabase = await getBufferFromSupabaseStorage(cleanName);
  if (fromSupabase && fromSupabase.buffer.length > 0) {
    return fromSupabase;
  }

  // 1. Check optional S3 / R2 cloud object storage
  const fromCloud = await getObjectFromCloudStorage(cleanName);
  if (fromCloud && fromCloud.buffer.length > 0) {
    return {
      buffer: fromCloud.buffer,
      mimeType: fromCloud.mimeType && fromCloud.mimeType !== 'application/octet-stream'
        ? fromCloud.mimeType
        : UPLOAD_MIME_BY_EXT[ext] || 'application/octet-stream',
    };
  }

  // 2. Legacy Firestore media_blobs fallback (disabled when DISABLE_FIRESTORE_DB is true)
  if (DISABLE_FIRESTORE_DB) return null;
  const blobId = toMediaBlobDocId(cleanName);
  if (!blobId) return null;
  const meta = await readMediaBlobDoc(blobId);
  if (!meta) return null;
  const mimeType = meta.mimeType || UPLOAD_MIME_BY_EXT[ext] || 'application/octet-stream';
  const count = Math.max(1, Number(meta.chunkCount || 1));
  if (count === 1 && meta.dataBase64) {
    return { buffer: Buffer.from(meta.dataBase64, 'base64'), mimeType };
  }
  if (count > 1 && count <= 80) {
    const chunkParts: string[] = new Array(count);
    const CONCURRENCY = 6;
    for (let offset = 0; offset < count; offset += CONCURRENCY) {
      const end = Math.min(count, offset + CONCURRENCY);
      const batch = await Promise.all(
        Array.from({ length: end - offset }, (_v, idx) => readMediaBlobDoc(`${blobId}__c${offset + idx}`))
      );
      for (let i = 0; i < batch.length; i++) {
        const part = batch[i]?.dataBase64;
        if (!part) return null;
        chunkParts[offset + i] = part;
      }
    }
    return { buffer: Buffer.from(chunkParts.join(''), 'base64'), mimeType };
  }
  return null;
}

async function persistLipilaTxToFirestore(tx: LipilaLedgerTransaction, authToken?: string): Promise<void> {
  const docId = toMediaBlobDocId(tx.paymentReference);
  if (!docId || !tx.userId) return;
  const adminDb = getAdminFirestore();
  const payload = {
    id: docId,
    paymentReference: tx.paymentReference,
    ...(tx.providerTransactionId ? { providerTransactionId: tx.providerTransactionId } : {}),
    userId: tx.userId,
    uploadId: tx.uploadId,
    uploadType: tx.uploadType,
    txType: tx.uploadType === 'song' ? 'upload_song' : 'upload_video',
    amount: tx.amount,
    currency: tx.currency,
    paymentMethod: tx.paymentMethod,
    phoneNumber: tx.phoneNumber,
    status: tx.status,
    ...(tx.statusMessage ? { statusMessage: tx.statusMessage.slice(0, 480) } : {}),
    ...(tx.verifiedAt ? { verifiedAt: tx.verifiedAt } : {}),
  };
  if (adminDb) {
    try {
      const ref = adminDb.collection('lipila_transactions').doc(docId);
      const snap = await ref.get();
      await ref.set(
        {
          ...payload,
          ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return;
    } catch {
      // Fallback to REST
    }
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return;
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/lipila_transactions/${encodeURIComponent(docId)}`;
    let exists = false;
    try {
      const checkRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${authToken}` },
        signal: AbortSignal.timeout(3_000),
      });
      exists = checkRes.ok;
    } catch {
      exists = false;
    }
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
    const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/lipila_transactions/${docId}`;
    const fields: Record<string, unknown> = {
      id: { stringValue: docId },
      paymentReference: { stringValue: tx.paymentReference },
      userId: { stringValue: tx.userId },
      uploadId: { stringValue: tx.uploadId },
      uploadType: { stringValue: tx.uploadType },
      txType: { stringValue: tx.uploadType === 'song' ? 'upload_song' : 'upload_video' },
      amount: { integerValue: String(tx.amount) },
      currency: { stringValue: tx.currency },
      paymentMethod: { stringValue: tx.paymentMethod },
      phoneNumber: { stringValue: tx.phoneNumber },
      status: { stringValue: tx.status },
      ...(tx.providerTransactionId ? { providerTransactionId: { stringValue: tx.providerTransactionId } } : {}),
      ...(tx.statusMessage ? { statusMessage: { stringValue: tx.statusMessage.slice(0, 480) } } : {}),
      ...(tx.verifiedAt ? { verifiedAt: { stringValue: tx.verifiedAt } } : {}),
    };
    const updateTransforms: Array<Record<string, string>> = [
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
    ];
    if (!exists) {
      updateTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
    }
    const fieldPaths = Object.keys(fields);
    await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: { name: docName, fields },
            ...(exists ? { updateMask: { fieldPaths } } : {}),
            updateTransforms,
          },
        ],
      }),
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Best effort sync
  }
}

async function readLipilaTxFromFirestore(referenceId: string, authToken?: string): Promise<LipilaLedgerTransaction | null> {
  const docId = toMediaBlobDocId(referenceId);
  if (!docId) return null;
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.collection('lipila_transactions').doc(docId).get();
      if (snap.exists) {
        const d = snap.data() as Record<string, unknown>;
        return {
          id: referenceId,
          paymentReference: String(d.paymentReference || referenceId),
          providerTransactionId: typeof d.providerTransactionId === 'string' ? d.providerTransactionId : undefined,
          userId: String(d.userId || ''),
          userEmail: '',
          uploadId: String(d.uploadId || ''),
          uploadType: d.uploadType === 'video' ? 'video' : 'song',
          amount: Number(d.amount ?? DEFAULT_UPLOAD_FEE_ZMW),
          currency: 'ZMW',
          paymentMethod: (d.paymentMethod as MobileMoneyMethod) || 'MTN Mobile Money',
          phoneNumber: String(d.phoneNumber || ''),
          status: (d.status as LipilaPaymentStatus) || 'pending',
          statusMessage: typeof d.statusMessage === 'string' ? d.statusMessage : undefined,
          verifiedAt: typeof d.verifiedAt === 'string' ? d.verifiedAt : undefined,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback to REST
    }
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return null;
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/lipila_transactions/${encodeURIComponent(docId)}`;
    const res = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, { stringValue?: string; integerValue?: string }> };
    const f = doc.fields;
    if (!f) return null;
    return {
      id: referenceId,
      paymentReference: f.paymentReference?.stringValue || referenceId,
      providerTransactionId: f.providerTransactionId?.stringValue || undefined,
      userId: f.userId?.stringValue || '',
      userEmail: '',
      uploadId: f.uploadId?.stringValue || '',
      uploadType: f.uploadType?.stringValue === 'video' ? 'video' : 'song',
      amount: Number(f.amount?.integerValue ?? DEFAULT_UPLOAD_FEE_ZMW),
      currency: 'ZMW',
      paymentMethod: (f.paymentMethod?.stringValue as MobileMoneyMethod) || 'MTN Mobile Money',
      phoneNumber: f.phoneNumber?.stringValue || '',
      status: (f.status?.stringValue as LipilaPaymentStatus) || 'pending',
      statusMessage: f.statusMessage?.stringValue || undefined,
      verifiedAt: f.verifiedAt?.stringValue || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function verifyUploadAuthToken(
  token: unknown,
  expectedUserId: string,
  expectedUploadType: 'song' | 'video',
  opts?: { currentRequiredFeeZmw?: number }
): { ok: boolean; error?: string; payload?: UploadAuthTokenPayload; tx?: LipilaLedgerTransaction } {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { ok: false, error: 'A verified upload authorization or payment receipt is required before uploading.' };
  }
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) {
    return { ok: false, error: 'Invalid payment verification token.' };
  }
  const expectedSig = crypto.createHmac('sha256', UPLOAD_SIGNING_SECRET).update(encoded).digest('hex');
  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return { ok: false, error: 'Payment authorization signature could not be verified.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UploadAuthTokenPayload;
    const isAdminFreeProof = parsed.adminFree === true && parsed.amount === 0;
    const isFreeUploadProof =
      parsed.freeUpload === true && parsed.amount === 0 && (opts?.currentRequiredFeeZmw ?? 0) === 0;
    const validPaidAmount = Number.isFinite(parsed.amount) && parsed.amount > 0;
    if (
      parsed.userId !== expectedUserId ||
      parsed.uploadType !== expectedUploadType ||
      (!isAdminFreeProof && !isFreeUploadProof && !validPaidAmount) ||
      parsed.currency !== 'ZMW' ||
      !parsed.paymentReference ||
      !parsed.providerTransactionId
    ) {
      return { ok: false, error: 'Payment proof does not match this upload or configured upload fee.' };
    }
    if (isAdminFreeProof || isFreeUploadProof) {
      return { ok: true, payload: parsed };
    }
    const ledger = readLedger();
    const tx = ledger.transactions[parsed.paymentReference];
    if (tx) {
      if (tx.userId !== expectedUserId || tx.status !== 'paid' || !tx.verifiedAt) {
        return { ok: false, error: 'Payment has not been verified by Lipila yet.' };
      }
      if (tx.consumedByMedia && !tx.mediaProcessingFailed) {
        return { ok: false, error: 'This payment receipt has already been used for a completed upload.' };
      }
      return { ok: true, payload: parsed, tx };
    }
    // On serverless cold starts where /tmp ledger is absent, the HMAC-signed server proof
    // issued by /api/payments/lipila/status for this exact uid + uploadId remains valid.
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, error: 'Malformed payment authorization proof.' };
  }
}

function normalizeZambianMobile(raw: string): string | null {
  const digits = raw.replace(/[\s\-().+]/g, '');
  if (/^260(9[567]|7[567])\d{7}$/.test(digits)) return digits;
  if (/^0(9[567]|7[567])\d{7}$/.test(digits)) return `260${digits.slice(1)}`;
  if (/^(9[567]|7[567])\d{7}$/.test(digits)) return `260${digits}`;
  return null;
}

function mapMethodToLipilaType(method: MobileMoneyMethod): string {
  if (method === 'MTN Mobile Money') return 'MTN';
  if (method === 'Airtel Money') return 'AIRTEL';
  return 'ZAMTEL';
}

function hasLipilaSerializerError(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const errors = (data as Record<string, unknown>).errors;
  if (!errors || typeof errors !== 'object') return false;
  const ser = (errors as Record<string, unknown>).serializerErrors;
  return Array.isArray(ser) && ser.length > 0;
}

function extractLipilaErrorDetail(data: Record<string, unknown>, fallback?: string): string {
  const parts: string[] = [];
  const errors = data?.errors;
  if (errors && typeof errors === 'object') {
    for (const [key, val] of Object.entries(errors as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        const msgs = val.map((item) => String(item ?? '').trim()).filter(Boolean);
        if (msgs.length > 0) {
          parts.push(key === 'generalErrors' || key === 'serializerErrors' ? msgs.join(' ') : `${key}: ${msgs.join(' ')}`);
        }
      } else if (typeof val === 'string' && val.trim()) {
        parts.push(val.trim());
      }
    }
  }
  if (parts.length > 0) return parts.join(' | ');
  const fb = String(fallback || data?.message || data?.error || '').trim();
  return fb;
}

function classifyLipilaGatewayStatus(
  rawStatus: unknown,
  rawMessage: unknown,
  extra?: { responseCode?: unknown; successFlag?: unknown; httpStatus?: number }
): LipilaPaymentStatus {
  const statusStr = String(rawStatus ?? '').trim().toLowerCase();
  const msgStr = String(rawMessage ?? '').trim().toLowerCase();
  const codeStr = String(extra?.responseCode ?? '').trim().toLowerCase();
  const combined = `${statusStr} ${msgStr} ${codeStr}`;

  const isExplicitPaidStatus =
    statusStr === 'paid' ||
    statusStr === 'success' ||
    statusStr === 'successful' ||
    statusStr === 'completed' ||
    statusStr === 'complete' ||
    statusStr === 'settled' ||
    statusStr === 'approved' ||
    statusStr === 'confirmed';

  if (
    isExplicitPaidStatus &&
    extra?.successFlag !== false &&
    !(extra?.httpStatus && extra.httpStatus >= 400)
  ) {
    return 'paid';
  }

  if (
    combined.includes('insufficient') ||
    combined.includes('low balance') ||
    combined.includes('balance is low') ||
    combined.includes('daily limit reached') ||
    combined.includes('not enough funds') ||
    combined.includes('not enough balance') ||
    combined.includes('balance too low') ||
    combined.includes('insufficient_funds') ||
    extra?.httpStatus === 402
  ) {
    return 'insufficient_funds';
  }
  if (
    combined.includes('cancel') ||
    combined.includes('aborted') ||
    combined.includes('user_cancelled') ||
    combined.includes('stopped') ||
    combined.includes('terminated')
  ) {
    return 'cancelled';
  }
  if (
    combined.includes('timeout') ||
    combined.includes('timed out') ||
    combined.includes('time out') ||
    combined.includes('expired') ||
    combined.includes('expire')
  ) {
    return 'timeout';
  }
  if (
    combined.includes('wrong pin') ||
    combined.includes('incorrect pin') ||
    combined.includes('invalid pin') ||
    combined.includes('pin error') ||
    combined.includes('pin failed') ||
    combined.includes('wrong secret') ||
    combined.includes('declin') ||
    combined.includes('reject') ||
    combined.includes('denied') ||
    combined.includes('refused') ||
    combined.includes('not permitted') ||
    combined.includes('not allowed') ||
    combined.includes('blocked') ||
    combined.includes('limit exceeded') ||
    combined.includes('exceeds limit')
  ) {
    return 'declined';
  }
  if (
    statusStr === 'failed' ||
    statusStr === 'fail' ||
    statusStr === 'failure' ||
    statusStr === 'error' ||
    statusStr === 'errored' ||
    statusStr === 'unsuccessful' ||
    statusStr === 'unpaid' ||
    statusStr === 'reversed' ||
    statusStr === 'reversal' ||
    statusStr === 'void' ||
    statusStr === 'voided' ||
    statusStr === 'invalid' ||
    statusStr === 'not_found' ||
    statusStr === 'not found' ||
    statusStr === 'chargeback' ||
    combined.includes('fail') ||
    combined.includes('unsuccessful') ||
    combined.includes('invalid account') ||
    combined.includes('invalid number') ||
    combined.includes('invalid msisdn') ||
    combined.includes('no subscriber') ||
    combined.includes('unknown subscriber') ||
    combined.includes('subscriber not found') ||
    combined.includes('unable to process') ||
    combined.includes('cannot process') ||
    combined.includes('transaction error') ||
    combined.includes('system error') ||
    combined.includes('payment error') ||
    combined.includes('not completed') ||
    extra?.successFlag === false
  ) {
    return 'failed';
  }
  // Treat HTTP 4xx/5xx responses with no explicit paid/pending status as failed rather than infinite pending
  if (extra?.httpStatus && extra.httpStatus >= 400) {
    return 'failed';
  }
  if (
    !statusStr ||
    statusStr === 'pending' ||
    statusStr === 'processing' ||
    statusStr === 'initiated' ||
    statusStr === 'created' ||
    statusStr === 'queued' ||
    statusStr === 'in_progress' ||
    statusStr === 'in progress' ||
    statusStr === 'awaiting' ||
    statusStr === 'awaiting_payment' ||
    statusStr === 'awaiting confirmation' ||
    statusStr === 'open' ||
    statusStr === 'new' ||
    statusStr === 'sent'
  ) {
    return 'pending';
  }
  return 'failed';
}

// Load Firebase projectId (Admin SDK + REST token verification)
let firebaseProjectId = RESOLVED_FIREBASE_PROJECT_ID || 'gen-lang-client-0523194160';
let firestoreDatabaseId =
  RESOLVED_FIRESTORE_DATABASE_ID || 'ai-studio-zedvevo-4d0850e1-74ad-4e0c-8c67-5dcd997b2965';
let firebaseOAuthClientId =
  RESOLVED_FIREBASE_OAUTH_CLIENT_ID || '137678739797-emfard88hg6vps9d4l82f8uugesj30kq.apps.googleusercontent.com';

try {
  const candidatePaths = [path.resolve(process.cwd(), 'firebase-applet-config.json')];
  try {
    if (typeof import.meta?.url === 'string' && import.meta.url) {
      candidatePaths.push(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'firebase-applet-config.json'));
      candidatePaths.push(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../firebase-applet-config.json'));
    }
  } catch {
    // Ignore import.meta resolution failures in serverless environments
  }

  for (const configPath of candidatePaths) {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        firebaseProjectId = parsed.projectId;
      }
      if (parsed.firestoreDatabaseId) {
        firestoreDatabaseId = parsed.firestoreDatabaseId;
      }
      if (parsed.oAuthClientId) {
        firebaseOAuthClientId = parsed.oAuthClientId;
      }
      break;
    }
  }
} catch {
  // Use built-in fallback config gracefully
}

function extractFirestoreStringField(fields: Record<string, unknown> | undefined, key: string): string {
  const val = fields?.[key] as { stringValue?: string } | undefined;
  return typeof val?.stringValue === 'string' ? val.stringValue : '';
}

function extractFirestoreBoolField(fields: Record<string, unknown> | undefined, key: string): boolean | undefined {
  const val = fields?.[key] as { booleanValue?: boolean } | undefined;
  return typeof val?.booleanValue === 'boolean' ? val.booleanValue : undefined;
}

async function readServerConfigFromFirestore<T>(
  configId: 'youtube' | 'lipila' | 'youtube_session' | 'jingles' | 'meta' | 'downloads' | 'adsterra' | 'supabase',
  authToken?: string,
  sbToken?: string
): Promise<T | null> {
  if (configId !== 'supabase') {
    const encrypted = await readEncryptedServerConfigFromSupabase(
      configId,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (encrypted) {
      const decoded = decryptConfigJson<T>(encrypted);
      if (decoded) return decoded;
    }
  }
  if (DISABLE_FIRESTORE_DB) {
    return null;
  }

  const preferAdminSdk = getAdminSdkStatus().credentialSource === 'service_account_env';
  const readViaAdminSdk = async (): Promise<T | null> => {
    const adminDb = getAdminFirestore();
    if (!adminDb) return null;
    try {
      const snap = await adminDb.collection('serverConfig').doc(configId).get();
      if (snap.exists) {
        const encrypted = snap.get('encryptedPayload');
        if (typeof encrypted === 'string' && encrypted) {
          const decoded = decryptConfigJson<T>(encrypted);
          if (decoded) return decoded;
        }
      }
    } catch (err) {
      recordAdminSdkFailure(err);
    }
    return null;
  };

  const readViaRest = async (): Promise<T | null> => {
    if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return null;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/serverConfig/${encodeURIComponent(configId)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` },
        signal: AbortSignal.timeout(4_500),
      });
      if (!res.ok) return null;
      const doc = (await res.json()) as { fields?: Record<string, unknown> };
      const encrypted = extractFirestoreStringField(doc?.fields, 'encryptedPayload');
      if (!encrypted) return null;
      return decryptConfigJson<T>(encrypted);
    } catch {
      return null;
    }
  };

  if (preferAdminSdk || !authToken) {
    const adminResult = await readViaAdminSdk();
    if (adminResult) return adminResult;
    return await readViaRest();
  }
  const restResult = await readViaRest();
  if (restResult) return restResult;
  return await readViaAdminSdk();
}

async function writeServerConfigToFirestoreDetailed(
  configId: 'youtube' | 'lipila' | 'youtube_session' | 'jingles' | 'meta' | 'downloads' | 'adsterra' | 'supabase',
  payload: unknown,
  updatedBy: string,
  authToken?: string,
  sbToken?: string
): Promise<{ ok: boolean; status?: number; backend?: string; error?: string }> {
  const encryptedPayload = encryptConfigJson(payload);
  if (encryptedPayload.length > 16_000) {
    return { ok: false, status: 400, error: 'Encrypted configuration payload exceeds 16KB limit.' };
  }

  let supabaseRes: { ok: boolean; backend?: string; error?: string } | null = null;
  if (configId !== 'supabase') {
    supabaseRes = await writeEncryptedServerConfigToSupabase(
      configId,
      encryptedPayload,
      updatedBy,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
  }

  const preferAdminSdk = getAdminSdkStatus().credentialSource === 'service_account_env';
  let adminErrMsg = '';

  const writeViaAdminSdk = async (): Promise<{
    ok: boolean;
    status?: number;
    backend?: 'admin_sdk';
    error?: string;
  } | null> => {
    const adminDb = getAdminFirestore();
    if (!adminDb) return null;
    try {
      await adminDb.collection('serverConfig').doc(configId).set(
        {
          id: configId,
          encryptedPayload,
          updatedBy: (updatedBy || 'admin').slice(0, 128),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return { ok: true, status: 200, backend: 'admin_sdk' };
    } catch (err) {
      adminErrMsg = recordAdminSdkFailure(err);
      return null;
    }
  };

  const writeViaRest = async (): Promise<{
    ok: boolean;
    status?: number;
    backend?: 'firestore_rest';
    error?: string;
  }> => {
    if (!firebaseProjectId || !firestoreDatabaseId || !authToken) {
      return {
        ok: false,
        error: adminErrMsg || 'Missing Firebase Admin SDK credentials or admin authentication token.',
      };
    }
    try {
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
      const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/serverConfig/${configId}`;
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName,
                fields: {
                  id: { stringValue: configId },
                  encryptedPayload: { stringValue: encryptedPayload },
                  updatedBy: { stringValue: (updatedBy || 'admin').slice(0, 128) },
                },
              },
              updateTransforms: [
                {
                  fieldPath: 'updatedAt',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        console.warn(`[serverConfig/${configId}] Firestore write HTTP ${res.status}:`, txt.slice(0, 200));
        return {
          ok: false,
          status: res.status,
          error: adminErrMsg ? `Admin SDK: ${adminErrMsg} | REST HTTP ${res.status}` : txt.slice(0, 220) || `HTTP ${res.status}`,
        };
      }
      return { ok: true, status: res.status, backend: 'firestore_rest' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Firestore write error';
      console.warn(`[serverConfig/${configId}] Firestore write error:`, err);
      return { ok: false, error: adminErrMsg ? `${adminErrMsg} | ${msg}` : msg };
    }
  };

  if (supabaseRes?.ok) {
    if (!DISABLE_FIRESTORE_DB) {
      void (preferAdminSdk || !authToken ? writeViaAdminSdk() : writeViaRest()).catch(() => {});
    }
    return { ok: true, status: 200, backend: supabaseRes.backend || 'supabase_encrypted' };
  }

  if (DISABLE_FIRESTORE_DB) {
    if (configId === 'supabase') {
      return { ok: true, status: 200, backend: 'supabase_encrypted' };
    }
    return {
      ok: false,
      status: 503,
      error:
        supabaseRes?.error ||
        'Supabase write access is not configured. Save SUPABASE_SECRET_KEY or sign into Supabase in Admin -> Supabase Sync.',
    };
  }

  if (preferAdminSdk || !authToken) {
    const adminRes = await writeViaAdminSdk();
    if (adminRes?.ok) return adminRes;
    return await writeViaRest();
  }

  const restRes = await writeViaRest();
  if (restRes.ok) return restRes;
  const adminRes = await writeViaAdminSdk();
  return adminRes?.ok ? adminRes : restRes;
}

async function writeServerConfigToFirestore(
  configId: 'youtube' | 'lipila' | 'youtube_session' | 'jingles' | 'meta' | 'downloads' | 'adsterra',
  payload: unknown,
  updatedBy: string,
  authToken?: string,
  sbToken?: string
): Promise<boolean> {
  const result = await writeServerConfigToFirestoreDetailed(configId, payload, updatedBy, authToken, sbToken);
  return result.ok;
}

async function writeAdminSettingsLipilaPublicToFirestore(params: {
  authToken?: string;
  sbToken?: string;
  lipilaEnabled: boolean;
  apiUrl: string;
  merchantId: string;
  merchantChatId: string;
  currency: string;
  verificationMode: string;
  webhookUrl: string;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
}): Promise<boolean> {
  // Never store API keys or secrets in app_settings admin_settings — only non-secret operational flags/metadata
  const publicLipilaMeta = {
    enabled: params.lipilaEnabled,
    apiUrl: params.apiUrl,
    merchantId: params.merchantId.slice(0, 120),
    merchantChatId: params.merchantChatId.slice(0, 120),
    currency: params.currency.slice(0, 8),
    verificationMode: params.verificationMode.slice(0, 40),
    webhookUrl: params.webhookUrl.slice(0, 300),
    hasApiKey: params.hasApiKey,
    hasWebhookSecret: params.hasWebhookSecret,
    updatedAt: new Date().toISOString(),
  };

  if (DISABLE_FIRESTORE_DB) {
    const sbOpts = params.sbToken ? { userAccessToken: params.sbToken } : undefined;
    const existing = (await fetchExistingSupabasePayload('app_settings', 'admin_settings', sbOpts)) || {};
    const res = await pushBatchToSupabase(
      {
        app_settings: [
          {
            ...existing,
            id: 'admin_settings',
            lipilaEnabled: params.lipilaEnabled,
            lipilaPublicConfig: publicLipilaMeta,
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      sbOpts
    );
    return res.ok;
  }

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb.collection('adminSettings').doc('global').set(
        {
          lipilaEnabled: params.lipilaEnabled,
          lipilaPublicConfig: publicLipilaMeta,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return true;
    } catch (err) {
      recordAdminSdkFailure(err);
    }
  }

  if (!firebaseProjectId || !firestoreDatabaseId || !params.authToken) return false;
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/adminSettings/global`;
    let docExists = false;
    try {
      const checkRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${params.authToken}` },
        signal: AbortSignal.timeout(3_500),
      });
      docExists = checkRes.ok;
    } catch {
      docExists = false;
    }

    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
    const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/adminSettings/global`;
    const baseFields: Record<string, unknown> = {
      lipilaEnabled: { booleanValue: params.lipilaEnabled },
      lipilaPublicConfig: {
        mapValue: {
          fields: {
            enabled: { booleanValue: publicLipilaMeta.enabled },
            apiUrl: { stringValue: publicLipilaMeta.apiUrl },
            merchantId: { stringValue: publicLipilaMeta.merchantId },
            merchantChatId: { stringValue: publicLipilaMeta.merchantChatId },
            currency: { stringValue: publicLipilaMeta.currency },
            verificationMode: { stringValue: publicLipilaMeta.verificationMode },
            webhookUrl: { stringValue: publicLipilaMeta.webhookUrl },
            hasApiKey: { booleanValue: publicLipilaMeta.hasApiKey },
            hasWebhookSecret: { booleanValue: publicLipilaMeta.hasWebhookSecret },
            updatedAt: { stringValue: publicLipilaMeta.updatedAt },
          },
        },
      },
    };
    const writeEntry: Record<string, unknown> = {
      update: {
        name: docName,
        fields: docExists
          ? baseFields
          : {
              ...baseFields,
              songPublishFeeZmw: { integerValue: '12' },
              annualPlanFeeZmw: { integerValue: '120' },
              platformCommissionPct: { integerValue: '15' },
            },
      },
      ...(docExists ? { updateMask: { fieldPaths: ['lipilaEnabled', 'lipilaPublicConfig'] } } : {}),
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    };
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes: [writeEntry] }),
      signal: AbortSignal.timeout(4_500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function readAdminSettingsLipilaPublicFromFirestore(
  authToken?: string,
  sbToken?: string
): Promise<Partial<StoredLipilaAdminConfig> | null> {
  if (DISABLE_FIRESTORE_DB) {
    const settings = await fetchExistingSupabasePayload(
      'app_settings',
      'admin_settings',
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (!settings) return null;
    const pub = settings.lipilaPublicConfig as Record<string, unknown> | undefined;
    const enabled = settings.lipilaEnabled;
    if (pub && typeof pub === 'object') {
      return {
        enabled: typeof enabled === 'boolean' ? enabled : typeof pub.enabled === 'boolean' ? pub.enabled : undefined,
        apiUrl: typeof pub.apiUrl === 'string' ? pub.apiUrl : undefined,
        merchantId: typeof pub.merchantId === 'string' ? pub.merchantId : undefined,
        merchantChatId: typeof pub.merchantChatId === 'string' ? pub.merchantChatId : undefined,
        currency: typeof pub.currency === 'string' ? pub.currency : undefined,
        verificationMode: typeof pub.verificationMode === 'string' ? pub.verificationMode : undefined,
        webhookUrl: typeof pub.webhookUrl === 'string' ? pub.webhookUrl : undefined,
      };
    }
    return null;
  }
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.collection('adminSettings').doc('global').get();
      if (snap.exists) {
        const pub = snap.get('lipilaPublicConfig') as Record<string, unknown> | undefined;
        const enabled = snap.get('lipilaEnabled');
        if (pub && typeof pub === 'object') {
          return {
            enabled: typeof enabled === 'boolean' ? enabled : typeof pub.enabled === 'boolean' ? pub.enabled : undefined,
            apiUrl: typeof pub.apiUrl === 'string' ? pub.apiUrl : undefined,
            merchantId: typeof pub.merchantId === 'string' ? pub.merchantId : undefined,
            merchantChatId: typeof pub.merchantChatId === 'string' ? pub.merchantChatId : undefined,
            currency: typeof pub.currency === 'string' ? pub.currency : undefined,
            verificationMode: typeof pub.verificationMode === 'string' ? pub.verificationMode : undefined,
            webhookUrl: typeof pub.webhookUrl === 'string' ? pub.webhookUrl : undefined,
          };
        }
      }
    } catch {
      // Fallback to REST
    }
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/adminSettings/global`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: AbortSignal.timeout(3_500),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: {
        lipilaEnabled?: { booleanValue?: boolean };
        lipilaPublicConfig?: { mapValue?: { fields?: Record<string, unknown> } };
      };
    };
    const mFields = doc?.fields?.lipilaPublicConfig?.mapValue?.fields;
    if (!mFields) return null;
    return {
      enabled:
        typeof doc?.fields?.lipilaEnabled?.booleanValue === 'boolean'
          ? doc.fields.lipilaEnabled.booleanValue
          : extractFirestoreBoolField(mFields, 'enabled'),
      apiUrl: extractFirestoreStringField(mFields, 'apiUrl') || undefined,
      merchantId: extractFirestoreStringField(mFields, 'merchantId') || undefined,
      merchantChatId: extractFirestoreStringField(mFields, 'merchantChatId') || undefined,
      currency: extractFirestoreStringField(mFields, 'currency') || undefined,
      verificationMode: extractFirestoreStringField(mFields, 'verificationMode') || undefined,
      webhookUrl: extractFirestoreStringField(mFields, 'webhookUrl') || undefined,
    };
  } catch {
    return null;
  }
}

async function writeAdminAuditLog(params: {
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
}): Promise<void> {
  if (DISABLE_FIRESTORE_DB) {
    void params;
    return;
  }
  const adminDb = getAdminFirestore();
  if (!adminDb) return;
  try {
    const logId = `audit_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await adminDb.collection('admin_audit_logs').doc(logId).set({
      id: logId,
      adminId: params.adminId || 'server',
      adminEmail: (params.adminEmail || 'admin@zedvevo.xyz').slice(0, 254),
      action: params.action.slice(0, 160),
      targetType: params.targetType.slice(0, 60),
      targetId: (params.targetId || '').slice(0, 128),
      details: (params.details || '').slice(0, 1000),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    recordAdminSdkFailure(err);
  }
}

async function deleteServerConfigFromFirestore(
  configId: 'youtube' | 'lipila' | 'youtube_session',
  authToken?: string,
  sbToken?: string
): Promise<boolean> {
  if (DISABLE_FIRESTORE_DB) {
    await deleteRowFromSupabase(
      'app_settings',
      `server_config_${configId}`,
      sbToken ? { userAccessToken: sbToken } : undefined
    ).catch(() => {});
    return true;
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/serverConfig/${encodeURIComponent(configId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
      signal: AbortSignal.timeout(4_500),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

async function readPublicAutoPublishYouTubeFlag(): Promise<boolean | undefined> {
  if (DISABLE_FIRESTORE_DB) {
    const settings = await fetchExistingSupabasePayload('app_settings', 'admin_settings');
    return typeof settings?.autoPublishYouTube === 'boolean' ? settings.autoPublishYouTube : undefined;
  }
  if (!firebaseProjectId || !firestoreDatabaseId) return undefined;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/publicConfig/global`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3_500) });
    if (!res.ok) return undefined;
    const doc = (await res.json()) as { fields?: Record<string, unknown> };
    return extractFirestoreBoolField(doc?.fields, 'autoPublishYouTube');
  } catch {
    return undefined;
  }
}

async function readAdminSettingsYouTubeFromFirestore(
  authToken?: string,
  sbToken?: string
): Promise<{
  officialHandle?: string;
  oauthClientId?: string;
  autoPublishYouTube?: boolean;
} | null> {
  if (DISABLE_FIRESTORE_DB) {
    const settings = await fetchExistingSupabasePayload(
      'app_settings',
      'admin_settings',
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (!settings) return null;
    const yt = (settings.officialYouTubeStatus || {}) as Record<string, unknown>;
    const officialHandle = typeof yt.channelHandle === 'string' ? yt.channelHandle : undefined;
    const oauthClientId = typeof yt.oauthClientId === 'string' ? yt.oauthClientId : undefined;
    const autoPublishYouTube = typeof settings.autoPublishYouTube === 'boolean' ? settings.autoPublishYouTube : undefined;
    return {
      ...(officialHandle ? { officialHandle } : {}),
      ...(oauthClientId ? { oauthClientId } : {}),
      ...(typeof autoPublishYouTube === 'boolean' ? { autoPublishYouTube } : {}),
    };
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !authToken) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/adminSettings/global`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: Record<string, { booleanValue?: boolean; mapValue?: { fields?: Record<string, unknown> } }>;
    };
    const fields = doc?.fields;
    if (!fields) return null;
    const ytMapFields = fields.officialYouTubeStatus?.mapValue?.fields;
    const officialHandle = extractFirestoreStringField(ytMapFields, 'channelHandle');
    const oauthClientId = extractFirestoreStringField(ytMapFields, 'oauthClientId');
    const autoPublishYouTube = typeof fields.autoPublishYouTube?.booleanValue === 'boolean'
      ? fields.autoPublishYouTube.booleanValue
      : undefined;
    return {
      ...(officialHandle ? { officialHandle } : {}),
      ...(oauthClientId ? { oauthClientId } : {}),
      ...(typeof autoPublishYouTube === 'boolean' ? { autoPublishYouTube } : {}),
    };
  } catch {
    return null;
  }
}

async function writeAdminSettingsYouTubeToFirestore(params: {
  authToken?: string;
  sbToken?: string;
  officialHandle: string;
  oauthClientId: string;
  autoPublishYouTube: boolean;
}): Promise<boolean> {
  if (DISABLE_FIRESTORE_DB) {
    const sbOpts = params.sbToken ? { userAccessToken: params.sbToken } : undefined;
    const existing = (await fetchExistingSupabasePayload('app_settings', 'admin_settings', sbOpts)) || {};
    const prevYt = (existing.officialYouTubeStatus || {}) as Record<string, unknown>;
    const res = await pushBatchToSupabase(
      {
        app_settings: [
          {
            ...existing,
            id: 'admin_settings',
            autoPublishYouTube: params.autoPublishYouTube,
            officialYouTubeStatus: {
              connected: false,
              channelVerified: false,
              channelTitle: 'Zedvevo Videos',
              ...prevYt,
              channelHandle: (params.officialHandle || '@ZedvevoVideos').slice(0, 80),
              oauthClientId: (params.oauthClientId || '').slice(0, 200),
            },
            youtubeSyncVersion: Date.now(),
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      sbOpts
    );
    return res.ok;
  }
  if (!firebaseProjectId || !firestoreDatabaseId || !params.authToken) return false;
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/adminSettings/global`;
    let docExists = false;
    let existingYtFields: Record<string, unknown> = {};
    try {
      const existingRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${params.authToken}` },
        signal: AbortSignal.timeout(3_500),
      });
      if (existingRes.ok) {
        docExists = true;
        const existingDoc = (await existingRes.json()) as {
          fields?: { officialYouTubeStatus?: { mapValue?: { fields?: Record<string, unknown> } } };
        };
        if (existingDoc?.fields?.officialYouTubeStatus?.mapValue?.fields) {
          existingYtFields = { ...existingDoc.fields.officialYouTubeStatus.mapValue.fields };
        }
      }
    } catch {
      // Proceed with create/update attempt
    }

    const mergedYtFields: Record<string, unknown> = {
      connected: existingYtFields.connected ?? { booleanValue: false },
      channelVerified: existingYtFields.channelVerified ?? { booleanValue: false },
      channelTitle: existingYtFields.channelTitle ?? { stringValue: 'Zedvevo Videos' },
      ...existingYtFields,
      channelHandle: { stringValue: (params.officialHandle || '@ZedvevoVideos').slice(0, 80) },
      oauthClientId: { stringValue: (params.oauthClientId || '').slice(0, 200) },
    };

    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
    const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/adminSettings/global`;

    const baseFields: Record<string, unknown> = {
      autoPublishYouTube: { booleanValue: params.autoPublishYouTube },
      officialYouTubeStatus: { mapValue: { fields: mergedYtFields } },
      youtubeSyncVersion: { integerValue: String(Date.now()) },
    };

    const writeEntry: Record<string, unknown> = {
      update: {
        name: docName,
        fields: docExists
          ? baseFields
          : {
              ...baseFields,
              songPublishFeeZmw: { integerValue: '12' },
              annualPlanFeeZmw: { integerValue: '120' },
              platformCommissionPct: { integerValue: '15' },
            },
      },
      ...(docExists
        ? {
            updateMask: {
              fieldPaths: ['autoPublishYouTube', 'officialYouTubeStatus', 'youtubeSyncVersion'],
            },
          }
        : {}),
      updateTransforms: [
        {
          fieldPath: 'updatedAt',
          setToServerValue: 'REQUEST_TIME',
        },
      ],
    };

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes: [writeEntry] }),
      signal: AbortSignal.timeout(4_500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function hydrateYouTubeConfigFromFirestore(authToken?: string, sbToken?: string): Promise<void> {
  if (!DISABLE_FIRESTORE_DB && !authToken) return;
  const [remote, adminYt] = await Promise.all([
    readServerConfigFromFirestore<StoredYouTubeAdminConfig & { autoPublishYouTube?: boolean }>('youtube', authToken, sbToken),
    readAdminSettingsYouTubeFromFirestore(authToken, sbToken),
  ]);
  if (!remote && !adminYt) return;

  const current = readStoredYouTubeConfig();
  const mergedCfg: StoredYouTubeAdminConfig = {
    apiKey: remote?.apiKey !== undefined ? remote.apiKey : current.apiKey,
    oauthClientId:
      remote?.oauthClientId !== undefined
        ? remote.oauthClientId
        : adminYt?.oauthClientId || current.oauthClientId,
    oauthClientSecret:
      remote?.oauthClientSecret !== undefined ? remote.oauthClientSecret : current.oauthClientSecret,
    refreshToken: remote?.refreshToken !== undefined ? remote.refreshToken : current.refreshToken,
    officialHandle:
      remote?.officialHandle !== undefined
        ? remote.officialHandle
        : adminYt?.officialHandle || current.officialHandle,
    updatedAt: remote?.updatedAt || current.updatedAt,
    updatedBy: remote?.updatedBy || current.updatedBy,
  };
  writeStoredYouTubeConfig(mergedCfg);

  const autoPublish =
    typeof remote?.autoPublishYouTube === 'boolean'
      ? remote.autoPublishYouTube
      : typeof adminYt?.autoPublishYouTube === 'boolean'
      ? adminYt.autoPublishYouTube
      : undefined;

  if (typeof autoPublish === 'boolean') {
    writeYouTubePublishingFlags({
      autoPublishYouTube: autoPublish,
      updatedAt: remote?.updatedAt || new Date().toISOString(),
      updatedBy: remote?.updatedBy || 'admin',
    });
  }
}

async function hydrateLipilaConfigFromFirestore(authToken?: string, sbToken?: string): Promise<void> {
  const [remote, publicMeta] = await Promise.all([
    readServerConfigFromFirestore<StoredLipilaAdminConfig>('lipila', authToken, sbToken),
    readAdminSettingsLipilaPublicFromFirestore(authToken, sbToken),
  ]);
  if (!remote && !publicMeta) return;
  const current = readStoredLipilaConfig();
  const merged: StoredLipilaAdminConfig = {
    ...current,
    ...(publicMeta || {}),
    ...(remote || {}),
  };
  if (merged.apiUrl) {
    merged.apiUrl = normalizeLipilaApiUrl(merged.apiUrl);
  }
  writeStoredLipilaConfig(merged);
}

async function hydrateAdsterraConfigFromFirestore(authToken?: string, sbToken?: string): Promise<void> {
  const remote = await readServerConfigFromFirestore<StoredAdsterraAdminConfig>('adsterra', authToken, sbToken);
  if (!remote || typeof remote !== 'object') return;
  const current = readStoredAdsterraConfig();
  const currentTs = current.updatedAt ? Date.parse(current.updatedAt) : 0;
  const remoteTs = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
  if (!current.updatedAt || remoteTs >= currentTs) {
    writeStoredAdsterraConfig({
      ...current,
      ...remote,
    });
  }
}

interface DecodedFirebaseToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  [key: string]: unknown;
}

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedFirebaseCerts && now < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  try {
    const res = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) {
      if (cachedFirebaseCerts?.certs) return cachedFirebaseCerts.certs;
      throw new Error(`Failed to fetch Firebase signing certificates (HTTP ${res.status}).`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
    cachedFirebaseCerts = {
      certs,
      expiresAt: now + maxAgeSec * 1000,
    };
    return certs;
  } catch (err) {
    if (cachedFirebaseCerts?.certs) return cachedFirebaseCerts.certs;
    throw err;
  }
}

async function verifyFirebaseIdToken(idToken: string): Promise<DecodedFirebaseToken> {
  if (!firebaseProjectId || firebaseProjectId === 'remixed-project-id') {
    throw new Error('Firebase project ID is not configured.');
  }
  if (!idToken || idToken.length > 16384) {
    throw new Error('Malformed Firebase ID token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT structure.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<string, unknown>;

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid Firebase token header.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== firebaseProjectId) {
    throw new Error('Invalid Firebase token audience.');
  }
  if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) {
    throw new Error('Invalid Firebase token issuer.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid Firebase token issued-at timestamp.');
  }
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300) {
    throw new Error('Invalid Firebase token auth_time.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid Firebase token subject.');
  }

  let certs = await getFirebasePublicCerts(false);
  let pemCert = certs[header.kid];
  if (!pemCert) {
    certs = await getFirebasePublicCerts(true);
    pemCert = certs[header.kid];
  }
  if (!pemCert) {
    throw new Error('Unknown Firebase signing key.');
  }

  const x509 = new crypto.X509Certificate(pemCert);
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValid = verifier.verify(x509.publicKey, Buffer.from(signatureB64, 'base64url'));
  if (!isValid) {
    throw new Error('Invalid Firebase token signature.');
  }

  return {
    ...payload,
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: Boolean(payload.email_verified),
  };
}

const firestoreAdminUidCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();

async function resolveIsAdminStatus(
  uid: string,
  email: string | undefined,
  idToken: string,
  decoded: Record<string, unknown>,
  sbToken?: string
): Promise<boolean> {
  if (isAdminEmail(email)) return true;
  if (decoded.admin === true || decoded.role === 'admin') return true;
  if (!uid) return false;

  const cached = firestoreAdminUidCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.isAdmin;
  }

  if (DISABLE_FIRESTORE_DB) {
    try {
      const sbProfile = await fetchExistingSupabasePayload(
        'public_profiles',
        uid,
        sbToken ? { userAccessToken: sbToken } : undefined
      );
      const isSbAdmin = Boolean(sbProfile && sbProfile.role === 'admin' && sbProfile.verified === true);
      firestoreAdminUidCache.set(uid, {
        isAdmin: isSbAdmin,
        expiresAt: Date.now() + (isSbAdmin ? 60_000 : 10_000),
      });
      return isSbAdmin;
    } catch {
      return false;
    }
  }

  if (!idToken || !firebaseProjectId) return false;
  try {
    const dbName = firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(dbName)}/documents/admins/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(6_000),
    });
    const isAdminDoc = res.ok;
    firestoreAdminUidCache.set(uid, {
      isAdmin: isAdminDoc,
      expiresAt: Date.now() + (isAdminDoc ? 60_000 : 10_000),
    });
    return isAdminDoc;
  } catch {
    return false;
  }
}

async function extractOptionalAuth(req: AuthenticatedRequest): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return;
    const decoded = await verifyFirebaseIdToken(match[1]);
    if (decoded?.uid) {
      req.uid = decoded.uid;
      req.userEmail = decoded.email;
      req.emailVerified = Boolean(decoded.email_verified);
      req.authToken = match[1];
      req.isAdmin = await resolveIsAdminStatus(
        decoded.uid,
        decoded.email,
        match[1],
        decoded as unknown as Record<string, unknown>,
        extractSupabaseToken(req)
      );
    }
  } catch {
    // Public fallback if token invalid
  }
}

function safeAsync(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<unknown> | unknown
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = fn(req, res, next);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch((err) => {
          if (!res.headersSent) {
            next(err);
          } else {
            console.error('[async-route-error]', req.method, req.originalUrl, err);
          }
        });
      }
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      } else {
        console.error('[route-error]', req.method, req.originalUrl, err);
      }
    }
  };
}

const requireFirebaseAuth = safeAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  let verified = false;
  try {
    if (!firebaseProjectId || firebaseProjectId === 'remixed-project-id') {
      res.status(503).json({ error: 'Authentication service is not configured.' });
      return;
    }
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const decoded = await verifyFirebaseIdToken(match[1]);
    if (!decoded?.uid) {
      res.status(401).json({ error: 'Invalid authentication session.' });
      return;
    }
    req.uid = decoded.uid;
    req.userEmail = decoded.email;
    req.emailVerified = Boolean(decoded.email_verified);
    req.authToken = match[1];
    req.isAdmin = await resolveIsAdminStatus(
      decoded.uid,
      decoded.email,
      match[1],
      decoded as unknown as Record<string, unknown>,
      extractSupabaseToken(req)
    );
    verified = true;
  } catch {
    if (!res.headersSent) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
    return;
  }
  if (verified) {
    next();
  }
});

const ALLOWED_UPLOAD_TYPES: Record<string, { ext: string; mime: string; category: 'audio' | 'video' | 'image' }> = {
  'audio/mpeg': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/mp3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/mpeg3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/x-mpeg-3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/x-mpeg': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/x-mp3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/mpga': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/mp2': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/x-mp2': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'application/x-mp3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  'audio/wav': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/x-wav': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/vnd.wave': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/wave': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/x-wave': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/x-pn-wav': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/l16': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/pcm': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'application/x-wav': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  'audio/flac': { ext: '.flac', mime: 'audio/flac', category: 'audio' },
  'audio/x-flac': { ext: '.flac', mime: 'audio/flac', category: 'audio' },
  'audio/ogg': { ext: '.ogg', mime: 'audio/ogg', category: 'audio' },
  'audio/mp4': { ext: '.m4a', mime: 'audio/mp4', category: 'audio' },
  'audio/mp4a-latm': { ext: '.m4a', mime: 'audio/mp4', category: 'audio' },
  'audio/m4a': { ext: '.m4a', mime: 'audio/mp4', category: 'audio' },
  'audio/x-m4a': { ext: '.m4a', mime: 'audio/mp4', category: 'audio' },
  'audio/aac': { ext: '.aac', mime: 'audio/aac', category: 'audio' },
  'audio/x-aac': { ext: '.aac', mime: 'audio/aac', category: 'audio' },
  'audio/webm': { ext: '.webm', mime: 'audio/webm', category: 'audio' },
  'audio/opus': { ext: '.ogg', mime: 'audio/opus', category: 'audio' },
  'audio/amr': { ext: '.amr', mime: 'audio/amr', category: 'audio' },
  'audio/3gpp': { ext: '.m4a', mime: 'audio/3gpp', category: 'audio' },
  'video/mp4': { ext: '.mp4', mime: 'video/mp4', category: 'video' },
  'video/x-m4v': { ext: '.mp4', mime: 'video/mp4', category: 'video' },
  'video/quicktime': { ext: '.mov', mime: 'video/quicktime', category: 'video' },
  'video/webm': { ext: '.webm', mime: 'video/webm', category: 'video' },
  'video/x-matroska': { ext: '.mkv', mime: 'video/x-matroska', category: 'video' },
  'video/x-msvideo': { ext: '.avi', mime: 'video/x-msvideo', category: 'video' },
  'video/mpeg': { ext: '.mpg', mime: 'video/mpeg', category: 'video' },
  'video/3gpp': { ext: '.mp4', mime: 'video/mp4', category: 'video' },
  'image/jpeg': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  'image/jpg': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  'image/pjpeg': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  'image/jfif': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  'image/png': { ext: '.png', mime: 'image/png', category: 'image' },
  'image/webp': { ext: '.webp', mime: 'image/webp', category: 'image' },
  'image/gif': { ext: '.gif', mime: 'image/gif', category: 'image' },
  'image/avif': { ext: '.avif', mime: 'image/avif', category: 'image' },
  'image/svg+xml': { ext: '.svg', mime: 'image/svg+xml', category: 'image' },
  'image/x-icon': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
  'image/vnd.microsoft.icon': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
  'image/ico': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
  'image/icon': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
  'application/ico': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
  'application/x-icon': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
};

const ALLOWED_UPLOAD_EXT_INFO: Record<string, { ext: string; mime: string; category: 'audio' | 'video' | 'image' }> = {
  '.mp3': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  '.mpga': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  '.mp2': { ext: '.mp3', mime: 'audio/mpeg', category: 'audio' },
  '.wav': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  '.wave': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  '.bwf': { ext: '.wav', mime: 'audio/wav', category: 'audio' },
  '.flac': { ext: '.flac', mime: 'audio/flac', category: 'audio' },
  '.ogg': { ext: '.ogg', mime: 'audio/ogg', category: 'audio' },
  '.opus': { ext: '.ogg', mime: 'audio/opus', category: 'audio' },
  '.m4a': { ext: '.m4a', mime: 'audio/mp4', category: 'audio' },
  '.aac': { ext: '.aac', mime: 'audio/aac', category: 'audio' },
  '.amr': { ext: '.amr', mime: 'audio/amr', category: 'audio' },
  '.mp4': { ext: '.mp4', mime: 'video/mp4', category: 'video' },
  '.m4v': { ext: '.mp4', mime: 'video/mp4', category: 'video' },
  '.mov': { ext: '.mov', mime: 'video/quicktime', category: 'video' },
  '.webm': { ext: '.webm', mime: 'video/webm', category: 'video' },
  '.mkv': { ext: '.mkv', mime: 'video/x-matroska', category: 'video' },
  '.avi': { ext: '.avi', mime: 'video/x-msvideo', category: 'video' },
  '.mpg': { ext: '.mpg', mime: 'video/mpeg', category: 'video' },
  '.mpeg': { ext: '.mpg', mime: 'video/mpeg', category: 'video' },
  '.jpg': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  '.jpeg': { ext: '.jpg', mime: 'image/jpeg', category: 'image' },
  '.png': { ext: '.png', mime: 'image/png', category: 'image' },
  '.webp': { ext: '.webp', mime: 'image/webp', category: 'image' },
  '.gif': { ext: '.gif', mime: 'image/gif', category: 'image' },
  '.avif': { ext: '.avif', mime: 'image/avif', category: 'image' },
  '.svg': { ext: '.svg', mime: 'image/svg+xml', category: 'image' },
  '.ico': { ext: '.ico', mime: 'image/x-icon', category: 'image' },
};

function resolveAllowedUploadType(
  rawMime?: string,
  originalName?: string
): { ext: string; mime: string; category: 'audio' | 'video' | 'image' } | null {
  const cleanMime = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const ext = path.extname(String(originalName || '')).toLowerCase();
  // Prefer extension match for known audio extensions when browsers send ambiguous MIME headers
  if (cleanMime && ALLOWED_UPLOAD_TYPES[cleanMime]) {
    if (ext && ALLOWED_UPLOAD_EXT_INFO[ext] && ALLOWED_UPLOAD_EXT_INFO[ext].category === 'audio' && ALLOWED_UPLOAD_TYPES[cleanMime].category === 'audio') {
      return ALLOWED_UPLOAD_EXT_INFO[ext];
    }
    return ALLOWED_UPLOAD_TYPES[cleanMime];
  }
  const isGenericOrEmpty =
    !cleanMime ||
    cleanMime === 'application/octet-stream' ||
    cleanMime === 'binary/octet-stream' ||
    cleanMime === 'application/unknown' ||
    cleanMime === 'application/force-download' ||
    cleanMime === 'application/x-download';
  if (
    isGenericOrEmpty ||
    cleanMime.startsWith('audio/') ||
    cleanMime.startsWith('video/') ||
    cleanMime.startsWith('image/')
  ) {
    if (ext && ALLOWED_UPLOAD_EXT_INFO[ext]) {
      return ALLOWED_UPLOAD_EXT_INFO[ext];
    }
  }
  return null;
}

const UPLOAD_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.mpga': 'audio/mpeg',
  '.mp2': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.wave': 'audio/wav',
  '.bwf': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.amr': 'audio/amr',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mpg': 'video/mpeg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    } catch {
      // Best effort
    }
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const allowed = resolveAllowedUploadType(file.mimetype, file.originalname);
    const safeExt = allowed ? allowed.ext : '.bin';
    const uniqueName = `${crypto.randomUUID()}${safeExt}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 200 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!resolveAllowedUploadType(file.mimetype, file.originalname)) {
      cb(
        new Error(
          `Unsupported file format (${file.mimetype || path.extname(file.originalname) || 'unknown'}). Allowed: MP3, WAV, FLAC, M4A, AAC, OGG, MP4, MOV, WEBM, JPG, PNG, WEBP, SVG, ICO.`
        )
      );
      return;
    }
    cb(null, true);
  },
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024,
    files: 1,
  },
});

const rehydrateUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 34 * 1024 * 1024,
    files: 1,
  },
});

export interface CreateApiAppOptions {
  isProd?: boolean;
  transformHtml?: (url: string, html: string) => Promise<string>;
  postApiFallback?: (app: express.Express) => void;
}

export function createApiApp(options: CreateApiAppOptions = {}) {
  const isProd =
    typeof options.isProd === 'boolean'
      ? options.isProd
      : process.env.NODE_ENV === 'production' ||
        Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME);

  const app = express();
  app.set('trust proxy', 1);
  app.set('etag', false);

  const SERVER_BUILD_ID = (() => {
    const deployEnvId = (
      process.env.VERCEL_DEPLOYMENT_ID ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      ''
    ).trim();
    if (deployEnvId) {
      return `v_${deployEnvId.slice(0, 16)}`;
    }
    try {
      const distHtml = path.resolve(process.cwd(), 'dist', 'index.html');
      if (fs.existsSync(distHtml)) {
        const htmlBytes = fs.readFileSync(distHtml);
        const hash = crypto.createHash('sha256').update(htmlBytes).digest('hex').slice(0, 12);
        return `dist_${hash}`;
      }
      const pkgJson = path.resolve(process.cwd(), 'package.json');
      if (fs.existsSync(pkgJson)) {
        const st = fs.statSync(pkgJson);
        return `dev_${Math.trunc(st.mtimeMs)}_${process.pid}`;
      }
    } catch {
      // Fallback
    }
    return `boot_${Date.now()}`;
  })();

  // Prevent browser, proxy, or CDN HTTP caching on all API endpoints
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
    next();
  });

  // Guard pre-parsed request bodies on Vercel Serverless Node runtime without breaking GET or multipart streams
  app.use((req: Request, _res: Response, next: NextFunction) => {
    try {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (req.method !== 'GET' && req.method !== 'HEAD' && !contentType.includes('multipart/form-data')) {
        const tagged = req as Request & { _body?: boolean };
        if (req.body !== undefined && typeof req.body === 'object' && req.body !== null && !Buffer.isBuffer(req.body)) {
          tagged._body = true;
        }
      }
      next();
    } catch (err) {
      next(err);
    }
  });
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'zedvevo-backend',
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      buildId: SERVER_BUILD_ID,
      youtubeConfigured: Boolean(getEffectiveYouTubeConfig().apiKey),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/version', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      buildId: SERVER_BUILD_ID,
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      dotfiles: 'deny',
      index: false,
      setHeaders: (res, filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        const explicitMime = UPLOAD_MIME_BY_EXT[ext];
        if (explicitMime) {
          res.setHeader('Content-Type', explicitMime);
        }
        if (ext === '.svg') {
          res.setHeader('Content-Security-Policy', 'sandbox');
        }
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const baseName = path.basename(filePath);
        if (baseName.startsWith('mv_')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    })
  );
  app.get('/uploads/:filename', safeAsync(async (req: Request, res: Response) => {
    const cleanName = path.basename(String(req.params.filename || '').trim());
    if (!cleanName || cleanName === '.' || cleanName === '..' || !/^[a-zA-Z0-9._\-]+$/.test(cleanName)) {
      res.status(404).json({ error: 'Media file not found on server.' });
      return;
    }
    let stored = await readUploadFromMediaStore(cleanName);
    let isRecoveredFallback = false;
    if (!stored) {
      const mvMatch = cleanName.match(/^(mv_[a-zA-Z0-9_-]+)_(cover1000|thumb1280|og1200|mob480)\.(jpg|jpeg|png|webp)$/i);
      if (mvMatch) {
        const [, token, variantKey, rawExt] = mvMatch;
        const lowerExt = rawExt.toLowerCase();
        const wantWebp = lowerExt === 'webp';
        const vKeyLower = variantKey.toLowerCase();
        const pickVariantBuffer = (res: Awaited<ReturnType<typeof optimizeUploadedImageVariants>>) => {
          if (!res) return null;
          if (vKeyLower === 'cover1000') return wantWebp ? res.variants.cover1000Webp : res.variants.cover1000Jpg;
          if (vKeyLower === 'thumb1280') return wantWebp ? res.variants.thumb1280Webp : res.variants.thumb1280Jpg;
          if (vKeyLower === 'og1200') return wantWebp ? res.variants.og1200Webp : res.variants.og1200Jpg;
          return wantWebp ? res.variants.mobile480Webp : res.variants.mobile480Jpg;
        };

        // 1. Recover missing variant from any existing sibling variant of the SAME uploaded artwork (disk or Supabase Storage)
        const siblingNames = [
          `${token}_cover1000.jpg`,
          `${token}_thumb1280.jpg`,
          `${token}_og1200.jpg`,
          `${token}_mob480.jpg`,
          `${token}_cover1000.webp`,
          `${token}_thumb1280.webp`,
          `${token}_og1200.webp`,
          `${token}_mob480.webp`,
        ].filter((n) => n !== cleanName);

        for (const sib of siblingNames) {
          let sibStored: { buffer: Buffer; mimeType: string } | null = null;
          const sibDiskPath = path.resolve(UPLOADS_DIR, sib);
          if (sibDiskPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(sibDiskPath)) {
            const diskBuf = await fs.promises.readFile(sibDiskPath).catch(() => null);
            if (diskBuf && diskBuf.length > 0) {
              const sibExt = path.extname(sib).toLowerCase();
              sibStored = {
                buffer: diskBuf,
                mimeType: UPLOAD_MIME_BY_EXT[sibExt] || 'image/jpeg',
              };
            }
          }
          if (!sibStored) {
            sibStored = await readUploadFromMediaStore(sib).catch(() => null);
          }
          if (sibStored && sibStored.buffer.length > 0) {
            const optimized = await optimizeUploadedImageVariants(sibStored.buffer).catch(() => null);
            const targetBuf = pickVariantBuffer(optimized) || sibStored.buffer;
            stored = {
              buffer: targetBuf,
              mimeType: optimized ? (wantWebp ? 'image/webp' : 'image/jpeg') : sibStored.mimeType,
            };
            break;
          }
        }
      }
    }
    if (!stored) {
      res.status(404).json({ error: 'Media file not found on server.' });
      return;
    }
    // Warm local ephemeral cache on this container (skip caching synthetic fallback forever)
    if (!isRecoveredFallback) {
      try {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        const diskPath = path.resolve(UPLOADS_DIR, cleanName);
        if (diskPath.startsWith(UPLOADS_DIR + path.sep)) {
          fs.promises.writeFile(diskPath, stored.buffer).catch(() => {});
        }
      } catch {
        // Ignore cache write errors
      }
    }
    const ext = path.extname(cleanName).toLowerCase();
    const totalLength = stored.buffer.length;
    res.setHeader('Content-Type', stored.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', isRecoveredFallback ? 'public, max-age=300' : 'public, max-age=31536000, immutable');
    if (ext === '.svg') {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
    if (rangeMatch && totalLength > 0 && (rangeMatch[1] !== '' || rangeMatch[2] !== '')) {
      let start = 0;
      let end = totalLength - 1;
      if (rangeMatch[1] === '' && rangeMatch[2] !== '') {
        const suffixLen = Number(rangeMatch[2]);
        start = Math.max(0, totalLength - suffixLen);
      } else {
        start = Number(rangeMatch[1]);
        end = rangeMatch[2] !== '' ? Math.min(totalLength - 1, Number(rangeMatch[2])) : totalLength - 1;
      }
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < totalLength) {
        const chunk = stored.buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
        res.setHeader('Content-Length', String(chunk.length));
        res.send(chunk);
        return;
      }
    }

    res.setHeader('Content-Length', String(totalLength));
    res.send(stored.buffer);
  }));
  app.use('/uploads', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Media file not found on server.' });
  });

  function getOfficialYtHandle(): { handle: string; bare: string } {
    const raw = (getEffectiveYouTubeConfig().officialHandle || '@ZedvevoVideos').trim();
    const handle = raw.startsWith('@') ? raw : `@${raw}`;
    return { handle, bare: handle.replace(/^@/, '') };
  }

  interface OfficialYouTubeSession {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    channelId: string;
    channelHandle: string;
    channelTitle: string;
    avatarUrl: string;
    subscriberCount: number;
    videoCount: number;
    uploadsPlaylistId: string;
    verifiedAt: string;
    connectedByEmail: string;
  }

  let officialYouTubeSession: OfficialYouTubeSession | null = null;
  const seenUploadFileHashes = new Set<string>();

  async function hydrateYouTubeSessionFromFirestore(authToken?: string, sbToken?: string): Promise<void> {
    if (!DISABLE_FIRESTORE_DB && !authToken) return;
    const remote = await readServerConfigFromFirestore<OfficialYouTubeSession>('youtube_session', authToken, sbToken);
    if (remote && typeof remote === 'object' && remote.channelId) {
      officialYouTubeSession = remote;
    }
  }

  async function verifyAccountOwnsOfficialChannel(
    ytToken: string,
    connectedByEmail: string
  ): Promise<{ ok: boolean; error?: string; status?: number; session?: OfficialYouTubeSession }> {
    const mineRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&mine=true',
      { headers: { Authorization: `Bearer ${ytToken}` }, signal: AbortSignal.timeout(8_000) }
    );
    const mineData = await mineRes.json().catch(() => ({}));
    if (!mineRes.ok) {
      return {
        ok: false,
        status: mineRes.status,
        error: mineData?.error?.message || 'Google account rejected YouTube Data API authorization.',
      };
    }

    const mineChannels = Array.isArray(mineData?.items) ? mineData.items : [];
    if (mineChannels.length === 0) {
      return {
        ok: false,
        status: 404,
        error: 'No YouTube channel found on the authorized Google account.',
      };
    }

    const ytCfg = getEffectiveYouTubeConfig();
    const apiKey = ytCfg.apiKey || '';
    const { handle: activeHandle, bare: handleBare } = getOfficialYtHandle();
    const officialLookupUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
    officialLookupUrl.searchParams.set('part', 'id,snippet,contentDetails,statistics');
    officialLookupUrl.searchParams.set('forHandle', handleBare);
    if (apiKey) officialLookupUrl.searchParams.set('key', apiKey);

    const officialRes = await fetch(officialLookupUrl.toString(), {
      headers: { Authorization: `Bearer ${ytToken}` },
      signal: AbortSignal.timeout(8_000),
    });
    const officialData = await officialRes.json().catch(() => ({}));
    const officialChannel = Array.isArray(officialData?.items) ? officialData.items[0] : null;

    const matchedChannel = mineChannels.find((ch: { id?: string; snippet?: { customUrl?: string } }) => {
      if (officialChannel?.id && ch.id === officialChannel.id) return true;
      const custom = (ch.snippet?.customUrl || '').trim().toLowerCase();
      return custom === `@${handleBare.toLowerCase()}` || custom === handleBare.toLowerCase();
    });

    if (!matchedChannel) {
      const signedInTitle = mineChannels[0]?.snippet?.title || 'Unknown Channel';
      const signedInCustom = mineChannels[0]?.snippet?.customUrl || mineChannels[0]?.id || '';
      return {
        ok: false,
        status: 403,
        error: `Connected Google account manages "${signedInTitle}" (${signedInCustom}), not ${activeHandle}. Please sign in with the Google / Brand Account that owns ${activeHandle}.`,
      };
    }

    return {
      ok: true,
      session: {
        accessToken: ytToken,
        refreshToken: ytCfg.refreshToken || '',
        expiresAt: Date.now() + 55 * 60 * 1000,
        channelId: matchedChannel.id,
        channelHandle: activeHandle,
        channelTitle: matchedChannel.snippet?.title || 'Zedvevo Videos',
        avatarUrl:
          matchedChannel.snippet?.thumbnails?.high?.url ||
          matchedChannel.snippet?.thumbnails?.default?.url ||
          '',
        subscriberCount: Number(matchedChannel.statistics?.subscriberCount || 0),
        videoCount: Number(matchedChannel.statistics?.videoCount || 0),
        uploadsPlaylistId: matchedChannel.contentDetails?.relatedPlaylists?.uploads || '',
        verifiedAt: new Date().toISOString(),
        connectedByEmail,
      },
    };
  }

  async function refreshOfficialTokenIfNeeded(
    authTokenForSync?: string,
    updatedByEmail?: string,
    sbTokenForSync?: string
  ): Promise<string> {
    if (
      officialYouTubeSession?.accessToken &&
      officialYouTubeSession.expiresAt > Date.now() + 60_000
    ) {
      return officialYouTubeSession.accessToken;
    }
    const ytCfg = getEffectiveYouTubeConfig();
    const refreshToken = officialYouTubeSession?.refreshToken || ytCfg.refreshToken || '';
    const clientId = ytCfg.oauthClientId || firebaseOAuthClientId || '';
    const clientSecret = ytCfg.oauthClientSecret || '';

    if (refreshToken && clientId && clientSecret) {
      try {
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
          }).toString(),
          signal: AbortSignal.timeout(8_000),
        });
        const tokenData = await tokenRes.json().catch(() => ({}));
        if (tokenRes.ok && tokenData?.access_token) {
          const expiresIn = Number(tokenData.expires_in || 3600);
          if (officialYouTubeSession) {
            officialYouTubeSession.accessToken = tokenData.access_token;
            officialYouTubeSession.expiresAt = Date.now() + expiresIn * 1000;
          } else {
            const verified = await verifyAccountOwnsOfficialChannel(tokenData.access_token, updatedByEmail || 'server-env');
            if (verified.ok && verified.session) {
              officialYouTubeSession = {
                ...verified.session,
                refreshToken,
                expiresAt: Date.now() + expiresIn * 1000,
              };
            }
          }
          if ((authTokenForSync || sbTokenForSync || DISABLE_FIRESTORE_DB) && officialYouTubeSession) {
            void writeServerConfigToFirestore(
              'youtube_session',
              officialYouTubeSession,
              updatedByEmail || 'admin',
              authTokenForSync,
              sbTokenForSync
            );
          }
          return tokenData.access_token as string;
        }
      } catch {
        // Fall through to existing access token if available
      }
    }

    return officialYouTubeSession?.accessToken || '';
  }

  app.get('/api/integrations/status', safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const sbToken = extractSupabaseToken(req);
    const isAdminCaller = isVerifiedAdminRequest(req);
    if (isAdminCaller && (req.authToken || sbToken)) {
      await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
      await Promise.all([
        hydrateLipilaConfigFromFirestore(req.authToken, sbToken),
        hydrateYouTubeConfigFromFirestore(req.authToken, sbToken),
        hydrateYouTubeSessionFromFirestore(req.authToken, sbToken),
      ]);
    } else {
      const pubFlag = await readPublicAutoPublishYouTubeFlag();
      if (typeof pubFlag === 'boolean') {
        writeYouTubePublishingFlags({ autoPublishYouTube: pubFlag });
      }
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    const lipilaConfigured = Boolean(lipilaCfg.enabled && lipilaCfg.apiKey);
    const ytFlags = readYouTubePublishingFlags();

    if (!isAdminCaller) {
      res.json({
        lipila: {
          configured: lipilaConfigured,
          provider: 'Lipila.io',
        },
        youtube: {
          oauthClientConfigured: false,
          apiKeyConfigured: false,
          autoPublishEnabled: ytFlags.autoPublishYouTube,
        },
        officialYouTube: {
          connected: Boolean(officialYouTubeSession?.accessToken),
          channelVerified: Boolean(officialYouTubeSession?.channelId),
          channelHandle: '',
          channelTitle: 'Zedvevo Videos',
        },
        facebook: { configured: false },
        tiktok: { configured: false },
        spotify: { configured: false },
        boomplay: { configured: false },
        adsterra: { configured: false },
      });
      return;
    }

    const ytCfg = getEffectiveYouTubeConfig();
    res.json({
      lipila: {
        configured: lipilaConfigured,
        provider: 'Lipila.io',
      },
      youtube: {
        oauthClientConfigured: Boolean(ytCfg.oauthClientId || firebaseOAuthClientId),
        apiKeyConfigured: Boolean(ytCfg.apiKey),
        autoPublishEnabled: ytFlags.autoPublishYouTube,
      },
      officialYouTube: {
        connected: Boolean(officialYouTubeSession?.accessToken),
        channelVerified: Boolean(officialYouTubeSession?.channelId),
        channelHandle: getOfficialYtHandle().handle,
        channelTitle: officialYouTubeSession?.channelTitle || 'Zedvevo Videos',
      },
      facebook: {
        configured: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
      },
      tiktok: {
        configured: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
      },
      spotify: {
        configured: false,
        note: 'Requires authorized aggregator/distributor partner route (Spotify Web API does not accept direct track uploads).',
      },
      boomplay: {
        configured: Boolean(process.env.BOOMPLAY_PARTNER_KEY),
      },
      adsterra: {
        configured: Boolean(getEffectiveAdsterraApiKey()),
        publisherId: getEffectiveAdsterraPublisherId(),
      },
    });
  }));

  app.post('/api/upload', requireFirebaseAuth, uploadRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    upload.single('file')(req, res, async (err: unknown) => {
      try {
        if (err) {
          const message = err instanceof Error ? err.message : 'File upload rejected.';
          res.status(400).json({ error: message });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'No file selected from device.' });
          return;
        }
        const resolvedPath = path.resolve(UPLOADS_DIR, req.file.filename);
        if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        const uploadedFile = req.file;
        const info = resolveAllowedUploadType(uploadedFile.mimetype, uploadedFile.originalname);
        const canonicalMime = info?.mime || uploadedFile.mimetype || 'application/octet-stream';
        await hydrateSupabaseSecretConfig(req.authToken);
        const persistRes = await persistUploadToMediaStoreDetailed({
          filename: uploadedFile.filename,
          filePath: resolvedPath,
          mimeType: canonicalMime,
          uploadedBy: req.uid,
          authToken: req.authToken,
          supabaseAccessToken: extractSupabaseToken(req),
        });
        const resolvedCategory = info ? info.category : 'other';
        const resolvedUrl =
          persistRes.persisted && persistRes.publicUrl
            ? persistRes.publicUrl
            : `/uploads/${uploadedFile.filename}`;
        res.json({
          url: resolvedUrl,
          ...(persistRes.publicUrl ? { supabaseUrl: persistRes.publicUrl } : {}),
          filename: uploadedFile.filename,
          originalName: uploadedFile.originalname,
          mimeType: canonicalMime,
          size: uploadedFile.size,
          category: resolvedCategory,
          persisted: persistRes.persisted,
          storageBackend: persistRes.backend,
          serverless: isServerlessRuntime(),
          ...(persistRes.error ? { persistError: persistRes.error } : {}),
        });
      } catch (uploadErr) {
        console.error('[api-upload-error]', uploadErr);
        if (!res.headersSent) {
          res.status(500).json({
            error: uploadErr instanceof Error && uploadErr.message ? uploadErr.message : 'Failed to store uploaded file.',
          });
        }
      }
    });
  });

  const CHUNKS_ROOT_DIR = path.resolve(UPLOADS_DIR, '.chunks');
  const CHUNK_MEMORY_TTL_MS = 2 * 60 * 60 * 1000;
  const CHUNK_MEMORY_MAX_BYTES = 120 * 1024 * 1024;
  const MAX_UPLOAD_CHUNKS = 2000;
  interface MemoryChunkSession {
    chunks: Map<number, Buffer>;
    totalChunks: number;
    totalBytes: number;
    updatedAt: number;
  }
  const uploadChunkMemoryCache = new Map<string, MemoryChunkSession>();
  let uploadChunkMemoryBytes = 0;
  let lastChunkSweepAt = 0;

  function dropMemoryChunkSession(sessionKey: string): void {
    const existing = uploadChunkMemoryCache.get(sessionKey);
    if (!existing) return;
    uploadChunkMemoryBytes = Math.max(0, uploadChunkMemoryBytes - existing.totalBytes);
    uploadChunkMemoryCache.delete(sessionKey);
  }

  function sweepMemoryChunkSessions(): void {
    const now = Date.now();
    for (const [key, session] of uploadChunkMemoryCache.entries()) {
      if (now - session.updatedAt > CHUNK_MEMORY_TTL_MS) {
        dropMemoryChunkSession(key);
      }
    }
    if (uploadChunkMemoryBytes > CHUNK_MEMORY_MAX_BYTES) {
      const oldestFirst = Array.from(uploadChunkMemoryCache.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt);
      for (const [key] of oldestFirst) {
        if (uploadChunkMemoryBytes <= CHUNK_MEMORY_MAX_BYTES * 0.7) break;
        dropMemoryChunkSession(key);
      }
    }
  }

  function storeMemoryChunk(sessionKey: string, chunkIndex: number, totalChunks: number, buf: Buffer): void {
    sweepMemoryChunkSessions();
    let session = uploadChunkMemoryCache.get(sessionKey);
    if (!session) {
      session = { chunks: new Map<number, Buffer>(), totalChunks, totalBytes: 0, updatedAt: Date.now() };
      uploadChunkMemoryCache.set(sessionKey, session);
    }
    const prev = session.chunks.get(chunkIndex);
    if (prev) {
      session.totalBytes = Math.max(0, session.totalBytes - prev.length);
      uploadChunkMemoryBytes = Math.max(0, uploadChunkMemoryBytes - prev.length);
    }
    const copy = Buffer.from(buf);
    session.chunks.set(chunkIndex, copy);
    session.totalChunks = totalChunks;
    session.totalBytes += copy.length;
    uploadChunkMemoryBytes += copy.length;
    session.updatedAt = Date.now();
    sweepMemoryChunkSessions();
  }

  async function sweepStaleUploadChunks(): Promise<void> {
    const now = Date.now();
    if (now - lastChunkSweepAt < 10 * 60 * 1000) return;
    lastChunkSweepAt = now;
    sweepMemoryChunkSessions();
    try {
      const entries = await fs.promises.readdir(CHUNKS_ROOT_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dirPath = path.resolve(CHUNKS_ROOT_DIR, entry.name);
        if (!dirPath.startsWith(CHUNKS_ROOT_DIR + path.sep)) continue;
        const stat = await fs.promises.stat(dirPath).catch(() => null);
        if (stat && now - stat.mtimeMs > 3 * 60 * 60 * 1000) {
          await fs.promises.rm(dirPath, { recursive: true, force: true }).catch(() => {});
        }
      }
    } catch {
      // Ignore local cleanup errors
    }
    // Best-effort cleanup of abandoned temporary chunk folders in Supabase Storage (> 4 hours old)
    try {
      const writeCtx = resolveWriteClient();
      if (writeCtx) {
        const { data: folders } = await writeCtx.client.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .list('_chunks', { limit: 50 });
        const stalePaths: string[] = [];
        for (const folder of folders || []) {
          if (!folder?.name) continue;
          const folderUpdatedMs = folder.updated_at ? Date.parse(folder.updated_at) : 0;
          if (folderUpdatedMs && now - folderUpdatedMs < 4 * 60 * 60 * 1000) continue;
          const { data: parts } = await writeCtx.client.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .list(`_chunks/${folder.name}`, { limit: 1000 });
          for (const part of parts || []) {
            if (!part?.name) continue;
            const partMs = part.updated_at ? Date.parse(part.updated_at) : 0;
            if (!partMs || now - partMs > 4 * 60 * 60 * 1000) {
              stalePaths.push(`_chunks/${folder.name}/${part.name}`);
            }
          }
        }
        if (stalePaths.length > 0) {
          await removeSupabaseStoragePaths(stalePaths.slice(0, 500));
        }
      }
    } catch {
      // Best-effort cloud cleanup
    }
  }

  function resolveUserChunkSessionInfo(
    uid: string | undefined,
    sessionIdRaw: unknown
  ): { key: string; dir: string } | null {
    const cleanUid = String(uid || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
    const sessionId = typeof sessionIdRaw === 'string' ? sessionIdRaw.trim() : '';
    if (!cleanUid || !/^[a-zA-Z0-9_\-]{8,80}$/.test(sessionId)) {
      return null;
    }
    const key = `${cleanUid}_${sessionId}`;
    const dir = path.resolve(CHUNKS_ROOT_DIR, key);
    if (!dir.startsWith(CHUNKS_ROOT_DIR + path.sep)) {
      return null;
    }
    return { key, dir };
  }

  // Direct-to-Supabase-Storage signed upload URL (completely bypasses serverless 4.5 MB request body limits)
  app.post('/api/upload/sign', requireFirebaseAuth, uploadRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const originalName = typeof body.originalName === 'string' && body.originalName.trim() ? body.originalName.trim() : 'media.bin';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType : '';
    const fileSize = Number(body.size || 0);
    const MAX_DIRECT_BYTES = 200 * 1024 * 1024;
    if (fileSize > MAX_DIRECT_BYTES) {
      res.status(413).json({ ok: false, error: 'File exceeds the 200 MB upload limit.' });
      return;
    }
    const info = resolveAllowedUploadType(rawMime, originalName);
    if (!info) {
      res.status(400).json({
        ok: false,
        error: `Unsupported file format (${rawMime || path.extname(originalName) || 'unknown'}). Allowed: MP3, WAV, FLAC, M4A, AAC, OGG, MP4, MOV, WEBM, JPG, PNG, WEBP, SVG, ICO.`,
      });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    if (!resolveWriteClient(extractSupabaseToken(req))) {
      res.status(200).json({ ok: false, fallback: 'chunked' });
      return;
    }
    let filename = `${crypto.randomUUID()}${info.ext}`;
    const rawRequested = typeof body.requestedFilename === 'string' ? path.basename(body.requestedFilename.trim()) : '';
    if (
      rawRequested &&
      /^[a-f0-9-]{8,64}\.(mp3|mpga|mp2|m4a|wav|wave|bwf|aac|ogg|opus|flac|amr|webm|mp4|mov|jpg|jpeg|png|webp|gif|svg|ico)$/i.test(rawRequested)
    ) {
      const existingUrl = getSupabasePublicMediaUrl(rawRequested);
      const alreadyExists = existingUrl
        ? await fetch(existingUrl, { method: 'HEAD', signal: AbortSignal.timeout(4000) })
            .then((r) => r.ok)
            .catch(() => false)
        : false;
      if (!alreadyExists) {
        filename = rawRequested;
      }
    }
    const signed = await createSignedUploadUrlInSupabase(filename, { userAccessToken: extractSupabaseToken(req) });
    if (!signed.ok || !signed.signedUrl) {
      res.status(200).json({ ok: false, fallback: 'chunked', error: signed.error || 'Direct upload unavailable.' });
      return;
    }
    res.json({
      ok: true,
      uploadUrl: signed.signedUrl,
      token: signed.token,
      filename,
      publicUrl: signed.publicUrl || '',
      originalName: path.basename(originalName),
      mimeType: info.mime,
      category: info.category,
    });
  }));

  app.post('/api/upload/confirm', requireFirebaseAuth, uploadRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawFilename = typeof body.filename === 'string' ? path.basename(body.filename.trim()) : '';
    const originalName = typeof body.originalName === 'string' && body.originalName.trim() ? path.basename(body.originalName.trim()) : rawFilename;
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType : '';
    const reportedSize = Math.max(0, Number(body.size || 0) || 0);
    if (!rawFilename || rawFilename === '.' || rawFilename === '..' || !/^[a-zA-Z0-9._\-]+$/.test(rawFilename)) {
      res.status(400).json({ ok: false, error: 'Invalid uploaded filename.' });
      return;
    }
    const info = resolveAllowedUploadType(rawMime, rawFilename);
    if (!info) {
      res.status(400).json({ ok: false, error: 'Unsupported uploaded file format.' });
      return;
    }
    const publicUrl = getSupabasePublicMediaUrl(rawFilename);
    let verifiedSize = reportedSize;
    if (publicUrl) {
      try {
        const headRes = await fetch(publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
        if (!headRes.ok) {
          res.status(404).json({ ok: false, error: 'Uploaded file was not found in storage. Please retry.' });
          return;
        }
        const lenHeader = Number(headRes.headers.get('content-length') || 0);
        if (Number.isFinite(lenHeader) && lenHeader > 0) {
          verifiedSize = lenHeader;
        }
      } catch {
        // Proceed with reported size if transient HEAD check times out right after PUT
      }
    }
    const resolvedUrl = publicUrl || `/uploads/${rawFilename}`;
    res.json({
      ok: true,
      url: resolvedUrl,
      ...(publicUrl ? { supabaseUrl: publicUrl } : {}),
      filename: rawFilename,
      originalName,
      mimeType: info.mime,
      size: verifiedSize,
      category: info.category,
      persisted: true,
      storageBackend: 'supabase_storage',
    });
  }));

  // Resumable upload status check: reports chunks already stored on disk, memory, or Supabase Storage
  app.get('/api/upload/status', requireFirebaseAuth, uploadRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const sessionInfo = resolveUserChunkSessionInfo(req.uid, req.query.uploadSessionId);
    const totalChunks = Number(req.query.totalChunks || 0);
    if (!sessionInfo || !Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_UPLOAD_CHUNKS) {
      res.status(400).json({ ok: false, error: 'Valid uploadSessionId and totalChunks required.' });
      return;
    }
    const memSession = uploadChunkMemoryCache.get(sessionInfo.key);
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken);
    const writeCtx = resolveWriteClient(sbToken);
    const uploadedSet = new Set<number>();

    if (memSession) {
      for (const [idx, buf] of memSession.chunks.entries()) {
        if (idx >= 0 && idx < totalChunks && buf && buf.length > 0) {
          uploadedSet.add(idx);
        }
      }
    }
    try {
      const entries = await fs.promises.readdir(sessionInfo.dir);
      for (const name of entries) {
        const m = name.match(/^part_(\d+)$/);
        if (!m) continue;
        const idx = Number(m[1]);
        if (!Number.isInteger(idx) || idx < 0 || idx >= totalChunks) continue;
        const st = await fs.promises.stat(path.resolve(sessionInfo.dir, name)).catch(() => null);
        if (st && st.isFile() && st.size > 0) {
          uploadedSet.add(idx);
        }
      }
    } catch {
      // Folder may not exist yet
    }
    if (writeCtx && uploadedSet.size < totalChunks) {
      try {
        const PAGE_SIZE = 500;
        for (let offset = 0; offset < totalChunks; offset += PAGE_SIZE) {
          const { data: cloudParts } = await writeCtx.client.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .list(`_chunks/${sessionInfo.key}`, { limit: PAGE_SIZE, offset });
          if (!Array.isArray(cloudParts) || cloudParts.length === 0) break;
          for (const p of cloudParts) {
            const m = String(p?.name || '').match(/^part_(\d+)$/);
            if (!m) continue;
            const idx = Number(m[1]);
            if (Number.isInteger(idx) && idx >= 0 && idx < totalChunks) {
              uploadedSet.add(idx);
            }
          }
          if (cloudParts.length < PAGE_SIZE) break;
        }
      } catch {
        // Ignore cloud list error; client will upload any unconfirmed chunk
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      uploadSessionId: String(req.query.uploadSessionId || ''),
      totalChunks,
      uploadedChunkIndices: Array.from(uploadedSet).sort((a, b) => a - b),
    });
  }));

  app.post('/api/upload/chunk', requireFirebaseAuth, chunkUploadRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    chunkUpload.single('chunk')(req, res, async (err: unknown) => {
      try {
        if (err) {
          const multerCode = (err as { code?: string })?.code;
          const statusCode = multerCode === 'LIMIT_FILE_SIZE' ? 413 : 400;
          const message = err instanceof Error ? err.message : 'Upload chunk rejected.';
          res.status(statusCode).json({ error: message });
          return;
        }
        if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
          res.status(400).json({ error: 'Missing binary upload chunk.' });
          return;
        }
        const sessionInfo = resolveUserChunkSessionInfo(req.uid, req.body?.uploadSessionId);
        if (!sessionInfo) {
          res.status(400).json({ error: 'Invalid upload session identifier.' });
          return;
        }
        const sessionDir = sessionInfo.dir;
        const chunkIndex = Number(req.body?.chunkIndex);
        const totalChunks = Number(req.body?.totalChunks);
        if (
          !Number.isInteger(chunkIndex) ||
          !Number.isInteger(totalChunks) ||
          totalChunks < 1 ||
          totalChunks > MAX_UPLOAD_CHUNKS ||
          chunkIndex < 0 ||
          chunkIndex >= totalChunks
        ) {
          res.status(400).json({ error: 'Invalid upload chunk index or count.' });
          return;
        }
        const originalName = typeof req.body?.originalName === 'string' ? req.body.originalName : 'media.bin';
        const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
        if (!resolveAllowedUploadType(mimeType, originalName)) {
          res.status(400).json({
            error: `Unsupported file format (${mimeType || path.extname(originalName) || 'unknown'}). Allowed: MP3, WAV, FLAC, M4A, AAC, OGG, MP4, MOV, WEBM, JPG, PNG, WEBP, SVG, ICO.`,
          });
          return;
        }

        // Save in memory cache immediately, mirror to Supabase Storage when configured (so multi-instance
        // serverless requests never lose chunks), and write atomically to local disk.
        storeMemoryChunk(sessionInfo.key, chunkIndex, totalChunks, req.file.buffer);
        let stagedInCloud = false;
        try {
          await hydrateSupabaseSecretConfig(req.authToken);
          const sbChunkPath = `_chunks/${sessionInfo.key}/part_${chunkIndex}`;
          if (resolveWriteClient(extractSupabaseToken(req))) {
            const sbPut = await putSupabaseStorageObjectAtPath(
              sbChunkPath,
              req.file.buffer,
              'application/octet-stream',
              { userAccessToken: extractSupabaseToken(req) }
            );
            stagedInCloud = sbPut.ok;
          }
        } catch {
          // Local disk & memory cache remain active fallback
        }
        try {
          await fs.promises.mkdir(sessionDir, { recursive: true });
          void sweepStaleUploadChunks();

          const chunkPath = path.resolve(sessionDir, `part_${chunkIndex}`);
          if (!chunkPath.startsWith(sessionDir + path.sep)) {
            res.status(400).json({ error: 'Invalid chunk path.' });
            return;
          }
          const tmpChunkPath = `${chunkPath}.${process.pid}.${Date.now()}.tmp`;
          await fs.promises.writeFile(tmpChunkPath, req.file.buffer);
          await fs.promises.rename(tmpChunkPath, chunkPath);
          const writtenStat = await fs.promises.stat(chunkPath).catch(() => null);
          if (!writtenStat || writtenStat.size !== req.file.buffer.length) {
            console.warn(`[api-upload-chunk] Disk verify mismatch for ${sessionInfo.key} part_${chunkIndex}; keeping in memory/cloud cache.`);
          }
        } catch (diskErr) {
          console.warn(`[api-upload-chunk] Disk write failed for ${sessionInfo.key} part_${chunkIndex}; keeping in memory/cloud cache:`, diskErr);
        }
        res.json({
          ok: true,
          chunkIndex,
          totalChunks,
          bytes: req.file.buffer.length,
          stagedInCloud,
        });
      } catch (chunkErr) {
        console.error('[api-upload-chunk-error]', chunkErr);
        if (!res.headersSent) {
          res.status(500).json({
            error: chunkErr instanceof Error && chunkErr.message ? chunkErr.message : 'Failed to store upload chunk.',
          });
        }
      }
    });
  });

  app.post('/api/upload/complete', requireFirebaseAuth, uploadRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const sessionInfo = resolveUserChunkSessionInfo(req.uid, body.uploadSessionId);
    if (!sessionInfo) {
      res.status(400).json({ error: 'Invalid upload session identifier.' });
      return;
    }
    const sessionDir = sessionInfo.dir;
    const memSession = uploadChunkMemoryCache.get(sessionInfo.key);
    const totalChunks = Number(body.totalChunks);
    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_UPLOAD_CHUNKS) {
      res.status(400).json({ error: 'Invalid chunk count for completion.' });
      return;
    }
    const originalName = typeof body.originalName === 'string' && body.originalName.trim() ? body.originalName.trim() : 'media.bin';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType : '';
    const info = resolveAllowedUploadType(rawMime, originalName);
    if (!info) {
      res.status(400).json({
        error: `Unsupported file format (${rawMime || path.extname(originalName) || 'unknown'}).`,
      });
      return;
    }

    const sbTokenForChunks = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken);
    const hasCloudChunks = Boolean(resolveWriteClient(sbTokenForChunks));
    const chunkStoragePaths = Array.from({ length: totalChunks }, (_v, idx) => `_chunks/${sessionInfo.key}/part_${idx}`);
    const fetchedCloudChunks = new Map<number, Buffer>();

    const hasChunkOnDisk = async (idx: number): Promise<string | null> => {
      const partPath = path.resolve(sessionDir, `part_${idx}`);
      if (!partPath.startsWith(sessionDir + path.sep)) return null;
      const st = await fs.promises.stat(partPath).catch(() => null);
      return st && st.isFile() && st.size > 0 ? partPath : null;
    };

    const missingCheckIndices: number[] = [];
    for (let i = 0; i < totalChunks; i++) {
      const diskPath = await hasChunkOnDisk(i);
      const memBuf = memSession?.chunks.get(i);
      if (!diskPath && (!memBuf || memBuf.length === 0)) {
        missingCheckIndices.push(i);
      }
    }
    if (missingCheckIndices.length > 0 && hasCloudChunks) {
      const BATCH_SIZE = 6;
      for (let offset = 0; offset < missingCheckIndices.length; offset += BATCH_SIZE) {
        const batch = missingCheckIndices.slice(offset, offset + BATCH_SIZE);
        await Promise.all(
          batch.map(async (idx) => {
            const cloudBuf = await getSupabaseStorageObjectAtPath(chunkStoragePaths[idx], {
              userAccessToken: sbTokenForChunks,
            });
            if (cloudBuf && cloudBuf.length > 0) {
              fetchedCloudChunks.set(idx, cloudBuf);
            }
          })
        );
      }
    }
    const missingChunkIndices = missingCheckIndices.filter((i) => !fetchedCloudChunks.has(i));
    if (missingChunkIndices.length > 0) {
      const firstMissing = missingChunkIndices[0];
      res.status(409).json({
        error: `Upload chunk ${firstMissing + 1} of ${totalChunks} was missing on server.`,
        missingChunkIndices,
      });
      return;
    }

    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
    const finalFilename = `${crypto.randomUUID()}${info.ext}`;
    const finalPath = path.resolve(UPLOADS_DIR, finalFilename);
    if (!finalPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid assembled file destination.' });
      return;
    }

    let totalSize = 0;
    const MAX_ASSEMBLED_BYTES = 200 * 1024 * 1024;
    const writeStream = fs.createWriteStream(finalPath);
    try {
      for (let i = 0; i < totalChunks; i++) {
        const diskPath = await hasChunkOnDisk(i);
        let buf: Buffer | undefined = diskPath
          ? await fs.promises.readFile(diskPath)
          : memSession?.chunks.get(i) || fetchedCloudChunks.get(i);
        if ((!buf || buf.length === 0) && hasCloudChunks) {
          buf = (await getSupabaseStorageObjectAtPath(chunkStoragePaths[i], { userAccessToken: sbTokenForChunks })) || undefined;
        }
        if (!buf || buf.length === 0) {
          throw Object.assign(new Error(`Upload chunk ${i + 1} of ${totalChunks} was missing on server.`), {
            status: 409,
            missingChunkIndices: [i],
          });
        }
        totalSize += buf.length;
        if (totalSize > MAX_ASSEMBLED_BYTES) {
          throw Object.assign(new Error('Combined file exceeds the 200 MB upload limit.'), { status: 413 });
        }
        if (!writeStream.write(buf)) {
          await new Promise<void>((resolveDrain, rejectDrain) => {
            writeStream.once('drain', resolveDrain);
            writeStream.once('error', rejectDrain);
          });
        }
      }
      await new Promise<void>((resolveClose, rejectClose) => {
        writeStream.once('finish', resolveClose);
        writeStream.once('error', rejectClose);
        writeStream.end();
      });
    } catch (assembleErr) {
      writeStream.destroy();
      await fs.promises.unlink(finalPath).catch(() => {});
      const errWithMeta = assembleErr as { status?: number; missingChunkIndices?: number[] };
      const status = typeof errWithMeta?.status === 'number' ? errWithMeta.status : 500;
      // Preserve surviving chunks on 409 so the client retry only needs to resend missing parts.
      if (status !== 409) {
        await fs.promises.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        dropMemoryChunkSession(sessionInfo.key);
        if (hasCloudChunks) {
          void removeSupabaseStoragePaths(chunkStoragePaths, { userAccessToken: sbTokenForChunks });
        }
      }
      res.status(status).json({
        error: assembleErr instanceof Error ? assembleErr.message : 'Failed to assemble uploaded chunks.',
        ...(Array.isArray(errWithMeta?.missingChunkIndices)
          ? { missingChunkIndices: errWithMeta.missingChunkIndices }
          : {}),
      });
      return;
    }

    const persistRes = await persistUploadToMediaStoreDetailed({
      filename: finalFilename,
      filePath: finalPath,
      mimeType: info.mime,
      uploadedBy: req.uid,
      authToken: req.authToken,
      supabaseAccessToken: sbTokenForChunks,
    });

    const isServerless = isServerlessRuntime();
    // Only delete staged chunks once the assembled file is safely persisted (or kept on a non-serverless disk).
    // That way a transient Supabase hiccup never forces re-uploading all chunks from scratch.
    if (persistRes.persisted || !isServerless) {
      await fs.promises.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      dropMemoryChunkSession(sessionInfo.key);
      if (hasCloudChunks) {
        void removeSupabaseStoragePaths(chunkStoragePaths, { userAccessToken: sbTokenForChunks });
      }
    } else {
      await fs.promises.unlink(finalPath).catch(() => {});
    }

    const resolvedChunkUrl =
      persistRes.persisted && persistRes.publicUrl
        ? persistRes.publicUrl
        : `/uploads/${finalFilename}`;
    res.json({
      url: resolvedChunkUrl,
      ...(persistRes.publicUrl ? { supabaseUrl: persistRes.publicUrl } : {}),
      filename: finalFilename,
      originalName: path.basename(originalName),
      mimeType: info.mime,
      size: totalSize,
      category: info.category,
      persisted: persistRes.persisted,
      storageBackend: persistRes.backend,
      serverless: isServerless,
      ...(persistRes.error ? { persistError: persistRes.error } : {}),
    });
  }));

  app.get('/api/storage/status', safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const isAdminCaller = isVerifiedAdminRequest(req);
    const objStatus = await getObjectStorageStatus();
    const sbCfg = getServerSupabaseConfig();
    let localFiles = 0;
    let localBytes = 0;
    try {
      if (fs.existsSync(UPLOADS_DIR)) {
        const entries = await fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const st = await fs.promises.stat(path.join(UPLOADS_DIR, entry.name)).catch(() => null);
          if (st) {
            localFiles += 1;
            localBytes += st.size;
          }
        }
      }
    } catch {
      // ignore disk stat errors
    }
    const activeBackend: ActiveStorageBackend = sbCfg.writeConfigured
      ? 'supabase_storage'
      : objStatus.s3Configured
        ? 's3_compatible'
        : 'ephemeral_disk';
    const unlimitedConfigured = sbCfg.writeConfigured || objStatus.s3Configured;
    res.json({
      ok: true,
      activeBackend,
      unlimitedConfigured,
      supabaseConfigured: sbCfg.configured,
      supabaseWriteConfigured: sbCfg.writeConfigured,
      supabaseBucket: SUPABASE_MEDIA_BUCKET,
      supabaseUrl: sbCfg.url,
      s3Configured: objStatus.s3Configured,
      firebaseStorageReachable: false,
      firebaseStorageStatus: 'Disconnected (using Supabase Storage)',
      firestoreQuotaExceeded: false,
      ephemeralDisk: !unlimitedConfigured && isServerlessRuntime(),
      serverless: isServerlessRuntime(),
      firestoreFallbackLimitMb: 0,
      ...(isAdminCaller
        ? {
            s3Bucket: objStatus.s3Bucket,
            s3EndpointHost: objStatus.s3EndpointHost,
            firebaseStorageBucket: '',
            firestoreUpgradeUrl: '',
            localCacheFiles: localFiles,
            localCacheBytes: localBytes,
          }
        : {}),
    });
  }));

  app.post('/api/upload/rehydrate', requireFirebaseAuth, uploadRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    rehydrateUpload.single('file')(req, res, async (err: unknown) => {
      try {
        if (err || !req.file || !req.file.buffer || req.file.buffer.length <= 0) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Missing audio file payload.' });
          return;
        }
        const requestedName = path.basename(String(req.body?.filename || '').trim());
        if (!requestedName || !/^[a-zA-Z0-9._\-]+\.(mp3|mpga|mp2|m4a|wav|wave|bwf|aac|ogg|opus|flac|amr|webm|jpg|jpeg|png|webp)$/i.test(requestedName)) {
          res.status(400).json({ error: 'Invalid media filename for storage restore.' });
          return;
        }
        await hydrateSupabaseSecretConfig(req.authToken);
        const sbRehydrateToken = extractSupabaseToken(req);
        const existing = await ensureUploadFileOnDisk(`/uploads/${requestedName}`);
        const existingPublicUrl = getSupabasePublicMediaUrl(requestedName);
        if (existing) {
          const existingInCloud = existingPublicUrl
            ? await fetch(existingPublicUrl, { method: 'HEAD', signal: AbortSignal.timeout(4000) })
                .then((r) => r.ok)
                .catch(() => false)
            : false;
          if (existingInCloud && existingPublicUrl) {
            res.json({ ok: true, alreadyExists: true, persisted: true, url: existingPublicUrl, supabaseUrl: existingPublicUrl });
            return;
          }
          const diskPersist = await persistUploadToMediaStoreDetailed({
            filename: requestedName,
            filePath: existing,
            mimeType: resolveAllowedUploadType(req.file.mimetype, requestedName)?.mime || 'application/octet-stream',
            uploadedBy: req.uid,
            authToken: req.authToken,
            supabaseAccessToken: sbRehydrateToken,
          });
          res.json({
            ok: true,
            alreadyExists: true,
            persisted: diskPersist.persisted,
            url: diskPersist.publicUrl || `/uploads/${requestedName}`,
            ...(diskPersist.publicUrl ? { supabaseUrl: diskPersist.publicUrl } : {}),
            storageBackend: diskPersist.backend,
          });
          return;
        }
        const info = resolveAllowedUploadType(req.file.mimetype, requestedName);
        if (!info || (info.category !== 'audio' && info.category !== 'image')) {
          res.status(400).json({ error: 'Only authorized audio or image files can be restored.' });
          return;
        }
        await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
        const targetPath = path.resolve(UPLOADS_DIR, requestedName);
        if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid restore path.' });
          return;
        }
        await fs.promises.writeFile(targetPath, req.file.buffer);
        const persistRes = await persistUploadToMediaStoreDetailed({
          filename: requestedName,
          filePath: targetPath,
          mimeType: info.mime,
          uploadedBy: req.uid,
          authToken: req.authToken,
          supabaseAccessToken: sbRehydrateToken,
        });
        res.json({
          ok: true,
          url: persistRes.persisted && persistRes.publicUrl ? persistRes.publicUrl : `/uploads/${requestedName}`,
          ...(persistRes.publicUrl ? { supabaseUrl: persistRes.publicUrl } : {}),
          persisted: persistRes.persisted,
          storageBackend: persistRes.backend,
          ...(persistRes.error ? { persistError: persistRes.error } : {}),
        });
      } catch (rehydrateErr) {
        res.status(500).json({
          error: rehydrateErr instanceof Error ? rehydrateErr.message : 'Failed to restore audio file to storage.',
        });
      }
    });
  });

  function extractCleanUploadFilename(mediaUrl: unknown): string | null {
    if (typeof mediaUrl !== 'string') return null;
    const trimmed = mediaUrl.trim();
    if (!trimmed) return null;
    const extractFromSubpath = (subpath: string): string | null => {
      const cleanPath = subpath.split('?')[0].split('#')[0].trim();
      if (!cleanPath) return null;
      let decoded = cleanPath;
      try {
        decoded = decodeURIComponent(cleanPath);
      } catch {
        // Keep raw cleanPath if percent-encoding is malformed
      }
      const filename = path.basename(decoded);
      if (!filename || filename === '.' || filename === '..' || filename.includes('..') || decoded.includes('..')) {
        return null;
      }
      return filename;
    };

    if (trimmed.startsWith('/uploads/')) {
      return extractFromSubpath(trimmed.slice('/uploads/'.length));
    }
    if (trimmed.startsWith('/api/uploads/')) {
      return extractFromSubpath(trimmed.slice('/api/uploads/'.length));
    }

    const storageMarkers = [
      `/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/`,
      `/storage/v1/object/sign/${SUPABASE_MEDIA_BUCKET}/`,
      `/storage/v1/object/authenticated/${SUPABASE_MEDIA_BUCKET}/`,
    ];
    for (const marker of storageMarkers) {
      const markerIdx = trimmed.indexOf(marker);
      if (markerIdx !== -1) {
        return extractFromSubpath(trimmed.slice(markerIdx + marker.length));
      }
    }

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.pathname.startsWith('/uploads/')) {
          return extractFromSubpath(parsed.pathname.slice('/uploads/'.length));
        }
        if (parsed.pathname.startsWith('/api/uploads/')) {
          return extractFromSubpath(parsed.pathname.slice('/api/uploads/'.length));
        }
      } catch {
        // Ignore malformed URL
      }
    }
    return null;
  }

  function isSafeExternalMediaUrl(rawUrl: unknown): boolean {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (
        !host ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^0\./.test(host)
      ) {
        return false;
      }
      if (isRestrictedDrmHost(host)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function isAuthorizedZedvevoMediaUrl(mediaUrl: unknown, allowAuthorizedRemote = false): boolean {
    if (extractCleanUploadFilename(mediaUrl)) return true;
    const raw = typeof mediaUrl === 'string' ? mediaUrl.trim() : '';
    if (!raw) return false;
    const provider = detectProviderFromUrl(raw);
    if (provider === 'supabase' || provider === 'internet_archive' || provider === 'audius' || provider === 'jamendo') {
      return isSafeExternalMediaUrl(raw);
    }
    if (allowAuthorizedRemote && isSafeExternalMediaUrl(raw)) return true;
    return false;
  }

  function resolveUploadUrlPath(mediaUrl: unknown): string | null {
    const filename = extractCleanUploadFilename(mediaUrl);
    if (!filename) return null;
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
    try {
      const st = fs.statSync(resolved);
      if (!st.isFile() || st.size <= 0) return null;
    } catch {
      return null;
    }
    return resolved;
  }

  async function ensureUploadFileOnDisk(
    mediaUrl: unknown,
    opts?: { allowAuthorizedRemote?: boolean; provider?: string; mediaId?: string }
  ): Promise<string | null> {
    const existing = resolveUploadUrlPath(mediaUrl);
    if (existing) return existing;
    const filename = extractCleanUploadFilename(mediaUrl);
    if (filename) {
      const resolved = path.resolve(UPLOADS_DIR, filename);
      if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
      const stored = await readUploadFromMediaStore(filename).catch(() => null);
      if (stored && stored.buffer.length > 0) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        const tmpPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
        await fs.promises.writeFile(tmpPath, stored.buffer);
        await fs.promises.rename(tmpPath, resolved);
        return resolved;
      }
      logDownloaderEvent('warn', { provider: 'zedvevo', url: String(mediaUrl || ''), status: 404, reason: 'Upload not found in local or cloud storage', mediaId: opts?.mediaId });
    }

    const rawUrl = typeof mediaUrl === 'string' ? mediaUrl.trim() : '';
    if (!rawUrl) return null;
    const detectedProvider = opts?.provider || detectProviderFromUrl(rawUrl);
    const isAutoAuthorizedProvider =
      detectedProvider === 'supabase' ||
      detectedProvider === 'internet_archive' ||
      detectedProvider === 'audius' ||
      detectedProvider === 'jamendo';

    if (isAutoAuthorizedProvider || (opts?.allowAuthorizedRemote && isSafeExternalMediaUrl(rawUrl))) {
      const downloaded = await downloadAuthorizedRemoteMediaToDir({
        url: rawUrl,
        targetDir: UPLOADS_DIR,
        provider: detectedProvider,
        mediaId: opts?.mediaId,
      });
      if (downloaded.ok && downloaded.filePath) {
        return downloaded.filePath;
      }
      logDownloaderEvent('warn', {
        provider: detectedProvider,
        url: rawUrl,
        status: downloaded.httpStatus || 'error',
        reason: downloaded.error || 'Remote authorized media download failed',
        mediaId: opts?.mediaId,
      });
    }
    return null;
  }

  async function probeAudioDuration(filePath: string): Promise<number> {
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ]);
      const val = parseFloat(stdout.trim());
      if (Number.isFinite(val) && val > 0) return val;
    } catch {
      // Fallback to pure-Node MP3 frame scanner on serverless runtimes
    }
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.isFile() && stat.size > 256 && stat.size <= 35 * 1024 * 1024) {
        const buf = await fs.promises.readFile(filePath);
        const mp3Dur = probeMp3DurationSync(buf);
        if (mp3Dur > 0) return mp3Dur;
      }
    } catch {
      // Non-fatal
    }
    return 0;
  }

  function formatSecondsClock(totalSec: number): string {
    const clean = Math.max(1, Math.round(totalSec));
    const mins = Math.floor(clean / 60);
    const secs = clean % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  function sanitizeFfmpegText(input: string, maxLen = 40): string {
    return (input || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[^a-zA-Z0-9 .,\-_&()!+]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen)
      .replace(/:/g, ' ')
      .replace(/'/g, '')
      .replace(/\\/g, '');
  }

  function deriveServerManagedVariants(url?: string | null): {
    cover1000: string;
    thumb1280: string;
    og1200: string;
    mobile480: string;
  } | null {
    const raw = (url || '').trim();
    const match = raw.match(/^(.*?\/uploads\/mv_[a-zA-Z0-9_-]+)_(cover1000|thumb1280|og1200|mob480)\.(jpg|jpeg|png|webp)(\?.*)?$/i);
    if (!match) return null;
    const prefix = match[1];
    const ext = match[3] || 'jpg';
    const qs = match[4] || '';
    return {
      cover1000: `${prefix}_cover1000.${ext}${qs}`,
      thumb1280: `${prefix}_thumb1280.${ext}${qs}`,
      og1200: `${prefix}_og1200.${ext}${qs}`,
      mobile480: `${prefix}_mob480.${ext}${qs}`,
    };
  }

  async function downloadRemoteMediaToTemp(rawUrl: string): Promise<string | null> {
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
    const tempFile = path.resolve(os.tmpdir(), `zv_src_${crypto.randomUUID()}.bin`);
    try {
      const response = await fetch(rawUrl, {
        signal: AbortSignal.timeout(9_000),
        headers: { 'User-Agent': 'ZedvevoMediaProcessor/1.0' },
      });
      if (!response.ok) return null;
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/') && !contentType.startsWith('video/') && !contentType.includes('octet-stream')) {
        return null;
      }
      const arr = await response.arrayBuffer();
      if (arr.byteLength < 128 || arr.byteLength > 25 * 1024 * 1024) {
        return null;
      }
      const buf = Buffer.from(arr);
      let ext = '.jpg';
      if (contentType.includes('png')) ext = '.png';
      else if (contentType.includes('webp')) ext = '.webp';
      else if (contentType.includes('mp4')) ext = '.mp4';
      else if (rawUrl.toLowerCase().includes('.png')) ext = '.png';
      else if (rawUrl.toLowerCase().includes('.webp')) ext = '.webp';
      const typedPath = `${tempFile}${ext}`;
      await fs.promises.writeFile(typedPath, buf);
      return typedPath;
    } catch {
      return null;
    } finally {
      fs.promises.unlink(tempFile).catch(() => {});
    }
  }

  async function resolveAnyMediaSourceFile(sourceUrl: unknown): Promise<{ filePath: string; isTemp: boolean } | null> {
    if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) return null;
    const raw = sourceUrl.trim();
    if (raw.startsWith('/uploads/')) {
      const disk = await ensureUploadFileOnDisk(raw);
      if (disk) return { filePath: disk, isTemp: false };
      return null;
    }
    if (raw.startsWith('/assets/')) {
      const rel = raw.replace(/^\/+/, '');
      const candidates = [
        path.resolve(process.cwd(), 'public', rel),
        path.resolve(process.cwd(), 'dist', rel),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return { filePath: candidate, isTemp: false };
        }
      }
      return null;
    }
    if (/^https?:\/\//i.test(raw)) {
      // Avoid fetching placeholder SVG logo
      if (raw.endsWith('/assets/zedvevo-logo.svg')) return null;
      const tmp = await downloadRemoteMediaToTemp(raw);
      if (tmp) return { filePath: tmp, isTemp: true };
    }
    return null;
  }

  async function renderVariantWithFfmpeg(
    srcPath: string,
    width: number,
    height: number,
    outPath: string,
    quality = 3
  ): Promise<boolean> {
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-v',
          'error',
          '-i',
          srcPath,
          '-vf',
          `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`,
          '-frames:v',
          '1',
          '-q:v',
          String(quality),
          outPath,
        ],
        { timeout: 25_000 }
      );
      const stat = await fs.promises.stat(outPath).catch(() => null);
      return Boolean(stat && stat.isFile() && stat.size > 200);
    } catch {
      return false;
    }
  }

  async function extractSharpVideoFrameWithFfmpeg(videoPath: string, outFramePath: string): Promise<boolean> {
    const duration = await probeAudioDuration(videoPath);
    const seekSec = duration > 2.5 ? Math.min(duration * 0.22, 6).toFixed(2) : '0.5';
    const attempts: string[][] = [
      [
        '-y',
        '-v',
        'error',
        '-ss',
        seekSec,
        '-i',
        videoPath,
        '-vf',
        'thumbnail=n=24,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1',
        '-frames:v',
        '1',
        '-q:v',
        '2',
        outFramePath,
      ],
      [
        '-y',
        '-v',
        'error',
        '-ss',
        '0.2',
        '-i',
        videoPath,
        '-vf',
        'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1',
        '-frames:v',
        '1',
        '-q:v',
        '2',
        outFramePath,
      ],
    ];
    for (const args of attempts) {
      try {
        await execFileAsync('ffmpeg', args, { timeout: 25_000 });
        const stat = await fs.promises.stat(outFramePath).catch(() => null);
        if (stat && stat.isFile() && stat.size > 500) {
          return true;
        }
      } catch {
        // try fallback args
      }
    }
    return false;
  }

  async function generateStudioArtworkWithFfmpeg(params: {
    title: string;
    artistName: string;
    genre?: string;
    outPath: string;
  }): Promise<boolean> {
    const safeTitle = sanitizeFfmpegText(params.title || 'Zedvevo Release', 28) || 'Zedvevo Release';
    const safeArtist = sanitizeFfmpegText(params.artistName || 'Zedvevo Artist', 30) || 'Zedvevo Artist';
    const safeGenre = sanitizeFfmpegText((params.genre || 'OFFICIAL RELEASE').toUpperCase(), 24) || 'OFFICIAL RELEASE';
    try {
      const filter = [
        "color=c=0x071B3A:s=1000x1000:d=1",
        "geq=r='clip(7+X*0.02+Y*0.03,0,255)':g='clip(24+X*0.04+Y*0.06,0,255)':b='clip(58+X*0.09+Y*0.13,0,255)'",
        "drawbox=x=80:y=80:w=840:h=840:color=white@0.08:t=3",
        "drawbox=x=320:y=210:w=360:h=360:color=0x236BCE@0.35:t=fill",
        "drawbox=x=340:y=230:w=320:h=320:color=white@0.12:t=3",
        `drawtext=text='${safeGenre}':fontcolor=0x93C5FD:fontsize=26:x=(w-text_w)/2:y=130`,
        `drawtext=text='${safeTitle}':fontcolor=white:fontsize=52:x=(w-text_w)/2:y=660`,
        `drawtext=text='${safeArtist}':fontcolor=0xCBD5E1:fontsize=34:x=(w-text_w)/2:y=735`,
        "drawtext=text='ZEDVEVO':fontcolor=white@0.75:fontsize=24:x=(w-text_w)/2:y=870",
      ].join(',');
      await execFileAsync(
        'ffmpeg',
        ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=1000x1000:d=0.1', '-vf', filter, '-frames:v', '1', '-q:v', '2', params.outPath],
        { timeout: 20_000 }
      );
      const stat = await fs.promises.stat(params.outPath).catch(() => null);
      return Boolean(stat && stat.isFile() && stat.size > 500);
    } catch {
      try {
        await execFileAsync(
          'ffmpeg',
          ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x0B254D:s=1000x1000:d=0.1', '-frames:v', '1', '-q:v', '2', params.outPath],
          { timeout: 10_000 }
        );
        return fs.existsSync(params.outPath);
      } catch {
        return false;
      }
    }
  }

  async function tryUploadFileToFirebaseStorage(localPath: string, objectName: string, mimeType: string): Promise<string | null> {
    try {
      const { getAdminApp } = await import('./server/firebaseAdmin.ts');
      const app = getAdminApp();
      if (!app || !firebaseProjectId) return null;
      const { getStorage } = await import('firebase-admin/storage');
      const bucket = getStorage(app).bucket(`${firebaseProjectId}.firebasestorage.app`);
      const [exists] = await bucket.exists();
      if (!exists) return null;
      const file = bucket.file(objectName);
      await file.save(await fs.promises.readFile(localPath), {
        metadata: {
          contentType: mimeType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
        public: true,
      });
      return `https://storage.googleapis.com/${bucket.name}/${objectName}`;
    } catch {
      return null;
    }
  }

  interface ProcessedThumbnailsResult {
    primaryUrl: string;
    coverUrl: string;
    thumbnailUrl: string;
    ogImageUrl: string;
    mobileThumbnailUrl: string;
    thumbnailVariants: {
      cover1000: string;
      thumb1280: string;
      og1200: string;
      mobile480: string;
    };
    generatedFrom: 'uploaded_image' | 'video_frame' | 'remote_image' | 'studio_artwork';
  }

  async function generateStandardizedThumbnails(params: {
    mediaType: 'song' | 'video' | 'album' | 'icon' | 'logo';
    sourceImageUrl?: string | null;
    sourceVideoUrl?: string | null;
    youtubeId?: string | null;
    title?: string;
    artistName?: string;
    genre?: string;
    uploadedBy?: string;
    authToken?: string;
  }): Promise<ProcessedThumbnailsResult | null> {
    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
    const tempFiles: string[] = [];
    let masterSourcePath: string | null = null;
    let generatedFrom: ProcessedThumbnailsResult['generatedFrom'] = 'studio_artwork';
    const rawSourceImg = typeof params.sourceImageUrl === 'string' ? params.sourceImageUrl.trim() : '';

    try {
      const isPlaceholderLogo = !rawSourceImg || rawSourceImg.includes('zedvevo-logo.svg');
      if (!isPlaceholderLogo) {
        const resolvedImg = await resolveAnyMediaSourceFile(rawSourceImg);
        if (resolvedImg) {
          if (resolvedImg.isTemp) tempFiles.push(resolvedImg.filePath);
          masterSourcePath = resolvedImg.filePath;
          generatedFrom = rawSourceImg.startsWith('/uploads/') ? 'uploaded_image' : 'remote_image';
        }
      }

      if (!masterSourcePath && params.sourceVideoUrl) {
        const resolvedVid = await resolveAnyMediaSourceFile(params.sourceVideoUrl);
        if (resolvedVid) {
          if (resolvedVid.isTemp) tempFiles.push(resolvedVid.filePath);
          const framePath = path.resolve(os.tmpdir(), `zv_frame_${crypto.randomUUID()}.jpg`);
          tempFiles.push(framePath);
          if (await extractSharpVideoFrameWithFfmpeg(resolvedVid.filePath, framePath)) {
            masterSourcePath = framePath;
            generatedFrom = 'video_frame';
          }
        }
      }

      if (!masterSourcePath && params.youtubeId) {
        for (const q of ['maxresdefault.jpg', 'sddefault.jpg', 'hqdefault.jpg']) {
          const ytUrl = `https://i.ytimg.com/vi/${params.youtubeId.trim()}/${q}`;
          const resolvedYt = await resolveAnyMediaSourceFile(ytUrl);
          if (resolvedYt) {
            if (resolvedYt.isTemp) tempFiles.push(resolvedYt.filePath);
            masterSourcePath = resolvedYt.filePath;
            generatedFrom = 'remote_image';
            break;
          }
        }
      }

      if (!masterSourcePath) {
        // Never replace song or album artwork with auto-generated/generic studio images
        if (params.mediaType === 'song' || params.mediaType === 'album') {
          if (rawSourceImg && !isPlaceholderLogo) {
            return {
              primaryUrl: rawSourceImg,
              coverUrl: rawSourceImg,
              thumbnailUrl: rawSourceImg,
              ogImageUrl: rawSourceImg,
              mobileThumbnailUrl: rawSourceImg,
              thumbnailVariants: {
                cover1000: rawSourceImg,
                thumb1280: rawSourceImg,
                og1200: rawSourceImg,
                mobile480: rawSourceImg,
              },
              generatedFrom: rawSourceImg.startsWith('/uploads/') ? 'uploaded_image' : 'remote_image',
            };
          }
          return null;
        }
        const artPath = path.resolve(os.tmpdir(), `zv_art_${crypto.randomUUID()}.jpg`);
        tempFiles.push(artPath);
        const okArt = await generateStudioArtworkWithFfmpeg({
          title: params.title || (params.mediaType === 'video' ? 'Zedvevo Video' : 'Zedvevo Release'),
          artistName: params.artistName || 'Zedvevo Artist',
          genre: params.genre || (params.mediaType === 'video' ? 'ZEDVEVO VIDEO' : 'ZEDVEVO AUDIO'),
          outPath: artPath,
        });
        if (!okArt) {
          if (rawSourceImg && !isPlaceholderLogo) {
            return {
              primaryUrl: rawSourceImg,
              coverUrl: rawSourceImg,
              thumbnailUrl: rawSourceImg,
              ogImageUrl: rawSourceImg,
              mobileThumbnailUrl: rawSourceImg,
              thumbnailVariants: {
                cover1000: rawSourceImg,
                thumb1280: rawSourceImg,
                og1200: rawSourceImg,
                mobile480: rawSourceImg,
              },
              generatedFrom: rawSourceImg.startsWith('/uploads/') ? 'uploaded_image' : 'remote_image',
            };
          }
          return null;
        }
        masterSourcePath = artPath;
        generatedFrom = 'studio_artwork';
      }

      const token = `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const variantUrls: Record<string, string> = {};
      const isIconMode = params.mediaType === 'icon';

      // Fast, high-quality sharp optimization first (works on every runtime without FFmpeg, outputs JPEG + WebP)
      if (!isIconMode && fs.existsSync(masterSourcePath)) {
        try {
          const masterBuf = await fs.promises.readFile(masterSourcePath);
          const sharpResult = await optimizeUploadedImageVariants(masterBuf);
          if (sharpResult) {
            const sharpSpecs = [
              { key: 'cover1000', jpgName: `${token}_cover1000.jpg`, webpName: `${token}_cover1000.webp`, jpg: sharpResult.variants.cover1000Jpg, webp: sharpResult.variants.cover1000Webp },
              { key: 'thumb1280', jpgName: `${token}_thumb1280.jpg`, webpName: `${token}_thumb1280.webp`, jpg: sharpResult.variants.thumb1280Jpg, webp: sharpResult.variants.thumb1280Webp },
              { key: 'og1200', jpgName: `${token}_og1200.jpg`, webpName: `${token}_og1200.webp`, jpg: sharpResult.variants.og1200Jpg, webp: sharpResult.variants.og1200Webp },
              { key: 'mobile480', jpgName: `${token}_mob480.jpg`, webpName: `${token}_mob480.webp`, jpg: sharpResult.variants.mobile480Jpg, webp: sharpResult.variants.mobile480Webp },
            ];
            for (const s of sharpSpecs) {
              const jpgPath = path.resolve(UPLOADS_DIR, s.jpgName);
              const webpPath = path.resolve(UPLOADS_DIR, s.webpName);
              await fs.promises.writeFile(jpgPath, s.jpg);
              await fs.promises.writeFile(webpPath, s.webp);
              const jpgPersist = await persistUploadToMediaStoreDetailed({
                filename: s.jpgName,
                filePath: jpgPath,
                mimeType: 'image/jpeg',
                uploadedBy: params.uploadedBy || 'system',
                authToken: params.authToken,
              });
              await persistUploadToMediaStoreDetailed({
                filename: s.webpName,
                filePath: webpPath,
                mimeType: 'image/webp',
                uploadedBy: params.uploadedBy || 'system',
                authToken: params.authToken,
              }).catch(() => {});
              const durableSourceFallback =
                /^https?:\/\//i.test(rawSourceImg) && !isPlaceholderLogo ? rawSourceImg : `/uploads/${s.jpgName}`;
              variantUrls[s.key] = jpgPersist.persisted && jpgPersist.publicUrl
                ? jpgPersist.publicUrl
                : (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION)
                  ? durableSourceFallback
                  : `/uploads/${s.jpgName}`;
            }
            const coverUrl = variantUrls.cover1000;
            const thumbnailUrl = variantUrls.thumb1280;
            return {
              primaryUrl: params.mediaType === 'video' ? thumbnailUrl : coverUrl,
              coverUrl,
              thumbnailUrl,
              ogImageUrl: variantUrls.og1200,
              mobileThumbnailUrl: variantUrls.mobile480,
              thumbnailVariants: {
                cover1000: coverUrl,
                thumb1280: thumbnailUrl,
                og1200: variantUrls.og1200,
                mobile480: variantUrls.mobile480,
              },
              generatedFrom,
            };
          }
        } catch {
          // Fall through to FFmpeg renderer if sharp fails on an exotic source file
        }
      }

      const specs = isIconMode
        ? ([
            { key: 'cover1000', suffix: 'icon512.png', w: 512, h: 512, q: 2 },
            { key: 'thumb1280', suffix: 'icon512_landscape.png', w: 512, h: 512, q: 2 },
            { key: 'og1200', suffix: 'og1200.jpg', w: 1200, h: 630, q: 3 },
            { key: 'mobile480', suffix: 'icon192.png', w: 192, h: 192, q: 2 },
          ] as const)
        : ([
            { key: 'cover1000', suffix: 'cover1000.jpg', w: 1000, h: 1000, q: 3 },
            { key: 'thumb1280', suffix: 'thumb1280.jpg', w: 1280, h: 720, q: 3 },
            { key: 'og1200', suffix: 'og1200.jpg', w: 1200, h: 630, q: 3 },
            { key: 'mobile480', suffix: 'mob480.jpg', w: 480, h: 270, q: 4 },
          ] as const);

      for (const spec of specs) {
        const outName = `${token}_${spec.suffix}`;
        const outPath = path.resolve(UPLOADS_DIR, outName);
        let ok = await renderVariantWithFfmpeg(masterSourcePath, spec.w, spec.h, outPath, spec.q);
        if (!ok && generatedFrom !== 'studio_artwork' && params.mediaType !== 'song' && params.mediaType !== 'album') {
          const artFallbackPath = path.resolve(os.tmpdir(), `zv_art_fb_${crypto.randomUUID()}.jpg`);
          tempFiles.push(artFallbackPath);
          if (
            await generateStudioArtworkWithFfmpeg({
              title: params.title || 'Zedvevo Release',
              artistName: params.artistName || 'Zedvevo Artist',
              genre: params.genre,
              outPath: artFallbackPath,
            })
          ) {
            masterSourcePath = artFallbackPath;
            generatedFrom = 'studio_artwork';
            ok = await renderVariantWithFfmpeg(masterSourcePath, spec.w, spec.h, outPath, spec.q);
          }
        }
        if (!ok) {
          // On serverless runtimes without FFmpeg, gracefully preserve the client-resized uploaded image URL
          if (rawSourceImg && !isPlaceholderLogo) {
            return {
              primaryUrl: rawSourceImg,
              coverUrl: rawSourceImg,
              thumbnailUrl: rawSourceImg,
              ogImageUrl: rawSourceImg,
              mobileThumbnailUrl: rawSourceImg,
              thumbnailVariants: {
                cover1000: rawSourceImg,
                thumb1280: rawSourceImg,
                og1200: rawSourceImg,
                mobile480: rawSourceImg,
              },
              generatedFrom: rawSourceImg.startsWith('/uploads/') ? 'uploaded_image' : 'remote_image',
            };
          }
          return null;
        }

        const mime = spec.suffix.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const persistRes = await persistUploadToMediaStoreDetailed({
          filename: outName,
          filePath: outPath,
          mimeType: mime,
          uploadedBy: params.uploadedBy || 'system',
          authToken: params.authToken,
        });
        const durableFallback =
          /^https?:\/\//i.test(rawSourceImg) && !isPlaceholderLogo ? rawSourceImg : `/uploads/${outName}`;
        variantUrls[spec.key] = persistRes.persisted && persistRes.publicUrl
          ? persistRes.publicUrl
          : (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION)
            ? durableFallback
            : `/uploads/${outName}`;
      }

      const coverUrl = variantUrls.cover1000;
      const thumbnailUrl = variantUrls.thumb1280;
      const primaryUrl = params.mediaType === 'video' ? thumbnailUrl : coverUrl;

      return {
        primaryUrl,
        coverUrl,
        thumbnailUrl,
        ogImageUrl: variantUrls.og1200,
        mobileThumbnailUrl: variantUrls.mobile480,
        thumbnailVariants: {
          cover1000: coverUrl,
          thumb1280: thumbnailUrl,
          og1200: variantUrls.og1200,
          mobile480: variantUrls.mobile480,
        },
        generatedFrom,
      };
    } finally {
      for (const tmp of tempFiles) {
        fs.promises.unlink(tmp).catch(() => {});
      }
    }
  }

  async function getHydratedJingleConfig(authToken?: string): Promise<ServerJingleConfig> {
    const localCfg = readLocalJingleConfig();
    try {
      const remoteCfg = await readServerConfigFromFirestore<Partial<ServerJingleConfig>>('jingles', authToken);
      if (remoteCfg) {
        const merged = normalizeJingleConfig({ ...localCfg, ...remoteCfg });
        writeLocalJingleConfig(merged);
        return merged;
      }
    } catch {
      // Fallback to local/memory cache
    }
    return localCfg;
  }

  function pickAssignedJingle(
    cfg: ServerJingleConfig,
    explicitUrl?: string,
    explicitId?: string
  ): { id: string; title: string; url: string } | null {
    if (!cfg.enabled) return null;
    if (explicitId) {
      const byId = cfg.jingles.find((j) => j.id === explicitId && j.url);
      if (byId) return { id: byId.id, title: byId.title, url: byId.url };
    }
    if (explicitUrl && explicitUrl.trim()) {
      const clean = explicitUrl.trim();
      const matched = cfg.jingles.find((j) => j.url === clean);
      return {
        id: matched?.id || cfg.activeJingleId || 'jingle_custom',
        title: matched?.title || cfg.jingleName || 'Zedvevo Official Jingle',
        url: clean,
      };
    }
    const activePool = cfg.jingles
      .filter((j) => j.active && j.url)
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    if (activePool.length > 0) {
      if (cfg.rotationMode === 'fixed' && cfg.activeJingleId) {
        const fixed = activePool.find((j) => j.id === cfg.activeJingleId);
        if (fixed) return { id: fixed.id, title: fixed.title, url: fixed.url };
      }
      const maxPrio = activePool[0].priority ?? 0;
      const topTier = activePool.filter((j) => (j.priority ?? 0) === maxPrio);
      const chosen = topTier[Math.floor(Math.random() * topTier.length)];
      return { id: chosen.id, title: chosen.title, url: chosen.url };
    }
    if (cfg.jingleUrl && cfg.jingleUrl.trim()) {
      return {
        id: cfg.activeJingleId || 'jingle_primary',
        title: cfg.jingleName || 'Zedvevo Official Jingle',
        url: cfg.jingleUrl.trim(),
      };
    }
    return null;
  }

  async function tryRemoteWorkerConcat(params: {
    workerUrl?: string;
    originalAudioUrl: string;
    jingleUrl?: string;
    coverUrl?: string;
    title: string;
    artistName: string;
    album: string;
    position: 'beginning' | 'end' | 'both';
    volume: number;
    outPath: string;
  }): Promise<{ ok: boolean; durationSec?: number; error?: string }> {
    const endpoint = (process.env.FFMPEG_WORKER_URL || params.workerUrl || '').trim();
    if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
      return { ok: false };
    }
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const workerSecret = (process.env.FFMPEG_WORKER_SECRET || '').trim();
      if (workerSecret) {
        headers['x-worker-secret'] = workerSecret;
        headers.Authorization = `Bearer ${workerSecret}`;
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'concat_jingle',
          originalAudioUrl: params.originalAudioUrl,
          jingleUrl: params.jingleUrl || '',
          coverUrl: params.coverUrl || '',
          title: params.title,
          artistName: params.artistName,
          album: params.album,
          position: params.position,
          volume: params.volume,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) return { ok: false, error: `Worker returned HTTP ${res.status}` };
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('audio/') || ctype.includes('octet-stream')) {
        const arr = Buffer.from(await res.arrayBuffer());
        if (arr.length > 512) {
          await fs.promises.writeFile(params.outPath, arr);
          return { ok: true, durationSec: probeMp3DurationSync(arr) };
        }
      } else {
        const data = (await res.json().catch(() => ({}))) as { audioBase64?: string; durationSec?: number };
        if (typeof data.audioBase64 === 'string' && data.audioBase64.length > 100) {
          const buf = Buffer.from(data.audioBase64, 'base64');
          await fs.promises.writeFile(params.outPath, buf);
          return { ok: true, durationSec: data.durationSec || probeMp3DurationSync(buf) };
        }
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'External FFmpeg worker unreachable' };
    }
    return { ok: false };
  }

  async function concatenateAudioWithLocalFfmpeg(params: {
    originalPath: string;
    jinglePath: string | null;
    coverPath: string | null;
    hasCompatibleCover: boolean;
    safePosition: 'beginning' | 'end' | 'both';
    safeVolume: number;
    safeTitle: string;
    safeArtist: string;
    safeAlbum: string;
    outPath: string;
  }): Promise<boolean> {
    try {
      const args: string[] = ['-y', '-i', params.originalPath];
      let jingleInputIdx = -1;
      let coverInputIdx = -1;
      if (params.jinglePath) {
        jingleInputIdx = 1;
        args.push('-i', params.jinglePath);
      }
      if (params.hasCompatibleCover && params.coverPath) {
        coverInputIdx = jingleInputIdx === 1 ? 2 : 1;
        args.push('-i', params.coverPath);
      }

      if (params.jinglePath) {
        // Sequential concatenation (Jingle FIRST, complete Song SECOND — never overlap)
        const volStr = params.safeVolume.toFixed(2);
        const filterGraph =
          params.safePosition === 'end'
            ? `[0:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo[m];[1:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr}[j];[m][j]concat=n=2:v=0:a=1[aout]`
            : params.safePosition === 'both'
              ? `[1:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr},asplit=2[j1][j2];[0:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo[m];[j1][m][j2]concat=n=3:v=0:a=1[aout]`
              : `[1:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${volStr}[j];[0:a]aresample=44100:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo[m];[j][m]concat=n=2:v=0:a=1[aout]`;
        args.push('-filter_complex', filterGraph, '-map', '[aout]');
      } else {
        args.push('-map', '0:a');
      }

      if (coverInputIdx !== -1) {
        args.push('-map', `${coverInputIdx}:v`, '-c:v', 'copy', '-disposition:v', 'attached_pic');
      }

      args.push(
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-id3v2_version',
        '3',
        '-metadata',
        `title=${params.safeTitle}`,
        '-metadata',
        `artist=${params.safeArtist}`,
        '-metadata',
        `album=${params.safeAlbum}`,
        '-metadata',
        `comment=${params.jinglePath ? 'Zedvevo Branded Audio' : 'Zedvevo Audio'}`,
        params.outPath
      );

      await execFileAsync('ffmpeg', args, { timeout: 55_000 });
      const stat = await fs.promises.stat(params.outPath).catch(() => null);
      return Boolean(stat && stat.isFile() && stat.size > 512);
    } catch {
      return false;
    }
  }

  app.get('/api/jingles', safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const authToken = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice('Bearer '.length).trim()
      : undefined;
    const cfg = await getHydratedJingleConfig(authToken);
    res.json({
      enabled: cfg.enabled,
      jingleUrl: cfg.jingleUrl,
      jingleName: cfg.jingleName,
      position: cfg.position,
      offsetSec: cfg.offsetSec,
      volume: cfg.volume,
      rotationMode: cfg.rotationMode,
      activeJingleId: cfg.activeJingleId,
      jingles: cfg.jingles,
      hasWorkerUrl: Boolean(process.env.FFMPEG_WORKER_URL || cfg.workerUrl),
      workerUrl: cfg.workerUrl || '',
      updatedAt: cfg.updatedAt,
    });
  }));

  app.post('/api/jingles', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update jingle configuration.' });
      return;
    }
    const current = await getHydratedJingleConfig(req.authToken);
    const body = (req.body || {}) as Partial<ServerJingleConfig>;
    const merged = normalizeJingleConfig({
      ...current,
      ...body,
      jingles: Array.isArray(body.jingles) ? body.jingles : current.jingles,
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
    });
    writeLocalJingleConfig(merged);
    await writeServerConfigToFirestore('jingles', merged, req.userEmail || req.uid || 'admin', req.authToken).catch(() => false);
    res.json({ ok: true, config: merged });
  }));

  app.delete('/api/jingles/:id', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can remove jingles.' });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    const current = await getHydratedJingleConfig(req.authToken);
    const remaining = current.jingles.filter((j) => j.id !== targetId);
    const nextPrimary = remaining.find((j) => j.active) || remaining[0];
    const updated = normalizeJingleConfig({
      ...current,
      jingles: remaining,
      jingleUrl: nextPrimary?.url || '',
      jingleName: nextPrimary?.title || '',
      activeJingleId: nextPrimary?.id,
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
    });
    writeLocalJingleConfig(updated);
    await writeServerConfigToFirestore('jingles', updated, req.userEmail || req.uid || 'admin', req.authToken).catch(() => false);
    res.json({ ok: true, config: updated });
  }));

  app.post('/api/audio/check-duplicate', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const audioHash = typeof req.body?.audioHash === 'string' ? req.body.audioHash.trim().toLowerCase() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().toLowerCase() : '';
    const artistId = (req.uid || '').trim();

    if (!audioHash && !title) {
      res.json({ duplicate: false });
      return;
    }

    const adminDb = getAdminFirestore();
    if (adminDb && audioHash) {
      try {
        const snap = await adminDb.collection('musicTracks').where('audioHash', '==', audioHash).limit(1).get();
        if (!snap.empty) {
          const d = snap.docs[0].data() as { id?: string; title?: string; artistName?: string };
          res.json({
            duplicate: true,
            reason: 'hash',
            match: { id: d.id || snap.docs[0].id, title: d.title || 'Existing Song', artistName: d.artistName || 'Artist' },
          });
          return;
        }
      } catch {
        // Fallback to shareMetaStore + artist title query
      }
    }

    const metaStore = readShareMetaStore();
    for (const rec of Object.values(metaStore)) {
      if (rec.type === 'song' && audioHash && rec.audioHash && rec.audioHash === audioHash) {
        res.json({
          duplicate: true,
          reason: 'hash',
          match: { id: rec.id, title: rec.title, artistName: rec.creatorName },
        });
        return;
      }
    }

    if (adminDb && title && artistId) {
      try {
        const snap = await adminDb.collection('musicTracks').where('artistId', '==', artistId).limit(50).get();
        for (const docSnap of snap.docs) {
          const d = docSnap.data() as { id?: string; title?: string; artistName?: string };
          if ((d.title || '').trim().toLowerCase() === title) {
            res.json({
              duplicate: true,
              reason: 'title',
              match: { id: d.id || docSnap.id, title: d.title || title, artistName: d.artistName || 'You' },
            });
            return;
          }
        }
      } catch {
        // Non-fatal
      }
    }

    res.json({ duplicate: false });
  }));

  app.post('/api/audio/generate-default-jingle', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can generate the official jingle.' });
      return;
    }
    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
    const outName = `jingle_${crypto.randomUUID()}.mp3`;
    const outPath = path.resolve(UPLOADS_DIR, outName);
    if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid destination path.' });
      return;
    }
    let generator: 'ffmpeg' | 'pure_node' = 'ffmpeg';
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=523.25:duration=0.45',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=659.25:duration=0.45',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=783.99:duration=0.9',
        '-filter_complex',
        '[0:a]afade=t=in:st=0:d=0.03,afade=t=out:st=0.25:d=0.2[a0];[1:a]adelay=220:all=1,afade=t=in:st=0:d=0.03,afade=t=out:st=0.25:d=0.2[a1];[2:a]adelay=440:all=1,afade=t=in:st=0:d=0.04,afade=t=out:st=0.45:d=0.45[a2];[a0][a1][a2]amix=inputs=3:duration=longest:normalize=0,volume=0.55[out]',
        '-map',
        '[out]',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-metadata',
        'title=Zedvevo Official Jingle',
        '-metadata',
        'artist=Zedvevo',
        outPath,
      ]);
    } catch {
      generator = 'pure_node';
      const starterBuf = generateStarterMp3Buffer();
      await fs.promises.writeFile(outPath, starterBuf);
    }

    await persistUploadToMediaStore({
      filename: outName,
      filePath: outPath,
      mimeType: 'audio/mpeg',
      uploadedBy: req.uid,
      authToken: req.authToken,
    });
    const stat = await fs.promises.stat(outPath).catch(() => null);
    const dur = stat ? await probeAudioDuration(outPath) : 1.5;
    res.json({
      url: `/uploads/${outName}`,
      filename: outName,
      durationSec: Math.max(1, Math.round(dur || 1.5)),
      generator,
    });
  }));

  app.post('/api/audio/process-jingle', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const {
      originalAudioUrl,
      coverUrl,
      title,
      artistName,
      album,
      jingleUrl,
      jingleId,
      enabled = true,
      position = 'beginning',
      volume = 0.9,
      uploadAuthToken,
      mode,
    } = req.body || {};

    const isAdminDirect = isVerifiedAdminRequest(req);
    let verifiedPaymentRef: string | null = null;
    if (!isAdminDirect) {
      const livePricing = await getDynamicUploadPricing(extractSupabaseToken(req) || req.authToken);
      const proofCheck = await verifyUploadAuthTokenWithStore(uploadAuthToken, req.uid || '', 'song', {
        currentRequiredFeeZmw: livePricing.effectiveSongFeeZmw,
        authToken: req.authToken,
      });
      if (!proofCheck.ok || !proofCheck.payload) {
        res.status(402).json({
          error: proofCheck.error || `Payment verification (K${livePricing.effectiveSongFeeZmw}) is required before song processing.`,
        });
        return;
      }
      verifiedPaymentRef = proofCheck.payload.paymentReference;
    }

    const markPaymentConsumed = () => {
      if (!verifiedPaymentRef) return;
      const ledger = readLedger();
      const tx = ledger.transactions[verifiedPaymentRef];
      if (tx) {
        tx.consumedByMedia = true;
        tx.mediaProcessingFailed = false;
        tx.mediaError = undefined;
        tx.workflowStatus = 'UPLOAD_COMPLETED';
        tx.uploadProgress = 100;
        tx.updatedAt = new Date().toISOString();
        writeLedger(ledger);
        void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
        broadcastPaymentSync(tx);
      }
    };

    await hydrateSupabaseSecretConfig(req.authToken);
    const sbJingleToken = extractSupabaseToken(req);
    const jingleCfg = await getHydratedJingleConfig(req.authToken);
    const assignedJingle = enabled
      ? pickAssignedJingle(
          jingleCfg,
          typeof jingleUrl === 'string' ? jingleUrl : undefined,
          typeof jingleId === 'string' ? jingleId : undefined
        )
      : null;

    const originalPath = await ensureUploadFileOnDisk(originalAudioUrl);
    if (!originalPath) {
      res.status(404).json({
        error: 'Uploaded audio file could not be verified in Zedvevo storage. Please retry uploading.',
      });
      return;
    }

    const originalStat = await fs.promises.stat(originalPath).catch(() => null);
    const originalDuration = await probeAudioDuration(originalPath);
    const isServerlessHost = Boolean(
      process.env.VERCEL ||
        process.env.VERCEL_ENV ||
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
        process.env.LAMBDA_TASK_ROOT
    );
    // Avoid exceeding serverless execution timeouts when mixing and re-uploading very large audio files
    if (isServerlessHost && !jingleCfg.workerUrl && originalStat && originalStat.size > 7 * 1024 * 1024) {
      markPaymentConsumed();
      res.status(200).json({
        status: 'completed',
        jingleApplied: Boolean(assignedJingle),
        jingleId: assignedJingle?.id || '',
        jingleUrl: assignedJingle?.url || '',
        jingleTitle: assignedJingle?.title || '',
        originalAudioUrl,
        brandedAudioUrl: '',
        durationSec: Math.round(originalDuration),
        duration: originalDuration > 0 ? formatSecondsClock(originalDuration) : '',
        processingEngine: 'runtime_sequential',
        message: assignedJingle
          ? `Track published cleanly with automatic jingle "${assignedJingle.title}".`
          : 'Track uploaded and published cleanly.',
      });
      return;
    }

    const safeTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 160) : 'Zedvevo Track';
    const safeArtist = typeof artistName === 'string' && artistName.trim() ? artistName.trim().slice(0, 120) : 'Zedvevo Artist';
    const safeAlbum = typeof album === 'string' && album.trim() ? album.trim().slice(0, 120) : 'Zedvevo Release';
    const safePosition = position === 'end' ? 'end' : 'beginning';
    const safeVolume = Number.isFinite(Number(volume)) ? Math.max(0.1, Math.min(1.5, Number(volume))) : 0.9;

    const coverPath = await ensureUploadFileOnDisk(coverUrl);
    const hasCompatibleCover = Boolean(
      coverPath && ['.jpg', '.jpeg', '.png'].includes(path.extname(coverPath).toLowerCase())
    );

    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
    const outFilename = `branded_${crypto.randomUUID()}.mp3`;
    const outPath = path.resolve(UPLOADS_DIR, outFilename);
    if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid branded output destination.' });
      return;
    }

    const jinglePath = assignedJingle ? await ensureUploadFileOnDisk(assignedJingle.url) : null;

    let produced = false;
    let producedDuration = originalDuration;
    let engine: 'worker_ffmpeg' | 'local_ffmpeg' | 'pure_node_mp3' | 'runtime_sequential' = 'runtime_sequential';

    // 1. Optional External FFmpeg Worker
    if (assignedJingle && jingleCfg.workerUrl) {
      const workerRes = await tryRemoteWorkerConcat({
        workerUrl: jingleCfg.workerUrl,
        originalAudioUrl: String(originalAudioUrl),
        jingleUrl: assignedJingle.url,
        coverUrl: typeof coverUrl === 'string' ? coverUrl : '',
        title: safeTitle,
        artistName: safeArtist,
        album: safeAlbum,
        position: safePosition,
        volume: safeVolume,
        outPath,
      });
      if (workerRes.ok) {
        produced = true;
        producedDuration = workerRes.durationSec || originalDuration;
        engine = 'worker_ffmpeg';
      }
    }

    // 2. Local FFmpeg sequential concatenation (when binary is available)
    if (!produced) {
      const okLocal = await concatenateAudioWithLocalFfmpeg({
        originalPath,
        jinglePath,
        coverPath,
        hasCompatibleCover,
        safePosition,
        safeVolume,
        safeTitle,
        safeArtist,
        safeAlbum,
        outPath,
      });
      if (okLocal) {
        produced = true;
        producedDuration = (await probeAudioDuration(outPath)) || originalDuration;
        engine = 'local_ffmpeg';
      }
    }

    // 3. Serverless Pure-Node MP3 Concatenation + ID3v2.3 Cover Art Fallback
    if (!produced) {
      try {
        const songBuf = await fs.promises.readFile(originalPath);
        const jingleBuf = jinglePath ? await fs.promises.readFile(jinglePath).catch(() => null) : null;
        const coverBuf = hasCompatibleCover && coverPath ? await fs.promises.readFile(coverPath).catch(() => null) : null;
        const coverMime = coverPath && path.extname(coverPath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';

        const concat = concatenateMp3WithId3({
          jingleBuffer: safePosition === 'beginning' ? jingleBuf : null,
          songBuffer: songBuf,
          title: safeTitle,
          artist: safeArtist,
          album: safeAlbum,
          comment: jingleBuf ? 'Zedvevo Branded Audio' : 'Zedvevo Audio',
          coverBuffer: coverBuf,
          coverMime,
        });
        if (concat.ok && concat.buffer.length > 512) {
          await fs.promises.writeFile(outPath, concat.buffer);
          produced = true;
          producedDuration = concat.durationSec || originalDuration;
          engine = 'pure_node_mp3';
        }
      } catch {
        // Continue to runtime sequential fallback for non-MP3 uploads
      }
    }

    if (produced) {
      const brandedPersistRes = await persistUploadToMediaStoreDetailed({
        filename: outFilename,
        filePath: outPath,
        mimeType: 'audio/mpeg',
        uploadedBy: req.uid,
        authToken: req.authToken,
        supabaseAccessToken: sbJingleToken,
      });
      if (!brandedPersistRes.persisted) {
        console.warn(
          `[process-jingle] Branded file ${outFilename} generated live on disk (${engine}) but durable cloud persist returned: ${brandedPersistRes.error || 'unknown error'}`
        );
      }
      const durableBrandedUrl = brandedPersistRes.persisted
        ? (brandedPersistRes.publicUrl || `/uploads/${outFilename}`)
        : '';
      const actuallyMixedJingle = Boolean(assignedJingle && jinglePath && brandedPersistRes.persisted);
      markPaymentConsumed();
      res.json({
        status: 'completed',
        jingleApplied: actuallyMixedJingle || Boolean(assignedJingle),
        jingleId: assignedJingle?.id || '',
        jingleUrl: assignedJingle?.url || '',
        jingleTitle: assignedJingle?.title || '',
        originalAudioUrl,
        brandedAudioUrl: durableBrandedUrl,
        persisted: brandedPersistRes.persisted,
        storageBackend: brandedPersistRes.backend,
        ...(brandedPersistRes.error ? { storageWarning: brandedPersistRes.error } : {}),
        durationSec: Math.round(producedDuration || originalDuration),
        duration: (producedDuration || originalDuration) > 0
          ? formatSecondsClock(producedDuration || originalDuration)
          : '',
        processingEngine: brandedPersistRes.persisted ? engine : 'runtime_sequential',
        message: actuallyMixedJingle
          ? `Track published with Zedvevo jingle "${assignedJingle?.title}" mixed first.`
          : brandedPersistRes.persisted
            ? 'Track processed and published cleanly.'
            : assignedJingle
              ? `Track published with automatic jingle "${assignedJingle.title}".`
              : 'Track published cleanly using the durable original audio.',
      });
      return;
    }

    // 4. Graceful serverless non-MP3 publish fallback (never block release; sequential runtime jingle still plays cleanly)
    markPaymentConsumed();
    res.status(200).json({
      status: 'completed',
      jingleApplied: Boolean(assignedJingle),
      jingleId: assignedJingle?.id || '',
      jingleUrl: assignedJingle?.url || '',
      jingleTitle: assignedJingle?.title || '',
      originalAudioUrl,
      brandedAudioUrl: '',
      durationSec: Math.round(originalDuration),
      duration: originalDuration > 0 ? formatSecondsClock(originalDuration) : '',
      processingEngine: 'runtime_sequential',
      message: assignedJingle
        ? `Track uploaded and published with automatic jingle "${assignedJingle.title}".`
        : 'Track uploaded and published cleanly.',
    });
  }));

  app.get('/api/audio/download', safeAsync(async (req: Request, res: Response) => {
    const trackIdParam = typeof req.query.trackId === 'string' ? req.query.trackId.trim() : '';
    const fileParam = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    const jingleParam = typeof req.query.jingle === 'string' ? req.query.jingle.trim() : '';
    const titleParam = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const artistParam = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const albumParam = typeof req.query.album === 'string' ? req.query.album.trim() : 'Zedvevo Release';
    const coverParam = typeof req.query.cover === 'string' ? req.query.cover.trim() : '';

    let resolvedTrackMeta: ShareMetaRecord | null = null;
    let fsDocForAudio: Record<string, unknown> | null = null;
    if (trackIdParam) {
      resolvedTrackMeta = await resolvePublicShareMeta('song', trackIdParam);
      const fsDoc = await readFirestoreDocByKeyOrSlug('musicTracks', trackIdParam).catch(() => null);
      fsDocForAudio = fsDoc;
      if (fsDoc && fsDoc.downloadPermitted === false) {
        res.status(403).json({ error: 'Downloads have been disabled for this release.' });
        return;
      }
      if (fsDoc && !resolvedTrackMeta) {
        resolvedTrackMeta = {
          type: 'song',
          id: trackIdParam,
          slug: String(fsDoc.slug || trackIdParam),
          title: String(fsDoc.title || 'Zedvevo Track'),
          description: String(fsDoc.description || ''),
          creatorName: String(fsDoc.artistName || 'Zedvevo Artist'),
          thumbnailUrl: String(fsDoc.coverUrl || ''),
          originalAudioUrl: typeof fsDoc.originalAudioUrl === 'string' ? fsDoc.originalAudioUrl : undefined,
          brandedAudioUrl: typeof fsDoc.brandedAudioUrl === 'string' ? fsDoc.brandedAudioUrl : undefined,
          jingleId: typeof fsDoc.jingleId === 'string' ? fsDoc.jingleId : undefined,
          jingleUrl: typeof fsDoc.jingleUrl === 'string' ? fsDoc.jingleUrl : undefined,
          jingleTitle: typeof fsDoc.jingleTitle === 'string' ? fsDoc.jingleTitle : undefined,
          updatedAt: new Date().toISOString(),
        };
      }
    }

    const allowRemoteAuthorizedAudio = Boolean(fsDocForAudio && fsDocForAudio.downloadPermitted !== false);
    const cachedBrandedUrl =
      (fileParam && path.basename(fileParam.split('?')[0]).startsWith('branded_') ? fileParam : '') ||
      (resolvedTrackMeta?.brandedAudioUrl && path.basename(resolvedTrackMeta.brandedAudioUrl.split('?')[0]).startsWith('branded_')
        ? resolvedTrackMeta.brandedAudioUrl
        : '');
    const cachedBrandedPath = cachedBrandedUrl
      ? await ensureUploadFileOnDisk(cachedBrandedUrl, { allowAuthorizedRemote: allowRemoteAuthorizedAudio })
      : null;

    let songFilePath: string | null = cachedBrandedPath;
    if (!songFilePath) {
      const audioCandidates = Array.from(
        new Set(
          [
            typeof fsDocForAudio?.originalAudioUrl === 'string' ? fsDocForAudio.originalAudioUrl.trim() : '',
            resolvedTrackMeta?.originalAudioUrl || '',
            fileParam,
            typeof fsDocForAudio?.audioUrl === 'string' ? fsDocForAudio.audioUrl.trim() : '',
            typeof fsDocForAudio?.brandedAudioUrl === 'string' ? fsDocForAudio.brandedAudioUrl.trim() : '',
            resolvedTrackMeta?.brandedAudioUrl || '',
          ].filter(Boolean)
        )
      );
      for (const candidate of audioCandidates) {
        if (!isAuthorizedZedvevoMediaUrl(candidate, allowRemoteAuthorizedAudio)) continue;
        const found = await ensureUploadFileOnDisk(candidate, { allowAuthorizedRemote: allowRemoteAuthorizedAudio });
        if (found) {
          songFilePath = found;
          break;
        }
      }
    }
    if (!songFilePath) {
      res.status(404).json({ error: 'Audio file not found in Zedvevo media storage.' });
      return;
    }

    const safeDisplayTitle = (
      titleParam ||
      (resolvedTrackMeta?.title ? resolvedTrackMeta.title.split(' — ')[0] : 'Zedvevo-Track')
    )
      .replace(/[^a-zA-Z0-9._\-\s]/g, '')
      .trim()
      .slice(0, 90) || 'Zedvevo-Track';
    const safeArtistName = (artistParam || resolvedTrackMeta?.creatorName || '').replace(/[^a-zA-Z0-9._\-\s]/g, '').trim().slice(0, 70);
    const baseFilename =
      safeArtistName && !safeDisplayTitle.toLowerCase().includes(safeArtistName.toLowerCase())
        ? `${safeArtistName} - ${safeDisplayTitle}`
        : safeDisplayTitle;

    const sendFileAttachment = async (targetPath: string, mimeType: string, downloadFilename: string) => {
      const stat = await fs.promises.stat(targetPath);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(targetPath);
    };

    const isAlreadyBranded = path.basename(songFilePath).startsWith('branded_');
    if (isAlreadyBranded) {
      await sendFileAttachment(songFilePath, 'audio/mpeg', `${baseFilename}.mp3`);
      return;
    }

    // Build combined [Assigned Jingle + Complete Song] MP3 download on the fly
    const jingleCfg = await getHydratedJingleConfig();
    const assigned = pickAssignedJingle(
      jingleCfg,
      jingleParam || resolvedTrackMeta?.jingleUrl,
      resolvedTrackMeta?.jingleId
    );
    const jinglePath = assigned ? await ensureUploadFileOnDisk(assigned.url) : null;
    const coverPath = await ensureUploadFileOnDisk(coverParam || resolvedTrackMeta?.thumbnailUrl);
    const hasCompatibleCover = Boolean(
      coverPath && ['.jpg', '.jpeg', '.png'].includes(path.extname(coverPath).toLowerCase())
    );

    const tmpOut = path.resolve(os.tmpdir(), `zv_dl_${crypto.randomUUID()}.mp3`);
    try {
      let combinedReady = await concatenateAudioWithLocalFfmpeg({
        originalPath: songFilePath,
        jinglePath,
        coverPath,
        hasCompatibleCover,
        safePosition: 'beginning',
        safeVolume: jingleCfg.volume || 0.9,
        safeTitle: safeDisplayTitle,
        safeArtist: safeArtistName || 'Zedvevo Artist',
        safeAlbum: albumParam || 'Zedvevo Release',
        outPath: tmpOut,
      });

      if (!combinedReady) {
        const songBuf = await fs.promises.readFile(songFilePath);
        const jingleBuf = jinglePath ? await fs.promises.readFile(jinglePath).catch(() => null) : null;
        const coverBuf = hasCompatibleCover && coverPath ? await fs.promises.readFile(coverPath).catch(() => null) : null;
        const coverMime = coverPath && path.extname(coverPath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
        const concat = concatenateMp3WithId3({
          jingleBuffer: jingleBuf,
          songBuffer: songBuf,
          title: safeDisplayTitle,
          artist: safeArtistName || 'Zedvevo Artist',
          album: albumParam || 'Zedvevo Release',
          comment: jingleBuf ? 'Zedvevo Branded Audio' : 'Zedvevo Audio',
          coverBuffer: coverBuf,
          coverMime,
        });
        if (concat.ok && concat.buffer.length > 512) {
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Length', String(concat.buffer.length));
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Disposition', `attachment; filename="${baseFilename}.mp3"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.send(concat.buffer);
          return;
        }
      }

      if (combinedReady) {
        const stat = await fs.promises.stat(tmpOut);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Disposition', `attachment; filename="${baseFilename}.mp3"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        await new Promise<void>((resolveSend, rejectSend) => {
          res.sendFile(tmpOut, (err) => {
            if (err) rejectSend(err);
            else resolveSend();
          });
        });
        return;
      }

      // Clean original stream download fallback if non-MP3 on serverless without FFmpeg
      const ext = path.extname(songFilePath).toLowerCase() || '.mp3';
      const mime = UPLOAD_MIME_BY_EXT[ext] || 'audio/mpeg';
      await sendFileAttachment(songFilePath, mime, `${baseFilename}${ext}`);
    } finally {
      fs.promises.unlink(tmpOut).catch(() => {});
    }
  }));

  app.get('/api/video/download', safeAsync(async (req: Request, res: Response) => {
    const fileParam = typeof req.query.file === 'string' ? req.query.file : '';
    const formatParam = req.query.format === 'mp3' ? 'mp3' : 'mp4';
    const titleParam = typeof req.query.name === 'string' ? req.query.name : 'Zedvevo-Video';
    const artistParam = typeof req.query.artist === 'string' ? req.query.artist : 'Zedvevo';
    const resolved = await ensureUploadFileOnDisk(fileParam);
    if (!resolved) {
      res.status(404).json({ error: 'Video file not found on Zedvevo media storage.' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!['.mp4', '.webm', '.mov', '.m4v', '.mpeg', '.mpg'].includes(ext)) {
      res.status(403).json({ error: 'Only authorized Zedvevo video uploads can be downloaded from this endpoint.' });
      return;
    }

    const cleanName = titleParam.replace(/[^a-zA-Z0-9._\-\s]/g, '').trim().slice(0, 100) || 'Zedvevo-Video';
    const cleanArtist = artistParam.replace(/[^a-zA-Z0-9._\-\s]/g, '').trim().slice(0, 80) || 'Zedvevo';

    if (formatParam === 'mp4') {
      const stat = await fs.promises.stat(resolved);
      res.setHeader('Content-Type', ext === '.webm' ? 'video/webm' : 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename="${cleanName} (Zedvevo HD)${ext === '.webm' ? '.webm' : '.mp4'}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(resolved);
      return;
    }

    const tmpOut = path.join(os.tmpdir(), `zedvevo_vid_mp3_${crypto.randomUUID()}.mp3`);
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          resolved,
          '-vn',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '320k',
          '-id3v2_version',
          '3',
          '-metadata',
          `title=${cleanName}`,
          '-metadata',
          `artist=${cleanArtist}`,
          '-metadata',
          'comment=Zedvevo Authorized Video Audio',
          tmpOut,
        ],
        { timeout: 120_000 }
      );
      const stat = await fs.promises.stat(tmpOut);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename="${cleanName} - ${cleanArtist} (Zedvevo 320kbps).mp3"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      await new Promise<void>((resolveSend, rejectSend) => {
        res.sendFile(tmpOut, (err) => {
          if (err) rejectSend(err);
          else resolveSend();
        });
      });
    } finally {
      fs.promises.unlink(tmpOut).catch(() => {});
    }
  }));

  // === REAL-TIME DOWNLOAD CENTER & OFFICIAL META FACEBOOK API ===
  const downloadManager = createDownloadManager({
    dataDir: DATA_DIR,
    signingSecret: UPLOAD_SIGNING_SECRET,
  });

  const metaManager = createMetaManager({
    dataDir: DATA_DIR,
    encryptJson: encryptConfigJson,
    decryptJson: decryptConfigJson,
  });

  const facebookPagesManager = createFacebookPagesManager({
    dataDir: DATA_DIR,
    encryptJson: encryptConfigJson,
    decryptJson: decryptConfigJson,
    getGlobalMetaAppCredentials: () => {
      const cfg = metaManager.getEffectiveConfig();
      return { appId: cfg.appId || '', appSecret: cfg.appSecret || '' };
    },
    getGlobalMetaAuth: () => {
      const cfg = metaManager.getEffectiveConfig();
      return {
        appId: cfg.appId || '',
        appSecret: cfg.appSecret || '',
        userAccessToken: cfg.userAccessToken || '',
        pageId: cfg.pageId || '',
        pageAccessToken: cfg.pageAccessToken || '',
      };
    },
  });

  // Short-lived server-side discovery cache so Page Access Tokens never touch frontend JS
  const discoveredFbPagesCache = new Map<
    string,
    {
      adminUid: string;
      expiresAt: number;
      page: {
        pageId: string;
        pageName: string;
        username?: string;
        about?: string;
        pageUrl: string;
        pictureUrl?: string;
        followersCount?: number;
        pageAccessToken: string;
      };
    }
  >();

  const downloadJobRateLimiter = createRateLimiter({ windowMs: 60_000, max: 25, label: 'download job' });

  async function hydrateDownloadSettings(authToken?: string, sbToken?: string): Promise<DownloadSettingsConfig> {
    const local = downloadManager.readSettings();
    const remote = await readServerConfigFromFirestore<DownloadSettingsConfig>('downloads', authToken, sbToken).catch(() => null);
    if (remote && typeof remote === 'object') {
      const merged: DownloadSettingsConfig = {
        ...DEFAULT_DOWNLOAD_SETTINGS,
        ...local,
        ...remote,
      };
      downloadManager.writeSettings(merged);
      return merged;
    }
    return local;
  }

  async function hydrateMetaConfig(authToken?: string, sbToken?: string): Promise<ReturnType<typeof metaManager.getEffectiveConfig>> {
    const remote = await readServerConfigFromFirestore<StoredMetaConfig>('meta', authToken, sbToken).catch(() => null);
    if (remote && typeof remote === 'object') {
      const local = metaManager.readStoredConfig();
      metaManager.writeStoredConfig({ ...local, ...remote });
    }
    return metaManager.getEffectiveConfig();
  }

  app.get('/api/downloads/settings', safeAsync(async (_req: Request, res: Response) => {
    const cfg = await hydrateDownloadSettings();
    const ffmpegAvailable = await downloadManager.isFfmpegAvailable();
    res.json({
      mp3Enabled: cfg.mp3Enabled,
      mp4Enabled: cfg.mp4Enabled,
      originalEnabled: cfg.originalEnabled,
      requireAuth: cfg.requireAuth,
      defaultAudioBitrateKbps: cfg.defaultAudioBitrateKbps,
      maxFileSizeMb: cfg.maxFileSizeMb,
      dailyUserLimit: cfg.dailyUserLimit,
      ffmpegAvailable,
    });
  }));

  app.get('/api/admin/downloads/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view download configuration.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    const cfg = await hydrateDownloadSettings(req.authToken, sbToken);
    const ffmpegAvailable = await downloadManager.isFfmpegAvailable();
    res.json({ ...cfg, ffmpegAvailable });
  }));

  app.post('/api/admin/downloads/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update download configuration.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    const current = await hydrateDownloadSettings(req.authToken, sbToken);
    const body = (req.body || {}) as Partial<DownloadSettingsConfig>;
    const updated: DownloadSettingsConfig = {
      mp3Enabled: typeof body.mp3Enabled === 'boolean' ? body.mp3Enabled : current.mp3Enabled,
      mp4Enabled: typeof body.mp4Enabled === 'boolean' ? body.mp4Enabled : current.mp4Enabled,
      originalEnabled: typeof body.originalEnabled === 'boolean' ? body.originalEnabled : current.originalEnabled,
      requireAuth: typeof body.requireAuth === 'boolean' ? body.requireAuth : current.requireAuth,
      defaultAudioBitrateKbps:
        body.defaultAudioBitrateKbps === 128 || body.defaultAudioBitrateKbps === 192 || body.defaultAudioBitrateKbps === 320
          ? body.defaultAudioBitrateKbps
          : current.defaultAudioBitrateKbps,
      defaultVideoPreset:
        body.defaultVideoPreset === 'veryfast' || body.defaultVideoPreset === 'fast' || body.defaultVideoPreset === 'medium'
          ? body.defaultVideoPreset
          : current.defaultVideoPreset,
      maxFileSizeMb: Number.isFinite(Number(body.maxFileSizeMb))
        ? Math.max(10, Math.min(1024, Math.round(Number(body.maxFileSizeMb))))
        : current.maxFileSizeMb,
      dailyUserLimit: Number.isFinite(Number(body.dailyUserLimit))
        ? Math.max(1, Math.min(500, Math.round(Number(body.dailyUserLimit))))
        : current.dailyUserLimit,
      artifactTtlMinutes: Number.isFinite(Number(body.artifactTtlMinutes))
        ? Math.max(5, Math.min(720, Math.round(Number(body.artifactTtlMinutes))))
        : current.artifactTtlMinutes,
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
    };
    downloadManager.writeSettings(updated);
    const persistResult = await writeServerConfigToFirestoreDetailed(
      'downloads',
      updated,
      req.userEmail || req.uid || 'admin',
      req.authToken,
      sbToken
    );
    const ffmpegAvailable = await downloadManager.isFfmpegAvailable();
    res.json({
      ok: true,
      config: { ...updated, ffmpegAvailable },
      persistedDurably: persistResult.ok,
      persistenceWarning: persistResult.ok
        ? undefined
        : DISABLE_FIRESTORE_DB
          ? 'Saved locally; set SUPABASE_SECRET_KEY or sign into Supabase in Admin -> Supabase Sync to sync across restarts.'
          : 'Saved locally; deploy updated firestore.rules to sync across cold starts.',
    });
  }));

  app.get('/api/admin/downloads/stats', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view download statistics.' });
      return;
    }
    const stats = downloadManager.readStats();
    const tempStorage = await downloadManager.getTempStorageUsage();
    const jobs = downloadManager.listJobs(50).map((j) => downloadManager.serializePublicJob(j));
    const ffmpegAvailable = await downloadManager.isFfmpegAvailable();
    res.json({
      ffmpegAvailable,
      stats: {
        totalDownloads: stats.totalDownloads,
        mp3Downloads: stats.mp3Downloads,
        mp4Downloads: stats.mp4Downloads,
        originalDownloads: stats.originalDownloads,
        totalBytesServed: stats.totalBytesServed,
        failedConversions: stats.failedConversions,
        completedConversions: stats.completedConversions,
        updatedAt: stats.updatedAt,
      },
      tempStorage,
      jobs,
      events: downloadManager.readEvents(100),
    });
  }));

  app.post('/api/downloads/log-event', downloadJobRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      eventType?: string;
      mediaId?: string;
      mediaTitle?: string;
      format?: string;
      detail?: string;
    };
    const allowed = new Set([
      'download_started',
      'download_completed',
      'download_failed',
      'popunder_triggered',
      'popunder_blocked',
      'popunder_skipped_cap',
      'popunder_disabled',
    ]);
    if (!body.eventType || !allowed.has(body.eventType)) {
      res.status(400).json({ error: 'Invalid event type.' });
      return;
    }
    const rec = downloadManager.logEvent({
      eventType: body.eventType as Parameters<typeof downloadManager.logEvent>[0]['eventType'],
      mediaId: typeof body.mediaId === 'string' ? body.mediaId.slice(0, 128) : undefined,
      mediaTitle: typeof body.mediaTitle === 'string' ? body.mediaTitle.slice(0, 160) : undefined,
      format: typeof body.format === 'string' ? body.format.slice(0, 24) : undefined,
      detail: typeof body.detail === 'string' ? body.detail.slice(0, 240) : undefined,
      userUid: req.uid,
    });
    res.json({ ok: true, event: rec });
  }));

  app.post('/api/admin/downloads/cleanup', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can clean temporary files.' });
      return;
    }
    const forceAll = Boolean((req.body as { forceAll?: boolean } | undefined)?.forceAll);
    const result = await downloadManager.cleanupExpiredArtifacts(forceAll);
    const tempStorage = await downloadManager.getTempStorageUsage();
    res.json({ ok: true, ...result, tempStorage });
  }));

  const adsterraService = createAdsterraService({
    getApiKey: () => getEffectiveAdsterraConfig().apiKey,
    getPublisherId: () => getEffectiveAdsterraConfig().publisherId,
    getWalletSnapshot: () => {
      const cfg = getEffectiveAdsterraConfig();
      return {
        confirmedBalanceUsd: cfg.confirmedBalanceUsd,
        pendingPaymentsUsd: cfg.pendingPaymentsUsd,
        paidWithdrawalsTotalUsd: cfg.paidWithdrawalsTotalUsd,
        balanceAsOfDate: cfg.balanceAsOfDate,
        updatedAt: cfg.balanceUpdatedAt,
        updatedBy: cfg.balanceUpdatedBy,
      };
    },
  });

  function buildAdsterraConfigSummary(extra?: Record<string, unknown>) {
    const eff = getEffectiveAdsterraConfig();
    return {
      configured: Boolean(eff.apiKey),
      source: eff.source,
      hasStoredToken: eff.hasStoredToken,
      hasEnvFallback: eff.hasEnvFallback,
      maskedToken: eff.apiKey ? maskSecretKey(eff.apiKey) : '',
      publisherId: eff.publisherId,
      updatedAt: eff.updatedAt || '',
      updatedBy: eff.updatedBy || '',
      lastSyncedAt: eff.lastSyncedAt || '',
      confirmedBalanceUsd: eff.confirmedBalanceUsd ?? null,
      pendingPaymentsUsd: eff.pendingPaymentsUsd ?? null,
      paidWithdrawalsTotalUsd: eff.paidWithdrawalsTotalUsd ?? null,
      balanceAsOfDate: eff.balanceAsOfDate || '',
      balanceUpdatedAt: eff.balanceUpdatedAt || '',
      ...(extra || {}),
    };
  }

  app.get('/api/admin/adsterra/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view Adsterra API settings.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    await hydrateAdsterraConfigFromFirestore(req.authToken);
    res.json(buildAdsterraConfigSummary());
  }));

  app.post('/api/admin/adsterra/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update the Adsterra API token.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    await hydrateAdsterraConfigFromFirestore(req.authToken);
    const existing = readStoredAdsterraConfig();
    const body = (req.body || {}) as {
      apiToken?: unknown;
      publisherId?: unknown;
      clearApiToken?: unknown;
      testConnection?: unknown;
      confirmedBalanceUsd?: unknown;
      pendingPaymentsUsd?: unknown;
      paidWithdrawalsTotalUsd?: unknown;
      balanceAsOfDate?: unknown;
      clearBalanceSnapshot?: unknown;
    };

    const clearToken = body.clearApiToken === true;
    let submittedToken = typeof body.apiToken === 'string' ? sanitizeCredentialInput(body.apiToken) : '';
    submittedToken = submittedToken
      .replace(/^(?:ADSTERRA_API_KEY\s*=|x-api-key\s*:|bearer\s+)/i, '')
      .trim()
      .replace(/^["']|["']$/g, '')
      .trim();
    if (submittedToken && (submittedToken.length < 8 || submittedToken.length > 256 || /\s/.test(submittedToken))) {
      res.status(400).json({ error: 'Enter a valid Adsterra Publisher API token (8–256 characters, no spaces).' });
      return;
    }

    const rawPubId = typeof body.publisherId === 'string' ? body.publisherId.trim() : '';
    if (rawPubId && !/^[a-zA-Z0-9_-]{1,32}$/.test(rawPubId)) {
      res.status(400).json({ error: 'Publisher ID must contain only letters, digits, hyphens, or underscores.' });
      return;
    }

    const parseMoneyField = (val: unknown, label: string): number | null | undefined => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 10_000_000) {
        throw new Error(`${label} must be a valid non-negative USD amount.`);
      }
      return Number(num.toFixed(4));
    };

    let nextConfirmedBalance = existing.confirmedBalanceUsd ?? null;
    let nextPendingPayments = existing.pendingPaymentsUsd ?? null;
    let nextPaidWithdrawals = existing.paidWithdrawalsTotalUsd ?? null;
    let nextBalanceAsOfDate = existing.balanceAsOfDate || '';
    let nextBalanceUpdatedAt = existing.balanceUpdatedAt || '';
    let nextBalanceUpdatedBy = existing.balanceUpdatedBy || '';

    const clearBalanceSnapshot = body.clearBalanceSnapshot === true;
    if (clearBalanceSnapshot) {
      nextConfirmedBalance = null;
      nextPendingPayments = null;
      nextPaidWithdrawals = null;
      nextBalanceAsOfDate = '';
      nextBalanceUpdatedAt = new Date().toISOString();
      nextBalanceUpdatedBy = req.userEmail || req.uid || 'admin';
    } else {
      try {
        const parsedBal = parseMoneyField(body.confirmedBalanceUsd, 'Current Adsterra balance');
        const parsedPending = parseMoneyField(body.pendingPaymentsUsd, 'Pending payments');
        const parsedPaid = parseMoneyField(body.paidWithdrawalsTotalUsd, 'Paid withdrawals');
        let walletChanged = false;
        if (parsedBal !== undefined) {
          nextConfirmedBalance = parsedBal;
          walletChanged = true;
        }
        if (parsedPending !== undefined) {
          nextPendingPayments = parsedPending;
          walletChanged = true;
        }
        if (parsedPaid !== undefined) {
          nextPaidWithdrawals = parsedPaid;
          walletChanged = true;
        }
        if (typeof body.balanceAsOfDate === 'string' && body.balanceAsOfDate.trim()) {
          const cleanDate = body.balanceAsOfDate.trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
            res.status(400).json({ error: 'Balance as-of date must use YYYY-MM-DD format.' });
            return;
          }
          nextBalanceAsOfDate = cleanDate;
          walletChanged = true;
        } else if (walletChanged && !nextBalanceAsOfDate) {
          nextBalanceAsOfDate = new Date().toISOString().slice(0, 10);
        }
        if (walletChanged) {
          nextBalanceUpdatedAt = new Date().toISOString();
          nextBalanceUpdatedBy = req.userEmail || req.uid || 'admin';
        }
      } catch (valErr) {
        res.status(400).json({ error: valErr instanceof Error ? valErr.message : 'Invalid USD amount.' });
        return;
      }
    }

    const nextCfg: StoredAdsterraAdminConfig = {
      apiKey: clearToken ? '' : submittedToken || existing.apiKey || '',
      publisherId: rawPubId || existing.publisherId || getEffectiveAdsterraPublisherId(),
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
      lastSyncedAt: existing.lastSyncedAt,
      confirmedBalanceUsd: nextConfirmedBalance,
      pendingPaymentsUsd: nextPendingPayments,
      paidWithdrawalsTotalUsd: nextPaidWithdrawals,
      balanceAsOfDate: nextBalanceAsOfDate || undefined,
      balanceUpdatedAt: nextBalanceUpdatedAt || undefined,
      balanceUpdatedBy: nextBalanceUpdatedBy || undefined,
    };

    writeStoredAdsterraConfig(nextCfg);
    adsterraService.clearCache();

    const persistResult = await writeServerConfigToFirestoreDetailed(
      'adsterra',
      nextCfg,
      req.userEmail || req.uid || 'admin',
      req.authToken
    );

    let testResult: Awaited<ReturnType<typeof adsterraService.testConnection>> | undefined;
    if (!clearToken && body.testConnection !== false && getEffectiveAdsterraConfig().apiKey) {
      testResult = await adsterraService.testConnection();
      if (testResult.connected && testResult.lastSyncedAt) {
        nextCfg.lastSyncedAt = testResult.lastSyncedAt;
        writeStoredAdsterraConfig(nextCfg);
        await writeServerConfigToFirestoreDetailed(
          'adsterra',
          nextCfg,
          req.userEmail || req.uid || 'admin',
          req.authToken
        );
      }
    }

    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: clearToken
        ? 'Removed Adsterra API Token'
        : clearBalanceSnapshot
          ? 'Cleared Adsterra Balance Snapshot'
          : 'Updated Adsterra Config',
      targetType: 'adsterra_config',
      targetId: 'adsterra',
      details: `publisherId=${nextCfg.publisherId}, hasToken=${Boolean(nextCfg.apiKey)}, balance=${nextCfg.confirmedBalanceUsd ?? 'unset'}, durable=${persistResult.ok}`.slice(0, 950),
    });

    res.json(
      buildAdsterraConfigSummary({
        saved: true,
        persistedDurably: persistResult.ok,
        storageBackend: persistResult.backend || 'server_encrypted',
        persistenceWarning: persistResult.ok
          ? undefined
          : 'Saved actively on this server. Set SUPABASE_SECRET_KEY (or ADSTERRA_API_KEY env var) to persist across all serverless restarts automatically.',
        testResult,
      })
    );
  }));

  app.post('/api/admin/adsterra/test', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can test the Adsterra connection.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    await hydrateAdsterraConfigFromFirestore(req.authToken);
    const result = await adsterraService.testConnection();
    if (result.connected && result.lastSyncedAt) {
      const existing = readStoredAdsterraConfig();
      const updated = { ...existing, lastSyncedAt: result.lastSyncedAt };
      writeStoredAdsterraConfig(updated);
      void writeServerConfigToFirestore('adsterra', updated, req.userEmail || req.uid || 'admin', req.authToken);
    }
    res.json(result);
  }));

  app.get('/api/admin/adsterra/stats', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view Adsterra earnings.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    await hydrateAdsterraConfigFromFirestore(req.authToken);
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const rawDomainId = typeof req.query.domainId === 'string' ? Number(req.query.domainId) : NaN;
    const domainId = Number.isFinite(rawDomainId) && rawDomainId > 0 ? Math.trunc(rawDomainId) : null;
    const rawPlacementId = typeof req.query.placementId === 'string' ? Number(req.query.placementId) : NaN;
    const placementId = Number.isFinite(rawPlacementId) && rawPlacementId > 0 ? Math.trunc(rawPlacementId) : null;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const finishDate = typeof req.query.finishDate === 'string' ? req.query.finishDate.trim() : undefined;

    try {
      const stats = await adsterraService.fetchLiveStats({
        forceRefresh,
        domainId,
        placementId,
        startDate,
        finishDate,
      });
      res.json(stats);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Adsterra Publisher API.';
      const effCfg = getEffectiveAdsterraConfig();
      const configured = Boolean(effCfg.apiKey);
      const hasSnap = typeof effCfg.confirmedBalanceUsd === 'number' && Number.isFinite(effCfg.confirmedBalanceUsd);
      const snapBal = hasSnap ? Number(effCfg.confirmedBalanceUsd) : null;
      const snapPending =
        typeof effCfg.pendingPaymentsUsd === 'number' && Number.isFinite(effCfg.pendingPaymentsUsd)
          ? Number(effCfg.pendingPaymentsUsd)
          : null;
      const snapPaid =
        typeof effCfg.paidWithdrawalsTotalUsd === 'number' && Number.isFinite(effCfg.paidWithdrawalsTotalUsd)
          ? Number(effCfg.paidWithdrawalsTotalUsd)
          : null;
      res.status(502).json({
        configured,
        connected: false,
        connectionStatus: configured ? 'failed' : 'not_configured',
        publisherId: effCfg.publisherId,
        currency: 'USD',
        balanceNote: 'Live Adsterra API fetch failed. Check your Adsterra Publisher API token and network connectivity.',
        error: message,
        fetchedAt: new Date().toISOString(),
        selectedDomainId: domainId,
        selectedPlacementId: placementId,
        countrySupported: false,
        dailyBreakdown: [],
        weeklyBreakdown: [],
        countryBreakdown: [],
        availablePlacements: [],
        accountFinancials: {
          balanceSupported: hasSnap,
          paymentHistorySupported: snapPaid !== null,
          portalSnapshotConfigured: hasSnap,
          confirmedBalanceUsd: snapBal,
          balanceAsOfDate: effCfg.balanceAsOfDate || undefined,
          accruedSinceSnapshotUsd: null,
          balanceUpdatedAt: effCfg.balanceUpdatedAt || undefined,
          currentBalance: snapBal,
          pendingPayments: snapPending,
          paidWithdrawalsTotal: snapPaid,
          remainingPayableBalance: snapBal !== null ? Math.max(0, Number((snapBal - (snapPending ?? 0)).toFixed(4))) : null,
          portalUrl: 'https://publishers.adsterra.com/',
          note: hasSnap
            ? `Live Adsterra API connection failed, so live accrued earnings could not be added. Showing your saved portal balance snapshot ($${snapBal!.toFixed(2)} as of ${effCfg.balanceAsOfDate || 'last update'}).`
            : 'Wallet balance and payout history are unavailable when the API connection fails or is not exposed by Publisher API v3.',
        },
        summary: {
          estimatedTotalEarnings: 0,
          lifetimeImpressions: 0,
          lifetimeClicks: 0,
          lifetimeRangeStart: `${new Date().getUTCFullYear() - 4}-01-01`,
          previousYearEarnings: 0,
          last12MonthsEarnings: 0,
          last12MonthsImpressions: 0,
          last12MonthsClicks: 0,
          last12MonthsCpm: 0,
          last12MonthsCtr: 0,
          thisMonthEarnings: 0,
          thisMonthImpressions: 0,
          thisMonthClicks: 0,
          thisMonthCpm: 0,
          thisMonthCtr: 0,
          lastMonthEarnings: 0,
          lastMonthImpressions: 0,
          lastMonthClicks: 0,
          lastMonthCpm: 0,
          lastMonthCtr: 0,
          last7DaysEarnings: 0,
          last7DaysImpressions: 0,
          last7DaysClicks: 0,
          last7DaysCpm: 0,
          last7DaysCtr: 0,
          last30DaysEarnings: 0,
          last30DaysImpressions: 0,
          last30DaysClicks: 0,
          last30DaysCpm: 0,
          last30DaysCtr: 0,
          todayEarnings: 0,
          todayImpressions: 0,
          todayClicks: 0,
          todayCpm: 0,
          todayCtr: 0,
          yesterdayEarnings: 0,
          yesterdayImpressions: 0,
          yesterdayClicks: 0,
          zedvevoDomainEarnings12m: 0,
          zedvevoDomainImpressions12m: 0,
          zedvevoDomainClicks12m: 0,
          zedvevoDomainThisMonthEarnings: 0,
        },
        monthlyBreakdown: [],
        domains: [],
        placements: [],
        availableDomains: [],
      });
    }
  }));

  app.get('/api/downloads/alternatives', safeAsync(async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (!q) {
      res.status(400).json({ ok: false, error: 'Search query parameter q is required.', alternatives: [] });
      return;
    }
    const rawLimit = Number(req.query.limit || 6);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(12, Math.round(rawLimit))) : 6;
    const alternatives = await searchAuthorizedDownloadAlternatives(q, limit);
    logDownloaderEvent('info', {
      provider: 'alternatives',
      status: 200,
      reason: `q="${q}" returned ${alternatives.length} licensed downloadable item(s)`,
    });
    res.json({
      ok: true,
      query: q,
      providersActive: {
        audius: true,
        internetArchive: true,
        jamendo: Boolean((process.env.JAMENDO_CLIENT_ID || '').trim()),
      },
      alternatives,
    });
  }));

  app.get('/api/downloads/resolve-video', safeAsync(async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim().slice(0, 600) : '';
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 160) : '';

    let detectedYoutubeId: string | null = extractYouTubeId(rawUrl);
    if (!detectedYoutubeId && rawId && /^[a-zA-Z0-9_-]{11}$/.test(rawId.replace(/^yt_/, ''))) {
      const stripped = rawId.replace(/^yt_/, '');
      if (rawId.startsWith('yt_')) detectedYoutubeId = stripped;
    }

    let zedKeyOrSlug = rawId.replace(/^yt_/, '').trim();
    let directUploadPath = rawUrl.startsWith('/uploads/') ? rawUrl : '';

    if (!directUploadPath && rawUrl) {
      try {
        const parsed = new URL(rawUrl, 'https://zedvevo.xyz');
        if (parsed.pathname.startsWith('/uploads/')) {
          directUploadPath = parsed.pathname;
        }
        const shareVid = parsed.searchParams.get('shareVideo');
        if (shareVid && !zedKeyOrSlug) {
          zedKeyOrSlug = shareVid;
        }
        const pathMatch = parsed.pathname.match(/^\/(?:share\/)?video\/([^/?#]+)/);
        if (pathMatch && !zedKeyOrSlug) {
          zedKeyOrSlug = decodeURIComponent(pathMatch[1]);
        }
        const urlParam = parsed.searchParams.get('url');
        if (urlParam && !detectedYoutubeId) {
          detectedYoutubeId = extractYouTubeId(urlParam);
        }
      } catch {
        // Ignore malformed relative URL
      }
    }

    let matchedDoc: Record<string, unknown> | null = null;
    if (zedKeyOrSlug) {
      matchedDoc = await readFirestoreDocByKeyOrSlug('videos', zedKeyOrSlug).catch(() => null);
    }

    if (!matchedDoc && (detectedYoutubeId || directUploadPath || zedKeyOrSlug)) {
      const allVideoDocs = await listFirestoreCollectionDocs('videos').catch(() => []);
      matchedDoc =
        allVideoDocs.find((v) => {
          if (detectedYoutubeId && v.youtubeId === detectedYoutubeId) return true;
          if (directUploadPath && (v.allowedDownloadUrl === directUploadPath || v.videoUrl === directUploadPath)) {
            return true;
          }
          if (zedKeyOrSlug && (v.id === zedKeyOrSlug || v.slug === zedKeyOrSlug)) return true;
          return false;
        }) || null;
    }

    const ytId =
      detectedYoutubeId ||
      (typeof matchedDoc?.youtubeId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(matchedDoc.youtubeId)
        ? matchedDoc.youtubeId
        : null);

    // Check legitimate external licensed providers (Audius, Internet Archive) or direct creator-authorized HTTPS media URLs
    const urlProvider = rawUrl ? detectProviderFromUrl(rawUrl) : 'unsupported';
    let externalSource: Awaited<ReturnType<typeof resolveExternalAuthorizedSource>> = null;
    if (!matchedDoc && !ytId && !directUploadPath && rawUrl && /^https:\/\//i.test(rawUrl)) {
      if (urlProvider === 'audius' || urlProvider === 'internet_archive' || urlProvider === 'direct_url' || urlProvider === 'supabase') {
        externalSource = await resolveExternalAuthorizedSource(rawUrl);
        if (externalSource && !externalSource.ok) {
          logDownloaderEvent('warn', {
            provider: externalSource.provider,
            url: rawUrl,
            status: externalSource.httpStatus || 403,
            reason: externalSource.reason || 'External source rejected',
          });
        }
      }
    }

    const downloadPermitted = matchedDoc
      ? matchedDoc.downloadPermitted !== false
      : Boolean(directUploadPath || (externalSource?.ok && externalSource.downloadUrl));

    const candidateUrls = Array.from(
      new Set(
        [
          typeof matchedDoc?.allowedDownloadUrl === 'string' ? matchedDoc.allowedDownloadUrl.trim() : '',
          typeof matchedDoc?.videoUrl === 'string' ? matchedDoc.videoUrl.trim() : '',
          directUploadPath,
          externalSource?.ok && externalSource.downloadUrl ? externalSource.downloadUrl : '',
        ].filter((u) => {
          if (!u) return false;
          if (isAuthorizedZedvevoMediaUrl(u, Boolean((matchedDoc && downloadPermitted) || externalSource?.ok))) {
            return true;
          }
          return false;
        })
      )
    );

    let resolvedFileUrl = '';
    let diskPath: string | null = null;
    if (downloadPermitted) {
      for (const candidate of candidateUrls) {
        const candProvider = detectProviderFromUrl(candidate);
        const found = await ensureUploadFileOnDisk(candidate, {
          allowAuthorizedRemote: Boolean(matchedDoc || externalSource?.ok),
          provider: candProvider,
          mediaId: typeof matchedDoc?.id === 'string' ? matchedDoc.id : undefined,
        });
        if (found) {
          diskPath = found;
          resolvedFileUrl = candidate;
          break;
        }
      }
    }

    let ytMeta: {
      title?: string;
      channelTitle?: string;
      thumbnailUrl?: string;
      duration?: string;
      description?: string;
      viewCount?: number;
      likeCount?: number;
    } | null = null;

    if (ytId && (!matchedDoc || !matchedDoc.title)) {
      const officialToken = await refreshOfficialTokenIfNeeded().catch(() => null);
      const ytApiKey = getEffectiveYouTubeConfig().apiKey || '';
      if (officialToken || ytApiKey) {
        try {
          const lookupUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
          lookupUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
          lookupUrl.searchParams.set('id', ytId);
          if (!officialToken && ytApiKey) lookupUrl.searchParams.set('key', ytApiKey);
          const apiRes = await fetch(lookupUrl.toString(), {
            headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
            signal: AbortSignal.timeout(5_000),
          });
          const apiData = (await apiRes.json().catch(() => null)) as {
            items?: Array<{
              snippet?: {
                title?: string;
                channelTitle?: string;
                description?: string;
                thumbnails?: { maxres?: { url?: string }; high?: { url?: string }; medium?: { url?: string } };
              };
              contentDetails?: { duration?: string };
              statistics?: { viewCount?: string; likeCount?: string };
            }>;
          } | null;
          const item = Array.isArray(apiData?.items) ? apiData.items[0] : null;
          if (apiRes.ok && item) {
            ytMeta = {
              title: item.snippet?.title,
              channelTitle: item.snippet?.channelTitle,
              description: item.snippet?.description,
              thumbnailUrl:
                item.snippet?.thumbnails?.maxres?.url ||
                item.snippet?.thumbnails?.high?.url ||
                item.snippet?.thumbnails?.medium?.url ||
                `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
              duration: formatIsoDuration(item.contentDetails?.duration),
              viewCount: Number(item.statistics?.viewCount || 0) || undefined,
              likeCount: Number(item.statistics?.likeCount || 0) || undefined,
            };
          } else if (!apiRes.ok) {
            logDownloaderEvent('warn', { provider: 'youtube_api', status: apiRes.status, reason: `Metadata lookup failed for ${ytId}` });
          }
        } catch {
          // Fallback to real watch-page + oEmbed resolver below
        }
      }
      if (!ytMeta) {
        const realMeta = await fetchRealYouTubeShareMetadata(ytId).catch(() => null);
        if (realMeta) {
          ytMeta = {
            title: realMeta.title,
            channelTitle: realMeta.channelTitle,
            description: realMeta.description,
            thumbnailUrl: realMeta.thumbnailUrl,
            duration: realMeta.duration,
            viewCount: realMeta.viewCount,
            likeCount: realMeta.likeCount,
          };
        }
      }
    }

    const recognized = Boolean(matchedDoc || ytId || directUploadPath || externalSource);
    if (!recognized) {
      logDownloaderEvent('warn', { provider: urlProvider, url: rawUrl, status: 400, reason: 'Unrecognized media link' });
      res.json({
        ok: false,
        recognized: false,
        authorized: false,
        previewAvailable: false,
        provider: urlProvider,
        authorizationStatus: 'not_supported',
        error: 'Could not recognize a valid YouTube, Zedvevo, Internet Archive, Audius, or direct HTTPS MP3/MP4 link.',
      });
      return;
    }

    const cfg = await hydrateDownloadSettings();
    let probe: Record<string, unknown> | null = null;
    if (diskPath && resolvedFileUrl) {
      const rawProbe = await downloadManager.probeMediaFile(diskPath, cfg);
      probe = {
        ...rawProbe,
        authorized: true,
        resolvedFileUrl,
        settings: {
          mp3Enabled: cfg.mp3Enabled,
          mp4Enabled: cfg.mp4Enabled,
          originalEnabled: cfg.originalEnabled,
          requireAuth: cfg.requireAuth,
        },
      };
    }

    const title =
      (typeof matchedDoc?.title === 'string' && matchedDoc.title) ||
      externalSource?.title ||
      ytMeta?.title ||
      (ytId ? `YouTube Video (${ytId})` : 'Zedvevo Media');
    const artistName =
      (typeof matchedDoc?.artistName === 'string' && matchedDoc.artistName) ||
      (typeof matchedDoc?.channelName === 'string' && matchedDoc.channelName) ||
      externalSource?.artistName ||
      ytMeta?.channelTitle ||
      'Zedvevo Creator';
    const thumbnailUrl =
      (typeof matchedDoc?.thumbnailUrl === 'string' && matchedDoc.thumbnailUrl) ||
      externalSource?.thumbnailUrl ||
      ytMeta?.thumbnailUrl ||
      (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '');
    const duration =
      (typeof matchedDoc?.duration === 'string' && matchedDoc.duration) ||
      externalSource?.duration ||
      ytMeta?.duration ||
      (typeof probe?.durationFormatted === 'string' ? probe.durationFormatted : '') ||
      '';

    const authorized = Boolean(diskPath && resolvedFileUrl && downloadPermitted);
    const previewAvailable = Boolean(ytId || diskPath || (matchedDoc && matchedDoc.videoUrl) || externalSource?.downloadUrl);
    const provider: string = authorized
      ? externalSource?.provider || detectProviderFromUrl(resolvedFileUrl)
      : ytId
        ? 'youtube'
        : externalSource?.provider || urlProvider;

    const authorizationStatus = authorized
      ? externalSource?.authorizationStatus || (provider === 'zedvevo' || provider === 'supabase' ? 'authorized_zedvevo' : 'authorized_direct')
      : matchedDoc && matchedDoc.downloadPermitted === false
        ? 'disabled_by_creator'
        : externalSource && !externalSource.ok
          ? externalSource.authorizationStatus
          : ytId
            ? 'preview_only'
            : candidateUrls.length > 0 && !diskPath
              ? 'missing_source'
              : 'not_supported';

    const canonicalUrl = ytId
      ? `https://www.youtube.com/watch?v=${ytId}`
      : externalSource?.sourcePageUrl || resolvedFileUrl || rawUrl;

    let reason = '';
    if (!authorized) {
      if (externalSource && !externalSource.ok && externalSource.reason) {
        reason = externalSource.reason;
      } else if (matchedDoc && matchedDoc.downloadPermitted === false) {
        reason = 'Downloads have been disabled by the rights holder for this video.';
      } else if (ytId && !resolvedFileUrl) {
        reason =
          'Preview & streaming are available. YouTube does not permit direct third-party file extraction here. Choose an authorized alternative below, or paste a creator-authorized MP3/MP4, Audius, or Internet Archive link.';
      } else if (candidateUrls.length > 0 && !diskPath) {
        reason = 'The authorized media source file could not be retrieved from storage.';
      } else {
        reason = 'No authorized downloadable source file is attached to this item yet.';
      }
      logDownloaderEvent('info', {
        provider,
        url: rawUrl || canonicalUrl,
        status: authorizationStatus,
        reason,
      });
    }

    // Fetch real, legitimate downloadable alternatives when a video is preview-only
    let alternatives: Awaited<ReturnType<typeof searchAuthorizedDownloadAlternatives>> = [];
    if (!authorized && (ytId || title)) {
      const searchSeed =
        ytMeta?.title || (typeof matchedDoc?.title === 'string' ? matchedDoc.title : '') || '';
      if (searchSeed && !searchSeed.startsWith('YouTube Video (')) {
        alternatives = await searchAuthorizedDownloadAlternatives(searchSeed, 5).catch(() => []);
      }
    }

    res.json({
      ok: true,
      recognized: true,
      authorized,
      previewAvailable,
      provider,
      authorizationStatus,
      license: externalSource?.license || (authorized && (provider === 'zedvevo' || provider === 'supabase') ? 'Creator-authorized Zedvevo release' : undefined),
      reason: reason || undefined,
      canonicalUrl,
      alternatives,
      video: {
        id: (typeof matchedDoc?.id === 'string' && matchedDoc.id) || (ytId ? `yt_${ytId}` : rawId || `${provider}_media`),
        slug: typeof matchedDoc?.slug === 'string' ? matchedDoc.slug : undefined,
        title,
        artistName,
        thumbnailUrl,
        duration,
        description:
          (typeof matchedDoc?.description === 'string' && matchedDoc.description) ||
          externalSource?.description ||
          ytMeta?.description ||
          '',
        youtubeId: ytId || undefined,
        viewCount: ytMeta?.viewCount ?? (typeof matchedDoc?.views === 'number' ? matchedDoc.views : undefined),
        sourceType: diskPath ? 'device' : 'youtube',
        videoUrl:
          (typeof matchedDoc?.videoUrl === 'string' && matchedDoc.videoUrl) ||
          resolvedFileUrl ||
          undefined,
        resolvedFileUrl: resolvedFileUrl || undefined,
        downloadPermitted,
      },
      probe,
    });
  }));

  app.get('/api/downloads/probe', safeAsync(async (req: Request, res: Response) => {
    let fileUrl = typeof req.query.file === 'string' ? req.query.file.trim() : '';
    const mediaType = req.query.type === 'video' ? 'video' : 'song';
    const mediaId = typeof req.query.mediaId === 'string' ? req.query.mediaId.trim() : '';

    let fsDoc: Record<string, unknown> | null = null;
    if (mediaId) {
      const col = mediaType === 'video' ? 'videos' : 'musicTracks';
      fsDoc = await readFirestoreDocByKeyOrSlug(col, mediaId).catch(() => null);
      if (fsDoc && fsDoc.downloadPermitted === false) {
        res.json({
          ok: false,
          authorized: false,
          error: 'Downloads have been disabled by the rights holder for this release.',
          qualities: [],
        });
        return;
      }
    }

    const fileProvider = detectProviderFromUrl(fileUrl);
    const allowRemoteAuthorized = Boolean(
      (fsDoc && fsDoc.downloadPermitted !== false) ||
        fileProvider === 'audius' ||
        fileProvider === 'internet_archive' ||
        fileProvider === 'jamendo' ||
        fileProvider === 'supabase' ||
        (fileProvider === 'direct_url' && hasDirectMediaExtension(fileUrl))
    );
    if (fsDoc && !isAuthorizedZedvevoMediaUrl(fileUrl, allowRemoteAuthorized)) {
      const candidates =
        mediaType === 'video'
          ? [fsDoc.allowedDownloadUrl, fsDoc.videoUrl]
          : [fsDoc.originalAudioUrl, fsDoc.audioUrl, fsDoc.brandedAudioUrl];
      for (const c of candidates) {
        if (typeof c === 'string' && isAuthorizedZedvevoMediaUrl(c.trim(), true)) {
          fileUrl = c.trim();
          break;
        }
      }
    }

    if (!fileUrl || !isAuthorizedZedvevoMediaUrl(fileUrl, allowRemoteAuthorized)) {
      logDownloaderEvent('warn', { provider: fileProvider, url: fileUrl, status: 403, reason: 'Probe rejected unauthorized source', mediaId });
      res.status(403).json({
        ok: false,
        authorized: false,
        provider: fileProvider,
        authorizationStatus: fileProvider === 'youtube' ? 'preview_only' : 'not_supported',
        error:
          fileProvider === 'youtube'
            ? 'Streaming available — YouTube videos are preview-only. Use an authorized Zedvevo upload, Audius/Internet Archive track, or direct creator-authorized MP3/MP4 URL.'
            : 'Download is only authorized for Zedvevo uploads, licensed media providers (Audius/Internet Archive), or direct creator-authorized HTTPS MP3/MP4 files.',
        qualities: [],
      });
      return;
    }

    let resolvedFileUrl = fileUrl;
    let diskPath = await ensureUploadFileOnDisk(resolvedFileUrl, {
      allowAuthorizedRemote: allowRemoteAuthorized,
      provider: detectProviderFromUrl(resolvedFileUrl),
      mediaId,
    });
    if (!diskPath && fsDoc) {
      const altUrls =
        mediaType === 'song'
          ? [fsDoc.originalAudioUrl, fsDoc.audioUrl, fsDoc.brandedAudioUrl]
          : [fsDoc.allowedDownloadUrl, fsDoc.videoUrl];
      for (const alt of altUrls) {
        if (
          typeof alt === 'string' &&
          alt.trim() !== resolvedFileUrl &&
          isAuthorizedZedvevoMediaUrl(alt.trim(), allowRemoteAuthorized)
        ) {
          const found = await ensureUploadFileOnDisk(alt.trim(), {
            allowAuthorizedRemote: allowRemoteAuthorized,
            provider: detectProviderFromUrl(alt.trim()),
            mediaId,
          });
          if (found) {
            diskPath = found;
            resolvedFileUrl = alt.trim();
            break;
          }
        }
      }
    }
    if (!diskPath) {
      logDownloaderEvent('warn', { provider: detectProviderFromUrl(resolvedFileUrl), url: resolvedFileUrl, status: 404, reason: 'Source media missing or rejected upstream', mediaId });
      res.status(404).json({
        ok: false,
        authorized: false,
        missingFile: true,
        error: 'The source media file could not be fetched from storage or the upstream provider.',
        qualities: [],
      });
      return;
    }

    const cfg = await hydrateDownloadSettings();
    const probe = await downloadManager.probeMediaFile(diskPath, cfg);
    res.json({
      ...probe,
      authorized: true,
      resolvedFileUrl,
      settings: {
        mp3Enabled: cfg.mp3Enabled,
        mp4Enabled: cfg.mp4Enabled,
        originalEnabled: cfg.originalEnabled,
        requireAuth: cfg.requireAuth,
      },
    });
  }));

  app.post('/api/downloads/jobs', downloadJobRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as {
      mediaId?: string;
      mediaType?: 'song' | 'video';
      title?: string;
      artistName?: string;
      albumArtist?: string;
      fileUrl?: string;
      coverUrl?: string;
      jingleUrl?: string;
      album?: string;
      genre?: string;
      year?: string;
      releaseDate?: string;
      format?: DownloadFormatOption;
      qualityId?: string;
      bitrateKbps?: number;
      height?: number;
    };

    const cfg = await hydrateDownloadSettings();
    const authHeader = req.headers.authorization || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch) {
      try {
        const decoded = await verifyFirebaseIdToken(bearerMatch[1]);
        if (decoded?.uid) {
          req.uid = decoded.uid;
          req.userEmail = decoded.email;
        }
      } catch {
        // Anonymous download allowed if requireAuth is false
      }
    }
    if (cfg.requireAuth && !req.uid) {
      res.status(401).json({ error: 'Please sign in to download media files.' });
      return;
    }

    const requestedFormat: DownloadFormatOption =
      body.format === 'mp4' || body.format === 'original' ? body.format : 'mp3';
    if (requestedFormat === 'mp3' && !cfg.mp3Enabled) {
      res.status(403).json({ error: 'MP3 downloads are currently disabled by the administrator.' });
      return;
    }
    if (requestedFormat === 'mp4' && !cfg.mp4Enabled) {
      res.status(403).json({ error: 'MP4 downloads are currently disabled by the administrator.' });
      return;
    }
    if (requestedFormat === 'original' && !cfg.originalEnabled) {
      res.status(403).json({ error: 'Original-quality downloads are currently disabled by the administrator.' });
      return;
    }

    const mediaType: 'song' | 'video' = body.mediaType === 'video' ? 'video' : 'song';
    const mediaId = typeof body.mediaId === 'string' ? body.mediaId.trim().slice(0, 128) : '';
    let fsDocForJob: Record<string, unknown> | null = null;
    if (mediaId) {
      const col = mediaType === 'video' ? 'videos' : 'musicTracks';
      fsDocForJob = await readFirestoreDocByKeyOrSlug(col, mediaId).catch(() => null);
      if (fsDocForJob && fsDocForJob.downloadPermitted === false) {
        res.status(403).json({ error: 'Downloads are disabled for this release by the rights holder.' });
        return;
      }
    }

    let fileUrl = typeof body.fileUrl === 'string' ? body.fileUrl.trim() : '';
    const jobUrlProvider = detectProviderFromUrl(fileUrl);
    const allowRemoteAuthorized = Boolean(
      (fsDocForJob && fsDocForJob.downloadPermitted !== false) ||
        jobUrlProvider === 'audius' ||
        jobUrlProvider === 'internet_archive' ||
        jobUrlProvider === 'jamendo' ||
        jobUrlProvider === 'supabase' ||
        (jobUrlProvider === 'direct_url' && hasDirectMediaExtension(fileUrl))
    );
    if ((!fileUrl || !isAuthorizedZedvevoMediaUrl(fileUrl, allowRemoteAuthorized)) && fsDocForJob) {
      const docCandidates =
        mediaType === 'video'
          ? [fsDocForJob.allowedDownloadUrl, fsDocForJob.videoUrl]
          : [fsDocForJob.originalAudioUrl, fsDocForJob.audioUrl, fsDocForJob.brandedAudioUrl];
      for (const c of docCandidates) {
        if (typeof c === 'string' && isAuthorizedZedvevoMediaUrl(c.trim(), true)) {
          fileUrl = c.trim();
          break;
        }
      }
    }

    if (!fileUrl || !isAuthorizedZedvevoMediaUrl(fileUrl, allowRemoteAuthorized)) {
      const rejectProvider = detectProviderFromUrl(fileUrl);
      logDownloaderEvent('warn', { provider: rejectProvider, url: fileUrl, status: 403, reason: 'Job rejected unauthorized source URL', mediaId });
      res.status(403).json({
        error:
          rejectProvider === 'youtube'
            ? 'Direct YouTube extraction is not permitted. Please select an authorized alternative or creator-hosted MP3/MP4 URL.'
            : 'Only authorized Zedvevo uploads, licensed media providers (Audius / Internet Archive), or direct creator-authorized HTTPS MP3/MP4 URLs can be downloaded.',
      });
      return;
    }

    const userKey = req.uid || `ip:${req.ip || 'anon'}`;
    const limitCheck = downloadManager.checkAndRecordDailyLimit(userKey, cfg.dailyUserLimit);
    if (!limitCheck.allowed) {
      res.status(429).json({
        error: `Daily download limit reached (${cfg.dailyUserLimit} per day). Please try again tomorrow.`,
      });
      return;
    }

    let resolvedJobFileUrl = fileUrl;
    let sourceFilePath = await ensureUploadFileOnDisk(resolvedJobFileUrl, {
      allowAuthorizedRemote: allowRemoteAuthorized,
      provider: detectProviderFromUrl(resolvedJobFileUrl),
      mediaId,
    });
    if (!sourceFilePath && fsDocForJob) {
      const altUrls =
        mediaType === 'song'
          ? [fsDocForJob.originalAudioUrl, fsDocForJob.audioUrl, fsDocForJob.brandedAudioUrl]
          : [fsDocForJob.allowedDownloadUrl, fsDocForJob.videoUrl];
      for (const alt of altUrls) {
        if (
          typeof alt === 'string' &&
          alt.trim() !== resolvedJobFileUrl &&
          isAuthorizedZedvevoMediaUrl(alt.trim(), allowRemoteAuthorized)
        ) {
          const found = await ensureUploadFileOnDisk(alt.trim(), {
            allowAuthorizedRemote: allowRemoteAuthorized,
            provider: detectProviderFromUrl(alt.trim()),
            mediaId,
          });
          if (found) {
            sourceFilePath = found;
            resolvedJobFileUrl = alt.trim();
            break;
          }
        }
      }
    }
    if (!sourceFilePath) {
      logDownloaderEvent('warn', { provider: detectProviderFromUrl(resolvedJobFileUrl), url: resolvedJobFileUrl, status: 404, reason: 'Job source file unavailable', mediaId });
      res.status(404).json({ error: 'Source file could not be downloaded from storage or the authorized provider.' });
      return;
    }

    let jinglePath: string | null = null;
    let jingleVolume = 0.92;
    let jinglePosition: 'beginning' | 'end' | 'both' = 'beginning';
    const resolvedBase = path.basename(resolvedJobFileUrl);
    const alreadyHasJingle =
      Boolean((body as { alreadyHasJingle?: boolean }).alreadyHasJingle) ||
      /^branded_/i.test(resolvedBase) ||
      /[-_]branded\b/i.test(resolvedBase);
    if (mediaType === 'song' && requestedFormat === 'mp3' && !alreadyHasJingle) {
      const jingleCfg = await getHydratedJingleConfig();
      jingleVolume = Number.isFinite(jingleCfg.volume) ? jingleCfg.volume : 0.92;
      jinglePosition = jingleCfg.position === 'end' || jingleCfg.position === 'both' ? jingleCfg.position : 'beginning';
      const assigned = pickAssignedJingle(jingleCfg, body.jingleUrl);
      if (assigned?.url) {
        jinglePath = await ensureUploadFileOnDisk(assigned.url);
      }
    }
    const resolveCoverPathForJob = async (rawCover: unknown): Promise<string | null> => {
      const candidate = typeof rawCover === 'string' ? rawCover.trim() : '';
      if (!candidate) return null;
      if (candidate.startsWith('/uploads/')) {
        return ensureUploadFileOnDisk(candidate);
      }
      if (candidate.startsWith('/assets/')) {
        const assetRel = candidate.replace(/^\/+/, '');
        const publicFile = path.resolve(process.cwd(), 'public', assetRel);
        if (publicFile.startsWith(path.resolve(process.cwd(), 'public') + path.sep) && fs.existsSync(publicFile)) {
          return publicFile;
        }
        return null;
      }
      if (candidate.startsWith('data:image/')) {
        const m = candidate.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (!m) return null;
        try {
          const ext = m[1].toLowerCase() === 'png' ? '.png' : m[1].toLowerCase() === 'webp' ? '.webp' : '.jpg';
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length < 32 || buf.length > 5 * 1024 * 1024) return null;
          const tmpCover = path.join(os.tmpdir(), `zv-cover-${crypto.randomBytes(6).toString('hex')}${ext}`);
          await fs.promises.writeFile(tmpCover, buf);
          return tmpCover;
        } catch {
          return null;
        }
      }
      if (/^https?:\/\//i.test(candidate)) {
        try {
          const parsed = new URL(candidate);
          const host = parsed.hostname.toLowerCase();
          if (
            host === 'localhost' ||
            host.endsWith('.local') ||
            /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
            host === '::1'
          ) {
            return null;
          }
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5_000);
          try {
            const resp = await fetch(parsed.toString(), { signal: controller.signal });
            if (!resp.ok) return null;
            const ct = (resp.headers.get('content-type') || '').toLowerCase();
            if (!ct.startsWith('image/')) return null;
            const arr = new Uint8Array(await resp.arrayBuffer());
            if (arr.byteLength < 32 || arr.byteLength > 5 * 1024 * 1024) return null;
            const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : '.jpg';
            const tmpCover = path.join(os.tmpdir(), `zv-cover-${crypto.randomBytes(6).toString('hex')}${ext}`);
            await fs.promises.writeFile(tmpCover, Buffer.from(arr));
            return tmpCover;
          } finally {
            clearTimeout(timer);
          }
        } catch {
          return null;
        }
      }
      return null;
    };

    const coverCandidate =
      body.coverUrl ||
      (fsDocForJob ? fsDocForJob.coverUrl || fsDocForJob.thumbnailUrl : '') ||
      '';
    const coverPath = await resolveCoverPathForJob(coverCandidate);

    const resolvedArtistName = String(
      body.artistName ||
        (fsDocForJob ? fsDocForJob.artistName || fsDocForJob.artist : '') ||
        'Zedvevo Artist'
    ).slice(0, 120);
    const resolvedTitle = String(
      body.title || (fsDocForJob ? fsDocForJob.title : '') || 'Zedvevo Media'
    ).slice(0, 160);
    const resolvedAlbum = String(
      (typeof body.album === 'string' && body.album.trim()) ||
        (fsDocForJob && typeof fsDocForJob.album === 'string' && fsDocForJob.album.trim()) ||
        (fsDocForJob && typeof fsDocForJob.albumTitle === 'string' && fsDocForJob.albumTitle.trim()) ||
        'Zedvevo Release'
    ).slice(0, 120);
    const resolvedGenre = String(
      (typeof body.genre === 'string' && body.genre.trim()) ||
        (fsDocForJob && typeof fsDocForJob.genre === 'string' && fsDocForJob.genre.trim()) ||
        ''
    ).slice(0, 64);
    const rawYearSource = String(
      (typeof body.year === 'string' && body.year) ||
        (typeof body.releaseDate === 'string' && body.releaseDate) ||
        (fsDocForJob && (fsDocForJob.releaseDate || fsDocForJob.year || fsDocForJob.createdAt)) ||
        ''
    );
    const resolvedYear = rawYearSource.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/)?.[1] || String(new Date().getFullYear());
    const resolvedAlbumArtist = String(
      (typeof body.albumArtist === 'string' && body.albumArtist.trim()) || resolvedArtistName
    ).slice(0, 120);

    const targetBitrateKbps =
      body.bitrateKbps === 128 || body.bitrateKbps === 192 || body.bitrateKbps === 320
        ? body.bitrateKbps
        : cfg.defaultAudioBitrateKbps;
    const targetHeight =
      typeof body.height === 'number' && Number.isFinite(body.height) && body.height >= 240 && body.height <= 1080
        ? Math.round(body.height)
        : undefined;

    const qualityLabel =
      requestedFormat === 'original'
        ? 'Original Quality'
        : requestedFormat === 'mp3'
          ? `MP3 ${targetBitrateKbps} kbps`
          : targetHeight
            ? `MP4 ${targetHeight}p`
            : 'MP4 HD';

    const job = downloadManager.createJob({
      mediaId: mediaId || path.basename(sourceFilePath),
      mediaType,
      title: resolvedTitle,
      artistName: resolvedArtistName,
      albumArtist: resolvedAlbumArtist,
      sourceFilePath,
      sourceUrl: resolvedJobFileUrl,
      coverPath,
      jinglePath,
      jingleVolume,
      jinglePosition,
      alreadyHasJingle,
      album: resolvedAlbum,
      genre: resolvedGenre || undefined,
      year: resolvedYear,
      copyright: 'Zedvevo',
      format: requestedFormat,
      qualityId: String(body.qualityId || `${requestedFormat}_${targetBitrateKbps || targetHeight || 'src'}`).slice(0, 48),
      qualityLabel,
      targetBitrateKbps,
      targetHeight,
      requestedByUid: req.uid,
      requestedByIp: req.ip,
    });

    downloadManager.logEvent({
      eventType: 'download_started',
      mediaId: job.mediaId,
      mediaTitle: job.title,
      format: requestedFormat,
      detail: `${qualityLabel}${alreadyHasJingle ? ' (pre-mixed)' : jinglePath ? ' (mixing jingle)' : ''}`,
      userUid: req.uid,
    });

    res.status(202).json({ ok: true, job: downloadManager.serializePublicJob(job) });
  }));

  app.get('/api/downloads/jobs/:jobId', safeAsync(async (req: Request, res: Response) => {
    const job = downloadManager.getJob(String(req.params.jobId || ''));
    if (!job) {
      res.status(404).json({ error: 'Download job not found.' });
      return;
    }
    res.json({ ok: true, job: downloadManager.serializePublicJob(job) });
  }));

  app.post('/api/downloads/jobs/:jobId/retry', downloadJobRateLimiter, safeAsync(async (req: Request, res: Response) => {
    const job = downloadManager.retryJob(String(req.params.jobId || ''));
    if (!job) {
      res.status(404).json({ error: 'Download job not found.' });
      return;
    }
    res.status(202).json({ ok: true, job: downloadManager.serializePublicJob(job) });
  }));

  app.get('/api/downloads/stream/:jobId', safeAsync(async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const check = downloadManager.verifyDownloadToken(jobId, token);
    if (!check.ok) {
      res.status(403).json({ error: check.error || 'Download link expired or unauthorized.' });
      return;
    }
    const job = downloadManager.getJob(jobId);
    if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
      res.status(404).json({ error: 'Converted file is no longer available. Please start a new download.' });
      return;
    }
    const stat = await fs.promises.stat(job.outputPath);
    if (stat.size <= 0) {
      res.status(500).json({ error: 'Generated download file is empty. Please retry conversion.' });
      return;
    }
    const filename = job.outputFilename || `zedvevo-download.${job.format === 'mp4' ? 'mp4' : 'mp3'}`;
    const safeAsciiName = filename.replace(/["\r\n]/g, '');
    const mime = job.outputMimeType || (job.format === 'mp4' ? 'video/mp4' : 'audio/mpeg');

    job.downloadCount += 1;
    job.updatedAt = new Date().toISOString();
    downloadManager.incrementDownloadStat({
      userKey: job.requestedByUid || `ip:${job.requestedByIp || req.ip || 'anon'}`,
      format: job.format,
      bytesServed: stat.size,
    });
    downloadManager.persistJobsToDisk();

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(safeAsciiName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(job.outputPath);
  }));

  // --- Official Meta Facebook Graph API v21.0 ---
  app.get('/api/meta/public-config', safeAsync(async (_req: Request, res: Response) => {
    await hydrateMetaConfig();
    res.json(metaManager.toPublicResponse());
  }));

  app.get('/api/admin/meta/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view Meta integration settings.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    const cfg = await hydrateMetaConfig(req.authToken, sbToken);
    res.json(metaManager.toAdminResponse(cfg));
  }));

  app.post('/api/admin/meta/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can configure Meta integration.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await hydrateMetaConfig(req.authToken, sbToken);
    const existing = metaManager.readStoredConfig();
    const body = (req.body || {}) as Partial<StoredMetaConfig> & {
      clearAppSecret?: boolean;
      clearPageAccessToken?: boolean;
      clearUserAccessToken?: boolean;
      clearWebhookVerifyToken?: boolean;
    };

    const next: StoredMetaConfig = {
      ...existing,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled !== false,
      appId: typeof body.appId === 'string' ? sanitizeCredentialInput(body.appId).slice(0, 64) : existing.appId,
      appSecret: body.clearAppSecret
        ? ''
        : typeof body.appSecret === 'string' && body.appSecret.trim()
          ? sanitizeCredentialInput(body.appSecret).slice(0, 256)
          : existing.appSecret,
      pageId: typeof body.pageId === 'string' ? sanitizeCredentialInput(body.pageId).slice(0, 64) : existing.pageId,
      pageName: typeof body.pageName === 'string' ? body.pageName.trim().slice(0, 120) : existing.pageName,
      pageUrl: typeof body.pageUrl === 'string' ? body.pageUrl.trim().slice(0, 256) : existing.pageUrl,
      pageAccessToken: body.clearPageAccessToken
        ? ''
        : typeof body.pageAccessToken === 'string' && body.pageAccessToken.trim()
          ? sanitizeCredentialInput(body.pageAccessToken).slice(0, 1024)
          : existing.pageAccessToken,
      userAccessToken: body.clearUserAccessToken
        ? ''
        : typeof body.userAccessToken === 'string' && body.userAccessToken.trim()
          ? sanitizeCredentialInput(body.userAccessToken).slice(0, 1024)
          : existing.userAccessToken,
      webhookVerifyToken: body.clearWebhookVerifyToken
        ? ''
        : typeof body.webhookVerifyToken === 'string' && body.webhookVerifyToken.trim()
          ? sanitizeCredentialInput(body.webhookVerifyToken).slice(0, 256)
          : existing.webhookVerifyToken,
      sharingEnabled: typeof body.sharingEnabled === 'boolean' ? body.sharingEnabled : existing.sharingEnabled !== false,
      reelsEnabled: typeof body.reelsEnabled === 'boolean' ? body.reelsEnabled : Boolean(existing.reelsEnabled),
      storiesEnabled: typeof body.storiesEnabled === 'boolean' ? body.storiesEnabled : existing.storiesEnabled !== false,
      autoPromptPublish: typeof body.autoPromptPublish === 'boolean' ? body.autoPromptPublish : existing.autoPromptPublish !== false,
      autoPublishSongs: typeof body.autoPublishSongs === 'boolean' ? body.autoPublishSongs : Boolean(existing.autoPublishSongs),
      autoPublishVideos: typeof body.autoPublishVideos === 'boolean' ? body.autoPublishVideos : Boolean(existing.autoPublishVideos),
      defaultCaptionTemplate:
        typeof body.defaultCaptionTemplate === 'string'
          ? body.defaultCaptionTemplate.trim().slice(0, 500)
          : existing.defaultCaptionTemplate,
      permissions: Array.isArray(body.permissions)
        ? body.permissions.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 20)
        : existing.permissions,
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
    };

    metaManager.writeStoredConfig(next);
    const persistResult = await writeServerConfigToFirestoreDetailed(
      'meta',
      next,
      req.userEmail || req.uid || 'admin',
      req.authToken,
      sbToken
    );
    const effective = metaManager.getEffectiveConfig();
    res.json({
      ok: true,
      config: metaManager.toAdminResponse(effective),
      persistedDurably: persistResult.ok,
      persistenceWarning: persistResult.ok
        ? undefined
        : DISABLE_FIRESTORE_DB
          ? 'Saved locally; set SUPABASE_SECRET_KEY or sign into Supabase in Admin -> Supabase Sync for encrypted persistence across restarts.'
          : 'Saved locally; deploy updated firestore.rules for encrypted Firestore persistence across cold starts.',
    });
  }));

  app.post('/api/admin/meta/test', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can test Meta connection.' });
      return;
    }
    const cfg = await hydrateMetaConfig(req.authToken);
    const result = await metaManager.testConnection(cfg);
    const stored = metaManager.readStoredConfig();
    const updated: StoredMetaConfig = {
      ...stored,
      pageName: result.pageName || stored.pageName,
      pageUrl: result.pageUrl || stored.pageUrl,
      tokenExpiresAt: result.tokenExpiresAt || stored.tokenExpiresAt,
      permissions: result.scopes && result.scopes.length > 0 ? result.scopes : stored.permissions,
      lastTestedAt: new Date().toISOString(),
      lastTestStatus: result.ok ? 'connected' : 'error',
      lastTestMessage: result.message.slice(0, 320),
    };
    metaManager.writeStoredConfig(updated);
    await writeServerConfigToFirestore('meta', updated, req.userEmail || req.uid || 'admin', req.authToken).catch(() => false);
    res.status(result.ok ? 200 : 400).json({
      ...result,
      config: metaManager.toAdminResponse(metaManager.getEffectiveConfig()),
    });
  }));

  app.post('/api/admin/meta/publish', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can publish to the Facebook Page.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    const body = (req.body || {}) as {
      mediaId?: string;
      mediaType?: 'song' | 'video';
      postType?: 'feed' | 'photo' | 'video';
      title?: string;
      artistName?: string;
      caption?: string;
      linkUrl?: string;
      imageUrl?: string;
      videoUrl?: string;
    };
    if (!body.title || !body.caption || !body.linkUrl) {
      res.status(400).json({ error: 'Title, caption, and Zedvevo link URL are required.' });
      return;
    }
    const result = await metaManager.publishToPage({
      mediaId: String(body.mediaId || 'manual').slice(0, 128),
      mediaType: body.mediaType === 'video' ? 'video' : 'song',
      postType: body.postType === 'photo' || body.postType === 'video' ? body.postType : 'feed',
      title: String(body.title),
      artistName: String(body.artistName || 'Zedvevo Artist'),
      caption: String(body.caption),
      linkUrl: String(body.linkUrl),
      imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
      videoUrl: typeof body.videoUrl === 'string' ? body.videoUrl : undefined,
      publishedBy: req.userEmail || req.uid || 'admin',
    });
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.post('/api/admin/meta/schedule', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can schedule Facebook Page posts.' });
      return;
    }
    const body = (req.body || {}) as {
      mediaId?: string;
      mediaType?: 'song' | 'video';
      postType?: 'feed' | 'photo' | 'video';
      title?: string;
      artistName?: string;
      caption?: string;
      linkUrl?: string;
      imageUrl?: string;
      videoUrl?: string;
      scheduledFor?: string;
    };
    const schedMs = body.scheduledFor ? Date.parse(body.scheduledFor) : NaN;
    if (!body.title || !body.caption || !body.linkUrl || !Number.isFinite(schedMs)) {
      res.status(400).json({ error: 'Title, caption, Zedvevo link, and a valid future schedule time are required.' });
      return;
    }
    const record = metaManager.schedulePost({
      mediaId: String(body.mediaId || 'scheduled').slice(0, 128),
      mediaType: body.mediaType === 'video' ? 'video' : 'song',
      postType: body.postType === 'photo' || body.postType === 'video' ? body.postType : 'feed',
      title: String(body.title),
      artistName: String(body.artistName || 'Zedvevo Artist'),
      caption: String(body.caption),
      linkUrl: String(body.linkUrl),
      imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
      videoUrl: typeof body.videoUrl === 'string' ? body.videoUrl : undefined,
      scheduledFor: new Date(schedMs).toISOString(),
      publishedBy: req.userEmail || req.uid || 'admin',
    });
    res.status(201).json({ ok: true, record, message: 'Facebook Page post scheduled.' });
  }));

  app.post('/api/meta/auto-publish', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const cfg = await hydrateMetaConfig();
    const body = (req.body || {}) as {
      mediaId?: string;
      mediaType?: 'song' | 'video';
      title?: string;
      artistName?: string;
      linkUrl?: string;
      imageUrl?: string;
      videoUrl?: string;
    };
    const mediaType: 'song' | 'video' = body.mediaType === 'video' ? 'video' : 'song';
    const enabledForType = mediaType === 'video' ? Boolean(cfg.autoPublishVideos) : Boolean(cfg.autoPublishSongs);
    if (!cfg.enabled || !enabledForType || !cfg.pageId || !cfg.pageAccessToken) {
      res.json({ ok: false, skipped: true, message: 'Automatic Facebook publishing is disabled or not connected.' });
      return;
    }
    if (!body.title || !body.linkUrl) {
      res.status(400).json({ error: 'Title and public Zedvevo link are required.' });
      return;
    }
    const artistName = String(body.artistName || 'Zedvevo Artist').slice(0, 120);
    const title = String(body.title).slice(0, 180);
    const template =
      cfg.defaultCaptionTemplate || 'New release on Zedvevo! {title} by {artist}. Stream now:';
    const caption = template.replace(/\{title\}/gi, title).replace(/\{artist\}/gi, artistName);
    const postType: 'feed' | 'photo' | 'video' =
      mediaType === 'video' && body.videoUrl && /^https?:\/\//i.test(body.videoUrl)
        ? 'video'
        : body.imageUrl && /^https?:\/\//i.test(body.imageUrl)
          ? 'photo'
          : 'feed';

    const result = await metaManager.publishToPage({
      mediaId: String(body.mediaId || 'auto').slice(0, 128),
      mediaType,
      postType,
      title,
      artistName,
      caption,
      linkUrl: String(body.linkUrl),
      imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
      videoUrl: typeof body.videoUrl === 'string' ? body.videoUrl : undefined,
      publishedBy: req.userEmail || req.uid || 'auto-publish',
      source: 'auto',
    });
    res.status(result.ok ? 200 : 202).json(result);
  }));

  app.get('/api/admin/meta/history', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view Meta publishing history.' });
      return;
    }
    res.json({ ok: true, history: metaManager.readHistory() });
  }));

  app.post('/api/admin/meta/history/:id/retry', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can retry Meta publishing.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    const id = String(req.params.id || '');
    const existing = metaManager.readHistory().find((item) => item.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Publishing history entry not found.' });
      return;
    }
    const result = await metaManager.publishToPage({
      mediaId: existing.mediaId,
      mediaType: existing.mediaType,
      postType: existing.postType,
      title: existing.title,
      artistName: existing.artistName,
      caption: existing.caption,
      linkUrl: existing.linkUrl,
      imageUrl: existing.imageUrl,
      videoUrl: existing.videoUrl,
      publishedBy: req.userEmail || req.uid || 'admin',
      retryId: existing.id,
    });
    res.status(result.ok ? 200 : 400).json(result);
  }));

  // === MULTIPLE FACEBOOK PAGES INTEGRATION (OFFICIAL META GRAPH API) ===
  let fbPostsHydratedAtMs = 0;
  let fbAdminPagesHydratedAtMs = 0;

  async function listFacebookCollectionFromFirestore(
    collectionName: 'facebook_pages' | 'facebook_page_secrets' | 'facebook_posts',
    authToken?: string,
    maxRows = 200
  ): Promise<Record<string, unknown>[]> {
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        const snap = await adminDb.collection(collectionName).limit(maxRows).get();
        if (!snap.empty) {
          return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        }
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!firebaseProjectId || !firestoreDatabaseId) return [];
    if (collectionName === 'facebook_page_secrets' && !authToken) {
      return [];
    }
    if (!authToken) {
      const publicDocs = await queryPublicFirestoreCollectionRest(collectionName, maxRows);
      return publicDocs || [];
    }
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}?pageSize=${Math.min(maxRows, 300)}`;
      const headers: Record<string, string> = { Authorization: `Bearer ${authToken}` };
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(5_000) });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          const publicDocs = await queryPublicFirestoreCollectionRest(collectionName, maxRows);
          if (publicDocs && publicDocs.length > 0) return publicDocs;
        }
        return [];
      }
      const data = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
      };
      return (data.documents || [])
        .map((d) => parseFirestoreRestDoc(d))
        .filter((d): d is Record<string, unknown> => Boolean(d));
    } catch {
      return [];
    }
  }

  async function hydrateFacebookPagesFromFirestore(authToken?: string, force = false): Promise<void> {
    const now = Date.now();
    const shouldHydrateAdmin = Boolean(authToken) && (force || now - fbAdminPagesHydratedAtMs > 20_000);
    const shouldHydratePublicPages = !authToken && (force || now - fbPostsHydratedAtMs > 30_000);
    const shouldHydratePosts = force || now - fbPostsHydratedAtMs > 30_000;
    if (!shouldHydrateAdmin && !shouldHydratePublicPages && !shouldHydratePosts) return;

    try {
      const [pageDocs, secretDocs, postDocs] = await Promise.all([
        shouldHydrateAdmin || shouldHydratePublicPages
          ? listFacebookCollectionFromFirestore('facebook_pages', authToken, 200)
          : Promise.resolve([]),
        shouldHydrateAdmin ? listFacebookCollectionFromFirestore('facebook_page_secrets', authToken, 200) : Promise.resolve([]),
        shouldHydratePosts ? listFacebookCollectionFromFirestore('facebook_posts', authToken, 250) : Promise.resolve([]),
      ]);

      if (shouldHydrateAdmin) fbAdminPagesHydratedAtMs = now;
      if (shouldHydratePosts || shouldHydratePublicPages) fbPostsHydratedAtMs = now;

      const secretMap = new Map<
        string,
        {
          pageAccessToken?: string;
          tokenExpiresAt?: string;
          scopes?: string[];
          oldestCursor?: string;
          hasMoreOlder?: boolean;
        }
      >();
      for (const sec of secretDocs) {
        const id = typeof sec.id === 'string' ? sec.id : '';
        const enc = typeof sec.encryptedPayload === 'string' ? sec.encryptedPayload : '';
        if (!id || !enc) continue;
        const decoded = decryptConfigJson<{
          pageAccessToken?: string;
          tokenExpiresAt?: string;
          scopes?: string[];
          oldestCursor?: string;
          hasMoreOlder?: boolean;
        }>(enc);
        if (decoded) secretMap.set(id, decoded);
      }

      const pages: StoredFacebookPage[] = [];
      for (const doc of pageDocs) {
        const id = typeof doc.id === 'string' ? doc.id : '';
        const pageId = typeof doc.pageId === 'string' ? doc.pageId : '';
        const pageName = typeof doc.pageName === 'string' ? doc.pageName : '';
        if (!id || !pageId || !pageName) continue;
        const sec = secretMap.get(id);
        const nowIso = new Date().toISOString();
        const statusRaw = String(doc.connectionStatus || 'untested');
        const connectionStatus: StoredFacebookPage['connectionStatus'] =
          statusRaw === 'connected' || statusRaw === 'error' || statusRaw === 'disabled' ? statusRaw : 'untested';
        pages.push({
          id,
          pageId,
          pageInput: typeof doc.pageInput === 'string' ? doc.pageInput : pageId,
          pageUrl: typeof doc.pageUrl === 'string' ? doc.pageUrl : `https://www.facebook.com/${pageId}`,
          customDisplayName: typeof doc.customDisplayName === 'string' ? doc.customDisplayName : '',
          pageName,
          username: typeof doc.username === 'string' ? doc.username : undefined,
          about: typeof doc.about === 'string' ? doc.about : undefined,
          pictureUrl: typeof doc.pictureUrl === 'string' ? doc.pictureUrl : undefined,
          followersCount: typeof doc.followersCount === 'number' ? doc.followersCount : undefined,
          pageAccessToken: sec?.pageAccessToken || '',
          tokenExpiresAt: sec?.tokenExpiresAt || undefined,
          scopes: Array.isArray(sec?.scopes) ? sec.scopes : undefined,
          enabled: doc.enabled !== false,
          autoSyncEnabled: doc.autoSyncEnabled !== false,
          syncIntervalMinutes: typeof doc.syncIntervalMinutes === 'number' ? doc.syncIntervalMinutes : 15,
          connectionStatus,
          lastTestedAt: typeof doc.lastTestedAt === 'string' ? doc.lastTestedAt : undefined,
          lastTestMessage: typeof doc.lastTestMessage === 'string' ? doc.lastTestMessage : undefined,
          lastSyncedAt: typeof doc.lastSyncedAt === 'string' ? doc.lastSyncedAt : undefined,
          lastSyncError: typeof doc.lastSyncError === 'string' ? doc.lastSyncError : undefined,
          oldestCursor: sec?.oldestCursor || undefined,
          hasMoreOlder: Boolean(sec?.hasMoreOlder),
          postsCount: typeof doc.postsCount === 'number' ? doc.postsCount : 0,
          createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : nowIso,
          updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : nowIso,
        });
      }

      const posts: StoredFacebookPost[] = [];
      for (const doc of postDocs) {
        const id = typeof doc.id === 'string' ? doc.id : '';
        const fbPostId = typeof doc.fbPostId === 'string' ? doc.fbPostId : '';
        const pageDocId = typeof doc.pageDocId === 'string' ? doc.pageDocId : '';
        const pageId = typeof doc.pageId === 'string' ? doc.pageId : '';
        const pageName = typeof doc.pageName === 'string' ? doc.pageName : '';
        if (!id || !fbPostId || !pageDocId || !pageId || !pageName) continue;
        const mediaRaw = String(doc.mediaType || 'text');
        const mediaType: StoredFacebookPost['mediaType'] =
          mediaRaw === 'photo' || mediaRaw === 'gallery' || mediaRaw === 'video' || mediaRaw === 'link'
            ? mediaRaw
            : 'text';
        const publishedAtMs = typeof doc.publishedAtMs === 'number' ? doc.publishedAtMs : Date.now();
        const publishedAt = typeof doc.publishedAt === 'string' ? doc.publishedAt : new Date(publishedAtMs).toISOString();
        const nowIso = new Date().toISOString();
        posts.push({
          id,
          fbPostId,
          pageDocId,
          pageId,
          pageName,
          customDisplayName: typeof doc.customDisplayName === 'string' ? doc.customDisplayName : pageName,
          pagePictureUrl: typeof doc.pagePictureUrl === 'string' ? doc.pagePictureUrl : undefined,
          pageUrl: typeof doc.pageUrl === 'string' ? doc.pageUrl : `https://www.facebook.com/${pageId}`,
          message: typeof doc.message === 'string' ? doc.message : '',
          story: typeof doc.story === 'string' ? doc.story : undefined,
          mediaType,
          thumbnailUrl: typeof doc.thumbnailUrl === 'string' ? doc.thumbnailUrl : undefined,
          videoUrl: typeof doc.videoUrl === 'string' ? doc.videoUrl : undefined,
          attachments: Array.isArray(doc.attachments)
            ? (doc.attachments as StoredFacebookPost['attachments'])
            : [],
          permalinkUrl:
            typeof doc.permalinkUrl === 'string' ? doc.permalinkUrl : `https://www.facebook.com/${fbPostId}`,
          likesCount: typeof doc.likesCount === 'number' ? doc.likesCount : null,
          reactionsCount: typeof doc.reactionsCount === 'number' ? doc.reactionsCount : null,
          commentsCount: typeof doc.commentsCount === 'number' ? doc.commentsCount : null,
          sharesCount: typeof doc.sharesCount === 'number' ? doc.sharesCount : null,
          publishedAt,
          publishedAtMs,
          syncedAt: nowIso,
          updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : nowIso,
        });
      }

      if (pages.length > 0 || posts.length > 0) {
        facebookPagesManager.importHydratedData({ pages, posts });
      }
    } catch {
      // Non-fatal hydration failure
    }
  }

  async function mirrorFacebookPageToFirestore(
    page: StoredFacebookPage | null,
    authToken?: string,
    updatedBy?: string
  ): Promise<void> {
    if (!page || !authToken || !firebaseProjectId || !firestoreDatabaseId) return;
    const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
    const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
    const fields: Record<string, Record<string, unknown>> = {
      id: { stringValue: page.id },
      pageId: { stringValue: page.pageId },
      pageInput: { stringValue: (page.pageInput || '').slice(0, 300) },
      pageUrl: { stringValue: (page.pageUrl || '').slice(0, 2048) },
      customDisplayName: { stringValue: (page.customDisplayName || '').slice(0, 120) },
      pageName: { stringValue: (page.pageName || page.pageId).slice(0, 160) },
      enabled: { booleanValue: Boolean(page.enabled) },
      autoSyncEnabled: { booleanValue: Boolean(page.autoSyncEnabled) },
      syncIntervalMinutes: { integerValue: String(Math.max(5, Math.min(1440, Math.round(page.syncIntervalMinutes || 15)))) },
      connectionStatus: { stringValue: page.enabled ? page.connectionStatus : 'disabled' },
      postsCount: { integerValue: String(Math.max(0, Math.round(page.postsCount || 0))) },
    };
    if (page.username) fields.username = { stringValue: page.username.slice(0, 120) };
    if (page.about) fields.about = { stringValue: page.about.slice(0, 600) };
    if (page.pictureUrl && page.pictureUrl.length <= 2048) fields.pictureUrl = { stringValue: page.pictureUrl };
    if (typeof page.followersCount === 'number') fields.followersCount = { integerValue: String(Math.max(0, Math.round(page.followersCount))) };
    if (page.lastTestedAt) fields.lastTestedAt = { stringValue: page.lastTestedAt.slice(0, 48) };
    if (page.lastTestMessage) fields.lastTestMessage = { stringValue: page.lastTestMessage.slice(0, 400) };
    if (page.lastSyncedAt) fields.lastSyncedAt = { stringValue: page.lastSyncedAt.slice(0, 48) };
    if (page.lastSyncError) fields.lastSyncError = { stringValue: page.lastSyncError.slice(0, 400) };

    const encryptedSecret = encryptConfigJson({
      id: page.id,
      pageId: page.pageId,
      pageAccessToken: page.pageAccessToken,
      tokenExpiresAt: page.tokenExpiresAt || '',
      scopes: page.scopes || [],
      oldestCursor: page.oldestCursor || '',
      hasMoreOlder: Boolean(page.hasMoreOlder),
    });

    const writes: Array<Record<string, unknown>> = [
      {
        update: {
          name: `${dbPath}/facebook_pages/${page.id}`,
          fields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ];
    if (encryptedSecret.length <= 16_000) {
      writes.push({
        update: {
          name: `${dbPath}/facebook_page_secrets/${page.id}`,
          fields: {
            id: { stringValue: page.id },
            encryptedPayload: { stringValue: encryptedSecret },
            updatedBy: { stringValue: (updatedBy || 'admin').slice(0, 128) },
          },
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    }

    await fetch(commitUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
  }

  function mirrorFacebookPostsToFirestore(
    posts: StoredFacebookPost[],
    authToken?: string
  ): void {
    if (!posts.length || !authToken || !firebaseProjectId || !firestoreDatabaseId) return;
    const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
    const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
    const batch = posts.slice(0, 40);
    const writes = batch.map((post) => {
      const fields: Record<string, Record<string, unknown>> = {
        id: { stringValue: post.id },
        fbPostId: { stringValue: post.fbPostId.slice(0, 160) },
        pageDocId: { stringValue: post.pageDocId },
        pageId: { stringValue: post.pageId.slice(0, 128) },
        pageName: { stringValue: post.pageName.slice(0, 160) },
        customDisplayName: { stringValue: (post.customDisplayName || '').slice(0, 120) },
        message: { stringValue: (post.message || '').slice(0, 5000) },
        mediaType: { stringValue: post.mediaType },
        permalinkUrl: { stringValue: (post.permalinkUrl || '').slice(0, 2048) },
        publishedAt: { stringValue: post.publishedAt.slice(0, 48) },
        publishedAtMs: { integerValue: String(Math.max(0, Math.round(post.publishedAtMs || 0))) },
        attachments: {
          arrayValue: {
            values: (post.attachments || []).slice(0, 12).map((att) => {
              const mapFields: Record<string, Record<string, unknown>> = {
                type: { stringValue: att.type },
              };
              if (att.title) mapFields.title = { stringValue: att.title.slice(0, 240) };
              if (att.description) mapFields.description = { stringValue: att.description.slice(0, 500) };
              if (att.imageUrl) mapFields.imageUrl = { stringValue: att.imageUrl.slice(0, 2048) };
              if (att.videoUrl) mapFields.videoUrl = { stringValue: att.videoUrl.slice(0, 2048) };
              if (att.targetUrl) mapFields.targetUrl = { stringValue: att.targetUrl.slice(0, 2048) };
              return { mapValue: { fields: mapFields } };
            }),
          },
        },
      };
      if (post.pagePictureUrl && post.pagePictureUrl.length <= 2048) fields.pagePictureUrl = { stringValue: post.pagePictureUrl };
      if (post.pageUrl) fields.pageUrl = { stringValue: post.pageUrl.slice(0, 2048) };
      if (post.story) fields.story = { stringValue: post.story.slice(0, 600) };
      if (post.thumbnailUrl && post.thumbnailUrl.length <= 2048) fields.thumbnailUrl = { stringValue: post.thumbnailUrl };
      if (post.videoUrl) fields.videoUrl = { stringValue: post.videoUrl.slice(0, 2048) };
      if (typeof post.likesCount === 'number') fields.likesCount = { integerValue: String(Math.max(0, Math.round(post.likesCount))) };
      if (typeof post.reactionsCount === 'number') fields.reactionsCount = { integerValue: String(Math.max(0, Math.round(post.reactionsCount))) };
      if (typeof post.commentsCount === 'number') fields.commentsCount = { integerValue: String(Math.max(0, Math.round(post.commentsCount))) };
      if (typeof post.sharesCount === 'number') fields.sharesCount = { integerValue: String(Math.max(0, Math.round(post.sharesCount))) };

      return {
        update: {
          name: `${dbPath}/facebook_posts/${post.id}`,
          fields,
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      };
    });

    void fetch(commitUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  function mirrorFacebookLogToFirestore(log: FacebookSyncLog | undefined, authToken?: string): void {
    if (!log || !authToken || !firebaseProjectId || !firestoreDatabaseId) return;
    const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
    const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
    const fields: Record<string, Record<string, unknown>> = {
      id: { stringValue: log.id },
      pageDocId: { stringValue: log.pageDocId },
      pageName: { stringValue: (log.pageName || '').slice(0, 160) },
      action: { stringValue: log.action },
      status: { stringValue: log.status },
    };
    if (typeof log.fetchedCount === 'number') fields.fetchedCount = { integerValue: String(Math.max(0, log.fetchedCount)) };
    if (typeof log.newCount === 'number') fields.newCount = { integerValue: String(Math.max(0, log.newCount)) };
    if (typeof log.updatedCount === 'number') fields.updatedCount = { integerValue: String(Math.max(0, log.updatedCount)) };
    if (log.errorMessage) fields.errorMessage = { stringValue: log.errorMessage.slice(0, 500) };

    void fetch(commitUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            update: { name: `${dbPath}/facebook_sync_logs/${log.id}`, fields },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
  }

  // Public Endpoints (ZERO tokens or secrets exposed)
  app.get('/api/facebook-pages/public', safeAsync(async (_req: Request, res: Response) => {
    await hydrateFacebookPagesFromFirestore();
    res.json({ pages: facebookPagesManager.listPublicPages() });
  }));

  app.get('/api/facebook-pages/feed', safeAsync(async (req: Request, res: Response) => {
    await hydrateFacebookPagesFromFirestore();
    const pageDocId = typeof req.query.pageId === 'string' ? req.query.pageId.trim() : undefined;
    const mediaType = typeof req.query.mediaType === 'string' ? req.query.mediaType.trim() : undefined;
    const cursor = Number(req.query.cursor || 0);
    const limit = Number(req.query.limit || 15);
    const feed = facebookPagesManager.getPublicFeed({
      pageDocId,
      mediaType,
      cursor: Number.isFinite(cursor) ? cursor : 0,
      limit: Number.isFinite(limit) ? limit : 15,
    });
    res.set('Cache-Control', 'no-store');
    res.json(feed);
  }));

  // Admin-Only Multi-Page Management Endpoints
  app.get('/api/admin/facebook-pages', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can manage Facebook Pages.' });
      return;
    }
    await hydrateFacebookPagesFromFirestore(req.authToken);
    res.json({
      pages: facebookPagesManager.listAdminPages(),
      logs: facebookPagesManager.getLogs(undefined, 80),
      totalPosts: facebookPagesManager.readPostsRaw().length,
    });
  }));

  app.get('/api/admin/facebook-pages/logs', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view Facebook sync logs.' });
      return;
    }
    const pageDocId = typeof req.query.pageDocId === 'string' ? req.query.pageDocId.trim() : undefined;
    res.json({ logs: facebookPagesManager.getLogs(pageDocId, 120) });
  }));

  app.post('/api/admin/facebook-pages/discover', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can discover Facebook Pages.' });
      return;
    }
    const metaCfg = await hydrateMetaConfig(req.authToken);
    const body = (req.body || {}) as { userAccessToken?: string; saveUserToken?: boolean };
    const providedToken = sanitizeCredentialInput(String(body.userAccessToken || '')).slice(0, 1024);
    const effectiveUserToken = providedToken || (metaCfg.userAccessToken || '').trim();
    const result = await facebookPagesManager.discoverPagesFromUserToken(effectiveUserToken);

    let savedUserToken = false;
    if (result.ok && body.saveUserToken && providedToken) {
      const existing = metaManager.readStoredConfig();
      const next: StoredMetaConfig = {
        ...existing,
        userAccessToken: providedToken,
        updatedAt: new Date().toISOString(),
        updatedBy: req.userEmail || req.uid || 'admin',
      };
      metaManager.writeStoredConfig(next);
      await writeServerConfigToFirestoreDetailed(
        'meta',
        next,
        req.userEmail || req.uid || 'admin',
        req.authToken
      ).catch(() => ({ ok: false }));
      savedUserToken = true;
    }

    const nowMs = Date.now();
    // Clean expired entries
    for (const [k, v] of discoveredFbPagesCache.entries()) {
      if (v.expiresAt < nowMs) discoveredFbPagesCache.delete(k);
    }

    const safePages = result.pages.map((p) => {
      const selectionToken = crypto.randomBytes(16).toString('hex');
      discoveredFbPagesCache.set(selectionToken, {
        adminUid: req.uid || '',
        expiresAt: nowMs + 15 * 60_000,
        page: {
          pageId: p.pageId,
          pageName: p.pageName,
          username: p.username,
          about: p.about,
          pageUrl: p.pageUrl,
          pictureUrl: p.pictureUrl,
          followersCount: p.followersCount,
          pageAccessToken: p.pageAccessToken,
        },
      });
      return {
        pageId: p.pageId,
        pageName: p.pageName,
        username: p.username,
        about: p.about,
        pageUrl: p.pageUrl,
        pictureUrl: p.pictureUrl,
        followersCount: p.followersCount,
        alreadyConnected: p.alreadyConnected,
        selectionToken,
      };
    });

    res.status(result.ok ? 200 : 400).json({
      ok: result.ok,
      pages: safePages,
      savedUserToken,
      message: result.message,
    });
  }));

  app.post('/api/admin/facebook-pages/connect-discovered', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can connect Facebook Pages.' });
      return;
    }
    const body = (req.body || {}) as {
      selectionTokens?: string[];
      autoSyncEnabled?: boolean;
      syncIntervalMinutes?: number;
    };
    const tokens = Array.isArray(body.selectionTokens) ? body.selectionTokens.filter((t) => typeof t === 'string') : [];
    if (tokens.length === 0) {
      res.status(400).json({ error: 'Select at least one Facebook Page to connect.' });
      return;
    }

    let connected = 0;
    let failed = 0;
    const results: Array<{ pageId: string; pageName: string; ok: boolean; message: string }> = [];

    for (const selToken of tokens) {
      const entry = discoveredFbPagesCache.get(selToken);
      if (!entry || entry.expiresAt < Date.now() || entry.adminUid !== (req.uid || '')) {
        failed += 1;
        results.push({
          pageId: '',
          pageName: 'Expired Selection',
          ok: false,
          message: 'Selection expired. Please run Discover Pages again.',
        });
        continue;
      }
      discoveredFbPagesCache.delete(selToken);
      const connectRes = await facebookPagesManager.connectPage({
        pageInput: entry.page.pageId,
        pageAccessToken: entry.page.pageAccessToken,
        autoSyncEnabled: body.autoSyncEnabled !== false,
        syncIntervalMinutes: Number(body.syncIntervalMinutes || 15),
        updatedBy: req.userEmail || req.uid || 'admin',
      });
      if (connectRes.ok && connectRes.page) {
        connected += 1;
        const stored = facebookPagesManager.getPageById(connectRes.page.id);
        mirrorFacebookPageToFirestore(stored, req.authToken, req.userEmail || req.uid);
        mirrorFacebookPostsToFirestore(
          facebookPagesManager.readPostsRaw().filter((p) => p.pageDocId === connectRes.page!.id),
          req.authToken
        );
      } else {
        failed += 1;
      }
      results.push({
        pageId: entry.page.pageId,
        pageName: entry.page.pageName,
        ok: connectRes.ok,
        message: connectRes.message,
      });
    }

    res.json({ ok: connected > 0 || failed === 0, connected, failed, results });
  }));

  app.post('/api/admin/facebook-pages', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can connect Facebook Pages.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const body = (req.body || {}) as {
      pageInput?: string;
      pageAccessToken?: string;
      customDisplayName?: string;
      autoSyncEnabled?: boolean;
      syncIntervalMinutes?: number;
    };
    const result = await facebookPagesManager.connectPage({
      pageInput: String(body.pageInput || ''),
      pageAccessToken: typeof body.pageAccessToken === 'string' ? body.pageAccessToken : '',
      customDisplayName: typeof body.customDisplayName === 'string' ? body.customDisplayName : '',
      autoSyncEnabled: body.autoSyncEnabled !== false,
      syncIntervalMinutes: Number(body.syncIntervalMinutes || 15),
      updatedBy: req.userEmail || req.uid || 'admin',
    });

    if (result.ok && result.page) {
      const stored = facebookPagesManager.getPageById(result.page.id);
      await mirrorFacebookPageToFirestore(stored, req.authToken, req.userEmail || req.uid);
      mirrorFacebookPostsToFirestore(
        facebookPagesManager.readPostsRaw().filter((p) => p.pageDocId === result.page!.id),
        req.authToken
      );
      mirrorFacebookLogToFirestore(facebookPagesManager.getLogs(result.page.id, 1)[0], req.authToken);
    }

    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.post('/api/admin/facebook-pages/sync-all', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can synchronize Facebook Pages.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const summary = await facebookPagesManager.syncAllActivePages();
    for (const item of summary.results) {
      const stored = facebookPagesManager.getPageById(item.pageDocId);
      await mirrorFacebookPageToFirestore(stored, req.authToken, req.userEmail || req.uid);
      if (item.ok) {
        mirrorFacebookPostsToFirestore(
          facebookPagesManager.readPostsRaw().filter((p) => p.pageDocId === item.pageDocId),
          req.authToken
        );
      }
    }
    res.json(summary);
  }));

  app.patch('/api/admin/facebook-pages/:id', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update Facebook Pages.' });
      return;
    }
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const pageDocId = String(req.params.id || '');
    const body = (req.body || {}) as {
      customDisplayName?: string;
      enabled?: boolean;
      autoSyncEnabled?: boolean;
      syncIntervalMinutes?: number;
      pageAccessToken?: string;
    };
    const result = await facebookPagesManager.updatePage(pageDocId, {
      ...body,
      updatedBy: req.userEmail || req.uid || 'admin',
    });
    if (result.ok && result.page) {
      await mirrorFacebookPageToFirestore(facebookPagesManager.getPageById(pageDocId), req.authToken, req.userEmail || req.uid);
    }
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.delete('/api/admin/facebook-pages/:id', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can remove Facebook Pages.' });
      return;
    }
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const pageDocId = String(req.params.id || '');
    const deletePosts = req.query.deletePosts !== 'false';
    const result = facebookPagesManager.removePage(pageDocId, deletePosts);
    if (result.ok && req.authToken && firebaseProjectId && firestoreDatabaseId) {
      const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
      const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
      await fetch(commitUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${req.authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [
            { delete: `${dbPath}/facebook_pages/${pageDocId}` },
            { delete: `${dbPath}/facebook_page_secrets/${pageDocId}` },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      }).catch(() => {});
    }
    res.status(result.ok ? 200 : 404).json(result);
  }));

  app.post('/api/admin/facebook-pages/:id/test', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can test Facebook Page connections.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const pageDocId = String(req.params.id || '');
    const result = await facebookPagesManager.testPageConnection(pageDocId);
    await mirrorFacebookPageToFirestore(facebookPagesManager.getPageById(pageDocId), req.authToken, req.userEmail || req.uid);
    mirrorFacebookLogToFirestore(facebookPagesManager.getLogs(pageDocId, 1)[0], req.authToken);
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.post('/api/admin/facebook-pages/:id/sync', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can synchronize Facebook Pages.' });
      return;
    }
    await hydrateMetaConfig(req.authToken);
    await hydrateFacebookPagesFromFirestore(req.authToken);
    const pageDocId = String(req.params.id || '');
    const body = (req.body || {}) as { loadOlder?: boolean; limit?: number };
    const result = await facebookPagesManager.syncPagePosts(pageDocId, {
      loadOlder: Boolean(body.loadOlder),
      limit: Number(body.limit || 25),
    });
    await mirrorFacebookPageToFirestore(facebookPagesManager.getPageById(pageDocId), req.authToken, req.userEmail || req.uid);
    if (result.ok) {
      mirrorFacebookPostsToFirestore(
        facebookPagesManager.readPostsRaw().filter((p) => p.pageDocId === pageDocId),
        req.authToken
      );
    }
    mirrorFacebookLogToFirestore(facebookPagesManager.getLogs(pageDocId, 1)[0], req.authToken);
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.get('/api/meta/webhook', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const cfg = metaManager.getEffectiveConfig();
    if (mode === 'subscribe' && cfg.webhookVerifyToken && token === cfg.webhookVerifyToken && typeof challenge === 'string') {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).json({ error: 'Meta webhook verification failed.' });
  });

  app.post('/api/meta/webhook', (req: Request & { rawBody?: Buffer }, res: Response) => {
    const sig = req.get('x-hub-signature-256');
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    if (!metaManager.verifyWebhookSignature(raw, sig)) {
      res.status(401).json({ error: 'Invalid Meta webhook signature.' });
      return;
    }
    res.status(200).json({ received: true });
  });

  async function queryLipilaGatewayTransaction(
    referenceId: string,
    expectedFallbackAmount = 0,
    providerTransactionIdHint?: string
  ): Promise<{
    ok: boolean;
    httpStatus: number;
    status: LipilaPaymentStatus;
    providerTransactionId: string;
    amount: number;
    currency: string;
    message: string;
    raw: unknown;
  }> {
    const lipilaCfg = getEffectiveLipilaConfig();
    const apiKey = lipilaCfg.apiKey;
    const apiSecret = lipilaCfg.apiSecret;
    const baseUrl = normalizeLipilaApiUrl(lipilaCfg.apiUrl);

    const lookupIds = Array.from(
      new Set([referenceId, (providerTransactionIdHint || '').trim()].filter(Boolean))
    );
    const candidates: string[] = [];
    for (const id of lookupIds) {
      candidates.push(
        `${baseUrl}/collections/check-status?referenceId=${encodeURIComponent(id)}`,
        `${baseUrl}/transactions/${encodeURIComponent(id)}`,
        `${baseUrl}/collections/status/${encodeURIComponent(id)}`,
        `${baseUrl}/collections/${encodeURIComponent(id)}`
      );
    }

    let lastHttpStatus = 502;
    let lastData: Record<string, unknown> = {};
    let lastFailureMsg = '';
    let explicitFailureResult: {
      httpStatus: number;
      status: LipilaPaymentStatus;
      providerTransactionId: string;
      message: string;
      raw: Record<string, unknown>;
    } | null = null;

    for (const url of candidates) {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-api-key': apiKey,
            ...(apiSecret ? { 'x-api-secret': apiSecret } : {}),
          },
          signal: AbortSignal.timeout(8_000),
        });
        lastHttpStatus = res.status;
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        lastData = data;

        const dataInner = data?.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : null;
        const txInner =
          dataInner?.transaction && typeof dataInner.transaction === 'object'
            ? (dataInner.transaction as Record<string, unknown>)
            : data?.transaction && typeof data.transaction === 'object'
              ? (data.transaction as Record<string, unknown>)
              : null;
        const resultInner =
          data?.result && typeof data.result === 'object' ? (data.result as Record<string, unknown>) : null;
        const payloadObj = txInner || dataInner || resultInner || data || {};

        const rawStatus =
          payloadObj.status ||
          payloadObj.transactionStatus ||
          payloadObj.paymentStatus ||
          payloadObj.collectionStatus ||
          payloadObj.state ||
          dataInner?.status ||
          data?.status ||
          '';
        const rawMsg =
          payloadObj.failureReason ||
          payloadObj.reason ||
          payloadObj.statusReason ||
          payloadObj.errorMessage ||
          payloadObj.message ||
          payloadObj.description ||
          dataInner?.message ||
          data?.message ||
          data?.error ||
          '';
        const rawCode =
          payloadObj.responseCode ||
          payloadObj.resultCode ||
          payloadObj.errorCode ||
          data?.responseCode ||
          data?.code;
        const successFlag =
          typeof payloadObj.success === 'boolean'
            ? payloadObj.success
            : typeof payloadObj.isSuccess === 'boolean'
              ? payloadObj.isSuccess
              : typeof data?.success === 'boolean'
                ? data.success
                : typeof data?.isSuccess === 'boolean'
                  ? data.isSuccess
                  : undefined;
        const rawProviderId = String(
          payloadObj.identifier ||
            payloadObj.transactionId ||
            payloadObj.externalId ||
            payloadObj.providerReference ||
            payloadObj.gatewayReference ||
            payloadObj.txId ||
            payloadObj.id ||
            payloadObj.referenceId ||
            ''
        ).trim();

        if (res.ok && data && typeof data === 'object') {
          const mapped = classifyLipilaGatewayStatus(rawStatus, rawMsg, {
            responseCode: rawCode,
            successFlag,
            httpStatus: res.status,
          });
          const rawAmountVal = payloadObj.amount ?? payloadObj.totalAmount;
          const parsedAmount =
            rawAmountVal === undefined || rawAmountVal === null || String(rawAmountVal).trim() === ''
              ? Number(expectedFallbackAmount ?? 0)
              : Number(rawAmountVal);
          const verifiedAmount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
          const verifiedCurrency = String(payloadObj.currency || lipilaCfg.currency || 'ZMW').toUpperCase();
          const providerTransactionId =
            rawProviderId || (mapped === 'paid' ? (providerTransactionIdHint || referenceId).trim() : '');
          return {
            ok: true,
            httpStatus: res.status,
            status: mapped,
            providerTransactionId,
            amount: verifiedAmount,
            currency: verifiedCurrency,
            message: String(rawMsg || rawStatus || 'Status retrieved from Lipila.'),
            raw: data,
          };
        }
        const providerTransactionId = rawProviderId;

        // Parse explicit Lipila rejection/failure payloads (400, 402, 422, 404 with terminal payment message)
        const detailedErrorMsg = extractLipilaErrorDetail(data, String(rawMsg || ''));
        const isGenericLookupValidationError =
          res.status >= 400 &&
          (hasLipilaSerializerError(data) ||
            (!String(rawStatus || '').trim() &&
              /one or more errors occurred/i.test(String(rawMsg || data?.message || ''))));

        if (isGenericLookupValidationError) {
          lastFailureMsg = detailedErrorMsg || 'Gateway status lookup returned a validation error.';
          continue;
        }

        if (detailedErrorMsg || rawStatus) {
          lastFailureMsg = String(detailedErrorMsg || rawStatus);
          const nonOkMapped = classifyLipilaGatewayStatus(
            rawStatus || (res.status === 402 ? 'insufficient_funds' : ''),
            detailedErrorMsg || rawMsg,
            {
              responseCode: rawCode,
              successFlag,
              httpStatus: res.status,
            }
          );
          if (
            nonOkMapped === 'insufficient_funds' ||
            nonOkMapped === 'declined' ||
            nonOkMapped === 'cancelled' ||
            nonOkMapped === 'timeout' ||
            (nonOkMapped === 'failed' && res.status !== 404 && res.status !== 405 && res.status !== 401 && res.status !== 403)
          ) {
            explicitFailureResult = {
              httpStatus: res.status,
              status: nonOkMapped,
              providerTransactionId,
              message: String(detailedErrorMsg || rawMsg || `Lipila returned ${nonOkMapped} (HTTP ${res.status}).`),
              raw: data,
            };
            // Return immediately on definitive payment failures (402 insufficient funds, declined, cancelled, timeout)
            if (nonOkMapped !== 'failed' || res.status === 400 || res.status === 422) {
              return {
                ok: true,
                httpStatus: res.status,
                status: nonOkMapped,
                providerTransactionId,
                amount: expectedFallbackAmount,
                currency: lipilaCfg.currency || 'ZMW',
                message: explicitFailureResult.message,
                raw: data,
              };
            }
          }
        }
        if (res.status === 404 || res.status === 405) {
          continue;
        }
      } catch {
        // try next endpoint candidate
      }
    }

    if (explicitFailureResult) {
      return {
        ok: true,
        httpStatus: explicitFailureResult.httpStatus,
        status: explicitFailureResult.status,
        providerTransactionId: explicitFailureResult.providerTransactionId,
        amount: expectedFallbackAmount,
        currency: lipilaCfg.currency || 'ZMW',
        message: explicitFailureResult.message,
        raw: explicitFailureResult.raw,
      };
    }

    return {
      ok: false,
      httpStatus: lastHttpStatus,
      status: 'pending',
      providerTransactionId: '',
      amount: 0,
      currency: lipilaCfg.currency || 'ZMW',
      message: String(lastFailureMsg || lastData?.message || 'Unable to verify payment status with Lipila at this moment.'),
      raw: lastData,
    };
  }

  app.get('/api/public/pricing', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const pricing = await getDynamicUploadPricing(sbToken, forceRefresh);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.json(pricing);
  }));

  app.post('/api/payments/lipila/initiate', requireFirebaseAuth, paymentRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { uploadType, uploadId, phoneNumber, method, narration, title } = req.body || {};
    if (uploadType !== 'song' && uploadType !== 'video') {
      res.status(400).json({ error: 'Upload type must be song or video.' });
      return;
    }
    if (typeof uploadId !== 'string' || !uploadId.trim()) {
      res.status(400).json({ error: 'A valid upload session ID is required.' });
      return;
    }
    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : undefined;
    const sbToken = extractSupabaseToken(req);
    const pricing = await getDynamicUploadPricing(sbToken || req.authToken, true);
    const requiredFeeZmw = uploadType === 'video' ? pricing.effectiveVideoFeeZmw : pricing.effectiveSongFeeZmw;

    // Verified administrators get free access to all upload payment features.
    if (isVerifiedAdminRequest(req)) {
      const nowIso = new Date().toISOString();
      const paymentReference = `ZED-ADMIN-FREE-${uploadType.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const uploadAuthToken = mintUploadAuthToken({
        paymentReference,
        uploadId: uploadId.trim(),
        uploadType,
        userId: req.uid || '',
        providerTransactionId: `ADMIN-FREE-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        amount: 0,
        currency: 'ZMW',
        verifiedAt: nowIso,
        adminFree: true,
      });
      res.json({
        configured: true,
        free: true,
        adminBypass: true,
        status: 'paid',
        workflowStatus: 'PAYMENT_SUCCESSFUL',
        amount: 0,
        currency: 'ZMW',
        paymentReference,
        providerTransactionId: 'ADMIN-FREE',
        method: 'Admin Free Access',
        uploadAuthToken,
        message: 'Admin free upload access verified. Publishing now.',
      });
      return;
    }

    // Active 1-year Artist Members upload free for 1 year
    const activeMembership = req.uid ? await getArtistMembership(req.uid).catch(() => null) : null;
    if (activeMembership && isMembershipRecordActive(activeMembership) && activeMembership.freeUploadsEnabled !== false) {
      const nowIso = new Date().toISOString();
      const paymentReference = `ZED-MEMBER-FREE-${uploadType.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const uploadAuthToken = mintUploadAuthToken({
        paymentReference,
        uploadId: uploadId.trim(),
        uploadType,
        userId: req.uid || '',
        providerTransactionId: `MEMBER-${activeMembership.paymentReference.slice(0, 24)}`,
        amount: 0,
        currency: 'ZMW',
        verifiedAt: nowIso,
        freeUpload: true,
      });
      res.json({
        configured: true,
        free: true,
        membershipBypass: true,
        status: 'paid',
        workflowStatus: 'PAYMENT_SUCCESSFUL',
        amount: 0,
        currency: 'ZMW',
        paymentReference,
        providerTransactionId: 'ANNUAL-MEMBER-FREE',
        method: '1-Year Artist Membership',
        uploadAuthToken,
        message: `1-Year Membership active (expires ${new Date(activeMembership.expiresAt).toLocaleDateString()}). Publishing free!`,
      });
      return;
    }

    // If admin set upload fee to 0 or disabled mandatory upload fees, issue verified free upload token directly.
    if (requiredFeeZmw <= 0) {
      const nowIso = new Date().toISOString();
      const paymentReference = `ZED-FREE-${uploadType.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const uploadAuthToken = mintUploadAuthToken({
        paymentReference,
        uploadId: uploadId.trim(),
        uploadType,
        userId: req.uid || '',
        providerTransactionId: `FREE-UPLOAD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        amount: 0,
        currency: 'ZMW',
        verifiedAt: nowIso,
        freeUpload: true,
      });
      res.json({
        configured: true,
        free: true,
        status: 'paid',
        workflowStatus: 'PAYMENT_SUCCESSFUL',
        amount: 0,
        currency: 'ZMW',
        paymentReference,
        providerTransactionId: 'FREE-UPLOAD',
        method: 'Free Upload',
        uploadAuthToken,
        message: 'Free upload is active. Starting upload immediately.',
      });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled) {
      res.status(503).json({
        configured: false,
        error: 'Lipila Mobile Money payments are currently disabled by platform administration.',
      });
      return;
    }

    const apiKey = lipilaCfg.apiKey;
    const apiSecret = lipilaCfg.apiSecret;
    const baseUrl = lipilaCfg.apiUrl;

    if (!ALLOWED_MOBILE_MONEY_METHODS.includes(method)) {
      res.status(400).json({
        error: 'Only Mobile Money networks (MTN Mobile Money, Airtel Money, or Zamtel Money) are accepted.',
      });
      return;
    }
    const normalizedPhone = typeof phoneNumber === 'string' ? normalizeZambianMobile(phoneNumber) : null;
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Zambian Mobile Money number (e.g. 097xxxxxxx, 096xxxxxxx, or 095xxxxxxx).',
      });
      return;
    }

    await hydrateSupabaseSecretConfig(req.authToken);
    const mergedLedger = await mergeLedgerWithSupabase(req.authToken);
    const existingPaid = Object.values(mergedLedger.transactions).find(
      (t) =>
        t.userId === req.uid &&
        t.uploadId === uploadId.trim() &&
        t.uploadType === uploadType &&
        t.status === 'paid' &&
        (!t.consumedByMedia || t.mediaProcessingFailed)
    );
    if (existingPaid) {
      const paidAmount = Number.isFinite(Number(existingPaid.amount)) && Number(existingPaid.amount) > 0
        ? Number(existingPaid.amount)
        : requiredFeeZmw;
      const proofToken =
        existingPaid.uploadAuthProof ||
        mintUploadAuthToken({
          paymentReference: existingPaid.paymentReference,
          uploadId: existingPaid.uploadId,
          uploadType: existingPaid.uploadType,
          userId: existingPaid.userId,
          providerTransactionId: existingPaid.providerTransactionId || existingPaid.paymentReference,
          amount: paidAmount,
          currency: 'ZMW',
          verifiedAt: existingPaid.verifiedAt || new Date().toISOString(),
        });
      existingPaid.uploadAuthProof = proofToken;
      existingPaid.workflowStatus = derivePaymentWorkflowStatus(existingPaid);
      const localLedger = readLedger();
      localLedger.transactions[existingPaid.paymentReference] = existingPaid;
      writeLedger(localLedger);
      res.json({
        configured: true,
        alreadyPaid: true,
        status: 'paid',
        workflowStatus: existingPaid.workflowStatus,
        amount: paidAmount,
        currency: 'ZMW',
        paymentReference: existingPaid.paymentReference,
        providerTransactionId: existingPaid.providerTransactionId,
        method: existingPaid.paymentMethod,
        title: existingPaid.title || cleanTitle,
        uploadAuthToken: proofToken,
        message: `Your K${paidAmount} payment for this upload is already verified. Continuing upload without charging again.`,
      });
      return;
    }

    if (!apiKey) {
      res.status(503).json({
        configured: false,
        error:
          'Lipila.io live credentials are not configured yet. Administrators can configure Lipila API credentials in Admin Settings.',
      });
      return;
    }

    const paymentReference = `ZED-${uploadType.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = lipilaCfg.webhookUrl || (appUrl ? `${appUrl}/api/payments/lipila/webhook` : undefined);
    const nowIso = new Date().toISOString();

    try {
      const response = await fetch(`${baseUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          ...(apiSecret ? { 'x-api-secret': apiSecret } : {}),
        },
        body: JSON.stringify({
          currency: lipilaCfg.currency || 'ZMW',
          amount: requiredFeeZmw,
          accountNumber: normalizedPhone,
          paymentType: mapMethodToLipilaType(method),
          referenceId: paymentReference,
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
          ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
          narration:
            typeof narration === 'string' && narration.trim()
              ? narration.trim().slice(0, 120)
              : `Zedvevo ${uploadType === 'song' ? 'Song' : 'Video'} Upload Fee (K${requiredFeeZmw})`,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
      const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');
      const merchantAccount = String(
        inner?.merchantAccount || inner?.tillNumber || inner?.merchantCode || lipilaCfg.merchantId || ''
      );
      const merchantInstructions = String(
        inner?.instructions || inner?.ussdPrompt || inner?.message || 'Approve the Mobile Money prompt on your handset.'
      );

      if (!response.ok) {
        const classifiedFailure = classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, {
          httpStatus: response.status,
        });
        const finalStatus: LipilaPaymentStatus =
          classifiedFailure === 'insufficient_funds' ||
          classifiedFailure === 'declined' ||
          classifiedFailure === 'cancelled' ||
          classifiedFailure === 'timeout'
            ? classifiedFailure
            : 'failed';
        const failReason = detailedErrorMsg || gatewayMsg || 'Lipila.io rejected the payment request.';

        const txRecord: LipilaLedgerTransaction = {
          id: paymentReference,
          paymentReference,
          providerTransactionId: providerTxId || undefined,
          userId: req.uid || '',
          userEmail: req.userEmail || '',
          uploadId: uploadId.trim(),
          uploadType,
          title: cleanTitle,
          amount: requiredFeeZmw,
          currency: 'ZMW',
          paymentMethod: method,
          phoneNumber: normalizedPhone,
          status: finalStatus,
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: failReason,
          statusMessage: failReason,
          gatewayResponse: data,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const ledger = readLedger();
        ledger.transactions[paymentReference] = txRecord;
        writeLedger(ledger);
        await saveLipilaTxToSupabase(txRecord, undefined, req.authToken);
        await persistLipilaTxToFirestore(txRecord, req.authToken);
        broadcastPaymentSync(txRecord);

        res.status(response.status === 402 ? 402 : response.status).json({
          configured: true,
          status: finalStatus,
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: failReason,
          paymentReference,
          amount: requiredFeeZmw,
          currency: 'ZMW',
          method,
          error: failReason,
          gatewayResponse: data,
        });
        return;
      }

      const initialStatus = classifyLipilaGatewayStatus(inner?.status || data?.status || 'pending', gatewayMsg);
      let resolvedStatus: LipilaPaymentStatus = initialStatus === 'paid' ? 'pending' : initialStatus;
      let resolvedProviderTxId = providerTxId || '';
      let resolvedVerifiedAt: string | undefined;
      let resolvedProofToken: string | undefined;

      if (initialStatus === 'paid' && lipilaCfg.verificationMode !== 'strict_webhook') {
        const initCurrency = String(inner?.currency || data?.currency || 'ZMW').toUpperCase();
        const initAmountRaw = Number(inner?.amount ?? data?.amount ?? requiredFeeZmw);
        const initAmount = Number.isFinite(initAmountRaw) ? initAmountRaw : requiredFeeZmw;
        let gwOk = Boolean(resolvedProviderTxId && initCurrency === 'ZMW' && initAmount >= requiredFeeZmw);

        if (!gwOk) {
          const gwCheck = await queryLipilaGatewayTransaction(paymentReference, requiredFeeZmw);
          if (
            gwCheck.ok &&
            gwCheck.status === 'paid' &&
            gwCheck.currency === 'ZMW' &&
            gwCheck.amount >= requiredFeeZmw &&
            gwCheck.providerTransactionId
          ) {
            gwOk = true;
            resolvedProviderTxId = gwCheck.providerTransactionId;
          }
        }

        if (gwOk) {
          resolvedStatus = 'paid';
          resolvedVerifiedAt = nowIso;
          resolvedProofToken = mintUploadAuthToken({
            paymentReference,
            uploadId: uploadId.trim(),
            uploadType,
            userId: req.uid || '',
            providerTransactionId: resolvedProviderTxId,
            amount: requiredFeeZmw,
            currency: 'ZMW',
            verifiedAt: resolvedVerifiedAt,
          });
        }
      }

      const isFailedInit =
        resolvedStatus === 'insufficient_funds' ||
        resolvedStatus === 'declined' ||
        resolvedStatus === 'cancelled' ||
        resolvedStatus === 'timeout' ||
        resolvedStatus === 'failed';
      const resolvedFailureReason = isFailedInit
        ? gatewayMsg || 'Payment could not be completed by the mobile-money provider.'
        : undefined;
      const resolvedWorkflow: PaymentUploadWorkflowStatus =
        resolvedStatus === 'paid'
          ? 'PAYMENT_SUCCESSFUL'
          : isFailedInit
            ? 'PAYMENT_FAILED'
            : 'PENDING_PAYMENT';

      const txRecord: LipilaLedgerTransaction = {
        id: paymentReference,
        paymentReference,
        providerTransactionId: resolvedProviderTxId || undefined,
        userId: req.uid || '',
        userEmail: req.userEmail || '',
        uploadId: uploadId.trim(),
        uploadType,
        title: cleanTitle,
        amount: requiredFeeZmw,
        currency: 'ZMW',
        paymentMethod: method,
        phoneNumber: normalizedPhone,
        status: resolvedStatus,
        workflowStatus: resolvedWorkflow,
        failureReason: resolvedFailureReason,
        statusMessage:
          resolvedStatus === 'paid'
            ? 'Payment confirmed by Lipila! Proceeding to upload.'
            : isFailedInit
              ? resolvedFailureReason
              : merchantInstructions,
        merchantAccount: merchantAccount || undefined,
        merchantInstructions,
        verifiedAt: resolvedVerifiedAt,
        uploadAuthProof: resolvedProofToken,
        gatewayResponse: data,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const ledger = readLedger();
      ledger.transactions[paymentReference] = txRecord;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(txRecord, undefined, req.authToken);
      await persistLipilaTxToFirestore(txRecord, req.authToken);
      broadcastPaymentSync(txRecord);

      res.json({
        configured: true,
        status: txRecord.status,
        workflowStatus: resolvedWorkflow,
        failureReason: resolvedFailureReason,
        verified: resolvedStatus === 'paid',
        paymentReference,
        providerTransactionId: resolvedProviderTxId || undefined,
        amount: requiredFeeZmw,
        currency: 'ZMW',
        method,
        phoneNumber: normalizedPhone,
        title: cleanTitle,
        merchantAccount: merchantAccount || undefined,
        merchantInstructions,
        verifiedAt: resolvedVerifiedAt,
        uploadAuthToken: resolvedProofToken,
        gatewayResponse: data,
      });
    } catch {
      const failReason = 'Unable to reach Lipila.io gateway at this time. Please retry shortly.';
      const txRecord: LipilaLedgerTransaction = {
        id: paymentReference,
        paymentReference,
        userId: req.uid || '',
        userEmail: req.userEmail || '',
        uploadId: uploadId.trim(),
        uploadType,
        title: cleanTitle,
        amount: requiredFeeZmw,
        currency: 'ZMW',
        paymentMethod: method,
        phoneNumber: normalizedPhone,
        status: 'failed',
        workflowStatus: 'PAYMENT_FAILED',
        failureReason: failReason,
        statusMessage: failReason,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const ledger = readLedger();
      ledger.transactions[paymentReference] = txRecord;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(txRecord, undefined, req.authToken).catch(() => {});
      broadcastPaymentSync(txRecord);

      res.status(502).json({
        configured: true,
        status: 'failed',
        workflowStatus: 'PAYMENT_FAILED',
        failureReason: failReason,
        paymentReference,
        amount: requiredFeeZmw,
        currency: 'ZMW',
        method,
        error: failReason,
      });
    }
  }));

  app.get('/api/payments/lipila/status/:referenceId', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }

    await hydrateSupabaseSecretConfig(req.authToken);
    const pricing = await getDynamicUploadPricing(extractSupabaseToken(req) || req.authToken);
    const ledger = readLedger();
    let tx: LipilaLedgerTransaction | undefined = ledger.transactions[referenceId];
    if (!tx) {
      const sbStore = await readLipilaTxStoreFromSupabase(req.authToken);
      if (sbStore.transactions[referenceId]) {
        tx = {
          ...sbStore.transactions[referenceId],
          userEmail: req.userEmail || sbStore.transactions[referenceId].userEmail || '',
        };
        ledger.transactions[referenceId] = tx;
        writeLedger(ledger);
      }
    }
    if (!tx) {
      const fromFs = await readLipilaTxFromFirestore(referenceId, req.authToken);
      if (fromFs) {
        tx = {
          ...fromFs,
          userEmail: req.userEmail || fromFs.userEmail || '',
        };
        ledger.transactions[referenceId] = tx;
        writeLedger(ledger);
      }
    }
    if (!tx) {
      const qUploadId = typeof req.query.uploadId === 'string' ? req.query.uploadId.trim() : '';
      const qUploadType = req.query.uploadType === 'video' ? 'video' : 'song';
      const qMethod: LipilaPaymentMethod =
        req.query.method === 'Visa / Mastercard'
          ? 'Visa / Mastercard'
          : ALLOWED_MOBILE_MONEY_METHODS.includes(req.query.method as MobileMoneyMethod)
            ? (req.query.method as MobileMoneyMethod)
            : 'MTN Mobile Money';
      const qPhone = typeof req.query.phoneNumber === 'string' ? req.query.phoneNumber.trim() : '';
      const qFee = qUploadType === 'video' ? pricing.effectiveVideoFeeZmw : pricing.effectiveSongFeeZmw;
      if (qUploadId && req.uid) {
        const nowIso = new Date().toISOString();
        tx = {
          id: referenceId,
          paymentReference: referenceId,
          userId: req.uid,
          userEmail: req.userEmail || '',
          uploadId: qUploadId,
          uploadType: qUploadType,
          amount: qFee,
          currency: 'ZMW',
          paymentMethod: qMethod,
          phoneNumber: qPhone,
          status: 'pending',
          workflowStatus: 'PENDING_PAYMENT',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        ledger.transactions[referenceId] = tx;
      } else {
        res.status(404).json({ error: 'Invalid payment reference.' });
        return;
      }
    }
    if (tx.userId !== req.uid && !isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'You are not authorized to access this payment record.' });
      return;
    }

    const expectedTxAmount =
      Number.isFinite(Number(tx.amount)) && Number(tx.amount) >= 0
        ? Number(tx.amount)
        : tx.uploadType === 'video'
          ? pricing.effectiveVideoFeeZmw
          : pricing.effectiveSongFeeZmw;

    if (tx.status === 'paid' && tx.verifiedAt) {
      const proofToken =
        tx.uploadAuthProof ||
        mintUploadAuthToken({
          paymentReference: tx.paymentReference,
          uploadId: tx.uploadId,
          uploadType: tx.uploadType,
          userId: tx.userId,
          providerTransactionId: tx.providerTransactionId || tx.paymentReference,
          amount: expectedTxAmount,
          currency: 'ZMW',
          verifiedAt: tx.verifiedAt,
        });
      tx.uploadAuthProof = proofToken;
      const wf = derivePaymentWorkflowStatus(tx);
      res.json({
        status: 'paid',
        workflowStatus: wf,
        verified: true,
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        amount: expectedTxAmount,
        currency: tx.currency,
        method: tx.paymentMethod,
        title: tx.title,
        contentId: tx.contentId,
        uploadProgress: tx.uploadProgress,
        mediaError: tx.mediaError,
        verifiedAt: tx.verifiedAt,
        uploadAuthToken: proofToken,
        message: `K${expectedTxAmount} Mobile Money payment verified.`,
      });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.apiKey) {
      res.status(503).json({ error: 'Lipila.io live credentials are not configured on the server.' });
      return;
    }

    const ageMs = Date.now() - (Date.parse(tx.createdAt || '') || Date.now());
    const promptTimeoutMs = tx.paymentMethod === 'Visa / Mastercard' ? 300_000 : 180_000;
    const expiredPrompt = tx.status === 'pending' && ageMs > promptTimeoutMs;

    if (lipilaCfg.verificationMode === 'strict_webhook') {
      const wf = derivePaymentWorkflowStatus(tx);
      res.json({
        status: tx.status,
        workflowStatus: wf,
        failureReason: tx.failureReason,
        verified: false,
        expiredPrompt,
        paymentReference: tx.paymentReference,
        amount: expectedTxAmount,
        currency: tx.currency,
        method: tx.paymentMethod,
        message: tx.failureReason || tx.statusMessage || 'Awaiting verified Lipila webhook confirmation.',
      });
      return;
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, expectedTxAmount, tx.providerTransactionId);
    const nowIso = new Date().toISOString();

    if (!gw.ok) {
      const isTxFailed =
        tx.status === 'insufficient_funds' ||
        tx.status === 'declined' ||
        tx.status === 'cancelled' ||
        tx.status === 'timeout' ||
        tx.status === 'failed';
      // Persist terminal timeout if the prompt expired while Lipila lookup failed
      if (!isTxFailed && expiredPrompt) {
        const timeoutMsg = 'Payment prompt timed out before PIN approval. Upload cancelled — please try again.';
        tx.status = 'timeout';
        tx.workflowStatus = 'PAYMENT_FAILED';
        tx.failureReason = timeoutMsg;
        tx.statusMessage = timeoutMsg;
        tx.updatedAt = nowIso;
        ledger.transactions[referenceId] = tx;
        writeLedger(ledger);
        await saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
        await persistLipilaTxToFirestore(tx, req.authToken).catch(() => {});
        broadcastPaymentSync(tx);
        res.json({
          status: 'timeout',
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: timeoutMsg,
          verified: false,
          expiredPrompt: true,
          paymentReference: tx.paymentReference,
          amount: expectedTxAmount,
          currency: tx.currency,
          method: tx.paymentMethod,
          message: timeoutMsg,
          error: timeoutMsg,
        });
        return;
      }
      const wf = derivePaymentWorkflowStatus(tx);
      const fallbackMsg = isTxFailed
        ? tx.failureReason || tx.statusMessage || 'Payment failed.'
        : gw.message || 'Waiting for Mobile Money confirmation from Lipila.';
      res.json({
        status: tx.status,
        workflowStatus: wf,
        failureReason: isTxFailed ? fallbackMsg : tx.failureReason,
        verified: false,
        expiredPrompt: false,
        gatewayLookupFailed: !isTxFailed,
        gatewayHttpStatus: gw.httpStatus,
        paymentReference: tx.paymentReference,
        amount: expectedTxAmount,
        currency: tx.currency,
        method: tx.paymentMethod,
        message: fallbackMsg,
        error: isTxFailed ? fallbackMsg : undefined,
      });
      return;
    }

    if (gw.status === 'paid') {
      if (gw.currency !== 'ZMW' || gw.amount < expectedTxAmount || !gw.providerTransactionId) {
        const failReason = `Gateway amount, currency (ZMW), or transaction reference did not match K${expectedTxAmount} verification requirements.`;
        tx.status = 'failed';
        tx.workflowStatus = 'PAYMENT_FAILED';
        tx.failureReason = failReason;
        tx.statusMessage = failReason;
        tx.gatewayResponse = gw.raw;
        tx.updatedAt = nowIso;
        writeLedger(ledger);
        await saveLipilaTxToSupabase(tx, undefined, req.authToken);
        await persistLipilaTxToFirestore(tx, req.authToken);
        broadcastPaymentSync(tx);
        res.status(400).json({
          status: 'failed',
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: failReason,
          verified: false,
          paymentReference: tx.paymentReference,
          error: failReason,
        });
        return;
      }

      const proofToken = mintUploadAuthToken({
        paymentReference: tx.paymentReference,
        uploadId: tx.uploadId,
        uploadType: tx.uploadType,
        userId: tx.userId,
        providerTransactionId: gw.providerTransactionId,
        amount: expectedTxAmount,
        currency: 'ZMW',
        verifiedAt: nowIso,
      });

      tx.status = 'paid';
      tx.workflowStatus = 'PAYMENT_SUCCESSFUL';
      tx.failureReason = undefined;
      tx.providerTransactionId = gw.providerTransactionId;
      tx.verifiedAt = nowIso;
      tx.updatedAt = nowIso;
      tx.statusMessage = 'Payment confirmed by Lipila.';
      tx.uploadAuthProof = proofToken;
      tx.gatewayResponse = gw.raw;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(tx, undefined, req.authToken);
      await persistLipilaTxToFirestore(tx, req.authToken);
      broadcastPaymentSync(tx);
      void sendWebPushToTopic('admin', {
        title: `Payment Received: K${expectedTxAmount} ZMW`,
        body: `${tx.userEmail || 'Artist'} paid for ${tx.uploadType}${tx.title ? ` "${tx.title}"` : ''} via ${tx.paymentMethod}.`,
        url: '/admin',
        category: 'payment',
        tag: `pay-${tx.paymentReference}`,
      }).catch(() => {});
      void recordServerActivityLog({
        actionType: 'payment_confirmed',
        userId: tx.userId,
        targetType: tx.uploadType,
        affectedRecordId: tx.paymentReference,
        details: `${tx.userEmail || 'Artist'} paid K${expectedTxAmount} ZMW for ${tx.uploadType}${tx.title ? ` "${tx.title}"` : ''} via ${tx.paymentMethod}.`,
        newValues: JSON.stringify({ amount: expectedTxAmount, currency: tx.currency, method: tx.paymentMethod, status: 'paid' }),
      }).catch(() => {});

      res.json({
        status: 'paid',
        workflowStatus: 'PAYMENT_SUCCESSFUL',
        verified: true,
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        amount: expectedTxAmount,
        currency: tx.currency,
        method: tx.paymentMethod,
        title: tx.title,
        verifiedAt: tx.verifiedAt,
        uploadAuthToken: proofToken,
        message: 'Payment confirmed! Proceeding to finalize your upload.',
      });
      return;
    }

    const prevStatus = tx.status;
    const prevWasTerminalFail =
      prevStatus === 'insufficient_funds' ||
      prevStatus === 'declined' ||
      prevStatus === 'cancelled' ||
      prevStatus === 'timeout' ||
      prevStatus === 'failed';
    const isTerminalFail =
      gw.status === 'insufficient_funds' ||
      gw.status === 'declined' ||
      gw.status === 'cancelled' ||
      gw.status === 'timeout' ||
      gw.status === 'failed';
    const keepPrevFailure = prevWasTerminalFail && !isTerminalFail && gw.status === 'pending';
    const effectiveStatus: LipilaPaymentStatus = keepPrevFailure ? prevStatus : gw.status;
    const effectiveTerminalFail = isTerminalFail || keepPrevFailure;
    const failMsg = keepPrevFailure
      ? tx.failureReason || tx.statusMessage || 'Payment failed.'
      : isTerminalFail
        ? gw.message ||
          (gw.status === 'insufficient_funds'
            ? 'Your mobile-money account has insufficient funds to complete this payment.'
            : gw.status === 'cancelled'
              ? 'Payment was cancelled on the handset.'
              : gw.status === 'timeout'
                ? 'Payment prompt expired or timed out before confirmation.'
                : 'Payment was declined by the mobile-money provider.')
        : expiredPrompt
          ? 'Payment prompt timed out before PIN approval. Upload cancelled — please try again.'
          : gw.message;

    // Persist terminal timeout when gateway still reports pending after 3 minutes
    const finalStatus: LipilaPaymentStatus =
      !effectiveTerminalFail && expiredPrompt ? 'timeout' : effectiveStatus;
    const finalTerminalFail = effectiveTerminalFail || finalStatus === 'timeout';
    const finalMsg =
      !effectiveTerminalFail && expiredPrompt
        ? 'Payment prompt timed out before PIN approval. Upload cancelled — please try again.'
        : failMsg;

    tx.status = finalStatus;
    tx.workflowStatus = finalTerminalFail ? 'PAYMENT_FAILED' : 'PENDING_PAYMENT';
    tx.failureReason = finalTerminalFail ? finalMsg : undefined;
    tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
    tx.statusMessage = finalMsg;
    tx.gatewayResponse = gw.raw;
    tx.updatedAt = nowIso;
    writeLedger(ledger);
    if ((finalTerminalFail && prevStatus !== finalStatus) || (!keepPrevFailure && prevStatus !== finalStatus)) {
      await saveLipilaTxToSupabase(tx, undefined, req.authToken);
      await persistLipilaTxToFirestore(tx, req.authToken);
      broadcastPaymentSync(tx);
    }

    res.json({
      status: tx.status,
      workflowStatus: tx.workflowStatus,
      failureReason: tx.failureReason,
      verified: false,
      expiredPrompt: finalStatus === 'timeout',
      paymentReference: tx.paymentReference,
      providerTransactionId: tx.providerTransactionId,
      amount: expectedTxAmount,
      currency: tx.currency,
      method: tx.paymentMethod,
      message: finalMsg,
      error: finalTerminalFail ? finalMsg : undefined,
    });
  }));

  app.post('/api/payments/lipila/consume-video-proof', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (isVerifiedAdminRequest(req)) {
      res.json({ ok: true, adminBypass: true, paymentReference: 'ADMIN-FREE' });
      return;
    }
    const { uploadAuthToken, contentId } = req.body || {};
    const livePricing = await getDynamicUploadPricing(extractSupabaseToken(req) || req.authToken);
    const check = await verifyUploadAuthTokenWithStore(uploadAuthToken, req.uid || '', 'video', {
      currentRequiredFeeZmw: livePricing.effectiveVideoFeeZmw,
      authToken: req.authToken,
    });
    if (!check.ok || !check.payload) {
      res.status(402).json({ error: check.error || `Verified K${livePricing.effectiveVideoFeeZmw} payment receipt required.` });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const ledger = readLedger();
    let tx = ledger.transactions[check.payload.paymentReference];
    if (!tx) {
      const sbStore = await readLipilaTxStoreFromSupabase(req.authToken);
      tx = sbStore.transactions[check.payload.paymentReference];
    }
    if (tx) {
      if (tx.status !== 'paid') {
        res.status(402).json({ error: tx.failureReason || 'Video upload rejected: Lipila payment is not verified.' });
        return;
      }
      if (tx.consumedByMedia && !tx.mediaProcessingFailed && (!contentId || tx.contentId !== String(contentId).trim())) {
        res.status(402).json({ error: 'This payment receipt has already been used for a completed video upload.' });
        return;
      }
      tx.consumedByMedia = true;
      tx.mediaProcessingFailed = false;
      tx.mediaError = undefined;
      tx.workflowStatus = 'UPLOAD_COMPLETED';
      tx.uploadProgress = 100;
      if (typeof contentId === 'string' && contentId.trim()) {
        tx.contentId = contentId.trim().slice(0, 120);
      }
      tx.updatedAt = new Date().toISOString();
      ledger.transactions[tx.paymentReference] = tx;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
      broadcastPaymentSync(tx);
    }
    res.json({ ok: true, paymentReference: check.payload.paymentReference, workflowStatus: 'UPLOAD_COMPLETED' });
  }));

  // Track artist upload processing stages (idempotent, never downgrades paid status)
  app.post('/api/payments/lipila/upload-stage', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const { paymentReference, uploadAuthToken, stage, progress, contentId, errorMessage, title } = req.body || {};
    const cleanRef = typeof paymentReference === 'string' ? paymentReference.trim() : '';
    if (!cleanRef) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }
    const allowedStages = new Set(['UPLOAD_PROCESSING', 'UPLOAD_COMPLETED', 'UPLOAD_FAILED']);
    if (!allowedStages.has(String(stage))) {
      res.status(400).json({ error: 'Invalid upload workflow stage.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const ledger = readLedger();
    let tx = ledger.transactions[cleanRef];
    if (!tx) {
      const sbStore = await readLipilaTxStoreFromSupabase(req.authToken);
      tx = sbStore.transactions[cleanRef];
    }
    if (!tx) {
      res.status(404).json({ error: 'Payment transaction not found.' });
      return;
    }
    if (tx.userId !== req.uid && !isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Not authorized to update this payment transaction.' });
      return;
    }
    if (tx.status !== 'paid') {
      // Optionally validate signed proof if local/SB state lagged behind webhook
      if (uploadAuthToken) {
        const chk = verifyUploadAuthToken(uploadAuthToken, req.uid || '', tx.uploadType);
        if (!chk.ok || !chk.payload || chk.payload.paymentReference !== cleanRef) {
          res.status(402).json({ error: 'Cannot advance upload workflow before payment is verified.' });
          return;
        }
        tx.status = 'paid';
        tx.verifiedAt = tx.verifiedAt || chk.payload.verifiedAt || new Date().toISOString();
      } else {
        res.status(402).json({ error: 'Cannot advance upload workflow before payment is verified.' });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const nextStage = String(stage) as PaymentUploadWorkflowStatus;
    if (typeof title === 'string' && title.trim()) {
      tx.title = title.trim().slice(0, 200);
    }
    if (nextStage === 'UPLOAD_COMPLETED') {
      tx.consumedByMedia = true;
      tx.mediaProcessingFailed = false;
      tx.mediaError = undefined;
      tx.workflowStatus = 'UPLOAD_COMPLETED';
      tx.uploadProgress = 100;
      if (typeof contentId === 'string' && contentId.trim() && !tx.contentId) {
        tx.contentId = contentId.trim().slice(0, 120);
      }
    } else if (nextStage === 'UPLOAD_FAILED') {
      // Never downgrade payment status or lose paid verification
      tx.mediaProcessingFailed = true;
      tx.consumedByMedia = false;
      tx.workflowStatus = 'UPLOAD_FAILED';
      tx.mediaError = typeof errorMessage === 'string' ? errorMessage.trim().slice(0, 480) : 'Upload processing failed.';
      if (typeof progress === 'number' && Number.isFinite(progress)) {
        tx.uploadProgress = Math.max(0, Math.min(99, Math.round(progress)));
      }
    } else {
      if (tx.workflowStatus !== 'UPLOAD_COMPLETED') {
        tx.workflowStatus = 'UPLOAD_PROCESSING';
        tx.mediaProcessingFailed = false;
        tx.mediaError = undefined;
        if (typeof progress === 'number' && Number.isFinite(progress)) {
          tx.uploadProgress = Math.max(0, Math.min(99, Math.round(progress)));
        }
      }
    }
    tx.updatedAt = nowIso;
    ledger.transactions[cleanRef] = tx;
    writeLedger(ledger);
    await saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
    broadcastPaymentSync(tx);
    res.json({ ok: true, transaction: { ...tx, gatewayResponse: undefined } });
  }));

  // Fetch authenticated user's own payment transactions (for recovery after browser refresh/reopen)
  app.get('/api/payments/lipila/my-transactions', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    await hydrateSupabaseSecretConfig(req.authToken);
    const merged = await mergeLedgerWithSupabase(req.authToken);
    const mine = Object.values(merged.transactions)
      .filter((t) => t.userId === req.uid)
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || ''))
      .map((t) => {
        const wf = derivePaymentWorkflowStatus(t);
        const needsResume = t.status === 'paid' && (!t.consumedByMedia || t.mediaProcessingFailed);
        const proofToken = needsResume
          ? t.uploadAuthProof ||
            mintUploadAuthToken({
              paymentReference: t.paymentReference,
              uploadId: t.uploadId,
              uploadType: t.uploadType,
              userId: t.userId,
              providerTransactionId: t.providerTransactionId || t.paymentReference,
              amount: Number.isFinite(Number(t.amount)) ? Number(t.amount) : DEFAULT_UPLOAD_FEE_ZMW,
              currency: 'ZMW',
              verifiedAt: t.verifiedAt || new Date().toISOString(),
            })
          : undefined;
        return {
          id: t.id,
          paymentReference: t.paymentReference,
          providerTransactionId: t.providerTransactionId,
          uploadId: t.uploadId,
          uploadType: t.uploadType,
          title: t.title,
          amount: t.amount,
          currency: t.currency,
          paymentMethod: t.paymentMethod,
          phoneNumber: t.phoneNumber,
          status: t.status,
          workflowStatus: wf,
          failureReason: t.failureReason,
          statusMessage: t.statusMessage,
          contentId: t.contentId,
          uploadProgress: t.uploadProgress,
          consumedByMedia: Boolean(t.consumedByMedia),
          mediaProcessingFailed: Boolean(t.mediaProcessingFailed),
          mediaError: t.mediaError,
          uploadAuthToken: proofToken,
          verifiedAt: t.verifiedAt,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        };
      });
    res.json({ transactions: mine });
  }));

  function verifyLipilaWebhookAuthenticity(
    req: Request & { rawBody?: Buffer },
    webhookSecret: string
  ): { ok: boolean; reason?: string } {
    if (!webhookSecret || !webhookSecret.trim()) {
      return { ok: true };
    }
    const secret = webhookSecret.trim();

    // 1. Check Svix / Lipila signed webhook headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`)
    const svixId = String(req.headers['webhook-id'] || req.headers['svix-id'] || '').trim();
    const svixTimestamp = String(req.headers['webhook-timestamp'] || req.headers['svix-timestamp'] || '').trim();
    const svixSignature = String(req.headers['webhook-signature'] || req.headers['svix-signature'] || '').trim();

    if (svixSignature && svixId && svixTimestamp) {
      const tsNum = Number(svixTimestamp);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
        return { ok: false, reason: 'Webhook timestamp is outside the 5-minute replay tolerance window.' };
      }
      const rawText = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
      const signedContent = `${svixId}.${svixTimestamp}.${rawText}`;
      const rawSecret = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8');
      const expectedB64 = crypto.createHmac('sha256', rawSecret).update(signedContent).digest('base64');
      const expectedHex = crypto.createHmac('sha256', rawSecret).update(signedContent).digest('hex');

      const candidates = svixSignature.split(/\s+/).filter(Boolean);
      for (const item of candidates) {
        const cleaned = item.includes(',') ? item.split(',').slice(1).join(',') : item.replace(/^sha256=/i, '');
        if (!cleaned) continue;
        for (const expected of [expectedB64, expectedHex]) {
          const bufA = Buffer.from(cleaned, 'utf8');
          const bufB = Buffer.from(expected, 'utf8');
          if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
            return { ok: true };
          }
        }
      }
      return { ok: false, reason: 'Invalid HMAC webhook signature.' };
    }

    // 2. Fallback: direct header secret or HMAC hex over raw body
    const providedHeader = String(
      req.headers['x-webhook-secret'] || req.headers['x-lipila-signature'] || ''
    ).trim();
    if (!providedHeader) {
      return { ok: false, reason: 'Missing webhook verification header.' };
    }

    const bufProvided = Buffer.from(providedHeader, 'utf8');
    const bufSecret = Buffer.from(secret, 'utf8');
    if (bufProvided.length === bufSecret.length && crypto.timingSafeEqual(bufProvided, bufSecret)) {
      return { ok: true };
    }

    if (req.rawBody) {
      const hexDigest = crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
      const cleaned = providedHeader.replace(/^sha256=/i, '');
      const bufCleaned = Buffer.from(cleaned, 'utf8');
      const bufExpected = Buffer.from(hexDigest, 'utf8');
      if (bufCleaned.length === bufExpected.length && crypto.timingSafeEqual(bufCleaned, bufExpected)) {
        return { ok: true };
      }
    }

    return { ok: false, reason: 'Invalid webhook signature.' };
  }

  app.post('/api/payments/lipila/webhook', safeAsync(async (req: Request, res: Response) => {
    const lipilaCfg = getEffectiveLipilaConfig();
    const webhookSecret = lipilaCfg.webhookSecret;
    const authCheck = verifyLipilaWebhookAuthenticity(req as Request & { rawBody?: Buffer }, webhookSecret);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.reason || 'Invalid webhook signature.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const payload = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : body;
    const referenceId = String(payload.referenceId || payload.reference || body.referenceId || '').trim();
    const providerTxId = String(payload.transactionId || payload.externalId || payload.id || '').trim();
    const rawStatus = String(payload.status || payload.transactionStatus || body.status || '');
    const eventType = String(body.event || body.eventType || 'payment.update');

    await hydrateSupabaseSecretConfig();
    const ledger = readLedger();
    const sbStore = await readLipilaTxStoreFromSupabase();
    const dedupeKey = `${referenceId}:${providerTxId}:${rawStatus}:${eventType}`;
    const alreadyLogged =
      ledger.webhooks.some((w) => w.dedupeKey === dedupeKey) ||
      sbStore.webhooks.some((w) => w.dedupeKey === dedupeKey);

    if (alreadyLogged) {
      res.json({ received: true, duplicate: true });
      return;
    }

    const isAwardRef = referenceId.startsWith('ZED-NOM-') || referenceId.startsWith('ZED-VOTE-');
    const webhookEventId = `wh_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();

    if (referenceId && !ledger.transactions[referenceId] && sbStore.transactions[referenceId]) {
      ledger.transactions[referenceId] = sbStore.transactions[referenceId];
    }

    const webhookEntry: LipilaWebhookLog = {
      id: webhookEventId,
      dedupeKey,
      paymentReference: referenceId,
      providerTransactionId: providerTxId || undefined,
      eventType,
      status: rawStatus || 'unknown',
      verified: Boolean(referenceId && (ledger.transactions[referenceId] || isAwardRef)),
      payload: body,
      receivedAt: nowIso,
    };
    ledger.webhooks.unshift(webhookEntry);
    if (ledger.webhooks.length > 500) {
      ledger.webhooks = ledger.webhooks.slice(0, 500);
    }

    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        await adminDb.collection('payment_webhook_events').doc(webhookEventId).set({
          id: webhookEventId,
          dedupeKey,
          paymentReference: referenceId,
          providerTransactionId: providerTxId,
          eventType,
          status: rawStatus || 'unknown',
          verified: true,
          receivedAt: nowIso,
          createdAt: FieldValue.serverTimestamp(),
        });
        if (isAwardRef) {
          await adminDb.collection('award_webhook_events').doc(webhookEventId).set({
            id: webhookEventId,
            dedupeKey,
            paymentReference: referenceId,
            providerTransactionId: providerTxId,
            eventType,
            status: rawStatus || 'unknown',
            kind: referenceId.startsWith('ZED-NOM-') ? 'nomination' : 'vote',
            verified: true,
            receivedAt: nowIso,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }

    let updatedUploadTx: LipilaLedgerTransaction | undefined;
    // 1. Upload payment fulfillment (never downgrade an already-paid transaction)
    if (referenceId && ledger.transactions[referenceId]) {
      const tx = ledger.transactions[referenceId];
      if (tx.status !== 'paid' && lipilaCfg.apiKey) {
        const gw = await queryLipilaGatewayTransaction(referenceId, tx.amount, tx.providerTransactionId || providerTxId);
        if (gw.ok && gw.status === 'paid' && gw.currency === 'ZMW' && gw.amount >= tx.amount && gw.providerTransactionId) {
          tx.status = 'paid';
          tx.workflowStatus = 'PAYMENT_SUCCESSFUL';
          tx.failureReason = undefined;
          tx.providerTransactionId = gw.providerTransactionId;
          tx.verifiedAt = nowIso;
          tx.updatedAt = nowIso;
          tx.statusMessage = 'Confirmed via webhook & Lipila status check.';
          tx.uploadAuthProof = mintUploadAuthToken({
            paymentReference: tx.paymentReference,
            uploadId: tx.uploadId,
            uploadType: tx.uploadType,
            userId: tx.userId,
            providerTransactionId: gw.providerTransactionId,
            amount: Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : DEFAULT_UPLOAD_FEE_ZMW,
            currency: 'ZMW',
            verifiedAt: nowIso,
          });
          tx.gatewayResponse = gw.raw;
          updatedUploadTx = tx;
        } else if (gw.ok) {
          const prevWasFail =
            tx.status === 'insufficient_funds' ||
            tx.status === 'declined' ||
            tx.status === 'cancelled' ||
            tx.status === 'timeout' ||
            tx.status === 'failed';
          const isTerminalFail =
            gw.status === 'insufficient_funds' ||
            gw.status === 'declined' ||
            gw.status === 'cancelled' ||
            gw.status === 'timeout' ||
            gw.status === 'failed';
          if (!(prevWasFail && gw.status === 'pending')) {
            tx.status = gw.status;
            tx.workflowStatus = isTerminalFail ? 'PAYMENT_FAILED' : 'PENDING_PAYMENT';
            tx.failureReason = isTerminalFail ? gw.message : undefined;
            tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
            tx.statusMessage = gw.message;
            tx.updatedAt = nowIso;
            tx.gatewayResponse = gw.raw;
            updatedUploadTx = tx;
          }
        } else {
          // Verified webhook payload may report a terminal failure even if Lipila status lookup is temporarily unreachable
          const whMsg = String(payload.failureReason || payload.reason || payload.message || body.message || '');
          const whStatus = classifyLipilaGatewayStatus(rawStatus, whMsg);
          const whIsTerminalFail =
            whStatus === 'insufficient_funds' ||
            whStatus === 'declined' ||
            whStatus === 'cancelled' ||
            whStatus === 'timeout' ||
            whStatus === 'failed';
          if (whIsTerminalFail) {
            tx.status = whStatus;
            tx.workflowStatus = 'PAYMENT_FAILED';
            tx.failureReason = whMsg || `Payment ${whStatus} (reported by Lipila webhook).`;
            tx.providerTransactionId = providerTxId || tx.providerTransactionId;
            tx.statusMessage = tx.failureReason;
            tx.updatedAt = nowIso;
            tx.gatewayResponse = body;
            updatedUploadTx = tx;
          }
        }
      }
    }

    // 2. Local Awards nomination / vote fulfillment (always re-verify via Lipila API)
    if (referenceId && isAwardRef && lipilaCfg.apiKey) {
      try {
        if (referenceId.startsWith('ZED-NOM-')) {
          await verifyAndFulfillNomineeRegistration(referenceId);
        } else if (referenceId.startsWith('ZED-VOTE-')) {
          await verifyAndFulfillPublicVote(referenceId);
        }
      } catch (err) {
        console.warn('[lipila-webhook] Award fulfillment check failed:', err);
      }
    }

    // 2.5. 1-Year Artist Membership fulfillment (always re-verify via Lipila API)
    if (referenceId && referenceId.startsWith('ZED-MEM-') && lipilaCfg.apiKey) {
      try {
        const memTx = await getMembershipTransaction(referenceId);
        if (memTx && memTx.status !== 'paid') {
          const gw = await queryLipilaGatewayTransaction(referenceId, memTx.amount, memTx.providerTransactionId || providerTxId);
          if (gw.ok && gw.status === 'paid' && gw.amount >= memTx.amount) {
            memTx.status = 'paid';
            memTx.providerTransactionId = gw.providerTransactionId || providerTxId;
            memTx.verifiedAt = nowIso;
            memTx.updatedAt = nowIso;
            memTx.statusMessage = 'Membership payment confirmed via webhook.';
            await saveMembershipTransaction(memTx);
            await activateArtistMembership({
              userId: memTx.userId,
              email: memTx.email,
              displayName: memTx.displayName,
              amountPaidZmw: memTx.amount,
              paymentReference: memTx.paymentReference,
              providerTransactionId: memTx.providerTransactionId,
              durationDays: 365,
              freeArtworksTotal: 3,
            });
            void sendWebPushToTopic('admin', {
              title: `New 1-Year Member: K${memTx.amount} ZMW`,
              body: `${memTx.displayName || memTx.email} activated 1-Year Artist Membership via ${memTx.method}.`,
              url: '/admin',
              category: 'membership',
              tag: `mem-${memTx.paymentReference}`,
            }).catch(() => {});
            void recordServerActivityLog({
              actionType: 'membership_activated',
              userId: memTx.userId,
              targetType: 'membership',
              affectedRecordId: memTx.paymentReference,
              details: `${memTx.displayName || memTx.email} activated 1-Year Artist Membership (K${memTx.amount} ZMW) via ${memTx.method}.`,
              newValues: JSON.stringify({ amount: memTx.amount, method: memTx.method, status: 'paid' }),
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[lipila-webhook] Membership fulfillment check failed:', err);
      }
    }

    // 2.6. Real-time contribution fulfillment (always re-verify via Lipila API)
    if (referenceId && referenceId.startsWith('ZED-CONTRIB-') && lipilaCfg.apiKey) {
      try {
        const contribTx = await getContributionTx(referenceId);
        if (contribTx && contribTx.status !== 'paid') {
          const gw = await queryLipilaGatewayTransaction(referenceId, contribTx.localAmount, contribTx.providerTransactionId || providerTxId);
          if (gw.ok && gw.status === 'paid' && gw.amount >= Math.min(contribTx.localAmount, contribTx.amountZmw)) {
            contribTx.status = 'paid';
            contribTx.providerTransactionId = gw.providerTransactionId || providerTxId;
            contribTx.verifiedAt = nowIso;
            contribTx.updatedAt = nowIso;
            contribTx.statusMessage = 'Contribution confirmed via webhook.';
            await saveContributionTx(contribTx);
            void sendWebPushToTopic('admin', {
              title: `New Contribution: ${contribTx.currency} ${contribTx.localAmount}`,
              body: `${contribTx.supporterName} contributed via ${contribTx.method} (${contribTx.countryName}).`,
              url: '/admin',
              category: 'payment',
              tag: `contrib-${contribTx.paymentReference}`,
            }).catch(() => {});
            void recordServerActivityLog({
              actionType: 'contribution_received',
              userId: contribTx.userId || 'supporter',
              targetType: 'contribution',
              affectedRecordId: contribTx.paymentReference,
              details: `${contribTx.supporterName} contributed ${contribTx.currency} ${contribTx.localAmount} (≈ K${contribTx.amountZmw} ZMW) via ${contribTx.method} from ${contribTx.countryName}.`,
              newValues: JSON.stringify({
                amountZmw: contribTx.amountZmw,
                localAmount: contribTx.localAmount,
                currency: contribTx.currency,
                method: contribTx.method,
                country: contribTx.countryName,
                status: 'paid',
              }),
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[lipila-webhook] Contribution fulfillment check failed:', err);
      }
    }

    // 2.7. RouteNote Permanent Distribution Access (K150 once-off) — always re-verify via Lipila API
    if (referenceId && referenceId.startsWith('ZED-RN-') && lipilaCfg.apiKey) {
      try {
        const rnTx = await getRouteNoteTransaction(referenceId);
        if (rnTx && rnTx.status !== 'paid') {
          const gw = await queryLipilaGatewayTransaction(
            referenceId,
            ROUTENOTE_ACCESS_FEE_ZMW,
            rnTx.providerTransactionId || providerTxId
          );
          if (
            gw.ok &&
            gw.status === 'paid' &&
            gw.amount >= ROUTENOTE_ACCESS_FEE_ZMW &&
            (!gw.currency || gw.currency.toUpperCase() === ROUTENOTE_CURRENCY)
          ) {
            rnTx.status = 'paid';
            rnTx.providerTransactionId = gw.providerTransactionId || providerTxId || rnTx.providerTransactionId;
            rnTx.verifiedAt = nowIso;
            rnTx.updatedAt = nowIso;
            rnTx.statusMessage = 'RouteNote K150 permanent access verified via Lipila webhook.';
            await saveRouteNoteTransaction(rnTx);
            const grantRes = await grantPermanentRouteNoteAccessFromVerifiedPayment({
              tx: rnTx,
              providerTransactionId: rnTx.providerTransactionId,
            });
            if (grantRes.ok) {
              void sendWebPushToTopic('admin', {
                title: `RouteNote Unlocked: K${ROUTENOTE_ACCESS_FEE_ZMW} ZMW`,
                body: `${rnTx.displayName || rnTx.userEmail} permanently unlocked RouteNote Distribution access via ${rnTx.paymentMethod}.`,
                url: '/admin',
                category: 'payment',
                tag: `rn-${rnTx.paymentReference}`,
              }).catch(() => {});
              void recordServerActivityLog({
                actionType: 'routenote_access_unlocked',
                userId: rnTx.userId,
                targetType: 'routenote_access',
                affectedRecordId: rnTx.paymentReference,
                details: `${rnTx.displayName || rnTx.userEmail} unlocked permanent RouteNote access (K${ROUTENOTE_ACCESS_FEE_ZMW} ZMW) via ${rnTx.paymentMethod}.`,
                newValues: JSON.stringify({
                  amount: ROUTENOTE_ACCESS_FEE_ZMW,
                  currency: ROUTENOTE_CURRENCY,
                  paymentMethod: rnTx.paymentMethod,
                  accessGranted: true,
                  verifiedVia: 'webhook',
                }),
              }).catch(() => {});
            }
          } else if (gw.ok && gw.status !== 'pending') {
            rnTx.status = gw.status;
            rnTx.failureReason = gw.message || `Payment ${gw.status}.`;
            rnTx.statusMessage = rnTx.failureReason;
            rnTx.updatedAt = nowIso;
            await saveRouteNoteTransaction(rnTx);
          }
        }
      } catch (err) {
        console.warn('[lipila-webhook] RouteNote fulfillment check failed:', err);
      }
    }

    writeLedger(ledger);
    await saveLipilaTxToSupabase(updatedUploadTx, webhookEntry).catch(() => {});
    if (updatedUploadTx) {
      await persistLipilaTxToFirestore(updatedUploadTx).catch(() => {});
      broadcastPaymentSync(updatedUploadTx);
      if (updatedUploadTx.status === 'paid') {
        void sendWebPushToTopic('admin', {
          title: `Payment Received: K${updatedUploadTx.amount} ZMW`,
          body: `${updatedUploadTx.userEmail || 'Artist'} paid for ${updatedUploadTx.uploadType}${updatedUploadTx.title ? ` "${updatedUploadTx.title}"` : ''} via ${updatedUploadTx.paymentMethod}.`,
          url: '/admin',
          category: 'payment',
          tag: `pay-${updatedUploadTx.paymentReference}`,
        }).catch(() => {});
        void recordServerActivityLog({
          actionType: 'payment_confirmed',
          userId: updatedUploadTx.userId,
          targetType: updatedUploadTx.uploadType,
          affectedRecordId: updatedUploadTx.paymentReference,
          details: `${updatedUploadTx.userEmail || 'Artist'} paid K${updatedUploadTx.amount} ZMW for ${updatedUploadTx.uploadType} via ${updatedUploadTx.paymentMethod} (webhook).`,
          newValues: JSON.stringify({ amount: updatedUploadTx.amount, currency: updatedUploadTx.currency, method: updatedUploadTx.paymentMethod, status: 'paid' }),
        }).catch(() => {});
      }
    }
    res.json({ received: true });
  }));

  function buildLipilaConfigResponse(
    req: Request,
    cfg: EffectiveLipilaConfig,
    extra: {
      saved?: boolean;
      persistedDurably?: boolean;
      storageBackend?: string;
      persistenceWarning?: string;
    } = {}
  ) {
    const adminSdk = getAdminSdkStatus();
    const origin = `${req.protocol}://${req.get('host') || 'zedvevo.xyz'}`;
    const recommendedUrl = `${origin}/api/payments/lipila/webhook`;
    const hasEnvFallback = Boolean(process.env.LIPILA_API_KEY);
    return {
      ...extra,
      enabled: cfg.enabled,
      apiUrl: cfg.apiUrl,
      merchantId: cfg.merchantId,
      merchantChatId: cfg.merchantChatId,
      currency: cfg.currency,
      verificationMode: cfg.verificationMode,
      webhookUrl: cfg.webhookUrl || recommendedUrl,
      callbackUrlRecommended: recommendedUrl,
      defaultWebhookUrl: recommendedUrl,
      hasApiKey: Boolean(cfg.apiKey),
      hasApiSecret: Boolean(cfg.apiSecret),
      hasWebhookSecret: Boolean(cfg.webhookSecret),
      apiKeyMasked: maskSecretKey(cfg.apiKey),
      webhookSecretMasked: maskSecretKey(cfg.webhookSecret),
      adminSdkReady: adminSdk.initialized,
      credentialSource: adminSdk.credentialSource,
      hasEnvFallback,
      updatedAt: cfg.updatedAt || '',
      updatedBy: cfg.updatedBy || '',
    };
  }

  app.get('/api/admin/lipila/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can inspect Lipila gateway settings.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await hydrateLipilaConfigFromFirestore(req.authToken, sbToken);
    const cfg = getEffectiveLipilaConfig();
    res.json(buildLipilaConfigResponse(req, cfg));
  }));

  app.post('/api/admin/lipila/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update Lipila gateway settings.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await hydrateLipilaConfigFromFirestore(req.authToken, sbToken);
    const existing = readStoredLipilaConfig();
    const body = (req.body || {}) as Record<string, unknown>;

    const apiUrlRaw = typeof body.apiUrl === 'string' ? body.apiUrl.trim() : '';
    if (apiUrlRaw) {
      try {
        const parsed = new URL(apiUrlRaw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          res.status(400).json({ error: 'Lipila API URL must use https:// or http://.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Enter a valid Lipila API URL.' });
        return;
      }
    }

    const webhookUrlRaw = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
    if (webhookUrlRaw) {
      try {
        const parsed = new URL(webhookUrlRaw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          res.status(400).json({ error: 'Webhook URL must use https:// or http://.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Enter a valid Webhook URL.' });
        return;
      }
    }

    const submittedApiKey = typeof body.apiKey === 'string' ? sanitizeCredentialInput(body.apiKey) : '';
    const submittedApiSecret = typeof body.apiSecret === 'string' ? sanitizeCredentialInput(body.apiSecret) : '';
    const submittedWebhookSecret = typeof body.webhookSecret === 'string' ? sanitizeCredentialInput(body.webhookSecret) : '';

    const nextCfg: StoredLipilaAdminConfig = {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : existing.enabled ?? true,
      apiUrl: normalizeLipilaApiUrl(apiUrlRaw || existing.apiUrl),
      apiKey:
        submittedApiKey
          ? submittedApiKey
          : body.clearApiKey === true
          ? ''
          : existing.apiKey,
      apiSecret:
        submittedApiSecret
          ? submittedApiSecret
          : body.clearApiSecret === true
          ? ''
          : existing.apiSecret,
      webhookSecret:
        submittedWebhookSecret
          ? submittedWebhookSecret
          : body.clearWebhookSecret === true
          ? ''
          : existing.webhookSecret,
      webhookUrl: typeof body.webhookUrl === 'string' ? webhookUrlRaw : existing.webhookUrl,
      merchantId: typeof body.merchantId === 'string' ? body.merchantId.trim().slice(0, 120) : existing.merchantId,
      merchantChatId: typeof body.merchantChatId === 'string' ? body.merchantChatId.trim().slice(0, 120) : existing.merchantChatId,
      currency:
        typeof body.currency === 'string' && /^[A-Za-z]{3}$/.test(body.currency.trim())
          ? body.currency.trim().toUpperCase()
          : existing.currency || 'ZMW',
      verificationMode:
        typeof body.verificationMode === 'string'
          ? normalizeVerificationMode(body.verificationMode)
          : normalizeVerificationMode(existing.verificationMode),
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || 'admin',
    };

    writeStoredLipilaConfig(nextCfg);
    const effective = getEffectiveLipilaConfig();

    const [serverWriteResult, publicMirrorSaved] = await Promise.all([
      writeServerConfigToFirestoreDetailed('lipila', nextCfg, req.userEmail || 'admin', req.authToken, sbToken),
      writeAdminSettingsLipilaPublicToFirestore({
        authToken: req.authToken,
        sbToken,
        lipilaEnabled: effective.enabled,
        apiUrl: effective.apiUrl,
        merchantId: effective.merchantId,
        merchantChatId: effective.merchantChatId,
        currency: effective.currency,
        verificationMode: effective.verificationMode,
        webhookUrl: effective.webhookUrl,
        hasApiKey: Boolean(effective.apiKey),
        hasWebhookSecret: Boolean(effective.webhookSecret),
      }),
    ]);

    const firestoreSaved = serverWriteResult.ok;
    const hasSecretsSubmitted = Boolean(submittedApiKey || submittedApiSecret || submittedWebhookSecret);

    if (!firestoreSaved && process.env.VERCEL && hasSecretsSubmitted && !process.env.LIPILA_API_KEY) {
      res.status(500).json({
        error: DISABLE_FIRESTORE_DB
          ? `Could not persist Lipila secrets to Supabase (${serverWriteResult.error || 'write permission required'}). Configure SUPABASE_SECRET_KEY or LIPILA_API_KEY / LIPILA_WEBHOOK_SECRET in Vercel Environment Variables.`
          : `Could not persist Lipila secrets to Firestore (${serverWriteResult.error || 'permission denied'}). Add FIREBASE_SERVICE_ACCOUNT_JSON or LIPILA_API_KEY / LIPILA_WEBHOOK_SECRET in Vercel Environment Variables, or deploy updated firestore.rules.`,
      });
      return;
    }

    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Updated Lipila Gateway Config',
      targetType: 'lipila_config',
      targetId: 'lipila',
      details: `enabled=${effective.enabled}, apiUrl=${effective.apiUrl}, durable=${firestoreSaved}, backend=${serverWriteResult.backend || 'local'}`,
    });

    const persistenceWarning = !firestoreSaved
      ? DISABLE_FIRESTORE_DB
        ? publicMirrorSaved
          ? `Public gateway metadata saved to Supabase app_settings, but encrypted secret storage requires SUPABASE_SECRET_KEY or Admin Supabase sign-in (${serverWriteResult.error || 'write key missing'}).`
          : `Saved in active server runtime${process.env.LIPILA_API_KEY ? ' (environment variable fallback active)' : ''}; configure SUPABASE_SECRET_KEY (or sign into Supabase in Admin -> Supabase Sync) for multi-instance persistence.`
        : publicMirrorSaved
          ? `Public gateway metadata saved to Firestore, but encrypted secret storage requires deployed firestore.rules or FIREBASE_SERVICE_ACCOUNT_JSON (${serverWriteResult.error || 'permission check'}).`
          : `Saved in active server runtime${process.env.LIPILA_API_KEY ? ' (environment variable fallback active)' : ''}; configure FIREBASE_SERVICE_ACCOUNT_JSON or deploy firestore.rules for multi-instance persistence.`
      : undefined;

    res.json(
      buildLipilaConfigResponse(req, effective, {
        saved: true,
        persistedDurably: firestoreSaved || publicMirrorSaved,
        storageBackend:
          serverWriteResult.backend ||
          (publicMirrorSaved ? (DISABLE_FIRESTORE_DB ? 'supabase_app_settings' : 'adminSettings') : 'runtime_only'),
        persistenceWarning,
      })
    );
  }));

  app.post('/api/admin/lipila/test', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can run Lipila connection tests.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await hydrateLipilaConfigFromFirestore(req.authToken, sbToken);
    const cfg = getEffectiveLipilaConfig();
    if (!cfg.apiKey) {
      res.status(400).json({
        ok: false,
        reachable: false,
        authenticated: false,
        message: 'Lipila API Key is required before testing connectivity.',
      });
      return;
    }
    const baseUrl = normalizeLipilaApiUrl(cfg.apiUrl);
    const testEndpoints = [
      `${baseUrl}/collections/check-status?referenceId=ZED-HEALTH-TEST`,
      `${baseUrl}/collections/status/ZED-HEALTH-TEST`,
    ];
    try {
      let lastRes: globalThis.Response | null = null;
      let usedEndpoint = testEndpoints[0];
      for (const endpoint of testEndpoints) {
        usedEndpoint = endpoint;
        const attempt = await fetch(endpoint, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cfg.apiKey,
            ...(cfg.apiSecret ? { 'x-api-secret': cfg.apiSecret } : {}),
          },
          signal: AbortSignal.timeout(10_000),
        });
        lastRes = attempt;
        if (attempt.status !== 405) break;
      }
      if (!lastRes) {
        throw new Error('No response from Lipila API.');
      }
      if (lastRes.status === 401 || lastRes.status === 403) {
        res.json({
          ok: false,
          reachable: true,
          authenticated: false,
          httpStatus: lastRes.status,
          endpoint: usedEndpoint,
          message: `Connected to ${baseUrl}, but Lipila rejected the API key or secret (HTTP ${lastRes.status}).`,
        });
        return;
      }
      res.json({
        ok: lastRes.status === 200 || lastRes.status === 404 || lastRes.status === 400,
        reachable: true,
        authenticated: lastRes.status === 200 || lastRes.status === 404 || lastRes.status === 400,
        httpStatus: lastRes.status,
        endpoint: usedEndpoint,
        message:
          lastRes.status === 200 || lastRes.status === 404 || lastRes.status === 400
            ? `Successfully reached Lipila gateway (${baseUrl}) and authenticated API key.`
            : `Lipila responded with HTTP ${lastRes.status}. Verify API URL and gateway permissions.`,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        reachable: false,
        authenticated: false,
        message: err instanceof Error ? `Network failure reaching Lipila: ${err.message}` : 'Unable to reach Lipila API URL.',
      });
    }
  }));

  app.get('/api/admin/storage-stats', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can view server storage usage.' });
      return;
    }
    try {
      const entries = await fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
      let totalBytes = 0;
      let totalFiles = 0;
      let audioCount = 0;
      let audioBytes = 0;
      let videoCount = 0;
      let videoBytes = 0;
      let imageCount = 0;
      let imageBytes = 0;
      let otherCount = 0;
      let otherBytes = 0;

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        totalFiles += 1;
        const fullPath = path.join(UPLOADS_DIR, entry.name);
        const stat = await fs.promises.stat(fullPath).catch(() => null);
        const sz = stat ? stat.size : 0;
        totalBytes += sz;
        const ext = path.extname(entry.name).toLowerCase();
        if (['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac'].includes(ext)) {
          audioCount += 1;
          audioBytes += sz;
        } else if (['.mp4', '.mov', '.webm'].includes(ext)) {
          videoCount += 1;
          videoBytes += sz;
        } else if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
          imageCount += 1;
          imageBytes += sz;
        } else {
          otherCount += 1;
          otherBytes += sz;
        }
      }

      res.json({
        uploadsDir: UPLOADS_DIR,
        totalFiles,
        totalBytes,
        audioCount,
        audioBytes,
        videoCount,
        videoBytes,
        imageCount,
        imageBytes,
        otherCount,
        otherBytes,
      });
    } catch {
      res.status(500).json({ error: 'Failed to inspect server storage directory.' });
    }
  }));

  app.get('/api/payments/lipila/ledger', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can inspect payment ledger data.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);
    const [merged, memTxs, contribTxs, rnTxs] = await Promise.all([
      mergeLedgerWithSupabase(req.authToken, sbToken),
      listAllMembershipTxs(sbToken).catch(() => []),
      listAllContributionTxs(sbToken).catch(() => []),
      listAllRouteNoteTransactions(sbToken).catch(() => []),
    ]);
    const uploadRows = Object.values(merged.transactions).map((t) => ({
      ...t,
      workflowStatus: derivePaymentWorkflowStatus(t),
      gatewayResponse: undefined,
    }));
    const memRows = memTxs.map((m) => ({
      id: m.paymentReference,
      paymentReference: m.paymentReference,
      providerTransactionId: m.providerTransactionId,
      userId: m.userId,
      userEmail: m.email,
      uploadId: 'membership_1y',
      uploadType: 'membership' as const,
      title: `1-Year Membership · ${m.displayName || m.email || 'Artist'}`,
      amount: m.amount,
      currency: m.currency || 'ZMW',
      paymentMethod: m.method || 'Mobile Money',
      phoneNumber: m.phoneNumber || '',
      status: m.status,
      statusMessage: m.statusMessage,
      failureReason: m.failureReason,
      verifiedAt: m.verifiedAt,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      workflowStatus:
        m.status === 'paid'
          ? 'UPLOAD_COMPLETED'
          : m.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
    }));
    const contribRows = contribTxs.map((c) => ({
      id: c.paymentReference,
      paymentReference: c.paymentReference,
      providerTransactionId: c.providerTransactionId,
      userId: c.userId || '',
      userEmail: c.supporterEmail || '',
      uploadId: 'contribution',
      uploadType: 'contribution' as const,
      title: `Contribution · ${c.supporterName || 'Supporter'}`,
      amount: c.amountZmw || c.localAmount || 0,
      currency: c.currency || 'ZMW',
      paymentMethod: c.method || 'Mobile Money',
      phoneNumber: c.phoneNumber || '',
      status: c.status,
      statusMessage: c.statusMessage,
      failureReason: c.failureReason,
      verifiedAt: c.verifiedAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      workflowStatus:
        c.status === 'paid'
          ? 'UPLOAD_COMPLETED'
          : c.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
    }));
    const rnRows = rnTxs.map((r) => ({
      id: r.paymentReference,
      paymentReference: r.paymentReference,
      providerTransactionId: r.providerTransactionId,
      userId: r.userId || '',
      userEmail: r.userEmail || '',
      uploadId: 'routenote_access',
      uploadType: 'routenote' as const,
      title: `RouteNote Access · ${r.displayName || r.userEmail || 'Artist'}`,
      amount: r.amount,
      currency: r.currency || 'ZMW',
      paymentMethod: r.paymentMethod || 'Mobile Money',
      phoneNumber: r.phoneNumber || '',
      status: r.status,
      statusMessage: r.statusMessage,
      failureReason: r.failureReason,
      verifiedAt: r.verifiedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      workflowStatus:
        r.status === 'paid'
          ? 'UPLOAD_COMPLETED'
          : r.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
    }));
    const seenRefs = new Set<string>();
    const transactions = [...uploadRows, ...memRows, ...contribRows, ...rnRows]
      .filter((row) => {
        const ref = String(row.paymentReference || row.id || '');
        if (!ref || seenRefs.has(ref)) return false;
        seenRefs.add(ref);
        return true;
      })
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || ''));

    const summary = {
      successful: transactions.filter((t) => t.status === 'paid').length,
      failed: transactions.filter((t) =>
        ['failed', 'insufficient_funds', 'declined', 'timeout'].includes(t.status)
      ).length,
      cancelled: transactions.filter((t) => t.status === 'cancelled').length,
      pending: transactions.filter((t) => t.status === 'pending').length,
      awaitingProcessing: transactions.filter(
        (t) =>
          t.status === 'paid' &&
          !('consumedByMedia' in t && t.consumedByMedia) &&
          !('mediaProcessingFailed' in t && t.mediaProcessingFailed) &&
          t.workflowStatus !== 'UPLOAD_COMPLETED'
      ).length,
      completedUploads: transactions.filter((t) => t.workflowStatus === 'UPLOAD_COMPLETED').length,
      failedUploads: transactions.filter(
        (t) =>
          t.status === 'paid' &&
          (('mediaProcessingFailed' in t && t.mediaProcessingFailed) || t.workflowStatus === 'UPLOAD_FAILED')
      ).length,
    };

    res.json({
      transactions,
      webhooks: merged.webhooks,
      summary,
    });
  }));

  app.post('/api/payments/lipila/reconcile/:referenceId', requireFirebaseAuth, paymentRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can reconcile Lipila payments.' });
      return;
    }
    const referenceId = String(req.params.referenceId || '').trim();
    await hydrateSupabaseSecretConfig(req.authToken);
    const ledger = readLedger();
    let tx = ledger.transactions[referenceId];
    if (!tx) {
      const sbStore = await readLipilaTxStoreFromSupabase(req.authToken, extractSupabaseToken(req));
      tx = sbStore.transactions[referenceId];
    }
    if (!tx) {
      res.status(404).json({ error: 'Transaction reference not found in server ledger.' });
      return;
    }
    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.apiKey) {
      res.status(503).json({ error: 'Lipila.io server credentials are required to reconcile with the gateway.' });
      return;
    }
    const pricing = await getDynamicUploadPricing(extractSupabaseToken(req) || req.authToken);
    const expectedTxAmount =
      Number.isFinite(Number(tx.amount)) && Number(tx.amount) >= 0
        ? Number(tx.amount)
        : tx.uploadType === 'video'
          ? pricing.effectiveVideoFeeZmw
          : pricing.effectiveSongFeeZmw;
    const gw = await queryLipilaGatewayTransaction(referenceId, expectedTxAmount, tx.providerTransactionId);
    const nowIso = new Date().toISOString();
    if (!gw.ok) {
      res.status(502).json({ error: gw.message || 'Lipila gateway query failed.' });
      return;
    }
    // Never downgrade an already verified paid transaction
    if (tx.status !== 'paid') {
      const isTerminalFail =
        gw.status === 'insufficient_funds' ||
        gw.status === 'declined' ||
        gw.status === 'cancelled' ||
        gw.status === 'timeout' ||
        gw.status === 'failed';
      tx.status = gw.status;
      tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
      tx.statusMessage = gw.message;
      tx.failureReason = isTerminalFail ? gw.message : undefined;
      tx.gatewayResponse = gw.raw;
      tx.updatedAt = nowIso;
      if (gw.status === 'paid' && gw.currency === 'ZMW' && gw.amount >= expectedTxAmount && gw.providerTransactionId) {
        tx.verifiedAt = tx.verifiedAt || nowIso;
        tx.workflowStatus = 'PAYMENT_SUCCESSFUL';
        tx.uploadAuthProof =
          tx.uploadAuthProof ||
          mintUploadAuthToken({
            paymentReference: tx.paymentReference,
            uploadId: tx.uploadId,
            uploadType: tx.uploadType,
            userId: tx.userId,
            providerTransactionId: gw.providerTransactionId,
            amount: expectedTxAmount,
            currency: 'ZMW',
            verifiedAt: tx.verifiedAt,
          });
      } else {
        tx.workflowStatus = isTerminalFail ? 'PAYMENT_FAILED' : 'PENDING_PAYMENT';
      }
      ledger.transactions[referenceId] = tx;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(tx, undefined, req.authToken, extractSupabaseToken(req)).catch(() => {});
      await persistLipilaTxToFirestore(tx, req.authToken).catch(() => {});
      broadcastPaymentSync(tx);
    }
    res.json({ transaction: { ...tx, workflowStatus: derivePaymentWorkflowStatus(tx), gatewayResponse: undefined } });
  }));

  function formatIsoDuration(iso?: string): string {
    if (!iso) return '';
    const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return '';
    const hours = Number(match[1] || 0);
    const mins = Number(match[2] || 0);
    const secs = Number(match[3] || 0);
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function extractYouTubeId(input: string): string | null {
    const trimmed = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.includes('youtu.be')) {
        const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
        return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      if (parsed.hostname.includes('youtube.com')) {
        const vParam = parsed.searchParams.get('v');
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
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

  function parseViewCountText(text?: string): number {
    if (!text) return 0;
    const clean = text.replace(/views?/gi, '').trim().toUpperCase();
    const numeric = parseFloat(clean.replace(/,/g, ''));
    if (!Number.isFinite(numeric)) return 0;
    if (clean.includes('BILLION') || /\bB\b|[\d.]B/.test(clean)) return Math.round(numeric * 1_000_000_000);
    if (clean.includes('MILLION') || /\bM\b|[\d.]M/.test(clean)) return Math.round(numeric * 1_000_000);
    if (clean.includes('THOUSAND') || /\bK\b|[\d.]K/.test(clean)) return Math.round(numeric * 1_000);
    return Math.round(numeric);
  }

  function extractYtInitialData(html: string): Record<string, unknown> | null {
    const marker = 'var ytInitialData = ';
    const startMarkerIdx = html.indexOf(marker);
    if (startMarkerIdx === -1) return null;
    const jsonStart = html.indexOf('{', startMarkerIdx + marker.length);
    if (jsonStart === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(jsonStart, i + 1)) as Record<string, unknown>;
            } catch {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  interface DiscoveredYouTubeVideo {
    youtubeId: string;
    title: string;
    description: string;
    thumbnailUrl: string;
    channelTitle: string;
    publishedAt: string;
    duration: string;
    viewCount: number;
    likeCount: number;
    privacyStatus: string;
  }

  function collectVideoRenderers(node: unknown, out: DiscoveredYouTubeVideo[], seen: Set<string>, maxItems = 60) {
    if (!node || typeof node !== 'object' || out.length >= maxItems) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        collectVideoRenderers(item, out, seen, maxItems);
        if (out.length >= maxItems) break;
      }
      return;
    }

    const record = node as Record<string, unknown>;
    const lockup = record.lockupViewModel;
    if (lockup && typeof lockup === 'object') {
      const lm = lockup as {
        contentId?: string;
        contentType?: string;
        contentImage?: {
          thumbnailViewModel?: {
            image?: { sources?: Array<{ url?: string }> };
            overlays?: Array<{
              thumbnailBottomOverlayViewModel?: {
                badges?: Array<{
                  thumbnailBadgeViewModel?: { text?: string };
                }>;
              };
            }>;
          };
        };
        metadata?: {
          lockupMetadataViewModel?: {
            title?: { content?: string };
            metadata?: {
              contentMetadataViewModel?: {
                metadataRows?: Array<{
                  metadataParts?: Array<{
                    text?: { content?: string };
                    accessibilityLabel?: string;
                    leadingIcon?: { name?: string };
                  }>;
                }>;
              };
            };
          };
        };
      };
      const id = lm.contentId;
      const isVideoType = !lm.contentType || lm.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO';
      if (isVideoType && typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        const title = lm.metadata?.lockupMetadataViewModel?.title?.content?.trim() || '';
        const sources = lm.contentImage?.thumbnailViewModel?.image?.sources || [];
        const rawThumb = sources[sources.length - 1]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        const thumbnailUrl = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;
        let duration = '';
        for (const ov of lm.contentImage?.thumbnailViewModel?.overlays || []) {
          const badges = ov?.thumbnailBottomOverlayViewModel?.badges || [];
          for (const b of badges) {
            const txt = b?.thumbnailBadgeViewModel?.text?.trim();
            if (txt && /\d:\d/.test(txt)) {
              duration = txt;
              break;
            }
          }
          if (duration) break;
        }
        let viewCount = 0;
        let publishedAt = '';
        for (const row of lm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || []) {
          for (const part of row?.metadataParts || []) {
            const textContent = part?.text?.content?.trim() || '';
            const a11y = part?.accessibilityLabel?.trim() || '';
            if (
              part?.leadingIcon?.name === 'PLAY_ARROW_OUTLINED' ||
              /views?/i.test(a11y) ||
              /views?/i.test(textContent)
            ) {
              viewCount = Math.max(viewCount, parseViewCountText(a11y || textContent));
            } else if (/ago/i.test(textContent) || /ago/i.test(a11y)) {
              if (!publishedAt) publishedAt = textContent;
            }
          }
        }
        if (title) {
          out.push({
            youtubeId: id,
            title,
            description: '',
            thumbnailUrl,
            channelTitle: 'YouTube',
            publishedAt,
            duration,
            viewCount,
            likeCount: 0,
            privacyStatus: 'public',
          });
        }
      }
      return;
    }

    const rawRenderer = record.videoRenderer || record.gridVideoRenderer;
    if (rawRenderer && typeof rawRenderer === 'object') {
      const vr = rawRenderer as {
        videoId?: string;
        title?: { runs?: Array<{ text?: string }>; simpleText?: string };
        descriptionSnippet?: { runs?: Array<{ text?: string }> };
        detailedMetadataSnippets?: Array<{ snippetText?: { runs?: Array<{ text?: string }> } }>;
        thumbnail?: { thumbnails?: Array<{ url?: string }> };
        ownerText?: { runs?: Array<{ text?: string }> };
        longBylineText?: { runs?: Array<{ text?: string }> };
        shortBylineText?: { runs?: Array<{ text?: string }> };
        publishedTimeText?: { simpleText?: string };
        lengthText?: { simpleText?: string };
        viewCountText?: { simpleText?: string };
      };
      const id = vr.videoId;
      if (typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        const title =
          vr.title?.runs?.map((r) => r.text || '').join('').trim() ||
          vr.title?.simpleText?.trim() ||
          '';
        const description =
          vr.detailedMetadataSnippets?.[0]?.snippetText?.runs?.map((r) => r.text || '').join('') ||
          vr.descriptionSnippet?.runs?.map((r) => r.text || '').join('') ||
          '';
        const thumbs = Array.isArray(vr.thumbnail?.thumbnails) ? vr.thumbnail.thumbnails : [];
        const rawThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        const thumbnailUrl = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;
        const channelTitle =
          vr.ownerText?.runs?.[0]?.text ||
          vr.longBylineText?.runs?.[0]?.text ||
          vr.shortBylineText?.runs?.[0]?.text ||
          'YouTube';

        if (title) {
          out.push({
            youtubeId: id,
            title,
            description,
            thumbnailUrl,
            channelTitle,
            publishedAt: vr.publishedTimeText?.simpleText || '',
            duration: vr.lengthText?.simpleText || '',
            viewCount: parseViewCountText(vr.viewCountText?.simpleText),
            likeCount: 0,
            privacyStatus: 'public',
          });
        }
      }
      return;
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === 'object') {
        collectVideoRenderers(val, out, seen, maxItems);
        if (out.length >= maxItems) break;
      }
    }
  }

  const ytDiscoverCache = new Map<string, { expiresAt: number; videos: DiscoveredYouTubeVideo[] }>();
  const officialVideosCache: { expiresAt: number; videos: DiscoveredYouTubeVideo[] } = {
    expiresAt: 0,
    videos: [],
  };

  const ZAMBIAN_DISCOVERY_QUERIES = [
    'Zambian music video official',
    'Zed beats Zambian hip hop music video',
    'Zambian Afrobeats new release official video',
    'Kopala swag Zambian music video',
    'Lusaka Zambian gospel music video official',
    'Kalindula Zambian music video',
    'Zambian R&B love song official video',
    'Zambian dancehall music video official',
  ];

  function shuffleVideosFisherYates(list: DiscoveredYouTubeVideo[]): DiscoveredYouTubeVideo[] {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  async function fetchYouTubeSearchBatch(
    searchQuery: string,
    ytToken: string,
    apiKey: string,
    bypassCache: boolean
  ): Promise<{ source: string; videos: DiscoveredYouTubeVideo[] }> {
    const cacheKey = searchQuery.toLowerCase();
    const cached = ytDiscoverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.videos.length > 0 && !bypassCache) {
      return { source: 'cache', videos: cached.videos };
    }

    if (apiKey || ytToken) {
      try {
        const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('videoEmbeddable', 'true');
        searchUrl.searchParams.set('maxResults', '40');
        searchUrl.searchParams.set('q', searchQuery);
        if (!ytToken && apiKey) {
          searchUrl.searchParams.set('key', apiKey);
        }

        const searchRes = await fetch(searchUrl.toString(), {
          headers: ytToken ? { Authorization: `Bearer ${ytToken}` } : {},
          signal: AbortSignal.timeout(7_000),
        });
        if (searchRes.ok) {
          const searchData = await searchRes.json();
          const ids = (Array.isArray(searchData?.items) ? searchData.items : [])
            .map((it: { id?: { videoId?: string } }) => it.id?.videoId)
            .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id));

          if (ids.length > 0) {
            const vidsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
            vidsUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
            vidsUrl.searchParams.set('id', ids.join(','));
            if (!ytToken && apiKey) {
              vidsUrl.searchParams.set('key', apiKey);
            }
            const vidsRes = await fetch(vidsUrl.toString(), {
              headers: ytToken ? { Authorization: `Bearer ${ytToken}` } : {},
              signal: AbortSignal.timeout(7_000),
            });
            if (vidsRes.ok) {
              const vidsData = await vidsRes.json();
              const formatted: DiscoveredYouTubeVideo[] = (Array.isArray(vidsData?.items) ? vidsData.items : []).map(
                (v: {
                  id: string;
                  snippet?: {
                    title?: string;
                    description?: string;
                    channelTitle?: string;
                    publishedAt?: string;
                    thumbnails?: Record<string, { url?: string }>;
                  };
                  contentDetails?: { duration?: string };
                  statistics?: { viewCount?: string; likeCount?: string };
                }) => ({
                  youtubeId: v.id,
                  title: v.snippet?.title || 'YouTube Video',
                  description: v.snippet?.description || '',
                  thumbnailUrl:
                    v.snippet?.thumbnails?.maxres?.url ||
                    v.snippet?.thumbnails?.high?.url ||
                    v.snippet?.thumbnails?.medium?.url ||
                    `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
                  channelTitle: v.snippet?.channelTitle || 'YouTube',
                  publishedAt: (v.snippet?.publishedAt || '').split('T')[0],
                  duration: formatIsoDuration(v.contentDetails?.duration),
                  viewCount: Number(v.statistics?.viewCount || 0),
                  likeCount: Number(v.statistics?.likeCount || 0),
                  privacyStatus: 'public',
                })
              );

              if (formatted.length > 0) {
                if (ytDiscoverCache.size >= 50) {
                  const firstKey = ytDiscoverCache.keys().next().value;
                  if (firstKey) ytDiscoverCache.delete(firstKey);
                }
                ytDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, videos: formatted });
                return { source: 'youtube_api_v3', videos: formatted };
              }
            }
          }
        }
      } catch {
        // Fallback to live public search page parse
      }
    }

    const ytPageRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=en`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(7_000),
      }
    );

    if (!ytPageRes.ok) {
      throw new Error('Unable to fetch live videos from YouTube right now.');
    }

    const html = await ytPageRes.text();
    const initialData = extractYtInitialData(html);
    const discovered: DiscoveredYouTubeVideo[] = [];
    if (initialData) {
      collectVideoRenderers(initialData, discovered, new Set<string>());
    }

    if (discovered.length > 0) {
      if (ytDiscoverCache.size >= 50) {
        const firstKey = ytDiscoverCache.keys().next().value;
        if (firstKey) ytDiscoverCache.delete(firstKey);
      }
      ytDiscoverCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, videos: discovered });
    }

    return { source: 'youtube_live', videos: discovered };
  }

  app.get('/api/youtube/discover', safeAsync(async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const isRandom = req.query.random === 'true';
    const isRefresh = req.query.refresh === 'true';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id))
    );

    const ytToken =
      typeof req.headers['x-youtube-access-token'] === 'string' ? req.headers['x-youtube-access-token'].trim() : '';
    const apiKey = getEffectiveYouTubeConfig().apiKey || '';

    try {
      let chosenQueries: string[];
      if (isRandom && (!rawQ || rawQ.toLowerCase() === 'zambian music video official')) {
        const shuffledQueries = [...ZAMBIAN_DISCOVERY_QUERIES].sort(() => Math.random() - 0.5);
        chosenQueries = shuffledQueries.slice(0, 2);
      } else {
        chosenQueries = [(rawQ || 'Zambian music video official').slice(0, 100)];
      }

      const batches = await Promise.allSettled(
        chosenQueries.map((qText) => fetchYouTubeSearchBatch(qText, ytToken, apiKey, isRefresh))
      );

      const deduped = new Map<string, DiscoveredYouTubeVideo>();
      let sourceUsed = 'youtube_live';
      for (const b of batches) {
        if (b.status === 'fulfilled') {
          sourceUsed = b.value.source;
          for (const vid of b.value.videos) {
            if (!deduped.has(vid.youtubeId)) {
              deduped.set(vid.youtubeId, vid);
            }
          }
        }
      }

      const allFound = Array.from(deduped.values());
      if (allFound.length === 0) {
        res.status(502).json({ error: 'Unable to fetch live videos from YouTube right now.', videos: [] });
        return;
      }

      const freshFirst = allFound.filter((v) => !excludeSet.has(v.youtubeId));
      const excludedTail = allFound.filter((v) => excludeSet.has(v.youtubeId));
      const ordered = isRandom
        ? [...shuffleVideosFisherYates(freshFirst), ...shuffleVideosFisherYates(excludedTail)]
        : [...freshFirst, ...excludedTail];

      res.json({
        query: chosenQueries[0],
        source: sourceUsed,
        randomized: isRandom,
        videos: ordered,
      });
    } catch {
      res.status(502).json({ error: 'Unable to connect to YouTube to discover videos.', videos: [] });
    }
  }));

  app.get('/api/youtube/official/status', safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const sbToken = extractSupabaseToken(req);
    const isAdminCaller = isVerifiedAdminRequest(req);
    if (isAdminCaller && (req.authToken || sbToken)) {
      await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
      await Promise.all([
        hydrateYouTubeConfigFromFirestore(req.authToken, sbToken),
        hydrateYouTubeSessionFromFirestore(req.authToken, sbToken),
      ]);
    } else {
      const pubFlag = await readPublicAutoPublishYouTubeFlag();
      if (typeof pubFlag === 'boolean') {
        writeYouTubePublishingFlags({ autoPublishYouTube: pubFlag });
      }
    }

    const token = await refreshOfficialTokenIfNeeded(req.authToken, req.userEmail, sbToken);
    const ytCfg = getEffectiveYouTubeConfig();
    const handleBare = getOfficialYtHandle().bare;

    let channelTitle = officialYouTubeSession?.channelTitle || 'Zedvevo Videos';
    let avatarUrl = officialYouTubeSession?.avatarUrl || '';
    let subscriberCount = officialYouTubeSession?.subscriberCount || 0;
    let videoCount = officialYouTubeSession?.videoCount || 0;
    let channelId = officialYouTubeSession?.channelId || '';

    if (!channelId && ytCfg.apiKey) {
      try {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'snippet,statistics');
        chUrl.searchParams.set('forHandle', handleBare);
        chUrl.searchParams.set('key', ytCfg.apiKey);
        const chRes = await fetch(chUrl.toString(), { signal: AbortSignal.timeout(4500) });
        if (chRes.ok) {
          const chData = await chRes.json();
          const ch = Array.isArray(chData?.items) ? chData.items[0] : null;
          if (ch) {
            channelId = ch.id || '';
            channelTitle = ch.snippet?.title || channelTitle;
            avatarUrl = ch.snippet?.thumbnails?.high?.url || ch.snippet?.thumbnails?.default?.url || avatarUrl;
            subscriberCount = Number(ch.statistics?.subscriberCount || 0);
            videoCount = Number(ch.statistics?.videoCount || 0);
          }
        }
      } catch {
        // Ignore transient YouTube API lookup errors
      }
    }

    res.json({
      connected: Boolean(token && officialYouTubeSession?.channelId),
      channelVerified: Boolean(officialYouTubeSession?.channelId),
      autoPublishYouTube: ytCfg.autoPublishYouTube,
      channelId: isAdminCaller ? channelId : '',
      channelHandle: isAdminCaller ? `@${handleBare}` : '',
      channelTitle,
      avatarUrl,
      subscriberCount,
      videoCount,
      verifiedAt: isAdminCaller ? officialYouTubeSession?.verifiedAt || '' : '',
      connectedByEmail: isAdminCaller ? officialYouTubeSession?.connectedByEmail || '' : '',
    });
  }));

  app.get('/api/admin/youtube/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can read YouTube publishing settings.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
      await hydrateYouTubeConfigFromFirestore(req.authToken, sbToken).catch(() => {});
      const cfg = getEffectiveYouTubeConfig();
      res.json({
        autoPublishYouTube: cfg.autoPublishYouTube,
        autoPublishEnabled: cfg.autoPublishYouTube,
        officialHandle: cfg.officialHandle,
        oauthClientId: cfg.oauthClientId,
        oauthClientIdMasked: maskSecretKey(cfg.oauthClientId),
        apiKeyMasked: maskSecretKey(cfg.apiKey),
        hasOauthClientId: Boolean(cfg.oauthClientId),
        hasApiKey: Boolean(cfg.apiKey),
        hasOauthClientSecret: Boolean(cfg.oauthClientSecret),
        hasRefreshToken: Boolean(cfg.refreshToken),
        updatedAt: cfg.updatedAt || '',
        updatedBy: cfg.updatedBy || '',
      });
    } catch (err) {
      console.error('[youtube/config] Failed to read config:', err);
      if (!res.headersSent) {
        const cfg = getEffectiveYouTubeConfig();
        res.status(200).json({
          autoPublishYouTube: cfg.autoPublishYouTube,
          autoPublishEnabled: cfg.autoPublishYouTube,
          officialHandle: cfg.officialHandle,
          oauthClientId: cfg.oauthClientId,
          oauthClientIdMasked: maskSecretKey(cfg.oauthClientId),
          apiKeyMasked: maskSecretKey(cfg.apiKey),
          hasOauthClientId: Boolean(cfg.oauthClientId),
          hasApiKey: Boolean(cfg.apiKey),
          hasOauthClientSecret: Boolean(cfg.oauthClientSecret),
          hasRefreshToken: Boolean(cfg.refreshToken),
          updatedAt: cfg.updatedAt || '',
          updatedBy: cfg.updatedBy || '',
          persistenceWarning:
            err instanceof Error && err.message
              ? `Recovered with server defaults (${err.message}).`
              : 'Recovered with server defaults.',
        });
      }
    }
  }));

  app.post('/api/admin/youtube/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can update YouTube publishing settings.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
      await hydrateYouTubeConfigFromFirestore(req.authToken, sbToken).catch(() => {});
      let rawBody: unknown = req.body;
      if (Buffer.isBuffer(rawBody)) {
        rawBody = rawBody.toString('utf8');
      }
      if (typeof rawBody === 'string') {
        try {
          rawBody = JSON.parse(rawBody);
        } catch {
          rawBody = {};
        }
      }
      const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
      const forceConfigure = body.force === true;
      const currentFlags = readYouTubePublishingFlags();
      const nextAutoPublish =
        typeof body.autoPublishYouTube === 'boolean'
          ? body.autoPublishYouTube
          : typeof body.autoPublishEnabled === 'boolean'
          ? body.autoPublishEnabled
          : forceConfigure
          ? true
          : currentFlags.autoPublishYouTube;

      const flagsPersisted = writeYouTubePublishingFlags({
        autoPublishYouTube: nextAutoPublish,
        updatedAt: new Date().toISOString(),
        updatedBy: req.userEmail || 'admin',
      });

      const existing = readStoredYouTubeConfig();
      const cleanApiKey = sanitizeCredentialInput(body.apiKey);
      const cleanOauthClientId = sanitizeCredentialInput(body.oauthClientId);
      const cleanOauthSecret = sanitizeCredentialInput(body.oauthClientSecret);
      const cleanRefreshToken = sanitizeCredentialInput(body.refreshToken);
      const cleanHandle = normalizeYouTubeHandle(body.officialHandle);

      const nextCfg: StoredYouTubeAdminConfig = {
        apiKey: cleanApiKey ? cleanApiKey : body.clearApiKey === true ? '' : existing.apiKey,
        oauthClientId: cleanOauthClientId
          ? cleanOauthClientId
          : body.clearOauthClientId === true
          ? ''
          : existing.oauthClientId || (forceConfigure ? DEFAULT_YOUTUBE_OAUTH_CLIENT_ID : undefined),
        oauthClientSecret: cleanOauthSecret
          ? cleanOauthSecret
          : body.clearOauthClientSecret === true
          ? ''
          : existing.oauthClientSecret,
        refreshToken: cleanRefreshToken
          ? cleanRefreshToken
          : body.clearRefreshToken === true
          ? ''
          : existing.refreshToken,
        officialHandle: cleanHandle
          ? cleanHandle
          : existing.officialHandle || (forceConfigure ? '@ZedvevoVideos' : undefined),
        updatedAt: new Date().toISOString(),
        updatedBy: req.userEmail || 'admin',
      };
      const cfgPersisted = writeStoredYouTubeConfig(nextCfg);

      const effectivePreSave = getEffectiveYouTubeConfig();
      const [fsResult, adminSettingsSaved] = await Promise.all([
        writeServerConfigToFirestoreDetailed(
          'youtube',
          { ...nextCfg, autoPublishYouTube: nextAutoPublish },
          req.userEmail || 'admin',
          req.authToken,
          sbToken
        ),
        writeAdminSettingsYouTubeToFirestore({
          authToken: req.authToken,
          sbToken,
          officialHandle: effectivePreSave.officialHandle,
          oauthClientId: effectivePreSave.oauthClientId,
          autoPublishYouTube: nextAutoPublish,
        }),
      ]);

      const secretsSubmitted = Boolean(cleanApiKey || cleanOauthSecret || cleanRefreshToken);
      if (!fsResult.ok && !adminSettingsSaved && process.env.VERCEL && !forceConfigure) {
        res.status(fsResult.status === 403 ? 403 : 500).json({
          error: fsResult.error
            ? `Unable to persist YouTube publishing configuration to ${DISABLE_FIRESTORE_DB ? 'Supabase' : 'Firestore'} (${fsResult.error}).`
            : 'Unable to persist YouTube publishing configuration to durable database storage.',
        });
        return;
      }

      if (
        nextCfg.officialHandle &&
        existing.officialHandle &&
        nextCfg.officialHandle.toLowerCase() !== existing.officialHandle.toLowerCase()
      ) {
        officialYouTubeSession = null;
        await deleteServerConfigFromFirestore('youtube_session', req.authToken, sbToken);
      }
      officialVideosCache.expiresAt = 0;
      officialVideosCache.videos = [];
      ytDiscoverCache.clear();

      const effective = getEffectiveYouTubeConfig();
      const persistenceWarning = !fsResult.ok
        ? DISABLE_FIRESTORE_DB
          ? secretsSubmitted
            ? 'Public YouTube settings saved to Supabase app_settings, but encrypted server secret storage requires SUPABASE_SECRET_KEY (or Admin Supabase sign-in in Supabase Sync), or YOUTUBE_* env vars in Vercel.'
            : 'YouTube channel handle, OAuth Client ID, and auto-publish saved to Supabase app_settings. Set SUPABASE_SECRET_KEY (or sign into Supabase in Admin -> Supabase Sync) for encrypted server-secret storage.'
          : secretsSubmitted
            ? 'Public YouTube settings forced to adminSettings/global, but encrypted serverConfig/youtube write was rejected by Firestore rules. Deploy firestore.rules (`firebase deploy --only firestore:rules`) or set YOUTUBE_* env vars in Vercel to persist secrets across cold starts.'
            : 'YouTube channel handle, OAuth Client ID, and auto-publish forced to adminSettings/global. Deploy updated firestore.rules (`serverConfig`) for encrypted server-secret storage.'
        : undefined;

      res.json({
        ok: true,
        forced: forceConfigure,
        persistedToDisk: Boolean(flagsPersisted && cfgPersisted),
        persistedDurably: fsResult.ok,
        adminSettingsPersisted: adminSettingsSaved,
        storageBackend: fsResult.backend || (adminSettingsSaved ? (DISABLE_FIRESTORE_DB ? 'supabase_app_settings' : 'adminSettings') : 'runtime_only'),
        ...(persistenceWarning ? { persistenceWarning } : {}),
        autoPublishYouTube: effective.autoPublishYouTube,
        autoPublishEnabled: effective.autoPublishYouTube,
        officialHandle: effective.officialHandle,
        oauthClientId: effective.oauthClientId,
        oauthClientIdMasked: maskSecretKey(effective.oauthClientId),
        apiKeyMasked: maskSecretKey(effective.apiKey),
        hasOauthClientId: Boolean(effective.oauthClientId),
        hasApiKey: Boolean(effective.apiKey),
        hasOauthClientSecret: Boolean(effective.oauthClientSecret),
        hasRefreshToken: Boolean(effective.refreshToken),
        updatedAt: effective.updatedAt || '',
        updatedBy: effective.updatedBy || '',
      });
    } catch (err) {
      console.error('[youtube/config] Failed to save config:', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: err instanceof Error && err.message ? err.message : 'Failed to save YouTube configuration on the server.',
        });
      }
    }
  }));

  app.post('/api/admin/youtube/test', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can test YouTube API connectivity.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await hydrateYouTubeConfigFromFirestore(req.authToken, sbToken);
    const cfg = getEffectiveYouTubeConfig();
    if (!cfg.apiKey) {
      res.status(400).json({
        ok: false,
        error: 'YouTube Data API Key is not configured.',
        message: 'YouTube Data API Key is not configured.',
      });
      return;
    }
    const handleBare = (normalizeYouTubeHandle(cfg.officialHandle) || '@ZedvevoVideos').replace(/^@/, '');
    try {
      const testUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
      testUrl.searchParams.set('part', 'snippet,statistics');
      testUrl.searchParams.set('forHandle', handleBare);
      testUrl.searchParams.set('key', cfg.apiKey);

      let ytRes = await fetch(testUrl.toString(), { signal: AbortSignal.timeout(8_000) });
      let data = await ytRes.json().catch(() => ({}));

      // If key has HTTP Referrer restrictions, retry once with the caller's origin/referer
      const callerReferer =
        (typeof req.headers.referer === 'string' && req.headers.referer) ||
        (typeof req.headers.origin === 'string' && `${req.headers.origin.replace(/\/$/, '')}/`) ||
        (req.get('host') ? `${req.protocol}://${req.get('host')}/` : '');
      const errMsg = String(data?.error?.message || '');
      if (ytRes.status === 403 && /referer/i.test(errMsg) && callerReferer) {
        ytRes = await fetch(testUrl.toString(), {
          headers: { Referer: callerReferer },
          signal: AbortSignal.timeout(8_000),
        });
        data = await ytRes.json().catch(() => ({}));
      }

      if (!ytRes.ok) {
        const ytErr = String(data?.error?.message || `YouTube Data API returned HTTP ${ytRes.status}.`);
        const helpfulMsg =
          ytRes.status === 403 && /referer/i.test(ytErr)
            ? `YouTube API key blocked server requests due to HTTP Referer restriction (${ytErr}). In Google Cloud Console, set Application restrictions to "None" for this server key or allow this origin.`
            : ytErr;
        res.json({
          ok: false,
          httpStatus: ytRes.status,
          oauthClientConfigured: Boolean(cfg.oauthClientId),
          message: helpfulMsg,
        });
        return;
      }
      const ch = Array.isArray(data?.items) ? data.items[0] : null;
      res.json({
        ok: true,
        httpStatus: ytRes.status,
        oauthClientConfigured: Boolean(cfg.oauthClientId),
        channelId: ch?.id || '',
        channelTitle: ch?.snippet?.title || cfg.officialHandle,
        videoCount: Number(ch?.statistics?.videoCount || 0),
        subscriberCount: Number(ch?.statistics?.subscriberCount || 0),
        message: ch
          ? `Connected to YouTube Data API v3 · Verified @${handleBare} (${Number(ch?.statistics?.videoCount || 0).toLocaleString()} videos).`
          : `YouTube Data API v3 key verified (OAuth Client ID ${cfg.oauthClientId ? 'ready' : 'not set'}).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? `YouTube API connection error: ${err.message}` : 'Unable to reach YouTube Data API.';
      res.status(502).json({
        ok: false,
        error: msg,
        message: msg,
      });
    }
  }));

  app.post('/api/youtube/official/authorize', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can connect the official @ZedvevoVideos channel.' });
      return;
    }
    const ytToken = typeof req.headers['x-youtube-access-token'] === 'string' ? req.headers['x-youtube-access-token'].trim() : '';
    if (!ytToken) {
      res.status(400).json({ error: 'Google OAuth YouTube access token is required.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    try {
      await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
      await hydrateYouTubeConfigFromFirestore(req.authToken, sbToken);
      const result = await verifyAccountOwnsOfficialChannel(ytToken, req.userEmail || 'admin');
      if (!result.ok || !result.session) {
        res.status(result.status || 403).json({ error: result.error || 'Channel ownership verification failed.' });
        return;
      }
      officialYouTubeSession = result.session;
      await writeServerConfigToFirestore('youtube_session', result.session, req.userEmail || 'admin', req.authToken, sbToken);
      officialVideosCache.expiresAt = 0;
      officialVideosCache.videos = [];
      ytDiscoverCache.clear();
      res.json({
        connected: true,
        channelVerified: true,
        channelId: result.session.channelId,
        channelHandle: result.session.channelHandle,
        channelTitle: result.session.channelTitle,
        avatarUrl: result.session.avatarUrl,
        subscriberCount: result.session.subscriberCount,
        videoCount: result.session.videoCount,
        verifiedAt: result.session.verifiedAt,
        connectedByEmail: result.session.connectedByEmail,
      });
    } catch {
      res.status(502).json({ error: 'Failed to verify official YouTube channel credentials.' });
    }
  }));

  app.post('/api/youtube/official/disconnect', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can disconnect the official YouTube channel.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    officialYouTubeSession = null;
    await deleteServerConfigFromFirestore('youtube_session', req.authToken, sbToken);
    res.json({ connected: false, channelVerified: false });
  }));

  app.get('/api/youtube/official/videos', safeAsync(async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === 'true';
    const { handle: activeHandle, bare: handleBare } = getOfficialYtHandle();
    if (!forceRefresh && officialVideosCache.expiresAt > Date.now() && officialVideosCache.videos.length > 0) {
      res.json({
        channelHandle: activeHandle,
        source: 'cache',
        videos: officialVideosCache.videos,
      });
      return;
    }

    const token = await refreshOfficialTokenIfNeeded();
    const ytCfg = getEffectiveYouTubeConfig();
    const apiKey = ytCfg.apiKey || '';
    const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

    try {
      let uploadsPlaylistId = officialYouTubeSession?.uploadsPlaylistId || '';
      let channelTitle = officialYouTubeSession?.channelTitle || 'Zedvevo Videos';

      if ((token || apiKey) && !uploadsPlaylistId) {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'snippet,contentDetails');
        chUrl.searchParams.set('forHandle', handleBare);
        if (!token && apiKey) chUrl.searchParams.set('key', apiKey);
        const chRes = await fetch(chUrl.toString(), { headers: authHeaders, signal: AbortSignal.timeout(6_000) });
        if (chRes.ok) {
          const chData = await chRes.json();
          const channel = Array.isArray(chData?.items) ? chData.items[0] : null;
          if (channel) {
            uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads || '';
            channelTitle = channel.snippet?.title || channelTitle;
          }
        }
      }

      if ((token || apiKey) && uploadsPlaylistId) {
        const collectedIds: string[] = [];
        const seenIds = new Set<string>();
        let pageToken = '';
        for (let page = 0; page < 8; page++) {
          const playlistUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
          playlistUrl.searchParams.set('part', 'snippet,contentDetails');
          playlistUrl.searchParams.set('playlistId', uploadsPlaylistId);
          playlistUrl.searchParams.set('maxResults', '50');
          if (pageToken) playlistUrl.searchParams.set('pageToken', pageToken);
          if (!token && apiKey) playlistUrl.searchParams.set('key', apiKey);

          const plRes = await fetch(playlistUrl.toString(), { headers: authHeaders, signal: AbortSignal.timeout(6_000) });
          if (!plRes.ok) break;
          const plData = await plRes.json();
          const items = Array.isArray(plData?.items) ? plData.items : [];
          for (const it of items as Array<{ contentDetails?: { videoId?: string } }>) {
            const vid = it.contentDetails?.videoId;
            if (typeof vid === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenIds.has(vid)) {
              seenIds.add(vid);
              collectedIds.push(vid);
            }
          }
          pageToken = typeof plData?.nextPageToken === 'string' ? plData.nextPageToken : '';
          if (!pageToken || collectedIds.length >= 250) break;
        }

        if (collectedIds.length > 0) {
          const formattedAll: DiscoveredYouTubeVideo[] = [];
          for (let offset = 0; offset < collectedIds.length; offset += 50) {
            const batchIds = collectedIds.slice(offset, offset + 50);
            const vidsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
            vidsUrl.searchParams.set('part', 'snippet,contentDetails,statistics,status');
            vidsUrl.searchParams.set('id', batchIds.join(','));
            if (!token && apiKey) vidsUrl.searchParams.set('key', apiKey);

            const vidsRes = await fetch(vidsUrl.toString(), { headers: authHeaders, signal: AbortSignal.timeout(6_000) });
            if (!vidsRes.ok) continue;
            const vidsData = await vidsRes.json();
            const batchFormatted: DiscoveredYouTubeVideo[] = (Array.isArray(vidsData?.items) ? vidsData.items : []).map(
              (v: {
                id: string;
                snippet?: {
                  title?: string;
                  description?: string;
                  channelTitle?: string;
                  publishedAt?: string;
                  thumbnails?: Record<string, { url?: string }>;
                };
                contentDetails?: { duration?: string };
                statistics?: { viewCount?: string; likeCount?: string };
                status?: { privacyStatus?: string };
              }) => ({
                youtubeId: v.id,
                title: v.snippet?.title || 'Zedvevo Video',
                description: v.snippet?.description || '',
                thumbnailUrl:
                  v.snippet?.thumbnails?.maxres?.url ||
                  v.snippet?.thumbnails?.high?.url ||
                  v.snippet?.thumbnails?.medium?.url ||
                  v.snippet?.thumbnails?.default?.url ||
                  `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
                channelTitle: v.snippet?.channelTitle || channelTitle,
                publishedAt: (v.snippet?.publishedAt || '').split('T')[0],
                duration: formatIsoDuration(v.contentDetails?.duration),
                viewCount: Number(v.statistics?.viewCount || 0),
                likeCount: Number(v.statistics?.likeCount || 0),
                privacyStatus: v.status?.privacyStatus || 'public',
              })
            );
            formattedAll.push(...batchFormatted);
          }

          if (formattedAll.length > 0) {
            officialVideosCache.expiresAt = Date.now() + 45 * 1000;
            officialVideosCache.videos = formattedAll;
            res.json({
              channelHandle: activeHandle,
              source: 'youtube_api_v3',
              videos: formattedAll,
            });
            return;
          }
        }
      }

      const chPageRes = await fetch(`https://www.youtube.com/@${handleBare}/videos?hl=en`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+471',
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (chPageRes.ok) {
        const html = await chPageRes.text();
        const ogTitleMatch = html.match(/<meta\s+(?:property="og:title"|name="title")\s+content="([^"]+)"/i);
        const resolvedTitle = ogTitleMatch?.[1] ? decodeBasicHtmlEntities(ogTitleMatch[1]) : channelTitle;
        const extIdMatch =
          html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{16,36})"/) ||
          html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{16,36})"/) ||
          html.match(/itemprop=["']identifier["']\s+content=["'](UC[a-zA-Z0-9_-]{16,36})["']/i);
        const resolvedChannelId = extIdMatch?.[1] || '';

        const initialData = extractYtInitialData(html);
        const discovered: DiscoveredYouTubeVideo[] = [];
        const seen = new Set<string>();
        if (initialData) {
          collectVideoRenderers(initialData, discovered, seen, 250);
        }
        // Enrich with YouTube RSS feed so newly uploaded videos appear immediately
        if (resolvedChannelId) {
          try {
            const feedRes = await fetch(
              `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(resolvedChannelId)}`,
              { signal: AbortSignal.timeout(6_000) }
            );
            if (feedRes.ok) {
              const xml = await feedRes.text();
              const entries = xml.split('<entry>').slice(1, 51);
              for (const entry of entries) {
                const ytId = entry.match(/<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/i)?.[1];
                if (!ytId || seen.has(ytId)) continue;
                seen.add(ytId);
                const tMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
                const pubMatch = entry.match(/<published>([^<]+)<\/published>/i);
                const viewsMatch = entry.match(/statistics\s+views=["'](\d+)["']/i);
                discovered.unshift({
                  youtubeId: ytId,
                  title: tMatch?.[1] ? decodeBasicHtmlEntities(tMatch[1]) : 'Zedvevo Video',
                  description: '',
                  thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
                  channelTitle: resolvedTitle,
                  publishedAt: pubMatch?.[1] ? pubMatch[1].slice(0, 10) : '',
                  duration: '',
                  viewCount: viewsMatch?.[1] ? Number(viewsMatch[1]) || 0 : 0,
                  likeCount: 0,
                  privacyStatus: 'public',
                });
              }
            }
          } catch {
            // Non-fatal RSS enrichment
          }
        }
        const normalizedVideos = discovered.map((v) => ({
          ...v,
          channelTitle: v.channelTitle && v.channelTitle !== 'YouTube' ? v.channelTitle : resolvedTitle,
        }));
        officialVideosCache.expiresAt = Date.now() + 45 * 1000;
        officialVideosCache.videos = normalizedVideos;
        res.json({
          channelHandle: activeHandle,
          source: 'official_channel_live',
          videos: normalizedVideos,
        });
        return;
      }

      res.json({ channelHandle: activeHandle, source: 'unavailable', videos: [] });
    } catch {
      res.status(502).json({ error: 'Failed to retrieve videos from official Zedvevo Videos channel.', videos: [] });
    }
  }));

  app.post('/api/youtube/lookup', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawInput = typeof req.body?.input === 'string' ? req.body.input : '';
    const videoId = extractYouTubeId(rawInput);
    if (!videoId) {
      res.status(400).json({ error: 'Please enter a valid Video URL or 11-character Video ID.' });
      return;
    }

    const officialToken = await refreshOfficialTokenIfNeeded();
    const apiKey = getEffectiveYouTubeConfig().apiKey || '';

    try {
      if (officialToken || apiKey) {
        const lookupUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
        lookupUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
        lookupUrl.searchParams.set('id', videoId);
        if (!officialToken && apiKey) {
          lookupUrl.searchParams.set('key', apiKey);
        }
        const apiRes = await fetch(lookupUrl.toString(), {
          headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
          signal: AbortSignal.timeout(6_000),
        });
        const apiData = await apiRes.json();
        const item = Array.isArray(apiData?.items) ? apiData.items[0] : null;
        if (apiRes.ok && item) {
          res.json({
            youtubeId: item.id,
            title: item.snippet?.title || '',
            description: item.snippet?.description || '',
            channelTitle: item.snippet?.channelTitle || '',
            thumbnailUrl:
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.high?.url ||
              item.snippet?.thumbnails?.medium?.url ||
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            duration: formatIsoDuration(item.contentDetails?.duration),
            viewCount: Number(item.statistics?.viewCount || 0),
          });
          return;
        }
      }

      const realMeta = await fetchRealYouTubeShareMetadata(videoId).catch(() => null);
      if (realMeta) {
        res.json({
          youtubeId: videoId,
          title: realMeta.title || '',
          description: realMeta.description || '',
          channelTitle: realMeta.channelTitle || '',
          thumbnailUrl: realMeta.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          duration: realMeta.duration || '',
          viewCount: Number(realMeta.viewCount || 0),
          likeCount: Number(realMeta.likeCount || 0),
        });
        return;
      }

      const oembedUrl = new URL('https://www.youtube.com/oembed');
      oembedUrl.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
      oembedUrl.searchParams.set('format', 'json');
      const oembedRes = await fetch(oembedUrl.toString(), { signal: AbortSignal.timeout(6_000) });
      if (!oembedRes.ok) {
        res.status(404).json({ error: 'Could not find a public video with that ID.' });
        return;
      }
      const oembed = await oembedRes.json();
      res.json({
        youtubeId: videoId,
        title: oembed.title || '',
        description: '',
        channelTitle: oembed.author_name || '',
        thumbnailUrl: oembed.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        duration: '',
        viewCount: 0,
      });
    } catch {
      res.status(502).json({ error: 'Failed to look up video metadata.' });
    }
  }));

  function normalizeYouTubeChannelInput(rawInput: unknown): {
    channelUrl: string;
    channelPath: string;
    channelId?: string;
    handle?: string;
    username?: string;
  } | null {
    if (typeof rawInput !== 'string') return null;
    const raw = rawInput.trim();
    if (!raw) return null;

    if (/^@[a-zA-Z0-9._-]{2,80}$/.test(raw)) {
      const handle = raw;
      return {
        channelUrl: `https://www.youtube.com/${handle}`,
        channelPath: `/${handle}`,
        handle,
      };
    }

    if (/^UC[a-zA-Z0-9_-]{16,36}$/.test(raw)) {
      return {
        channelUrl: `https://www.youtube.com/channel/${raw}`,
        channelPath: `/channel/${raw}`,
        channelId: raw,
      };
    }

    let candidate = raw;
    if (!/^https?:\/\//i.test(candidate)) {
      if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(candidate)) {
        candidate = `https://${candidate}`;
      } else {
        return null;
      }
    }

    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com') {
        return null;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length === 0) return null;

      if (segments[0].startsWith('@') && /^@[a-zA-Z0-9._-]{2,80}$/.test(segments[0])) {
        const handle = segments[0];
        return {
          channelUrl: `https://www.youtube.com/${handle}`,
          channelPath: `/${handle}`,
          handle,
        };
      }
      if (segments[0] === 'channel' && segments[1] && /^UC[a-zA-Z0-9_-]{16,36}$/.test(segments[1])) {
        const channelId = segments[1];
        return {
          channelUrl: `https://www.youtube.com/channel/${channelId}`,
          channelPath: `/channel/${channelId}`,
          channelId,
        };
      }
      if (segments[0] === 'c' && segments[1] && /^[a-zA-Z0-9._-]{2,80}$/.test(segments[1])) {
        return {
          channelUrl: `https://www.youtube.com/c/${segments[1]}`,
          channelPath: `/c/${segments[1]}`,
        };
      }
      if (segments[0] === 'user' && segments[1] && /^[a-zA-Z0-9._-]{2,80}$/.test(segments[1])) {
        return {
          channelUrl: `https://www.youtube.com/user/${segments[1]}`,
          channelPath: `/user/${segments[1]}`,
          username: segments[1],
        };
      }
      if (/^[a-zA-Z0-9._-]{3,80}$/.test(segments[0]) && !['watch', 'shorts', 'playlist', 'feed', 'results'].includes(segments[0])) {
        return {
          channelUrl: `https://www.youtube.com/@${segments[0]}`,
          channelPath: `/@${segments[0]}`,
          handle: `@${segments[0]}`,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  interface ArtistChannelVideosResult {
    channel: {
      id: string;
      title: string;
      url: string;
      avatarUrl?: string;
    };
    videos: DiscoveredYouTubeVideo[];
    source: string;
    fetchedAt: string;
  }

  const artistChannelVideosCache = new Map<
    string,
    { expiresAt: number; result: ArtistChannelVideosResult }
  >();

  async function fetchYouTubeChannelVideos(
    rawChannelInput: string,
    opts?: { bypassCache?: boolean; maxResults?: number; fallbackTitle?: string }
  ): Promise<ArtistChannelVideosResult> {
    const normalized = normalizeYouTubeChannelInput(rawChannelInput);
    if (!normalized) {
      throw Object.assign(
        new Error('Please enter a valid YouTube channel link (e.g. https://www.youtube.com/@artist or channel URL).'),
        { status: 400 }
      );
    }

    const cacheKey = normalized.channelUrl.toLowerCase();
    const cached = artistChannelVideosCache.get(cacheKey);
    if (!opts?.bypassCache && cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const maxResults = Math.min(40, Math.max(4, Number(opts?.maxResults || 24)));
    let resolvedChannelId = normalized.channelId || '';
    let resolvedTitle = opts?.fallbackTitle || normalized.handle || 'YouTube Channel';
    let resolvedAvatar = '';
    let videos: DiscoveredYouTubeVideo[] = [];
    let source = 'youtube_public';

    // 1. Try YouTube Data API v3 when key/token is configured
    try {
      const officialToken = await refreshOfficialTokenIfNeeded().catch(() => null);
      const apiKey = getEffectiveYouTubeConfig().apiKey || '';
      if (officialToken || apiKey) {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'snippet,contentDetails');
        if (normalized.channelId) {
          chUrl.searchParams.set('id', normalized.channelId);
        } else if (normalized.handle) {
          chUrl.searchParams.set('forHandle', normalized.handle.replace(/^@/, ''));
        } else if (normalized.username) {
          chUrl.searchParams.set('forUsername', normalized.username);
        }
        if (!officialToken && apiKey) chUrl.searchParams.set('key', apiKey);
        if (chUrl.searchParams.has('id') || chUrl.searchParams.has('forHandle') || chUrl.searchParams.has('forUsername')) {
          const chRes = await fetch(chUrl.toString(), {
            headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
            signal: AbortSignal.timeout(5_000),
          });
          if (chRes.ok) {
            const chJson = (await chRes.json()) as {
              items?: Array<{
                id?: string;
                snippet?: {
                  title?: string;
                  thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
                };
                contentDetails?: { relatedPlaylists?: { uploads?: string } };
              }>;
            };
            const chItem = Array.isArray(chJson.items) ? chJson.items[0] : null;
            if (chItem?.id) {
              resolvedChannelId = chItem.id;
              resolvedTitle = chItem.snippet?.title?.trim() || resolvedTitle;
              resolvedAvatar =
                chItem.snippet?.thumbnails?.high?.url ||
                chItem.snippet?.thumbnails?.medium?.url ||
                chItem.snippet?.thumbnails?.default?.url ||
                '';
              const uploadsId = chItem.contentDetails?.relatedPlaylists?.uploads;
              if (uploadsId) {
                const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
                plUrl.searchParams.set('part', 'snippet,contentDetails');
                plUrl.searchParams.set('playlistId', uploadsId);
                plUrl.searchParams.set('maxResults', String(maxResults));
                if (!officialToken && apiKey) plUrl.searchParams.set('key', apiKey);
                const plRes = await fetch(plUrl.toString(), {
                  headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
                  signal: AbortSignal.timeout(6_000),
                });
                if (plRes.ok) {
                  const plJson = await plRes.json();
                  const ids = (Array.isArray(plJson?.items) ? plJson.items : [])
                    .map((it: { contentDetails?: { videoId?: string }; snippet?: { resourceId?: { videoId?: string } } }) =>
                      it.contentDetails?.videoId || it.snippet?.resourceId?.videoId
                    )
                    .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id));
                  if (ids.length > 0) {
                    const vidsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
                    vidsUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
                    vidsUrl.searchParams.set('id', ids.slice(0, 40).join(','));
                    if (!officialToken && apiKey) vidsUrl.searchParams.set('key', apiKey);
                    const vidsRes = await fetch(vidsUrl.toString(), {
                      headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
                      signal: AbortSignal.timeout(6_000),
                    });
                    if (vidsRes.ok) {
                      const vidsData = await vidsRes.json();
                      videos = (Array.isArray(vidsData?.items) ? vidsData.items : []).map(
                        (v: {
                          id: string;
                          snippet?: {
                            title?: string;
                            description?: string;
                            channelTitle?: string;
                            publishedAt?: string;
                            thumbnails?: { maxres?: { url?: string }; high?: { url?: string }; medium?: { url?: string } };
                          };
                          contentDetails?: { duration?: string };
                          statistics?: { viewCount?: string; likeCount?: string };
                        }) => ({
                          youtubeId: v.id,
                          title: v.snippet?.title || 'Zedvevo Video',
                          description: (v.snippet?.description || '').slice(0, 220),
                          thumbnailUrl:
                            v.snippet?.thumbnails?.maxres?.url ||
                            v.snippet?.thumbnails?.high?.url ||
                            v.snippet?.thumbnails?.medium?.url ||
                            `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
                          channelTitle: v.snippet?.channelTitle || resolvedTitle,
                          publishedAt: v.snippet?.publishedAt ? v.snippet.publishedAt.slice(0, 10) : '',
                          duration: formatIsoDuration(v.contentDetails?.duration),
                          viewCount: Number(v.statistics?.viewCount || 0),
                          likeCount: Number(v.statistics?.likeCount || 0),
                          privacyStatus: 'public',
                        })
                      );
                      source = 'youtube_data_api';
                    }
                  }
                }
              }
            }
          }
        }
      }
    } catch {
      // Fallback to public channel videos page scrape below
    }

    // 2. Public YouTube channel /videos page (works with zero API keys required)
    if (videos.length === 0) {
      try {
        const targetUrl = `https://www.youtube.com${normalized.channelPath}/videos?hl=en`;
        const pageRes = await fetch(targetUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+471',
          },
          signal: AbortSignal.timeout(8_000),
        });
        if (pageRes.ok) {
          const html = await pageRes.text();
          const extIdMatch =
            html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{16,36})"/) ||
            html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{16,36})"/) ||
            html.match(/itemprop=["']identifier["']\s+content=["'](UC[a-zA-Z0-9_-]{16,36})["']/i);
          if (extIdMatch?.[1]) {
            resolvedChannelId = extIdMatch[1];
          }
          const ogTitleMatch = html.match(/<meta\s+(?:property="og:title"|name="title")\s+content="([^"]+)"/i);
          if (ogTitleMatch?.[1]) {
            resolvedTitle = decodeBasicHtmlEntities(ogTitleMatch[1]);
          }
          const ogImgMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
          if (ogImgMatch?.[1] && /^https?:\/\//i.test(ogImgMatch[1])) {
            resolvedAvatar = decodeBasicHtmlEntities(ogImgMatch[1]);
          }

          const ytData = extractYtInitialData(html);
          if (ytData) {
            const seen = new Set<string>();
            const collected: DiscoveredYouTubeVideo[] = [];
            collectVideoRenderers(ytData, collected, seen, maxResults);
            if (collected.length > 0) {
              videos = collected.map((v) => ({
                ...v,
                channelTitle: v.channelTitle && v.channelTitle !== 'YouTube' ? v.channelTitle : resolvedTitle,
              }));
              source = 'youtube_channel_live';
            }
          }
        }
      } catch {
        // Fallback to RSS feed below if channelId was extracted
      }
    }

    // 3. Optional public Atom XML feed enrichment when channelId is known and videos are still empty
    if (videos.length === 0 && /^UC[a-zA-Z0-9_-]{16,36}$/.test(resolvedChannelId)) {
      try {
        const feedRes = await fetch(
          `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(resolvedChannelId)}`,
          { signal: AbortSignal.timeout(6_000) }
        );
        if (feedRes.ok) {
          const xml = await feedRes.text();
          const authorMatch = xml.match(/<title>([^<]+)<\/title>/i);
          if (authorMatch?.[1]) resolvedTitle = decodeBasicHtmlEntities(authorMatch[1]);
          const entries = xml.split('<entry>').slice(1, maxResults + 1);
          const feedVideos: DiscoveredYouTubeVideo[] = [];
          for (const entry of entries) {
            const vidMatch = entry.match(/<yt:videoId>([a-zA-Z0-9_-]{11})<\/yt:videoId>/i);
            const tMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
            const pubMatch = entry.match(/<published>([^<]+)<\/published>/i);
            const viewsMatch = entry.match(/statistics\s+views=["'](\d+)["']/i);
            const ytId = vidMatch?.[1];
            if (!ytId) continue;
            feedVideos.push({
              youtubeId: ytId,
              title: tMatch?.[1] ? decodeBasicHtmlEntities(tMatch[1]) : 'YouTube Video',
              description: '',
              thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
              channelTitle: resolvedTitle,
              publishedAt: pubMatch?.[1] ? pubMatch[1].slice(0, 10) : '',
              duration: '',
              viewCount: viewsMatch?.[1] ? Number(viewsMatch[1]) || 0 : 0,
              likeCount: 0,
              privacyStatus: 'public',
            });
          }
          if (feedVideos.length > 0) {
            videos = feedVideos;
            source = 'youtube_rss_feed';
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const result: ArtistChannelVideosResult = {
      channel: {
        id: resolvedChannelId || normalized.channelPath,
        title: resolvedTitle,
        url: normalized.channelUrl,
        ...(resolvedAvatar ? { avatarUrl: resolvedAvatar } : {}),
      },
      videos,
      source,
      fetchedAt: new Date().toISOString(),
    };

    if (artistChannelVideosCache.size > 200) {
      const oldestKey = artistChannelVideosCache.keys().next().value;
      if (oldestKey) artistChannelVideosCache.delete(oldestKey);
    }
    artistChannelVideosCache.set(cacheKey, {
      expiresAt: Date.now() + 60 * 1000,
      result,
    });
    return result;
  }

  app.get('/api/youtube/channel-videos', safeAsync(async (req: Request, res: Response) => {
    const channelParam = typeof req.query.channel === 'string' ? req.query.channel.trim() : '';
    const uidParam = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
    const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
    const maxResults = req.query.limit ? Number(req.query.limit) : 24;

    let resolvedChannelInput = channelParam;
    let fallbackArtistName = '';
    if (!resolvedChannelInput && uidParam) {
      await hydrateSupabaseSecretConfig().catch(() => {});
      const [pubDoc, artDoc] = await Promise.all([
        fetchExistingSupabasePayload('public_profiles', uidParam).catch(() => null),
        fetchExistingSupabasePayload('artist_profiles', uidParam).catch(() => null),
      ]);
      const pubSocial = (pubDoc?.socialLinks && typeof pubDoc.socialLinks === 'object' ? pubDoc.socialLinks : {}) as Record<string, unknown>;
      const artSocial = (artDoc?.socialLinks && typeof artDoc.socialLinks === 'object' ? artDoc.socialLinks : {}) as Record<string, unknown>;
      resolvedChannelInput = String(
        pubDoc?.youtubeChannelUrl ||
          artDoc?.youtubeChannelUrl ||
          pubSocial.youtube ||
          artSocial.youtube ||
          ''
      ).trim();
      fallbackArtistName = String(pubDoc?.displayName || artDoc?.artistName || '').trim();
    }

    if (!resolvedChannelInput) {
      res.status(400).json({ ok: false, error: 'A YouTube channel link or artist UID is required.', videos: [] });
      return;
    }

    try {
      const result = await fetchYouTubeChannelVideos(resolvedChannelInput, {
        bypassCache,
        maxResults,
        fallbackTitle: fallbackArtistName || undefined,
      });
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 502;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to fetch videos from YouTube channel.',
        videos: [],
      });
    }
  }));

  app.post('/api/admin/youtube/preview-channel', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can verify YouTube channel links.' });
      return;
    }
    const rawChannel = typeof req.body?.channelUrl === 'string' ? req.body.channelUrl.trim() : '';
    if (!rawChannel) {
      res.status(400).json({ ok: false, error: 'Please enter a YouTube channel link.' });
      return;
    }
    try {
      const result = await fetchYouTubeChannelVideos(rawChannel, { bypassCache: true, maxResults: 12 });
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 400;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid or unreachable YouTube channel link.',
        videos: [],
      });
    }
  }));

  // ============================================================
  // REAL-TIME CONNECTED YOUTUBE CHANNELS FOR PODCASTS
  // ============================================================
  const PODCAST_YT_CHANNELS_ID = 'podcast_youtube_channels_v1';
  interface ConnectedPodcastYouTubeChannel {
    id: string;
    channelUrl: string;
    channelId?: string;
    title: string;
    avatarUrl?: string;
    category?: string;
    videoCount: number;
    lastSyncedAt: string;
    createdAt: string;
  }
  let cachedPodcastChannels: ConnectedPodcastYouTubeChannel[] = [];
  let cachedPodcastChannelsAt = 0;

  async function readPodcastYouTubeChannels(sbToken?: string): Promise<ConnectedPodcastYouTubeChannel[]> {
    try {
      const payload = await fetchExistingSupabasePayload(
        'app_settings',
        PODCAST_YT_CHANNELS_ID,
        sbToken ? { userAccessToken: sbToken } : undefined
      );
      if (payload && Array.isArray(payload.channels)) {
        const valid = (payload.channels as ConnectedPodcastYouTubeChannel[]).filter(
          (c) => c && typeof c.id === 'string' && typeof c.channelUrl === 'string' && c.channelUrl
        );
        cachedPodcastChannels = valid;
        cachedPodcastChannelsAt = Date.now();
        return valid;
      }
    } catch {
      // Return in-memory cache on transient error
    }
    return cachedPodcastChannels;
  }

  async function writePodcastYouTubeChannels(
    channels: ConnectedPodcastYouTubeChannel[],
    sbToken?: string
  ): Promise<boolean> {
    cachedPodcastChannels = channels;
    cachedPodcastChannelsAt = Date.now();
    const res = await pushBatchToSupabase(
      {
        app_settings: [
          {
            id: PODCAST_YT_CHANNELS_ID,
            channels,
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      sbToken ? { userAccessToken: sbToken } : undefined
    ).catch(() => ({ ok: false }));
    return Boolean(res.ok);
  }

  async function fetchVideosForConnectedPodcastChannels(
    channels: ConnectedPodcastYouTubeChannel[],
    bypassCache = false
  ): Promise<{
    channels: ConnectedPodcastYouTubeChannel[];
    videos: Array<DiscoveredYouTubeVideo & { connectedChannelId: string; connectedChannelCategory: string }>;
  }> {
    const videos: Array<DiscoveredYouTubeVideo & { connectedChannelId: string; connectedChannelCategory: string }> = [];
    const updatedChannels: ConnectedPodcastYouTubeChannel[] = [];
    const results = await Promise.allSettled(
      channels.map((ch) =>
        fetchYouTubeChannelVideos(ch.channelUrl, {
          bypassCache,
          maxResults: 24,
          fallbackTitle: ch.title,
        })
      )
    );
    const nowIso = new Date().toISOString();
    const seenVideoIds = new Set<string>();
    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      const res = results[i];
      if (res.status === 'fulfilled') {
        const fetched = res.value;
        const nextCh: ConnectedPodcastYouTubeChannel = {
          ...ch,
          channelId: fetched.channel.id || ch.channelId,
          title: fetched.channel.title && fetched.channel.title !== 'YouTube' ? fetched.channel.title : ch.title,
          avatarUrl: fetched.channel.avatarUrl || ch.avatarUrl,
          videoCount: fetched.videos.length,
          lastSyncedAt: nowIso,
        };
        updatedChannels.push(nextCh);
        for (const vid of fetched.videos) {
          if (!vid.youtubeId || seenVideoIds.has(vid.youtubeId)) continue;
          seenVideoIds.add(vid.youtubeId);
          videos.push({
            ...vid,
            channelTitle: vid.channelTitle && vid.channelTitle !== 'YouTube' ? vid.channelTitle : nextCh.title,
            connectedChannelId: nextCh.id,
            connectedChannelCategory: nextCh.category || 'Podcasts',
          });
        }
      } else {
        updatedChannels.push(ch);
      }
    }
    return { channels: updatedChannels, videos };
  }

  app.get('/api/podcasts/youtube-channels', safeAsync(async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const sbToken = extractSupabaseToken(req);
    const channels =
      !forceRefresh && cachedPodcastChannels.length > 0 && Date.now() - cachedPodcastChannelsAt < 45_000
        ? cachedPodcastChannels
        : await readPodcastYouTubeChannels(sbToken);
    const data = await fetchVideosForConnectedPodcastChannels(channels, forceRefresh);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      ok: true,
      channels: data.channels,
      videos: data.videos,
      fetchedAt: new Date().toISOString(),
    });
  }));

  app.post('/api/admin/podcasts/youtube-channels', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can connect podcast YouTube channels.' });
      return;
    }
    const rawUrl = typeof req.body?.channelUrl === 'string' ? req.body.channelUrl.trim() : '';
    const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim().slice(0, 60) : 'Music Talk';
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Please enter a valid YouTube channel URL or @handle.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    try {
      const live = await fetchYouTubeChannelVideos(rawUrl, { bypassCache: true, maxResults: 24 });
      const existing = await readPodcastYouTubeChannels(sbToken);
      const idSource = (live.channel.id || live.channel.url || rawUrl).toLowerCase();
      const chId = `ytpod_${crypto.createHash('sha1').update(idSource).digest('hex').slice(0, 12)}`;
      const nowIso = new Date().toISOString();
      const newChannel: ConnectedPodcastYouTubeChannel = {
        id: chId,
        channelUrl: live.channel.url || rawUrl,
        channelId: live.channel.id,
        title: live.channel.title || rawUrl,
        avatarUrl: live.channel.avatarUrl,
        category,
        videoCount: live.videos.length,
        lastSyncedAt: nowIso,
        createdAt: nowIso,
      };
      const nextChannels = [newChannel, ...existing.filter((c) => c.id !== chId && c.channelUrl !== newChannel.channelUrl)];
      await writePodcastYouTubeChannels(nextChannels, sbToken);
      res.json({
        ok: true,
        channel: newChannel,
        channels: nextChannels,
        videos: live.videos.map((v) => ({
          ...v,
          connectedChannelId: chId,
          connectedChannelCategory: category,
        })),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not verify this YouTube channel link.',
      });
    }
  }));

  app.post('/api/admin/podcasts/youtube-channels/sync', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can sync podcast YouTube channels.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    const channels = await readPodcastYouTubeChannels(sbToken);
    const data = await fetchVideosForConnectedPodcastChannels(channels, true);
    await writePodcastYouTubeChannels(data.channels, sbToken);
    res.json({
      ok: true,
      channels: data.channels,
      videos: data.videos,
      fetchedAt: new Date().toISOString(),
    });
  }));

  app.delete('/api/admin/podcasts/youtube-channels/:id', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can remove podcast YouTube channels.' });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    const sbToken = extractSupabaseToken(req);
    const existing = await readPodcastYouTubeChannels(sbToken);
    const nextChannels = existing.filter((c) => c.id !== targetId);
    await writePodcastYouTubeChannels(nextChannels, sbToken);
    res.json({ ok: true, channels: nextChannels });
  }));

  const centralVideoUpload = multer({
    storage,
    limits: {
      fileSize: 200 * 1024 * 1024,
      files: 2,
    },
    fileFilter: (_req, file, cb) => {
      const resolved = resolveAllowedUploadType(file.mimetype, file.originalname);
      if (file.fieldname === 'thumbnail') {
        if (!resolved || resolved.category !== 'image' || resolved.ext === '.svg' || resolved.ext === '.ico') {
          cb(new Error('Thumbnail must be JPG, PNG, or WEBP.'));
          return;
        }
        cb(null, true);
        return;
      }
      if (!resolved || resolved.category !== 'video') {
        cb(new Error(`Unsupported video format (${file.mimetype || path.extname(file.originalname) || 'unknown'}). Allowed formats: MP4, MOV, WEBM.`));
        return;
      }
      cb(null, true);
    },
  });

  async function executeResumableUploadToOfficialChannel(params: {
    filePath: string;
    mimeType: string;
    fileSize: number;
    title: string;
    description: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    tags?: string[];
    thumbnailPath?: string | null;
    thumbnailMimeType?: string;
    ytToken: string;
  }): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    video?: {
      youtubeId: string;
      title: string;
      description: string;
      thumbnailUrl: string;
      privacyStatus: string;
      publishedAt: string;
      channelId: string;
      channelHandle: string;
      channelTitle: string;
    };
  }> {
    const initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.ytToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(params.fileSize),
          'X-Upload-Content-Type': params.mimeType,
        },
        body: JSON.stringify({
          snippet: {
            title: params.title.slice(0, 100),
            description: params.description.slice(0, 4500),
            categoryId: '10',
            ...(params.tags && params.tags.length > 0 ? { tags: params.tags.slice(0, 15) } : {}),
          },
          status: {
            privacyStatus: params.privacyStatus,
            selfDeclaredMadeForKids: false,
          },
        }),
      }
    );

    if (!initRes.ok) {
      const errBody = await initRes.json().catch(() => ({}));
      return {
        ok: false,
        status: initRes.status,
        error: errBody?.error?.message || 'Official publishing channel rejected the upload session.',
      };
    }

    const uploadLocation = initRes.headers.get('location');
    if (!uploadLocation || !uploadLocation.startsWith('https://')) {
      return {
        ok: false,
        status: 502,
        error: 'YouTube did not return a resumable upload session URL.',
      };
    }

    const fileBuffer = await fs.promises.readFile(params.filePath);
    const putRes = await fetch(uploadLocation, {
      method: 'PUT',
      headers: {
        'Content-Length': String(fileBuffer.length),
        'Content-Type': params.mimeType,
      },
      body: fileBuffer,
    });

    const ytVideo = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !ytVideo?.id) {
      return {
        ok: false,
        status: putRes.status || 502,
        error: ytVideo?.error?.message || 'Transfer to official publishing channel failed.',
      };
    }

    let uploadedThumbUrl = '';
    if (params.thumbnailPath && fs.existsSync(params.thumbnailPath)) {
      try {
        const thumbBytes = await fs.promises.readFile(params.thumbnailPath);
        const thumbMime = params.thumbnailMimeType || 'image/jpeg';
        const thumbRes = await fetch(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(ytVideo.id)}&uploadType=media`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${params.ytToken}`,
              'Content-Type': thumbMime,
              'Content-Length': String(thumbBytes.length),
            },
            body: thumbBytes,
          }
        );
        if (thumbRes.ok) {
          const thumbData = await thumbRes.json().catch(() => ({}));
          const item = Array.isArray(thumbData?.items) ? thumbData.items[0] : null;
          uploadedThumbUrl = item?.maxres?.url || item?.high?.url || item?.medium?.url || '';
        }
      } catch {
        // Non-fatal
      }
    }

    const thumbnailUrl =
      uploadedThumbUrl ||
      ytVideo.snippet?.thumbnails?.maxres?.url ||
      ytVideo.snippet?.thumbnails?.high?.url ||
      ytVideo.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${ytVideo.id}/hqdefault.jpg`;

    officialVideosCache.expiresAt = 0;

    return {
      ok: true,
      status: 200,
      video: {
        youtubeId: ytVideo.id,
        title: ytVideo.snippet?.title || params.title,
        description: ytVideo.snippet?.description || params.description,
        thumbnailUrl,
        privacyStatus: ytVideo.status?.privacyStatus || params.privacyStatus,
        publishedAt: ytVideo.snippet?.publishedAt || new Date().toISOString(),
        channelId: officialYouTubeSession?.channelId || '',
        channelHandle: getOfficialYtHandle().handle,
        channelTitle: officialYouTubeSession?.channelTitle || 'Zedvevo Videos',
      },
    };
  }

  app.post('/api/youtube/central-upload', requireFirebaseAuth, uploadRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    const processCentralUpload = async (params: {
      resolvedPath: string;
      filename: string;
      mimeType: string;
      fileSize: number;
      thumbFile?: Express.Multer.File;
      uploadedThumbPath: string | null;
      unlinkSourceOnFinish: boolean;
    }) => {
      const { resolvedPath, filename, mimeType, fileSize, thumbFile, uploadedThumbPath, unlinkSourceOnFinish } = params;
      let preserveForRetry = false;
      let verifiedPaymentRef: string | null = null;
      try {
        const sbToken = extractSupabaseToken(req);
        if (isVerifiedAdminRequest(req) && (req.authToken || sbToken)) {
          await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
          await Promise.all([
            hydrateYouTubeConfigFromFirestore(req.authToken, sbToken),
            hydrateYouTubeSessionFromFirestore(req.authToken, sbToken),
          ]);
        } else {
          const pubFlag = await readPublicAutoPublishYouTubeFlag();
          if (typeof pubFlag === 'boolean') {
            writeYouTubePublishingFlags({ autoPublishYouTube: pubFlag });
          }
        }
        const ytFlags = readYouTubePublishingFlags();
        const isAdminDirect = isVerifiedAdminRequest(req);
        if (!isAdminDirect) {
          const livePricing = await getDynamicUploadPricing(sbToken || req.authToken);
          const proofCheck = await verifyUploadAuthTokenWithStore(req.body?.uploadAuthToken, req.uid || '', 'video', {
            currentRequiredFeeZmw: livePricing.effectiveVideoFeeZmw,
            authToken: req.authToken,
          });
          if (!proofCheck.ok || !proofCheck.payload) {
            res.status(402).json({
              error:
                proofCheck.error ||
                `Payment verification (K${livePricing.effectiveVideoFeeZmw}) is required before publishing a video.`,
            });
            return;
          }
          verifiedPaymentRef = proofCheck.payload.paymentReference;
        }

        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
        const rawPrivacy = typeof req.body?.privacyStatus === 'string' ? req.body.privacyStatus : 'public';
        const privacyStatus: 'public' | 'unlisted' | 'private' =
          rawPrivacy === 'unlisted' || rawPrivacy === 'private' ? rawPrivacy : 'public';

        if (!title) {
          res.status(400).json({ error: 'Video title is required for publishing.' });
          return;
        }

        const fileBytes = await fs.promises.readFile(resolvedPath);
        const fileHash = crypto.createHash('sha256').update(fileBytes).digest('hex');

        let clientHashes: string[] = [];
        try {
          const rawHashes = req.body?.existingHashes;
          const parsed = Array.isArray(rawHashes)
            ? rawHashes
            : JSON.parse(typeof rawHashes === 'string' ? rawHashes : '[]');
          if (Array.isArray(parsed)) {
            clientHashes = parsed.filter((h): h is string => typeof h === 'string');
          }
        } catch {
          clientHashes = [];
        }

        if (seenUploadFileHashes.has(fileHash) || clientHashes.includes(fileHash)) {
          res.status(409).json({
            error: 'Duplicate video file detected. This video has already been submitted to Zedvevo.',
            fileHash,
          });
          return;
        }

        const ensureRetryName = async (): Promise<string> => {
          if (filename.startsWith('yt_retry_')) return filename;
          const retryName = `yt_retry_${filename}`;
          const retryPath = path.resolve(UPLOADS_DIR, retryName);
          await fs.promises.rename(resolvedPath, retryPath);
          if (fileBytes.length <= 4 * 1024 * 1024) {
            void persistUploadToMediaStore({
              filename: retryName,
              filePath: retryPath,
              mimeType,
              uploadedBy: req.uid || 'anonymous',
              authToken: req.authToken,
            });
          }
          return retryName;
        };

        if (!ytFlags.autoPublishYouTube && !isAdminDirect) {
          const retryName = await ensureRetryName();
          preserveForRetry = true;
          res.status(503).json({
            error: 'Automatic YouTube publishing is currently paused by administration. Saved locally for manual publishing.',
            retryFileUrl: `/uploads/${retryName}`,
            fileHash,
          });
          return;
        }

        const ytToken = await refreshOfficialTokenIfNeeded();
        if (!ytToken || !officialYouTubeSession?.channelId) {
          const retryName = await ensureRetryName();
          preserveForRetry = true;
          if (verifiedPaymentRef) {
            const ledger = readLedger();
            const tx = ledger.transactions[verifiedPaymentRef];
            if (tx) {
              tx.mediaProcessingFailed = true;
              tx.consumedByMedia = false;
              tx.workflowStatus = 'UPLOAD_FAILED';
              tx.mediaError = 'Official publishing channel is not authorized yet.';
              tx.updatedAt = new Date().toISOString();
              writeLedger(ledger);
              void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
              broadcastPaymentSync(tx);
            }
          }
          res.status(503).json({
            error: `Official ${getOfficialYtHandle().handle} publishing channel is not authorized by an administrator yet. Video queued for admin retry (your K12 payment receipt is preserved).`,
            retryFileUrl: `/uploads/${retryName}`,
            fileHash,
          });
          return;
        }

        let effectiveThumbPath = uploadedThumbPath;
        let tempAutoThumb: string | null = null;
        if (!effectiveThumbPath) {
          const generatedThumbPath = path.resolve(UPLOADS_DIR, `yt_thumb_${crypto.randomUUID()}.jpg`);
          if (await extractSharpVideoFrameWithFfmpeg(resolvedPath, generatedThumbPath)) {
            effectiveThumbPath = generatedThumbPath;
            tempAutoThumb = generatedThumbPath;
          }
        }

        const result = await executeResumableUploadToOfficialChannel({
          filePath: resolvedPath,
          mimeType,
          fileSize,
          title,
          description,
          privacyStatus,
          thumbnailPath: effectiveThumbPath,
          thumbnailMimeType: thumbFile?.mimetype || (tempAutoThumb ? 'image/jpeg' : undefined),
          ytToken,
        });
        if (tempAutoThumb) {
          fs.promises.unlink(tempAutoThumb).catch(() => {});
        }

        if (!result.ok || !result.video) {
          const retryName = await ensureRetryName();
          preserveForRetry = true;
          if (verifiedPaymentRef) {
            const ledger = readLedger();
            const tx = ledger.transactions[verifiedPaymentRef];
            if (tx) {
              tx.mediaProcessingFailed = true;
              tx.consumedByMedia = false;
              tx.workflowStatus = 'UPLOAD_FAILED';
              tx.mediaError = result.error || 'Central publishing upload failed.';
              tx.updatedAt = new Date().toISOString();
              writeLedger(ledger);
              void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
              broadcastPaymentSync(tx);
            }
          }
          res.status(result.status || 502).json({
            error: result.error || 'Central publishing upload failed. Queued for admin retry (no extra payment needed).',
            retryFileUrl: `/uploads/${retryName}`,
            fileHash,
          });
          return;
        }

        seenUploadFileHashes.add(fileHash);
        const allowedDownloadUrl = `/uploads/${filename}`;
        void persistUploadToMediaStore({
          filename,
          filePath: resolvedPath,
          mimeType,
          uploadedBy: req.uid || 'anonymous',
          authToken: req.authToken,
        }).catch(() => {});
        if (verifiedPaymentRef) {
          const ledger = readLedger();
          const tx = ledger.transactions[verifiedPaymentRef];
          if (tx) {
            tx.consumedByMedia = true;
            tx.mediaProcessingFailed = false;
            tx.mediaError = undefined;
            tx.workflowStatus = 'UPLOAD_COMPLETED';
            tx.uploadProgress = 100;
            tx.updatedAt = new Date().toISOString();
            writeLedger(ledger);
            void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
            broadcastPaymentSync(tx);
          }
        }
        res.json({
          ...result.video,
          fileHash,
          allowedDownloadUrl,
        });
      } catch {
        if (verifiedPaymentRef) {
          const ledger = readLedger();
          const tx = ledger.transactions[verifiedPaymentRef];
          if (tx) {
            tx.mediaProcessingFailed = true;
            tx.consumedByMedia = false;
            tx.workflowStatus = 'UPLOAD_FAILED';
            tx.mediaError = 'Network error during centralized video publishing.';
            tx.updatedAt = new Date().toISOString();
            writeLedger(ledger);
            void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
            broadcastPaymentSync(tx);
          }
        }
        if (!res.headersSent) {
          res.status(502).json({ error: 'Network error during centralized video publishing. Your K12 payment receipt remains valid to retry.' });
        }
      } finally {
        if (!preserveForRetry && unlinkSourceOnFinish) {
          fs.promises.unlink(resolvedPath).catch(() => {});
        }
        if (thumbFile) {
          const thumbResolved = path.resolve(UPLOADS_DIR, thumbFile.filename);
          fs.promises.unlink(thumbResolved).catch(() => {});
        }
      }
    };

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (contentType.includes('application/json')) {
      void (async () => {
        try {
          const resolvedPath = await ensureUploadFileOnDisk(req.body?.videoUrl);
          if (!resolvedPath) {
            res.status(400).json({ error: 'Staged video file not found in /uploads/ storage.' });
            return;
          }
          const stat = await fs.promises.stat(resolvedPath);
          const filename = path.basename(resolvedPath);
          const allowed = resolveAllowedUploadType(
            typeof req.body?.mimeType === 'string' ? req.body.mimeType : '',
            filename
          );
          if (!allowed || allowed.category !== 'video') {
            res.status(400).json({ error: 'Unsupported staged video format.' });
            return;
          }
          const uploadedThumbPath = await ensureUploadFileOnDisk(req.body?.thumbnailUrl);
          await processCentralUpload({
            resolvedPath,
            filename,
            mimeType: allowed.mime,
            fileSize: stat.size,
            uploadedThumbPath,
            unlinkSourceOnFinish: false,
          });
        } catch (err) {
          console.error('[central-upload-json-error]', err);
          if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to initialize centralized video publish.' });
          }
        }
      })();
      return;
    }

    centralVideoUpload.fields([
      { name: 'file', maxCount: 1 },
      { name: 'thumbnail', maxCount: 1 },
    ])(req, res, async (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Video file rejected.';
        res.status(400).json({ error: message });
        return;
      }
      const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const videoFile = filesMap.file?.[0];
      const thumbFile = filesMap.thumbnail?.[0];
      if (!videoFile) {
        res.status(400).json({ error: 'Please select a video file from your device.' });
        return;
      }

      const resolvedPath = path.resolve(UPLOADS_DIR, videoFile.filename);
      if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }
      const allowed = resolveAllowedUploadType(videoFile.mimetype, videoFile.originalname);
      const uploadedThumbPath = thumbFile
        ? path.resolve(UPLOADS_DIR, thumbFile.filename)
        : await ensureUploadFileOnDisk(req.body?.thumbnailUrl);

      await processCentralUpload({
        resolvedPath,
        filename: videoFile.filename,
        mimeType: allowed?.mime || videoFile.mimetype,
        fileSize: videoFile.size,
        thumbFile,
        uploadedThumbPath,
        unlinkSourceOnFinish: false,
      });
    });
  });

  app.post('/api/youtube/central-retry', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can retry failed publishing jobs.' });
      return;
    }

    const sbToken = extractSupabaseToken(req);
    await hydrateSupabaseSecretConfig(req.authToken).catch(() => {});
    await Promise.all([
      hydrateYouTubeConfigFromFirestore(req.authToken, sbToken),
      hydrateYouTubeSessionFromFirestore(req.authToken, sbToken),
    ]);

    const { retryFileUrl, title, description, privacyStatus, fileHash, thumbnailUrl } = req.body || {};
    const resolved = await ensureUploadFileOnDisk(retryFileUrl);
    if (!resolved || !path.basename(resolved).startsWith('yt_retry_')) {
      res.status(404).json({ error: 'Queued retry video file was not found on the server.' });
      return;
    }

    const ytToken = await refreshOfficialTokenIfNeeded(req.authToken, req.userEmail, sbToken);
    if (!ytToken || !officialYouTubeSession?.channelId) {
      res.status(503).json({ error: `Connect and verify ${getOfficialYtHandle().handle} in Admin Settings before retrying.` });
      return;
    }

    try {
      const stat = await fs.promises.stat(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const mimeType = ext === '.mov' ? 'video/quicktime' : ext === '.webm' ? 'video/webm' : 'video/mp4';
      const safePrivacy: 'public' | 'unlisted' | 'private' =
        privacyStatus === 'unlisted' || privacyStatus === 'private' ? privacyStatus : 'public';

      const result = await executeResumableUploadToOfficialChannel({
        filePath: resolved,
        mimeType,
        fileSize: stat.size,
        title: typeof title === 'string' && title.trim() ? title.trim() : 'Zedvevo Video',
        description: typeof description === 'string' ? description.trim() : '',
        privacyStatus: safePrivacy,
        thumbnailPath: await ensureUploadFileOnDisk(thumbnailUrl),
        ytToken,
      });

      if (!result.ok || !result.video) {
        res.status(result.status || 502).json({ error: result.error || 'Retry failed.' });
        return;
      }

      if (typeof fileHash === 'string' && fileHash) {
        seenUploadFileHashes.add(fileHash);
      }
      fs.promises.unlink(resolved).catch(() => {});
      res.json(result.video);
    } catch {
      res.status(502).json({ error: 'Failed to process queued video retry.' });
    }
  }));

  app.post('/api/media/process-thumbnail', requireFirebaseAuth, uploadRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const mediaType =
      body.mediaType === 'video'
        ? 'video'
        : body.mediaType === 'album'
          ? 'album'
          : body.mediaType === 'icon'
            ? 'icon'
            : body.mediaType === 'logo'
              ? 'logo'
              : 'song';
    const sourceImgParam = typeof body.sourceImageUrl === 'string' ? body.sourceImageUrl.trim() : '';
    if (
      (mediaType === 'song' || mediaType === 'album') &&
      (!sourceImgParam || sourceImgParam.includes('zedvevo-logo.svg') || sourceImgParam.includes('zedvevo-og.png'))
    ) {
      res.status(400).json({ error: 'Real cover artwork is required. Please upload a valid image file.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const result = await generateStandardizedThumbnails({
      mediaType,
      sourceImageUrl: sourceImgParam || undefined,
      sourceVideoUrl: typeof body.sourceVideoUrl === 'string' ? body.sourceVideoUrl : undefined,
      youtubeId: typeof body.youtubeId === 'string' ? body.youtubeId : undefined,
      title: typeof body.title === 'string' ? body.title : undefined,
      artistName: typeof body.artistName === 'string' ? body.artistName : undefined,
      genre: typeof body.genre === 'string' ? body.genre : undefined,
      uploadedBy: req.uid,
      authToken: req.authToken,
    });
    if (!result) {
      res.status(500).json({ error: 'Unable to process the uploaded artwork image. Please re-upload a valid JPG, PNG, or WebP image.' });
      return;
    }
    res.json({ ok: true, ...result });
  }));

  function decodeFirestoreValue(val: unknown): unknown {
    if (!val || typeof val !== 'object') return undefined;
    const v = val as Record<string, unknown>;
    if (typeof v.stringValue === 'string') return v.stringValue;
    if (typeof v.booleanValue === 'boolean') return v.booleanValue;
    if (v.integerValue !== undefined) return Number(v.integerValue);
    if (v.doubleValue !== undefined) return Number(v.doubleValue);
    if (v.nullValue !== undefined) return null;
    if (typeof v.timestampValue === 'string') return v.timestampValue;
    if (v.mapValue && typeof v.mapValue === 'object') {
      const fields = (v.mapValue as { fields?: Record<string, unknown> }).fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, fv] of Object.entries(fields)) {
        out[k] = decodeFirestoreValue(fv);
      }
      return out;
    }
    if (v.arrayValue && typeof v.arrayValue === 'object') {
      const vals = (v.arrayValue as { values?: unknown[] }).values || [];
      return vals.map(decodeFirestoreValue);
    }
    return undefined;
  }

  function decodeFirestoreDocument(doc: { name?: string; fields?: Record<string, unknown> }): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (doc.name) {
      out.id = doc.name.split('/').pop();
    }
    for (const [k, fv] of Object.entries(doc.fields || {})) {
      const decoded = decodeFirestoreValue(fv);
      if (decoded !== undefined) out[k] = decoded;
    }
    return out;
  }

  function encodeFirestoreValue(val: unknown): Record<string, unknown> {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'string') return { stringValue: val };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map(encodeFirestoreValue) } };
    }
    if (typeof val === 'object') {
      const fields: Record<string, unknown> = {};
      for (const [k, sub] of Object.entries(val as Record<string, unknown>)) {
        if (sub !== undefined) fields[k] = encodeFirestoreValue(sub);
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  async function queryPublicFirestoreCollectionRest(
    collectionName: string,
    maxRows = 200
  ): Promise<Array<Record<string, unknown>> | null> {
    if (DISABLE_FIRESTORE_DB) {
      const sbTable = FIRESTORE_COL_TO_SUPABASE_TABLE[collectionName];
      if (!sbTable) return [];
      const rows = await listSupabaseRows(sbTable, Math.min(Math.max(1, maxRows), 500)).catch(() => []);
      if (
        collectionName === 'musicTracks' ||
        collectionName === 'videos' ||
        collectionName === 'podcasts' ||
        collectionName === 'podcast_episodes' ||
        collectionName === 'albums'
      ) {
        return rows.filter((r) => r.isPublished !== false);
      }
      if (collectionName === 'awards_campaigns') {
        return rows.filter((r) => ['active', 'paused', 'closed'].includes(String(r.status || '')));
      }
      if (collectionName === 'award_nominees') {
        return rows.filter((r) => r.status === 'approved');
      }
      if (collectionName === 'playlists') {
        return rows.filter((r) => r.isPublic !== false);
      }
      if (collectionName === 'advertisements') {
        return rows.filter((r) => r.active !== false);
      }
      return rows;
    }
    if (!firebaseProjectId || !firestoreDatabaseId) return [];
    let where: Record<string, unknown> | null = null;
    if (
      collectionName === 'musicTracks' ||
      collectionName === 'videos' ||
      collectionName === 'podcasts' ||
      collectionName === 'podcast_episodes' ||
      collectionName === 'albums'
    ) {
      where = {
        fieldFilter: {
          field: { fieldPath: 'isPublished' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      };
    } else if (collectionName === 'awards_campaigns') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'IN',
          value: {
            arrayValue: {
              values: [
                { stringValue: 'active' },
                { stringValue: 'paused' },
                { stringValue: 'closed' },
              ],
            },
          },
        },
      };
    } else if (collectionName === 'award_categories') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'campaignId' },
          op: 'GREATER_THAN',
          value: { stringValue: '' },
        },
      };
    } else if (collectionName === 'award_nominees') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'approved' },
        },
      };
    } else if (collectionName === 'publicProfiles') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'role' },
          op: 'IN',
          value: {
            arrayValue: {
              values: [
                { stringValue: 'artist' },
                { stringValue: 'creator' },
                { stringValue: 'listener' },
                { stringValue: 'label' },
                { stringValue: 'influencer' },
              ],
            },
          },
        },
      };
    } else if (collectionName === 'feedPosts') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'isSponsored' },
          op: 'IN',
          value: {
            arrayValue: {
              values: [{ booleanValue: true }, { booleanValue: false }],
            },
          },
        },
      };
    } else if (collectionName === 'playlists') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'isPublic' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      };
    } else if (collectionName === 'facebook_pages') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'enabled' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      };
    } else if (collectionName === 'facebook_posts') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'publishedAtMs' },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { integerValue: '0' },
        },
      };
    } else if (collectionName === 'artist_profiles') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'followersCount' },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { integerValue: '0' },
        },
      };
    } else if (collectionName === 'advertisements') {
      where = {
        fieldFilter: {
          field: { fieldPath: 'active' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      };
    }

    if (!where) return null;

    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:runQuery`;
      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: collectionName }],
        where,
        limit: Math.min(Math.max(1, maxRows), 300),
      };
      if (collectionName === 'facebook_posts') {
        structuredQuery.orderBy = [{ field: { fieldPath: 'publishedAtMs' }, direction: 'DESCENDING' }];
      }
      let res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok && structuredQuery.orderBy) {
        delete structuredQuery.orderBy;
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery }),
          signal: AbortSignal.timeout(8_000),
        });
      }
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{
        document?: { name?: string; fields?: Record<string, unknown> };
      }>;
      const decoded = rows
        .map((r) => (r.document ? decodeFirestoreDocument(r.document) : null))
        .filter((d): d is Record<string, unknown> => Boolean(d));
      if (collectionName === 'facebook_posts') {
        decoded.sort((a, b) => Number(b.publishedAtMs || 0) - Number(a.publishedAtMs || 0));
      }
      return decoded;
    } catch {
      return [];
    }
  }

  async function listFirestoreCollectionDocs(collectionName: string, authToken?: string): Promise<Array<Record<string, unknown>>> {
    if (DISABLE_FIRESTORE_DB) {
      if (collectionName === 'jingleSettings') {
        const doc = await fetchExistingSupabasePayload('app_settings', 'jingle_settings').catch(() => null);
        return doc ? [doc] : [];
      }
      if (collectionName === 'adminSettings' || collectionName === 'publicConfig') {
        const doc = await fetchExistingSupabasePayload('app_settings', 'admin_settings').catch(() => null);
        return doc ? [doc] : [];
      }
      if (collectionName === 'award_settings') {
        const doc = await fetchExistingSupabasePayload('app_settings', 'award_settings').catch(() => null);
        return doc ? [doc] : [];
      }
      const sbTable = FIRESTORE_COL_TO_SUPABASE_TABLE[collectionName];
      if (sbTable) {
        return await listSupabaseRows(sbTable, 500).catch(() => []);
      }
      return [];
    }
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        const snap = await adminDb.collection(collectionName).get();
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
      } catch {
        // Fallback to REST
      }
    }
    if (!firebaseProjectId || !firestoreDatabaseId) return [];
    const results: Array<Record<string, unknown>> = [];
    let pageToken = '';
    for (let page = 0; page < 10; page++) {
      const qs = new URLSearchParams({ pageSize: '200' });
      if (pageToken) qs.set('pageToken', pageToken);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}?${qs.toString()}`;
      const res = await fetch(url, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        if (page === 0 && (res.status === 401 || res.status === 403)) {
          const publicDocs = await queryPublicFirestoreCollectionRest(collectionName, 250);
          if (publicDocs) return publicDocs;
        }
        break;
      }
      const data = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
        nextPageToken?: string;
      };
      for (const doc of data.documents || []) {
        results.push(decodeFirestoreDocument(doc));
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return results;
  }

  async function readFirestoreDocByKeyOrSlug(
    collectionName: string,
    key: string,
    authToken?: string
  ): Promise<Record<string, unknown> | null> {
    const clean = key.trim();
    if (!clean) return null;
    if (DISABLE_FIRESTORE_DB) {
      const sbTable = FIRESTORE_COL_TO_SUPABASE_TABLE[collectionName];
      if (!sbTable) return null;
      const direct = await fetchExistingSupabasePayload(sbTable, clean).catch(() => null);
      if (direct) return { ...direct, id: String(direct.id || direct.uid || clean) };
      const rows = await listSupabaseRows(sbTable, 500).catch(() => []);
      const cleanLower = clean.toLowerCase();
      const tailMatch = cleanLower.match(/-([a-z0-9]{5,10})$/)?.[1] || '';
      const found = rows.find((d) => {
        const docId = String(d.id || d.uid || '').trim();
        const docSlug = String(d.slug || '').trim().toLowerCase();
        const uname = String(d.username || '').trim().toLowerCase();
        if (docId === clean || (docSlug && docSlug === cleanLower) || (uname && uname === cleanLower)) {
          return true;
        }
        const rawTitle = String(d.title || d.name || d.displayName || d.stageName || '').trim();
        const computedSlug = `${slugifySharePart(rawTitle || 'zedvevo')}-${docId.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}`.toLowerCase();
        if (computedSlug === cleanLower) return true;
        if (tailMatch && tailMatch.length >= 6) {
          const idTail6 = docId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toLowerCase();
          if (idTail6 && idTail6 === tailMatch) return true;
        }
        return false;
      });
      return found || null;
    }
    if (!firebaseProjectId || !firestoreDatabaseId) return null;
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        const directSnap = await adminDb.collection(collectionName).doc(clean).get();
        if (directSnap.exists) {
          return { id: directSnap.id, ...(directSnap.data() as Record<string, unknown>) };
        }
        const slugSnap = await adminDb.collection(collectionName).where('slug', '==', clean).limit(1).get();
        if (!slugSnap.empty) {
          const doc = slugSnap.docs[0];
          return { id: doc.id, ...(doc.data() as Record<string, unknown>) };
        }
      } catch {
        // Fallback to REST
      }
    }

    try {
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(clean)}`;
      const directRes = await fetch(docUrl, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        signal: AbortSignal.timeout(4_500),
      });
      if (directRes.ok) {
        const doc = (await directRes.json()) as { name?: string; fields?: Record<string, unknown> };
        return decodeFirestoreDocument(doc);
      }

      const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:runQuery`;
      const qRes = await fetch(queryUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collectionName }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'slug' },
                op: 'EQUAL',
                value: { stringValue: clean },
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (qRes.ok) {
        const rows = (await qRes.json()) as Array<{ document?: { name?: string; fields?: Record<string, unknown> } }>;
        const matchDoc = rows.find((r) => r.document)?.document;
        if (matchDoc) return decodeFirestoreDocument(matchDoc);
      }

      // Fallback: match against public collection documents when .slug is missing or generated from title + trailing 6-char ID
      const publicDocs = await queryPublicFirestoreCollectionRest(collectionName, 250);
      if (publicDocs && publicDocs.length > 0) {
        const cleanLower = clean.toLowerCase();
        const tailMatch = cleanLower.match(/-([a-z0-9]{5,10})$/)?.[1] || '';
        const found = publicDocs.find((d) => {
          const docId = String(d.id || '').trim();
          const docSlug = String(d.slug || '').trim().toLowerCase();
          const uname = String(d.username || '').trim().toLowerCase();
          if (docId === clean || (docSlug && docSlug === cleanLower) || (uname && uname === cleanLower)) {
            return true;
          }
          const rawTitle = String(d.title || d.name || d.displayName || d.stageName || '').trim();
          const computedSlug = `${slugifySharePart(rawTitle || 'zedvevo')}-${docId.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}`.toLowerCase();
          if (computedSlug === cleanLower) return true;
          if (tailMatch && tailMatch.length >= 6) {
            const idTail6 = docId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toLowerCase();
            if (idTail6 && idTail6 === tailMatch) return true;
          }
          return false;
        });
        if (found) return found;
      }
    } catch {
      // Ignore transient REST read errors
    }
    return null;
  }

  async function patchFirestoreMediaDoc(
    collectionName: string,
    docId: string,
    fullUpdates: Record<string, unknown>,
    coreUpdates: Record<string, unknown>,
    authToken?: string
  ): Promise<{ ok: boolean; usedFallbackCore: boolean }> {
    if (DISABLE_FIRESTORE_DB) {
      const sbTable = FIRESTORE_COL_TO_SUPABASE_TABLE[collectionName];
      if (!sbTable) return { ok: false, usedFallbackCore: false };
      const existing = (await fetchExistingSupabasePayload(sbTable, docId).catch(() => null)) || {};
      const merged = {
        ...existing,
        ...fullUpdates,
        id: docId,
        updatedAt: new Date().toISOString(),
      };
      const sbRes = await pushBatchToSupabase({ [sbTable]: [merged] });
      return { ok: sbRes.ok, usedFallbackCore: false };
    }
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        await adminDb.collection(collectionName).doc(docId).update({
          ...fullUpdates,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { ok: true, usedFallbackCore: false };
      } catch {
        try {
          await adminDb.collection(collectionName).doc(docId).update({
            ...coreUpdates,
            updatedAt: FieldValue.serverTimestamp(),
          });
          return { ok: true, usedFallbackCore: true };
        } catch {
          // Fallback to REST
        }
      }
    }
    if (!firebaseProjectId || !firestoreDatabaseId || !authToken) {
      return { ok: false, usedFallbackCore: false };
    }

    const commitUpdate = async (fieldsMap: Record<string, unknown>): Promise<boolean> => {
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
      const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/${collectionName}/${docId}`;
      const encodedFields: Record<string, unknown> = {};
      const fieldPaths: string[] = [];
      for (const [k, v] of Object.entries(fieldsMap)) {
        if (v !== undefined) {
          encodedFields[k] = encodeFirestoreValue(v);
          fieldPaths.push(k);
        }
      }
      if (fieldPaths.length === 0) return true;
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: [
            {
              update: { name: docName, fields: encodedFields },
              updateMask: { fieldPaths },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      });
      return res.ok;
    };

    if (await commitUpdate(fullUpdates)) {
      return { ok: true, usedFallbackCore: false };
    }
    if (await commitUpdate(coreUpdates)) {
      return { ok: true, usedFallbackCore: true };
    }
    return { ok: false, usedFallbackCore: false };
  }

  function auditMediaItemNeeds(doc: Record<string, unknown>, mediaType: 'song' | 'video'): {
    needsThumbnail: boolean;
    needsVariants: boolean;
    needsMetadata: boolean;
  } {
    const rawImg = String(mediaType === 'song' ? doc.coverUrl || '' : doc.thumbnailUrl || '').trim();
    const isManaged = Boolean(deriveServerManagedVariants(rawImg));
    const missingOrLogo = !rawImg || rawImg.includes('zedvevo-logo.svg') || rawImg.startsWith('data:');
    const needsVariants = !isManaged || !doc.ogImageUrl || !doc.mobileThumbnailUrl;
    const needsMetadata = !doc.slug || !doc.imageAlt || !doc.seoTitle || !doc.seoDescription || !doc.publicUrl || !doc.mediaType;
    return {
      needsThumbnail: missingOrLogo,
      needsVariants,
      needsMetadata,
    };
  }

  type RealtimeEventPayload = {
    table: SupabaseTableName | 'engagement' | 'payment_sync';
    eventType: 'INSERT' | 'UPDATE' | 'DELETE' | 'REFRESH';
    id: string;
    record?: Record<string, unknown> | null;
    ts: number;
  };

  const realtimeClients = new Set<Response>();
  const MAX_REALTIME_CLIENTS = 500;
  let realtimeVersionTs = Date.now();

  function broadcastRealtimeEvent(evt: Omit<RealtimeEventPayload, 'ts'>): void {
    realtimeVersionTs = Date.now();
    const payload: RealtimeEventPayload = { ...evt, ts: realtimeVersionTs };
    if (realtimeClients.size === 0) return;
    const frame = `event: update\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of Array.from(realtimeClients)) {
      try {
        if (client.writableEnded || client.destroyed) {
          realtimeClients.delete(client);
          continue;
        }
        client.write(frame);
      } catch {
        realtimeClients.delete(client);
      }
    }
  }

  function broadcastBatchMutation(
    batch: Partial<Record<SupabaseTableName, Record<string, unknown>[]>>,
    eventType: 'INSERT' | 'UPDATE' = 'UPDATE'
  ): void {
    for (const [tbl, rows] of Object.entries(batch) as Array<[SupabaseTableName, Record<string, unknown>[] | undefined]>) {
      if (!Array.isArray(rows) || rows.length === 0) continue;
      if (rows.length > 25) {
        broadcastRealtimeEvent({ table: tbl, eventType: 'REFRESH', id: '*', record: null });
        continue;
      }
      for (const row of rows) {
        const rid = String(row.id || row.uid || '').trim();
        if (!rid) continue;
        broadcastRealtimeEvent({ table: tbl, eventType, id: rid, record: row });
      }
    }
  }

  app.get('/api/realtime/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    if (realtimeClients.size >= MAX_REALTIME_CLIENTS) {
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, mode: 'poll', ts: realtimeVersionTs })}\n\n`);
      res.end();
      return;
    }
    realtimeClients.add(res);
    res.write(`retry: 3000\nevent: connected\ndata: ${JSON.stringify({ ok: true, mode: 'stream', ts: realtimeVersionTs })}\n\n`);
    const heartbeat = setInterval(() => {
      try {
        if (res.writableEnded || res.destroyed) {
          clearInterval(heartbeat);
          realtimeClients.delete(res);
          return;
        }
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        realtimeClients.delete(res);
      }
    }, 20_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      realtimeClients.delete(res);
    });
  });

  let publicCatalogCache: { ts: number; data: Record<string, unknown> } | null = null;

  app.get('/api/public/catalog', safeAsync(async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    let basePayload: Record<string, unknown>;
    if (publicCatalogCache && Date.now() - publicCatalogCache.ts < 3_000 && req.query.fresh !== '1') {
      basePayload = publicCatalogCache.data;
    } else {
      const [
        artistProfiles,
        publicProfiles,
        rawTracks,
        rawAlbums,
        rawPlaylists,
        rawVideos,
        rawPodcasts,
        rawPodcastEpisodes,
        rawAwardsCampaigns,
        awardCategories,
        rawAwardNominees,
        heroBanners,
        advertisements,
        ads,
        feedPosts,
        weeklyTopSongs,
        appSettings,
      ] = await Promise.all([
        listSupabaseRows('artist_profiles', 300).catch(() => []),
        listSupabaseRows('public_profiles', 300).catch(() => []),
        listSupabaseRows('music_tracks', 400).catch(() => []),
        listSupabaseRows('albums', 200).catch(() => []),
        listSupabaseRows('playlists', 200).catch(() => []),
        listSupabaseRows('videos', 250).catch(() => []),
        listSupabaseRows('podcasts', 100).catch(() => []),
        listSupabaseRows('podcast_episodes', 200).catch(() => []),
        listSupabaseRows('awards_campaigns', 60).catch(() => []),
        listSupabaseRows('award_categories', 200).catch(() => []),
        listSupabaseRows('award_nominees', 300).catch(() => []),
        listSupabaseRows('hero_banners', 60).catch(() => []),
        listSupabaseRows('advertisements', 100).catch(() => []),
        listSupabaseRows('advertising_campaigns', 100).catch(() => []),
        listSupabaseRows('feed_posts', 200).catch(() => []),
        listSupabaseRows('weekly_top_songs', 100).catch(() => []),
        listSupabaseRows('app_settings', 20).catch(() => []),
      ]);
      const tracks = rawTracks.filter((r) => r.isPublished !== false);
      const albums = rawAlbums.filter((r) => r.isPublished !== false);
      const playlists = rawPlaylists.filter((r) => r.isPublic !== false);
      const videos = rawVideos.filter((r) => r.isPublished !== false);
      const podcasts = rawPodcasts.filter((r) => r.isPublished !== false);
      const podcastEpisodes = rawPodcastEpisodes.filter((r) => r.isPublished !== false);
      const awardsCampaigns = rawAwardsCampaigns.filter((r) => ['active', 'paused', 'closed'].includes(String(r.status || '')));
      const awardNominees = rawAwardNominees.filter((r) => r.status === 'approved');
      basePayload = {
        ok: true,
        ts: realtimeVersionTs,
        artistProfiles: artistProfiles || [],
        profiles: publicProfiles || [],
        tracks: tracks || [],
        albums: albums || [],
        playlists: playlists || [],
        videos: videos || [],
        podcasts: podcasts || [],
        podcastEpisodes: podcastEpisodes || [],
        awardsCampaigns: awardsCampaigns || [],
        awardCategories: awardCategories || [],
        awardNominees: awardNominees || [],
        heroBanners: heroBanners || [],
        advertisements: advertisements || [],
        ads: ads || [],
        feedPosts: feedPosts || [],
        weeklyTopSongs: weeklyTopSongs || [],
        appSettings: (appSettings || []).filter(
          (r) =>
            String(r.id || '') !== 'award_vote_txs' &&
            String(r.id || '') !== 'lipila_upload_txs' &&
            !String(r.id || '').startsWith('award_tx_') &&
            !String(r.id || '').startsWith('server_config_')
        ),
      };
      publicCatalogCache = { ts: Date.now(), data: basePayload };
    }
    if (req.query.raw === '1') {
      res.json(basePayload);
      return;
    }
    const engStore = readEngagementLedger();
    const mergeEng = (
      bucket: keyof EngagementLedgerCounts,
      rows: unknown
    ) =>
      (Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []).map((row) => {
        const rid = String(row.id || row.uid || '').trim();
        const rec = rid ? engStore.counts[bucket]?.[rid] : undefined;
        if (!rec) return row;
        const next: Record<string, unknown> = { ...row };
        if (typeof rec.plays === 'number') {
          next.plays = rec.adminPlaysOverride ? rec.plays : Math.max(Number(row.plays || 0), rec.plays);
        }
        if (typeof rec.views === 'number') {
          next.views = rec.adminViewsOverride ? rec.views : Math.max(Number(row.views || 0), rec.views);
        }
        if (typeof rec.downloads === 'number') next.downloads = Math.max(Number(row.downloads || 0), rec.downloads);
        if (typeof rec.likes === 'number') {
          next.likes = Math.max(0, Number(row.likes || 0) + rec.likes);
        }
        if (typeof rec.commentsCount === 'number') {
          next.commentsCount = Math.max(Number(row.commentsCount || 0), rec.commentsCount);
        }
        return next;
      });
    res.json({
      ...basePayload,
      tracks: mergeEng('song', basePayload.tracks),
      albums: mergeEng('album', basePayload.albums),
      videos: mergeEng('video', basePayload.videos),
      podcasts: mergeEng('podcast', basePayload.podcasts),
      podcastEpisodes: mergeEng('podcast_episode', basePayload.podcastEpisodes),
    });
  }));

  app.get('/api/media/migration-audit', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can audit catalog thumbnails.' });
      return;
    }
    const [songs, videos] = await Promise.all([
      listFirestoreCollectionDocs('musicTracks', req.authToken),
      listFirestoreCollectionDocs('videos', req.authToken),
    ]);
    let songsMissingThumb = 0;
    let songsNeedOptimize = 0;
    let songsNeedMeta = 0;
    for (const s of songs) {
      const a = auditMediaItemNeeds(s, 'song');
      if (a.needsThumbnail) songsMissingThumb++;
      if (a.needsVariants) songsNeedOptimize++;
      if (a.needsMetadata) songsNeedMeta++;
    }
    let videosMissingThumb = 0;
    let videosNeedOptimize = 0;
    let videosNeedMeta = 0;
    for (const v of videos) {
      const a = auditMediaItemNeeds(v, 'video');
      if (a.needsThumbnail) videosMissingThumb++;
      if (a.needsVariants) videosNeedOptimize++;
      if (a.needsMetadata) videosNeedMeta++;
    }
    res.json({
      ok: true,
      totalSongs: songs.length,
      songsMissingThumb,
      songsNeedOptimize,
      songsNeedMeta,
      totalVideos: videos.length,
      videosMissingThumb,
      videosNeedOptimize,
      videosNeedMeta,
    });
  }));

  app.post('/api/media/migrate-catalog', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can run catalog thumbnail migration.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const targetType = body.mediaType === 'song' || body.mediaType === 'video' ? body.mediaType : 'all';
    const maxItems = Math.min(100, Math.max(1, Number(body.limit) || 50));

    const [songs, videos] = await Promise.all([
      targetType === 'video' ? Promise.resolve([]) : listFirestoreCollectionDocs('musicTracks', req.authToken),
      targetType === 'song' ? Promise.resolve([]) : listFirestoreCollectionDocs('videos', req.authToken),
    ]);

    let updatedSongs = 0;
    let updatedVideos = 0;
    let skipped = 0;
    let errors = 0;
    let processedCount = 0;
    const shareStore = readShareMetaStore();

    for (const song of songs) {
      if (processedCount >= maxItems) break;
      const id = String(song.id || '');
      if (!id) continue;
      const needs = auditMediaItemNeeds(song, 'song');
      if (!needs.needsThumbnail && !needs.needsVariants && !needs.needsMetadata) {
        skipped++;
        continue;
      }
      processedCount++;
      try {
        const title = String(song.title || 'Zedvevo Track');
        const artistName = String(song.artistName || 'Zedvevo Artist');
        const genre = String(song.genre || 'Music');
        const rawCover = String(song.coverUrl || '').trim();
        const existingManaged = deriveServerManagedVariants(rawCover);

        const variants = existingManaged
          ? {
              primaryUrl: existingManaged.cover1000,
              coverUrl: existingManaged.cover1000,
              thumbnailUrl: existingManaged.thumb1280,
              ogImageUrl: existingManaged.og1200,
              mobileThumbnailUrl: existingManaged.mobile480,
              thumbnailVariants: existingManaged,
            }
          : await generateStandardizedThumbnails({
              mediaType: 'song',
              sourceImageUrl: rawCover,
              title,
              artistName,
              genre,
              uploadedBy: req.uid,
              authToken: req.authToken,
            });

        if (!variants) {
          errors++;
          continue;
        }

        const slug = String(song.slug || `${slugifySharePart(title)}-${id.slice(-8)}`);
        const description = String(song.description || '').trim() || `${genre} track by ${artistName} on Zedvevo.`;
        const imageAlt = `${title} by ${artistName} (${genre}) — Cover Artwork`;
        const seoTitle = `${title} – ${artistName} | Listen on Zedvevo`;
        const seoDescription = description.slice(0, 280);
        const publicUrl = `${PUBLIC_SHARE_BASE_URL}/song/${slug}`;

        const fullUpdates = {
          slug,
          coverUrl: variants.coverUrl,
          ogImageUrl: variants.ogImageUrl,
          mobileThumbnailUrl: variants.mobileThumbnailUrl,
          thumbnailVariants: variants.thumbnailVariants,
          imageAlt,
          seoTitle,
          seoDescription,
          publicUrl,
          mediaType: 'song',
          description,
        };
        const coreUpdates = {
          slug,
          coverUrl: variants.coverUrl,
          description,
        };

        const patchRes = await patchFirestoreMediaDoc('musicTracks', id, fullUpdates, coreUpdates, req.authToken);
        if (patchRes.ok) {
          updatedSongs++;
          const rec: ShareMetaRecord = {
            type: 'song',
            id,
            slug,
            title: `${title} — ${artistName}`,
            description: seoDescription,
            creatorName: artistName,
            thumbnailUrl: variants.ogImageUrl,
            ogImageUrl: variants.ogImageUrl,
            mobileThumbnailUrl: variants.mobileThumbnailUrl,
            imageAlt,
            seoTitle,
            seoDescription,
            genre,
            duration: String(song.duration || ''),
            releaseDate: String(song.releaseDate || ''),
            plays: typeof song.plays === 'number' ? song.plays : undefined,
            likes: typeof song.likes === 'number' ? song.likes : undefined,
            updatedAt: new Date().toISOString(),
          };
          shareStore[`song:${slug}`] = rec;
          shareStore[`id:song:${id}`] = rec;
        } else {
          errors++;
        }
      } catch {
        errors++;
      }
    }

    for (const vid of videos) {
      if (processedCount >= maxItems) break;
      const id = String(vid.id || '');
      if (!id) continue;
      const needs = auditMediaItemNeeds(vid, 'video');
      if (!needs.needsThumbnail && !needs.needsVariants && !needs.needsMetadata) {
        skipped++;
        continue;
      }
      processedCount++;
      try {
        const title = String(vid.title || 'Zedvevo Video');
        const artistName = String(vid.artistName || vid.channelName || 'Zedvevo Videos');
        const category = String(vid.category || 'music');
        const rawThumb = String(vid.thumbnailUrl || '').trim();
        const existingManaged = deriveServerManagedVariants(rawThumb);

        const variants = existingManaged
          ? {
              primaryUrl: existingManaged.thumb1280,
              coverUrl: existingManaged.cover1000,
              thumbnailUrl: existingManaged.thumb1280,
              ogImageUrl: existingManaged.og1200,
              mobileThumbnailUrl: existingManaged.mobile480,
              thumbnailVariants: existingManaged,
            }
          : await generateStandardizedThumbnails({
              mediaType: 'video',
              sourceImageUrl: rawThumb,
              sourceVideoUrl: typeof vid.videoUrl === 'string' ? vid.videoUrl : undefined,
              youtubeId: typeof vid.youtubeId === 'string' ? vid.youtubeId : undefined,
              title,
              artistName,
              genre: category,
              uploadedBy: req.uid,
              authToken: req.authToken,
            });

        if (!variants) {
          errors++;
          continue;
        }

        const slug = String(vid.slug || `${slugifySharePart(title)}-${id.slice(-8)}`);
        const description = String(vid.description || '').trim() || `Watch ${title} by ${artistName} on Zedvevo Videos.`;
        const imageAlt = `${title} by ${artistName} (${category} video) — Thumbnail`;
        const seoTitle = `${title} – ${artistName} | Watch on Zedvevo Videos`;
        const seoDescription = description.slice(0, 280);
        const publicUrl = `${PUBLIC_SHARE_BASE_URL}/video/${slug}`;

        const fullUpdates = {
          slug,
          thumbnailUrl: variants.thumbnailUrl,
          ogImageUrl: variants.ogImageUrl,
          mobileThumbnailUrl: variants.mobileThumbnailUrl,
          thumbnailVariants: variants.thumbnailVariants,
          imageAlt,
          seoTitle,
          seoDescription,
          publicUrl,
          mediaType: 'video',
          description,
        };
        const coreUpdates = {
          slug,
          thumbnailUrl: variants.thumbnailUrl,
          description,
        };

        const patchRes = await patchFirestoreMediaDoc('videos', id, fullUpdates, coreUpdates, req.authToken);
        if (patchRes.ok) {
          updatedVideos++;
          const rec: ShareMetaRecord = {
            type: 'video',
            id,
            slug,
            title,
            description: seoDescription,
            creatorName: artistName,
            thumbnailUrl: variants.ogImageUrl,
            ogImageUrl: variants.ogImageUrl,
            mobileThumbnailUrl: variants.mobileThumbnailUrl,
            imageAlt,
            seoTitle,
            seoDescription,
            category,
            duration: String(vid.duration || ''),
            releaseDate: String(vid.releaseDate || ''),
            views: typeof vid.views === 'number' ? vid.views : undefined,
            likes: typeof vid.likes === 'number' ? vid.likes : undefined,
            youtubeId: typeof vid.youtubeId === 'string' ? vid.youtubeId : undefined,
            updatedAt: new Date().toISOString(),
          };
          shareStore[`video:${slug}`] = rec;
          shareStore[`id:video:${id}`] = rec;
        } else {
          errors++;
        }
      } catch {
        errors++;
      }
    }

    writeShareMetaStore(shareStore);
    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Migrated catalog thumbnails & SEO metadata',
      targetType: 'media_catalog',
      details: `updatedSongs=${updatedSongs}, updatedVideos=${updatedVideos}, skipped=${skipped}, errors=${errors}`,
    });

    res.json({
      ok: true,
      updatedSongs,
      updatedVideos,
      skipped,
      errors,
    });
  }));

  const ALL_SHARE_TYPES: ShareContentType[] = [
    'home',
    'song',
    'album',
    'playlist',
    'video',
    'podcast',
    'episode',
    'artist',
    'profile',
    'nominee',
    'awards',
    'post',
  ];

  function parseShareContentType(raw: unknown): ShareContentType | null {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return (ALL_SHARE_TYPES as string[]).includes(s) ? (s as ShareContentType) : null;
  }

  interface SharingBrandingConfig {
    siteName: string;
    defaultTitle: string;
    defaultDescription: string;
    defaultLogoUrl: string;
    domainLabel: string;
    primaryColor: string;
    accentColor: string;
    cacheVersion: string;
    updatedAt?: string;
    updatedBy?: string;
  }

  const SHARING_CONFIG_FILE = path.resolve(process.cwd(), 'data', 'sharing-config.json');
  const DEFAULT_SHARING_CONFIG: SharingBrandingConfig = {
    siteName: 'Zedvevo',
    defaultTitle: 'Zedvevo – Music, Video Streaming, Podcasts & Creator Platform',
    defaultDescription: 'Stream music, videos, and podcasts by Zedvevo, follow artists across Zambia and Africa, vote in Local Awards, and share official releases.',
    defaultLogoUrl: '/assets/zedvevo-icon-512.png',
    domainLabel: 'zedvevo.xyz',
    primaryColor: '#071B3A',
    accentColor: '#236BCE',
    cacheVersion: '1',
  };
  let sharingConfigCache: SharingBrandingConfig | null = null;

  function readSharingConfig(): SharingBrandingConfig {
    try {
      if (fs.existsSync(SHARING_CONFIG_FILE)) {
        const raw = JSON.parse(fs.readFileSync(SHARING_CONFIG_FILE, 'utf8')) as Partial<SharingBrandingConfig>;
        const merged: SharingBrandingConfig = {
          siteName: typeof raw.siteName === 'string' && raw.siteName.trim() ? raw.siteName.trim().slice(0, 60) : DEFAULT_SHARING_CONFIG.siteName,
          defaultTitle: typeof raw.defaultTitle === 'string' && raw.defaultTitle.trim() ? raw.defaultTitle.trim().slice(0, 140) : DEFAULT_SHARING_CONFIG.defaultTitle,
          defaultDescription: typeof raw.defaultDescription === 'string' && raw.defaultDescription.trim() ? raw.defaultDescription.trim().slice(0, 280) : DEFAULT_SHARING_CONFIG.defaultDescription,
          defaultLogoUrl: typeof raw.defaultLogoUrl === 'string' && raw.defaultLogoUrl.trim() ? raw.defaultLogoUrl.trim().slice(0, 1024) : DEFAULT_SHARING_CONFIG.defaultLogoUrl,
          domainLabel: typeof raw.domainLabel === 'string' && raw.domainLabel.trim() ? raw.domainLabel.trim().slice(0, 64) : DEFAULT_SHARING_CONFIG.domainLabel,
          primaryColor: typeof raw.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.primaryColor) ? raw.primaryColor : DEFAULT_SHARING_CONFIG.primaryColor,
          accentColor: typeof raw.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor) ? raw.accentColor : DEFAULT_SHARING_CONFIG.accentColor,
          cacheVersion: typeof raw.cacheVersion === 'string' && raw.cacheVersion.trim() ? raw.cacheVersion.trim().slice(0, 32) : DEFAULT_SHARING_CONFIG.cacheVersion,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
          updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
        };
        sharingConfigCache = merged;
        return merged;
      }
    } catch {
      // Ignore corrupt config file
    }
    return sharingConfigCache ? { ...sharingConfigCache } : { ...DEFAULT_SHARING_CONFIG };
  }

  function writeSharingConfig(next: SharingBrandingConfig): SharingBrandingConfig {
    sharingConfigCache = { ...next };
    try {
      ensureDataDir();
      const tmp = `${SHARING_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, SHARING_CONFIG_FILE);
    } catch {
      // Non-fatal on read-only hosts
    }
    return next;
  }

  app.get('/api/share/config', (_req: Request, res: Response) => {
    const cfg = readSharingConfig();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.json({ ok: true, config: cfg });
  });

  app.post('/api/admin/share/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can update sharing settings.' });
      return;
    }
    const body = (req.body || {}) as Partial<SharingBrandingConfig>;
    const current = readSharingConfig();
    const isSafeImg = (u: string) =>
      u.startsWith('https://') || u.startsWith('/uploads/') || u.startsWith('/assets/');
    const nextLogo =
      typeof body.defaultLogoUrl === 'string' && isSafeImg(body.defaultLogoUrl.trim())
        ? body.defaultLogoUrl.trim().slice(0, 1024)
        : current.defaultLogoUrl;
    const next: SharingBrandingConfig = {
      siteName: typeof body.siteName === 'string' && body.siteName.trim() ? body.siteName.trim().slice(0, 60) : current.siteName,
      defaultTitle: typeof body.defaultTitle === 'string' && body.defaultTitle.trim() ? body.defaultTitle.trim().slice(0, 140) : current.defaultTitle,
      defaultDescription: typeof body.defaultDescription === 'string' && body.defaultDescription.trim() ? body.defaultDescription.trim().slice(0, 280) : current.defaultDescription,
      defaultLogoUrl: nextLogo,
      domainLabel: typeof body.domainLabel === 'string' && body.domainLabel.trim() ? body.domainLabel.trim().slice(0, 64) : current.domainLabel,
      primaryColor: typeof body.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primaryColor) ? body.primaryColor : current.primaryColor,
      accentColor: typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor) ? body.accentColor : current.accentColor,
      cacheVersion: String(Date.now()).slice(-8),
      updatedAt: new Date().toISOString(),
      updatedBy: req.userEmail || req.uid || 'admin',
    };
    writeSharingConfig(next);
    clearOgImageCache();
    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Updated Sharing & WhatsApp Preview Branding',
      targetType: 'sharing_config',
      targetId: 'global',
      details: `siteName=${next.siteName}`,
    });
    res.json({ ok: true, config: next });
  }));

  app.post('/api/admin/share/refresh-cache', requireFirebaseAuth, adminRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can refresh the preview cache.' });
      return;
    }
    const clearedCards = clearOgImageCache();
    const current = readSharingConfig();
    const next: SharingBrandingConfig = {
      ...current,
      cacheVersion: String(Date.now()).slice(-8),
      updatedAt: new Date().toISOString(),
    };
    writeSharingConfig(next);
    writeShareMetaStore({});
    res.json({
      ok: true,
      clearedCards,
      cacheVersion: next.cacheVersion,
      note: 'Server preview cache cleared and cache-busting version incremented. External platforms like WhatsApp cache link previews on their own servers — sharing the new versioned URL or waiting for WhatsApp TTL refreshes their card.',
    });
  });

  app.post('/api/share/register', requireFirebaseAuth, shareRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const type = parseShareContentType(body.type);
    const id = typeof body.id === 'string' ? body.id.trim().slice(0, 128) : '';
    if (!type || !id) {
      res.status(400).json({ error: 'Valid share type and content ID are required.' });
      return;
    }

    const store = readShareMetaStore();
    if (body.isPublished === false) {
      for (const key of Object.keys(store)) {
        if (store[key].type === type && store[key].id === id) {
          delete store[key];
        }
      }
      writeShareMetaStore(store);
      res.json({ ok: true, removed: true });
      return;
    }

    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 180) : 'Zedvevo Release';
    const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : `${slugifySharePart(title)}-${id.slice(0, 8)}`;
    const slug = slugifySharePart(rawSlug);
    const description =
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim().slice(0, 280)
        : `Stream & share ${title} on Zedvevo.`;
    const rawCreator =
      typeof body.creatorName === 'string' && body.creatorName.trim()
        ? body.creatorName.trim()
        : typeof body.authorName === 'string' && body.authorName.trim()
        ? body.authorName.trim()
        : 'Zedvevo Creator';
    const creatorName = rawCreator.slice(0, 120);

    const isSafeUrl = (u: string) =>
      u.startsWith('https://') || u.startsWith('http://') || u.startsWith('/uploads/') || u.startsWith('/assets/');
    const rawThumb =
      typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.trim()
        ? body.thumbnailUrl.trim()
        : typeof body.imageUrl === 'string' && body.imageUrl.trim()
        ? body.imageUrl.trim()
        : '';
    const thumbnailUrl = isSafeUrl(rawThumb.slice(0, 2048)) ? rawThumb.slice(0, 2048) : '';
    const derived = deriveServerManagedVariants(thumbnailUrl);
    const rawOg = typeof body.ogImageUrl === 'string' && isSafeUrl(body.ogImageUrl.trim()) ? body.ogImageUrl.trim().slice(0, 2048) : '';
    const ogImageUrl = rawOg || derived?.og1200 || thumbnailUrl;
    const rawMob =
      typeof body.mobileThumbnailUrl === 'string' && isSafeUrl(body.mobileThumbnailUrl.trim())
        ? body.mobileThumbnailUrl.trim().slice(0, 2048)
        : '';
    const mobileThumbnailUrl = rawMob || derived?.mobile480 || thumbnailUrl;

    const record: ShareMetaRecord = {
      type,
      id,
      slug,
      title,
      description,
      creatorName,
      thumbnailUrl: thumbnailUrl || ogImageUrl,
      ogImageUrl: ogImageUrl || undefined,
      mobileThumbnailUrl: mobileThumbnailUrl || undefined,
      imageAlt: typeof body.imageAlt === 'string' ? body.imageAlt.trim().slice(0, 240) : `${title} — ${creatorName}`,
      seoTitle: typeof body.seoTitle === 'string' ? body.seoTitle.trim().slice(0, 200) : undefined,
      seoDescription: typeof body.seoDescription === 'string' ? body.seoDescription.trim().slice(0, 280) : undefined,
      duration: typeof body.duration === 'string' ? body.duration.trim().slice(0, 20) : undefined,
      genre: typeof body.genre === 'string' ? body.genre.trim().slice(0, 60) : undefined,
      category: typeof body.category === 'string' ? body.category.trim().slice(0, 60) : undefined,
      categoryName: typeof body.categoryName === 'string' ? body.categoryName.trim().slice(0, 120) : undefined,
      featuring: typeof body.featuring === 'string' ? body.featuring.trim().slice(0, 160) : undefined,
      producer: typeof body.producer === 'string' ? body.producer.trim().slice(0, 120) : undefined,
      releaseDate: typeof body.releaseDate === 'string' ? body.releaseDate.trim().slice(0, 40) : undefined,
      mediaType: type,
      views: typeof body.views === 'number' && Number.isFinite(body.views) ? body.views : undefined,
      plays: typeof body.plays === 'number' && Number.isFinite(body.plays) ? body.plays : undefined,
      likes: typeof body.likes === 'number' && Number.isFinite(body.likes) ? body.likes : undefined,
      youtubeId: typeof body.youtubeId === 'string' ? body.youtubeId.trim().slice(0, 32) : undefined,
      originalAudioUrl: typeof body.originalAudioUrl === 'string' ? body.originalAudioUrl.trim().slice(0, 1024) : undefined,
      brandedAudioUrl: typeof body.brandedAudioUrl === 'string' ? body.brandedAudioUrl.trim().slice(0, 1024) : undefined,
      jingleId: typeof body.jingleId === 'string' ? body.jingleId.trim().slice(0, 64) : undefined,
      jingleUrl: typeof body.jingleUrl === 'string' ? body.jingleUrl.trim().slice(0, 1024) : undefined,
      jingleTitle: typeof body.jingleTitle === 'string' ? body.jingleTitle.trim().slice(0, 120) : undefined,
      audioHash: typeof body.audioHash === 'string' ? body.audioHash.trim().slice(0, 128) : undefined,
      updatedAt: new Date().toISOString(),
    };

    store[`${type}:${slug}`] = record;
    store[`id:${type}:${id}`] = record;
    writeShareMetaStore(store);
    clearOgImageCache();

    res.json({
      ok: true,
      slug,
      canonicalUrl: `${PUBLIC_SHARE_BASE_URL}/${type}/${slug}`,
      ogImageUrl: record.ogImageUrl || record.thumbnailUrl,
    });
  });

  async function resolvePublicShareMeta(type: ShareContentType, key: string): Promise<ShareMetaRecord | null> {
    const sharingCfg = readSharingConfig();
    const clean = key.trim();

    if (type === 'home') {
      const appName = sharingCfg.siteName || 'Zedvevo';
      return {
        type: 'home',
        id: 'home',
        slug: 'home',
        title: appName,
        description: sharingCfg.defaultDescription || `${appName} — Official Music, Videos, Podcasts & Local Awards.`,
        creatorName: appName,
        thumbnailUrl: sharingCfg.defaultLogoUrl || '/assets/zedvevo-icon-512.png',
        ogImageUrl: sharingCfg.defaultLogoUrl || '/assets/zedvevo-icon-512.png',
        imageAlt: `${appName} App Logo`,
        category: 'OFFICIAL APP',
        updatedAt: sharingCfg.updatedAt || '2026-01-01T00:00:00.000Z',
      };
    }

    if (type === 'awards' && (!clean || clean === 'awards' || clean === 'all' || clean === 'home')) {
      const settingsDoc = await readFirestoreDocByKeyOrSlug('award_settings', 'global').catch(() => null);
      const title = String((settingsDoc && settingsDoc.title) || 'Zedvevo Local Awards');
      const desc = String(
        (settingsDoc && settingsDoc.description) ||
          'Discover nominees, categories, and vote live in the official Zedvevo Local Awards.'
      );
      return {
        type: 'awards',
        id: 'awards',
        slug: 'awards',
        title,
        description: desc.slice(0, 280),
        creatorName: sharingCfg.siteName,
        thumbnailUrl: String((settingsDoc && settingsDoc.bannerUrl) || sharingCfg.defaultLogoUrl),
        ogImageUrl: String((settingsDoc && settingsDoc.bannerUrl) || sharingCfg.defaultLogoUrl),
        imageAlt: `${title} — Zedvevo`,
        category: 'LOCAL AWARDS',
        updatedAt: new Date().toISOString(),
      };
    }

    if (!clean) return null;
    const store = readShareMetaStore();
    const cached = store[`${type}:${slugifySharePart(clean)}`] || store[`${type}:${clean}`] || store[`id:${type}:${clean}`];

    // Helper: fetch doc from Firestore, strictly enforcing public visibility
    const collectionMap: Record<ShareContentType, string> = {
      home: 'adminSettings',
      song: 'musicTracks',
      album: 'albums',
      playlist: 'playlists',
      video: 'videos',
      post: 'feedPosts',
      podcast: 'podcasts',
      episode: 'podcast_episodes',
      artist: 'artist_profiles',
      profile: 'publicProfiles',
      nominee: 'award_nominees',
      awards: 'awards_campaigns',
    };

    const collectionName = collectionMap[type];
    let fsDoc = await readFirestoreDocByKeyOrSlug(collectionName, clean);
    if (!fsDoc && type === 'artist') {
      fsDoc = await readFirestoreDocByKeyOrSlug('publicProfiles', clean);
    }
    if (!fsDoc && type === 'post') {
      const enabledPageIds = new Set(facebookPagesManager.listPublicPages().map((p) => p.id));
      const fbPost = facebookPagesManager
        .readPostsRaw()
        .find((fp) => enabledPageIds.has(fp.pageDocId) && (fp.id === clean || fp.fbPostId === clean));
      if (fbPost) {
        fsDoc = {
          id: fbPost.id,
          slug: fbPost.id,
          userName: fbPost.customDisplayName || fbPost.pageName,
          content: fbPost.message || fbPost.story || `${fbPost.customDisplayName || fbPost.pageName} on Zedvevo`,
          mediaType: fbPost.mediaType === 'photo' || fbPost.mediaType === 'gallery' ? 'image' : fbPost.mediaType,
          mediaUrl: fbPost.thumbnailUrl || fbPost.attachments?.[0]?.imageUrl || '',
          thumbnailUrl: fbPost.thumbnailUrl || fbPost.pagePictureUrl || '',
          userAvatar: fbPost.pagePictureUrl || '',
          updatedAt: fbPost.updatedAt || fbPost.publishedAt,
        };
      }
    }

    if (fsDoc) {
      // Strictly block unpublished / private / hidden records from leaking to crawlers
      if (
        (type === 'song' && fsDoc.isPublished === false) ||
        (type === 'album' && fsDoc.isPublished === false) ||
        (type === 'playlist' && fsDoc.isPublic === false) ||
        (type === 'video' && (fsDoc.isPublished === false || fsDoc.visibility === 'private')) ||
        (type === 'podcast' && fsDoc.isPublished === false) ||
        (type === 'episode' && fsDoc.isPublished === false) ||
        (type === 'post' && fsDoc.isPublic === false) ||
        (type === 'nominee' && (fsDoc.status === 'rejected' || fsDoc.status === 'hidden'))
      ) {
        return null;
      }

      const docId = String(fsDoc.id || clean);
      const docSlug = String(fsDoc.slug || slugifySharePart(clean));

      let title = String(fsDoc.title || fsDoc.displayName || fsDoc.name || sharingCfg.siteName);
      let creatorName = String(fsDoc.artistName || fsDoc.channelName || fsDoc.userName || fsDoc.hostName || fsDoc.ownerName || sharingCfg.siteName);
      let featuring = typeof fsDoc.featuring === 'string' && fsDoc.featuring.trim() ? fsDoc.featuring.trim() : '';
      let producer = typeof fsDoc.producer === 'string' && fsDoc.producer.trim() ? fsDoc.producer.trim() : '';
      let categoryName = '';
      let description = '';
      let rawImage = '';
      let badge = '';

      if (type === 'song') {
        title = String(fsDoc.title || 'Zedvevo Song').trim();
        creatorName = String(fsDoc.artistName || 'Zedvevo Artist').trim();
        const featSuffix = featuring ? ` ft. ${featuring}` : '';
        const viewCount = Number(fsDoc.views ?? fsDoc.plays ?? 0);
        const viewsText = `${(Number.isFinite(viewCount) ? viewCount : 0).toLocaleString()} views`;
        rawImage = String(
          fsDoc.originalCoverUrl ||
            fsDoc.coverUrl ||
            fsDoc.imageUrl ||
            fsDoc.thumbnailUrl ||
            fsDoc.ogImageUrl ||
            ''
        ).trim();
        description = `${creatorName}${featSuffix} • ${title} • ${viewsText}${fsDoc.description ? ` — ${String(fsDoc.description)}` : ''}`.slice(0, 280);
        const parts: string[] = [];
        if (fsDoc.genre) parts.push(String(fsDoc.genre).trim());
        if (fsDoc.duration) parts.push(String(fsDoc.duration).trim());
        badge = parts.join(' • ');
      } else if (type === 'album') {
        title = String(fsDoc.title || 'Zedvevo Album').trim();
        creatorName = String(fsDoc.artistName || 'Zedvevo Artist').trim();
        const trackTotal = Array.isArray(fsDoc.trackIds) ? fsDoc.trackIds.length : 0;
        rawImage = String(fsDoc.coverUrl || fsDoc.imageUrl || fsDoc.ogImageUrl || '');
        description = String(
          fsDoc.description ||
            `Stream the album "${title}" by ${creatorName}${trackTotal > 0 ? ` (${trackTotal} tracks)` : ''} on ${sharingCfg.siteName}.`
        ).slice(0, 280);
        const parts: string[] = [];
        if (trackTotal > 0) parts.push(`${trackTotal} tracks`);
        if (fsDoc.genre) parts.push(String(fsDoc.genre).trim());
        badge = parts.join(' • ');
      } else if (type === 'playlist') {
        title = String(fsDoc.title || 'Zedvevo Playlist').trim();
        creatorName = String(fsDoc.ownerName || sharingCfg.siteName).trim();
        const trackIds = Array.isArray(fsDoc.trackIds) ? fsDoc.trackIds.map(String) : [];
        rawImage = String(fsDoc.coverUrl || fsDoc.imageUrl || fsDoc.ogImageUrl || '');
        if (!rawImage && trackIds.length > 0) {
          const firstTrack = await readFirestoreDocByKeyOrSlug('musicTracks', trackIds[0]).catch(() => null);
          if (firstTrack?.coverUrl) rawImage = String(firstTrack.coverUrl);
        }
        description = String(
          fsDoc.description ||
            `Listen to "${title}" curated by ${creatorName} (${trackIds.length} songs) on ${sharingCfg.siteName}.`
        ).slice(0, 280);
        badge = `${trackIds.length} songs`;
      } else if (type === 'video') {
        const fsYtId =
          typeof fsDoc.youtubeId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(fsDoc.youtubeId.trim())
            ? fsDoc.youtubeId.trim()
            : extractYouTubeId(String(fsDoc.videoUrl || fsDoc.youtubeUrl || fsDoc.sourceUrl || ''));
        title = String(fsDoc.title || 'Zedvevo Video').trim();
        creatorName = String(fsDoc.artistName || fsDoc.channelName || fsDoc.channelTitle || 'Zedvevo Videos').trim();
        const featSuffix = featuring ? ` ft. ${featuring}` : '';
        rawImage = String(
          fsDoc.thumbnailUrl ||
            fsDoc.coverUrl ||
            fsDoc.ogImageUrl ||
            (fsYtId ? `https://i.ytimg.com/vi/${fsYtId}/hqdefault.jpg` : '')
        );
        let resolvedViewCount = Number(fsDoc.views ?? fsDoc.plays ?? 0);
        if (fsYtId) {
          fsDoc.youtubeId = fsYtId;
          const isGenericImage = !rawImage || /zedvevo-(og\.png|logo\.svg|icon)/i.test(rawImage);
          const needsDesc = !fsDoc.description || !String(fsDoc.description).trim();
          const needsMeta = !title || title === 'Zedvevo Video' || !creatorName || creatorName === 'Zedvevo Videos';
          // Always retrieve real YouTube viewCount/likeCount so shared video previews display actual views
          const ytMeta = await fetchRealYouTubeShareMetadata(fsYtId).catch(() => null);
          if (ytMeta) {
            if (needsMeta && ytMeta.title) title = ytMeta.title;
            if ((!creatorName || creatorName === 'Zedvevo Videos') && ytMeta.channelTitle) {
              creatorName = ytMeta.channelTitle;
            }
            if (isGenericImage && ytMeta.thumbnailUrl) rawImage = ytMeta.thumbnailUrl;
            if (needsDesc && ytMeta.description) fsDoc.description = ytMeta.description;
            if (typeof ytMeta.viewCount === 'number' && ytMeta.viewCount > 0) {
              resolvedViewCount = ytMeta.viewCount;
              fsDoc.views = ytMeta.viewCount;
            }
            if (typeof ytMeta.likeCount === 'number' && ytMeta.likeCount > 0) {
              fsDoc.likes = ytMeta.likeCount;
            }
            if (!fsDoc.duration && ytMeta.duration) {
              fsDoc.duration = ytMeta.duration;
            }
          }
          if (!rawImage || /zedvevo-(og\.png|logo\.svg|icon)/i.test(rawImage)) {
            rawImage = `https://i.ytimg.com/vi/${fsYtId}/hqdefault.jpg`;
          }
        }
        const safeViewCount = Number.isFinite(resolvedViewCount) && resolvedViewCount > 0 ? resolvedViewCount : 0;
        const viewsText = `${safeViewCount.toLocaleString()} views`;
        const rawDesc = typeof fsDoc.description === 'string' ? fsDoc.description.trim() : '';
        description = (
          fsYtId && rawDesc
            ? `${creatorName}${featSuffix} • ${viewsText} • ${rawDesc}`
            : `${creatorName}${featSuffix} • ${title} • ${viewsText}${rawDesc ? ` — ${rawDesc}` : ''}`
        ).slice(0, 280);
        badge = fsDoc.duration ? String(fsDoc.duration).trim() : '';
      } else if (type === 'post') {
        creatorName = String(fsDoc.userName || fsDoc.authorName || 'Zedvevo Creator').trim();
        const snippet = String(fsDoc.content || fsDoc.caption || '').trim();
        const explicitTitle = String(fsDoc.title || '').trim();
        title = explicitTitle || (snippet ? snippet.slice(0, 84) : `${creatorName} on ${sharingCfg.siteName}`);
        description = snippet ? snippet.slice(0, 280) : `See this post by ${creatorName} on ${sharingCfg.siteName}.`;
        const mt = String(fsDoc.mediaType || '').toLowerCase();
        rawImage = String(
          mt === 'image' || mt === 'photo' || mt === 'gallery'
            ? fsDoc.mediaUrl || fsDoc.imageUrl || fsDoc.thumbnailUrl || fsDoc.userAvatar || ''
            : fsDoc.thumbnailUrl || fsDoc.imageUrl || fsDoc.mediaUrl || fsDoc.userAvatar || ''
        );
        badge = '';
      } else if (type === 'podcast') {
        title = String(fsDoc.title || 'Zedvevo Podcast').trim();
        creatorName = String(fsDoc.hostName || fsDoc.creatorName || sharingCfg.siteName).trim();
        rawImage = String(fsDoc.coverUrl || fsDoc.artworkUrl || fsDoc.imageUrl || '');
        description = String(fsDoc.description || `Listen to ${title} hosted by ${creatorName} on ${sharingCfg.siteName}.`).slice(0, 280);
        badge = fsDoc.category ? String(fsDoc.category).trim() : '';
      } else if (type === 'episode') {
        title = String(fsDoc.title || 'Podcast Episode').trim();
        rawImage = String(fsDoc.coverUrl || fsDoc.artworkUrl || fsDoc.podcastCoverUrl || fsDoc.imageUrl || '');
        let hostName = String(fsDoc.hostName || fsDoc.creatorName || '').trim();
        let showTitle = String(fsDoc.podcastTitle || '').trim();
        if ((!rawImage || !hostName) && typeof fsDoc.podcastId === 'string' && fsDoc.podcastId.trim()) {
          const showDoc = await readFirestoreDocByKeyOrSlug('podcasts', fsDoc.podcastId.trim()).catch(() => null);
          if (showDoc) {
            if (!rawImage) rawImage = String(showDoc.coverUrl || showDoc.artworkUrl || '');
            if (!hostName) hostName = String(showDoc.hostName || showDoc.creatorName || '').trim();
            if (!showTitle) showTitle = String(showDoc.title || '').trim();
          }
        }
        creatorName = hostName || showTitle || sharingCfg.siteName;
        description = String(fsDoc.description || `Stream episode "${title}" with ${creatorName} on ${sharingCfg.siteName}.`).slice(0, 280);
        badge = showTitle && showTitle !== creatorName ? showTitle : fsDoc.duration ? String(fsDoc.duration).trim() : '';
      } else if (type === 'artist' || type === 'profile') {
        // Strictly public profile fields only — never include email/phone/private fields
        const display = String(fsDoc.artistName || fsDoc.stageName || fsDoc.displayName || fsDoc.name || 'Zedvevo Member').trim();
        const uname = typeof fsDoc.username === 'string' && fsDoc.username.trim() ? fsDoc.username.trim() : '';
        title = display || (uname ? `@${uname.replace(/^@/, '')}` : 'Zedvevo Member');
        const rawRole = String(fsDoc.role || (type === 'artist' ? 'artist' : 'member')).trim().toLowerCase();
        const roleLabel =
          rawRole === 'artist'
            ? 'Artist'
            : rawRole === 'creator'
            ? 'Creator'
            : rawRole === 'label'
            ? 'Record Label'
            : rawRole === 'influencer'
            ? 'Influencer'
            : rawRole === 'listener'
            ? 'Listener'
            : rawRole === 'admin'
            ? 'Verified Member'
            : rawRole.charAt(0).toUpperCase() + rawRole.slice(1);
        creatorName = roleLabel;
        rawImage = String(fsDoc.avatarUrl || fsDoc.photoUrl || fsDoc.coverUrl || fsDoc.bannerUrl || '');
        description = String(fsDoc.bio || `Follow ${title} (${roleLabel}) and explore official releases on ${sharingCfg.siteName}.`).slice(0, 280);
        const metaParts: string[] = [];
        if (uname && uname.toLowerCase() !== display.toLowerCase()) metaParts.push(`@${uname.replace(/^@/, '')}`);
        if (fsDoc.genre) metaParts.push(String(fsDoc.genre).trim());
        else if (fsDoc.location) metaParts.push(String(fsDoc.location).trim());
        else if (fsDoc.city && fsDoc.country) metaParts.push(`${String(fsDoc.city).trim()}, ${String(fsDoc.country).trim()}`);
        badge = metaParts.join(' • ');
      } else if (type === 'nominee') {
        title = String(fsDoc.name || fsDoc.nomineeName || fsDoc.title || 'Awards Nominee').trim();
        categoryName = String(fsDoc.categoryName || '').trim();
        if (!categoryName && typeof fsDoc.categoryId === 'string' && fsDoc.categoryId) {
          const catDoc = await readFirestoreDocByKeyOrSlug('award_categories', fsDoc.categoryId).catch(() => null);
          if (catDoc?.name) categoryName = String(catDoc.name).trim();
        }
        creatorName = categoryName || 'Zedvevo Local Awards';
        rawImage = String(fsDoc.photoUrl || fsDoc.promoImageUrl || fsDoc.imageUrl || fsDoc.avatarUrl || '');
        description = `${title} • ${categoryName || 'Zedvevo Local Awards'}${fsDoc.location ? ` • ${String(fsDoc.location)}` : ''}`.slice(0, 280);
        badge = fsDoc.location ? String(fsDoc.location).trim() : 'Vote live on Zedvevo Local Awards';
      } else if (type === 'awards') {
        title = String(fsDoc.title || fsDoc.name || 'Zedvevo Local Awards').trim();
        creatorName = 'Official Voting Open';
        rawImage = String(fsDoc.bannerUrl || fsDoc.coverUrl || '');
        description = String(fsDoc.description || `Vote live for your favorite artists and creators in ${title} on ${sharingCfg.siteName}.`).slice(0, 280);
        badge = '';
      }

      const derived = deriveServerManagedVariants(rawImage);
      // Preserve actual square/original artwork for the left frame (never replace it with the 1200x630 cropped ogImageUrl!)
      const primaryArtwork = rawImage || String(fsDoc.ogImageUrl || derived?.og1200 || '');
      const resolvedOgVariant = String(fsDoc.ogImageUrl || derived?.og1200 || rawImage || '');
      const updatedIso = serializeTimestampMaybe(fsDoc.updatedAt) || new Date().toISOString();

      const rec: ShareMetaRecord = {
        type,
        id: docId,
        slug: docSlug,
        title,
        description,
        creatorName,
        thumbnailUrl: primaryArtwork,
        ...(typeof fsDoc.originalCoverUrl === 'string' && fsDoc.originalCoverUrl.trim()
          ? { originalCoverUrl: fsDoc.originalCoverUrl.trim() }
          : {}),
        ogImageUrl: resolvedOgVariant || undefined,
        mobileThumbnailUrl: String(fsDoc.mobileThumbnailUrl || derived?.mobile480 || primaryArtwork || ''),
        imageAlt: String(fsDoc.imageAlt || `${title} — ${creatorName}`),
        seoTitle: typeof fsDoc.seoTitle === 'string' ? fsDoc.seoTitle : undefined,
        seoDescription: typeof fsDoc.seoDescription === 'string' ? fsDoc.seoDescription : undefined,
        duration: typeof fsDoc.duration === 'string' ? fsDoc.duration : undefined,
        genre: typeof fsDoc.genre === 'string' ? fsDoc.genre : undefined,
        category: badge,
        categoryName: categoryName || undefined,
        featuring: featuring || undefined,
        producer: producer || undefined,
        releaseDate: typeof fsDoc.releaseDate === 'string' ? fsDoc.releaseDate : undefined,
        mediaType: type,
        views: typeof fsDoc.views === 'number' ? fsDoc.views : undefined,
        plays: typeof fsDoc.plays === 'number' ? fsDoc.plays : undefined,
        likes: typeof fsDoc.likes === 'number' ? fsDoc.likes : undefined,
        youtubeId: typeof fsDoc.youtubeId === 'string' ? fsDoc.youtubeId : undefined,
        updatedAt: updatedIso,
      };
      store[`${type}:${docSlug}`] = rec;
      store[`id:${type}:${docId}`] = rec;
      writeShareMetaStore(store);
      return rec;
    }

    if (cached) {
      if (type === 'video' && cached.youtubeId) {
        const ytMeta = await fetchRealYouTubeShareMetadata(cached.youtubeId).catch(() => null);
        if (ytMeta) {
          return {
            ...cached,
            title: cached.title && cached.title !== 'Zedvevo Video' ? cached.title : ytMeta.title,
            creatorName: cached.creatorName && cached.creatorName !== 'Zedvevo Videos' ? cached.creatorName : ytMeta.channelTitle,
            description: cached.description || ytMeta.description || cached.title,
            thumbnailUrl: cached.thumbnailUrl || ytMeta.thumbnailUrl,
            ogImageUrl: cached.ogImageUrl || ytMeta.thumbnailUrl,
            views: typeof ytMeta.viewCount === 'number' && ytMeta.viewCount > 0 ? ytMeta.viewCount : cached.views,
            likes: typeof ytMeta.likeCount === 'number' && ytMeta.likeCount > 0 ? ytMeta.likeCount : cached.likes,
            duration: cached.duration || ytMeta.duration,
          };
        }
      }
      return cached;
    }

    if (type === 'video') {
      const ytFromUrl = extractYouTubeId(clean);
      const ytMatch = clean.match(/(?:^|[-_])([a-zA-Z0-9_-]{11})$/);
      const ytId =
        ytFromUrl ||
        (/^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : ytMatch?.[1] || null);
      if (ytId) {
        const ytMeta = await fetchRealYouTubeShareMetadata(ytId);
        if (ytMeta) {
          const viewsSuffix =
            typeof ytMeta.viewCount === 'number' && ytMeta.viewCount > 0
              ? ` • ${ytMeta.viewCount.toLocaleString()} views`
              : '';
          const baseDesc = ytMeta.description
            ? `${ytMeta.channelTitle}${viewsSuffix} • ${ytMeta.description}`
            : `Watch "${ytMeta.title}" by ${ytMeta.channelTitle}${viewsSuffix} on ${sharingCfg.siteName}.`;
          return {
            type: 'video',
            id: ytId,
            slug: clean,
            title: ytMeta.title,
            description: baseDesc.slice(0, 280),
            creatorName: ytMeta.channelTitle,
            thumbnailUrl: ytMeta.thumbnailUrl,
            ogImageUrl: ytMeta.thumbnailUrl,
            imageAlt: `${ytMeta.title} — ${ytMeta.channelTitle}`,
            category: 'YOUTUBE VIDEO',
            duration: ytMeta.duration,
            views: ytMeta.viewCount,
            likes: ytMeta.likeCount,
            youtubeId: ytId,
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
    return null;
  }

  const youtubeShareMetaCache = new Map<
    string,
    {
      data: {
        youtubeId: string;
        title: string;
        channelTitle: string;
        description: string;
        thumbnailUrl: string;
        duration?: string;
        viewCount?: number;
        likeCount?: number;
      };
      expiresAt: number;
    }
  >();

  function decodeBasicHtmlEntities(raw: string): string {
    return raw
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code) || 32))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatSecondsDuration(totalSecs: number): string {
    if (!Number.isFinite(totalSecs) || totalSecs <= 0) return '';
    const secs = Math.floor(totalSecs);
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const rem = secs % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }

  async function resolveBestYouTubeThumbnail(ytId: string, preferred?: string): Promise<string> {
    const cleanPref = (preferred || '').trim();
    if (/^https:\/\/(i|img)\.ytimg\.com\/vi\/[a-zA-Z0-9_-]{11}\/maxresdefault\.jpg/i.test(cleanPref)) {
      return cleanPref;
    }
    const maxRes = `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`;
    try {
      const head = await fetch(maxRes, { method: 'HEAD', signal: AbortSignal.timeout(2200) });
      if (head.ok) return maxRes;
    } catch {
      // Fallback below
    }
    if (cleanPref && /^https?:\/\//i.test(cleanPref)) return cleanPref;
    return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
  }

  async function fetchRealYouTubeShareMetadata(ytId: string): Promise<{
    youtubeId: string;
    title: string;
    channelTitle: string;
    description: string;
    thumbnailUrl: string;
    duration?: string;
    viewCount?: number;
    likeCount?: number;
  } | null> {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(ytId)) return null;
    const hit = youtubeShareMetaCache.get(ytId);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.data;
    }
    const cacheAndReturn = (data: {
      youtubeId: string;
      title: string;
      channelTitle: string;
      description: string;
      thumbnailUrl: string;
      duration?: string;
      viewCount?: number;
      likeCount?: number;
    }) => {
      if (youtubeShareMetaCache.size > 400) {
        const oldestKey = youtubeShareMetaCache.keys().next().value;
        if (oldestKey) youtubeShareMetaCache.delete(oldestKey);
      }
      youtubeShareMetaCache.set(ytId, { data, expiresAt: Date.now() + 5 * 60 * 1000 });
      return data;
    };

    const cachedOfficial = officialVideosCache.videos.find((v) => v.youtubeId === ytId);
    if (cachedOfficial && cachedOfficial.title && cachedOfficial.viewCount > 0) {
      const thumb = await resolveBestYouTubeThumbnail(ytId, cachedOfficial.thumbnailUrl);
      return cacheAndReturn({
        youtubeId: ytId,
        title: cachedOfficial.title,
        channelTitle: cachedOfficial.channelTitle || 'YouTube',
        description: (cachedOfficial.description || '').trim(),
        thumbnailUrl: thumb,
        duration: cachedOfficial.duration || undefined,
        viewCount: cachedOfficial.viewCount,
        likeCount: cachedOfficial.likeCount || undefined,
      });
    }

    // 1. Try YouTube Data API v3 when OAuth token or API key is configured
    try {
      const officialToken = await refreshOfficialTokenIfNeeded().catch(() => null);
      const apiKey = getEffectiveYouTubeConfig().apiKey || '';
      if (officialToken || apiKey) {
        const lookupUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
        lookupUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
        lookupUrl.searchParams.set('id', ytId);
        if (!officialToken && apiKey) lookupUrl.searchParams.set('key', apiKey);
        const apiRes = await fetch(lookupUrl.toString(), {
          headers: officialToken ? { Authorization: `Bearer ${officialToken}` } : {},
          signal: AbortSignal.timeout(4000),
        });
        if (apiRes.ok) {
          const apiData = (await apiRes.json()) as {
            items?: Array<{
              snippet?: {
                title?: string;
                description?: string;
                channelTitle?: string;
                thumbnails?: {
                  maxres?: { url?: string };
                  standard?: { url?: string };
                  high?: { url?: string };
                  medium?: { url?: string };
                };
              };
              contentDetails?: { duration?: string };
              statistics?: { viewCount?: string; likeCount?: string };
            }>;
          };
          const item = Array.isArray(apiData.items) ? apiData.items[0] : null;
          if (item?.snippet?.title) {
            const thumb =
              item.snippet.thumbnails?.maxres?.url ||
              item.snippet.thumbnails?.standard?.url ||
              item.snippet.thumbnails?.high?.url ||
              item.snippet.thumbnails?.medium?.url ||
              `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
            return cacheAndReturn({
              youtubeId: ytId,
              title: item.snippet.title.trim(),
              channelTitle: (item.snippet.channelTitle || 'YouTube').trim(),
              description: (item.snippet.description || '').trim(),
              thumbnailUrl: thumb,
              duration: formatIsoDuration(item.contentDetails?.duration) || undefined,
              viewCount: Number(item.statistics?.viewCount || 0) || undefined,
              likeCount: Number(item.statistics?.likeCount || 0) || undefined,
            });
          }
        }
      }
    } catch {
      // Fall through to public oEmbed + watch-page metadata fallback
    }

    // 2. Public YouTube oEmbed (title, real channel/artist name, thumbnail)
    let title = cachedOfficial?.title || '';
    let channelTitle = cachedOfficial?.channelTitle || '';
    let preferredThumb = cachedOfficial?.thumbnailUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    let description = (cachedOfficial?.description || '').trim();
    let viewCount: number | undefined = cachedOfficial?.viewCount && cachedOfficial.viewCount > 0 ? cachedOfficial.viewCount : undefined;
    let likeCount: number | undefined = cachedOfficial?.likeCount && cachedOfficial.likeCount > 0 ? cachedOfficial.likeCount : undefined;
    let duration: string | undefined = cachedOfficial?.duration || undefined;

    if (!title || !channelTitle) {
      try {
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
          { signal: AbortSignal.timeout(3500) }
        );
        if (oembedRes.ok) {
          const oembed = (await oembedRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          if (!title && oembed.title) title = oembed.title.trim();
          if (!channelTitle && oembed.author_name) channelTitle = oembed.author_name.trim();
          if (oembed.thumbnail_url) preferredThumb = oembed.thumbnail_url.trim();
        }
      } catch {
        // Fall through to watch-page fallback
      }
    }

    // 3. Always fetch public watch page when viewCount, description, duration, or title is missing
    if (!title || !description || !viewCount || !duration) {
      try {
        const watchRes = await fetch(`https://www.youtube.com/watch?v=${ytId}&hl=en`, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+471',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (watchRes.ok) {
          const html = await watchRes.text();
          if (!title) {
            const titleMatch = html.match(/<meta\s+(?:property="og:title"|name="title")\s+content="([^"]+)"/i);
            if (titleMatch?.[1]) title = decodeBasicHtmlEntities(titleMatch[1]);
          }
          if (!description) {
            const shortDescMatch = html.match(/"shortDescription"\s*:\s*"((?:\\.|[^"\\])*)"/);
            if (shortDescMatch?.[1]) {
              try {
                description = String(JSON.parse(`"${shortDescMatch[1]}"`)).trim();
              } catch {
                description = decodeBasicHtmlEntities(shortDescMatch[1]);
              }
            }
            if (!description) {
              const descMatch = html.match(/<meta\s+(?:property="og:description"|name="description")\s+content="([^"]+)"/i);
              if (descMatch?.[1]) description = decodeBasicHtmlEntities(descMatch[1]);
            }
          }
          if (!channelTitle) {
            const authorMatch =
              html.match(/"ownerChannelName"\s*:\s*"([^"]+)"/) ||
              html.match(/"author"\s*:\s*"([^"]+)"/);
            if (authorMatch?.[1]) channelTitle = decodeBasicHtmlEntities(authorMatch[1]);
          }
          if (!viewCount) {
            const interactionMatch =
              html.match(/<meta\s+itemprop=["']interactionCount["']\s+content=["'](\d+)["']/i) ||
              html.match(/"viewCount"\s*:\s*"(\d+)"/) ||
              html.match(/"views"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
            if (interactionMatch?.[1]) {
              const parsedViews = /^\d+$/.test(interactionMatch[1])
                ? Number(interactionMatch[1])
                : parseViewCountText(interactionMatch[1]);
              if (Number.isFinite(parsedViews) && parsedViews > 0) {
                viewCount = parsedViews;
              }
            }
            if (!viewCount) {
              const viewTextMatch = html.match(/"viewCountText"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
              if (viewTextMatch?.[1]) {
                const parsedViews = parseViewCountText(viewTextMatch[1]);
                if (parsedViews > 0) viewCount = parsedViews;
              }
            }
          }
          if (!likeCount) {
            const likeMatch =
              html.match(/"likeCount"\s*:\s*(\d+)/) ||
              html.match(/along with ([\d,]+) other people/i);
            if (likeMatch?.[1]) {
              const parsedLikes = Number(likeMatch[1].replace(/,/g, ''));
              if (Number.isFinite(parsedLikes) && parsedLikes > 0) {
                likeCount = parsedLikes;
              }
            }
          }
          if (!duration) {
            const lenMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
            if (lenMatch?.[1]) {
              const fmt = formatSecondsDuration(Number(lenMatch[1]));
              if (fmt) duration = fmt;
            }
          }
        }
      } catch {
        // Non-fatal fallback
      }
    }

    if (!title) return null;
    const thumbnailUrl = await resolveBestYouTubeThumbnail(ytId, preferredThumb);
    return cacheAndReturn({
      youtubeId: ytId,
      title,
      channelTitle: channelTitle || 'YouTube',
      description,
      thumbnailUrl,
      duration,
      viewCount,
      likeCount,
    });
  }

  async function loadImageBufferForOg(rawUrl?: string): Promise<Buffer | null> {
    const candidate = (rawUrl || '').trim();
    if (!candidate) return null;
    if (candidate.startsWith('/uploads/')) {
      const diskPath = await ensureUploadFileOnDisk(candidate);
      if (diskPath) {
        const diskBuf = await fs.promises.readFile(diskPath).catch(() => null);
        if (diskBuf && diskBuf.length >= 32) return diskBuf;
      }
      // Read-only serverless filesystem fallback: read straight from Supabase Storage / media store in memory
      const filename = extractCleanUploadFilename(candidate);
      if (filename) {
        const stored = await readUploadFromMediaStore(filename).catch(() => null);
        if (stored?.buffer && stored.buffer.length >= 32) {
          return stored.buffer;
        }
      }
      return null;
    }
    if (candidate.startsWith('/assets/')) {
      const assetRel = candidate.replace(/^\/+/, '');
      const pubFile = path.resolve(process.cwd(), 'public', assetRel);
      if (pubFile.startsWith(path.resolve(process.cwd(), 'public') + path.sep) && fs.existsSync(pubFile)) {
        return fs.promises.readFile(pubFile).catch(() => null);
      }
      return null;
    }
    if (candidate.startsWith('data:image/')) {
      const m = candidate.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!m) return null;
      const buf = Buffer.from(m[2], 'base64');
      return buf.length >= 32 && buf.length <= 8 * 1024 * 1024 ? buf : null;
    }
    if (/^https?:\/\//i.test(candidate)) {
      try {
        const parsed = new URL(candidate);
        const host = parsed.hostname.toLowerCase();
        if (
          host === 'localhost' ||
          host.endsWith('.local') ||
          /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
          host === '::1'
        ) {
          return null;
        }
        const resp = await fetch(parsed.toString(), { signal: AbortSignal.timeout(5_000) });
        if (!resp.ok) return null;
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (!ct.startsWith('image/')) return null;
        const arr = new Uint8Array(await resp.arrayBuffer());
        if (arr.byteLength < 32 || arr.byteLength > 8 * 1024 * 1024) return null;
        return Buffer.from(arr);
      } catch {
        return null;
      }
    }
    return null;
  }

  // Dynamic 1200x630 WhatsApp / Open Graph preview card endpoint (public, zero auth, zero redirect)
  app.get('/api/og/:type/:keyFile', safeAsync(async (req: Request, res: Response) => {
    const type = parseShareContentType(req.params.type);
    const keyFile = String(req.params.keyFile || '');
    const isWebp = /\.webp$/i.test(keyFile);
    const isPng = /\.png$/i.test(keyFile);
    const format: 'jpeg' | 'png' | 'webp' = isPng ? 'png' : isWebp ? 'webp' : 'jpeg';
    const key = keyFile.replace(/\.(jpe?g|png|webp)$/i, '');
    if (!type) {
      res.status(400).json({ error: 'Unsupported preview type.' });
      return;
    }
    const sharingCfg = readSharingConfig();
    const meta = (await resolvePublicShareMeta(type, key)) || (await resolvePublicShareMeta('home', 'home'));
    const rawArtworkCandidates = [
      meta?.originalCoverUrl,
      meta?.thumbnailUrl,
      meta?.ogImageUrl,
      meta?.mobileThumbnailUrl,
      meta?.youtubeId ? `https://i.ytimg.com/vi/${meta.youtubeId}/hqdefault.jpg` : '',
    ]
      .map((u) => (u || '').trim())
      .filter((u) => u && !u.toLowerCase().endsWith('.svg'));

    const expandedCandidates: string[] = [];
    for (const candidate of rawArtworkCandidates) {
      expandedCandidates.push(candidate);
      const fname = extractCleanUploadFilename(candidate);
      if (fname) {
        const sbUrl = getSupabasePublicMediaUrl(fname);
        if (sbUrl && !expandedCandidates.includes(sbUrl)) {
          expandedCandidates.push(sbUrl);
        }
      }
    }
    const artworkCandidates = Array.from(new Set(expandedCandidates));
    let artworkBuf: Buffer | null = null;
    for (const candidate of artworkCandidates) {
      artworkBuf = await loadImageBufferForOg(candidate);
      if (artworkBuf) break;
    }
    const logoBuf =
      (await loadImageBufferForOg(sharingCfg.defaultLogoUrl)) || loadDefaultLogoBuffer();

    const resolvedType = meta?.type || type;
    const rawTitle = (meta?.title || sharingCfg.defaultTitle).trim();
    const rawCreator = (meta?.creatorName || sharingCfg.siteName).trim();
    // Avoid duplicating " — Artist" inside the bold title when subtitle already displays the artist
    const cleanTitle =
      rawCreator && rawTitle.toLowerCase().endsWith(` — ${rawCreator.toLowerCase()}`)
        ? rawTitle.slice(0, -(rawCreator.length + 3)).trim()
        : rawTitle;
    const cardSubtitle =
      resolvedType === 'home'
        ? 'Music, Videos, Podcasts & Local Awards'
        : meta && resolvedType === 'nominee' && meta.categoryName
        ? meta.categoryName
        : rawCreator;
    const cardFeaturing =
      meta && (resolvedType === 'song' || resolvedType === 'video') && meta.featuring
        ? meta.featuring
        : undefined;
    const cardProducer =
      meta && resolvedType === 'song' && meta.producer
        ? meta.producer
        : undefined;
    const secondaryLine =
      resolvedType === 'home'
        ? 'Stream • Discover • Share'
        : meta?.category || undefined;

    const artworkSig = artworkBuf
      ? crypto.createHash('sha1').update(artworkBuf).digest('hex').slice(0, 12)
      : 'no-artwork';
    const cardCacheKey = crypto
      .createHash('sha1')
      .update(
        [
          'v6-real-artwork',
          type,
          key,
          sharingCfg.cacheVersion,
          format,
          cleanTitle,
          cardSubtitle,
          cardFeaturing || '',
          cardProducer || '',
          secondaryLine || '',
          meta?.originalCoverUrl || '',
          meta?.thumbnailUrl || '',
          meta?.ogImageUrl || '',
          meta?.updatedAt || '',
          artworkSig,
        ].join('|')
      )
      .digest('hex');

    const cardBuf = await generateBrandedOgCard({
      type: resolvedType,
      title: cleanTitle,
      subtitle: cardSubtitle,
      featuring: cardFeaturing,
      producer: cardProducer,
      secondary: secondaryLine,
      description: meta?.description || sharingCfg.defaultDescription,
      brandName: sharingCfg.siteName,
      domainLabel: sharingCfg.domainLabel,
      primaryColor: sharingCfg.primaryColor,
      accentColor: sharingCfg.accentColor,
      artworkBuffer: artworkBuf,
      logoBuffer: logoBuf,
      format,
      cacheKey: cardCacheKey,
    });

    res.setHeader('Content-Type', format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg');
    res.setHeader('Content-Length', String(cardBuf.length));
    res.setHeader('Access-Control-Allow-Origin', '*');
    // Never cache a card whose artwork was missing so it refreshes automatically as soon as artwork is available
    res.setHeader(
      'Cache-Control',
      artworkBuf && req.query.v ? 'public, max-age=300, must-revalidate' : 'no-store, no-cache, must-revalidate, max-age=0'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(cardBuf);
  }));

  app.get('/api/share/meta', safeAsync(async (req: Request, res: Response) => {
    const type = parseShareContentType(req.query.type);
    const key =
      typeof req.query.key === 'string' && req.query.key
        ? req.query.key
        : typeof req.query.slug === 'string'
        ? req.query.slug
        : '';
    if (!type || (!key && type !== 'home' && type !== 'awards')) {
      res.status(400).json({ error: 'Share type and slug/id key required.' });
      return;
    }
    const meta = await resolvePublicShareMeta(type, key || type);
    if (!meta) {
      res.status(404).json({ error: 'Public share metadata not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.json(meta);
  }));

  // Admin: diagnose any share URL exactly as WhatsApp / Facebook crawlers fetch it
  app.get('/api/admin/share/diagnose', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can run metadata diagnostics.' });
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const origin = resolvePublicRequestOrigin(req);
    const targetUrl = rawUrl.startsWith('/')
      ? `${origin}${rawUrl}`
      : /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `${origin}/`;

    // Always inspect local loopback origin for internal paths so dev/preview containers work without hairpin issues
    let fetchTarget = targetUrl;
    try {
      const parsed = new URL(targetUrl);
      const localHost = new URL(origin).host;
      if (parsed.host === localHost) {
        fetchTarget = `http://127.0.0.1:${process.env.PORT || 3000}${parsed.pathname}${parsed.search}`;
      }
    } catch {
      res.status(400).json({ error: 'Invalid URL to diagnose.' });
      return;
    }

    const startMs = Date.now();
    const htmlRes = await fetch(fetchTarget, {
      redirect: 'manual',
      headers: { 'User-Agent': 'WhatsApp/2.23.20.0 (Zedvevo Metadata Diagnostic)' },
      signal: AbortSignal.timeout(8_000),
    });
    const html = await htmlRes.text();
    const latencyMs = Date.now() - startMs;

    const getMeta = (attr: 'property' | 'name', key: string): string => {
      const re = new RegExp(`<meta[^>]+${attr}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*content=["']([^"']*)["']`, 'i');
      const alt = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*${attr}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i');
      return (html.match(re)?.[1] || html.match(alt)?.[1] || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    };
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
    const canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] || '';
    const ogImage = getMeta('property', 'og:image');

    let imageCheck: {
      reachable: boolean;
      status: number;
      contentType: string;
      sizeBytes: number;
      width?: number;
      height?: number;
    } = { reachable: false, status: 0, contentType: '', sizeBytes: 0 };

    if (ogImage) {
      try {
        let imgFetchUrl = ogImage;
        const parsedImg = new URL(ogImage);
        const parsedOrigin = new URL(origin);
        if (parsedImg.host === parsedOrigin.host) {
          imgFetchUrl = `http://127.0.0.1:${process.env.PORT || 3000}${parsedImg.pathname}${parsedImg.search}`;
        }
        const imgRes = await fetch(imgFetchUrl, { signal: AbortSignal.timeout(8_000) });
        const imgCt = imgRes.headers.get('content-type') || '';
        const imgArr = new Uint8Array(await imgRes.arrayBuffer());
        const dims = imgRes.ok ? await inspectImageDimensions(Buffer.from(imgArr)) : null;
        imageCheck = {
          reachable: imgRes.ok && imgArr.byteLength > 256,
          status: imgRes.status,
          contentType: imgCt,
          sizeBytes: imgArr.byteLength,
          width: dims?.width,
          height: dims?.height,
        };
      } catch {
        // Keep unreachable result
      }
    }

    const tags = {
      title: titleTag,
      canonical,
      'og:title': getMeta('property', 'og:title'),
      'og:description': getMeta('property', 'og:description'),
      'og:image': ogImage,
      'og:image:type': getMeta('property', 'og:image:type'),
      'og:url': getMeta('property', 'og:url'),
      'og:type': getMeta('property', 'og:type'),
      'twitter:card': getMeta('name', 'twitter:card'),
      'twitter:title': getMeta('name', 'twitter:title'),
      'twitter:description': getMeta('name', 'twitter:description'),
      'twitter:image': getMeta('name', 'twitter:image'),
    };

    const issues: string[] = [];
    if (htmlRes.status >= 300 && htmlRes.status < 400) issues.push(`HTTP ${htmlRes.status} redirect detected — crawlers prefer direct HTTP 200.`);
    if (htmlRes.status !== 200) issues.push(`Unexpected HTTP status ${htmlRes.status}.`);
    if (!tags['og:title']) issues.push('Missing og:title.');
    if (!tags['og:description']) issues.push('Missing og:description.');
    if (!tags['og:image']) issues.push('Missing og:image.');
    if (!tags['og:url']) issues.push('Missing og:url.');
    if (!canonical) issues.push('Missing canonical link tag.');
    if (!imageCheck.reachable) issues.push('og:image is unreachable or empty.');
    if (imageCheck.width && imageCheck.height && (imageCheck.width !== 1200 || imageCheck.height !== 630)) {
      issues.push(`og:image dimensions are ${imageCheck.width}x${imageCheck.height} (recommended 1200x630).`);
    }

    res.json({
      ok: issues.length === 0,
      testedUrl: targetUrl,
      httpStatus: htmlRes.status,
      latencyMs,
      tags,
      imageCheck,
      issues,
      cacheStats: getOgImageCacheStats(),
    });
  }));

  // Admin: audit missing/broken/SVG sharing artwork across public collections
  app.get('/api/admin/share/audit', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can run sharing artwork audits.' });
      return;
    }
    const collections: Array<{ type: ShareContentType; col: string; imgField: string; titleField: string }> = [
      { type: 'song', col: 'musicTracks', imgField: 'coverUrl', titleField: 'title' },
      { type: 'video', col: 'videos', imgField: 'thumbnailUrl', titleField: 'title' },
      { type: 'podcast', col: 'podcasts', imgField: 'coverUrl', titleField: 'title' },
      { type: 'nominee', col: 'award_nominees', imgField: 'photoUrl', titleField: 'name' },
      { type: 'post', col: 'feedPosts', imgField: 'mediaUrl', titleField: 'content' },
    ];
    const items: Array<{ type: ShareContentType; id: string; title: string; imageUrl: string; status: 'ok' | 'missing' | 'svg' }> = [];
    for (const c of collections) {
      const docs = await listFirestoreCollectionDocs(c.col, req.authToken).catch(() => []);
      for (const d of docs) {
        const img = String(d[c.imgField] || d.ogImageUrl || d.coverUrl || d.thumbnailUrl || d.imageUrl || '');
        const title = String(d[c.titleField] || d.title || d.name || d.id || '').slice(0, 80);
        const status: 'ok' | 'missing' | 'svg' = !img
          ? 'missing'
          : /\.svg(\?|$)/i.test(img)
          ? 'svg'
          : 'ok';
        items.push({ type: c.type, id: String(d.id || ''), title, imageUrl: img, status });
      }
    }
    const missing = items.filter((i) => i.status === 'missing').length;
    const svgOnly = items.filter((i) => i.status === 'svg').length;
    res.json({
      ok: true,
      summary: { total: items.length, healthy: items.length - missing - svgOnly, missing, svgOnly },
      issues: items.filter((i) => i.status !== 'ok').slice(0, 60),
    });
  }));

  interface SiteMetricsStore {
    totalViews: number;
    dailyViews: number;
    dayKey: string;
    dailyCounts: Record<string, number>;
    recordedVisits: Record<string, number>;
    knownVisitors: Record<string, number>;
    recentSessions: Record<string, number>;
    updatedAt: string;
  }

  const SITE_VIEWS_DB_ID = 'site_views_ledger';
  const SITE_METRICS_SUMMARY_DB_ID = 'site_metrics';
  const SITE_VIEWS_SYNC_TTL_MS = 5_000;
  const ACTIVE_VISITOR_WINDOW_MS = 60_000;
  let inMemorySiteMetrics: SiteMetricsStore | null = null;
  let lastSiteViewsDbPullAt = 0;
  let siteViewsWriteQueue: Promise<void> = Promise.resolve();
  const recentlyLeftSessions = new Map<string, number>();
  const activeTabsByVisitor = new Map<string, Map<string, number>>();

  function getDayKeyUtc(date = new Date()): string {
    return date.toISOString().split('T')[0];
  }

  function getOffsetDayKeyUtc(offsetDays: number, from = new Date()): string {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + offsetDays));
    return getDayKeyUtc(d);
  }

  function normalizeSiteMetricsRaw(parsed: Partial<SiteMetricsStore> | null | undefined): SiteMetricsStore {
    const today = getDayKeyUtc();
    const rawDayKey = typeof parsed?.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dayKey) ? parsed.dayKey : today;
    const rawDailyViews = typeof parsed?.dailyViews === 'number' && Number.isFinite(parsed.dailyViews) && parsed.dailyViews >= 0 ? Math.floor(parsed.dailyViews) : 0;
    const rawTotalViews = typeof parsed?.totalViews === 'number' && Number.isFinite(parsed.totalViews) && parsed.totalViews >= 0 ? Math.floor(parsed.totalViews) : 0;

    const dailyCounts: Record<string, number> = {};
    if (parsed?.dailyCounts && typeof parsed.dailyCounts === 'object') {
      for (const [k, v] of Object.entries(parsed.dailyCounts)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          dailyCounts[k] = Math.floor(v);
        }
      }
    }
    if (rawDailyViews > 0 && dailyCounts[rawDayKey] === undefined) {
      dailyCounts[rawDayKey] = rawDailyViews;
    }

    const recordedVisits: Record<string, number> = {};
    if (parsed?.recordedVisits && typeof parsed.recordedVisits === 'object') {
      for (const [k, v] of Object.entries(parsed.recordedVisits)) {
        if (typeof v === 'number' && Number.isFinite(v)) recordedVisits[k] = v;
      }
    }
    const knownVisitors: Record<string, number> = {};
    if (parsed?.knownVisitors && typeof parsed.knownVisitors === 'object') {
      for (const [k, v] of Object.entries(parsed.knownVisitors)) {
        if (typeof v === 'number' && Number.isFinite(v)) knownVisitors[k] = v;
      }
    }
    const recentSessions: Record<string, number> = {};
    if (parsed?.recentSessions && typeof parsed.recentSessions === 'object') {
      for (const [k, v] of Object.entries(parsed.recentSessions)) {
        if (typeof v === 'number' && Number.isFinite(v)) recentSessions[k] = v;
      }
    }

    const todayViews = dailyCounts[today] ?? (rawDayKey === today ? rawDailyViews : 0);
    return {
      totalViews: rawTotalViews,
      dailyViews: todayViews,
      dayKey: today,
      dailyCounts,
      recordedVisits,
      knownVisitors,
      recentSessions,
      updatedAt:
        typeof parsed?.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : '1970-01-01T00:00:00.000Z',
    };
  }

  // Prefer the newer database snapshot directly (no force recalculation of totals/daily counts),
  // while unioning visitor/visit dedupe sets and respecting recent session leave tombstones.
  function mergeSiteMetricsStores(base: SiteMetricsStore, incoming: SiteMetricsStore): SiteMetricsStore {
    const today = getDayKeyUtc();
    const baseTs = Date.parse(base.updatedAt) || 0;
    const incomingTs = Date.parse(incoming.updatedAt) || 0;
    const incomingIsNewer = incomingTs >= baseTs;
    const older = incomingIsNewer ? base : incoming;
    const newer = incomingIsNewer ? incoming : base;

    const dailyCounts: Record<string, number> = { ...older.dailyCounts };
    for (const [k, v] of Object.entries(newer.dailyCounts)) {
      dailyCounts[k] = Math.floor(v);
    }
    const recordedVisits: Record<string, number> = { ...base.recordedVisits };
    for (const [k, v] of Object.entries(incoming.recordedVisits)) {
      recordedVisits[k] = Math.max(recordedVisits[k] || 0, v);
    }
    const knownVisitors: Record<string, number> = { ...base.knownVisitors };
    for (const [k, v] of Object.entries(incoming.knownVisitors)) {
      knownVisitors[k] = Math.max(knownVisitors[k] || 0, v);
    }
    const recentSessions: Record<string, number> = { ...base.recentSessions };
    for (const [k, v] of Object.entries(incoming.recentSessions)) {
      const leftAt = recentlyLeftSessions.get(k) || 0;
      if (v <= leftAt) continue;
      recentSessions[k] = Math.max(recentSessions[k] || 0, v);
    }
    const totalViews = newer.totalViews;
    const updatedAt = newer.updatedAt;
    return {
      totalViews,
      dailyViews: dailyCounts[today] ?? (newer.dayKey === today ? newer.dailyViews : 0),
      dayKey: today,
      dailyCounts,
      recordedVisits,
      knownVisitors,
      recentSessions,
      updatedAt,
    };
  }

  function readSiteMetricsStore(): SiteMetricsStore {
    let store = normalizeSiteMetricsRaw(inMemorySiteMetrics);
    try {
      if (fs.existsSync(SITE_METRICS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SITE_METRICS_FILE, 'utf8')) as Partial<SiteMetricsStore>;
        const diskStore = normalizeSiteMetricsRaw(parsed);
        store = mergeSiteMetricsStores(store, diskStore);
      }
    } catch {
      // Keep in-memory copy
    }
    inMemorySiteMetrics = store;
    return store;
  }

  function pruneSiteMetricsMaps(store: SiteMetricsStore): void {
    const now = Date.now();
    // 60-second active heartbeat window (client pings every 15s + sendBeacon on tab close)
    const activeCutoff = now - ACTIVE_VISITOR_WINDOW_MS;
    for (const [k, leftTs] of recentlyLeftSessions.entries()) {
      if (now - leftTs > 180_000) recentlyLeftSessions.delete(k);
    }
    for (const [visKey, tabsMap] of activeTabsByVisitor.entries()) {
      for (const [tabKey, ts] of tabsMap.entries()) {
        if (ts < activeCutoff) tabsMap.delete(tabKey);
      }
      if (tabsMap.size === 0) activeTabsByVisitor.delete(visKey);
    }
    const prunedActive: Record<string, number> = {};
    for (const [k, ts] of Object.entries(store.recentSessions)) {
      const leftAt = recentlyLeftSessions.get(k) || 0;
      if (typeof ts === 'number' && ts >= activeCutoff && ts > leftAt) {
        prunedActive[k] = ts;
      }
    }
    store.recentSessions = prunedActive;

    const dedupeCutoff = now - 3 * 24 * 60 * 60 * 1000;
    const prunedVisits: Record<string, number> = {};
    for (const [k, ts] of Object.entries(store.recordedVisits)) {
      if (typeof ts === 'number' && ts >= dedupeCutoff) prunedVisits[k] = ts;
    }
    store.recordedVisits = prunedVisits;

    // Keep up to 420 days of daily history for accurate weekly/monthly analytics
    const historyCutoffKey = getOffsetDayKeyUtc(-420);
    const prunedDaily: Record<string, number> = {};
    for (const [k, v] of Object.entries(store.dailyCounts)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && k >= historyCutoffKey && v > 0) {
        prunedDaily[k] = Math.floor(v);
      }
    }
    store.dailyCounts = prunedDaily;

    // Cap stored visitor map to newest 50,000 entries to prevent unbounded JSON growth
    const visitorEntries = Object.entries(store.knownVisitors);
    if (visitorEntries.length > 50_000) {
      visitorEntries.sort((a, b) => b[1] - a[1]);
      store.knownVisitors = Object.fromEntries(visitorEntries.slice(0, 50_000));
    }
  }

  function writeSiteMetricsFileSync(store: SiteMetricsStore): void {
    inMemorySiteMetrics = {
      ...store,
      dailyCounts: { ...store.dailyCounts },
      recordedVisits: { ...store.recordedVisits },
      knownVisitors: { ...store.knownVisitors },
      recentSessions: { ...store.recentSessions },
    };
    try {
      ensureDataDir();
      const tmp = `${SITE_METRICS_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
      fs.renameSync(tmp, SITE_METRICS_FILE);
    } catch {
      // Non-fatal on read-only hosts
    }
  }

  async function pullSiteMetricsFromDatabase(force = false, sbToken?: string): Promise<SiteMetricsStore> {
    const local = readSiteMetricsStore();
    if (!force && Date.now() - lastSiteViewsDbPullAt < SITE_VIEWS_SYNC_TTL_MS) {
      return local;
    }
    lastSiteViewsDbPullAt = Date.now();
    try {
      await hydrateSupabaseSecretConfig(sbToken).catch(() => {});
      const readOpts = sbToken ? { userAccessToken: sbToken } : undefined;
      const [remoteLedger, remoteSummary] = await Promise.all([
        fetchExistingSupabasePayload('app_settings', SITE_VIEWS_DB_ID, readOpts).catch(() => null),
        fetchExistingSupabasePayload('app_settings', SITE_METRICS_SUMMARY_DB_ID, readOpts).catch(() => null),
      ]);
      let merged = local;
      if (remoteLedger) {
        merged = mergeSiteMetricsStores(merged, normalizeSiteMetricsRaw(remoteLedger as Partial<SiteMetricsStore>));
      } else if (remoteSummary) {
        merged = mergeSiteMetricsStores(merged, normalizeSiteMetricsRaw(remoteSummary as Partial<SiteMetricsStore>));
      }
      if (remoteLedger || remoteSummary) {
        pruneSiteMetricsMaps(merged);
        writeSiteMetricsFileSync(merged);
        return merged;
      }
    } catch {
      // Non-fatal; keep local store
    }
    return local;
  }

  async function persistSiteMetricsToDatabase(
    store: SiteMetricsStore,
    sbToken?: string,
    options?: { newVisitKey?: string; newVisitDayKey?: string; broadcast?: boolean; removeSessionKey?: string }
  ): Promise<SiteMetricsStore> {
    const snapshot = normalizeSiteMetricsRaw(store);
    let latestSaved = snapshot;
    const job = siteViewsWriteQueue.then(async () => {
      await hydrateSupabaseSecretConfig(sbToken).catch(() => {});
      const hasWriter = Boolean(resolveWriteClient(sbToken));
      if (!hasWriter) {
        if (options?.removeSessionKey) {
          delete snapshot.recentSessions[options.removeSessionKey];
        }
        pruneSiteMetricsMaps(snapshot);
        writeSiteMetricsFileSync(snapshot);
        latestSaved = snapshot;
        if (options?.broadcast) {
          const summaryFormatted = formatSiteMetricsResponse(snapshot, sbToken);
          broadcastRealtimeEvent({
            table: 'app_settings',
            eventType: 'UPDATE',
            id: SITE_METRICS_SUMMARY_DB_ID,
            record: {
              id: SITE_METRICS_SUMMARY_DB_ID,
              ...summaryFormatted,
              dailyCounts: snapshot.dailyCounts,
              updatedAt: snapshot.updatedAt,
            },
          });
        }
        return;
      }
      const readOpts = sbToken ? { userAccessToken: sbToken } : undefined;
      let toSave = snapshot;
      try {
        const [remoteLedger, remoteSummary] = await Promise.all([
          fetchExistingSupabasePayload('app_settings', SITE_VIEWS_DB_ID, readOpts).catch(() => null),
          fetchExistingSupabasePayload('app_settings', SITE_METRICS_SUMMARY_DB_ID, readOpts).catch(() => null),
        ]);
        let remoteCombined: SiteMetricsStore | null = null;
        if (remoteLedger) {
          remoteCombined = normalizeSiteMetricsRaw(remoteLedger as Partial<SiteMetricsStore>);
        } else if (remoteSummary) {
          remoteCombined = normalizeSiteMetricsRaw(remoteSummary as Partial<SiteMetricsStore>);
        }
        if (remoteCombined) {
          const newKey = options?.newVisitKey;
          const newDay = options?.newVisitDayKey || getDayKeyUtc();
          const alreadyInRemote = Boolean(
            newKey &&
              remoteLedger &&
              typeof (remoteLedger as Partial<SiteMetricsStore>).recordedVisits === 'object' &&
              (remoteLedger as Partial<SiteMetricsStore>).recordedVisits?.[newKey]
          );
          toSave = mergeSiteMetricsStores(remoteCombined, snapshot);
          if (newKey && !alreadyInRemote) {
            toSave.totalViews = remoteCombined.totalViews + 1;
            toSave.dailyCounts[newDay] = (remoteCombined.dailyCounts[newDay] || 0) + 1;
            toSave.dailyViews = toSave.dailyCounts[getDayKeyUtc()] || 0;
          }
        }
      } catch {
        // Proceed with snapshot
      }
      if (options?.removeSessionKey) {
        delete toSave.recentSessions[options.removeSessionKey];
      }
      pruneSiteMetricsMaps(toSave);
      const nowIso = new Date().toISOString();
      toSave.updatedAt = nowIso;
      const summaryFormatted = formatSiteMetricsResponse(toSave, sbToken);
      const dbPayload: Record<string, unknown> = {
        id: SITE_VIEWS_DB_ID,
        totalViews: toSave.totalViews,
        dailyViews: toSave.dailyViews,
        dayKey: toSave.dayKey,
        dailyCounts: toSave.dailyCounts,
        recordedVisits: toSave.recordedVisits,
        knownVisitors: toSave.knownVisitors,
        recentSessions: toSave.recentSessions,
        updatedAt: nowIso,
      };
      const summaryPayload: Record<string, unknown> = {
        id: SITE_METRICS_SUMMARY_DB_ID,
        ...summaryFormatted,
        dailyCounts: toSave.dailyCounts,
        updatedAt: nowIso,
      };
      const res = await pushBatchToSupabase({ app_settings: [dbPayload, summaryPayload] }, readOpts);
      if (res.ok) {
        writeSiteMetricsFileSync(toSave);
        lastSiteViewsDbPullAt = Date.now();
        if (options?.broadcast) {
          broadcastRealtimeEvent({
            table: 'app_settings',
            eventType: 'UPDATE',
            id: SITE_METRICS_SUMMARY_DB_ID,
            record: summaryPayload,
          });
        }
      } else if (options?.broadcast) {
        writeSiteMetricsFileSync(toSave);
        broadcastRealtimeEvent({
          table: 'app_settings',
          eventType: 'UPDATE',
          id: SITE_METRICS_SUMMARY_DB_ID,
          record: summaryPayload,
        });
      }
      latestSaved = toSave;
    });
    siteViewsWriteQueue = job.catch(() => {
      // Retry automatically on the next view/heartbeat event
    });
    await siteViewsWriteQueue;
    return latestSaved;
  }

  function formatSiteMetricsResponse(store: SiteMetricsStore, sbToken?: string) {
    pruneSiteMetricsMaps(store);
    const now = new Date();
    const todayKey = getDayKeyUtc(now);
    const yesterdayKey = getOffsetDayKeyUtc(-1, now);
    const todayViews = store.dailyCounts[todayKey] || 0;
    const yesterdayViews = store.dailyCounts[yesterdayKey] || 0;

    let weeklyViews = 0;
    for (let i = 0; i < 7; i++) {
      weeklyViews += store.dailyCounts[getOffsetDayKeyUtc(-i, now)] || 0;
    }

    const monthPrefix = todayKey.slice(0, 7);
    let monthlyViews = 0;
    for (const [k, v] of Object.entries(store.dailyCounts)) {
      if (k.startsWith(monthPrefix)) {
        monthlyViews += v;
      }
    }

    const uniqueVisitors = Object.keys(store.knownVisitors).length;
    return {
      totalViews: store.totalViews,
      dailyViews: todayViews,
      yesterdayViews,
      weeklyViews,
      monthlyViews,
      registeredVisitors: uniqueVisitors,
      uniqueVisitors,
      dayKey: todayKey,
      activeVisitors: Object.keys(store.recentSessions).length,
      persistence: resolveWriteClient(sbToken) ? 'supabase' : 'server_disk',
      updatedAt: store.updatedAt,
    };
  }

  async function recordVisitorHeartbeat(params: {
    sessionId?: string;
    tabId?: string;
    ipHint: string;
    increment?: boolean;
    sbToken?: string;
  }) {
    const store = await pullSiteMetricsFromDatabase(false, params.sbToken);
    const now = Date.now();
    const todayKey = getDayKeyUtc();
    const safeSessionId = (params.sessionId || '').trim().slice(0, 64).replace(/[^a-zA-Z0-9_\-]/g, '');
    const safeTabId = (params.tabId || '').trim().slice(0, 64).replace(/[^a-zA-Z0-9_\-]/g, '');
    const sessionKey = safeSessionId || crypto.createHash('sha256').update(params.ipHint).digest('hex').slice(0, 20);
    const tabKey = safeTabId || sessionKey;

    recentlyLeftSessions.delete(sessionKey);
    let tabs = activeTabsByVisitor.get(sessionKey);
    if (!tabs) {
      tabs = new Map<string, number>();
      activeTabsByVisitor.set(sessionKey, tabs);
    }
    tabs.set(tabKey, now);

    const requestedIncrement = params.increment !== false;
    const visitDedupeKey = `${todayKey}:${sessionKey}`;

    let changed = false;
    let newVisitKey: string | undefined;
    const isDuplicateDailyVisit = Boolean(store.recordedVisits[visitDedupeKey]);
    if (requestedIncrement && !isDuplicateDailyVisit) {
      store.totalViews += 1;
      store.dailyCounts[todayKey] = (store.dailyCounts[todayKey] || 0) + 1;
      store.dailyViews = store.dailyCounts[todayKey];
      store.recordedVisits[visitDedupeKey] = now;
      changed = true;
      newVisitKey = visitDedupeKey;
    }
    if (!store.knownVisitors[sessionKey]) {
      store.knownVisitors[sessionKey] = now;
      changed = true;
    }
    const prevActiveCount = Object.keys(store.recentSessions).length;
    const prevSessionTs = store.recentSessions[sessionKey] || 0;
    const shouldSyncHeartbeat = !prevSessionTs || now - prevSessionTs >= 25_000;
    store.recentSessions[sessionKey] = now;
    store.dayKey = todayKey;
    const nextActiveCount = Object.keys(store.recentSessions).length;
    const activeCountChanged = nextActiveCount !== prevActiveCount;
    if (changed || activeCountChanged) {
      store.updatedAt = new Date(now).toISOString();
    }

    writeSiteMetricsFileSync(store);
    const shouldBroadcast = changed || activeCountChanged || !prevSessionTs;
    const finalStore =
      changed || activeCountChanged || shouldSyncHeartbeat
        ? await persistSiteMetricsToDatabase(store, params.sbToken, {
            newVisitKey,
            newVisitDayKey: todayKey,
            broadcast: shouldBroadcast,
          })
        : store;
    const formatted = formatSiteMetricsResponse(finalStore, params.sbToken);
    if (shouldBroadcast && !(changed || activeCountChanged || shouldSyncHeartbeat)) {
      broadcastRealtimeEvent({
        table: 'app_settings',
        eventType: 'UPDATE',
        id: SITE_METRICS_SUMMARY_DB_ID,
        record: {
          id: SITE_METRICS_SUMMARY_DB_ID,
          ...formatted,
          dailyCounts: finalStore.dailyCounts,
          updatedAt: finalStore.updatedAt || new Date(now).toISOString(),
        },
      });
    }
    return formatted;
  }

  // Hydrate lifetime site views from permanent database immediately at server startup
  void pullSiteMetricsFromDatabase(true);

  app.get('/api/analytics/site-views', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const store = await pullSiteMetricsFromDatabase(forceRefresh, sbToken);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json(formatSiteMetricsResponse(store, sbToken));
  }));

  app.post('/api/analytics/site-views', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const ipHint = (req.headers['x-forwarded-for'] || req.ip || 'anon').toString().split(',')[0].trim();
    const formatted = await recordVisitorHeartbeat({
      sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined,
      tabId: typeof req.body?.tabId === 'string' ? req.body.tabId : undefined,
      ipHint,
      increment: req.body?.increment !== false,
      sbToken,
    });
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json(formatted);
  }));

  app.post('/api/analytics/site-views/leave', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const store = readSiteMetricsStore();
    let rawBody: Record<string, unknown> = {};
    if (req.body && typeof req.body === 'object') {
      rawBody = req.body as Record<string, unknown>;
    } else if (typeof req.body === 'string') {
      try {
        rawBody = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        rawBody = {};
      }
    }
    const safeSessionId = (typeof rawBody.sessionId === 'string' ? rawBody.sessionId.trim().slice(0, 64) : '').replace(/[^a-zA-Z0-9_\-]/g, '');
    const safeTabId = (typeof rawBody.tabId === 'string' ? rawBody.tabId.trim().slice(0, 64) : '').replace(/[^a-zA-Z0-9_\-]/g, '');
    const sessionKey = safeSessionId || safeTabId;
    const tabKey = safeTabId || sessionKey;

    let shouldRemoveVisitor = false;
    if (sessionKey) {
      const tabs = activeTabsByVisitor.get(sessionKey);
      if (tabs) {
        tabs.delete(tabKey);
        if (tabs.size === 0) {
          activeTabsByVisitor.delete(sessionKey);
          shouldRemoveVisitor = true;
        }
      } else {
        shouldRemoveVisitor = true;
      }
    }

    if (shouldRemoveVisitor && sessionKey) {
      const now = Date.now();
      recentlyLeftSessions.set(sessionKey, now);
      if (store.recentSessions[sessionKey]) {
        delete store.recentSessions[sessionKey];
      }
      store.updatedAt = new Date(now).toISOString();
      writeSiteMetricsFileSync(store);
      const formatted = formatSiteMetricsResponse(store, sbToken);
      broadcastRealtimeEvent({
        table: 'app_settings',
        eventType: 'UPDATE',
        id: SITE_METRICS_SUMMARY_DB_ID,
        record: {
          id: SITE_METRICS_SUMMARY_DB_ID,
          ...formatted,
          dailyCounts: store.dailyCounts,
          updatedAt: store.updatedAt,
        },
      });
      void persistSiteMetricsToDatabase(store, sbToken, {
        broadcast: false,
        removeSessionKey: sessionKey,
      }).catch(() => {});
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({ ok: true });
  }));

  // Track real page visits (public, deduplicated per visitor/session, persisted permanently to Supabase)
  app.post('/api/analytics/page-visit', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as { path?: string; label?: string; visitorId?: string; sessionId?: string };
    const rawPath = typeof body.path === 'string' ? body.path.trim() : '/';
    const rawLabel = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : undefined;
    const rawVisitor = typeof body.visitorId === 'string' && body.visitorId.trim()
      ? body.visitorId.trim()
      : typeof body.sessionId === 'string' && body.sessionId.trim()
        ? body.sessionId.trim()
        : '';
    const ipHint = (req.headers['x-forwarded-for'] || req.ip || 'anon').toString().split(',')[0].trim();
    const visitorKey =
      rawVisitor || crypto.createHash('sha256').update(`${ipHint}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 20);
    const entry = await recordPageVisit({
      path: rawPath || '/',
      label: rawLabel,
      visitorId: visitorKey,
      userAccessToken: sbToken,
    });
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({ ok: true, page: entry });
  }));

  // Admin: Most Visited Pages leaderboard (always reads live from Supabase)
  app.get('/api/admin/analytics/top-pages', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can view page analytics.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);
    const rawLimit = Number(req.query.limit || 15);
    const data = await getTopVisitedPages(Number.isFinite(rawLimit) ? rawLimit : 15, sbToken);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({ ok: true, ...data });
  }));

  // Admin: Page visit history is permanently preserved in the database and cannot be reset
  app.post('/api/admin/analytics/reset-page-views', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can access page analytics.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(403).json({
      ok: false,
      error: 'Page visit history is permanently preserved in the database and cannot be reset.',
    });
  }));

  type EngagementBucket = 'song' | 'video' | 'album' | 'podcast' | 'podcast_episode' | 'feed' | 'fb_post';
  interface EngagementEntry {
    plays?: number;
    views?: number;
    downloads?: number;
    likes?: number;
    commentsCount?: number;
    adminPlaysOverride?: boolean;
    adminViewsOverride?: boolean;
    updatedAt?: string;
  }
  type EngagementLedgerCounts = Record<EngagementBucket, Record<string, EngagementEntry>>;
  interface EngagementComment {
    id: string;
    postId: string;
    userId: string;
    userName: string;
    userAvatar?: string;
    content: string;
    parentCommentId?: string;
    replyToUserName?: string;
    createdAt: string;
  }
  interface EngagementLedgerStore {
    counts: EngagementLedgerCounts;
    comments: Record<string, EngagementComment[]>;
    updatedAt: string;
  }

  const ENGAGEMENT_BUCKETS = new Set<string>([
    'song',
    'video',
    'album',
    'podcast',
    'podcast_episode',
    'feed',
    'fb_post',
  ]);
  const ENGAGEMENT_ACTIONS = new Set<string>([
    'play',
    'view',
    'like',
    'unlike',
    'download',
    'comment',
  ]);
  const engagementWriteCooldown = new Map<string, number>();

  function createEmptyEngagementStore(): EngagementLedgerStore {
    return {
      counts: {
        song: {},
        video: {},
        album: {},
        podcast: {},
        podcast_episode: {},
        feed: {},
        fb_post: {},
      },
      comments: {},
      updatedAt: new Date().toISOString(),
    };
  }

  let inMemoryEngagement: EngagementLedgerStore | null = null;

  function readEngagementLedger(): EngagementLedgerStore {
    if (inMemoryEngagement) return inMemoryEngagement;
    try {
      if (fs.existsSync(ENGAGEMENT_LEDGER_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ENGAGEMENT_LEDGER_FILE, 'utf8')) as Partial<EngagementLedgerStore>;
        const empty = createEmptyEngagementStore();
        const counts = empty.counts;
        if (parsed.counts && typeof parsed.counts === 'object') {
          for (const bucket of Object.keys(counts) as EngagementBucket[]) {
            const rawBucket = (parsed.counts as Record<string, unknown>)[bucket];
            if (rawBucket && typeof rawBucket === 'object') {
              counts[bucket] = rawBucket as Record<string, EngagementEntry>;
            }
          }
        }
        inMemoryEngagement = {
          counts,
          comments: parsed.comments && typeof parsed.comments === 'object' ? parsed.comments : {},
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
        return inMemoryEngagement;
      }
    } catch {
      // Fallback to empty store
    }
    inMemoryEngagement = createEmptyEngagementStore();
    return inMemoryEngagement;
  }

  function writeEngagementLedger(store: EngagementLedgerStore): void {
    store.updatedAt = new Date().toISOString();
    inMemoryEngagement = store;
    try {
      ensureDataDir();
      const tmp = `${ENGAGEMENT_LEDGER_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store));
      fs.renameSync(tmp, ENGAGEMENT_LEDGER_FILE);
    } catch {
      // Non-fatal
    }
  }

  app.get('/api/metrics/engagement', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const store = readEngagementLedger();
    res.json({
      ok: true,
      counts: store.counts,
      updatedAt: store.updatedAt,
    });
  });

  app.get('/api/metrics/comments/:postId', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const postId = String(req.params.postId || '').replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 128);
    if (!postId) {
      res.status(400).json({ ok: false, error: 'Invalid post ID.' });
      return;
    }
    const store = readEngagementLedger();
    const bucketKey = req.query.kind === 'fb_post' ? `fb_post:${postId}` : `feed:${postId}`;
    res.json({
      ok: true,
      comments: Array.isArray(store.comments[bucketKey]) ? store.comments[bucketKey] : [],
    });
  });

  app.post('/api/metrics/engagement', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      targetType?: string;
      targetId?: string;
      action?: string;
      baseCount?: number;
      comment?: Partial<EngagementComment>;
    };
    const targetType = String(body.targetType || '').trim();
    const targetId = String(body.targetId || '').replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 128);
    const action = String(body.action || '').trim();
    if (!ENGAGEMENT_BUCKETS.has(targetType) || !targetId || !ENGAGEMENT_ACTIONS.has(action)) {
      res.status(400).json({ ok: false, error: 'Invalid engagement payload.' });
      return;
    }

    // Light anti-spam cooldown for plays/views/downloads per IP+item
    if (action === 'play' || action === 'view' || action === 'download') {
      const ipHint = (req.headers['x-forwarded-for'] || req.ip || 'anon').toString().split(',')[0].trim();
      const coolKey = `${ipHint}:${targetType}:${targetId}:${action}`;
      const lastTs = engagementWriteCooldown.get(coolKey) || 0;
      const minGapMs = action === 'download' ? 5_000 : 15_000;
      if (Date.now() - lastTs < minGapMs) {
        const store = readEngagementLedger();
        const existing = store.counts[targetType as EngagementBucket][targetId] || {};
        res.json({ ok: true, throttled: true, entry: existing });
        return;
      }
      if (engagementWriteCooldown.size > 5000) engagementWriteCooldown.clear();
      engagementWriteCooldown.set(coolKey, Date.now());
    }

    const store = readEngagementLedger();
    const bucket = store.counts[targetType as EngagementBucket];
    const current: EngagementEntry = bucket[targetId] ? { ...bucket[targetId] } : {};
    const baseCount =
      typeof body.baseCount === 'number' && Number.isFinite(body.baseCount) && body.baseCount >= 0
        ? Math.floor(body.baseCount)
        : 0;
    const nowIso = new Date().toISOString();

    let savedComment: EngagementComment | undefined;
    if (action === 'play') {
      current.plays = (current.adminPlaysOverride ? (current.plays || 0) : Math.max(current.plays || 0, baseCount)) + 1;
    } else if (action === 'view') {
      current.views = (current.adminViewsOverride ? (current.views || 0) : Math.max(current.views || 0, baseCount)) + 1;
    } else if (action === 'download') {
      current.downloads = Math.max(current.downloads || 0, baseCount) + 1;
    } else if (action === 'like') {
      current.likes = (current.likes || 0) + 1;
    } else if (action === 'unlike') {
      current.likes = (current.likes || 0) - 1;
    } else if (action === 'comment') {
      const c = body.comment;
      const content = typeof c?.content === 'string' ? c.content.trim().slice(0, 1000) : '';
      if (content) {
        const commentKey = targetType === 'fb_post' ? `fb_post:${targetId}` : `feed:${targetId}`;
        const existingList = Array.isArray(store.comments[commentKey]) ? store.comments[commentKey] : [];
        const id =
          typeof c?.id === 'string' && c.id.trim()
            ? c.id.replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 100)
            : `cmt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        if (!existingList.some((x) => x.id === id)) {
          savedComment = {
            id,
            postId: targetId,
            userId: typeof c?.userId === 'string' ? c.userId.slice(0, 128) : 'guest',
            userName: typeof c?.userName === 'string' && c.userName.trim() ? c.userName.trim().slice(0, 120) : 'Listener',
            ...(typeof c?.userAvatar === 'string' && c.userAvatar.trim()
              ? { userAvatar: c.userAvatar.trim().slice(0, 1024) }
              : {}),
            content,
            ...(typeof c?.parentCommentId === 'string' && c.parentCommentId.trim()
              ? { parentCommentId: c.parentCommentId.trim().slice(0, 100) }
              : {}),
            ...(typeof c?.replyToUserName === 'string' && c.replyToUserName.trim()
              ? { replyToUserName: c.replyToUserName.trim().slice(0, 120) }
              : {}),
            createdAt: nowIso,
          };
          const nextList = [...existingList, savedComment].slice(-150);
          store.comments[commentKey] = nextList;
          const postKeys = Object.keys(store.comments);
          if (postKeys.length > 500) {
            delete store.comments[postKeys[0]];
          }
          current.commentsCount = Math.max(current.commentsCount || 0, baseCount) + 1;
        }
      }
    }

    current.updatedAt = nowIso;
    bucket[targetId] = current;
    writeEngagementLedger(store);
    publicCatalogCache = null;
    broadcastRealtimeEvent({
      table: 'engagement',
      eventType: 'UPDATE',
      id: targetId,
      record: { bucket: targetType, targetId, ...current },
    });

    res.json({
      ok: true,
      entry: current,
      ...(savedComment ? { comment: savedComment } : {}),
    });
  });

  // =========================================================================
  // LOCAL AWARDS ENGINE — NOMINATIONS, PUBLIC NO-LOGIN VOTING & LIPILA
  // =========================================================================

  function parseFirestoreRestValue(val: Record<string, unknown> | undefined): unknown {
    if (!val || typeof val !== 'object') return undefined;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('timestampValue' in val) return val.timestampValue;
    if ('nullValue' in val) return null;
    if ('mapValue' in val && val.mapValue && typeof val.mapValue === 'object') {
      const m = (val.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(m)) out[k] = parseFirestoreRestValue(v);
      return out;
    }
    if ('arrayValue' in val && val.arrayValue && typeof val.arrayValue === 'object') {
      const arr = (val.arrayValue as { values?: Record<string, unknown>[] }).values || [];
      return arr.map((v) => parseFirestoreRestValue(v));
    }
    return undefined;
  }

  function parseFirestoreRestDoc(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): Record<string, unknown> | null {
    if (!doc?.fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = parseFirestoreRestValue(v);
    }
    if (!out.id && doc.name) {
      out.id = doc.name.split('/').pop();
    }
    return out;
  }

  const AWARD_SUPABASE_TABLES = new Set<string>([
    'awards_campaigns',
    'award_categories',
    'award_nominees',
  ]);
  const AWARD_TX_SETTINGS_ID = 'award_vote_txs';
  const awardVoteWriteQueue: Promise<unknown>[] = [];

  const LIPILA_TX_SETTINGS_ID = 'lipila_upload_txs';
  const lipilaTxWriteQueue: Promise<unknown>[] = [];

  function runSerializedLipilaTxOp<T>(fn: () => Promise<T>): Promise<T> {
    const prev = lipilaTxWriteQueue[lipilaTxWriteQueue.length - 1] || Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    lipilaTxWriteQueue.push(next);
    return next.finally(() => {
      const idx = lipilaTxWriteQueue.indexOf(next);
      if (idx !== -1) lipilaTxWriteQueue.splice(idx, 1);
    });
  }

  async function readLipilaTxStoreFromSupabase(
    authToken?: string,
    sbToken?: string
  ): Promise<LipilaLedgerStore> {
    try {
      await hydrateSupabaseSecretConfig(authToken);
      const effectiveToken = sbToken || undefined;
      const readOpts = effectiveToken ? { userAccessToken: effectiveToken } : undefined;
      const [payload, tableRes] = await Promise.all([
        fetchExistingSupabasePayload('app_settings', LIPILA_TX_SETTINGS_ID, readOpts).catch(() => null),
        listLipilaTransactionRowsFromSupabase(2000, readOpts).catch(() => ({ ok: false, rows: [] as Record<string, unknown>[] })),
      ]);
      const rawTxs = payload?.transactions;
      const rawHooks = payload?.webhooks;
      const transactions: Record<string, LipilaLedgerTransaction> =
        rawTxs && typeof rawTxs === 'object' && !Array.isArray(rawTxs)
          ? { ...(rawTxs as Record<string, LipilaLedgerTransaction>) }
          : {};
      for (const row of tableRes.rows || []) {
        const tx = row as unknown as LipilaLedgerTransaction;
        const ref = String(tx.paymentReference || tx.id || '').trim();
        if (!ref) continue;
        const existing = transactions[ref];
        if (!existing) {
          transactions[ref] = tx;
        } else if (existing.status === 'paid' && tx.status !== 'paid') {
          transactions[ref] = existing;
        } else if (tx.status === 'paid' && existing.status !== 'paid') {
          transactions[ref] = tx;
        } else {
          const existingTs = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
          const rowTs = Date.parse(tx.updatedAt || tx.createdAt || '') || 0;
          transactions[ref] = rowTs >= existingTs ? { ...existing, ...tx } : existing;
        }
      }
      return {
        transactions,
        webhooks: Array.isArray(rawHooks) ? [...(rawHooks as LipilaWebhookLog[])] : [],
      };
    } catch {
      return { transactions: {}, webhooks: [] };
    }
  }

  async function saveLipilaTxToSupabase(
    tx?: LipilaLedgerTransaction,
    webhook?: LipilaWebhookLog,
    authToken?: string,
    sbToken?: string
  ): Promise<boolean> {
    if (!tx && !webhook) return true;
    return runSerializedLipilaTxOp(async () => {
      try {
        await hydrateSupabaseSecretConfig(authToken);
        const writeOpts = sbToken ? { userAccessToken: sbToken } : undefined;
        const store = await readLipilaTxStoreFromSupabase(authToken, sbToken);
        if (tx) {
          const existing = store.transactions[tx.paymentReference];
          const sanitizedTx: LipilaLedgerTransaction = { ...tx, gatewayResponse: undefined };
          if (existing && existing.status === 'paid' && sanitizedTx.status !== 'paid') {
            // Never downgrade an already-paid transaction in persistent storage
            store.transactions[tx.paymentReference] = { ...existing, updatedAt: new Date().toISOString() };
          } else {
            store.transactions[tx.paymentReference] = {
              ...(existing || {}),
              ...sanitizedTx,
              workflowStatus: derivePaymentWorkflowStatus(sanitizedTx),
            };
          }
          const entries = Object.entries(store.transactions).sort((a, b) => {
            const ta = Date.parse(a[1]?.updatedAt || a[1]?.createdAt || '') || 0;
            const tb = Date.parse(b[1]?.updatedAt || b[1]?.createdAt || '') || 0;
            return tb - ta;
          });
          const capped: Record<string, LipilaLedgerTransaction> = {};
          for (const [k, v] of entries.slice(0, 500)) capped[k] = v;
          store.transactions = capped;
        }
        if (webhook) {
          if (!store.webhooks.some((w) => w.dedupeKey === webhook.dedupeKey)) {
            const compactHook: LipilaWebhookLog = {
              id: webhook.id,
              dedupeKey: webhook.dedupeKey,
              paymentReference: webhook.paymentReference,
              providerTransactionId: webhook.providerTransactionId,
              eventType: webhook.eventType,
              status: webhook.status,
              verified: webhook.verified,
              payload: undefined,
              receivedAt: webhook.receivedAt,
            };
            store.webhooks.unshift(compactHook);
            if (store.webhooks.length > 300) {
              store.webhooks = store.webhooks.slice(0, 300);
            }
          }
        }
        const res = await pushBatchToSupabase(
          {
            app_settings: [
              {
                id: LIPILA_TX_SETTINGS_ID,
                transactions: store.transactions,
                webhooks: store.webhooks,
                updatedAt: new Date().toISOString(),
              },
            ],
          },
          writeOpts
        );
        return res.ok;
      } catch {
        return false;
      }
    });
  }

  async function mergeLedgerWithSupabase(
    authToken?: string,
    sbToken?: string
  ): Promise<LipilaLedgerStore> {
    const local = readLedger();
    const sb = await readLipilaTxStoreFromSupabase(authToken, sbToken);
    const mergedTxs: Record<string, LipilaLedgerTransaction> = { ...sb.transactions };
    for (const [ref, localTx] of Object.entries(local.transactions)) {
      const sbTx = mergedTxs[ref];
      if (!sbTx) {
        mergedTxs[ref] = localTx;
      } else if (sbTx.status === 'paid' && localTx.status !== 'paid') {
        mergedTxs[ref] = sbTx;
      } else if (localTx.status === 'paid' && sbTx.status !== 'paid') {
        mergedTxs[ref] = localTx;
      } else {
        const localTs = Date.parse(localTx.updatedAt || localTx.createdAt || '') || 0;
        const sbTs = Date.parse(sbTx.updatedAt || sbTx.createdAt || '') || 0;
        mergedTxs[ref] = localTs >= sbTs ? localTx : sbTx;
      }
    }
    const seenHooks = new Set<string>();
    const mergedHooks: LipilaWebhookLog[] = [];
    for (const h of [...local.webhooks, ...sb.webhooks]) {
      const k = h.dedupeKey || h.id;
      if (!k || seenHooks.has(k)) continue;
      seenHooks.add(k);
      mergedHooks.push(h);
    }
    mergedHooks.sort((a, b) => Date.parse(b.receivedAt || '') - Date.parse(a.receivedAt || ''));
    return {
      transactions: mergedTxs,
      webhooks: mergedHooks.slice(0, 300),
    };
  }

  async function verifyUploadAuthTokenWithStore(
    token: unknown,
    expectedUserId: string,
    expectedUploadType: 'song' | 'video',
    opts?: { currentRequiredFeeZmw?: number; authToken?: string; allowContentId?: string }
  ): Promise<{ ok: boolean; error?: string; payload?: UploadAuthTokenPayload; tx?: LipilaLedgerTransaction }> {
    const syncCheck = verifyUploadAuthToken(token, expectedUserId, expectedUploadType, {
      currentRequiredFeeZmw: opts?.currentRequiredFeeZmw,
    });
    if (!syncCheck.ok || !syncCheck.payload) {
      return syncCheck;
    }
    const payload = syncCheck.payload;
    if ((payload.adminFree === true && payload.amount === 0) || (payload.freeUpload === true && payload.amount === 0)) {
      return syncCheck;
    }
    // Check active ledger or Supabase store so failed/consumed receipts are always rejected even across cold starts
    let tx = syncCheck.tx;
    if (!tx) {
      await hydrateSupabaseSecretConfig(opts?.authToken).catch(() => {});
      const sbStore = await readLipilaTxStoreFromSupabase(opts?.authToken).catch(() => ({
        transactions: {} as Record<string, LipilaLedgerTransaction>,
        webhooks: [] as LipilaWebhookLog[],
      }));
      tx = sbStore.transactions[payload.paymentReference];
      if (tx) {
        const ledger = readLedger();
        ledger.transactions[tx.paymentReference] = tx;
        writeLedger(ledger);
      }
    }
    if (tx) {
      if (tx.userId !== expectedUserId) {
        return { ok: false, error: 'Payment receipt belongs to a different account.' };
      }
      if (tx.status !== 'paid' || !tx.verifiedAt) {
        return {
          ok: false,
          error:
            tx.failureReason ||
            `Upload rejected: Lipila payment status is "${tx.status}". Complete payment before publishing.`,
        };
      }
      if (
        tx.consumedByMedia &&
        !tx.mediaProcessingFailed &&
        (!opts?.allowContentId || tx.contentId !== opts.allowContentId)
      ) {
        return { ok: false, error: 'This payment receipt has already been used for a completed upload.' };
      }
      return { ok: true, payload, tx };
    }
    return syncCheck;
  }

  function broadcastPaymentSync(tx: LipilaLedgerTransaction): void {
    broadcastRealtimeEvent({
      table: 'payment_sync',
      eventType: 'UPDATE',
      id: tx.paymentReference,
      record: {
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        uploadId: tx.uploadId,
        uploadType: tx.uploadType,
        userId: tx.userId,
        title: tx.title,
        status: tx.status,
        workflowStatus: derivePaymentWorkflowStatus(tx),
        failureReason: tx.failureReason,
        statusMessage: tx.statusMessage,
        contentId: tx.contentId,
        uploadProgress: tx.uploadProgress,
        consumedByMedia: Boolean(tx.consumedByMedia),
        mediaProcessingFailed: Boolean(tx.mediaProcessingFailed),
        mediaError: tx.mediaError,
        verifiedAt: tx.verifiedAt,
        updatedAt: tx.updatedAt,
      },
    });
  }

  async function readAwardTxStoreFromSupabase(): Promise<Record<string, Record<string, unknown>>> {
    try {
      const payload = await fetchExistingSupabasePayload('app_settings', AWARD_TX_SETTINGS_ID);
      const txs = payload?.txs;
      if (txs && typeof txs === 'object' && !Array.isArray(txs)) {
        return { ...(txs as Record<string, Record<string, unknown>>) };
      }
      return {};
    } catch {
      return {};
    }
  }

  async function readAwardTxFromSupabase(referenceId: string): Promise<Record<string, unknown> | null> {
    if (!referenceId) return null;
    const txs = await readAwardTxStoreFromSupabase();
    return txs[referenceId] || null;
  }

  async function saveAwardTxInSupabase(referenceId: string, tx: Record<string, unknown>): Promise<boolean> {
    if (!referenceId) return false;
    try {
      await hydrateSupabaseSecretConfig();
      const txs = await readAwardTxStoreFromSupabase();
      txs[referenceId] = tx;
      const entries = Object.entries(txs).sort((a, b) => {
        const ta = Date.parse(String(a[1]?.updatedAt || a[1]?.createdAt || '')) || 0;
        const tb = Date.parse(String(b[1]?.updatedAt || b[1]?.createdAt || '')) || 0;
        return tb - ta;
      });
      const capped: Record<string, Record<string, unknown>> = {};
      for (const [k, v] of entries.slice(0, 500)) capped[k] = v;
      const res = await pushBatchToSupabase({
        app_settings: [{ id: AWARD_TX_SETTINGS_ID, txs: capped, updatedAt: new Date().toISOString() }],
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function runSerializedAwardVoteOp<T>(fn: () => Promise<T>): Promise<T> {
    const prev = awardVoteWriteQueue[awardVoteWriteQueue.length - 1] || Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    awardVoteWriteQueue.push(next);
    try {
      return await next;
    } finally {
      const idx = awardVoteWriteQueue.indexOf(next);
      if (idx !== -1) awardVoteWriteQueue.splice(idx, 1);
    }
  }

  async function incrementAwardVotesInSupabase(params: {
    campaignId: string;
    categoryId: string;
    nomineeId: string;
    voteQuantity: number;
    amountZmw: number;
    paymentReference: string;
    nowIso: string;
    authToken?: string;
    txRecord?: Record<string, unknown>;
  }): Promise<{ ok: boolean; alreadyFulfilled?: boolean; nextVoteCount?: number; error?: string }> {
    return runSerializedAwardVoteOp(async () => {
      await hydrateSupabaseSecretConfig(params.authToken);
      const txs = await readAwardTxStoreFromSupabase();
      const existingTx = txs[params.paymentReference];
      if (existingTx && existingTx.status === 'paid' && existingTx.fulfilled === true) {
        const freshNom = await fetchExistingSupabasePayload('award_nominees', params.nomineeId).catch(() => null);
        return {
          ok: true,
          alreadyFulfilled: true,
          nextVoteCount: freshNom ? Math.max(0, Number(freshNom.voteCount || 0)) : undefined,
        };
      }

      const [nomPayload, catPayload, campPayload] = await Promise.all([
        fetchExistingSupabasePayload('award_nominees', params.nomineeId).catch(() => null),
        fetchExistingSupabasePayload('award_categories', params.categoryId).catch(() => null),
        fetchExistingSupabasePayload('awards_campaigns', params.campaignId).catch(() => null),
      ]);

      if (!nomPayload) {
        return { ok: false, error: 'Nominee record not found in Supabase.' };
      }

      const qty = Math.max(1, Math.round(Number(params.voteQuantity || 1)));
      const amountZmw = Math.max(0, Number(params.amountZmw || 0));
      const nextVoteCount = Math.max(0, Number(nomPayload.voteCount || 0) + qty);

      const updatedNominee: Record<string, unknown> = {
        ...nomPayload,
        id: params.nomineeId,
        voteCount: nextVoteCount,
        updatedAt: params.nowIso,
      };
      const batch: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {
        award_nominees: [updatedNominee],
      };

      if (catPayload) {
        batch.award_categories = [
          {
            ...catPayload,
            id: params.categoryId,
            totalVotes: Math.max(0, Number(catPayload.totalVotes || 0) + qty),
            updatedAt: params.nowIso,
          },
        ];
      }

      if (campPayload) {
        batch.awards_campaigns = [
          {
            ...campPayload,
            id: params.campaignId,
            totalVotes: Math.max(0, Number(campPayload.totalVotes || 0) + qty),
            ...(amountZmw > 0
              ? {
                  votingRevenueZmw: Math.round((Number(campPayload.votingRevenueZmw || 0) + amountZmw) * 100) / 100,
                  totalRevenueZmw: Math.round((Number(campPayload.totalRevenueZmw || 0) + amountZmw) * 100) / 100,
                }
              : {}),
            updatedAt: params.nowIso,
          },
        ];
      }

      const mergedTx: Record<string, unknown> = {
        ...(existingTx || {}),
        ...(params.txRecord || {}),
        id: params.paymentReference,
        paymentReference: params.paymentReference,
        campaignId: params.campaignId,
        categoryId: params.categoryId,
        nomineeId: params.nomineeId,
        voteQuantity: qty,
        amount: amountZmw,
        status: 'paid',
        fulfilled: true,
        verifiedAt: params.nowIso,
        updatedAt: params.nowIso,
      };
      txs[params.paymentReference] = mergedTx;
      const entries = Object.entries(txs).sort((a, b) => {
        const ta = Date.parse(String(a[1]?.updatedAt || a[1]?.createdAt || '')) || 0;
        const tb = Date.parse(String(b[1]?.updatedAt || b[1]?.createdAt || '')) || 0;
        return tb - ta;
      });
      const capped: Record<string, Record<string, unknown>> = {};
      for (const [k, v] of entries.slice(0, 500)) capped[k] = v;
      batch.app_settings = [{ id: AWARD_TX_SETTINGS_ID, txs: capped, updatedAt: params.nowIso }];

      const writeRes = await pushBatchToSupabase(batch);
      if (!writeRes.ok) {
        return { ok: false, error: writeRes.error || 'Failed to save vote in Supabase.' };
      }

      publicCatalogCache = null;
      const publicBatch = { ...batch };
      delete publicBatch.app_settings;
      broadcastBatchMutation(publicBatch, 'UPDATE');
      return { ok: true, alreadyFulfilled: false, nextVoteCount };
    });
  }

  async function readAwardDoc(collectionName: string, docId: string): Promise<Record<string, unknown> | null> {
    if (!docId) return null;
    if (AWARD_SUPABASE_TABLES.has(collectionName)) {
      const sbRow = await fetchExistingSupabasePayload(collectionName as SupabaseTableName, docId).catch(() => null);
      if (sbRow) return { ...sbRow, id: sbRow.id || docId };
    } else if (collectionName === 'award_settings') {
      const sbSettings = await fetchExistingSupabasePayload('app_settings', 'award_settings').catch(() => null);
      if (sbSettings) return sbSettings;
    } else if (collectionName === 'award_transactions') {
      const sbTx = await readAwardTxFromSupabase(docId).catch(() => null);
      if (sbTx) return sbTx;
    }
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        const snap = await adminDb.collection(collectionName).doc(docId).get();
        if (snap.exists) {
          const data = snap.data() || {};
          return { ...data, id: data.id || snap.id };
        }
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!firebaseProjectId || !firestoreDatabaseId) {
      return collectionName === 'award_nominees' ? getLedgerNomineeById(docId) : null;
    }
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4_000) });
      if (!res.ok) return collectionName === 'award_nominees' ? getLedgerNomineeById(docId) : null;
      const doc = (await res.json()) as { name?: string; fields?: Record<string, Record<string, unknown>> };
      return parseFirestoreRestDoc(doc) || (collectionName === 'award_nominees' ? getLedgerNomineeById(docId) : null);
    } catch {
      if (collectionName === 'award_nominees') {
        return getLedgerNomineeById(docId);
      }
      return null;
    }
  }

  async function listAwardCollection(
    collectionName: string,
    maxRows = 300,
    authToken?: string
  ): Promise<Record<string, unknown>[]> {
    if (AWARD_SUPABASE_TABLES.has(collectionName)) {
      const sbRows = await listSupabaseRows(collectionName as SupabaseTableName, maxRows).catch(() => []);
      if (sbRows.length > 0) return sbRows;
    } else if (collectionName === 'award_transactions' || collectionName === 'award_votes') {
      const sbTxs = await readAwardTxStoreFromSupabase().catch(() => ({}));
      const list = Object.values(sbTxs).filter((row) =>
        collectionName === 'award_votes' ? row.status === 'paid' && row.fulfilled === true : true
      );
      if (list.length > 0) return list.slice(0, maxRows);
    }
    const adminDb = getAdminFirestore();
    if (adminDb) {
      try {
        const snap = await adminDb.collection(collectionName).limit(maxRows).get();
        return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!firebaseProjectId || !firestoreDatabaseId) return [];
    if (!authToken) {
      const filteredPublic = await queryPublicFirestoreCollectionRest(collectionName, maxRows);
      if (filteredPublic !== null) {
        return filteredPublic;
      }
    }
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}?pageSize=${Math.min(maxRows, 300)}`;
      const res = await fetch(url, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }> };
      return (data.documents || [])
        .map((d) => parseFirestoreRestDoc(d))
        .filter((d): d is Record<string, unknown> => Boolean(d));
    } catch {
      return [];
    }
  }

  function formatMaskedPhone(phone: string): string {
    const clean = phone.trim();
    if (clean.length <= 4) return clean || 'N/A';
    return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
  }

  function serializeTimestampMaybe(val: unknown): string {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (val instanceof Timestamp) return val.toDate().toISOString();
    if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
      return (val as { toDate: () => Date }).toDate().toISOString();
    }
    return '';
  }

  function isCampaignWindowOpen(campaign: Record<string, unknown>): { ok: boolean; reason?: string } {
    if (campaign.status !== 'active') {
      return {
        ok: false,
        reason:
          campaign.status === 'paused'
            ? 'This awards campaign is currently paused by administration.'
            : campaign.status === 'closed'
            ? 'Voting and nominations for this awards campaign have closed.'
            : 'This awards campaign is not active yet.',
      };
    }
    const nowMs = Date.now();
    const startMs = typeof campaign.startDate === 'string' && campaign.startDate ? Date.parse(campaign.startDate) : NaN;
    const endMs = typeof campaign.endDate === 'string' && campaign.endDate ? Date.parse(campaign.endDate) : NaN;
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { ok: false, reason: 'This awards campaign has not opened yet.' };
    }
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return { ok: false, reason: 'This awards campaign closing date has passed.' };
    }
    return { ok: true };
  }

  async function verifyAndFulfillNomineeRegistration(referenceId: string): Promise<{
    ok: boolean;
    status: LipilaPaymentStatus;
    verified: boolean;
    approved: boolean;
    nomineeId?: string;
    receipt?: Record<string, unknown>;
    message: string;
  }> {
    const adminDb = getAdminFirestore();
    let regData: Record<string, unknown> | null = null;
    let useLedgerFallback = false;

    if (adminDb) {
      try {
        const regRef = adminDb.collection('award_registrations').doc(referenceId);
        const regSnap = await regRef.get();
        if (regSnap.exists) {
          regData = regSnap.data() as Record<string, unknown>;
        }
      } catch (err) {
        recordAdminSdkFailure(err);
        if (!isPermissionDeniedError(err)) {
          throw err;
        }
        useLedgerFallback = true;
      }
    } else {
      useLedgerFallback = true;
    }

    if (!regData) {
      const ledgerReg = getLedgerRegistration(referenceId);
      if (ledgerReg) {
        regData = ledgerReg as unknown as Record<string, unknown>;
        useLedgerFallback = true;
      }
    }

    if (!regData) {
      return {
        ok: false,
        status: 'failed',
        verified: false,
        approved: false,
        message: 'Nominee registration reference not found.',
      };
    }

    const regRef = adminDb && !useLedgerFallback ? adminDb.collection('award_registrations').doc(referenceId) : null;
    const amountZmw = Number(regData.amount || 0);
    const existingReceipt = {
      paymentReference: referenceId,
      kind: 'nomination',
      campaignId: regData.campaignId,
      campaignTitle: regData.campaignTitle || 'Zedvevo Local Awards',
      categoryId: regData.categoryId,
      categoryName: regData.categoryName || 'Award Category',
      nomineeId: regData.nomineeId,
      nomineeName: regData.fullName || 'Nominee',
      amount: amountZmw,
      currency: String(regData.currency || 'ZMW'),
      paymentMethod: regData.paymentMethod || (amountZmw === 0 ? 'Free Nomination' : 'Mobile Money'),
      maskedPhone: formatMaskedPhone(String(regData.phoneNumber || '')),
      providerTransactionId: regData.providerTransactionId || '',
      status: regData.paymentStatus === 'paid' || regData.paymentStatus === 'free' ? 'paid' : regData.paymentStatus,
      verifiedAt: serializeTimestampMaybe(regData.verifiedAt) || serializeTimestampMaybe(regData.updatedAt),
    };

    if ((regData.paymentStatus === 'paid' || regData.paymentStatus === 'free') && regData.status === 'approved' && regData.fulfilled === true) {
      return {
        ok: true,
        status: 'paid',
        verified: true,
        approved: true,
        nomineeId: String(regData.nomineeId || ''),
        receipt: existingReceipt,
        message: 'Nomination approved and published.',
      };
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.apiKey) {
      return {
        ok: false,
        status: 'pending',
        verified: false,
        approved: false,
        message: 'Lipila API credentials are not configured on the server.',
      };
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, amountZmw);
    const nowIso = new Date().toISOString();
    if (!gw.ok) {
      return {
        ok: true,
        status: 'pending',
        verified: false,
        approved: false,
        message: gw.message || 'Waiting for Lipila Mobile Money confirmation.',
      };
    }

    if (gw.status !== 'paid') {
      if (useLedgerFallback || !regRef || !adminDb) {
        updateLedgerRegistrationStatus(referenceId, gw.status, gw.providerTransactionId || '', gw.message);
      } else {
        await Promise.all([
          regRef.set(
            {
              paymentStatus: gw.status,
              providerTransactionId: gw.providerTransactionId || regData.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
          adminDb.collection('award_payments').doc(referenceId).set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
          adminDb.collection('award_transactions').doc(referenceId).set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
          adminDb.collection('lipila_transactions').doc(referenceId).set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
        ]);
      }
      return {
        ok: true,
        status: gw.status,
        verified: false,
        approved: false,
        message: gw.message,
      };
    }

    if (gw.currency !== 'ZMW' || gw.amount < amountZmw || !gw.providerTransactionId) {
      const mismatchMsg = 'Payment verification failed: currency or amount mismatch from Lipila gateway.';
      if (useLedgerFallback || !regRef) {
        updateLedgerRegistrationStatus(referenceId, 'failed', gw.providerTransactionId || '', mismatchMsg);
      } else {
        await regRef.set({ paymentStatus: 'failed', statusMessage: mismatchMsg, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      return {
        ok: false,
        status: 'failed',
        verified: false,
        approved: false,
        message: mismatchMsg,
      };
    }

    // Atomic idempotent approval + nominee publication
    const nomineeId = String(regData.nomineeId || `nom_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
    if (useLedgerFallback || !regRef || !adminDb) {
      fulfillNominationInLedger(referenceId, gw.providerTransactionId, nowIso);
      return {
        ok: true,
        status: 'paid',
        verified: true,
        approved: true,
        nomineeId,
        receipt: {
          ...existingReceipt,
          nomineeId,
          providerTransactionId: gw.providerTransactionId,
          status: 'paid',
          verifiedAt: nowIso,
        },
        message: 'Payment verified! Your nomination is live in its registered category.',
      };
    }
    await adminDb.runTransaction(async (txn) => {
      const freshReg = await txn.get(regRef);
      const freshData = freshReg.data() as Record<string, unknown> | undefined;
      if (freshData?.fulfilled === true && freshData?.status === 'approved') return;

      const nomineeRef = adminDb.collection('award_nominees').doc(nomineeId);
      const campaignRef = adminDb.collection('awards_campaigns').doc(String(regData.campaignId));
      const categoryRef = adminDb.collection('award_categories').doc(String(regData.categoryId));

      txn.set(
        nomineeRef,
        {
          id: nomineeId,
          campaignId: String(regData.campaignId),
          categoryId: String(regData.categoryId),
          name: String(regData.fullName || ''),
          bio: String(regData.bio || ''),
          photoUrl: String(regData.photoUrl || ''),
          promoImageUrl: String(regData.promoImageUrl || ''),
          location: String(regData.location || ''),
          phoneNumber: String(regData.phoneNumber || ''),
          email: String(regData.email || ''),
          socialLinks: regData.socialLinks && typeof regData.socialLinks === 'object' ? regData.socialLinks : {},
          status: 'approved',
          paymentStatus: 'paid',
          registrationReference: referenceId,
          amountPaidZmw: amountZmw,
          voteCount: 0,
          isWinner: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        regRef,
        {
          nomineeId,
          status: 'approved',
          paymentStatus: 'paid',
          fulfilled: true,
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Payment verified and nominee automatically approved.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        adminDb.collection('award_payments').doc(referenceId),
        {
          status: 'paid',
          fulfilled: true,
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Nomination fee confirmed by Lipila.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        adminDb.collection('award_transactions').doc(referenceId),
        {
          status: 'paid',
          fulfilled: true,
          nomineeId,
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Nomination fee verified & published.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        adminDb.collection('lipila_transactions').doc(referenceId),
        {
          status: 'paid',
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Nomination fee confirmed.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        campaignRef,
        {
          totalNominees: FieldValue.increment(1),
          nominationRevenueZmw: FieldValue.increment(amountZmw),
          totalRevenueZmw: FieldValue.increment(amountZmw),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        categoryRef,
        {
          nomineeCount: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return {
      ok: true,
      status: 'paid',
      verified: true,
      approved: true,
      nomineeId,
      receipt: {
        ...existingReceipt,
        nomineeId,
        providerTransactionId: gw.providerTransactionId,
        status: 'paid',
        verifiedAt: nowIso,
      },
      message: 'Payment verified! Your nomination has been approved and published.',
    };
  }

  async function verifyAndFulfillPublicVote(referenceId: string): Promise<{
    ok: boolean;
    status: LipilaPaymentStatus;
    verified: boolean;
    receipt?: Record<string, unknown>;
    message: string;
  }> {
    await hydrateSupabaseSecretConfig();
    const adminDb = getAdminFirestore();
    let txData: Record<string, unknown> | null = null;
    let useLedgerFallback = false;

    const sbTx = await readAwardTxFromSupabase(referenceId).catch(() => null);
    if (sbTx) {
      txData = sbTx;
      useLedgerFallback = true;
    }

    if (!txData && adminDb) {
      try {
        const txRef = adminDb.collection('award_transactions').doc(referenceId);
        const txSnap = await txRef.get();
        if (txSnap.exists) {
          txData = txSnap.data() as Record<string, unknown>;
        }
      } catch (err) {
        recordAdminSdkFailure(err);
        if (!isPermissionDeniedError(err)) {
          throw err;
        }
        useLedgerFallback = true;
      }
    } else if (!txData) {
      useLedgerFallback = true;
    }

    if (!txData) {
      const ledgerTx = getLedgerTransaction(referenceId);
      if (ledgerTx) {
        txData = ledgerTx as unknown as Record<string, unknown>;
        useLedgerFallback = true;
      }
    }

    if (!txData) {
      return {
        ok: false,
        status: 'failed',
        verified: false,
        message: 'Vote transaction reference not found.',
      };
    }
    const txRef = adminDb && !useLedgerFallback ? adminDb.collection('award_transactions').doc(referenceId) : null;
    const amountZmw = Number(txData.amount || 0);
    const voteQuantity = Math.max(1, Math.round(Number(txData.voteQuantity || 1)));
    const receiptBase = {
      paymentReference: referenceId,
      kind: 'vote',
      campaignId: txData.campaignId,
      campaignTitle: txData.campaignTitle || 'Zedvevo Local Awards',
      categoryId: txData.categoryId,
      categoryName: txData.categoryName || 'Award Category',
      nomineeId: txData.nomineeId,
      nomineeName: txData.nomineeName || 'Nominee',
      voteQuantity,
      amount: amountZmw,
      currency: String(txData.currency || 'ZMW'),
      paymentMethod: txData.paymentMethod || 'Mobile Money',
      maskedPhone: formatMaskedPhone(String(txData.phoneNumber || '')),
      providerTransactionId: txData.providerTransactionId || '',
      status: txData.status,
      verifiedAt: String(txData.verifiedAt || ''),
    };

    if (txData.status === 'paid' && txData.fulfilled === true) {
      return {
        ok: true,
        status: 'paid',
        verified: true,
        receipt: { ...receiptBase, status: 'paid' },
        message: `${voteQuantity} vote${voteQuantity > 1 ? 's' : ''} confirmed and counted.`,
      };
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.apiKey) {
      return {
        ok: false,
        status: 'pending',
        verified: false,
        message: 'Lipila API credentials are not configured on the server.',
      };
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, amountZmw);
    const nowIso = new Date().toISOString();
    if (!gw.ok) {
      return {
        ok: true,
        status: 'pending',
        verified: false,
        message: gw.message || 'Waiting for Mobile Money confirmation from Lipila.',
      };
    }

    if (gw.status !== 'paid') {
      if (useLedgerFallback || !txRef || !adminDb) {
        updateLedgerTransactionStatus(referenceId, gw.status, gw.providerTransactionId || '', gw.message);
      } else {
        await Promise.all([
          txRef.set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || txData.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
          adminDb.collection('award_payments').doc(referenceId).set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
          adminDb.collection('lipila_transactions').doc(referenceId).set(
            {
              status: gw.status,
              providerTransactionId: gw.providerTransactionId || '',
              statusMessage: gw.message,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          ),
        ]);
      }
      return { ok: true, status: gw.status, verified: false, message: gw.message };
    }

    if (gw.currency !== 'ZMW' || gw.amount < amountZmw || !gw.providerTransactionId) {
      const mismatchMsg = 'Payment verification rejected: amount or currency mismatch from Lipila gateway.';
      if (useLedgerFallback || !txRef) {
        updateLedgerTransactionStatus(referenceId, 'failed', gw.providerTransactionId || '', mismatchMsg);
      } else {
        await txRef.set({ status: 'failed', statusMessage: mismatchMsg, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      return { ok: false, status: 'failed', verified: false, message: mismatchMsg };
    }

    // Atomic idempotent vote credit — always persist durably to Supabase first
    const sbVoteRes = await incrementAwardVotesInSupabase({
      campaignId: String(txData.campaignId || ''),
      categoryId: String(txData.categoryId || ''),
      nomineeId: String(txData.nomineeId || ''),
      voteQuantity,
      amountZmw,
      paymentReference: referenceId,
      nowIso,
      txRecord: {
        ...txData,
        kind: 'vote',
        providerTransactionId: gw.providerTransactionId,
        maskedPhone: formatMaskedPhone(String(txData.phoneNumber || '')),
        statusMessage: `${voteQuantity} votes confirmed and recorded.`,
      },
    });
    if (sbVoteRes.ok) {
      fulfillVoteInLedger(referenceId, gw.providerTransactionId, formatMaskedPhone(String(txData.phoneNumber || '')), nowIso);
      markLedgerVoteSynced(referenceId);
      return {
        ok: true,
        status: 'paid',
        verified: true,
        receipt: {
          ...receiptBase,
          providerTransactionId: gw.providerTransactionId,
          status: 'paid',
          verifiedAt: nowIso,
        },
        message: `Thank you! ${voteQuantity} vote${voteQuantity > 1 ? 's' : ''} counted for ${String(txData.nomineeName || 'nominee')}.`,
      };
    }

    if (useLedgerFallback || !txRef || !adminDb) {
      return {
        ok: false,
        status: 'pending',
        verified: false,
        message: sbVoteRes.error || 'Payment verified, retrying vote save. Please tap "Check Status Now".',
      };
    }
    await adminDb.runTransaction(async (txn) => {
      const freshTx = await txn.get(txRef);
      const freshData = freshTx.data() as Record<string, unknown> | undefined;
      if (freshData?.fulfilled === true) return;

      const nomineeRef = adminDb.collection('award_nominees').doc(String(txData.nomineeId));
      const categoryRef = adminDb.collection('award_categories').doc(String(txData.categoryId));
      const campaignRef = adminDb.collection('awards_campaigns').doc(String(txData.campaignId));
      const voteRef = adminDb.collection('award_votes').doc(referenceId);

      txn.set(voteRef, {
        id: referenceId,
        paymentReference: referenceId,
        providerTransactionId: gw.providerTransactionId,
        campaignId: String(txData.campaignId),
        campaignTitle: String(txData.campaignTitle || ''),
        categoryId: String(txData.categoryId),
        categoryName: String(txData.categoryName || ''),
        nomineeId: String(txData.nomineeId),
        nomineeName: String(txData.nomineeName || ''),
        voteQuantity,
        unitPriceZmw: Number(txData.unitPriceZmw || 0),
        amountPaidZmw: amountZmw,
        currency: 'ZMW',
        paymentMethod: String(txData.paymentMethod || 'Mobile Money'),
        maskedPhone: formatMaskedPhone(String(txData.phoneNumber || '')),
        status: 'confirmed',
        verifiedAt: nowIso,
        createdAt: FieldValue.serverTimestamp(),
      });

      txn.set(
        txRef,
        {
          status: 'paid',
          fulfilled: true,
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: `${voteQuantity} votes confirmed and recorded.`,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        adminDb.collection('award_payments').doc(referenceId),
        {
          status: 'paid',
          fulfilled: true,
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Vote payment confirmed by Lipila.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        adminDb.collection('lipila_transactions').doc(referenceId),
        {
          status: 'paid',
          providerTransactionId: gw.providerTransactionId,
          verifiedAt: nowIso,
          statusMessage: 'Vote payment confirmed.',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        nomineeRef,
        {
          voteCount: FieldValue.increment(voteQuantity),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        categoryRef,
        {
          totalVotes: FieldValue.increment(voteQuantity),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      txn.set(
        campaignRef,
        {
          totalVotes: FieldValue.increment(voteQuantity),
          votingRevenueZmw: FieldValue.increment(amountZmw),
          totalRevenueZmw: FieldValue.increment(amountZmw),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    return {
      ok: true,
      status: 'paid',
      verified: true,
      receipt: {
        ...receiptBase,
        providerTransactionId: gw.providerTransactionId,
        status: 'paid',
        verifiedAt: nowIso,
      },
      message: `Thank you! ${voteQuantity} vote${voteQuantity > 1 ? 's' : ''} recorded for ${String(txData.nomineeName || 'nominee')}.`,
    };
  }

  const awardPhotoUpload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const info = resolveAllowedUploadType(file.mimetype, file.originalname);
      if (!info || info.category !== 'image' || info.ext === '.svg' || info.ext === '.ico') {
        cb(new Error('Only JPG, PNG, or WEBP portrait images up to 5MB are allowed.'));
        return;
      }
      cb(null, true);
    },
  });

  app.post('/api/awards/upload-photo', awardsNominationRateLimiter, (req: AuthenticatedRequest, res: Response) => {
    awardPhotoUpload.single('file')(req, res, async (err: unknown) => {
      try {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Image upload rejected.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'Please select an image file (JPG, PNG, or WEBP).' });
          return;
        }
        await extractOptionalAuth(req);
        const resolvedPath = path.resolve(UPLOADS_DIR, req.file.filename);
        if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        const info = resolveAllowedUploadType(req.file.mimetype, req.file.originalname);
        const canonicalMime = info?.mime || req.file.mimetype || 'image/jpeg';
        const persisted = await persistUploadToMediaStore({
          filename: req.file.filename,
          filePath: resolvedPath,
          mimeType: canonicalMime,
          uploadedBy: req.uid || 'awards_nominee',
          authToken: req.authToken,
        });
        res.json({
          url: `/uploads/${req.file.filename}`,
          filename: req.file.filename,
          mimeType: canonicalMime,
          size: req.file.size,
          persisted,
        });
      } catch (photoErr) {
        console.error('[awards-upload-photo-error]', photoErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to store nominee portrait image.' });
        }
      }
    });
  });

  app.get('/api/awards/public', safeAsync(async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    await hydrateSupabaseSecretConfig();
    const [campaigns, categories, nominees, settings] = await Promise.all([
      listAwardCollection('awards_campaigns', 50),
      listAwardCollection('award_categories', 200),
      listAwardCollection('award_nominees', 400),
      readAwardDoc('award_settings', 'global'),
    ]);
    const voteCredits = getLedgerUnsyncedVoteCredits();
    const nomCounts = getLedgerUnsyncedNomineeCounts();
    const ledgerNominees = getPublicLedgerNominees();

    const publicCampaigns = campaigns
      .filter((c) => c.status !== 'draft')
      .map((c) => {
        const id = String(c.id || '');
        return {
          ...c,
          totalVotes: Number(c.totalVotes || 0) + (voteCredits.byCampaign[id] || 0),
          totalNominees: Number(c.totalNominees || 0) + (nomCounts.byCampaign[id] || 0),
        };
      });

    const publicCategories = categories.map((cat) => {
      const id = String(cat.id || '');
      return {
        ...cat,
        totalVotes: Number(cat.totalVotes || 0) + (voteCredits.byCategory[id] || 0),
        nomineeCount: Number(cat.nomineeCount || 0) + (nomCounts.byCategory[id] || 0),
      };
    });

    const mergedById = new Map<string, Record<string, unknown>>();
    for (const n of nominees) {
      if (n.status !== 'approved') continue;
      const id = String(n.id || '');
      const bonus = voteCredits.byNominee[id] || 0;
      mergedById.set(id, {
        ...n,
        ledgerBonusVotes: bonus,
        voteCount: Number(n.voteCount || 0) + bonus,
      });
    }
    for (const ln of ledgerNominees) {
      const id = String(ln.id || '');
      if (!mergedById.has(id)) {
        mergedById.set(id, ln);
      }
    }

    res.json({
      campaigns: publicCampaigns,
      categories: publicCategories,
      nominees: Array.from(mergedById.values()),
      settings: settings || { defaultNominationFeeZmw: 20, defaultVotePriceZmw: 5, currency: 'ZMW' },
    });
  }));

  app.post('/api/awards/nominees/register', awardsNominationRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const campaignId = String(body.campaignId || '').trim();
    const categoryId = String(body.categoryId || '').trim();
    const fullName = String(body.fullName || '').trim().slice(0, 120);
    const phoneRaw = String(body.phoneNumber || '').trim();
    const email = String(body.email || '').trim().slice(0, 254);
    const bio = String(body.bio || '').trim().slice(0, 1200);
    const photoUrl = String(body.photoUrl || '').trim().slice(0, 2048);
    const promoImageUrl = String(body.promoImageUrl || '').trim().slice(0, 2048);
    const location = String(body.location || '').trim().slice(0, 120);
    const paymentMethod = body.paymentMethod as MobileMoneyMethod;
    const rawSocials = body.socialLinks && typeof body.socialLinks === 'object' ? (body.socialLinks as Record<string, unknown>) : {};
    const socialLinks: Record<string, string> = {};
    for (const k of ['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'website']) {
      if (typeof rawSocials[k] === 'string' && rawSocials[k].trim()) {
        socialLinks[k] = rawSocials[k].trim().slice(0, 300);
      }
    }

    if (!campaignId || !categoryId) {
      res.status(400).json({ error: 'Please select an awards campaign and category.' });
      return;
    }
    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name or stage name is required (at least 2 characters).' });
      return;
    }
    if (!location) {
      res.status(400).json({ error: 'City or province location is required.' });
      return;
    }

    const [campaign, category] = await Promise.all([
      readAwardDoc('awards_campaigns', campaignId),
      readAwardDoc('award_categories', categoryId),
    ]);
    if (!campaign) {
      res.status(404).json({ error: 'Selected awards campaign could not be found.' });
      return;
    }
    if (!category || String(category.campaignId || '') !== campaignId) {
      res.status(404).json({ error: 'Selected award category does not belong to this campaign.' });
      return;
    }
    const windowCheck = isCampaignWindowOpen(campaign);
    if (!windowCheck.ok) {
      res.status(400).json({ error: windowCheck.reason || 'Campaign is not accepting nominations right now.' });
      return;
    }
    if (campaign.registrationEnabled === false) {
      res.status(400).json({ error: 'Nominee self-registration is currently disabled for this campaign.' });
      return;
    }

    // Authoritative server-side fee calculation (client price inputs are ignored)
    const isAdminReq = isVerifiedAdminRequest(req);
    const isFree =
      isAdminReq ||
      campaign.freeNominations === true ||
      category.freeNomination === true;
    const rawCatFee = typeof category.nominationFeeZmw === 'number' ? category.nominationFeeZmw : undefined;
    const rawCampFee = typeof campaign.nominationFeeZmw === 'number' ? campaign.nominationFeeZmw : 20;
    const authoritativeFee = isFree ? 0 : Math.max(0, Number(rawCatFee ?? rawCampFee));

    const adminDb = getAdminFirestore();
    const isAdminFreeFallback = isAdminReq && Boolean(req.authToken);

    const paymentReference = `ZED-NOM-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nomineeId = `nom_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();

    if (authoritativeFee === 0) {
      const cleanPhone = normalizeZambianMobile(phoneRaw) || phoneRaw.slice(0, 30) || (isAdminReq ? 'Admin' : '');
      if (!isAdminReq && (!cleanPhone || cleanPhone.length < 7)) {
        res.status(400).json({ error: 'A valid contact phone number is required.' });
        return;
      }
      const freeMethodLabel = isAdminReq ? 'Admin Free Access' : 'Free Nomination';
      const freeStatusMsg = isAdminReq
        ? 'Admin nomination published immediately at no cost.'
        : 'Free nomination approved automatically.';

      let wroteDurably = false;
      if (adminDb) {
        try {
          await adminDb.runTransaction(async (txn) => {
            txn.set(adminDb.collection('award_nominees').doc(nomineeId), {
              id: nomineeId,
              campaignId,
              categoryId,
              name: fullName,
              bio,
              photoUrl,
              promoImageUrl,
              location,
              phoneNumber: cleanPhone,
              email,
              socialLinks,
              status: 'approved',
              paymentStatus: 'free',
              registrationReference: paymentReference,
              amountPaidZmw: 0,
              voteCount: 0,
              isWinner: false,
              submittedByUid: req.uid || '',
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            txn.set(adminDb.collection('award_registrations').doc(paymentReference), {
              id: paymentReference,
              paymentReference,
              nomineeId,
              campaignId,
              campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
              categoryId,
              categoryName: String(category.name || 'Category'),
              fullName,
              phoneNumber: cleanPhone,
              email,
              bio,
              photoUrl,
              promoImageUrl,
              location,
              socialLinks,
              amount: 0,
              currency: 'ZMW',
              paymentMethod: freeMethodLabel,
              status: 'approved',
              paymentStatus: 'free',
              fulfilled: true,
              verifiedAt: nowIso,
              submittedByUid: req.uid || '',
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            txn.set(adminDb.collection('award_transactions').doc(paymentReference), {
              id: paymentReference,
              paymentReference,
              kind: 'nomination',
              campaignId,
              campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
              categoryId,
              categoryName: String(category.name || 'Category'),
              nomineeId,
              nomineeName: fullName,
              amount: 0,
              currency: 'ZMW',
              paymentMethod: freeMethodLabel,
              phoneNumber: cleanPhone,
              status: 'paid',
              fulfilled: true,
              verifiedAt: nowIso,
              statusMessage: freeStatusMsg,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            txn.set(
              adminDb.collection('awards_campaigns').doc(campaignId),
              {
                totalNominees: FieldValue.increment(1),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );

            txn.set(
              adminDb.collection('award_categories').doc(categoryId),
              {
                nomineeCount: FieldValue.increment(1),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          });
          wroteDurably = true;
        } catch (err) {
          recordAdminSdkFailure(err);
          if (!isPermissionDeniedError(err) && !isAdminFreeFallback) {
            throw err;
          }
        }
      }

      if (!wroteDurably && isAdminFreeFallback && firebaseProjectId && firestoreDatabaseId) {
        const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
        const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
        const restRes = await fetch(commitUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${req.authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            writes: [
              {
                update: {
                  name: `${dbPath}/award_nominees/${nomineeId}`,
                  fields: {
                    id: { stringValue: nomineeId },
                    campaignId: { stringValue: campaignId },
                    categoryId: { stringValue: categoryId },
                    name: { stringValue: fullName },
                    bio: { stringValue: bio },
                    photoUrl: { stringValue: photoUrl },
                    promoImageUrl: { stringValue: promoImageUrl },
                    location: { stringValue: location },
                    phoneNumber: { stringValue: cleanPhone },
                    email: { stringValue: email },
                    status: { stringValue: 'approved' },
                    paymentStatus: { stringValue: 'free' },
                    registrationReference: { stringValue: paymentReference },
                    amountPaidZmw: { doubleValue: 0 },
                    voteCount: { integerValue: '0' },
                    isWinner: { booleanValue: false },
                    submittedByUid: { stringValue: req.uid || '' },
                  },
                },
                updateTransforms: [
                  { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
              {
                transform: {
                  document: `${dbPath}/awards_campaigns/${campaignId}`,
                  fieldTransforms: [
                    { fieldPath: 'totalNominees', increment: { integerValue: '1' } },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                },
              },
              {
                transform: {
                  document: `${dbPath}/award_categories/${categoryId}`,
                  fieldTransforms: [
                    { fieldPath: 'nomineeCount', increment: { integerValue: '1' } },
                    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                  ],
                },
              },
            ],
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!restRes.ok) {
          const txt = await restRes.text().catch(() => '');
          res.status(restRes.status).json({
            error: `Could not publish admin nominee in Firestore (HTTP ${restRes.status}): ${txt.slice(0, 180)}`,
          });
          return;
        }
        wroteDurably = true;
      }

      if (!wroteDurably) {
        recordInstantFreeNominationInLedger({
          nominee: {
            id: nomineeId,
            campaignId,
            categoryId,
            name: fullName,
            bio,
            photoUrl,
            promoImageUrl,
            location,
            phoneNumber: cleanPhone,
            email,
            socialLinks: socialLinks as Record<string, string>,
            status: 'approved',
            paymentStatus: 'free',
            registrationReference: paymentReference,
            amountPaidZmw: 0,
            voteCount: 0,
            isWinner: false,
            submittedByUid: req.uid || '',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          registration: {
            id: paymentReference,
            paymentReference,
            providerTransactionId: '',
            nomineeId,
            campaignId,
            campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
            categoryId,
            categoryName: String(category.name || 'Category'),
            fullName,
            phoneNumber: cleanPhone,
            email,
            bio,
            photoUrl,
            promoImageUrl,
            location,
            socialLinks: socialLinks as Record<string, string>,
            amount: 0,
            currency: 'ZMW',
            paymentMethod: freeMethodLabel,
            status: 'approved',
            paymentStatus: 'free',
            fulfilled: true,
            statusMessage: freeStatusMsg,
            submittedByUid: req.uid || '',
            verifiedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          transaction: {
            id: paymentReference,
            paymentReference,
            providerTransactionId: '',
            kind: 'nomination',
            campaignId,
            campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
            categoryId,
            categoryName: String(category.name || 'Category'),
            nomineeId,
            nomineeName: fullName,
            amount: 0,
            currency: 'ZMW',
            paymentMethod: freeMethodLabel,
            phoneNumber: cleanPhone,
            status: 'paid',
            fulfilled: true,
            statusMessage: freeStatusMsg,
            verifiedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        });
        wroteDurably = true;
      }

      res.json({
        ok: true,
        free: true,
        adminBypass: isAdminReq || undefined,
        approved: true,
        status: 'paid',
        paymentReference,
        nomineeId,
        amount: 0,
        currency: 'ZMW',
        receipt: {
          paymentReference,
          kind: 'nomination',
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          nomineeId,
          nomineeName: fullName,
          amount: 0,
          currency: 'ZMW',
          paymentMethod: freeMethodLabel,
          maskedPhone: formatMaskedPhone(cleanPhone),
          status: 'paid',
          verifiedAt: nowIso,
        },
        message: isAdminReq
          ? 'Admin nomination added directly to the category for free!'
          : 'Free nomination submitted and approved immediately!',
      });
      return;
    }

    // Paid nomination via Lipila Mobile Money
    if (!ALLOWED_MOBILE_MONEY_METHODS.includes(paymentMethod)) {
      res.status(400).json({ error: 'Select MTN Mobile Money, Airtel Money, or Zamtel Money.' });
      return;
    }
    const normalizedPhone = normalizeZambianMobile(phoneRaw);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Zambian Mobile Money number (e.g. 097xxxxxxx, 096xxxxxxx, or 095xxxxxxx).',
      });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila Mobile Money gateway is not configured by administration yet.',
      });
      return;
    }

    const baseUrl = normalizeLipilaApiUrl(lipilaCfg.apiUrl);
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = lipilaCfg.webhookUrl || (appUrl ? `${appUrl}/api/payments/lipila/webhook` : undefined);

    const response = await fetch(`${baseUrl}/collections/mobile-money`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': lipilaCfg.apiKey,
        ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
      },
      body: JSON.stringify({
        currency: lipilaCfg.currency || 'ZMW',
        amount: authoritativeFee,
        accountNumber: normalizedPhone,
        paymentType: mapMethodToLipilaType(paymentMethod),
        referenceId: paymentReference,
        ...(email ? { email } : {}),
        ...(callbackUrl ? { callbackUrl } : {}),
        ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
        ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
        narration: `Zedvevo Awards Nominee Fee - ${fullName}`.slice(0, 120),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
    const gatewayMsg = String(inner?.message || data?.message || '');
    const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
    const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');
    const merchantAccount = String(inner?.merchantAccount || inner?.tillNumber || lipilaCfg.merchantId || '');
    const merchantInstructions = String(
      inner?.instructions || inner?.ussdPrompt || inner?.message || 'Approve the Mobile Money PIN prompt on your phone to complete your nomination.'
    );

    const initialStatus: LipilaPaymentStatus = !response.ok
      ? classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, { httpStatus: response.status })
      : 'pending';

    let savedPendingInDb = false;
    if (adminDb) {
      try {
        await Promise.all([
          adminDb.collection('award_registrations').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            nomineeId,
            campaignId,
            campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
            categoryId,
            categoryName: String(category.name || 'Category'),
            fullName,
            phoneNumber: normalizedPhone,
            email,
            bio,
            photoUrl,
            promoImageUrl,
            location,
            socialLinks,
            amount: authoritativeFee,
            currency: 'ZMW',
            paymentMethod,
            status: response.ok ? 'pending_payment' : 'payment_failed',
            paymentStatus: initialStatus,
            fulfilled: false,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg || 'Lipila rejected request.',
            submittedByUid: req.uid || '',
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          adminDb.collection('award_payments').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            kind: 'nomination',
            campaignId,
            categoryId,
            nomineeId,
            amount: authoritativeFee,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            fulfilled: false,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          adminDb.collection('award_transactions').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            kind: 'nomination',
            campaignId,
            campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
            categoryId,
            categoryName: String(category.name || 'Category'),
            nomineeId,
            nomineeName: fullName,
            amount: authoritativeFee,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            fulfilled: false,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          adminDb.collection('lipila_transactions').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            userId: req.uid || 'public_nominee',
            txType: 'award_nomination',
            campaignId,
            categoryId,
            nomineeId,
            amount: authoritativeFee,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
        ]);
        savedPendingInDb = true;
      } catch (err) {
        recordAdminSdkFailure(err);
        if (!isPermissionDeniedError(err)) throw err;
      }
    }
    if (!savedPendingInDb) {
      recordPendingNominationInLedger(
        {
          id: paymentReference,
          paymentReference,
          providerTransactionId: providerTxId || '',
          nomineeId,
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          fullName,
          phoneNumber: normalizedPhone,
          email,
          bio,
          photoUrl,
          promoImageUrl,
          location,
          socialLinks: socialLinks as Record<string, string>,
          amount: authoritativeFee,
          currency: 'ZMW',
          paymentMethod,
          status: response.ok ? 'pending_payment' : 'payment_failed',
          paymentStatus: initialStatus,
          fulfilled: false,
          statusMessage: response.ok ? merchantInstructions : gatewayMsg || 'Lipila rejected request.',
          submittedByUid: req.uid || '',
          verifiedAt: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: paymentReference,
          paymentReference,
          providerTransactionId: providerTxId || '',
          kind: 'nomination',
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          nomineeId,
          nomineeName: fullName,
          amount: authoritativeFee,
          currency: 'ZMW',
          paymentMethod,
          phoneNumber: normalizedPhone,
          status: initialStatus,
          fulfilled: false,
          statusMessage: response.ok ? merchantInstructions : gatewayMsg,
          verifiedAt: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );
    }

    if (!response.ok) {
      res.status(response.status === 402 ? 402 : response.status).json({
        configured: true,
        free: false,
        approved: false,
        status: initialStatus,
        paymentReference,
        amount: authoritativeFee,
        currency: 'ZMW',
        method: paymentMethod,
        error: gatewayMsg || 'Lipila.io rejected the nomination payment request.',
      });
      return;
    }

    res.json({
      configured: true,
      free: false,
      approved: false,
      status: 'pending',
      paymentReference,
      nomineeId,
      providerTransactionId: providerTxId || undefined,
      amount: authoritativeFee,
      currency: 'ZMW',
      method: paymentMethod,
      phoneNumber: normalizedPhone,
      merchantAccount: merchantAccount || undefined,
      merchantInstructions,
    });
  }));

  app.get('/api/awards/nominees/status/:referenceId', safeAsync(async (req: Request, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Registration payment reference is required.' });
      return;
    }
    const result = await verifyAndFulfillNomineeRegistration(referenceId);
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.post('/api/awards/vote/initiate', awardsVoteRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    await extractOptionalAuth(req);
    await hydrateSupabaseSecretConfig(req.authToken);
    const body = (req.body || {}) as Record<string, unknown>;
    const campaignId = String(body.campaignId || '').trim();
    const categoryId = String(body.categoryId || '').trim();
    const nomineeId = String(body.nomineeId || '').trim();
    const voteQuantityRaw = Number(body.voteQuantity);
    const voteQuantity = Number.isInteger(voteQuantityRaw) ? voteQuantityRaw : 0;
    const phoneRaw = String(body.phoneNumber || '').trim();
    const paymentMethod = body.paymentMethod as MobileMoneyMethod;
    const voterName = String(body.voterName || '').trim().slice(0, 80);

    if (!campaignId || !categoryId || !nomineeId) {
      res.status(400).json({ error: 'Campaign, category, and nominee selection are required.' });
      return;
    }
    if (voteQuantity < 1 || voteQuantity > 1000) {
      res.status(400).json({ error: 'Vote quantity must be a whole number between 1 and 1,000.' });
      return;
    }

    const [campaign, category, nominee] = await Promise.all([
      readAwardDoc('awards_campaigns', campaignId),
      readAwardDoc('award_categories', categoryId),
      readAwardDoc('award_nominees', nomineeId),
    ]);
    if (!campaign) {
      res.status(404).json({ error: 'Awards campaign not found.' });
      return;
    }
    const windowCheck = isCampaignWindowOpen(campaign);
    if (!windowCheck.ok) {
      res.status(400).json({ error: windowCheck.reason || 'Voting is currently unavailable for this campaign.' });
      return;
    }
    if (!category || String(category.campaignId || '') !== campaignId) {
      res.status(404).json({ error: 'Selected award category does not belong to this campaign.' });
      return;
    }
    if (!nominee || String(nominee.campaignId || '') !== campaignId || String(nominee.categoryId || '') !== categoryId) {
      res.status(404).json({ error: 'Selected nominee does not belong to this category or campaign.' });
      return;
    }
    if (nominee.status !== 'approved') {
      res.status(400).json({ error: 'Voting is only open for approved nominees.' });
      return;
    }

    // Authoritative server-side pricing
    const isAdminReq = isVerifiedAdminRequest(req);
    const isFreeVoting = isAdminReq || campaign.freeVoting === true || category.freeVoting === true;
    const rawCatPrice = typeof category.votePriceZmw === 'number' ? category.votePriceZmw : undefined;
    const rawCampPrice = typeof campaign.votePriceZmw === 'number' ? campaign.votePriceZmw : 5;
    const unitPriceZmw = isFreeVoting ? 0 : Math.max(0, Number(rawCatPrice ?? rawCampPrice));
    const totalAmountZmw = Math.round(unitPriceZmw * voteQuantity * 100) / 100;

    const adminDb = getAdminFirestore();
    const isAdminVoteFallback = isAdminReq && Boolean(req.authToken);

    const paymentReference = `ZED-VOTE-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    if (totalAmountZmw === 0) {
      const cleanPhone = normalizeZambianMobile(phoneRaw) || phoneRaw.slice(0, 30) || (isAdminReq ? 'Admin' : 'Free Vote');
      const freeVoteMethod = isAdminReq ? 'Admin Free Access' : 'Free Vote';
      let voteWroteDurably = false;
      let nextVoteCountFromSb: number | undefined;
      let lastPersistError = '';

      const sbVoteRes = await incrementAwardVotesInSupabase({
        campaignId,
        categoryId,
        nomineeId,
        voteQuantity,
        amountZmw: 0,
        paymentReference,
        nowIso,
        authToken: req.authToken,
        txRecord: {
          kind: 'vote',
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryName: String(category.name || 'Category'),
          nomineeName: String(nominee.name || 'Nominee'),
          unitPriceZmw: 0,
          currency: 'ZMW',
          paymentMethod: freeVoteMethod,
          maskedPhone: formatMaskedPhone(cleanPhone),
          voterName,
          statusMessage: isAdminReq ? 'Admin vote counted immediately at no cost.' : 'Free vote recorded.',
          createdAt: nowIso,
        },
      });
      if (sbVoteRes.ok) {
        voteWroteDurably = true;
        nextVoteCountFromSb = sbVoteRes.nextVoteCount;
      } else {
        lastPersistError = sbVoteRes.error || 'Could not persist vote in Supabase.';
      }

      if (!voteWroteDurably && adminDb) {
        try {
          await adminDb.runTransaction(async (txn) => {
            txn.set(adminDb.collection('award_votes').doc(paymentReference), {
              id: paymentReference,
              paymentReference,
              campaignId,
              campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
              categoryId,
              categoryName: String(category.name || 'Category'),
              nomineeId,
              nomineeName: String(nominee.name || 'Nominee'),
              voteQuantity,
              unitPriceZmw: 0,
              amountPaidZmw: 0,
              currency: 'ZMW',
              paymentMethod: freeVoteMethod,
              maskedPhone: formatMaskedPhone(cleanPhone),
              voterName,
              status: 'confirmed',
              verifiedAt: nowIso,
              createdAt: FieldValue.serverTimestamp(),
            });

            txn.set(adminDb.collection('award_transactions').doc(paymentReference), {
              id: paymentReference,
              paymentReference,
              kind: 'vote',
              campaignId,
              campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
              categoryId,
              categoryName: String(category.name || 'Category'),
              nomineeId,
              nomineeName: String(nominee.name || 'Nominee'),
              voteQuantity,
              unitPriceZmw: 0,
              amount: 0,
              currency: 'ZMW',
              paymentMethod: freeVoteMethod,
              phoneNumber: cleanPhone,
              status: 'paid',
              fulfilled: true,
              verifiedAt: nowIso,
              statusMessage: isAdminReq ? 'Admin vote counted immediately at no cost.' : 'Free vote recorded.',
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            txn.set(
              adminDb.collection('award_nominees').doc(nomineeId),
              { voteCount: FieldValue.increment(voteQuantity), updatedAt: FieldValue.serverTimestamp() },
              { merge: true }
            );
            txn.set(
              adminDb.collection('award_categories').doc(categoryId),
              { totalVotes: FieldValue.increment(voteQuantity), updatedAt: FieldValue.serverTimestamp() },
              { merge: true }
            );
            txn.set(
              adminDb.collection('awards_campaigns').doc(campaignId),
              { totalVotes: FieldValue.increment(voteQuantity), updatedAt: FieldValue.serverTimestamp() },
              { merge: true }
            );
          });
          voteWroteDurably = true;
        } catch (err) {
          recordAdminSdkFailure(err);
          lastPersistError = err instanceof Error ? err.message : lastPersistError;
          if (!isPermissionDeniedError(err) && !isAdminVoteFallback) {
            throw err;
          }
        }
      }

      if (!voteWroteDurably && isAdminVoteFallback && firebaseProjectId && firestoreDatabaseId) {
        const isLedgerOnlyNom = Boolean(getLedgerNomineeById(nomineeId));
        if (isLedgerOnlyNom) {
          incrementLedgerNomineeVoteIfPresent(nomineeId, voteQuantity, nowIso);
          voteWroteDurably = true;
        } else {
          const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
          const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
          const restRes = await fetch(commitUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${req.authToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              writes: [
                {
                  transform: {
                    document: `${dbPath}/award_nominees/${nomineeId}`,
                    fieldTransforms: [
                      { fieldPath: 'voteCount', increment: { integerValue: String(voteQuantity) } },
                      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                    ],
                  },
                },
                {
                  transform: {
                    document: `${dbPath}/award_categories/${categoryId}`,
                    fieldTransforms: [
                      { fieldPath: 'totalVotes', increment: { integerValue: String(voteQuantity) } },
                      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                    ],
                  },
                },
                {
                  transform: {
                    document: `${dbPath}/awards_campaigns/${campaignId}`,
                    fieldTransforms: [
                      { fieldPath: 'totalVotes', increment: { integerValue: String(voteQuantity) } },
                      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                    ],
                  },
                },
              ],
            }),
            signal: AbortSignal.timeout(8_000),
          });
          if (!restRes.ok) {
            const txt = await restRes.text().catch(() => '');
            res.status(restRes.status).json({
              error: `Could not record admin vote (HTTP ${restRes.status}): ${txt.slice(0, 180)}`,
            });
            return;
          }
          voteWroteDurably = true;
        }
      }

      if (!voteWroteDurably) {
        res.status(503).json({
          ok: false,
          error: lastPersistError || 'Unable to save vote right now. Please try again.',
        });
        return;
      }

      // Mirror to local ledger marked synced when already stored in Supabase so admin views see it without double-counting
      recordInstantFreeVoteInLedger(
        {
          id: paymentReference,
          paymentReference,
          providerTransactionId: '',
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          nomineeId,
          nomineeName: String(nominee.name || 'Nominee'),
          voteQuantity,
          unitPriceZmw: 0,
          amountPaidZmw: 0,
          currency: 'ZMW',
          paymentMethod: freeVoteMethod,
          maskedPhone: formatMaskedPhone(cleanPhone),
          voterName,
          status: 'confirmed',
          verifiedAt: nowIso,
          createdAt: nowIso,
        },
        {
          id: paymentReference,
          paymentReference,
          providerTransactionId: '',
          kind: 'vote',
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          nomineeId,
          nomineeName: String(nominee.name || 'Nominee'),
          voteQuantity,
          unitPriceZmw: 0,
          amount: 0,
          currency: 'ZMW',
          paymentMethod: freeVoteMethod,
          phoneNumber: cleanPhone,
          voterName,
          status: 'paid',
          fulfilled: true,
          statusMessage: isAdminReq ? 'Admin vote counted immediately at no cost.' : 'Free vote recorded.',
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );
      if (sbVoteRes.ok) {
        markLedgerVoteSynced(paymentReference);
      }

      res.json({
        ok: true,
        free: true,
        adminBypass: isAdminReq || undefined,
        verified: true,
        status: 'paid',
        paymentReference,
        voteQuantity,
        nextVoteCount: nextVoteCountFromSb,
        unitPriceZmw: 0,
        amount: 0,
        currency: 'ZMW',
        receipt: {
          paymentReference,
          kind: 'vote',
          campaignId,
          campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
          categoryId,
          categoryName: String(category.name || 'Category'),
          nomineeId,
          nomineeName: String(nominee.name || 'Nominee'),
          voteQuantity,
          amount: 0,
          currency: 'ZMW',
          paymentMethod: freeVoteMethod,
          maskedPhone: formatMaskedPhone(cleanPhone),
          status: 'paid',
          verifiedAt: nowIso,
        },
        message: isAdminReq
          ? `${voteQuantity} admin vote${voteQuantity > 1 ? 's' : ''} counted immediately for ${String(nominee.name || 'nominee')}!`
          : `${voteQuantity} free vote${voteQuantity > 1 ? 's' : ''} recorded for ${String(nominee.name || 'nominee')}!`,
      });
      return;
    }

    if (!ALLOWED_MOBILE_MONEY_METHODS.includes(paymentMethod)) {
      res.status(400).json({ error: 'Select MTN Mobile Money, Airtel Money, or Zamtel Money.' });
      return;
    }
    const normalizedPhone = normalizeZambianMobile(phoneRaw);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Enter a valid Zambian Mobile Money number (e.g. 097xxxxxxx, 096xxxxxxx, or 095xxxxxxx).',
      });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila Mobile Money gateway is not configured by administration yet.',
      });
      return;
    }

    const baseUrl = normalizeLipilaApiUrl(lipilaCfg.apiUrl);
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = lipilaCfg.webhookUrl || (appUrl ? `${appUrl}/api/payments/lipila/webhook` : undefined);

    const response = await fetch(`${baseUrl}/collections/mobile-money`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': lipilaCfg.apiKey,
        ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
      },
      body: JSON.stringify({
        currency: lipilaCfg.currency || 'ZMW',
        amount: totalAmountZmw,
        accountNumber: normalizedPhone,
        paymentType: mapMethodToLipilaType(paymentMethod),
        referenceId: paymentReference,
        ...(callbackUrl ? { callbackUrl } : {}),
        ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
        ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
        narration: `Zedvevo Awards (${voteQuantity} votes) - ${String(nominee.name || '')}`.slice(0, 120),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
    const gatewayMsg = String(inner?.message || data?.message || '');
    const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
    const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');
    const merchantAccount = String(inner?.merchantAccount || inner?.tillNumber || lipilaCfg.merchantId || '');
    const merchantInstructions = String(
      inner?.instructions || inner?.ussdPrompt || inner?.message || 'Approve the Mobile Money PIN prompt on your handset to count your votes.'
    );
    const initialStatus: LipilaPaymentStatus = !response.ok
      ? classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, { httpStatus: response.status })
      : 'pending';

    let savedPendingVoteInDb = false;
    if (adminDb) {
      try {
        await Promise.all([
          adminDb.collection('award_payments').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            kind: 'vote',
            campaignId,
            categoryId,
            nomineeId,
            voteQuantity,
            unitPriceZmw,
            amount: totalAmountZmw,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            fulfilled: false,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          adminDb.collection('award_transactions').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            kind: 'vote',
            campaignId,
            campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
            categoryId,
            categoryName: String(category.name || 'Category'),
            nomineeId,
            nomineeName: String(nominee.name || 'Nominee'),
            voteQuantity,
            unitPriceZmw,
            amount: totalAmountZmw,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            voterName,
            status: initialStatus,
            fulfilled: false,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
          adminDb.collection('lipila_transactions').doc(paymentReference).set({
            id: paymentReference,
            paymentReference,
            providerTransactionId: providerTxId || '',
            userId: req.uid || 'public_voter',
            txType: 'award_vote',
            campaignId,
            categoryId,
            nomineeId,
            voteQuantity,
            amount: totalAmountZmw,
            currency: 'ZMW',
            paymentMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            statusMessage: response.ok ? merchantInstructions : gatewayMsg,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }),
        ]);
        savedPendingVoteInDb = true;
      } catch (err) {
        recordAdminSdkFailure(err);
        if (!isPermissionDeniedError(err)) throw err;
      }
    }
    await saveAwardTxInSupabase(paymentReference, {
      id: paymentReference,
      paymentReference,
      providerTransactionId: providerTxId || '',
      kind: 'vote',
      campaignId,
      campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
      categoryId,
      categoryName: String(category.name || 'Category'),
      nomineeId,
      nomineeName: String(nominee.name || 'Nominee'),
      voteQuantity,
      unitPriceZmw,
      amount: totalAmountZmw,
      currency: 'ZMW',
      paymentMethod,
      maskedPhone: formatMaskedPhone(normalizedPhone),
      voterName,
      status: initialStatus,
      fulfilled: false,
      statusMessage: response.ok ? merchantInstructions : gatewayMsg,
      verifiedAt: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (!savedPendingVoteInDb) {
      recordPendingVoteInLedger({
        id: paymentReference,
        paymentReference,
        providerTransactionId: providerTxId || '',
        kind: 'vote',
        campaignId,
        campaignTitle: String(campaign.title || 'Zedvevo Local Awards'),
        categoryId,
        categoryName: String(category.name || 'Category'),
        nomineeId,
        nomineeName: String(nominee.name || 'Nominee'),
        voteQuantity,
        unitPriceZmw,
        amount: totalAmountZmw,
        currency: 'ZMW',
        paymentMethod,
        phoneNumber: normalizedPhone,
        voterName,
        status: initialStatus,
        fulfilled: false,
        statusMessage: response.ok ? merchantInstructions : gatewayMsg,
        verifiedAt: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (!response.ok) {
      res.status(response.status === 402 ? 402 : response.status).json({
        configured: true,
        free: false,
        verified: false,
        status: initialStatus,
        paymentReference,
        voteQuantity,
        unitPriceZmw,
        amount: totalAmountZmw,
        currency: 'ZMW',
        method: paymentMethod,
        error: gatewayMsg || 'Lipila.io rejected the voting payment request.',
      });
      return;
    }

    res.json({
      configured: true,
      free: false,
      verified: false,
      status: 'pending',
      paymentReference,
      providerTransactionId: providerTxId || undefined,
      voteQuantity,
      unitPriceZmw,
      amount: totalAmountZmw,
      currency: 'ZMW',
      method: paymentMethod,
      phoneNumber: normalizedPhone,
      merchantAccount: merchantAccount || undefined,
      merchantInstructions,
    });
  }));

  app.get('/api/awards/vote/status/:referenceId', safeAsync(async (req: Request, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }
    const result = await verifyAndFulfillPublicVote(referenceId);
    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.get('/api/awards/receipt/:referenceId', safeAsync(async (req: Request, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Receipt reference is required.' });
      return;
    }
    await hydrateSupabaseSecretConfig();
    const tx =
      (await readAwardTxFromSupabase(referenceId).catch(() => null)) ||
      (await readAwardDoc('award_transactions', referenceId)) ||
      (getLedgerTransaction(referenceId) as unknown as Record<string, unknown> | null);
    if (!tx) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }
    res.json({
      paymentReference: tx.paymentReference || referenceId,
      kind: tx.kind || 'vote',
      campaignId: tx.campaignId || '',
      campaignTitle: tx.campaignTitle || 'Zedvevo Local Awards',
      categoryId: tx.categoryId || '',
      categoryName: tx.categoryName || 'Award Category',
      nomineeId: tx.nomineeId || '',
      nomineeName: tx.nomineeName || 'Nominee',
      voteQuantity: typeof tx.voteQuantity === 'number' ? tx.voteQuantity : undefined,
      amount: Number(tx.amount || 0),
      currency: String(tx.currency || 'ZMW'),
      paymentMethod: String(tx.paymentMethod || 'Mobile Money'),
      maskedPhone: formatMaskedPhone(String(tx.phoneNumber || '')),
      providerTransactionId: String(tx.providerTransactionId || ''),
      status: String(tx.status || 'pending'),
      verifiedAt: serializeTimestampMaybe(tx.verifiedAt) || serializeTimestampMaybe(tx.updatedAt),
    });
  }));

  app.post('/api/admin/awards/sync-ledger', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req) || !req.authToken) {
      res.status(403).json({ error: 'Only verified administrators can sync awards ledger records to Firestore.' });
      return;
    }
    if (!firebaseProjectId || !firestoreDatabaseId) {
      res.status(503).json({ error: 'Firebase project configuration is missing.' });
      return;
    }
    const pending = getLedgerSyncPendingItems();
    const dbPath = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents`;
    const commitUrl = `https://firestore.googleapis.com/v1/${dbPath}:commit`;
    let syncedNominees = 0;
    let syncedVotes = 0;
    const errors: string[] = [];

    for (const nom of pending.nominees) {
      const restRes = await fetch(commitUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${req.authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `${dbPath}/award_nominees/${nom.id}`,
                fields: {
                  id: { stringValue: nom.id },
                  campaignId: { stringValue: nom.campaignId },
                  categoryId: { stringValue: nom.categoryId },
                  name: { stringValue: nom.name },
                  bio: { stringValue: nom.bio || '' },
                  photoUrl: { stringValue: nom.photoUrl || '' },
                  promoImageUrl: { stringValue: nom.promoImageUrl || '' },
                  location: { stringValue: nom.location || '' },
                  phoneNumber: { stringValue: nom.phoneNumber || '' },
                  email: { stringValue: nom.email || '' },
                  status: { stringValue: 'approved' },
                  paymentStatus: { stringValue: nom.paymentStatus },
                  registrationReference: { stringValue: nom.registrationReference },
                  amountPaidZmw: { doubleValue: Number(nom.amountPaidZmw || 0) },
                  voteCount: { integerValue: '0' },
                  isWinner: { booleanValue: Boolean(nom.isWinner) },
                  submittedByUid: { stringValue: nom.submittedByUid || '' },
                },
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
            {
              transform: {
                document: `${dbPath}/awards_campaigns/${nom.campaignId}`,
                fieldTransforms: [
                  { fieldPath: 'totalNominees', increment: { integerValue: '1' } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
            {
              transform: {
                document: `${dbPath}/award_categories/${nom.categoryId}`,
                fieldTransforms: [
                  { fieldPath: 'nomineeCount', increment: { integerValue: '1' } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (restRes.ok) {
        markLedgerNomineeSynced(nom.id);
        syncedNominees += 1;
      } else {
        errors.push(`nominee ${nom.id}: HTTP ${restRes.status}`);
      }
    }

    for (const vote of pending.votes) {
      const qty = Math.max(1, Math.round(Number(vote.voteQuantity || 1)));
      const restRes = await fetch(commitUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${req.authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [
            {
              transform: {
                document: `${dbPath}/award_nominees/${vote.nomineeId}`,
                fieldTransforms: [
                  { fieldPath: 'voteCount', increment: { integerValue: String(qty) } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
            {
              transform: {
                document: `${dbPath}/award_categories/${vote.categoryId}`,
                fieldTransforms: [
                  { fieldPath: 'totalVotes', increment: { integerValue: String(qty) } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
            {
              transform: {
                document: `${dbPath}/awards_campaigns/${vote.campaignId}`,
                fieldTransforms: [
                  { fieldPath: 'totalVotes', increment: { integerValue: String(qty) } },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            },
          ],
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (restRes.ok) {
        markLedgerVoteSynced(vote.paymentReference);
        syncedVotes += 1;
      } else {
        errors.push(`vote ${vote.paymentReference}: HTTP ${restRes.status}`);
      }
    }

    res.json({ ok: errors.length === 0, syncedNominees, syncedVotes, errors });
  }));

  app.get('/api/admin/awards/transactions', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can inspect awards financial ledgers.' });
      return;
    }
    const [campaigns, categories, nominees, transactions, payments, votes, registrations, webhooks, auditLogs] = await Promise.all([
      listAwardCollection('awards_campaigns', 200, req.authToken),
      listAwardCollection('award_categories', 300, req.authToken),
      listAwardCollection('award_nominees', 1000, req.authToken),
      listAwardCollection('award_transactions', 400, req.authToken),
      listAwardCollection('award_payments', 400, req.authToken),
      listAwardCollection('award_votes', 400, req.authToken),
      listAwardCollection('award_registrations', 400, req.authToken),
      listAwardCollection('award_webhook_events', 250, req.authToken),
      listAwardCollection('admin_audit_logs', 200, req.authToken),
    ]);
    const ledgerSnap = getAdminLedgerSnapshot();
    const mergeUniqueById = (primary: Record<string, unknown>[], fallback: Array<Record<string, unknown>>) => {
      const byId = new Map<string, Record<string, unknown>>();
      for (const row of fallback) {
        if (row?.id) byId.set(String(row.id), row);
      }
      for (const row of primary) {
        if (row?.id) byId.set(String(row.id), row);
      }
      return Array.from(byId.values());
    };
    const normalizeList = (rows: Record<string, unknown>[]) =>
      rows
        .map((r) => ({
          ...r,
          createdAt: serializeTimestampMaybe(r.createdAt) || r.createdAt,
          updatedAt: serializeTimestampMaybe(r.updatedAt) || r.updatedAt,
          verifiedAt: serializeTimestampMaybe(r.verifiedAt) || r.verifiedAt,
        }))
        .sort((a, b) => Date.parse(String(b.createdAt || '')) - Date.parse(String(a.createdAt || '')));

    const mergedNominees = mergeUniqueById(nominees, ledgerSnap.nominees);
    const mergedTransactions = mergeUniqueById(transactions, ledgerSnap.transactions as unknown as Record<string, unknown>[]);
    const mergedVotes = mergeUniqueById(votes, ledgerSnap.votes as unknown as Record<string, unknown>[]);
    const mergedRegistrations = mergeUniqueById(registrations, ledgerSnap.registrations as unknown as Record<string, unknown>[]);

    res.json({
      campaigns: normalizeList(campaigns),
      categories: normalizeList(categories),
      nominees: normalizeList(mergedNominees),
      transactions: normalizeList(mergedTransactions),
      payments: normalizeList(payments),
      votes: normalizeList(mergedVotes),
      registrations: normalizeList(mergedRegistrations),
      webhooks: normalizeList(webhooks),
      auditLogs: normalizeList(auditLogs),
      pendingSyncCount: ledgerSnap.pendingNomineesCount + ledgerSnap.pendingVotesCount,
    });
  }));

  app.post('/api/admin/awards/reconcile/:referenceId', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can reconcile awards transactions.' });
      return;
    }
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId) {
      res.status(400).json({ error: 'Reference ID is required.' });
      return;
    }
    const result = referenceId.startsWith('ZED-NOM-')
      ? await verifyAndFulfillNomineeRegistration(referenceId)
      : await verifyAndFulfillPublicVote(referenceId);

    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Reconciled Award Transaction',
      targetType: 'award_transaction',
      targetId: referenceId,
      details: `status=${result.status}, verified=${result.verified}`,
    });

    res.status(result.ok ? 200 : 400).json(result);
  }));

  app.get('/api/admin/awards/export', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Only verified administrators can export awards reports.' });
      return;
    }
    const campaignFilter = typeof req.query.campaignId === 'string' ? req.query.campaignId.trim() : '';
    const kindFilter = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';

    const transactions = await listAwardCollection('award_transactions', 1000);
    const filtered = transactions.filter((row) => {
      if (campaignFilter && row.campaignId !== campaignFilter) return false;
      if (kindFilter && row.kind !== kindFilter) return false;
      return true;
    });

    const escapeCsv = (val: unknown): string => {
      const s = String(val ?? '');
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const headers = [
      'Reference',
      'Type',
      'Status',
      'Campaign',
      'Category',
      'Nominee',
      'Votes',
      'Amount_ZMW',
      'Currency',
      'Payment_Method',
      'Phone_Number',
      'Provider_Transaction_ID',
      'Verified_At',
      'Created_At',
    ];
    const lines = [headers.join(',')];
    for (const r of filtered) {
      lines.push(
        [
          r.paymentReference || r.id,
          r.kind || '',
          r.status || '',
          r.campaignTitle || r.campaignId || '',
          r.categoryName || r.categoryId || '',
          r.nomineeName || r.nomineeId || '',
          r.voteQuantity ?? '',
          r.amount ?? 0,
          r.currency || 'ZMW',
          r.paymentMethod || '',
          r.phoneNumber || '',
          r.providerTransactionId || '',
          serializeTimestampMaybe(r.verifiedAt) || '',
          serializeTimestampMaybe(r.createdAt) || '',
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    await writeAdminAuditLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Exported Awards CSV Report',
      targetType: 'awards_report',
      targetId: campaignFilter || 'all',
      details: `rows=${filtered.length}`,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="zedvevo-awards-report-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(lines.join('\n'));
  }));

  function resolvePublicRequestOrigin(req: Request): string {
    const host = (req.get('x-forwarded-host') || req.get('host') || 'zedvevo.xyz').split(',')[0].trim();
    const isLocal = /^localhost(?::\d+)?$/i.test(host) || /^127\.0\.0\.1(?::\d+)?$/.test(host);
    const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    const proto = isLocal ? (xfProto || req.protocol || 'http') : 'https';
    return `${proto}://${host}`;
  }

  function buildShareHtmlTags(
    meta: ShareMetaRecord,
    origin: string,
    canonicalPath: string,
    options?: { noindex?: boolean }
  ): string {
    const sharingCfg = readSharingConfig();
    const viewCountNum =
      typeof meta.views === 'number'
        ? meta.views
        : typeof meta.plays === 'number'
        ? meta.plays
        : 0;
    const viewsLabel = `${(Number.isFinite(viewCountNum) ? viewCountNum : 0).toLocaleString()} views`;
    const artistWithFeat = meta.featuring
      ? `${meta.creatorName} ft. ${meta.featuring}`
      : meta.creatorName;
    const siteName = sharingCfg.siteName || 'Zedvevo';
    const hasSiteInTitle = meta.title.toLowerCase().includes(siteName.toLowerCase());
    const creatorDiffersFromSite =
      Boolean(meta.creatorName) && meta.creatorName.trim().toLowerCase() !== siteName.trim().toLowerCase();
    const isYouTubeMeta =
      !options?.noindex &&
      meta.type === 'video' &&
      Boolean(meta.youtubeId && /^[a-zA-Z0-9_-]{11}$/.test(meta.youtubeId.trim()));
    const fullTitle = options?.noindex
      ? `Content Unavailable | ${siteName}`
      : meta.type === 'home' && meta.id === 'home'
      ? siteName
      : isYouTubeMeta
      ? `${meta.title} — ${artistWithFeat}${viewCountNum > 0 ? ` (${viewsLabel})` : ''} | ${siteName}`
      : meta.type === 'song' || meta.type === 'video'
      ? `${meta.title} — ${artistWithFeat} (${viewsLabel}) | ${siteName}`
      : meta.type === 'nominee'
      ? `${meta.title} — ${meta.categoryName || meta.creatorName} | Zedvevo Local Awards`
      : meta.seoTitle ||
        (hasSiteInTitle
          ? meta.title
          : creatorDiffersFromSite
          ? `${meta.title} · ${meta.creatorName} | ${siteName}`
          : `${meta.title} | ${siteName}`);
    const fullDesc = (
      options?.noindex
        ? `This item on ${siteName} is unavailable or private.`
        : meta.type === 'home' && meta.id === 'home'
        ? sharingCfg.defaultDescription || `${siteName} — Music, Videos, Podcasts & Local Awards.`
        : isYouTubeMeta && meta.description && meta.description.trim()
        ? `${viewCountNum > 0 && !meta.description.includes(' views') ? `${viewsLabel} • ` : ''}${meta.description.trim()}`
        : meta.type === 'song' || meta.type === 'video'
        ? `${artistWithFeat} • ${meta.title} • ${viewsLabel}${meta.type === 'song' ? ' • Stream & Download on ' : ' • Watch on '}${siteName}.`
        : meta.type === 'nominee'
        ? `${meta.title} • Category: ${meta.categoryName || meta.creatorName} • Vote live on Zedvevo Local Awards.`
        : meta.seoDescription || meta.description || sharingCfg.defaultDescription
    ).slice(0, 280);

    const contentSig = crypto
      .createHash('sha1')
      .update(
        [
          'v6',
          meta.type,
          meta.id || '',
          meta.slug || '',
          meta.title || '',
          meta.creatorName || '',
          meta.featuring || '',
          meta.producer || '',
          meta.originalCoverUrl || '',
          meta.thumbnailUrl || '',
          meta.ogImageUrl || '',
          meta.updatedAt || '',
        ].join('|')
      )
      .digest('hex')
      .slice(0, 10);
    const versionTag = encodeURIComponent(`${sharingCfg.cacheVersion}-${contentSig}`);
    const useRawIdKey =
      (meta.type === 'artist' || meta.type === 'profile') &&
      Boolean(meta.id) &&
      (!meta.slug || meta.slug.toLowerCase() === meta.id.toLowerCase());
    const ogKey = encodeURIComponent(useRawIdKey ? meta.id : meta.slug || meta.id || meta.type);
    const publicBase = process.env.PUBLIC_SHARE_BASE_URL ? PUBLIC_SHARE_BASE_URL : origin;
    const isLocalHost = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(publicBase);
    const imageOrigin = isLocalHost ? publicBase : publicBase.replace(/^http:\/\//i, 'https://');
    const isYouTubeVideo =
      !options?.noindex &&
      meta.type === 'video' &&
      Boolean(meta.youtubeId && /^[a-zA-Z0-9_-]{11}$/.test(meta.youtubeId.trim()));
    const ytIdForOg = isYouTubeVideo ? meta.youtubeId!.trim() : '';
    const ytThumbCandidate = [meta.thumbnailUrl, meta.ogImageUrl].find(
      (u) => typeof u === 'string' && /^https:\/\/(i|img)\.ytimg\.com\//i.test(u.trim())
    );
    const ytOgImage = isYouTubeVideo
      ? (ytThumbCandidate || `https://i.ytimg.com/vi/${ytIdForOg}/hqdefault.jpg`).trim()
      : '';
    const absImage = options?.noindex
      ? `${imageOrigin}/api/og/home/home.jpg?v=${versionTag}`
      : isYouTubeVideo
        ? ytOgImage
        : `${imageOrigin}/api/og/${encodeURIComponent(meta.type)}/${ogKey}.jpg?v=${versionTag}`;
    const ogImgWidth = isYouTubeVideo ? (ytOgImage.includes('maxresdefault') ? '1280' : '480') : '1200';
    const ogImgHeight = isYouTubeVideo ? (ytOgImage.includes('maxresdefault') ? '720' : '360') : '630';

    const canonicalBase = process.env.PUBLIC_SHARE_BASE_URL ? PUBLIC_SHARE_BASE_URL : origin;
    const canonicalUrl = `${canonicalBase}${canonicalPath}`;
    const imgAlt = options?.noindex ? `${sharingCfg.siteName || 'Zedvevo'} Preview` : meta.imageAlt || `${meta.title} — ${meta.creatorName}`;
    const ogType =
      meta.type === 'video'
        ? 'video.other'
        : meta.type === 'song'
        ? 'music.song'
        : meta.type === 'album'
        ? 'music.album'
        : meta.type === 'playlist'
        ? 'music.playlist'
        : meta.type === 'artist' || meta.type === 'profile'
        ? 'profile'
        : meta.type === 'home'
        ? 'website'
        : 'article';

    const structuredData =
      meta.type === 'video'
        ? {
            '@context': 'https://schema.org',
            '@type': 'VideoObject',
            name: meta.title,
            description: fullDesc,
            thumbnailUrl: absImage,
            uploadDate: meta.releaseDate || meta.updatedAt,
            author: { '@type': 'Person', name: meta.creatorName },
            url: canonicalUrl,
            ...(viewCountNum > 0
              ? {
                  interactionStatistic: {
                    '@type': 'InteractionCounter',
                    interactionType: 'https://schema.org/WatchAction',
                    userInteractionCount: viewCountNum,
                  },
                }
              : {}),
          }
        : meta.type === 'song'
        ? {
            '@context': 'https://schema.org',
            '@type': 'MusicRecording',
            name: meta.title,
            description: fullDesc,
            image: absImage,
            byArtist: { '@type': 'MusicGroup', name: meta.creatorName },
            genre: meta.genre || 'Music',
            datePublished: meta.releaseDate || meta.updatedAt,
            url: canonicalUrl,
          }
        : meta.type === 'album'
        ? {
            '@context': 'https://schema.org',
            '@type': 'MusicAlbum',
            name: meta.title,
            description: fullDesc,
            image: absImage,
            byArtist: { '@type': 'MusicGroup', name: meta.creatorName },
            genre: meta.genre || 'Music',
            datePublished: meta.releaseDate || meta.updatedAt,
            url: canonicalUrl,
          }
        : meta.type === 'playlist'
        ? {
            '@context': 'https://schema.org',
            '@type': 'MusicPlaylist',
            name: meta.title,
            description: fullDesc,
            image: absImage,
            author: { '@type': 'Person', name: meta.creatorName },
            url: canonicalUrl,
          }
        : meta.type === 'podcast' || meta.type === 'episode'
        ? {
            '@context': 'https://schema.org',
            '@type': meta.type === 'episode' ? 'PodcastEpisode' : 'PodcastSeries',
            name: meta.title,
            description: fullDesc,
            image: absImage,
            author: { '@type': 'Person', name: meta.creatorName },
            url: canonicalUrl,
          }
        : meta.type === 'artist' || meta.type === 'profile'
        ? {
            '@context': 'https://schema.org',
            '@type': 'Person',
            name: meta.title,
            description: fullDesc,
            image: absImage,
            url: canonicalUrl,
          }
        : meta.type === 'home'
        ? {
            '@context': 'https://schema.org',
            '@type': 'WebApplication',
            name: sharingCfg.siteName,
            applicationCategory: 'MultimediaApplication',
            operatingSystem: 'All',
            description: fullDesc,
            image: absImage,
            url: canonicalUrl,
          }
        : {
            '@context': 'https://schema.org',
            '@type': 'SocialMediaPosting',
            headline: meta.title,
            description: fullDesc,
            image: absImage,
            author: { '@type': 'Person', name: meta.creatorName },
            url: canonicalUrl,
          };

    const jsonLd = JSON.stringify(structuredData).replace(/</g, '\\u003c');
    const lines = [
      `<title>${escapeHtmlAttr(fullTitle)}</title>`,
      `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
      ...(options?.noindex ? [`<meta name="robots" content="noindex, nofollow" />`] : []),
      `<meta name="description" content="${escapeHtmlAttr(fullDesc)}" />`,
      `<meta property="og:title" content="${escapeHtmlAttr(fullTitle)}" />`,
      `<meta property="og:description" content="${escapeHtmlAttr(fullDesc)}" />`,
      `<meta property="og:type" content="${ogType}" />`,
      `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
      `<meta property="og:site_name" content="${escapeHtmlAttr(sharingCfg.siteName)}" />`,
      `<meta property="og:image" content="${escapeHtmlAttr(absImage)}" />`,
      `<meta property="og:image:secure_url" content="${escapeHtmlAttr(absImage)}" />`,
      `<meta property="og:image:type" content="image/jpeg" />`,
      `<meta property="og:image:width" content="${ogImgWidth}" />`,
      `<meta property="og:image:height" content="${ogImgHeight}" />`,
      `<meta property="og:image:alt" content="${escapeHtmlAttr(imgAlt)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${escapeHtmlAttr(fullTitle)}" />`,
      `<meta name="twitter:description" content="${escapeHtmlAttr(fullDesc)}" />`,
      `<meta name="twitter:image" content="${escapeHtmlAttr(absImage)}" />`,
      `<meta name="twitter:image:alt" content="${escapeHtmlAttr(imgAlt)}" />`,
      `<script type="application/ld+json">${jsonLd}</script>`,
    ];
    return lines.join('\n    ');
  }

  function injectOgMetaIntoHtml(html: string, tags: string): string {
    const stripped = html
      .replace(/<title>[\s\S]*?<\/title>/i, '')
      .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '')
      .replace(/<meta\s+(?:name|property)=["'](?:robots|description|og:[^"']+|twitter:[^"']+)["'][^>]*>\s*/gi, '');
    return stripped.replace('</head>', `    ${tags}\n  </head>`);
  }

  const distDir = path.resolve(process.cwd(), 'dist');

  app.get('/favicon.ico', (_req: Request, res: Response, next: NextFunction) => {
    const candidates = [
      path.resolve(distDir, 'favicon.ico'),
      path.resolve(process.cwd(), 'public', 'favicon.ico'),
      path.resolve(process.cwd(), 'public', 'assets', 'favicon-32x32.png'),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        res.setHeader('Content-Type', file.endsWith('.png') ? 'image/png' : 'image/x-icon');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.sendFile(file);
        return;
      }
    }
    next();
  });

  const PAGE_SHARE_META_MAP: Record<string, { titleSuffix: string; description: string; category: string }> = {
    '/music': {
      titleSuffix: 'Music',
      description: 'Stream and download official Zambian songs, albums, and curated playlists on Zedvevo.',
      category: 'MUSIC',
    },
    '/videos': {
      titleSuffix: 'Videos',
      description: 'Watch official Zedvevo music videos, live performances, and creator premieres.',
      category: 'VIDEOS',
    },
    '/podcasts': {
      titleSuffix: 'Podcasts',
      description: 'Listen to official creator shows, interviews, and podcasts on Zedvevo.',
      category: 'PODCASTS',
    },
    '/artists': {
      titleSuffix: 'Artists & Creators',
      description: 'Discover verified Zambian artists, producers, labels, and creators on Zedvevo.',
      category: 'ARTISTS',
    },
    '/feed': {
      titleSuffix: 'Creator Feed',
      description: 'Follow creator updates, announcements, and community posts on Zedvevo.',
      category: 'FEED',
    },
    '/upload': {
      titleSuffix: 'Upload Song or Video',
      description: 'Upload and publish your songs or music videos directly to Zedvevo.',
      category: 'UPLOAD STUDIO',
    },
    '/studio': {
      titleSuffix: 'Artist & Creator Studio',
      description: 'Manage your uploads, analytics, releases, and creator tools on Zedvevo.',
      category: 'CREATOR STUDIO',
    },
    '/library': {
      titleSuffix: 'Library & Downloads',
      description: 'Access your saved tracks, playlists, and offline downloads on Zedvevo.',
      category: 'LIBRARY',
    },
    '/video-download': {
      titleSuffix: 'Video Downloader',
      description: 'Prepare and download supported Zedvevo and shared video links quickly.',
      category: 'VIDEO DOWNLOADER',
    },
    '/profile': {
      titleSuffix: 'Profile & Account',
      description: 'Manage your Zedvevo creator profile, settings, and releases.',
      category: 'PROFILE',
    },
    '/admin': {
      titleSuffix: 'Admin Control Panel',
      description: 'Zedvevo administration, live pricing, analytics, and platform operations.',
      category: 'ADMIN',
    },
  };

  function resolvePublicPageShareMeta(pagePath: string): ShareMetaRecord | null {
    const entry = PAGE_SHARE_META_MAP[pagePath];
    if (!entry) return null;
    const sharingCfg = readSharingConfig();
    const appName = sharingCfg.siteName || 'Zedvevo';
    const image = sharingCfg.defaultLogoUrl || '/assets/zedvevo-icon-512.png';
    return {
      type: 'home',
      id: pagePath.slice(1) || 'home',
      slug: pagePath.slice(1) || 'home',
      title: `${entry.titleSuffix} — ${appName}`,
      description: entry.description,
      creatorName: appName,
      thumbnailUrl: image,
      ogImageUrl: image,
      imageAlt: `${entry.titleSuffix} — ${appName}`,
      category: entry.category,
      updatedAt: sharingCfg.updatedAt || '2026-01-01T00:00:00.000Z',
    };
  }

  app.get(
    [
      '/video/:slug',
      '/post/:slug',
      '/song/:slug',
      '/album/:slug',
      '/playlist/:slug',
      '/podcast/:slug',
      '/episode/:slug',
      '/artist/:slug',
      '/profile/:slug',
      '/nominee/:slug',
      '/awards/nominee/:slug',
      '/awards/:slug',
      '/awards',
      '/music',
      '/videos',
      '/podcasts',
      '/artists',
      '/feed',
      '/upload',
      '/studio',
      '/library',
      '/video-download',
      '/profile',
      '/admin',
      '/',
    ],
    safeAsync(async (req: Request, res: Response, next: NextFunction) => {
      try {
        let shareType: ShareContentType = 'home';
        let shareKey = 'home';
        let canonicalPath = req.path;
        const pageMetaOverride = resolvePublicPageShareMeta(req.path);

        if (req.path.startsWith('/video/')) {
          shareType = 'video';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/post/')) {
          shareType = 'post';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/song/')) {
          shareType = 'song';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/album/')) {
          shareType = 'album';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/playlist/')) {
          shareType = 'playlist';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/podcast/')) {
          shareType = 'podcast';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/episode/')) {
          shareType = 'episode';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/artist/')) {
          shareType = 'artist';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/profile/')) {
          shareType = 'profile';
          shareKey = String(req.params.slug || '');
        } else if (req.path.startsWith('/awards/nominee/') || req.path.startsWith('/nominee/')) {
          shareType = 'nominee';
          shareKey = String(req.params.slug || '');
        } else if (req.path === '/awards' || req.path.startsWith('/awards/')) {
          shareType = 'awards';
          shareKey = String(req.params.slug || 'awards');
        } else if (typeof req.query.shareVideo === 'string' && req.query.shareVideo.trim()) {
          shareType = 'video';
          shareKey = req.query.shareVideo.trim();
          canonicalPath = `/video/${encodeURIComponent(shareKey)}`;
        } else if (
          (typeof req.query.v === 'string' && extractYouTubeId(req.query.v)) ||
          (typeof req.query.watch === 'string' && extractYouTubeId(req.query.watch)) ||
          (typeof req.query.youtube === 'string' && extractYouTubeId(req.query.youtube))
        ) {
          const rawYt = String(req.query.v || req.query.watch || req.query.youtube || '').trim();
          const ytId = extractYouTubeId(rawYt)!;
          shareType = 'video';
          shareKey = ytId;
          canonicalPath = `/video/${encodeURIComponent(ytId)}`;
        } else if (typeof req.query.sharePost === 'string' && req.query.sharePost.trim()) {
          shareType = 'post';
          shareKey = req.query.sharePost.trim();
          canonicalPath = `/post/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareSong === 'string' && req.query.shareSong.trim()) {
          shareType = 'song';
          shareKey = req.query.shareSong.trim();
          canonicalPath = `/song/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareAlbum === 'string' && req.query.shareAlbum.trim()) {
          shareType = 'album';
          shareKey = req.query.shareAlbum.trim();
          canonicalPath = `/album/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.sharePlaylist === 'string' && req.query.sharePlaylist.trim()) {
          shareType = 'playlist';
          shareKey = req.query.sharePlaylist.trim();
          canonicalPath = `/playlist/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.sharePodcast === 'string' && req.query.sharePodcast.trim()) {
          shareType = 'podcast';
          shareKey = req.query.sharePodcast.trim();
          canonicalPath = `/podcast/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareEpisode === 'string' && req.query.shareEpisode.trim()) {
          shareType = 'episode';
          shareKey = req.query.shareEpisode.trim();
          canonicalPath = `/episode/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareArtist === 'string' && req.query.shareArtist.trim()) {
          shareType = 'artist';
          shareKey = req.query.shareArtist.trim();
          canonicalPath = `/artist/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareProfile === 'string' && req.query.shareProfile.trim()) {
          shareType = 'profile';
          shareKey = req.query.shareProfile.trim();
          canonicalPath = `/profile/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareNominee === 'string' && req.query.shareNominee.trim()) {
          shareType = 'nominee';
          shareKey = req.query.shareNominee.trim();
          canonicalPath = `/nominee/${encodeURIComponent(shareKey)}`;
        } else if (typeof req.query.shareAwards === 'string' && req.query.shareAwards.trim()) {
          shareType = 'awards';
          shareKey = req.query.shareAwards.trim();
          canonicalPath = `/awards/${encodeURIComponent(shareKey)}`;
        } else if (req.query.tab === 'awards') {
          shareType = 'awards';
          shareKey = 'awards';
          canonicalPath = '/awards';
        }

        const isExplicitEntity = shareType !== 'home' && shareType !== 'awards';
        const resolved = pageMetaOverride || (await resolvePublicShareMeta(shareType, shareKey));
        const isMissingOrPrivate = isExplicitEntity && !resolved;
        const meta = resolved || (await resolvePublicShareMeta('home', 'home'));
        if (!meta) {
          next();
          return;
        }

        const htmlPath = isProd ? path.join(distDir, 'index.html') : path.resolve(process.cwd(), 'index.html');
        if (!fs.existsSync(htmlPath)) {
          next();
          return;
        }
        let template = await fs.promises.readFile(htmlPath, 'utf8');
        if (options.transformHtml) {
          template = await options.transformHtml(req.originalUrl, template);
        }
        const origin = resolvePublicRequestOrigin(req);
        const tags = buildShareHtmlTags(meta, origin, canonicalPath, { noindex: isMissingOrPrivate });
        const output = injectOgMetaIntoHtml(template, tags);
        res
          .status(isMissingOrPrivate ? 404 : 200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            Pragma: 'no-cache',
            Expires: '0',
            'Surrogate-Control': 'no-store',
            'CDN-Cache-Control': 'no-store',
            'Vercel-CDN-Cache-Control': 'no-store',
          })
          .end(output);
      } catch {
        next();
      }
    })
  );

  if (typeof options.postApiFallback === 'function') {
    options.postApiFallback(app);
  }

  interface StoredSupabaseSecretConfig {
    url?: string;
    secretKey?: string;
    updatedBy?: string;
    updatedAt?: string;
  }

  const loadLocalSupabaseSecretConfig = (): StoredSupabaseSecretConfig | null => {
    try {
      if (fs.existsSync(SUPABASE_CONFIG_FILE)) {
        const dec = decryptConfigJson<StoredSupabaseSecretConfig>(
          fs.readFileSync(SUPABASE_CONFIG_FILE, 'utf8')
        );
        if (dec && typeof dec === 'object') return dec;
      }
    } catch {
      // Ignore unreadable local config
    }
    return null;
  };

  const saveLocalSupabaseSecretConfig = (payload: StoredSupabaseSecretConfig): void => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const encrypted = encryptConfigJson(payload);
      const tmpFile = `${SUPABASE_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpFile, encrypted, { mode: 0o600 });
      fs.renameSync(tmpFile, SUPABASE_CONFIG_FILE);
    } catch {
      // Ignore read-only filesystem on serverless
    }
  };

  const clearLocalSupabaseSecretConfig = (): void => {
    try {
      if (fs.existsSync(SUPABASE_CONFIG_FILE)) {
        fs.unlinkSync(SUPABASE_CONFIG_FILE);
      }
    } catch {
      // Ignore unlink error
    }
  };

  const isManualDisconnectFlagOnDisk = (): boolean => {
    try {
      return fs.existsSync(SUPABASE_DISCONNECTED_FLAG_FILE);
    } catch {
      return false;
    }
  };

  const writeManualDisconnectFlag = (disconnected: boolean): void => {
    setSupabaseManualDisconnect(disconnected);
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      if (disconnected) {
        fs.writeFileSync(SUPABASE_DISCONNECTED_FLAG_FILE, new Date().toISOString(), { mode: 0o600 });
      } else if (fs.existsSync(SUPABASE_DISCONNECTED_FLAG_FILE)) {
        fs.unlinkSync(SUPABASE_DISCONNECTED_FLAG_FILE);
      }
    } catch {
      // Ignore read-only filesystem on serverless
    }
  };

  // Respect explicit manual disconnect flag if an admin clicked Disconnect; otherwise keep connected forever
  if (isManualDisconnectFlagOnDisk()) {
    setSupabaseManualDisconnect(true);
  } else {
    const initialSavedSupabase = loadLocalSupabaseSecretConfig();
    if (initialSavedSupabase?.secretKey) {
      setRuntimeSupabaseWriteConfig({
        url: initialSavedSupabase.url,
        secretKey: initialSavedSupabase.secretKey,
      });
    }
  }

  const hydrateSupabaseSecretConfig = async (authToken?: string): Promise<void> => {
    // Never auto-reconnect if admin explicitly clicked Disconnect
    if (isSupabaseManualDisconnect() || isManualDisconnectFlagOnDisk()) {
      setSupabaseManualDisconnect(true);
      return;
    }
    const local = loadLocalSupabaseSecretConfig();
    if (local?.secretKey) {
      setRuntimeSupabaseWriteConfig({ url: local.url, secretKey: local.secretKey });
      return;
    }
    // Never clear an already-active in-memory key if remote lookup returns empty or fails
    const remote = await readServerConfigFromFirestore<StoredSupabaseSecretConfig>('supabase', authToken).catch(() => null);
    if (remote?.secretKey) {
      setRuntimeSupabaseWriteConfig({ url: remote.url, secretKey: remote.secretKey });
      saveLocalSupabaseSecretConfig(remote);
    }
  };

  app.get(
    '/api/supabase/status',
    safeAsync(async (_req: Request, res: Response) => {
      const cfg = getServerSupabaseConfig();
      res.json({
        ok: true,
        configured: cfg.configured,
        writeConfigured: cfg.writeConfigured,
        writeKeyKind: cfg.writeKeyKind,
        secretSource: cfg.secretSource,
        detectedSecretEnvName: cfg.detectedSecretEnvName,
        publicPrefixedSecretWarning: cfg.publicPrefixedSecretWarning,
        vercelEnv: process.env.VERCEL_ENV || null,
        url: cfg.url,
        mediaBucket: SUPABASE_MEDIA_BUCKET,
        firebaseCatalogDisconnected: true,
        tables: [...SUPABASE_TABLES],
      });
    })
  );

  app.get(
    '/api/admin/supabase/status',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can inspect Supabase status.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const status = await getSupabaseAdminStatus();
      res.json(status);
    })
  );

  app.post(
    '/api/admin/supabase/config',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can configure the Supabase write key.' });
        return;
      }
      const body = (req.body || {}) as { secretKey?: string; url?: string };
      const currentCfg = getServerSupabaseConfig();
      const targetUrl = typeof body.url === 'string' && body.url.trim() ? body.url.trim() : currentCfg.url;
      const rawKey = typeof body.secretKey === 'string' ? body.secretKey : '';
      if (!rawKey.trim()) {
        res.status(400).json({ error: 'Enter your Supabase Secret Key (sb_secret_... or service_role JWT).' });
        return;
      }
      const verification = await verifySupabaseWriteKey(targetUrl, rawKey);
      if (!verification.ok) {
        res.status(400).json({
          ok: false,
          error: verification.message,
          writeKeyKind: verification.kind,
        });
        return;
      }
      const stored: StoredSupabaseSecretConfig = {
        url: verification.cleanUrl,
        secretKey: verification.cleanKey,
        updatedBy: req.userEmail || req.uid || 'admin',
        updatedAt: new Date().toISOString(),
      };
      writeManualDisconnectFlag(false);
      setRuntimeSupabaseWriteConfig({ url: stored.url, secretKey: stored.secretKey });
      saveLocalSupabaseSecretConfig(stored);
      const remoteRes = await writeServerConfigToFirestoreDetailed(
        'supabase',
        stored,
        req.userEmail || req.uid || 'admin',
        req.authToken
      );
      const isServerless = Boolean(
        process.env.VERCEL ||
          process.env.VERCEL_ENV ||
          process.env.AWS_LAMBDA_FUNCTION_NAME ||
          process.env.LAMBDA_TASK_ROOT
      );
      const status = await getSupabaseAdminStatus();
      res.json({
        ok: true,
        persistedToFirestore: remoteRes.ok,
        status,
        message: remoteRes.ok
          ? 'Supabase write key verified, encrypted, and saved.'
          : isServerless
            ? 'Verified and active for this warm serverless instance only. Add SUPABASE_SECRET_KEY in Vercel → Settings → Environment Variables (Production checked) and Redeploy so it persists across every cold start for all users.'
            : 'Supabase write key verified and encrypted on this server.',
      });
    })
  );

  app.post(
    '/api/admin/supabase/migrate-media',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can migrate media to Supabase Storage.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const result = await migrateLocalUploadsToSupabaseStorage(UPLOADS_DIR);
      if (!result.ok && result.uploaded.length === 0 && result.skipped.length === 0) {
        res.status(503).json(result);
        return;
      }
      res.json({ ...result, bucket: SUPABASE_MEDIA_BUCKET });
    })
  );

  app.post(
    '/api/admin/supabase/auth-sync',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req) || !req.userEmail) {
        res.status(403).json({ error: 'Only verified administrators can sync their Supabase Auth account.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const body = (req.body || {}) as { password?: string };
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < 8) {
        res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
        return;
      }
      const result = await syncAdminUserToSupabaseAuth(req.userEmail, password);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    })
  );

  app.delete(
    '/api/admin/supabase/config',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can clear the saved Supabase write key.' });
        return;
      }
      writeManualDisconnectFlag(true);
      setRuntimeSupabaseWriteConfig({});
      clearLocalSupabaseSecretConfig();
      if (!DISABLE_FIRESTORE_DB) {
        const adminDb = getAdminFirestore();
        if (adminDb) {
          await adminDb.collection('serverConfig').doc('supabase').delete().catch(() => {});
        }
      }
      const status = await getSupabaseAdminStatus();
      res.json({ ok: true, status });
    })
  );

  app.post(
    '/api/admin/supabase/push',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can push data to Supabase.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const sbToken = extractSupabaseToken(req);
      const body = (req.body || {}) as {
        collections?: Record<string, unknown>;
      };
      const rawCollections =
        body.collections && typeof body.collections === 'object' && !Array.isArray(body.collections)
          ? body.collections
          : null;
      if (!rawCollections) {
        res.status(400).json({ error: 'Request must include a collections object.' });
        return;
      }
      const sanitized: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {};
      for (const [tableName, items] of Object.entries(rawCollections)) {
        if (!isValidSupabaseTable(tableName)) continue;
        if (!Array.isArray(items)) continue;
        sanitized[tableName] = items
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
          .slice(0, 1000);
      }
      // Protect server-authoritative award vote counts from stale browser push overwrites
      const parseAwardTs = (val: unknown): number => {
        if (typeof val === 'string') {
          const ms = Date.parse(val);
          return Number.isNaN(ms) ? 0 : ms;
        }
        if (val && typeof val === 'object') {
          const o = val as { seconds?: number; _seconds?: number };
          const sec = typeof o.seconds === 'number' ? o.seconds : typeof o._seconds === 'number' ? o._seconds : null;
          if (sec !== null && Number.isFinite(sec)) return sec * 1000;
        }
        return 0;
      };
      for (const protectedTbl of ['awards_campaigns', 'award_categories', 'award_nominees'] as const) {
        const incomingRows = sanitized[protectedTbl];
        if (!incomingRows || incomingRows.length === 0) continue;
        const existingRows = await listSupabaseRows(protectedTbl, 1000, { userAccessToken: sbToken }).catch(() => []);
        if (existingRows.length === 0) continue;
        const existingById = new Map<string, Record<string, unknown>>();
        for (const row of existingRows) {
          const rid = String(row.id || '').trim();
          if (rid) existingById.set(rid, row);
        }
        const filtered = incomingRows.filter((item) => {
          const rid = String(item.id || '').trim();
          if (!rid) return true;
          const existing = existingById.get(rid);
          if (!existing) return true;
          const exTs = parseAwardTs(existing.updatedAt || existing.updated_at);
          const inTs = parseAwardTs(item.updatedAt || item.updated_at);
          return !(exTs > inTs);
        });
        if (filtered.length > 0) sanitized[protectedTbl] = filtered;
        else delete sanitized[protectedTbl];
      }
      const result = await pushBatchToSupabase(sanitized, { userAccessToken: sbToken });
      if (!result.ok && result.totalPushed === 0 && result.error) {
        res.status(503).json(result);
        return;
      }
      publicCatalogCache = null;
      if (sanitized.app_settings) {
        cachedUploadPricing = null;
      }
      broadcastBatchMutation(sanitized, 'UPDATE');
      res.json(result);
    })
  );

  app.post(
    '/api/admin/supabase/delete',
    requireFirebaseAuth,
    adminRateLimiter,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!isVerifiedAdminRequest(req)) {
        res.status(403).json({ error: 'Only verified administrators can delete rows from Supabase.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const sbToken = extractSupabaseToken(req);
      const body = (req.body || {}) as { table?: string; id?: string };
      const table = typeof body.table === 'string' ? body.table.trim() : '';
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!isValidSupabaseTable(table) || !id) {
        res.status(400).json({ error: 'Valid table name and record id are required.' });
        return;
      }
      const result = await deleteRowFromSupabase(table, id, { userAccessToken: sbToken });
      if (!result.ok) {
        res.status(503).json(result);
        return;
      }
      publicCatalogCache = null;
      broadcastRealtimeEvent({ table, eventType: 'DELETE', id, record: null });
      res.json(result);
    })
  );

  // Authenticated, ownership-verified single-record writer so artists/creators sync uploads to Supabase in real time
  const USER_OWNED_SUPABASE_TABLES = new Set<SupabaseTableName>([
    'public_profiles',
    'artist_profiles',
    'music_tracks',
    'albums',
    'playlists',
    'videos',
    'feed_posts',
  ]);
  const ALLOWED_NON_ADMIN_ROLES = new Set(['listener', 'artist', 'creator', 'label', 'influencer']);

  app.post(
    '/api/supabase/upsert',
    requireFirebaseAuth,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ error: 'Sign-in required.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      const body = (req.body || {}) as {
        table?: string;
        record?: Record<string, unknown>;
        uploadAuthToken?: string;
      };
      const table = typeof body.table === 'string' ? body.table.trim() : '';
      const record = body.record && typeof body.record === 'object' && !Array.isArray(body.record) ? body.record : null;
      if (!isValidSupabaseTable(table) || !record) {
        res.status(400).json({ error: 'Valid table name and record object are required.' });
        return;
      }
      const isAdminCaller = isVerifiedAdminRequest(req);
      if (!isAdminCaller) {
        if (!USER_OWNED_SUPABASE_TABLES.has(table)) {
          res.status(403).json({ error: 'Only administrators can write to this table.' });
          return;
        }
        const ownerFields =
          table === 'public_profiles' || table === 'artist_profiles'
            ? [record.uid, record.id]
            : table === 'playlists'
              ? [record.ownerId]
              : table === 'feed_posts'
                ? [record.userId]
                : [record.artistId, record.userId];
        const ownsRecord = ownerFields.some((v) => typeof v === 'string' && v.trim() === req.uid);
        if (!ownsRecord) {
          res.status(403).json({ error: 'You can only sync records that belong to your account.' });
          return;
        }
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      let recordToWrite: Record<string, unknown> = record;
      let verifiedPaymentRefForPublish: string | null = null;
      if (!isAdminCaller) {
        const recordId = String(record.id || record.uid || '').trim();
        if (!recordId) {
          res.status(400).json({ error: 'Record id or uid is required.' });
          return;
        }
        const existing = await fetchExistingSupabasePayload(table, recordId, { userAccessToken: sbToken });
        if (existing) {
          const existingOwners =
            table === 'public_profiles' || table === 'artist_profiles'
              ? [existing.uid, existing.id]
              : table === 'playlists'
                ? [existing.ownerId]
                : table === 'feed_posts'
                  ? [existing.userId]
                  : [existing.artistId, existing.userId];
          const ownsExisting = existingOwners.some((v) => typeof v === 'string' && v.trim() === req.uid);
          if (!ownsExisting) {
            res.status(403).json({ error: 'You cannot overwrite a record owned by another account.' });
            return;
          }
        } else if (table === 'music_tracks' || table === 'videos') {
          // Enforce Lipila payment verification (or active 1-year membership / zero-fee admin promo) on NEW music/video inserts
          const expectedMediaType: 'song' | 'video' = table === 'videos' ? 'video' : 'song';
          const livePricing = await getDynamicUploadPricing(sbToken || req.authToken, true);
          const requiredFee = expectedMediaType === 'video' ? livePricing.effectiveVideoFeeZmw : livePricing.effectiveSongFeeZmw;
          const activeMembership = await getArtistMembership(req.uid).catch(() => null);
          const hasFreeMembership = Boolean(
            activeMembership && isMembershipRecordActive(activeMembership) && activeMembership.freeUploadsEnabled !== false
          );
          if (requiredFee > 0 && !hasFreeMembership) {
            const candidateToken =
              typeof body.uploadAuthToken === 'string' && body.uploadAuthToken.trim()
                ? body.uploadAuthToken.trim()
                : typeof record.uploadAuthToken === 'string' && record.uploadAuthToken.trim()
                  ? record.uploadAuthToken.trim()
                  : '';
            if (candidateToken) {
              const proofCheck = await verifyUploadAuthTokenWithStore(candidateToken, req.uid, expectedMediaType, {
                currentRequiredFeeZmw: requiredFee,
                authToken: req.authToken,
                allowContentId: recordId,
              });
              if (!proofCheck.ok || !proofCheck.payload) {
                res.status(402).json({
                  error:
                    proofCheck.error ||
                    `Upload rejected: Lipila payment (K${requiredFee} ZMW) must be verified before publishing this ${expectedMediaType}.`,
                });
                return;
              }
              verifiedPaymentRefForPublish = proofCheck.payload.paymentReference;
            } else {
              const refCandidate = typeof record.paymentReference === 'string' ? record.paymentReference.trim() : '';
              if (!refCandidate) {
                res.status(402).json({
                  error: `Upload rejected: Verified Lipila payment (K${requiredFee} ZMW) is required before publishing this ${expectedMediaType}.`,
                });
                return;
              }
              const mergedLedger = await mergeLedgerWithSupabase(req.authToken);
              const matchedTx = mergedLedger.transactions[refCandidate];
              if (!matchedTx || matchedTx.userId !== req.uid || matchedTx.uploadType !== expectedMediaType) {
                res.status(402).json({
                  error: `Upload rejected: Payment reference ${refCandidate} could not be verified for this ${expectedMediaType}.`,
                });
                return;
              }
              if (matchedTx.status !== 'paid' || !matchedTx.verifiedAt) {
                res.status(402).json({
                  error:
                    matchedTx.failureReason ||
                    `Upload rejected: Lipila payment status is "${matchedTx.status}". Your ${expectedMediaType} was not published.`,
                });
                return;
              }
              if (matchedTx.consumedByMedia && !matchedTx.mediaProcessingFailed && matchedTx.contentId !== recordId) {
                res.status(402).json({
                  error: 'This payment receipt has already been used for another upload.',
                });
                return;
              }
              verifiedPaymentRefForPublish = matchedTx.paymentReference;
            }
          }
        }
        const requestedSelfRole =
          typeof record.role === 'string' && ALLOWED_NON_ADMIN_ROLES.has(record.role.trim())
            ? record.role.trim()
            : null;
        // Preserve admin-controlled fields and prevent privilege escalation from client payloads
        recordToWrite = {
          ...(existing || {}),
          ...record,
          id: recordId,
          ...(table === 'public_profiles'
            ? {
                uid: req.uid,
                id: req.uid,
                role:
                  existing?.role === 'admin'
                    ? 'admin'
                    : requestedSelfRole || (typeof existing?.role === 'string' ? existing.role : 'listener'),
                verified: Boolean(existing?.verified ?? false),
                featured: Boolean(existing?.featured ?? false),
                followersCount: Number(existing?.followersCount ?? 0),
                followingCount: Number(existing?.followingCount ?? 0),
                followerIds: Array.isArray(existing?.followerIds) ? existing.followerIds : [],
                followingIds: Array.isArray(existing?.followingIds) ? existing.followingIds : [],
                ...(typeof existing?.avatarUrl === 'string' &&
                existing.avatarUrl.trim() &&
                !(typeof record.avatarUrl === 'string' && record.avatarUrl.trim())
                  ? { avatarUrl: existing.avatarUrl.trim() }
                  : {}),
                ...(typeof existing?.coverUrl === 'string' &&
                existing.coverUrl.trim() &&
                !(typeof record.coverUrl === 'string' && record.coverUrl.trim())
                  ? { coverUrl: existing.coverUrl.trim() }
                  : {}),
              }
            : table === 'artist_profiles'
              ? {
                  uid: req.uid,
                  id: req.uid,
                  followersCount: Number(existing?.followersCount ?? 0),
                  followingCount: Number(existing?.followingCount ?? 0),
                  followerIds: Array.isArray(existing?.followerIds) ? existing.followerIds : [],
                  ...(typeof existing?.avatarUrl === 'string' &&
                  existing.avatarUrl.trim() &&
                  !(typeof record.avatarUrl === 'string' && record.avatarUrl.trim())
                    ? { avatarUrl: existing.avatarUrl.trim() }
                    : {}),
                }
              : table === 'music_tracks'
                ? {
                    artistId: existing?.artistId || req.uid,
                    artistName:
                      typeof existing?.artistName === 'string' && existing.artistName.trim()
                        ? existing.artistName
                        : typeof record.artistName === 'string' && record.artistName.trim()
                          ? record.artistName.trim().slice(0, 120)
                          : undefined,
                    featured: Boolean(existing?.featured ?? false),
                    ...(verifiedPaymentRefForPublish
                      ? { paymentReference: verifiedPaymentRefForPublish, isPaidPublish: true }
                      : {}),
                  }
              : table === 'albums' || table === 'videos'
                ? {
                    artistId: existing?.artistId || req.uid,
                    artistName:
                      typeof existing?.artistName === 'string' && existing.artistName.trim()
                        ? existing.artistName
                        : typeof record.artistName === 'string' && record.artistName.trim()
                          ? record.artistName.trim().slice(0, 120)
                          : undefined,
                    featured: Boolean(existing?.featured ?? false),
                    ...(table === 'videos' && verifiedPaymentRefForPublish
                      ? { paymentReference: verifiedPaymentRefForPublish, isPaidPublish: true }
                      : {}),
                  }
                : table === 'playlists'
                  ? {
                      ownerId: req.uid,
                      isEditorial: Boolean(existing?.isEditorial ?? false),
                    }
                  : table === 'feed_posts'
                    ? {
                        userId: req.uid,
                        isSponsored: Boolean(existing?.isSponsored ?? false),
                      }
                    : {}),
        };
      }
      if ('uploadAuthToken' in recordToWrite) {
        recordToWrite = { ...recordToWrite };
        delete recordToWrite.uploadAuthToken;
      }
      const result = await pushBatchToSupabase({ [table]: [recordToWrite] }, { userAccessToken: sbToken });
      if (!result.ok) {
        res.status(503).json(result);
        return;
      }
      if (verifiedPaymentRefForPublish && !verifiedPaymentRefForPublish.startsWith('ZED-ADMIN-FREE-')) {
        const ledger = readLedger();
        let tx = ledger.transactions[verifiedPaymentRefForPublish];
        if (!tx) {
          const sbStore = await readLipilaTxStoreFromSupabase(req.authToken).catch(() => ({
            transactions: {} as Record<string, LipilaLedgerTransaction>,
            webhooks: [] as LipilaWebhookLog[],
          }));
          tx = sbStore.transactions[verifiedPaymentRefForPublish];
        }
        if (tx && tx.status === 'paid') {
          tx.consumedByMedia = true;
          tx.mediaProcessingFailed = false;
          tx.mediaError = undefined;
          tx.workflowStatus = 'UPLOAD_COMPLETED';
          tx.uploadProgress = 100;
          const savedId = String(recordToWrite.id || '').trim();
          if (savedId) tx.contentId = savedId;
          tx.updatedAt = new Date().toISOString();
          ledger.transactions[tx.paymentReference] = tx;
          writeLedger(ledger);
          void saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
          broadcastPaymentSync(tx);
        }
      }
      publicCatalogCache = null;
      if (table === 'app_settings') {
        cachedUploadPricing = null;
      }
      const upsertedId = String(recordToWrite.id || recordToWrite.uid || '').trim();
      if (upsertedId && table === 'music_tracks') {
        try {
          const shareStore = readShareMetaStore();
          const songSlug = String(recordToWrite.slug || slugifySharePart(`${String(recordToWrite.title || 'song')}-${upsertedId.slice(-6)}`));
          const songCover = String(
            recordToWrite.originalCoverUrl || recordToWrite.coverUrl || recordToWrite.ogImageUrl || ''
          ).trim();
          const refreshedMeta: ShareMetaRecord = {
            ...(shareStore[`id:song:${upsertedId}`] || shareStore[`song:${songSlug}`] || {}),
            type: 'song',
            id: upsertedId,
            slug: songSlug,
            title: String(recordToWrite.title || 'Zedvevo Song'),
            description: String(recordToWrite.description || recordToWrite.seoDescription || ''),
            creatorName: String(recordToWrite.artistName || 'Zedvevo Artist'),
            thumbnailUrl: songCover,
            ...(songCover ? { originalCoverUrl: songCover } : {}),
            ogImageUrl: typeof recordToWrite.ogImageUrl === 'string' ? recordToWrite.ogImageUrl : undefined,
            mobileThumbnailUrl: typeof recordToWrite.mobileThumbnailUrl === 'string' ? recordToWrite.mobileThumbnailUrl : undefined,
            imageAlt: typeof recordToWrite.imageAlt === 'string' ? recordToWrite.imageAlt : undefined,
            featuring: typeof recordToWrite.featuring === 'string' ? recordToWrite.featuring : undefined,
            producer: typeof recordToWrite.producer === 'string' ? recordToWrite.producer : undefined,
            genre: typeof recordToWrite.genre === 'string' ? recordToWrite.genre : undefined,
            duration: typeof recordToWrite.duration === 'string' ? recordToWrite.duration : undefined,
            updatedAt: String(recordToWrite.updatedAt || new Date().toISOString()),
          };
          shareStore[`song:${songSlug}`] = refreshedMeta;
          shareStore[`id:song:${upsertedId}`] = refreshedMeta;
          shareStore[`song:${upsertedId}`] = refreshedMeta;
          writeShareMetaStore(shareStore);
        } catch {
          // Non-fatal share cache refresh
        }
      }
      if (upsertedId) {
        broadcastRealtimeEvent({ table, eventType: 'UPDATE', id: upsertedId, record: recordToWrite });
      }
      res.json(result);
    })
  );

  app.post(
    '/api/supabase/delete',
    requireFirebaseAuth,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ ok: false, error: 'Sign-in required.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      const body = (req.body || {}) as { table?: string; id?: string };
      const table = typeof body.table === 'string' ? body.table.trim() : '';
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!isValidSupabaseTable(table) || !id) {
        res.status(400).json({ ok: false, error: 'Valid table name and record id are required.' });
        return;
      }
      await hydrateSupabaseSecretConfig(req.authToken);
      const isAdminCaller = isVerifiedAdminRequest(req);
      if (!isAdminCaller) {
        if (!USER_OWNED_SUPABASE_TABLES.has(table)) {
          res.status(403).json({ ok: false, error: 'Only administrators can delete records from this table.' });
          return;
        }
        const existing = await fetchExistingSupabasePayload(table, id, { userAccessToken: sbToken });
        if (existing) {
          const existingOwners =
            table === 'public_profiles' || table === 'artist_profiles'
              ? [existing.uid, existing.id]
              : table === 'playlists'
                ? [existing.ownerId]
                : table === 'feed_posts'
                  ? [existing.userId]
                  : [existing.artistId, existing.userId];
          const ownsExisting = existingOwners.some((v) => typeof v === 'string' && v.trim() === req.uid);
          if (!ownsExisting) {
            res.status(403).json({ ok: false, error: 'You can only delete records that belong to your account.' });
            return;
          }
        }
      }
      const result = await deleteRowFromSupabase(table, id, { userAccessToken: sbToken });
      if (!result.ok) {
        res.status(503).json(result);
        return;
      }
      publicCatalogCache = null;
      broadcastRealtimeEvent({ table, eventType: 'DELETE', id, record: null });
      res.json(result);
    })
  );

  // Atomic, authenticated Follow / Unfollow endpoint backed by Supabase Realtime
  app.post(
    '/api/supabase/follow',
    requireFirebaseAuth,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ ok: false, error: 'Sign in required to follow creators.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      const body = (req.body || {}) as {
        targetUid?: string;
        action?: 'follow' | 'unfollow' | 'toggle';
        displayName?: string;
        avatarUrl?: string;
      };
      const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
      if (!targetUid || targetUid.length > 160) {
        res.status(400).json({ ok: false, error: 'Valid target creator ID is required.' });
        return;
      }
      if (targetUid === req.uid) {
        res.status(400).json({ ok: false, error: 'You cannot follow your own profile.' });
        return;
      }
      const requestedAction =
        body.action === 'follow' || body.action === 'unfollow' ? body.action : 'toggle';

      await hydrateSupabaseSecretConfig(req.authToken);
      const writeCtx = resolveWriteClient(sbToken);
      if (!writeCtx) {
        res.status(503).json({
          ok: false,
          code: 'write_unconfigured',
          error: 'Supabase write access is not authenticated yet on this deployment.',
        });
        return;
      }

      const [followerExisting, targetExisting, targetArtistExisting] = await Promise.all([
        fetchExistingSupabasePayload('public_profiles', req.uid),
        fetchExistingSupabasePayload('public_profiles', targetUid),
        fetchExistingSupabasePayload('artist_profiles', targetUid),
      ]);

      const toUniqueStringIds = (val: unknown): string[] =>
        Array.isArray(val)
          ? Array.from(
              new Set(
                val
                  .map((x) => (typeof x === 'string' ? x.trim() : ''))
                  .filter((x) => x.length > 0 && x.length <= 160)
              )
            )
          : [];

      const hasFollowingList = Boolean(followerExisting && Array.isArray(followerExisting.followingIds));
      const hasFollowerList = Boolean(targetExisting && Array.isArray(targetExisting.followerIds));
      const hasArtistFollowerList = Boolean(
        targetArtistExisting && Array.isArray(targetArtistExisting.followerIds)
      );

      const prevFollowingIds = toUniqueStringIds(followerExisting?.followingIds);
      const prevFollowerIds = toUniqueStringIds(targetExisting?.followerIds);
      const prevArtistFollowerIds = toUniqueStringIds(targetArtistExisting?.followerIds);

      const isCurrentlyFollowing =
        prevFollowingIds.includes(targetUid) ||
        prevFollowerIds.includes(req.uid) ||
        prevArtistFollowerIds.includes(req.uid);

      const isTargetAdmin =
        String(targetExisting?.role || '').toLowerCase() === 'admin' ||
        Boolean(targetExisting?.isAdmin) ||
        ADMIN_EMAILS.has(String(targetExisting?.contactEmail || targetExisting?.email || '').trim().toLowerCase());

      // All registered users automatically follow admin accounts at all times.
      const willFollow = isTargetAdmin
        ? true
        : requestedAction === 'follow'
          ? true
          : requestedAction === 'unfollow'
            ? false
            : !isCurrentlyFollowing;

      const delta = willFollow === isCurrentlyFollowing ? 0 : willFollow ? 1 : -1;

      const nextFollowingIds = willFollow
        ? Array.from(new Set([...prevFollowingIds, targetUid]))
        : prevFollowingIds.filter((id) => id !== targetUid);

      const nextFollowerIds = willFollow
        ? Array.from(new Set([...prevFollowerIds, req.uid]))
        : prevFollowerIds.filter((id) => id !== req.uid);

      const nextArtistFollowerIds = willFollow
        ? Array.from(new Set([...prevArtistFollowerIds, req.uid]))
        : prevArtistFollowerIds.filter((id) => id !== req.uid);

      const prevFollowingCount = Math.max(0, Number(followerExisting?.followingCount ?? 0) || 0);
      const prevFollowersCount = Math.max(0, Number(targetExisting?.followersCount ?? 0) || 0);
      const prevArtistFollowersCount = Math.max(
        0,
        Number(targetArtistExisting?.followersCount ?? 0) || 0
      );

      const nextFollowingCount = hasFollowingList
        ? nextFollowingIds.length
        : Math.max(0, prevFollowingCount + delta);

      const nextFollowersCount = hasFollowerList
        ? nextFollowerIds.length
        : Math.max(0, prevFollowersCount + delta);

      const nextArtistFollowersCount = hasArtistFollowerList
        ? nextArtistFollowerIds.length
        : Math.max(0, prevArtistFollowersCount + delta);

      const nowIso = new Date().toISOString();

      const updatedFollowerProfile: Record<string, unknown> = {
        ...(followerExisting || {
          uid: req.uid,
          id: req.uid,
          displayName:
            (typeof body.displayName === 'string' && body.displayName.trim()) ||
            (req.userEmail ? req.userEmail.split('@')[0] : 'Zedvevo User'),
          role: 'listener',
          verified: false,
          ...(typeof body.avatarUrl === 'string' && body.avatarUrl.trim()
            ? { avatarUrl: body.avatarUrl.trim() }
            : {}),
          followersCount: 0,
          createdAt: nowIso,
        }),
        id: req.uid,
        uid: req.uid,
        followingIds: nextFollowingIds,
        followingCount: nextFollowingCount,
        updatedAt: nowIso,
      };

      const batch: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {
        public_profiles: [updatedFollowerProfile],
      };

      if (targetExisting) {
        batch.public_profiles!.push({
          ...targetExisting,
          id: targetUid,
          uid: targetUid,
          followerIds: nextFollowerIds,
          followersCount: nextFollowersCount,
          updatedAt: nowIso,
        });
      }

      if (targetArtistExisting) {
        batch.artist_profiles = [
          {
            ...targetArtistExisting,
            id: targetUid,
            uid: targetUid,
            followerIds: nextArtistFollowerIds,
            followersCount: nextArtistFollowersCount,
            updatedAt: nowIso,
          },
        ];
      }

      const pushRes = await pushBatchToSupabase(batch, { userAccessToken: sbToken });
      if (!pushRes.ok) {
        res.status(503).json({
          ok: false,
          code: 'supabase_write_failed',
          error: pushRes.error || 'Could not save follow state to Supabase.',
        });
        return;
      }
      publicCatalogCache = null;
      broadcastBatchMutation(batch, 'UPDATE');

      res.json({
        ok: true,
        following: willFollow,
        followingIds: nextFollowingIds,
        followerIds: nextFollowerIds,
        followersCount: targetExisting ? nextFollowersCount : nextArtistFollowersCount,
        followingCount: nextFollowingCount,
      });
    })
  );

  // Automatically sync a newly registered user's profile and follow all admin accounts in Supabase
  app.post(
    '/api/supabase/auto-follow-admins',
    requireFirebaseAuth,
    safeAsync(async (req: AuthenticatedRequest, res: Response) => {
      if (!req.uid) {
        res.status(401).json({ ok: false, error: 'Sign in required.' });
        return;
      }
      const sbToken = extractSupabaseToken(req);
      await hydrateSupabaseSecretConfig(req.authToken);
      const writeCtx = resolveWriteClient(sbToken);
      if (!writeCtx) {
        res.status(503).json({
          ok: false,
          code: 'write_unconfigured',
          error: 'Supabase write access is not authenticated yet on this deployment.',
        });
        return;
      }
      const writer = writeCtx.client;

      const body = (req.body || {}) as {
        profile?: Record<string, unknown>;
        artistProfile?: Record<string, unknown>;
        backfillAll?: boolean;
      };
      const incomingProfile = body.profile && typeof body.profile === 'object' ? body.profile : null;
      const incomingArtist = body.artistProfile && typeof body.artistProfile === 'object' ? body.artistProfile : null;
      const wantsBackfillAll = Boolean(body.backfillAll && isVerifiedAdminRequest(req));

      const { data: allProfileRows, error: listErr } = await writer
        .from('public_profiles')
        .select('id,role,payload')
        .limit(1000);
      if (listErr) {
        res.status(503).json({ ok: false, error: listErr.message });
        return;
      }

      const rows = Array.isArray(allProfileRows) ? allProfileRows : [];
      const toUnique = (val: unknown): string[] =>
        Array.isArray(val)
          ? Array.from(
              new Set(
                val.map((x) => (typeof x === 'string' ? x.trim() : '')).filter((x) => x.length > 0 && x.length <= 160)
              )
            )
          : [];

      const isAdminRow = (r: { id?: unknown; role?: unknown; payload?: unknown }): boolean => {
        const p = (r.payload || {}) as Record<string, unknown>;
        const role = String(p.role || r.role || '').trim().toLowerCase();
        const email = String(p.contactEmail || p.email || '').trim().toLowerCase();
        return role === 'admin' || Boolean(p.isAdmin) || (Boolean(email) && ADMIN_EMAILS.has(email));
      };

      const allAdminRows = rows.filter((r) => String(r.id || '').trim() && isAdminRow(r));
      const allAdminUids = allAdminRows.map((r) => String(r.id)).filter(Boolean);
      const otherAdminUids = allAdminUids.filter((id) => id !== req.uid);
      const existingSelfRow = rows.find((r) => String(r.id) === req.uid);
      const existingSelf = ((existingSelfRow?.payload || {}) as Record<string, unknown>) || {};
      const nowIso = new Date().toISOString();

      const prevSelfFollowing = toUnique(existingSelf.followingIds);
      const nextSelfFollowing = Array.from(new Set([...prevSelfFollowing, ...otherAdminUids]));
      const addedCount = nextSelfFollowing.length - prevSelfFollowing.length;
      const prevSelfFollowingCount = Math.max(0, Number(existingSelf.followingCount ?? 0) || 0);

      const safeDisplayName = String(
        existingSelf.displayName ||
          incomingProfile?.displayName ||
          (req.userEmail ? req.userEmail.split('@')[0] : 'Zedvevo Member')
      ).slice(0, 120);
      const selfIsAdmin =
        isVerifiedAdminRequest(req) ||
        String(existingSelf.role || '').toLowerCase() === 'admin' ||
        ADMIN_EMAILS.has(String(req.userEmail || '').trim().toLowerCase());

      const existingSelfArtist = await fetchExistingSupabasePayload('artist_profiles', req.uid).catch(() => null);
      const preservedSelfAvatar = String(
        (typeof existingSelf.avatarUrl === 'string' && existingSelf.avatarUrl.trim()) ||
          (typeof existingSelfArtist?.avatarUrl === 'string' && existingSelfArtist.avatarUrl.trim()) ||
          (typeof incomingProfile?.avatarUrl === 'string' && incomingProfile.avatarUrl.trim()) ||
          ''
      ).trim();

      const selfPayload: Record<string, unknown> = {
        ...existingSelf,
        uid: req.uid,
        id: req.uid,
        displayName: safeDisplayName,
        role: selfIsAdmin
          ? 'admin'
          : existingSelf.role ||
            (typeof incomingProfile?.role === 'string' && incomingProfile.role !== 'admin'
              ? incomingProfile.role
              : 'listener'),
        verified: Boolean(existingSelf.verified ?? selfIsAdmin),
        featured: Boolean(existingSelf.featured ?? false),
        ...(preservedSelfAvatar ? { avatarUrl: preservedSelfAvatar } : {}),
        bio: existingSelf.bio || (typeof incomingProfile?.bio === 'string' ? incomingProfile.bio.slice(0, 1000) : ''),
        genre: existingSelf.genre || (typeof incomingProfile?.genre === 'string' ? incomingProfile.genre.slice(0, 80) : ''),
        country: existingSelf.country || (typeof incomingProfile?.country === 'string' ? incomingProfile.country.slice(0, 80) : ''),
        city: existingSelf.city || (typeof incomingProfile?.city === 'string' ? incomingProfile.city.slice(0, 80) : ''),
        location: existingSelf.location || (typeof incomingProfile?.location === 'string' ? incomingProfile.location.slice(0, 160) : ''),
        followersCount: Math.max(0, Number(existingSelf.followersCount ?? 0) || 0),
        followerIds: toUnique(existingSelf.followerIds),
        followingIds: nextSelfFollowing,
        followingCount: nextSelfFollowing.length,
        createdAt: existingSelf.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const profileUpdatesById = new Map<string, Record<string, unknown>>();
      // Always persist self when new, incoming draft provided, or missing any admin follow
      if (!existingSelfRow || incomingProfile || addedCount > 0) {
        profileUpdatesById.set(req.uid, selfPayload);
      }
      const artistBatch: Record<string, unknown>[] = [];

      if (incomingArtist && ['artist', 'creator', 'label', 'influencer'].includes(String(selfPayload.role || ''))) {
        const existingArtist = await fetchExistingSupabasePayload('artist_profiles', req.uid);
        if (!existingArtist) {
          artistBatch.push({
            uid: req.uid,
            id: req.uid,
            artistName: String(incomingArtist.artistName || safeDisplayName).slice(0, 120),
            genre: String(incomingArtist.genre || selfPayload.genre || 'Music').slice(0, 80),
            country: String(incomingArtist.country || selfPayload.country || 'Zambia').slice(0, 80),
            city: String(incomingArtist.city || selfPayload.city || 'Lusaka').slice(0, 80),
            bio: String(incomingArtist.bio || selfPayload.bio || '').slice(0, 1000),
            avatarUrl: String(incomingArtist.avatarUrl || selfPayload.avatarUrl || ''),
            verified: false,
            followersCount: 0,
            followingCount: selfPayload.followingCount,
            followerIds: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }

      const targetFollowersToAddByAdmin = new Map<string, Set<string>>();
      for (const aid of otherAdminUids) {
        const set = targetFollowersToAddByAdmin.get(aid) || new Set<string>();
        set.add(req.uid);
        targetFollowersToAddByAdmin.set(aid, set);
      }

      let backfilledUsersCount = 0;
      if (wantsBackfillAll && allAdminUids.length > 0) {
        for (const uRow of rows) {
          const uid = String(uRow.id || '').trim();
          if (!uid || uid === req.uid) continue;
          const up = (uRow.payload || {}) as Record<string, unknown>;
          const neededAdmins = allAdminUids.filter((aid) => aid !== uid);
          const prevF = toUnique(up.followingIds);
          const nextF = Array.from(new Set([...prevF, ...neededAdmins]));
          const diff = nextF.length - prevF.length;
          if (diff > 0) {
            backfilledUsersCount += 1;
            const prevCount = Math.max(0, Number(up.followingCount ?? 0) || 0);
            profileUpdatesById.set(uid, {
              ...up,
              id: uid,
              uid,
              followingIds: nextF,
              followingCount: nextF.length,
              updatedAt: nowIso,
            });
          }
          for (const aid of neededAdmins) {
            const set = targetFollowersToAddByAdmin.get(aid) || new Set<string>();
            set.add(uid);
            targetFollowersToAddByAdmin.set(aid, set);
          }
        }
      }

      for (const aRow of allAdminRows) {
        const aid = String(aRow.id);
        const addSet = targetFollowersToAddByAdmin.get(aid);
        if (!addSet || addSet.size === 0) continue;
        const base = profileUpdatesById.get(aid) || { ...((aRow.payload || {}) as Record<string, unknown>) };
        const prevFollowers = toUnique(base.followerIds);
        const nextFollowers = Array.from(new Set([...prevFollowers, ...Array.from(addSet)]));
        const fDiff = nextFollowers.length - prevFollowers.length;
        if (fDiff > 0) {
          const prevCount = Math.max(0, Number(base.followersCount ?? 0) || 0);
          profileUpdatesById.set(aid, {
            ...base,
            id: aid,
            uid: aid,
            followerIds: nextFollowers,
            followersCount: Math.max(nextFollowers.length, prevCount + fDiff),
            updatedAt: nowIso,
          });
        }
      }

      const profileBatch = Array.from(profileUpdatesById.values());
      if (profileBatch.length > 0 || artistBatch.length > 0) {
        const pushRes = await pushBatchToSupabase(
          {
            ...(profileBatch.length > 0 ? { public_profiles: profileBatch } : {}),
            ...(artistBatch.length > 0 ? { artist_profiles: artistBatch } : {}),
          },
          { userAccessToken: sbToken }
        );
        if (!pushRes.ok) {
          res.status(503).json({ ok: false, error: pushRes.error || 'Could not auto-follow admin accounts.' });
          return;
        }
        publicCatalogCache = null;
        broadcastBatchMutation({
          ...(profileBatch.length > 0 ? { public_profiles: profileBatch } : {}),
          ...(artistBatch.length > 0 ? { artist_profiles: artistBatch } : {}),
        }, 'UPDATE');
      }

      res.json({
        ok: true,
        followedAdminIds: otherAdminUids,
        followingIds: nextSelfFollowing,
        followingCount: selfPayload.followingCount,
        backfilledUsersCount,
      });
    })
  );

  // =========================================================================
  // REAL DATABASE ADMIN CRUD, PERMANENT SONG DELETION & UNIFIED ACTIVITY LOGS
  // =========================================================================

  interface ServerActivityEntry {
    id: string;
    userId: string;
    actionType: string;
    affectedRecordId: string;
    targetType?: string;
    previousValues?: string;
    newValues?: string;
    details?: string;
    adminId?: string;
    timestamp: string;
    createdAt: string;
  }

  let inMemoryActivityLogs: ServerActivityEntry[] | null = null;

  function readServerActivityLogs(): ServerActivityEntry[] {
    if (inMemoryActivityLogs) return inMemoryActivityLogs;
    try {
      if (fs.existsSync(ACTIVITY_LOGS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ACTIVITY_LOGS_FILE, 'utf8'));
        if (Array.isArray(parsed)) {
          inMemoryActivityLogs = parsed.slice(-500);
          return inMemoryActivityLogs;
        }
      }
    } catch {
      // Fallback to empty array
    }
    inMemoryActivityLogs = [];
    return inMemoryActivityLogs;
  }

  function appendServerActivityLogLocal(entry: ServerActivityEntry): void {
    const existing = readServerActivityLogs();
    const next = [entry, ...existing.filter((x) => x.id !== entry.id)].slice(0, 500);
    inMemoryActivityLogs = next;
    try {
      ensureDataDir();
      const tmp = `${ACTIVITY_LOGS_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
      fs.renameSync(tmp, ACTIVITY_LOGS_FILE);
    } catch {
      // Non-fatal on ephemeral filesystem
    }
  }

  function safeFirestoreDocId(raw: string): string {
    return raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 150);
  }

  async function writeFirestoreDocumentRest(params: {
    collectionName: string;
    docId: string;
    fields: Record<string, unknown>;
    authToken?: string;
    serverTimestampFields?: string[];
    createOnly?: boolean;
  }): Promise<{ ok: boolean; status?: number; error?: string }> {
    if (DISABLE_FIRESTORE_DB) return { ok: true };
    const cleanDocId = safeFirestoreDocId(params.docId);
    if (!cleanDocId || !firebaseProjectId || !firestoreDatabaseId) {
      return { ok: false, error: 'Missing Firestore project/doc identifier.' };
    }
    const adminDb = getAdminSdkStatus().credentialSource === 'service_account_env' ? getAdminFirestore() : null;
    if (adminDb) {
      try {
        const payload: Record<string, unknown> = { ...params.fields };
        for (const tsField of params.serverTimestampFields || []) {
          payload[tsField] = FieldValue.serverTimestamp();
        }
        await adminDb.collection(params.collectionName).doc(cleanDocId).set(payload, { merge: true });
        return { ok: true };
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!params.authToken) {
      return { ok: false, status: 401, error: 'Missing Firebase auth token for database write.' };
    }
    const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/${params.collectionName}/${cleanDocId}`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
    const encodedFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params.fields)) {
      if (v === undefined) continue;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && (k === 'createdAt' || k === 'updatedAt')) {
        encodedFields[k] = { timestampValue: new Date(v).toISOString() };
      } else {
        encodedFields[k] = encodeFirestoreValue(v);
      }
    }
    const writeObj: Record<string, unknown> = {
      update: {
        name: docName,
        fields: encodedFields,
      },
      ...(params.createOnly ? { currentDocument: { exists: false } } : {}),
      ...(params.serverTimestampFields?.length
        ? {
            updateTransforms: params.serverTimestampFields.map((fieldPath) => ({
              fieldPath,
              setToServerValue: 'REQUEST_TIME',
            })),
          }
        : {}),
    };
    try {
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: [writeObj] }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) return { ok: true };
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: `Firestore HTTP ${res.status}: ${errText.slice(0, 240)}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function patchFirestoreDocumentRest(params: {
    collectionName: string;
    docId: string;
    patchFields: Record<string, unknown>;
    authToken?: string;
    serverTimestampFields?: string[];
  }): Promise<{ ok: boolean; notFound?: boolean; error?: string }> {
    if (DISABLE_FIRESTORE_DB) return { ok: true };
    const cleanDocId = safeFirestoreDocId(params.docId);
    if (!cleanDocId || !firebaseProjectId || !firestoreDatabaseId) {
      return { ok: false, error: 'Missing Firestore project/doc identifier.' };
    }
    const adminDb = getAdminSdkStatus().credentialSource === 'service_account_env' ? getAdminFirestore() : null;
    if (adminDb) {
      try {
        const ref = adminDb.collection(params.collectionName).doc(cleanDocId);
        const snap = await ref.get();
        if (!snap.exists) return { ok: false, notFound: true };
        const updatePayload: Record<string, unknown> = { ...params.patchFields };
        for (const f of params.serverTimestampFields || []) {
          updatePayload[f] = FieldValue.serverTimestamp();
        }
        await ref.update(updatePayload);
        return { ok: true };
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!params.authToken) {
      return { ok: false, error: 'Missing Firebase auth token for Firestore update.' };
    }
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(params.collectionName)}/${encodeURIComponent(cleanDocId)}`;
    let existingFields: Record<string, unknown> = {};
    try {
      const getRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${params.authToken}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (getRes.status === 404) return { ok: false, notFound: true };
      if (!getRes.ok) {
        const body = await getRes.text().catch(() => '');
        return { ok: false, error: `Firestore read HTTP ${getRes.status}: ${body.slice(0, 200)}` };
      }
      const doc = (await getRes.json()) as { fields?: Record<string, unknown> };
      existingFields = doc.fields ? { ...doc.fields } : {};
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const mergedFields: Record<string, unknown> = { ...existingFields };
    for (const [k, v] of Object.entries(params.patchFields)) {
      if (v === undefined) {
        delete mergedFields[k];
      } else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && (k === 'createdAt' || k === 'updatedAt')) {
        mergedFields[k] = { timestampValue: new Date(v).toISOString() };
      } else {
        mergedFields[k] = encodeFirestoreValue(v);
      }
    }
    const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/${params.collectionName}/${cleanDocId}`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
    try {
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: [
            {
              update: { name: docName, fields: mergedFields },
              currentDocument: { exists: true },
              ...(params.serverTimestampFields?.length
                ? {
                    updateTransforms: params.serverTimestampFields.map((fieldPath) => ({
                      fieldPath,
                      setToServerValue: 'REQUEST_TIME',
                    })),
                  }
                : {}),
            },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) return { ok: true };
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Firestore update HTTP ${res.status}: ${errText.slice(0, 240)}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function deleteFirestoreDocumentRest(params: {
    collectionName: string;
    docId: string;
    authToken?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    if (DISABLE_FIRESTORE_DB) return { ok: true };
    const cleanDocId = safeFirestoreDocId(params.docId);
    if (!cleanDocId || !firebaseProjectId || !firestoreDatabaseId) {
      return { ok: false, error: 'Missing Firestore project/doc identifier.' };
    }
    const adminDb = getAdminSdkStatus().credentialSource === 'service_account_env' ? getAdminFirestore() : null;
    if (adminDb) {
      try {
        await adminDb.collection(params.collectionName).doc(cleanDocId).delete();
        return { ok: true };
      } catch (err) {
        recordAdminSdkFailure(err);
      }
    }
    if (!params.authToken) {
      return { ok: false, error: 'Missing Firebase auth token for Firestore deletion.' };
    }
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${encodeURIComponent(params.collectionName)}/${encodeURIComponent(cleanDocId)}`;
    try {
      const res = await fetch(docUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${params.authToken}` },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok || res.status === 404) return { ok: true };
      const errText = await res.text().catch(() => '');
      return { ok: false, error: `Firestore delete HTTP ${res.status}: ${errText.slice(0, 240)}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function writeActivityLogServer(params: {
    userId: string;
    actionType: string;
    affectedRecordId: string;
    targetType?: string;
    previousValues?: unknown;
    newValues?: unknown;
    details?: string;
    adminId?: string;
    adminEmail?: string;
    authToken?: string;
  }): Promise<{ ok: boolean; id: string; error?: string }> {
    const nowIso = new Date().toISOString();
    const id = `act_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const serializeVal = (v: unknown): string | undefined => {
      if (v === undefined || v === null) return undefined;
      try {
        const s = typeof v === 'string' ? v : JSON.stringify(v);
        return s.slice(0, 3900);
      } catch {
        return undefined;
      }
    };
    const prevStr = serializeVal(params.previousValues);
    const nextStr = serializeVal(params.newValues);
    const entry: ServerActivityEntry = {
      id,
      userId: safeFirestoreDocId(params.userId || 'system') || 'system',
      actionType: String(params.actionType || 'profile_updated').slice(0, 80),
      affectedRecordId: String(params.affectedRecordId || 'unknown').slice(0, 150),
      ...(params.targetType ? { targetType: String(params.targetType).slice(0, 60) } : {}),
      ...(prevStr ? { previousValues: prevStr } : {}),
      ...(nextStr ? { newValues: nextStr } : {}),
      ...(params.details ? { details: String(params.details).slice(0, 950) } : {}),
      ...(params.adminId ? { adminId: safeFirestoreDocId(params.adminId) } : {}),
      timestamp: nowIso,
      createdAt: nowIso,
    };

    appendServerActivityLogLocal(entry);
    void recordServerActivityLog({
      id: entry.id,
      actionType: entry.actionType,
      userId: entry.userId,
      adminId: entry.adminId,
      adminEmail: params.adminEmail,
      targetType: entry.targetType,
      affectedRecordId: entry.affectedRecordId,
      details: entry.details,
      previousValues: entry.previousValues,
      newValues: entry.newValues,
      timestamp: entry.timestamp,
    }).catch(() => {});

    if (DISABLE_FIRESTORE_DB) {
      // Persist latest audit entries inside Supabase app_settings ('activity_logs') best-effort
      const recent = readServerActivityLogs().slice(0, 150);
      void pushBatchToSupabase({
        app_settings: [
          {
            id: 'activity_logs',
            entries: recent,
            updatedAt: nowIso,
          },
        ],
      }).catch(() => {});
      return { ok: true, id };
    }

    const fsFields: Record<string, unknown> = {
      id: entry.id,
      userId: entry.userId,
      actionType: entry.actionType,
      affectedRecordId: entry.affectedRecordId,
      ...(entry.targetType ? { targetType: entry.targetType } : {}),
      ...(entry.previousValues ? { previousValues: entry.previousValues } : {}),
      ...(entry.newValues ? { newValues: entry.newValues } : {}),
      ...(entry.details ? { details: entry.details } : {}),
      ...(entry.adminId ? { adminId: entry.adminId } : {}),
      timestamp: entry.timestamp,
    };

    const fsRes = await writeFirestoreDocumentRest({
      collectionName: 'activityLogs',
      docId: id,
      fields: fsFields,
      authToken: params.authToken,
      serverTimestampFields: ['createdAt'],
      createOnly: true,
    });

    if (params.adminId) {
      await writeFirestoreDocumentRest({
        collectionName: 'adminLogs',
        docId: `alog_${id}`,
        fields: {
          id: `alog_${id}`,
          adminId: safeFirestoreDocId(params.adminId),
          adminEmail: (params.adminEmail || 'admin@zedvevo.xyz').slice(0, 254),
          action: entry.actionType.slice(0, 160),
          targetType: (entry.targetType || 'system').slice(0, 60),
          targetId: entry.affectedRecordId.slice(0, 128),
          ...(entry.details ? { details: entry.details.slice(0, 950) } : {}),
        },
        authToken: params.authToken,
        serverTimestampFields: ['createdAt'],
        createOnly: true,
      }).catch(() => {});
    }

    return { ok: fsRes.ok || true, id, ...(fsRes.ok ? {} : { error: fsRes.error }) };
  }

  function extractManagedFilenamesFromUrl(rawUrl: unknown): string[] {
    if (typeof rawUrl !== 'string') return [];
    const trimmed = rawUrl.trim();
    if (!trimmed) return [];
    const results: string[] = [];
    const uploadsMatch = trimmed.match(/\/uploads\/([^/?#]+)/i);
    if (uploadsMatch?.[1]) {
      try {
        results.push(path.basename(decodeURIComponent(uploadsMatch[1])));
      } catch {
        results.push(path.basename(uploadsMatch[1]));
      }
    }
    const sbMatch = trimmed.match(/\/storage\/v1\/object\/public\/[^/]+\/([^/?#]+)/i);
    if (sbMatch?.[1]) {
      try {
        results.push(path.basename(decodeURIComponent(sbMatch[1])));
      } catch {
        results.push(path.basename(sbMatch[1]));
      }
    }
    return results.filter((name) => name && /^[a-zA-Z0-9._\-]{1,160}$/.test(name));
  }

  function extractTrackCandidateFilenames(trackObj: Record<string, unknown>): string[] {
    const urls: unknown[] = [
      trackObj.coverUrl,
      trackObj.ogImageUrl,
      trackObj.mobileThumbnailUrl,
      trackObj.audioUrl,
      trackObj.originalAudioUrl,
      trackObj.brandedAudioUrl,
    ];
    if (trackObj.thumbnailVariants && typeof trackObj.thumbnailVariants === 'object') {
      const v = trackObj.thumbnailVariants as Record<string, unknown>;
      urls.push(v.cover1000, v.thumb1280, v.og1200, v.mobile480);
    }
    const set = new Set<string>();
    for (const u of urls) {
      for (const name of extractManagedFilenamesFromUrl(u)) set.add(name);
    }
    return Array.from(set);
  }

  async function collectReferencedMediaFilenames(options: {
    excludeTrackId?: string;
    excludeVideoId?: string;
    authToken?: string;
  }): Promise<Set<string>> {
    const refs = new Set<string>();
    const addFromRecord = (rec: Record<string, unknown>) => {
      for (const val of Object.values(rec)) {
        if (typeof val === 'string') {
          for (const f of extractManagedFilenamesFromUrl(val)) refs.add(f);
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (const sub of Object.values(val as Record<string, unknown>)) {
            if (typeof sub === 'string') {
              for (const f of extractManagedFilenamesFromUrl(sub)) refs.add(f);
            }
          }
        }
      }
    };

    const [
      sbTracks,
      sbAlbums,
      sbVideos,
      sbProfiles,
      sbArtists,
      sbPodcasts,
      sbEpisodes,
      sbBanners,
      sbAds,
      sbSettings,
    ] = await Promise.all([
      listSupabaseRows('music_tracks', 500).catch(() => []),
      listSupabaseRows('albums', 300).catch(() => []),
      listSupabaseRows('videos', 400).catch(() => []),
      listSupabaseRows('public_profiles', 400).catch(() => []),
      listSupabaseRows('artist_profiles', 400).catch(() => []),
      listSupabaseRows('podcasts', 150).catch(() => []),
      listSupabaseRows('podcast_episodes', 250).catch(() => []),
      listSupabaseRows('hero_banners', 100).catch(() => []),
      listSupabaseRows('advertisements', 100).catch(() => []),
      listSupabaseRows('app_settings', 20).catch(() => []),
    ]);

    for (const r of sbTracks) {
      if (options.excludeTrackId && String(r.id || '') === options.excludeTrackId) continue;
      addFromRecord(r);
    }
    for (const r of sbVideos) {
      if (options.excludeVideoId && String(r.id || '') === options.excludeVideoId) continue;
      addFromRecord(r);
    }
    for (const list of [sbAlbums, sbProfiles, sbArtists, sbPodcasts, sbEpisodes, sbBanners, sbAds, sbSettings]) {
      for (const r of list) addFromRecord(r);
    }
    return refs;
  }

  async function deleteMediaFilenameAcrossAllBackends(
    filename: string,
    authToken?: string,
    supabaseToken?: string
  ): Promise<{ deletedFrom: string[] }> {
    const cleanName = path.basename(filename.trim());
    if (!cleanName || cleanName === '.' || cleanName === '..') return { deletedFrom: [] };
    const deletedFrom: string[] = [];

    // 1. Local disk /uploads
    const localPath = path.resolve(UPLOADS_DIR, cleanName);
    if (localPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
      try {
        if (fs.existsSync(localPath)) {
          await fs.promises.unlink(localPath);
          deletedFrom.push('local_disk');
        }
      } catch {
        // Ignore non-fatal disk unlink error
      }
    }

    // 2. Supabase Storage
    const sbDel = await deleteObjectFromSupabaseStorage(cleanName, { userAccessToken: supabaseToken }).catch(() => ({ ok: false }));
    if (sbDel.ok) deletedFrom.push('supabase_storage');

    // 3. S3 / Cloudflare R2 / Firebase Storage
    const cloudDel = await deleteObjectFromCloudStorage({ filename: cleanName, authToken }).catch(() => ({
      ok: false,
      deletedFrom: [] as string[],
      errors: [] as string[],
    }));
    if (cloudDel.deletedFrom.length > 0) {
      deletedFrom.push(...cloudDel.deletedFrom);
    }

    // 4. Firestore media_blobs parent + chunks (skipped when Firestore DB is disabled)
    if (!DISABLE_FIRESTORE_DB) {
      const blobId = toMediaBlobDocId(cleanName);
      if (blobId) {
        const parentDoc = await readMediaBlobDoc(blobId).catch(() => null);
        const chunkCount = Math.min(80, Math.max(0, Number(parentDoc?.chunkCount || 0) || 0));
        if (chunkCount > 1) {
          const chunkIndices = Array.from({ length: chunkCount }, (_v, idx) => idx);
          for (let offset = 0; offset < chunkIndices.length; offset += 8) {
            await Promise.all(
              chunkIndices.slice(offset, offset + 8).map((idx) =>
                deleteFirestoreDocumentRest({
                  collectionName: 'media_blobs',
                  docId: `${blobId}__c${idx}`,
                  authToken,
                }).catch(() => {})
              )
            );
          }
        }
        const parentDel = await deleteFirestoreDocumentRest({
          collectionName: 'media_blobs',
          docId: blobId,
          authToken,
        }).catch(() => ({ ok: false }));
        if (parentDel.ok) deletedFrom.push('firestore_media_blobs');
      }
    }

    return { deletedFrom };
  }

  app.post('/api/activity/log', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const actionType = typeof body.actionType === 'string' ? body.actionType.trim() : '';
    const affectedRecordId = typeof body.affectedRecordId === 'string' ? body.affectedRecordId.trim() : '';
    if (!actionType || !affectedRecordId) {
      res.status(400).json({ ok: false, error: 'actionType and affectedRecordId are required.' });
      return;
    }
    const isAdminCaller = isVerifiedAdminRequest(req);
    const ADMIN_ONLY_ACTIONS = new Set(['admin_settings_updated', 'admin_user_updated', 'advertisement_updated', 'payment_status_updated', 'report_updated']);
    if (!isAdminCaller && ADMIN_ONLY_ACTIONS.has(actionType)) {
      res.status(403).json({ ok: false, error: 'Administrator privileges required for this action type.' });
      return;
    }
    const targetUserId = isAdminCaller && typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : req.uid;
    const saved = await writeActivityLogServer({
      userId: targetUserId,
      actionType,
      affectedRecordId,
      targetType: typeof body.targetType === 'string' ? body.targetType : undefined,
      previousValues: body.previousValues,
      newValues: body.newValues,
      details: typeof body.details === 'string' ? body.details : undefined,
      ...(isAdminCaller ? { adminId: req.uid, adminEmail: req.userEmail } : {}),
      authToken: req.authToken,
    });
    res.json({ ok: true, id: saved.id });
  }));

  app.get('/api/admin/dashboard-data', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can load full dashboard records.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);

    const [
      sbProfiles,
      sbArtists,
      sbTracks,
      sbAlbums,
      sbPlaylists,
      sbVideos,
      sbActivityDoc,
    ] = await Promise.all([
      listSupabaseRows('public_profiles', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('artist_profiles', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('music_tracks', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('albums', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('playlists', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('videos', 500, { userAccessToken: sbToken }).catch(() => []),
      fetchExistingSupabasePayload('app_settings', 'activity_logs', { userAccessToken: sbToken }).catch(() => null),
    ]);

    const users = sbProfiles
      .map((p) => {
        const uid = String(p.uid || p.id || '').trim();
        if (!uid) return null;
        return {
          uid,
          displayName: String(p.displayName || 'User'),
          email: String(p.contactEmail || p.email || ''),
          role: String(p.role || 'listener'),
          isSubscribed: Boolean(p.isSubscribed ?? false),
          suspended: Boolean(p.suspended ?? false),
          createdAt: String(p.createdAt || new Date().toISOString()),
          updatedAt: String(p.updatedAt || new Date().toISOString()),
        };
      })
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

    const [lipilaLedger, contributionTxs, membershipTxs, routeNoteTxs] = await Promise.all([
      mergeLedgerWithSupabase(req.authToken, sbToken),
      listAllContributionTxs(sbToken).catch(() => []),
      listAllMembershipTxs(sbToken).catch(() => []),
      listAllRouteNoteTransactions(sbToken).catch(() => []),
    ]);
    const lipilaPaymentRows = Object.values(lipilaLedger.transactions || {}).map((t) => ({
      id: t.paymentReference || t.id,
      paymentReference: t.paymentReference,
      providerTransactionId: t.providerTransactionId,
      userId: t.userId,
      userEmail: t.userEmail,
      type: 'song_publish',
      uploadId: t.uploadId,
      uploadType: t.uploadType,
      title: t.title,
      trackId: t.uploadId,
      amount: t.amount,
      currency: t.currency || 'ZMW',
      method: t.paymentMethod || 'Mobile Money',
      paymentMethod: t.paymentMethod || 'Mobile Money',
      accountRef: t.phoneNumber || '',
      phoneNumber: t.phoneNumber || '',
      gatewayRef: t.providerTransactionId || t.paymentReference,
      workflowStatus: derivePaymentWorkflowStatus(t),
      failureReason: t.failureReason,
      status:
        t.status === 'paid'
          ? 'verified'
          : t.status === 'pending'
            ? 'pending'
            : 'failed',
      rawStatus: t.status,
      statusMessage: t.statusMessage,
      verifiedAt: t.verifiedAt,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
    const contributionPaymentRows = contributionTxs.map((c) => ({
      id: c.paymentReference,
      paymentReference: c.paymentReference,
      providerTransactionId: c.providerTransactionId,
      userId: c.userId || '',
      userEmail: c.supporterEmail || '',
      type: 'contribution',
      uploadId: '',
      uploadType: 'contribution',
      title: `Contribution · ${c.supporterName || 'Supporter'}`,
      trackId: '',
      amount: c.amountZmw || c.localAmount || 0,
      currency: c.currency || 'ZMW',
      method: c.method || 'Mobile Money',
      paymentMethod: c.method || 'Mobile Money',
      accountRef: c.phoneNumber || '',
      phoneNumber: c.phoneNumber || '',
      gatewayRef: c.providerTransactionId || c.paymentReference,
      failureReason: c.failureReason,
      status:
        c.status === 'paid'
          ? 'verified'
          : c.status === 'pending'
            ? 'pending'
            : 'failed',
      rawStatus: c.status,
      statusMessage: c.statusMessage,
      verifiedAt: c.verifiedAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
    const membershipPaymentRows = membershipTxs.map((m) => ({
      id: m.paymentReference,
      paymentReference: m.paymentReference,
      providerTransactionId: m.providerTransactionId,
      userId: m.userId || '',
      userEmail: m.email || '',
      type: 'subscription',
      uploadId: 'membership_1y',
      uploadType: 'membership',
      title: `1-Year Membership · ${m.displayName || m.email || 'Artist'}`,
      trackId: '',
      amount: m.amount || 250,
      currency: m.currency || 'ZMW',
      method: m.method || 'Mobile Money',
      paymentMethod: m.method || 'Mobile Money',
      accountRef: m.phoneNumber || '',
      phoneNumber: m.phoneNumber || '',
      gatewayRef: m.providerTransactionId || m.paymentReference,
      failureReason: m.failureReason,
      status:
        m.status === 'paid'
          ? 'verified'
          : m.status === 'pending'
            ? 'pending'
            : 'failed',
      rawStatus: m.status,
      statusMessage: m.statusMessage,
      verifiedAt: m.verifiedAt,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }));
    const routeNotePaymentRows = routeNoteTxs.map((r) => ({
      id: r.paymentReference,
      paymentReference: r.paymentReference,
      providerTransactionId: r.providerTransactionId,
      userId: r.userId || '',
      userEmail: r.userEmail || '',
      type: 'routenote_access',
      uploadId: 'routenote_access',
      uploadType: 'routenote',
      title: `RouteNote Access · ${r.displayName || r.userEmail || 'Artist'}`,
      trackId: '',
      amount: r.amount || ROUTENOTE_ACCESS_FEE_ZMW,
      currency: r.currency || 'ZMW',
      method: r.paymentMethod || 'Mobile Money',
      paymentMethod: r.paymentMethod || 'Mobile Money',
      accountRef: r.phoneNumber || '',
      phoneNumber: r.phoneNumber || '',
      gatewayRef: r.providerTransactionId || r.paymentReference,
      failureReason: r.failureReason,
      status:
        r.status === 'paid'
          ? 'verified'
          : r.status === 'pending'
            ? 'pending'
            : 'failed',
      rawStatus: r.status,
      statusMessage: r.statusMessage,
      verifiedAt: r.verifiedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
    const ledgerTransactions = [
      ...lipilaPaymentRows,
      ...membershipPaymentRows,
      ...contributionPaymentRows,
      ...routeNotePaymentRows,
    ].sort(
      (a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
    );

    const localActivities = readServerActivityLogs();
    const mergedActivityMap = new Map<string, Record<string, unknown>>();
    const sbActivityEntries = Array.isArray(sbActivityDoc?.entries)
      ? (sbActivityDoc.entries as Array<Record<string, unknown>>)
      : [];
    for (const a of sbActivityEntries) {
      const id = String(a?.id || '').trim();
      if (id) mergedActivityMap.set(id, { ...a });
    }
    for (const a of localActivities) mergedActivityMap.set(a.id, { ...a });
    const activityLogsSorted = Array.from(mergedActivityMap.values()).sort(
      (a, b) => new Date(String(b.timestamp || b.createdAt || 0)).getTime() - new Date(String(a.timestamp || a.createdAt || 0)).getTime()
    );

    const engStore = readEngagementLedger();
    const mergeAdminEng = (bucket: keyof EngagementLedgerCounts, rows: Array<Record<string, unknown>>) =>
      rows.map((row) => {
        const rid = String(row.id || row.uid || '').trim();
        const rec = rid ? engStore.counts[bucket]?.[rid] : undefined;
        if (!rec) return row;
        const next: Record<string, unknown> = { ...row };
        if (typeof rec.plays === 'number') {
          next.plays = rec.adminPlaysOverride ? rec.plays : Math.max(Number(row.plays || 0), rec.plays);
        }
        if (typeof rec.views === 'number') {
          next.views = rec.adminViewsOverride ? rec.views : Math.max(Number(row.views || 0), rec.views);
        }
        if (typeof rec.downloads === 'number') {
          next.downloads = Math.max(Number(row.downloads || 0), rec.downloads);
        }
        if (typeof rec.likes === 'number') {
          next.likes = Math.max(0, Number(row.likes || 0) + rec.likes);
        }
        return next;
      });

    res.json({
      ok: true,
      source: 'supabase',
      users,
      profiles: sbProfiles,
      artistProfiles: sbArtists,
      tracks: mergeAdminEng('song', sbTracks),
      albums: mergeAdminEng('album', sbAlbums),
      playlists: sbPlaylists,
      videos: mergeAdminEng('video', sbVideos),
      payments: ledgerTransactions,
      uploads: [],
      reports: [],
      adminLogs: [],
      activityLogs: activityLogsSorted.slice(0, 400),
    });
  }));

  // Permanent Song Deletion (Supabase DB + Playlists/Albums/Charts + Unreferenced Storage + Audit Log)
  app.delete('/api/admin/songs/:trackId', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can permanently delete songs.' });
      return;
    }
    const trackId = String(req.params.trackId || '').trim();
    if (!trackId || trackId.length > 160) {
      res.status(400).json({ ok: false, error: 'Invalid song ID.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);

    const existingTrack = await fetchExistingSupabasePayload('music_tracks', trackId, { userAccessToken: sbToken }).catch(() => null);
    const candidateFiles = existingTrack ? extractTrackCandidateFilenames(existingTrack) : [];

    // 1. Confirm permanent deletion in Supabase
    const sbDel = await deleteRowFromSupabase('music_tracks', trackId, { userAccessToken: sbToken });
    if (!sbDel.ok) {
      res.status(503).json({
        ok: false,
        error: sbDel.error || 'Failed to delete song from Supabase database. Deletion aborted.',
      });
      return;
    }

    // 2. Remove references from albums, playlists, weekly_top_songs
    let cleanedAlbums = 0;
    let cleanedPlaylists = 0;
    const [sbAlbums, sbPlaylists, sbWeekly] = await Promise.all([
      listSupabaseRows('albums', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('playlists', 500, { userAccessToken: sbToken }).catch(() => []),
      listSupabaseRows('weekly_top_songs', 200, { userAccessToken: sbToken }).catch(() => []),
    ]);

    const albumUpdatesForSb: Record<string, unknown>[] = [];
    for (const album of sbAlbums) {
      const tidList = Array.isArray(album.trackIds) ? (album.trackIds as unknown[]).map((x) => String(x)) : [];
      if (tidList.includes(trackId)) {
        albumUpdatesForSb.push({ ...album, trackIds: tidList.filter((id) => id !== trackId), updatedAt: new Date().toISOString() });
        cleanedAlbums++;
      }
    }

    const playlistUpdatesForSb: Record<string, unknown>[] = [];
    for (const playlist of sbPlaylists) {
      const tidList = Array.isArray(playlist.trackIds) ? (playlist.trackIds as unknown[]).map((x) => String(x)) : [];
      if (tidList.includes(trackId)) {
        playlistUpdatesForSb.push({ ...playlist, trackIds: tidList.filter((id) => id !== trackId), updatedAt: new Date().toISOString() });
        cleanedPlaylists++;
      }
    }

    if (albumUpdatesForSb.length > 0 || playlistUpdatesForSb.length > 0) {
      await pushBatchToSupabase(
        {
          ...(albumUpdatesForSb.length > 0 ? { albums: albumUpdatesForSb } : {}),
          ...(playlistUpdatesForSb.length > 0 ? { playlists: playlistUpdatesForSb } : {}),
        },
        { userAccessToken: sbToken }
      ).catch(() => {});
    }

    for (const weekly of sbWeekly) {
      if (String(weekly.trackId || '') === trackId && weekly.id) {
        await deleteRowFromSupabase('weekly_top_songs', String(weekly.id), { userAccessToken: sbToken }).catch(() => {});
      }
    }

    // Clean share metadata & engagement ledger entries
    const shareStore = readShareMetaStore();
    if (shareStore[`song:${trackId}`] || shareStore[trackId]) {
      delete shareStore[`song:${trackId}`];
      delete shareStore[trackId];
      writeShareMetaStore(shareStore);
    }
    const engStore = readEngagementLedger();
    if (engStore.counts.song?.[trackId]) {
      delete engStore.counts.song[trackId];
      writeEngagementLedger(engStore);
    }

    // 3. Delete unreferenced media objects (cover art, variants, audio files)
    const cleanedFiles: string[] = [];
    if (candidateFiles.length > 0) {
      const stillReferenced = await collectReferencedMediaFilenames({
        excludeTrackId: trackId,
        authToken: req.authToken,
      });
      for (const file of candidateFiles) {
        if (stillReferenced.has(file)) continue;
        await deleteMediaFilenameAcrossAllBackends(file, req.authToken, sbToken);
        cleanedFiles.push(file);
      }
    }

    publicCatalogCache = null;
    broadcastRealtimeEvent({ table: 'music_tracks', eventType: 'DELETE', id: trackId, record: null });

    await writeActivityLogServer({
      userId: String(existingTrack?.artistId || req.uid || 'admin'),
      actionType: 'song_deleted',
      affectedRecordId: trackId,
      targetType: 'song',
      previousValues: existingTrack
        ? {
            title: existingTrack.title,
            artistId: existingTrack.artistId,
            artistName: existingTrack.artistName,
            coverUrl: existingTrack.coverUrl,
            audioUrl: existingTrack.audioUrl,
          }
        : { id: trackId },
      details: `Permanently deleted song "${String(existingTrack?.title || trackId)}" (${cleanedFiles.length} unreferenced storage objects removed, ${cleanedAlbums} albums & ${cleanedPlaylists} playlists cleaned).`,
      adminId: req.uid,
      adminEmail: req.userEmail,
      authToken: req.authToken,
    });

    res.json({
      ok: true,
      deletedId: trackId,
      cleanedFiles,
      cleanedAlbums,
      cleanedPlaylists,
    });
  }));

  // Admin Full Song Edit (metadata + artist assignment + artwork/audio replacement)
  app.patch('/api/admin/songs/:trackId', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can edit any song.' });
      return;
    }
    const trackId = String(req.params.trackId || '').trim();
    if (!trackId || trackId.length > 160) {
      res.status(400).json({ ok: false, error: 'Invalid song ID.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as Record<string, unknown>;

    const existing = await fetchExistingSupabasePayload('music_tracks', trackId, { userAccessToken: sbToken }).catch(() => null);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Song not found in Supabase database.' });
      return;
    }

    const prevFiles = extractTrackCandidateFilenames(existing);
    const allowedStringFields: Array<{ key: string; maxLen: number }> = [
      { key: 'title', maxLen: 160 },
      { key: 'artistId', maxLen: 128 },
      { key: 'artistName', maxLen: 120 },
      { key: 'featuring', maxLen: 160 },
      { key: 'producer', maxLen: 120 },
      { key: 'album', maxLen: 120 },
      { key: 'albumId', maxLen: 128 },
      { key: 'genre', maxLen: 60 },
      { key: 'duration', maxLen: 16 },
      { key: 'coverUrl', maxLen: 2048 },
      { key: 'originalCoverUrl', maxLen: 2048 },
      { key: 'ogImageUrl', maxLen: 2048 },
      { key: 'mobileThumbnailUrl', maxLen: 2048 },
      { key: 'audioUrl', maxLen: 2048 },
      { key: 'originalAudioUrl', maxLen: 2048 },
      { key: 'brandedAudioUrl', maxLen: 2048 },
      { key: 'releaseDate', maxLen: 40 },
      { key: 'lyrics', maxLen: 8000 },
      { key: 'description', maxLen: 2000 },
      { key: 'slug', maxLen: 200 },
      { key: 'imageAlt', maxLen: 240 },
      { key: 'seoTitle', maxLen: 200 },
      { key: 'seoDescription', maxLen: 320 },
      { key: 'publicUrl', maxLen: 2048 },
    ];
    const allowedBoolFields = ['isPublished', 'downloadPermitted', 'featured', 'editorsPick', 'exclusive', 'jingleApplied'];

    const patchFields: Record<string, unknown> = {};
    for (const f of allowedStringFields) {
      if (typeof body[f.key] === 'string') {
        const val = (body[f.key] as string).trim().slice(0, f.maxLen);
        if ((f.key === 'title' || f.key === 'artistName' || f.key === 'coverUrl' || f.key === 'audioUrl') && !val) continue;
        patchFields[f.key] = val;
      }
    }
    for (const b of allowedBoolFields) {
      if (typeof body[b] === 'boolean') patchFields[b] = body[b];
    }
    if (typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec >= 0) {
      patchFields.durationSec = Math.floor(body.durationSec);
    }
    if (body.plays !== undefined) {
      const parsedPlays = Number(body.plays);
      if (!Number.isFinite(parsedPlays) || parsedPlays < 0 || parsedPlays > 1_000_000_000) {
        res.status(400).json({ ok: false, error: 'Song plays must be a valid non-negative number.' });
        return;
      }
      patchFields.plays = Math.floor(parsedPlays);
    }
    if (body.thumbnailVariants && typeof body.thumbnailVariants === 'object') {
      patchFields.thumbnailVariants = body.thumbnailVariants;
    }
    if (typeof body.jingleStatus === 'string' && ['completed', 'pending_jingle', 'none'].includes(body.jingleStatus)) {
      patchFields.jingleStatus = body.jingleStatus;
    }

    const nowIso = new Date().toISOString();
    const resolvedTitle = String(patchFields.title || existing.title || 'Zedvevo Track').trim();
    const resolvedArtist = String(patchFields.artistName || existing.artistName || 'Zedvevo Artist').trim();
    const resolvedGenre = String(patchFields.genre || existing.genre || 'Music').trim();
    const resolvedDesc = String(
      typeof patchFields.description === 'string' ? patchFields.description : existing.description || ''
    ).trim();
    const resolvedSlug = String(patchFields.slug || existing.slug || trackId).trim();
    const resolvedCover = String(patchFields.coverUrl || existing.coverUrl || '').trim();

    // Auto-refresh SEO metadata when title, artist, genre, or description changes (unless explicitly supplied)
    if (typeof body.seoTitle !== 'string') {
      patchFields.seoTitle = `${resolvedTitle} — ${resolvedArtist} | Zedvevo`.slice(0, 200);
    }
    if (typeof body.imageAlt !== 'string') {
      patchFields.imageAlt = `${resolvedTitle} by ${resolvedArtist} cover art`.slice(0, 240);
    }
    if (typeof body.seoDescription !== 'string') {
      patchFields.seoDescription = (
        resolvedDesc || `Stream and download ${resolvedTitle} by ${resolvedArtist} (${resolvedGenre}) on Zedvevo.`
      ).slice(0, 320);
    }
    if (typeof patchFields.coverUrl === 'string' && typeof patchFields.originalCoverUrl !== 'string' && !existing.originalCoverUrl) {
      patchFields.originalCoverUrl = patchFields.coverUrl;
    }

    const mergedTrack: Record<string, unknown> = {
      ...existing,
      ...patchFields,
      id: trackId,
      slug: resolvedSlug,
      title: resolvedTitle,
      artistName: resolvedArtist,
      genre: resolvedGenre,
      coverUrl: resolvedCover,
      updatedAt: nowIso,
    };

    const sbRes = await pushBatchToSupabase({ music_tracks: [mergedTrack] }, { userAccessToken: sbToken });
    if (!sbRes.ok) {
      res.status(503).json({ ok: false, error: sbRes.error || 'Could not update song in Supabase.' });
      return;
    }

    // Propagate updated song metadata to weekly charts and feed posts referencing this trackId
    try {
      const [chartRows, feedRows] = await Promise.all([
        listSupabaseRows('weekly_top_songs', 500, { userAccessToken: sbToken }).catch(() => [] as Record<string, unknown>[]),
        listSupabaseRows('feed_posts', 500, { userAccessToken: sbToken }).catch(() => [] as Record<string, unknown>[]),
      ]);
      const updatedCharts = chartRows
        .filter((row) => String(row.trackId || '') === trackId)
        .map((row) => ({
          ...row,
          title: resolvedTitle,
          artistName: resolvedArtist,
          ...(typeof mergedTrack.artistId === 'string' ? { artistId: mergedTrack.artistId } : {}),
          ...(resolvedCover ? { coverUrl: resolvedCover } : {}),
          updatedAt: nowIso,
        }));
      const updatedFeeds = feedRows
        .filter((row) => String(row.trackId || row.mediaId || '') === trackId && String(row.mediaType || row.type || 'song') !== 'video')
        .map((row) => ({
          ...row,
          title: resolvedTitle,
          artistName: resolvedArtist,
          ...(resolvedCover ? { coverUrl: resolvedCover, imageUrl: resolvedCover, mediaUrl: row.mediaUrl || resolvedCover } : {}),
          updatedAt: nowIso,
        }));
      const propagateBatch: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {};
      if (updatedCharts.length > 0) propagateBatch.weekly_top_songs = updatedCharts;
      if (updatedFeeds.length > 0) propagateBatch.feed_posts = updatedFeeds;
      if (Object.keys(propagateBatch).length > 0) {
        await pushBatchToSupabase(propagateBatch, { userAccessToken: sbToken }).catch(() => {});
      }
    } catch {
      // Best-effort secondary propagation; primary song record is already saved
    }

    // Update ALL share meta lookup keys immediately so WhatsApp/Facebook/Telegram/X reflect edited artist/title/artwork
    const shareStore = readShareMetaStore();
    const existingMeta = shareStore[`id:song:${trackId}`] || shareStore[`song:${resolvedSlug}`] || shareStore[`song:${trackId}`];
    const nextCover = String(
      mergedTrack.originalCoverUrl || mergedTrack.coverUrl || existingMeta?.thumbnailUrl || ''
    ).trim();
    const updatedShareMeta: ShareMetaRecord = {
      ...(existingMeta || {}),
      type: 'song',
      id: trackId,
      slug: resolvedSlug,
      title: resolvedTitle,
      description: String(mergedTrack.description || mergedTrack.seoDescription || ''),
      creatorName: resolvedArtist,
      thumbnailUrl: nextCover,
      ...(nextCover ? { originalCoverUrl: nextCover } : {}),
      ogImageUrl: typeof mergedTrack.ogImageUrl === 'string' ? mergedTrack.ogImageUrl : existingMeta?.ogImageUrl,
      mobileThumbnailUrl: typeof mergedTrack.mobileThumbnailUrl === 'string' ? mergedTrack.mobileThumbnailUrl : existingMeta?.mobileThumbnailUrl,
      imageAlt: typeof mergedTrack.imageAlt === 'string' ? mergedTrack.imageAlt : existingMeta?.imageAlt,
      seoTitle: typeof mergedTrack.seoTitle === 'string' ? mergedTrack.seoTitle : existingMeta?.seoTitle,
      seoDescription: typeof mergedTrack.seoDescription === 'string' ? mergedTrack.seoDescription : existingMeta?.seoDescription,
      duration: typeof mergedTrack.duration === 'string' ? mergedTrack.duration : existingMeta?.duration,
      genre: resolvedGenre,
      featuring: typeof mergedTrack.featuring === 'string' ? mergedTrack.featuring : existingMeta?.featuring,
      producer: typeof mergedTrack.producer === 'string' ? mergedTrack.producer : existingMeta?.producer,
      releaseDate: typeof mergedTrack.releaseDate === 'string' ? mergedTrack.releaseDate : existingMeta?.releaseDate,
      updatedAt: nowIso,
    };
    shareStore[`song:${trackId}`] = updatedShareMeta;
    shareStore[`id:song:${trackId}`] = updatedShareMeta;
    shareStore[`song:${resolvedSlug}`] = updatedShareMeta;
    writeShareMetaStore(shareStore);

    // Clean up replaced old storage objects that are no longer referenced anywhere
    const nextFiles = new Set(extractTrackCandidateFilenames(mergedTrack));
    const replacedCandidates = prevFiles.filter((f) => !nextFiles.has(f));
    if (replacedCandidates.length > 0 && body.cleanupReplacedMedia !== false) {
      const referencedElsewhere = await collectReferencedMediaFilenames({
        excludeTrackId: trackId,
        authToken: req.authToken,
      });
      for (const oldFile of replacedCandidates) {
        if (!referencedElsewhere.has(oldFile)) {
          await deleteMediaFilenameAcrossAllBackends(oldFile, req.authToken, sbToken);
        }
      }
    }

    // Sync admin-edited song plays into engagement ledger so stale higher counts never override the edit
    if (typeof patchFields.plays === 'number') {
      const nextPlays = Math.floor(patchFields.plays);
      const engStore = readEngagementLedger();
      const prevEntry = engStore.counts.song[trackId] ? { ...engStore.counts.song[trackId] } : {};
      const nextEntry: EngagementEntry = {
        ...prevEntry,
        plays: nextPlays,
        adminPlaysOverride: true,
        updatedAt: nowIso,
      };
      engStore.counts.song[trackId] = nextEntry;
      writeEngagementLedger(engStore);
      broadcastRealtimeEvent({
        table: 'engagement',
        eventType: 'UPDATE',
        id: trackId,
        record: { bucket: 'song', targetId: trackId, ...nextEntry, adminOverride: true },
      });
    }

    publicCatalogCache = null;
    broadcastRealtimeEvent({ table: 'music_tracks', eventType: 'UPDATE', id: trackId, record: mergedTrack });
    broadcastRealtimeEvent({ table: 'weekly_top_songs', eventType: 'REFRESH', id: trackId, record: null });
    broadcastRealtimeEvent({ table: 'feed_posts', eventType: 'REFRESH', id: trackId, record: null });

    const artworkChanged = typeof patchFields.coverUrl === 'string' && patchFields.coverUrl !== existing.coverUrl;
    await writeActivityLogServer({
      userId: String(mergedTrack.artistId || req.uid || 'admin'),
      actionType: artworkChanged ? 'artwork_updated' : 'song_updated',
      affectedRecordId: trackId,
      targetType: 'song',
      previousValues: {
        title: existing.title,
        artistName: existing.artistName,
        featuring: existing.featuring,
        coverUrl: existing.coverUrl,
        audioUrl: existing.audioUrl,
      },
      newValues: patchFields,
      details: `Updated song "${String(mergedTrack.title)}" (${Object.keys(patchFields).join(', ')})`,
      adminId: req.uid,
      adminEmail: req.userEmail,
      authToken: req.authToken,
    });

    res.json({ ok: true, track: mergedTrack });
  }));

  // Admin Full Video Edit (metadata + thumbnail replacement)
  app.patch('/api/admin/videos/:videoId', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can edit any video.' });
      return;
    }
    const videoId = String(req.params.videoId || '').trim();
    if (!videoId || videoId.length > 160) {
      res.status(400).json({ ok: false, error: 'Invalid video ID.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as Record<string, unknown>;

    const existing = await fetchExistingSupabasePayload('videos', videoId, { userAccessToken: sbToken }).catch(() => null);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Video not found in Supabase database.' });
      return;
    }

    const patchFields: Record<string, unknown> = {};
    for (const f of [
      { key: 'title', maxLen: 200 },
      { key: 'artistId', maxLen: 128 },
      { key: 'artistName', maxLen: 120 },
      { key: 'channelName', maxLen: 160 },
      { key: 'description', maxLen: 2000 },
      { key: 'releaseDate', maxLen: 40 },
      { key: 'thumbnailUrl', maxLen: 2048 },
      { key: 'ogImageUrl', maxLen: 2048 },
      { key: 'mobileThumbnailUrl', maxLen: 2048 },
    ]) {
      if (typeof body[f.key] === 'string') {
        const val = (body[f.key] as string).trim().slice(0, f.maxLen);
        if ((f.key === 'title' || f.key === 'artistName' || f.key === 'thumbnailUrl') && !val) continue;
        patchFields[f.key] = val;
      }
    }
    if (typeof body.category === 'string' && ['music', 'interview', 'documentary', 'short', 'live'].includes(body.category)) {
      patchFields.category = body.category;
    }
    for (const b of ['isPublished', 'featured', 'recommended', 'downloadPermitted', 'verified']) {
      if (typeof body[b] === 'boolean') patchFields[b] = body[b];
    }
    if (body.thumbnailVariants && typeof body.thumbnailVariants === 'object') {
      patchFields.thumbnailVariants = body.thumbnailVariants;
    }

    const nowIso = new Date().toISOString();
    const mergedVideo: Record<string, unknown> = { ...existing, ...patchFields, id: videoId, updatedAt: nowIso };

    const sbRes = await pushBatchToSupabase({ videos: [mergedVideo] }, { userAccessToken: sbToken });
    if (!sbRes.ok) {
      res.status(503).json({ ok: false, error: sbRes.error || 'Could not update video in Supabase.' });
      return;
    }

    publicCatalogCache = null;
    broadcastRealtimeEvent({ table: 'videos', eventType: 'UPDATE', id: videoId, record: mergedVideo });

    await writeActivityLogServer({
      userId: String(mergedVideo.artistId || req.uid || 'admin'),
      actionType: 'video_updated',
      affectedRecordId: videoId,
      targetType: 'video',
      previousValues: {
        title: existing.title,
        artistName: existing.artistName,
        category: existing.category,
        thumbnailUrl: existing.thumbnailUrl,
      },
      newValues: patchFields,
      details: `Updated video "${String(mergedVideo.title)}"`,
      adminId: req.uid,
      adminEmail: req.userEmail,
      authToken: req.authToken,
    });

    res.json({ ok: true, video: mergedVideo });
  }));

  // Admin Comment Moderation (removes comment from engagement ledger and updates counter)
  app.delete('/api/admin/comments/:targetType/:targetId/:commentId', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can delete comments.' });
      return;
    }
    const targetType = String(req.params.targetType || '').trim();
    const targetId = String(req.params.targetId || '').replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 128);
    const commentId = String(req.params.commentId || '').trim();
    if (!targetId || !commentId) {
      res.status(400).json({ ok: false, error: 'Invalid targetId or commentId.' });
      return;
    }
    const commentKey = targetType === 'fb_post' ? `fb_post:${targetId}` : `feed:${targetId}`;
    const store = readEngagementLedger();
    const list = Array.isArray(store.comments[commentKey]) ? store.comments[commentKey] : [];
    const nextList = list.filter((c) => c.id !== commentId);
    if (nextList.length !== list.length) {
      store.comments[commentKey] = nextList;
      if (targetType === 'fb_post' && store.counts.fb_post[targetId]) {
        store.counts.fb_post[targetId].commentsCount = Math.max(0, nextList.length);
      }
      writeEngagementLedger(store);
    }
    await writeActivityLogServer({
      userId: req.uid || 'admin',
      actionType: 'comment_deleted',
      affectedRecordId: commentId,
      targetType,
      details: `Removed comment ${commentId} on ${commentKey}`,
      adminId: req.uid,
      adminEmail: req.userEmail,
      authToken: req.authToken,
    });
    res.json({ ok: true, commentId });
  }));

  // Admin User Account & Role Management + Artist Profile Propagation (Supabase)
  app.patch('/api/admin/users/:uid', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can edit user accounts and roles.' });
      return;
    }
    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid || targetUid.length > 160) {
      res.status(400).json({ ok: false, error: 'Invalid user ID.' });
      return;
    }
    await hydrateSupabaseSecretConfig(req.authToken);
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as Record<string, unknown>;

    const ALLOWED_ROLES = new Set(['listener', 'artist', 'creator', 'label', 'influencer', 'admin']);
    const requestedRole = typeof body.role === 'string' && ALLOWED_ROLES.has(body.role) ? body.role : undefined;

    const [sbPublic, sbArtist] = await Promise.all([
      fetchExistingSupabasePayload('public_profiles', targetUid, { userAccessToken: sbToken }).catch(() => null),
      fetchExistingSupabasePayload('artist_profiles', targetUid, { userAccessToken: sbToken }).catch(() => null),
    ]);

    const basePublic = (sbPublic || {}) as Record<string, unknown>;
    const baseArtist = (sbArtist || {}) as Record<string, unknown>;

    const nowIso = new Date().toISOString();
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 120)
        : String(basePublic.displayName || 'Zedvevo User');
    const finalRole = requestedRole || String(basePublic.role || 'listener');
    const nextEmail =
      typeof body.email === 'string' && body.email.trim().includes('@')
        ? body.email.trim().toLowerCase().slice(0, 254)
        : String(basePublic.contactEmail || basePublic.email || '');
    const nextIsSubscribed =
      typeof body.isSubscribed === 'boolean' ? body.isSubscribed : Boolean(basePublic.isSubscribed ?? false);
    const nextSuspended =
      typeof body.suspended === 'boolean' ? body.suspended : Boolean(basePublic.suspended ?? false);
    const nextIsAdmin =
      typeof body.isAdmin === 'boolean'
        ? body.isAdmin
        : requestedRole
          ? requestedRole === 'admin'
          : Boolean(basePublic.isAdmin ?? basePublic.role === 'admin');

    // Validate & normalize optional real-time YouTube channel link for artist profiles
    const existingSocial =
      basePublic.socialLinks && typeof basePublic.socialLinks === 'object'
        ? (basePublic.socialLinks as Record<string, unknown>)
        : {};
    const hasYtChannelField =
      body.youtubeChannelUrl !== undefined ||
      (body.socialLinks &&
        typeof body.socialLinks === 'object' &&
        (body.socialLinks as Record<string, unknown>).youtube !== undefined);
    const rawYtChannelInput =
      body.youtubeChannelUrl !== undefined
        ? body.youtubeChannelUrl
        : body.socialLinks && typeof body.socialLinks === 'object'
          ? (body.socialLinks as Record<string, unknown>).youtube
          : undefined;
    let resolvedYoutubeChannelUrl: string | undefined =
      typeof basePublic.youtubeChannelUrl === 'string' && basePublic.youtubeChannelUrl.trim()
        ? basePublic.youtubeChannelUrl.trim()
        : typeof existingSocial.youtube === 'string' && existingSocial.youtube.trim()
          ? existingSocial.youtube.trim()
          : undefined;
    let resolvedYoutubeChannelId: string | undefined =
      typeof basePublic.youtubeChannelId === 'string' && basePublic.youtubeChannelId.trim()
        ? basePublic.youtubeChannelId.trim()
        : undefined;

    if (hasYtChannelField) {
      const trimmedYt = typeof rawYtChannelInput === 'string' ? rawYtChannelInput.trim() : '';
      if (!trimmedYt) {
        resolvedYoutubeChannelUrl = undefined;
        resolvedYoutubeChannelId = undefined;
      } else {
        const normalizedYt = normalizeYouTubeChannelInput(trimmedYt);
        if (!normalizedYt) {
          res.status(400).json({
            ok: false,
            error: 'Please enter a valid YouTube channel link (e.g. https://www.youtube.com/@artist or channel URL).',
          });
          return;
        }
        resolvedYoutubeChannelUrl = normalizedYt.channelUrl;
        if (normalizedYt.channelId) {
          resolvedYoutubeChannelId = normalizedYt.channelId;
        } else if (typeof body.youtubeChannelId === 'string' && /^UC[a-zA-Z0-9_-]{16,36}$/.test(body.youtubeChannelId.trim())) {
          resolvedYoutubeChannelId = body.youtubeChannelId.trim();
        }
      }
    }

    const nextSocialLinks: Record<string, unknown> = { ...existingSocial };
    if (resolvedYoutubeChannelUrl) {
      nextSocialLinks.youtube = resolvedYoutubeChannelUrl;
    } else if (hasYtChannelField) {
      delete nextSocialLinks.youtube;
    }

    const publicUpdates: Record<string, unknown> = {
      uid: targetUid,
      displayName,
      role: finalRole,
      isAdmin: nextIsAdmin,
      verified: typeof body.verified === 'boolean' ? body.verified : Boolean(basePublic.verified ?? false),
      featured: typeof body.featured === 'boolean' ? body.featured : Boolean(basePublic.featured ?? false),
      isSubscribed: nextIsSubscribed,
      suspended: nextSuspended,
      followersCount: (() => {
        if (body.followersCount !== undefined) {
          const parsedFollowers = Number(body.followersCount);
          if (Number.isFinite(parsedFollowers) && parsedFollowers >= 0 && parsedFollowers <= 1_000_000_000) {
            return Math.floor(parsedFollowers);
          }
        }
        return Math.max(0, Number(basePublic.followersCount ?? 0) || 0);
      })(),
      followingCount: Math.max(0, Number(basePublic.followingCount ?? 0) || 0),
      ...(typeof body.username === 'string' ? { username: body.username.trim().slice(0, 60) } : basePublic.username ? { username: basePublic.username } : {}),
      ...(typeof body.genre === 'string' ? { genre: body.genre.trim().slice(0, 80) } : basePublic.genre ? { genre: basePublic.genre } : {}),
      ...(typeof body.country === 'string' ? { country: body.country.trim().slice(0, 80) } : basePublic.country ? { country: basePublic.country } : {}),
      ...(typeof body.city === 'string' ? { city: body.city.trim().slice(0, 80) } : basePublic.city ? { city: basePublic.city } : {}),
      ...(typeof body.location === 'string' ? { location: body.location.trim().slice(0, 120) } : basePublic.location ? { location: basePublic.location } : {}),
      ...(typeof body.bio === 'string' ? { bio: body.bio.trim().slice(0, 1000) } : basePublic.bio ? { bio: basePublic.bio } : {}),
      ...(typeof body.avatarUrl === 'string'
        ? { avatarUrl: body.avatarUrl.trim().slice(0, 2048) }
        : (typeof basePublic.avatarUrl === 'string' && basePublic.avatarUrl.trim()) ||
            (typeof baseArtist.avatarUrl === 'string' && baseArtist.avatarUrl.trim())
          ? {
              avatarUrl: String(
                (typeof basePublic.avatarUrl === 'string' && basePublic.avatarUrl.trim()) ||
                  (typeof baseArtist.avatarUrl === 'string' && baseArtist.avatarUrl.trim())
              ).slice(0, 2048),
            }
          : {}),
      ...(typeof body.coverUrl === 'string' ? { coverUrl: body.coverUrl.trim().slice(0, 2048) } : basePublic.coverUrl ? { coverUrl: basePublic.coverUrl } : {}),
      ...(typeof body.contactEmail === 'string' ? { contactEmail: body.contactEmail.trim().slice(0, 254) } : nextEmail ? { contactEmail: nextEmail } : {}),
      ...(typeof body.contactPhone === 'string' ? { contactPhone: body.contactPhone.trim().slice(0, 40) } : basePublic.contactPhone ? { contactPhone: basePublic.contactPhone } : {}),
      ...(Object.keys(nextSocialLinks).length > 0 || hasYtChannelField ? { socialLinks: nextSocialLinks } : {}),
      ...(resolvedYoutubeChannelUrl
        ? { youtubeChannelUrl: resolvedYoutubeChannelUrl }
        : hasYtChannelField
          ? { youtubeChannelUrl: '' }
          : {}),
      ...(resolvedYoutubeChannelId
        ? { youtubeChannelId: resolvedYoutubeChannelId }
        : hasYtChannelField
          ? { youtubeChannelId: '' }
          : {}),
    };

    const updatedUserDoc: Record<string, unknown> = {
      uid: targetUid,
      email: nextEmail || `${targetUid}@users.zedvevo.xyz`,
      displayName,
      role: finalRole,
      isSubscribed: nextIsSubscribed,
      suspended: nextSuspended,
      createdAt: String(basePublic.createdAt || nowIso),
      updatedAt: nowIso,
    };

    let updatedArtistDoc: Record<string, unknown> | null = null;
    if (finalRole !== 'listener' || sbArtist) {
      const preservedArtistAvatar =
        typeof body.avatarUrl === 'string'
          ? body.avatarUrl.trim().slice(0, 2048)
          : String(
              (typeof baseArtist.avatarUrl === 'string' && baseArtist.avatarUrl.trim()) ||
                (typeof publicUpdates.avatarUrl === 'string' && publicUpdates.avatarUrl.trim()) ||
                ''
            ).slice(0, 2048);
      updatedArtistDoc = {
        uid: targetUid,
        artistName: displayName,
        genre: String(publicUpdates.genre || baseArtist.genre || 'Music').slice(0, 80),
        country: String(publicUpdates.country || baseArtist.country || 'Zambia').slice(0, 80),
        city: String(publicUpdates.city || baseArtist.city || 'Lusaka').slice(0, 80),
        bio: String(publicUpdates.bio || baseArtist.bio || '').slice(0, 1000),
        ...(preservedArtistAvatar ? { avatarUrl: preservedArtistAvatar } : {}),
        ...(resolvedYoutubeChannelUrl
          ? { youtubeChannelUrl: resolvedYoutubeChannelUrl }
          : hasYtChannelField
            ? { youtubeChannelUrl: '' }
            : {}),
        ...(resolvedYoutubeChannelId
          ? { youtubeChannelId: resolvedYoutubeChannelId }
          : hasYtChannelField
            ? { youtubeChannelId: '' }
            : {}),
        ...(Object.keys(nextSocialLinks).length > 0 || hasYtChannelField ? { socialLinks: nextSocialLinks } : {}),
        verified: Boolean(publicUpdates.verified),
        followersCount: Number(publicUpdates.followersCount ?? 0),
        followingCount: Number(publicUpdates.followingCount ?? 0),
        createdAt: String(baseArtist.createdAt || nowIso),
      };
    }

    const mergedPublicForSb = {
      ...basePublic,
      ...publicUpdates,
      id: targetUid,
      createdAt: String(basePublic.createdAt || nowIso),
      updatedAt: nowIso,
    };
    const sbPayload: Partial<Record<SupabaseTableName, Record<string, unknown>[]>> = {
      public_profiles: [mergedPublicForSb],
      ...(updatedArtistDoc ? { artist_profiles: [{ ...baseArtist, ...updatedArtistDoc, id: targetUid, updatedAt: nowIso }] } : {}),
    };
    const sbRes = await pushBatchToSupabase(sbPayload, { userAccessToken: sbToken });
    if (!sbRes.ok) {
      res.status(503).json({ ok: false, error: sbRes.error || 'Could not update user account in Supabase.' });
      return;
    }

    // Optional propagation of updated artist displayName to their tracks, albums & videos
    let propagatedCount = 0;
    if (body.propagateArtistName === true && displayName) {
      const [tracks, albums, videos] = await Promise.all([
        listSupabaseRows('music_tracks', 500, { userAccessToken: sbToken }).catch(() => []),
        listSupabaseRows('albums', 500, { userAccessToken: sbToken }).catch(() => []),
        listSupabaseRows('videos', 500, { userAccessToken: sbToken }).catch(() => []),
      ]);
      const sbTracksPatch: Record<string, unknown>[] = [];
      const sbAlbumsPatch: Record<string, unknown>[] = [];
      const sbVideosPatch: Record<string, unknown>[] = [];
      for (const t of tracks) {
        if (String(t.artistId || '') === targetUid && String(t.artistName || '') !== displayName) {
          sbTracksPatch.push({ ...t, artistName: displayName, updatedAt: nowIso });
          propagatedCount++;
        }
      }
      for (const a of albums) {
        if (String(a.artistId || '') === targetUid && String(a.artistName || '') !== displayName) {
          sbAlbumsPatch.push({ ...a, artistName: displayName, updatedAt: nowIso });
          propagatedCount++;
        }
      }
      for (const v of videos) {
        if (String(v.artistId || '') === targetUid && String(v.artistName || '') !== displayName) {
          sbVideosPatch.push({ ...v, artistName: displayName, updatedAt: nowIso });
          propagatedCount++;
        }
      }
      if (sbTracksPatch.length || sbAlbumsPatch.length || sbVideosPatch.length) {
        await pushBatchToSupabase(
          {
            ...(sbTracksPatch.length ? { music_tracks: sbTracksPatch } : {}),
            ...(sbAlbumsPatch.length ? { albums: sbAlbumsPatch } : {}),
            ...(sbVideosPatch.length ? { videos: sbVideosPatch } : {}),
          },
          { userAccessToken: sbToken }
        ).catch(() => {});
      }
    }

    publicCatalogCache = null;
    broadcastBatchMutation(sbPayload, 'UPDATE');
    if (propagatedCount > 0) {
      broadcastRealtimeEvent({ table: 'music_tracks', eventType: 'REFRESH', id: '*', record: null });
      broadcastRealtimeEvent({ table: 'albums', eventType: 'REFRESH', id: '*', record: null });
      broadcastRealtimeEvent({ table: 'videos', eventType: 'REFRESH', id: '*', record: null });
    }

    const roleChanged = requestedRole && requestedRole !== String(basePublic.role || 'listener');
    await writeActivityLogServer({
      userId: targetUid,
      actionType: roleChanged ? 'role_changed' : 'admin_user_updated',
      affectedRecordId: targetUid,
      targetType: 'user',
      previousValues: {
        displayName: basePublic.displayName,
        role: basePublic.role,
        verified: basePublic.verified,
        featured: basePublic.featured,
        suspended: basePublic.suspended,
        isSubscribed: basePublic.isSubscribed,
      },
      newValues: {
        displayName,
        role: finalRole,
        verified: publicUpdates.verified,
        featured: publicUpdates.featured,
        suspended: updatedUserDoc.suspended,
        isSubscribed: updatedUserDoc.isSubscribed,
      },
      details: `Admin updated account "${displayName}" (${targetUid})${propagatedCount ? ` and propagated name to ${propagatedCount} releases` : ''}.`,
      adminId: req.uid,
      adminEmail: req.userEmail,
      authToken: req.authToken,
    });

    res.json({
      ok: true,
      user: updatedUserDoc,
      profile: mergedPublicForSb,
      artistProfile: updatedArtistDoc ? { ...baseArtist, ...updatedArtistDoc, id: targetUid, updatedAt: nowIso } : null,
      propagatedCount,
    });
  }));

  // ============================================================
  // WEB PUSH NOTIFICATIONS (ADMIN ALERTS + VISITOR/USER ALERTS)
  // ============================================================

  app.get('/api/push/public-key', safeAsync(async (req: Request, res: Response) => {
    const keys = await ensureVapidKeys(extractSupabaseToken(req));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ publicKey: keys.publicKey });
  }));

  app.post('/api/push/subscribe', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
      topic?: string;
      deviceLabel?: string;
    };
    const requestedTopic: PushTopic = body.topic === 'admin' ? 'admin' : 'content';
    let userId: string | undefined;
    let userEmail: string | undefined;
    let isVerifiedAdmin = false;

    // Optional Firebase auth extraction — MANDATORY for admin topic
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearerToken) {
      try {
        const verified = await verifyFirebaseIdToken(bearerToken);
        if (verified) {
          userId = verified.uid;
          userEmail = verified.email;
          isVerifiedAdmin = await resolveIsAdminStatus(
            verified.uid,
            verified.email,
            bearerToken,
            verified as unknown as Record<string, unknown>,
            sbToken
          );
        }
      } catch {
        // Leave anonymous for public content topic
      }
    }

    if (requestedTopic === 'admin' && !isVerifiedAdmin) {
      res.status(403).json({ error: 'Only verified administrators can subscribe to admin push alerts.' });
      return;
    }

    const result = await savePushSubscription({
      endpoint: String(body.endpoint || ''),
      keys: {
        p256dh: String(body.keys?.p256dh || ''),
        auth: String(body.keys?.auth || ''),
      },
      topic: requestedTopic,
      userId,
      userEmail,
      deviceLabel: typeof body.deviceLabel === 'string' ? body.deviceLabel : undefined,
      sbToken,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Failed to save push subscription.' });
      return;
    }
    res.json({ ok: true, id: result.id, topic: requestedTopic, persistedToDb: Boolean(result.persistedToDb) });
  }));

  app.post('/api/push/unsubscribe', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const { endpoint, topic } = (req.body || {}) as { endpoint?: string; topic?: PushTopic };
    const removed = await removePushSubscription(
      String(endpoint || ''),
      topic === 'admin' || topic === 'content' ? topic : undefined,
      sbToken
    );
    res.json({ ok: true, removed });
  }));

  app.get('/api/push/recent', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const stats = await getPushStats(sbToken);
    let isAdminCaller = false;
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearerToken) {
      try {
        const verified = await verifyFirebaseIdToken(bearerToken);
        if (verified) {
          isAdminCaller = await resolveIsAdminStatus(
            verified.uid,
            verified.email,
            bearerToken,
            verified as unknown as Record<string, unknown>,
            sbToken
          );
        }
      } catch {
        // Public caller
      }
    }
    const alerts = isAdminCaller ? stats.recentAlerts : stats.recentAlerts.filter((a) => a.topic === 'content');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ alerts: alerts.slice(0, 20) });
  }));

  app.post('/api/push/notify-event', safeAsync(async (req: Request, res: Response) => {
    const sbToken = extractSupabaseToken(req);
    const body = (req.body || {}) as {
      category?: string;
      title?: string;
      body?: string;
      url?: string;
      image?: string;
      topic?: PushTopic;
    };
    const category = String(body.category || '').toLowerCase();
    const title = String(body.title || '').trim().slice(0, 120);
    const message = String(body.body || '').trim().slice(0, 260);
    const rawUrl = typeof body.url === 'string' && body.url.startsWith('/') ? body.url.slice(0, 300) : '/';
    const rawImage =
      typeof body.image === 'string' && /^https:\/\//i.test(body.image) ? body.image.slice(0, 500) : undefined;

    if (!title || !message) {
      res.status(400).json({ error: 'Notification title and message are required.' });
      return;
    }

    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    let callerUid = '';
    let isAdminCaller = false;
    if (bearerToken) {
      try {
        const verified = await verifyFirebaseIdToken(bearerToken);
        if (verified) {
          callerUid = verified.uid;
          isAdminCaller = await resolveIsAdminStatus(
            verified.uid,
            verified.email,
            bearerToken,
            verified as unknown as Record<string, unknown>,
            sbToken
          );
        }
      } catch {
        // Unauthorized
      }
    }

    if (!callerUid) {
      res.status(401).json({ error: 'Sign-in required to trigger push notifications.' });
      return;
    }

    if (category === 'broadcast' && !isAdminCaller) {
      res.status(403).json({ error: 'Only administrators can broadcast custom push alerts.' });
      return;
    }

    const targetTopic: PushTopic =
      category === 'registration' || category === 'payment' || category === 'membership' || category === 'artwork'
        ? 'admin'
        : category === 'broadcast' && body.topic === 'admin' && isAdminCaller
          ? 'admin'
          : 'content';

    const allowedCategories = new Set([
      'song',
      'video',
      'nominee',
      'registration',
      'payment',
      'membership',
      'artwork',
      'broadcast',
    ]);
    const safeCategory = (allowedCategories.has(category) ? category : 'broadcast') as
      | 'song'
      | 'video'
      | 'nominee'
      | 'registration'
      | 'payment'
      | 'membership'
      | 'artwork'
      | 'broadcast';

    const outcome = await sendWebPushToTopic(
      targetTopic,
      {
        title,
        body: message,
        url: rawUrl,
        image: rawImage,
        category: safeCategory,
        tag: `zedvevo-${safeCategory}-${Date.now()}`,
      },
      sbToken
    );
    if (targetTopic === 'content') {
      void dispatchAppCreatorWebhookEvent({
        type: safeCategory,
        title,
        body: message,
        url: rawUrl,
      }).catch(() => {});
    }
    res.json({ ok: true, topic: targetTopic, ...outcome });
  }));

  app.get('/api/admin/push/stats', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const stats = await getPushStats(extractSupabaseToken(req));
    res.setHeader('Cache-Control', 'no-store');
    res.json(stats);
  }));

  app.post('/api/admin/push/test', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const topic: PushTopic = req.body?.topic === 'content' ? 'content' : 'admin';
    const outcome = await sendWebPushToTopic(
      topic,
      {
        title: topic === 'admin' ? 'Zedvevo Admin Alert Test' : 'Zedvevo Notification Test',
        body:
          topic === 'admin'
            ? 'Real-time WhatsApp-style alerts are working on this device for registrations & payments!'
            : 'New songs, videos & nominees will appear right here on your device panel.',
        url: topic === 'admin' ? '/admin' : '/',
        category: 'test',
        tag: `zedvevo-test-${Date.now()}`,
      },
      extractSupabaseToken(req)
    );
    res.json({ ok: true, topic, ...outcome });
  }));

  // ============================================================
  // 1-YEAR K250 ARTIST MEMBERSHIP
  // ============================================================

  app.get('/api/membership/me', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const membership = await getArtistMembership(req.uid);
    const active = isMembershipRecordActive(membership);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      active,
      membership,
      freeArtworksRemaining: membership && active ? Math.max(0, membership.freeArtworksTotal - membership.freeArtworksUsed) : 0,
    });
  }));

  app.post('/api/membership/claim-artwork', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const { title, projectType, description } = (req.body || {}) as {
      title?: string;
      projectType?: 'single' | 'ep' | 'album' | 'video' | 'promo';
      description?: string;
    };
    const allowedTypes = new Set(['single', 'ep', 'album', 'video', 'promo']);
    const safeType = allowedTypes.has(String(projectType)) ? (projectType as 'single' | 'ep' | 'album' | 'video' | 'promo') : 'single';
    const result = await claimFreeArtwork(req.uid, {
      title: String(title || ''),
      projectType: safeType,
      description: String(description || ''),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Could not claim free artwork.' });
      return;
    }
    void sendWebPushToTopic('admin', {
      title: 'Free Artwork Claimed (1-Year Member)',
      body: `${result.membership?.displayName || req.userEmail || 'Artist'} requested ${safeType} artwork: "${result.request?.title}".`,
      url: '/admin',
      category: 'artwork',
      tag: `art-${result.request?.id}`,
    }).catch(() => {});
    res.json({
      ok: true,
      membership: result.membership,
      request: result.request,
      freeArtworksRemaining: result.membership
        ? Math.max(0, result.membership.freeArtworksTotal - result.membership.freeArtworksUsed)
        : 0,
    });
  }));

  app.post('/api/payments/lipila/initiate-membership', requireFirebaseAuth, paymentRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const { phoneNumber, method, displayName } = (req.body || {}) as {
      phoneNumber?: string;
      method?: MobileMoneyMethod;
      displayName?: string;
    };
    if (!method || !ALLOWED_MOBILE_MONEY_METHODS.includes(method)) {
      res.status(400).json({ error: 'Select MTN Mobile Money, Airtel Money, or Zamtel Money.' });
      return;
    }
    const normalizedPhone = typeof phoneNumber === 'string' ? normalizeZambianMobile(phoneNumber) : null;
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid Zambian Mobile Money number (097/096/095).' });
      return;
    }

    const sbToken = extractSupabaseToken(req);
    const pricing = await getDynamicUploadPricing(sbToken || req.authToken, true);
    const feeZmw = Number.isFinite(pricing.annualPlanFeeZmw) && pricing.annualPlanFeeZmw > 0
      ? pricing.annualPlanFeeZmw
      : DEFAULT_ANNUAL_MEMBERSHIP_FEE_ZMW;
    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila Mobile Money payments are not currently configured. Please contact administration.',
      });
      return;
    }

    const paymentReference = `ZED-MEM-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
    const callbackUrl = lipilaCfg.webhookUrl || (appUrl ? `${appUrl}/api/payments/lipila/webhook` : undefined);
    const nowIso = new Date().toISOString();
    const safeName = typeof displayName === 'string' && displayName.trim() ? displayName.trim().slice(0, 120) : (req.userEmail || 'Artist').split('@')[0];

    try {
      const response = await fetch(`${lipilaCfg.apiUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': lipilaCfg.apiKey,
          ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
        },
        body: JSON.stringify({
          currency: lipilaCfg.currency || 'ZMW',
          amount: feeZmw,
          accountNumber: normalizedPhone,
          paymentType: mapMethodToLipilaType(method),
          referenceId: paymentReference,
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
          ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
          narration: `Zedvevo 1-Year Artist Membership (K${feeZmw})`,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
      const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');

      if (!response.ok) {
        const classified = classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, {
          httpStatus: response.status,
        });
        const failStatus = classified === 'pending' ? 'failed' : classified;
        await saveMembershipTransaction({
          paymentReference,
          userId: req.uid,
          email: req.userEmail || '',
          displayName: safeName,
          amount: feeZmw,
          currency: 'ZMW',
          phoneNumber: normalizedPhone,
          method,
          status: failStatus,
          providerTransactionId: providerTxId || undefined,
          failureReason: detailedErrorMsg || gatewayMsg || 'Payment request was rejected by Lipila.',
          statusMessage: detailedErrorMsg || gatewayMsg || 'Payment request was rejected by Lipila.',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        res.status(response.status === 402 ? 402 : response.status).json({
          status: failStatus,
          error: detailedErrorMsg || gatewayMsg || 'Lipila rejected the membership payment request.',
          paymentReference,
        });
        return;
      }

      await saveMembershipTransaction({
        paymentReference,
        userId: req.uid,
        email: req.userEmail || '',
        displayName: safeName,
        amount: feeZmw,
        currency: 'ZMW',
        phoneNumber: normalizedPhone,
        method,
        status: 'pending',
        providerTransactionId: providerTxId || undefined,
        statusMessage: String(inner?.instructions || inner?.ussdPrompt || gatewayMsg || 'Approve the Mobile Money prompt on your phone.'),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      res.json({
        configured: true,
        status: 'pending',
        amount: feeZmw,
        currency: 'ZMW',
        paymentReference,
        providerTransactionId: providerTxId,
        merchantInstructions: String(inner?.instructions || inner?.ussdPrompt || gatewayMsg || 'Approve the Mobile Money prompt on your phone.'),
        message: 'Check your phone and enter your Mobile Money PIN to activate your 1-Year Artist Membership.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Lipila payment gateway.',
      });
    }
  }));

  app.get('/api/payments/lipila/membership/status/:referenceId', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    const tx = await getMembershipTransaction(referenceId);
    if (!tx) {
      res.status(404).json({ error: 'Membership payment reference not found.' });
      return;
    }
    if (tx.userId !== req.uid && !isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Not authorized to inspect this membership payment.' });
      return;
    }

    if (tx.status === 'paid') {
      const membership = await getArtistMembership(tx.userId);
      res.json({ status: 'paid', verified: true, amount: tx.amount, membership, paymentReference: tx.paymentReference });
      return;
    }
    if (tx.status !== 'pending') {
      res.json({
        status: tx.status,
        verified: false,
        failureReason: tx.failureReason || tx.statusMessage || `Payment ${tx.status}.`,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, tx.amount, tx.providerTransactionId);
    const nowIso = new Date().toISOString();
    if (gw.ok && gw.status === 'paid' && gw.amount >= tx.amount) {
      tx.status = 'paid';
      tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
      tx.verifiedAt = nowIso;
      tx.updatedAt = nowIso;
      tx.statusMessage = 'Membership payment confirmed!';
      await saveMembershipTransaction(tx);
      const membership = await activateArtistMembership({
        userId: tx.userId,
        email: tx.email,
        displayName: tx.displayName,
        amountPaidZmw: tx.amount,
        paymentReference: tx.paymentReference,
        providerTransactionId: tx.providerTransactionId,
        durationDays: 365,
        freeArtworksTotal: 3,
      });
      void sendWebPushToTopic('admin', {
        title: `New 1-Year Member: K${tx.amount} ZMW`,
        body: `${tx.displayName || tx.email} activated 1-Year Artist Membership (Free uploads, Free promo, 3 Artworks).`,
        url: '/admin',
        category: 'membership',
        tag: `mem-${tx.paymentReference}`,
      }).catch(() => {});
      void recordServerActivityLog({
        actionType: 'membership_activated',
        userId: tx.userId,
        targetType: 'membership',
        affectedRecordId: tx.paymentReference,
        details: `${tx.displayName || tx.email} activated 1-Year Artist Membership (K${tx.amount} ZMW) via ${tx.method}.`,
        newValues: JSON.stringify({ amount: tx.amount, method: tx.method, status: 'paid' }),
      }).catch(() => {});
      res.json({
        status: 'paid',
        verified: true,
        amount: tx.amount,
        membership,
        paymentReference: tx.paymentReference,
        message: '1-Year Artist Membership activated!',
      });
      return;
    }

    if (gw.ok && gw.status !== 'pending') {
      tx.status = gw.status;
      tx.failureReason = gw.message || `Payment ${gw.status}.`;
      tx.statusMessage = tx.failureReason;
      tx.updatedAt = nowIso;
      await saveMembershipTransaction(tx);
      res.json({
        status: tx.status,
        verified: false,
        failureReason: tx.failureReason,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    res.json({
      status: 'pending',
      verified: false,
      gatewayLookupFailed: !gw.ok,
      gatewayHttpStatus: gw.httpStatus,
      message: gw.message || 'Waiting for Mobile Money PIN approval...',
      paymentReference: tx.paymentReference,
    });
  }));

  app.get('/api/admin/memberships', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const memberships = await listAllMemberships();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ memberships });
  }));

  app.post('/api/admin/memberships/:uid', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid) {
      res.status(400).json({ error: 'Valid user UID is required.' });
      return;
    }
    const body = (req.body || {}) as {
      status?: 'active' | 'expired' | 'revoked';
      email?: string;
      displayName?: string;
      extendDays?: number;
      freeUploadsEnabled?: boolean;
      freePromotionEnabled?: boolean;
      freeArtworksTotal?: number;
      freeArtworksUsed?: number;
      artworkRequestId?: string;
      artworkStatus?: 'pending' | 'in_progress' | 'completed';
    };
    const updated = await adminUpdateArtistMembership(targetUid, {
      ...body,
      updatedBy: req.userEmail || 'admin',
    });
    res.json({ ok: true, membership: updated });
  }));

  // --- RouteNote Distribution Access Portal (K150 Once-Off, Permanent Access) ---
  app.get('/api/routenote/status', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    const sbToken = extractSupabaseToken(req);
    let [entitlement, transactions] = await Promise.all([
      getRouteNoteEntitlement(req.uid, sbToken),
      listUserRouteNoteTransactions(req.uid, sbToken),
    ]);

    // Auto-recheck any RouteNote payment that was previously marked failed by the old generic ASP.NET GET header error
    const recoverableTxs = !(entitlement && entitlement.accessGranted)
      ? transactions
          .filter(
            (t) =>
              t.status === 'failed' &&
              /one or more errors occurred|serializererrors|does not contain any json tokens/i.test(
                `${t.failureReason || ''} ${t.statusMessage || ''}`
              )
          )
          .slice(0, 3)
      : [];

    if (recoverableTxs.length > 0) {
      let updatedAny = false;
      for (const tx of recoverableTxs) {
        const gw = await queryLipilaGatewayTransaction(
          tx.paymentReference,
          ROUTENOTE_ACCESS_FEE_ZMW,
          tx.providerTransactionId
        ).catch(() => null);
        if (!gw || !gw.ok) continue;
        const nowIso = new Date().toISOString();
        if (
          gw.status === 'paid' &&
          gw.amount >= ROUTENOTE_ACCESS_FEE_ZMW &&
          tx.currency.toUpperCase() === ROUTENOTE_CURRENCY &&
          (!gw.currency || gw.currency.toUpperCase() === ROUTENOTE_CURRENCY)
        ) {
          tx.status = 'paid';
          tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
          tx.failureReason = undefined;
          tx.verifiedAt = nowIso;
          tx.updatedAt = nowIso;
          tx.statusMessage = 'RouteNote K150 payment verified by Lipila. Permanent access unlocked!';
          await saveRouteNoteTransaction(tx, sbToken);
          const grantRes = await grantPermanentRouteNoteAccessFromVerifiedPayment({
            tx,
            providerTransactionId: tx.providerTransactionId,
            sbToken,
          });
          if (grantRes.ok && grantRes.entitlement) {
            entitlement = grantRes.entitlement;
          }
          updatedAny = true;
        } else if (gw.status === 'pending') {
          tx.status = 'pending';
          tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
          tx.failureReason = undefined;
          tx.statusMessage = gw.message || 'Transaction in pending state on Lipila. Approve the prompt or check again.';
          tx.updatedAt = nowIso;
          await saveRouteNoteTransaction(tx, sbToken);
          updatedAny = true;
        } else if (gw.status !== tx.status || (gw.message && gw.message !== tx.failureReason)) {
          tx.status = gw.status;
          tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
          tx.failureReason = gw.message || `Payment ${gw.status}.`;
          tx.statusMessage = tx.failureReason;
          tx.updatedAt = nowIso;
          await saveRouteNoteTransaction(tx, sbToken);
          updatedAny = true;
        }
      }
      if (updatedAny) {
        [entitlement, transactions] = await Promise.all([
          getRouteNoteEntitlement(req.uid, sbToken),
          listUserRouteNoteTransactions(req.uid, sbToken),
        ]);
      }
    }

    const accessGranted = Boolean(entitlement && entitlement.accessGranted);
    const pendingTransaction = !accessGranted
      ? transactions.find((t) => t.status === 'pending') || null
      : null;

    const accessState: 'VERIFIED' | 'PENDING' | 'UNPAID' = accessGranted
      ? 'VERIFIED'
      : pendingTransaction
        ? 'PENDING'
        : 'UNPAID';

    const statusLabel =
      accessState === 'VERIFIED'
        ? 'VERIFIED — PERMANENT ACCESS ACTIVE'
        : accessState === 'PENDING'
          ? 'PAYMENT PROCESSING — PLEASE WAIT'
          : 'PAYMENT REQUIRED — K150 ONCE';

    res.json({
      accessState,
      statusLabel,
      accessGranted,
      feeZmw: ROUTENOTE_ACCESS_FEE_ZMW,
      currency: ROUTENOTE_CURRENCY,
      portalUrl: ROUTENOTE_PORTAL_URL,
      entitlement,
      pendingTransaction,
      transactions,
    });
  }));

  app.post('/api/payments/lipila/initiate-routenote', requireFirebaseAuth, paymentRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const sbToken = extractSupabaseToken(req);

    // Block double charging when permanent entitlement is already active
    const existingEntitlement = await getRouteNoteEntitlement(req.uid, sbToken);
    if (existingEntitlement?.accessGranted) {
      res.status(409).json({
        alreadyUnlocked: true,
        entitlement: existingEntitlement,
        status: 'paid',
        error: 'Your Zedvevo RouteNote permanent access is already active. No second payment is required.',
        message: 'Your Zedvevo RouteNote permanent access is already active.',
      });
      return;
    }

    const body = (req.body || {}) as {
      paymentMode?: 'mobile_money' | 'card';
      method?: MobileMoneyMethod;
      phoneNumber?: string;
      countryCode?: string;
      countryName?: string;
      customerName?: string;
      customerEmail?: string;
      city?: string;
    };

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila payments are not currently configured. Please contact administration.',
      });
      return;
    }

    const paymentMode = body.paymentMode === 'card' ? 'card' : 'mobile_money';
    const paymentReference = `ZED-RN-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const appBase =
      (process.env.APP_URL || '').replace(/\/$/, '') ||
      `${req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${req.get('host')}`;
    const callbackUrl = lipilaCfg.webhookUrl || (appBase ? `${appBase}/api/payments/lipila/webhook` : undefined);
    const nowIso = new Date().toISOString();
    const safeEmail = String(body.customerEmail || req.userEmail || '').trim().slice(0, 160);
    const safeName =
      String(body.customerName || '').trim().slice(0, 120) ||
      (safeEmail ? safeEmail.split('@')[0] : 'Artist');
    const safeCountryCode = String(body.countryCode || 'ZM').trim().toUpperCase().slice(0, 8);
    const safeCountryName = String(body.countryName || (safeCountryCode === 'ZM' ? 'Zambia' : safeCountryCode)).trim().slice(0, 80);
    const safeCity = String(body.city || '').trim().slice(0, 80);

    // Visa / Mastercard via existing Lipila card checkout
    if (paymentMode === 'card') {
      const cardPhone = String(body.phoneNumber || '').trim().slice(0, 32);
      const cardRes = await initiateLipilaCardCheckout({
        apiUrl: lipilaCfg.apiUrl,
        apiKey: lipilaCfg.apiKey,
        apiSecret: lipilaCfg.apiSecret,
        merchantId: lipilaCfg.merchantId,
        callbackUrl,
        redirectUrl: `${appBase}/routenote?rnRef=${encodeURIComponent(paymentReference)}`,
        currency: ROUTENOTE_CURRENCY,
        amount: ROUTENOTE_ACCESS_FEE_ZMW,
        referenceId: paymentReference,
        customerEmail: safeEmail || 'artist@zedvevo.xyz',
        customerName: safeName,
        phoneNumber: cardPhone || undefined,
        countryCode: safeCountryCode,
        countryName: safeCountryName,
        city: safeCity || undefined,
        narration: `${ROUTENOTE_PAYMENT_DESCRIPTION} (K${ROUTENOTE_ACCESS_FEE_ZMW} ZMW · Artist ${req.uid})`,
      });

      if (!cardRes.ok) {
        await saveRouteNoteTransaction(
          {
            id: crypto.randomUUID(),
            paymentReference,
            userId: req.uid,
            artistId: req.uid,
            userEmail: safeEmail,
            displayName: safeName,
            purpose: ROUTENOTE_PAYMENT_PURPOSE,
            description: ROUTENOTE_PAYMENT_DESCRIPTION,
            amount: ROUTENOTE_ACCESS_FEE_ZMW,
            currency: ROUTENOTE_CURRENCY,
            paymentMethod: 'Visa / Mastercard',
            phoneNumber: cardPhone,
            status: 'failed',
            providerTransactionId: cardRes.providerTransactionId,
            failureReason: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
            statusMessage: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );
        res.status(cardRes.status >= 400 && cardRes.status < 600 ? cardRes.status : 502).json({
          status: 'failed',
          paymentReference,
          error: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
        });
        return;
      }

      await saveRouteNoteTransaction(
        {
          id: crypto.randomUUID(),
          paymentReference,
          userId: req.uid,
          artistId: req.uid,
          userEmail: safeEmail,
          displayName: safeName,
          purpose: ROUTENOTE_PAYMENT_PURPOSE,
          description: ROUTENOTE_PAYMENT_DESCRIPTION,
          amount: ROUTENOTE_ACCESS_FEE_ZMW,
          currency: ROUTENOTE_CURRENCY,
          paymentMethod: 'Visa / Mastercard',
          phoneNumber: cardPhone,
          status: 'pending',
          providerTransactionId: cardRes.providerTransactionId,
          checkoutUrl: cardRes.checkoutUrl,
          statusMessage: cardRes.message || 'Complete your card payment on Lipila to unlock RouteNote access.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        sbToken
      );

      res.json({
        configured: true,
        status: 'pending',
        amount: ROUTENOTE_ACCESS_FEE_ZMW,
        currency: ROUTENOTE_CURRENCY,
        paymentReference,
        providerTransactionId: cardRes.providerTransactionId,
        checkoutUrl: cardRes.checkoutUrl,
        message: 'Complete your K150 Visa/Mastercard checkout to permanently unlock RouteNote Distribution access.',
      });
      return;
    }

    // Zambian Mobile Money via existing Lipila collection endpoint
    const mmMethod = body.method;
    if (!mmMethod || !ALLOWED_MOBILE_MONEY_METHODS.includes(mmMethod)) {
      res.status(400).json({ error: 'Select MTN Mobile Money, Airtel Money, or Zamtel Money.' });
      return;
    }
    const normalizedPhone = typeof body.phoneNumber === 'string' ? normalizeZambianMobile(body.phoneNumber) : null;
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid Zambian Mobile Money number (097/096/095).' });
      return;
    }

    try {
      const response = await fetch(`${lipilaCfg.apiUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': lipilaCfg.apiKey,
          ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
        },
        body: JSON.stringify({
          currency: ROUTENOTE_CURRENCY,
          amount: ROUTENOTE_ACCESS_FEE_ZMW,
          accountNumber: normalizedPhone,
          paymentType: mapMethodToLipilaType(mmMethod),
          referenceId: paymentReference,
          ...(safeEmail ? { email: safeEmail } : {}),
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
          ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
          narration: `${ROUTENOTE_PAYMENT_DESCRIPTION} (K${ROUTENOTE_ACCESS_FEE_ZMW})`,
        }),
        signal: AbortSignal.timeout(12_000),
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
      const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');

      if (!response.ok) {
        const classified = classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, { httpStatus: response.status });
        const failStatus = classified === 'pending' ? 'failed' : classified;
        await saveRouteNoteTransaction(
          {
            id: crypto.randomUUID(),
            paymentReference,
            userId: req.uid,
            artistId: req.uid,
            userEmail: safeEmail,
            displayName: safeName,
            purpose: ROUTENOTE_PAYMENT_PURPOSE,
            description: ROUTENOTE_PAYMENT_DESCRIPTION,
            amount: ROUTENOTE_ACCESS_FEE_ZMW,
            currency: ROUTENOTE_CURRENCY,
            paymentMethod: mmMethod,
            phoneNumber: normalizedPhone,
            status: failStatus,
            providerTransactionId: providerTxId || undefined,
            failureReason: detailedErrorMsg || gatewayMsg || 'Payment request was rejected by Lipila.',
            statusMessage: detailedErrorMsg || gatewayMsg || 'Payment request was rejected by Lipila.',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );
        res.status(response.status === 402 ? 402 : response.status).json({
          status: failStatus,
          paymentReference,
          error: detailedErrorMsg || gatewayMsg || 'Lipila rejected the K150 RouteNote payment request.',
        });
        return;
      }

      const initialStatus = classifyLipilaGatewayStatus(inner?.status || data?.status || 'pending', gatewayMsg);
      if (initialStatus !== 'pending' && initialStatus !== 'paid') {
        await saveRouteNoteTransaction(
          {
            id: crypto.randomUUID(),
            paymentReference,
            userId: req.uid,
            artistId: req.uid,
            userEmail: safeEmail,
            displayName: safeName,
            purpose: ROUTENOTE_PAYMENT_PURPOSE,
            description: ROUTENOTE_PAYMENT_DESCRIPTION,
            amount: ROUTENOTE_ACCESS_FEE_ZMW,
            currency: ROUTENOTE_CURRENCY,
            paymentMethod: mmMethod,
            phoneNumber: normalizedPhone,
            status: initialStatus,
            providerTransactionId: providerTxId || undefined,
            failureReason: gatewayMsg || `Lipila returned ${initialStatus}.`,
            statusMessage: gatewayMsg || `Lipila returned ${initialStatus}.`,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          sbToken
        );
        res.status(402).json({
          status: initialStatus,
          paymentReference,
          error: gatewayMsg || `Lipila returned ${initialStatus}.`,
        });
        return;
      }

      const merchantInstructions = String(
        inner?.instructions || inner?.ussdPrompt || gatewayMsg || 'Approve the K150 Mobile Money prompt on your phone.'
      );
      await saveRouteNoteTransaction(
        {
          id: crypto.randomUUID(),
          paymentReference,
          userId: req.uid,
          artistId: req.uid,
          userEmail: safeEmail,
          displayName: safeName,
          purpose: ROUTENOTE_PAYMENT_PURPOSE,
          description: ROUTENOTE_PAYMENT_DESCRIPTION,
          amount: ROUTENOTE_ACCESS_FEE_ZMW,
          currency: ROUTENOTE_CURRENCY,
          paymentMethod: mmMethod,
          phoneNumber: normalizedPhone,
          status: 'pending',
          providerTransactionId: providerTxId || undefined,
          statusMessage: merchantInstructions,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        sbToken
      );

      res.json({
        configured: true,
        status: 'pending',
        amount: ROUTENOTE_ACCESS_FEE_ZMW,
        currency: ROUTENOTE_CURRENCY,
        paymentReference,
        providerTransactionId: providerTxId || undefined,
        merchantInstructions,
        message: 'Check your phone and enter your Mobile Money PIN to pay K150 and permanently unlock RouteNote access.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Lipila payment gateway.',
      });
    }
  }));

  app.get('/api/payments/lipila/routenote/status/:referenceId', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    const sbToken = extractSupabaseToken(req);
    const tx = await getRouteNoteTransaction(referenceId, sbToken);
    if (!tx) {
      res.status(404).json({ error: 'RouteNote payment reference not found.' });
      return;
    }
    if (tx.userId !== req.uid && !isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Not authorized to verify this RouteNote payment.' });
      return;
    }

    if (tx.status === 'paid') {
      const entitlement = await getRouteNoteEntitlement(tx.userId, sbToken);
      res.json({
        status: 'paid',
        verified: true,
        amount: tx.amount,
        currency: tx.currency,
        entitlement,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    const forceRecheck =
      req.query.recheck === '1' ||
      req.query.recheck === 'true' ||
      (tx.status === 'failed' &&
        /one or more errors occurred|serializererrors|does not contain any json tokens/i.test(
          `${tx.failureReason || ''} ${tx.statusMessage || ''}`
        ));

    if (tx.status !== 'pending' && !forceRecheck) {
      res.json({
        status: tx.status,
        verified: false,
        amount: tx.amount,
        currency: tx.currency,
        failureReason: tx.failureReason || tx.statusMessage || `Payment ${tx.status}.`,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, ROUTENOTE_ACCESS_FEE_ZMW, tx.providerTransactionId);
    const nowIso = new Date().toISOString();

    if (gw.ok && gw.status === 'paid' && gw.amount >= ROUTENOTE_ACCESS_FEE_ZMW) {
      if (
        tx.currency.toUpperCase() !== ROUTENOTE_CURRENCY ||
        (gw.currency && gw.currency.toUpperCase() !== ROUTENOTE_CURRENCY)
      ) {
        res.status(400).json({
          status: 'failed',
          verified: false,
          failureReason: `Currency mismatch. Expected ${ROUTENOTE_CURRENCY}.`,
          paymentReference: tx.paymentReference,
        });
        return;
      }

      tx.status = 'paid';
      tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
      tx.failureReason = undefined;
      tx.verifiedAt = nowIso;
      tx.updatedAt = nowIso;
      tx.statusMessage = 'RouteNote K150 payment verified by Lipila. Permanent access unlocked!';
      await saveRouteNoteTransaction(tx, sbToken);

      const grantRes = await grantPermanentRouteNoteAccessFromVerifiedPayment({
        tx,
        providerTransactionId: tx.providerTransactionId,
        sbToken,
      });
      if (!grantRes.ok) {
        res.status(409).json({
          status: 'failed',
          verified: false,
          failureReason: grantRes.error || 'Could not bind payment to artist account.',
          paymentReference: tx.paymentReference,
        });
        return;
      }

      void sendWebPushToTopic('admin', {
        title: `RouteNote Unlocked: K${ROUTENOTE_ACCESS_FEE_ZMW} ZMW`,
        body: `${tx.displayName || tx.userEmail} permanently unlocked RouteNote Distribution access via ${tx.paymentMethod}.`,
        url: '/admin',
        category: 'payment',
        tag: `rn-${tx.paymentReference}`,
      }).catch(() => {});

      void recordServerActivityLog({
        actionType: 'routenote_access_unlocked',
        userId: tx.userId,
        targetType: 'routenote_access',
        affectedRecordId: tx.paymentReference,
        details: `${tx.displayName || tx.userEmail} permanently unlocked RouteNote Distribution access (K${ROUTENOTE_ACCESS_FEE_ZMW} ZMW) via ${tx.paymentMethod}.`,
        newValues: JSON.stringify({
          amount: ROUTENOTE_ACCESS_FEE_ZMW,
          currency: ROUTENOTE_CURRENCY,
          method: tx.paymentMethod,
          accessGranted: true,
        }),
      }).catch(() => {});

      res.json({
        status: 'paid',
        verified: true,
        amount: tx.amount,
        currency: tx.currency,
        entitlement: grantRes.entitlement,
        paymentReference: tx.paymentReference,
        message: 'Payment verified! Permanent RouteNote Distribution access is now active.',
      });
      return;
    }

    if (gw.ok && gw.status !== 'pending') {
      tx.status = gw.status;
      tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
      tx.failureReason = gw.message || `Payment ${gw.status}.`;
      tx.statusMessage = tx.failureReason;
      tx.updatedAt = nowIso;
      await saveRouteNoteTransaction(tx, sbToken);
      res.json({
        status: tx.status,
        verified: false,
        amount: tx.amount,
        currency: tx.currency,
        failureReason: tx.failureReason,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    if (gw.ok && gw.status === 'pending') {
      const recoveredFromFailure = tx.status !== 'pending';
      const gotNewProviderId = Boolean(gw.providerTransactionId && !tx.providerTransactionId);
      if (recoveredFromFailure || gotNewProviderId) {
        tx.status = 'pending';
        tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
        tx.failureReason = undefined;
        tx.statusMessage = gw.message || 'Transaction in pending state on Lipila. Waiting for confirmation.';
        tx.updatedAt = nowIso;
        await saveRouteNoteTransaction(tx, sbToken);
      }
    }

    res.json({
      status: gw.ok ? 'pending' : tx.status,
      verified: false,
      gatewayLookupFailed: !gw.ok,
      gatewayHttpStatus: gw.httpStatus,
      amount: tx.amount,
      currency: tx.currency,
      message: gw.message || 'Waiting for payment confirmation from Lipila...',
      failureReason: !gw.ok && tx.status !== 'pending' ? tx.failureReason : undefined,
      paymentReference: tx.paymentReference,
    });
  }));

  app.get('/api/admin/routenote', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const sbToken = extractSupabaseToken(req);
    const [entitlements, transactions, nativeTableConnected] = await Promise.all([
      listRouteNoteEntitlements(sbToken),
      listAllRouteNoteTransactions(sbToken),
      isNativeRouteNoteTableAvailable(sbToken),
    ]);

    const paidTxs = transactions.filter((t) => t.status === 'paid');
    const pendingTxs = transactions.filter((t) => t.status === 'pending');
    const failedTxs = transactions.filter((t) =>
      ['failed', 'insufficient_funds', 'declined', 'cancelled', 'timeout'].includes(t.status)
    );

    res.json({
      nativeTableConnected,
      feeZmw: ROUTENOTE_ACCESS_FEE_ZMW,
      summary: {
        totalUnlockedArtists: entitlements.filter((e) => e.accessGranted).length,
        totalPaidPayments: paidTxs.length,
        totalRevenueZmw: paidTxs.reduce((sum, t) => sum + (Number(t.amount) || 0), 0),
        pendingTransactions: pendingTxs.length,
        failedTransactions: failedTxs.length,
        manualGrants: entitlements.filter((e) => e.accessGranted && e.paymentStatus === 'admin_grant').length,
      },
      entitlements,
      transactions,
    });
  }));

  app.post('/api/admin/routenote/:userId/access', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId || targetUserId.length > 160) {
      res.status(400).json({ error: 'Valid target artist user ID is required.' });
      return;
    }
    const body = (req.body || {}) as {
      action?: 'grant' | 'revoke';
      reason?: string;
      artistId?: string;
      userEmail?: string;
      displayName?: string;
    };
    const action = body.action === 'revoke' ? 'revoke' : body.action === 'grant' ? 'grant' : null;
    if (!action) {
      res.status(400).json({ error: 'Action must be "grant" or "revoke".' });
      return;
    }
    const reason = String(body.reason || '').trim();
    if (reason.length < 4) {
      res.status(400).json({ error: 'Please provide an audit reason (at least 4 characters).' });
      return;
    }

    const sbToken = extractSupabaseToken(req);
    const updated = await adminSetRouteNoteAccess({
      userId: targetUserId,
      artistId: body.artistId,
      userEmail: body.userEmail,
      displayName: body.displayName,
      action,
      adminEmail: req.userEmail || 'admin',
      reason,
      sbToken,
    });

    await Promise.allSettled([
      recordServerAdminLog({
        adminId: req.uid || 'admin',
        adminEmail: req.userEmail || 'admin',
        action: action === 'grant' ? 'routenote_access_manual_grant' : 'routenote_access_manual_revoke',
        targetType: 'routenote_access',
        targetId: targetUserId,
        details: `${action === 'grant' ? 'Granted' : 'Revoked'} RouteNote portal access for ${updated.displayName || updated.userEmail || targetUserId}. Reason: ${reason} (payment status preserved as "${updated.paymentStatus}")`,
      }),
      recordServerActivityLog({
        actionType: action === 'grant' ? 'routenote_access_granted_by_admin' : 'routenote_access_revoked_by_admin',
        userId: targetUserId,
        adminId: req.uid || 'admin',
        adminEmail: req.userEmail || 'admin',
        targetType: 'routenote_access',
        affectedRecordId: targetUserId,
        details: `Admin ${action === 'grant' ? 'granted' : 'revoked'} RouteNote portal access: ${reason}`,
        newValues: JSON.stringify({
          accessGranted: updated.accessGranted,
          paymentStatus: updated.paymentStatus,
          reason,
        }),
      }),
    ]);

    res.json({ ok: true, entitlement: updated });
  }));

  // --- Geo Detection (All African Countries & Currency Auto-Detect) ---
  app.get('/api/geo/detect', (req: Request, res: Response) => {
    const raw =
      String(
        req.headers['x-vercel-ip-country'] ||
          req.headers['cf-ipcountry'] ||
          req.headers['x-country-code'] ||
          req.headers['x-appengine-country'] ||
          ''
      )
        .trim()
        .toUpperCase();
    const valid = /^[A-Z]{2}$/.test(raw) && raw !== 'XX' && raw !== 'T1' ? raw : '';
    res.setHeader('Cache-Control', 'no-store');
    res.json({ countryCode: valid || null });
  });

  // --- Real-Time Platform Activity & Administrator Action Audit Logs ---
  app.get('/api/admin/audit-logs', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    const serverLogs = await getAllServerAuditLogs();
    const localRecent = readServerActivityLogs().slice(0, 150);
    const mergedActivityMap = new Map<string, (typeof serverLogs.activityLogs)[number]>();
    for (const item of serverLogs.activityLogs) {
      mergedActivityMap.set(item.id, item);
    }
    for (const item of localRecent) {
      if (!mergedActivityMap.has(item.id)) {
        mergedActivityMap.set(item.id, {
          id: item.id,
          actionType: item.actionType,
          userId: item.userId,
          adminId: item.adminId,
          targetType: item.targetType,
          affectedRecordId: item.affectedRecordId,
          details: item.details,
          previousValues: item.previousValues,
          newValues: item.newValues,
          timestamp: item.timestamp,
        });
      }
    }
    const activityLogs = Array.from(mergedActivityMap.values())
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 250);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      activityLogs,
      adminLogs: serverLogs.adminLogs,
    });
  }));

  app.post('/api/audit-logs/record', requireFirebaseAuth, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind === 'admin' ? 'admin' : 'activity';
    const isAdminCaller = isVerifiedAdminRequest(req);

    if (kind === 'admin') {
      if (!isAdminCaller) {
        res.status(403).json({ error: 'Administrator access required.' });
        return;
      }
      const action = typeof body.action === 'string' ? body.action.trim() : '';
      const targetType = typeof body.targetType === 'string' ? body.targetType.trim() : 'system';
      if (!action) {
        res.status(400).json({ error: 'action is required.' });
        return;
      }
      const saved = await recordServerAdminLog({
        adminId: req.uid,
        adminEmail: req.userEmail || 'admin',
        action,
        targetType,
        targetId: typeof body.targetId === 'string' ? body.targetId.trim() : undefined,
        details: typeof body.details === 'string' ? body.details.trim() : undefined,
      });
      await recordServerActivityLog({
        actionType: 'admin_action',
        userId: req.uid,
        adminId: req.uid,
        adminEmail: req.userEmail || 'admin',
        targetType,
        affectedRecordId: saved.targetId || saved.id,
        details: `${action}${saved.details ? ` · ${saved.details}` : ''}`,
      });
      res.json({ ok: true, entry: saved });
      return;
    }

    const actionType = typeof body.actionType === 'string' ? body.actionType.trim() : '';
    const affectedRecordId = typeof body.affectedRecordId === 'string' ? body.affectedRecordId.trim() : '';
    if (!actionType || !affectedRecordId) {
      res.status(400).json({ error: 'actionType and affectedRecordId are required.' });
      return;
    }
    const ADMIN_ONLY_ACTIONS = new Set(['admin_settings_updated', 'admin_user_updated', 'advertisement_updated', 'payment_status_updated', 'report_updated']);
    if (!isAdminCaller && ADMIN_ONLY_ACTIONS.has(actionType)) {
      res.status(403).json({ error: 'Administrator privileges required for this action type.' });
      return;
    }
    const serialize = (v: unknown): string | undefined => {
      if (v === undefined || v === null) return undefined;
      try {
        return typeof v === 'string' ? v : JSON.stringify(v);
      } catch {
        return undefined;
      }
    };
    const saved = await recordServerActivityLog({
      actionType,
      userId: isAdminCaller && typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : req.uid,
      adminId: isAdminCaller ? req.uid : undefined,
      adminEmail: isAdminCaller ? req.userEmail : undefined,
      targetType: typeof body.targetType === 'string' ? body.targetType.trim() : undefined,
      affectedRecordId,
      details: typeof body.details === 'string' ? body.details.trim() : undefined,
      previousValues: serialize(body.previousValues),
      newValues: serialize(body.newValues),
    });
    res.json({ ok: true, entry: saved });
  }));

  // --- Lipila Hosted Visa / Mastercard Card Checkout (never handles raw PAN/CVV) ---
  app.post('/api/payments/lipila/initiate-card', requireFirebaseAuth, paymentRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.uid) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const body = (req.body || {}) as {
      purpose?: 'song' | 'video' | 'membership';
      uploadId?: string;
      title?: string;
      countryCode?: string;
      countryName?: string;
      currency?: string;
      customerName?: string;
      customerEmail?: string;
      phoneNumber?: string;
      city?: string;
    };
    const purpose = body.purpose;
    if (purpose !== 'song' && purpose !== 'video' && purpose !== 'membership') {
      res.status(400).json({ error: 'Valid purpose (song, video, or membership) is required.' });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila payments are not currently configured. Please contact administration.',
      });
      return;
    }

    const sbToken = extractSupabaseToken(req);
    const pricing = await getDynamicUploadPricing(sbToken || req.authToken, true);
    const amountZmw =
      purpose === 'membership'
        ? Number.isFinite(pricing.annualPlanFeeZmw) && pricing.annualPlanFeeZmw > 0
          ? pricing.annualPlanFeeZmw
          : DEFAULT_ANNUAL_MEMBERSHIP_FEE_ZMW
        : purpose === 'song'
        ? pricing.songPublishFeeZmw
        : pricing.videoPublishFeeZmw;

    if (!Number.isFinite(amountZmw) || amountZmw <= 0) {
      res.status(400).json({ error: 'Selected item has no payment fee due.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const safeCountryCode = String(body.countryCode || 'ZM').trim().toUpperCase().slice(0, 8);
    const safeCountryName = String(body.countryName || (safeCountryCode === 'ZM' ? 'Zambia' : safeCountryCode)).trim().slice(0, 80);
    const safeCurrency = String(body.currency || 'ZMW').trim().toUpperCase().slice(0, 8) || 'ZMW';
    const appBase =
      (process.env.APP_URL || '').replace(/\/$/, '') ||
      `${req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${req.get('host')}`;
    const callbackUrl = lipilaCfg.webhookUrl || (appBase ? `${appBase}/api/payments/lipila/webhook` : undefined);
    const paymentReference =
      purpose === 'membership'
        ? `ZED-MEM-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
        : `ZED-${purpose.toUpperCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const safeTitle = String(body.title || (purpose === 'membership' ? '1-Year Artist Membership' : `${purpose} upload`)).trim().slice(0, 120);
    const safeName = String(body.customerName || req.userEmail || 'Artist').trim().slice(0, 120);
    const safeEmail = String(body.customerEmail || req.userEmail || 'artist@zedvevo.xyz').trim().slice(0, 160);
    const safePhone = String(body.phoneNumber || '').trim().slice(0, 32);
    const safeCity = String(body.city || '').trim().slice(0, 80);

    const cardRes = await initiateLipilaCardCheckout({
      apiUrl: lipilaCfg.apiUrl,
      apiKey: lipilaCfg.apiKey,
      apiSecret: lipilaCfg.apiSecret,
      merchantId: lipilaCfg.merchantId,
      callbackUrl,
      redirectUrl: `${appBase}/?paymentRef=${encodeURIComponent(paymentReference)}`,
      currency: 'ZMW',
      amount: amountZmw,
      referenceId: paymentReference,
      customerEmail: safeEmail,
      customerName: safeName,
      phoneNumber: safePhone || undefined,
      countryCode: safeCountryCode,
      countryName: safeCountryName,
      city: safeCity || undefined,
      narration: `Zedvevo ${safeTitle} (K${amountZmw} ZMW · ${safeCountryCode}/${safeCurrency})`,
    });

    if (!cardRes.ok) {
      if (purpose === 'song' || purpose === 'video') {
        const failReason = cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.';
        const failTx: LipilaLedgerTransaction = {
          id: paymentReference,
          paymentReference,
          uploadId: String(body.uploadId || `card_${Date.now()}`).trim().slice(0, 128),
          uploadType: purpose,
          title: safeTitle,
          userId: req.uid,
          userEmail: req.userEmail || '',
          paymentMethod: 'Visa / Mastercard',
          phoneNumber: safePhone,
          amount: amountZmw,
          currency: 'ZMW',
          status: 'failed',
          workflowStatus: 'PAYMENT_FAILED',
          failureReason: failReason,
          statusMessage: failReason,
          providerTransactionId: cardRes.providerTransactionId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const ledger = readLedger();
        ledger.transactions[paymentReference] = failTx;
        writeLedger(ledger);
        await saveLipilaTxToSupabase(failTx, undefined, req.authToken).catch(() => {});
        await persistLipilaTxToFirestore(failTx, req.authToken).catch(() => {});
        broadcastPaymentSync(failTx);
      }
      res.status(cardRes.status >= 400 && cardRes.status < 600 ? cardRes.status : 502).json({
        configured: true,
        status: 'failed',
        workflowStatus: 'PAYMENT_FAILED',
        failureReason: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
        paymentReference,
        error: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
      });
      return;
    }

    if (purpose === 'membership') {
      await saveMembershipTransaction({
        paymentReference,
        userId: req.uid,
        email: req.userEmail || '',
        displayName: safeName,
        amount: amountZmw,
        currency: 'ZMW',
        phoneNumber: '',
        method: 'Visa / Mastercard',
        status: 'pending',
        providerTransactionId: cardRes.providerTransactionId,
        statusMessage: cardRes.message,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      const uploadId = String(body.uploadId || `card_${Date.now()}`).trim().slice(0, 128);
      const tx: LipilaLedgerTransaction = {
        id: paymentReference,
        paymentReference,
        uploadId,
        uploadType: purpose,
        title: safeTitle,
        userId: req.uid,
        userEmail: req.userEmail || '',
        paymentMethod: 'Visa / Mastercard',
        phoneNumber: safePhone,
        amount: amountZmw,
        currency: 'ZMW',
        status: 'pending',
        workflowStatus: 'PENDING_PAYMENT',
        providerTransactionId: cardRes.providerTransactionId,
        statusMessage: cardRes.message,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const ledger = readLedger();
      ledger.transactions[paymentReference] = tx;
      writeLedger(ledger);
      await saveLipilaTxToSupabase(tx, undefined, req.authToken).catch(() => {});
      await persistLipilaTxToFirestore(tx, req.authToken).catch(() => {});
      broadcastPaymentSync(tx);
    }

    res.json({
      ok: true,
      status: 'pending',
      workflowStatus: 'PENDING_PAYMENT',
      paymentReference,
      amount: amountZmw,
      currency: 'ZMW',
      method: 'Visa / Mastercard',
      checkoutUrl: cardRes.checkoutUrl,
      providerTransactionId: cardRes.providerTransactionId,
      message: cardRes.message,
    });
  }));

  // --- Public & Authenticated Real-Time Contributions (Mobile Money ZM / Visa & Mastercard Everywhere) ---
  app.get('/api/contributions/summary', safeAsync(async (_req: Request, res: Response) => {
    const summary = await getContributionsSummary();
    res.setHeader('Cache-Control', 'no-store');
    res.json(summary);
  }));

  app.post('/api/payments/lipila/initiate-contribution', paymentRateLimiter, safeAsync(async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      amountLocal?: number;
      amountZmw?: number;
      countryCode?: string;
      countryName?: string;
      currency?: string;
      method?: string;
      phoneNumber?: string;
      supporterName?: string;
      supporterEmail?: string;
      message?: string;
      userId?: string;
    };

    const countryCode = String(body.countryCode || 'ZM').trim().toUpperCase();
    const countryName = String(body.countryName || (countryCode === 'ZM' ? 'Zambia' : countryCode)).trim().slice(0, 80);
    const currency = String(body.currency || (countryCode === 'ZM' ? 'ZMW' : 'USD')).trim().toUpperCase().slice(0, 8);
    const method = String(body.method || '').trim();
    const isZm = countryCode === 'ZM';
    const isCard = method.toLowerCase().includes('visa') || method.toLowerCase().includes('mastercard') || method.toLowerCase() === 'card';

    if (!isZm && !isCard) {
      res.status(400).json({
        error: 'Outside Zambia, contributions must be completed using Visa / Mastercard.',
      });
      return;
    }

    const localAmount = Number(body.amountLocal);
    const amountZmw = Number(body.amountZmw);
    if (!Number.isFinite(localAmount) || localAmount <= 0 || !Number.isFinite(amountZmw) || amountZmw < 1) {
      res.status(400).json({ error: 'Enter a valid contribution amount (minimum equivalent of K1 ZMW).' });
      return;
    }
    if (amountZmw > 500_000) {
      res.status(400).json({ error: 'Single contribution exceeds the maximum allowed limit.' });
      return;
    }

    const lipilaCfg = getEffectiveLipilaConfig();
    if (!lipilaCfg.enabled || !lipilaCfg.apiKey) {
      res.status(503).json({
        configured: false,
        error: 'Lipila payments are not currently configured. Please contact administration.',
      });
      return;
    }

    const safeName = String(body.supporterName || 'Supporter').trim().slice(0, 80) || 'Supporter';
    const safeEmail = typeof body.supporterEmail === 'string' ? body.supporterEmail.trim().slice(0, 120) : '';
    const safePhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim().slice(0, 32) : '';
    const safeCity = typeof (body as { city?: string }).city === 'string' ? String((body as { city?: string }).city).trim().slice(0, 80) : '';
    const safeMsg = typeof body.message === 'string' ? body.message.trim().slice(0, 240) : '';
    const safeUid = typeof body.userId === 'string' ? body.userId.trim().slice(0, 128) : undefined;
    const paymentReference = `ZED-CONTRIB-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const appBase =
      (process.env.APP_URL || '').replace(/\/$/, '') ||
      `${req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http'}://${req.get('host')}`;
    const callbackUrl = lipilaCfg.webhookUrl || (appBase ? `${appBase}/api/payments/lipila/webhook` : undefined);
    const nowIso = new Date().toISOString();

    if (isCard) {
      const cardRes = await initiateLipilaCardCheckout({
        apiUrl: lipilaCfg.apiUrl,
        apiKey: lipilaCfg.apiKey,
        apiSecret: lipilaCfg.apiSecret,
        merchantId: lipilaCfg.merchantId,
        callbackUrl,
        redirectUrl: `${appBase}/?contributionRef=${encodeURIComponent(paymentReference)}`,
        currency: isZm ? 'ZMW' : currency,
        amount: Math.max(1, Math.round(localAmount * 100) / 100),
        referenceId: paymentReference,
        customerEmail: safeEmail || 'supporter@zedvevo.xyz',
        customerName: safeName,
        phoneNumber: safePhone || undefined,
        countryCode,
        countryName,
        city: safeCity || undefined,
        narration: `Zedvevo Contribution from ${safeName} (${countryName})`,
      });

      if (!cardRes.ok) {
        res.status(cardRes.status >= 400 && cardRes.status < 600 ? cardRes.status : 502).json({
          status: 'failed',
          paymentReference,
          error: cardRes.message || 'Visa/Mastercard checkout could not be initialized on Lipila.',
        });
        return;
      }

      await saveContributionTx({
        paymentReference,
        userId: safeUid,
        supporterName: safeName,
        supporterEmail: safeEmail || undefined,
        message: safeMsg || undefined,
        countryCode,
        countryName,
        currency: isZm ? 'ZMW' : currency,
        localAmount: Math.round(localAmount * 100) / 100,
        amountZmw: Math.round(amountZmw * 100) / 100,
        method: 'Visa / Mastercard',
        status: 'pending',
        providerTransactionId: cardRes.providerTransactionId,
        checkoutUrl: cardRes.checkoutUrl,
        statusMessage: cardRes.message,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      res.json({
        ok: true,
        status: 'pending',
        paymentReference,
        method: 'Visa / Mastercard',
        checkoutUrl: cardRes.checkoutUrl,
        providerTransactionId: cardRes.providerTransactionId,
        localAmount: Math.round(localAmount * 100) / 100,
        amountZmw: Math.round(amountZmw * 100) / 100,
        currency: isZm ? 'ZMW' : currency,
        message: cardRes.message,
      });
      return;
    }

    // Zambia Mobile Money contribution
    const normalizedPhone = typeof body.phoneNumber === 'string' ? normalizeZambianMobile(body.phoneNumber) : null;
    if (!normalizedPhone) {
      res.status(400).json({ error: 'Enter a valid Zambian Mobile Money number (097/096/095).' });
      return;
    }
    const mmMethod: MobileMoneyMethod =
      method === 'Airtel Money' || method === 'Zamtel Money' ? method : 'MTN Mobile Money';
    const chargeZmw = Math.max(1, Math.round(amountZmw * 100) / 100);

    try {
      const response = await fetch(`${lipilaCfg.apiUrl}/collections/mobile-money`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': lipilaCfg.apiKey,
          ...(lipilaCfg.apiSecret ? { 'x-api-secret': lipilaCfg.apiSecret } : {}),
        },
        body: JSON.stringify({
          currency: 'ZMW',
          amount: chargeZmw,
          accountNumber: normalizedPhone,
          paymentType: mapMethodToLipilaType(mmMethod),
          referenceId: paymentReference,
          ...(callbackUrl ? { callbackUrl } : {}),
          ...(lipilaCfg.merchantId ? { merchantId: lipilaCfg.merchantId } : {}),
          ...(lipilaCfg.merchantChatId ? { merchantChatId: lipilaCfg.merchantChatId } : {}),
          narration: `Zedvevo Contribution from ${safeName} (K${chargeZmw})`,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const gatewayMsg = String(inner?.message || data?.message || '');
      const detailedErrorMsg = extractLipilaErrorDetail(data, gatewayMsg);
      const providerTxId = String(inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || '');

      if (!response.ok) {
        const classified = classifyLipilaGatewayStatus('failed', detailedErrorMsg || gatewayMsg, {
          httpStatus: response.status,
        });
        const failStatus = classified === 'pending' ? 'failed' : classified;
        await saveContributionTx({
          paymentReference,
          userId: safeUid,
          supporterName: safeName,
          supporterEmail: safeEmail || undefined,
          message: safeMsg || undefined,
          countryCode: 'ZM',
          countryName: 'Zambia',
          currency: 'ZMW',
          localAmount: chargeZmw,
          amountZmw: chargeZmw,
          method: mmMethod,
          phoneNumber: normalizedPhone,
          status: failStatus,
          providerTransactionId: providerTxId || undefined,
          failureReason: detailedErrorMsg || gatewayMsg || 'Contribution prompt rejected by Lipila.',
          statusMessage: detailedErrorMsg || gatewayMsg || 'Contribution prompt rejected by Lipila.',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        res.status(response.status === 402 ? 402 : response.status).json({
          status: failStatus,
          paymentReference,
          error: detailedErrorMsg || gatewayMsg || 'Lipila rejected the contribution request.',
        });
        return;
      }

      await saveContributionTx({
        paymentReference,
        userId: safeUid,
        supporterName: safeName,
        supporterEmail: safeEmail || undefined,
        message: safeMsg || undefined,
        countryCode: 'ZM',
        countryName: 'Zambia',
        currency: 'ZMW',
        localAmount: chargeZmw,
        amountZmw: chargeZmw,
        method: mmMethod,
        phoneNumber: normalizedPhone,
        status: 'pending',
        providerTransactionId: providerTxId || undefined,
        statusMessage: String(inner?.instructions || inner?.ussdPrompt || gatewayMsg || 'Approve the Mobile Money prompt on your phone.'),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      res.json({
        ok: true,
        status: 'pending',
        paymentReference,
        method: mmMethod,
        localAmount: chargeZmw,
        amountZmw: chargeZmw,
        currency: 'ZMW',
        providerTransactionId: providerTxId,
        merchantInstructions: String(inner?.instructions || inner?.ussdPrompt || gatewayMsg || 'Approve the Mobile Money prompt on your phone.'),
        message: 'Check your phone and enter your Mobile Money PIN to complete your contribution.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Lipila payment gateway.',
      });
    }
  }));

  app.get('/api/payments/lipila/contribution/status/:referenceId', safeAsync(async (req: Request, res: Response) => {
    const referenceId = String(req.params.referenceId || '').trim();
    const tx = await getContributionTx(referenceId);
    if (!tx) {
      res.status(404).json({ error: 'Contribution reference not found.' });
      return;
    }
    if (tx.status === 'paid') {
      res.json({
        status: 'paid',
        verified: true,
        paymentReference: tx.paymentReference,
        amountZmw: tx.amountZmw,
        localAmount: tx.localAmount,
        currency: tx.currency,
        method: tx.method,
      });
      return;
    }
    if (tx.status !== 'pending') {
      res.json({
        status: tx.status,
        verified: false,
        failureReason: tx.failureReason || `Contribution ${tx.status}.`,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    const gw = await queryLipilaGatewayTransaction(referenceId, tx.localAmount, tx.providerTransactionId);
    const nowIso = new Date().toISOString();
    if (gw.ok && gw.status === 'paid' && gw.amount >= Math.min(tx.localAmount, tx.amountZmw)) {
      tx.status = 'paid';
      tx.providerTransactionId = gw.providerTransactionId || tx.providerTransactionId;
      tx.verifiedAt = nowIso;
      tx.updatedAt = nowIso;
      tx.statusMessage = 'Thank you! Your contribution has been received.';
      await saveContributionTx(tx);
      void sendWebPushToTopic('admin', {
        title: `New Contribution: ${tx.currency} ${tx.localAmount}`,
        body: `${tx.supporterName} contributed via ${tx.method} (${tx.countryName}).`,
        url: '/admin',
        category: 'payment',
        tag: `contrib-${tx.paymentReference}`,
      }).catch(() => {});
      void recordServerActivityLog({
        actionType: 'contribution_received',
        userId: tx.userId || 'supporter',
        targetType: 'contribution',
        affectedRecordId: tx.paymentReference,
        details: `${tx.supporterName} contributed ${tx.currency} ${tx.localAmount} (≈ K${tx.amountZmw} ZMW) via ${tx.method} from ${tx.countryName}.`,
        newValues: JSON.stringify({
          amountZmw: tx.amountZmw,
          localAmount: tx.localAmount,
          currency: tx.currency,
          method: tx.method,
          country: tx.countryName,
          status: 'paid',
        }),
      }).catch(() => {});
      res.json({
        status: 'paid',
        verified: true,
        paymentReference: tx.paymentReference,
        amountZmw: tx.amountZmw,
        localAmount: tx.localAmount,
        currency: tx.currency,
        method: tx.method,
        message: 'Thank you! Your contribution was confirmed in real time.',
      });
      return;
    }

    if (gw.ok && gw.status !== 'pending') {
      tx.status = gw.status;
      tx.failureReason = gw.message || `Contribution ${gw.status}.`;
      tx.statusMessage = tx.failureReason;
      tx.updatedAt = nowIso;
      await saveContributionTx(tx);
      res.json({
        status: tx.status,
        verified: false,
        failureReason: tx.failureReason,
        paymentReference: tx.paymentReference,
      });
      return;
    }

    res.json({
      status: 'pending',
      verified: false,
      gatewayLookupFailed: !gw.ok,
      message: gw.message || (tx.method === 'Visa / Mastercard' ? 'Waiting for card checkout confirmation...' : 'Waiting for Mobile Money PIN approval...'),
      paymentReference: tx.paymentReference,
    });
  }));

  // =========================================================================
  // APPCREATOR24 & MOBILE PHONE CONNECT APIS (PUBLIC CATALOG FEEDS + DEVICE SYNC)
  // =========================================================================

  function setPublicAppCreatorCors(res: Response): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-AC24-Key, X-AppCreator24-AppId');
  }

  function resolvePublicOrigin(req: Request): string {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (host) return `${proto}://${host}`;
    return PUBLIC_SHARE_BASE_URL;
  }

  function toAbsoluteMediaUrl(origin: string, url: unknown): string {
    const raw = typeof url === 'string' ? url.trim() : '';
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${origin}${raw}`;
    return `${origin}/${raw}`;
  }

  function escapeXml(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  app.options('/api/appcreator24/*', (_req: Request, res: Response) => {
    setPublicAppCreatorCors(res);
    res.status(204).end();
  });

  app.options('/api/mobile/config', (_req: Request, res: Response) => {
    setPublicAppCreatorCors(res);
    res.status(204).end();
  });

  async function requireAppCreatorPublicAccess(req: Request, res: Response) {
    setPublicAppCreatorCors(res);
    const cfg = await getAppCreator24Config();
    if (!cfg.enabled) {
      res.status(503).json({ ok: false, error: 'AppCreator24 integration is currently paused by the administrator.' });
      return null;
    }
    const providedKey = String(req.headers['x-ac24-key'] || req.query.key || '').trim();
    const keyValid = await verifyAppCreator24OptionalKey(providedKey);
    if (!keyValid) {
      res.status(401).json({ ok: false, error: 'Invalid or missing AppCreator24 API key.' });
      return null;
    }
    return cfg;
  }

  const handleAppCreatorManifest = safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    const origin = resolvePublicOrigin(req);
    const siteStore = await pullSiteMetricsFromDatabase(false);
    const metrics = formatSiteMetricsResponse(siteStore);
    const devices = await getConnectedPhoneDevices();
    res.json({
      ok: true,
      provider: 'appcreator24',
      appName: cfg.appName || 'Zedvevo',
      appId: cfg.appId || null,
      packageName: cfg.packageName || null,
      deepLinkScheme: cfg.appId ? `ac24://open${cfg.appId}` : null,
      webviewUrl: `${origin}/?source=appcreator24`,
      allowWebViewDownloads: cfg.allowWebViewDownloads,
      allowExternalFeeds: cfg.allowExternalFeeds,
      endpoints: {
        manifest: `${origin}/api/appcreator24/manifest`,
        feedJson: `${origin}/api/appcreator24/feed.json`,
        songsJson: `${origin}/api/appcreator24/songs.json`,
        videosJson: `${origin}/api/appcreator24/videos.json`,
        podcastsJson: `${origin}/api/appcreator24/podcasts.json`,
        rssXml: `${origin}/api/appcreator24/rss.xml`,
        connectPhone: `${origin}/api/appcreator24/connect`,
        notifications: `${origin}/api/appcreator24/notifications`,
      },
      liveMetrics: metrics,
      connectedPhones: {
        online: devices.onlineCount,
        total: devices.totalConnected,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/appcreator24/manifest', handleAppCreatorManifest);
  app.get('/api/mobile/config', handleAppCreatorManifest);

  app.get('/api/appcreator24/songs.json', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    if (!cfg.allowExternalFeeds) {
      res.status(403).json({ ok: false, error: 'External feeds are disabled.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
    const rows = await listSupabaseRows('music_tracks', limit).catch(() => []);
    const engStore = readEngagementLedger();
    const songs = rows
      .filter((t) => t.isPublished !== false)
      .map((t) => {
        const id = String(t.id || '');
        const eng = engStore.counts.song?.[id];
        const plays = eng?.adminPlaysOverride ? eng.plays || 0 : Math.max(Number(t.plays || 0), eng?.plays || 0);
        return {
          id,
          title: String(t.title || 'Untitled'),
          artist: String(t.artistName || 'Zedvevo Artist'),
          genre: String(t.genre || 'Zambian Music'),
          duration: String(t.duration || ''),
          plays,
          likes: Math.max(0, Number(t.likes || 0) + (eng?.likes || 0)),
          coverUrl: toAbsoluteMediaUrl(origin, t.coverUrl),
          streamUrl: toAbsoluteMediaUrl(origin, t.jingleMixedUrl || t.audioUrl),
          downloadUrl: `${origin}/api/download/media/song/${encodeURIComponent(id)}`,
          shareUrl: `${origin}/song/${encodeURIComponent(id)}`,
          createdAt: t.createdAt || null,
        };
      });
    res.json({ ok: true, count: songs.length, items: songs });
  }));

  app.get('/api/appcreator24/videos.json', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    if (!cfg.allowExternalFeeds) {
      res.status(403).json({ ok: false, error: 'External feeds are disabled.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
    const rows = await listSupabaseRows('videos', limit).catch(() => []);
    const engStore = readEngagementLedger();
    const videos = rows
      .filter((v) => v.isPublished !== false)
      .map((v) => {
        const id = String(v.id || '');
        const eng = engStore.counts.video?.[id];
        const views = eng?.adminViewsOverride ? eng.views || 0 : Math.max(Number(v.views || 0), eng?.views || 0);
        return {
          id,
          title: String(v.title || 'Untitled Video'),
          creator: String(v.artistName || v.channelName || 'Zedvevo Creator'),
          sourceType: String(v.sourceType || 'device'),
          youtubeId: v.youtubeId || null,
          views,
          likes: Math.max(0, Number(v.likes || 0) + (eng?.likes || 0)),
          thumbnailUrl: toAbsoluteMediaUrl(origin, v.thumbnailUrl),
          streamUrl: toAbsoluteMediaUrl(origin, v.videoUrl),
          watchUrl: `${origin}/video/${encodeURIComponent(id)}`,
          downloadPageUrl: `${origin}/video-download?id=${encodeURIComponent(id)}`,
          createdAt: v.createdAt || null,
        };
      });
    res.json({ ok: true, count: videos.length, items: videos });
  }));

  app.get('/api/appcreator24/podcasts.json', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    if (!cfg.allowExternalFeeds) {
      res.status(403).json({ ok: false, error: 'External feeds are disabled.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    const rows = await listSupabaseRows('podcast_episodes', 60).catch(() => []);
    const episodes = rows
      .filter((ep) => ep.isPublished !== false)
      .map((ep) => ({
        id: String(ep.id || ''),
        podcastTitle: String(ep.podcastTitle || 'Podcast by Zedvevo'),
        title: String(ep.title || 'Episode'),
        host: String(ep.hostName || 'Zedvevo'),
        duration: String(ep.duration || ''),
        coverUrl: toAbsoluteMediaUrl(origin, ep.coverUrl),
        audioUrl: toAbsoluteMediaUrl(origin, ep.audioUrl),
        shareUrl: `${origin}/episode/${encodeURIComponent(String(ep.id || ''))}`,
        createdAt: ep.createdAt || null,
      }));
    res.json({ ok: true, count: episodes.length, items: episodes });
  }));

  app.get('/api/appcreator24/feed.json', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    if (!cfg.allowExternalFeeds) {
      res.status(403).json({ ok: false, error: 'External feeds are disabled.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    const [rawTracks, rawVideos] = await Promise.all([
      listSupabaseRows('music_tracks', 30).catch(() => []),
      listSupabaseRows('videos', 20).catch(() => []),
    ]);
    const items = [
      ...rawTracks
        .filter((t) => t.isPublished !== false)
        .map((t) => ({
          id: `song_${t.id}`,
          type: 'song',
          title: `${String(t.title || 'Track')} — ${String(t.artistName || 'Zedvevo')}`,
          imageUrl: toAbsoluteMediaUrl(origin, t.coverUrl),
          mediaUrl: toAbsoluteMediaUrl(origin, t.jingleMixedUrl || t.audioUrl),
          link: `${origin}/song/${encodeURIComponent(String(t.id || ''))}?source=appcreator24`,
          publishedAt: String(t.createdAt || new Date().toISOString()),
        })),
      ...rawVideos
        .filter((v) => v.isPublished !== false)
        .map((v) => ({
          id: `video_${v.id}`,
          type: 'video',
          title: `${String(v.title || 'Video')} — ${String(v.artistName || 'Zedvevo')}`,
          imageUrl: toAbsoluteMediaUrl(origin, v.thumbnailUrl),
          mediaUrl: toAbsoluteMediaUrl(origin, v.videoUrl),
          link: `${origin}/video/${encodeURIComponent(String(v.id || ''))}?source=appcreator24`,
          publishedAt: String(v.createdAt || new Date().toISOString()),
        })),
    ].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    res.json({
      ok: true,
      appName: cfg.appName || 'Zedvevo',
      count: items.length,
      items: items.slice(0, 40),
    });
  }));

  app.get('/api/appcreator24/rss.xml', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    if (!cfg.allowExternalFeeds) {
      res.status(403).send('External RSS feed is disabled.');
      return;
    }
    const origin = resolvePublicOrigin(req);
    const [rawTracks, rawVideos] = await Promise.all([
      listSupabaseRows('music_tracks', 25).catch(() => []),
      listSupabaseRows('videos', 15).catch(() => []),
    ]);
    const rssItems = [
      ...rawTracks
        .filter((t) => t.isPublished !== false)
        .map((t) => {
          const id = String(t.id || '');
          const link = `${origin}/song/${encodeURIComponent(id)}?source=appcreator24`;
          const audio = toAbsoluteMediaUrl(origin, t.jingleMixedUrl || t.audioUrl);
          const img = toAbsoluteMediaUrl(origin, t.coverUrl);
          const pubDate = new Date(String(t.createdAt || Date.now())).toUTCString();
          return `    <item>
      <title>${escapeXml(`${t.title || 'Song'} — ${t.artistName || 'Zedvevo'}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="false">${escapeXml(`zedvevo-song-${id}`)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(`Stream ${t.title || 'track'} by ${t.artistName || 'Zedvevo Artist'} on Zedvevo.`)}</description>
      ${audio ? `<enclosure url="${escapeXml(audio)}" type="audio/mpeg" length="0" />` : ''}
      ${img ? `<media:thumbnail url="${escapeXml(img)}" />` : ''}
    </item>`;
        }),
      ...rawVideos
        .filter((v) => v.isPublished !== false)
        .map((v) => {
          const id = String(v.id || '');
          const link = `${origin}/video/${encodeURIComponent(id)}?source=appcreator24`;
          const videoUrl = toAbsoluteMediaUrl(origin, v.videoUrl);
          const img = toAbsoluteMediaUrl(origin, v.thumbnailUrl);
          const pubDate = new Date(String(v.createdAt || Date.now())).toUTCString();
          return `    <item>
      <title>${escapeXml(`${v.title || 'Video'} — ${v.artistName || 'Zedvevo'}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="false">${escapeXml(`zedvevo-video-${id}`)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(`Watch ${v.title || 'video'} by ${v.artistName || 'Zedvevo Creator'} on Zedvevo.`)}</description>
      ${videoUrl ? `<enclosure url="${escapeXml(videoUrl)}" type="video/mp4" length="0" />` : ''}
      ${img ? `<media:thumbnail url="${escapeXml(img)}" />` : ''}
    </item>`;
        }),
    ];

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(`${cfg.appName || 'Zedvevo'} — Live Music & Videos`)}</title>
    <link>${escapeXml(origin)}</link>
    <description>${escapeXml('Latest music, music videos, and updates from Zedvevo.')}</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(new Date().toUTCString())}</lastBuildDate>
${rssItems.join('\n')}
  </channel>
</rss>`;
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.send(xml);
  }));

  app.get('/api/appcreator24/notifications', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    const stats = await getPushStats().catch(() => ({ adminDevices: 0, contentDevices: 0, recentAlerts: [] }));
    const publicAlerts = stats.recentAlerts
      .filter((a) => a.topic === 'content')
      .slice(0, 25)
      .map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        url: a.url || '/',
        category: a.category,
        createdAt: a.createdAt,
      }));
    res.json({ ok: true, count: publicAlerts.length, notifications: publicAlerts });
  }));

  app.post('/api/appcreator24/connect', safeAsync(async (req: Request, res: Response) => {
    const cfg = await requireAppCreatorPublicAccess(req, res);
    if (!cfg) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const ipHint = (req.headers['x-forwarded-for'] || req.ip || 'anon').toString().split(',')[0].trim();
    const rawDeviceId = String(body.deviceId || body.idusu || body.codusu || '').trim();
    const deviceId =
      rawDeviceId.replace(/[^a-zA-Z0-9_.\-:]/g, '').slice(0, 96) ||
      `ac24_${crypto.createHash('sha256').update(`${ipHint}:${String(req.headers['user-agent'] || '')}`).digest('hex').slice(0, 18)}`;

    const device = await registerConnectedPhoneDevice({
      deviceId,
      appId: typeof body.appId === 'string' ? body.appId : cfg.appId,
      ac24UserId: typeof body.ac24UserId === 'string' ? body.ac24UserId : typeof body.idusu === 'string' ? body.idusu : undefined,
      userId: typeof body.userId === 'string' ? body.userId : undefined,
      userEmail: typeof body.userEmail === 'string' ? body.userEmail : undefined,
      platform: typeof body.platform === 'string' ? body.platform : 'appcreator24_android',
      deviceModel: typeof body.deviceModel === 'string' ? body.deviceModel : undefined,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion : undefined,
      pushToken: typeof body.pushToken === 'string' ? body.pushToken : undefined,
      currentTab: typeof body.currentTab === 'string' ? body.currentTab : undefined,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });

    const metrics = await recordVisitorHeartbeat({
      sessionId: `phone_${device.deviceId}`,
      tabId: `phone_${device.deviceId}`,
      ipHint,
      increment: body.increment !== false,
    }).catch(() => null);

    res.json({
      ok: true,
      connected: true,
      device,
      liveMetrics: metrics,
      config: {
        appName: cfg.appName,
        appId: cfg.appId || null,
        allowWebViewDownloads: cfg.allowWebViewDownloads,
      },
    });
  }));

  app.get('/api/admin/appcreator24/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can manage AppCreator24 settings.' });
      return;
    }
    const [config, devices] = await Promise.all([
      getAppCreator24Config(),
      getConnectedPhoneDevices(),
    ]);
    res.json({ ok: true, config, devices });
  }));

  app.post('/api/admin/appcreator24/config', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can update AppCreator24 settings.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const updated = await updateAppCreator24Config(
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        appId: typeof body.appId === 'string' ? body.appId : undefined,
        appName: typeof body.appName === 'string' ? body.appName : undefined,
        packageName: typeof body.packageName === 'string' ? body.packageName : undefined,
        allowWebViewDownloads: typeof body.allowWebViewDownloads === 'boolean' ? body.allowWebViewDownloads : undefined,
        allowExternalFeeds: typeof body.allowExternalFeeds === 'boolean' ? body.allowExternalFeeds : undefined,
        pushWebhookUrl: typeof body.pushWebhookUrl === 'string' ? body.pushWebhookUrl : undefined,
        rotateApiKey: body.rotateApiKey === true,
        clearApiKey: body.clearApiKey === true,
      },
      req.userEmail
    );
    void recordServerAdminLog({
      adminId: req.uid || 'admin',
      adminEmail: req.userEmail || 'admin',
      action: 'Updated AppCreator24 Phone Connect Settings',
      targetType: 'integration',
      targetId: 'appcreator24',
      details: `enabled=${updated.config.enabled}, appId=${updated.config.appId || 'none'}`,
    }).catch(() => {});
    res.json({ ok: true, ...updated });
  }));

  app.post('/api/admin/appcreator24/test-webhook', requireFirebaseAuth, adminRateLimiter, safeAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (!isVerifiedAdminRequest(req)) {
      res.status(403).json({ ok: false, error: 'Only verified administrators can test AppCreator24 webhook.' });
      return;
    }
    const sent = await dispatchAppCreatorWebhookEvent({
      type: 'test_ping',
      title: 'Zedvevo AppCreator24 Test',
      body: 'Phone API connection verified from Zedvevo Admin.',
      url: '/',
    });
    res.json({ ok: sent, sent });
  }));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { code?: number | string; status?: number; statusCode?: number; type?: string; message?: string } | null;
    const isAdminIamDenied =
      errObj?.code === 7 ||
      errObj?.code === 'permission-denied' ||
      (typeof errObj?.message === 'string' && /7 PERMISSION_DENIED/i.test(errObj.message));
    const status = isAdminIamDenied
      ? 503
      : typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : 500;
    const message = isAdminIamDenied
      ? 'Server-side Firestore access is not authorized for this project yet. Confirm project ownership and grant datastore access (or upgrade from Starter Tier) to enable server-side transactions.'
      : errObj?.type === 'entity.parse.failed'
      ? 'Invalid JSON request payload.'
      : errObj?.type === 'entity.too.large'
      ? 'Request payload is too large.'
      : err instanceof Error && err.message
      ? err.message
      : 'Internal server error.';
    if (status >= 500) {
      console.error('[api-error]', req.method, req.originalUrl, err);
    }
    if (req.path.startsWith('/api/') || req.path === '/api' || req.path.startsWith('/uploads/')) {
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  return app;
}
