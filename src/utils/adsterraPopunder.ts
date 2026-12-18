import type { AdsterraConfig, DownloadEventLogItem } from '../types';

const POPUNDER_LAST_KEY = 'zedvevo_popunder_last_ts';

function extractSafeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')) {
    const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      return null;
    }
  }
  const srcMatch = trimmed.match(/src\s*=\s*["']([^"']+)["']/i);
  if (srcMatch?.[1]) {
    const candidate = srcMatch[1].startsWith('//') ? `https:${srcMatch[1]}` : srcMatch[1];
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      return null;
    }
  }
  return null;
}

export interface PopunderTriggerResult {
  outcome: DownloadEventLogItem['eventType'];
  detail: string;
}

/**
 * Triggers the configured Adsterra pop-under strictly from a genuine user click
 * on the FINAL Download button. Never throws, never delays, and never cancels
 * the download even if the browser blocks the popup.
 */
export function triggerAdsterraPopunderOnDownload(params: {
  adsterraConfig?: AdsterraConfig;
  legacyPopunderUrl?: string;
  mediaId?: string;
  mediaTitle?: string;
  format?: string;
  logFn?: (payload: {
    eventType: DownloadEventLogItem['eventType'];
    mediaId?: string;
    mediaTitle?: string;
    format?: string;
    detail?: string;
  }) => void;
}): PopunderTriggerResult {
  const { adsterraConfig, legacyPopunderUrl, mediaId, mediaTitle, format, logFn } = params;

  const report = (outcome: DownloadEventLogItem['eventType'], detail: string): PopunderTriggerResult => {
    try {
      logFn?.({ eventType: outcome, mediaId, mediaTitle, format, detail });
    } catch {
      // Never affect the download flow
    }
    return { outcome, detail };
  };

  if (typeof window === 'undefined') {
    return report('popunder_disabled', 'No browser window context');
  }

  const enabled = Boolean(
    adsterraConfig ? adsterraConfig.enabled && adsterraConfig.popunderEnabled : Boolean(legacyPopunderUrl)
  );
  if (!enabled) {
    return report('popunder_disabled', 'Adsterra pop-under disabled in Admin settings');
  }

  const cooldownSec = Math.max(
    15,
    Math.min(3600, Number(adsterraConfig?.popunderFrequencySeconds ?? 60) || 60)
  );
  try {
    const lastTs = Number(window.sessionStorage.getItem(POPUNDER_LAST_KEY) || 0);
    if (lastTs > 0 && Date.now() - lastTs < cooldownSec * 1000) {
      return report('popunder_skipped_cap', `Cooldown active (${cooldownSec}s)`);
    }
  } catch {
    // sessionStorage unavailable; proceed safely
  }

  const targetUrl =
    extractSafeHttpUrl(adsterraConfig?.popunderUrl) ||
    extractSafeHttpUrl(adsterraConfig?.popunderCode) ||
    extractSafeHttpUrl(legacyPopunderUrl);

  if (!targetUrl) {
    return report('popunder_disabled', 'No valid HTTPS pop-under URL configured');
  }

  try {
    window.sessionStorage.setItem(POPUNDER_LAST_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  // If the configured URL is an external JS snippet (.js), inject only on this genuine click gesture.
  // Otherwise open it as a background tab/pop-under via window.open while keeping the user on Zedvevo.
  try {
    if (/\.js(\?|$)/i.test(targetUrl)) {
      const existing = document.querySelector(`script[data-zedvevo-download-popunder="${targetUrl}"]`);
      if (!existing) {
        const script = document.createElement('script');
        script.setAttribute('data-zedvevo-download-popunder', targetUrl);
        script.setAttribute('data-cfasync', 'false');
        script.async = true;
        script.referrerPolicy = 'no-referrer-when-downgrade';
        script.src = targetUrl;
        document.body.appendChild(script);
      }
      return report('popunder_triggered', 'Adsterra script invoked on final Download click');
    }

    const win = window.open(targetUrl, '_blank', 'noopener,noreferrer');
    if (!win) {
      return report('popunder_blocked', 'Browser popup blocker suppressed pop-under; download continued');
    }
    try {
      win.blur();
      window.focus();
    } catch {
      // Cross-origin browsers restrict blur/focus safely
    }
    return report('popunder_triggered', 'Adsterra direct pop-under opened on final Download click');
  } catch {
    return report('popunder_blocked', 'Pop-under attempt blocked by browser policy; download continued');
  }
}
