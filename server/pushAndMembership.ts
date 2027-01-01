import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as webpushNamespace from 'web-push';
const webpush = ((webpushNamespace as unknown as { default?: typeof webpushNamespace }).default ?? webpushNamespace) as typeof webpushNamespace;
import {
  fetchExistingSupabasePayload,
  readEncryptedServerConfigFromSupabase,
  resolveWriteClient,
  upsertLipilaTransactionRowInSupabase,
  writeEncryptedServerConfigToSupabase,
} from './supabaseService.ts';

export type PushTopic = 'content' | 'admin';

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  topic: PushTopic;
  userId?: string;
  userEmail?: string;
  deviceLabel?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  image?: string;
  tag?: string;
  category:
    | 'song'
    | 'video'
    | 'nominee'
    | 'registration'
    | 'payment'
    | 'membership'
    | 'artwork'
    | 'broadcast'
    | 'test';
  createdAt?: string;
}

export interface RecentPushAlert extends PushNotificationPayload {
  id: string;
  topic: PushTopic;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

export interface ArtworkClaimRequest {
  id: string;
  title: string;
  projectType: 'single' | 'ep' | 'album' | 'video' | 'promo';
  description: string;
  status: 'pending' | 'in_progress' | 'completed';
  submittedAt: string;
  notes?: string;
}

export interface ArtistMembershipRecord {
  userId: string;
  email: string;
  displayName: string;
  plan: 'annual_k250';
  status: 'active' | 'expired' | 'revoked';
  amountPaidZmw: number;
  paymentReference: string;
  providerTransactionId?: string;
  startedAt: string;
  expiresAt: string;
  freeUploadsEnabled: boolean;
  freePromotionEnabled: boolean;
  freeArtworksTotal: number;
  freeArtworksUsed: number;
  artworkRequests: ArtworkClaimRequest[];
  updatedAt: string;
  updatedBy?: string;
}

interface PendingMembershipTx {
  paymentReference: string;
  userId: string;
  email: string;
  displayName: string;
  amount: number;
  currency: string;
  phoneNumber: string;
  method: string;
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  providerTransactionId?: string;
  failureReason?: string;
  statusMessage?: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

const DEFAULT_VAPID_SUBJECT = 'mailto:support@zedvevo.xyz';
const SUPABASE_PUSH_SUBS_KEY = 'push_subscriptions_v1';
const SUPABASE_MEMBERSHIPS_KEY = 'artist_memberships_v1';
const SUPABASE_MEM_TXS_KEY = 'membership_transactions_v1';
const MAX_SUBS_PER_TOPIC = 1000;
const MAX_RECENT_ALERTS = 60;

const VAPID_DISK_FILE = path.join(process.cwd(), '.zedvevo-data', 'vapid-keys.json');
const SUBSCRIPTIONS_SYNC_TTL_MS = 10_000;

// Runtime state (hydrated from Supabase app_settings on first access)
let vapidKeys: { publicKey: string; privateKey: string; subject: string } | null = null;
let vapidInitPromise: Promise<{ publicKey: string; privateKey: string; subject: string }> | null = null;
let subscriptionsHydrated = false;
let lastSubscriptionsSyncAt = 0;
let membershipsHydrated = false;
let memTxsHydrated = false;

let pushSubscriptions: StoredPushSubscription[] = [];
let recentAlerts: RecentPushAlert[] = [];
let artistMemberships: Record<string, ArtistMembershipRecord> = {};
let membershipTransactions: Record<string, PendingMembershipTx> = {};

function safeHashEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24);
}

function getEncryptionKey(): Buffer {
  const secret =
    process.env.UPLOAD_AUTH_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.FIREBASE_PRIVATE_KEY ||
    '';
  if (!secret) {
    // Ephemeral fallback key — stays strictly in memory
    if (!ephemeralEncKey) {
      ephemeralEncKey = crypto.randomBytes(32);
    }
    return ephemeralEncKey;
  }
  return crypto.createHash('sha256').update(secret).digest();
}

let ephemeralEncKey: Buffer | null = null;

function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptJson<T>(payload: string): T | null {
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const ciphertext = Buffer.from(parts[2], 'base64');
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
}

