import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  Clock,
  Disc3,
  Download,
  ExternalLink,
  FileJson,
  Music2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import {
  deleteDistributionReleaseApi,
  fetchMyDistributionReleasesApi,
  saveDistributionReleaseApi,
  type DistributionReleaseRecord,
} from '../../services/routenoteService';
import type { RouteNoteAccessRecord } from '../../types';

const DIGITAL_STORES = [
  'Spotify',
  'Apple Music',
  'Boomplay',
  'Audiomack',
  'YouTube Music',
  'TikTok',
  'Deezer',
  'Tidal',
  'Amazon Music',
  'Anghami',
  'iTunes',
  'Instagram / Facebook',
];

const GENRES = [
  'Afrobeats',
  'Zed Beats',
  'Hip-Hop / Rap',
  'R&B / Soul',
  'Gospel',
  'Amapiano',
  'Kalindula',
  'Dancehall / Reggae',
  'Pop',
  'Electronic',
  'Alternative',
  'Jazz',
];

interface DistributionStudioPanelProps {
  entitlement: RouteNoteAccessRecord | null;
  portalUrl: string;
  onRefreshStatus: () => void;
}

function statusPillClass(status: string): string {
  if (status === 'live') return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40';
  if (status === 'submitted' || status === 'in_review') return 'bg-sky-500/20 text-sky-200 border-sky-400/40';
  if (status === 'needs_changes') return 'bg-rose-500/20 text-rose-200 border-rose-400/40';
  return 'bg-amber-500/20 text-amber-200 border-amber-400/40';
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

export const DistributionStudioPanel: React.FC<DistributionStudioPanelProps> = ({
  entitlement,
  portalUrl,
  onRefreshStatus,
}) => {
  const { firebaseUser, currentProfile, tracks } = useZedvevo();

  const myTracks = useMemo(() => {
    if (!firebaseUser?.uid) return [];
    return tracks.filter((t) => t.artistId === firebaseUser.uid);
  }, [tracks, firebaseUser?.uid]);

  const [releases, setReleases] = useState<DistributionReleaseRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showBuilder, setShowBuilder] = useState(true);

  // Release form state
  const [editingId, setEditingId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [releaseType, setReleaseType] = useState<'Single' | 'EP' | 'Album'>('Single');
  const [featuredArtists, setFeaturedArtists] = useState('');
  const [genre, setGenre] = useState(currentProfile?.genre || 'Afrobeats');
  const [language, setLanguage] = useState('English');
  const [releaseDate, setReleaseDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });
  const [recordLabel, setRecordLabel] = useState('Independent');
  const [copyrightLine, setCopyrightLine] = useState(
    `${new Date().getFullYear()} ${currentProfile?.displayName || 'Independent Artist'}`
  );
  const [upc, setUpc] = useState('');
  const [isrc, setIsrc] = useState('');
  const [explicit, setExplicit] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [selectedStores, setSelectedStores] = useState<string[]>([
    'Spotify',
    'Apple Music',
    'Boomplay',
    'Audiomack',
    'YouTube Music',
    'TikTok',
    'Deezer',
    'Tidal',
  ]);
  const [coverArtUrl, setCoverArtUrl] = useState(currentProfile?.avatarUrl || '');

  const loadReleases = useCallback(async () => {
    if (!firebaseUser?.uid) return;
    setLoading(true);
    try {
      const list = await fetchMyDistributionReleasesApi();
      setReleases(list);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to load your saved release packages.',
      });
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  const toggleTrack = (trackId: string) => {
    const matched = myTracks.find((t) => t.id === trackId);
    setSelectedTrackIds((prev) => {
      const exists = prev.includes(trackId);
      const next = exists ? prev.filter((id) => id !== trackId) : [...prev, trackId];
      if (!exists && matched) {
        if (!title.trim()) setTitle(matched.title);
        if (!coverArtUrl && matched.coverUrl) setCoverArtUrl(matched.coverUrl);
        if (next.length >= 4) setReleaseType('Album');
        else if (next.length >= 2) setReleaseType('EP');
        else setReleaseType('Single');
      }
      return next;
    });
  };

  const toggleStore = (store: string) => {
    setSelectedStores((prev) =>
      prev.includes(store) ? prev.filter((s) => s !== store) : [...prev, store]
    );
  };

  const resetForm = () => {
    setEditingId('');
    setTitle('');
    setReleaseType('Single');
    setFeaturedArtists('');
    setUpc('');
    setIsrc('');
    setExplicit(false);
    setSelectedTrackIds([]);
    setCoverArtUrl(currentProfile?.avatarUrl || '');
    setCopyrightLine(`${new Date().getFullYear()} ${currentProfile?.displayName || 'Independent Artist'}`);
  };

  const handleSave = async (submitStatus: 'draft' | 'submitted') => {
    setFeedback(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFeedback({ kind: 'err', text: 'Enter a release title (or select a song from your catalog below).' });
      return;
    }
    if (selectedStores.length === 0) {
      setFeedback({ kind: 'err', text: 'Select at least one streaming store for delivery.' });
      return;
    }
    setSaving(true);
    try {
      const trackTitles = selectedTrackIds
        .map((id) => myTracks.find((t) => t.id === id)?.title || '')
        .filter(Boolean);
      const saved = await saveDistributionReleaseApi({
        ...(editingId ? { id: editingId } : {}),
        title: cleanTitle,
        artistName: currentProfile?.displayName || entitlement?.displayName || firebaseUser?.email?.split('@')[0] || 'Artist',
        userEmail: firebaseUser?.email || '',
        releaseType,
        featuredArtists: featuredArtists.trim() || undefined,
        genre,
        language,
        releaseDate,
        recordLabel: recordLabel.trim() || 'Independent',
        copyrightLine: copyrightLine.trim() || `${new Date().getFullYear()} ${currentProfile?.displayName || 'Artist'}`,
        upc: upc.trim() || undefined,
        isrc: isrc.trim() || undefined,
        explicit,
        coverArtUrl: coverArtUrl.trim() || undefined,
        trackIds: selectedTrackIds,
        trackTitles,
        stores: selectedStores,
        status: submitStatus,
      });
      setReleases((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
      setFeedback({
        kind: 'ok',
        text:
          submitStatus === 'submitted'
            ? `"${saved.title}" submitted for global distribution delivery! You can also export its metadata sheet or open the external delivery portal below.`
            : `"${saved.title}" saved as a draft release package in your account.`,
      });
      if (submitStatus === 'submitted') resetForm();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save release package.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, relTitle: string) => {
    try {
      await deleteDistributionReleaseApi(id);
      setReleases((prev) => prev.filter((r) => r.id !== id));
      setFeedback({ kind: 'ok', text: `Deleted release "${relTitle}".` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not delete release.' });
    }
  };

  const exportReleaseJson = (rel: DistributionReleaseRecord) => {
    const blob = new Blob([JSON.stringify(rel, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rel.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-release.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportReleaseCsv = (rel: DistributionReleaseRecord) => {
    const headers = [
      'Title',
      'Artist',
      'Featured',
      'Type',
      'Genre',
      'Language',
      'ReleaseDate',
      'Label',
      'Copyright',
      'UPC',
      'ISRC',
      'Explicit',
      'Tracks',
      'Stores',
      'Status',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const row = [
      rel.title,
      rel.artistName,
      rel.featuredArtists || '',
      rel.releaseType,
      rel.genre,
      rel.language,
      rel.releaseDate,
      rel.recordLabel || '',
      rel.copyrightLine,
      rel.upc || '',
      rel.isrc || '',
      rel.explicit ? 'Yes' : 'No',
      rel.trackTitles.join('; '),
      rel.stores.join('; '),
      rel.status,
    ];
    const csv = `${headers.join(',')}\n${row.map(esc).join(',')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rel.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-metadata.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Studio Top Bar */}
      <section className="rounded-3xl border border-emerald-400/35 bg-gradient-to-br from-emerald-500/[0.08] via-[#0B254D]/92 to-[#071B3A]/95 backdrop-blur-xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-extrabold">
              <ShieldCheck className="w-3.5 h-3.5" /> PERMANENT ACCESS ACTIVE
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white flex items-center gap-2">
              <Disc3 className="w-6 h-6 text-[#6BA8FF]" /> Zedvevo Distribution Studio
            </h2>
            <p className="text-xs sm:text-sm text-blue-100/80 max-w-2xl leading-relaxed">
              Prepare releases from your uploaded Zedvevo catalog, pick streaming stores, save metadata permanently to your account, export release sheets, and launch the external delivery dashboard whenever ready.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <a
              href={portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-[#041127] font-extrabold text-xs shadow-lg transition-all"
            >
              <Sparkles className="w-4 h-4" /> Open Delivery Dashboard <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => setShowBuilder((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold transition-colors"
            >
              <Plus className="w-4 h-4" /> {showBuilder ? 'Hide Builder' : 'New Release'}
            </button>
          </div>
        </div>

        {/* Auto-Connected Account Summary Pills */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <div className="rounded-2xl bg-[#071B3A]/75 border border-white/10 p-3.5">
            <p className="text-[11px] text-blue-200/70 font-semibold">Connected Artist</p>
            <p className="text-sm font-extrabold text-white truncate mt-0.5">
              {currentProfile?.displayName || entitlement?.displayName || 'Artist'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#071B3A]/75 border border-white/10 p-3.5">
            <p className="text-[11px] text-blue-200/70 font-semibold">Catalog Songs Ready</p>
            <p className="text-sm font-extrabold text-[#7AB3FF] tabular-nums mt-0.5">{myTracks.length}</p>
          </div>
          <div className="rounded-2xl bg-[#071B3A]/75 border border-white/10 p-3.5">
            <p className="text-[11px] text-blue-200/70 font-semibold">Saved Releases</p>
            <p className="text-sm font-extrabold text-emerald-300 tabular-nums mt-0.5">{releases.length}</p>
          </div>
          <div className="rounded-2xl bg-[#071B3A]/75 border border-white/10 p-3.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-blue-200/70 font-semibold">Access Ref</p>
              <p className="text-[11px] font-mono text-blue-100 truncate mt-0.5">
                {entitlement?.paymentReference || 'ACTIVE'}
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshStatus}
              title="Refresh entitlement & releases"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-blue-100 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            feedback.kind === 'ok'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-100'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Release Builder */}
      {showBuilder && (
        <section className="rounded-3xl border border-[#4B92FF]/30 bg-white/[0.05] backdrop-blur-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-extrabold text-white">
                {editingId ? 'Edit Release Package' : 'Create New Distribution Release'}
              </h3>
              <p className="text-xs text-blue-200/75 mt-0.5">
                Automatically pulls your uploaded Zedvevo tracks &amp; artworks. Saved securely to your database.
              </p>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-[#7AB3FF] hover:text-white"
              >
                + Start Fresh Release
              </button>
            )}
          </div>

          {/* Step 1: Select songs from Zedvevo catalog */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#93C5FD]">
              1. Attach Songs from Your Zedvevo Catalog ({selectedTrackIds.length} selected)
            </label>
            {myTracks.length === 0 ? (
              <p className="text-xs text-blue-200/70 rounded-2xl bg-[#071B3A]/60 border border-white/10 p-4">
                No uploaded songs found in your catalog yet. You can still prepare a release metadata package below and attach audio during delivery.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
                {myTracks.map((tr) => {
                  const active = selectedTrackIds.includes(tr.id);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => toggleTrack(tr.id)}
                      className={`p-3 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                        active
                          ? 'bg-[#236BCE]/35 border-[#6BA8FF] text-white'
                          : 'bg-[#071B3A]/65 border-white/10 text-blue-100/80 hover:border-white/30'
                      }`}
                    >
                      {tr.coverUrl ? (
                        <img
                          src={tr.coverUrl}
                          alt={tr.title}
                          className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/10"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-[#236BCE]/25 flex items-center justify-center shrink-0">
                          <Music2 className="w-4 h-4 text-[#7AB3FF]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{tr.title}</p>
                        <p className="text-[10px] text-blue-200/70 truncate">
                          {tr.genre || 'Music'} {active ? '· Selected' : ''}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Release Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Release Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Lusaka Nights"
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Release Type</label>
              <select
                value={releaseType}
                onChange={(e) => setReleaseType(e.target.value as 'Single' | 'EP' | 'Album')}
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              >
                <option value="Single">Single</option>
                <option value="EP">EP</option>
                <option value="Album">Album</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Featured Artists (optional)</label>
              <input
                type="text"
                value={featuredArtists}
                onChange={(e) => setFeaturedArtists(e.target.value)}
                placeholder="Artist A, Artist B"
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Primary Genre</label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              >
                {GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Language</label>
              <input
                type="text"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="English / Bemba / Nyanja"
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Target Release Date</label>
              <input
                type="date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Record Label</label>
              <input
                type="text"
                value={recordLabel}
                onChange={(e) => setRecordLabel(e.target.value)}
                placeholder="Independent"
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-blue-100 mb-1">Copyright / P-Line</label>
              <input
                type="text"
                value={copyrightLine}
                onChange={(e) => setCopyrightLine(e.target.value)}
                className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-blue-100 mb-1">UPC (optional)</label>
                <input
                  type="text"
                  value={upc}
                  onChange={(e) => setUpc(e.target.value)}
                  placeholder="Auto if empty"
                  className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-blue-100 mb-1">ISRC (optional)</label>
                <input
                  type="text"
                  value={isrc}
                  onChange={(e) => setIsrc(e.target.value)}
                  placeholder="Auto if empty"
                  className="w-full rounded-xl bg-[#071B3A]/85 border border-white/20 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#4B92FF]"
                />
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-blue-100 cursor-pointer">
            <input
              type="checkbox"
              checked={explicit}
              onChange={(e) => setExplicit(e.target.checked)}
              className="rounded border-white/25 bg-[#071B3A]"
            />
            Contains explicit lyrics
          </label>

          {/* Step 3: Target Streaming Stores */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#93C5FD]">
              2. Target Digital Stores ({selectedStores.length} selected)
            </label>
            <div className="flex flex-wrap gap-2">
              {DIGITAL_STORES.map((store) => {
                const active = selectedStores.includes(store);
                return (
                  <button
                    key={store}
                    type="button"
                    onClick={() => toggleStore(store)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                      active
                        ? 'bg-[#236BCE] border-[#6BA8FF] text-white'
                        : 'bg-[#071B3A]/65 border-white/15 text-blue-100/75 hover:border-white/35'
                    }`}
                  >
                    {store}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Save / Submit Actions */}
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('submitted')}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#236BCE] to-[#3B82F6] hover:from-[#1D5BB3] hover:to-[#2563EB] text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-lg disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save & Submit Release'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave('draft')}
              className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              Save Draft
            </button>
          </div>
        </section>
      )}

      {/* Saved Releases List */}
      <section className="rounded-3xl border border-white/15 bg-white/[0.05] backdrop-blur-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-extrabold text-white">
            Your Distribution Releases ({releases.length})
          </h3>
          <button
            type="button"
            onClick={() => void loadReleases()}
            className="text-xs font-bold text-[#7AB3FF] hover:text-white inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {releases.length === 0 ? (
          <p className="text-xs text-blue-200/70 py-6 text-center">
            No release packages yet. Create your first Single, EP, or Album above to prepare metadata for global streaming stores.
          </p>
        ) : (
          <div className="space-y-3">
            {releases.map((rel) => (
              <div
                key={rel.id}
                className="rounded-2xl bg-[#071B3A]/75 border border-white/10 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {rel.coverArtUrl ? (
                    <img
                      src={rel.coverArtUrl}
                      alt={rel.title}
                      className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white/10"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-[#236BCE]/25 flex items-center justify-center shrink-0">
                      <Disc3 className="w-5 h-5 text-[#7AB3FF]" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-extrabold text-white truncate">{rel.title}</p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${statusPillClass(
                          rel.status
                        )}`}
                      >
                        {rel.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-blue-100/75">
                      {rel.releaseType} · {rel.genre} · Target {rel.releaseDate} · {rel.stores.length} stores
                    </p>
                    {rel.trackTitles.length > 0 && (
                      <p className="text-[11px] text-blue-200/70 truncate">
                        Tracks: {rel.trackTitles.join(', ')}
                      </p>
                    )}
                    {rel.adminNote && (
                      <p className="text-[11px] text-sky-200 bg-sky-500/15 border border-sky-400/25 rounded-lg px-2.5 py-1 inline-block mt-1">
                        Update: {rel.adminNote}
                      </p>
                    )}
                    <p className="text-[10px] text-blue-200/50 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Updated {fmtDate(rel.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => exportReleaseCsv(rel)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-blue-100 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReleaseJson(rel)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-blue-100 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <FileJson className="w-3 h-3" /> JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rel.id, rel.title)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-200 text-[11px] font-bold inline-flex items-center gap-1"
                    title="Delete release"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
