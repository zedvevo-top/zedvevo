export const DEFAULT_ADSTERRA_PUBLISHER_ID = '3074779';
const ADSTERRA_API_BASE = 'https://api3.adsterratools.com/publisher';

export interface AdsterraDomainItem {
  id: number;
  title: string;
}

export interface AdsterraPlacementItem {
  id: number;
  domainId: number;
  domainTitle?: string;
  title: string;
  alias?: string;
  directUrl?: string;
}

export interface AdsterraDailyStat {
  date: string;
  label: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraMonthlyStat {
  month: string; // YYYY-MM
  label: string; // e.g. Dec 2026
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraWeeklyStat {
  weekStart: string; // YYYY-MM-DD (Monday)
  weekEnd: string;   // YYYY-MM-DD (Sunday)
  label: string;     // e.g. Dec 14 – Dec 20
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraAccountFinancials {
  balanceSupported: boolean;
  paymentHistorySupported: boolean;
  portalSnapshotConfigured?: boolean;
  confirmedBalanceUsd?: number | null;
  balanceAsOfDate?: string;
  accruedSinceSnapshotUsd?: number | null;
  balanceUpdatedAt?: string;
  currentBalance: number | null;
  pendingPayments: number | null;
  paidWithdrawalsTotal: number | null;
  remainingPayableBalance: number | null;
  portalUrl: string;
  note: string;
}

export interface AdsterraWalletSnapshot {
  confirmedBalanceUsd?: number | null;
  pendingPaymentsUsd?: number | null;
  paidWithdrawalsTotalUsd?: number | null;
  balanceAsOfDate?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface AdsterraDomainStat {
  domainId: number;
  domainTitle: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
  isPrimaryZedvevo: boolean;
}

export interface AdsterraPlacementStat {
  placementId: number;
  domainId?: number;
  domainTitle?: string;
  title: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraCountryStat {
  country: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraRangeSummary {
  startDate: string;
  finishDate: string;
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
}

export interface AdsterraConnectionTestResult {
  configured: boolean;
  connected: boolean;
  connectionStatus: 'connected' | 'failed' | 'not_configured';
  publisherId: string;
  domainsCount: number;
  placementsCount: number;
  availableDomains: AdsterraDomainItem[];
  availablePlacements: AdsterraPlacementItem[];
  latencyMs: number;
  checkedAt: string;
  lastSyncedAt?: string;
  message: string;
}

export interface AdsterraLiveStatsPayload {
  configured: boolean;
  connected: boolean;
  connectionStatus: 'connected' | 'failed' | 'not_configured';
  publisherId: string;
  currency: 'USD';
  balanceNote: string;
  accountFinancials: AdsterraAccountFinancials;
  error?: string;
  fetchedAt: string;
  lastSyncedAt?: string;
  dbLastUpdateTime?: string;
  dbDateTime?: string;
  selectedDomainId: number | null;
  selectedPlacementId: number | null;
  countrySupported: boolean;
  countryNote?: string;
  range: AdsterraRangeSummary;
  summary: {
    estimatedTotalEarnings: number;
    lifetimeImpressions: number;
    lifetimeClicks: number;
    lifetimeRangeStart: string;
    previousYearEarnings: number;
    last12MonthsEarnings: number;
    last12MonthsImpressions: number;
    last12MonthsClicks: number;
    last12MonthsCpm: number;
    last12MonthsCtr: number;
    thisMonthEarnings: number;
    thisMonthImpressions: number;
    thisMonthClicks: number;
    thisMonthCpm: number;
    thisMonthCtr: number;
    lastMonthEarnings: number;
    lastMonthImpressions: number;
    lastMonthClicks: number;
    lastMonthCpm: number;
    lastMonthCtr: number;
    last7DaysEarnings: number;
    last7DaysImpressions: number;
    last7DaysClicks: number;
    last7DaysCpm: number;
    last7DaysCtr: number;
    last30DaysEarnings: number;
    last30DaysImpressions: number;
    last30DaysClicks: number;
    last30DaysCpm: number;
    last30DaysCtr: number;
    todayEarnings: number;
    todayImpressions: number;
    todayClicks: number;
    todayCpm: number;
    todayCtr: number;
    yesterdayEarnings: number;
    yesterdayImpressions: number;
    yesterdayClicks: number;
    zedvevoDomainEarnings12m: number;
    zedvevoDomainImpressions12m: number;
    zedvevoDomainClicks12m: number;
    zedvevoDomainThisMonthEarnings: number;
  };
  dailyBreakdown: AdsterraDailyStat[];
  weeklyBreakdown: AdsterraWeeklyStat[];
  monthlyBreakdown: AdsterraMonthlyStat[];
  domains: AdsterraDomainStat[];
  placements: AdsterraPlacementStat[];
  countryBreakdown: AdsterraCountryStat[];
  availableDomains: AdsterraDomainItem[];
  availablePlacements: AdsterraPlacementItem[];
}

interface RawAdsterraStatRow {
  date?: string;
  domain?: number;
  placement?: number;
  country?: string;
  impression?: number;
  clicks?: number;
  ctr?: number;
  cpm?: number;
  revenue?: number;
}

interface RawAdsterraStatsResponse {
  items?: RawAdsterraStatRow[];
  itemCount?: number;
  dbLastUpdateTime?: string;
  dbDateTime?: string;
}

interface RawDomainsResponse {
  items?: Array<{ id?: number; title?: string }>;
}

interface RawPlacementsResponse {
  items?: Array<{
    id?: number;
    domain_id?: number;
    title?: string;
    alias?: string;
    direct_url?: string;
  }>;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12 && y) {
    return `${MONTH_NAMES[idx]} ${y}`;
  }
  return ym;
}

function formatShortDayLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12 && d && y) {
    return `${MONTH_NAMES[idx]} ${Number(d)}`;
  }
  return ymd;
}

function getWeekBounds(ymd: string): { weekStart: string; weekEnd: string } {
  const ms = Date.parse(`${ymd}T00:00:00Z`);
  if (Number.isNaN(ms)) return { weekStart: ymd, weekEnd: ymd };
  const dt = new Date(ms);
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(dt);
  mon.setUTCDate(dt.getUTCDate() + diffToMon);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  return { weekStart: formatDateIso(mon), weekEnd: formatDateIso(sun) };
}

const UNAVAILABLE_WALLET_FINANCIALS: AdsterraAccountFinancials = {
  balanceSupported: false,
  paymentHistorySupported: false,
  portalSnapshotConfigured: false,
  confirmedBalanceUsd: null,
  accruedSinceSnapshotUsd: null,
  currentBalance: null,
  pendingPayments: null,
  paidWithdrawalsTotal: null,
  remainingPayableBalance: null,
  portalUrl: 'https://publishers.adsterra.com/',
  note:
    'Adsterra Publisher API v3 provides verified reporting metrics (impressions, clicks, CTR, CPM, and revenue) via GET stats/domains/placements, and does not expose payout wallet endpoints directly. Save your current Adsterra portal balance below to track your live current account balance automatically as new API earnings accrue.',
};

function safeNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function computeCpm(revenue: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return Number(((revenue / impressions) * 1000).toFixed(3));
}

function computeCtr(clicks: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return Number(((clicks / impressions) * 100).toFixed(3));
}

function roundUsd(val: number): number {
  return Number(val.toFixed(4));
}

function isValidIsoDate(val?: string | null): val is string {
  return Boolean(val && ISO_DATE_RE.test(val.trim()));
}

function clampDaysRange(startIso: string, finishIso: string): { startDate: string; finishDate: string } {
  const now = new Date();
  const todayIso = formatDateIso(now);
  let end = isValidIsoDate(finishIso) ? finishIso.trim() : todayIso;
  if (end > todayIso) end = todayIso;

  let start = isValidIsoDate(startIso) ? startIso.trim() : end;
  if (start > end) start = end;

  const endMs = Date.parse(`${end}T00:00:00Z`);
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const maxSpanMs = 364 * 86400 * 1000;
  if (!Number.isNaN(endMs) && !Number.isNaN(startMs) && endMs - startMs > maxSpanMs) {
    start = formatDateIso(new Date(endMs - maxSpanMs));
  }
  return { startDate: start, finishDate: end };
}

export function getEffectiveAdsterraPublisherId(): string {
  const cleaned = (process.env.ADSTERRA_PUBLISHER_ID || DEFAULT_ADSTERRA_PUBLISHER_ID)
    .trim()
    .replace(/^["']|["']$/g, '');
  return cleaned || DEFAULT_ADSTERRA_PUBLISHER_ID;
}

function sanitizeAdsterraApiKey(raw: string): string {
  let cleaned = (raw || '').trim().replace(/^["']|["']$/g, '').trim();
  cleaned = cleaned.replace(/^(?:ADSTERRA_API_KEY\s*=|x-api-key\s*:|bearer\s+)/i, '').trim();
  return cleaned.replace(/^["']|["']$/g, '').trim();
}

export function getEffectiveAdsterraApiKey(): string {
  return sanitizeAdsterraApiKey(process.env.ADSTERRA_API_KEY || '');
}

export interface AdsterraServiceOptions {
  getApiKey?: () => string;
  getPublisherId?: () => string;
  getWalletSnapshot?: () => AdsterraWalletSnapshot | null;
}

export function createAdsterraService(serviceOptions?: AdsterraServiceOptions) {
  const cache = new Map<string, { expiresAt: number; payload: AdsterraLiveStatsPayload }>();
  const CACHE_TTL_MS = 60_000;
  let lastSuccessfulSyncIso: string | undefined;

  function resolveWalletFinancials(
    accruedSinceSnapshotUsd: number,
    todayIso: string,
    apiConnected: boolean
  ): AdsterraAccountFinancials {
    const snap = serviceOptions?.getWalletSnapshot?.();
    const hasConfirmed =
      typeof snap?.confirmedBalanceUsd === 'number' &&
      Number.isFinite(snap.confirmedBalanceUsd) &&
      snap.confirmedBalanceUsd >= 0;
    if (!hasConfirmed) {
      return UNAVAILABLE_WALLET_FINANCIALS;
    }
    const baseUsd = roundUsd(Number(snap!.confirmedBalanceUsd));
    const asOfDate = isValidIsoDate(snap?.balanceAsOfDate) ? snap!.balanceAsOfDate!.trim() : todayIso;
    const accruedUsd = apiConnected ? roundUsd(Math.max(0, accruedSinceSnapshotUsd)) : 0;
    const liveBalance = roundUsd(baseUsd + accruedUsd);
    const pendingUsd =
      typeof snap?.pendingPaymentsUsd === 'number' && Number.isFinite(snap.pendingPaymentsUsd) && snap.pendingPaymentsUsd >= 0
        ? roundUsd(snap.pendingPaymentsUsd)
        : null;
    const paidUsd =
      typeof snap?.paidWithdrawalsTotalUsd === 'number' &&
      Number.isFinite(snap.paidWithdrawalsTotalUsd) &&
      snap.paidWithdrawalsTotalUsd >= 0
        ? roundUsd(snap.paidWithdrawalsTotalUsd)
        : null;
    const remainingUsd = roundUsd(Math.max(0, liveBalance - (pendingUsd ?? 0)));

    return {
      balanceSupported: true,
      paymentHistorySupported: paidUsd !== null || pendingUsd !== null,
      portalSnapshotConfigured: true,
      confirmedBalanceUsd: baseUsd,
      balanceAsOfDate: asOfDate,
      accruedSinceSnapshotUsd: accruedUsd,
      balanceUpdatedAt: snap?.updatedAt,
      currentBalance: liveBalance,
      pendingPayments: pendingUsd,
      paidWithdrawalsTotal: paidUsd,
      remainingPayableBalance: remainingUsd,
      portalUrl: 'https://publishers.adsterra.com/',
      note: apiConnected
        ? `Current Account Money = Saved Adsterra portal balance ($${baseUsd.toFixed(2)} as of ${asOfDate}) + $${accruedUsd.toFixed(4)} live API earnings accrued since ${asOfDate}.`
        : `Showing saved Adsterra portal balance ($${baseUsd.toFixed(2)} as of ${asOfDate}). Connect Adsterra API to add live accrued earnings.`,
    };
  }

  function resolveApiKey(): string {
    const custom = serviceOptions?.getApiKey?.();
    if (typeof custom === 'string' && custom.trim()) {
      return sanitizeAdsterraApiKey(custom);
    }
    return getEffectiveAdsterraApiKey();
  }

  function resolvePublisherId(): string {
    const custom = serviceOptions?.getPublisherId?.();
    if (typeof custom === 'string' && custom.trim()) {
      return custom.trim().replace(/^["']|["']$/g, '');
    }
    return getEffectiveAdsterraPublisherId();
  }

  function clearCache() {
    cache.clear();
  }

  async function adsterraGet<T>(
    apiKey: string,
    endpoint: string,
    params?: Record<string, string | number | undefined>,
    attempt = 0
  ): Promise<T> {
    const url = new URL(`${ADSTERRA_API_BASE}/${endpoint}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') {
          url.searchParams.append(k, String(v));
        }
      }
    }
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < 1) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        return adsterraGet<T>(apiKey, endpoint, params, attempt + 1);
      }
      const errText = await res.text().catch(() => '');
      let msg = `Adsterra API returned HTTP ${res.status}`;
      let detail = '';
      try {
        const parsed = JSON.parse(errText) as { message?: string; error?: string };
        detail = (parsed?.message || parsed?.error || '').trim();
      } catch {
        // ignore parse error
      }
      if (res.status === 401 || res.status === 403) {
        msg = detail
          ? `Adsterra API rejected the API token (HTTP ${res.status}): ${detail}`
          : `Adsterra API rejected the API token (HTTP ${res.status}). Check your Publisher API token and save again.`;
      } else if (res.status === 429) {
        msg = 'Adsterra API rate limit reached (HTTP 429). Please wait a moment and click Refresh Live.';
      } else if (detail) {
        msg = `Adsterra API: ${detail} (HTTP ${res.status})`;
      }
      throw new Error(msg);
    }

    return (await res.json()) as T;
  }

  function buildUnconfiguredPayload(
    publisherId: string,
    selectedDomainId: number | null,
    selectedPlacementId: number | null,
    rangeStart: string,
    rangeFinish: string,
    errorMsg?: string
  ): AdsterraLiveStatsPayload {
    return {
      configured: false,
      connected: false,
      connectionStatus: 'not_configured',
      publisherId,
      currency: 'USD',
      balanceNote:
        'Enter your Adsterra Publisher API token under Settings → Adsterra Integration (or set ADSTERRA_API_KEY on the server) to stream real-time Adsterra statistics from api3.adsterratools.com/publisher.',
      accountFinancials: resolveWalletFinancials(0, formatDateIso(new Date()), false),
      error: errorMsg,
      fetchedAt: new Date().toISOString(),
      lastSyncedAt: lastSuccessfulSyncIso,
      selectedDomainId,
      selectedPlacementId,
      countrySupported: false,
      countryNote: 'Connect your Adsterra API token to load country statistics.',
      range: {
        startDate: rangeStart,
        finishDate: rangeFinish,
        revenue: 0,
        impressions: 0,
        clicks: 0,
        cpm: 0,
        ctr: 0,
      },
      summary: {
        estimatedTotalEarnings: 0,
        lifetimeImpressions: 0,
        lifetimeClicks: 0,
        lifetimeRangeStart: `${new Date().getUTCFullYear() - 4}-01-01`,
        previousYearEarnings: 0,
        last12MonthsEarnings: 0,
        last12MonthsImpressions: 0,
        last12MonthsClicks: 0,
        last12MonthsCpm: 0,
        last12MonthsCtr: 0,
        thisMonthEarnings: 0,
        thisMonthImpressions: 0,
        thisMonthClicks: 0,
        thisMonthCpm: 0,
        thisMonthCtr: 0,
        lastMonthEarnings: 0,
        lastMonthImpressions: 0,
        lastMonthClicks: 0,
        lastMonthCpm: 0,
        lastMonthCtr: 0,
        last7DaysEarnings: 0,
        last7DaysImpressions: 0,
        last7DaysClicks: 0,
        last7DaysCpm: 0,
        last7DaysCtr: 0,
        last30DaysEarnings: 0,
        last30DaysImpressions: 0,
        last30DaysClicks: 0,
        last30DaysCpm: 0,
        last30DaysCtr: 0,
        todayEarnings: 0,
        todayImpressions: 0,
        todayClicks: 0,
        todayCpm: 0,
        todayCtr: 0,
        yesterdayEarnings: 0,
        yesterdayImpressions: 0,
        yesterdayClicks: 0,
        zedvevoDomainEarnings12m: 0,
        zedvevoDomainImpressions12m: 0,
        zedvevoDomainClicks12m: 0,
        zedvevoDomainThisMonthEarnings: 0,
      },
      dailyBreakdown: [],
      weeklyBreakdown: [],
      monthlyBreakdown: [],
      domains: [],
      placements: [],
      countryBreakdown: [],
      availableDomains: [],
      availablePlacements: [],
    };
  }

  async function testConnection(): Promise<AdsterraConnectionTestResult> {
    const publisherId = resolvePublisherId();
    const apiKey = resolveApiKey();
    const checkedAt = new Date().toISOString();

    if (!apiKey) {
      return {
        configured: false,
        connected: false,
        connectionStatus: 'not_configured',
        publisherId,
        domainsCount: 0,
        placementsCount: 0,
        availableDomains: [],
        availablePlacements: [],
        latencyMs: 0,
        checkedAt,
        lastSyncedAt: lastSuccessfulSyncIso,
        message: 'Adsterra Publisher API token is not configured yet. Enter your token and click Save & Connect.',
      };
    }

    const started = Date.now();
    try {
      const [domainsRes, placementsRes] = await Promise.all([
        adsterraGet<RawDomainsResponse>(apiKey, 'domains.json'),
        adsterraGet<RawPlacementsResponse>(apiKey, 'placements.json').catch(() => ({
          items: [] as NonNullable<RawPlacementsResponse['items']>,
        })),
      ]);

      const availableDomains: AdsterraDomainItem[] = (domainsRes.items || [])
        .filter((d) => typeof d.id === 'number' && typeof d.title === 'string')
        .map((d) => ({ id: d.id as number, title: d.title as string }));

      const domainMap = new Map<number, string>();
      for (const d of availableDomains) domainMap.set(d.id, d.title);

      const availablePlacements: AdsterraPlacementItem[] = (placementsRes.items || [])
        .filter((p) => typeof p.id === 'number')
        .map((p) => {
          const dId = typeof p.domain_id === 'number' ? p.domain_id : 0;
          return {
            id: p.id as number,
            domainId: dId,
            domainTitle: domainMap.get(dId),
            title: p.alias || p.title || `Placement #${p.id}`,
            alias: p.alias,
            directUrl: p.direct_url,
          };
        });

      lastSuccessfulSyncIso = new Date().toISOString();
      return {
        configured: true,
        connected: true,
        connectionStatus: 'connected',
        publisherId,
        domainsCount: availableDomains.length,
        placementsCount: availablePlacements.length,
        availableDomains,
        availablePlacements,
        latencyMs: Date.now() - started,
        checkedAt,
        lastSyncedAt: lastSuccessfulSyncIso,
        message: `Connected to Adsterra Publisher API v3. Retrieved ${availableDomains.length} website(s) and ${availablePlacements.length} placement(s).`,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        connectionStatus: 'failed',
        publisherId,
        domainsCount: 0,
        placementsCount: 0,
        availableDomains: [],
        availablePlacements: [],
        latencyMs: Date.now() - started,
        checkedAt,
        lastSyncedAt: lastSuccessfulSyncIso,
        message: err instanceof Error ? err.message : 'Unable to reach Adsterra Publisher API.',
      };
    }
  }

  async function fetchLiveStats(options?: {
    forceRefresh?: boolean;
    domainId?: number | null;
    placementId?: number | null;
    startDate?: string;
    finishDate?: string;
  }): Promise<AdsterraLiveStatsPayload> {
    const publisherId = resolvePublisherId();
    const apiKey = resolveApiKey();
    const selectedDomainId =
      typeof options?.domainId === 'number' && Number.isFinite(options.domainId) && options.domainId > 0
        ? Math.trunc(options.domainId)
        : null;
    const selectedPlacementId =
      typeof options?.placementId === 'number' && Number.isFinite(options.placementId) && options.placementId > 0
        ? Math.trunc(options.placementId)
        : null;

    const now = new Date();
    const todayIso = formatDateIso(now);
    const d30 = new Date(now);
    d30.setUTCDate(d30.getUTCDate() - 29);
    const defaultStart30 = formatDateIso(d30);

    const { startDate: rangeStart, finishDate: rangeFinish } = clampDaysRange(
      options?.startDate || defaultStart30,
      options?.finishDate || todayIso
    );

    if (!apiKey) {
      return buildUnconfiguredPayload(
        publisherId,
        selectedDomainId,
        selectedPlacementId,
        rangeStart,
        rangeFinish
      );
    }

    const cacheKey = `${selectedDomainId || 'all'}_${selectedPlacementId || 'all'}_${rangeStart}_${rangeFinish}`;
    const cached = cache.get(cacheKey);
    if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }

    const yesterdayDate = new Date(now);
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
    const yesterdayIso = formatDateIso(yesterdayDate);

    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6);
    const last7StartIso = formatDateIso(sevenDaysAgo);

    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 29);
    const last30StartIso = formatDateIso(thirtyDaysAgo);

    const currentYear = now.getUTCFullYear();
    const currentMonthKey = todayIso.slice(0, 7);
    const lastMonthDate = new Date(Date.UTC(currentYear, now.getUTCMonth() - 1, 1));
    const lastMonthKey = formatDateIso(lastMonthDate).slice(0, 7);

    // Adsterra Publisher API v3 accepts max 1 year (365 days) per stats request
    const start12mDate = new Date(Date.UTC(currentYear, now.getUTCMonth() - 11, 1));
    const minAllowedStart = new Date(now);
    minAllowedStart.setUTCDate(minAllowedStart.getUTCDate() - 364);
    const rollingStartIso =
      start12mDate < minAllowedStart ? formatDateIso(minAllowedStart) : formatDateIso(start12mDate);

    const prevYearStartIso = `${currentYear - 1}-01-01`;
    const prevYearEndIso = `${currentYear - 1}-12-31`;
    const priorYears: number[] = [];
    for (let yr = currentYear - 2; yr >= 2018; yr -= 1) {
      priorYears.push(yr);
    }
    const lifetimeRangeStart =
      priorYears.length > 0 ? `${priorYears[priorYears.length - 1]}-01-01` : prevYearStartIso;

    const domainFilterParam = selectedDomainId ? String(selectedDomainId) : undefined;
    const placementFilterParam = selectedPlacementId ? String(selectedPlacementId) : undefined;

    const [
      domainsRes,
      placementsRes,
      daily12mRes,
      prevYearRes,
      byDomain12mRes,
      byPlacementRangeRes,
      byCountryRangeRes,
      dailyRangeRes,
    ] = await Promise.all([
      adsterraGet<RawDomainsResponse>(apiKey, 'domains.json'),
      adsterraGet<RawPlacementsResponse>(apiKey, 'placements.json').catch(() => ({
        items: [] as NonNullable<RawPlacementsResponse['items']>,
      })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rollingStartIso,
        finish_date: todayIso,
        'group_by[]': 'date',
        domain: domainFilterParam,
        placement: placementFilterParam,
      }),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: prevYearStartIso,
        finish_date: prevYearEndIso,
        'group_by[]': 'date',
        domain: domainFilterParam,
        placement: placementFilterParam,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rollingStartIso,
        finish_date: todayIso,
        'group_by[]': 'domain',
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rangeStart,
        finish_date: rangeFinish,
        'group_by[]': 'placement',
        domain: domainFilterParam,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rangeStart,
        finish_date: rangeFinish,
        'group_by[]': 'country',
        domain: domainFilterParam,
        placement: placementFilterParam,
      })
        .then((res) => ({ supported: true, items: res.items || [] }))
        .catch(() => ({ supported: false, items: [] as RawAdsterraStatRow[] })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rangeStart,
        finish_date: rangeFinish,
        'group_by[]': 'date',
        domain: domainFilterParam,
        placement: placementFilterParam,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] })),
    ]);

