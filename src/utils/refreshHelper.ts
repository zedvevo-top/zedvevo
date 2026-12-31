export interface PostUploadShareCard {
  type: 'song' | 'video';
  id: string;
  slug: string;
  title: string;
  artistName: string;
  featuring?: string;
  views: number;
  imageUrl?: string;
  shareUrl: string;
  publishedAt: string;
}

const POST_UPLOAD_CARD_KEY = 'zedvevo_post_upload_share_card_v1';
const STALE_DATA_LOCAL_KEYS = [
  'zedvevo_catalog_cache_v1',
  'zedvevo_fb_feed_cache_v1',
];
const ACTIVE_BUILD_ID_KEY = 'zedvevo_active_build_id_v1';

export function scrollWindowToTop(): void {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  } catch {
    window.scrollTo(0, 0);
  }
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
}

export function getStoredBuildId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_BUILD_ID_KEY);
  } catch {
    return null;
  }
}

export function setStoredBuildId(buildId: string): void {
  if (typeof window === 'undefined' || !buildId) return;
  try {
    window.localStorage.setItem(ACTIVE_BUILD_ID_KEY, buildId);
  } catch {
    // Ignore restricted localStorage
  }
}

/**
 * Removes persisted data snapshots from localStorage when a new build deploys or user saves content.
 * Preserves Firebase Auth session (IndexedDB) and harmless UI/playback preferences.
 */
export function clearStaleLocalDataCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of STALE_DATA_LOCAL_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted localStorage
  }
}

export function broadcastLiveDataSync(reason = 'sync'): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('zedvevo:data-refresh', { detail: { reason, ts: Date.now() } }));
  } catch {
    // Ignore environments without CustomEvent
  }
  try {
    if ('BroadcastChannel' in window) {
      const ch = new window.BroadcastChannel('zedvevo_live_sync');
      ch.postMessage({ type: 'sync', reason, ts: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore unsupported BroadcastChannel
  }
}

/**
 * Clears browser Cache Storage entries and optionally clears localStorage data snapshots.
 * Routine tab-focus refreshes keep the SWR snapshot intact so data paints in ~0.01s while live listeners sync in background.
 */
export async function purgeStaleBrowserCaches(clearAll = true, clearLocalSnapshots = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (clearLocalSnapshots) {
    clearStaleLocalDataCaches();
  }
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      if (keys.length > 0) {
        await Promise.all(
          keys
            .filter((key) => clearAll || key.startsWith('zedvevo'))
            .map((key) => window.caches.delete(key).catch(() => false))
        );
      }
    }
  } catch {
    // Ignore unsupported Cache Storage environments
  }
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            reg.active?.postMessage({ type: 'CLEAR_CACHES' });
            await reg.update();
          } catch {
            // Ignore SW update issues
          }
        })
      );
    }
  } catch {
    // Ignore SW update issues
  }
}

/**
 * Scrolls to top, clears browser caches & stale localStorage snapshots, notifies other tabs,
 * and dispatches an immediate live data refresh (plus reloads when needed without interrupting media).
 */
export function triggerPostSaveRefresh(options?: {
  delayMs?: number;
  redirectUrl?: string;
  forceReload?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  scrollWindowToTop();
  void purgeStaleBrowserCaches(true, false);
  broadcastLiveDataSync('post-save');

  const delayMs = options?.delayMs ?? 900;
  const redirectUrl = options?.redirectUrl;
  const forceReload = Boolean(options?.forceReload);

  window.setTimeout(() => {
    scrollWindowToTop();
    if (redirectUrl) {
      window.location.assign(redirectUrl);
      return;
    }
    const isMediaPlaying =
      !forceReload &&
      Array.from(document.querySelectorAll('audio, video')).some(
        (el) => !(el as HTMLMediaElement).paused
      );
    if (!isMediaPlaying) {
      window.location.reload();
    }
  }, delayMs);
}

const POST_UPLOAD_TTL_MS = 20 * 60 * 1000;

export function savePostUploadShareCard(card: PostUploadShareCard): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify({
    ...card,
    publishedAt: card.publishedAt || new Date().toISOString(),
  });
  try {
    window.sessionStorage.setItem(POST_UPLOAD_CARD_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
  try {
    window.localStorage.setItem(POST_UPLOAD_CARD_KEY, serialized);
  } catch {
    // Ignore storage quota errors
  }
}

export function readPostUploadShareCard(): PostUploadShareCard | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(POST_UPLOAD_CARD_KEY);
  } catch {
    raw = null;
  }
  if (!raw) {
    try {
      raw = window.localStorage.getItem(POST_UPLOAD_CARD_KEY);
    } catch {
      raw = null;
    }
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PostUploadShareCard>;
    if (!parsed || !parsed.title || !parsed.shareUrl || (parsed.type !== 'song' && parsed.type !== 'video')) {
      return null;
    }
    const publishedMs = parsed.publishedAt ? Date.parse(parsed.publishedAt) : NaN;
    if (Number.isFinite(publishedMs) && Date.now() - publishedMs > POST_UPLOAD_TTL_MS) {
      clearPostUploadShareCard();
      return null;
    }
    return {
      type: parsed.type,
      id: String(parsed.id || ''),
      slug: String(parsed.slug || ''),
      title: String(parsed.title),
      artistName: String(parsed.artistName || 'Zedvevo Artist'),
      featuring: typeof parsed.featuring === 'string' && parsed.featuring.trim() ? parsed.featuring.trim() : undefined,
      views: typeof parsed.views === 'number' && Number.isFinite(parsed.views) ? parsed.views : 0,
      imageUrl: typeof parsed.imageUrl === 'string' ? parsed.imageUrl : undefined,
      shareUrl: String(parsed.shareUrl),
      publishedAt: String(parsed.publishedAt || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function clearPostUploadShareCard(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(POST_UPLOAD_CARD_KEY);
  } catch {
    // Ignore storage errors
  }
  try {
    window.localStorage.removeItem(POST_UPLOAD_CARD_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof window === 'undefined' || !text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

