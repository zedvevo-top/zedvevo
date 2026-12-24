import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  Clock,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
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
import { useZedvevo } from '../../context/ZedvevoContext';
import { fetchAdminAdsterraStats, saveAdminAdsterraConfig } from '../../services/downloadMetaService';
import type { AdsterraLiveStatsPayload } from '../../types';

interface AdminAdsterraRevenueCardProps {
  onOpenAdsTab?: () => void;
  compact?: boolean;
  refreshTrigger?: number;
}

type DatePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'month'
  | 'prev_month'
  | '12m'
  | 'custom';

const DEFAULT_PUB_ID = '3074779';
const ADSTERRA_PUBLISHER_PORTAL = 'https://publishers.adsterra.com/';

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
  if (preset === 'prev_month') {
    const firstPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const lastPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { startDate: formatIso(firstPrev), finishDate: formatIso(lastPrev) };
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

// RFC 4180 CSV escaping with protection against spreadsheet formula injection (=, +, -, @, \t, \r)
function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const AdminAdsterraRevenueCard: React.FC<AdminAdsterraRevenueCardProps> = ({
  onOpenAdsTab,
  compact = false,
  refreshTrigger = 0,
}) => {
  const { isAdmin } = useZedvevo();
  const initialRange = useMemo(() => presetToRange('30d'), []);
  const [data, setData] = useState<AdsterraLiveStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState<number | null>(null);
  const [preset, setPreset] = useState<DatePreset>('30d');
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [finishDate, setFinishDate] = useState(initialRange.finishDate);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [chartMode, setChartMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [detailTab, setDetailTab] = useState<
    'daily' | 'weekly' | 'monthly' | 'domains' | 'placements' | 'countries'
  >('daily');
  const [editingBalance, setEditingBalance] = useState(false);
  const [balInput, setBalInput] = useState('');
  const [pendingInput, setPendingInput] = useState('');
  const [paidInput, setPaidInput] = useState('');
  const [asOfInput, setAsOfInput] = useState(() => formatIso(new Date()));
  const [savingBalance, setSavingBalance] = useState(false);
  const [balFeedback, setBalFeedback] = useState('');
  const [balError, setBalError] = useState('');
  const [quickTokenInput, setQuickTokenInput] = useState('');
  const [quickPubIdInput, setQuickPubIdInput] = useState(DEFAULT_PUB_ID);
  const [showQuickToken, setShowQuickToken] = useState(false);
  const [connectingQuick, setConnectingQuick] = useState(false);
  const [quickConnectMsg, setQuickConnectMsg] = useState('');
  const [quickConnectErr, setQuickConnectErr] = useState('');

  const hasDataRef = useRef(false);

  const loadStats = useCallback(
    async (opts?: { forceRefresh?: boolean; domainId?: number | null; start?: string; end?: string }) => {
      if (!isAdmin) return;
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
        setData(res && typeof res === 'object' ? res : null);
        if (res?.error) setError(res.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load Adsterra publisher report.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAdmin, selectedDomainId, startDate, finishDate]
  );

  useEffect(() => {
    if (!isAdmin) return;
    void loadStats({
      forceRefresh: refreshTrigger > 0,
      domainId: selectedDomainId,
      start: startDate,
      end: finishDate,
    });
    if (!autoSyncEnabled) return undefined;
    const timer = window.setInterval(() => {
      void loadStats({ domainId: selectedDomainId, start: startDate, end: finishDate });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isAdmin, selectedDomainId, startDate, finishDate, refreshTrigger, autoSyncEnabled, loadStats]);

  const handleQuickConnectAdsterra = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = quickTokenInput.trim();
    if (token.length < 8) {
      setQuickConnectErr('Paste your Adsterra Publisher API v3 token (8+ characters).');
      return;
    }
    setConnectingQuick(true);
    setQuickConnectErr('');
    setQuickConnectMsg('');
    try {
      const saved = await saveAdminAdsterraConfig({
        apiToken: token,
        publisherId: (quickPubIdInput || DEFAULT_PUB_ID).trim(),
        testConnection: true,
      });
      setQuickTokenInput('');
      setShowQuickToken(false);
      if (saved.testResult?.connected) {
        setQuickConnectMsg(
          `Connected once & synced! Live earnings streaming every 60s.${saved.persistenceWarning ? ` (${saved.persistenceWarning})` : ''}`
        );
      } else if (saved.testResult && !saved.testResult.connected) {
        setQuickConnectErr(saved.testResult.message || 'Adsterra rejected the API token.');
      } else {
        setQuickConnectMsg('Adsterra API token saved securely on server.');
      }
      await loadStats({ forceRefresh: true, domainId: selectedDomainId, start: startDate, end: finishDate });
    } catch (err) {
      setQuickConnectErr(err instanceof Error ? err.message : 'Unable to connect Adsterra API.');
    } finally {
      setConnectingQuick(false);
    }
  };

  useEffect(() => {
    const fin = data?.accountFinancials;
    if (!fin) return;
    if (!editingBalance) {
      setBalInput(
        typeof fin.confirmedBalanceUsd === 'number' ? String(fin.confirmedBalanceUsd) : ''
      );
      setPendingInput(
        typeof fin.pendingPayments === 'number' ? String(fin.pendingPayments) : ''
      );
      setPaidInput(
        typeof fin.paidWithdrawalsTotal === 'number' ? String(fin.paidWithdrawalsTotal) : ''
      );
      setAsOfInput(fin.balanceAsOfDate || formatIso(new Date()));
    }
  }, [data?.accountFinancials, editingBalance]);

  const handleSavePortalBalance = async (clearSnapshot = false) => {
    setSavingBalance(true);
    setBalError('');
    setBalFeedback('');
    try {
      if (clearSnapshot) {
        await saveAdminAdsterraConfig({
          clearBalanceSnapshot: true,
          testConnection: false,
        });
        setBalInput('');
        setPendingInput('');
        setPaidInput('');
        setAsOfInput(formatIso(new Date()));
        setEditingBalance(false);
        setBalFeedback('Saved Adsterra balance snapshot cleared.');
        await loadStats({ forceRefresh: true, domainId: selectedDomainId, start: startDate, end: finishDate });
        return;
      }

      const trimmedBal = balInput.trim();
      const parsedBal = trimmedBal === '' ? NaN : Number(trimmedBal);
      if (!Number.isFinite(parsedBal) || parsedBal < 0) {
        setBalError('Enter the current USD balance shown in your Adsterra Publisher dashboard.');
        setSavingBalance(false);
        return;
      }
      const parsedPending = pendingInput.trim() === '' ? null : Number(pendingInput.trim());
      if (parsedPending !== null && (!Number.isFinite(parsedPending) || parsedPending < 0)) {
        setBalError('Pending payments must be a valid non-negative USD amount or left blank.');
        setSavingBalance(false);
        return;
      }
      const parsedPaid = paidInput.trim() === '' ? null : Number(paidInput.trim());
      if (parsedPaid !== null && (!Number.isFinite(parsedPaid) || parsedPaid < 0)) {
        setBalError('Paid withdrawals must be a valid non-negative USD amount or left blank.');
        setSavingBalance(false);
        return;
      }

      await saveAdminAdsterraConfig({
        confirmedBalanceUsd: parsedBal,
        pendingPaymentsUsd: parsedPending,
        paidWithdrawalsTotalUsd: parsedPaid,
        balanceAsOfDate: asOfInput || formatIso(new Date()),
        testConnection: false,
      });
      setEditingBalance(false);
      setBalFeedback('Actual Adsterra account balance saved and synced with live API earnings.');
      await loadStats({ forceRefresh: true, domainId: selectedDomainId, start: startDate, end: finishDate });
    } catch (err) {
      setBalError(err instanceof Error ? err.message : 'Unable to save Adsterra account balance.');
    } finally {
      setSavingBalance(false);
    }
  };

  const applyPreset = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'custom') return;
    const range = presetToRange(nextPreset);
    setStartDate(range.startDate);
    setFinishDate(range.finishDate);
    if (nextPreset === '12m') setChartMode('monthly');
    else if (nextPreset === '30d' || nextPreset === 'prev_month') setChartMode('daily');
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
    if (chartMode === 'weekly') {
      if (!data?.weeklyBreakdown?.length) return [];
      return data.weeklyBreakdown.map((w) => ({
        label: w.label,
        fullLabel: `${w.weekStart} to ${w.weekEnd}`,
        revenue: w.revenue,
        impressions: w.impressions,
        clicks: w.clicks,
        cpm: w.cpm,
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
  }, [chartMode, data?.monthlyBreakdown, data?.weeklyBreakdown, data?.dailyBreakdown]);

  const monthDelta = useMemo(() => {
    const summary = data?.summary;
    if (!summary) return null;
    const cur = Number(summary.thisMonthEarnings || 0);
    const prev = Number(summary.lastMonthEarnings || 0);
    if (prev <= 0) return cur > 0 ? '+100% vs prev mo' : null;
    const pct = ((cur - prev) / prev) * 100;
    return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% vs prev mo`;
  }, [data]);

  const handleExportCsv = () => {
    if (!isAdmin || !data || !data.connected || !data.summary) return;
    const sum = data.summary;
    const rows: string[] = [];
    const pushRow = (cols: Array<string | number | null | undefined>) => {
      rows.push(cols.map((c) => escapeCsvCell(c)).join(','));
    };

    const wallet = data.accountFinancials;
    pushRow(['Zedvevo Adsterra Publisher Financial Report']);
    pushRow(['Publisher ID', data.publisherId]);
    pushRow(['Website Filter', selectedDomainId ? `Domain #${selectedDomainId}` : 'All Websites']);
    pushRow(['Selected Date Range', `${startDate} to ${finishDate}`]);
    pushRow(['Last Synced At', data.lastSyncedAt || data.fetchedAt]);
    pushRow([]);

    pushRow(['Financial Overview', 'Amount / Status', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    pushRow([
      `Reported Lifetime Revenue (${sum.lifetimeRangeStart || 'All fetched years'}–Today)`,
      Number(sum.estimatedTotalEarnings || 0).toFixed(4),
      sum.lifetimeImpressions ?? '',
      sum.lifetimeClicks ?? '',
      '',
      '',
    ]);
    pushRow(['Today Earnings (USD)', Number(sum.todayEarnings || 0).toFixed(4), sum.todayImpressions ?? 0, sum.todayClicks ?? 0, Number(sum.todayCpm || 0).toFixed(3), Number(sum.todayCtr || 0).toFixed(2)]);
    pushRow(['Yesterday Earnings (USD)', Number(sum.yesterdayEarnings || 0).toFixed(4), sum.yesterdayImpressions ?? 0, sum.yesterdayClicks ?? 0, '', '']);
    pushRow(['Last 7 Days Earnings (USD)', Number(sum.last7DaysEarnings || 0).toFixed(4), sum.last7DaysImpressions ?? 0, sum.last7DaysClicks ?? 0, Number(sum.last7DaysCpm || 0).toFixed(3), Number(sum.last7DaysCtr || 0).toFixed(2)]);
    pushRow(['Last 30 Days Earnings (USD)', Number(sum.last30DaysEarnings || 0).toFixed(4), sum.last30DaysImpressions ?? 0, sum.last30DaysClicks ?? 0, Number(sum.last30DaysCpm || 0).toFixed(3), Number(sum.last30DaysCtr || 0).toFixed(2)]);
    pushRow(['Current Month Earnings (USD)', Number(sum.thisMonthEarnings || 0).toFixed(4), sum.thisMonthImpressions ?? 0, sum.thisMonthClicks ?? 0, Number(sum.thisMonthCpm || 0).toFixed(3), Number(sum.thisMonthCtr || 0).toFixed(2)]);
    pushRow(['Previous Month Earnings (USD)', Number(sum.lastMonthEarnings || 0).toFixed(4), sum.lastMonthImpressions ?? 0, sum.lastMonthClicks ?? 0, Number(sum.lastMonthCpm ?? 0).toFixed(3), Number(sum.lastMonthCtr ?? 0).toFixed(2)]);
    pushRow(['Selected Range Total (USD)', (data.range?.revenue || 0).toFixed(4), data.range?.impressions ?? 0, data.range?.clicks ?? 0, (data.range?.cpm || 0).toFixed(3), (data.range?.ctr || 0).toFixed(2)]);
    pushRow(['Current Account Balance', wallet?.currentBalance !== null && wallet?.currentBalance !== undefined ? wallet.currentBalance.toFixed(4) : 'Unavailable via Publisher API v3']);
    if (wallet?.portalSnapshotConfigured) {
      pushRow(['Portal Confirmed Balance Snapshot (USD)', typeof wallet.confirmedBalanceUsd === 'number' ? wallet.confirmedBalanceUsd.toFixed(4) : '']);
      pushRow(['Snapshot As-Of Date', wallet.balanceAsOfDate || '']);
      pushRow(['Accrued Live API Revenue Since Snapshot (USD)', typeof wallet.accruedSinceSnapshotUsd === 'number' ? wallet.accruedSinceSnapshotUsd.toFixed(4) : '0.0000']);
    }
    pushRow(['Pending Payments', wallet?.pendingPayments !== null && wallet?.pendingPayments !== undefined ? wallet.pendingPayments.toFixed(4) : 'Unavailable via Publisher API v3']);
    pushRow(['Paid Withdrawals', wallet?.paidWithdrawalsTotal !== null && wallet?.paidWithdrawalsTotal !== undefined ? wallet.paidWithdrawalsTotal.toFixed(4) : 'Unavailable via Publisher API v3']);
    pushRow(['Remaining Payable Balance', wallet?.remainingPayableBalance !== null && wallet?.remainingPayableBalance !== undefined ? wallet.remainingPayableBalance.toFixed(4) : 'Unavailable via Publisher API v3']);
    pushRow([]);

    pushRow(['Daily Breakdown']);
    pushRow(['Date', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const d of data.dailyBreakdown || []) {
      pushRow([d.date, d.revenue.toFixed(4), d.impressions, d.clicks, d.cpm.toFixed(3), d.ctr.toFixed(2)]);
    }
    pushRow([]);

    pushRow(['Weekly Breakdown']);
    pushRow(['Week Start', 'Week End', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const w of data.weeklyBreakdown || []) {
      pushRow([w.weekStart, w.weekEnd, w.revenue.toFixed(4), w.impressions, w.clicks, w.cpm.toFixed(3), w.ctr.toFixed(2)]);
    }
    pushRow([]);

    pushRow(['Monthly Breakdown']);
    pushRow(['Month', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const m of data.monthlyBreakdown || []) {
      pushRow([m.label, m.revenue.toFixed(4), m.impressions, m.clicks, m.cpm.toFixed(3), m.ctr.toFixed(2)]);
    }
    pushRow([]);

    pushRow(['Revenue Per Website / Domain (12M)']);
    pushRow(['Domain ID', 'Domain', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const dom of data.domains || []) {
      pushRow([dom.domainId, dom.domainTitle, dom.revenue.toFixed(4), dom.impressions, dom.clicks, dom.cpm.toFixed(3), dom.ctr.toFixed(2)]);
    }
    pushRow([]);

    pushRow(['Revenue Per Ad Placement (Selected Range)']);
    pushRow(['Placement ID', 'Title', 'Domain', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const pl of data.placements || []) {
      pushRow([pl.placementId, pl.title, pl.domainTitle || '', pl.revenue.toFixed(4), pl.impressions, pl.clicks, pl.cpm.toFixed(3), pl.ctr.toFixed(2)]);
    }
    pushRow([]);

    pushRow(['Revenue By Country (Selected Range)']);
    pushRow(['Country', 'Revenue (USD)', 'Impressions', 'Clicks', 'CPM (USD)', 'CTR (%)']);
    for (const c of data.countryBreakdown || []) {
      pushRow([c.country, c.revenue.toFixed(4), c.impressions, c.clicks, c.cpm.toFixed(3), c.ctr.toFixed(2)]);
    }

    const csvContent = '\uFEFF' + rows.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `zedvevo-adsterra-financial-${startDate}-to-${finishDate}.csv`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  };

  if (!isAdmin) {
    return (
      <div className="ios-card p-5 border border-rose-200 bg-rose-50 text-rose-900 text-xs font-semibold flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
        <span>Administrator privileges are required to view Adsterra Publisher financial reports.</span>
      </div>
    );
  }

  const pubId = data?.publisherId || DEFAULT_PUB_ID;
  const connected = Boolean(data?.connected);
  const configured = Boolean(data?.configured);
  const connectionStatus =
    data?.connectionStatus || (connected ? 'connected' : configured ? 'failed' : 'not_configured');
  const portalUrl = data?.accountFinancials?.portalUrl || ADSTERRA_PUBLISHER_PORTAL;

  const statusBadge =
    connectionStatus === 'connected'
      ? { label: `Connected · Pub #${pubId}`, cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
      : connectionStatus === 'failed'
        ? { label: `Failed · Pub #${pubId}`, cls: 'bg-rose-50 text-rose-800 border-rose-200' }
        : { label: `Not Configured · Pub #${pubId}`, cls: 'bg-amber-50 text-amber-900 border-amber-200' };

  return (
    <div className="ios-card p-4 sm:p-6 space-y-5 border border-[#D4E1F0]">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-[#DCE6F2] pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <DollarSign className="w-4 h-4 text-[#236BCE] shrink-0" />
            <h3 className="font-display font-extrabold text-base sm:text-lg text-[#071B3A]">
              Adsterra Publisher Financial Dashboard
            </h3>
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${statusBadge.cls}`}>
              {statusBadge.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#334155]">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
              {data?.lastSyncedAt
                ? `Last synced ${new Date(data.lastSyncedAt).toLocaleString()}`
                : 'Awaiting first API sync'}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setAutoSyncEnabled((prev) => !prev)}
              className="text-xs font-bold text-[#1D5EC2] hover:underline"
            >
              Auto-Sync (60s): {autoSyncEnabled ? 'Live' : 'Paused'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {connected && data?.availableDomains && data.availableDomains.length > 0 && (
            <select
              value={selectedDomainId ?? ''}
              onChange={(e) => setSelectedDomainId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Filter Adsterra website"
              className="min-h-[40px] bg-[#F5F7FA] border border-[#C6D6EA] rounded-xl px-3 py-2 text-xs font-semibold text-[#071B3A]"
            >
              <option value="">All Websites (Pub #{pubId})</option>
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
            onClick={() =>
              void loadStats({
                forceRefresh: true,
                domainId: selectedDomainId,
                start: startDate,
                end: finishDate,
              })
            }
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Syncing...' : 'Refresh Now'}
          </button>
          <button
            type="button"
            disabled={!connected}
            onClick={handleExportCsv}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCE8FA] disabled:opacity-50 text-[#071B3A] text-xs font-bold border border-[#C7DAF7] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#236BCE]" />
            Export CSV
          </button>
          {onOpenAdsTab && !compact && (
            <button
              type="button"
              onClick={onOpenAdsTab}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#F5F7FA] text-[#1D5EC2] text-xs font-bold border border-[#C7DAF7] transition-colors whitespace-nowrap shrink-0"
            >
              Adsterra Integration Settings
            </button>
          )}
        </div>
      </div>

      {/* Date Range Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-[#236BCE] mr-1 shrink-0" />
          {(
            [
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'prev_month', label: 'Previous Month' },
              { id: '12m', label: '12 Months' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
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
            className="min-h-[36px] bg-white border border-[#C6D6EA] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#071B3A]"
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
            className="min-h-[36px] bg-white border border-[#C6D6EA] rounded-lg px-2.5 py-1 text-xs font-semibold text-[#071B3A]"
          />
        </div>
      </div>

      {!configured && !loading && (
        <form
          onSubmit={(e) => void handleQuickConnectAdsterra(e)}
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <KeyRound className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">One-Time Connect: Adsterra Live Earnings API</p>
              <p className="text-amber-900 leading-relaxed">
                Paste your Adsterra Publisher API v3 token once below. It is encrypted on the server and streams live earnings every 60 seconds automatically — no demo or fake figures.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2">
            <div className="relative">
              <input
                type={showQuickToken ? 'text' : 'password'}
                value={quickTokenInput}
                onChange={(e) => setQuickTokenInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste Adsterra Publisher API v3 token (X-API-Key)"
                className="w-full min-h-[38px] bg-white border border-amber-300 rounded-xl pl-3 pr-9 py-2 text-xs font-mono text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
              />
              <button
                type="button"
                onClick={() => setShowQuickToken((v) => !v)}
                aria-label={showQuickToken ? 'Hide token' : 'Show token'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-amber-800 hover:text-[#071B3A]"
              >
                {showQuickToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <input
              type="text"
              value={quickPubIdInput}
              onChange={(e) => setQuickPubIdInput(e.target.value)}
              placeholder="Publisher ID"
              aria-label="Adsterra Publisher ID"
              className="min-h-[38px] bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs font-mono text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#236BCE]"
            />
            <button
              type="submit"
              disabled={connectingQuick || quickTokenInput.trim().length < 8}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white text-xs font-extrabold whitespace-nowrap cursor-pointer"
            >
              {connectingQuick ? 'Connecting...' : 'Connect Live Earnings'}
            </button>
          </div>
          {quickConnectErr && (
            <p className="text-rose-800 font-semibold">{quickConnectErr}</p>
          )}
        </form>
      )}
      {quickConnectMsg && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
          {quickConnectMsg}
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
          {/* Section 1: Reported Earnings Financial Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#071B3A] to-[#102D52] text-white p-4 space-y-1 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#93C5FD]">
                Total Lifetime Earnings (Reported)
              </p>
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.estimatedTotalEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-blue-100 tabular-nums">
                {connected
                  ? `Since ${data?.summary?.lifetimeRangeStart || 'API history'} · ${(data?.summary?.lifetimeImpressions || 0).toLocaleString()} impr`
                  : 'Connect Adsterra API'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#EDF3FC] border border-[#B9D2F5] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#1D5EC2]">Today&apos;s Earnings</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#071B3A] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.todayEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#334155] tabular-nums">
                {connected
                  ? `${(data?.summary?.todayImpressions || 0).toLocaleString()} impr · ${data?.summary?.todayClicks || 0} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Yesterday&apos;s Earnings</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#071B3A] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.yesterdayEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `${(data?.summary?.yesterdayImpressions || 0).toLocaleString()} impr · ${data?.summary?.yesterdayClicks || 0} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F5F7FA] border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Last 7 Days</p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#1D5EC2] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.last7DaysEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `CPM $${(data?.summary?.last7DaysCpm || 0).toFixed(3)} · CTR ${(data?.summary?.last7DaysCtr || 0).toFixed(2)}%`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Last 30 Days</p>
              <p className="text-xl font-extrabold text-[#071B3A] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.last30DaysEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `${(data?.summary?.last30DaysImpressions || 0).toLocaleString()} impr · ${(data?.summary?.last30DaysClicks || 0).toLocaleString()} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Current Month</p>
              <p className="text-xl font-extrabold text-[#1D5EC2] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.thisMonthEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? monthDelta || `${(data?.summary?.thisMonthImpressions || 0).toLocaleString()} impr`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-[#C6D6EA] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#334155]">Previous Month</p>
              <p className="text-xl font-extrabold text-[#071B3A] font-mono tabular-nums">
                {connected ? formatUsd(data?.summary?.lastMonthEarnings || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                {connected
                  ? `${(data?.summary?.lastMonthImpressions || 0).toLocaleString()} impr · ${(data?.summary?.lastMonthClicks || 0).toLocaleString()} clicks`
                  : 'API unavailable'}
              </p>
            </div>

            <div className="rounded-2xl bg-[#EDF3FC] border border-[#B9D2F5] p-4 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#1D5EC2] flex items-center gap-1">
                <Globe className="w-3 h-3 shrink-0" /> Selected Range KPIs
              </p>
              <p className="text-xl font-extrabold text-[#071B3A] font-mono tabular-nums">
                {connected ? formatUsd(data?.range?.revenue || 0) : 'Unavailable'}
              </p>
              <p className="text-[11px] text-[#334155] tabular-nums">
                {connected
                  ? `CPM $${(data?.range?.cpm || 0).toFixed(3)} · CTR ${(data?.range?.ctr || 0).toFixed(2)}%`
                  : `${startDate} → ${finishDate}`}
              </p>
            </div>
          </div>

          {/* Section 2: Publisher Statistics Aggregate Strip (Selected Range) */}
          {connected && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3.5">
              <div>
                <p className="text-[11px] font-bold text-[#475569]">Total Revenue</p>
                <p className="text-sm sm:text-base font-extrabold text-[#071B3A] font-mono tabular-nums">
                  {formatUsd(data?.range?.revenue || 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-[#475569]">Total Impressions</p>
                <p className="text-sm sm:text-base font-extrabold text-[#071B3A] font-mono tabular-nums">
                  {(data?.range?.impressions || 0).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-[#475569]">Total Clicks</p>
                <p className="text-sm sm:text-base font-extrabold text-[#071B3A] font-mono tabular-nums">
                  {(data?.range?.clicks || 0).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-[#475569]">CTR Rate</p>
                <p className="text-sm sm:text-base font-extrabold text-[#071B3A] font-mono tabular-nums">
                  {(data?.range?.ctr || 0).toFixed(2)}%
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold text-[#475569]">Effective CPM</p>
                <p className="text-sm sm:text-base font-extrabold text-[#1D5EC2] font-mono tabular-nums">
                  ${(data?.range?.cpm || 0).toFixed(3)}
                </p>
              </div>
            </div>
          )}

          {/* Section 3: Actual Current Money & Adsterra Account Balance */}
          <div className="rounded-2xl border border-[#B9D2F5] bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#E6EEF8] pb-3.5">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#236BCE]" />
                  <h4 className="text-sm font-extrabold text-[#071B3A]">
                    Actual Current Money in Adsterra Account
                  </h4>
                  {data?.accountFinancials?.portalSnapshotConfigured ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Portal Snapshot + Live API Active
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                      Sync Portal Balance Needed
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#334155] leading-relaxed">
                  {data?.accountFinancials?.note ||
                    'Adsterra Publisher API v3 exposes ad statistics (GET-only) without a live wallet endpoint. Save the current balance from your Adsterra Portal once to track your actual current money alongside real-time accrued API revenue.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setBalError('');
                    setBalFeedback('');
                    setEditingBalance((v) => !v);
                  }}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5EC2] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <DollarSign className="w-3.5 h-3.5" />
                  {editingBalance
                    ? 'Close Balance Editor'
                    : data?.accountFinancials?.portalSnapshotConfigured
                      ? 'Update Portal Balance'
                      : 'Set Current Balance ($)'}
                </button>
                <a
                  href={portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Open Adsterra Portal</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {balFeedback && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
                {balFeedback}
              </div>
            )}
            {balError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold">
                {balError}
              </div>
            )}

            {editingBalance && (
              <div className="rounded-xl bg-[#F5F8FE] border border-[#B9D2F5] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#071B3A]">
                    Sync Exact Balance from Adsterra Publishers Portal
                  </p>
                  <span className="text-[11px] text-[#475569]">
                    Live API revenue earned after your As-Of date adds automatically.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#071B3A]">
                      Current Account Balance (USD) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={balInput}
                      onChange={(e) => setBalInput(e.target.value)}
                      placeholder="e.g. 124.50"
                      className="w-full min-h-[38px] bg-white border border-[#94A3B8] rounded-lg px-3 py-1.5 text-xs font-mono text-[#071B3A]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#071B3A]">
                      Balance As-Of Date
                    </label>
                    <input
                      type="date"
                      value={asOfInput}
                      max={formatIso(new Date())}
                      onChange={(e) => setAsOfInput(e.target.value)}
                      className="w-full min-h-[38px] bg-white border border-[#94A3B8] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#071B3A]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#071B3A]">
                      Pending Payouts (USD, Optional)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={pendingInput}
                      onChange={(e) => setPendingInput(e.target.value)}
                      placeholder="e.g. 0.00"
                      className="w-full min-h-[38px] bg-white border border-[#94A3B8] rounded-lg px-3 py-1.5 text-xs font-mono text-[#071B3A]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#071B3A]">
                      Paid Withdrawals Total (USD, Optional)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={paidInput}
                      onChange={(e) => setPaidInput(e.target.value)}
                      placeholder="e.g. 250.00"
                      className="w-full min-h-[38px] bg-white border border-[#94A3B8] rounded-lg px-3 py-1.5 text-xs font-mono text-[#071B3A]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingBalance}
                    onClick={() => void handleSavePortalBalance(false)}
                    className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingBalance ? 'Saving...' : 'Save Actual Balance'}
                  </button>
                  {data?.accountFinancials?.portalSnapshotConfigured && (
                    <button
                      type="button"
                      disabled={savingBalance}
                      onClick={() => void handleSavePortalBalance(true)}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold cursor-pointer"
                    >
                      Clear Snapshot
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingBalance}
                    onClick={() => setEditingBalance(false)}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#F5F7FA] border border-[#C6D6EA] text-[#334155] text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  title: 'Current Account Balance',
                  val: data?.accountFinancials?.currentBalance,
                  sub:
                    data?.accountFinancials?.portalSnapshotConfigured &&
                    typeof data?.accountFinancials?.confirmedBalanceUsd === 'number'
                      ? typeof data.accountFinancials.accruedSinceSnapshotUsd === 'number'
                        ? `Portal ${formatUsd(data.accountFinancials.confirmedBalanceUsd)} (${data.accountFinancials.balanceAsOfDate || 'saved'}) + ${formatUsd(data.accountFinancials.accruedSinceSnapshotUsd)} API accrued`
                        : `Portal snapshot as of ${data.accountFinancials.balanceAsOfDate || 'last save'}`
                      : undefined,
                  highlight: typeof data?.accountFinancials?.currentBalance === 'number',
                },
                {
                  title: 'Pending Payments',
                  val: data?.accountFinancials?.pendingPayments,
                  sub:
                    typeof data?.accountFinancials?.pendingPayments === 'number'
                      ? 'From saved Adsterra portal snapshot'
                      : undefined,
                  highlight: false,
                },
                {
                  title: 'Paid Withdrawals',
                  val: data?.accountFinancials?.paidWithdrawalsTotal,
                  sub:
                    typeof data?.accountFinancials?.paidWithdrawalsTotal === 'number'
                      ? 'Cumulative payouts recorded'
                      : undefined,
                  highlight: false,
                },
                {
                  title: 'Remaining Payable Balance',
                  val: data?.accountFinancials?.remainingPayableBalance,
                  sub:
                    typeof data?.accountFinancials?.remainingPayableBalance === 'number'
                      ? 'Current balance minus pending payouts'
                      : undefined,
                  highlight: false,
                },
              ].map((slot) => (
                <div
                  key={slot.title}
                  className={`rounded-xl p-3.5 space-y-1 border ${
                    slot.highlight
                      ? 'bg-gradient-to-br from-[#071B3A] to-[#102D52] border-[#071B3A] text-white'
                      : 'bg-[#F5F7FA] border-[#DCE6F2]'
                  }`}
                >
                  <p className={`text-[11px] font-bold ${slot.highlight ? 'text-[#93C5FD]' : 'text-[#334155]'}`}>
                    {slot.title}
                  </p>
                  <p className={`text-base font-extrabold font-mono tabular-nums ${slot.highlight ? 'text-white' : 'text-[#071B3A]'}`}>
                    {typeof slot.val === 'number'
                      ? formatUsd(slot.val)
                      : 'Unavailable via Publisher API'}
                  </p>
                  {slot.sub ? (
                    <p className={`text-[11px] leading-snug ${slot.highlight ? 'text-blue-100' : 'text-[#475569]'}`}>
                      {slot.sub}
                    </p>
                  ) : (
                    <a
                      href={portalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-[#1D5EC2] hover:underline inline-flex items-center gap-1"
                    >
                      Check in Adsterra Portal <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>

          {connected && (
            <>
              {/* Chart: Daily / Weekly / Monthly Earnings */}
              <div className="rounded-2xl border border-[#C6D6EA] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-[#236BCE]" />
                    {chartMode === 'daily'
                      ? `Daily Earnings (${startDate} to ${finishDate} · USD)`
                      : chartMode === 'weekly'
                        ? `Weekly Earnings (${startDate} to ${finishDate} · USD)`
                        : 'Monthly Earnings (Last 12 Months · USD)'}
                  </h4>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'daily', label: 'Daily' },
                        { id: 'weekly', label: 'Weekly' },
                        { id: 'monthly', label: 'Monthly' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setChartMode(m.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          chartMode === m.id
                            ? 'bg-[#071B3A] text-white'
                            : 'bg-[#F5F7FA] text-[#334155] border border-[#C6D6EA]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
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

              {/* Detailed Breakdown Tables */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'daily', label: `Daily (${data?.dailyBreakdown?.length || 0})` },
                      { id: 'weekly', label: `Weekly (${data?.weeklyBreakdown?.length || 0})` },
                      { id: 'monthly', label: `Monthly (${data?.monthlyBreakdown?.length || 0})` },
                      { id: 'domains', label: `Websites (${data?.domains?.length || 0})` },
                      { id: 'placements', label: `Placements (${data?.placements?.length || 0})` },
                      { id: 'countries', label: `Countries (${data?.countryBreakdown?.length || 0})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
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
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(row.revenue || 0))}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.impressions || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.clicks || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(row.cpm || 0).toFixed(3)}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{Number(row.ctr || 0).toFixed(2)}%</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'weekly' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Week (Mon–Sun)</th>
                          <th className="px-4 py-2.5 font-bold text-right">Earnings (USD)</th>
                          <th className="px-4 py-2.5 font-bold text-right">Impressions</th>
                          <th className="px-4 py-2.5 font-bold text-right">Clicks</th>
                          <th className="px-4 py-2.5 font-bold text-right">CPM</th>
                          <th className="px-4 py-2.5 font-bold text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFF4FA]">
                        {(data?.weeklyBreakdown || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-4 text-center text-[#475569]">
                              No weekly records reported for this date range.
                            </td>
                          </tr>
                        ) : (
                          [...(data?.weeklyBreakdown || [])].reverse().map((row) => (
                            <tr key={row.weekStart} className="hover:bg-[#F8FAFD]">
                              <td className="px-4 py-2.5 font-bold text-[#071B3A]">
                                {row.label}{' '}
                                <span className="font-mono text-[10px] text-[#475569]">({row.weekStart})</span>
                              </td>
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(row.revenue || 0))}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.impressions || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.clicks || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(row.cpm || 0).toFixed(3)}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{Number(row.ctr || 0).toFixed(2)}%</td>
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
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(row.revenue || 0))}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.impressions || 0).toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.clicks || 0).toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(row.cpm || 0).toFixed(3)}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{Number(row.ctr || 0).toFixed(2)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {detailTab === 'domains' && (
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F5F7FA] text-[#334155] border-b border-[#C6D6EA]">
                        <tr>
                          <th className="px-4 py-2.5 font-bold">Website / Domain</th>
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
                                <span className="ml-2 text-[10px] font-bold text-[#236BCE]">
                                  · Primary
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(dom.revenue || 0))}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(dom.impressions || 0).toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(dom.clicks || 0).toLocaleString()}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(dom.cpm || 0).toFixed(3)}</td>
                            <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{Number(dom.ctr || 0).toFixed(2)}%</td>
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
                          <th className="px-4 py-2.5 font-bold">Website</th>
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
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(pl.revenue || 0))}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(pl.impressions || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(pl.clicks || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(pl.cpm || 0).toFixed(3)}</td>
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
                              <td className="px-4 py-2.5 text-right font-extrabold text-[#1D5EC2] font-mono tabular-nums">{formatUsd(Number(row.revenue || 0))}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.impressions || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#142238] tabular-nums">{Number(row.clicks || 0).toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">${Number(row.cpm || 0).toFixed(3)}</td>
                              <td className="px-4 py-2.5 text-right text-[#334155] tabular-nums">{Number(row.ctr || 0).toFixed(2)}%</td>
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