    // Fetch older historical years sequentially (max 2 recent prior years) to avoid bursting Adsterra HTTP 429 rate limits
    const priorYearsResList: RawAdsterraStatsResponse[] = [];
    for (const yr of priorYears.slice(0, 2)) {
      const yrRes = await adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: `${yr}-01-01`,
        finish_date: `${yr}-12-31`,
        'group_by[]': 'date',
        domain: domainFilterParam,
        placement: placementFilterParam,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] }));
      priorYearsResList.push(yrRes);
    }

    const availableDomains: AdsterraDomainItem[] = (domainsRes.items || [])
      .filter((d) => typeof d.id === 'number' && typeof d.title === 'string')
      .map((d) => ({ id: d.id as number, title: d.title as string }));

    const domainTitleMap = new Map<number, string>();
    let zedvevoDomainId: number | null = null;
    for (const d of availableDomains) {
      domainTitleMap.set(d.id, d.title);
      if (d.title.toLowerCase().includes('zedvevo.xyz') || d.title.toLowerCase() === 'zedvevo') {
        zedvevoDomainId = d.id;
      }
    }

    const availablePlacements: AdsterraPlacementItem[] = [];
    const placementMetaMap = new Map<number, AdsterraPlacementItem>();
    for (const p of placementsRes.items || []) {
      if (typeof p.id !== 'number') continue;
      const dId = typeof p.domain_id === 'number' ? p.domain_id : 0;
      const item: AdsterraPlacementItem = {
        id: p.id,
        domainId: dId,
        domainTitle: domainTitleMap.get(dId),
        title: p.alias || p.title || `Placement #${p.id}`,
        alias: p.alias,
        directUrl: p.direct_url,
      };
      placementMetaMap.set(p.id, item);
      availablePlacements.push(item);
    }

    const monthlyMap = new Map<string, { revenue: number; impressions: number; clicks: number }>();
    for (let offset = 11; offset >= 0; offset -= 1) {
      const dt = new Date(Date.UTC(currentYear, now.getUTCMonth() - offset, 1));
      const ym = formatDateIso(dt).slice(0, 7);
      monthlyMap.set(ym, { revenue: 0, impressions: 0, clicks: 0 });
    }

    let last12MonthsEarnings = 0;
    let last12MonthsImpressions = 0;
    let last12MonthsClicks = 0;
    let last7DaysEarnings = 0;
    let last7DaysImpressions = 0;
    let last7DaysClicks = 0;
    let last30DaysEarnings = 0;
    let last30DaysImpressions = 0;
    let last30DaysClicks = 0;
    let todayEarnings = 0;
    let todayImpressions = 0;
    let todayClicks = 0;
    let yesterdayEarnings = 0;
    let yesterdayImpressions = 0;
    let yesterdayClicks = 0;

    for (const row of daily12mRes.items || []) {
      const dateStr = String(row.date || '').slice(0, 10);
      const rev = safeNum(row.revenue);
      const imp = Math.round(safeNum(row.impression));
      const clicks = Math.round(safeNum(row.clicks));

      last12MonthsEarnings += rev;
      last12MonthsImpressions += imp;
      last12MonthsClicks += clicks;

      if (dateStr === todayIso) {
        todayEarnings += rev;
        todayImpressions += imp;
        todayClicks += clicks;
      } else if (dateStr === yesterdayIso) {
        yesterdayEarnings += rev;
        yesterdayImpressions += imp;
        yesterdayClicks += clicks;
      }

      if (dateStr >= last7StartIso && dateStr <= todayIso) {
        last7DaysEarnings += rev;
        last7DaysImpressions += imp;
        last7DaysClicks += clicks;
      }

      if (dateStr >= last30StartIso && dateStr <= todayIso) {
        last30DaysEarnings += rev;
        last30DaysImpressions += imp;
        last30DaysClicks += clicks;
      }

      if (dateStr.length >= 7) {
        const ym = dateStr.slice(0, 7);
        const bucket = monthlyMap.get(ym) || { revenue: 0, impressions: 0, clicks: 0 };
        bucket.revenue += rev;
        bucket.impressions += imp;
        bucket.clicks += clicks;
        monthlyMap.set(ym, bucket);
      }
    }

    const weeklyMap = new Map<
      string,
      { weekStart: string; weekEnd: string; revenue: number; impressions: number; clicks: number }
    >();
    let rangeRevenue = 0;
    let rangeImpressions = 0;
    let rangeClicks = 0;
    const dailyBreakdown: AdsterraDailyStat[] = (dailyRangeRes.items || [])
      .map((row) => {
        const dateStr = String(row.date || '').slice(0, 10);
        const rev = safeNum(row.revenue);
        const imp = Math.round(safeNum(row.impression));
        const clicks = Math.round(safeNum(row.clicks));
        rangeRevenue += rev;
        rangeImpressions += imp;
        rangeClicks += clicks;

        if (dateStr) {
          const { weekStart, weekEnd } = getWeekBounds(dateStr);
          const wb = weeklyMap.get(weekStart) || {
            weekStart,
            weekEnd,
            revenue: 0,
            impressions: 0,
            clicks: 0,
          };
          wb.revenue += rev;
          wb.impressions += imp;
          wb.clicks += clicks;
          weeklyMap.set(weekStart, wb);
        }

        return {
          date: dateStr,
          label: formatShortDayLabel(dateStr),
          revenue: roundUsd(rev),
          impressions: imp,
          clicks,
          cpm: computeCpm(rev, imp),
          ctr: computeCtr(clicks, imp),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const weeklyBreakdown: AdsterraWeeklyStat[] = Array.from(weeklyMap.values())
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
      .map((w) => ({
        weekStart: w.weekStart,
        weekEnd: w.weekEnd,
        label: `${formatShortDayLabel(w.weekStart)}–${formatShortDayLabel(w.weekEnd)}`,
        revenue: roundUsd(w.revenue),
        impressions: w.impressions,
        clicks: w.clicks,
        cpm: computeCpm(w.revenue, w.impressions),
        ctr: computeCtr(w.clicks, w.impressions),
      }));

    const monthlyBreakdown: AdsterraMonthlyStat[] = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, agg]) => ({
        month,
        label: formatMonthLabel(month),
        revenue: roundUsd(agg.revenue),
        impressions: agg.impressions,
        clicks: agg.clicks,
        cpm: computeCpm(agg.revenue, agg.impressions),
        ctr: computeCtr(agg.clicks, agg.impressions),
      }));

    const thisMonthAgg = monthlyMap.get(currentMonthKey) || { revenue: 0, impressions: 0, clicks: 0 };
    const lastMonthAgg = monthlyMap.get(lastMonthKey) || { revenue: 0, impressions: 0, clicks: 0 };

    let previousYearEarnings = 0;
    let olderHistoryEarnings = 0;
    let olderHistoryImpressions = 0;
    let olderHistoryClicks = 0;
    for (const row of prevYearRes.items || []) {
      const dateStr = String(row.date || '').slice(0, 10);
      if (dateStr && dateStr < rollingStartIso) {
        previousYearEarnings += safeNum(row.revenue);
        olderHistoryImpressions += Math.round(safeNum(row.impression));
        olderHistoryClicks += Math.round(safeNum(row.clicks));
      }
    }
    for (const yrRes of priorYearsResList) {
      for (const row of yrRes.items || []) {
        const dateStr = String(row.date || '').slice(0, 10);
        if (dateStr && dateStr < rollingStartIso) {
          olderHistoryEarnings += safeNum(row.revenue);
          olderHistoryImpressions += Math.round(safeNum(row.impression));
          olderHistoryClicks += Math.round(safeNum(row.clicks));
        }
      }
    }

    const domains: AdsterraDomainStat[] = (byDomain12mRes.items || [])
      .map((row) => {
        const dId = Number(row.domain || 0);
        const title = domainTitleMap.get(dId) || `Domain #${dId}`;
        const rev = safeNum(row.revenue);
        const imp = Math.round(safeNum(row.impression));
        const clicks = Math.round(safeNum(row.clicks));
        return {
          domainId: dId,
          domainTitle: title,
          revenue: roundUsd(rev),
          impressions: imp,
          clicks,
          cpm: computeCpm(rev, imp),
          ctr: computeCtr(clicks, imp),
          isPrimaryZedvevo: dId === zedvevoDomainId || title.toLowerCase().includes('zedvevo.xyz'),
        };
      })
      .sort(
        (a, b) =>
          Number(b.isPrimaryZedvevo) - Number(a.isPrimaryZedvevo) ||
          b.revenue - a.revenue ||
          b.impressions - a.impressions
      );

    let zedvevoDomainThisMonthEarnings = 0;
    if (zedvevoDomainId) {
      const zedMonthRes = await adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: `${currentMonthKey}-01`,
        finish_date: todayIso,
        'group_by[]': 'domain',
        domain: zedvevoDomainId,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] }));
      zedvevoDomainThisMonthEarnings = (zedMonthRes.items || []).reduce((s, r) => s + safeNum(r.revenue), 0);
    }

    const zedDom = domains.find((d) => d.isPrimaryZedvevo);

    const placements: AdsterraPlacementStat[] = (byPlacementRangeRes.items || [])
      .map((row) => {
        const pId = Number(row.placement || 0);
        const meta = placementMetaMap.get(pId);
        const rev = safeNum(row.revenue);
        const imp = Math.round(safeNum(row.impression));
        const clicks = Math.round(safeNum(row.clicks));
        return {
          placementId: pId,
          domainId: meta?.domainId,
          domainTitle: meta?.domainTitle,
          title: meta?.title || `Placement #${pId}`,
          revenue: roundUsd(rev),
          impressions: imp,
          clicks,
          cpm: computeCpm(rev, imp),
          ctr: computeCtr(clicks, imp),
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.impressions - a.impressions);

    const countryBreakdown: AdsterraCountryStat[] = byCountryRangeRes.items
      .map((row) => {
        const code = String(row.country || 'UNKNOWN').toUpperCase();
        const rev = safeNum(row.revenue);
        const imp = Math.round(safeNum(row.impression));
        const clicks = Math.round(safeNum(row.clicks));
        return {
          country: code,
          revenue: roundUsd(rev),
          impressions: imp,
          clicks,
          cpm: computeCpm(rev, imp),
          ctr: computeCtr(clicks, imp),
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.impressions - a.impressions)
      .slice(0, 50);

    const walletSnap = serviceOptions?.getWalletSnapshot?.();
    let accruedSinceSnapshotUsd = 0;
    if (
      typeof walletSnap?.confirmedBalanceUsd === 'number' &&
      Number.isFinite(walletSnap.confirmedBalanceUsd) &&
      walletSnap.confirmedBalanceUsd >= 0
    ) {
      const asOfIso = isValidIsoDate(walletSnap.balanceAsOfDate) ? walletSnap.balanceAsOfDate.trim() : todayIso;
      if (asOfIso < todayIso) {
        if (!domainFilterParam && !placementFilterParam && asOfIso >= rollingStartIso) {
          for (const row of daily12mRes.items || []) {
            const dateStr = String(row.date || '').slice(0, 10);
            if (dateStr > asOfIso && dateStr <= todayIso) {
              accruedSinceSnapshotUsd += safeNum(row.revenue);
            }
          }
        } else {
          const nextDayDt = new Date(Date.parse(`${asOfIso}T00:00:00Z`) + 86400 * 1000);
          const nextDayIso = formatDateIso(nextDayDt);
          const clamped = clampDaysRange(nextDayIso, todayIso);
          const sinceRes = await adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
            start_date: clamped.startDate,
            finish_date: clamped.finishDate,
            'group_by[]': 'date',
          }).catch(() => ({ items: [] as RawAdsterraStatRow[] }));
          accruedSinceSnapshotUsd = (sinceRes.items || []).reduce((s, r) => s + safeNum(r.revenue), 0);
        }
      }
    }

    const syncedAt = new Date().toISOString();
    lastSuccessfulSyncIso = syncedAt;

    const accountFinancials = resolveWalletFinancials(accruedSinceSnapshotUsd, todayIso, true);

    const payload: AdsterraLiveStatsPayload = {
      configured: true,
      connected: true,
      connectionStatus: 'connected',
      publisherId,
      currency: 'USD',
      balanceNote: accountFinancials.note,
      accountFinancials,
      fetchedAt: syncedAt,
      lastSyncedAt: syncedAt,
      dbLastUpdateTime: daily12mRes.dbLastUpdateTime,
      dbDateTime: daily12mRes.dbDateTime,
      selectedDomainId,
      selectedPlacementId,
      countrySupported: byCountryRangeRes.supported,
      countryNote: byCountryRangeRes.supported
        ? undefined
        : 'Country-level statistics are not available for the selected date range or API response.',
      range: {
        startDate: rangeStart,
        finishDate: rangeFinish,
        revenue: roundUsd(rangeRevenue),
        impressions: rangeImpressions,
        clicks: rangeClicks,
        cpm: computeCpm(rangeRevenue, rangeImpressions),
        ctr: computeCtr(rangeClicks, rangeImpressions),
      },
      summary: {
        estimatedTotalEarnings: roundUsd(previousYearEarnings + olderHistoryEarnings + last12MonthsEarnings),
        lifetimeImpressions: last12MonthsImpressions + olderHistoryImpressions,
        lifetimeClicks: last12MonthsClicks + olderHistoryClicks,
        lifetimeRangeStart,
        previousYearEarnings: roundUsd(previousYearEarnings),
        last12MonthsEarnings: roundUsd(last12MonthsEarnings),
        last12MonthsImpressions,
        last12MonthsClicks,
        last12MonthsCpm: computeCpm(last12MonthsEarnings, last12MonthsImpressions),
        last12MonthsCtr: computeCtr(last12MonthsClicks, last12MonthsImpressions),
        thisMonthEarnings: roundUsd(thisMonthAgg.revenue),
        thisMonthImpressions: thisMonthAgg.impressions,
        thisMonthClicks: thisMonthAgg.clicks,
        thisMonthCpm: computeCpm(thisMonthAgg.revenue, thisMonthAgg.impressions),
        thisMonthCtr: computeCtr(thisMonthAgg.clicks, thisMonthAgg.impressions),
        lastMonthEarnings: roundUsd(lastMonthAgg.revenue),
        lastMonthImpressions: lastMonthAgg.impressions,
        lastMonthClicks: lastMonthAgg.clicks,
        lastMonthCpm: computeCpm(lastMonthAgg.revenue, lastMonthAgg.impressions),
        lastMonthCtr: computeCtr(lastMonthAgg.clicks, lastMonthAgg.impressions),
        last7DaysEarnings: roundUsd(last7DaysEarnings),
        last7DaysImpressions,
        last7DaysClicks,
        last7DaysCpm: computeCpm(last7DaysEarnings, last7DaysImpressions),
        last7DaysCtr: computeCtr(last7DaysClicks, last7DaysImpressions),
        last30DaysEarnings: roundUsd(last30DaysEarnings),
        last30DaysImpressions,
        last30DaysClicks,
        last30DaysCpm: computeCpm(last30DaysEarnings, last30DaysImpressions),
        last30DaysCtr: computeCtr(last30DaysClicks, last30DaysImpressions),
        todayEarnings: roundUsd(todayEarnings),
        todayImpressions,
        todayClicks,
        todayCpm: computeCpm(todayEarnings, todayImpressions),
        todayCtr: computeCtr(todayClicks, todayImpressions),
        yesterdayEarnings: roundUsd(yesterdayEarnings),
        yesterdayImpressions,
        yesterdayClicks,
        zedvevoDomainEarnings12m: zedDom ? zedDom.revenue : 0,
        zedvevoDomainImpressions12m: zedDom ? zedDom.impressions : 0,
        zedvevoDomainClicks12m: zedDom ? zedDom.clicks : 0,
        zedvevoDomainThisMonthEarnings: roundUsd(zedvevoDomainThisMonthEarnings),
      },
      dailyBreakdown,
      weeklyBreakdown,
      monthlyBreakdown,
      domains,
      placements,
      countryBreakdown,
      availableDomains,
      availablePlacements,
    };

    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
    return payload;
  }

  return { fetchLiveStats, testConnection, clearCache };
}
