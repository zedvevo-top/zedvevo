import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  adminSetAlbumPublishStatusApi,
  fetchAdminAlbumsOverviewApi,
} from '../../services/albumService';
import { adminUpdatePricingApi } from '../../services/pricingService';
import { useZedvevo } from '../../context/ZedvevoContext';

interface AdminAlbumsSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

export const AdminAlbumsSection: React.FC<AdminAlbumsSectionProps> = ({ onSuccess, onError }) => {
  const { deleteAlbum } = useZedvevo();
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [summary, setSummary] = useState({
    totalAlbums: 0,
    pendingAlbums: 0,
    publishedAlbums: 0,
    paidAlbums: 0,
    freeAdminAlbums: 0,
    revenueZmw: 0,
    albumFeeZmw: 75,
  });
  const [priceInput, setPriceInput] = useState('75');
  const [savingPrice, setSavingPrice] = useState(false);
  const [albums, setAlbums] = useState<Array<Record<string, unknown>>>([]);
  const [transactions, setTransactions] = useState<Array<Record<string, unknown>>>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminAlbumsOverviewApi();
      setSummary(data.summary);
      if (data.summary && typeof data.summary.albumFeeZmw === 'number') {
        setPriceInput(String(data.summary.albumFeeZmw));
      }
      setAlbums(data.albums || []);
      setTransactions(data.transactions || []);
    } catch (err) {
      onError(err, 'Failed to load album management records.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  const handleSaveAlbumPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(priceInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onError(new Error('Enter a valid non-negative album price.'), 'Enter a valid non-negative album price.');
      return;
    }
    setSavingPrice(true);
    try {
      const res = await adminUpdatePricingApi({ albumPublishFeeZmw: Math.round(parsed * 100) / 100 });
      onSuccess(
        res.pricing.albumPublishFeeZmw <= 0
          ? 'Album upload price set to FREE (K0) across Zedvevo.'
          : `Album upload price updated to K${res.pricing.albumPublishFeeZmw} ZMW live.`
      );
      await load();
    } catch (err) {
      onError(err, 'Failed to update album upload price.');
    } finally {
      setSavingPrice(false);
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  const handleTogglePublish = async (albumId: string, nextPublished: boolean) => {
    setBusyId(albumId);
    try {
      await adminSetAlbumPublishStatusApi(albumId, nextPublished);
      onSuccess(nextPublished ? 'Album approved and published.' : 'Album unpublished.');
      await load();
    } catch (err) {
      onError(err, 'Could not update album publish status.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="ios-card p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Disc3 className="w-5 h-5 text-[#C8F900]" /> Album &amp; EP Management
          </h3>
          <p className="text-xs text-zinc-400">
            Artists pay <strong className="text-white">K{summary.albumFeeZmw} ZMW once per album</strong> via Lipila. Administrators always publish <strong className="text-[#C8F900]">FREE (K0)</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleSaveAlbumPrice} className="flex items-center gap-2 bg-[#151520] border border-white/15 rounded-xl px-2.5 py-1.5">
            <label className="text-[11px] font-bold text-white whitespace-nowrap">Price (ZMW):</label>
            <input
              type="number"
              min={0}
              step="1"
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              className="w-20 bg-[#0B0B12] border border-white/15 rounded-lg px-2 py-1 text-xs font-extrabold text-white focus:outline-none focus:border-[#C8F900]"
            />
            <button
              type="submit"
              disabled={savingPrice}
              className="px-3 py-1 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-[11px] font-extrabold disabled:opacity-60 whitespace-nowrap"
            >
              {savingPrice ? 'Saving...' : 'Save'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="px-4 py-2 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Albums', value: summary.totalAlbums, color: 'text-white' },
          { label: 'Pending Payments', value: summary.pendingAlbums, color: 'text-amber-300' },
          { label: 'Published Albums', value: summary.publishedAlbums, color: 'text-emerald-300' },
          { label: summary.albumFeeZmw > 0 ? `Paid (K${summary.albumFeeZmw})` : 'Paid Albums', value: summary.paidAlbums, color: 'text-[#C8F900]' },
          { label: 'Free Admin Albums', value: summary.freeAdminAlbums, color: 'text-[#F0ABFC]' },
          { label: 'Album Revenue', value: `K${summary.revenueZmw.toLocaleString()}`, color: 'text-emerald-300' },
        ].map((kpi) => (
          <div key={kpi.label} className="ios-card p-4">
            <p className="text-[11px] font-semibold text-zinc-400">{kpi.label}</p>
            <p className={`text-xl font-extrabold mt-1 tabular-nums ${kpi.color}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="ios-card p-6 space-y-4">
        <h4 className="font-display text-sm font-extrabold text-white">All Albums &amp; EPs ({albums.length})</h4>
        {albums.length === 0 ? (
          <p className="text-xs text-zinc-400 py-6 text-center">No albums uploaded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase text-zinc-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-4">Album</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Tracks</th>
                  <th className="py-2 pr-4">Payment</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {albums.map((alb) => {
                  const id = String(alb.id || '');
                  const published = alb.isPublished !== false;
                  const tracksArr = Array.isArray(alb.tracks) ? alb.tracks : Array.isArray(alb.trackIds) ? alb.trackIds : [];
                  const adminBypass = Boolean(alb.paidByAdminBypass || alb.paymentStatus === 'admin_free');
                  return (
                    <tr key={id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2.5">
                          {alb.coverUrl ? (
                            <img src={String(alb.coverUrl)} alt={String(alb.title || '')} className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/10" />
                          ) : null}
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{String(alb.title || 'Untitled')}</p>
                            <p className="text-[11px] text-zinc-400">{String(alb.artistName || 'Artist')}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap font-semibold text-zinc-200">{String(alb.albumType || 'Full Album')}</td>
                      <td className="py-3 pr-4 tabular-nums text-zinc-200">{tracksArr.length}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {adminBypass ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC] text-[10px] font-extrabold uppercase">Admin Free (K0)</span>
                        ) : alb.paymentStatus === 'paid' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[10px] font-extrabold uppercase">Paid K{Number(alb.amountPaidZmw || 75)}</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#151520] border border-white/15 text-zinc-300 text-[10px] font-extrabold uppercase">{String(alb.paymentStatus || 'legacy')}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {published ? (
                          <span className="inline-flex items-center gap-1 text-emerald-300 font-bold"><CheckCircle2 className="w-3.5 h-3.5" /> Published</span>
                        ) : (
                          <span className="text-amber-300 font-bold">Hidden</span>
                        )}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          disabled={busyId === id}
                          onClick={() => void handleTogglePublish(id, !published)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          {published ? <EyeOff className="w-3.5 h-3.5 text-[#C8F900]" /> : <Eye className="w-3.5 h-3.5 text-[#C8F900]" />}
                          {published ? 'Hide' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteAlbum(id);
                            onSuccess('Album removed.');
                            await load();
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {transactions.length > 0 && (
        <div className="ios-card p-6 space-y-3">
          <h4 className="font-display text-sm font-extrabold text-white">Album Payment Ledger ({transactions.length})</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase text-zinc-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Album / Artist</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {transactions.slice(0, 40).map((t) => (
                  <tr key={String(t.paymentReference)}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-300">{String(t.paymentReference)}</td>
                    <td className="py-2.5 pr-3">
                      <p className="font-bold text-white">{String(t.albumTitle || '')}</p>
                      <p className="text-[11px] text-zinc-400">{String(t.artistName || '')} · {Number(t.trackCount || 0)} tracks</p>
                    </td>
                    <td className="py-2.5 pr-3 font-bold tabular-nums text-[#C8F900]">K{Number(t.amount || 0)} ZMW</td>
                    <td className="py-2.5 pr-3 text-zinc-400">{String(t.paymentMethod || '')}</td>
                    <td className="py-2.5 pr-3 font-bold uppercase text-[10px] text-zinc-200">{String(t.status || '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
