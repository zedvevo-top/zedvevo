import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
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
}

const DEFAULT_PUB_ID = '3074779';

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
}) => {
  const [data, setData] = useState<AdsterraLiveStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<'monthly' | 'domains' | 'placements'>('monthly');

  const hasDataRef = useRef(false);

  const loadStats = useCallback(
    async (opts?: { forceRefresh?: boolean; domainId?: number | null }) => {
      const isManual = Boolean(opts?.forceRefresh);
      if (isManual) setRefreshing(true);
      else if (!hasDataRef.current) setLoading(true);
      setError('');
      try {
        const res = await fetchAdminAdsterraStats({
          refresh: opts?.forceRefresh,
          domainId: opts?.domainId !== undefined ? opts.domainId : selectedDomainId,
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
    [selectedDomainId]
  );

  useEffect(() => {
    void loadStats({ domainId: selectedDomainId });
    const timer = window.setInterval(() => {
      void loadStats({ domainId: selectedDomainId });
    }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [selectedDomainId, loadStats]);

  const chartData = useMemo(() => {
    if (!data?.monthlyBreakdown?.length) return [];
    return [...data.monthlyBreakdown]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.label.replace(/\s+\d{4}$/, ''),
        fullLabel: m.label,
        revenue: m.revenue,
        impressions: m.impressions,
        clicks: m.clicks,
        cpm: m.cpm,
      }));
  }, [data?.monthlyBreakdown]);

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

  return (
    <div className="ios-card p-5 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#DCE6F2] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#236BCE]" />
            <h3 className="font-display font-extrabold text-base text-[#071B3A]">
              Adsterra Real-Time Revenue
            </h3>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                connected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              {connected ? `Live · Pub #${pubId}` : configured ? 'Connection Error' : `Awaiting API Key · Pub #${pubId}`}
            </span>
          </div>
          <p className="text-xs text-[#5A6B82]">
            {connected
              ? `Synced from Adsterra Publisher API v3${data?.dbLastUpdateTime ? ` · Last update ${data.dbLastUpdateTime} UTC` : ''}`
              : data?.balanceNote || 'Connect your server-side ADSTERRA_API_KEY secret to display live earnings and monthly revenue.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {connected && data?.availableDomains && data.availableDomains.length > 0 && (
            <select
              value={selectedDomainId ?? ''}
              onChange={(e) => setSelectedDomainId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Filter Adsterra domain"
              className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#071B3A]"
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
            onClick={() => void loadStats({ forceRefresh: true, domainId: selectedDomainId })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white text-xs font-bold transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Syncing...' : 'Refresh Live'}
          </button>
          {onOpenAdsTab && (
            <button
              type="button"
              onClick={onOpenAdsTab}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCE8FA] text-[#236BCE] text-xs font-bold transition-colors"
            >
              API Setup &amp; Controls
            </button>
          )}
        </div>
      </div>

      {!configured && !loading && (
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Adsterra API key secret not configured on server</p>
            <p className="text-amber-800/90 leading-relaxed">
              Add <span className="font-mono font-bold">ADSTERRA_API_KEY</span> (and optionally{' '}
              <span className="font-mono font-bold">ADSTERRA_PUBLISHER_ID=3074779</span>) in Settings &rarr; Secrets and restart the server. Once added, your real-time Adsterra balance, monthly revenue chart, and domain/placement stats load automatically.
            </p>
          </div>
        </div>
      )}

      {error && configured && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-pulse">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2]" />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#071B3A] to-[#102D52] text-white p-4 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                Total Earnings (2-Yr API)
              </p>
              <p className="text-2xl font-extrabold tabular-nums">
                {formatUsd(data?.summary.estimatedTotalEarnings || 0)}
              </p>
              <p className="text-[11px] text-blue-100/80 tabular-nums">
                12 mo: {formatUsd(data?.summary.last12MonthsEarnings || 0)}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] p-4 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B82]">
                This Month
              </p>
              <p className="text-2xl font-extrabold text-[#236BCE] tabular-nums">
                {formatUsd(data?.summary.thisMonthEarnings || 0)}
              </p>
              <p className="text-[11px] text-[#5A6B82] tabular-nums">
                {(data?.summary.thisMonthImpressions || 0).toLocaleString()} impr · {data?.summary.thisMonthClicks || 0} clicks
                {monthDelta ? ` · ${monthDelta}` : ''}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] p-4 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6B82]">
                Today
              </p>
              <p className="text-2xl font-extrabold text-[#071B3A] tabular-nums">
                {formatUsd(data?.summary.todayEarnings || 0)}
              </p>
              <p className="text-[11px] text-[#5A6B82] tabular-nums">
                {(data?.summary.todayImpressions || 0).toLocaleString()} impr · CPM ${(data?.summary.todayCpm || 0).toFixed(3)}
              </p>
            </div>

            <div className="rounded-2xl bg-[#EDF3FC] border border-[#C7DAF7] p-4 space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#236BCE] flex items-center gap-1">
                <Globe className="w-3 h-3" /> zedvevo.xyz
              </p>
              <p className="text-2xl font-extrabold text-[#071B3A] tabular-nums">
                {formatUsd(data?.summary.zedvevoDomainEarnings12m || 0)}
              </p>
              <p className="text-[11px] text-[#5A6B82] tabular-nums">
                This mo: {formatUsd(data?.summary.zedvevoDomainThisMonthEarnings || 0)} · {(data?.summary.zedvevoDomainImpressions12m || 0).toLocaleString()} impr
              </p>
            </div>
          </div>

          {connected && (
            <>
              {/* Monthly Revenue Bar Chart */}
              <div className="rounded-2xl border border-[#DCE6F2] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[#236BCE]" />
                    Monthly Earnings (Last 12 Months · USD)
                  </h4>
                  <span className="text-[11px] text-[#5A6B82] tabular-nums">
                    {(data?.summary.last12MonthsImpressions || 0).toLocaleString()} impressions · {(data?.summary.last12MonthsClicks || 0).toLocaleString()} clicks
                  </span>
                </div>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5ECF5" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 11, fill: '#5A6B82' }}
                        axisLine={{ stroke: '#DCE6F2' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => formatCompactUsd(Number(v))}
                        tick={{ fontSize: 11, fill: '#5A6B82' }}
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
                          border: '1px solid #DCE6F2',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="revenue" fill="#236BCE" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Detailed Breakdown Tabs */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'monthly', label: 'Monthly Breakdown' },
                      { id: 'domains', label: `Domains (${data?.domains.length || 0})` },
                      { id: 'placements', label: `Placements This Month (${data?.placements.length || 0})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                        detailTab === t.id
                          ? 'bg-[#071B3A] text-white'
                          : 'bg-[#F5F7FA] text-[#5A6B82] hover:bg-[#EDF3FC] hover:text-[#071B3A]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="overflow-x-auto rounded-2xl border border-[#DCE6F2]">
                  {detailTab === 'monthly' && (
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#5A6B82] border-b border-[#DCE6F2]">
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
                          <tr key={row.month} className="hover:bg-[#F9FBFE]">
                            <td className="px-4 py-2.5 font-bold text-[#071B3A]">{row.label}</td>
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#236BCE] tabular-nums">
                              {formatUsd(row.revenue)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">
                              {row.impressions.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">
                              {row.clicks.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#5A6B82] tabular-nums">
                              ${row.cpm.toFixed(3)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#5A6B82] tabular-nums">
                              {row.ctr.toFixed(2)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'domains' && (
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#5A6B82] border-b border-[#DCE6F2]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Domain</th>
                          <th className="px-4 py-2.5 font-bold text-right">12-Mo Earnings</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.domains || []).map((dom) => (
                          <tr
                            key={dom.domainId}
                            className={dom.isPrimaryZedvevo ? 'bg-[#EDF3FC]/60' : 'hover:bg-[#F9FBFE]'}
                          >
                            <td className="px-4 py-2.5 font-bold text-[#071B3A]">
                              {dom.domainTitle}
                              {dom.isPrimaryZedvevo && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-[#236BCE] text-white text-[10px] font-bold">
                                  Primary
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#236BCE] tabular-nums">
                              {formatUsd(dom.revenue)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">
                              {dom.impressions.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">
                              {dom.clicks.toLocaleString()}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#5A6B82] tabular-nums">
                              ${dom.cpm.toFixed(3)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'placements' && (
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#5A6B82] border-b border-[#DCE6F2]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Placement</th>
                          <th className="px-4 py-2.5 font-bold">Domain</th>
                          <th className="px-4 py-2.5 font-bold text-right">This Month</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.placements || []).length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-4 text-center text-[#5A6B82]">
                              No placement impressions recorded yet this month.
                            </td>
                          </tr>
                        ) : (
                          (data?.placements || []).map((pl) => (
                            <tr key={pl.placementId} className="hover:bg-[#F9FBFE]">
                              <td className="px-4 py-2.5 font-bold text-[#071B3A]">
                                {pl.title}{' '}
                                <span className="font-mono text-[10px] text-[#5A6B82]">
                                  #{pl.placementId}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-[#5A6B82]">
                                {pl.domainTitle || (pl.domainId ? `Domain #${pl.domainId}` : '—')}
                              </td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#236BCE] tabular-nums">
                                {formatUsd(pl.revenue)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">
                                {pl.impressions.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right text-[#5A6B82] tabular-nums">
                                ${pl.cpm.toFixed(3)}
                              </td>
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCE6F2] text-[11px] text-[#5A6B82]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#071B3A]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Pop-under ads are strictly locked to Music &amp; Video Download buttons only.
            </span>
            <span className="inline-flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-[#236BCE]" />
              {data?.balanceNote}
            </span>
          </div>
        </>
      )}
    </div>
  );
};
