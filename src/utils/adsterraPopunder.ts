import type { AdNetworksConfig, AdsterraConfig, AdvertisementItem, DownloadEventLogItem } from '../types';

const POPUNDER_LAST_KEY = 'zedvevo_popunder_last_ts';
const POPUNDER_SCRIPT_ATTR = 'data-zedvevo-download-popunder';
const DOWNLOAD_CTA_SELECTOR = '[data-zedvevo-download-cta="true"]';
const VIDEO_SECTION_SELECTOR = '[data-zedvevo-video-cta="true"], [data-zedvevo-video-section="true"]';
const VIDEO_PLAYER_PROTECTED_SELECTOR = '[data-zedvevo-video-player="true"], video, iframe';
const MIN_SINGLE_SHOT_GAP_MS = 2500;
const GATED_EVENT_TYPES = new Set([
  'click',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
  'auxclick',
]);

export type PopunderCandidateKind = 'direct_url' | 'script_src' | 'inline_script';

export interface PopunderCandidate {
  id: string;
  label: string;
  kind: PopunderCandidateKind;
  url?: string;
  inlineCode?: string;
  attrs?: Record<string, string>;
}

export interface PopunderTriggerResult {
  outcome: DownloadEventLogItem['eventType'];
  detail: string;
}

// Runtime listener-gating state so pop-under scripts fire ONLY on Download CTA clicks
// or non-player interactions inside Video sections — STRICTLY once per cooldown window.
// Default OFF on Profile, Music, Admin Dashboard, Auth, and Checkout.
// Never intercepts clicks on video player controls (Play, Pause, Seek, Mute, Fullscreen).
let gateInstalled = false;
let popunderArmed = false;
let videoSectionArmed = false;
let popunderSessionTainted = false;
let inlineExecutionDepth = 0;
let pendingExternalScriptLoads = 0;
let activeGestureWindowUntil = 0;
let lastTrustedDownloadCtaClickAt = 0;
let lastLocalPopunderTs = 0;
let popunderFiredForGesture = false;
let configuredCooldownSec = 60;
let overlayObserver: MutationObserver | null = null;

const registeredPopunderScriptUrls = new Set<string>();
const registeredPopunderScriptHosts = new Set<string>();
const loadedScriptKeys = new Set<string>();

const IGNORED_THIRD_PARTY_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  's.ytimg.com',
  'i.ytimg.com',
  'apis.google.com',
  'www.gstatic.com',
  'ssl.gstatic.com',
  'connect.facebook.net',
  'www.facebook.com',
  'firebaseapp.com',
  'firebaseio.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

function hashCode(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.includes('<') || trimmed.includes('>')) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!/^https?:\/\//i.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function resolveCooldownSeconds(adsterraConfig?: AdsterraConfig): number {
  const raw = Number(adsterraConfig?.popunderFrequencySeconds);
  if (Number.isFinite(raw) && raw >= 0) {
    return Math.min(3600, Math.round(raw));
  }
  return 60;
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

function isScriptEndpointUrl(url: string): boolean {
  if (/\.js(\?|$)/i.test(url)) return true;
  try {
    const parsed = new URL(url);
    // Modern ad-network script endpoints (e.g. https://abscloud.org/1/<32-hex>)
    if (/^\/[0-9a-z_-]{1,8}\/[a-f0-9]{20,}(\/|$)/i.test(parsed.pathname)) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function parsePopunderInput(
  label: string,
  raw?: string,
  sourceType: 'url' | 'code' = 'url'
): PopunderCandidate[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];

  const results: PopunderCandidate[] = [];

  // Parse HTML <script> tags (src and/or inline)
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  let foundScriptTag = false;
  while ((match = scriptRegex.exec(trimmed)) !== null) {
    foundScriptTag = true;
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
      const normalized = normalizeHttpUrl(attrs.src);
      if (normalized) {
        delete attrs.src;
        results.push({
          id: `src_${hashCode(normalized)}`,
          label,
          kind: 'script_src',
          url: normalized,
          attrs,
        });
      }
    } else if (inlineBody) {
      results.push({
        id: `inline_${hashCode(inlineBody)}`,
        label,
        kind: 'inline_script',
        inlineCode: inlineBody,
        attrs,
      });
    }
  }

  if (foundScriptTag) {
    return results;
  }

  // Plain URL (without <script> wrapper)
  const normalizedUrl = normalizeHttpUrl(trimmed);
  if (normalizedUrl) {
    const treatAsScript =
      isScriptEndpointUrl(normalizedUrl) ||
      (sourceType === 'code' && /\b(pop|invoke|tag|zone|script)\b/i.test(normalizedUrl));
    results.push({
      id: `${treatAsScript ? 'src' : 'url'}_${hashCode(normalizedUrl)}`,
      label,
      kind: treatAsScript ? 'script_src' : 'direct_url',
      url: normalizedUrl,
    });
    return results;
  }

  // Raw inline JS pasted into a code field without <script> tags
  if (sourceType === 'code' && !trimmed.includes('<')) {
    results.push({
      id: `inline_${hashCode(trimmed)}`,
      label,
      kind: 'inline_script',
      inlineCode: trimmed,
    });
  }

  return results;
}

