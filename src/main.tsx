import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

import { purgeStaleBrowserCaches, scrollWindowToTop } from './utils/refreshHelper';

const SW_VERSION = '2026-12-19-v7';

// Automatically clear stale Cache Storage entries after a refresh (keeps instant localStorage boot intact)
if (typeof window !== 'undefined') {
  scrollWindowToTop();
  void purgeStaleBrowserCaches(false);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      // Avoid abruptly reloading mid-song while audio is actively playing
      const playingAudio = Array.from(document.querySelectorAll('audio')).some((a) => !a.paused);
      if (playingAudio) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register(`/sw.js?v=${SW_VERSION}`, { updateViaCache: 'none' })
      .then((reg) => {
        // Force immediate check for the latest release
        void reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void purgeStaleBrowserCaches(false);
            void reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(<App />);
