import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  fetchExistingSupabasePayload,
  resolveWriteClient,
  upsertLipilaTransactionRowInSupabase,
} from './supabaseService.ts';

export interface ServerActivityLogEntry {
  id: string;
  actionType: string;
  userId: string;
  adminId?: string;
  adminEmail?: string;
  targetType?: string;
  affectedRecordId: string;
  details?: string;
  previousValues?: string;
  newValues?: string;
  timestamp: string;
}

export interface ServerAdminLogEntry {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  details?: string;
  createdAt: string;
}

export interface ContributionTransaction {
  paymentReference: string;
  userId?: string;
  supporterName: string;
  supporterEmail?: string;
  message?: string;
  countryCode: string;
  countryName: string;
  currency: string;
  localAmount: number;
  amountZmw: number;
  method: string; // 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money' | 'Visa / Mastercard'
  phoneNumber?: string;
  status: 'pending' | 'paid' | 'insufficient_funds' | 'declined' | 'cancelled' | 'timeout' | 'failed';
  providerTransactionId?: string;
  checkoutUrl?: string;
  failureReason?: string;
  statusMessage?: string;
  createdAt: string;
  updatedAt: string;
  verifiedAt?: string;
}

const SUPABASE_ACTIVITY_LOGS_KEY = 'platform_activity_logs_v1';
const SUPABASE_ADMIN_LOGS_KEY = 'platform_admin_logs_v1';
const SUPABASE_CONTRIBUTIONS_KEY = 'contributions_ledger_v1';
const AUDIT_LOGS_DISK_FILE = path.resolve(process.cwd(), '.zedvevo-data', 'audit-logs.json');
const LOGS_SYNC_TTL_MS = 8_000;

const MAX_ACTIVITY_LOGS = 250;
const MAX_ADMIN_LOGS = 200;
const MAX_CONTRIBUTIONS = 300;

let activityHydrated = false;
let lastActivitySyncAt = 0;
let activityHydratePromise: Promise<void> | null = null;
let adminLogsHydrated = false;
let lastAdminLogsSyncAt = 0;
let adminLogsHydratePromise: Promise<void> | null = null;
let contributionsHydrated = false;
let contributionsHydratePromise: Promise<void> | null = null;

let activityLogs: ServerActivityLogEntry[] = [];
let adminLogs: ServerAdminLogEntry[] = [];
let contributions: Record<string, ContributionTransaction> = {};

function writeAuditLogsDiskSync(): void {
  try {
    const dir = path.dirname(AUDIT_LOGS_DISK_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${AUDIT_LOGS_DISK_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ activityLogs, adminLogs, updatedAt: new Date().toISOString() }, null, 2)
    );
    fs.renameSync(tmp, AUDIT_LOGS_DISK_FILE);
  } catch {
    // Non-fatal on read-only hosts
  }
}

function readAuditLogsDiskSync(): { activityLogs: ServerActivityLogEntry[]; adminLogs: ServerAdminLogEntry[] } {
  try {
    if (fs.existsSync(AUDIT_LOGS_DISK_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUDIT_LOGS_DISK_FILE, 'utf8')) as {
        activityLogs?: ServerActivityLogEntry[];
        adminLogs?: ServerAdminLogEntry[];
      };
      return {
        activityLogs: Array.isArray(parsed?.activityLogs) ? parsed.activityLogs : [],
        adminLogs: Array.isArray(parsed?.adminLogs) ? parsed.adminLogs : [],
      };
    }
  } catch {
    // Ignore corrupt disk cache
  }
  return { activityLogs: [], adminLogs: [] };
}

