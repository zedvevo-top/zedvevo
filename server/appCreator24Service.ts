import crypto from 'crypto';
import {
  fetchExistingSupabasePayload,
  getSupabaseWriteClient,
  readEncryptedServerConfigFromSupabase,
  writeEncryptedServerConfigToSupabase,
} from './supabaseService.ts';

export interface AppCreator24Config {
  enabled: boolean;
  appId: string;
  appName: string;
  packageName: string;
  allowWebViewDownloads: boolean;
  allowExternalFeeds: boolean;
  pushWebhookUrl: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ConnectedPhoneDevice {
  deviceId: string;
  appId?: string;
  ac24UserId?: string;
  userId?: string;
  userEmail?: string;
  platform: 'appcreator24_android' | 'android_webview' | 'ios_webview' | 'pwa' | 'web';
  deviceModel?: string;
  appVersion?: string;
  pushToken?: string;
  currentTab?: string;
  firstConnectedAt: string;
  lastSeenAt: string;
  userAgent?: string;
}

const SUPABASE_AC24_CONFIG_KEY = 'appcreator24_config_v1';
const SUPABASE_AC24_DEVICES_KEY = 'appcreator24_devices_v1';
const ENCRYPTED_AC24_SECRET_KEY = 'appcreator24_secrets_v1';
const MAX_CONNECTED_DEVICES = 300;
const DEVICE_ONLINE_WINDOW_MS = 120_000;

const DEFAULT_CONFIG: AppCreator24Config = {
  enabled: true,
  appId: '',
  appName: 'Zedvevo',
  packageName: '',
  allowWebViewDownloads: true,
  allowExternalFeeds: true,
  pushWebhookUrl: '',
  hasApiKey: false,
  apiKeyHint: '',
  updatedAt: new Date(0).toISOString(),
};

let configHydrated = false;
let configHydratePromise: Promise<void> | null = null;
let devicesHydrated = false;
let devicesHydratePromise: Promise<void> | null = null;

let currentConfig: AppCreator24Config = { ...DEFAULT_CONFIG };
let storedApiKeyPlain = '';
let connectedDevices: Record<string, ConnectedPhoneDevice> = {};
let devicesPersistTimer: ReturnType<typeof setTimeout> | null = null;

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

function getSecretsEncryptionKey(): Buffer {
  const seed =
    process.env.UPLOAD_AUTH_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.FIREBASE_PRIVATE_KEY ||
    'zedvevo-ac24-fallback-key';
  return crypto.createHash('sha256').update(`ac24:${seed}`).digest();
}

function encryptSecretString(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretsEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(value, 'utf8')), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptSecretString(payload: string): string | null {
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getSecretsEncryptionKey(),
      Buffer.from(parts[0], 'base64')
    );
    decipher.setAuthTag(Buffer.from(parts[1], 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parts[2], 'base64')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

export function isValidHttpsWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true; // Empty is allowed (clears webhook)
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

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

async function hydrateConfig(): Promise<void> {
  if (configHydrated) return;
  if (configHydratePromise) return configHydratePromise;
  configHydratePromise = (async () => {
    try {
      const [row, encSecret] = await Promise.all([
        fetchExistingSupabasePayload('app_settings', SUPABASE_AC24_CONFIG_KEY).catch(() => null),
        readEncryptedServerConfigFromSupabase(ENCRYPTED_AC24_SECRET_KEY).catch(() => null),
      ]);
      if (row && typeof row === 'object') {
        const r = row as Partial<AppCreator24Config>;
        currentConfig = {
          enabled: r.enabled !== false,
          appId: typeof r.appId === 'string' ? r.appId : '',
          appName: typeof r.appName === 'string' && r.appName.trim() ? r.appName : 'Zedvevo',
          packageName: typeof r.packageName === 'string' ? r.packageName : '',
          allowWebViewDownloads: r.allowWebViewDownloads !== false,
          allowExternalFeeds: r.allowExternalFeeds !== false,
          pushWebhookUrl: typeof r.pushWebhookUrl === 'string' ? r.pushWebhookUrl : '',
          hasApiKey: Boolean(r.hasApiKey),
          apiKeyHint: typeof r.apiKeyHint === 'string' ? r.apiKeyHint : '',
          updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
          updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : undefined,
        };
      }
      if (encSecret) {
        const decrypted = decryptSecretString(encSecret);
        if (decrypted) {
          const parsed = JSON.parse(decrypted) as { apiKey?: string };
          if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
            storedApiKeyPlain = parsed.apiKey.trim();
            currentConfig.hasApiKey = true;
            currentConfig.apiKeyHint = maskApiKey(storedApiKeyPlain);
          }
        }
      }
      configHydrated = true;
    } catch {
      configHydrated = true;
    } finally {
      configHydratePromise = null;
    }
  })();
  return configHydratePromise;
}

async function hydrateDevices(): Promise<void> {
  if (devicesHydrated) return;
  if (devicesHydratePromise) return devicesHydratePromise;
  devicesHydratePromise = (async () => {
    try {
      const row = await fetchExistingSupabasePayload('app_settings', SUPABASE_AC24_DEVICES_KEY).catch(() => null);
      if (row && row.devices && typeof row.devices === 'object') {
        connectedDevices = {
          ...(row.devices as Record<string, ConnectedPhoneDevice>),
          ...connectedDevices,
        };
      }
      devicesHydrated = true;
    } catch {
      devicesHydrated = true;
    } finally {
      devicesHydratePromise = null;
    }
  })();
  return devicesHydratePromise;
}

function schedulePersistDevices(): void {
  if (devicesPersistTimer) return;
  devicesPersistTimer = setTimeout(() => {
    devicesPersistTimer = null;
    const sorted = Object.values(connectedDevices)
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
      .slice(0, MAX_CONNECTED_DEVICES);
    const trimmed: Record<string, ConnectedPhoneDevice> = {};
    for (const d of sorted) trimmed[d.deviceId] = d;
    connectedDevices = trimmed;
    void upsertAppSetting(SUPABASE_AC24_DEVICES_KEY, { devices: trimmed }).catch(() => {});
  }, 1_500);
}

export async function getAppCreator24Config(): Promise<AppCreator24Config> {
  await hydrateConfig();
  return { ...currentConfig };
}

export async function updateAppCreator24Config(
  patch: Partial<{
    enabled: boolean;
    appId: string;
    appName: string;
    packageName: string;
    allowWebViewDownloads: boolean;
    allowExternalFeeds: boolean;
    pushWebhookUrl: string;
    rotateApiKey: boolean;
    clearApiKey: boolean;
  }>,
  adminEmail?: string
): Promise<{ config: AppCreator24Config; newApiKey?: string }> {
  await hydrateConfig();
  const nextPushWebhook =
    typeof patch.pushWebhookUrl === 'string' ? patch.pushWebhookUrl.trim().slice(0, 400) : currentConfig.pushWebhookUrl;
  if (nextPushWebhook && !isValidHttpsWebhookUrl(nextPushWebhook)) {
    throw new Error('Push relay webhook URL must be a valid public https:// URL.');
  }

  let newApiKey: string | undefined;
  if (patch.clearApiKey) {
    storedApiKeyPlain = '';
    await writeEncryptedServerConfigToSupabase(
      ENCRYPTED_AC24_SECRET_KEY,
      encryptSecretString(JSON.stringify({ apiKey: '' })),
      adminEmail || 'admin'
    ).catch(() => {});
  } else if (patch.rotateApiKey) {
    newApiKey = `ac24_${crypto.randomBytes(20).toString('hex')}`;
    storedApiKeyPlain = newApiKey;
    await writeEncryptedServerConfigToSupabase(
      ENCRYPTED_AC24_SECRET_KEY,
      encryptSecretString(JSON.stringify({ apiKey: newApiKey })),
      adminEmail || 'admin'
    ).catch(() => {});
  }

  const cleanAppId =
    typeof patch.appId === 'string'
      ? patch.appId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40)
      : currentConfig.appId;

  currentConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : currentConfig.enabled,
    appId: cleanAppId,
    appName:
      typeof patch.appName === 'string' && patch.appName.trim()
        ? patch.appName.trim().slice(0, 60)
        : currentConfig.appName,
    packageName:
      typeof patch.packageName === 'string'
        ? patch.packageName.replace(/[^a-zA-Z0-9._]/g, '').slice(0, 100)
        : currentConfig.packageName,
    allowWebViewDownloads:
      typeof patch.allowWebViewDownloads === 'boolean'
        ? patch.allowWebViewDownloads
        : currentConfig.allowWebViewDownloads,
    allowExternalFeeds:
      typeof patch.allowExternalFeeds === 'boolean' ? patch.allowExternalFeeds : currentConfig.allowExternalFeeds,
    pushWebhookUrl: nextPushWebhook,
    hasApiKey: Boolean(storedApiKeyPlain),
    apiKeyHint: storedApiKeyPlain ? maskApiKey(storedApiKeyPlain) : '',
    updatedAt: new Date().toISOString(),
    updatedBy: adminEmail || currentConfig.updatedBy,
  };

  await upsertAppSetting(SUPABASE_AC24_CONFIG_KEY, currentConfig as unknown as Record<string, unknown>);
  return { config: { ...currentConfig }, newApiKey };
}

