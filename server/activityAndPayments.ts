import crypto from 'crypto';
import {
  fetchExistingSupabasePayload,
  getSupabaseWriteClient,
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

const MAX_ACTIVITY_LOGS = 250;
const MAX_ADMIN_LOGS = 200;
const MAX_CONTRIBUTIONS = 300;

let activityHydrated = false;
let activityHydratePromise: Promise<void> | null = null;
let adminLogsHydrated = false;
let adminLogsHydratePromise: Promise<void> | null = null;
let contributionsHydrated = false;
let contributionsHydratePromise: Promise<void> | null = null;

let activityLogs: ServerActivityLogEntry[] = [];
let adminLogs: ServerAdminLogEntry[] = [];
let contributions: Record<string, ContributionTransaction> = {};

async function upsertAppSetting(id: string, payload: Record<string, unknown>): Promise<boolean> {
  const writer = getSupabaseWriteClient();
  if (!writer) return false;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await writer.from('app_settings').upsert(
      [{ id, payload: { ...payload, id, updatedAt: nowIso }, updated_at: nowIso }],
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

async function hydrateActivityLogs(): Promise<void> {
  if (activityHydrated) return;
  if (activityHydratePromise) return activityHydratePromise;
  activityHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_ACTIVITY_LOGS_KEY);
      if (row && Array.isArray(row.logs)) {
        const mergedMap = new Map<string, ServerActivityLogEntry>();
        for (const l of activityLogs) mergedMap.set(l.id, l);
        for (const l of row.logs as ServerActivityLogEntry[]) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
        activityLogs = Array.from(mergedMap.values())
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
          .slice(0, MAX_ACTIVITY_LOGS);
      }
      activityHydrated = true;
    } catch {
      activityHydrated = true;
    } finally {
      activityHydratePromise = null;
    }
  })();
  return activityHydratePromise;
}

async function hydrateAdminLogs(): Promise<void> {
  if (adminLogsHydrated) return;
  if (adminLogsHydratePromise) return adminLogsHydratePromise;
  adminLogsHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_ADMIN_LOGS_KEY);
      if (row && Array.isArray(row.logs)) {
        const mergedMap = new Map<string, ServerAdminLogEntry>();
        for (const l of adminLogs) mergedMap.set(l.id, l);
        for (const l of row.logs as ServerAdminLogEntry[]) {
          if (l?.id && !mergedMap.has(l.id)) mergedMap.set(l.id, l);
        }
        adminLogs = Array.from(mergedMap.values())
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, MAX_ADMIN_LOGS);
      }
      adminLogsHydrated = true;
    } catch {
      adminLogsHydrated = true;
    } finally {
      adminLogsHydratePromise = null;
    }
  })();
  return adminLogsHydratePromise;
}

async function hydrateContributions(): Promise<void> {
  if (contributionsHydrated) return;
  if (contributionsHydratePromise) return contributionsHydratePromise;
  contributionsHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_CONTRIBUTIONS_KEY);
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
  await upsertAppSetting(SUPABASE_ADMIN_LOGS_KEY, { logs: adminLogs }).catch(() => {});
  return entry;
}

export async function getAllServerAuditLogs(): Promise<{
  activityLogs: ServerActivityLogEntry[];
  adminLogs: ServerAdminLogEntry[];
}> {
  await Promise.all([hydrateActivityLogs(), hydrateAdminLogs()]);
  return {
    activityLogs: activityLogs.slice(0, MAX_ACTIVITY_LOGS),
    adminLogs: adminLogs.slice(0, MAX_ADMIN_LOGS),
  };
}

