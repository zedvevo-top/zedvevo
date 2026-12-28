import React, { useEffect } from 'react';
import { useZedvevo } from '../context/ZedvevoContext';
import { AdvertisementItem } from '../types';
import {
  collectPopunderCandidates,
  disarmDownloadPopunderScripts,
  preloadVideoSectionPopunderScripts,
} from '../utils/adsterraPopunder';

const INJECTED_SCRIPT_KEYS = new Set<string>();
const SCRIPT_ATTR = 'data-zedvevo-adsterra-key';

interface ExtractedScript {
  key: string;
  src?: string;
  inlineCode?: string;
  attrs: Record<string, string>;
}

function hashCode(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeScriptSrc(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractScriptsFromSnippet(snippet: string): ExtractedScript[] {
  const raw = (snippet || '').trim();
  if (!raw) return [];

  // Handle plain script URL pasted directly
  if (!raw.includes('<') && (raw.startsWith('https://') || raw.startsWith('http://') || raw.startsWith('//'))) {
    const normalized = normalizeScriptSrc(raw);
    if (!normalized) return [];
    return [
      {
        key: `src_${hashCode(normalized)}`,
        src: normalized,
        attrs: { async: 'true', 'data-cfasync': 'false' },
      },
    ];
  }

  const results: ExtractedScript[] = [];
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(raw)) !== null) {
    const rawAttrs = match[1] || '';
    const inlineBody = (match[2] || '').trim();

    const attrs: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9_\-:]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(rawAttrs)) !== null) {
      const name = attrMatch[1].toLowerCase();
      if (name === 'type' || name === 'src') {
        attrs[name] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      } else if (name === 'async' || name === 'defer' || name.startsWith('data-')) {
        attrs[name] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? 'true';
      }
    }

    if (attrs.src) {
      const normalized = normalizeScriptSrc(attrs.src);
      if (!normalized) continue;
      delete attrs.src;
      results.push({
        key: `src_${hashCode(normalized)}`,
        src: normalized,
        attrs,
      });
    } else if (inlineBody) {
      results.push({
        key: `inline_${hashCode(inlineBody)}`,
        inlineCode: inlineBody,
        attrs,
      });
    }
  }

  return results;
}