async function upsertSupabaseAppSetting(
  id: string,
  payload: Record<string, unknown>,
  sbToken?: string
): Promise<boolean> {
  const writeCtx = resolveWriteClient(sbToken);
  if (!writeCtx) return false;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await writeCtx.client.from('app_settings').upsert(
      [
        {
          id,
          payload: { ...payload, id, updatedAt: nowIso },
          updated_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function ensureVapidKeys(sbToken?: string): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  if (vapidKeys) return vapidKeys;
  if (vapidInitPromise) return vapidInitPromise;

  vapidInitPromise = (async () => {
    const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
    const envSubject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim();

    if (envPublic && envPrivate) {
      vapidKeys = { publicKey: envPublic, privateKey: envPrivate, subject: envSubject };
      webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);
      return vapidKeys;
    }

    // Try reading encrypted VAPID keys from Supabase server_config
    try {
      const encrypted = await readEncryptedServerConfigFromSupabase(
        'vapid_keys',
        sbToken ? { userAccessToken: sbToken } : undefined
      );
      if (encrypted) {
        const parsed = decryptJson<{ publicKey?: string; privateKey?: string; subject?: string }>(encrypted);
        if (parsed?.publicKey && parsed?.privateKey) {
          vapidKeys = {
            publicKey: parsed.publicKey,
            privateKey: parsed.privateKey,
            subject: parsed.subject || envSubject,
          };
          webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);
          return vapidKeys;
        }
      }
    } catch {
      // Generate fresh keys below
    }

    // Check local server disk cache before generating new keys so restarts keep existing subscriptions valid
    try {
      if (fs.existsSync(VAPID_DISK_FILE)) {
        const raw = JSON.parse(fs.readFileSync(VAPID_DISK_FILE, 'utf8')) as {
          publicKey?: string;
          privateKey?: string;
          subject?: string;
        };
        if (raw?.publicKey && raw?.privateKey) {
          vapidKeys = {
            publicKey: raw.publicKey,
            privateKey: raw.privateKey,
            subject: raw.subject || envSubject,
          };
          webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);
          return vapidKeys;
        }
      }
    } catch {
      // Fall through to generation
    }

    const generated = webpush.generateVAPIDKeys();
    vapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSubject,
    };
    webpush.setVapidDetails(vapidKeys.subject, vapidKeys.publicKey, vapidKeys.privateKey);

    try {
      const dir = path.dirname(VAPID_DISK_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(VAPID_DISK_FILE, JSON.stringify(vapidKeys, null, 2), { mode: 0o600 });
    } catch {
      // Non-fatal on read-only hosts
    }

    // Best-effort encrypted persistence to Supabase so subscriptions survive restarts
    try {
      await writeEncryptedServerConfigToSupabase(
        'vapid_keys',
        encryptJson(vapidKeys),
        'system',
        sbToken ? { userAccessToken: sbToken } : undefined
      );
    } catch {
      // Keep in-memory + disk keys active
    }

    return vapidKeys;
  })();

  try {
    return await vapidInitPromise;
  } finally {
    vapidInitPromise = null;
  }
}

