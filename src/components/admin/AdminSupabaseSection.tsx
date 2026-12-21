import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  RefreshCw,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Loader2,
  Radio,
  HardDrive,
  KeyRound,
  Trash2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { SUPABASE_TABLES, type SupabaseTableName } from '../../lib/supabase';
import {
  clearSupabaseWriteKey,
  fetchSupabaseAdminStatus,
  pushCollectionsToSupabase,
  saveSupabaseWriteKey,
  type SupabaseAdminStatusResponse,
  type SupabasePushTableResult,
} from '../../services/supabaseSyncService';

const TABLE_LABELS: Record<SupabaseTableName, string> = {
  music_tracks: 'Music Tracks',
  videos: 'Videos',
  public_profiles: 'Public Profiles',
  artist_profiles: 'Artist Profiles',
  albums: 'Albums',
  playlists: 'Playlists',
  podcasts: 'Podcasts',
  podcast_episodes: 'Podcast Episodes',
  weekly_top_songs: 'Weekly Top Songs',
  advertisements: 'Advertisements',
  advertising_campaigns: 'Ad Campaigns',
  feed_posts: 'Feed Posts',
  hero_banners: 'Hero Banners',
  awards_campaigns: 'Awards Campaigns',
  award_categories: 'Award Categories',
  award_nominees: 'Award Nominees',
  app_settings: 'App Settings',
};

const REALTIME_SQL_SNIPPET = `-- Run once in Supabase SQL Editor to enable Realtime across all 17 Zedvevo tables
-- and create a public Storage bucket for uploaded music/images.
do $$
declare
  t text;
  tables text[] := array[
    'public_profiles','artist_profiles','music_tracks','albums','playlists',
    'podcasts','podcast_episodes','weekly_top_songs','advertisements',
    'advertising_campaigns','videos','feed_posts','hero_banners',
    'awards_campaigns','award_categories','award_nominees','app_settings'
  ];
begin
  foreach t in array tables loop
    begin
      execute format('alter publication supabase_realtime add table public.%I;', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

insert into storage.buckets (id, name, public)
values ('zedvevo-media', 'zedvevo-media', true)
on conflict (id) do nothing;`;

interface AdminSupabaseSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback?: string) => void;
}

