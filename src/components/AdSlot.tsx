import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, PlayCircle } from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { AdvertisementFormat, AdvertisementItem, AdvertisementPlacement } from '../types';
import { SmartImage } from './SmartImage';

interface AdSlotProps {
  placement: AdvertisementPlacement;
  sectionId?: string;
  className?: string;
}

const APPROVED_AD_DOMAINS = [
  'adsterra.com',
  'highperformanceformat.com',
  'topcreativeformat.com',
  'effectivegatecpm.com',
  'profitableratecpm.com',
  'googlesyndication.com',
  'doubleclick.net',
  'googleadservices.com',
  'googletagservices.com',
  'pagead2.googlesyndication.com',
];

function isAllowedAdScriptSrc(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim(), 'https://example.com');
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return APPROVED_AD_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function sanitizeAdCode(rawHtml: string): { safeHtml: string; blockedScripts: number } {
  let blockedScripts = 0;
  let cleaned = (rawHtml || '')
    // Remove inline event handlers (onclick, onload, onerror, etc.)
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript: and vbscript: URIs
    .replace(/(href|src|action)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, '$1=$2#$2');

  // Filter <script> tags: permit external scripts ONLY from allowlisted ad networks; allow harmless JSON/config or atOptions blocks without DOM escapes
  cleaned = cleaned.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs: string, body: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (srcMatch) {
      const src = (srcMatch[1] || srcMatch[2] || srcMatch[3] || '').trim();
      if (!isAllowedAdScriptSrc(src)) {
        blockedScripts += 1;
        return '';
      }
      return full;
    }
    // Allow standard ad network config variables like `atOptions = {...}` or `(adsbygoogle = ...)` while blocking raw cookie/storage theft
    const trimmedBody = body.trim();
    if (/document\.cookie|localStorage|sessionStorage|window\.top|parent\./i.test(trimmedBody)) {
      blockedScripts += 1;
      return '';
    }
    return full;
  });

  return { safeHtml: cleaned, blockedScripts };
}

function getFrameHeightByFormat(format?: AdvertisementFormat): number {
  switch (format) {
    case 'interstitial':
      return 320;
    case 'video':
      return 260;
    case 'native':
    case 'sponsored_content':
      return 180;
    case 'display':
    case 'responsive':
      return 250;
    case 'promotional_banner':
    case 'banner':
    default:
      return 120;
  }
}

export const SandboxedAdCodeFrame: React.FC<{
  adCode: string;
  title: string;
  adFormat?: AdvertisementFormat;
  onInteract?: () => void;
}> = ({ adCode, title, adFormat, onInteract }) => {
  const { safeHtml } = useMemo(() => sanitizeAdCode(adCode), [adCode]);
  const height = getFrameHeightByFormat(adFormat);
  const srcDoc = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8" /><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:transparent;font-family:system-ui,-apple-system,sans-serif;}</style></head><body>${safeHtml}</body></html>`,
    [safeHtml]
  );

  if (!safeHtml.trim()) {
    return (
      <div className="p-4 text-center text-xs text-[#5A6B82]">
        Ad code blocked or empty. Only approved ad network domains (Adsterra, Google AdSense) and safe promotional HTML are permitted.
      </div>
    );
  }

  return (
    <div onClick={onInteract} className="w-full overflow-hidden rounded-b-2xl bg-[#F5F7FA]/60">
      <iframe
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer-when-downgrade"
        style={{ width: '100%', height: `${height}px`, border: '0' }}
      />
    </div>
  );
};