export function collectPopunderCandidates(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
}): PopunderCandidate[] {
  const { adsterraConfig, adNetworksConfig, legacyPopunderUrl, advertisements } = params;
  const candidates: PopunderCandidate[] = [];
  const seenIds = new Set<string>();
  const isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false;

  const pushAll = (items: PopunderCandidate[]) => {
    for (const item of items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        candidates.push(item);
      }
    }
  };

  if (adsterraConfig?.enabled && adsterraConfig?.popunderEnabled) {
    pushAll(parsePopunderInput('Adsterra', adsterraConfig.popunderUrl, 'url'));
    pushAll(parsePopunderInput('Adsterra', adsterraConfig.popunderCode, 'code'));
    pushAll(parsePopunderInput('Adsterra', adsterraConfig.popunderZoneId, 'url'));
  }

  if (adsterraConfig?.enabled && Array.isArray(adsterraConfig.managedPlacements)) {
    for (const mp of adsterraConfig.managedPlacements) {
      if (!mp.enabled || mp.format !== 'popunder') continue;
      if (mp.deviceTargeting === 'mobile' && !isMobile) continue;
      if (mp.deviceTargeting === 'desktop' && isMobile) continue;
      const label = mp.name?.trim() || 'Adsterra Popunder';
      pushAll(parsePopunderInput(label, mp.smartlinkUrl, 'url'));
      pushAll(parsePopunderInput(label, mp.adCode, 'code'));
    }
  }

  // Also collect popunder-formatted quick-zone placements (e.g. Videos, Video Download, Song Download)
  if (adsterraConfig?.enabled && adsterraConfig.placements) {
    for (const [key, zone] of Object.entries(adsterraConfig.placements)) {
      if (!zone?.enabled || zone.format !== 'popunder') continue;
      if (zone.deviceTargeting === 'mobile' && !isMobile) continue;
      if (zone.deviceTargeting === 'desktop' && isMobile) continue;
      const label = zone.name?.trim() || `Adsterra (${key})`;
      pushAll(parsePopunderInput(label, zone.zoneId, 'url'));
      pushAll(parsePopunderInput(label, zone.adCode, 'code'));
    }
  }

  if (adNetworksConfig?.admaven?.enabled && adNetworksConfig.admaven.popunderEnabled) {
    pushAll(parsePopunderInput('AdMaven', adNetworksConfig.admaven.popunderUrl, 'url'));
    pushAll(parsePopunderInput('AdMaven', adNetworksConfig.admaven.popunderCode, 'code'));
    pushAll(parsePopunderInput('AdMaven', adNetworksConfig.admaven.unitId, 'url'));
  }

  if (adNetworksConfig?.hilltopads?.enabled && adNetworksConfig.hilltopads.popunderEnabled) {
    pushAll(parsePopunderInput('HilltopAds', adNetworksConfig.hilltopads.popunderUrl, 'url'));
    pushAll(parsePopunderInput('HilltopAds', adNetworksConfig.hilltopads.popunderCode, 'code'));
    pushAll(parsePopunderInput('HilltopAds', adNetworksConfig.hilltopads.unitId, 'url'));
  }

  if (adNetworksConfig?.googleAds?.enabled && adNetworksConfig.googleAds.popunderEnabled) {
    pushAll(parsePopunderInput('Google Ads', adNetworksConfig.googleAds.popunderUrl, 'url'));
    pushAll(parsePopunderInput('Google Ads', adNetworksConfig.googleAds.popunderCode, 'code'));
    pushAll(parsePopunderInput('Google Ads', adNetworksConfig.googleAds.unitId, 'url'));
  }

  if (Array.isArray(advertisements)) {
    for (const ad of advertisements) {
      if (ad.adFormat !== 'popunder' || !isCampaignActiveNow(ad, isMobile)) continue;
      const label = ad.provider || 'Ad Campaign';
      pushAll(parsePopunderInput(label, ad.targetUrl, 'url'));
      pushAll(parsePopunderInput(label, ad.adCode, 'code'));
      pushAll(parsePopunderInput(label, ad.zoneId, 'url'));
    }
  }

  if (
    legacyPopunderUrl &&
    (!adsterraConfig || (adsterraConfig.enabled && adsterraConfig.popunderEnabled))
  ) {
    pushAll(parsePopunderInput('Adsterra', legacyPopunderUrl, 'url'));
  }

  return candidates;
}

function readLastPopunderTimestamp(): number {
  let latest = lastLocalPopunderTs;
  if (typeof window === 'undefined') return latest;
  try {
    const sTs = Number(window.sessionStorage.getItem(POPUNDER_LAST_KEY) || 0);
    if (Number.isFinite(sTs) && sTs > latest) latest = sTs;
  } catch {
    // sessionStorage unavailable
  }
  try {
    const lTs = Number(window.localStorage.getItem(POPUNDER_LAST_KEY) || 0);
    if (Number.isFinite(lTs) && lTs > latest) latest = lTs;
  } catch {
    // localStorage unavailable
  }
  return latest;
}

