import React, { useEffect, useMemo, useState } from 'react';
import {
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Search,
  Image as ImageIcon,
  Upload,
  ShieldCheck,
  Sparkles,
  Copy,
  Check,
  Loader2,
} from 'lucide-react';
import { auth } from '../../lib/supabaseAuthCompat';
import { useZedvevo, makeContentSlug, getPublicShareBaseUrl } from '../../context/ZedvevoContext';
import { uploadDeviceFile, runMediaMigrationApi, ShareContentType } from '../../services/uploadService';

interface SharingConfig {
  siteName: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultLogoUrl: string;
  domainLabel: string;
  primaryColor: string;
  accentColor: string;
  cacheVersion?: string;
  updatedAt?: string;
}

interface DiagnoseResult {
  ok: boolean;
  testedUrl: string;
  httpStatus: number;
  latencyMs: number;
  tags: Record<string, string>;
  imageCheck: {
    reachable: boolean;
    status: number;
    contentType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
  };
  issues: string[];
  cacheStats?: {
    entries: number;
    totalBytes: number;
    maxBytes: number;
  };
}

interface AuditResult {
  ok: boolean;
  summary: {
    total: number;
    healthy: number;
    missing: number;
    svgOnly: number;
  };
  issues: Array<{
    type: ShareContentType;
    id: string;
    title: string;
    imageUrl: string;
    status: 'ok' | 'missing' | 'svg';
  }>;
}

const DEFAULT_CONFIG: SharingConfig = {
  siteName: 'Zedvevo',
  defaultTitle: 'Zedvevo — Stream Music, Videos, Podcasts & Local Awards',
  defaultDescription:
    'Discover and stream Zambian music, official videos, podcasts, artists, and Zedvevo Local Awards.',
  defaultLogoUrl: '/assets/zedvevo-icon-512.png',
  domainLabel: 'zedvevo.xyz',
  primaryColor: '#071B3A',
  accentColor: '#236BCE',
};

