import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

import {
  broadcastLiveDataSync,
  getStoredBuildId,
  purgeStaleBrowserCaches,
  scrollWindowToTop,
  setStoredBuildId,
} from './utils/refreshHelper';
import { hasOAuthCallbackInUrl } from './lib/supabase';

let activeBuildId: string | null = getStoredBuildId();
let versionCheckInFlight = false;

async function checkServerBuildVersionAndResetIfChanged(): Promise<void> {
  if (typeof window === 'undefined' || versionCheckInFlight) return;
  if (hasOAuthCallbackInUrl()) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  versionCheckInFlight = true;
  try {
    const res = await fetch(`/api/version?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as { buildId?: string } | null;
    const nextBuildId = typeof data?.buildId === 'string' ? data.buildId : '';
    if (!nextBuildId) return;
    if (!activeBuildId) {
      activeBuildId = nextBuildId;
      setStoredBuildId(nextBuildId);
      return;
    }
    if (activeBuildId !== nextBuildId) {
      activeBuildId = nextBuildId;
      setStoredBuildId(nextBuildId);
      if (hasOAuthCallbackInUrl()) return;
      await purgeStaleBrowserCaches(true, false);
      const isMediaPlaying = Array.from(document.querySelectorAll('audio, video')).some(
        (el) => !(el as HTMLMediaElement).paused
      );
      if (!isMediaPlaying) {
        window.location.reload();
      } else {
        broadcastLiveDataSync('new-build');
      }
    }
  } catch {
    // Non-blocking
  } finally {
    versionCheckInFlight = false;
  }
}

// Recover automatically if a returning tab requests a hashed JS/CSS chunk replaced by a newer Vercel deployment
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    if (hasOAuthCallbackInUrl()) return;
    const guardKey = 'zedvevo_preload_reload_ts';
    try {
      const lastTs = Number(window.sessionStorage.getItem(guardKey) || 0);
      if (Date.now() - lastTs < 15_000) return;
      window.sessionStorage.setItem(guardKey, String(Date.now()));
    } catch {
      // Proceed without session guard if storage blocked
    }
    void purgeStaleBrowserCaches(true, false).finally(() => {
      window.location.reload();
    });
  });

  scrollWindowToTop();
  void purgeStaleBrowserCaches(true, false);
  void checkServerBuildVersionAndResetIfChanged();

  // Periodically check server build ID every 30s so running tabs pick up new deployments immediately
  window.setInterval(() => {
    void checkServerBuildVersionAndResetIfChanged();
  }, 30_000);

  let lastFocusSyncTs = 0;
  const triggerImmediateSync = () => {
    const now = Date.now();
    if (now - lastFocusSyncTs < 5_000) return;
    lastFocusSyncTs = now;
    void checkServerBuildVersionAndResetIfChanged();
    broadcastLiveDataSync('browser-focus');
  };

  window.addEventListener('focus', triggerImmediateSync);
  window.addEventListener('online', triggerImmediateSync);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerImmediateSync();
    }
  });
}

// Keep /sw.js active strictly for Web Push notifications (zero fetch caching) and remove any other legacy service workers
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const registration of registrations) {
        const scriptUrl = registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || '';
        if (scriptUrl && !scriptUrl.endsWith('/sw.js')) {
          registration.unregister().catch(() => {});
        }
      }
    })
    .catch(() => {});
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

// Wipe Cache Storage on browser boot
if (typeof window !== 'undefined' && 'caches' in window) {
  window.caches
    .keys()
    .then((keys) => {
      for (const key of keys) {
        window.caches.delete(key).catch(() => {});
      }
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);