async function upsertAppSetting(
  id: string,
  payload: Record<string, unknown>,
  userAccessToken?: string
): Promise<boolean> {
  const writeCtx = resolveWriteClient(userAccessToken);
  if (!writeCtx) return false;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await writeCtx.client.from('app_settings').upsert(
      [{ id, payload: { ...payload, id, updatedAt: nowIso }, updated_at: nowIso }],
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

async function hydrateActivityLogs(force = false, userAccessToken?: string): Promise<void> {
  const now = Date.now();
  if (activityHydrated && !force && now - lastActivitySyncAt < LOGS_SYNC_TTL_MS) return;
  if (activityHydratePromise) return activityHydratePromise;
  activityHydratePromise = (async () => {
    try {
      const mergedMap = new Map<string, ServerActivityLogEntry>();
      for (const l of activityLogs) mergedMap.set(l.id, l);
      if (!activityHydrated) {
        for (const l of readAuditLogsDiskSync().activityLogs) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
      }
      const row = await fetchExistingSupabasePayload(
        'app_settings',
        SUPABASE_ACTIVITY_LOGS_KEY,
        userAccessToken ? { userAccessToken } : undefined
      ).catch(() => null);
      if (row && Array.isArray(row.logs)) {
        for (const l of row.logs as ServerActivityLogEntry[]) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
      }
      activityLogs = Array.from(mergedMap.values())
        .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
        .slice(0, MAX_ACTIVITY_LOGS);
      activityHydrated = true;
      lastActivitySyncAt = Date.now();
    } catch {
      activityHydrated = true;
    } finally {
      activityHydratePromise = null;
    }
  })();
  return activityHydratePromise;
}

async function hydrateAdminLogs(force = false, userAccessToken?: string): Promise<void> {
  const now = Date.now();
  if (adminLogsHydrated && !force && now - lastAdminLogsSyncAt < LOGS_SYNC_TTL_MS) return;
  if (adminLogsHydratePromise) return adminLogsHydratePromise;
  adminLogsHydratePromise = (async () => {
    try {
      const mergedMap = new Map<string, ServerAdminLogEntry>();
      for (const l of adminLogs) mergedMap.set(l.id, l);
      if (!adminLogsHydrated) {
        for (const l of readAuditLogsDiskSync().adminLogs) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
      }
      const row = await fetchExistingSupabasePayload(
        'app_settings',
        SUPABASE_ADMIN_LOGS_KEY,
        userAccessToken ? { userAccessToken } : undefined
      ).catch(() => null);
      if (row && Array.isArray(row.logs)) {
        for (const l of row.logs as ServerAdminLogEntry[]) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
      }
      adminLogs = Array.from(mergedMap.values())
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
        .slice(0, MAX_ADMIN_LOGS);
      adminLogsHydrated = true;
      lastAdminLogsSyncAt = Date.now();
    } catch {
      adminLogsHydrated = true;
    } finally {
      adminLogsHydratePromise = null;
    }
  })();
  return adminLogsHydratePromise;
}

async function hydrateContributions(force = false, userAccessToken?: string): Promise<void> {
  if (contributionsHydrated && !force) return;
  if (contributionsHydratePromise) return contributionsHydratePromise;
  contributionsHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload(
        'app_settings',
        SUPABASE_CONTRIBUTIONS_KEY,
        userAccessToken ? { userAccessToken } : undefined
      );
      if (row && row.transactions && typeof row.transactions === 'object') {
        contributions = {
          ...(row.transactions as Record<string, ContributionTransaction>),
          ...contributions,
        };
      }
      contributionsHydrated = true;
    } catch {
      contributionsHydrated = true;
    } finally {
      contributionsHydratePromise = null;
    }
  })();
  return contributionsHydratePromise;
}