function isWithinSchedule(ad: AdvertisementItem, nowMs: number): boolean {
  if (!ad.active) return false;
  if (ad.startDate) {
    const startMs = Date.parse(ad.startDate);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (ad.endDate) {
    const endParsed = Date.parse(ad.endDate);
    if (!Number.isNaN(endParsed)) {
      const endOfDayMs = ad.endDate.length <= 10 ? endParsed + 86399999 : endParsed;
      if (nowMs > endOfDayMs) return false;
    }
  }
  return true;
}

function matchesDeviceTarget(ad: AdvertisementItem, isMobile: boolean): boolean {
  if (!ad.deviceTargeting || ad.deviceTargeting === 'all') return true;
  if (ad.deviceTargeting === 'mobile') return isMobile;
  if (ad.deviceTargeting === 'desktop') return !isMobile;
  return true;
}

function passesFrequencyAndSessionCaps(ad: AdvertisementItem): boolean {
  try {
    const sessionKey = `zed_ad_sess_${ad.id}`;
    const sessCount = Number(sessionStorage.getItem(sessionKey) || '0');
    if (ad.maxImpressionsPerSession && ad.maxImpressionsPerSession > 0 && sessCount >= ad.maxImpressionsPerSession) {
      return false;
    }

    if (ad.frequencyHours && ad.frequencyHours > 0) {
      const freqKey = `zed_ad_last_${ad.id}`;
      const lastSeen = Number(localStorage.getItem(freqKey) || '0');
      if (lastSeen > 0 && Date.now() - lastSeen < ad.frequencyHours * 3600 * 1000) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

function recordLocalCapState(ad: AdvertisementItem) {
  try {
    const sessionKey = `zed_ad_sess_${ad.id}`;
    const sessCount = Number(sessionStorage.getItem(sessionKey) || '0');
    sessionStorage.setItem(sessionKey, String(sessCount + 1));
    localStorage.setItem(`zed_ad_last_${ad.id}`, String(Date.now()));
  } catch {
    // Ignore storage errors in private mode
  }
}

export const AdSlot: React.FC<AdSlotProps> = ({ placement, sectionId, className = '' }) => {
  const { advertisements, recordAdImpression, recordAdClick } = useZedvevo();
  const recordedIdsRef = useRef<Set<string>>(new Set());
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const eligibleAd = useMemo(() => {
    const nowMs = Date.now();
    const candidates = advertisements.filter((ad) => {
      if (ad.placement !== placement) return false;
      if (!isWithinSchedule(ad, nowMs)) return false;
      if (!matchesDeviceTarget(ad, isMobile)) return false;
      if (sectionId && ad.targetSections && ad.targetSections.length > 0 && !ad.targetSections.includes(sectionId)) {
        return false;
      }
      if (ad.mediaType === 'video' && !ad.videoUrl) return false;
      if (ad.mediaType === 'image' && !ad.imageUrl) return false;
      if ((ad.mediaType === 'html' || ad.mediaType === 'script') && !ad.adCode?.trim()) return false;
      return passesFrequencyAndSessionCaps(ad);
    });
    if (candidates.length === 0) return null;
    // Higher priority wins first; tie-break by lowest impressions so equal-priority campaigns share reach fairly
    return [...candidates].sort(
      (a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.impressions || 0) - (b.impressions || 0)
    )[0];
  }, [advertisements, placement, sectionId, isMobile]);

  useEffect(() => {
    if (!eligibleAd) return;
    if (recordedIdsRef.current.has(eligibleAd.id)) return;
    recordedIdsRef.current.add(eligibleAd.id);
    recordLocalCapState(eligibleAd);
    void recordAdImpression(eligibleAd);
  }, [eligibleAd, recordAdImpression]);

  if (!eligibleAd) return null;

  if ((eligibleAd.mediaType === 'html' || eligibleAd.mediaType === 'script') && eligibleAd.adCode) {
    return (
      <aside
        aria-label={`Sponsored: ${eligibleAd.title}`}
        className={`ios-card overflow-hidden border border-[#DCE6F2] bg-white ${className}`}
      >
        <div className="px-4 py-2 border-b border-[#E8EEF6] flex items-center justify-between text-[11px]">
          <span className="font-bold uppercase tracking-wider text-[#236BCE]">
            Sponsored · {eligibleAd.provider}
          </span>
          <span className="text-[#5A6B82] font-semibold truncate max-w-[50%]">{eligibleAd.title}</span>
        </div>
        <SandboxedAdCodeFrame
          adCode={eligibleAd.adCode}
          title={eligibleAd.title}
          adFormat={eligibleAd.adFormat}
          onInteract={() => void recordAdClick(eligibleAd)}
        />
      </aside>
    );
  }

  const isVideo = eligibleAd.mediaType === 'video' && Boolean(eligibleAd.videoUrl);
  const safeHref =
    eligibleAd.targetUrl && (eligibleAd.targetUrl.startsWith('https://') || eligibleAd.targetUrl.startsWith('http://'))
      ? eligibleAd.targetUrl
      : undefined;

  return (
    <aside
      aria-label={`Sponsored: ${eligibleAd.title}`}
      className={`ios-card overflow-hidden border border-[#DCE6F2] bg-white ${className}`}
    >
      <div className="flex flex-col md:flex-row items-stretch">
        {isVideo ? (
          <div className="md:w-80 lg:w-96 shrink-0 bg-[#071B3A] relative">
            <video
              src={eligibleAd.videoUrl}
              poster={eligibleAd.imageUrl || undefined}
              controls
              muted
              playsInline
              preload="metadata"
              className="w-full h-48 md:h-full object-cover"
            />
          </div>
        ) : (
          eligibleAd.imageUrl && (
            <div className="md:w-72 lg:w-88 shrink-0 bg-[#F5F7FA]">
              <SmartImage
                src={eligibleAd.imageUrl}
                alt={eligibleAd.title}
                fallbackType="banner"
                className="w-full h-44 md:h-full object-cover"
              />
            </div>
          )
        )}

        <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#236BCE]">
                Sponsored · {eligibleAd.provider}
              </span>
              {isVideo && (
                <span className="text-[11px] font-semibold text-[#5A6B82] flex items-center gap-1">
                  <PlayCircle className="w-3.5 h-3.5 text-[#236BCE]" /> Promo Video
                </span>
              )}
            </div>
            <h3 className="font-display font-extrabold text-base sm:text-lg text-[#071B3A] leading-snug">
              {eligibleAd.title}
            </h3>
            {eligibleAd.description && (
              <p className="text-xs sm:text-sm text-[#5A6B82] mt-1 line-clamp-2">{eligibleAd.description}</p>
            )}
          </div>

          {safeHref && (
            <div className="flex items-center justify-end pt-1">
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void recordAdClick(eligibleAd)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs"
              >
                Learn More <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
