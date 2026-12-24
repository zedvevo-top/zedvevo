export interface AppCreator24ContextInfo {
  isAppCreator24: boolean;
  isAndroidWebView: boolean;
  appId: string;
  ac24UserId: string;
  deviceId: string;
  platform: 'appcreator24_android' | 'android_webview' | 'ios_webview' | 'pwa' | 'web';
}

const AC24_STORAGE_KEY = 'zedvevo_ac24_ctx_v1';
const AC24_DEVICE_ID_KEY = 'zedvevo_ac24_device_id';

function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(AC24_DEVICE_ID_KEY) || localStorage.getItem('zedvevo_visitor_id');
    if (existing && existing.trim()) {
      localStorage.setItem(AC24_DEVICE_ID_KEY, existing.trim());
      return existing.trim();
    }
    const created = `phone_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(AC24_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return `phone_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /AppCreator24/i.test(ua) ||
    (/Android/i.test(ua) && /;\s*wv\)|Version\/\d+\.\d+/i.test(ua))
  );
}

export function detectAppCreator24Context(): AppCreator24ContextInfo {
  if (typeof window === 'undefined') {
    return {
      isAppCreator24: false,
      isAndroidWebView: false,
      appId: '',
      ac24UserId: '',
      deviceId: '',
      platform: 'web',
    };
  }
  const qs = new URLSearchParams(window.location.search);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const sourceParam = (qs.get('source') || '').trim().toLowerCase();
  const ac24Param = (qs.get('ac24') || qs.get('appcreator24') || '').trim();
  const idusu = (qs.get('idusu') || qs.get('codusu') || '').trim().slice(0, 64);
  const appId = (qs.get('appId') || qs.get('appid') || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40);
  const wv = isAndroidWebView();
  const uaHasAc24 = /AppCreator24/i.test(ua);

  let persisted: Partial<AppCreator24ContextInfo> = {};
  try {
    const raw = sessionStorage.getItem(AC24_STORAGE_KEY) || localStorage.getItem(AC24_STORAGE_KEY);
    if (raw) persisted = JSON.parse(raw) as Partial<AppCreator24ContextInfo>;
  } catch {
    // Ignore storage errors
  }

  const isAppCreator24 =
    sourceParam === 'appcreator24' ||
    ac24Param === '1' ||
    ac24Param === 'true' ||
    Boolean(idusu) ||
    uaHasAc24 ||
    Boolean(persisted.isAppCreator24);

  const isStandalonePwa =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const platform: AppCreator24ContextInfo['platform'] = isAppCreator24
    ? 'appcreator24_android'
    : wv
      ? 'android_webview'
      : isStandalonePwa
        ? 'pwa'
        : 'web';

  const info: AppCreator24ContextInfo = {
    isAppCreator24,
    isAndroidWebView: wv || isAppCreator24,
    appId: appId || persisted.appId || '',
    ac24UserId: idusu || persisted.ac24UserId || '',
    deviceId: getOrCreateDeviceId(),
    platform,
  };

  if (isAppCreator24) {
    try {
      const serialized = JSON.stringify({
        isAppCreator24: true,
        appId: info.appId,
        ac24UserId: info.ac24UserId,
      });
      sessionStorage.setItem(AC24_STORAGE_KEY, serialized);
      localStorage.setItem(AC24_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage errors
    }
  }

  return info;
}

export async function pingAppCreator24Connect(opts?: {
  currentTab?: string;
  userId?: string;
  userEmail?: string;
  increment?: boolean;
}): Promise<{ ok: boolean; connected?: boolean }> {
  const ctx = detectAppCreator24Context();
  if (!ctx.isAppCreator24 && !ctx.isAndroidWebView) {
    return { ok: false };
  }
  try {
    const res = await fetch('/api/appcreator24/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: ctx.deviceId,
        appId: ctx.appId || undefined,
        ac24UserId: ctx.ac24UserId || undefined,
        userId: opts?.userId,
        userEmail: opts?.userEmail,
        platform: ctx.platform,
        currentTab: opts?.currentTab,
        increment: opts?.increment !== false,
      }),
      keepalive: true,
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; connected?: boolean };
  } catch {
    return { ok: false };
  }
}

export function installZedvevoAppCreatorWindowBridge(navigateTab: (tab: string) => void): void {
  if (typeof window === 'undefined') return;
  const ctx = detectAppCreator24Context();
  const origin = window.location.origin;
  const w = window as unknown as {
    ZedvevoAppCreator?: Record<string, unknown>;
  };
  w.ZedvevoAppCreator = {
    version: '1.0',
    context: ctx,
    endpoints: {
      manifest: `${origin}/api/appcreator24/manifest`,
      feedJson: `${origin}/api/appcreator24/feed.json`,
      songsJson: `${origin}/api/appcreator24/songs.json`,
      videosJson: `${origin}/api/appcreator24/videos.json`,
      podcastsJson: `${origin}/api/appcreator24/podcasts.json`,
      rssXml: `${origin}/api/appcreator24/rss.xml`,
      connect: `${origin}/api/appcreator24/connect`,
      notifications: `${origin}/api/appcreator24/notifications`,
    },
    connectPhone: (extra?: { userId?: string; userEmail?: string; currentTab?: string }) =>
      pingAppCreator24Connect(extra),
    openTab: (tab: string) => navigateTab(tab),
    getNotifications: async () => {
      const r = await fetch('/api/appcreator24/notifications', { cache: 'no-store' });
      return r.json();
    },
  };
}