async function authHeaders(): Promise<Record<string, string>> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export const AdminSharingSection: React.FC<{
  onSuccess?: (msg: string) => void;
  onError?: (msg: string) => void;
}> = ({ onSuccess, onError }) => {
  const { tracks, videos, podcasts, awardNominees, feedPosts, profiles } = useZedvevo();

  const [config, setConfig] = useState<SharingConfig>(DEFAULT_CONFIG);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [cacheNote, setCacheNote] = useState('');

  // Preview simulator state
  const [previewType, setPreviewType] = useState<ShareContentType>('home');
  const [previewKey, setPreviewKey] = useState<string>('home');
  const [copiedPreviewUrl, setCopiedPreviewUrl] = useState(false);

  // Diagnostics state
  const [diagnoseInput, setDiagnoseInput] = useState('/');
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnoseResult, setDiagnoseResult] = useState<DiagnoseResult | null>(null);

  // Audit & thumbnail rebuild state
  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);
  const [rebuildingThumbs, setRebuildingThumbs] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/share/config')
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.ok && d?.config) {
          setConfig({ ...DEFAULT_CONFIG, ...d.config });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sampleOptions = useMemo(() => {
    const base: Array<{ value: string; label: string }> = [];
    if (previewType === 'home') return [{ value: 'home', label: 'Zedvevo Homepage (/)' }];
    if (previewType === 'awards') return [{ value: 'awards', label: 'Zedvevo Local Awards (/awards)' }];
    if (previewType === 'song') {
      return tracks.slice(0, 40).map((t) => ({
        value: t.slug || t.id,
        label: `${t.title} — ${t.artistName}`,
      }));
    }
    if (previewType === 'video') {
      return videos.slice(0, 40).map((v) => ({
        value: v.slug || v.id,
        label: `${v.title} — ${v.artistName}`,
      }));
    }
    if (previewType === 'podcast') {
      return podcasts.slice(0, 40).map((p) => ({
        value: p.id,
        label: `${p.title} (${p.hostName})`,
      }));
    }
    if (previewType === 'nominee') {
      return awardNominees.slice(0, 40).map((n) => ({
        value: n.id,
        label: n.name,
      }));
    }
    if (previewType === 'post') {
      return feedPosts.slice(0, 40).map((p) => ({
        value: p.slug || p.id,
        label: `${p.userName}: ${(p.content || 'Post').slice(0, 42)}`,
      }));
    }
    if (previewType === 'artist' || previewType === 'profile') {
      return profiles.slice(0, 40).map((p) => ({
        value: p.username || makeContentSlug(p.displayName, p.uid),
        label: `${p.displayName} (${p.role})`,
      }));
    }
    return base;
  }, [previewType, tracks, videos, podcasts, awardNominees, feedPosts, profiles]);

  useEffect(() => {
    if (sampleOptions.length > 0 && !sampleOptions.some((o) => o.value === previewKey)) {
      setPreviewKey(sampleOptions[0].value);
    } else if (sampleOptions.length === 0) {
      setPreviewKey('home');
    }
  }, [previewType, sampleOptions, previewKey]);

  const effectiveKey = previewType === 'home' ? 'home' : previewType === 'awards' ? 'awards' : previewKey || 'home';
  const cacheBust = config.cacheVersion || '1';
  const ogCardUrl = `/api/og/${encodeURIComponent(previewType)}/${encodeURIComponent(effectiveKey)}.jpg?v=${encodeURIComponent(cacheBust)}`;
  const sharePath =
    previewType === 'home'
      ? '/'
      : previewType === 'awards'
        ? '/awards'
        : `/${previewType}/${encodeURIComponent(effectiveKey)}`;
  const fullShareUrl = `${getPublicShareBaseUrl()}${sharePath}`;

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/share/config', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save sharing configuration');
      if (data?.config) setConfig({ ...DEFAULT_CONFIG, ...data.config });
      onSuccess?.('Sharing branding saved and preview cache version bumped.');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to save sharing configuration.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = e.target.files?.[0];
    window.setTimeout(() => { try { inputEl.value = ''; } catch {} }, 0);
    if (!file) return;
    setUploadingLogo(true);
    try {
      const uploaded = await uploadDeviceFile(file);
      setConfig((prev) => ({ ...prev, defaultLogoUrl: uploaded.url }));
      onSuccess?.('Default sharing logo uploaded. Click Save Branding to apply globally.');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRefreshCache = async () => {
    setRefreshingCache(true);
    setCacheNote('');
    try {
      const res = await fetch('/api/admin/share/refresh-cache', {
        method: 'POST',
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to refresh preview cache');
      if (data?.cacheVersion) {
        setConfig((prev) => ({ ...prev, cacheVersion: data.cacheVersion }));
      }
      setCacheNote(
        data?.note ||
          'Server preview cache cleared. Note that WhatsApp caches link previews externally on its own servers.'
      );
      onSuccess?.(`Cleared ${data?.clearedCards ?? 0} cached preview card(s).`);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Cache refresh failed.');
    } finally {
      setRefreshingCache(false);
    }
  };

  const handleRunDiagnose = async (overridePath?: string) => {
    const target = (overridePath ?? diagnoseInput).trim() || '/';
    setDiagnoseInput(target);
    setDiagnosing(true);
    setDiagnoseResult(null);
    try {
      const res = await fetch(`/api/admin/share/diagnose?url=${encodeURIComponent(target)}`, {
        headers: await authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Diagnostic check failed');
      setDiagnoseResult(data as DiagnoseResult);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to diagnose link metadata.');
    } finally {
      setDiagnosing(false);
    }
  };

  const handleRunAudit = async () => {
    setAuditing(true);
    try {
      const res = await fetch('/api/admin/share/audit', { headers: await authHeaders() });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Sharing image audit failed');
      setAuditResult(data as AuditResult);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to run artwork audit.');
    } finally {
      setAuditing(false);
    }
  };

  const handleRebuildThumbnails = async () => {
    setRebuildingThumbs(true);
    try {
      const res = await runMediaMigrationApi({ mediaType: 'all', limit: 25 });
      onSuccess?.(
        `Thumbnail optimization complete (${res.updatedSongs} songs, ${res.updatedVideos} videos updated).`
      );
      await handleRunAudit();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Thumbnail regeneration failed.');
    } finally {
      setRebuildingThumbs(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopiedPreviewUrl(true);
      setTimeout(() => setCopiedPreviewUrl(false), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="ios-card p-6 bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#1D4F91] text-white space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#93C5FD] flex items-center gap-1.5">
              <Globe className="w-4 h-4" /> Universal Social Sharing &amp; WhatsApp Previews
            </p>
            <h3 className="font-display text-xl font-extrabold mt-1">
              1200 × 630 Open Graph Cards, Crawler Metadata &amp; Diagnostics
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshingCache}
              onClick={() => void handleRefreshCache()}
              className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 border border-white/20 disabled:opacity-50"
            >
              {refreshingCache ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Refresh Preview Cache
            </button>
            <a
              href={`https://developers.facebook.com/tools/debug/?q=${encodeURIComponent(fullShareUrl)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              Facebook Debugger <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
        <p className="text-xs text-blue-100 leading-relaxed max-w-3xl">
          Every public song, video, podcast, episode, artist, profile, awards nominee, feed post, and homepage URL
          returns server-rendered Open Graph HTML plus a crisp 1200×630 JPEG &amp; WebP preview card for WhatsApp,
          Facebook, Telegram, and Messenger crawlers.
        </p>
        {cacheNote && (
          <div className="mt-2 text-xs bg-amber-500/20 border border-amber-300/40 rounded-xl px-3.5 py-2 text-amber-100">
            {cacheNote}
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Default Branding Form */}
        <form onSubmit={handleSaveConfig} className="ios-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#236BCE]" /> Default Sharing Branding
            </h4>
            {config.cacheVersion && (
              <span className="text-[11px] font-semibold text-[#5A6B82] tabular-nums">
                Version: v{config.cacheVersion}
              </span>
            )}
          </div>

          {loadingConfig ? (
            <div className="py-10 text-center text-xs text-[#5A6B82]">Loading sharing config...</div>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-semibold text-[#142238]">
                  Site Name
                  <input
                    type="text"
                    value={config.siteName}
                    onChange={(e) => setConfig((p) => ({ ...p, siteName: e.target.value }))}
                    className="w-full rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs focus:border-[#236BCE] focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-[#142238]">
                  Domain Footer Label
                  <input
                    type="text"
                    value={config.domainLabel}
                    onChange={(e) => setConfig((p) => ({ ...p, domainLabel: e.target.value }))}
                    className="w-full rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs focus:border-[#236BCE] focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs font-semibold text-[#142238]">
                Default Homepage Share Title
                <input
                  type="text"
                  value={config.defaultTitle}
                  onChange={(e) => setConfig((p) => ({ ...p, defaultTitle: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs focus:border-[#236BCE] focus:outline-none"
                />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-[#142238]">
                Default Homepage Description
                <textarea
                  rows={3}
                  value={config.defaultDescription}
                  onChange={(e) => setConfig((p) => ({ ...p, defaultDescription: e.target.value }))}
                  className="w-full rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs focus:border-[#236BCE] focus:outline-none"
                />
              </label>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#142238]">Default Logo / Fallback Artwork</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={config.defaultLogoUrl}
                    onChange={(e) => setConfig((p) => ({ ...p, defaultLogoUrl: e.target.value }))}
                    className="flex-1 rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs focus:border-[#236BCE] focus:outline-none"
                  />
                  <label className="px-3 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    Upload
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs font-semibold text-[#142238]">
                  Primary Navy Color
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.primaryColor}
                      onChange={(e) => setConfig((p) => ({ ...p, primaryColor: e.target.value }))}
                      className="h-9 w-12 rounded-lg border border-[#DCE6F2] p-0.5 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={config.primaryColor}
                      onChange={(e) => setConfig((p) => ({ ...p, primaryColor: e.target.value }))}
                      className="flex-1 rounded-xl border border-[#DCE6F2] px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                </label>
                <label className="space-y-1 text-xs font-semibold text-[#142238]">
                  Accent Blue Color
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.accentColor}
                      onChange={(e) => setConfig((p) => ({ ...p, accentColor: e.target.value }))}
                      className="h-9 w-12 rounded-lg border border-[#DCE6F2] p-0.5 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={config.accentColor}
                      onChange={(e) => setConfig((p) => ({ ...p, accentColor: e.target.value }))}
                      className="flex-1 rounded-xl border border-[#DCE6F2] px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full py-2.5 rounded-xl bg-[#071B3A] hover:bg-[#236BCE] text-white text-xs font-extrabold transition-colors disabled:opacity-50"
              >
                {savingConfig ? 'Saving Branding...' : 'Save Branding & Regenerate Cache Version'}
              </button>
            </>
          )}
        </form>

        {/* Live 1200x630 WhatsApp Card Simulator */}
        <div className="ios-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#236BCE]" /> Live WhatsApp Preview Card
            </h4>
            <button
              type="button"
              onClick={() => void handleRunDiagnose(sharePath)}
              className="text-[11px] font-bold text-[#236BCE] hover:underline"
            >
              Inspect Crawler Tags
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <select
              value={previewType}
              onChange={(e) => setPreviewType(e.target.value as ShareContentType)}
              className="rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs font-semibold bg-white"
            >
              <option value="home">Homepage</option>
              <option value="song">Song</option>
              <option value="video">Video</option>
              <option value="podcast">Podcast Show</option>
              <option value="artist">Artist Profile</option>
              <option value="nominee">Awards Nominee</option>
              <option value="awards">Local Awards</option>
              <option value="post">Feed Post</option>
            </select>

            <select
              value={previewKey}
              onChange={(e) => setPreviewKey(e.target.value)}
              className="rounded-xl border border-[#DCE6F2] px-3 py-2 text-xs font-semibold bg-white"
            >
              {sampleOptions.length === 0 ? (
                <option value="home">No published items yet</option>
              ) : (
                sampleOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Simulated WhatsApp bubble */}
          <div className="rounded-2xl bg-[#E7FFDB] p-3 border border-[#CBE8BA] space-y-2">
            <div className="rounded-xl overflow-hidden bg-white shadow-sm border border-black/5">
              <img
                src={ogCardUrl}
                alt="1200x630 Open Graph preview card"
                className="w-full aspect-[1200/630] object-cover bg-[#071B3A]"
              />
              <div className="p-2.5 space-y-0.5 bg-[#F7F9FC]">
                <p className="text-[11px] font-bold text-[#071B3A] truncate">{config.siteName} · {previewType.toUpperCase()}</p>
                <p className="text-[10px] text-[#5A6B82] truncate">{fullShareUrl}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-[11px] text-[#2F4F2F] truncate font-medium">{sharePath}</p>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="text-[11px] font-bold text-[#075E54] inline-flex items-center gap-1 shrink-0"
              >
                {copiedPreviewUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedPreviewUrl ? 'Copied' : 'Copy Link'}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-[#5A6B82] leading-relaxed">
            External apps like WhatsApp store preview images on their own servers. After changing artwork or branding,
            share the refreshed link or check it in Facebook Sharing Debugger — external caches cannot always be
            forcibly cleared instantly.
          </p>
        </div>
      </div>

      {/* Metadata Crawler Diagnostics */}
      <div className="ios-card p-6 space-y-4">
        <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
          <Search className="w-4 h-4 text-[#236BCE]" /> WhatsApp / Crawler Metadata Diagnostics
        </h4>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={diagnoseInput}
            onChange={(e) => setDiagnoseInput(e.target.value)}
            placeholder="/song/your-song-slug or https://..."
            className="flex-1 rounded-xl border border-[#DCE6F2] px-3 py-2.5 text-xs focus:border-[#236BCE] focus:outline-none"
          />
          <button
            type="button"
            disabled={diagnosing}
            onClick={() => void handleRunDiagnose()}
            className="px-5 py-2.5 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {diagnosing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            Test as WhatsApp Crawler
          </button>
        </div>

        {diagnoseResult && (
          <div className="space-y-3 pt-2">
            <div
              className={`rounded-xl p-3.5 border text-xs flex flex-wrap items-center justify-between gap-2 ${
                diagnoseResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <span className="font-bold inline-flex items-center gap-1.5">
                {diagnoseResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                )}
                HTTP {diagnoseResult.httpStatus} · {diagnoseResult.latencyMs}ms ·{' '}
                {diagnoseResult.ok ? 'Crawler Metadata Healthy' : `${diagnoseResult.issues.length} issue(s) found`}
              </span>
              {diagnoseResult.imageCheck.reachable && (
                <span className="font-semibold tabular-nums">
                  Image: {diagnoseResult.imageCheck.width}×{diagnoseResult.imageCheck.height} (
                  {diagnoseResult.imageCheck.contentType},{' '}
                  {Math.round(diagnoseResult.imageCheck.sizeBytes / 1024)} KB)
                </span>
              )}
            </div>

            {diagnoseResult.issues.length > 0 && (
              <ul className="space-y-1 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 list-disc list-inside">
                {diagnoseResult.issues.map((iss, idx) => (
                  <li key={idx}>{iss}</li>
                ))}
              </ul>
            )}

            <div className="grid sm:grid-cols-2 gap-2 text-[11px]">
              {Object.entries(diagnoseResult.tags).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] p-2.5 min-w-0">
                  <p className="font-bold text-[#071B3A] font-mono">{k}</p>
                  <p className="text-[#5A6B82] truncate mt-0.5">{v || '(missing)'}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sharing Artwork Audit & Thumbnail Optimization */}
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-bold text-sm text-[#071B3A]">Sharing Artwork Audit</h4>
            <p className="text-xs text-[#5A6B82]">
              Detect missing or SVG-only artwork across songs, videos, podcasts, nominees, and feed posts.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={auditing}
              onClick={() => void handleRunAudit()}
              className="px-4 py-2 rounded-xl bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5"
            >
              {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Scan Artwork
            </button>
            <button
              type="button"
              disabled={rebuildingThumbs}
              onClick={() => void handleRebuildThumbnails()}
              className="px-4 py-2 rounded-xl bg-[#071B3A] hover:bg-[#236BCE] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {rebuildingThumbs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Regenerate Thumbnails
            </button>
          </div>
        </div>

        {auditResult?.summary && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-[#F5F7FA] p-3">
                <p className="text-lg font-extrabold text-[#071B3A] tabular-nums">{auditResult.summary.total ?? 0}</p>
                <p className="text-[11px] font-semibold text-[#5A6B82]">Total Items</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3">
                <p className="text-lg font-extrabold text-emerald-700 tabular-nums">{auditResult.summary.healthy ?? 0}</p>
                <p className="text-[11px] font-semibold text-emerald-700">Healthy</p>
              </div>
              <div className="rounded-xl bg-amber-50 p-3">
                <p className="text-lg font-extrabold text-amber-700 tabular-nums">{auditResult.summary.svgOnly ?? 0}</p>
                <p className="text-[11px] font-semibold text-amber-700">SVG Only</p>
              </div>
              <div className="rounded-xl bg-rose-50 p-3">
                <p className="text-lg font-extrabold text-rose-700 tabular-nums">{auditResult.summary.missing ?? 0}</p>
                <p className="text-[11px] font-semibold text-rose-700">Missing</p>
              </div>
            </div>

            {auditResult.issues.length > 0 && (
              <div className="divide-y divide-[#E2E9F3] rounded-xl border border-[#E2E9F3] max-h-64 overflow-y-auto">
                {auditResult.issues.map((item) => (
                  <div key={`${item.type}-${item.id}`} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#071B3A] truncate">{item.title || item.id}</p>
                      <p className="text-[11px] text-[#5A6B82] uppercase">{item.type} · {item.id}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase shrink-0 ${
                        item.status === 'missing' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
