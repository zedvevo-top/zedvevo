import crypto from 'crypto';
import {
  fetchExistingSupabasePayload,
  resolveReadClient,
  resolveWriteClient,
  upsertLipilaTransactionRowInSupabase,
} from './supabaseService.ts';

export const ROUTENOTE_ACCESS_FEE_ZMW = 150;
export const ROUTENOTE_CURRENCY = 'ZMW';
export const ROUTENOTE_PAYMENT_PURPOSE = 'routenote_permanent_access';
export const ROUTENOTE_PAYMENT_DESCRIPTION = 'Zedvevo Permanent Music Distribution Access';
export const ROUTENOTE_PORTAL_URL = 'https://app.jumpstr.io/';

const SUPABASE_RN_ACCESS_KEY = 'routenote_access_v1';
const SUPABASE_RN_TXS_KEY = 'routenote_transactions_v1';
const TABLE_PROBE_TTL_MS = 60_000;
const SYNC_TTL_MS = 8_000;

export type RouteNotePaymentStatus =
  | 'pending'
  | 'paid'
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'timeout'
  | 'failed';

export type RouteNoteAccessPaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'timeout'
  | 'admin_grant'
  | 'free';

export interface RouteNoteAccessRecord {
  id: string;
  userId: string;
  artistId: string;
  paymentId?: string;
  amount: number;
  currency: string;
  paymentReference: string;
  paymentStatus: RouteNoteAccessPaymentStatus;
  paymentMethod?: string;
  providerTransactionId?: string;
  userEmail?: string;
  displayName?: string;
  accessGranted: boolean;
  accessGrantedAt?: string;
  revokedAt?: string;
  grantedBy?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RouteNoteTransactionRecord {
  id: string;
  paymentReference: string;
  userId: string;
  artistId: string;
  userEmail: string;
  displayName: string;
  purpose: string;
  description: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  phoneNumber: string;
  status: RouteNotePaymentStatus;
  providerTransactionId?: string;
  checkoutUrl?: string;
  failureReason?: string;
  statusMessage?: string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

let accessStore: Record<string, RouteNoteAccessRecord> = {};
let txStore: Record<string, RouteNoteTransactionRecord> = {};
let accessHydrated = false;
let txHydrated = false;
let lastAccessSyncAt = 0;
let lastTxSyncAt = 0;

let nativeTableState: { exists: boolean; checkedAt: number } = { exists: false, checkedAt: 0 };

async function hasNativeRouteNoteTable(sbToken?: string): Promise<boolean> {
  const now = Date.now();
  if (nativeTableState.checkedAt > 0 && now - nativeTableState.checkedAt < TABLE_PROBE_TTL_MS) {
    return nativeTableState.exists;
  }
  const client = resolveReadClient(sbToken);
  if (!client) return false;
  try {
    const { error } = await client.from('routenote_access').select('id').limit(1);
    const missing = Boolean(error && (error.code === 'PGRST205' || String(error.message || '').includes('routenote_access')));
    nativeTableState = { exists: !missing, checkedAt: now };
    return nativeTableState.exists;
  } catch {
    nativeTableState = { exists: false, checkedAt: now };
    return false;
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

function mapDbRowToAccessRecord(row: Record<string, unknown>): RouteNoteAccessRecord {
  return {
    id: String(row.id || crypto.randomUUID()),
    userId: String(row.user_id || ''),
    artistId: String(row.artist_id || row.user_id || ''),
    paymentId: row.payment_id ? String(row.payment_id) : undefined,
    amount: Number(row.amount ?? ROUTENOTE_ACCESS_FEE_ZMW),
    currency: String(row.currency || ROUTENOTE_CURRENCY),
    paymentReference: String(row.payment_reference || ''),
    paymentStatus: (String(row.payment_status || 'unpaid') as RouteNoteAccessPaymentStatus),
    paymentMethod: row.payment_method ? String(row.payment_method) : undefined,
    providerTransactionId: row.provider_transaction_id ? String(row.provider_transaction_id) : undefined,
    userEmail: row.user_email ? String(row.user_email) : undefined,
    displayName: row.display_name ? String(row.display_name) : undefined,
    accessGranted: Boolean(row.access_granted),
    accessGrantedAt: row.access_granted_at ? String(row.access_granted_at) : undefined,
    revokedAt: row.revoked_at ? String(row.revoked_at) : undefined,
    grantedBy: row.granted_by ? String(row.granted_by) : undefined,
    notes: row.notes ? String(row.notes) : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

function mapDbRowToTxRecord(row: Record<string, unknown>): RouteNoteTransactionRecord {
  return {
    id: String(row.id || row.payment_reference || crypto.randomUUID()),
    paymentReference: String(row.payment_reference || ''),
    userId: String(row.user_id || ''),
    artistId: String(row.artist_id || row.user_id || ''),
    userEmail: String(row.user_email || ''),
    displayName: String(row.display_name || 'Artist'),
    purpose: String(row.purpose || ROUTENOTE_PAYMENT_PURPOSE),
    description: String(row.description || ROUTENOTE_PAYMENT_DESCRIPTION),
    amount: Number(row.amount ?? ROUTENOTE_ACCESS_FEE_ZMW),
    currency: String(row.currency || ROUTENOTE_CURRENCY),
    paymentMethod: String(row.payment_method || 'Mobile Money'),
    phoneNumber: String(row.phone_number || ''),
    status: String(row.status || 'pending') as RouteNotePaymentStatus,
    providerTransactionId: row.provider_transaction_id ? String(row.provider_transaction_id) : undefined,
    checkoutUrl: row.checkout_url ? String(row.checkout_url) : undefined,
    failureReason: row.failure_reason ? String(row.failure_reason) : undefined,
    statusMessage: row.status_message ? String(row.status_message) : undefined,
    verifiedAt: row.verified_at ? String(row.verified_at) : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

async function hydrateAccessStore(force = false, sbToken?: string): Promise<void> {
  const now = Date.now();
  if (accessHydrated && !force && now - lastAccessSyncAt < SYNC_TTL_MS) return;

  try {
    const row = await fetchExistingSupabasePayload(
      'app_settings',
      SUPABASE_RN_ACCESS_KEY,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (row && row.entitlements && typeof row.entitlements === 'object') {
      const merged: Record<string, RouteNoteAccessRecord> = {
        ...(row.entitlements as Record<string, RouteNoteAccessRecord>),
      };
      // Prefer newer in-memory records when timestamps are ahead
      for (const [uid, localRec] of Object.entries(accessStore)) {
        const dbRec = merged[uid];
        if (!dbRec || Date.parse(localRec.updatedAt || '') >= Date.parse(dbRec.updatedAt || '')) {
          merged[uid] = localRec;
        }
      }
      accessStore = merged;
    }

    if (await hasNativeRouteNoteTable(sbToken)) {
      const client = resolveReadClient(sbToken);
      if (client) {
        const { data } = await client.from('routenote_access').select('*').limit(1000);
        if (Array.isArray(data)) {
          for (const raw of data as Array<Record<string, unknown>>) {
            const mapped = mapDbRowToAccessRecord(raw);
            if (!mapped.userId) continue;
            const prev = accessStore[mapped.userId];
            if (!prev || Date.parse(mapped.updatedAt || '') >= Date.parse(prev.updatedAt || '')) {
              accessStore[mapped.userId] = mapped;
            }
          }
        }
      }
    }

    accessHydrated = true;
    lastAccessSyncAt = Date.now();
  } catch {
    accessHydrated = true;
  }
}

async function hydrateTxStore(force = false, sbToken?: string): Promise<void> {
  const now = Date.now();
  if (txHydrated && !force && now - lastTxSyncAt < SYNC_TTL_MS) return;

  try {
    const row = await fetchExistingSupabasePayload(
      'app_settings',
      SUPABASE_RN_TXS_KEY,
      sbToken ? { userAccessToken: sbToken } : undefined
    );
    if (row && row.transactions && typeof row.transactions === 'object') {
      const merged: Record<string, RouteNoteTransactionRecord> = {
        ...(row.transactions as Record<string, RouteNoteTransactionRecord>),
      };
      for (const [ref, localTx] of Object.entries(txStore)) {
        const dbTx = merged[ref];
        if (!dbTx || Date.parse(localTx.updatedAt || '') >= Date.parse(dbTx.updatedAt || '')) {
          merged[ref] = localTx;
        }
      }
      txStore = merged;
    }

    if (await hasNativeRouteNoteTable(sbToken)) {
      const client = resolveReadClient(sbToken);
      if (client) {
        const { data } = await client
          .from('routenote_transactions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000);
        if (Array.isArray(data)) {
          for (const raw of data as Array<Record<string, unknown>>) {
            const mapped = mapDbRowToTxRecord(raw);
            if (!mapped.paymentReference) continue;
            const prev = txStore[mapped.paymentReference];
            if (!prev || Date.parse(mapped.updatedAt || '') >= Date.parse(prev.updatedAt || '')) {
              txStore[mapped.paymentReference] = mapped;
            }
          }
        }
      }
    }

    txHydrated = true;
    lastTxSyncAt = Date.now();
  } catch {
    txHydrated = true;
  }
}

async function persistAccessRecord(rec: RouteNoteAccessRecord, sbToken?: string): Promise<boolean> {
  accessStore[rec.userId] = rec;
  let saved = await upsertSupabaseAppSetting(
    SUPABASE_RN_ACCESS_KEY,
    { entitlements: accessStore },
    sbToken
  ).catch(() => false);

  if (await hasNativeRouteNoteTable(sbToken)) {
    const writeCtx = resolveWriteClient(sbToken);
    if (writeCtx) {
      const { error } = await writeCtx.client.from('routenote_access').upsert(
        [
          {
            id: /^[0-9a-f-]{36}$/i.test(rec.id) ? rec.id : crypto.randomUUID(),
            user_id: rec.userId,
            artist_id: rec.artistId,
            payment_id: rec.paymentId && /^[0-9a-f-]{36}$/i.test(rec.paymentId) ? rec.paymentId : null,
            amount: rec.amount,
            currency: rec.currency,
            payment_reference: rec.paymentReference,
            payment_status: rec.paymentStatus,
            payment_method: rec.paymentMethod || null,
            provider_transaction_id: rec.providerTransactionId || null,
            user_email: rec.userEmail || null,
            display_name: rec.displayName || null,
            access_granted: rec.accessGranted,
            access_granted_at: rec.accessGrantedAt || null,
            revoked_at: rec.revokedAt || null,
            granted_by: rec.grantedBy || null,
            notes: rec.notes || null,
            created_at: rec.createdAt,
            updated_at: rec.updatedAt,
          },
        ],
        { onConflict: 'user_id' }
      );
      if (!error) saved = true;
    }
  }
  if (saved) lastAccessSyncAt = Date.now();
  return saved;
}

async function persistTxRecord(tx: RouteNoteTransactionRecord, sbToken?: string): Promise<boolean> {
  txStore[tx.paymentReference] = tx;
  const trimmedEntries = Object.entries(txStore)
    .sort((a, b) => Date.parse(b[1].createdAt || '') - Date.parse(a[1].createdAt || ''))
    .slice(0, 1000);
  txStore = Object.fromEntries(trimmedEntries);

  let saved = await upsertSupabaseAppSetting(
    SUPABASE_RN_TXS_KEY,
    { transactions: txStore },
    sbToken
  ).catch(() => false);

  if (await hasNativeRouteNoteTable(sbToken)) {
    const writeCtx = resolveWriteClient(sbToken);
    if (writeCtx) {
      const { error } = await writeCtx.client.from('routenote_transactions').upsert(
        [
          {
            id: /^[0-9a-f-]{36}$/i.test(tx.id) ? tx.id : crypto.randomUUID(),
            payment_reference: tx.paymentReference,
            user_id: tx.userId,
            artist_id: tx.artistId,
            user_email: tx.userEmail || null,
            display_name: tx.displayName || null,
            purpose: tx.purpose,
            description: tx.description,
            amount: tx.amount,
            currency: tx.currency,
            payment_method: tx.paymentMethod,
            phone_number: tx.phoneNumber || null,
            status: tx.status,
            provider_transaction_id: tx.providerTransactionId || null,
            checkout_url: tx.checkoutUrl || null,
            failure_reason: tx.failureReason || null,
            status_message: tx.statusMessage || null,
            verified_at: tx.verifiedAt || null,
            created_at: tx.createdAt,
            updated_at: tx.updatedAt,
          },
        ],
        { onConflict: 'payment_reference' }
      );
      if (!error) saved = true;
    }
  }
  if (saved) lastTxSyncAt = Date.now();
  return saved;
}

export async function getRouteNoteEntitlement(
  userId: string,
  sbToken?: string
): Promise<RouteNoteAccessRecord | null> {
  if (!userId) return null;
  await hydrateAccessStore(true, sbToken);
  return accessStore[userId] || null;
}

export async function isRouteNoteAccessGranted(
  userId: string,
  sbToken?: string
): Promise<boolean> {
  const rec = await getRouteNoteEntitlement(userId, sbToken);
  return Boolean(rec && rec.accessGranted);
}

export async function listRouteNoteEntitlements(
  sbToken?: string
): Promise<RouteNoteAccessRecord[]> {
  await hydrateAccessStore(true, sbToken);
  return Object.values(accessStore).sort(
    (a, b) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '')
  );
}

export async function saveRouteNoteTransaction(
  tx: RouteNoteTransactionRecord,
  sbToken?: string
): Promise<void> {
  await hydrateTxStore(false, sbToken);
  await persistTxRecord(tx, sbToken);
  const rowRes = await upsertLipilaTransactionRowInSupabase(
    {
      id: tx.paymentReference,
      paymentReference: tx.paymentReference,
      providerTransactionId: tx.providerTransactionId,
      userId: tx.userId || '',
      userEmail: tx.userEmail || '',
      uploadId: 'routenote_access',
      uploadType: 'routenote_access',
      title: `Music Distribution Access · ${tx.displayName || tx.userEmail || 'Artist'}`,
      amount: tx.amount,
      currency: tx.currency || ROUTENOTE_CURRENCY,
      paymentMethod: tx.paymentMethod || 'Mobile Money',
      phoneNumber: tx.phoneNumber || '',
      status: tx.status,
      workflowStatus:
        tx.status === 'paid'
          ? 'UPLOAD_COMPLETED'
          : tx.status === 'pending'
            ? 'PENDING_PAYMENT'
            : 'PAYMENT_FAILED',
      failureReason: tx.failureReason,
      statusMessage: tx.statusMessage,
      verifiedAt: tx.verifiedAt,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt || new Date().toISOString(),
    },
    sbToken ? { userAccessToken: sbToken } : undefined
  ).catch((err) => ({ ok: false, error: String(err) }));
  if (!rowRes.ok) {
    console.warn('[routenote-tx] lipila_transactions upsert warning:', rowRes.error);
  }
}

export async function getRouteNoteTransaction(
  paymentReference: string,
  sbToken?: string
): Promise<RouteNoteTransactionRecord | null> {
  if (!paymentReference) return null;
  await hydrateTxStore(true, sbToken);
  return txStore[paymentReference] || null;
}

export async function listUserRouteNoteTransactions(
  userId: string,
  sbToken?: string
): Promise<RouteNoteTransactionRecord[]> {
  if (!userId) return [];
  await hydrateTxStore(true, sbToken);
  return Object.values(txStore)
    .filter((t) => t.userId === userId)
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
}

export async function listAllRouteNoteTransactions(
  sbToken?: string
): Promise<RouteNoteTransactionRecord[]> {
  await hydrateTxStore(true, sbToken);
  return Object.values(txStore).sort(
    (a, b) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '')
  );
}

export async function grantPermanentRouteNoteAccessFromVerifiedPayment(
  params: {
    tx: RouteNoteTransactionRecord;
    providerTransactionId?: string;
    expectedAmount?: number;
    sbToken?: string;
  }
): Promise<{ ok: boolean; entitlement?: RouteNoteAccessRecord; error?: string }> {
  const { tx, providerTransactionId, expectedAmount, sbToken } = params;
  await hydrateAccessStore(true, sbToken);

  const requiredAmount =
    typeof expectedAmount === 'number' && Number.isFinite(expectedAmount) && expectedAmount > 0
      ? expectedAmount
      : Number.isFinite(tx.amount) && tx.amount > 0
        ? tx.amount
        : ROUTENOTE_ACCESS_FEE_ZMW;

  // Enforce strict server-side invariants
  if (tx.currency.toUpperCase() !== ROUTENOTE_CURRENCY) {
    return { ok: false, error: `Invalid payment currency (${tx.currency}). Expected ${ROUTENOTE_CURRENCY}.` };
  }
  if (!Number.isFinite(tx.amount) || tx.amount < requiredAmount) {
    return { ok: false, error: `Insufficient payment amount (K${tx.amount}). Required K${requiredAmount} ZMW.` };
  }

  // Prevent replay of another artist's payment reference
  const conflictOwner = Object.values(accessStore).find(
    (rec) => rec.paymentReference === tx.paymentReference && rec.userId !== tx.userId
  );
  if (conflictOwner) {
    return { ok: false, error: 'Payment reference is already bound to another artist account.' };
  }

  const nowIso = new Date().toISOString();
  const existing = accessStore[tx.userId];
  // If already unlocked by verified payment, keep original payment confirmation intact (idempotent)
  if (existing && existing.accessGranted && existing.paymentStatus === 'paid') {
    return { ok: true, entitlement: existing };
  }

  const record: RouteNoteAccessRecord = {
    id: existing?.id || crypto.randomUUID(),
    userId: tx.userId,
    artistId: tx.artistId || tx.userId,
    paymentId: tx.id && /^[0-9a-f-]{36}$/i.test(tx.id) ? tx.id : undefined,
    amount: tx.amount,
    currency: ROUTENOTE_CURRENCY,
    paymentReference: tx.paymentReference,
    paymentStatus: 'paid',
    paymentMethod: tx.paymentMethod,
    providerTransactionId: providerTransactionId || tx.providerTransactionId,
    userEmail: tx.userEmail || existing?.userEmail || '',
    displayName: tx.displayName || existing?.displayName || 'Artist',
    accessGranted: true,
    accessGrantedAt: existing?.accessGrantedAt || nowIso,
    revokedAt: undefined,
    grantedBy: 'lipila_verified',
    notes: `Unlocked automatically after server-side Lipila K${tx.amount} verification.`,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await persistAccessRecord(record, sbToken);
  return { ok: true, entitlement: record };
}

export async function grantFreeDistributionAccess(params: {
  userId: string;
  artistId?: string;
  userEmail?: string;
  displayName?: string;
  reason?: string;
  sbToken?: string;
}): Promise<RouteNoteAccessRecord> {
  await hydrateAccessStore(true, params.sbToken);
  const existing = accessStore[params.userId];
  if (existing && existing.accessGranted) return existing;
  const nowIso = new Date().toISOString();
  const record: RouteNoteAccessRecord = {
    id: existing?.id || crypto.randomUUID(),
    userId: params.userId,
    artistId: params.artistId || existing?.artistId || params.userId,
    amount: 0,
    currency: ROUTENOTE_CURRENCY,
    paymentReference: `ZED-DIST-FREE-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    paymentStatus: 'free',
    paymentMethod: 'Free Access',
    userEmail: params.userEmail || existing?.userEmail || '',
    displayName: params.displayName || existing?.displayName || 'Artist',
    accessGranted: true,
    accessGrantedAt: nowIso,
    revokedAt: undefined,
    grantedBy: 'free_pricing',
    notes: params.reason || 'Unlocked automatically while distribution access fee was set to K0 (Free).',
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  await persistAccessRecord(record, params.sbToken);
  return record;
}

export async function adminSetRouteNoteAccess(params: {
  userId: string;
  artistId?: string;
  userEmail?: string;
  displayName?: string;
  action: 'grant' | 'revoke';
  adminEmail: string;
  reason: string;
  sbToken?: string;
}): Promise<RouteNoteAccessRecord> {
  await hydrateAccessStore(true, params.sbToken);
  const nowIso = new Date().toISOString();
  const existing = accessStore[params.userId];
  const cleanReason = params.reason.trim().slice(0, 300) || (params.action === 'grant' ? 'Manual admin grant' : 'Manual admin revoke');

  // SECURITY RULE: NEVER mark an unverified payment as 'paid'.
  // Preserve existing 'paid' status if already verified; otherwise record 'admin_grant' or 'unpaid'.
  const preservedStatus: RouteNoteAccessPaymentStatus =
    existing?.paymentStatus === 'paid'
      ? 'paid'
      : params.action === 'grant'
        ? 'admin_grant'
        : existing?.paymentStatus || 'unpaid';

  const record: RouteNoteAccessRecord = {
    id: existing?.id || crypto.randomUUID(),
    userId: params.userId,
    artistId: params.artistId || existing?.artistId || params.userId,
    paymentId: existing?.paymentId,
    amount: existing?.paymentStatus === 'paid' ? existing.amount : 0,
    currency: ROUTENOTE_CURRENCY,
    paymentReference:
      existing?.paymentReference ||
      `ADMIN-RN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    paymentStatus: preservedStatus,
    paymentMethod: existing?.paymentMethod || 'Admin Portal Override',
    providerTransactionId: existing?.providerTransactionId,
    userEmail: params.userEmail || existing?.userEmail || '',
    displayName: params.displayName || existing?.displayName || 'Artist',
    accessGranted: params.action === 'grant',
    accessGrantedAt: params.action === 'grant' ? existing?.accessGrantedAt || nowIso : existing?.accessGrantedAt,
    revokedAt: params.action === 'revoke' ? nowIso : undefined,
    grantedBy: params.adminEmail,
    notes: `${params.action === 'grant' ? 'Granted' : 'Revoked'} by ${params.adminEmail}: ${cleanReason}`,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await persistAccessRecord(record, params.sbToken);
  return record;
}

export async function isNativeRouteNoteTableAvailable(sbToken?: string): Promise<boolean> {
  return hasNativeRouteNoteTable(sbToken);
}

// --- Supabase-backed Music Distribution Release Packages ---
const SUPABASE_DIST_RELEASES_KEY = 'distribution_releases_v1';

export type DistributionReleaseStatus = 'draft' | 'submitted' | 'in_review' | 'live' | 'needs_changes';

export interface DistributionReleaseRecord {
  id: string;
  userId: string;
  artistName: string;
  userEmail: string;
  title: string;
  releaseType: 'Single' | 'EP' | 'Album';
  featuredArtists?: string;
  genre: string;
  subGenre?: string;
  language: string;
  releaseDate: string;
  recordLabel?: string;
  copyrightLine: string;
  upc?: string;
  isrc?: string;
  explicit: boolean;
  coverArtUrl?: string;
  trackIds: string[];
  trackTitles: string[];
  stores: string[];
  status: DistributionReleaseStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

let distReleasesStore: Record<string, DistributionReleaseRecord> = {};
let distReleasesHydrated = false;
let lastDistReleasesSyncAt = 0;

async function hydrateDistributionReleases(force = false, sbToken?: string): Promise<void> {
  const now = Date.now();
  if (distReleasesHydrated && !force && now - lastDistReleasesSyncAt < SYNC_TTL_MS) return;
  try {
    const payload = await fetchExistingSupabasePayload(
      'app_settings',
      SUPABASE_DIST_RELEASES_KEY,
      sbToken ? { userAccessToken: sbToken } : undefined
    ).catch(() => null);
    if (payload && payload.releases && typeof payload.releases === 'object') {
      distReleasesStore = {
        ...distReleasesStore,
        ...(payload.releases as Record<string, DistributionReleaseRecord>),
      };
    }
    distReleasesHydrated = true;
    lastDistReleasesSyncAt = now;
  } catch {
    distReleasesHydrated = true;
  }
}

export async function listUserDistributionReleases(
  userId: string,
  sbToken?: string
): Promise<DistributionReleaseRecord[]> {
  await hydrateDistributionReleases(false, sbToken);
  return Object.values(distReleasesStore)
    .filter((r) => r.userId === userId)
    .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

export async function listAllDistributionReleases(sbToken?: string): Promise<DistributionReleaseRecord[]> {
  await hydrateDistributionReleases(true, sbToken);
  return Object.values(distReleasesStore).sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)
  );
}

export async function saveDistributionRelease(
  release: DistributionReleaseRecord,
  sbToken?: string
): Promise<DistributionReleaseRecord> {
  await hydrateDistributionReleases(true, sbToken);
  distReleasesStore[release.id] = release;
  await upsertSupabaseAppSetting(
    SUPABASE_DIST_RELEASES_KEY,
    { releases: distReleasesStore },
    sbToken
  );
  lastDistReleasesSyncAt = Date.now();
  return release;
}

export async function deleteDistributionRelease(
  id: string,
  userId: string,
  isAdmin: boolean,
  sbToken?: string
): Promise<boolean> {
  await hydrateDistributionReleases(true, sbToken);
  const existing = distReleasesStore[id];
  if (!existing) return false;
  if (existing.userId !== userId && !isAdmin) return false;
  delete distReleasesStore[id];
  await upsertSupabaseAppSetting(
    SUPABASE_DIST_RELEASES_KEY,
    { releases: distReleasesStore },
    sbToken
  );
  lastDistReleasesSyncAt = Date.now();
  return true;
}