async function hydrateSubscriptions(force = false, sbToken?: string): Promise<void> {
  const now = Date.now();
  if (subscriptionsHydrated && !force && now - lastSubscriptionsSyncAt < SUBSCRIPTIONS_SYNC_TTL_MS) {
    return;
  }
  try {
    const row = await fetchExistingSupabasePayload(
      'app_settings',
      SUPABASE_PUSH_SUBS_KEY,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (row && Array.isArray(row.subscriptions)) {
      const merged = new Map<string, StoredPushSubscription>();
      for (const s of pushSubscriptions) {
        if (s?.endpoint && s?.keys?.p256dh && s?.keys?.auth) {
          merged.set(`${s.topic}::${s.endpoint}`, s);
        }
      }
      for (const s of row.subscriptions as StoredPushSubscription[]) {
        if (s && typeof s.endpoint === 'string' && s.endpoint.startsWith('https://') && s.keys?.p256dh && s.keys?.auth) {
          merged.set(`${s.topic}::${s.endpoint}`, s);
        }
      }
      pushSubscriptions = Array.from(merged.values());
    }
    if (row && Array.isArray(row.recentAlerts)) {
      const alertMap = new Map<string, RecentPushAlert>();
      for (const a of [...recentAlerts, ...(row.recentAlerts as RecentPushAlert[])]) {
        if (a?.id && !alertMap.has(a.id)) alertMap.set(a.id, a);
      }
      recentAlerts = Array.from(alertMap.values())
        .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
        .slice(0, MAX_RECENT_ALERTS);
    }
    subscriptionsHydrated = true;
    lastSubscriptionsSyncAt = Date.now();
  } catch {
    subscriptionsHydrated = true;
  }
}

async function persistSubscriptions(sbToken?: string): Promise<boolean> {
  const ok = await upsertSupabaseAppSetting(
    SUPABASE_PUSH_SUBS_KEY,
    {
      subscriptions: pushSubscriptions.slice(0, MAX_SUBS_PER_TOPIC * 2),
      recentAlerts: recentAlerts.slice(0, MAX_RECENT_ALERTS),
    },
    sbToken
  );
  if (ok) lastSubscriptionsSyncAt = Date.now();
  return ok;
}

function isSafePushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    // Block localhost / private / metadata addresses
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function savePushSubscription(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  topic: PushTopic;
  userId?: string;
  userEmail?: string;
  deviceLabel?: string;
  sbToken?: string;
}): Promise<{ ok: boolean; error?: string; id?: string; persistedToDb?: boolean }> {
  await hydrateSubscriptions(true, input.sbToken);
  const endpoint = (input.endpoint || '').trim();
  const p256dh = (input.keys?.p256dh || '').trim();
  const auth = (input.keys?.auth || '').trim();
  if (!endpoint || !isSafePushEndpoint(endpoint)) {
    return { ok: false, error: 'Invalid push subscription endpoint URL.' };
  }
  if (!p256dh || !auth || p256dh.length > 512 || auth.length > 256) {
    return { ok: false, error: 'Invalid push subscription keys.' };
  }

  const topic: PushTopic = input.topic === 'admin' ? 'admin' : 'content';
  const id = `${topic}_${safeHashEndpoint(endpoint)}`;
  const nowIso = new Date().toISOString();

  // Deduplicate by endpoint + topic
  const existingIdx = pushSubscriptions.findIndex((s) => s.endpoint === endpoint && s.topic === topic);
  const record: StoredPushSubscription = {
    id,
    endpoint,
    keys: { p256dh, auth },
    topic,
    userId: input.userId ? input.userId.slice(0, 128) : undefined,
    userEmail: input.userEmail ? input.userEmail.slice(0, 160) : undefined,
    deviceLabel: input.deviceLabel ? input.deviceLabel.slice(0, 80) : undefined,
    createdAt: existingIdx >= 0 ? pushSubscriptions[existingIdx].createdAt : nowIso,
    lastUsedAt: nowIso,
  };

  if (existingIdx >= 0) {
    pushSubscriptions[existingIdx] = record;
  } else {
    pushSubscriptions.unshift(record);
    // Cap per topic
    const topicSubs = pushSubscriptions.filter((s) => s.topic === topic);
    if (topicSubs.length > MAX_SUBS_PER_TOPIC) {
      const dropIds = new Set(topicSubs.slice(MAX_SUBS_PER_TOPIC).map((s) => s.id));
      pushSubscriptions = pushSubscriptions.filter((s) => !dropIds.has(s.id));
    }
  }

  const persistedToDb = await persistSubscriptions(input.sbToken).catch(() => false);
  return { ok: true, id, persistedToDb };
}

export async function removePushSubscription(
  endpoint: string,
  topic?: PushTopic,
  sbToken?: string
): Promise<boolean> {
  await hydrateSubscriptions(true, sbToken);
  const clean = (endpoint || '').trim();
  if (!clean) return false;
  const before = pushSubscriptions.length;
  pushSubscriptions = pushSubscriptions.filter(
    (s) => !(s.endpoint === clean && (!topic || s.topic === topic))
  );
  if (pushSubscriptions.length !== before) {
    await persistSubscriptions(sbToken).catch(() => {});
    return true;
  }
  return false;
}