export async function saveContributionTx(tx: ContributionTransaction): Promise<void> {
  await hydrateContributions();
  contributions[tx.paymentReference] = tx;
  const entries = Object.entries(contributions).slice(-MAX_CONTRIBUTIONS);
  contributions = Object.fromEntries(entries);
  await upsertAppSetting(SUPABASE_CONTRIBUTIONS_KEY, { transactions: contributions }).catch(() => {});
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
  const payload = {
    currency: params.currency || 'ZMW',
    amount: Math.max(1, Math.round(params.amount * 100) / 100),
    referenceId: params.referenceId,
    paymentType: 'card',
    narration: params.narration.slice(0, 120),
    email: params.customerEmail || 'customer@zedvevo.xyz',
    customerName: params.customerName || 'Zedvevo Customer',
    firstName,
    lastName,
    ...(params.phoneNumber ? { phoneNumber: params.phoneNumber, accountNumber: params.phoneNumber } : {}),
    ...(params.countryCode ? { country: params.countryCode } : {}),
    ...(params.countryName ? { countryName: params.countryName } : {}),
    ...(params.city ? { city: params.city } : {}),
    redirectUrl: params.redirectUrl,
    returnUrl: params.redirectUrl,
    ...(params.callbackUrl ? { callbackUrl: params.callbackUrl } : {}),
    ...(params.merchantId ? { merchantId: params.merchantId } : {}),
  };

  const candidates = [`${cleanUrl}/collections/card`, `${cleanUrl}/payments/card`];
  let lastStatus = 502;
  let lastMsg = 'Visa/Mastercard checkout is not currently enabled on the configured Lipila merchant account.';
  let lastRaw: unknown = null;

  for (const endpoint of candidates) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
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
        inner?.cardRedirectUrl || inner?.redirectUrl || inner?.checkoutUrl || inner?.paymentUrl || inner?.url || ''
      ).trim();
      const providerTransactionId = String(inner?.transactionId || inner?.externalId || inner?.id || '').trim();
      const msg = String(inner?.message || data?.message || '');

      if (res.ok && checkoutUrl && /^https:\/\//i.test(checkoutUrl)) {
        return {
          ok: true,
          status: res.status,
          checkoutUrl,
          providerTransactionId: providerTransactionId || undefined,
          message: msg || 'Card checkout ready. Complete your Visa/Mastercard payment securely.',
          raw: data,
        };
      }
      if (res.ok && providerTransactionId) {
        return {
          ok: true,
          status: res.status,
          providerTransactionId,
          message: msg || 'Card payment initiated. Waiting for confirmation.',
          raw: data,
        };
      }
      if (msg) lastMsg = msg;
      if (res.status === 404 || res.status === 405) continue;
      return {
        ok: false,
        status: res.status,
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
const MAX_TRACKED_PAGES = 200;

let pageVisitsHydrated = false;
let pageVisitsHydratePromise: Promise<void> | null = null;
let pageVisitsMap: Record<string, PageVisitEntry> = {};
let pageVisitsPersistTimer: ReturnType<typeof setTimeout> | null = null;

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

async function hydratePageVisits(): Promise<void> {
  if (pageVisitsHydrated) return;
  if (pageVisitsHydratePromise) return pageVisitsHydratePromise;
  pageVisitsHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_PAGE_VISITS_KEY);
      if (row && row.pages && typeof row.pages === 'object') {
        const incoming = row.pages as Record<string, PageVisitEntry>;
        const merged: Record<string, PageVisitEntry> = { ...pageVisitsMap };
        for (const [k, v] of Object.entries(incoming)) {
          if (!v || typeof v !== 'object') continue;
          const norm = normalizePagePath(v.path || k);
          const existing = merged[norm];
          merged[norm] = {
            path: norm,
            label: resolvePageLabel(norm, v.label || existing?.label),
            count: Math.max(Math.max(0, Math.floor(Number(v.count || 0))), existing ? existing.count : 0),
            lastVisitedAt:
              existing && existing.lastVisitedAt > String(v.lastVisitedAt || '')
                ? existing.lastVisitedAt
                : String(v.lastVisitedAt || new Date().toISOString()),
          };
        }
        pageVisitsMap = merged;
      }
      pageVisitsHydrated = true;
    } catch {
      pageVisitsHydrated = true;
    } finally {
      pageVisitsHydratePromise = null;
    }
  })();
  return pageVisitsHydratePromise;
}

function schedulePersistPageVisits(): void {
  if (pageVisitsPersistTimer) return;
  pageVisitsPersistTimer = setTimeout(() => {
    pageVisitsPersistTimer = null;
    const entries = Object.values(pageVisitsMap)
      .sort((a, b) => b.count - a.count)
      .slice(0, MAX_TRACKED_PAGES);
    const trimmed: Record<string, PageVisitEntry> = {};
    for (const entry of entries) trimmed[entry.path] = entry;
    pageVisitsMap = trimmed;
    void upsertAppSetting(SUPABASE_PAGE_VISITS_KEY, { pages: trimmed }).catch(() => {});
  }, 800);
}

export async function recordPageVisit(input: {
  path: string;
  label?: string;
}): Promise<PageVisitEntry> {
  await hydratePageVisits();
  const pathKey = normalizePagePath(input.path);
  const label = resolvePageLabel(pathKey, input.label);
  const nowIso = new Date().toISOString();
  const existing = pageVisitsMap[pathKey];
  const next: PageVisitEntry = {
    path: pathKey,
    label: existing?.label || label,
    count: (existing?.count || 0) + 1,
    lastVisitedAt: nowIso,
  };
  pageVisitsMap[pathKey] = next;
  schedulePersistPageVisits();
  return next;
}

export async function getTopVisitedPages(limit = 15): Promise<{
  pages: PageVisitEntry[];
  totalTrackedViews: number;
  updatedAt: string;
}> {
  await hydratePageVisits();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 15)));
  const all = Object.values(pageVisitsMap).sort((a, b) => b.count - a.count);
  const totalTrackedViews = all.reduce((sum, entry) => sum + (Number(entry.count) || 0), 0);
  return {
    pages: all.slice(0, safeLimit),
    totalTrackedViews,
    updatedAt: new Date().toISOString(),
  };
}

