import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Disc3,
  Globe,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import type { RouteNoteAdminOverview } from '../../types';
import {
  adminUpdateDistributionReleaseApi,
  adminUpdateRouteNoteAccessApi,
  fetchAdminDistributionReleasesApi,
  fetchAdminRouteNoteOverviewApi,
  pollRouteNotePaymentStatusApi,
  type DistributionReleaseRecord,
  type DistributionReleaseStatus,
} from '../../services/routenoteService';
import { adminUpdatePricingApi } from '../../services/pricingService';

interface AdminUserDirectoryItem {
  uid: string;
  displayName: string;
  email: string;
  role?: string;
}

interface AdminRouteNoteSectionProps {
  users: AdminUserDirectoryItem[];
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminRouteNoteSection: React.FC<AdminRouteNoteSectionProps> = ({
  users,
  onSuccess,
  onError,
}) => {
  const [data, setData] = useState<RouteNoteAdminOverview | null>(null);
  const [releases, setReleases] = useState<DistributionReleaseRecord[]>([]);
  const [releaseDrafts, setReleaseDrafts] = useState<
    Record<string, { status: DistributionReleaseStatus; adminNote: string }>
  >({});
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'failed'>('all');

  // Manual grant form (portal access only — NEVER marks unverified payments as paid)
  const [manualUserId, setManualUserId] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [busyAction, setBusyAction] = useState<string>('');
  const [priceInput, setPriceInput] = useState('150');
  const [savingPrice, setSavingPrice] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, releaseList] = await Promise.all([
        fetchAdminRouteNoteOverviewApi(),
        fetchAdminDistributionReleasesApi().catch(() => [] as DistributionReleaseRecord[]),
      ]);
      setData(overview);
      if (typeof overview?.feeZmw === 'number') {
        setPriceInput(String(overview.feeZmw));
      }
      setReleases(releaseList);
      setReleaseDrafts((prev) => {
        const next: Record<string, { status: DistributionReleaseStatus; adminNote: string }> = { ...prev };
        for (const rel of releaseList) {
          if (!next[rel.id]) {
            next[rel.id] = { status: rel.status, adminNote: rel.adminNote || '' };
          }
        }
        return next;
      });
    } catch (err) {
      onError(err, 'Failed to load music distribution records.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleUpdateReleaseStatus = async (rel: DistributionReleaseRecord) => {
    const draft = releaseDrafts[rel.id] || { status: rel.status, adminNote: rel.adminNote || '' };
    setBusyAction(`rel_${rel.id}`);
    try {
      const updated = await adminUpdateDistributionReleaseApi(rel.id, {
        status: draft.status,
        adminNote: draft.adminNote.trim() || undefined,
      });
      setReleases((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setReleaseDrafts((prev) => ({
        ...prev,
        [updated.id]: { status: updated.status, adminNote: updated.adminNote || '' },
      }));
      onSuccess(`Updated "${updated.title}" to ${updated.status.replace('_', ' ')}.`);
    } catch (err) {
      onError(err, 'Could not update release status.');
    } finally {
      setBusyAction('');
    }
  };

  const q = search.trim().toLowerCase();

  const filteredEntitlements = useMemo(() => {
    const list = data?.entitlements || [];
    if (!q) return list;
    return list.filter(
      (e) =>
        (e.displayName || '').toLowerCase().includes(q) ||
        (e.userEmail || '').toLowerCase().includes(q) ||
        (e.paymentReference || '').toLowerCase().includes(q) ||
        (e.userId || '').toLowerCase().includes(q)
    );
  }, [data?.entitlements, q]);

  const filteredTransactions = useMemo(() => {
    const list = data?.transactions || [];
    return list.filter((tx) => {
      if (statusFilter === 'paid' && tx.status !== 'paid') return false;
      if (statusFilter === 'pending' && tx.status !== 'pending') return false;
      if (
        statusFilter === 'failed' &&
        !['failed', 'insufficient_funds', 'declined', 'cancelled', 'timeout'].includes(tx.status)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (tx.displayName || '').toLowerCase().includes(q) ||
        (tx.userEmail || '').toLowerCase().includes(q) ||
        (tx.paymentReference || '').toLowerCase().includes(q) ||
        (tx.phoneNumber || '').toLowerCase().includes(q) ||
        (tx.userId || '').toLowerCase().includes(q)
      );
    });
  }, [data?.transactions, q, statusFilter]);

  const filteredReleases = useMemo(() => {
    if (!q) return releases;
    return releases.filter(
      (r) =>
        (r.title || '').toLowerCase().includes(q) ||
        (r.artistName || '').toLowerCase().includes(q) ||
        (r.userEmail || '').toLowerCase().includes(q) ||
        (r.genre || '').toLowerCase().includes(q) ||
        (r.status || '').toLowerCase().includes(q)
    );
  }, [releases, q]);

  const handleManualGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = manualUserId.trim();
    const reason = manualReason.trim();
    if (!uid) {
      onError(new Error('Select or enter an artist user ID.'), 'Select or enter an artist user ID.');
      return;
    }
    if (reason.length < 4) {
      onError(
        new Error('Enter an audit reason (at least 4 characters).'),
        'Enter an audit reason (at least 4 characters).'
      );
      return;
    }
    setBusyAction('manual_grant');
    try {
      await adminUpdateRouteNoteAccessApi({
        userId: uid,
        userEmail: manualEmail.trim() || undefined,
        displayName: manualName.trim() || undefined,
        action: 'grant',
        reason,
      });
      setManualReason('');
      setManualUserId('');
      setManualEmail('');
      setManualName('');
      onSuccess('Distribution portal access granted and logged in audit history (unverified payment status preserved).');
      await loadOverview();
    } catch (err) {
      onError(err, 'Could not grant distribution access.');
    } finally {
      setBusyAction('');
    }
  };

  const handleToggleAccess = async (
    userId: string,
    action: 'grant' | 'revoke',
    displayName?: string,
    userEmail?: string
  ) => {
    const defaultReason =
      action === 'revoke'
        ? 'Admin revoked Zedvevo distribution portal access from control panel'
        : 'Admin restored Zedvevo distribution portal access from control panel';
    setBusyAction(`${action}_${userId}`);
    try {
      await adminUpdateRouteNoteAccessApi({
        userId,
        displayName,
        userEmail,
        action,
        reason: defaultReason,
      });
      onSuccess(
        action === 'grant'
          ? `Restored distribution portal access for ${displayName || userEmail || userId}.`
          : `Revoked distribution portal access for ${displayName || userEmail || userId}.`
      );
      await loadOverview();
    } catch (err) {
      onError(err, `Failed to ${action} distribution access.`);
    } finally {
      setBusyAction('');
    }
  };

  const handleVerifyPending = async (referenceId: string) => {
    setBusyAction(`verify_${referenceId}`);
    try {
      const res = await pollRouteNotePaymentStatusApi(referenceId, true);
      if (res.status === 'paid' && res.verified) {
        onSuccess(`Payment ${referenceId} verified by Lipila! Permanent distribution access unlocked.`);
      } else {
        onSuccess(`Lipila status for ${referenceId}: ${res.status}${res.failureReason ? ` (${res.failureReason})` : res.message ? ` (${res.message})` : ''}.`);
      }
      await loadOverview();
    } catch (err) {
      onError(err, 'Failed to verify payment with Lipila.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveDistributionPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(priceInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onError(new Error('Enter a valid non-negative distribution price.'), 'Enter a valid non-negative distribution price.');
      return;
    }
    setSavingPrice(true);
    try {
      const res = await adminUpdatePricingApi({ distributionFeeZmw: Math.round(parsed * 100) / 100 });
      onSuccess(
        res.pricing.distributionFeeZmw <= 0
          ? 'Music Distribution price set to FREE (K0) across Zedvevo.'
          : `Music Distribution price updated to K${res.pricing.distributionFeeZmw} ZMW live.`
      );
      await loadOverview();
    } catch (err) {
      onError(err, 'Failed to update Music Distribution price.');
    } finally {
      setSavingPrice(false);
    }
  };

  const summary = data?.summary;
  const activeFeeZmw = typeof data?.feeZmw === 'number' ? data.feeZmw : 150;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="ios-card p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#C8F900]" /> Music Distribution Access Management
          </h3>
          <p className="text-xs text-zinc-400">
            Track {activeFeeZmw > 0 ? `K${activeFeeZmw}` : 'FREE (K0)'} one-time Lipila payments, permanent artist entitlements, submitted releases, and audited manual portal access overrides. Administrators always access FREE (K0).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleSaveDistributionPrice} className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-full px-3 py-1.5">
            <label className="text-[11px] font-bold text-zinc-200 whitespace-nowrap">Price (ZMW):</label>
            <input
              type="number"
              min={0}
              step="1"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              className="w-20 bg-[#0B0B12] border border-white/15 rounded-full px-2.5 py-1 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
            />
            <button
              type="submit"
              disabled={savingPrice}
              className="px-3.5 py-1 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-[11px] font-extrabold disabled:opacity-60 whitespace-nowrap"
            >
              {savingPrice ? 'Saving...' : 'Save'}
            </button>
          </form>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadOverview()}
            className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Database Migration Notice (honest, non-blocking) */}
      {data && !data.nativeTableConnected && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/15 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
          <div>
            <p className="font-bold text-amber-100">Running on Supabase persistent app_settings store</p>
            <p className="text-[11px] mt-0.5 leading-relaxed text-amber-200/90">
              Entitlements and transactions are saved permanently in Supabase right now. To enable the dedicated relational table with SQL RLS policies, run the distribution access migration in your Supabase SQL Editor — the backend will sync into it automatically.
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Artists With Access</p>
          <p className="text-2xl font-extrabold text-emerald-400 mt-1 tabular-nums">
            {summary?.totalUnlockedArtists ?? 0}
          </p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">
            {activeFeeZmw > 0 ? `Successful K${activeFeeZmw} Payments` : 'Successful Payments'}
          </p>
          <p className="text-2xl font-extrabold text-white mt-1 tabular-nums">
            {summary?.totalPaidPayments ?? 0}
          </p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Verified Revenue</p>
          <p className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">
            K{(summary?.totalRevenueZmw ?? 0).toLocaleString()} ZMW
          </p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Pending Transactions</p>
          <p className="text-2xl font-extrabold text-amber-400 mt-1 tabular-nums">
            {summary?.pendingTransactions ?? 0}
          </p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Failed Transactions</p>
          <p className="text-2xl font-extrabold text-rose-400 mt-1 tabular-nums">
            {summary?.failedTransactions ?? 0}
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="ios-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex items-center gap-2 flex-1 bg-[#151520] border border-white/15 rounded-full px-3.5 py-2 focus-within:border-[#C8F900]">
            <Search className="w-4 h-4 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by artist name, email, user ID, or transaction reference..."
              className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'paid', 'pending', 'failed'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold capitalize ${
                  statusFilter === f
                    ? 'bg-[#C8F900] text-[#05050A]'
                    : 'bg-[#151520] border border-white/15 text-zinc-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* Manual Portal Access Grant Form */}
        <form
          onSubmit={handleManualGrantSubmit}
          className="rounded-2xl border border-white/10 bg-[#0B0B12] p-4 space-y-3"
        >
          <div>
            <h4 className="text-xs font-extrabold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#C8F900]" /> Manual Portal Access Grant (Audited)
            </h4>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Grants Zedvevo Music Distribution studio access only. Never marks unverified payments as paid. Every action is logged permanently.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <select
              value={manualUserId}
              onChange={(e) => {
                const uid = e.target.value;
                setManualUserId(uid);
                const found = users.find((u) => u.uid === uid);
                if (found) {
                  setManualEmail(found.email);
                  setManualName(found.displayName);
                }
              }}
              className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
            >
              <option value="" className="bg-[#151520] text-white">Select artist account...</option>
              {users.map((u) => (
                <option key={u.uid} value={u.uid} className="bg-[#151520] text-white">
                  {u.displayName} ({u.email || u.uid.slice(0, 8)})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={manualUserId}
              onChange={(e) => setManualUserId(e.target.value)}
              placeholder="Or paste Artist User ID"
              className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <input
              type="text"
              required
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="Mandatory audit reason..."
              className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
            <button
              type="submit"
              disabled={busyAction === 'manual_grant'}
              className="bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] font-extrabold px-4 py-2 rounded-full text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <UserCheck className="w-3.5 h-3.5" /> Grant Portal Access
            </button>
          </div>
        </form>
      </div>

      {/* Artist Entitlements Table */}
      <div className="ios-card p-6 space-y-4">
        <h4 className="font-display text-sm font-extrabold text-white">
          Permanent Artist Entitlements ({filteredEntitlements.length})
        </h4>
        {filteredEntitlements.length === 0 ? (
          <p className="text-xs text-zinc-400 py-6 text-center">No distribution entitlements recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-zinc-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-4">Artist</th>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Payment Status</th>
                  <th className="py-2 pr-4">Portal Access</th>
                  <th className="py-2 pr-4">Unlocked Date</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredEntitlements.map((e) => (
                  <tr key={e.userId}>
                    <td className="py-3 pr-4">
                      <p className="font-bold text-white">{e.displayName || 'Artist'}</p>
                      <p className="text-[11px] text-zinc-400">{e.userEmail || e.userId}</p>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] text-zinc-200 whitespace-nowrap">
                      {e.paymentReference}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          e.paymentStatus === 'paid'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                            : e.paymentStatus === 'admin_grant'
                              ? 'bg-[#D946EF]/15 text-[#F0ABFC] border border-[#D946EF]/35'
                              : 'bg-white/10 text-zinc-300 border border-white/15'
                        }`}
                      >
                        {e.paymentStatus === 'admin_grant' ? 'admin grant (unpaid)' : e.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {e.accessGranted ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                          <XCircle className="w-3.5 h-3.5" /> Revoked
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-zinc-400 whitespace-nowrap">
                      {fmtDate(e.accessGrantedAt || e.updatedAt)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {e.accessGranted ? (
                        <button
                          type="button"
                          disabled={busyAction === `revoke_${e.userId}`}
                          onClick={() => void handleToggleAccess(e.userId, 'revoke', e.displayName, e.userEmail)}
                          className="px-3 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <UserX className="w-3 h-3" /> Revoke
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction === `grant_${e.userId}`}
                          onClick={() => void handleToggleAccess(e.userId, 'grant', e.displayName, e.userEmail)}
                          className="px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <UserCheck className="w-3 h-3" /> Grant
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Transactions Table */}
      <div className="ios-card p-6 space-y-4">
        <h4 className="font-display text-sm font-extrabold text-white">
          Lipila Distribution Payment Transactions ({filteredTransactions.length})
        </h4>
        {filteredTransactions.length === 0 ? (
          <p className="text-xs text-zinc-400 py-6 text-center">No matching distribution transactions found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase tracking-wider text-zinc-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Artist</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Method</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 text-right">Verify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.paymentReference}>
                    <td className="py-3 pr-4 font-mono text-[11px] text-zinc-200 whitespace-nowrap">
                      {tx.paymentReference}
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-bold text-white">{tx.displayName || 'Artist'}</p>
                      <p className="text-[11px] text-zinc-400">
                        {tx.userEmail}
                        {tx.phoneNumber ? ` · ${tx.phoneNumber}` : ''}
                      </p>
                    </td>
                    <td className="py-3 pr-4 font-bold text-[#C8F900] whitespace-nowrap tabular-nums">
                      K{tx.amount} {tx.currency}
                    </td>
                    <td className="py-3 pr-4 text-zinc-400 whitespace-nowrap">{tx.paymentMethod}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          tx.status === 'paid'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                            : tx.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                              : 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
                        }`}
                      >
                        {tx.status === 'pending' && <Clock className="w-3 h-3" />}
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-zinc-400 whitespace-nowrap">
                      {fmtDate(tx.verifiedAt || tx.createdAt)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {tx.status !== 'paid' ? (
                        <button
                          type="button"
                          disabled={busyAction === `verify_${tx.paymentReference}`}
                          onClick={() => void handleVerifyPending(tx.paymentReference)}
                          className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[#C8F900] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${busyAction === `verify_${tx.paymentReference}` ? 'animate-spin' : ''}`} />
                          Check Lipila
                        </button>
                      ) : (
                        <span className="text-[11px] text-zinc-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Submitted Distribution Releases */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
            <Disc3 className="w-4 h-4 text-[#C8F900]" /> Submitted Distribution Releases ({filteredReleases.length})
          </h4>
          <span className="text-[11px] font-semibold text-zinc-400">
            Synced directly from Zedvevo Distribution Studio
          </span>
        </div>
        {filteredReleases.length === 0 ? (
          <p className="text-xs text-zinc-400 py-6 text-center">No artist releases submitted yet.</p>
        ) : (
          <div className="space-y-3">
            {filteredReleases.map((rel) => {
              const draft = releaseDrafts[rel.id] || { status: rel.status, adminNote: rel.adminNote || '' };
              return (
                <div
                  key={rel.id}
                  className="rounded-2xl border border-white/10 bg-[#0B0B12] p-4 flex flex-col lg:flex-row lg:items-center gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {rel.coverArtUrl ? (
                      <img
                        src={rel.coverArtUrl}
                        alt={rel.title}
                        className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/15"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-[#151520] border border-white/10 flex items-center justify-center shrink-0">
                        <Disc3 className="w-6 h-6 text-[#C8F900]" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-extrabold text-sm text-white truncate">
                        {rel.title}{' '}
                        <span className="text-[11px] font-bold text-[#C8F900]">({rel.releaseType})</span>
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {rel.artistName} · {rel.userEmail || rel.userId}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Genre: <strong className="text-zinc-200">{rel.genre}</strong> · Release: {rel.releaseDate || 'TBD'} ·{' '}
                        {rel.trackTitles.length} track{rel.trackTitles.length === 1 ? '' : 's'}
                      </p>
                      {rel.stores.length > 0 && (
                        <p className="text-[10px] text-zinc-500 truncate">
                          Stores: {rel.stores.join(', ')}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-[430px]">
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({
                          ...prev,
                          [rel.id]: {
                            ...draft,
                            status: e.target.value as DistributionReleaseStatus,
                          },
                        }))
                      }
                      className="bg-[#151520] border border-white/15 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                    >
                      <option value="draft" className="bg-[#151520] text-white">Draft</option>
                      <option value="submitted" className="bg-[#151520] text-white">Submitted</option>
                      <option value="in_review" className="bg-[#151520] text-white">In Review</option>
                      <option value="live" className="bg-[#151520] text-white">Live</option>
                      <option value="needs_changes" className="bg-[#151520] text-white">Needs Changes</option>
                    </select>
                    <input
                      type="text"
                      value={draft.adminNote}
                      onChange={(e) =>
                        setReleaseDrafts((prev) => ({
                          ...prev,
                          [rel.id]: { ...draft, adminNote: e.target.value },
                        }))
                      }
                      placeholder="Optional note to artist..."
                      className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <button
                      type="button"
                      disabled={busyAction === `rel_${rel.id}`}
                      onClick={() => void handleUpdateReleaseStatus(rel)}
                      className="px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold whitespace-nowrap disabled:opacity-50"
                    >
                      {busyAction === `rel_${rel.id}` ? 'Saving...' : 'Update'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