export async function getPushStats(sbToken?: string): Promise<{
  adminDevices: number;
  contentDevices: number;
  vapidPublicKey: string;
  recentAlerts: RecentPushAlert[];
}> {
  await hydrateSubscriptions(true, sbToken);
  const keys = await ensureVapidKeys(sbToken);
  const adminDevices = pushSubscriptions.filter((s) => s.topic === 'admin').length;
  const contentDevices = pushSubscriptions.filter((s) => s.topic === 'content').length;
  return {
    adminDevices,
    contentDevices,
    vapidPublicKey: keys.publicKey,
    recentAlerts: recentAlerts.slice(0, 30),
  };
}

export async function sendWebPushToTopic(
  topic: PushTopic,
  payload: PushNotificationPayload,
  sbToken?: string
): Promise<{ sent: number; failed: number; pruned: number; targetDevices: number }> {
  await hydrateSubscriptions(true, sbToken);
  const keys = await ensureVapidKeys(sbToken);
  webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);

  const targets = pushSubscriptions.filter((s) => s.topic === topic);
  const nowIso = new Date().toISOString();
  const bodyJson = JSON.stringify({
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 260),
    url: payload.url && payload.url.startsWith('/') ? payload.url : '/',
    icon: payload.icon || '/assets/zedvevo-icon-192.png',
    badge: payload.badge || '/assets/zedvevo-icon-192.png',
    image: payload.image || undefined,
    tag: payload.tag || `zedvevo-${payload.category}-${Date.now()}`,
    category: payload.category,
    createdAt: payload.createdAt || nowIso,
  });

  let sent = 0;
  let failed = 0;
  const expiredIds = new Set<string>();

  await Promise.allSettled(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.keys.p256dh,
              auth: sub.keys.auth,
            },
          },
          bodyJson,
          { TTL: 86_400, urgency: topic === 'admin' ? 'high' : 'normal' }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.add(sub.id);
        }
      }
    })
  );

  if (expiredIds.size > 0) {
    pushSubscriptions = pushSubscriptions.filter((s) => !expiredIds.has(s.id));
  }

  const alertRecord: RecentPushAlert = {
    id: `alert_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    topic,
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 260),
    url: payload.url && payload.url.startsWith('/') ? payload.url : '/',
    image: payload.image,
    category: payload.category,
    sentCount: sent,
    failedCount: failed,
    createdAt: nowIso,
  };
  recentAlerts.unshift(alertRecord);
  if (recentAlerts.length > MAX_RECENT_ALERTS) {
    recentAlerts = recentAlerts.slice(0, MAX_RECENT_ALERTS);
  }

  await persistSubscriptions(sbToken).catch(() => {});
  return { sent, failed, pruned: expiredIds.size, targetDevices: targets.length };
}

// ============================================================
// ARTIST 1-YEAR MEMBERSHIP (K250)
// ============================================================

async function hydrateMemberships(): Promise<void> {
  if (membershipsHydrated) return;
  membershipsHydrated = true;
  try {
    const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_MEMBERSHIPS_KEY);
    if (row && row.memberships && typeof row.memberships === 'object') {
      artistMemberships = row.memberships as Record<string, ArtistMembershipRecord>;
    }
  } catch {
    // Keep in-memory store
  }
}

async function persistMemberships(sbToken?: string): Promise<void> {
  await upsertSupabaseAppSetting(
    SUPABASE_MEMBERSHIPS_KEY,
    {
      memberships: artistMemberships,
    },
    sbToken
  );
  const writeCtx = resolveWriteClient(sbToken);
  if (!writeCtx) return;
  const rows = Object.values(artistMemberships).map((rec) => ({
    user_id: rec.userId,
    email: rec.email || null,
    display_name: rec.displayName || null,
    plan_id: rec.plan || 'annual_k250',
    status: rec.status,
    amount_paid_zmw: Number(rec.amountPaidZmw || 0),
    currency: 'ZMW',
    payment_reference: rec.paymentReference || null,
    provider_transaction_id: rec.providerTransactionId || null,
    free_uploads_enabled: rec.freeUploadsEnabled !== false,
    free_promotion_enabled: rec.freePromotionEnabled !== false,
    free_artworks_total: Number(rec.freeArtworksTotal || 3),
    free_artworks_used: Number(rec.freeArtworksUsed || 0),
    activated_at: rec.startedAt || new Date().toISOString(),
    expires_at: rec.expiresAt,
    updated_at: rec.updatedAt || new Date().toISOString(),
    payload: rec,
  }));
  if (rows.length === 0) return;
  try {
    const { error } = await writeCtx.client
      .from('artist_memberships')
      .upsert(rows, { onConflict: 'user_id' });
    if (error && error.code !== 'PGRST205' && error.code !== '42P01') {
      console.warn('[membership] artist_memberships upsert warning:', error.message);
    }
  } catch {
    // Non-fatal fallback to app_settings
  }
}

async function hydrateMembershipTxs(force = false, sbToken?: string): Promise<void> {
  if (memTxsHydrated && !force) return;
  try {
    const row = await fetchExistingSupabasePayload(
      'app_settings',
      SUPABASE_MEM_TXS_KEY,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (row && row.transactions && typeof row.transactions === 'object') {
      membershipTransactions = {
        ...(row.transactions as Record<string, PendingMembershipTx>),
        ...membershipTransactions,
      };
    }
    memTxsHydrated = true;
  } catch {
    memTxsHydrated = true;
  }
}

async function persistMembershipTxs(sbToken?: string): Promise<void> {
  const entries = Object.entries(membershipTransactions).slice(-500);
  membershipTransactions = Object.fromEntries(entries);
  await upsertSupabaseAppSetting(
    SUPABASE_MEM_TXS_KEY,
    { transactions: membershipTransactions },
    sbToken
  );
}

export function isMembershipRecordActive(rec?: ArtistMembershipRecord | null): boolean {
  if (!rec) return false;
  if (rec.status !== 'active') return false;
  const exp = Date.parse(rec.expiresAt);
  return Number.isFinite(exp) && exp > Date.now();
}

export async function getArtistMembership(userId: string): Promise<ArtistMembershipRecord | null> {
  if (!userId) return null;
  await hydrateMemberships();
  const rec = artistMemberships[userId];
  if (!rec) return null;
  if (rec.status === 'active' && !isMembershipRecordActive(rec)) {
    rec.status = 'expired';
    rec.freeUploadsEnabled = false;
    rec.updatedAt = new Date().toISOString();
    await persistMemberships().catch(() => {});
  }
  return rec;
}

export async function listAllMemberships(): Promise<ArtistMembershipRecord[]> {
  await hydrateMemberships();
  const now = Date.now();
  return Object.values(artistMemberships).map((rec) => {
    if (rec.status === 'active' && (!Number.isFinite(Date.parse(rec.expiresAt)) || Date.parse(rec.expiresAt) <= now)) {
      return { ...rec, status: 'expired' as const, freeUploadsEnabled: false };
    }
    return rec;
  });
}

export async function activateArtistMembership(params: {
  userId: string;
  email: string;
  displayName: string;
  amountPaidZmw: number;
  paymentReference: string;
  providerTransactionId?: string;
  durationDays?: number;
  freeArtworksTotal?: number;
  updatedBy?: string;
}): Promise<ArtistMembershipRecord> {
  await hydrateMemberships();
  const now = new Date();
  const existing = artistMemberships[params.userId];
  const existingActive = isMembershipRecordActive(existing);
  const baseTime = existingActive && existing ? Date.parse(existing.expiresAt) : now.getTime();
  const durationDays = Number.isFinite(params.durationDays) && (params.durationDays || 0) > 0 ? Number(params.durationDays) : 365;
  const expiresAt = new Date(baseTime + durationDays * 24 * 60 * 60 * 1000).toISOString();
  const addArtworks = Number.isFinite(params.freeArtworksTotal) && (params.freeArtworksTotal || 0) >= 0 ? Number(params.freeArtworksTotal) : 3;

  const record: ArtistMembershipRecord = {
    userId: params.userId,
    email: (params.email || existing?.email || '').slice(0, 160),
    displayName: (params.displayName || existing?.displayName || 'Artist').slice(0, 120),
    plan: 'annual_k250',
    status: 'active',
    amountPaidZmw: Number.isFinite(params.amountPaidZmw) && params.amountPaidZmw >= 0 ? params.amountPaidZmw : 250,
    paymentReference: params.paymentReference.slice(0, 120),
    providerTransactionId: params.providerTransactionId?.slice(0, 120) || existing?.providerTransactionId,
    startedAt: existingActive && existing ? existing.startedAt : now.toISOString(),
    expiresAt,
    freeUploadsEnabled: true,
    freePromotionEnabled: true,
    freeArtworksTotal: existingActive && existing ? Math.max(existing.freeArtworksTotal, existing.freeArtworksUsed + addArtworks) : addArtworks,
    freeArtworksUsed: existingActive && existing ? existing.freeArtworksUsed : 0,
    artworkRequests: existing?.artworkRequests || [],
    updatedAt: now.toISOString(),
    updatedBy: params.updatedBy,
  };

  artistMemberships[params.userId] = record;
  await persistMemberships().catch(() => {});
  return record;
}

export async function adminUpdateArtistMembership(
  userId: string,
  patch: {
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
    updatedBy?: string;
  }
): Promise<ArtistMembershipRecord> {
  await hydrateMemberships();
  const now = new Date();
  const existing = artistMemberships[userId];
  const baseExp =
    existing && Number.isFinite(Date.parse(existing.expiresAt)) && Date.parse(existing.expiresAt) > now.getTime()
      ? Date.parse(existing.expiresAt)
      : now.getTime();
  const expiresAt =
    typeof patch.extendDays === 'number' && Number.isFinite(patch.extendDays) && patch.extendDays > 0
      ? new Date(baseExp + patch.extendDays * 24 * 60 * 60 * 1000).toISOString()
      : existing?.expiresAt || new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();

  const status = patch.status || existing?.status || 'active';
  const requests = (existing?.artworkRequests || []).map((req) =>
    patch.artworkRequestId && req.id === patch.artworkRequestId && patch.artworkStatus
      ? { ...req, status: patch.artworkStatus }
      : req
  );

  const record: ArtistMembershipRecord = {
    userId,
    email: (patch.email ?? existing?.email ?? '').slice(0, 160),
    displayName: (patch.displayName ?? existing?.displayName ?? 'Artist').slice(0, 120),
    plan: 'annual_k250',
    status,
    amountPaidZmw: existing?.amountPaidZmw ?? 0,
    paymentReference: existing?.paymentReference || `ADMIN-GRANT-${Date.now()}`,
    providerTransactionId: existing?.providerTransactionId,
    startedAt: existing?.startedAt || now.toISOString(),
    expiresAt,
    freeUploadsEnabled:
      typeof patch.freeUploadsEnabled === 'boolean' ? patch.freeUploadsEnabled : status === 'active',
    freePromotionEnabled:
      typeof patch.freePromotionEnabled === 'boolean'
        ? patch.freePromotionEnabled
        : existing?.freePromotionEnabled ?? status === 'active',
    freeArtworksTotal:
      typeof patch.freeArtworksTotal === 'number' && Number.isFinite(patch.freeArtworksTotal) && patch.freeArtworksTotal >= 0
        ? Math.round(patch.freeArtworksTotal)
        : existing?.freeArtworksTotal ?? 3,
    freeArtworksUsed:
      typeof patch.freeArtworksUsed === 'number' && Number.isFinite(patch.freeArtworksUsed) && patch.freeArtworksUsed >= 0
        ? Math.round(patch.freeArtworksUsed)
        : existing?.freeArtworksUsed ?? 0,
    artworkRequests: requests,
    updatedAt: now.toISOString(),
    updatedBy: patch.updatedBy || 'admin',
  };

  artistMemberships[userId] = record;
  await persistMemberships().catch(() => {});
  return record;
}

export async function claimFreeArtwork(
  userId: string,
  input: {
    title: string;
    projectType: 'single' | 'ep' | 'album' | 'video' | 'promo';
    description: string;
  }
): Promise<{ ok: boolean; error?: string; membership?: ArtistMembershipRecord; request?: ArtworkClaimRequest }> {
  await hydrateMemberships();
  const rec = artistMemberships[userId];
  if (!rec || !isMembershipRecordActive(rec)) {
    return { ok: false, error: 'An active 1-year Artist Membership is required to claim free artworks.' };
  }
  if (rec.freeArtworksUsed >= rec.freeArtworksTotal) {
    return { ok: false, error: `You have used all ${rec.freeArtworksTotal} free artworks included in your membership.` };
  }
  const cleanTitle = (input.title || '').trim().slice(0, 140);
  const cleanDesc = (input.description || '').trim().slice(0, 600);
  if (!cleanTitle) {
    return { ok: false, error: 'Please enter a project or artwork title.' };
  }
  const request: ArtworkClaimRequest = {
    id: `art_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    title: cleanTitle,
    projectType: input.projectType || 'single',
    description: cleanDesc,
    status: 'pending',
    submittedAt: new Date().toISOString(),
  };
  rec.freeArtworksUsed += 1;
  rec.artworkRequests = [request, ...(rec.artworkRequests || [])].slice(0, 20);
  rec.updatedAt = new Date().toISOString();
  artistMemberships[userId] = rec;
  await persistMemberships().catch(() => {});
  return { ok: true, membership: rec, request };
}

