import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import supabaseConfigFile from '../../supabase-applet-config.json';

export const SUPABASE_TABLES = [
  'public_profiles',
  'artist_profiles',
  'music_tracks',
  'albums',
  'playlists',
  'podcasts',
  'podcast_episodes',
  'weekly_top_songs',
  'advertisements',
  'advertising_campaigns',
  'videos',
  'feed_posts',
  'hero_banners',
  'awards_campaigns',
  'award_categories',
  'award_nominees',
  'app_settings',
] as const;

export type SupabaseTableName = (typeof SUPABASE_TABLES)[number];

export interface SupabaseConfigInfo {
  url: string;
  publishableKey: string;
  realtimeEnabled: boolean;
  configured: boolean;
}

function cleanClientKey(raw: string): string {
  let cleaned = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  cleaned = cleaned.replace(/^[A-Z0-9_]+=/, '').trim().replace(/^['"]|['"]$/g, '').trim();
  cleaned = cleaned.replace(/^Bearer\s+/i, '').trim();
  return cleaned.replace(/https?:\/\/\S+$/i, '').trim();
}

export function getSupabaseConfig(): SupabaseConfigInfo {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_SUPABASE_URL || '').trim()
      : '';
  const envKey =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
      : '';
  const fileUrl = String((supabaseConfigFile as { url?: string })?.url || '').trim();
  const fileKey = String((supabaseConfigFile as { publishableKey?: string })?.publishableKey || '').trim();
  const url = (envUrl || fileUrl).replace(/\/+$/, '');
  const publishableKey = cleanClientKey(envKey || fileKey);
  const realtimeEnabled = (supabaseConfigFile as { realtimeEnabled?: boolean })?.realtimeEnabled !== false;
  return {
    url,
    publishableKey,
    realtimeEnabled,
    configured: Boolean(url && publishableKey),
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;
  try {
    cachedClient = createClient(cfg.url, cfg.publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: safeSupabaseRestFetch,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    return cachedClient;
  } catch (err) {
    console.warn('[supabase] Failed to initialize client:', err);
    return null;
  }
}

export interface SupabaseCatalogRow {
  id: string;
  payload: Record<string, unknown> | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export type SupabaseCatalogSnapshot = Partial<Record<SupabaseTableName, Record<string, unknown>[]>>;

export async function fetchSupabaseTableRows(
  table: SupabaseTableName,
  limitCount = 1000
): Promise<Record<string, unknown>[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client.from(table).select('id, payload, updated_at').limit(limitCount);
  if (error || !Array.isArray(data)) return [];
  return data
    .map((row: SupabaseCatalogRow) => {
      if (row.payload && typeof row.payload === 'object') {
        const merged = { ...row.payload };
        if (!merged.id && row.id) merged.id = row.id;
        const rowId = String(merged.id || row.id || '').trim();
        if (
          table === 'app_settings' &&
          (rowId.startsWith('server_config_') ||
            rowId === 'award_vote_txs' ||
            rowId === 'lipila_upload_txs' ||
            rowId.startsWith('award_tx_'))
        ) {
          return null;
        }
        return merged;
      }
      return null;
    })
    .filter((item): item is Record<string, unknown> => item !== null);
}

export async function fetchAllSupabaseCatalog(): Promise<SupabaseCatalogSnapshot> {
  const client = getSupabaseClient();
  if (!client) return {};
  const entries = await Promise.all(
    SUPABASE_TABLES.map(async (table) => {
      try {
        const rows = await fetchSupabaseTableRows(table, table === 'app_settings' ? 50 : 1000);
        return [table, rows] as const;
      } catch {
        return [table, [] as Record<string, unknown>[]] as const;
      }
    })
  );
  const snapshot: SupabaseCatalogSnapshot = {};
  for (const [table, rows] of entries) {
    if (rows.length > 0) {
      snapshot[table] = rows;
    }
  }
  return snapshot;
}

export async function fetchSupabaseTableCounts(): Promise<Record<SupabaseTableName, number>> {
  const client = getSupabaseClient();
  const counts = {} as Record<SupabaseTableName, number>;
  for (const table of SUPABASE_TABLES) counts[table] = 0;
  if (!client) return counts;

  await Promise.all(
    SUPABASE_TABLES.map(async (table) => {
      try {
        const { count, error } = await client
          .from(table)
          .select('id', { count: 'exact', head: true });
        if (!error && typeof count === 'number') {
          counts[table] = count;
        }
      } catch {
        // Leave as 0 on transient error
      }
    })
  );
  return counts;
}

export type SupabaseRealtimeStatus = 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR' | 'CONNECTING';

export interface SupabaseRealtimeEvent {
  table: SupabaseTableName;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  id: string;
  record: Record<string, unknown> | null;
}

export function subscribeSupabaseRealtime(
  onChange: (event: SupabaseRealtimeEvent) => void,
  onStatus?: (status: SupabaseRealtimeStatus) => void
): () => void {
  const cfg = getSupabaseConfig();
  const client = getSupabaseClient();
  if (!client || !cfg.realtimeEnabled) {
    onStatus?.('CLOSED');
    return () => {};
  }

  onStatus?.('CONNECTING');
  let channel: RealtimeChannel = client.channel('zedvevo-realtime-sync');

  for (const table of SUPABASE_TABLES) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      (payload) => {
        const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
        const nextRow = (payload.new || {}) as SupabaseCatalogRow;
        const oldRow = (payload.old || {}) as { id?: string };
        const id = String(nextRow.id || oldRow.id || '');
        if (!id) return;
        const record =
          eventType === 'DELETE'
            ? null
            : nextRow.payload && typeof nextRow.payload === 'object'
              ? { ...nextRow.payload, id: nextRow.payload.id || id }
              : null;
        onChange({ table, eventType, id, record });
      }
    );
  }

  channel.subscribe((status) => {
    onStatus?.(status as SupabaseRealtimeStatus);
  });

  return () => {
    try {
      void client.removeChannel(channel);
    } catch {
      // Ignore cleanup error
    }
  };
}

export const SUPABASE_MEDIA_BUCKET = 'zedvevo-media';

const SUPABASE_AUTH_STORAGE_KEY = 'zedvevo-supabase-auth';
const SUPABASE_REFRESH_COOLDOWN_MS = 60_000;
const SUPABASE_TOKEN_LEEWAY_MS = 30_000;

interface StoredSupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
  user?: { id?: string; email?: string; [key: string]: unknown };
  [key: string]: unknown;
}

let cachedAuthClient: SupabaseClient | null = null;
let supabaseRefreshCooldownUntil = 0;
let pendingRefreshPromise: Promise<StoredSupabaseSession | null> | null = null;

function readStoredSupabaseSession(): StoredSupabaseSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SUPABASE_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Partial<StoredSupabaseSession> & { currentSession?: Partial<StoredSupabaseSession> };
    const candidate = rec.access_token ? rec : rec.currentSession;
    if (
      !candidate ||
      typeof candidate.access_token !== 'string' ||
      !candidate.access_token ||
      typeof candidate.refresh_token !== 'string' ||
      !candidate.refresh_token
    ) {
      return null;
    }
    return candidate as StoredSupabaseSession;
  } catch {
    return null;
  }
}

