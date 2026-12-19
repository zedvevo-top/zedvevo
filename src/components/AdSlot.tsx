import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EyeOff, ExternalLink, PlayCircle, Sparkles, X } from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import {
  AdvertisementFormat,
  AdvertisementItem,
  AdvertisementPlacement,
  AdsterraPlacementKey,
} from '../types';
import { SmartImage } from './SmartImage';

export type AdSlotVariant = 'native_card' | 'video_below' | 'music_art' | 'mini_music';

interface AdSlotProps {
  placement: AdvertisementPlacement;
  sectionId?: string;
  className?: string;
  variant?: AdSlotVariant;
  allowAnyActiveFallback?: boolean;
}

function isValidAdScriptSrc(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    const parsed = new URL(normalized);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('<') || trimmed.includes('>')) return false;
  try {
    const parsed = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeAdCode(rawHtml: string): { safeHtml: string; blockedScripts: number } {
  let blockedScripts = 0;
  let cleaned = (rawHtml || '').replace(
    /(href|src|action)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi,
    '$1=$2#$2'
  );

  cleaned = cleaned.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (srcMatch) {
      const src = (srcMatch[1] || srcMatch[2] || srcMatch[3] || '').trim();
      if (!isValidAdScriptSrc(src)) {
        blockedScripts += 1;
        return '';
      }
      if (src.startsWith('//')) {
        return full.replace(src, `https:${src}`);
      }
      return full;
    }
    return full;
  });

  return { safeHtml: cleaned, blockedScripts };
}

export function resolveAdsterraSnippet(
  adCode?: string,
  zoneId?: string,
  adFormat?: AdvertisementFormat,
  isMobile = false
): { code: string; directLinkUrl?: string } {
  const trimmedCode = (adCode || '').trim();
  if (trimmedCode) {
    if (isHttpUrl(trimmedCode)) {
      const normalized = trimmedCode.startsWith('//') ? `https:${trimmedCode}` : trimmedCode;
      if (adFormat === 'direct_link') {
        return {
          code: '',
          directLinkUrl: normalized,
        };
      }
      return {
        code: `<script async="async" data-cfasync="false" src="${normalized}"></script>`,
      };
    }
    return { code: trimmedCode };
  }

  const trimmedZone = (zoneId || '').trim();
  if (!trimmedZone) return { code: '' };

  if (isHttpUrl(trimmedZone)) {
    const normalized = trimmedZone.startsWith('//') ? `https:${trimmedZone}` : trimmedZone;
    if (adFormat === 'direct_link') {
      return { code: '', directLinkUrl: normalized };
    }
    return {
      code: `<script async="async" data-cfasync="false" src="${normalized}"></script>`,
    };
  }

  const safeZone = trimmedZone.replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeZone) return { code: '' };

  const width = isMobile ? 320 : 728;
  const height = isMobile ? 50 : 90;
  return {
    code: `<script type="text/javascript">\n  atOptions = {\n    'key' : '${safeZone}',\n    'format' : 'iframe',\n    'height' : ${height},\n    'width' : ${width},\n    'params' : {}\n  };\n</script>\n<script type="text/javascript" src="https://www.highperformanceformat.com/${safeZone}/invoke.js"></script>`,
  };
}

