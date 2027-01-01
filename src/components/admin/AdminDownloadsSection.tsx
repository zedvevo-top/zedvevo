import React, { useEffect, useState } from 'react';
import {
  Download,
  RefreshCw,
  HardDrive,
  AlertCircle,
  CheckCircle2,
  Trash2,
  RotateCcw,
  Save,
  Film,
  Music2,
  FileAudio,
  Loader2,
  Cloud,
  Database,
} from 'lucide-react';
import { auth } from '../../lib/supabaseAuthCompat';
import { getVaultStorageSummary } from '../../utils/audioVault';
import {
  cleanupAdminDownloadTemp,
  fetchAdminDownloadConfig,
  fetchAdminDownloadStats,
  formatBytes,
  retryDownloadJob,
  saveAdminDownloadConfig,
  type AdminDownloadStatsResponse,
} from '../../services/downloadMetaService';
import type { DownloadSettingsConfig } from '../../types';

interface StorageHealthStatus {
  ok: boolean;
  activeBackend: string;
  unlimitedConfigured: boolean;
  supabaseConfigured?: boolean;
  supabaseWriteConfigured?: boolean;
  supabaseBucket?: string;
  supabaseUrl?: string;
  s3Configured: boolean;
  firebaseStorageReachable?: boolean;
  firebaseStorageStatus?: string;
  firestoreQuotaExceeded?: boolean;
  firestoreUpgradeUrl?: string;
  ephemeralDisk: boolean;
  firestoreFallbackLimitMb?: number;
  s3Bucket?: string;
  s3EndpointHost?: string;
  firebaseStorageBucket?: string;
  localCacheFiles?: number;
  localCacheBytes?: number;
}