function writeStoredSupabaseSession(session: StoredSupabaseSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!session) {
      window.localStorage.removeItem(SUPABASE_AUTH_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(SUPABASE_AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function isStoredSessionFresh(session: StoredSupabaseSession): boolean {
  if (!session.expires_at || !Number.isFinite(session.expires_at)) return false;
  return session.expires_at * 1000 > Date.now() + SUPABASE_TOKEN_LEEWAY_MS;
}

async function safeSupabaseRestFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    return new Response(
      JSON.stringify({
        message: 'Unable to reach Supabase right now. Check your connection and try again.',
        code: 'NETWORK_UNAVAILABLE',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function safeSupabaseAuthFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const isRefreshCall = urlStr.includes('/auth/v1/token') && urlStr.includes('grant_type=refresh_token');

  const preserveSessionAfterTransientError = (snapshot: StoredSupabaseSession | null) => {
    if (!snapshot || typeof window === 'undefined') return;
    window.setTimeout(() => {
      if (!readStoredSupabaseSession()) {
        writeStoredSupabaseSession(snapshot);
      }
    }, 0);
  };

  if (isRefreshCall && Date.now() < supabaseRefreshCooldownUntil) {
    preserveSessionAfterTransientError(readStoredSupabaseSession());
    // Return 500 (not in GoTrue NETWORK_ERROR_CODES [502,503,504]) so GoTrue stops its 30s retry storm
    return new Response(
      JSON.stringify({
        error: 'network_cooldown',
        error_description: 'Supabase Auth refresh paused temporarily after network error.',
        msg: 'Supabase Auth refresh paused temporarily after network error.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const isRecoverCall = urlStr.includes('/auth/v1/recover');

  const formatGatewayErrorMessage = (status: number): string => {
    if (isRecoverCall) {
      return `The email server timed out or could not be reached (HTTP ${status}) while sending your password reset email. Check your SMTP host, port (587 TLS / 465 SSL), username, password (or App Password), and Sender Email in Supabase Dashboard → Authentication → SMTP Settings.`;
    }
    return `Supabase Auth is temporarily unavailable (HTTP ${status}). Please try again in a moment.`;
  };

  try {
    const res = await fetch(input, init);
    if (!res.ok) {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        if (isRefreshCall) {
          supabaseRefreshCooldownUntil = Date.now() + SUPABASE_REFRESH_COOLDOWN_MS;
          preserveSessionAfterTransientError(readStoredSupabaseSession());
        }
        const message = formatGatewayErrorMessage(res.status);
        // Return 500 (not in GoTrue NETWORK_ERROR_CODES [502,503,504]) so supabase-js parses msg instead of JSON.stringify(Response) -> "{}"
        return new Response(
          JSON.stringify({
            error: `upstream_${res.status}`,
            error_code: `upstream_${res.status}`,
            error_description: message,
            msg: message,
          }),
          { status: 500, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Guard against non-JSON or empty "{}" error bodies that cause supabase-js to display "{}"
      const clone = res.clone();
      const rawText = (await clone.text().catch(() => '')).trim();
      let hasUsefulField = false;
      if (rawText && rawText !== '{}') {
        try {
          const parsed = JSON.parse(rawText) as Record<string, unknown> | null;
          hasUsefulField = Boolean(
            parsed &&
              typeof parsed === 'object' &&
              (parsed.msg || parsed.message || parsed.error_description || parsed.error)
          );
        } catch {
          hasUsefulField = false;
        }
      }
      if (!hasUsefulField) {
        const message = isRecoverCall
          ? `Password reset request failed (HTTP ${res.status}). Check Supabase Dashboard → Authentication → Logs and verify your custom SMTP settings.`
          : `Authentication request failed (HTTP ${res.status}). Please try again.`;
        return new Response(
          JSON.stringify({
            error: `auth_http_${res.status}`,
            error_code: `auth_http_${res.status}`,
            error_description: message,
            msg: message,
          }),
          { status: res.status >= 400 && res.status < 600 ? res.status : 500, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }
    return res;
  } catch {
    if (isRefreshCall) {
      supabaseRefreshCooldownUntil = Date.now() + SUPABASE_REFRESH_COOLDOWN_MS;
      preserveSessionAfterTransientError(readStoredSupabaseSession());
    }
    // Return 500 so supabase-js does not re-throw AuthRetryableFetchError or loop for 30s
    return new Response(
      JSON.stringify({
        error: 'network_unavailable',
        error_description: 'Unable to reach Supabase Auth right now. Check your connection and try again.',
        msg: 'Unable to reach Supabase Auth right now. Check your connection and try again.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function resolveValidSupabaseSession(): Promise<StoredSupabaseSession | null> {
  const stored = readStoredSupabaseSession();
  if (!stored) return null;
  if (isStoredSessionFresh(stored)) return stored;
  if (Date.now() < supabaseRefreshCooldownUntil) return null;

  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;

  if (pendingRefreshPromise) return pendingRefreshPromise;

  pendingRefreshPromise = (async (): Promise<StoredSupabaseSession | null> => {
    try {
      const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.publishableKey,
        },
        body: JSON.stringify({ refresh_token: stored.refresh_token }),
      });

      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          // Refresh token is genuinely expired or revoked — clear stale session so we stop retrying
          writeStoredSupabaseSession(null);
        } else {
          supabaseRefreshCooldownUntil = Date.now() + SUPABASE_REFRESH_COOLDOWN_MS;
        }
        return null;
      }

      const data = (await res.json().catch(() => null)) as StoredSupabaseSession | null;
      if (!data || !data.access_token || !data.refresh_token) {
        supabaseRefreshCooldownUntil = Date.now() + SUPABASE_REFRESH_COOLDOWN_MS;
        return null;
      }
      const normalized: StoredSupabaseSession = {
        ...data,
        expires_at:
          typeof data.expires_at === 'number' && Number.isFinite(data.expires_at)
            ? data.expires_at
            : Math.floor(Date.now() / 1000) + Math.max(60, Number(data.expires_in || 3600)),
      };
      supabaseRefreshCooldownUntil = 0;
      writeStoredSupabaseSession(normalized);
      if (cachedAuthClient) {
        void cachedAuthClient.auth
          .setSession({
            access_token: normalized.access_token,
            refresh_token: normalized.refresh_token,
          })
          .catch(() => {});
      }
      return normalized;
    } catch {
      // Transient network failure — keep stored session intact and pause retries cleanly
      supabaseRefreshCooldownUntil = Date.now() + SUPABASE_REFRESH_COOLDOWN_MS;
      return null;
    } finally {
      pendingRefreshPromise = null;
    }
  })();

  return pendingRefreshPromise;
}

export function getSupabaseAuthClient(): SupabaseClient | null {
  if (cachedAuthClient) return cachedAuthClient;
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;
  try {
    cachedAuthClient = createClient(cfg.url, cfg.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: true,
        storageKey: SUPABASE_AUTH_STORAGE_KEY,
      },
      global: {
        fetch: safeSupabaseAuthFetch,
      },
    });
    return cachedAuthClient;
  } catch {
    return null;
  }
}

export async function getSupabaseAuthSessionUser(): Promise<{ id: string; email: string } | null> {
  try {
    const session = await resolveValidSupabaseSession();
    const user = session?.user;
    if (!user?.id) return null;
    return { id: String(user.id), email: String(user.email || '') };
  } catch {
    return null;
  }
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  try {
    const session = await resolveValidSupabaseSession();
    return session?.access_token || null;
  } catch {
    return null;
  }
}

function formatSupabaseAuthError(raw?: string): string {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return 'Invalid Supabase email or password. Supabase Auth is separate from your app login — tap "Set Up / Sync Password" (if shown), "Create", or "Reset Password" below.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Your Supabase email is not confirmed yet. Check your inbox or tap "Set Up / Sync Password" to confirm it immediately.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'This email already exists in Supabase Auth. Use Sign In, Reset Password, or Set Up / Sync Password.';
  }
  if (lower.includes('email rate limit') || lower.includes('rate limit exceeded')) {
    return 'Password reset email limit reached. Please wait a while before trying again (Supabase limits hourly emails unless custom SMTP is configured).';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (
    !msg ||
    msg === '{}' ||
    lower === 'null' ||
    lower.includes('error sending recovery email') ||
    lower.includes('smtp') ||
    lower.includes('gateway timeout') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable')
  ) {
    if (msg === '{}' || lower.includes('gateway timeout') || lower.includes('bad gateway') || lower.includes('service unavailable')) {
      return 'The email server timed out or returned an empty error while connecting. Check your SMTP host, port (587 TLS / 465 SSL), username, password (or App Password), and Sender Email in Supabase Dashboard → Authentication → SMTP Settings.';
    }
    if (lower.includes('error sending recovery email') || lower.includes('smtp')) {
      return 'Could not send the password reset email right now. Please check email / SMTP settings in Supabase Dashboard → Authentication.';
    }
  }
  if (lower.includes('redirect') && (lower.includes('not allowed') || lower.includes('invalid') || lower.includes('uri'))) {
    return 'This app URL is not yet allowed in Supabase Auth redirect settings. Add this domain under Supabase Dashboard → Authentication → URL Configuration.';
  }
  return msg && msg !== '{}' ? msg : 'Unable to connect to Supabase Auth.';
}

export async function supabaseDirectSignIn(
  email: string,
  password: string
): Promise<{ ok: boolean; user?: { id: string; email: string }; error?: string }> {
  const client = getSupabaseAuthClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Enter your email and password.' };
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error || !data.user) {
    return { ok: false, error: formatSupabaseAuthError(error?.message) };
  }
  supabaseRefreshCooldownUntil = 0;
  return { ok: true, user: { id: data.user.id, email: data.user.email || cleanEmail } };
}

export async function supabaseDirectSignUp(
  email: string,
  password: string
): Promise<{ ok: boolean; user?: { id: string; email: string }; needsEmailConfirm?: boolean; error?: string }> {
  const client = getSupabaseAuthClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Enter your email and password.' };
  }
  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
  });
  if (error) {
    return { ok: false, error: formatSupabaseAuthError(error.message) };
  }
  supabaseRefreshCooldownUntil = 0;
  return {
    ok: true,
    user: data.user ? { id: data.user.id, email: data.user.email || cleanEmail } : undefined,
    needsEmailConfirm: Boolean(data.user && !data.session),
  };
}

export async function supabaseDirectResetPassword(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseAuthClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  const redirectTo =
    typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)
      ? `${window.location.origin}/`
      : undefined;
  const { error } = await client.auth.resetPasswordForEmail(
    cleanEmail,
    redirectTo ? { redirectTo } : undefined
  );
  if (error) {
    return { ok: false, error: formatSupabaseAuthError(error.message) };
  }
  return { ok: true };
}

export async function supabaseDirectSignOut(): Promise<void> {
  supabaseRefreshCooldownUntil = 0;
  writeStoredSupabaseSession(null);
  const client = getSupabaseAuthClient();
  if (!client) return;
  await client.auth.signOut().catch(() => {});
}

export function getSupabasePublicMediaUrl(filename: string): string | null {
  const cfg = getSupabaseConfig();
  const clean = filename.trim().split('/').pop() || '';
  if (!cfg.configured || !clean) return null;
  return `${cfg.url}/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/${encodeURIComponent(clean)}`;
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v);
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asIso(v: unknown): string {
  if (typeof v === 'string' && v.trim()) {
    const ms = Date.parse(v);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  if (v && typeof v === 'object') {
    const obj = v as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate().toISOString();
      } catch {
        // Fallback below
      }
    }
    const sec =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
    if (sec !== null && Number.isFinite(sec)) {
      return new Date(sec * 1000).toISOString();
    }
  }
  return new Date().toISOString();
}

function mapClientRecordToRow(
  table: SupabaseTableName,
  raw: Record<string, unknown>,
  id: string
): Record<string, unknown> {
  const payload = { ...raw, id };
  const createdAt = asIso(raw.createdAt || raw.created_at);
  const updatedAt = asIso(raw.updatedAt || raw.updated_at || raw.createdAt || raw.created_at);
  switch (table) {
    case 'public_profiles':
      return {
        id,
        display_name: asStr(raw.displayName || raw.name, 'Zedvevo User').slice(0, 200),
        role: asStr(raw.role, 'listener').slice(0, 60),
        verified: asBool(raw.verified, false),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'artist_profiles':
      return {
        id,
        artist_name: asStr(raw.artistName || raw.displayName, 'Artist').slice(0, 200),
        followers_count: Math.max(0, Math.round(asNum(raw.followersCount, 0))),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'music_tracks':
    case 'albums':
      return {
        id,
        title: asStr(raw.title, table === 'albums' ? 'Untitled Album' : 'Untitled Track').slice(0, 240),
        artist_id: asStr(raw.artistId, '').slice(0, 160) || null,
        artist_name: asStr(raw.artistName, 'Unknown Artist').slice(0, 200),
        genre: asStr(raw.genre, 'General').slice(0, 100),
        is_published: asBool(raw.isPublished, true),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'playlists':
      return {
        id,
        title: asStr(raw.title, 'Playlist').slice(0, 240),
        is_public: asBool(raw.isPublic, true),
        is_editorial: asBool(raw.isEditorial, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'podcasts':
      return {
        id,
        title: asStr(raw.title, 'Podcast').slice(0, 240),
        host_name: asStr(raw.hostName, 'Zedvevo').slice(0, 200),
        is_published: asBool(raw.isPublished, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'podcast_episodes':
      return {
        id,
        podcast_id: asStr(raw.podcastId, '').slice(0, 160) || null,
        title: asStr(raw.title, 'Episode').slice(0, 240),
        is_published: asBool(raw.isPublished, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'weekly_top_songs':
      return {
        id,
        rank: Math.max(0, Math.round(asNum(raw.rank, 0))),
        track_id: asStr(raw.trackId, '').slice(0, 160) || null,
        payload,
        updated_at: updatedAt,
      };
    case 'advertisements':
      return {
        id,
        title: asStr(raw.title, 'Advertisement').slice(0, 240),
        placement: asStr(raw.placement, 'home_between_sections').slice(0, 120),
        active: asBool(raw.active, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'advertising_campaigns':
    case 'hero_banners':
      return {
        id,
        title: asStr(raw.title, table === 'hero_banners' ? 'Hero Banner' : 'Campaign').slice(0, 240),
        active: asBool(raw.active, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'videos':
      return {
        id,
        title: asStr(raw.title, 'Untitled Video').slice(0, 240),
        artist_id: asStr(raw.artistId, '').slice(0, 160) || null,
        artist_name: asStr(raw.artistName, 'Zedvevo').slice(0, 200),
        youtube_id: asStr(raw.youtubeId, '').slice(0, 80) || null,
        category: asStr(raw.category, 'music').slice(0, 80),
        is_published: asBool(raw.isPublished, true),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'awards_campaigns':
      return {
        id,
        title: asStr(raw.title, 'Awards Campaign').slice(0, 240),
        status: asStr(raw.status, 'active').slice(0, 80),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'award_categories':
      return {
        id,
        campaign_id: asStr(raw.campaignId, '').slice(0, 160) || null,
        name: asStr(raw.name || raw.title, 'Category').slice(0, 200),
        payload,
        updated_at: updatedAt,
      };
    case 'award_nominees':
      return {
        id,
        campaign_id: asStr(raw.campaignId, '').slice(0, 160) || null,
        category_id: asStr(raw.categoryId, '').slice(0, 160) || null,
        name: asStr(raw.name || raw.artistName, 'Nominee').slice(0, 200),
        status: asStr(raw.status, 'approved').slice(0, 80),
        payload,
        updated_at: updatedAt,
      };
    case 'feed_posts':
      return {
        id,
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'app_settings':
    default:
      return {
        id,
        payload,
        updated_at: updatedAt,
      };
  }
}

export async function supabaseDirectUpsert(
  table: SupabaseTableName,
  record: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseAuthClient();
  if (!client) return { ok: false, error: 'Supabase not configured.' };
  const session = await getSupabaseAuthSessionUser();
  if (!session) return { ok: false, error: 'Not signed into Supabase Auth.' };
  const id = String(record.id || record.uid || '').trim();
  if (!id) return { ok: false, error: 'Record id missing.' };
  const explicitClears = new Set<string>(
    Array.isArray(record._explicitClearFields)
      ? record._explicitClearFields.map((f) => String(f || '').trim())
      : []
  );
  let safeRecord: Record<string, unknown> = { ...record };
  delete safeRecord._explicitClearFields;

  // Protect existing uploaded branding & artist images from accidental blank overwrites
  const protectedImageFields: string[] | null =
    table === 'app_settings' && id === 'admin_settings'
      ? ['logoUrl', 'faviconUrl', 'heroBannerUrl', 'backgroundImageUrl', 'playerLogoUrl']
      : table === 'public_profiles' || table === 'artist_profiles'
        ? ['avatarUrl', 'coverUrl']
        : null;

  if (protectedImageFields) {
    const { data: existingMedia } = await client
      .from(table)
      .select('id,payload')
      .eq('id', id)
      .maybeSingle();
    const exPayload =
      existingMedia && typeof (existingMedia as { payload?: unknown }).payload === 'object'
        ? ((existingMedia as { payload?: Record<string, unknown> }).payload || {})
        : null;
    if (exPayload) {
      for (const field of protectedImageFields) {
        if (explicitClears.has(field)) continue;
        const exVal = typeof exPayload[field] === 'string' ? (exPayload[field] as string).trim() : '';
        const inVal = typeof safeRecord[field] === 'string' ? (safeRecord[field] as string).trim() : '';
        if (exVal && !inVal) {
          safeRecord[field] = exVal;
        }
      }
    }
  }

  const row = mapClientRecordToRow(table, safeRecord, id);
  // Protect server-authoritative award vote totals from stale browser overwrites
  if (table === 'award_nominees' || table === 'award_categories' || table === 'awards_campaigns') {
    const { data: existing } = await client
      .from(table)
      .select('id,updated_at,payload')
      .eq('id', id)
      .maybeSingle();
    if (existing) {
      const exRow = existing as { updated_at?: string | null; payload?: Record<string, unknown> | null };
      const exPayload = exRow.payload && typeof exRow.payload === 'object' ? exRow.payload : {};
      const exTs = Math.max(
        exPayload.updatedAt ? Date.parse(asIso(exPayload.updatedAt)) || 0 : 0,
        exRow.updated_at ? Date.parse(String(exRow.updated_at)) || 0 : 0
      );
      const inTs = safeRecord.updatedAt || safeRecord.updated_at ? Date.parse(asIso(safeRecord.updatedAt || safeRecord.updated_at)) || 0 : 0;
      if (exTs > inTs) {
        return { ok: true };
      }
    }
  }
  const { error } = await client.from(table).upsert([row], { onConflict: 'id' });
  if (error) {
    if (error.code === 'PGRST204' || error.code === '42703') {
      const retry = await client
        .from(table)
        .upsert([{ id, payload: { ...record, id }, updated_at: asIso(record.updatedAt || record.updated_at) }], {
          onConflict: 'id',
        });
      if (!retry.error) return { ok: true };
      return { ok: false, error: retry.error.message };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function supabaseDirectDelete(
  table: SupabaseTableName,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseAuthClient();
  if (!client) return { ok: false, error: 'Supabase not configured.' };
  const session = await getSupabaseAuthSessionUser();
  if (!session) return { ok: false, error: 'Not signed into Supabase Auth.' };
  const { error } = await client.from(table).delete().eq('id', id.trim());
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

