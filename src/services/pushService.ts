import { auth } from '../lib/supabaseAuthCompat';
import { getSupabaseAccessToken } from '../lib/supabase';

export type PushTopic = 'content' | 'admin';

export interface RecentPushAlertItem {
  id: string;
  topic: PushTopic;
  title: string;
  body: string;
  url?: string;
  image?: string;
  category: string;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

export interface PushStatsResponse {
  adminDevices: number;
  contentDevices: number;
  vapidPublicKey?: string;
  recentAlerts: RecentPushAlertItem[];
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function keysEqual(a: Uint8Array, b: ArrayBuffer | null): boolean {
  if (!b || a.byteLength !== b.byteLength) return false;
  const vb = new Uint8Array(b);
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== vb[i]) return false;
  }
  return true;
}

async function getOptionalAuthHeader(forceWait = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  try {
    if (forceWait && typeof auth.authStateReady === 'function') {
      await auth.authStateReady().catch(() => undefined);
    }
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Optional Firebase token
  }
  try {
    const sbToken = await getSupabaseAccessToken();
    if (sbToken) headers['X-Supabase-Access-Token'] = sbToken;
  } catch {
    // Optional Supabase token
  }
  return headers;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function ensureSubscribedForTopic(topic: PushTopic): Promise<{
  ok: boolean;
  error?: string;
  endpoint?: string;
}> {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
  const keyData = (await keyRes.json().catch(() => ({}))) as { publicKey?: string; error?: string };
  if (!keyRes.ok || !keyData.publicKey) {
    return { ok: false, error: keyData.error || 'Could not load push notification server key.' };
  }

  const desiredKey = urlBase64ToUint8Array(keyData.publicKey);
  let subscription = await reg.pushManager.getSubscription();
  if (subscription) {
    const currentKey = subscription.options?.applicationServerKey || null;
    if (currentKey && !keysEqual(desiredKey, currentKey)) {
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: desiredKey,
    });
  }

  const subJson = subscription.toJSON();
  const authHeaders = await getOptionalAuthHeader(true);
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({
      endpoint: subJson.endpoint,
      keys: subJson.keys,
      topic,
      deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 70) : 'Browser',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok) {
    return { ok: false, error: data.error || 'Could not register this device for push alerts.' };
  }

  try {
    window.localStorage.setItem(`zedvevo_push_${topic}`, '1');
  } catch {
    // Ignore storage errors
  }

  return { ok: true, endpoint: subJson.endpoint };
}

export async function subscribeToPushNotifications(topic: PushTopic = 'content'): Promise<{
  ok: boolean;
  error?: string;
  endpoint?: string;
}> {
  if (!isPushSupported()) {
    return { ok: false, error: 'Push notifications are not supported in this browser.' };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        error:
          permission === 'denied'
            ? 'Notifications are blocked in your browser settings. Please allow notifications for Zedvevo.'
            : 'Notification permission was dismissed.',
      };
    }
    return await ensureSubscribedForTopic(topic);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to enable push notifications.',
    };
  }
}

export async function syncPushSubscriptionIfGranted(topic: PushTopic = 'content'): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const res = await ensureSubscribedForTopic(topic);
    return res.ok;
  } catch {
    return false;
  }
}

export async function unsubscribeFromPushNotifications(topic: PushTopic = 'content'): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const sub = await getActivePushSubscription();
    const endpoint = sub?.endpoint || '';
    const authHeaders = await getOptionalAuthHeader(true);
    if (endpoint) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ endpoint, topic }),
      }).catch(() => {});
    }
    try {
      window.localStorage.removeItem(`zedvevo_push_${topic}`);
    } catch {
      // Ignore storage errors
    }
    // Only unsubscribe from browser PushManager if no other topic flag is active
    const otherTopic: PushTopic = topic === 'admin' ? 'content' : 'admin';
    let hasOther = false;
    try {
      hasOther = window.localStorage.getItem(`zedvevo_push_${otherTopic}`) === '1';
    } catch {
      hasOther = false;
    }
    if (sub && !hasOther) {
      await sub.unsubscribe().catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

export async function triggerPushEventApi(payload: {
  category: 'song' | 'video' | 'nominee' | 'registration' | 'payment' | 'membership' | 'artwork' | 'broadcast';
  title: string;
  body: string;
  url?: string;
  image?: string;
  topic?: PushTopic;
}): Promise<boolean> {
  try {
    const authHeaders = await getOptionalAuthHeader(true);
    if (!authHeaders.Authorization) return false;
    const res = await fetch('/api/push/notify-event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAdminPushStatsApi(): Promise<PushStatsResponse> {
  const authHeaders = await getOptionalAuthHeader(true);
  const res = await fetch('/api/admin/push/stats', {
    headers: { ...authHeaders },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as PushStatsResponse & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to load push notification stats.');
  return data;
}

export async function sendAdminTestPushApi(topic: PushTopic): Promise<{
  ok: boolean;
  sent: number;
  failed: number;
  pruned: number;
  targetDevices?: number;
}> {
  const authHeaders = await getOptionalAuthHeader(true);
  const res = await fetch('/api/admin/push/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ topic }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok: boolean;
    sent: number;
    failed: number;
    pruned: number;
    targetDevices?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Failed to send test push notification.');
  return data;
}

export async function fetchRecentPushAlertsApi(): Promise<RecentPushAlertItem[]> {
  try {
    const authHeaders = await getOptionalAuthHeader(false);
    const res = await fetch('/api/push/recent', {
      headers: { ...authHeaders },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { alerts?: RecentPushAlertItem[] };
    return Array.isArray(data.alerts) ? data.alerts : [];
  } catch {
    return [];
  }
}