function getEffectiveCooldownMs(cooldownSec: number): number {
  const configuredMs = Number.isFinite(cooldownSec) && cooldownSec > 0 ? cooldownSec * 1000 : 0;
  // Always enforce a short once-per-turn debounce so one click never fires multiple pop-unders
  return Math.max(MIN_SINGLE_SHOT_GAP_MS, configuredMs);
}

function canPassCooldown(cooldownSec: number): boolean {
  if (typeof window === 'undefined') return true;
  const lastTs = readLastPopunderTimestamp();
  const effectiveMs = getEffectiveCooldownMs(cooldownSec);
  if (lastTs > 0 && Date.now() - lastTs < effectiveMs) {
    return false;
  }
  return true;
}

function markCooldownTimestamp(): void {
  const now = Date.now();
  lastLocalPopunderTs = now;
  popunderFiredForGesture = true;
  activeGestureWindowUntil = 0;
  lastTrustedDownloadCtaClickAt = 0;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(POPUNDER_LAST_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  try {
    window.localStorage.setItem(POPUNDER_LAST_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  cleanupPopunderOverlays();
}

function consumeSingleShotPopunderSlot(cooldownSec = configuredCooldownSec): boolean {
  if (popunderFiredForGesture || !canPassCooldown(cooldownSec)) {
    return false;
  }
  markCooldownTimestamp();
  return true;
}

function isEventInsideVideoPlayer(event: Event): boolean {
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function') {
    if (target.closest(VIDEO_PLAYER_PROTECTED_SELECTOR)) return true;
  }
  if (typeof event.composedPath === 'function') {
    for (const node of event.composedPath()) {
      if (node && typeof (node as HTMLElement).getAttribute === 'function') {
        const el = node as HTMLElement;
        const tag = (el.tagName || '').toUpperCase();
        if (
          el.getAttribute('data-zedvevo-video-player') === 'true' ||
          tag === 'VIDEO' ||
          tag === 'IFRAME'
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function isTargetDownloadCta(event: Event): HTMLElement | null {
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function') {
    const found = target.closest<HTMLElement>(DOWNLOAD_CTA_SELECTOR);
    if (found) return found;
  }
  if (typeof event.composedPath === 'function') {
    for (const node of event.composedPath()) {
      if (node && typeof (node as HTMLElement).getAttribute === 'function') {
        const el = node as HTMLElement;
        if (el.getAttribute('data-zedvevo-download-cta') === 'true') {
          return el;
        }
      }
    }
  }
  return null;
}

function isTargetVideoSectionOrCta(event: Event): HTMLElement | null {
  // Never intercept clicks directly on the video player or its controls
  if (isEventInsideVideoPlayer(event)) return null;
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function') {
    const found = target.closest<HTMLElement>(VIDEO_SECTION_SELECTOR);
    if (found) return found;
  }
  if (typeof event.composedPath === 'function') {
    for (const node of event.composedPath()) {
      if (node && typeof (node as HTMLElement).getAttribute === 'function') {
        const el = node as HTMLElement;
        if (
          el.getAttribute('data-zedvevo-video-cta') === 'true' ||
          el.getAttribute('data-zedvevo-video-section') === 'true'
        ) {
          return el;
        }
      }
    }
  }
  return null;
}

function isTargetAllowedForActivePopunder(event: Event): HTMLElement | null {
  if (popunderArmed) {
    const dlEl = isTargetDownloadCta(event);
    if (dlEl) return dlEl;
  }
  if (videoSectionArmed) {
    const vidEl = isTargetVideoSectionOrCta(event);
    if (vidEl) return vidEl;
  }
  return null;
}

function isCurrentlyInAllowedDownloadGesture(): boolean {
  if (!popunderArmed && !videoSectionArmed) return false;
  if (popunderFiredForGesture || !canPassCooldown(configuredCooldownSec)) return false;
  const now = Date.now();
  return (
    lastTrustedDownloadCtaClickAt > 0 &&
    now - lastTrustedDownloadCtaClickAt <= 900 &&
    now <= activeGestureWindowUntil
  );
}

function isDownloadPopunderEventAllowed(event: Event): boolean {
  // Strictly default-off outside active Download CTAs and Video sections
  if (!popunderArmed && !videoSectionArmed) return false;
  if (isEventInsideVideoPlayer(event)) return false;
  if (popunderFiredForGesture || !canPassCooldown(configuredCooldownSec)) return false;

  const ctaEl = isTargetAllowedForActivePopunder(event);
  if (!ctaEl) return false;
  if ((ctaEl as HTMLButtonElement).disabled) return false;

  const now = Date.now();
  if (event.type === 'pointerdown' || event.type === 'mousedown' || event.type === 'touchstart') {
    lastTrustedDownloadCtaClickAt = now;
    activeGestureWindowUntil = now + 900;
    return true;
  }

  if (now <= activeGestureWindowUntil && lastTrustedDownloadCtaClickAt > 0) {
    return true;
  }

  // Keyboard activation (Enter/Space) fires click without pointerdown/mousedown
  if (event.type === 'click') {
    lastTrustedDownloadCtaClickAt = now;
    activeGestureWindowUntil = now + 250;
    return true;
  }

  return false;
}

function isPopunderCallerStack(): boolean {
  if (inlineExecutionDepth > 0) return true;
  const stack = new Error().stack || '';
  if (!stack) return false;

  for (const url of registeredPopunderScriptUrls) {
    if (stack.includes(url)) return true;
  }
  for (const host of registeredPopunderScriptHosts) {
    if (stack.includes(host)) return true;
  }

  // Once any pop-under script has been injected in this session, also catch
  // rotating CDN domains, eval/Function/blob/data frames, and dynamically loaded sub-scripts.
  if (pendingExternalScriptLoads > 0 || popunderSessionTainted) {
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const urlsInStack = stack.match(/https?:\/\/[^\s):]+/gi) || [];
    for (const rawUrl of urlsInStack) {
      if (appOrigin && rawUrl.startsWith(appOrigin)) continue;
      try {
        const h = new URL(rawUrl).hostname.toLowerCase();
        if (!IGNORED_THIRD_PARTY_HOSTS.has(h)) {
          return true;
        }
      } catch {
        // ignore parse failure
      }
    }

    if (
      popunderSessionTainted &&
      urlsInStack.length > 0 &&
      !urlsInStack.some((u) => appOrigin && u.startsWith(appOrigin)) &&
      /(?:blob:|data:|<anonymous>|\beval\b)/i.test(stack)
    ) {
      return true;
    }

    if (
      popunderSessionTainted &&
      urlsInStack.length === 0 &&
      /(?:blob:|data:|<anonymous>|\beval\b|Function)/i.test(stack)
    ) {
      return true;
    }
  }

  return false;
}

function isSuspiciousPopunderOverlay(node: Node): boolean {
  if (typeof window === 'undefined' || !(node instanceof HTMLElement)) return false;
  if (node.parentElement !== document.body) return false;
  if (node.id === 'root' || node.getAttribute('role') === 'dialog') return false;
  if (node.hasAttribute('data-zedvevo-download-modal')) return false;
  const tag = node.tagName.toLowerCase();
  if (tag !== 'div' && tag !== 'a' && tag !== 'span' && tag !== 'section') return false;
  // Never touch Radix portals / dialogs / Zedvevo UI containers
  for (let i = 0; i < node.attributes.length; i += 1) {
    const name = node.attributes[i].name.toLowerCase();
    if (name.startsWith('data-radix') || name.startsWith('data-zedvevo')) return false;
  }

  const cs = window.getComputedStyle(node);
  if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
  if (cs.pointerEvents === 'none') return false;

  const z = parseInt(cs.zIndex || '0', 10);
  if (!Number.isFinite(z) || z < 1000000) return false;

  const rect = node.getBoundingClientRect();
  const vw = window.innerWidth || 1;
  const vh = window.innerHeight || 1;
  const coversViewport = rect.width >= vw * 0.7 && rect.height >= vh * 0.7;
  if (!coversViewport) return false;

  const opacity = parseFloat(cs.opacity || '1');
  const bg = (cs.backgroundColor || '').replace(/\s+/g, '').toLowerCase();
  const isTransparent = opacity <= 0.05 || bg === 'transparent' || bg === 'rgba(0,0,0,0)';
  const hasVisibleText = (node.innerText || '').trim().length > 0;

  return isTransparent && !hasVisibleText;
}

function cleanupPopunderOverlays(): void {
  if (typeof document === 'undefined' || !document.body) return;
  const children = Array.from(document.body.children);
  for (const child of children) {
    if (isSuspiciousPopunderOverlay(child)) {
      try {
        child.remove();
      } catch {
        // ignore removal failure
      }
    }
  }
}

function ensureOverlayObserver(): void {
  if (overlayObserver || typeof MutationObserver === 'undefined' || typeof document === 'undefined' || !document.body) {
    return;
  }
  overlayObserver = new MutationObserver((mutations) => {
    if (!popunderSessionTainted) return;
    // Remove invisible full-screen click-jacking overlays whenever pop-unders are disarmed
    // OR while cooldown is active, so video playback is NEVER blocked by transparent overlays.
    const shouldStrip = (!popunderArmed && !videoSectionArmed) || !canPassCooldown(configuredCooldownSec);
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (isSuspiciousPopunderOverlay(node)) {
          if (shouldStrip || videoSectionArmed) {
            try {
              (node as HTMLElement).remove();
            } catch {
              // ignore
            }
          }
        }
      });
    }
  });
  overlayObserver.observe(document.body, { childList: true });
}

function wrapEventTargetAddListener(
  owner: { addEventListener?: EventTarget['addEventListener'] } | null | undefined
): void {
  if (!owner || typeof owner.addEventListener !== 'function') return;
  if ((owner as { __zedvevoGateWrapped?: boolean }).__zedvevoGateWrapped) return;

  const origAdd = owner.addEventListener;
  const wrappedAdd: EventTarget['addEventListener'] = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ) {
    if (listener && GATED_EVENT_TYPES.has(type) && isPopunderCallerStack()) {
      const gated: EventListener = function (this: unknown, event: Event) {
        if (!isDownloadPopunderEventAllowed(event)) return;
        const result =
          typeof listener === 'function'
            ? listener.call(this, event)
            : listener.handleEvent(event);
        return result;
      };
      return origAdd.call(this, type, gated, options);
    }
    return origAdd.call(this, type, listener, options);
  };

  try {
    Object.defineProperty(owner, '__zedvevoGateWrapped', { value: true });
    owner.addEventListener = wrappedAdd;
  } catch {
    // Ignore read-only prototypes
  }
}