export async function recordServerActivityLog(input: Omit<ServerActivityLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }): Promise<ServerActivityLogEntry> {
  await hydrateActivityLogs();
  const entry: ServerActivityLogEntry = {
    id: input.id || `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    actionType: String(input.actionType || 'activity').slice(0, 80),
    userId: String(input.userId || 'guest').slice(0, 128),
    adminId: input.adminId ? String(input.adminId).slice(0, 128) : undefined,
    adminEmail: input.adminEmail ? String(input.adminEmail).slice(0, 160) : undefined,
    targetType: input.targetType ? String(input.targetType).slice(0, 64) : undefined,
    affectedRecordId: String(input.affectedRecordId || '').slice(0, 160),
    details: input.details ? String(input.details).slice(0, 400) : undefined,
    previousValues: input.previousValues ? String(input.previousValues).slice(0, 400) : undefined,
    newValues: input.newValues ? String(input.newValues).slice(0, 400) : undefined,
    timestamp: input.timestamp || new Date().toISOString(),
  };
  activityLogs = [entry, ...activityLogs.filter((l) => l.id !== entry.id)].slice(0, MAX_ACTIVITY_LOGS);
  writeAuditLogsDiskSync();
  await upsertAppSetting(SUPABASE_ACTIVITY_LOGS_KEY, { logs: activityLogs }).catch(() => {});
  return entry;
}

export async function recordServerAdminLog(input: Omit<ServerAdminLogEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): Promise<ServerAdminLogEntry> {
  await hydrateAdminLogs();
  const entry: ServerAdminLogEntry = {
    id: input.id || `adm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    adminId: String(input.adminId || 'admin').slice(0, 128),
    adminEmail: String(input.adminEmail || 'admin').slice(0, 160),
    action: String(input.action || 'Admin Action').slice(0, 160),
    targetType: String(input.targetType || 'system').slice(0, 80),
    targetId: input.targetId ? String(input.targetId).slice(0, 160) : undefined,
    details: input.details ? String(input.details).slice(0, 400) : undefined,
    createdAt: input.createdAt || new Date().toISOString(),
  };
  adminLogs = [entry, ...adminLogs.filter((l) => l.id !== entry.id)].slice(0, MAX_ADMIN_LOGS);
  writeAuditLogsDiskSync();
  await upsertAppSetting(SUPABASE_ADMIN_LOGS_KEY, { logs: adminLogs }).catch(() => {});
  return entry;
}

export async function getAllServerAuditLogs(
  force = false,
  userAccessToken?: string
): Promise<{
  activityLogs: ServerActivityLogEntry[];
  adminLogs: ServerAdminLogEntry[];
}> {
  await Promise.all([
    hydrateActivityLogs(force, userAccessToken),
    hydrateAdminLogs(force, userAccessToken),
  ]);
  return {
    activityLogs: activityLogs.slice(0, MAX_ACTIVITY_LOGS),
    adminLogs: adminLogs.slice(0, MAX_ADMIN_LOGS),
  };
}

