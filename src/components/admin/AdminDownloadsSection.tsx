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
import { auth } from '../../firebase';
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
  s3Configured: boolean;
  firebaseStorageReachable: boolean;
  firebaseStorageStatus: string;
  firestoreQuotaExceeded?: boolean;
  firestoreUpgradeUrl?: string;
  ephemeralDisk: boolean;
  firestoreFallbackLimitMb: number;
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
      <div className="ios-card p-8 flex items-center justify-center gap-2 text-xs text-[#5A6B82]">
        <Loader2 className="w-4 h-4 animate-spin text-[#236BCE]" /> Loading Download Management...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
            <Download className="w-5 h-5 text-[#236BCE]" /> Download Center &amp; FFmpeg Management
          </h3>
          <p className="text-xs text-[#5A6B82] mt-0.5">
            Control MP3, MP4, and original-quality downloads, daily user limits, conversion presets, and storage cleanup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="min-h-[40px] px-4 rounded-xl bg-white border border-[#DCE6F2] text-[#071B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Stats
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {err}
        </div>
      )}

      {/* Real Stats Cards */}
      {statsData && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82] flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5 text-[#236BCE]" /> Total Downloads
            </p>
            <p className="font-display text-2xl font-extrabold text-[#071B3A] tabular-nums">
              {statsData.stats.totalDownloads.toLocaleString()}
            </p>
            <p className="text-[11px] text-[#5A6B82] tabular-nums">
              {formatBytes(statsData.stats.totalBytesServed)} served
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82] flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-[#236BCE]" /> MP3 / MP4 / Orig
            </p>
            <p className="font-display text-lg font-extrabold text-[#071B3A] tabular-nums">
              {statsData.stats.mp3Downloads} / {statsData.stats.mp4Downloads} / {statsData.stats.originalDownloads}
            </p>
            <p className="text-[11px] text-[#5A6B82]">
              FFmpeg: {statsData.ffmpegAvailable ? 'Online' : 'Unavailable'}
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82] flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-500" /> Conversion Failures
            </p>
            <p className="font-display text-2xl font-extrabold text-[#071B3A] tabular-nums">
              {statsData.stats.failedConversions}
            </p>
            <p className="text-[11px] text-[#5A6B82] tabular-nums">
              {statsData.stats.completedConversions} succeeded
            </p>
          </div>

          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#236BCE]" /> Temp Cache
            </p>
            <p className="font-display text-2xl font-extrabold text-[#071B3A] tabular-nums">
              {formatBytes(statsData.tempStorage.bytes)}
            </p>
            <p className="text-[11px] text-[#5A6B82] tabular-nums">
              {statsData.tempStorage.files} file(s)
            </p>
          </div>
        </div>
      )}

      {/* Real Persistent Audio Storage Health */}
      {storageStatus && (
        <div className="ios-card p-5 space-y-4 border border-[#DCE6F2]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#236BCE]" /> Persistent Audio Storage Health
              </h4>
              <p className="text-[11px] text-[#5A6B82] mt-0.5">
                Live verification of backend object storage, fallback persistence, and this browser&apos;s IndexedDB Audio Vault.
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide self-start sm:self-center ${
                storageStatus.unlimitedConfigured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {storageStatus.unlimitedConfigured ? 'Cloud Object Storage Active' : 'Fallback Mode (Not Unlimited)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
              <p className="text-[10px] font-bold uppercase text-[#5A6B82] flex items-center gap-1">
                <Database className="w-3 h-3 text-[#236BCE]" /> Active Backend
              </p>
              <p className="font-extrabold text-[#071B3A]">
                {storageStatus.activeBackend === 's3_r2'
                  ? 'S3 / R2 Object Storage'
                  : storageStatus.activeBackend === 'firebase_storage'
                    ? 'Firebase Storage'
                    : `Firestore media_blobs (≤ ${storageStatus.firestoreFallbackLimitMb} MB/file)`}
              </p>
              {storageStatus.s3Configured && storageStatus.s3Bucket && (
                <p className="text-[10px] text-[#5A6B82] truncate">
                  {storageStatus.s3Bucket} ({storageStatus.s3EndpointHost || 'custom'})
                </p>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
              <p className="text-[10px] font-bold uppercase text-[#5A6B82]">Firebase Storage Bucket</p>
              <p className={`font-extrabold ${storageStatus.firebaseStorageReachable ? 'text-emerald-700' : 'text-amber-700'}`}>
                {storageStatus.firebaseStorageReachable ? 'Reachable & Ready' : 'Not Activated'}
              </p>
              <p className="text-[10px] text-[#5A6B82] truncate">
                {storageStatus.firebaseStorageBucket || storageStatus.firebaseStorageStatus}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
              <p className="text-[10px] font-bold uppercase text-[#5A6B82]">Server Local Disk Cache</p>
              <p className="font-extrabold text-[#071B3A] tabular-nums">
                {typeof storageStatus.localCacheBytes === 'number'
                  ? formatBytes(storageStatus.localCacheBytes)
                  : '—'}
              </p>
              <p className="text-[10px] text-[#5A6B82] tabular-nums">
                {typeof storageStatus.localCacheFiles === 'number'
                  ? `${storageStatus.localCacheFiles} file(s) · Ephemeral on restart`
                  : 'Ephemeral on restart'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
              <p className="text-[10px] font-bold uppercase text-[#5A6B82]">This Browser Audio Vault</p>
              <p className="font-extrabold text-[#071B3A] tabular-nums">
                {vaultSummary ? formatBytes(vaultSummary.totalBytes) : '0 B'}
              </p>
              <p className="text-[10px] text-[#5A6B82] tabular-nums">
                {vaultSummary ? `${vaultSummary.count} cached audio file(s)` : '0 cached'}
              </p>
            </div>
          </div>

          {storageStatus.firestoreQuotaExceeded && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-900 leading-relaxed space-y-1">
              <p className="font-bold">Firestore daily free-tier quota exceeded (HTTP 429)</p>
              <p>
                Audio fallback reads and writes are temporarily paused until quota resets at midnight Pacific.
                {storageStatus.firestoreUpgradeUrl && (
                  <>
                    {' '}
                    <a
                      href={storageStatus.firestoreUpgradeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline text-rose-800 hover:text-rose-950"
                    >
                      Open Firestore database upgrade options
                    </a>
                    .
                  </>
                )}
              </p>
            </div>
          )}

          {!storageStatus.unlimitedConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed space-y-1.5">
              <p>
                <strong>To enable true unlimited persistent audio storage:</strong> Activate{' '}
                <strong>Storage</strong> in Firebase Console for bucket{' '}
                <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">
                  {storageStatus.firebaseStorageBucket || 'your project bucket'}
                </code>{' '}
                (and deploy the updated <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">storage.rules</code>{' '}
                which now allows <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">/uploads/*</code>),{' '}
                <em>or</em> configure <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">S3_ENDPOINT</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">S3_BUCKET</code>,{' '}
                <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">S3_ACCESS_KEY_ID</code>, and{' '}
                <code className="px-1 py-0.5 rounded bg-amber-100 font-mono text-[10px]">S3_SECRET_ACCESS_KEY</code>{' '}
                in <strong>Settings &rarr; Secrets</strong> (Cloudflare R2 / S3 / Backblaze B2). Zedvevo automatically promotes uploads to it with no code changes.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Settings Form */}
      {config && (
        <form onSubmit={handleSave} className="ios-card p-5 space-y-5">
          <h4 className="font-bold text-sm text-[#071B3A]">Download Permissions &amp; Encoding Defaults</h4>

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
                      ? 'bg-[#EDF3FC] border-[#236BCE]/45 text-[#071B3A]'
                      : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82]'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 shrink-0 text-[#236BCE]" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className={`text-[10px] font-extrabold shrink-0 ${checked ? 'text-[#236BCE]' : 'text-[#5A6B82]'}`}>
                    {checked ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#071B3A] block">Default Audio Bitrate</span>
              <select
                value={config.defaultAudioBitrateKbps}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    defaultAudioBitrateKbps: Number(e.target.value) as 128 | 192 | 320,
                  })
                }
                className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
              >
                <option value={128}>128 kbps (Compact)</option>
                <option value={192}>192 kbps (High)</option>
                <option value={320}>320 kbps (Studio)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#071B3A] block">FFmpeg Video Preset</span>
              <select
                value={config.defaultVideoPreset}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    defaultVideoPreset: e.target.value as 'veryfast' | 'fast' | 'medium',
                  })
                }
                className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
              >
                <option value="veryfast">Very Fast (Low CPU)</option>
                <option value="fast">Fast (Balanced)</option>
                <option value="medium">Medium (Best Size)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#071B3A] block">Max Source Size (MB)</span>
              <input
                type="number"
                min={10}
                max={1024}
                value={config.maxFileSizeMb}
                onChange={(e) => setConfig({ ...config, maxFileSizeMb: Number(e.target.value) || 250 })}
                className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A] tabular-nums"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[#071B3A] block">Daily User Limit</span>
              <input
                type="number"
                min={1}
                max={500}
                value={config.dailyUserLimit}
                onChange={(e) => setConfig({ ...config, dailyUserLimit: Number(e.target.value) || 30 })}
                className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A] tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E9F3]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleCleanup(false)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-xs font-bold text-[#071B3A] inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clean Expired Temp Files
              </button>
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleCleanup(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-rose-800 inline-flex items-center gap-1.5"
              >
                <HardDrive className="w-3.5 h-3.5" /> Purge All Temp Cache
              </button>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2"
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
          <h4 className="font-bold text-sm text-[#071B3A]">Recent Conversion Jobs ({statsData.jobs.length})</h4>
          {statsData.jobs.length === 0 ? (
            <p className="text-xs text-[#5A6B82]">No conversion jobs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E9F3] text-[#5A6B82]">
                    <th className="py-2 pr-3 font-bold">Title</th>
                    <th className="py-2 pr-3 font-bold">Format</th>
                    <th className="py-2 pr-3 font-bold">Size</th>
                    <th className="py-2 pr-3 font-bold">Status</th>
                    <th className="py-2 pr-3 font-bold">Created</th>
                    <th className="py-2 font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F4FA]">
                  {statsData.jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 pr-3 font-semibold text-[#071B3A] max-w-[220px] truncate">
                        {job.title}
                        <span className="block text-[10px] text-[#5A6B82] truncate">{job.artistName}</span>
                      </td>
                      <td className="py-2.5 pr-3 uppercase font-bold text-[#236BCE]">
                        {job.qualityLabel || job.format}
                        {job.jingleMixed && (
                          <span className="block text-[10px] font-semibold text-emerald-700 normal-case">
                            Jingle mixed
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-[#5A6B82]">
                        {formatBytes(job.outputSizeBytes)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`text-[11px] font-bold capitalize ${
                            job.status === 'completed'
                              ? 'text-emerald-700'
                              : job.status === 'failed'
                                ? 'text-rose-700'
                                : 'text-[#236BCE]'
                          }`}
                        >
                          {job.status} {job.status === 'processing' ? `(${job.progress}%)` : ''}
                        </span>
                        {job.errorMessage && (
                          <span className="block text-[10px] text-rose-600 max-w-[200px] truncate">
                            {job.errorMessage}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[#5A6B82] tabular-nums whitespace-nowrap">
                        {new Date(job.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5">
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            disabled={retryingId === job.id}
                            onClick={() => void handleRetryJob(job.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#EDF3FC] hover:bg-[#DCEAFE] text-[#071B3A] font-bold text-[11px] inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> Retry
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
          <h4 className="font-bold text-sm text-[#071B3A]">
            Download &amp; Adsterra Pop-under Logs ({statsData.events?.length || 0})
          </h4>
          {!statsData.events || statsData.events.length === 0 ? (
            <p className="text-xs text-[#5A6B82]">
              No download or pop-under events logged yet. Pop-under attempts fire strictly on the final Download button click.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E9F3] text-[#5A6B82]">
                    <th className="py-2 pr-3 font-bold">Event</th>
                    <th className="py-2 pr-3 font-bold">Media</th>
                    <th className="py-2 pr-3 font-bold">Detail</th>
                    <th className="py-2 font-bold">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F4FA]">
                  {statsData.events.slice(0, 40).map((evt) => {
                    const isAd = evt.eventType.startsWith('popunder_');
                    const isBad = evt.eventType === 'download_failed' || evt.eventType === 'popunder_blocked';
                    return (
                      <tr key={evt.id}>
                        <td className="py-2 pr-3 font-bold whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] ${
                              isBad
                                ? 'bg-amber-50 text-amber-800'
                                : isAd
                                  ? 'bg-[#EDF3FC] text-[#236BCE]'
                                  : evt.eventType === 'download_completed'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-[#F5F7FA] text-[#071B3A]'
                            }`}
                          >
                            {evt.eventType.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-[#071B3A] font-medium max-w-[180px] truncate">
                          {evt.mediaTitle || evt.mediaId || '—'}
                        </td>
                        <td className="py-2 pr-3 text-[#5A6B82] max-w-[260px] truncate">
                          {evt.detail || evt.format || '—'}
                        </td>
                        <td className="py-2 text-[#5A6B82] tabular-nums whitespace-nowrap">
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