function guardWindowRealm(win: Window & typeof globalThis): void {
  if (!win) return;
  try {
    if (win.EventTarget && win.EventTarget.prototype) {
      wrapEventTargetAddListener(win.EventTarget.prototype);
    }
    if (Object.prototype.hasOwnProperty.call(win, 'addEventListener')) {
      wrapEventTargetAddListener(win);
    }
    if (win.document && Object.prototype.hasOwnProperty.call(win.document, 'addEventListener')) {
      wrapEventTargetAddListener(win.document);
    }
    if (win.document?.documentElement && Object.prototype.hasOwnProperty.call(win.document.documentElement, 'addEventListener')) {
      wrapEventTargetAddListener(win.document.documentElement);
    }
    if (win.document?.body && Object.prototype.hasOwnProperty.call(win.document.body, 'addEventListener')) {
      wrapEventTargetAddListener(win.document.body);
    }
  } catch {
    // ignore cross-origin realm access
  }

  try {
    if (typeof win.open === 'function' && !(win.open as { __zedvevoOpenGuarded?: boolean }).__zedvevoOpenGuarded) {
      const origOpen = win.open.bind(win);
      const guardedOpen: typeof win.open = function (...args) {
        const callerIsPopunder = isPopunderCallerStack();
        const urlStr = typeof args[0] === 'string' ? args[0] : '';
        const targetIsKnownPopunder =
          urlStr &&
          Array.from(registeredPopunderScriptHosts).some((h) => h && urlStr.toLowerCase().includes(h));

        if (callerIsPopunder || targetIsKnownPopunder) {
          if (!isCurrentlyInAllowedDownloadGesture()) {
            return null;
          }
          // Atomically consume the single allowed pop-under slot for this turn/cooldown
          if (!consumeSingleShotPopunderSlot(configuredCooldownSec)) {
            return null;
          }
        }
        return origOpen(...args);
      };
      Object.defineProperty(guardedOpen, '__zedvevoOpenGuarded', { value: true });
      win.open = guardedOpen;
    }
  } catch {
    // Ignore read-only window.open or cross-origin restrictions
  }

  try {
    const anchorProto = win.HTMLAnchorElement?.prototype as
      | (HTMLAnchorElement & { __zedvevoAnchorGuarded?: boolean })
      | undefined;
    if (anchorProto && typeof anchorProto.click === 'function' && !anchorProto.__zedvevoAnchorGuarded) {
      const origAnchorClick = anchorProto.click;
      anchorProto.click = function (this: HTMLAnchorElement) {
        if (isPopunderCallerStack()) {
          if (!isCurrentlyInAllowedDownloadGesture()) {
            return;
          }
          if (!consumeSingleShotPopunderSlot(configuredCooldownSec)) {
            return;
          }
        }
        return origAnchorClick.call(this);
      };
      Object.defineProperty(anchorProto, '__zedvevoAnchorGuarded', { value: true });
    }
  } catch {
    // Ignore read-only anchor prototype
  }
}

