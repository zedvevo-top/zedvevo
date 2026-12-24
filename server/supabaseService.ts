import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_MEDIA_BUCKET = 'zedvevo-media';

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

const SUPABASE_TABLE_SET = new Set<string>(SUPABASE_TABLES);

export function isValidSupabaseTable(name: string): name is SupabaseTableName {
  return SUPABASE_TABLE_SET.has(name);
}

interface AppletSupabaseConfigFile {
  url?: string;
  publishableKey?: string;
  realtimeEnabled?: boolean;
}

function readSupabaseConfigFile(): AppletSupabaseConfigFile {
  const candidates = [
    path.resolve(process.cwd(), 'supabase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'supabase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletSupabaseConfigFile;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Try next candidate
    }
  }
  return {};
}

export type SupabaseWriteKeyKind =
  | 'sb_secret'
  | 'service_role_jwt'
  | 'publishable_key'
  | 'anon_jwt'
  | 'missing'
  | 'unknown';

function sanitizeApiKey(raw: string): string {
  let trimmed = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  // Guard against accidentally pasting "SUPABASE_SECRET_KEY=sb_secret_..." as the value
  trimmed = trimmed.replace(/^[A-Z0-9_]+=/, '').trim().replace(/^['"]|['"]$/g, '').trim();
  // Guard against accidentally pasting "Bearer sb_secret_..."
  trimmed = trimmed.replace(/^Bearer\s+/i, '').trim().replace(/^['"]|['"]$/g, '').trim();
  // Guard against accidentally pasted trailing URL (e.g. "sb_secret_xxxhttps://...supabase.co")
  return trimmed.replace(/https?:\/\/\S+$/i, '').trim();
}

function classifyWriteKey(key: string): SupabaseWriteKeyKind {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'publishable_key';
  if (key.startsWith('eyJ') && key.split('.').length === 3) {
    try {
      const payloadJson = Buffer.from(key.split('.')[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: string };
      if (payload.role === 'service_role') return 'service_role_jwt';
      if (payload.role === 'anon') return 'anon_jwt';
    } catch {
      // Fall through to unknown
    }
  }
  return 'unknown';
}

interface RuntimeSupabaseOverride {
  url?: string;
  secretKey?: string;
}

let runtimeOverride: RuntimeSupabaseOverride = {};
let manualDisconnectFlag = false;

export function setSupabaseManualDisconnect(disconnected: boolean): void {
  manualDisconnectFlag = Boolean(disconnected);
  if (manualDisconnectFlag) {
    cachedWriteClient = null;
    cachedWriteSig = '';
  }
}

export function isSupabaseManualDisconnect(): boolean {
  return manualDisconnectFlag;
}

export function setRuntimeSupabaseWriteConfig(override: RuntimeSupabaseOverride): void {
  const nextUrl = override.url ? override.url.trim().replace(/\/+$/, '') : undefined;
  const nextSecret = override.secretKey ? sanitizeApiKey(override.secretKey) : undefined;
  if (nextSecret) {
    manualDisconnectFlag = false;
  }
  if (runtimeOverride.url === nextUrl && runtimeOverride.secretKey === nextSecret) {
    return;
  }
  runtimeOverride = {
    url: nextUrl,
    secretKey: nextSecret,
  };
  cachedWriteClient = null;
  cachedWriteSig = '';
  cachedReadClient = null;
  cachedReadSig = '';
}

export function getRuntimeSupabaseWriteConfig(): RuntimeSupabaseOverride {
  return { ...runtimeOverride };
}

function maskKeyTail(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

const SERVER_SECRET_ENV_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SECRETE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_SERVICE_ROLE',
  'SUPABASE_SECRET',
  'SUPABASE_ADMIN_KEY',
  'SUPABASE_PRIVATE_KEY',
  'STORAGE_SUPABASE_SERVICE_ROLE_KEY',
  'STORAGE_SUPABASE_SECRET_KEY',
] as const;

const PUBLIC_CLIENT_ENV_PREFIX_RE =
  /^(VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_|NUXT_PUBLIC_|EXPO_PUBLIC_|GATSBY_)/i;

export function getMatchingSupabaseEnvKeyNames(): string[] {
  const names: string[] = [];
  for (const [key, val] of Object.entries(process.env)) {
    if (!/SUPABASE|SB_SECRET|SERVICE_ROLE/i.test(key)) continue;
    if (typeof val !== 'string' || !val.trim()) continue;
    names.push(key);
  }
  return names.sort().slice(0, 15);
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
  );
}

function cleanSupabaseUrl(raw: string): string {
  return raw.trim().replace(/^['"]|['"]$/g, '').trim().replace(/\/+$/, '');
}

export function getServerSupabaseConfig() {
  const fileCfg = readSupabaseConfigFile();
  let envUrl = cleanSupabaseUrl(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.STORAGE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_STORAGE_SUPABASE_URL ||
      process.env.VITE_STORAGE_SUPABASE_URL ||
      process.env.SUPABASE_PROJECT_URL ||
      ''
  );
  if (!envUrl) {
    for (const [name, rawVal] of Object.entries(process.env)) {
      if (!rawVal || typeof rawVal !== 'string') continue;
      if (!/SUPABASE/i.test(name)) continue;
      const cleaned = cleanSupabaseUrl(rawVal);
      if (/^https:\/\/[a-z0-9-]+\.supabase\.(co|in|net)$/i.test(cleaned)) {
        envUrl = cleaned;
        break;
      }
    }
  }
  const url = cleanSupabaseUrl(runtimeOverride.url || envUrl || fileCfg.url || '');
  const publishableKey = sanitizeApiKey(
    process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.STORAGE_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_STORAGE_SUPABASE_ANON_KEY ||
      fileCfg.publishableKey ||
      ''
  );

  // Check all standard server-only Supabase secret env variable names; prefer a true secret/service_role key
  let envSecretKey = '';
  let detectedSecretEnvName: string | null = null;
  for (const name of SERVER_SECRET_ENV_NAMES) {
    const rawVal = process.env[name];
    if (!rawVal || !rawVal.trim()) continue;
    const cleaned = sanitizeApiKey(rawVal);
    if (!cleaned) continue;
    const k = classifyWriteKey(cleaned);
    if (!envSecretKey) {
      envSecretKey = cleaned;
      detectedSecretEnvName = name;
    }
    if (k === 'sb_secret' || k === 'service_role_jwt') {
      envSecretKey = cleaned;
      detectedSecretEnvName = name;
      break;
    }
  }

  // Fallback scan: detect a real server-only Supabase secret (sb_secret_ or service_role JWT)
  // even if stored under an alternate or integration-prefixed non-public env variable name.
  if (
    !envSecretKey ||
    (classifyWriteKey(envSecretKey) !== 'sb_secret' &&
      classifyWriteKey(envSecretKey) !== 'service_role_jwt')
  ) {
    for (const [name, rawVal] of Object.entries(process.env)) {
      if (PUBLIC_CLIENT_ENV_PREFIX_RE.test(name)) continue;
      if (!rawVal || typeof rawVal !== 'string' || !rawVal.trim()) continue;
      if (!/SUPABASE|SECRET|SERVICE/i.test(name)) continue;
      const cleaned = sanitizeApiKey(rawVal);
      if (!cleaned) continue;
      const k = classifyWriteKey(cleaned);
      if (k === 'sb_secret' || k === 'service_role_jwt') {
        envSecretKey = cleaned;
        detectedSecretEnvName = name;
        break;
      }
    }
  }

  // Detect (without reading/using/exposing) if a secret was accidentally placed under a public client prefix
  let publicPrefixedSecretWarning = false;
  for (const [name, rawVal] of Object.entries(process.env)) {
    if (!PUBLIC_CLIENT_ENV_PREFIX_RE.test(name)) continue;
    if (!rawVal || typeof rawVal !== 'string' || !rawVal.trim()) continue;
    const cleaned = sanitizeApiKey(rawVal);
    const k = classifyWriteKey(cleaned);
    if (k === 'sb_secret' || k === 'service_role_jwt') {
      publicPrefixedSecretWarning = true;
      break;
    }
  }

  const envKeyKind = classifyWriteKey(envSecretKey);
  const savedSecretKey = sanitizeApiKey(runtimeOverride.secretKey || '');
  const savedKeyKind = classifyWriteKey(savedSecretKey);

  // Prefer a valid saved secret key over a missing or mistakenly-set publishable/anon env key
  let secretKey = manualDisconnectFlag ? '' : envSecretKey;
  let secretSource: 'env' | 'encrypted_store' | 'none' = secretKey ? 'env' : 'none';
  if (
    !manualDisconnectFlag &&
    savedSecretKey &&
    savedKeyKind !== 'publishable_key' &&
    savedKeyKind !== 'anon_jwt' &&
    (!envSecretKey || envKeyKind === 'publishable_key' || envKeyKind === 'anon_jwt')
  ) {
    secretKey = savedSecretKey;
    secretSource = 'encrypted_store';
  }

  const writeKeyKind = classifyWriteKey(secretKey);
  return {
    url,
    publishableKey,
    secretKey,
    secretSource,
    detectedSecretEnvName,
    publicPrefixedSecretWarning,
    maskedWriteKey: maskKeyTail(secretKey),
    hasSavedOverride: Boolean(savedSecretKey),
    manuallyDisconnected: manualDisconnectFlag,
    writeKeyKind,
    configured: Boolean(url && publishableKey),
    writeConfigured: Boolean(url && secretKey),
  };
}

let cachedReadClient: SupabaseClient | null = null;
let cachedReadSig = '';
let cachedWriteClient: SupabaseClient | null = null;
let cachedWriteSig = '';

export function getSupabaseReadClient(): SupabaseClient | null {
  const cfg = getServerSupabaseConfig();
  const key = cfg.secretKey || cfg.publishableKey;
  if (!cfg.url || !key) return null;
  const sig = `${cfg.url}|${key.slice(0, 12)}|${Boolean(cfg.secretKey)}`;
  if (cachedReadClient && cachedReadSig === sig) return cachedReadClient;
  cachedReadClient = createClient(cfg.url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedReadSig = sig;
  return cachedReadClient;
}

export function getSupabaseWriteClient(): SupabaseClient | null {
  const cfg = getServerSupabaseConfig();
  if (!cfg.url || !cfg.secretKey) return null;
  const sig = `${cfg.url}|${cfg.secretKey.slice(0, 12)}`;
  if (cachedWriteClient && cachedWriteSig === sig) return cachedWriteClient;
  cachedWriteClient = createClient(cfg.url, cfg.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  cachedWriteSig = sig;
  return cachedWriteClient;
}

const SUPABASE_JWT_RE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;

export function getSupabaseClientForToken(userAccessToken?: string): SupabaseClient | null {
  const token = typeof userAccessToken === 'string' ? userAccessToken.trim() : '';
  if (!token || token.length > 8192 || !SUPABASE_JWT_RE.test(token)) return null;
  const cfg = getServerSupabaseConfig();
  if (!cfg.url || !cfg.publishableKey) return null;
  return createClient(cfg.url, cfg.publishableKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface SupabaseWriteContext {
  client: SupabaseClient;
  mode: 'secret' | 'user_jwt';
}

export function resolveWriteClient(userAccessToken?: string): SupabaseWriteContext | null {
  const writer = getSupabaseWriteClient();
  if (writer) return { client: writer, mode: 'secret' };
  const tokenClient = getSupabaseClientForToken(userAccessToken);
  if (tokenClient) return { client: tokenClient, mode: 'user_jwt' };
  return null;
}

export function resolveReadClient(userAccessToken?: string): SupabaseClient | null {
  const writer = getSupabaseWriteClient();
  if (writer) return writer;
  const tokenClient = getSupabaseClientForToken(userAccessToken);
  if (tokenClient) return tokenClient;
  return getSupabaseReadClient();
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v);
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asIsoTimestamp(v: unknown): string {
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
    const sec = typeof obj.seconds === 'number' ? obj.seconds : typeof obj._seconds === 'number' ? obj._seconds : null;
    if (sec !== null) return new Date(sec * 1000).toISOString();
  }
  return new Date().toISOString();
}

function sanitizeJsonPayload(raw: Record<string, unknown>, id: string): Record<string, unknown> {
  const cleaned = JSON.parse(
    JSON.stringify(raw, (_key, value) => {
      if (value === undefined) return undefined;
      if (value && typeof value === 'object') {
        const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
        if (typeof obj.toDate === 'function') {
          try {
            return obj.toDate().toISOString();
          } catch {
            return new Date().toISOString();
          }
        }
        if (typeof obj.seconds === 'number' && Object.keys(obj).length <= 2) {
          return new Date(obj.seconds * 1000).toISOString();
        }
      }
      return value;
    })
  ) as Record<string, unknown>;
  if (!cleaned.id) cleaned.id = id;
  return cleaned;
}

export function mapRecordToSupabaseRow(
  table: SupabaseTableName,
  raw: Record<string, unknown>
): Record<string, unknown> | null {
  const id = asString(raw.id || raw.uid || '').trim();
  if (!id) return null;
  const payload = sanitizeJsonPayload(raw, id);
  const createdAt = asIsoTimestamp(raw.createdAt || raw.created_at);
  const updatedAt = asIsoTimestamp(raw.updatedAt || raw.updated_at || raw.createdAt || raw.created_at);

  switch (table) {
    case 'public_profiles':
      return {
        id,
        display_name: asString(raw.displayName || raw.name, 'Zedvevo User').slice(0, 200),
        role: asString(raw.role, 'listener').slice(0, 60),
        verified: asBool(raw.verified, false),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'artist_profiles':
      return {
        id,
        artist_name: asString(raw.artistName || raw.displayName, 'Artist').slice(0, 200),
        followers_count: Math.max(0, Math.round(asNumber(raw.followersCount, 0))),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'music_tracks':
      return {
        id,
        title: asString(raw.title, 'Untitled Track').slice(0, 240),
        artist_id: asString(raw.artistId, '').slice(0, 160) || null,
        artist_name: asString(raw.artistName, 'Unknown Artist').slice(0, 200),
        genre: asString(raw.genre, 'General').slice(0, 100),
        is_published: asBool(raw.isPublished, true),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'albums':
      return {
        id,
        title: asString(raw.title, 'Untitled Album').slice(0, 240),
        artist_id: asString(raw.artistId, '').slice(0, 160) || null,
        artist_name: asString(raw.artistName, 'Unknown Artist').slice(0, 200),
        genre: asString(raw.genre, 'General').slice(0, 100),
        is_published: asBool(raw.isPublished, true),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'playlists':
      return {
        id,
        title: asString(raw.title, 'Playlist').slice(0, 240),
        is_public: asBool(raw.isPublic, true),
        is_editorial: asBool(raw.isEditorial, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'podcasts':
      return {
        id,
        title: asString(raw.title, 'Podcast').slice(0, 240),
        host_name: asString(raw.hostName, 'Zedvevo').slice(0, 200),
        is_published: asBool(raw.isPublished, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'podcast_episodes':
      return {
        id,
        podcast_id: asString(raw.podcastId, '').slice(0, 160) || null,
        title: asString(raw.title, 'Episode').slice(0, 240),
        is_published: asBool(raw.isPublished, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'weekly_top_songs':
      return {
        id,
        rank: Math.max(0, Math.round(asNumber(raw.rank, 0))),
        track_id: asString(raw.trackId, '').slice(0, 160) || null,
        payload,
        updated_at: updatedAt,
      };
    case 'advertisements':
      return {
        id,
        title: asString(raw.title, 'Advertisement').slice(0, 240),
        placement: asString(raw.placement, 'home_between_sections').slice(0, 120),
        active: asBool(raw.active, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'advertising_campaigns':
      return {
        id,
        title: asString(raw.title, 'Campaign').slice(0, 240),
        active: asBool(raw.active, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'videos':
      return {
        id,
        title: asString(raw.title, 'Untitled Video').slice(0, 240),
        artist_id: asString(raw.artistId, '').slice(0, 160) || null,
        artist_name: asString(raw.artistName, 'Zedvevo').slice(0, 200),
        youtube_id: asString(raw.youtubeId, '').slice(0, 80) || null,
        category: asString(raw.category, 'music').slice(0, 80),
        is_published: asBool(raw.isPublished, true),
        featured: asBool(raw.featured, false),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'feed_posts':
      return {
        id,
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'hero_banners':
      return {
        id,
        title: asString(raw.title, 'Hero Banner').slice(0, 240),
        active: asBool(raw.active, true),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'awards_campaigns':
      return {
        id,
        title: asString(raw.title, 'Awards Campaign').slice(0, 240),
        status: asString(raw.status, 'active').slice(0, 80),
        payload,
        created_at: createdAt,
        updated_at: updatedAt,
      };
    case 'award_categories':
      return {
        id,
        campaign_id: asString(raw.campaignId, '').slice(0, 160) || null,
        name: asString(raw.name || raw.title, 'Category').slice(0, 200),
        payload,
        updated_at: updatedAt,
      };
    case 'award_nominees':
      return {
        id,
        campaign_id: asString(raw.campaignId, '').slice(0, 160) || null,
        category_id: asString(raw.categoryId, '').slice(0, 160) || null,
        name: asString(raw.name || raw.artistName, 'Nominee').slice(0, 200),
        status: asString(raw.status, 'approved').slice(0, 80),
        payload,
        updated_at: updatedAt,
      };
    case 'app_settings':
      return {
        id,
        payload,
        updated_at: updatedAt,
      };
    default:
      return null;
  }
}

export interface SupabaseStatusSnapshot {
  ok: boolean;
  configured: boolean;
  writeConfigured: boolean;
  writeKeyKind: SupabaseWriteKeyKind;
  writeKeyValid: boolean;
  writeKeyMessage?: string;
  secretSource: 'env' | 'encrypted_store' | 'none';
  detectedSecretEnvName?: string | null;
  publicPrefixedSecretWarning?: boolean;
  matchingEnvKeyNames?: string[];
  vercelEnv?: string | null;
  isServerless?: boolean;
  maskedWriteKey?: string;
  hasSavedOverride: boolean;
  manuallyDisconnected?: boolean;
  url: string;
  tableCounts: Record<SupabaseTableName, number>;
  totalRows: number;
  storageBuckets: string[];
  error?: string;
}

export async function verifySupabaseWriteKey(
  rawUrl: string,
  rawSecretKey: string
): Promise<{
  ok: boolean;
  cleanUrl: string;
  cleanKey: string;
  kind: SupabaseWriteKeyKind;
  message: string;
}> {
  const cleanUrl = rawUrl.trim().replace(/\/+$/, '');
  const cleanKey = sanitizeApiKey(rawSecretKey);
  const kind = classifyWriteKey(cleanKey);
  if (!cleanUrl || !/^https:\/\/[a-z0-9\-]+\.supabase\.co$/i.test(cleanUrl)) {
    return {
      ok: false,
      cleanUrl,
      cleanKey,
      kind,
      message: 'Enter a valid Supabase project URL (https://<ref>.supabase.co).',
    };
  }
  const probe = await probeWriteKeyCapability(cleanUrl, cleanKey, kind);
  return { ok: probe.valid, cleanUrl, cleanKey, kind, message: probe.message };
}

async function probeWriteKeyCapability(
  url: string,
  secretKey: string,
  kind: SupabaseWriteKeyKind
): Promise<{ valid: boolean; message: string }> {
  if (!secretKey) {
    return {
      valid: false,
      message: 'No server write key set. Reads and Realtime are live; sign into your Supabase account in Admin -> Supabase Sync to write directly without a server key.',
    };
  }
  if (kind === 'publishable_key' || kind === 'anon_jwt') {
    return {
      valid: false,
      message:
        'Configured key is a publishable/anon key (which cannot bypass RLS). Use your Secret Key (sb_secret_... or service_role JWT) or sign into Supabase Auth directly.',
    };
  }
  try {
    const res = await fetch(`${url}/rest/v1/`, {
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      },
    });
    if (res.ok) {
      return { valid: true, message: 'Write key verified with full admin database access.' };
    }
    const text = await res.text().catch(() => '');
    let parsedMsg = text.slice(0, 180);
    try {
      const j = JSON.parse(text) as { message?: string; hint?: string };
      parsedMsg = [j.message, j.hint].filter(Boolean).join(' — ') || parsedMsg;
    } catch {
      // Keep raw snippet
    }
    return {
      valid: false,
      message: `Supabase rejected the secret key (HTTP ${res.status}): ${parsedMsg}`,
    };
  } catch (err) {
    return {
      valid: false,
      message: `Unable to verify secret key: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function getSupabaseAdminStatus(): Promise<SupabaseStatusSnapshot> {
  const cfg = getServerSupabaseConfig();
  const tableCounts = {} as Record<SupabaseTableName, number>;
  for (const t of SUPABASE_TABLES) tableCounts[t] = 0;

  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      writeConfigured: false,
      writeKeyKind: cfg.writeKeyKind,
      writeKeyValid: false,
      writeKeyMessage: 'Supabase URL or publishable key is not configured.',
      secretSource: cfg.secretSource,
      detectedSecretEnvName: cfg.detectedSecretEnvName,
      publicPrefixedSecretWarning: cfg.publicPrefixedSecretWarning,
      matchingEnvKeyNames: getMatchingSupabaseEnvKeyNames(),
      vercelEnv: process.env.VERCEL_ENV || null,
      isServerless: isServerlessRuntime(),
      maskedWriteKey: cfg.maskedWriteKey,
      hasSavedOverride: cfg.hasSavedOverride,
      manuallyDisconnected: cfg.manuallyDisconnected,
      url: cfg.url,
      tableCounts,
      totalRows: 0,
      storageBuckets: [],
      error: 'Supabase URL or publishable key is not configured.',
    };
  }

  const client = getSupabaseReadClient();
  if (!client) {
    return {
      ok: false,
      configured: true,
      writeConfigured: cfg.writeConfigured,
      writeKeyKind: cfg.writeKeyKind,
      writeKeyValid: false,
      writeKeyMessage: 'Failed to initialize Supabase client.',
      secretSource: cfg.secretSource,
      maskedWriteKey: cfg.maskedWriteKey,
      hasSavedOverride: cfg.hasSavedOverride,
      manuallyDisconnected: cfg.manuallyDisconnected,
      url: cfg.url,
      tableCounts,
      totalRows: 0,
      storageBuckets: [],
      error: 'Failed to create Supabase client.',
    };
  }

  const [writeProbe, bucketsResult] = await Promise.all([
    probeWriteKeyCapability(cfg.url, cfg.secretKey, cfg.writeKeyKind),
    client.storage.listBuckets().catch(() => ({ data: null, error: null })),
  ]);

  let totalRows = 0;
  await Promise.all(
    SUPABASE_TABLES.map(async (table) => {
      try {
        const { count, error } = await client
          .from(table)
          .select('id', { count: 'exact', head: true });
        if (!error && typeof count === 'number') {
          tableCounts[table] = count;
          totalRows += count;
        }
      } catch {
        // Keep 0 on transient read failure
      }
    })
  );

  const storageBuckets =
    !bucketsResult?.error && Array.isArray(bucketsResult?.data)
      ? bucketsResult.data.map((b) => String(b.name || '')).filter(Boolean)
      : [];

  return {
    ok: true,
    configured: true,
    writeConfigured: cfg.writeConfigured,
    writeKeyKind: cfg.writeKeyKind,
    writeKeyValid: writeProbe.valid,
    writeKeyMessage: writeProbe.message,
    secretSource: cfg.secretSource,
    detectedSecretEnvName: cfg.detectedSecretEnvName,
    publicPrefixedSecretWarning: cfg.publicPrefixedSecretWarning,
    matchingEnvKeyNames: getMatchingSupabaseEnvKeyNames(),
    vercelEnv: process.env.VERCEL_ENV || null,
    isServerless: isServerlessRuntime(),
    maskedWriteKey: cfg.maskedWriteKey,
    hasSavedOverride: cfg.hasSavedOverride,
    manuallyDisconnected: cfg.manuallyDisconnected,
    url: cfg.url,
    tableCounts,
    totalRows,
    storageBuckets,
  };
}

export interface SupabaseTablePushResult {
  table: SupabaseTableName;
  attempted: number;
  pushed: number;
  error?: string;
}

function formatSupabaseError(error: { code?: string; message?: string; details?: string; hint?: string }): string {
  const parts = [
    error.code ? `[${error.code}]` : '',
    error.message || 'Unknown Supabase error',
    error.hint ? `(${error.hint})` : '',
  ].filter(Boolean);
  return parts.join(' ').slice(0, 260);
}

export async function pushBatchToSupabase(
  collections: Partial<Record<SupabaseTableName, Record<string, unknown>[]>>,
  options?: { userAccessToken?: string }
): Promise<{
  ok: boolean;
  results: SupabaseTablePushResult[];
  totalPushed: number;
  writeKeyKind: SupabaseWriteKeyKind;
  error?: string;
}> {
  const cfg = getServerSupabaseConfig();
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return {
      ok: false,
      results: [],
      totalPushed: 0,
      writeKeyKind: cfg.writeKeyKind,
      error:
        'Supabase write access is not authenticated yet. Either configure SUPABASE_SECRET_KEY on the server or sign into your Supabase account in Admin -> Supabase Sync.',
    };
  }

  const writer = writeCtx.client;
  if (writeCtx.mode === 'secret') {
    const probe = await probeWriteKeyCapability(cfg.url, cfg.secretKey, cfg.writeKeyKind);
    if (!probe.valid) {
      return {
        ok: false,
        results: SUPABASE_TABLES.filter((t) => Array.isArray(collections[t]) && collections[t]!.length > 0).map(
          (table) => ({
            table,
            attempted: collections[table]!.length,
            pushed: 0,
            error: probe.message,
          })
        ),
        totalPushed: 0,
        writeKeyKind: cfg.writeKeyKind,
        error: probe.message,
      };
    }
  }

  const results: SupabaseTablePushResult[] = [];
  let totalPushed = 0;
  let globalFirstError: string | undefined;

  const PROTECTED_IMAGE_FIELDS: Partial<Record<SupabaseTableName, string[]>> = {
    app_settings: ['logoUrl', 'faviconUrl', 'heroBannerUrl', 'backgroundImageUrl', 'playerLogoUrl'],
    public_profiles: ['avatarUrl', 'coverUrl'],
    artist_profiles: ['avatarUrl', 'coverUrl'],
  };

  for (const [rawTable, rawItems] of Object.entries(collections)) {
    if (!isValidSupabaseTable(rawTable) || !Array.isArray(rawItems)) continue;
    let itemsToMap = rawItems
      .slice(0, 1000)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));

    const protectedFields = PROTECTED_IMAGE_FIELDS[rawTable];
    if (protectedFields && itemsToMap.length > 0) {
      const idsToCheck = Array.from(
        new Set(
          itemsToMap
            .filter((item) => {
              const id = String(item.id || item.uid || '').trim();
              if (!id) return false;
              if (rawTable === 'app_settings' && id !== 'admin_settings') return false;
              return true;
            })
            .map((item) => String(item.id || item.uid || '').trim())
        )
      );
      const existingById = new Map<string, Record<string, unknown>>();
      for (let i = 0; i < idsToCheck.length; i += 100) {
        const idChunk = idsToCheck.slice(i, i + 100);
        const { data: exRows } = await writer
          .from(rawTable)
          .select('id,payload')
          .in('id', idChunk);
        if (Array.isArray(exRows)) {
          for (const ex of exRows as Array<{ id?: string; payload?: Record<string, unknown> | null }>) {
            const eid = String(ex?.id || '').trim();
            if (eid && ex?.payload && typeof ex.payload === 'object') {
              existingById.set(eid, ex.payload);
            }
          }
        }
      }
      itemsToMap = itemsToMap.map((item) => {
        const id = String(item.id || item.uid || '').trim();
        const explicitClears = new Set<string>(
          Array.isArray(item._explicitClearFields)
            ? item._explicitClearFields.map((f) => String(f || '').trim())
            : []
        );
        const cleaned: Record<string, unknown> = { ...item };
        delete cleaned._explicitClearFields;
        const existing = existingById.get(id);
        if (!existing) return cleaned;
        if (rawTable === 'app_settings' && id !== 'admin_settings') return cleaned;
        for (const field of protectedFields) {
          if (explicitClears.has(field)) continue;
          const existingVal = typeof existing[field] === 'string' ? (existing[field] as string).trim() : '';
          const incomingVal = typeof cleaned[field] === 'string' ? (cleaned[field] as string).trim() : '';
          if (existingVal && !incomingVal) {
            cleaned[field] = existingVal;
          }
        }
        return cleaned;
      });
    }

    const rows = itemsToMap
      .map((item) => mapRecordToSupabaseRow(rawTable, item))
      .filter((r): r is Record<string, unknown> => r !== null);

    if (rows.length === 0) {
      results.push({ table: rawTable, attempted: 0, pushed: 0 });
      continue;
    }

    let pushed = 0;
    let firstError: string | undefined;
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const { error } = await writer.from(rawTable).upsert(chunk, { onConflict: 'id' });
      if (error) {
        // Fallback: if schema has a column mismatch, retry with core (id, payload, updated_at)
        if (error.code === 'PGRST204' || error.code === '42703') {
          const minimalChunk = chunk.map((r) => ({
            id: r.id,
            payload: r.payload,
            updated_at: r.updated_at,
          }));
          const retry = await writer.from(rawTable).upsert(minimalChunk, { onConflict: 'id' });
          if (!retry.error) {
            pushed += chunk.length;
            continue;
          }
          const formatted = formatSupabaseError(retry.error);
          firstError = firstError || formatted;
          globalFirstError = globalFirstError || `${rawTable}: ${formatted}`;
          continue;
        }
        const formatted = formatSupabaseError(error);
        const rlsHint =
          writeCtx.mode === 'user_jwt' &&
          (error.code === '42501' || /row-level security|permission denied/i.test(error.message || ''))
            ? ' Run the One-Time SQL in Admin -> Supabase Sync or sign into Supabase Auth with an authorized email.'
            : '';
        firstError = firstError || `${formatted}${rlsHint}`;
        globalFirstError = globalFirstError || `${rawTable}: ${formatted}${rlsHint}`;
      } else {
        pushed += chunk.length;
      }
    }
    totalPushed += pushed;
    results.push({
      table: rawTable,
      attempted: rows.length,
      pushed,
      ...(firstError ? { error: firstError } : {}),
    });
  }

  return {
    ok: results.every((r) => !r.error),
    results,
    totalPushed,
    writeKeyKind: cfg.writeKeyKind,
    ...(globalFirstError ? { error: globalFirstError } : {}),
  };
}

export async function deleteRowFromSupabase(
  table: SupabaseTableName,
  id: string,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!isValidSupabaseTable(table) || !id.trim()) {
    return { ok: false, error: 'Invalid table or ID.' };
  }
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return {
      ok: false,
      error:
        'Supabase delete requires either SUPABASE_SECRET_KEY on the server or an active Supabase sign-in session in Admin -> Supabase Sync.',
    };
  }
  const { error } = await writeCtx.client.from(table).delete().eq('id', id.trim());
  if (error) {
    const formatted = formatSupabaseError(error);
    const rlsHint =
      writeCtx.mode === 'user_jwt' &&
      (error.code === '42501' || /row-level security|permission denied/i.test(error.message || ''))
        ? ' Run the One-Time SQL in Admin -> Supabase Sync to allow deletes for authenticated users.'
        : '';
    return { ok: false, error: `${formatted}${rlsHint}` };
  }
  return { ok: true };
}

export async function fetchExistingSupabasePayload(
  table: SupabaseTableName,
  id: string,
  options?: { userAccessToken?: string }
): Promise<Record<string, unknown> | null> {
  if (!isValidSupabaseTable(table) || !id.trim()) return null;
  const reader = resolveReadClient(options?.userAccessToken);
  if (!reader) return null;
  const { data, error } = await reader
    .from(table)
    .select('id,payload')
    .eq('id', id.trim())
    .maybeSingle();
  if (error || !data) return null;
  const payload = (data as { payload?: unknown }).payload;
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
}

const STORAGE_MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.mpga': 'audio/mpeg',
  '.mp2': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.wave': 'audio/wav',
  '.bwf': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.amr': 'audio/amr',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mpg': 'video/mpeg',
};

const MAX_BUCKET_FILE_SIZE_BYTES = 200 * 1024 * 1024;
let ensuredBucketOk = false;

export function getSupabasePublicMediaUrl(filename: string): string | null {
  const cfg = getServerSupabaseConfig();
  const cleanName = path.basename(filename.trim());
  if (!cfg.configured || !cleanName || cleanName === '.' || cleanName === '..') return null;
  return `${cfg.url}/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/${encodeURIComponent(cleanName)}`;
}

export async function ensureSupabaseMediaBucket(
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (ensuredBucketOk) return { ok: true };
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) return { ok: false, error: 'Supabase write access not configured.' };
  // Authenticated user JWTs cannot list or create buckets under Supabase RLS — skip straight to object upload
  if (writeCtx.mode === 'user_jwt') {
    return { ok: true };
  }
  const writer = writeCtx.client;
  try {
    const { data: buckets, error: listErr } = await writer.storage.listBuckets();
    if (!listErr && Array.isArray(buckets) && buckets.some((b) => b.name === SUPABASE_MEDIA_BUCKET)) {
      ensuredBucketOk = true;
      return { ok: true };
    }
    const { error: createErr } = await writer.storage.createBucket(SUPABASE_MEDIA_BUCKET, {
      public: true,
      fileSizeLimit: MAX_BUCKET_FILE_SIZE_BYTES,
    });
    const createMsg = String(createErr?.message || '').toLowerCase();
    if (createErr && !createMsg.includes('already exists') && !createMsg.includes('duplicate')) {
      // Retry without explicit fileSizeLimit in case the Supabase plan caps per-object size below 200 MB
      const { error: fallbackErr } = await writer.storage.createBucket(SUPABASE_MEDIA_BUCKET, {
        public: true,
      });
      const fallbackMsg = String(fallbackErr?.message || '').toLowerCase();
      if (fallbackErr && !fallbackMsg.includes('already exists') && !fallbackMsg.includes('duplicate')) {
        // Proceed anyway if permission/RLS blocks bucket metadata so the object upload itself reports the true error
        if (/permission|row-level security|not authorized|unauthorized/i.test(fallbackMsg || createMsg)) {
          return { ok: true };
        }
        return { ok: false, error: fallbackErr.message || createErr.message };
      }
    }
    ensuredBucketOk = true;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function putBufferToSupabaseStorage(
  filename: string,
  buffer: Buffer,
  mimeType?: string,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; publicUrl?: string; error?: string }> {
  const cleanName = path.basename(filename.trim());
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    return { ok: false, error: 'Invalid filename.' };
  }
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return { ok: false, error: 'Supabase write access not configured.' };
  }
  const bucketRes = await ensureSupabaseMediaBucket(options);
  if (!bucketRes.ok) return { ok: false, error: bucketRes.error };
  const ext = path.extname(cleanName).toLowerCase();
  const normalizedRawMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  const contentType =
    normalizedRawMime === 'audio/mp3' || normalizedRawMime === 'audio/x-mpeg' || normalizedRawMime === 'audio/x-mp3' || normalizedRawMime === 'audio/mpeg3' || normalizedRawMime === 'audio/x-mpeg-3'
      ? 'audio/mpeg'
      : normalizedRawMime === 'audio/x-wav' || normalizedRawMime === 'audio/wave' || normalizedRawMime === 'audio/vnd.wave' || normalizedRawMime === 'audio/x-pn-wav' || normalizedRawMime === 'audio/x-wave'
        ? 'audio/wav'
        : normalizedRawMime && normalizedRawMime !== 'application/octet-stream'
          ? normalizedRawMime
          : STORAGE_MIME_MAP[ext] || 'application/octet-stream';

  let lastError = 'Upload to Supabase Storage failed.';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { error } = await writeCtx.client.storage
        .from(SUPABASE_MEDIA_BUCKET)
        .upload(cleanName, buffer, {
          contentType,
          upsert: true,
          cacheControl: '31536000',
        });
      if (!error) {
        return { ok: true, publicUrl: getSupabasePublicMediaUrl(cleanName) || undefined };
      }
      lastError = error.message || lastError;
      if (/bucket not found/i.test(lastError)) {
        ensuredBucketOk = false;
        await ensureSupabaseMediaBucket(options);
      } else if (/mime type|not allowed|too large|exceeded|unauthorized|permission|row-level security/i.test(lastError)) {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
  return { ok: false, error: lastError };
}

export async function getBufferFromSupabaseStorage(
  filename: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const publicUrl = getSupabasePublicMediaUrl(filename);
  if (!publicUrl) return null;
  try {
    const res = await fetch(publicUrl, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const buffer = Buffer.from(arr);
    if (buffer.length === 0) return null;
    const ext = path.extname(filename).toLowerCase();
    const headerType = res.headers.get('content-type') || '';
    const mimeType =
      headerType && headerType !== 'application/octet-stream'
        ? headerType
        : STORAGE_MIME_MAP[ext] || 'application/octet-stream';
    return { buffer, mimeType };
  } catch {
    return null;
  }
}

export async function deleteObjectFromSupabaseStorage(
  filename: string,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; error?: string }> {
  const cleanName = path.basename(filename.trim());
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    return { ok: false, error: 'Invalid filename.' };
  }
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return { ok: false, error: 'Supabase write access is not configured.' };
  }
  try {
    const { error } = await writeCtx.client.storage.from(SUPABASE_MEDIA_BUCKET).remove([cleanName]);
    if (error && !String(error.message || '').toLowerCase().includes('not found')) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function sanitizeStorageObjectPath(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) return null;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.some((p) => p === '.' || p === '..' || !/^[a-zA-Z0-9._\-]+$/.test(p))) return null;
  return parts.join('/');
}

export async function createSignedUploadUrlInSupabase(
  filename: string,
  options?: { userAccessToken?: string }
): Promise<{
  ok: boolean;
  signedUrl?: string;
  token?: string;
  path?: string;
  publicUrl?: string;
  error?: string;
}> {
  const cleanName = path.basename(filename.trim());
  if (!cleanName || cleanName === '.' || cleanName === '..' || !/^[a-zA-Z0-9._\-]+$/.test(cleanName)) {
    return { ok: false, error: 'Invalid filename.' };
  }
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return { ok: false, error: 'Supabase write access not configured.' };
  }
  const bucketRes = await ensureSupabaseMediaBucket(options);
  if (!bucketRes.ok) return { ok: false, error: bucketRes.error };
  try {
    const { data, error } = await writeCtx.client.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .createSignedUploadUrl(cleanName, { upsert: true });
    if (error || !data?.signedUrl) {
      return { ok: false, error: error?.message || 'Failed to create signed upload URL.' };
    }
    return {
      ok: true,
      signedUrl: data.signedUrl,
      token: data.token,
      path: data.path || cleanName,
      publicUrl: getSupabasePublicMediaUrl(cleanName) || undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function putSupabaseStorageObjectAtPath(
  objectPath: string,
  buffer: Buffer,
  mimeType = 'application/octet-stream',
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; error?: string }> {
  const safePath = sanitizeStorageObjectPath(objectPath);
  if (!safePath) return { ok: false, error: 'Invalid storage object path.' };
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) return { ok: false, error: 'Supabase write access not configured.' };
  const bucketRes = await ensureSupabaseMediaBucket(options);
  if (!bucketRes.ok) return { ok: false, error: bucketRes.error };
  let lastError = 'Chunk staging failed.';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { error } = await writeCtx.client.storage
        .from(SUPABASE_MEDIA_BUCKET)
        .upload(safePath, buffer, { contentType: mimeType, upsert: true, cacheControl: '300' });
      if (!error) return { ok: true };
      lastError = error.message || lastError;
      if (/bucket not found/i.test(lastError)) {
        ensuredBucketOk = false;
        await ensureSupabaseMediaBucket(options);
      } else if (/mime type|not allowed|too large|exceeded|unauthorized|permission|row-level security/i.test(lastError)) {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return { ok: false, error: lastError };
}

export async function getSupabaseStorageObjectAtPath(
  objectPath: string,
  options?: { userAccessToken?: string }
): Promise<Buffer | null> {
  const safePath = sanitizeStorageObjectPath(objectPath);
  if (!safePath) return null;
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) return null;
  try {
    const { data, error } = await writeCtx.client.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .download(safePath);
    if (error || !data) return null;
    const arr = await data.arrayBuffer();
    const buf = Buffer.from(arr);
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

export async function removeSupabaseStoragePaths(
  objectPaths: string[],
  options?: { userAccessToken?: string }
): Promise<void> {
  const safePaths = objectPaths
    .map((p) => sanitizeStorageObjectPath(p))
    .filter((p): p is string => Boolean(p));
  if (safePaths.length === 0) return;
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) return;
  try {
    await writeCtx.client.storage.from(SUPABASE_MEDIA_BUCKET).remove(safePaths);
  } catch {
    // Best-effort cleanup
  }
}


export async function listSupabaseRows(
  table: SupabaseTableName,
  limit = 500,
  options?: { userAccessToken?: string }
): Promise<Array<Record<string, unknown>>> {
  if (!isValidSupabaseTable(table)) return [];
  const reader = resolveReadClient(options?.userAccessToken);
  if (!reader) return [];
  try {
    const { data, error } = await reader
      .from(table)
      .select('id,payload,updated_at')
      .limit(Math.min(Math.max(1, limit), 1000));
    if (error || !Array.isArray(data)) return [];
    return data
      .map((row): Record<string, unknown> | null => {
        const rec = row as { id?: string; payload?: unknown; updated_at?: string };
        const p =
          rec.payload && typeof rec.payload === 'object' && !Array.isArray(rec.payload)
            ? (rec.payload as Record<string, unknown>)
            : {};
        const resolvedId = String(p.id || p.uid || rec.id || '').trim();
        return resolvedId ? { ...p, id: resolvedId } : null;
      })
      .filter((r): r is Record<string, unknown> => r !== null);
  } catch {
    return [];
  }
}

export async function migrateLocalUploadsToSupabaseStorage(
  uploadsDir: string
): Promise<{ ok: boolean; uploaded: string[]; skipped: string[]; errors: string[] }> {
  const uploaded: string[] = [];
  const skipped: string[] = [];
  const errors: string[] = [];
  const writer = getSupabaseWriteClient();
  if (!writer) {
    return { ok: false, uploaded, skipped, errors: ['Server write key not configured.'] };
  }
  if (!fs.existsSync(uploadsDir)) {
    return { ok: true, uploaded, skipped, errors };
  }
  const bucketRes = await ensureSupabaseMediaBucket();
  if (!bucketRes.ok) {
    return { ok: false, uploaded, skipped, errors: [bucketRes.error || 'Could not ensure media bucket.'] };
  }
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(uploadsDir);
  } catch (err) {
    return { ok: false, uploaded, skipped, errors: [err instanceof Error ? err.message : String(err)] };
  }
  for (const name of entries) {
    if (!/^[a-zA-Z0-9._\-]+$/.test(name)) continue;
    const fullPath = path.resolve(uploadsDir, name);
    if (!fullPath.startsWith(path.resolve(uploadsDir) + path.sep)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size <= 0) continue;
      // Check if already exists publicly to avoid redundant uploads on every restart
      const existingUrl = getSupabasePublicMediaUrl(name);
      if (existingUrl) {
        const head = await fetch(existingUrl, { method: 'HEAD', signal: AbortSignal.timeout(5_000) }).catch(() => null);
        if (head && head.ok) {
          skipped.push(name);
          continue;
        }
      }
      const buf = fs.readFileSync(fullPath);
      const res = await putBufferToSupabaseStorage(name, buf);
      if (res.ok) uploaded.push(name);
      else errors.push(`${name}: ${res.error || 'upload failed'}`);
    } catch (err) {
      errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { ok: errors.length === 0, uploaded, skipped, errors };
}

export async function syncAdminUserToSupabaseAuth(
  email: string,
  password: string
): Promise<{ ok: boolean; user?: { id: string; email: string }; action?: 'created' | 'updated'; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'A valid verified administrator email is required.' };
  }
  if (!password || password.length < 8) {
    return { ok: false, error: 'Choose a password with at least 8 characters.' };
  }
  const writer = getSupabaseWriteClient();
  if (!writer) {
    return {
      ok: false,
      error: 'Server write key is not configured on this host. Use Create Account or Reset Password below instead.',
    };
  }
  try {
    // Check if the verified admin email already exists in Supabase Auth
    let existingUserId: string | null = null;
    for (let page = 1; page <= 5; page += 1) {
      const { data: listed, error: listErr } = await writer.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (listErr) break;
      const users = listed?.users || [];
      const match = users.find((u) => (u.email || '').trim().toLowerCase() === cleanEmail);
      if (match?.id) {
        existingUserId = match.id;
        break;
      }
      if (users.length < 200) break;
    }

    if (existingUserId) {
      const { data, error } = await writer.auth.admin.updateUserById(existingUserId, {
        password,
        email_confirm: true,
      });
      if (error || !data.user) {
        return { ok: false, error: error?.message || 'Unable to update Supabase Auth account.' };
      }
      return {
        ok: true,
        action: 'updated',
        user: { id: data.user.id, email: data.user.email || cleanEmail },
      };
    }

    const { data, error } = await writer.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
    });
    if (error || !data.user) {
      return { ok: false, error: error?.message || 'Unable to create Supabase Auth account.' };
    }
    return {
      ok: true,
      action: 'created',
      user: { id: data.user.id, email: data.user.email || cleanEmail },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to sync administrator account to Supabase Auth.',
    };
  }
}

export async function readEncryptedServerConfigFromSupabase(
  configId: string,
  options?: { userAccessToken?: string }
): Promise<string | null> {
  const cleanId = configId.trim().toLowerCase();
  if (!/^[a-z0-9_\-]{1,64}$/.test(cleanId)) return null;

  const writer = getSupabaseWriteClient();
  if (writer) {
    try {
      const { data, error } = await writer
        .from('server_config')
        .select('encrypted_payload')
        .eq('id', cleanId)
        .maybeSingle();
      if (!error && data) {
        const encrypted = (data as { encrypted_payload?: unknown }).encrypted_payload;
        if (typeof encrypted === 'string' && encrypted.trim()) return encrypted.trim();
      }
    } catch {
      // Fall through to app_settings encrypted slot
    }
  }

  try {
    const appRow = await fetchExistingSupabasePayload(
      'app_settings',
      `server_config_${cleanId}`,
      options
    );
    const encrypted = appRow?.encryptedPayload;
    return typeof encrypted === 'string' && encrypted.trim() ? encrypted.trim() : null;
  } catch {
    return null;
  }
}

export async function writeEncryptedServerConfigToSupabase(
  configId: string,
  encryptedPayload: string,
  updatedBy: string,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; backend?: string; error?: string }> {
  const cleanId = configId.trim().toLowerCase();
  if (!/^[a-z0-9_\-]{1,64}$/.test(cleanId)) {
    return { ok: false, error: 'Invalid server config identifier.' };
  }
  if (!encryptedPayload || encryptedPayload.length > 24_000) {
    return { ok: false, error: 'Encrypted config payload is empty or too large.' };
  }

  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return {
      ok: false,
      error:
        'Supabase write access is not configured. Save SUPABASE_SECRET_KEY or sign into Supabase in Admin -> Supabase Sync.',
    };
  }

  const nowIso = new Date().toISOString();
  const safeUpdatedBy = (updatedBy || 'admin').slice(0, 128);

  // 1. Prefer dedicated server_config table when server secret key is configured
  if (writeCtx.mode === 'secret') {
    try {
      const { error } = await writeCtx.client.from('server_config').upsert(
        [
          {
            id: cleanId,
            encrypted_payload: encryptedPayload,
            updated_by: safeUpdatedBy,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'id' }
      );
      if (!error) {
        return { ok: true, backend: 'supabase_server_config' };
      }
      const errTxt = `${error.code || ''} ${error.message || ''}`.toLowerCase();
      const missingServerConfigTable =
        errTxt.includes('42p01') ||
        errTxt.includes('pgrst205') ||
        errTxt.includes('does not exist') ||
        errTxt.includes('schema cache') ||
        errTxt.includes('relation');
      if (!missingServerConfigTable) {
        // Still attempt encrypted app_settings fallback below so settings persist
        console.warn(`[supabase/server_config] ${error.message}`);
      }
    } catch {
      // Fall through to encrypted app_settings storage
    }
  }

  // 2. Fallback to AES-256-GCM encrypted slot inside Supabase app_settings
  try {
    const slotId = `server_config_${cleanId}`;
    const payload = {
      id: slotId,
      encryptedPayload,
      updatedBy: safeUpdatedBy,
      updatedAt: nowIso,
    };
    const { error } = await writeCtx.client.from('app_settings').upsert(
      [
        {
          id: slotId,
          payload,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );
    if (!error) {
      return { ok: true, backend: 'supabase_encrypted' };
    }
    return { ok: false, error: formatSupabaseError(error) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function upsertLipilaTransactionRowInSupabase(
  tx: Record<string, unknown>,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; missingTable?: boolean; error?: string }> {
  const ref = asString(tx.paymentReference || tx.id, '').trim();
  if (!ref) return { ok: false, error: 'Missing paymentReference.' };
  const writeCtx = resolveWriteClient(options?.userAccessToken);
  if (!writeCtx) {
    return { ok: false, error: 'Supabase write access not configured.' };
  }
  try {
    const cleanPayload = sanitizeJsonPayload(tx, ref);
    const { error } = await writeCtx.client.from('lipila_transactions').upsert(
      [
        {
          id: ref,
          payment_reference: ref,
          provider_transaction_id: asString(tx.providerTransactionId, '').slice(0, 160) || null,
          user_id: asString(tx.userId, '').slice(0, 160) || null,
          user_email: asString(tx.userEmail, '').slice(0, 240) || null,
          upload_id: asString(tx.uploadId, '').slice(0, 160) || null,
          upload_type: asString(tx.uploadType || tx.kind, 'song').slice(0, 40),
          title: asString(tx.title, '').slice(0, 240) || null,
          amount: asNumber(tx.amount, 0),
          currency: asString(tx.currency, 'ZMW').slice(0, 12),
          payment_method: asString(tx.paymentMethod, '').slice(0, 80) || null,
          phone_number: asString(tx.phoneNumber || tx.maskedPhone, '').slice(0, 60) || null,
          status: asString(tx.status, 'pending').slice(0, 40),
          workflow_status: asString(tx.workflowStatus, 'PENDING_PAYMENT').slice(0, 40),
          failure_reason: asString(tx.failureReason || tx.mediaError, '').slice(0, 480) || null,
          payload: cleanPayload,
          created_at: asIsoTimestamp(tx.createdAt),
          updated_at: asIsoTimestamp(tx.updatedAt || tx.createdAt),
        },
      ],
      { onConflict: 'id' }
    );
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return { ok: false, missingTable: true, error: error.message };
      }
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function listLipilaTransactionRowsFromSupabase(
  limitCount = 2000,
  options?: { userAccessToken?: string }
): Promise<{ ok: boolean; rows: Record<string, unknown>[]; missingTable?: boolean }> {
  const reader = resolveReadClient(options?.userAccessToken);
  if (!reader) return { ok: false, rows: [] };
  try {
    const { data, error } = await reader
      .from('lipila_transactions')
      .select('id,payload,status,workflow_status,failure_reason,provider_transaction_id,updated_at')
      .order('updated_at', { ascending: false })
      .limit(Math.min(Math.max(1, limitCount), 5000));
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return { ok: false, rows: [], missingTable: true };
      }
      return { ok: false, rows: [] };
    }
    const rows: Record<string, unknown>[] = [];
    for (const row of data || []) {
      const r = row as {
        id?: string;
        payload?: unknown;
        status?: string;
        workflow_status?: string;
        failure_reason?: string;
        provider_transaction_id?: string;
        updated_at?: string;
      };
      const base =
        r.payload && typeof r.payload === 'object' && !Array.isArray(r.payload)
          ? { ...(r.payload as Record<string, unknown>) }
          : {};
      const resolvedId = asString(base.paymentReference || base.id || r.id, '').trim();
      if (!resolvedId) continue;
      rows.push({
        ...base,
        id: resolvedId,
        paymentReference: resolvedId,
        ...(r.status && !base.status ? { status: r.status } : {}),
        ...(r.workflow_status && !base.workflowStatus ? { workflowStatus: r.workflow_status } : {}),
        ...(r.failure_reason && !base.failureReason ? { failureReason: r.failure_reason } : {}),
        ...(r.provider_transaction_id && !base.providerTransactionId
          ? { providerTransactionId: r.provider_transaction_id }
          : {}),
        ...(r.updated_at && !base.updatedAt ? { updatedAt: r.updated_at } : {}),
      });
    }
    return { ok: true, rows };
  } catch {
    return { ok: false, rows: [] };
  }
}