function isCampaignActiveNow(ad: AdvertisementItem, isMobile: boolean): boolean {
  if (!ad.active) return false;
  if (ad.deviceTargeting === 'mobile' && !isMobile) return false;
  if (ad.deviceTargeting === 'desktop' && isMobile) return false;
  const nowMs = Date.now();
  if (ad.startDate) {
    const startMs = Date.parse(ad.startDate);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (ad.endDate) {
    const endMs = Date.parse(ad.endDate);
    if (!Number.isNaN(endMs)) {
      const endOfDay = ad.endDate.length <= 10 ? endMs + 86399999 : endMs;
      if (nowMs > endOfDay) return false;
    }
  }
  return true;
}

interface AdsterraGlobalScriptsProps {
  activeTab: string;
}

export const AdsterraGlobalScripts: React.FC<AdsterraGlobalScriptsProps> = ({ activeTab }) => {
  const { adminSettings, advertisements } = useZedvevo();

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    // Arm pop-under scripts across ALL video sections (Videos page + Video Download page).
    // Disarm everywhere else (Admin, Profile, Music, Auth, Checkout) so overlays never leak.
    if (activeTab === 'videos' || activeTab === 'video_download') {
      preloadVideoSectionPopunderScripts({
        adsterraConfig: adminSettings.adsterraConfig,
        adNetworksConfig: adminSettings.adNetworksConfig,
        legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
        advertisements,
      });
    } else {
      disarmDownloadPopunderScripts();
    }

    // Never run global overlay/Social Bar scripts inside Admin, Profile, or Maintenance Mode
    if (
      activeTab === 'admin_dashboard' ||
      activeTab === 'profile' ||
      adminSettings.maintenanceMode
    ) {
      const existingNodes = document.querySelectorAll<HTMLScriptElement>(`script[${SCRIPT_ATTR}]`);
      existingNodes.forEach((node) => {
        const k = node.getAttribute(SCRIPT_ATTR);
        node.remove();
        if (k) INJECTED_SCRIPT_KEYS.delete(k);
      });
      return;
    }

    const isMobile = window.innerWidth < 768;
    const desiredScripts = new Map<string, ExtractedScript>();
    const cfg = adminSettings.adsterraConfig;

    // Collect known pop-under script URLs so a pop-under tag can never accidentally run via Social Bar
    const blockedPopunderUrls = new Set(
      collectPopunderCandidates({
        adsterraConfig: cfg,
        adNetworksConfig: adminSettings.adNetworksConfig,
        legacyPopunderUrl: adminSettings.adsterraPopunderUrl,
        advertisements,
      })
        .map((c) => c.url?.toLowerCase())
        .filter((u): u is string => Boolean(u))
    );

    if (cfg?.enabled) {
      if (cfg.socialBarEnabled) {
        const socialSource = cfg.socialBarCode?.trim() || cfg.socialBarZoneId?.trim() || '';
        if (socialSource) {
          for (const s of extractScriptsFromSnippet(socialSource)) {
            if (s.src && blockedPopunderUrls.has(s.src.toLowerCase())) continue;
            desiredScripts.set(s.key, s);
          }
        }
      }
      // Also evaluate any managed Social Bar placements with device & page targeting
      if (Array.isArray(cfg.managedPlacements)) {
        for (const mp of cfg.managedPlacements) {
          if (!mp.enabled || mp.format !== 'social_bar') continue;
          if (mp.deviceTargeting === 'mobile' && !isMobile) continue;
          if (mp.deviceTargeting === 'desktop' && isMobile) continue;
          if (Array.isArray(mp.pageTargeting) && mp.pageTargeting.length > 0 && !mp.pageTargeting.includes('all')) {
            const tabNorm = activeTab.toLowerCase();
            const allowed = mp.pageTargeting.some((p) => {
              const pn = p.toLowerCase();
              return (
                (pn === 'homepage_hero' && tabNorm === 'home') ||
                (pn === 'music' && tabNorm === 'music') ||
                (pn === 'videos' && tabNorm === 'videos') ||
                (pn === 'podcasts' && tabNorm === 'podcasts') ||
                (pn === 'feed' && tabNorm === 'feed') ||
                pn === tabNorm
              );
            });
            if (!allowed) continue;
          }
          const srcCode = mp.adCode?.trim() || mp.smartlinkUrl?.trim() || '';
          if (!srcCode) continue;
          for (const s of extractScriptsFromSnippet(srcCode)) {
            if (s.src && blockedPopunderUrls.has(s.src.toLowerCase())) continue;
            desiredScripts.set(s.key, s);
          }
        }
      }
      // NOTE: Pop-under ads are NEVER injected globally here.
      // They are armed strictly while DownloadCenterModal is open and fire ONLY on Download buttons.
    }

    // Load only explicitly active global Social Bar campaigns (pop-under is Download-button only)
    for (const ad of advertisements) {
      if (ad.adFormat !== 'social_bar') continue;
      if (!isCampaignActiveNow(ad, isMobile)) continue;
      const source = ad.adCode?.trim() || ad.targetUrl?.trim() || ad.zoneId?.trim() || '';
      if (!source) continue;
      for (const s of extractScriptsFromSnippet(source)) {
        if (s.src && blockedPopunderUrls.has(s.src.toLowerCase())) continue;
        desiredScripts.set(s.key, s);
      }
    }

    // Remove managed script nodes that were disabled
    const existingNodes = document.querySelectorAll<HTMLScriptElement>(`script[${SCRIPT_ATTR}]`);
    existingNodes.forEach((node) => {
      const k = node.getAttribute(SCRIPT_ATTR);
      if (k && !desiredScripts.has(k)) {
        node.remove();
        INJECTED_SCRIPT_KEYS.delete(k);
      }
    });

    // Inject each unique desired script at most once
    desiredScripts.forEach((scriptSpec, key) => {
      if (
        INJECTED_SCRIPT_KEYS.has(key) ||
        document.querySelector(`script[${SCRIPT_ATTR}="${key}"]`)
      ) {
        return;
      }
      // Also guard against duplicate external src URLs already loaded in DOM
      if (scriptSpec.src) {
        const alreadyInDom = Array.from(document.querySelectorAll('script[src]')).some(
          (el) => (el as HTMLScriptElement).src === scriptSpec.src
        );
        if (alreadyInDom) {
          INJECTED_SCRIPT_KEYS.add(key);
          return;
        }
      }

      const scriptEl = document.createElement('script');
      scriptEl.setAttribute(SCRIPT_ATTR, key);

      for (const [attrName, attrVal] of Object.entries(scriptSpec.attrs)) {
        if (attrName === 'type') {
          scriptEl.type = attrVal || 'text/javascript';
        } else if (attrName !== 'async' && attrName !== 'defer') {
          scriptEl.setAttribute(attrName, attrVal);
        }
      }

      if (scriptSpec.src) {
        scriptEl.async = scriptSpec.attrs.async !== 'false';
        scriptEl.referrerPolicy = 'no-referrer-when-downgrade';
        scriptEl.src = scriptSpec.src;
      } else if (scriptSpec.inlineCode) {
        scriptEl.text = scriptSpec.inlineCode;
      } else {
        return;
      }

      INJECTED_SCRIPT_KEYS.add(key);
      document.body.appendChild(scriptEl);
    });
  }, [
    activeTab,
    adminSettings.maintenanceMode,
    adminSettings.adsterraConfig,
    adminSettings.adNetworksConfig,
    adminSettings.adsterraPopunderUrl,
    advertisements,
  ]);

  return null;
};