function installPopunderEventGate(): void {
  if (gateInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  gateInstalled = true;

  // Capture-phase gesture tracker: allows Download CTAs (when armed) and Video sections
  // (when on Videos / Video Download tabs), and immediately clears gesture window elsewhere.
  const trackGesture = (event: Event) => {
    // Never arm pop-under gestures on video player controls
    if (isEventInsideVideoPlayer(event)) {
      activeGestureWindowUntil = 0;
      lastTrustedDownloadCtaClickAt = 0;
      return;
    }
    const allowedEl = isTargetAllowedForActivePopunder(event);
    if (allowedEl && !(allowedEl as HTMLButtonElement).disabled) {
      if (event.type === 'pointerdown' || event.type === 'mousedown' || event.type === 'touchstart') {
        if (canPassCooldown(configuredCooldownSec)) {
          const now = Date.now();
          popunderFiredForGesture = false;
          lastTrustedDownloadCtaClickAt = now;
          activeGestureWindowUntil = now + 900;
        } else {
          activeGestureWindowUntil = 0;
          lastTrustedDownloadCtaClickAt = 0;
        }
      } else if (event.type === 'click') {
        // Keyboard activation fallback without starting a second window if already fired
        if (!popunderFiredForGesture && canPassCooldown(configuredCooldownSec)) {
          const now = Date.now();
          lastTrustedDownloadCtaClickAt = now;
          activeGestureWindowUntil = now + 350;
        }
      }
      return;
    }
    // Click outside Download CTA / Video section instantly resets the gesture window
    activeGestureWindowUntil = 0;
    lastTrustedDownloadCtaClickAt = 0;
  };
  for (const evtName of ['pointerdown', 'mousedown', 'touchstart', 'click', 'auxclick']) {
    window.addEventListener(evtName, trackGesture, true);
  }

  guardWindowRealm(window);

  // Guard blank/same-origin iframes appended by pop-under scripts to steal clean window.open
  if (typeof Node !== 'undefined' && Node.prototype && !(Node.prototype as { __zedvevoAppendGuarded?: boolean }).__zedvevoAppendGuarded) {
    const origAppendChild = Node.prototype.appendChild;
    Node.prototype.appendChild = function <T extends Node>(this: Node, child: T): T {
      const inserted = origAppendChild.call(this, child) as T;
      if (popunderSessionTainted && inserted && (inserted as unknown as HTMLElement).tagName === 'IFRAME') {
        try {
          const iframe = inserted as unknown as HTMLIFrameElement;
          const src = (iframe.getAttribute('src') || '').trim().toLowerCase();
          if ((!src || src === 'about:blank' || src === 'javascript:false') && iframe.contentWindow) {
            guardWindowRealm(iframe.contentWindow as Window & typeof globalThis);
          }
        } catch {
          // cross-origin iframe
        }
      }
      return inserted;
    };
    try {
      Object.defineProperty(Node.prototype, '__zedvevoAppendGuarded', { value: true });
    } catch {
      // ignore
    }
  }
}

function guardDirectOnClickAssignments(
  hadWinClick: boolean,
  hadDocClick: boolean,
  hadBodyClick: boolean
): void {
  const wrapProp = (obj: Record<string, unknown> | null | undefined, prop: string) => {
    if (!obj) return;
    const fn = obj[prop];
    if (typeof fn === 'function' && !(fn as { __zedvevoGated?: boolean }).__zedvevoGated) {
      const gated = function (this: unknown, event: Event) {
        if (!isDownloadPopunderEventAllowed(event)) return;
        return (fn as (e: Event) => unknown).call(this, event);
      };
      (gated as { __zedvevoGated?: boolean }).__zedvevoGated = true;
      try {
        obj[prop] = gated;
      } catch {
        // ignore
      }
    }
  };
  if (!hadWinClick) wrapProp(window as unknown as Record<string, unknown>, 'onclick');
  if (!hadDocClick) wrapProp(document as unknown as Record<string, unknown>, 'onclick');
  if (!hadBodyClick) wrapProp(document.body as unknown as Record<string, unknown>, 'onclick');
}

function injectGatedScriptCandidate(candidate: PopunderCandidate): boolean {
  if (typeof document === 'undefined') return false;
  if (loadedScriptKeys.has(candidate.id)) return true;

  installPopunderEventGate();

  const hadWinClick = typeof window.onclick === 'function';
  const hadDocClick = typeof document.onclick === 'function';
  const hadBodyClick = typeof document.body?.onclick === 'function';

  if (candidate.kind === 'script_src' && candidate.url) {
    const existing = document.querySelector(`script[${POPUNDER_SCRIPT_ATTR}="${candidate.id}"]`);
    if (existing) {
      loadedScriptKeys.add(candidate.id);
      return true;
    }

    registeredPopunderScriptUrls.add(candidate.url);
    try {
      registeredPopunderScriptHosts.add(new URL(candidate.url).hostname.toLowerCase());
    } catch {
      // ignore
    }

    const script = document.createElement('script');
    script.setAttribute(POPUNDER_SCRIPT_ATTR, candidate.id);
    script.setAttribute('data-cfasync', 'false');
    if (candidate.attrs) {
      for (const [k, v] of Object.entries(candidate.attrs)) {
        if (k === 'type') {
          script.type = v || 'text/javascript';
        } else if (k !== 'async' && k !== 'defer') {
          script.setAttribute(k, v);
        }
      }
    }
    script.async = true;
    script.referrerPolicy = 'no-referrer-when-downgrade';

    pendingExternalScriptLoads += 1;
    popunderSessionTainted = true;
    ensureOverlayObserver();
    const finishLoad = () => {
      pendingExternalScriptLoads = Math.max(0, pendingExternalScriptLoads - 1);
      guardDirectOnClickAssignments(hadWinClick, hadDocClick, hadBodyClick);
      if (!popunderArmed && !videoSectionArmed) {
        cleanupPopunderOverlays();
      }
    };
    script.addEventListener('load', finishLoad, { once: true });
    script.addEventListener('error', finishLoad, { once: true });
    script.src = candidate.url;

    loadedScriptKeys.add(candidate.id);
    document.body.appendChild(script);
    return true;
  }

  if (candidate.kind === 'inline_script' && candidate.inlineCode) {
    const script = document.createElement('script');
    script.setAttribute(POPUNDER_SCRIPT_ATTR, candidate.id);
    if (candidate.attrs?.type) {
      script.type = candidate.attrs.type;
    }
    script.text = candidate.inlineCode;

    loadedScriptKeys.add(candidate.id);
    popunderSessionTainted = true;
    ensureOverlayObserver();
    inlineExecutionDepth += 1;
    try {
      document.body.appendChild(script);
      guardDirectOnClickAssignments(hadWinClick, hadDocClick, hadBodyClick);
    } finally {
      inlineExecutionDepth = Math.max(0, inlineExecutionDepth - 1);
    }
    return true;
  }

  return false;
}

/**
 * Arms script-based popunder tags ONLY on the video download page / modal for a video download.
 * Never call globally or on Music, Profile, or other tabs.
 */
export function preloadDownloadPopunderScripts(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
}): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;

  installPopunderEventGate();
  configuredCooldownSec = resolveCooldownSeconds(params.adsterraConfig);
  const candidates = collectPopunderCandidates(params);
  const scriptCandidates = candidates.filter((c) => c.kind === 'script_src' || c.kind === 'inline_script');
  if (scriptCandidates.length === 0) {
    popunderArmed = false;
    return 0;
  }

  popunderArmed = true;
  let loadedCount = 0;

  for (const candidate of scriptCandidates) {
    if (injectGatedScriptCandidate(candidate)) {
      loadedCount += 1;
    }
  }
  return loadedCount;
}

