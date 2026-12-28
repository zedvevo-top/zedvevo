import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import {
  fetchExistingSupabasePayload,
  listSupabaseRows,
  resolveReadClient,
  resolveWriteClient,
} from './supabaseService.ts';
import {
  decryptSecret,
  encryptSecret,
  isPersistentEncryptionKeyConfigured,
  maskSecretTail,
} from './seoEncryption.ts';

export const SEO_DOMAIN = 'zedvevo.xyz';
export const SEO_SITE_URL = 'https://zedvevo.xyz';
export const SEO_GSC_PROPERTY = `sc-domain:${SEO_DOMAIN}`;

export const GOOGLE_SEO_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/webmasters',
  'https://www.googleapis.com/auth/siteverification',
] as const;

const SB_SEO_CONFIG_KEY = 'seo_center_config_v1';
const SB_SEO_OAUTH_KEY = 'seo_center_oauth_v1';
const SB_SEO_DNS_LOGS_KEY = 'seo_center_dns_logs_v1';
const SB_SEO_SITEMAP_LOGS_KEY = 'seo_center_sitemaps_v1';
const SB_SEO_INSPECTIONS_KEY = 'seo_center_inspections_v1';
const SB_SEO_AUDIT_KEY = 'seo_center_audit_v1';
const SB_SEO_ACTIVITY_KEY = 'seo_center_activity_v1';
const SB_SEO_QUEUE_KEY = 'seo_center_discovery_queue_v1';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const SITEMAP_CACHE_TTL_MS = 5 * 60 * 1000;
const RESUBMIT_THROTTLE_MS = 15 * 60 * 1000;
export const SEO_OAUTH_STATE_COOKIE = 'zedvevo_google_seo_nonce';

interface PendingOAuthState {
  nonceHash: string;
  adminUid: string;
  adminEmail: string;
  redirectUri: string;
  expiresAt: number;
}

const gStore = globalThis as typeof globalThis & {
  __zedvevoGoogleSeoStates?: Map<string, PendingOAuthState>;
  __zedvevoSitemapCache?: { builtAt: number; files: Record<string, string>; counts: Record<string, number> };
};
const pendingOAuthStates = (gStore.__zedvevoGoogleSeoStates ??= new Map());

export interface SeoCenterConfig {
  siteDomain: string;
  gscProperty: string;
  siteVerified: boolean;
  verifiedAt?: string;
  verificationToken?: string;
  lastDnsCheckAt?: string;
  lastDnsPropagationOk?: boolean;
  lastDnsRecordsFound?: string[];
  autoSitemapResubmit: boolean;
  autoDiscoveryEnabled: boolean;
  inspectionRateLimitPerMin: number;
  lastSitemapSubmittedAt?: string;
  lastSitemapStatus?: string;
  vercelProjectId?: string;
  vercelTeamId?: string;
  encryptedVercelToken?: string;
  vercelTokenUpdatedAt?: string;
  vercelConnected?: boolean;
  vercelLastTestAt?: string;
  vercelLastTestError?: string;
  updatedAt: string;
}

export interface SeoOAuthRecord {
  connected: boolean;
  accountEmail?: string;
  encryptedAccessToken?: string;
  encryptedRefreshToken?: string;
  scopes?: string[];
  expiresAt?: string;
  connectedAt?: string;
  lastRefreshedAt?: string;
  lastError?: string;
  updatedAt: string;
}

export interface SeoDnsLogEntry {
  id: string;
  domain: string;
  recordType: string;
  recordName: string;
  recordValue: string;
  action: 'check' | 'create' | 'verify_lookup' | 'duplicate_skipped' | 'error';
  status: 'ok' | 'pending' | 'failed';
  vercelRecordId?: string;
  errorMessage?: string;
  adminUserId?: string;
  adminEmail?: string;
  createdAt: string;
}

export interface SeoSitemapLogEntry {
  id: string;
  sitemapUrl: string;
  action: 'generate' | 'submit' | 'resubmit' | 'status_check' | 'cache_invalidated' | 'error';
  status: 'ok' | 'pending' | 'failed';
  urlCount: number;
  details: string;
  actor?: string;
  createdAt: string;
}

export interface SeoUrlInspectionEntry {
  url: string;
  contentType: string;
  verdict: string;
  coverageState: string;
  googleCanonical?: string;
  userCanonical?: string;
  lastCrawlTime?: string;
  robotsTxtState?: string;
  pageFetchState?: string;
  indexingState?: string;
  inspectedAt: string;
  error?: string;
}

export interface SeoAuditIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  url?: string;
  detail: string;
  recommendation: string;
}

export interface SeoAuditReport {
  id: string;
  score: number;
  totalUrlsChecked: number;
  totalIssues: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  issues: SeoAuditIssue[];
  createdBy?: string;
  createdAt: string;
}

export interface SeoActivityEntry {
  id: string;
  category: 'oauth' | 'vercel' | 'dns' | 'verification' | 'sitemap' | 'indexing' | 'audit' | 'discovery' | 'settings';
  action: string;
  status: 'ok' | 'warning' | 'error';
  details: string;
  actorId?: string;
  actorEmail?: string;
  createdAt: string;
}

export interface SeoDiscoveryQueueItem {
  url: string;
  contentType: string;
  title: string;
  status: 'queued' | 'inspected' | 'failed';
  queuedAt: string;
  lastAttemptAt?: string;
  note?: string;
}

// ---------- Persistence Helpers (Supabase app_settings) ----------

