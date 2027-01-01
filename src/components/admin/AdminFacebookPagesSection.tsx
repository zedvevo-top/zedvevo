import React, { useEffect, useState } from 'react';
import {
  Globe,
  Plus,
  RefreshCw,
  Wifi,
  Trash2,
  Edit3,
  Power,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
  KeyRound,
  History,
  Layers,
  Save,
  X,
  ArrowDownCircle,
} from 'lucide-react';
import {
  connectAdminFacebookPage,
  connectDiscoveredFacebookPages,
  deleteAdminFacebookPage,
  discoverAdminFacebookPages,
  fetchAdminFacebookPages,
  syncAdminFacebookPage,
  syncAllAdminFacebookPages,
  testAdminFacebookPage,
  updateAdminFacebookPage,
} from '../../services/facebookPagesService';
import type {
  DiscoveredFacebookPageItem,
  FacebookPageAdminItem,
  FacebookSyncLogItem,
} from '../../types';
import { SmartImage } from '../SmartImage';

function formatRelativeOrDate(iso?: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export const AdminFacebookPagesSection: React.FC = () => {
  const [pages, setPages] = useState<FacebookPageAdminItem[]>([]);
  const [logs, setLogs] = useState<FacebookSyncLogItem[]>([]);
  const [totalPosts, setTotalPosts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showLogs, setShowLogs] = useState(false);

  // Connect single page form
  const [pageInput, setPageInput] = useState('');
  const [customDisplayName, setCustomDisplayName] = useState('');
  const [pageAccessToken, setPageAccessToken] = useState('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(15);
  const [connecting, setConnecting] = useState(false);

  // Bulk discovery via Meta User Access Token
  const [showDiscover, setShowDiscover] = useState(false);
  const [discoverUserToken, setDiscoverUserToken] = useState('');
  const [saveUserToken, setSaveUserToken] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [discoveredPages, setDiscoveredPages] = useState<DiscoveredFacebookPageItem[]>([]);
  const [selectedDiscoverTokens, setSelectedDiscoverTokens] = useState<Set<string>>(new Set());
  const [bulkConnecting, setBulkConnecting] = useState(false);

  // Edit inline state
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editAutoSync, setEditAutoSync] = useState(true);
  const [editInterval, setEditInterval] = useState(15);
  const [editToken, setEditToken] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Per-page action spinners
  const [busyPageId, setBusyPageId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await fetchAdminFacebookPages();
      setPages(data.pages);
      setLogs(data.logs);
      setTotalPosts(data.totalPosts);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load connected Facebook Pages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (!pageInput.trim()) {
      setErr('Enter a Facebook Page URL, username, or numeric Page ID.');
      return;
    }
    setConnecting(true);
    try {
      const res = await connectAdminFacebookPage({
        pageInput: pageInput.trim(),
        ...(pageAccessToken.trim() ? { pageAccessToken: pageAccessToken.trim() } : {}),
        customDisplayName: customDisplayName.trim() || undefined,
        autoSyncEnabled,
        syncIntervalMinutes,
      });
      if (res.ok) {
        setMsg(res.message);
        setPageInput('');
        setCustomDisplayName('');
        setPageAccessToken('');
        await loadAll();
      } else {
        setErr(res.message);
        await loadAll();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to connect Facebook Page.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDiscover = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    setDiscovering(true);
    try {
      const res = await discoverAdminFacebookPages(discoverUserToken.trim(), saveUserToken);
      setDiscoverUserToken('');
      if (res.ok) {
        setDiscoveredPages(res.pages);
        setSelectedDiscoverTokens(
          new Set(res.pages.filter((p) => !p.alreadyConnected).map((p) => p.selectionToken))
        );
        setMsg(
          `${res.message}${res.savedUserToken ? ' Meta User Token saved securely for URL-only page connections.' : ''}`
        );
      } else {
        setErr(res.message);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to discover Facebook Pages.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleBulkConnect = async () => {
    if (selectedDiscoverTokens.size === 0) return;
    setBulkConnecting(true);
    setMsg('');
    setErr('');
    try {
      const res = await connectDiscoveredFacebookPages({
        selectionTokens: Array.from(selectedDiscoverTokens),
        autoSyncEnabled: true,
        syncIntervalMinutes,
      });
      const failedMsgs = res.results.filter((r) => !r.ok).map((r) => `${r.pageName}: ${r.message}`);
      if (res.connected > 0) {
        setMsg(`Connected ${res.connected} Facebook Page${res.connected === 1 ? '' : 's'} and started synchronization.`);
      }
      if (failedMsgs.length > 0) {
        setErr(failedMsgs.join(' · '));
      }
      setDiscoveredPages([]);
      setSelectedDiscoverTokens(new Set());
      setShowDiscover(false);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to connect selected pages.');
    } finally {
      setBulkConnecting(false);
    }
  };

  const handleTest = async (id: string) => {
    setBusyPageId(id);
    setMsg('');
    setErr('');
    try {
      const res = await testAdminFacebookPage(id);
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Connection test failed.');
    } finally {
      setBusyPageId(null);
    }
  };

  const handleSyncOne = async (id: string, loadOlder = false) => {
    setBusyPageId(id);
    setMsg('');
    setErr('');
    try {
      const res = await syncAdminFacebookPage(id, { loadOlder });
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Sync failed.');
    } finally {
      setBusyPageId(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setMsg('');
    setErr('');
    try {
      const summary = await syncAllAdminFacebookPages();
      if (summary.failed === 0) {
        setMsg(`Synchronized ${summary.succeeded} active page${summary.succeeded === 1 ? '' : 's'} (${summary.newPosts} new post${summary.newPosts === 1 ? '' : 's'}).`);
      } else {
        setErr(
          `Synced ${summary.succeeded}/${summary.totalPages} pages (${summary.failed} failed). Check logs for details.`
        );
      }
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Bulk sync failed.');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleToggleEnabled = async (page: FacebookPageAdminItem) => {
    setBusyPageId(page.id);
    setMsg('');
    setErr('');
    try {
      const res = await updateAdminFacebookPage(page.id, { enabled: !page.enabled });
      setMsg(res.message);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to update page status.');
    } finally {
      setBusyPageId(null);
    }
  };

  const startEdit = (page: FacebookPageAdminItem) => {
    setEditingPageId(page.id);
    setEditDisplayName(page.customDisplayName || '');
    setEditAutoSync(page.autoSyncEnabled);
    setEditInterval(page.syncIntervalMinutes || 15);
    setEditToken('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPageId) return;
    setSavingEdit(true);
    setMsg('');
    setErr('');
    try {
      const res = await updateAdminFacebookPage(editingPageId, {
        customDisplayName: editDisplayName.trim(),
        autoSyncEnabled: editAutoSync,
        syncIntervalMinutes: editInterval,
        ...(editToken.trim() ? { pageAccessToken: editToken.trim() } : {}),
      });
      setMsg(res.message);
      setEditingPageId(null);
      setEditToken('');
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to update Facebook Page.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (page: FacebookPageAdminItem) => {
    setBusyPageId(page.id);
    setMsg('');
    setErr('');
    try {
      const res = await deleteAdminFacebookPage(page.id, true);
      setMsg(res.message);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to remove Facebook Page.');
    } finally {
      setBusyPageId(null);
    }
  };

  const activeCount = pages.filter((p) => p.enabled).length;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="zed-discover-gradient rounded-3xl p-6 text-white shadow-xl border border-white/15 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-[#C8F900] flex items-center gap-1.5">
            <Globe className="w-4 h-4" /> Official Meta Graph API Integration
          </p>
          <h3 className="font-display text-xl md:text-2xl font-extrabold">
            Connected Facebook Pages Feed
          </h3>
          <p className="text-xs text-white/85 max-w-2xl">
            Connect unlimited Facebook Pages authorized with Meta API permissions. Posts, photos, galleries, and videos sync into the Zedvevo Community Feed using Zedvevo&apos;s native dark obsidian interface — never embeds or fake data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="bg-black/30 border border-white/15 rounded-2xl px-4 py-2 text-center">
            <p className="text-lg font-extrabold tabular-nums text-[#C8F900]">{activeCount}/{pages.length}</p>
            <p className="text-[10px] text-zinc-200 font-semibold">Active Pages</p>
          </div>
          <div className="bg-black/30 border border-white/15 rounded-2xl px-4 py-2 text-center">
            <p className="text-lg font-extrabold tabular-nums text-white">{totalPosts}</p>
            <p className="text-[10px] text-zinc-200 font-semibold">Synced Posts</p>
          </div>
          <button
            type="button"
            disabled={syncingAll || activeCount === 0}
            onClick={() => void handleSyncAll()}
            className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] font-extrabold text-xs px-4 py-3 rounded-full flex items-center gap-2 min-h-[44px]"
          >
            {syncingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Sync All Pages
          </button>
        </div>
      </div>

      {/* Honest Meta Authorization Notice */}
      <div className="bg-[#151520] border border-white/15 rounded-2xl p-4 flex items-start gap-3 text-xs text-zinc-300">
        <Info className="w-4 h-4 text-[#C8F900] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-white">Meta API Permissions &amp; URL-Only Public Lookup</p>
          <p className="leading-relaxed">
            Paste any public Facebook Page URL (such as <code className="bg-[#0B0B12] text-[#C8F900] px-1.5 py-0.5 rounded font-mono text-[11px]">https://www.facebook.com/YourPage</code>) to verify and connect its real Page Name, ID, avatar, and follower count immediately. To also synchronize timeline posts, photos, and videos into the feed, include a Meta <strong className="text-white">Page Access Token</strong> (<code className="bg-[#0B0B12] text-[#C8F900] px-1.5 py-0.5 rounded font-mono text-[11px]">pages_read_engagement</code>), save a <strong className="text-white">Meta User Access Token</strong> for Pages you manage, or configure a Meta App approved for <strong className="text-white">Page Public Content Access</strong>.
          </p>
        </div>
      </div>

      {msg && (
        <div className="bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" /> {msg}
          </span>
          <button type="button" onClick={() => setMsg('')} className="font-bold text-emerald-200 hover:underline">Dismiss</button>
        </div>
      )}

      {err && (
        <div className="bg-rose-500/15 border border-rose-400/35 text-rose-200 rounded-2xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" /> {err}
          </span>
          <button type="button" onClick={() => setErr('')} className="font-bold text-rose-200 hover:underline">Dismiss</button>
        </div>
      )}

      {/* Connect Single Facebook Page */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-bold text-base text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#C8F900]" /> Connect a Facebook Page
          </h4>
          <button
            type="button"
            onClick={() => setShowDiscover((v) => !v)}
            className="text-xs font-bold text-[#C8F900] hover:text-white bg-[#151520] border border-white/15 px-3 py-2 rounded-full flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5" />
            {showDiscover ? 'Hide Bulk Import' : 'Bulk Import from Meta Account'}
          </button>
        </div>

        {showDiscover && (
          <div className="bg-[#151520] border border-white/15 rounded-2xl p-4 space-y-3">
            <p className="text-xs text-zinc-400">
              Paste a Meta <strong className="text-white">User Access Token</strong> with <code className="font-mono text-[#C8F900]">pages_show_list</code> (or leave blank to use your saved Meta User Token from Admin → Meta Facebook Integration) to discover every Page your Meta account manages.
            </p>
            <form onSubmit={handleDiscover} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={discoverUserToken}
                  onChange={(e) => setDiscoverUserToken(e.target.value)}
                  placeholder="Meta User Access Token (optional if already saved)"
                  className="flex-1 bg-[#0B0B12] border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <button
                  type="submit"
                  disabled={discovering}
                  className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold text-xs px-4 py-2.5 rounded-full flex items-center justify-center gap-1.5 shrink-0"
                >
                  {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  Discover Pages
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveUserToken}
                  onChange={(e) => setSaveUserToken(e.target.checked)}
                  className="accent-[#C8F900] w-4 h-4"
                />
                Save Meta User Token for URL-only page connections (encrypted server-side)
              </label>
            </form>

            {discoveredPages.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {discoveredPages.map((dp) => {
                    const checked = selectedDiscoverTokens.has(dp.selectionToken);
                    return (
                      <label
                        key={dp.pageId}
                        className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                          checked ? 'bg-[#C8F900]/15 border-[#C8F900]/50' : 'bg-[#0B0B12] border-white/15'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedDiscoverTokens((prev) => {
                              const next = new Set(prev);
                              if (next.has(dp.selectionToken)) next.delete(dp.selectionToken);
                              else next.add(dp.selectionToken);
                              return next;
                            });
                          }}
                          className="accent-[#C8F900]"
                        />
                        {dp.pictureUrl ? (
                          <img src={dp.pictureUrl} alt={dp.pageName} className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/15" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold flex items-center justify-center shrink-0">
                            {dp.pageName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">{dp.pageName}</p>
                          <p className="text-[10px] text-zinc-400 truncate">
                            ID: {dp.pageId}
                            {typeof dp.followersCount === 'number' ? ` · ${dp.followersCount.toLocaleString()} followers` : ''}
                            {dp.alreadyConnected ? ' · Already connected' : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={bulkConnecting || selectedDiscoverTokens.size === 0}
                  onClick={() => void handleBulkConnect()}
                  className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold text-xs px-4 py-2.5 rounded-full flex items-center gap-2"
                >
                  {bulkConnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Connect Selected ({selectedDiscoverTokens.size})
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleConnect} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-white mb-1">
              Facebook Page Link, Username, or Page ID *
            </label>
            <input
              type="text"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              placeholder="https://www.facebook.com/YourPage or numeric ID"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-white mb-1">
              Custom Display Name (optional)
            </label>
            <input
              type="text"
              value={customDisplayName}
              onChange={(e) => setCustomDisplayName(e.target.value)}
              placeholder="Leave blank to use real Facebook Page name"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-white mb-1 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[#C8F900]" /> Meta Page Access Token (optional if Meta User Token is saved)
            </label>
            <input
              type="password"
              value={pageAccessToken}
              onChange={(e) => setPageAccessToken(e.target.value)}
              placeholder="Paste Page Access Token, or leave blank if a Meta User Token is saved for your Pages"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                className="accent-[#C8F900] w-4 h-4"
              />
              Auto-sync new posts
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-zinc-400">Every</span>
              <input
                type="number"
                min={5}
                max={1440}
                value={syncIntervalMinutes}
                onChange={(e) => setSyncIntervalMinutes(Math.max(5, Math.min(1440, Number(e.target.value) || 15)))}
                className="w-16 bg-[#151520] border border-white/15 rounded-lg px-2 py-1 text-xs font-bold text-white text-center focus:outline-none focus:border-[#C8F900]"
              />
              <span className="font-semibold text-zinc-400">min</span>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={connecting}
              className="w-full sm:w-auto bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold text-xs px-6 py-3 rounded-full flex items-center justify-center gap-2 min-h-[44px]"
            >
              {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {connecting ? 'Verifying & Syncing...' : 'Verify, Connect & Sync Page'}
            </button>
          </div>
        </form>
      </div>

      {/* Connected Pages List */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold text-base text-white">
            Connected Facebook Pages ({pages.length})
          </h4>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="text-xs font-bold text-[#C8F900] hover:underline flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {loading && pages.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#C8F900]" /> Loading connected pages...
          </div>
        ) : pages.length === 0 ? (
          <div className="bg-[#151520] border border-dashed border-white/20 rounded-2xl p-8 text-center space-y-1.5">
            <Globe className="w-8 h-8 text-zinc-500 mx-auto" />
            <p className="text-sm font-bold text-white">No Facebook Pages connected yet</p>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Add a Facebook Page link with its Meta Page Access Token above to retrieve real posts into the Zedvevo Community Feed.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pages.map((page) => {
              const isBusy = busyPageId === page.id;
              const isEditing = editingPageId === page.id;
              const statusBadge =
                !page.enabled
                  ? { label: 'Disabled', cls: 'bg-[#0B0B12] border border-white/15 text-zinc-400' }
                  : page.connectionStatus === 'connected'
                    ? { label: 'Connected', cls: 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35' }
                    : page.connectionStatus === 'error'
                      ? { label: 'Error', cls: 'bg-rose-500/15 text-rose-200 border border-rose-400/35' }
                      : !page.hasAccessToken
                        ? { label: 'Public Profile · Token Needed for Posts', cls: 'bg-amber-500/15 text-amber-200 border border-amber-400/35' }
                        : { label: 'Untested', cls: 'bg-amber-500/15 text-amber-200 border border-amber-400/35' };

              return (
                <div
                  key={page.id}
                  className="bg-[#151520] border border-white/15 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {page.pictureUrl ? (
                        <SmartImage
                          src={page.pictureUrl}
                          alt={page.pageName}
                          fallbackType="avatar"
                          fallbackLabel={page.pageName}
                          className="w-12 h-12 rounded-full object-cover shrink-0 border border-white/15"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-full bg-[#C8F900] text-[#05050A] font-extrabold flex items-center justify-center shrink-0">
                          {(page.customDisplayName || page.pageName).charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-sm text-white truncate">
                            {page.customDisplayName || page.pageName}
                          </p>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.cls}`}>
                            {statusBadge.label}
                          </span>
                        </div>
                        {page.customDisplayName && page.customDisplayName !== page.pageName && (
                          <p className="text-[11px] text-zinc-400 truncate">Meta Page: {page.pageName}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-400 mt-0.5">
                          <a
                            href={page.pageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#C8F900] hover:underline inline-flex items-center gap-0.5"
                          >
                            View Page <ExternalLink className="w-3 h-3" />
                          </a>
                          <span>ID: {page.pageId}</span>
                          {typeof page.followersCount === 'number' && (
                            <span>{page.followersCount.toLocaleString()} followers</span>
                          )}
                          <span className="font-semibold text-white">{page.postsCount} synced posts</span>
                          <span>Token: {page.accessTokenMasked || 'None (Public Profile only)'}</span>
                        </div>
                        <p className="text-[10px] text-zinc-500 mt-0.5">
                          Last synced: {formatRelativeOrDate(page.lastSyncedAt)}
                          {page.autoSyncEnabled ? ` · Auto-sync every ${page.syncIntervalMinutes}m` : ' · Auto-sync off'}
                          {page.tokenExpiresAt ? ` · Token expiry: ${page.tokenExpiresAt}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTest(page.id)}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#0B0B12] border border-white/15 text-white hover:bg-white/10 flex items-center gap-1"
                      >
                        <Wifi className="w-3.5 h-3.5 text-[#C8F900]" /> Test
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || !page.enabled}
                        onClick={() => void handleSyncOne(page.id, false)}
                        className="px-3 py-1.5 rounded-full text-[11px] font-extrabold bg-[#C8F900] text-[#05050A] hover:bg-[#D4FF26] disabled:opacity-50 flex items-center gap-1"
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        Sync
                      </button>
                      {page.hasMoreOlder && page.enabled && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSyncOne(page.id, true)}
                          className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#0B0B12] border border-white/15 text-[#C8F900] hover:bg-white/10 flex items-center gap-1"
                        >
                          <ArrowDownCircle className="w-3.5 h-3.5" /> Older
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(page)}
                        className="p-1.5 rounded-xl bg-[#0B0B12] border border-white/15 text-white hover:bg-white/10"
                        title="Edit page settings"
                        aria-label="Edit page settings"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleEnabled(page)}
                        className={`p-1.5 rounded-xl border ${
                          page.enabled
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                            : 'bg-[#0B0B12] border-white/15 text-zinc-400'
                        }`}
                        title={page.enabled ? 'Disable page' : 'Enable page'}
                        aria-label={page.enabled ? 'Disable page' : 'Enable page'}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(page)}
                        className="p-1.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 hover:bg-rose-500/25"
                        title="Remove page and synced posts"
                        aria-label="Remove page"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {page.lastSyncError && (
                    <div
                      className={`rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                        !page.hasAccessToken && page.connectionStatus === 'untested'
                          ? 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                          : 'bg-rose-500/15 border border-rose-400/35 text-rose-200'
                      }`}
                    >
                      <span>
                        <strong>{!page.hasAccessToken && page.connectionStatus === 'untested' ? 'Note:' : 'Last sync error:'}</strong>{' '}
                        {page.lastSyncError}
                      </span>
                      {!page.hasAccessToken && !isEditing && (
                        <button
                          type="button"
                          onClick={() => startEdit(page)}
                          className="font-bold text-[#C8F900] underline shrink-0"
                        >
                          Add Page Token
                        </button>
                      )}
                    </div>
                  )}

                  {isEditing && (
                    <form onSubmit={handleSaveEdit} className="bg-[#0B0B12] border border-white/15 rounded-xl p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-white mb-1">Custom Display Name</label>
                          <input
                            type="text"
                            value={editDisplayName}
                            onChange={(e) => setEditDisplayName(e.target.value)}
                            placeholder={page.pageName}
                            className="w-full bg-[#151520] border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-white mb-1">Replace Page Access Token (optional)</label>
                          <input
                            type="password"
                            value={editToken}
                            onChange={(e) => setEditToken(e.target.value)}
                            placeholder="Leave blank to keep existing token"
                            className="w-full bg-[#151520] border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-4">
                          <label className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <input
                              type="checkbox"
                              checked={editAutoSync}
                              onChange={(e) => setEditAutoSync(e.target.checked)}
                              className="accent-[#C8F900]"
                            />
                            Auto-sync
                          </label>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="text-zinc-400">Interval (min):</span>
                            <input
                              type="number"
                              min={5}
                              max={1440}
                              value={editInterval}
                              onChange={(e) => setEditInterval(Math.max(5, Math.min(1440, Number(e.target.value) || 15)))}
                              className="w-16 bg-[#151520] border border-white/15 rounded-lg px-2 py-1 text-xs font-bold text-white text-center focus:outline-none focus:border-[#C8F900]"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingPageId(null)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold text-zinc-400 hover:bg-white/10 flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="px-4 py-1.5 rounded-full text-xs font-extrabold bg-[#C8F900] text-[#05050A] hover:bg-[#D4FF26] flex items-center gap-1"
                          >
                            {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                            Save
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sync & Error Logs */}
      <div className="ios-card p-5 space-y-3">
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <span className="font-bold text-sm text-white flex items-center gap-2">
            <History className="w-4 h-4 text-[#C8F900]" /> Synchronization &amp; Error Logs ({logs.length})
          </span>
          <span className="text-xs font-bold text-[#C8F900]">{showLogs ? 'Hide' : 'Show'}</span>
        </button>

        {showLogs && (
          logs.length === 0 ? (
            <p className="text-xs text-zinc-400">No sync events logged yet.</p>
          ) : (
            <div className="divide-y divide-white/10 max-h-80 overflow-y-auto">
              {logs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.status === 'success' ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35' : 'bg-rose-500/15 text-rose-200 border border-rose-400/35'
                        }`}
                      >
                        {log.status}
                      </span>
                      <span className="font-bold text-white">{log.pageName}</span>
                      <span className="text-zinc-400">· {log.action.replace('_', ' ')}</span>
                      {typeof log.fetchedCount === 'number' && (
                        <span className="text-zinc-400">
                          ({log.fetchedCount} fetched, {log.newCount || 0} new, {log.updatedCount || 0} updated)
                        </span>
                      )}
                    </div>
                    {log.errorMessage && (
                      <p className="text-[11px] text-rose-300 mt-0.5">{log.errorMessage}</p>
                    )}
                  </div>
                  <span className="text-[10px] text-zinc-500 shrink-0">{formatRelativeOrDate(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
};