/**
 * Arms script-based pop-under tags across ALL Video sections (Videos page, Video Download page,
 * Theater Player, Trending/Most Viewed video rails, Channels, Watch History, Bookmarks).
 */
export function preloadVideoSectionPopunderScripts(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
}): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;

  installPopunderEventGate();
  configuredCooldownSec = resolveCooldownSeconds(params.adsterraConfig);
  const candidates = collectPopunderCandidates(params);
  const scriptCandidates = candidates.filter((c) => c.kind === 'script_src' || c.kind === 'inline_script');
  if (scriptCandidates.length === 0) {
    videoSectionArmed = false;
    return 0;
  }

  videoSectionArmed = true;
  let loadedCount = 0;

  for (const candidate of scriptCandidates) {
    if (injectGatedScriptCandidate(candidate)) {
      loadedCount += 1;
    }
  }
  return loadedCount;
}

/**
 * Disarms video-section pop-under scripts while leaving Download modal armed if open.
 */
export function disarmVideoSectionPopunderScripts(): void {
  videoSectionArmed = false;
  if (!popunderArmed) {
    activeGestureWindowUntil = 0;
    lastTrustedDownloadCtaClickAt = 0;
    cleanupPopunderOverlays();
  }
}

/**
 * Immediately disarms all pop-under scripts and cleans up any injected script tags or
 * invisible full-screen click-jacking overlays when leaving Video sections / Download modal
 * or navigating to Profile / Music / Admin Dashboard / Home.
 */
