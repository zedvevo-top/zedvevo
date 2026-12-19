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

export interface AdsterraMonthlyStat {
  month: string; // YYYY-MM
  label: string; // e.g. Dec 2026
  revenue: number;
  impressions: number;
  clicks: number;
  cpm: number;
  ctr: number;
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

export interface AdsterraLiveStatsPayload {
  configured: boolean;
  connected: boolean;
  publisherId: string;
  currency: 'USD';
  balanceNote: string;
  error?: string;
  fetchedAt: string;
  dbLastUpdateTime?: string;
  dbDateTime?: string;
  selectedDomainId: number | null;
  summary: {
    estimatedTotalEarnings: number;
    previousYearEarnings: number;
    last12MonthsEarnings: number;
    last12MonthsImpressions: number;
    last12MonthsClicks: number;
    thisMonthEarnings: number;
    thisMonthImpressions: number;
    thisMonthClicks: number;
    thisMonthCpm: number;
    thisMonthCtr: number;
    lastMonthEarnings: number;
    todayEarnings: number;
    todayImpressions: number;
    todayClicks: number;
    todayCpm: number;
    yesterdayEarnings: number;
    zedvevoDomainEarnings12m: number;
    zedvevoDomainImpressions12m: number;
    zedvevoDomainClicks12m: number;
    zedvevoDomainThisMonthEarnings: number;
  };
  monthlyBreakdown: AdsterraMonthlyStat[];
  domains: AdsterraDomainStat[];
  placements: AdsterraPlacementStat[];
  availableDomains: AdsterraDomainItem[];
}

interface RawAdsterraStatRow {
  date?: string;
  domain?: number;
  placement?: number;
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

export function getEffectiveAdsterraPublisherId(): string {
  const cleaned = (process.env.ADSTERRA_PUBLISHER_ID || DEFAULT_ADSTERRA_PUBLISHER_ID)
    .trim()
    .replace(/^["']|["']$/g, '');
  return cleaned || DEFAULT_ADSTERRA_PUBLISHER_ID;
}

export function getEffectiveAdsterraApiKey(): string {
  return (process.env.ADSTERRA_API_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '');
}

export function createAdsterraService() {
  const cache = new Map<string, { expiresAt: number; payload: AdsterraLiveStatsPayload }>();
  const CACHE_TTL_MS = 60_000;

  async function adsterraGet<T>(apiKey: string, endpoint: string, params?: Record<string, string | number | undefined>): Promise<T> {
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
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let msg = `Adsterra API returned HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) {
        msg = 'Adsterra API rejected the ADSTERRA_API_KEY secret (HTTP ' + res.status + '). Verify the key in Settings → Secrets.';
      } else if (res.status === 429) {
        msg = 'Adsterra API rate limit reached (HTTP 429). Please wait a moment and click Refresh Live.';
      } else {
        try {
          const parsed = JSON.parse(errText) as { message?: string };
          if (parsed?.message) msg = `Adsterra API: ${parsed.message} (HTTP ${res.status})`;
        } catch {
          // ignore parse error
        }
      }
      throw new Error(msg);
    }

    return (await res.json()) as T;
  }

  function buildUnconfiguredPayload(publisherId: string, selectedDomainId: number | null, errorMsg?: string): AdsterraLiveStatsPayload {
    return {
      configured: false,
      connected: false,
      publisherId,
      currency: 'USD',
      balanceNote:
        'Set the ADSTERRA_API_KEY secret on the server to stream real-time Adsterra earnings and monthly revenue.',
      error: errorMsg,
      fetchedAt: new Date().toISOString(),
      selectedDomainId,
      summary: {
        estimatedTotalEarnings: 0,
        previousYearEarnings: 0,
        last12MonthsEarnings: 0,
        last12MonthsImpressions: 0,
        last12MonthsClicks: 0,
        thisMonthEarnings: 0,
        thisMonthImpressions: 0,
        thisMonthClicks: 0,
        thisMonthCpm: 0,
        thisMonthCtr: 0,
        lastMonthEarnings: 0,
        todayEarnings: 0,
        todayImpressions: 0,
        todayClicks: 0,
        todayCpm: 0,
        yesterdayEarnings: 0,
        zedvevoDomainEarnings12m: 0,
        zedvevoDomainImpressions12m: 0,
        zedvevoDomainClicks12m: 0,
        zedvevoDomainThisMonthEarnings: 0,
      },
      monthlyBreakdown: [],
      domains: [],
      placements: [],
      availableDomains: [],
    };
  }

  async function fetchLiveStats(options?: {
    forceRefresh?: boolean;
    domainId?: number | null;
  }): Promise<AdsterraLiveStatsPayload> {
    const publisherId = getEffectiveAdsterraPublisherId();
    const apiKey = getEffectiveAdsterraApiKey();
    const selectedDomainId =
      typeof options?.domainId === 'number' && Number.isFinite(options.domainId) && options.domainId > 0
        ? Math.trunc(options.domainId)
        : null;

    if (!apiKey) {
      return buildUnconfiguredPayload(publisherId, selectedDomainId);
    }

    const cacheKey = selectedDomainId ? `domain_${selectedDomainId}` : 'all';
    const cached = cache.get(cacheKey);
    if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }

    const now = new Date();
    const todayIso = formatDateIso(now);
    const yesterdayDate = new Date(now);
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
    const yesterdayIso = formatDateIso(yesterdayDate);

    const currentYear = now.getUTCFullYear();
    const currentMonthKey = todayIso.slice(0, 7);
    const thisMonthStartIso = `${currentMonthKey}-01`;

    const lastMonthDate = new Date(Date.UTC(currentYear, now.getUTCMonth() - 1, 1));
    const lastMonthKey = formatDateIso(lastMonthDate).slice(0, 7);

    // Adsterra Publisher API v3 accepts max 1 year (365 days) per stats request
    const start12mDate = new Date(Date.UTC(currentYear, now.getUTCMonth() - 11, 1));
    // Clamp strictly within 364 days of today
    const minAllowedStart = new Date(now);
    minAllowedStart.setUTCDate(minAllowedStart.getUTCDate() - 364);
    const rollingStartIso =
      start12mDate < minAllowedStart ? formatDateIso(minAllowedStart) : formatDateIso(start12mDate);

    const prevYearStartIso = `${currentYear - 1}-01-01`;
    const prevYearEndIso = `${currentYear - 1}-12-31`;

    const domainFilterParam = selectedDomainId ? String(selectedDomainId) : undefined;

    const [
      domainsRes,
      placementsRes,
      daily12mRes,
      prevYearRes,
      byDomain12mRes,
      byPlacementMonthRes,
    ] = await Promise.all([
      adsterraGet<RawDomainsResponse>(apiKey, 'domains.json'),
      adsterraGet<RawPlacementsResponse>(apiKey, 'placements.json'),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rollingStartIso,
        finish_date: todayIso,
        'group_by[]': 'date',
        domain: domainFilterParam,
      }),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: prevYearStartIso,
        finish_date: prevYearEndIso,
        'group_by[]': 'date',
        domain: domainFilterParam,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] })),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: rollingStartIso,
        finish_date: todayIso,
        'group_by[]': 'domain',
      }),
      adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: thisMonthStartIso,
        finish_date: todayIso,
        'group_by[]': 'placement',
        domain: domainFilterParam,
      }),
    ]);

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

    const placementMetaMap = new Map<number, AdsterraPlacementItem>();
    for (const p of placementsRes.items || []) {
      if (typeof p.id !== 'number') continue;
      const dId = typeof p.domain_id === 'number' ? p.domain_id : 0;
      placementMetaMap.set(p.id, {
        id: p.id,
        domainId: dId,
        domainTitle: domainTitleMap.get(dId),
        title: p.alias || p.title || `Placement #${p.id}`,
        alias: p.alias,
        directUrl: p.direct_url,
      });
    }

    // Aggregate daily stats into monthly buckets + today / yesterday / this month / last month
    const monthlyMap = new Map<string, { revenue: number; impressions: number; clicks: number }>();
    // Pre-seed the last 12 months so the chart always shows a complete timeline
    for (let offset = 11; offset >= 0; offset -= 1) {
      const dt = new Date(Date.UTC(currentYear, now.getUTCMonth() - offset, 1));
      const ym = formatDateIso(dt).slice(0, 7);
      monthlyMap.set(ym, { revenue: 0, impressions: 0, clicks: 0 });
    }

    let last12MonthsEarnings = 0;
    let last12MonthsImpressions = 0;
    let last12MonthsClicks = 0;
    let todayEarnings = 0;
    let todayImpressions = 0;
    let todayClicks = 0;
    let yesterdayEarnings = 0;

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

    // Previous year total (avoid double counting if rollingStartIso overlapped prevYear)
    let previousYearEarnings = 0;
    for (const row of prevYearRes.items || []) {
      const dateStr = String(row.date || '').slice(0, 10);
      if (dateStr && dateStr < rollingStartIso) {
        previousYearEarnings += safeNum(row.revenue);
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
      .sort((a, b) => Number(b.isPrimaryZedvevo) - Number(a.isPrimaryZedvevo) || b.revenue - a.revenue || b.impressions - a.impressions);

    let zedvevoDomainThisMonthEarnings = 0;
    if (zedvevoDomainId) {
      const zedMonthRes = await adsterraGet<RawAdsterraStatsResponse>(apiKey, 'stats.json', {
        start_date: thisMonthStartIso,
        finish_date: todayIso,
        'group_by[]': 'domain',
        domain: zedvevoDomainId,
      }).catch(() => ({ items: [] as RawAdsterraStatRow[] }));
      zedvevoDomainThisMonthEarnings = (zedMonthRes.items || []).reduce((s, r) => s + safeNum(r.revenue), 0);
    }

    const zedDom = domains.find((d) => d.isPrimaryZedvevo);

    const placements: AdsterraPlacementStat[] = (byPlacementMonthRes.items || [])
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

    const payload: AdsterraLiveStatsPayload = {
      configured: true,
      connected: true,
      publisherId,
      currency: 'USD',
      balanceNote:
        'Adsterra API v3 reports live verified earnings (not net payout withdrawals). Use your Adsterra panel for paid-out balance history.',
      fetchedAt: new Date().toISOString(),
      dbLastUpdateTime: daily12mRes.dbLastUpdateTime,
      dbDateTime: daily12mRes.dbDateTime,
      selectedDomainId,
      summary: {
        estimatedTotalEarnings: roundUsd(previousYearEarnings + last12MonthsEarnings),
        previousYearEarnings: roundUsd(previousYearEarnings),
        last12MonthsEarnings: roundUsd(last12MonthsEarnings),
        last12MonthsImpressions,
        last12MonthsClicks,
        thisMonthEarnings: roundUsd(thisMonthAgg.revenue),
        thisMonthImpressions: thisMonthAgg.impressions,
        thisMonthClicks: thisMonthAgg.clicks,
        thisMonthCpm: computeCpm(thisMonthAgg.revenue, thisMonthAgg.impressions),
        thisMonthCtr: computeCtr(thisMonthAgg.clicks, thisMonthAgg.impressions),
        lastMonthEarnings: roundUsd(lastMonthAgg.revenue),
        todayEarnings: roundUsd(todayEarnings),
        todayImpressions,
        todayClicks,
        todayCpm: computeCpm(todayEarnings, todayImpressions),
        yesterdayEarnings: roundUsd(yesterdayEarnings),
        zedvevoDomainEarnings12m: zedDom ? zedDom.revenue : 0,
        zedvevoDomainImpressions12m: zedDom ? zedDom.impressions : 0,
        zedvevoDomainClicks12m: zedDom ? zedDom.clicks : 0,
        zedvevoDomainThisMonthEarnings: roundUsd(zedvevoDomainThisMonthEarnings),
      },
      monthlyBreakdown,
      domains,
      placements,
      availableDomains,
    };

    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
    return payload;
  }

  return { fetchLiveStats };
}