export async function saveContributionTx(tx: ContributionTransaction, sbToken?: string): Promise<void> {
  await hydrateContributions();
  const nowIso = new Date().toISOString();
  const nextTx: ContributionTransaction = { ...tx, updatedAt: tx.updatedAt || nowIso };
  contributions[nextTx.paymentReference] = nextTx;
  const entries = Object.entries(contributions).slice(-MAX_CONTRIBUTIONS);
  contributions = Object.fromEntries(entries);
  await upsertAppSetting(SUPABASE_CONTRIBUTIONS_KEY, { transactions: contributions }, sbToken).catch(() => {});

  const writeCtx = resolveWriteClient(sbToken);
  if (writeCtx) {
    try {
      const { error } = await writeCtx.client.from('contribution_transactions').upsert(
        [
          {
            payment_reference: nextTx.paymentReference,
            user_id: nextTx.userId || null,
            supporter_name: nextTx.supporterName || 'Supporter',
            supporter_email: nextTx.supporterEmail || null,
            message: nextTx.message || null,
            country_code: nextTx.countryCode || 'ZM',
            country_name: nextTx.countryName || 'Zambia',
            currency: nextTx.currency || 'ZMW',
            local_amount: Number(nextTx.localAmount || 0),
            amount_zmw: Number(nextTx.amountZmw || 0),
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
        console.warn('[contribution-tx] contribution_transactions upsert warning:', error.message);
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
      userId: nextTx.userId || '',
      userEmail: nextTx.supporterEmail || '',
      uploadId: 'contribution',
      uploadType: 'contribution',
      title: `Contribution · ${nextTx.supporterName || 'Supporter'}`,
      amount: nextTx.amountZmw || nextTx.localAmount || 0,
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
    console.warn('[contribution-tx] lipila_transactions upsert warning:', rowRes.error);
  }
}

export async function getContributionTx(ref: string): Promise<ContributionTransaction | null> {
  if (!ref) return null;
  await hydrateContributions();
  return contributions[ref] || null;
}

export async function getContributionsSummary(): Promise<{
  totalCount: number;
  totalZmw: number;
  recent: Array<{
    paymentReference: string;
    supporterName: string;
    message?: string;
    countryName: string;
    currency: string;
    localAmount: number;
    amountZmw: number;
    method: string;
    verifiedAt?: string;
  }>;
}> {
  await hydrateContributions();
  const paid = Object.values(contributions)
    .filter((c) => c.status === 'paid')
    .sort((a, b) => Date.parse(b.verifiedAt || b.createdAt) - Date.parse(a.verifiedAt || a.createdAt));
  return {
    totalCount: paid.length,
    totalZmw: Math.round(paid.reduce((sum, c) => sum + (Number(c.amountZmw) || 0), 0) * 100) / 100,
    recent: paid.slice(0, 20).map((c) => ({
      paymentReference: c.paymentReference,
      supporterName: c.supporterName || 'Supporter',
      message: c.message,
      countryName: c.countryName,
      currency: c.currency,
      localAmount: c.localAmount,
      amountZmw: c.amountZmw,
      method: c.method,
      verifiedAt: c.verifiedAt,
    })),
  };
}

export async function listAllContributionTxs(
  userAccessToken?: string
): Promise<ContributionTransaction[]> {
  await hydrateContributions(true, userAccessToken);
  return Object.values(contributions).sort(
    (a, b) => Date.parse(b.verifiedAt || b.updatedAt || b.createdAt || '') - Date.parse(a.verifiedAt || a.updatedAt || a.createdAt || '')
  );
}

/**
 * Initiates a hosted Visa/Mastercard card collection via Lipila.
 * Never handles or stores raw PAN/CVV numbers — returns Lipila's hosted checkout URL when available.
 */
export async function initiateLipilaCardCheckout(params: {
  apiUrl: string;
  apiKey: string;
  apiSecret?: string;
  merchantId?: string;
  callbackUrl?: string;
  redirectUrl: string;
  currency: string;
  amount: number;
  referenceId: string;
  customerEmail?: string;
  customerName?: string;
  phoneNumber?: string;
  countryCode?: string;
  countryName?: string;
  city?: string;
  narration: string;
}): Promise<{
  ok: boolean;
  status: number;
  checkoutUrl?: string;
  providerTransactionId?: string;
  message: string;
  raw?: unknown;
}> {
  const cleanUrl = params.apiUrl.replace(/\/$/, '');
  const nameParts = (params.customerName || 'Zedvevo Customer').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Zedvevo';
  const lastName = nameParts.slice(1).join(' ') || 'Customer';
  const normalizedPhone = (params.phoneNumber || '').replace(/[^\d+]/g, '') || '260970000000';
  const rawCountry = (params.countryCode || 'ZM').trim().toUpperCase();
  const normalizedCountry =
    rawCountry === 'EU' ? 'DE' : rawCountry === 'OTHER' || rawCountry.length !== 2 ? 'ZM' : rawCountry;
  const city = (params.city || '').trim() || 'Lusaka';
  const address = `${city}, ${(params.countryName || normalizedCountry || 'Zambia').trim()}`;
  const roundedAmount = Math.max(1, Math.round(params.amount * 100) / 100);
  // Lipila's live merchant card processor currently accepts ZMW and automatically lets Visa/Mastercard convert from any cardholder currency worldwide.
  const effectiveCurrency = 'ZMW';

  // Lipila CardCollectionRequest DTO expects nested customerInfo + collectionRequest objects
  const payload = {
    customerInfo: {
      firstName,
      lastName,
      phoneNumber: normalizedPhone,
      city,
      country: normalizedCountry,
      address,
      zip: '10101',
      email: params.customerEmail || 'customer@zedvevo.xyz',
    },
    collectionRequest: {
      referenceId: params.referenceId,
      amount: roundedAmount,
      narration: params.narration.slice(0, 120),
      accountNumber: normalizedPhone,
      currency: effectiveCurrency,
      backUrl: params.redirectUrl,
      redirectUrl: params.redirectUrl,
      ...(params.callbackUrl ? { callbackUrl: params.callbackUrl } : {}),
    },
  };

  const candidates = [`${cleanUrl}/collections/card`];
  let lastStatus = 502;
  let lastMsg = 'Visa/Mastercard checkout is not currently enabled on the configured Lipila merchant account.';
  let lastRaw: unknown = null;

  for (const endpoint of candidates) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': params.apiKey,
          ...(params.apiSecret ? { 'x-api-secret': params.apiSecret } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      lastStatus = res.status;
      lastRaw = data;
      const inner = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : data;
      const checkoutUrl = String(
        inner?.cardRedirectionUrl ||
          inner?.redirectionUrl ||
          inner?.cardRedirectUrl ||
          inner?.redirectUrl ||
          inner?.checkoutUrl ||
          inner?.paymentUrl ||
          inner?.url ||
          ''
      ).trim();
      const providerTransactionId = String(
        inner?.identifier || inner?.transactionId || inner?.externalId || inner?.id || ''
      ).trim();
      let msg = String(inner?.message || data?.message || '');
      const errorsObj = data?.errors;
      if (!res.ok && errorsObj && typeof errorsObj === 'object') {
        const parts: string[] = [];
        for (const [k, v] of Object.entries(errorsObj as Record<string, unknown>)) {
          if (Array.isArray(v)) {
            const items = v.map((item) => String(item ?? '').trim()).filter(Boolean);
            if (items.length > 0) {
              parts.push(k === 'generalErrors' || k === 'serializerErrors' ? items.join(' ') : `${k}: ${items.join(' ')}`);
            }
          } else if (typeof v === 'string' && v.trim()) {
            parts.push(v.trim());
          }
        }
        if (parts.length > 0) msg = parts.join(' | ');
      }

      if (res.ok && checkoutUrl && /^https:\/\//i.test(checkoutUrl)) {
        return {
          ok: true,
          status: res.status,
          checkoutUrl,
          providerTransactionId: providerTransactionId || undefined,
          message:
            msg ||
            'Secure card checkout ready. Open the link to enter your card number, expiry date, CVV, and OTP on Lipila / ZynlePay.',
          raw: data,
        };
      }
      if (msg) lastMsg = msg;
      else if (res.ok && !checkoutUrl) {
        lastMsg = 'Lipila did not return a secure hosted card checkout URL. Please try again or use Mobile Money.';
      }
      if (res.status === 404 || res.status === 405) continue;
      return {
        ok: false,
        status: res.ok ? 502 : res.status,
        providerTransactionId: providerTransactionId || undefined,
        message: lastMsg,
        raw: data,
      };
    } catch (err) {
      lastMsg = err instanceof Error ? err.message : 'Unable to reach card payment gateway.';
    }
  }

  return {
    ok: false,
    status: lastStatus,
    message: lastMsg,
    raw: lastRaw,
  };
}

export interface PageVisitEntry {
  path: string;
  label: string;
  count: number;
  lastVisitedAt: string;
}

const SUPABASE_PAGE_VISITS_KEY = 'page_visit_analytics_v1';
const PAGE_VISITS_DISK_FILE = path.resolve(process.cwd(), '.zedvevo-data', 'page-visits.json');
const MAX_TRACKED_PAGES = 200;
const PAGE_VISIT_DEDUPE_WINDOW_MS = 30 * 60 * 1000; // 1 normal view per visitor per page per 30 mins

let pageVisitsHydrated = false;
let pageVisitsHydratePromise: Promise<void> | null = null;
let pageVisitsMap: Record<string, PageVisitEntry> = {};
let pageVisitsPersistTimer: ReturnType<typeof setTimeout> | null = null;
const recentPageVisitStamps = new Map<string, number>();

const KNOWN_PAGE_LABELS: Record<string, string> = {
  '/': 'Home',
  '/music': 'Music',
  '/videos': 'Videos',
  '/podcasts': 'Podcasts',
  '/artists': 'Artists',
  '/awards': 'Local Awards',
  '/feed': 'Creator Feed',
  '/upload': 'Upload',
  '/studio': 'Artist Studio',
  '/library': 'Library',
  '/video-download': 'Video Downloader',
  '/distribution': 'Music Distribution',
  '/contribute': 'Contribute',
  '/profile': 'Profile',
  '/admin': 'Admin Dashboard',
};

function normalizePagePath(rawPath: string): string {
  const cleaned = String(rawPath || '/')
    .split('?')[0]
    .split('#')[0]
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_/]/g, '-')
    .replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  const withLead = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  const withoutTrail = withLead.replace(/\/+$/, '');
  return (withoutTrail || '/').slice(0, 120);
}

function resolvePageLabel(pathKey: string, rawLabel?: string): string {
  if (KNOWN_PAGE_LABELS[pathKey]) return KNOWN_PAGE_LABELS[pathKey];
  const candidate = String(rawLabel || '').trim().slice(0, 80);
  if (candidate) return candidate;
  const segments = pathKey.split('/').filter(Boolean);
  if (segments.length === 0) return 'Home';
  return segments
    .slice(0, 2)
    .map((s) => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
    .join(' / ');
}

function writePageVisitsDiskSync(pages: Record<string, PageVisitEntry>): void {
  try {
    const dir = path.dirname(PAGE_VISITS_DISK_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${PAGE_VISITS_DISK_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ pages, updatedAt: new Date().toISOString() }, null, 2));
    fs.renameSync(tmp, PAGE_VISITS_DISK_FILE);
  } catch {
    // Non-fatal on read-only hosts
  }
}

function mergeIncomingPages(
  target: Record<string, PageVisitEntry>,
  incoming: Record<string, PageVisitEntry>
): Record<string, PageVisitEntry> {
  const merged: Record<string, PageVisitEntry> = { ...target };
  for (const [k, v] of Object.entries(incoming)) {
    if (!v || typeof v !== 'object') continue;
    const norm = normalizePagePath(v.path || k);
    const count = Math.max(0, Math.floor(Number(v.count || 0)));
    if (count <= 0) continue;
    const existing = merged[norm];
    merged[norm] = {
      path: norm,
      label: resolvePageLabel(norm, v.label || existing?.label),
      count: existing ? Math.max(count, existing.count) : count,
      lastVisitedAt:
        existing && existing.lastVisitedAt > String(v.lastVisitedAt || '')
          ? existing.lastVisitedAt
          : String(v.lastVisitedAt || new Date().toISOString()),
    };
  }
  return merged;
}

let lastPageVisitsDbSyncAt = 0;
const PAGE_VISITS_SYNC_TTL_MS = 10_000;

async function hydratePageVisits(force = false, userAccessToken?: string): Promise<void> {
  const now = Date.now();
  if (pageVisitsHydrated && !force && now - lastPageVisitsDbSyncAt < PAGE_VISITS_SYNC_TTL_MS) {
    return;
  }
  if (pageVisitsHydratePromise) return pageVisitsHydratePromise;
  pageVisitsHydratePromise = (async () => {
    try {
      let merged: Record<string, PageVisitEntry> = { ...pageVisitsMap };
      if (!pageVisitsHydrated) {
        try {
          if (fs.existsSync(PAGE_VISITS_DISK_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(PAGE_VISITS_DISK_FILE, 'utf8')) as {
              pages?: Record<string, PageVisitEntry>;
            };
            if (parsed?.pages && typeof parsed.pages === 'object') {
              merged = mergeIncomingPages(merged, parsed.pages);
            }
          }
        } catch {
          // Ignore corrupt disk cache
        }
      }
      const row = await fetchExistingSupabasePayload(
        'app_settings',
        SUPABASE_PAGE_VISITS_KEY,
        userAccessToken ? { userAccessToken } : undefined
      ).catch(() => null);
      if (row && row.pages && typeof row.pages === 'object') {
        merged = mergeIncomingPages(merged, row.pages as Record<string, PageVisitEntry>);
      }
      pageVisitsMap = merged;
      pageVisitsHydrated = true;
      lastPageVisitsDbSyncAt = Date.now();
    } catch {
      pageVisitsHydrated = true;
    } finally {
      pageVisitsHydratePromise = null;
    }
  })();
  return pageVisitsHydratePromise;
}

function schedulePersistPageVisits(userAccessToken?: string): void {
  if (pageVisitsPersistTimer) return;
  pageVisitsPersistTimer = setTimeout(() => {
    pageVisitsPersistTimer = null;
    const entries = Object.values(pageVisitsMap)
      .sort((a, b) => b.count - a.count)
      .slice(0, MAX_TRACKED_PAGES);
    const trimmed: Record<string, PageVisitEntry> = {};
    for (const entry of entries) trimmed[entry.path] = entry;
    pageVisitsMap = trimmed;
    writePageVisitsDiskSync(trimmed);
    void upsertAppSetting(SUPABASE_PAGE_VISITS_KEY, { pages: trimmed }, userAccessToken).catch(() => {});
  }, 400);
}

export async function recordPageVisit(input: {
  path: string;
  label?: string;
  visitorId?: string;
  userAccessToken?: string;
}): Promise<PageVisitEntry> {
  await hydratePageVisits(false, input.userAccessToken);
  const pathKey = normalizePagePath(input.path);
  const label = resolvePageLabel(pathKey, input.label);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  // Deduplicate rapid repeat visits from the same visitor/session on the same page
  const cleanVisitor = String(input.visitorId || '').trim().replace(/[^a-zA-Z0-9_\-:.]/g, '').slice(0, 80);
  if (cleanVisitor) {
    for (const [k, ts] of recentPageVisitStamps.entries()) {
      if (now - ts > PAGE_VISIT_DEDUPE_WINDOW_MS) recentPageVisitStamps.delete(k);
    }
    const dedupeKey = `${cleanVisitor}::${pathKey}`;
    const prevStamp = recentPageVisitStamps.get(dedupeKey) || 0;
    if (now - prevStamp < PAGE_VISIT_DEDUPE_WINDOW_MS) {
      const existingEntry = pageVisitsMap[pathKey];
      if (existingEntry) return existingEntry;
      return { path: pathKey, label, count: 0, lastVisitedAt: nowIso };
    }
    recentPageVisitStamps.set(dedupeKey, now);
  }

  const existing = pageVisitsMap[pathKey];
  const next: PageVisitEntry = {
    path: pathKey,
    label: existing?.label || label,
    count: (existing?.count || 0) + 1,
    lastVisitedAt: nowIso,
  };
  pageVisitsMap[pathKey] = next;
  writePageVisitsDiskSync(pageVisitsMap);
  const savedToDb = await upsertAppSetting(
    SUPABASE_PAGE_VISITS_KEY,
    { pages: pageVisitsMap },
    input.userAccessToken
  ).catch(() => false);
  if (!savedToDb) {
    schedulePersistPageVisits(input.userAccessToken);
  } else {
    lastPageVisitsDbSyncAt = Date.now();
  }
  return next;
}

export async function getTopVisitedPages(
  limit = 15,
  userAccessToken?: string
): Promise<{
  pages: PageVisitEntry[];
  totalTrackedViews: number;
  updatedAt: string;
}> {
  await hydratePageVisits(true, userAccessToken);
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 15)));
  const all = Object.values(pageVisitsMap)
    .filter((entry) => Number(entry.count) > 0)
    .sort((a, b) => b.count - a.count);
  const totalTrackedViews = all.reduce((sum, entry) => sum + (Number(entry.count) || 0), 0);
  return {
    pages: all.slice(0, safeLimit),
    totalTrackedViews,
    updatedAt: new Date().toISOString(),
  };
}

export async function resetPageVisits(): Promise<{ ok: boolean; error: string; updatedAt: string }> {
  // Page visit history is permanently preserved in the database and cannot be reset.
  return {
    ok: false,
    error: 'Page visit history is permanently preserved in the database and cannot be reset.',
    updatedAt: new Date().toISOString(),
  };
}

