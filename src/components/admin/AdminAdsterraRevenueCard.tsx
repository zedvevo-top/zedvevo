import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  DollarSign,
  Globe,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAdminAdsterraStats } from '../../services/downloadMetaService';
import type { AdsterraLiveStatsPayload } from '../../types';

interface AdminAdsterraRevenueCardProps {
  onOpenAdsTab?: () => void;
  compact?: boolean;
  refreshTrigger?: number;
}

type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | '12m' | 'custom';

const DEFAULT_PUB_ID = '3074779';

function formatIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function presetToRange(preset: DatePreset): { startDate: string; finishDate: string } {
  const now = new Date();
  const today = formatIso(now);
  if (preset === 'today') return { startDate: today, finishDate: today };
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setUTCDate(y.getUTCDate() - 1);
    const yIso = formatIso(y);
    return { startDate: yIso, finishDate: yIso };
  }
  if (preset === '7d') {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - 6);
    return { startDate: formatIso(d), finishDate: today };
  }
  if (preset === 'month') {
    return { startDate: `${today.slice(0, 7)}-01`, finishDate: today };
  }
  if (preset === '12m') {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - 364);
    return { startDate: formatIso(d), finishDate: today };
  }
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() - 29);
  return { startDate: formatIso(d), finishDate: today };
}