function parseAtOptionsHeight(adCode: string): number | undefined {
  const match = adCode.match(/['"]height['"]\s*:\s*(\d{2,4})/i);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  if (Number.isFinite(parsed) && parsed >= 40 && parsed <= 600) {
    return parsed;
  }
  return undefined;
}

function getFrameHeightByFormat(format?: AdvertisementFormat, heightOverride?: number, adCode?: string): number {
  if (typeof heightOverride === 'number' && heightOverride > 0) {
    return heightOverride;
  }
  const detectedHeight = adCode ? parseAtOptionsHeight(adCode) : undefined;
  if (detectedHeight) return Math.max(60, detectedHeight + 8);

  switch (format) {
    case 'interstitial':
      return 300;
    case 'video':
      return 240;
    case 'native_banner':
    case 'native':
    case 'sponsored_content':
      return 180;
    case 'display':
    case 'responsive':
      return 250;
    case 'promotional_banner':
    case 'banner':
    default:
      return 100;
  }
}

export const SandboxedAdCodeFrame: React.FC<{
  adCode: string;
  title: string;
  adFormat?: AdvertisementFormat;
  heightOverride?: number;
  refreshKey?: string;
  onInteract?: () => void;
}> = ({ adCode, title, adFormat, heightOverride, refreshKey, onInteract }) => {
  const frameId = useId().replace(/:/g, '_');
  const { safeHtml } = useMemo(() => sanitizeAdCode(adCode), [adCode]);
  const baseHeight = getFrameHeightByFormat(adFormat, heightOverride, safeHtml);
  const [dynamicHeight, setDynamicHeight] = useState<number>(baseHeight);

  useEffect(() => {
    setDynamicHeight(baseHeight);
  }, [baseHeight, refreshKey]);

  useEffect(() => {
    if (typeof heightOverride === 'number' && heightOverride > 0) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; frameId?: string; height?: number } | null;
      if (!data || data.type !== 'zedvevo_ad_resize' || data.frameId !== frameId) return;
      const nextH = Number(data.height);
      if (Number.isFinite(nextH) && nextH >= 50 && nextH <= 420) {
        setDynamicHeight(Math.ceil(nextH));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameId, heightOverride]);

  const srcDoc = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><style>*{box-sizing:border-box}html,body{margin:0;padding:0;width:100%;min-height:100%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#071B3A;color:#E2EEFF;font-family:system-ui,-apple-system,sans-serif;}#zed-ad-root{width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;}img,video,iframe,ins,div{max-width:100%!important;}a{color:#60A5FA;}</style></head><body><div id="zed-ad-root">${safeHtml}</div><script>(function(){try{var root=document.getElementById('zed-ad-root');var notify=function(){if(!root||!window.parent)return;var h=Math.max(root.scrollHeight||0,document.body.scrollHeight||0);if(h>20){window.parent.postMessage({type:'zedvevo_ad_resize',frameId:${JSON.stringify(
        frameId
      )},height:h},'*');}};if(typeof ResizeObserver!=='undefined'&&root){new ResizeObserver(notify).observe(root);}setTimeout(notify,350);setTimeout(notify,1200);}catch(e){}})();</script></body></html>`,
    [safeHtml, frameId]
  );

  if (!safeHtml.trim()) {
    return (
      <div className="p-3 text-center text-xs text-blue-200/80 bg-[#071B3A]">
        Ad code is empty or uses an unsupported URI protocol.
      </div>
    );
  }

  return (
    <div onClick={onInteract} className="relative isolate z-[1] w-full overflow-hidden bg-[#071B3A]">
      <iframe
        key={refreshKey || `${title}_${baseHeight}_${safeHtml.length}`}
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation"
        referrerPolicy="no-referrer-when-downgrade"
        loading="lazy"
        style={{
          width: '100%',
          height: `${heightOverride && heightOverride > 0 ? heightOverride : dynamicHeight}px`,
          border: '0',
          display: 'block',
          transition: 'height 160ms ease',
        }}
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

function hasValidAdCreative(ad: AdvertisementItem): boolean {
  if (ad.adFormat === 'social_bar' || ad.adFormat === 'popunder') return false;
  if (ad.mediaType === 'video') return Boolean(ad.videoUrl);
  if (ad.mediaType === 'image') return Boolean(ad.imageUrl || (ad.adFormat === 'direct_link' && ad.targetUrl));
  if (ad.mediaType === 'html' || ad.mediaType === 'script') {
    return Boolean(ad.adCode?.trim() || (ad.provider === 'Adsterra' && ad.zoneId?.trim()) || ad.targetUrl);
  }
  return false;
}

function mapSlotPlacementToAdsterraKey(placement: AdvertisementPlacement): AdsterraPlacementKey | null {
  switch (placement) {
    case 'homepage_hero':
      return 'homepage_hero';
    case 'music':
      return 'music';
    case 'videos':
      return 'videos';
    case 'podcasts':
      return 'podcasts';
    case 'feed':
      return 'feed';
    case 'home_below_featured':
    case 'home_between_sections':
    case 'home_between_collections':
    case 'between_collections':
    case 'music_between_albums':
    case 'music_discovery':
    case 'videos_between_collections':
    case 'videos_discovery':
    case 'podcasts_between_collections':
    case 'search_between_groups':
      return 'between_listings';
    default:
      return null;
  }
}

export const AdSlot: React.FC<AdSlotProps> = ({
  placement,
  sectionId,
  className = '',
  variant = 'native_card',
  allowAnyActiveFallback = false,
}) => {
  const { advertisements, adminSettings, recordAdImpression, recordAdClick } = useZedvevo();
  const recordedIdsRef = useRef<Set<string>>(new Set());
  const [hiddenOnSurface, setHiddenOnSurface] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const configuredAdsterraAd = useMemo<AdvertisementItem | null>(() => {
    const cfg = adminSettings.adsterraConfig;
    if (!cfg?.enabled) return null;
    const mappedKey = mapSlotPlacementToAdsterraKey(placement);
    if (!mappedKey) return null;

    // Prefer explicitly managed display/native/direct_link placement for this position first
    const managedList = Array.isArray(cfg.managedPlacements) ? cfg.managedPlacements : [];
    const matchingManaged = managedList.find((mp) => {
      if (!mp.enabled) return false;
      if (mp.format === 'popunder' || mp.format === 'social_bar') return false;
      if (mp.position !== mappedKey) return false;
      if (mp.deviceTargeting === 'mobile' && !isMobile) return false;
      if (mp.deviceTargeting === 'desktop' && isMobile) return false;
      if (Array.isArray(mp.pageTargeting) && mp.pageTargeting.length > 0 && !mp.pageTargeting.includes('all')) {
        const pageHit = mp.pageTargeting.includes(mappedKey) || (sectionId ? mp.pageTargeting.includes(sectionId) : false);
        if (!pageHit) return false;
      }
      if (mp.maxPerSession && mp.maxPerSession > 0) {
        try {
          const seen = Number(sessionStorage.getItem(`zed_mp_sess_${mp.id}`) || '0');
          if (seen >= mp.maxPerSession) return false;
        } catch {
          // ignore storage errors
        }
      }
      return Boolean(mp.adCode?.trim() || mp.smartlinkUrl?.trim() || mp.placementId?.trim());
    });

    if (matchingManaged) {
      const resolved = resolveAdsterraSnippet(
        matchingManaged.adCode || (matchingManaged.format === 'direct_link' ? matchingManaged.smartlinkUrl : ''),
        matchingManaged.placementId || '',
        matchingManaged.format,
        isMobile
      );
      if (resolved.code || resolved.directLinkUrl) {
        return {
          id: `adsterra_mp_${matchingManaged.id}`,
          title: matchingManaged.name || 'Featured Partner',
          description: resolved.directLinkUrl ? 'Sponsored destination on Zedvevo' : undefined,
          provider: 'Adsterra',
          mediaType: resolved.directLinkUrl && !resolved.code ? 'image' : 'script',
          adFormat: matchingManaged.format,
          publisherId: cfg.publisherId || adminSettings.adsterraPublisherId || '',
          zoneId: matchingManaged.placementId || '',
          adCode: resolved.code,
          targetUrl: resolved.directLinkUrl || matchingManaged.smartlinkUrl,
          placement,
          deviceTargeting: matchingManaged.deviceTargeting,
          maxImpressionsPerSession: matchingManaged.maxPerSession || undefined,
          impressions: 0,
          clicks: 0,
          active: true,
        };
      }
    }

    const unit = cfg.placements?.[mappedKey];
    if (!unit?.enabled) return null;
    if (unit.deviceTargeting === 'mobile' && !isMobile) return null;
    if (unit.deviceTargeting === 'desktop' && isMobile) return null;

    const resolved = resolveAdsterraSnippet(unit.adCode, unit.zoneId, unit.format, isMobile);
    if (!resolved.code && !resolved.directLinkUrl) return null;

    return {
      id: `adsterra_cfg_${mappedKey}`,
      title: unit.name || 'Featured Partner',
      description: resolved.directLinkUrl ? 'Sponsored destination on Zedvevo' : undefined,
      provider: 'Adsterra',
      mediaType: resolved.directLinkUrl && !resolved.code ? 'image' : 'script',
      adFormat: unit.format || 'banner',
      publisherId: cfg.publisherId || adminSettings.adsterraPublisherId || '',
      zoneId: unit.zoneId || '',
      adCode: resolved.code,
      targetUrl: resolved.directLinkUrl,
      placement,
      impressions: 0,
      clicks: 0,
      active: true,
    };
  }, [adminSettings.adsterraConfig, adminSettings.adsterraPublisherId, placement, isMobile, sectionId]);

  const eligibleAd = useMemo(() => {
    const nowMs = Date.now();
    const baseFilter = (ad: AdvertisementItem, ignorePlacementAndCaps: boolean) => {
      if (!isWithinSchedule(ad, nowMs)) return false;
      if (!matchesDeviceTarget(ad, isMobile)) return false;
      if (!hasValidAdCreative(ad)) return false;
      if (!ignorePlacementAndCaps) {
        if (ad.placement !== placement && ad.placement !== 'all_placements') return false;
        if (sectionId && ad.targetSections && ad.targetSections.length > 0 && !ad.targetSections.includes(sectionId)) {
          return false;
        }
        return passesFrequencyAndSessionCaps(ad);
      }
      return true;
    };

    const candidates = advertisements.filter((ad) => baseFilter(ad, false));
    const exactManualCandidates = candidates.filter((ad) => ad.placement === placement);
    const wildcardManualCandidates = candidates.filter((ad) => ad.placement === 'all_placements');

    const sortCampaigns = (list: AdvertisementItem[]) =>
      [...list].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.impressions || 0) - (b.impressions || 0));

    if (exactManualCandidates.length > 0) {
      return sortCampaigns(exactManualCandidates)[0];
    }

    // Targeted Adsterra placement takes precedence over generic 'all_placements' wildcards
    if (configuredAdsterraAd) {
      return configuredAdsterraAd;
    }

    if (wildcardManualCandidates.length > 0) {
      return sortCampaigns(wildcardManualCandidates)[0];
    }

    if (allowAnyActiveFallback) {
      const fallbackExact = advertisements.filter(
        (ad) => (ad.placement === placement || ad.placement === 'all_placements') && baseFilter(ad, true)
      );
      if (fallbackExact.length > 0) return sortCampaigns(fallbackExact)[0];

      const fallbackAny = advertisements.filter((ad) => baseFilter(ad, true));
      if (fallbackAny.length > 0) return sortCampaigns(fallbackAny)[0];
    }

    return null;
  }, [advertisements, configuredAdsterraAd, placement, sectionId, isMobile, allowAnyActiveFallback]);

  const isVirtualConfigAd = Boolean(eligibleAd?.id.startsWith('adsterra_cfg_'));

  useEffect(() => {
    if (!eligibleAd) return;
    setHiddenOnSurface(false);
    if (isVirtualConfigAd) return;
    if (recordedIdsRef.current.has(eligibleAd.id)) return;
    recordedIdsRef.current.add(eligibleAd.id);
    recordLocalCapState(eligibleAd);
    void recordAdImpression(eligibleAd);
  }, [eligibleAd, isVirtualConfigAd, recordAdImpression]);

  if (!eligibleAd) return null;

  const resolvedManualCode =
    eligibleAd.provider === 'Adsterra' && (eligibleAd.mediaType === 'html' || eligibleAd.mediaType === 'script')
      ? resolveAdsterraSnippet(eligibleAd.adCode, eligibleAd.zoneId, eligibleAd.adFormat, isMobile)
      : {
          code: eligibleAd.adCode || '',
          directLinkUrl:
            eligibleAd.adFormat === 'direct_link' && eligibleAd.targetUrl ? eligibleAd.targetUrl : undefined,
        };

  const effectiveAdCode = resolvedManualCode.code;
  const isCodeAd = (eligibleAd.mediaType === 'html' || eligibleAd.mediaType === 'script') && Boolean(effectiveAdCode.trim());
  const isVideo = eligibleAd.mediaType === 'video' && Boolean(eligibleAd.videoUrl);
  const candidateHref = resolvedManualCode.directLinkUrl || eligibleAd.targetUrl;
  const safeHref =
    candidateHref && (candidateHref.startsWith('https://') || candidateHref.startsWith('http://'))
      ? candidateHref
      : undefined;
  const codeRefreshKey = `${eligibleAd.id}_${eligibleAd.adFormat || ''}_${eligibleAd.zoneId || ''}_${effectiveAdCode.length}_${String(
    eligibleAd.updatedAt || ''
  )}`;

  const handleTrackClick = () => {
    if (!isVirtualConfigAd) {
      void recordAdClick(eligibleAd);
    }
  };

  // 1. Compact Native Bar directly below a playing video
  if (variant === 'video_below') {
    if (isCodeAd) {
      return (
        <aside
          aria-label={`Featured: ${eligibleAd.title}`}
          className={`rounded-2xl overflow-hidden border border-[#236BCE]/45 bg-[#071D42]/90 shadow-[0_8px_24px_rgba(4,17,38,0.65)] ${className}`}
        >
          <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-[10px]">
            <span className="font-bold text-[#7AB3FF] inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Featured · {eligibleAd.title}
            </span>
            <span className="text-blue-200/65 font-semibold">{eligibleAd.provider}</span>
          </div>
          <SandboxedAdCodeFrame
            adCode={effectiveAdCode}
            title={eligibleAd.title}
            adFormat={eligibleAd.adFormat}
            heightOverride={isMobile ? 72 : 90}
            refreshKey={codeRefreshKey}
            onInteract={handleTrackClick}
          />
        </aside>
      );
    }

    return (
      <aside
        aria-label={`Featured: ${eligibleAd.title}`}
        className={`rounded-2xl overflow-hidden border border-[#236BCE]/45 bg-gradient-to-r from-[#071D42]/95 via-[#0B2858]/95 to-[#103572]/90 px-3 py-2.5 flex items-center gap-3 shadow-[0_8px_24px_rgba(4,17,38,0.65)] ${className}`}
      >
        <div className="w-20 h-12 sm:w-28 sm:h-14 rounded-xl overflow-hidden bg-[#041126] border border-white/10 shrink-0 relative">
          {isVideo ? (
            <video
              src={eligibleAd.videoUrl}
              poster={eligibleAd.imageUrl || undefined}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <SmartImage
              src={eligibleAd.imageUrl}
              alt={eligibleAd.title}
              fallbackType="banner"
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#7AB3FF]">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {isVideo ? 'Partner Video' : 'Featured'} · {eligibleAd.provider}
            </span>
          </div>
          <p className="text-xs sm:text-sm font-extrabold text-white truncate">{eligibleAd.title}</p>
          {eligibleAd.description && (
            <p className="text-[11px] text-blue-100/75 truncate">{eligibleAd.description}</p>
          )}
        </div>

        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleTrackClick}
            className="min-h-[36px] px-3 sm:px-3.5 py-1.5 rounded-xl bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 shadow-[0_0_16px_rgba(35,107,206,0.45)] transition-colors"
          >
            <span>Open</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </aside>
    );
  }

  // 2. Music Player Artwork Stage Overlay Card (inside expanded album artwork)
  if (variant === 'music_art') {
    if (hiddenOnSurface) {
      return (
        <button
          type="button"
          onClick={() => setHiddenOnSurface(false)}
          className="absolute bottom-2.5 right-2.5 z-20 px-2.5 py-1 rounded-lg bg-[#041126]/85 backdrop-blur-md border border-[#4B92FF]/45 text-[10px] font-bold text-blue-100 hover:text-white inline-flex items-center gap-1 shadow-lg"
        >
          <Sparkles className="w-3 h-3 text-[#60A5FA]" /> Featured
        </button>
      );
    }

    if (isCodeAd) {
      return (
        <aside
          aria-label={`Featured: ${eligibleAd.title}`}
          className={`absolute inset-x-2.5 bottom-2.5 z-20 rounded-2xl overflow-hidden border border-[#4B92FF]/45 bg-[#041126]/92 backdrop-blur-xl shadow-2xl ${className}`}
        >
          <div className="px-2.5 py-1 border-b border-white/10 flex items-center justify-between gap-2 text-[10px]">
            <span className="font-bold text-[#7AB3FF] truncate inline-flex items-center gap-1">
              <Sparkles className="w-2.5 h-2.5 shrink-0" /> {eligibleAd.title}
            </span>
            <button
              type="button"
              onClick={() => setHiddenOnSurface(true)}
              aria-label="Hide promo on artwork"
              className="text-blue-200/75 hover:text-white p-0.5 rounded"
            >
              <EyeOff className="w-3 h-3" />
            </button>
          </div>
          <SandboxedAdCodeFrame
            adCode={effectiveAdCode}
            title={eligibleAd.title}
            adFormat={eligibleAd.adFormat}
            heightOverride={76}
            refreshKey={codeRefreshKey}
            onInteract={handleTrackClick}
          />
        </aside>
      );
    }

    return (
      <aside
        aria-label={`Featured: ${eligibleAd.title}`}
        className={`absolute inset-x-2.5 bottom-2.5 z-20 rounded-2xl overflow-hidden border border-[#4B92FF]/45 bg-[#041126]/88 backdrop-blur-xl p-2 shadow-2xl flex items-center gap-2.5 ${className}`}
      >
        <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#071B3A] border border-white/15 shrink-0">
          {isVideo ? (
            <video
              src={eligibleAd.videoUrl}
              poster={eligibleAd.imageUrl || undefined}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <SmartImage
              src={eligibleAd.imageUrl}
              alt={eligibleAd.title}
              fallbackType="banner"
              className="w-full h-full object-cover"
            />
          )}
        </div>
        <div className="min-w-0 flex-1 text-left">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[#7AB3FF] flex items-center gap-1">
            <Sparkles className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">{isVideo ? 'Video Promo' : eligibleAd.provider}</span>
          </p>
          <p className="text-xs font-extrabold text-white truncate">{eligibleAd.title}</p>
          {eligibleAd.description && (
            <p className="text-[10px] text-blue-100/75 truncate">{eligibleAd.description}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {safeHref && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleTrackClick}
              className="px-2.5 py-1.5 rounded-xl bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-[10px] font-bold inline-flex items-center gap-1"
            >
              Open <ExternalLink className="w-2.5 h-2.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setHiddenOnSurface(true)}
            aria-label="Show full artwork"
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-blue-100"
          >
            <EyeOff className="w-3 h-3" />
          </button>
        </div>
      </aside>
    );
  }

  // 3. Slim Mini-Player Banner Bar
  if (variant === 'mini_music') {
    if (hiddenOnSurface) return null;

    if (isCodeAd) {
      return (
        <aside
          aria-label={`Featured: ${eligibleAd.title}`}
          className={`rounded-2xl overflow-hidden border border-[#236BCE]/45 bg-[#041126]/95 backdrop-blur-xl shadow-lg ${className}`}
        >
          <div className="px-3 py-1 border-b border-white/10 flex items-center justify-between text-[10px] text-blue-100">
            <span className="font-bold text-[#7AB3FF] truncate inline-flex items-center gap-1">
              <Sparkles className="w-2.5 h-2.5 shrink-0" /> {eligibleAd.title}
            </span>
            <button
              type="button"
              onClick={() => setHiddenOnSurface(true)}
              aria-label="Dismiss promo"
              className="text-blue-200/75 hover:text-white p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <SandboxedAdCodeFrame
            adCode={effectiveAdCode}
            title={eligibleAd.title}
            adFormat={eligibleAd.adFormat}
            heightOverride={52}
            refreshKey={codeRefreshKey}
            onInteract={handleTrackClick}
          />
        </aside>
      );
    }

    return (
      <aside
        aria-label={`Featured: ${eligibleAd.title}`}
        className={`rounded-2xl overflow-hidden border border-[#236BCE]/45 bg-gradient-to-r from-[#041126]/95 to-[#0B254D]/95 backdrop-blur-xl px-2.5 py-1.5 shadow-lg flex items-center gap-2.5 text-white ${className}`}
      >
        <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#071B3A] border border-white/15 shrink-0">
          {isVideo ? (
            <video
              src={eligibleAd.videoUrl}
              poster={eligibleAd.imageUrl || undefined}
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <SmartImage
              src={eligibleAd.imageUrl}
              alt={eligibleAd.title}
              fallbackType="banner"
              className="w-full h-full object-cover"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-white truncate">{eligibleAd.title}</p>
          <p className="text-[10px] text-[#7AB3FF] truncate">
            Featured · {eligibleAd.provider}
          </p>
        </div>
        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleTrackClick}
            className="px-2.5 py-1 rounded-lg bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-[10px] font-bold shrink-0 inline-flex items-center gap-1"
          >
            Open <ExternalLink className="w-2.5 h-2.5" />
          </a>
        )}
        <button
          type="button"
          onClick={() => setHiddenOnSurface(true)}
          aria-label="Close promo"
          className="p-1 text-blue-200/75 hover:text-white shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </aside>
    );
  }

  // 4. Default App-Native Zedvevo Media Card
  if (isCodeAd) {
    return (
      <aside
        aria-label={`Featured: ${eligibleAd.title}`}
        className={`rounded-[24px] overflow-hidden border border-[#236BCE]/35 bg-gradient-to-br from-[#041126] via-[#071B3A] to-[#0E2D5E] text-white shadow-[0_16px_38px_-14px_rgba(7,27,58,0.55)] ${className}`}
      >
        <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between text-[11px]">
          <span className="font-bold text-[#7AB3FF] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#4B92FF]" />
            Sponsored · {eligibleAd.provider}
          </span>
          <span className="text-blue-100/75 font-semibold truncate max-w-[50%]">
            {eligibleAd.zoneId ? `Unit ${eligibleAd.zoneId}` : eligibleAd.title}
          </span>
        </div>
        <SandboxedAdCodeFrame
          adCode={effectiveAdCode}
          title={eligibleAd.title}
          adFormat={eligibleAd.adFormat}
          refreshKey={codeRefreshKey}
          onInteract={handleTrackClick}
        />
      </aside>
    );
  }

  return (
    <aside
      aria-label={`Featured: ${eligibleAd.title}`}
      className={`rounded-[24px] overflow-hidden border border-[#236BCE]/35 bg-gradient-to-br from-[#041126] via-[#071B3A] to-[#0E2D5E] text-white shadow-[0_16px_38px_-14px_rgba(7,27,58,0.55)] ${className}`}
    >
      <div className="flex flex-col md:flex-row items-stretch">
        {isVideo ? (
          <div className="md:w-80 lg:w-96 shrink-0 bg-[#041126] relative">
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
            <div className="md:w-72 lg:w-88 shrink-0 bg-[#041126]">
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
              <span className="text-[11px] font-bold text-[#7AB3FF] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#4B92FF]" />
                Featured · {eligibleAd.provider}
              </span>
              {isVideo && (
                <span className="text-[11px] font-semibold text-blue-200/80 flex items-center gap-1">
                  <PlayCircle className="w-3.5 h-3.5 text-[#4B92FF]" /> Spotlight Video
                </span>
              )}
            </div>
            <h3 className="font-display font-extrabold text-base sm:text-lg text-white leading-snug">
              {eligibleAd.title}
            </h3>
            {eligibleAd.description && (
              <p className="text-xs sm:text-sm text-blue-100/80 mt-1 line-clamp-2">{eligibleAd.description}</p>
            )}
          </div>

          {safeHref && (
            <div className="flex items-center justify-end pt-1">
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleTrackClick}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-[0_0_20px_rgba(35,107,206,0.45)]"
              >
                Explore <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