export function disarmDownloadPopunderScripts(): void {
  popunderArmed = false;
  videoSectionArmed = false;
  activeGestureWindowUntil = 0;
  lastTrustedDownloadCtaClickAt = 0;
  if (typeof document === 'undefined') return;
  try {
    document.querySelectorAll(`script[${POPUNDER_SCRIPT_ATTR}]`).forEach((node) => {
      node.remove();
    });
  } catch {
    // ignore
  }
  cleanupPopunderOverlays();
}

function openDirectPopunderUrl(targetUrl: string, allowAnchorFallback: boolean): boolean {
  // Do NOT pass 'noopener,noreferrer' in windowFeatures because browsers return null even on success.
  // Instead, open normally and detach win.opener immediately.
  const win = window.open(targetUrl, '_blank');
  if (win && !win.closed) {
    try {
      win.opener = null;
    } catch {
      // ignore cross-origin restriction
    }
    try {
      window.focus();
    } catch {
      // Cross-origin browsers restrict focus safely
    }
    return true;
  }

  // Only attempt hidden anchor fallback on explicit Download CTAs (never on video playback clicks)
  // so blocked popups never double-trigger or hijack video playback.
  if (!allowAnchorFallback) {
    return false;
  }
  try {
    const a = document.createElement('a');
    a.href = targetUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return false;
  } catch {
    return false;
  }
}

