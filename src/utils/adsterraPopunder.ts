import type { AdNetworksConfig, AdsterraConfig, AdvertisementItem, DownloadEventLogItem } from '../types';

const POPUNDER_LAST_KEY = 'zedvevo_popunder_last_ts';
const POPUNDER_SCRIPT_ATTR = 'data-zedvevo-download-popunder';
const DOWNLOAD_CTA_SELECTOR = '[data-zedvevo-download-cta="true"]';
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

// Runtime listener-gating state so preloaded popunder scripts fire ONLY on Download CTA clicks
let gateInstalled = false;
let inlineExecutionDepth = 0;
let pendingExternalScriptLoads = 0;
let activeGestureWindowUntil = 0;
let configuredCooldownSec = 60;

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

function canPassCooldown(cooldownSec: number): boolean {
  if (cooldownSec <= 0 || typeof window === 'undefined') return true;
  try {
    const lastTs = Number(window.sessionStorage.getItem(POPUNDER_LAST_KEY) || 0);
    if (lastTs > 0 && Date.now() - lastTs < cooldownSec * 1000) {
      return false;
    }
  } catch {
    // sessionStorage unavailable
  }
  return true;
}

function markCooldownTimestamp(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(POPUNDER_LAST_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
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

function isDownloadPopunderEventAllowed(event: Event): boolean {
  const ctaEl = isTargetDownloadCta(event);
  if (!ctaEl) return false;
  if ((ctaEl as HTMLButtonElement).disabled) return false;

  const now = Date.now();
  if (event.type === 'pointerdown' || event.type === 'mousedown' || event.type === 'touchstart') {
    if (!canPassCooldown(configuredCooldownSec)) {
      activeGestureWindowUntil = 0;
      return false;
    }
    activeGestureWindowUntil = now + 1200;
    return true;
  }

  if (now <= activeGestureWindowUntil) {
    return true;
  }

  // Keyboard activation (Enter/Space) fires click without pointerdown/mousedown
  if (event.type === 'click' && canPassCooldown(configuredCooldownSec)) {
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

  if (pendingExternalScriptLoads > 0) {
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
  }

  return false;
}

function installPopunderEventGate(): void {
  if (gateInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  gateInstalled = true;

  const wrapTarget = (target: EventTarget | null | undefined) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    const proto = Object.getPrototypeOf(target);
    const owner = Object.prototype.hasOwnProperty.call(target, 'addEventListener')
      ? (target as unknown as { addEventListener: EventTarget['addEventListener'] })
      : proto;
    if (!owner || (owner as { __zedvevoGateWrapped?: boolean }).__zedvevoGateWrapped) return;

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
          if (typeof listener === 'function') {
            return listener.call(this, event);
          }
          return listener.handleEvent(event);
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
  };

  wrapTarget(window);
  wrapTarget(document);
  wrapTarget(document.documentElement);
  wrapTarget(document.body);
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
    const finishLoad = () => {
      pendingExternalScriptLoads = Math.max(0, pendingExternalScriptLoads - 1);
      guardDirectOnClickAssignments(hadWinClick, hadDocClick, hadBodyClick);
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
 * Preloads script-based popunder tags (e.g. Adsterra abscloud.org/effectivegatecpm script tags)
 * with a strict click gate so they execute ONLY on genuine clicks on Download CTA buttons
 * ([data-zedvevo-download-cta="true"]), never on Play, navigation, or format selection.
 */
export function preloadDownloadPopunderScripts(params: {
  adsterraConfig?: AdsterraConfig;
  adNetworksConfig?: AdNetworksConfig;
  legacyPopunderUrl?: string;
  advertisements?: AdvertisementItem[];
}): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;

  configuredCooldownSec = resolveCooldownSeconds(params.adsterraConfig);
  const candidates = collectPopunderCandidates(params);
  let loadedCount = 0;

  for (const candidate of candidates) {
    if (candidate.kind === 'script_src' || candidate.kind === 'inline_script') {
      if (injectGatedScriptCandidate(candidate)) {
        loadedCount += 1;
      }
    }
  }
  return loadedCount;
}

function openDirectPopunderUrl(targetUrl: string): boolean {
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
      win.blur();
      window.focus();
    } catch {
      // Cross-origin browsers restrict blur/focus safely
    }
    return true;
  }

  // Fallback anchor click when window.open returns null (e.g., restricted embedded webview)
  try {
    const a = document.createElement('a');
    a.href = targetUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return Boolean(win);
  } catch {
    return false;
  }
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

  const cooldownSec = resolveCooldownSeconds(adsterraConfig);
  configuredCooldownSec = cooldownSec;

  if (!bypassCooldown && !canPassCooldown(cooldownSec)) {
    return report('popunder_skipped_cap', `Cooldown active (${cooldownSec}s)`);
  }

  // Prefer already-armed scripts or direct URLs so the current click fires synchronously
  const directCandidates = candidates.filter((c) => c.kind === 'direct_url' && c.url);
  const scriptCandidates = candidates.filter((c) => c.kind === 'script_src' || c.kind === 'inline_script');
  const armedScripts = scriptCandidates.filter((c) => loadedScriptKeys.has(c.id));

  // Ensure any uninjected scripts get preloaded & gated now
  for (const sc of scriptCandidates) {
    injectGatedScriptCandidate(sc);
  }

  if (!bypassCooldown) {
    markCooldownTimestamp();
    window.setTimeout(() => {
      activeGestureWindowUntil = 0;
    }, 50);
  }

  // If preloaded popunder scripts are already armed, they handled this click gesture synchronously
  if (armedScripts.length > 0) {
    const chosen = armedScripts[Math.floor(Date.now() / 1000) % armedScripts.length];
    return report('popunder_triggered', `${chosen.label} pop-under script fired on ${mediaType} Download click`);
  }

  // Otherwise if a Direct Link URL is configured, open it synchronously during this user gesture
  if (directCandidates.length > 0) {
    const chosen = directCandidates[Math.floor(Date.now() / 1000) % directCandidates.length];
    if (chosen.url) {
      try {
        const opened = openDirectPopunderUrl(chosen.url);
        if (!opened) {
          return report('popunder_blocked', `Browser popup blocker suppressed ${chosen.label} pop-under; download continued`);
        }
        return report('popunder_triggered', `${chosen.label} pop-under opened on ${mediaType} Download click`);
      } catch {
        return report('popunder_blocked', `${chosen.label} pop-under blocked by browser policy; download continued`);
      }
    }
  }

  // Fallback: script was just injected & gated on this click
  const chosenScript = scriptCandidates[0];
  return report(
    'popunder_triggered',
    `${chosenScript.label} pop-under script initialized on ${mediaType} Download click`
  );
}
