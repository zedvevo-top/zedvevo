import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  Clock,
  Disc3,
  Download,
  FileJson,
  Globe,
  ImagePlus,
  Layers,
  Music2,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import {
  deleteDistributionReleaseApi,
  fetchMyDistributionReleasesApi,
  saveDistributionReleaseApi,
  type DistributionReleaseRecord,
} from '../../services/routenoteService';
import { uploadDeviceFile } from '../../services/uploadService';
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
  portalUrl?: string;
  onRefreshStatus: () => void;
}

function statusBadgeClass(status: string): string {
  if (status === 'live') return 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35';
  if (status === 'submitted' || status === 'in_review') return 'bg-[#D946EF]/15 text-[#F0ABFC] border-[#D946EF]/35';
  if (status === 'needs_changes') return 'bg-rose-500/15 text-rose-200 border-rose-400/35';
  return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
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
  onRefreshStatus,
}) => {
  const { firebaseUser, currentProfile, tracks, isAdmin } = useZedvevo();

  const myTracks = useMemo(() => {
    if (!firebaseUser?.uid) return [];
    return tracks.filter((t) => t.artistId === firebaseUser.uid);
  }, [tracks, firebaseUser?.uid]);

  const [releases, setReleases] = useState<DistributionReleaseRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [studioSection, setStudioSection] = useState<'release_builder' | 'my_releases' | 'stores'>('release_builder');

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

  const releaseStats = useMemo(() => {
    const stats = { draft: 0, submitted: 0, in_review: 0, live: 0, needs_changes: 0 };
    for (const rel of releases) {
      if (rel.status in stats) {
        stats[rel.status as keyof typeof stats] += 1;
      }
    }
    return stats;
  }, [releases]);

  const storeDeliveryMap = useMemo(() => {
    const counts = new Map<string, { total: number; live: number; pending: number }>();
    for (const store of DIGITAL_STORES) {
      counts.set(store, { total: 0, live: 0, pending: 0 });
    }
    for (const rel of releases) {
      for (const store of rel.stores || []) {
        const entry = counts.get(store) || { total: 0, live: 0, pending: 0 };
        entry.total += 1;
        if (rel.status === 'live') entry.live += 1;
        else if (rel.status === 'submitted' || rel.status === 'in_review') entry.pending += 1;
        counts.set(store, entry);
      }
    }
    return counts;
  }, [releases]);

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

  const handleCoverUpload = async (file: File) => {
    setCoverUploading(true);
    setFeedback(null);
    try {
      const uploaded = await uploadDeviceFile(file);
      if (uploaded.url) {
        setCoverArtUrl(uploaded.url);
        setFeedback({ kind: 'ok', text: 'Release cover artwork uploaded.' });
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Cover artwork upload failed.',
      });
    } finally {
      setCoverUploading(false);
    }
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

  const startEditingRelease = (rel: DistributionReleaseRecord) => {
    setEditingId(rel.id);
    setTitle(rel.title || '');
    setReleaseType(rel.releaseType || 'Single');
    setFeaturedArtists(rel.featuredArtists || '');
    setGenre(rel.genre || currentProfile?.genre || 'Afrobeats');
    setLanguage(rel.language || 'English');
    setReleaseDate(rel.releaseDate || new Date().toISOString().slice(0, 10));
    setRecordLabel(rel.recordLabel || 'Independent');
    setCopyrightLine(rel.copyrightLine || `${new Date().getFullYear()} ${currentProfile?.displayName || 'Artist'}`);
    setUpc(rel.upc || '');
    setIsrc(rel.isrc || '');
    setExplicit(Boolean(rel.explicit));
    setSelectedTrackIds(Array.isArray(rel.trackIds) ? rel.trackIds : []);
    setSelectedStores(Array.isArray(rel.stores) && rel.stores.length > 0 ? rel.stores : ['Spotify', 'Apple Music']);
    setCoverArtUrl(rel.coverArtUrl || '');
    setStudioSection('release_builder');
  };

  const handleSave = async (submitStatus: 'draft' | 'submitted') => {
    setFeedback(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFeedback({ kind: 'err', text: 'Enter a release title or select a song from your catalog below.' });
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
            ? `"${saved.title}" submitted inside Zedvevo Distribution Studio! Track review and store status under My Releases.`
            : `"${saved.title}" saved as a draft release package.`,
      });
      if (submitStatus === 'submitted') {
        resetForm();
        setStudioSection('my_releases');
      }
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
    <div id="zedvevo-distribution-studio" className="space-y-6">
      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Access Status</p>
          <p className="text-sm font-extrabold text-[#C8F900] flex items-center gap-1.5 mt-1">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isAdmin && !entitlement ? 'Admin Free Active' : 'Permanent Active'}
            </span>
          </p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Catalog Songs Ready</p>
          <p className="text-2xl font-extrabold text-white tabular-nums mt-0.5">{myTracks.length}</p>
        </div>
        <div className="ios-card p-4">
          <p className="text-[11px] font-semibold text-zinc-400">Submitted / In Review</p>
          <p className="text-2xl font-extrabold text-[#F0ABFC] tabular-nums mt-0.5">
            {releaseStats.submitted + releaseStats.in_review}
          </p>
        </div>
        <div className="ios-card p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-zinc-400">Live Releases</p>
            <p className="text-2xl font-extrabold text-[#C8F900] tabular-nums mt-0.5">{releaseStats.live}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onRefreshStatus();
              void loadReleases();
            }}
            title="Refresh distribution status"
            className="p-2.5 rounded-xl bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white shrink-0 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Native In-App Section Navigation Pills */}
      <div className="ios-card p-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setStudioSection('release_builder')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
            studioSection === 'release_builder'
              ? 'bg-[#C8F900] text-[#05050A] shadow-sm'
              : 'text-zinc-400 hover:bg-[#151520] hover:text-white'
          }`}
        >
          <Upload className="w-4 h-4" />
          {editingId ? 'Edit Release' : 'New Release'}
        </button>
        <button
          type="button"
          onClick={() => setStudioSection('my_releases')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
            studioSection === 'my_releases'
              ? 'bg-[#C8F900] text-[#05050A] shadow-sm'
              : 'text-zinc-400 hover:bg-[#151520] hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" />
          My Releases ({releases.length})
        </button>
        <button
          type="button"
          onClick={() => setStudioSection('stores')}
          className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-full text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
            studioSection === 'stores'
              ? 'bg-[#C8F900] text-[#05050A] shadow-sm'
              : 'text-zinc-400 hover:bg-[#151520] hover:text-white'
          }`}
        >
          <Store className="w-4 h-4" />
          Streaming Stores ({DIGITAL_STORES.length})
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            feedback.kind === 'ok'
              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: In-App Release Builder */}
      {studioSection === 'release_builder' && (
        <section className="ios-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
            <div>
              <h3 className="font-display text-lg font-extrabold text-white">
                {editingId ? 'Edit Release Package' : 'Submit a Release for Distribution'}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Everything happens right inside Zedvevo. Attach songs from your catalog, upload cover art, pick target stores, and submit.
              </p>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3.5 py-2 rounded-full bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-[#C8F900]" /> Start Fresh Release
              </button>
            )}
          </div>

          {/* Step 1: Select Songs from Zedvevo Catalog */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
              1. Attach Songs from Your Zedvevo Catalog ({selectedTrackIds.length} selected)
            </label>
            {myTracks.length === 0 ? (
              <div className="rounded-2xl bg-[#151520] border border-white/10 p-4 text-xs text-zinc-400">
                No uploaded songs found in your catalog yet. You can still submit your release package below or upload songs in Artist Studio first.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                {myTracks.map((tr) => {
                  const active = selectedTrackIds.includes(tr.id);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => toggleTrack(tr.id)}
                      className={`p-3 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                        active
                          ? 'bg-[#C8F900]/15 border-[#C8F900] text-white shadow-sm'
                          : 'bg-[#151520] border-white/10 text-zinc-200 hover:border-white/25'
                      }`}
                    >
                      {tr.coverUrl ? (
                        <img
                          src={tr.coverUrl}
                          alt={tr.title}
                          className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/10"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-[#0B0B12] flex items-center justify-center shrink-0">
                          <Music2 className="w-4 h-4 text-[#C8F900]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate text-white">{tr.title}</p>
                        <p className="text-[10px] text-zinc-400 truncate">
                          {tr.genre || 'Music'} {active ? '· Selected' : ''}
                        </p>
                      </div>
                      {active && <CheckCircle2 className="w-4 h-4 text-[#C8F900] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Artwork + Metadata */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
              2. Cover Artwork &amp; Release Details
            </label>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <label className="aspect-square rounded-2xl border-2 border-dashed border-white/15 bg-[#151520] hover:border-[#C8F900] flex flex-col items-center justify-center cursor-pointer overflow-hidden relative transition-colors">
                {coverArtUrl ? (
                  <img src={coverArtUrl} alt="Release cover" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center p-4 space-y-1.5 text-zinc-400">
                    <ImagePlus className="w-8 h-8 mx-auto text-[#C8F900]" />
                    <p className="text-xs font-bold text-white">
                      {coverUploading ? 'Uploading...' : 'Upload Cover Art'}
                    </p>
                    <p className="text-[10px]">Square JPG / PNG</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCoverUpload(f);
                  }}
                />
              </label>

              <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2 lg:col-span-2">
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Release Title *</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Lusaka Nights"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs font-semibold text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Release Type</label>
                  <select
                    value={releaseType}
                    onChange={(e) => setReleaseType(e.target.value as 'Single' | 'EP' | 'Album')}
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    <option value="Single" className="bg-[#151520] text-white">Single</option>
                    <option value="EP" className="bg-[#151520] text-white">EP</option>
                    <option value="Album" className="bg-[#151520] text-white">Album</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Primary Genre</label>
                  <select
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-[#C8F900]"
                  >
                    {GENRES.map((g) => (
                      <option key={g} value={g} className="bg-[#151520] text-white">
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Featured Artists (optional)</label>
                  <input
                    type="text"
                    value={featuredArtists}
                    onChange={(e) => setFeaturedArtists(e.target.value)}
                    placeholder="Artist A, Artist B"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Target Release Date</label>
                  <input
                    type="date"
                    value={releaseDate}
                    onChange={(e) => setReleaseDate(e.target.value)}
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Language</label>
                  <input
                    type="text"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="English / Bemba / Nyanja"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Record Label</label>
                  <input
                    type="text"
                    value={recordLabel}
                    onChange={(e) => setRecordLabel(e.target.value)}
                    placeholder="Independent"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">Copyright / P-Line</label>
                  <input
                    type="text"
                    value={copyrightLine}
                    onChange={(e) => setCopyrightLine(e.target.value)}
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">UPC (optional)</label>
                  <input
                    type="text"
                    value={upc}
                    onChange={(e) => setUpc(e.target.value)}
                    placeholder="Assigned if empty"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-zinc-200 mb-1">ISRC (optional)</label>
                  <input
                    type="text"
                    value={isrc}
                    onChange={(e) => setIsrc(e.target.value)}
                    placeholder="Assigned if empty"
                    className="w-full rounded-xl bg-[#151520] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={explicit}
                      onChange={(e) => setExplicit(e.target.checked)}
                      className="rounded accent-[#C8F900]"
                    />
                    Contains explicit lyrics
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* Step 3: Streaming Stores */}
          <div className="space-y-2.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#C8F900]">
              3. Target Digital Stores ({selectedStores.length} selected)
            </label>
            <div className="flex flex-wrap gap-2">
              {DIGITAL_STORES.map((store) => {
                const active = selectedStores.includes(store);
                return (
                  <button
                    key={store}
                    type="button"
                    onClick={() => toggleStore(store)}
                    className={`px-3.5 py-2 rounded-full text-[11px] font-bold border transition-all ${
                      active
                        ? 'bg-[#C8F900] border-[#C8F900] text-[#05050A] font-extrabold shadow-sm'
                        : 'bg-[#151520] border-white/15 text-zinc-300 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    {store}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-3 pt-2 border-t border-white/10">
            <button
              type="button"
              disabled={saving || coverUploading}
              onClick={() => void handleSave('submitted')}
              className="px-6 py-3 rounded-full zed-btn-gold text-xs font-extrabold inline-flex items-center gap-2 shadow-sm disabled:opacity-50 transition-colors"
            >
              <Send className="w-4 h-4" />
              {saving ? 'Submitting...' : editingId ? 'Save & Submit Release' : 'Submit Release for Distribution'}
            </button>
            <button
              type="button"
              disabled={saving || coverUploading}
              onClick={() => void handleSave('draft')}
              className="px-5 py-3 rounded-full bg-[#151520] hover:bg-[#1E1E2E] border border-white/15 text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50 transition-colors"
            >
              Save Draft
            </button>
          </div>
        </section>
      )}

      {/* TAB 2: My Submitted & Draft Releases */}
      {studioSection === 'my_releases' && (
        <section className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-extrabold text-white">
                My Distribution Releases ({releases.length})
              </h3>
              <p className="text-xs text-zinc-400">
                Live status synced with your Zedvevo account across every device.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStudioSection('release_builder')}
              className="px-3.5 py-2 rounded-full zed-btn-gold text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> New Release
            </button>
          </div>

          {releases.length === 0 ? (
            <div className="rounded-2xl bg-[#151520] border border-white/10 p-8 text-center space-y-3">
              <Disc3 className="w-8 h-8 text-[#C8F900] mx-auto" />
              <p className="text-sm font-bold text-white">No releases submitted yet</p>
              <p className="text-xs text-zinc-400 max-w-md mx-auto">
                Create your first Single, EP, or Album inside Zedvevo Distribution Studio to prepare and submit it to streaming stores.
              </p>
              <button
                type="button"
                onClick={() => setStudioSection('release_builder')}
                className="px-4 py-2 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold"
              >
                Create First Release
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {releases.map((rel) => (
                <div
                  key={rel.id}
                  className="rounded-2xl bg-[#151520] border border-white/10 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {rel.coverArtUrl ? (
                      <img
                        src={rel.coverArtUrl}
                        alt={rel.title}
                        className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/10"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-[#0B0B12] flex items-center justify-center shrink-0">
                        <Disc3 className="w-6 h-6 text-[#C8F900]" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-extrabold text-white truncate">{rel.title}</p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${statusBadgeClass(
                            rel.status
                          )}`}
                        >
                          {rel.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {rel.releaseType} · {rel.genre} · Target {rel.releaseDate} · {rel.stores.length} stores
                      </p>
                      {rel.trackTitles.length > 0 && (
                        <p className="text-[11px] text-zinc-300 truncate">
                          Tracks: {rel.trackTitles.join(', ')}
                        </p>
                      )}
                      {rel.adminNote && (
                        <p className="text-[11px] text-[#F0ABFC] bg-[#D946EF]/15 border border-[#D946EF]/35 rounded-lg px-2.5 py-1 inline-block mt-1">
                          Review note: {rel.adminNote}
                        </p>
                      )}
                      <p className="text-[10px] text-zinc-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Updated {fmtDate(rel.updatedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditingRelease(rel)}
                      className="px-3 py-1.5 rounded-full bg-[#0B0B12] hover:bg-white/10 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => exportReleaseCsv(rel)}
                      className="px-3 py-1.5 rounded-full bg-[#0B0B12] border border-white/15 hover:bg-white/10 text-zinc-200 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" /> CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => exportReleaseJson(rel)}
                      className="px-3 py-1.5 rounded-full bg-[#0B0B12] border border-white/15 hover:bg-white/10 text-zinc-200 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <FileJson className="w-3 h-3" /> JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(rel.id, rel.title)}
                      className="px-2.5 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 text-[11px] font-bold inline-flex items-center gap-1"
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
      )}

      {/* TAB 3: Streaming Stores Directory & Release Delivery Status */}
      {studioSection === 'stores' && (
        <section className="ios-card p-6 space-y-4">
          <div>
            <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#C8F900]" /> Supported Streaming Stores &amp; Delivery Summary
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Real release counts per store based on your saved packages inside Zedvevo Distribution Studio.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {DIGITAL_STORES.map((store) => {
              const info = storeDeliveryMap.get(store) || { total: 0, live: 0, pending: 0 };
              return (
                <div
                  key={store}
                  className="rounded-2xl bg-[#151520] border border-white/10 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-white truncate">{store}</p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {info.total === 0
                        ? 'Ready for release'
                        : `${info.live} live · ${info.pending} in progress`}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase shrink-0 ${
                      info.live > 0
                        ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35'
                        : info.pending > 0
                          ? 'bg-[#D946EF]/15 text-[#F0ABFC] border border-[#D946EF]/35'
                          : 'bg-[#0B0B12] text-[#C8F900] border border-white/10'
                    }`}
                  >
                    {info.live > 0 ? 'Live' : info.pending > 0 ? 'Queued' : 'Available'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
