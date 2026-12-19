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
const ACTIVE_CACHE_PREFIX = 'zedvevo-2026-12-19-v7';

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

/**
 * Purges stale Cache Storage entries and asks active service worker to update,
 * while intentionally keeping localStorage instant-boot snapshots and Firebase Auth intact.
 */
export async function purgeStaleBrowserCaches(clearAll = false): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((key) => clearAll || key !== ACTIVE_CACHE_PREFIX)
          .map((key) => window.caches.delete(key).catch(() => false))
      );
    }
  } catch {
    // Ignore unsupported Cache Storage environments
  }
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.update().catch(() => undefined)));
    }
  } catch {
    // Ignore SW update issues
  }
}

/**
 * Scrolls to top, clears stale browser caches, and refreshes the page cleanly
 * unless audio/video playback should not be interrupted (in which case it dispatches a soft refresh).
 */
export function triggerPostSaveRefresh(options?: {
  delayMs?: number;
  redirectUrl?: string;
  forceReload?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  scrollWindowToTop();
  void purgeStaleBrowserCaches(true);

  try {
    window.dispatchEvent(new CustomEvent('zedvevo:data-refresh'));
  } catch {
    // Ignore environments without CustomEvent
  }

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

export function savePostUploadShareCard(card: PostUploadShareCard): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(POST_UPLOAD_CARD_KEY, JSON.stringify(card));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPostUploadShareCard(): PostUploadShareCard | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(POST_UPLOAD_CARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PostUploadShareCard>;
    if (!parsed || !parsed.title || !parsed.shareUrl || (parsed.type !== 'song' && parsed.type !== 'video')) {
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
}