/**
 * Triggers a configured pop-under STRICTLY from a genuine user click on ANY
 * Download button (song, video, podcast, etc.) — never on playback, navigation, or page load.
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
  bypassCooldown?: boolean;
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
    bypassCooldown = false,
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

  // Strictly enforce: pop-under ads run ONLY when users click a Download button
  const normalizedMedia = (mediaType || 'download').toString().trim().toLowerCase() || 'download';

  const candidates = collectPopunderCandidates({
    adsterraConfig,
    adNetworksConfig,
    legacyPopunderUrl,
    advertisements,
  });

  if (candidates.length === 0) {
    return report('popunder_disabled', 'No active download pop-under ad configured in Admin settings');
  }

  const cooldownSec = resolveCooldownSeconds(adsterraConfig);
  configuredCooldownSec = cooldownSec;

  if (!bypassCooldown && !canPassCooldown(cooldownSec)) {
    return report('popunder_skipped_cap', `Cooldown active (${Math.round(getEffectiveCooldownMs(cooldownSec) / 1000)}s)`);
  }

  // Prefer already-armed scripts or direct URLs so the current click fires synchronously ONCE
  const directCandidates = candidates.filter((c) => c.kind === 'direct_url' && c.url);
  const scriptCandidates = candidates.filter((c) => c.kind === 'script_src' || c.kind === 'inline_script');
  const isAnyArmed = popunderArmed || videoSectionArmed;
  const armedScripts = isAnyArmed
    ? scriptCandidates.filter((c) => loadedScriptKeys.has(c.id))
    : [];

  // Only inject script-based pop-under tags when armed inside Download Center or Video sections.
  if (isAnyArmed) {
    for (const sc of scriptCandidates) {
      injectGatedScriptCandidate(sc);
    }
  }

  // Atomically consume the single pop-under slot BEFORE opening anything (zero race window)
  if (!bypassCooldown) {
    markCooldownTimestamp();
  }

  // If preloaded popunder scripts are already armed, they handled this click gesture synchronously
  if (armedScripts.length > 0 && directCandidates.length === 0) {
    const chosen = armedScripts[Math.floor(Date.now() / 1000) % armedScripts.length];
    return report('popunder_triggered', `${chosen.label} pop-under script fired on ${normalizedMedia} interaction`);
  }

  // Otherwise if a Direct Link URL is configured, open it strictly ONCE during this user gesture
  if (directCandidates.length > 0) {
    const chosen = directCandidates[Math.floor(Date.now() / 1000) % directCandidates.length];
    if (chosen.url) {
      try {
        const allowAnchorFallback = normalizedMedia !== 'video_section';
        const opened = openDirectPopunderUrl(chosen.url, allowAnchorFallback);
        if (!opened) {
          return report('popunder_blocked', `Browser popup blocker suppressed ${chosen.label} pop-under`);
        }
        return report('popunder_triggered', `${chosen.label} pop-under opened on ${normalizedMedia} interaction`);
      } catch {
        return report('popunder_blocked', `${chosen.label} pop-under blocked by browser policy`);
      }
    }
  }

  // Fallback: script was initialized & gated inside active context on this click
  const chosenScript = scriptCandidates[0];
  if (isAnyArmed && chosenScript) {
    return report(
      'popunder_triggered',
      `${chosenScript.label} pop-under script initialized on ${normalizedMedia} interaction`
    );
  }

  return report('popunder_disabled', 'Pop-under script is not armed yet; configure a Direct Link URL or open a video section');
}

/**
 * Triggers configured pop-under ads on ANY video section interaction (clicking a video card,
 * playing a video, switching video feeds/channels, or opening a video from Home, Feed, Search,
 * Artists, Podcasts, Library, or Profile). Respects cooldown and never blocks video playback.
 */
export function triggerAdsterraPopunderOnVideoSection(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
  mediaId?: string;
  mediaTitle?: string;
  bypassCooldown?: boolean;
  logFn?: (payload: {
    eventType: DownloadEventLogItem['eventType'];
    mediaId?: string;
    mediaTitle?: string;
    format?: string;
    detail?: string;
  }) => void;
}): PopunderTriggerResult {
  if (typeof window === 'undefined') {
    return { outcome: 'popunder_disabled', detail: 'No browser window context' };
  }
  const candidates = collectPopunderCandidates({
    adsterraConfig: params.adsterraConfig,
    adNetworksConfig: params.adNetworksConfig,
    legacyPopunderUrl: params.legacyPopunderUrl,
    advertisements: params.advertisements,
  });
  if (candidates.length === 0) {
    return { outcome: 'popunder_disabled', detail: 'No active pop-under ad configured' };
  }
  return triggerAdsterraPopunderOnDownload({
    mediaType: 'video_section',
    adsterraConfig: params.adsterraConfig,
    adNetworksConfig: params.adNetworksConfig,
    legacyPopunderUrl: params.legacyPopunderUrl,
    advertisements: params.advertisements,
    mediaId: params.mediaId,
    mediaTitle: params.mediaTitle,
    format: 'video',
    bypassCooldown: params.bypassCooldown,
    logFn: params.logFn,
  });
}