async function readSettingJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const existing = await fetchExistingSupabasePayload('app_settings', key);
    if (existing && typeof existing === 'object' && 'value' in existing) {
      return (existing.value as T) ?? fallback;
    }
    if (existing !== null && existing !== undefined && !('id' in (existing as Record<string, unknown>))) {
      return existing as T;
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

async function writeSettingJson<T>(key: string, value: T, sbToken?: string): Promise<boolean> {
  try {
    const writer = resolveWriteClient(sbToken);
    if (!writer) return false;
    const nowIso = new Date().toISOString();
    const { error } = await writer.client.from('app_settings').upsert(
      {
        id: key,
        payload: { id: key, value, updatedAt: nowIso },
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function getSeoConfig(): Promise<SeoCenterConfig> {
  const def: SeoCenterConfig = {
    siteDomain: SEO_DOMAIN,
    gscProperty: SEO_GSC_PROPERTY,
    siteVerified: false,
    autoSitemapResubmit: true,
    autoDiscoveryEnabled: true,
    inspectionRateLimitPerMin: 10,
    updatedAt: new Date().toISOString(),
  };
  const stored = await readSettingJson<Partial<SeoCenterConfig>>(SB_SEO_CONFIG_KEY, {});
  return { ...def, ...stored };
}

export async function saveSeoConfig(patch: Partial<SeoCenterConfig>, sbToken?: string): Promise<SeoCenterConfig> {
  const current = await getSeoConfig();
  const next: SeoCenterConfig = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await writeSettingJson(SB_SEO_CONFIG_KEY, next, sbToken);
  return next;
}

export async function getSeoOAuthRecord(): Promise<SeoOAuthRecord> {
  const stored = await readSettingJson<Partial<SeoOAuthRecord>>(SB_SEO_OAUTH_KEY, {});
  return {
    connected: Boolean(stored.connected && (stored.encryptedRefreshToken || stored.encryptedAccessToken)),
    updatedAt: stored.updatedAt || new Date().toISOString(),
    ...stored,
  };
}

export async function saveSeoOAuthRecord(rec: SeoOAuthRecord, sbToken?: string): Promise<void> {
  await writeSettingJson(SB_SEO_OAUTH_KEY, { ...rec, updatedAt: new Date().toISOString() }, sbToken);
}

export async function getSeoDnsLogs(): Promise<SeoDnsLogEntry[]> {
  return await readSettingJson<SeoDnsLogEntry[]>(SB_SEO_DNS_LOGS_KEY, []);
}

export async function appendSeoDnsLog(entry: Omit<SeoDnsLogEntry, 'id' | 'createdAt'>, sbToken?: string): Promise<SeoDnsLogEntry> {
  const full: SeoDnsLogEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const existing = await getSeoDnsLogs();
  await writeSettingJson(SB_SEO_DNS_LOGS_KEY, [full, ...existing].slice(0, 150), sbToken);
  return full;
}

export async function getSeoSitemapLogs(): Promise<SeoSitemapLogEntry[]> {
  return await readSettingJson<SeoSitemapLogEntry[]>(SB_SEO_SITEMAP_LOGS_KEY, []);
}

export async function appendSeoSitemapLog(
  entry: Omit<SeoSitemapLogEntry, 'id' | 'createdAt'>,
  sbToken?: string
): Promise<SeoSitemapLogEntry> {
  const full: SeoSitemapLogEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const existing = await getSeoSitemapLogs();
  await writeSettingJson(SB_SEO_SITEMAP_LOGS_KEY, [full, ...existing].slice(0, 150), sbToken);
  return full;
}

export async function getSeoInspections(): Promise<SeoUrlInspectionEntry[]> {
  return await readSettingJson<SeoUrlInspectionEntry[]>(SB_SEO_INSPECTIONS_KEY, []);
}

export async function saveSeoInspection(entry: SeoUrlInspectionEntry, sbToken?: string): Promise<void> {
  const existing = await getSeoInspections();
  const filtered = existing.filter((item) => item.url !== entry.url);
  await writeSettingJson(SB_SEO_INSPECTIONS_KEY, [entry, ...filtered].slice(0, 300), sbToken);
}

export async function getLatestSeoAudit(): Promise<SeoAuditReport | null> {
  return await readSettingJson<SeoAuditReport | null>(SB_SEO_AUDIT_KEY, null);
}

export async function getSeoActivityLogs(): Promise<SeoActivityEntry[]> {
  return await readSettingJson<SeoActivityEntry[]>(SB_SEO_ACTIVITY_KEY, []);
}

export async function appendSeoActivity(
  entry: Omit<SeoActivityEntry, 'id' | 'createdAt'>,
  sbToken?: string
): Promise<SeoActivityEntry> {
  const full: SeoActivityEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const existing = await getSeoActivityLogs();
  await writeSettingJson(SB_SEO_ACTIVITY_KEY, [full, ...existing].slice(0, 250), sbToken);
  return full;
}

export async function getDiscoveryQueue(): Promise<SeoDiscoveryQueueItem[]> {
  return await readSettingJson<SeoDiscoveryQueueItem[]>(SB_SEO_QUEUE_KEY, []);
}

export async function enqueueDiscoveryUrl(
  item: { url: string; contentType: string; title: string },
  sbToken?: string
): Promise<void> {
  const existing = await getDiscoveryQueue();
  const filtered = existing.filter((i) => i.url !== item.url);
  const next: SeoDiscoveryQueueItem = {
    url: item.url,
    contentType: item.contentType,
    title: item.title,
    status: 'queued',
    queuedAt: new Date().toISOString(),
  };
  await writeSettingJson(SB_SEO_QUEUE_KEY, [next, ...filtered].slice(0, 200), sbToken);
}

// ---------- OAuth Configuration & State Management ----------

export function getGoogleSeoOAuthEnv() {
  const clientId = (
    process.env['GOOGLE_CLIENT_ID'] ||
    process.env['YOUTUBE_OAUTH_CLIENT_ID'] ||
    ''
  ).trim();
  const clientSecret = (
    process.env['GOOGLE_CLIENT_SECRET'] ||
    process.env['YOUTUBE_OAUTH_CLIENT_SECRET'] ||
    ''
  ).trim();
  const appUrl = (process.env['APP_URL'] || SEO_SITE_URL).replace(/\/+$/, '');
  const redirectUri = (
    process.env['GOOGLE_REDIRECT_URI'] || `${appUrl}/auth/google-seo/callback`
  ).trim();
  return {
    clientId,
    clientSecret,
    redirectUri,
    configured: Boolean(clientId && clientSecret),
    encryptionPersistent: isPersistentEncryptionKeyConfigured(),
  };
}

function sha256Hex(v: string): string {
  return crypto.createHash('sha256').update(v, 'utf8').digest('hex');
}

export function createGoogleSeoAuthState(adminUid: string, adminEmail: string, redirectUri: string) {
  const now = Date.now();
  for (const [k, v] of pendingOAuthStates.entries()) {
    if (v.expiresAt <= now) pendingOAuthStates.delete(k);
  }
  while (pendingOAuthStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingOAuthStates.keys().next().value;
    if (!oldest) break;
    pendingOAuthStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingOAuthStates.set(state, {
    nonceHash: sha256Hex(nonce),
    adminUid,
    adminEmail,
    redirectUri,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeGoogleSeoAuthState(
  state: string | undefined,
  nonce: string | undefined
): PendingOAuthState | null {
  if (!state || !nonce) return null;
  const entry = pendingOAuthStates.get(state);
  if (!entry) return null;
  pendingOAuthStates.delete(state);
  if (entry.expiresAt <= Date.now()) return null;
  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(nonce), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return entry;
}

export function buildGoogleSeoAuthorizeUrl(state: string, redirectUri: string): string | null {
  const env = getGoogleSeoOAuthEnv();
  if (!env.clientId) return null;
  const params = new URLSearchParams({
    client_id: env.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: GOOGLE_SEO_SCOPES.join(' '),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleSeoCode(
  code: string,
  redirectUri: string,
  actor: { uid: string; email: string }
): Promise<{ ok: boolean; email?: string; error?: string }> {
  const env = getGoogleSeoOAuthEnv();
  if (!env.configured) {
    return { ok: false, error: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured on the server.' };
  }
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.clientId,
      client_secret: env.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!resp.ok || !data.access_token) {
    return { ok: false, error: data.error_description || data.error || 'Google token exchange failed.' };
  }

  let accountEmail = '';
  try {
    const infoResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${data.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (infoResp.ok) {
      const info = (await infoResp.json()) as { email?: string };
      accountEmail = String(info.email || '');
    }
  } catch {
    // Non-fatal
  }

  const prev = await getSeoOAuthRecord();
  const expiresAt = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
  const scopes = data.scope ? data.scope.split(/\s+/).filter(Boolean) : [...GOOGLE_SEO_SCOPES];
  await saveSeoOAuthRecord({
    connected: true,
    accountEmail: accountEmail || prev.accountEmail || '',
    encryptedAccessToken: encryptSecret(data.access_token),
    encryptedRefreshToken: data.refresh_token ? encryptSecret(data.refresh_token) : prev.encryptedRefreshToken,
    scopes,
    expiresAt,
    connectedAt: new Date().toISOString(),
    lastRefreshedAt: new Date().toISOString(),
    lastError: undefined,
    updatedAt: new Date().toISOString(),
  });
  await appendSeoActivity({
    category: 'oauth',
    action: 'Google Search Console OAuth Connected',
    status: 'ok',
    details: `Connected ${accountEmail || 'Google account'} with ${scopes.length} scope(s).`,
    actorId: actor.uid,
    actorEmail: actor.email,
  });
  return { ok: true, email: accountEmail };
}

export async function getValidGoogleSeoAccessToken(): Promise<{ ok: boolean; accessToken?: string; error?: string }> {
  const oauth = await getSeoOAuthRecord();
  if (!oauth.connected) {
    return { ok: false, error: 'Google account is not connected. Click Connect Google first.' };
  }
  const currentAccess = decryptSecret(oauth.encryptedAccessToken);
  const expiresMs = oauth.expiresAt ? new Date(oauth.expiresAt).getTime() : 0;
  if (currentAccess && expiresMs > Date.now() + 60_000) {
    return { ok: true, accessToken: currentAccess };
  }
  const refreshToken = decryptSecret(oauth.encryptedRefreshToken);
  const env = getGoogleSeoOAuthEnv();
  if (!refreshToken || !env.configured) {
    return {
      ok: false,
      error: 'Google OAuth token expired and cannot be refreshed automatically. Please reconnect Google.',
    };
  }
  try {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.clientId,
        client_secret: env.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      const msg = data.error_description || data.error || 'Google refresh token was revoked or expired.';
      await saveSeoOAuthRecord({ ...oauth, lastError: msg });
      return { ok: false, error: msg };
    }
    await saveSeoOAuthRecord({
      ...oauth,
      encryptedAccessToken: encryptSecret(data.access_token),
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString(),
      lastRefreshedAt: new Date().toISOString(),
      lastError: undefined,
    });
    return { ok: true, accessToken: data.access_token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to refresh Google OAuth token.' };
  }
}

export async function disconnectGoogleSeo(actor: { uid: string; email: string }, sbToken?: string): Promise<void> {
  const prev = await getSeoOAuthRecord();
  const accessToken = decryptSecret(prev.encryptedAccessToken);
  if (accessToken) {
    void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(6000),
    }).catch(() => {});
  }
  await saveSeoOAuthRecord({ connected: false, updatedAt: new Date().toISOString() }, sbToken);
  await appendSeoActivity(
    {
      category: 'oauth',
      action: 'Google Account Disconnected',
      status: 'ok',
      details: `Disconnected ${prev.accountEmail || 'Google account'} and revoked stored tokens.`,
      actorId: actor.uid,
      actorEmail: actor.email,
    },
    sbToken
  );
}

// ---------- Google Site Verification API ----------

export async function requestGoogleDnsTxtToken(actor: { uid: string; email: string }, sbToken?: string) {
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, error: tokenRes.error };
  }
  const cfg = await getSeoConfig();
  const resp = await fetch('https://www.googleapis.com/siteVerification/v1/token', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenRes.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      verificationMethod: 'DNS_TXT',
      site: { type: 'INET_DOMAIN', identifier: cfg.siteDomain },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await resp.json().catch(() => ({}))) as { token?: string; method?: string; error?: { message?: string } };
  if (!resp.ok || !data.token) {
    const errMsg = data.error?.message || `Site Verification API returned HTTP ${resp.status}.`;
    await appendSeoActivity({ category: 'verification', action: 'Request DNS_TXT Token Failed', status: 'error', details: errMsg, actorId: actor.uid, actorEmail: actor.email }, sbToken);
    return { ok: false, error: errMsg };
  }
  await saveSeoConfig({ verificationToken: data.token }, sbToken);
  await appendSeoActivity(
    {
      category: 'verification',
      action: 'Received Google DNS_TXT Token',
      status: 'ok',
      details: `Token retrieved for ${cfg.siteDomain}.`,
      actorId: actor.uid,
      actorEmail: actor.email,
    },
    sbToken
  );
  return { ok: true, token: data.token, method: data.method || 'DNS_TXT', domain: cfg.siteDomain };
}

export async function verifyGoogleDomainOwnership(actor: { uid: string; email: string }, sbToken?: string) {
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, error: tokenRes.error };
  }
  const cfg = await getSeoConfig();
  const resp = await fetch(
    'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=DNS_TXT',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRes.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        site: { type: 'INET_DOMAIN', identifier: cfg.siteDomain },
      }),
      signal: AbortSignal.timeout(20_000),
    }
  );
  const data = (await resp.json().catch(() => ({}))) as { id?: string; owners?: string[]; error?: { message?: string } };
  if (!resp.ok || !data.id) {
    const errMsg = data.error?.message || `Google ownership verification failed (HTTP ${resp.status}).`;
    await appendSeoActivity({ category: 'verification', action: 'Domain Verification Failed', status: 'error', details: errMsg, actorId: actor.uid, actorEmail: actor.email }, sbToken);
    return { ok: false, error: errMsg };
  }

  // Add domain property to Search Console
  let gscPropertyAdded = false;
  let gscNote = '';
  try {
    const propResp = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cfg.gscProperty)}`,
      {
        method: 'PUT',
        headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      }
    );
    gscPropertyAdded = propResp.ok || propResp.status === 204;
    if (!gscPropertyAdded) {
      gscNote = `Search Console property returned HTTP ${propResp.status}.`;
    }
  } catch (err) {
    gscNote = err instanceof Error ? err.message : 'Unable to add Search Console property.';
  }

  const nowIso = new Date().toISOString();
  await saveSeoConfig({ siteVerified: true, verifiedAt: nowIso }, sbToken);
  await appendSeoActivity(
    {
      category: 'verification',
      action: 'Domain Verified via Google Site Verification API',
      status: 'ok',
      details: `${cfg.siteDomain} verified (${data.id}). GSC property ${cfg.gscProperty}: ${gscPropertyAdded ? 'added/confirmed' : gscNote}.`,
      actorId: actor.uid,
      actorEmail: actor.email,
    },
    sbToken
  );
  return { ok: true, verified: true, verificationId: data.id, owners: data.owners || [], gscPropertyAdded, gscNote, verifiedAt: nowIso };
}

export async function lookupPublicDnsTxt(domain = SEO_DOMAIN, expectedToken?: string) {
  try {
    const rows = await dns.resolveTxt(domain);
    const flattened = rows.map((parts) => parts.join('')).filter(Boolean);
    const matched = expectedToken ? flattened.some((r) => r.trim() === expectedToken.trim()) : false;
    await saveSeoConfig({
      lastDnsCheckAt: new Date().toISOString(),
      lastDnsPropagationOk: expectedToken ? matched : flattened.some((r) => r.startsWith('google-site-verification=')),
      lastDnsRecordsFound: flattened.slice(0, 20),
    });
    return { ok: true, records: flattened, matched };
  } catch (err) {
    return { ok: false, records: [] as string[], matched: false, error: err instanceof Error ? err.message : 'DNS lookup failed.' };
  }
}

// ---------- Vercel DNS API ----------

export async function getEffectiveVercelConfig() {
  const cfg = await getSeoConfig();
  const envToken = (process.env['VERCEL_ACCESS_TOKEN'] || '').trim();
  const storedToken = decryptSecret(cfg.encryptedVercelToken) || '';
  const token = envToken || storedToken;
  const teamId = (process.env['VERCEL_TEAM_ID'] || cfg.vercelTeamId || '').trim();
  const projectId = (process.env['VERCEL_PROJECT_ID'] || cfg.vercelProjectId || '').trim();
  return {
    token,
    tokenSource: envToken ? 'env' : storedToken ? 'stored' : 'none',
    tokenMasked: maskSecretTail(token),
    teamId,
    projectId,
    configured: Boolean(token),
    domain: cfg.siteDomain || SEO_DOMAIN,
  };
}

function vercelUrl(pathWithQuery: string, teamId: string): string {
  const sep = pathWithQuery.includes('?') ? '&' : '?';
  return teamId
    ? `https://api.vercel.com${pathWithQuery}${sep}teamId=${encodeURIComponent(teamId)}`
    : `https://api.vercel.com${pathWithQuery}`;
}

export interface VercelDnsRecord {
  id: string;
  slug?: string;
  name: string;
  type: string;
  value: string;
  ttl?: number;
  created?: number;
}

export async function listVercelDnsRecords() {
  const v = await getEffectiveVercelConfig();
  if (!v.configured) {
    return { ok: false, records: [] as VercelDnsRecord[], error: 'VERCEL_ACCESS_TOKEN is not configured.' };
  }
  try {
    const resp = await fetch(vercelUrl(`/v4/domains/${encodeURIComponent(v.domain)}/records?limit=100`, v.teamId), {
      headers: { Authorization: `Bearer ${v.token}` },
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await resp.json().catch(() => ({}))) as { records?: VercelDnsRecord[]; error?: { message?: string; code?: string } };
    if (!resp.ok) {
      const msg = data.error?.message || `Vercel DNS API returned HTTP ${resp.status}.`;
      return {
        ok: false,
        status: resp.status,
        records: [] as VercelDnsRecord[],
        error: msg,
        manualInstructions:
          resp.status === 403 || resp.status === 404
            ? `Your Vercel token cannot manage DNS for ${v.domain}. Either grant full DNS scope / verify ${v.domain} uses Vercel nameservers, or add the TXT record manually at your DNS provider (Host: @, Type: TXT).`
            : undefined,
      };
    }
    return { ok: true, records: Array.isArray(data.records) ? data.records : [] };
  } catch (err) {
    return { ok: false, records: [] as VercelDnsRecord[], error: err instanceof Error ? err.message : 'Unable to reach Vercel API.' };
  }
}

export async function testVercelConnection(actor?: { uid: string; email: string }, sbToken?: string) {
  const res = await listVercelDnsRecords();
  const nowIso = new Date().toISOString();
  await saveSeoConfig(
    {
      vercelConnected: res.ok,
      vercelLastTestAt: nowIso,
      vercelLastTestError: res.ok ? undefined : res.error,
    },
    sbToken
  );
  if (actor) {
    await appendSeoActivity(
      {
        category: 'vercel',
        action: 'Vercel DNS Connection Test',
        status: res.ok ? 'ok' : 'error',
        details: res.ok ? `Connected. Found ${res.records.length} existing DNS record(s).` : res.error || 'Failed',
        actorId: actor.uid,
        actorEmail: actor.email,
      },
      sbToken
    );
  }
  return res;
}

export async function createVercelGoogleTxtRecord(
  txtValue: string,
  adminConfirmed: boolean,
  actor: { uid: string; email: string },
  sbToken?: string
) {
  if (!adminConfirmed) {
    return { ok: false, error: 'Explicit administrator confirmation is required before creating a DNS record.' };
  }
  const cleanVal = String(txtValue || '').trim();
  if (!cleanVal.startsWith('google-site-verification=')) {
    return { ok: false, error: 'Only legitimate Google Site Verification TXT tokens returned by Google can be created.' };
  }
  const v = await getEffectiveVercelConfig();
  if (!v.configured) {
    return { ok: false, error: 'VERCEL_ACCESS_TOKEN is not configured.' };
  }

  // Always inspect existing records first to prevent duplicates and preserve all existing records
  const existing = await listVercelDnsRecords();
  if (!existing.ok) {
    await appendSeoDnsLog(
      {
        domain: v.domain,
        recordType: 'TXT',
        recordName: '@',
        recordValue: cleanVal,
        action: 'error',
        status: 'failed',
        errorMessage: existing.error,
        adminUserId: actor.uid,
        adminEmail: actor.email,
      },
      sbToken
    );
    return existing;
  }

  const dup = existing.records.find(
    (r) => r.type.toUpperCase() === 'TXT' && (r.name === '' || r.name === '@') && String(r.value).trim() === cleanVal
  );
  if (dup) {
    await appendSeoDnsLog(
      {
        domain: v.domain,
        recordType: 'TXT',
        recordName: '@',
        recordValue: cleanVal,
        action: 'duplicate_skipped',
        status: 'ok',
        vercelRecordId: dup.id,
        adminUserId: actor.uid,
        adminEmail: actor.email,
      },
      sbToken
    );
    return { ok: true, duplicate: true, record: dup, message: 'Matching Google TXT verification record already exists on Vercel DNS.' };
  }

  const resp = await fetch(vercelUrl(`/v2/domains/${encodeURIComponent(v.domain)}/records`, v.teamId), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${v.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: '',
      type: 'TXT',
      value: cleanVal,
      ttl: 60,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await resp.json().catch(() => ({}))) as { uid?: string; id?: string; error?: { message?: string } };
  if (!resp.ok) {
    const errMsg = data.error?.message || `Vercel record creation failed (HTTP ${resp.status}).`;
    await appendSeoDnsLog(
      {
        domain: v.domain,
        recordType: 'TXT',
        recordName: '@',
        recordValue: cleanVal,
        action: 'error',
        status: 'failed',
        errorMessage: errMsg,
        adminUserId: actor.uid,
        adminEmail: actor.email,
      },
      sbToken
    );
    return {
      ok: false,
      error: errMsg,
      manualInstructions: `Add a TXT record manually at your DNS provider for ${v.domain}: Host = @, Value = ${cleanVal}, TTL = 60 (or Automatic).`,
    };
  }

  const recId = data.uid || data.id || '';
  await appendSeoDnsLog(
    {
      domain: v.domain,
      recordType: 'TXT',
      recordName: '@',
      recordValue: cleanVal,
      action: 'create',
      status: 'ok',
      vercelRecordId: recId,
      adminUserId: actor.uid,
      adminEmail: actor.email,
    },
    sbToken
  );
  await appendSeoActivity(
    {
      category: 'dns',
      action: 'Created Google TXT Verification Record on Vercel DNS',
      status: 'ok',
      details: `Added TXT record on ${v.domain} (Vercel record id: ${recId || 'created'}). Existing DNS records preserved.`,
      actorId: actor.uid,
      actorEmail: actor.email,
    },
    sbToken
  );
  return { ok: true, duplicate: false, recordId: recId, message: 'Google TXT record created on Vercel DNS. Allow 1–5 minutes for propagation, then run DNS Check & Verify.' };
}

// ---------- Search Console: Sitemaps, Search Analytics, URL Inspection ----------

export async function submitSitemapToGoogle(
  sitemapUrl = `${SEO_SITE_URL}/sitemap.xml`,
  actor?: { uid: string; email: string },
  options?: { bypassThrottle?: boolean; sbToken?: string }
) {
  const cfg = await getSeoConfig();
  if (!options?.bypassThrottle && cfg.lastSitemapSubmittedAt) {
    const elapsed = Date.now() - new Date(cfg.lastSitemapSubmittedAt).getTime();
    if (elapsed < RESUBMIT_THROTTLE_MS) {
      return { ok: true, throttled: true, message: 'Sitemap was submitted recently; throttled to protect Google API quota.' };
    }
  }
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, error: tokenRes.error };
  }
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cfg.gscProperty)}/sitemaps/${encodeURIComponent(sitemapUrl)}`;
  const resp = await fetch(endpoint, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
    signal: AbortSignal.timeout(15_000),
  });
  const ok = resp.ok || resp.status === 204;
  const errBody = ok ? '' : await resp.text().catch(() => '');
  const nowIso = new Date().toISOString();
  await saveSeoConfig(
    {
      ...(ok ? { lastSitemapSubmittedAt: nowIso } : {}),
      lastSitemapStatus: ok ? 'submitted' : `error_http_${resp.status}`,
    },
    options?.sbToken
  );
  await appendSeoSitemapLog(
    {
      sitemapUrl,
      action: cfg.lastSitemapSubmittedAt ? 'resubmit' : 'submit',
      status: ok ? 'ok' : 'failed',
      urlCount: 0,
      details: ok ? 'Submitted to Google Search Console (submission does not guarantee immediate indexing).' : `HTTP ${resp.status}: ${errBody.slice(0, 200)}`,
      actor: actor?.email || 'system',
    },
    options?.sbToken
  );
  if (!ok) {
    return { ok: false, error: `Google Search Console rejected sitemap (HTTP ${resp.status}): ${errBody.slice(0, 200)}` };
  }
  return { ok: true, submittedAt: nowIso, sitemapUrl, message: 'Sitemap submitted to Google Search Console. Google will crawl and process it on its own schedule.' };
}

export async function listGoogleSitemaps() {
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, sitemaps: [] as unknown[], error: tokenRes.error };
  }
  const cfg = await getSeoConfig();
  const resp = await fetch(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cfg.gscProperty)}/sitemaps`,
    {
      headers: { Authorization: `Bearer ${tokenRes.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    }
  );
  const data = (await resp.json().catch(() => ({}))) as { sitemap?: unknown[]; error?: { message?: string } };
  if (!resp.ok) {
    return { ok: false, sitemaps: [] as unknown[], error: data.error?.message || `HTTP ${resp.status}` };
  }
  return { ok: true, sitemaps: Array.isArray(data.sitemap) ? data.sitemap : [] };
}

export async function querySearchAnalytics(params: {
  startDate: string;
  endDate: string;
  country?: string;
  dimensions?: string[];
  rowLimit?: number;
}) {
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, available: false, error: tokenRes.error };
  }
  const cfg = await getSeoConfig();
  const body: Record<string, unknown> = {
    startDate: params.startDate,
    endDate: params.endDate,
    dimensions: params.dimensions || ['date'],
    rowLimit: Math.min(Math.max(Number(params.rowLimit || 50), 1), 1000),
  };
  if (params.country && params.country.trim()) {
    body.dimensionFilterGroups = [
      {
        filters: [
          {
            dimension: 'country',
            operator: 'equals',
            expression: params.country.trim().toLowerCase(),
          },
        ],
      },
    ];
  }
  const resp = await fetch(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cfg.gscProperty)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRes.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }
  );
  const data = (await resp.json().catch(() => ({}))) as { rows?: Array<{ keys: string[]; clicks: number; impressions: number; ctr: number; position: number }>; error?: { message?: string } };
  if (!resp.ok) {
    return { ok: false, available: false, error: data.error?.message || `Search Analytics HTTP ${resp.status}` };
  }
  return { ok: true, available: true, rows: Array.isArray(data.rows) ? data.rows : [] };
}

export async function inspectGoogleUrl(
  inspectionUrl: string,
  contentType = 'page',
  actor?: { uid: string; email: string },
  sbToken?: string
): Promise<{ ok: boolean; result?: SeoUrlInspectionEntry; error?: string }> {
  const tokenRes = await getValidGoogleSeoAccessToken();
  if (!tokenRes.ok || !tokenRes.accessToken) {
    return { ok: false, error: tokenRes.error };
  }
  const cfg = await getSeoConfig();
  const resp = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenRes.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      inspectionUrl,
      siteUrl: cfg.gscProperty,
      languageCode: 'en-US',
    }),
    signal: AbortSignal.timeout(25_000),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    inspectionResult?: {
      indexStatusResult?: {
        verdict?: string;
        coverageState?: string;
        googleCanonical?: string;
        userCanonical?: string;
        lastCrawlTime?: string;
        robotsTxtState?: string;
        pageFetchState?: string;
        indexingState?: string;
      };
    };
    error?: { message?: string };
  };
  if (!resp.ok) {
    const errMsg = data.error?.message || `URL Inspection API HTTP ${resp.status}`;
    const entry: SeoUrlInspectionEntry = {
      url: inspectionUrl,
      contentType,
      verdict: 'ERROR',
      coverageState: 'Inspection failed',
      inspectedAt: new Date().toISOString(),
      error: errMsg,
    };
    await saveSeoInspection(entry, sbToken);
    return { ok: false, result: entry, error: errMsg };
  }
  const st = data.inspectionResult?.indexStatusResult || {};
  const entry: SeoUrlInspectionEntry = {
    url: inspectionUrl,
    contentType,
    verdict: st.verdict || 'VERDICT_UNSPECIFIED',
    coverageState: st.coverageState || 'Unknown',
    googleCanonical: st.googleCanonical,
    userCanonical: st.userCanonical,
    lastCrawlTime: st.lastCrawlTime,
    robotsTxtState: st.robotsTxtState,
    pageFetchState: st.pageFetchState,
    indexingState: st.indexingState,
    inspectedAt: new Date().toISOString(),
  };
  await saveSeoInspection(entry, sbToken);
  if (actor) {
    await appendSeoActivity(
      {
        category: 'indexing',
        action: `Inspected URL: ${entry.verdict}`,
        status: entry.verdict === 'PASS' ? 'ok' : 'warning',
        details: `${inspectionUrl} — ${entry.coverageState}`,
        actorId: actor.uid,
        actorEmail: actor.email,
      },
      sbToken
    );
  }
  return { ok: true, result: entry };
}

// ---------- Dynamic Sitemaps & Robots.txt (Real Published DB Records) ----------

function xmlEscape(v: string): string {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(raw: unknown): string {
  if (!raw) return new Date().toISOString();
  if (typeof raw === 'string' && !Number.isNaN(Date.parse(raw))) return new Date(raw).toISOString();
  if (typeof raw === 'number' && Number.isFinite(raw)) return new Date(raw).toISOString();
  return new Date().toISOString();
}

function buildUrlSetXml(items: Array<{ loc: string; lastmod?: string; changefreq?: string; priority?: string }>): string {
  const safeItems = items.slice(0, 50_000);
  const body = safeItems
    .map(
      (i) =>
        `  <url>\n    <loc>${xmlEscape(i.loc)}</loc>\n${i.lastmod ? `    <lastmod>${xmlEscape(i.lastmod)}</lastmod>\n` : ''}${i.changefreq ? `    <changefreq>${xmlEscape(i.changefreq)}</changefreq>\n` : ''}${i.priority ? `    <priority>${xmlEscape(i.priority)}</priority>\n` : ''}  </url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`;
}

function buildSitemapIndexXml(locs: Array<{ loc: string; lastmod: string }>): string {
  const body = locs
    .map((l) => `  <sitemap>\n    <loc>${xmlEscape(l.loc)}</loc>\n    <lastmod>${xmlEscape(l.lastmod)}</lastmod>\n  </sitemap>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>`;
}

export function invalidateSitemapCache(): void {
  gStore.__zedvevoSitemapCache = undefined;
}

export async function generateAllSitemaps(forceRefresh = false): Promise<{ files: Record<string, string>; counts: Record<string, number>; builtAt: string }> {
  const cached = gStore.__zedvevoSitemapCache;
  if (!forceRefresh && cached && Date.now() - cached.builtAt < SITEMAP_CACHE_TTL_MS) {
    return { files: cached.files, counts: cached.counts, builtAt: new Date(cached.builtAt).toISOString() };
  }

  const [tracks, artists, videos, albums, podcasts, episodes, posts, awards] = await Promise.all([
    listSupabaseRows('music_tracks', 5000).catch(() => []),
    listSupabaseRows('artist_profiles', 3000).catch(() => []),
    listSupabaseRows('videos', 5000).catch(() => []),
    listSupabaseRows('albums', 2000).catch(() => []),
    listSupabaseRows('podcasts', 1000).catch(() => []),
    listSupabaseRows('podcast_episodes', 3000).catch(() => []),
    listSupabaseRows('feed_posts', 3000).catch(() => []),
    listSupabaseRows('awards_campaigns', 200).catch(() => []),
  ]);

  const nowIso = new Date().toISOString();
  const base = SEO_SITE_URL;

  const songUrls = tracks
    .filter((t) => t && t.isPublished !== false && (t.slug || t.id))
    .map((t) => ({
      loc: `${base}/song/${encodeURIComponent(String(t.slug || t.id))}`,
      lastmod: toIsoDate(t.updatedAt || t.releaseDate || t.createdAt),
      changefreq: 'weekly',
      priority: '0.8',
    }));

  const artistUrls = artists
    .filter((a) => a && a.isPrivate !== true && (a.slug || a.uid || a.id))
    .map((a) => ({
      loc: `${base}/artist/${encodeURIComponent(String(a.slug || a.uid || a.id))}`,
      lastmod: toIsoDate(a.updatedAt || a.createdAt),
      changefreq: 'weekly',
      priority: '0.7',
    }));

  const videoUrls = videos
    .filter((v) => v && v.isPublished !== false && (v.slug || v.id || v.youtubeId))
    .map((v) => ({
      loc: `${base}/video/${encodeURIComponent(String(v.slug || v.id || v.youtubeId))}`,
      lastmod: toIsoDate(v.updatedAt || v.createdAt),
      changefreq: 'weekly',
      priority: '0.8',
    }));

  const albumUrls = albums
    .filter((a) => a && a.isPublished !== false && (a.slug || a.id))
    .map((a) => ({
      loc: `${base}/album/${encodeURIComponent(String(a.slug || a.id))}`,
      lastmod: toIsoDate(a.updatedAt || a.releaseDate || a.createdAt),
      changefreq: 'weekly',
      priority: '0.8',
    }));

  const podcastUrls = [
    ...podcasts
      .filter((p) => p && p.isPublished !== false && (p.slug || p.id))
      .map((p) => ({
        loc: `${base}/podcast/${encodeURIComponent(String(p.slug || p.id))}`,
        lastmod: toIsoDate(p.updatedAt || p.createdAt),
        changefreq: 'weekly',
        priority: '0.7',
      })),
    ...episodes
      .filter((e) => e && e.isPublished !== false && (e.slug || e.id))
      .map((e) => ({
        loc: `${base}/episode/${encodeURIComponent(String(e.slug || e.id))}`,
        lastmod: toIsoDate(e.updatedAt || e.createdAt),
        changefreq: 'weekly',
        priority: '0.6',
      })),
  ];

  const publicPosts = posts.filter((p) => p && p.isPublished !== false && p.isPrivate !== true && (p.slug || p.id));
  const articleUrls = publicPosts
    .filter((p) => String(p.content || p.caption || '').length >= 250 || p.type === 'article')
    .map((p) => ({
      loc: `${base}/post/${encodeURIComponent(String(p.slug || p.id))}`,
      lastmod: toIsoDate(p.updatedAt || p.createdAt),
      changefreq: 'monthly',
      priority: '0.6',
    }));

  const postUrls = publicPosts.map((p) => ({
    loc: `${base}/post/${encodeURIComponent(String(p.slug || p.id))}`,
    lastmod: toIsoDate(p.updatedAt || p.createdAt),
    changefreq: 'monthly',
    priority: '0.5',
  }));

  const awardUrls = awards
    .filter((a) => a && a.isActive !== false && a.isPublic !== false && (a.slug || a.id))
    .map((a) => ({
      loc: `${base}/awards/${encodeURIComponent(String(a.slug || a.id))}`,
      lastmod: toIsoDate(a.updatedAt || a.createdAt),
      changefreq: 'daily',
      priority: '0.7',
    }));

  const staticCoreUrls = [
    { loc: `${base}/`, lastmod: nowIso, changefreq: 'daily', priority: '1.0' },
    { loc: `${base}/music`, lastmod: nowIso, changefreq: 'daily', priority: '0.9' },
    { loc: `${base}/videos`, lastmod: nowIso, changefreq: 'daily', priority: '0.9' },
    { loc: `${base}/podcasts`, lastmod: nowIso, changefreq: 'weekly', priority: '0.8' },
    { loc: `${base}/artists`, lastmod: nowIso, changefreq: 'daily', priority: '0.8' },
    { loc: `${base}/feed`, lastmod: nowIso, changefreq: 'daily', priority: '0.7' },
    { loc: `${base}/contribute`, lastmod: nowIso, changefreq: 'monthly', priority: '0.5' },
  ];
  if (awardUrls.length > 0) {
    staticCoreUrls.push({ loc: `${base}/awards`, lastmod: nowIso, changefreq: 'daily', priority: '0.8' });
  }

  const files: Record<string, string> = {
    'songs.xml': buildUrlSetXml(songUrls),
    'artists.xml': buildUrlSetXml(artistUrls),
    'videos.xml': buildUrlSetXml(videoUrls),
    'albums.xml': buildUrlSetXml(albumUrls),
    'podcasts.xml': buildUrlSetXml(podcastUrls),
    'articles.xml': buildUrlSetXml(articleUrls),
    'public-posts.xml': buildUrlSetXml(postUrls),
  };
  if (awardUrls.length > 0) {
    files['awards.xml'] = buildUrlSetXml(awardUrls);
  }

  const indexEntries: Array<{ loc: string; lastmod: string }> = [
    { loc: `${base}/sitemaps/songs.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/artists.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/videos.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/albums.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/podcasts.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/articles.xml`, lastmod: nowIso },
    { loc: `${base}/sitemaps/public-posts.xml`, lastmod: nowIso },
  ];
  if (awardUrls.length > 0) {
    indexEntries.push({ loc: `${base}/sitemaps/awards.xml`, lastmod: nowIso });
  }

  files['sitemap-index.xml'] = buildSitemapIndexXml(indexEntries);
  files['sitemap.xml'] = buildUrlSetXml([
    ...staticCoreUrls,
    ...songUrls,
    ...albumUrls,
    ...artistUrls,
    ...videoUrls,
    ...podcastUrls,
    ...awardUrls,
  ]);

  const counts: Record<string, number> = {
    core: staticCoreUrls.length,
    songs: songUrls.length,
    artists: artistUrls.length,
    videos: videoUrls.length,
    albums: albumUrls.length,
    podcasts: podcastUrls.length,
    articles: articleUrls.length,
    posts: postUrls.length,
    awards: awardUrls.length,
    total:
      staticCoreUrls.length +
      songUrls.length +
      artistUrls.length +
      videoUrls.length +
      albumUrls.length +
      podcastUrls.length +
      postUrls.length +
      awardUrls.length,
  };

  gStore.__zedvevoSitemapCache = { builtAt: Date.now(), files, counts };
  return { files, counts, builtAt: nowIso };
}

export function buildRobotsTxt(): string {
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /music',
    'Allow: /videos',
    'Allow: /podcasts',
    'Allow: /artists',
    'Allow: /awards',
    'Allow: /song/',
    'Allow: /album/',
    'Allow: /video/',
    'Allow: /artist/',
    'Allow: /podcast/',
    'Allow: /episode/',
    'Allow: /post/',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /studio',
    'Disallow: /upload',
    'Disallow: /profile',
    'Disallow: /library',
    '',
    `Sitemap: ${SEO_SITE_URL}/sitemap.xml`,
    `Sitemap: ${SEO_SITE_URL}/sitemap-index.xml`,
    '',
  ].join('\n');
}

// ---------- Automated Real SEO Audit ----------

export async function runRealSeoAudit(actor?: { uid: string; email: string }, sbToken?: string): Promise<SeoAuditReport> {
  const [tracks, artists, videos, albums, podcasts] = await Promise.all([
    listSupabaseRows('music_tracks', 500).catch(() => []),
    listSupabaseRows('artist_profiles', 300).catch(() => []),
    listSupabaseRows('videos', 500).catch(() => []),
    listSupabaseRows('albums', 300).catch(() => []),
    listSupabaseRows('podcasts', 200).catch(() => []),
  ]);

  const issues: SeoAuditIssue[] = [];
  const seenTitles = new Map<string, string>();
  const seenDescriptions = new Map<string, string>();
  let checked = 0;

  const inspectItem = (
    kind: string,
    id: string,
    title: string,
    desc: string,
    imageUrl: string,
    urlPath: string,
    extra?: { hasArtist?: boolean }
  ) => {
    checked += 1;
    const fullUrl = `${SEO_SITE_URL}${urlPath}`;
    const cleanTitle = (title || '').trim();
    const cleanDesc = (desc || '').trim();

    if (!cleanTitle) {
      issues.push({
        id: `${kind}-title-missing-${id}`,
        severity: 'critical',
        category: 'Titles',
        title: `Missing title on ${kind}`,
        url: fullUrl,
        detail: `${kind} record "${id}" has no title.`,
        recommendation: 'Add a clear, descriptive title including the artist name.',
      });
    } else {
      const prevUrl = seenTitles.get(cleanTitle.toLowerCase());
      if (prevUrl && prevUrl !== fullUrl) {
        issues.push({
          id: `${kind}-title-dup-${id}`,
          severity: 'warning',
          category: 'Duplicate Content',
          title: `Duplicate title: "${cleanTitle.slice(0, 60)}"`,
          url: fullUrl,
          detail: `Same title is also used on ${prevUrl}.`,
          recommendation: 'Make each title unique (for example include version, year, or release type).',
        });
      } else {
        seenTitles.set(cleanTitle.toLowerCase(), fullUrl);
      }
    }

    if (!cleanDesc || cleanDesc.length < 30) {
      issues.push({
        id: `${kind}-desc-${id}`,
        severity: 'warning',
        category: 'Meta Descriptions',
        title: `Short or missing description on ${cleanTitle || id}`,
        url: fullUrl,
        detail: cleanDesc ? `Only ${cleanDesc.length} chars.` : 'No description provided.',
        recommendation: 'Write a 120–160 character summary for stronger Google click-through rate.',
      });
    } else {
      const prevD = seenDescriptions.get(cleanDesc.toLowerCase());
      if (prevD && prevD !== fullUrl) {
        issues.push({
          id: `${kind}-desc-dup-${id}`,
          severity: 'info',
          category: 'Duplicate Content',
          title: `Duplicate description on ${cleanTitle || id}`,
          url: fullUrl,
          detail: `Matches description on ${prevD}.`,
          recommendation: 'Customize descriptions with genre, featured artists, or release story.',
        });
      } else {
        seenDescriptions.set(cleanDesc.toLowerCase(), fullUrl);
      }
    }

    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
      issues.push({
        id: `${kind}-img-${id}`,
        severity: 'warning',
        category: 'Artwork & Media',
        title: `Missing or relative artwork URL on ${cleanTitle || id}`,
        url: fullUrl,
        detail: imageUrl ? `Image URL "${imageUrl}" is not an absolute HTTPS URL.` : 'No cover artwork attached.',
        recommendation: 'Upload high-resolution HTTPS cover art (1000×1000+ for songs/albums, 1280×720+ for videos).',
      });
    }

    if (extra?.hasArtist === false) {
      issues.push({
        id: `${kind}-link-${id}`,
        severity: 'info',
        category: 'Internal Links',
        title: `Missing artist link on ${cleanTitle || id}`,
        url: fullUrl,
        detail: 'Record is not linked to an artist profile ID.',
        recommendation: 'Link the release to an artist profile to improve internal linking and structured data.',
      });
    }
  };

  for (const t of tracks.filter((x) => x && x.isPublished !== false)) {
    inspectItem('song', String(t.id), String(t.title || ''), String(t.seoDescription || t.description || ''), String(t.coverUrl || ''), `/song/${encodeURIComponent(String(t.slug || t.id))}`, { hasArtist: Boolean(t.artistId) });
  }
  for (const a of albums.filter((x) => x && x.isPublished !== false)) {
    inspectItem('album', String(a.id), String(a.title || ''), String(a.seoDescription || a.description || ''), String(a.coverUrl || ''), `/album/${encodeURIComponent(String(a.slug || a.id))}`, { hasArtist: Boolean(a.artistId) });
  }
  for (const v of videos.filter((x) => x && x.isPublished !== false)) {
    inspectItem('video', String(v.id), String(v.title || ''), String(v.description || ''), String(v.thumbnailUrl || ''), `/video/${encodeURIComponent(String(v.slug || v.id))}`, { hasArtist: Boolean(v.artistId || v.creatorId) });
  }
  for (const p of artists.filter((x) => x && x.isPrivate !== true)) {
    inspectItem('artist', String(p.uid || p.id), String(p.displayName || ''), String(p.bio || ''), String(p.avatarUrl || ''), `/artist/${encodeURIComponent(String(p.slug || p.uid || p.id))}`);
  }
  for (const pod of podcasts.filter((x) => x && x.isPublished !== false)) {
    inspectItem('podcast', String(pod.id), String(pod.title || ''), String(pod.description || ''), String(pod.coverUrl || ''), `/podcast/${encodeURIComponent(String(pod.slug || pod.id))}`);
  }

  // Check SEO configuration health
  const cfg = await getSeoConfig();
  const oauth = await getSeoOAuthRecord();
  const vercel = await getEffectiveVercelConfig();
  if (!oauth.connected) {
    issues.push({
      id: 'cfg-google-oauth',
      severity: 'critical',
      category: 'Google Integration',
      title: 'Google Search Console not connected',
      detail: 'Connect Google OAuth in SEO Center > Google Connection to enable automatic verification, sitemap submission, URL inspection, and analytics.',
      recommendation: 'Configure GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET and click Connect Google.',
    });
  }
  if (!cfg.siteVerified) {
    issues.push({
      id: 'cfg-domain-verify',
      severity: 'critical',
      category: 'Domain Verification',
      title: `${cfg.siteDomain} not yet verified with Google`,
      detail: 'Google Site Verification API has not confirmed DNS_TXT ownership yet.',
      recommendation: 'Run Domain Verification after connecting Google and Vercel DNS.',
    });
  }
  if (!vercel.configured) {
    issues.push({
      id: 'cfg-vercel',
      severity: 'info',
      category: 'Vercel DNS',
      title: 'Vercel DNS token not connected',
      detail: 'Automatic TXT record creation requires VERCEL_ACCESS_TOKEN.',
      recommendation: 'Add your Vercel token in Vercel Connection or create the TXT record manually at your DNS provider.',
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;
  const penalty = Math.min(95, criticalCount * 15 + warningCount * 4 + infoCount * 1);
  const score = Math.max(5, 100 - penalty);

  const report: SeoAuditReport = {
    id: crypto.randomUUID(),
    score,
    totalUrlsChecked: checked,
    totalIssues: issues.length,
    criticalCount,
    warningCount,
    infoCount,
    issues: issues.slice(0, 200),
    createdBy: actor?.email || actor?.uid || 'system',
    createdAt: new Date().toISOString(),
  };

  await writeSettingJson(SB_SEO_AUDIT_KEY, report, sbToken);
  await appendSeoActivity(
    {
      category: 'audit',
      action: `SEO Audit Completed (Score: ${score}/100)`,
      status: criticalCount > 0 ? 'warning' : 'ok',
      details: `Checked ${checked} public records — ${criticalCount} critical, ${warningCount} warnings, ${infoCount} info.`,
      actorId: actor?.uid,
      actorEmail: actor?.email,
    },
    sbToken
  );
  return report;
}

// ---------- Non-blocking Async Content Discovery ----------

export function notifySeoContentPublished(item: {
  type: 'song' | 'album' | 'video' | 'artist' | 'podcast' | 'episode' | 'post';
  id: string;
  slug?: string;
  title: string;
}): void {
  invalidateSitemapCache();
  void (async () => {
    try {
      const cfg = await getSeoConfig();
      if (!cfg.autoDiscoveryEnabled) return;
      const slugOrId = encodeURIComponent(item.slug || item.id);
      const url = `${SEO_SITE_URL}/${item.type}/${slugOrId}`;
      await enqueueDiscoveryUrl({ url, contentType: item.type, title: item.title });
      await appendSeoSitemapLog({
        sitemapUrl: `${SEO_SITE_URL}/sitemap.xml`,
        action: 'cache_invalidated',
        status: 'ok',
        urlCount: 0,
        details: `New ${item.type} published: "${item.title}" (${url})`,
        actor: 'auto-discovery',
      });
      await appendSeoActivity({
        category: 'discovery',
        action: `Queued new ${item.type} for SEO`,
        status: 'ok',
        details: `${item.title} — ${url}`,
      });
      if (cfg.autoSitemapResubmit && cfg.siteVerified) {
        await submitSitemapToGoogle(`${SEO_SITE_URL}/sitemap.xml`);
      }
    } catch {
      // SEO processing must never interrupt uploads or payments
    }
  })();
}