export const AdminDownloadsSection: React.FC = () => {
  const [config, setConfig] = useState<DownloadSettingsConfig | null>(null);
  const [statsData, setStatsData] = useState<AdminDownloadStatsResponse | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageHealthStatus | null>(null);
  const [vaultSummary, setVaultSummary] = useState<{ count: number; totalBytes: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadStorageHealth = async () => {
    try {
      const headers: Record<string, string> = {};
      if (auth.currentUser) {
        headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
      }
      const [statusRes, vault] = await Promise.all([
        fetch('/api/storage/status', { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        getVaultStorageSummary().catch(() => ({ count: 0, totalBytes: 0 })),
      ]);
      if (statusRes && statusRes.ok) {
        setStorageStatus(statusRes as StorageHealthStatus);
      }
      setVaultSummary(vault);
    } catch {
      // ignore storage status read errors
    }
  };

  const loadAll = async () => {
    setLoading(true);
    setErr('');
    try {
      const [cfg, st] = await Promise.all([
        fetchAdminDownloadConfig(),
        fetchAdminDownloadStats(),
        loadStorageHealth(),
      ]);
      setConfig(cfg);
      setStatsData(st);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load Download Center settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const res = await saveAdminDownloadConfig(config);
      setConfig(res.config);
      setMsg(res.persistenceWarning || 'Download settings saved permanently.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save download settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCleanup = async (forceAll: boolean) => {
    setCleaning(true);
    setMsg('');
    setErr('');
    try {
      const res = await cleanupAdminDownloadTemp(forceAll);
      setMsg(`Cleaned ${res.removedFiles} temp file(s), reclaimed ${formatBytes(res.reclaimedBytes)}.`);
      const st = await fetchAdminDownloadStats();
      setStatsData(st);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Cleanup failed.');
    } finally {
      setCleaning(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setRetryingId(jobId);
    try {
      await retryDownloadJob(jobId);
      const st = await fetchAdminDownloadStats();
      setStatsData(st);
      setMsg('Conversion job queued for retry.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Retry failed.');
    } finally {
      setRetryingId(null);
    }
  };

  if (loading && !config) {
    return (
      <div className="ios-card p-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#C8F900]" /> Loading Download Management...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Download className="w-5 h-5 text-[#C8F900]" /> Download Center &amp; FFmpeg Management
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Control MP3, MP4, and original-quality downloads, daily user limits, conversion presets, and storage cleanup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="min-h-[40px] px-4 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#C8F900] ${loading ? 'animate-spin' : ''}`} /> Refresh Stats
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {/* Real Stats Cards */}
      {statsData && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-zinc-400 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5 text-[#C8F900]" /> Total Downloads
            </p>
            <p className="font-display text-2xl font-extrabold text-white tabular-nums">
              {statsData.stats.totalDownloads.toLocaleString()}
            </p>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {formatBytes(statsData.stats.totalBytesServed)} served
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-zinc-400 flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-[#C8F900]" /> MP3 / MP4 / Orig
            </p>
            <p className="font-display text-lg font-extrabold text-white tabular-nums">
              {statsData.stats.mp3Downloads} / {statsData.stats.mp4Downloads} / {statsData.stats.originalDownloads}
            </p>
            <p className="text-[11px] text-zinc-400">
              FFmpeg: {statsData.ffmpegAvailable ? 'Online' : 'Unavailable'}
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-zinc-400 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" /> Conversion Failures
            </p>
            <p className="font-display text-2xl font-extrabold text-white tabular-nums">
              {statsData.stats.failedConversions}
            </p>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {statsData.stats.completedConversions} succeeded
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-zinc-400 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#F0ABFC]" /> Temp Cache
            </p>
            <p className="font-display text-2xl font-extrabold text-white tabular-nums">
              {formatBytes(statsData.tempStorage.bytes)}
            </p>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {statsData.tempStorage.files} file(s)
            </p>
          </div>
        </div>
      )}

      {/* Real Persistent Audio Storage Health */}
      {storageStatus && (
        <div className="ios-card p-5 space-y-4 border border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-sm text-white flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#C8F900]" /> Persistent Audio Storage Health
              </h4>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Live verification of Supabase Storage, optional S3/R2 object storage, and this browser&apos;s IndexedDB Audio Vault.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide self-start sm:self-center ${
                storageStatus.unlimitedConfigured
                  ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35'
                  : 'bg-amber-500/15 text-amber-200 border border-amber-400/35'
              }`}
            >
              {storageStatus.supabaseWriteConfigured
                ? 'Supabase Storage Active'
                : storageStatus.s3Configured
                  ? 'Cloud Object Storage Active'
                  : 'Local Cache Only (Write Key Needed)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#151520] border border-white/10 space-y-1">
              <p className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
                <Database className="w-3 h-3 text-[#C8F900]" /> Active Backend
              </p>
              <p className="font-extrabold text-white">
                {storageStatus.activeBackend === 'supabase_storage'
                  ? 'Supabase Storage'
                  : storageStatus.activeBackend === 's3_compatible' || storageStatus.activeBackend === 's3_r2'
                    ? 'S3 / R2 Object Storage'
                    : 'Server Disk + Browser Vault'}
              </p>
              {storageStatus.activeBackend === 'supabase_storage' && storageStatus.supabaseBucket && (
                <p className="text-[10px] text-zinc-400 truncate">
                  Bucket: {storageStatus.supabaseBucket}
                </p>
              )}
              {storageStatus.s3Configured && storageStatus.s3Bucket && (
                <p className="text-[10px] text-zinc-400 truncate">
                  {storageStatus.s3Bucket} ({storageStatus.s3EndpointHost || 'custom'})
                </p>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[#151520] border border-white/10 space-y-1">
              <p className="text-[10px] font-bold uppercase text-zinc-400">Supabase Storage Bucket</p>
              <p
                className={`font-extrabold ${
                  storageStatus.supabaseWriteConfigured ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {storageStatus.supabaseWriteConfigured
                  ? 'Connected & Writable'
                  : storageStatus.supabaseConfigured
                    ? 'Connected (Read-Only)'
                    : 'Not Configured'}
              </p>
              <p className="text-[10px] text-zinc-400 truncate">
                {storageStatus.supabaseBucket || 'zedvevo-media'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#151520] border border-white/10 space-y-1">
              <p className="text-[10px] font-bold uppercase text-zinc-400">Server Local Disk Cache</p>
              <p className="font-extrabold text-white tabular-nums">
                {typeof storageStatus.localCacheBytes === 'number'
                  ? formatBytes(storageStatus.localCacheBytes)
                  : '—'}
              </p>
              <p className="text-[10px] text-zinc-400 tabular-nums">
                {typeof storageStatus.localCacheFiles === 'number'
                  ? `${storageStatus.localCacheFiles} file(s) · Ephemeral on restart`
                  : 'Ephemeral on restart'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#151520] border border-white/10 space-y-1">
              <p className="text-[10px] font-bold uppercase text-zinc-400">This Browser Audio Vault</p>
              <p className="font-extrabold text-white tabular-nums">
                {vaultSummary ? formatBytes(vaultSummary.totalBytes) : '0 B'}
              </p>
              <p className="text-[10px] text-zinc-400 tabular-nums">
                {vaultSummary ? `${vaultSummary.count} cached audio file(s)` : '0 cached'}
              </p>
            </div>
          </div>

          {!storageStatus.unlimitedConfigured && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-200 leading-relaxed space-y-1.5">
              <p>
                <strong className="text-white">To enable permanent Supabase Storage uploads:</strong> Set your rotated{' '}
                <code className="px-1 py-0.5 rounded bg-black/40 text-[#C8F900] font-mono text-[10px]">
                  SUPABASE_SECRET_KEY
                </code>{' '}
                in server environment variables (or save it in <strong className="text-white">Admin &rarr; Supabase Sync</strong>) so new
                audio and artwork mirror permanently to the{' '}
                <code className="px-1 py-0.5 rounded bg-black/40 text-[#C8F900] font-mono text-[10px]">
                  {storageStatus.supabaseBucket || 'zedvevo-media'}
                </code>{' '}
                bucket. Optionally, you can also configure <code className="px-1 py-0.5 rounded bg-black/40 font-mono text-[10px]">S3_ENDPOINT</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-black/40 font-mono text-[10px]">S3_BUCKET</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-black/40 font-mono text-[10px]">S3_ACCESS_KEY_ID</code>, and{' '}
                <code className="px-1 py-0.5 rounded bg-black/40 font-mono text-[10px]">S3_SECRET_ACCESS_KEY</code>.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Settings Form */}
      {config && (
        <form onSubmit={handleSave} className="ios-card p-5 space-y-5">
          <h4 className="font-bold text-sm text-white">Download Permissions &amp; Encoding Defaults</h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {(
              [
                { key: 'mp3Enabled', label: 'Enable MP3 Downloads', icon: Music2 },
                { key: 'mp4Enabled', label: 'Enable MP4 Downloads', icon: Film },
                { key: 'originalEnabled', label: 'Enable Original Quality', icon: FileAudio },
                { key: 'requireAuth', label: 'Require Sign-In', icon: CheckCircle2 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const checked = Boolean(config[item.key]);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setConfig({ ...config, [item.key]: !checked })}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-colors ${
                    checked
                      ? 'bg-[#C8F900]/15 border-[#C8F900]/45 text-white'
                      : 'bg-[#151520] border-white/15 text-zinc-400'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 shrink-0 text-[#C8F900]" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className={`text-[10px] font-extrabold shrink-0 ${checked ? 'text-[#C8F900]' : 'text-zinc-500'}`}>
                    {checked ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-bold text-white block">Default Audio Bitrate</span>
              <select
                value={config.defaultAudioBitrateKbps}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    defaultAudioBitrateKbps: Number(e.target.value) as 128 | 192 | 320,
                  })
                }
                className="w-full min-h-[42px] rounded-xl bg-[#151520] border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value={128} className="bg-[#151520] text-white">128 kbps (Compact)</option>
                <option value={192} className="bg-[#151520] text-white">192 kbps (High)</option>
                <option value={320} className="bg-[#151520] text-white">320 kbps (Studio)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-white block">FFmpeg Video Preset</span>
              <select
                value={config.defaultVideoPreset}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    defaultVideoPreset: e.target.value as 'veryfast' | 'fast' | 'medium',
                  })
                }
                className="w-full min-h-[42px] rounded-xl bg-[#151520] border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[#C8F900]"
              >
                <option value="veryfast" className="bg-[#151520] text-white">Very Fast (Low CPU)</option>
                <option value="fast" className="bg-[#151520] text-white">Fast (Balanced)</option>
                <option value="medium" className="bg-[#151520] text-white">Medium (Best Size)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-white block">Max Source Size (MB)</span>
              <input
                type="number"
                min={10}
                max={1024}
                value={config.maxFileSizeMb}
                onChange={(e) => setConfig({ ...config, maxFileSizeMb: Number(e.target.value) || 250 })}
                className="w-full min-h-[42px] rounded-xl bg-[#151520] border border-white/15 px-3 text-xs text-white tabular-nums focus:outline-none focus:border-[#C8F900]"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-white block">Daily User Limit</span>
              <input
                type="number"
                min={1}
                max={500}
                value={config.dailyUserLimit}
                onChange={(e) => setConfig({ ...config, dailyUserLimit: Number(e.target.value) || 30 })}
                className="w-full min-h-[42px] rounded-xl bg-[#151520] border border-white/15 px-3 text-xs text-white tabular-nums focus:outline-none focus:border-[#C8F900]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleCleanup(false)}
                className="min-h-[40px] px-3.5 rounded-full bg-[#151520] hover:bg-white/10 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5 text-[#C8F900]" /> Clean Expired Temp Files
              </button>
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleCleanup(true)}
                className="min-h-[40px] px-3.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-xs font-bold text-rose-200 inline-flex items-center gap-1.5"
              >
                <HardDrive className="w-3.5 h-3.5" /> Purge All Temp Cache
              </button>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] text-xs font-extrabold inline-flex items-center gap-2"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Download Settings
            </button>
          </div>
        </form>
      )}

      {/* Conversion Jobs Table */}
      {statsData && (
        <div className="ios-card p-5 space-y-3">
          <h4 className="font-bold text-sm text-white">Recent Conversion Jobs ({statsData.jobs.length})</h4>
          {statsData.jobs.length === 0 ? (
            <p className="text-xs text-zinc-400">No conversion jobs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-zinc-400">
                    <th className="py-2 pr-3 font-bold">Title</th>
                    <th className="py-2 pr-3 font-bold">Format</th>
                    <th className="py-2 pr-3 font-bold">Size</th>
                    <th className="py-2 pr-3 font-bold">Status</th>
                    <th className="py-2 pr-3 font-bold">Created</th>
                    <th className="py-2 font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {statsData.jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 pr-3 font-semibold text-white max-w-[220px] truncate">
                        {job.title}
                        <span className="block text-[10px] text-zinc-400 truncate">{job.artistName}</span>
                      </td>
                      <td className="py-2.5 pr-3 uppercase font-bold text-[#C8F900]">
                        {job.qualityLabel || job.format}
                        {job.jingleMixed && (
                          <span className="block text-[10px] font-semibold text-emerald-300 normal-case">
                            Jingle mixed
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-zinc-400">
                        {formatBytes(job.outputSizeBytes)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`text-[11px] font-bold capitalize ${
                            job.status === 'completed'
                              ? 'text-emerald-300'
                              : job.status === 'failed'
                                ? 'text-rose-300'
                                : 'text-[#C8F900]'
                          }`}
                        >
                          {job.status} {job.status === 'processing' ? `(${job.progress}%)` : ''}
                        </span>
                        {job.errorMessage && (
                          <span className="block text-[10px] text-rose-300 max-w-[200px] truncate">
                            {job.errorMessage}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-zinc-400 tabular-nums whitespace-nowrap">
                        {new Date(job.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5">
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            disabled={retryingId === job.id}
                            onClick={() => void handleRetryJob(job.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#151520] hover:bg-white/10 border border-white/15 text-white font-bold text-[11px] inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3 text-[#C8F900]" /> Retry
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
      )}

      {/* Download & Adsterra Pop-under Event Logs */}
      {statsData && (
        <div className="ios-card p-5 space-y-3">
          <h4 className="font-bold text-sm text-white">
            Download &amp; Adsterra Pop-under Logs ({statsData.events?.length || 0})
          </h4>
          {!statsData.events || statsData.events.length === 0 ? (
            <p className="text-xs text-zinc-400">
              No download or pop-under events logged yet. Pop-under attempts fire strictly on the final Download button click.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-zinc-400">
                    <th className="py-2 pr-3 font-bold">Event</th>
                    <th className="py-2 pr-3 font-bold">Media</th>
                    <th className="py-2 pr-3 font-bold">Detail</th>
                    <th className="py-2 font-bold">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {statsData.events.slice(0, 40).map((evt) => {
                    const isAd = evt.eventType.startsWith('popunder_');
                    const isBad = evt.eventType === 'download_failed' || evt.eventType === 'popunder_blocked';
                    return (
                      <tr key={evt.id}>
                        <td className="py-2 pr-3 font-bold whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] ${
                              isBad
                                ? 'bg-amber-500/15 border border-amber-400/35 text-amber-200'
                                : isAd
                                  ? 'bg-[#D946EF]/15 border border-[#D946EF]/35 text-[#F0ABFC]'
                                  : evt.eventType === 'download_completed'
                                    ? 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200'
                                    : 'bg-[#151520] border border-white/15 text-zinc-200'
                            }`}
                          >
                            {evt.eventType.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-white font-medium max-w-[180px] truncate">
                          {evt.mediaTitle || evt.mediaId || '—'}
                        </td>
                        <td className="py-2 pr-3 text-zinc-400 max-w-[260px] truncate">
                          {evt.detail || evt.format || '—'}
                        </td>
                        <td className="py-2 text-zinc-400 tabular-nums whitespace-nowrap">
                          {new Date(evt.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