export const AdminSupabaseSection: React.FC<AdminSupabaseSectionProps> = ({
  onSuccess,
  onError,
}) => {
  const { supabaseRealtimeStatus, buildSupabaseSnapshot } = useZedvevo();
  const [status, setStatus] = useState<SupabaseAdminStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pushing, setPushing] = useState(false);
  const [pushResults, setPushResults] = useState<SupabasePushTableResult[] | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [err, setErr] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState('');

  const snapshot = useMemo(() => buildSupabaseSnapshot(), [buildSupabaseSnapshot]);
  const totalLocalRows = useMemo(
    () =>
      SUPABASE_TABLES.reduce(
        (sum, table) => sum + (Array.isArray(snapshot[table]) ? snapshot[table]!.length : 0),
        0
      ),
    [snapshot]
  );

  const loadStatus = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await fetchSupabaseAdminStatus();
      setStatus(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to check Supabase status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handlePushAll = async () => {
    setPushing(true);
    setErr('');
    setPushResults(null);
    try {
      const freshSnapshot = buildSupabaseSnapshot();
      const res = await pushCollectionsToSupabase(freshSnapshot);
      setPushResults(res.results);
      if (res.ok) {
        onSuccess(`Pushed ${res.totalPushed} record(s) to Supabase across all connected tables.`);
      } else {
        setErr(
          res.error ||
            'Some tables could not be pushed. Verify SUPABASE_SECRET_KEY is configured in Settings -> Secrets.'
        );
        onError(res.error || 'Supabase push encountered an issue.', 'Supabase push failed.');
      }
      await loadStatus();
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to push data to Supabase.';
      setErr(message);
      onError(e, message);
    } finally {
      setPushing(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(REALTIME_SQL_SNIPPET);
      setCopiedSql(true);
      onSuccess('Copied Realtime & Storage SQL snippet.');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setErr('Unable to copy automatically. Select and copy the SQL snippet manually.');
    }
  };

  const handleSaveSecretKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = secretKeyInput.trim();
    if (!trimmed) {
      setErr('Paste your Supabase Secret Key (starts with sb_secret_ or legacy service_role JWT).');
      return;
    }
    setSavingKey(true);
    setErr('');
    setKeyFeedback('');
    try {
      const result = await saveSupabaseWriteKey(trimmed, status?.url);
      setStatus(result.status);
      setSecretKeyInput('');
      setShowKeyInput(false);
      const msg = result.message || 'Supabase write key verified, encrypted, and saved on the server.';
      setKeyFeedback(msg);
      onSuccess(msg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to verify and save Supabase write key.';
      setErr(msg);
      onError(e, msg);
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearSecretKey = async () => {
    setClearingKey(true);
    setErr('');
    setKeyFeedback('');
    try {
      const next = await clearSupabaseWriteKey();
      setStatus(next);
      onSuccess('Cleared saved encrypted Supabase write key.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to clear saved Supabase write key.';
      setErr(msg);
      onError(e, msg);
    } finally {
      setClearingKey(false);
    }
  };

  const resultsByTable = useMemo(() => {
    const map = new Map<SupabaseTableName, SupabasePushTableResult>();
    if (pushResults) {
      for (const r of pushResults) map.set(r.table, r);
    }
    return map;
  }, [pushResults]);

  const rtLive = supabaseRealtimeStatus === 'SUBSCRIBED';

  return (
    <div className="space-y-5">
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-lg text-[#071B3A] flex flex-wrap items-center gap-2">
              <Database className="w-5 h-5 text-[#1A73E8]" />
              Supabase Real-Time Sync & Primary Database
              {status && status.totalRows > 0 && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Active ({status.totalRows} live rows)
                </span>
              )}
            </h3>
            <p className="text-xs text-[#5A6B82]">
              Primary fast catalog loader with live WebSocket updates and automatic background sync for admin edits, songs, videos, awards, and settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading || pushing}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE6F2] text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-1.5 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Refresh Counts
            </button>
            <button
              type="button"
              onClick={() => void handlePushAll()}
              disabled={pushing || loading}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1A73E8] hover:bg-[#1557B0] text-white shadow-sm flex items-center gap-1.5 disabled:opacity-50"
            >
              {pushing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
              {pushing ? 'Pushing...' : `Push All Data (${totalLocalRows})`}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82]">Project Endpoint</p>
            <p className="text-xs font-extrabold text-[#071B3A] truncate" title={status?.url || ''}>
              {status?.url ? status.url.replace(/^https?:\/\//, '') : 'Loading...'}
            </p>
            <p className="text-[10px] text-emerald-700 font-semibold">
              {status?.configured ? 'Connected (publishable key)' : 'Pending check'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82] flex items-center gap-1">
              <Radio className="w-3 h-3" /> Real-Time Channel
            </p>
            <p className={`text-xs font-extrabold ${rtLive ? 'text-emerald-700' : 'text-amber-700'}`}>
              {rtLive ? 'LIVE (SUBSCRIBED)' : supabaseRealtimeStatus}
            </p>
            <p className="text-[10px] text-[#5A6B82]">17 tables subscribed via postgres_changes</p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82]">Server Write Key</p>
            <p
              className={`text-xs font-extrabold ${
                status?.writeKeyValid
                  ? 'text-emerald-700'
                  : status?.writeConfigured
                    ? 'text-amber-700'
                    : 'text-rose-700'
              }`}
            >
              {status
                ? status.writeKeyValid
                  ? 'Verified & Ready'
                  : status.writeConfigured
                    ? `Invalid (${status.writeKeyKind || 'unknown'})`
                    : 'Not Configured'
                : 'Checking...'}
            </p>
            <p className="text-[10px] text-[#5A6B82] truncate" title={status?.writeKeyMessage || ''}>
              {status?.writeKeyMessage || 'Reads SUPABASE_SECRET_KEY on server'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82] flex items-center gap-1">
              <HardDrive className="w-3 h-3" /> Storage Buckets
            </p>
            <p className="text-xs font-extrabold text-[#071B3A]">
              {status ? (status.storageBuckets.length > 0 ? status.storageBuckets.join(', ') : 'None created yet') : '...'}
            </p>
            <p className="text-[10px] text-[#5A6B82]">
              Total rows in Supabase: {status ? status.totalRows : '...'}
            </p>
          </div>
        </div>

        {status && !status.writeKeyValid && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              {status.writeConfigured
                ? 'SUPABASE_SECRET_KEY needs attention before pushing data'
                : 'Server write key required to push data past Row-Level Security'}
            </p>
            <p className="leading-relaxed">
              {status.writeKeyMessage || (
                <>
                  Add <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono text-[11px]">SUPABASE_SECRET_KEY</code>{' '}
                  (from Supabase Dashboard → Project Settings → API Keys → Secret keys) to your server Secrets, then
                  click <strong>Push All Data</strong> above.
                </>
              )}
            </p>
          </div>
        )}

        {err && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="break-words">{err}</span>
          </div>
        )}

        {keyFeedback && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="break-words">{keyFeedback}</span>
          </div>
        )}

        <form
          onSubmit={(e) => void handleSaveSecretKey(e)}
          className="p-4 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#1A73E8]" />
                Provision Server Write Key (SUPABASE_SECRET_KEY)
              </p>
              <p className="text-[11px] text-[#5A6B82] mt-0.5">
                Paste your <code className="font-mono text-[10px] bg-white px-1 py-0.5 rounded border border-[#DCE6F2]">sb_secret_...</code>{' '}
                (or legacy <code className="font-mono text-[10px] bg-white px-1 py-0.5 rounded border border-[#DCE6F2]">service_role</code> JWT)
                from Supabase Dashboard → Project Settings → API Keys. Verified live and encrypted with AES-256-GCM on the server.
              </p>
            </div>
            {status?.hasSavedOverride && (
              <button
                type="button"
                onClick={() => void handleClearSecretKey()}
                disabled={clearingKey || savingKey}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-rose-700 border border-rose-200 bg-white hover:bg-rose-50 flex items-center gap-1 disabled:opacity-50"
              >
                {clearingKey ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                Clear Saved Key
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                type={showKeyInput ? 'text' : 'password'}
                value={secretKeyInput}
                onChange={(e) => setSecretKeyInput(e.target.value)}
                placeholder={
                  status?.writeKeyValid && status.maskedWriteKey
                    ? `Active key ${status.maskedWriteKey} (${status.secretSource === 'encrypted_store' ? 'encrypted store' : 'env'}) — paste to replace`
                    : 'Paste sb_secret_... or service_role JWT'
                }
                autoComplete="off"
                spellCheck={false}
                className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-white border border-[#DCE6F2] text-xs font-mono text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30"
              />
              <button
                type="button"
                onClick={() => setShowKeyInput((prev) => !prev)}
                aria-label={showKeyInput ? 'Hide secret key' : 'Show secret key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A6B82] hover:text-[#071B3A]"
              >
                {showKeyInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={savingKey || !secretKeyInput.trim()}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#071B3A] hover:bg-[#102D52] text-white flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              {savingKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              {savingKey ? 'Verifying...' : 'Verify & Save Key'}
            </button>
          </div>
          {status?.writeKeyValid && (
            <p className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Active write key {status.maskedWriteKey || ''} verified via{' '}
              {status.secretSource === 'encrypted_store' ? 'encrypted server store' : 'environment secret'} — ready to push all data.
            </p>
          )}
        </form>
      </div>

      <div className="ios-card p-6 space-y-3">
        <h4 className="font-bold text-sm text-[#071B3A]">Connected Supabase Tables (17)</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {SUPABASE_TABLES.map((table) => {
            const localCount = Array.isArray(snapshot[table]) ? snapshot[table]!.length : 0;
            const remoteCount = status?.tableCounts?.[table] ?? 0;
            const pushRes = resultsByTable.get(table);
            return (
              <div
                key={table}
                className="p-3 rounded-xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#071B3A] truncate">{TABLE_LABELS[table]}</p>
                    <p className="text-[10px] font-mono text-[#5A6B82] truncate">{table}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-extrabold text-[#071B3A] tabular-nums">
                      {remoteCount} <span className="text-[10px] font-medium text-[#5A6B82]">/ {localCount} local</span>
                    </p>
                    {pushRes && (
                      <p
                        className={`text-[10px] font-bold flex items-center justify-end gap-1 ${
                          pushRes.error ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {pushRes.error ? (
                          <>Error</>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> +{pushRes.pushed}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                {pushRes?.error && (
                  <p className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1 leading-snug break-words">
                    {pushRes.error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="ios-card p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-sm text-[#071B3A]">Enable Realtime & Media Bucket SQL</h4>
            <p className="text-xs text-[#5A6B82]">
              Paste once into Supabase Dashboard → SQL Editor to activate live replication and the public{' '}
              <code className="font-mono text-[11px]">zedvevo-media</code> bucket.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopySql()}
            className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[#DCE6F2] text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-1.5"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? 'Copied' : 'Copy SQL'}
          </button>
        </div>
        <pre className="p-3.5 rounded-2xl bg-[#071B3A] text-[#DBEAFE] text-[11px] font-mono overflow-x-auto leading-relaxed">
          {REALTIME_SQL_SNIPPET}
        </pre>
      </div>
    </div>
  );
};