function formatUsd(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  if (num > 0 && num < 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function formatCompactUsd(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  if (num > 0 && num < 0.01) return `$${num.toFixed(3)}`;
  return `$${num.toFixed(2)}`;
}

export const AdminAdsterraRevenueCard: React.FC<AdminAdsterraRevenueCardProps> = ({
  onOpenAdsTab,
  compact = false,
  refreshTrigger = 0,
}) => {
  const initialRange = useMemo(() => presetToRange('30d'), []);
  const [data, setData] = useState<AdsterraLiveStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState<number | null>(null);
  const [preset, setPreset] = useState<DatePreset>('30d');
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [finishDate, setFinishDate] = useState(initialRange.finishDate);
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');
  const [detailTab, setDetailTab] = useState<'daily' | 'monthly' | 'domains' | 'placements' | 'countries'>('daily');

  const hasDataRef = useRef(false);

  const loadStats = useCallback(
    async (opts?: { forceRefresh?: boolean; domainId?: number | null; start?: string; end?: string }) => {
      const isManual = Boolean(opts?.forceRefresh);
      if (isManual) setRefreshing(true);
      else if (!hasDataRef.current) setLoading(true);
      setError('');
      try {
        const res = await fetchAdminAdsterraStats({
          refresh: opts?.forceRefresh,
          domainId: opts?.domainId !== undefined ? opts.domainId : selectedDomainId,
          startDate: opts?.start ?? startDate,
          finishDate: opts?.end ?? finishDate,
        });
        hasDataRef.current = true;
        setData(res);
        if (res.error) setError(res.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load Adsterra stats.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDomainId, startDate, finishDate]
  );

  useEffect(() => {
    void loadStats({
      forceRefresh: refreshTrigger > 0,
      domainId: selectedDomainId,
      start: startDate,
      end: finishDate,
    });
    const timer = window.setInterval(() => {
      void loadStats({ domainId: selectedDomainId, start: startDate, end: finishDate });
    }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [selectedDomainId, startDate, finishDate, refreshTrigger, loadStats]);

  const applyPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'custom') return;
    const range = presetToRange(nextPreset);
    setStartDate(range.startDate);
    setFinishDate(range.finishDate);
    if (nextPreset === '12m') setChartMode('monthly');
    else setChartMode('daily');
  };

  const chartData = useMemo(() => {
    if (chartMode === 'monthly') {
      if (!data?.monthlyBreakdown?.length) return [];
      return [...data.monthlyBreakdown]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((m) => ({
          label: m.label.replace(/\s+\d{4}$/, ''),
          fullLabel: m.label,
          revenue: m.revenue,
          impressions: m.impressions,
          clicks: m.clicks,
          cpm: m.cpm,
        }));
    }
    if (!data?.dailyBreakdown?.length) return [];
    return data.dailyBreakdown.map((d) => ({
      label: d.label,
      fullLabel: d.date,
      revenue: d.revenue,
      impressions: d.impressions,
      clicks: d.clicks,
      cpm: d.cpm,
    }));
  }, [chartMode, data?.monthlyBreakdown, data?.dailyBreakdown]);

  const monthDelta = useMemo(() => {
    if (!data) return null;
    const cur = data.summary.thisMonthEarnings;
    const prev = data.summary.lastMonthEarnings;
    if (prev <= 0) return cur > 0 ? '+100%' : null;
    const pct = ((cur - prev) / prev) * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs last mo`;
  }, [data]);

  const pubId = data?.publisherId || DEFAULT_PUB_ID;
  const connected = Boolean(data?.connected);
  const configured = Boolean(data?.configured);
  const connectionStatus =
    data?.connectionStatus || (connected ? 'connected' : configured ? 'failed' : 'not_configured');

  const statusPill =
    connectionStatus === 'connected'
      ? { label: `Connected · Pub #${pubId}`, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500 animate-pulse' }
      : connectionStatus === 'failed'
        ? { label: `Failed · Pub #${pubId}`, cls: 'bg-rose-50 text-rose-800 border-rose-200', dot: 'bg-rose-500' }
        : { label: `Not Configured · Pub #${pubId}`, cls: 'bg-amber-50 text-amber-900 border-amber-200', dot: 'bg-amber-500' };

  return (
    <div className="ios-card p-5 md:p-6 space-y-5 border border-[#D4E1F0]">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#DCE6F2] pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#236BCE] shrink-0" />
            <h3 className="font-display font-extrabold text-base text-[#071B3A]">
              Adsterra Real-Time Revenue
            </h3>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusPill.cls}`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusPill.dot}`} />
              {statusPill.label}
            </span>
          </div>
          <p className="text-xs text-[#334155] leading-relaxed">
            {connected
              ? `Synced from Adsterra Publisher API v3 (GET-only)${data?.lastSyncedAt ? ` · Last sync ${new Date(data.lastSyncedAt).toLocaleString()}` : ''}`
              : 'No invented or demo statistics are shown. Connect ADSTERRA_API_KEY in Settings → Secrets to stream real revenue data.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {connected && data?.availableDomains && data.availableDomains.length > 0 && (
            <select
              value={selectedDomainId ?? ''}
              onChange={(e) => setSelectedDomainId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Filter Adsterra domain"
              className="bg-[#F5F7FA] border border-[#C6D6EA] rounded-xl px-3 py-2 text-xs font-semibold text-[#071B3A]"
            >
              <option value="">All Domains (Pub #{pubId})</option>
              {data.availableDomains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadStats({ forceRefresh: true, domainId: selectedDomainId, start: startDate, end: finishDate })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white text-xs font-bold transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Syncing...' : 'Refresh Live'}
          </button>
          {onOpenAdsTab && !compact && (
            <button
              type="button"
              onClick={onOpenAdsTab}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCE8FA] text-[#1D5EC2] text-xs font-bold border border-[#C7DAF7] transition-colors"
            >
              Open Monetisation Centre
            </button>
          )}
        </div>
      </div>

      {/* Date Range Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-[#236BCE] mr-1 shrink-0" />
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
              { id: 'month', label: 'This Month' },
              { id: '12m', label: '12 Months' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                preset === item.id
                  ? 'bg-[#071B3A] text-white'
                  : 'bg-white text-[#334155] border border-[#C6D6EA] hover:bg-[#EDF3FC]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={startDate}
            max={finishDate}
            onChange={(e) => {
              setPreset('custom');
              setStartDate(e.target.value);
            }}
            aria-label="Start date"
            className="bg-white border border-[#C6D6EA] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#071B3A]"
          />
          <span className="text-[#475569] font-semibold">to</span>
          <input
            type="date"
            value={finishDate}
            min={startDate}
            max={formatIso(new Date())}
            onChange={(e) => {
              setPreset('custom');
              setFinishDate(e.target.value);
            }}
            aria-label="Finish date"
            className="bg-white border border-[#C6D6EA] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#071B3A]"
          />
        </div>
      </div>

      {!configured && !loading && (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Adsterra API connection not configured</p>
            <p className="text-amber-900 leading-relaxed">
              Add <span className="font-mono font-bold">ADSTERRA_API_KEY</span> (and optionally{' '}
              <span className="font-mono font-bold">ADSTERRA_PUBLISHER_ID=3074779</span>) in Settings &rarr; Secrets and restart the server. Once added, verified real-time earnings, impressions, clicks, CTR, CPM, and country/domain/placement breakdowns will stream here automatically.
            </p>
          </div>
        </div>
      )}

      {error && configured && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-pulse">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2]" />
          ))}
        </div>
      ) : (
        <>
          {/* Full KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#071B3A] to-[#102D52] text-white p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#93C5FD]">Today</p>
              <p className="text-xl sm:text-2xl font-extrabold tabular-nums">
                {connected ? formatUsd(data?.summary.todayEarnings || 0) : '—'}
              </p>
              <p className="text-[11px] text-blue-100 tabular-nums">
                {connected
                  ? `${(data?.summary.todayImpressions || 0).toLocaleString()} impr · ${data?.summary.todayClicks || 0} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Yesterday</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#071B3A] tabular-nums">
                {connected ? formatUsd(data?.summary.yesterdayEarnings || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `${(data?.summary.yesterdayImpressions || 0).toLocaleString()} impr · ${data?.summary.yesterdayClicks || 0} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Last 7 Days</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#1D5EC2] tabular-nums">
                {connected ? formatUsd(data?.summary.last7DaysEarnings || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `CPM $${(data?.summary.last7DaysCpm || 0).toFixed(3)} · CTR ${(data?.summary.last7DaysCtr || 0).toFixed(2)}%`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#EDF3FC] border border-[#B9D2F5] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#1D5EC2]">Last 30 Days</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#071B3A] tabular-nums">
                {connected ? formatUsd(data?.summary.last30DaysEarnings || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#334155] tabular-nums">
                {connected
                  ? `${(data?.summary.last30DaysImpressions || 0).toLocaleString()} impr · ${(data?.summary.last30DaysClicks || 0).toLocaleString()} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">This Month</p>
              <p className="text-xl font-extrabold text-[#1D5EC2] tabular-nums">
                {connected ? formatUsd(data?.summary.thisMonthEarnings || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected ? monthDelta || `Last mo: ${formatUsd(data?.summary.lastMonthEarnings || 0)}` : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Selected Range</p>
              <p className="text-xl font-extrabold text-[#071B3A] tabular-nums">
                {connected ? formatUsd(data?.range?.revenue || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `${(data?.range?.impressions || 0).toLocaleString()} impr · ${(data?.range?.clicks || 0).toLocaleString()} clicks`
                  : `${startDate} → ${finishDate}`}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">CPM / CTR (Range)</p>
              <p className="text-xl font-extrabold text-[#071B3A] tabular-nums">
                {connected ? `$${(data?.range?.cpm || 0).toFixed(3)}` : '—'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected ? `CTR: ${(data?.range?.ctr || 0).toFixed(2)}%` : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#EDF3FC] border border-[#B9D2F5] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#1D5EC2] flex items-center gap-1">
                <Globe className="w-3 h-3 shrink-0" /> zedvevo.xyz
              </p>
              <p className="text-xl font-extrabold text-[#071B3A] tabular-nums">
                {connected ? formatUsd(data?.summary.zedvevoDomainEarnings12m || 0) : '—'}
              </p>
              <p className="text-[11px] text-[#334155] tabular-nums">
                {connected
                  ? `This mo: ${formatUsd(data?.summary.zedvevoDomainThisMonthEarnings || 0)}`
                  : '12-mo domain total'}
              </p>
            </div>
          </div>

          {connected && (
            <>
              {/* Chart */}
              <div className="rounded-2xl border border-[#C6D6EA] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-[#236BCE]" />
                    {chartMode === 'daily'
                      ? `Daily Earnings (${startDate} to ${finishDate} · USD)`
                      : 'Monthly Earnings (Last 12 Months · USD)'}
                  </h4>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChartMode('daily')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        chartMode === 'daily'
                          ? 'bg-[#071B3A] text-white'
                          : 'bg-[#F5F7FA] text-[#334155] border border-[#C6D6EA]'
                      }`}
                    >
                      Daily
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartMode('monthly')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        chartMode === 'monthly'
                          ? 'bg-[#071B3A] text-white'
                          : 'bg-[#F5F7FA] text-[#334155] border border-[#C6D6EA]'
                      }`}
                    >
                      Monthly
                    </button>
                  </div>
                </div>
                {chartData.length === 0 ? (
                  <div className="h-44 flex items-center justify-center text-xs text-[#475569] bg-[#F5F7FA] rounded-xl border border-dashed border-[#C6D6EA]">
                    No earnings or impressions returned by Adsterra API for this period.
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={{ stroke: '#C6D6EA' }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => formatCompactUsd(Number(v))}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(value: unknown) => [formatUsd(Number(value || 0)), 'Revenue']}
                          labelFormatter={(_, payload) =>
                            (payload?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel || ''
                          }
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #C6D6EA',
                            fontSize: '12px',
                            color: '#071B3A',
                          }}
                        />
                        <Bar dataKey="revenue" fill="#236BCE" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Detailed Breakdown Tabs */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'daily', label: `Daily (${data?.dailyBreakdown?.length || 0})` },
                      { id: 'monthly', label: `Monthly (${data?.monthlyBreakdown?.length || 0})` },
                      { id: 'domains', label: `Domains (${data?.domains?.length || 0})` },
                      { id: 'placements', label: `Placements (${data?.placements?.length || 0})` },
                      { id: 'countries', label: `Countries (${data?.countryBreakdown?.length || 0})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                        detailTab === t.id
                          ? 'bg-[#071B3A] text-white'
                          : 'bg-[#F5F7FA] text-[#334155] border border-[#C6D6EA] hover:bg-[#EDF3FC]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-2xl border border-[#C6D6EA] bg-white">
                  {detailTab === 'daily' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Date</th>
                          <th className="px-4 py-2.5 font-bold text-right">Earnings (USD)</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                          <th className="px-4 py-2.5 font-bold text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.dailyBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-4 text-center text-[#475569]">
                              No daily records reported for this date range.
                            </td>
                          </tr>
                        ) : (
                          [...(data?.dailyBreakdown || [])].reverse().map((row) => (
                            <tr key={row.date} className="hover:bg-[#F8FAFD]">
                              <td className="px-4 py-2.5 font-bold text-[#071B3A]">{row.date}</td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] tabular-nums">{formatUsd(row.revenue)}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.impressions.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.clicks.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${row.cpm.toFixed(3)}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{row.ctr.toFixed(2)}%</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'monthly' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Month</th>
                          <th className="px-4 py-2.5 font-bold text-right">Earnings (USD)</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                          <th className="px-4 py-2.5 font-bold text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.monthlyBreakdown || []).map((row) => (
                          <tr key={row.month} className="hover:bg-[#F8FAFD]">
                            <td className="px-4 py-2.5 font-bold text-[#071B3A]">{row.label}</td>
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] tabular-nums">{formatUsd(row.revenue)}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.impressions.toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.clicks.toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${row.cpm.toFixed(3)}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{row.ctr.toFixed(2)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'domains' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Domain</th>
                          <th className="px-4 py-2.5 font-bold text-right">12-Mo Earnings</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                          <th className="px-4 py-2.5 font-bold text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.domains || []).map((dom) => (
                          <tr key={dom.domainId} className={dom.isPrimaryZedvevo ? 'bg-[#EDF3FC]/70' : 'hover:bg-[#F8FAFD]'}>
                            <td className="px-4 py-2.5 font-bold text-[#071B3A]">
                              {dom.domainTitle}{' '}
                              <span className="font-mono text-[10px] text-[#475569]">#{dom.domainId}</span>
                              {dom.isPrimaryZedvevo && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-[#236BCE] text-white text-[10px] font-bold">
                                  Primary
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] tabular-nums">{formatUsd(dom.revenue)}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{dom.impressions.toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{dom.clicks.toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${dom.cpm.toFixed(3)}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{dom.ctr.toFixed(2)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'placements' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Placement</th>
                          <th className="px-4 py-2.5 font-bold">Domain</th>
                          <th className="px-4 py-2.5 font-bold text-right">Range Earnings</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.placements || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-4 text-center text-[#475569]">
                              No placement impressions reported for this date range.
                            </td>
                          </tr>
                        ) : (
                          (data?.placements || []).map((pl) => (
                            <tr key={pl.placementId} className="hover:bg-[#F8FAFD]">
                              <td className="px-4 py-2.5 font-bold text-[#071B3A]">
                                {pl.title} <span className="font-mono text-[10px] text-[#475569]">#{pl.placementId}</span>
                              </td>
                              <td className="px-4 py-2.5 text-[#334155]">
                                {pl.domainTitle || (pl.domainId ? `Domain #${pl.domainId}` : '—')}
                              </td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] tabular-nums">{formatUsd(pl.revenue)}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{pl.impressions.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{pl.clicks.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${pl.cpm.toFixed(3)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'countries' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Country</th>
                          <th className="px-4 py-2.5 font-bold text-right">Range Earnings</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                          <th className="px-4 py-2.5 font-bold text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.countryBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-4 text-center text-[#475569]">
                              {data?.countryNote || 'No country-level data reported for this date range.'}
                            </td>
                          </tr>
                        ) : (
                          (data?.countryBreakdown || []).map((row) => (
                            <tr key={row.country} className="hover:bg-[#F8FAFD]">
                              <td className="px-4 py-2.5 font-bold text-[#071B3A]">{row.country}</td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] tabular-nums">{formatUsd(row.revenue)}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.impressions.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{row.clicks.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${row.cpm.toFixed(3)}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{row.ctr.toFixed(2)}%</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCE6F2] text-[11px] text-[#334155]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#071B3A]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              Pop-under ads fire only on configured download user interactions — never globally.
            </span>
            <span className="inline-flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
              {data?.balanceNote}
            </span>
          </div>
        </>
      )}
    </div>
  );
};