export async function saveMembershipTransaction(
  tx: PendingMembershipTx,
  sbToken?: string
): Promise<void> {
  await hydrateMembershipTxs(false, sbToken);
  const nowIso = new Date().toISOString();
  const nextTx: PendingMembershipTx = { ...tx, updatedAt: tx.updatedAt || nowIso };
  membershipTransactions[nextTx.paymentReference] = nextTx;
  await persistMembershipTxs(sbToken).catch(() => {});

  const writeCtx = resolveWriteClient(sbToken);
  if (writeCtx) {
    try {
      const { error } = await writeCtx.client.from('membership_transactions').upsert(
        [
          {
            payment_reference: nextTx.paymentReference,
            user_id: nextTx.userId,
            user_email: nextTx.email || null,
            display_name: nextTx.displayName || null,
            amount: Number(nextTx.amount || 0),
            currency: nextTx.currency || 'ZMW',
            payment_method: nextTx.method || 'Mobile Money',
            phone_number: nextTx.phoneNumber || null,
            status: nextTx.status,
            provider_transaction_id: nextTx.providerTransactionId || null,
            failure_reason: nextTx.failureReason || null,
            status_message: nextTx.statusMessage || null,
            verified_at: nextTx.verifiedAt || null,
            created_at: nextTx.createdAt || nowIso,
            updated_at: nowIso,
            payload: nextTx,
          },
        ],
        { onConflict: 'payment_reference' }
      );
      if (error && error.code !== 'PGRST205' && error.code !== '42P01') {
        console.warn('[membership-tx] membership_transactions upsert warning:', error.message);
      }
    } catch {
      // Non-fatal fallback to app_settings
    }
  }

  const rowRes = await upsertLipilaTransactionRowInSupabase(
    {
      id: nextTx.paymentReference,
      paymentReference: nextTx.paymentReference,
      providerTransactionId: nextTx.providerTransactionId,
      userId: nextTx.userId,
      userEmail: nextTx.email,
      uploadId: 'membership_1y',
      uploadType: 'membership',
      title: `1-Year Membership · ${nextTx.displayName || nextTx.email || 'Artist'}`,
      amount: nextTx.amount,
      currency: nextTx.currency || 'ZMW',
      paymentMethod: nextTx.method || 'Mobile Money',
      phoneNumber: nextTx.phoneNumber || '',
      status: nextTx.status,
      workflowStatus:
        nextTx.status === 'paid'
          ? 'UPLOAD_COMPLETED'
          : nextTx.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
      failureReason: nextTx.failureReason,
      statusMessage: nextTx.statusMessage,
      verifiedAt: nextTx.verifiedAt,
      createdAt: nextTx.createdAt,
      updatedAt: nowIso,
    },
    sbToken ? { userAccessToken: sbToken } : undefined
  ).catch((err) => ({ ok: false, error: String(err) }));
  if (!rowRes.ok) {
    console.warn('[membership-tx] lipila_transactions upsert warning:', rowRes.error);
  }
}

export async function getMembershipTransaction(
  referenceId: string,
  sbToken?: string
): Promise<PendingMembershipTx | null> {
  if (!referenceId) return null;
  await hydrateMembershipTxs(false, sbToken);
  return membershipTransactions[referenceId] || null;
}

export async function listAllMembershipTxs(sbToken?: string): Promise<PendingMembershipTx[]> {
  await hydrateMembershipTxs(true, sbToken);
  return Object.values(membershipTransactions).sort(
    (a, b) => Date.parse(b.verifiedAt || b.updatedAt || b.createdAt || '') - Date.parse(a.verifiedAt || a.updatedAt || a.createdAt || '')
  );
}

export type { PendingMembershipTx };