export async function verifyAppCreator24OptionalKey(providedKey?: string): Promise<boolean> {
  await hydrateConfig();
  if (!storedApiKeyPlain) return true; // Open if admin has not set a restricted key
  if (!providedKey || typeof providedKey !== 'string') return false;
  const a = Buffer.from(providedKey.trim(), 'utf8');
  const b = Buffer.from(storedApiKeyPlain, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function registerConnectedPhoneDevice(input: {
  deviceId: string;
  appId?: string;
  ac24UserId?: string;
  userId?: string;
  userEmail?: string;
  platform?: string;
  deviceModel?: string;
  appVersion?: string;
  pushToken?: string;
  currentTab?: string;
  userAgent?: string;
}): Promise<ConnectedPhoneDevice> {
  await hydrateDevices();
  const cleanId = input.deviceId.replace(/[^a-zA-Z0-9_.\-:]/g, '').slice(0, 96) || `phone_${Date.now()}`;
  const existing = connectedDevices[cleanId];
  const nowIso = new Date().toISOString();
  const validPlatform: ConnectedPhoneDevice['platform'] =
    input.platform === 'appcreator24_android' ||
    input.platform === 'android_webview' ||
    input.platform === 'ios_webview' ||
    input.platform === 'pwa' ||
    input.platform === 'web'
      ? input.platform
      : 'appcreator24_android';

  const record: ConnectedPhoneDevice = {
    deviceId: cleanId,
    appId: input.appId ? input.appId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40) : existing?.appId,
    ac24UserId: input.ac24UserId ? String(input.ac24UserId).slice(0, 64) : existing?.ac24UserId,
    userId: input.userId ? String(input.userId).slice(0, 128) : existing?.userId,
    userEmail: input.userEmail ? String(input.userEmail).slice(0, 160) : existing?.userEmail,
    platform: validPlatform,
    deviceModel: input.deviceModel ? String(input.deviceModel).slice(0, 100) : existing?.deviceModel,
    appVersion: input.appVersion ? String(input.appVersion).slice(0, 40) : existing?.appVersion,
    pushToken: input.pushToken ? String(input.pushToken).slice(0, 512) : existing?.pushToken,
    currentTab: input.currentTab ? String(input.currentTab).slice(0, 64) : existing?.currentTab,
    firstConnectedAt: existing?.firstConnectedAt || nowIso,
    lastSeenAt: nowIso,
    userAgent: input.userAgent ? String(input.userAgent).slice(0, 200) : existing?.userAgent,
  };
  connectedDevices[cleanId] = record;
  schedulePersistDevices();
  return record;
}

export async function getConnectedPhoneDevices(): Promise<{
  devices: Array<ConnectedPhoneDevice & { isOnline: boolean }>;
  totalConnected: number;
  onlineCount: number;
}> {
  await hydrateDevices();
  const now = Date.now();
  const list = Object.values(connectedDevices)
    .map((d) => ({
      ...d,
      isOnline: now - (Date.parse(d.lastSeenAt) || 0) <= DEVICE_ONLINE_WINDOW_MS,
    }))
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  return {
    devices: list.slice(0, 100),
    totalConnected: list.length,
    onlineCount: list.filter((d) => d.isOnline).length,
  };
}

export async function dispatchAppCreatorWebhookEvent(event: {
  type: string;
  title: string;
  body: string;
  url?: string;
}): Promise<boolean> {
  const cfg = await getAppCreator24Config();
  if (!cfg.enabled || !cfg.pushWebhookUrl || !isValidHttpsWebhookUrl(cfg.pushWebhookUrl)) {
    return false;
  }
  try {
    const res = await fetch(cfg.pushWebhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Zedvevo-Event': event.type,
        ...(cfg.appId ? { 'X-AppCreator24-AppId': cfg.appId } : {}),
      },
      body: JSON.stringify({
        source: 'zedvevo',
        appId: cfg.appId || undefined,
        event: event.type,
        title: event.title,
        message: event.body,
        url: event.url || '/',
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(6_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
