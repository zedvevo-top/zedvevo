import type { AdNetworksConfig, AdsterraConfig, AdvertisementItem, DownloadEventLogItem } from '../types';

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

function collectPopunderCandidates(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
}): Array<{ label: string; url: string }> {
  const { adsterraConfig, adNetworksConfig, legacyPopunderUrl, advertisements } = params;
  const candidates: Array<{ label: string; url: string }> = [];

  const push = (label: string, raw?: string) => {
    const safe = extractSafeHttpUrl(raw);
    if (safe && !candidates.some((c) => c.url === safe)) {
      candidates.push({ label, url: safe });
    }
  };

  if (adsterraConfig?.enabled && adsterraConfig?.popunderEnabled) {
    push('Adsterra', adsterraConfig.popunderUrl);
    push('Adsterra', adsterraConfig.popunderCode);
  }
  if (adNetworksConfig?.admaven?.enabled && adNetworksConfig.admaven.popunderEnabled) {
    push('AdMaven', adNetworksConfig.admaven.popunderUrl);
    push('AdMaven', adNetworksConfig.admaven.popunderCode);
  }
  if (adNetworksConfig?.hilltopads?.enabled && adNetworksConfig.hilltopads.popunderEnabled) {
    push('HilltopAds', adNetworksConfig.hilltopads.popunderUrl);
    push('HilltopAds', adNetworksConfig.hilltopads.popunderCode);
  }
  if (adNetworksConfig?.googleAds?.enabled && adNetworksConfig.googleAds.popunderEnabled) {
    push('Google Ads', adNetworksConfig.googleAds.popunderUrl);
    push('Google Ads', adNetworksConfig.googleAds.popunderCode);
  }
  if (Array.isArray(advertisements)) {
    for (const ad of advertisements) {
      if (!ad.active || ad.adFormat !== 'popunder') continue;
      push(ad.provider || 'Ad Campaign', ad.targetUrl);
      push(ad.provider || 'Ad Campaign', ad.adCode);
    }
  }
  if (legacyPopunderUrl && (!adsterraConfig || (adsterraConfig.enabled && adsterraConfig.popunderEnabled))) {
    push('Adsterra', legacyPopunderUrl);
  }
  return candidates;
}

/**
 * Triggers a configured pop-under STRICTLY from a genuine user click on the
 * final Download button for music (song) or video items ONLY.
 * Never throws, never delays, and never cancels the download even if blocked.
 */
export function triggerAdsterraPopunderOnDownload(params: {
  mediaType?: 'song' | 'video' | string;
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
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
  const {
    mediaType,
    adsterraConfig,
    adNetworksConfig,
    legacyPopunderUrl,
    advertisements,
    mediaId,
    mediaTitle,
    format,
    logFn,
  } = params;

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

  // Strictly enforce: ALL pop-under ads run ONLY under download buttons for videos & music
  if (mediaType !== 'song' && mediaType !== 'video') {
    return report('popunder_disabled', 'Pop-under ads are restricted to Music and Video download buttons only');
  }

  const candidates = collectPopunderCandidates({
    adsterraConfig,
    adNetworksConfig,
    legacyPopunderUrl,
    advertisements,
  });

  if (candidates.length === 0) {
    return report('popunder_disabled', 'No active download pop-under ad configured in Admin settings');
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

  // Rotate cleanly across enabled download pop-under networks
  const idx = Math.floor(Date.now() / 1000) % candidates.length;
  const chosen = candidates[idx];
  const targetUrl = chosen.url;

  try {
    window.sessionStorage.setItem(POPUNDER_LAST_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  try {
    if (/\.js(\?|$)/i.test(targetUrl)) {
      const existing = Array.from(
        document.querySelectorAll('script[data-zedvevo-download-popunder]')
      ).find((el) => el.getAttribute('data-zedvevo-download-popunder') === targetUrl);
      if (!existing) {
        const script = document.createElement('script');
        script.setAttribute('data-zedvevo-download-popunder', targetUrl);
        script.setAttribute('data-cfasync', 'false');
        script.async = true;
        script.referrerPolicy = 'no-referrer-when-downgrade';
        script.src = targetUrl;
        document.body.appendChild(script);
      }
      return report('popunder_triggered', `${chosen.label} script invoked on ${mediaType} Download click`);
    }

    const win = window.open(targetUrl, '_blank', 'noopener,noreferrer');
    if (!win) {
      return report('popunder_blocked', `Browser popup blocker suppressed ${chosen.label} pop-under; download continued`);
    }
    try {
      win.blur();
      window.focus();
    } catch {
      // Cross-origin browsers restrict blur/focus safely
    }
    return report('popunder_triggered', `${chosen.label} pop-under opened on ${mediaType} Download click`);
  } catch {
    return report('popunder_blocked', `${chosen.label} pop-under blocked by browser policy; download continued`);
  }
}
