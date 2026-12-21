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
  LogIn,
  LogOut,
  ImagePlus,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import {
  fetchSupabaseTableCounts,
  getSupabaseAuthSessionUser,
  getSupabaseConfig,
  supabaseDirectResetPassword,
  supabaseDirectSignIn,
  supabaseDirectSignOut,
  supabaseDirectSignUp,
  SUPABASE_TABLES,
  type SupabaseTableName,
} from '../../lib/supabase';
import {
  clearSupabaseWriteKey,
  fetchSupabaseAdminStatus,
  migrateLocalMediaToSupabase,
  pushCollectionsToSupabase,
  saveSupabaseWriteKey,
  syncAdminSupabaseAuthAccount,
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

const REALTIME_SQL_SNIPPET = `-- Run once in Supabase SQL Editor:
-- 1) Enable Realtime on all 17 tables
-- 2) Create public zedvevo-media Storage bucket
-- 3) Enable direct admin & owner writes via Supabase Auth (no Vercel secret key needed!)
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
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "zedvevo_public_read" on public.%I;', t);
    execute format('create policy "zedvevo_public_read" on public.%I for select using (true);', t);
    execute format('drop policy if exists "zedvevo_admin_all" on public.%I;', t);
    execute format(
      'create policy "zedvevo_admin_all" on public.%I for all to authenticated using (lower(auth.jwt() ->> ''email'') in (''songiezkuchalo@gmail.com'',''topkuchalo@gmail.com'',''aluyetaxizambia@gmail.com'',''bantuplayservice@gmail.com'',''zedvevopro@gmail.com'')) with check (lower(auth.jwt() ->> ''email'') in (''songiezkuchalo@gmail.com'',''topkuchalo@gmail.com'',''aluyetaxizambia@gmail.com'',''bantuplayservice@gmail.com'',''zedvevopro@gmail.com''));',
      t
    );
  end loop;
end $$;

insert into storage.buckets (id, name, public)
values ('zedvevo-media', 'zedvevo-media', true)
on conflict (id) do nothing;

drop policy if exists "zedvevo_media_public_read" on storage.objects;
create policy "zedvevo_media_public_read" on storage.objects
  for select using (bucket_id = 'zedvevo-media');

drop policy if exists "zedvevo_media_admin_write" on storage.objects;
create policy "zedvevo_media_admin_write" on storage.objects
  for all to authenticated
  using (bucket_id = 'zedvevo-media' and lower(auth.jwt() ->> 'email') in ('songiezkuchalo@gmail.com','topkuchalo@gmail.com','aluyetaxizambia@gmail.com','bantuplayservice@gmail.com','zedvevopro@gmail.com'))
  with check (bucket_id = 'zedvevo-media' and lower(auth.jwt() ->> 'email') in ('songiezkuchalo@gmail.com','topkuchalo@gmail.com','aluyetaxizambia@gmail.com','bantuplayservice@gmail.com','zedvevopro@gmail.com'));

-- Server-only encrypted config store (Adsterra API, YouTube, Lipila, Meta, Jingles)
-- RLS enabled with ZERO public/authenticated policies: accessible only by server secret key
create table if not exists public.server_config (
  id text primary key,
  encrypted_payload text not null,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.server_config enable row level security;`;

interface AdminSupabaseSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback?: string) => void;
}

export const AdminSupabaseSection: React.FC<AdminSupabaseSectionProps> = ({
  onSuccess,
  onError,
}) => {
  const { supabaseRealtimeStatus, buildSupabaseSnapshot, firebaseUser } = useZedvevo();
  const publicCfg = useMemo(() => getSupabaseConfig(), []);

  const [status, setStatus] = useState<SupabaseAdminStatusResponse | null>(null);
  const [liveCounts, setLiveCounts] = useState<Record<SupabaseTableName, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [pushing, setPushing] = useState(false);
  const [migratingMedia, setMigratingMedia] = useState(false);
  const [pushResults, setPushResults] = useState<SupabasePushTableResult[] | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [err, setErr] = useState('');

  // Direct Supabase Auth state (enables writes on any host with zero Vercel secret needed)
  const [sbUser, setSbUser] = useState<{ id: string; email: string } | null>(null);
  const [sbEmail, setSbEmail] = useState(firebaseUser?.email || '');
  const [sbPassword, setSbPassword] = useState('');
  const [showSbPassword, setShowSbPassword] = useState(false);
  const [sbAuthBusy, setSbAuthBusy] = useState(false);
  const [sbAuthFeedback, setSbAuthFeedback] = useState('');

  // Optional server write key state (for servers where you wish to configure a server-side key)
  const [showAdvancedServerKey, setShowAdvancedServerKey] = useState(false);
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

  const effectiveCounts = liveCounts || status?.tableCounts || null;
  const effectiveTotalRows = useMemo(() => {
    if (effectiveCounts) {
      return SUPABASE_TABLES.reduce((sum, t) => sum + (effectiveCounts[t] ?? 0), 0);
    }
    return status?.totalRows ?? 0;
  }, [effectiveCounts, status?.totalRows]);

  const loadStatus = async () => {
    setLoading(true);
    setErr('');
    try {
      const [browserCounts, currentSbUser] = await Promise.all([
        fetchSupabaseTableCounts().catch(() => null),
        getSupabaseAuthSessionUser().catch(() => null),
      ]);
      if (browserCounts) setLiveCounts(browserCounts);
      setSbUser(currentSbUser);
      const data = await fetchSupabaseAdminStatus().catch(() => null);
      if (data) setStatus(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to refresh Supabase status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (!sbEmail && firebaseUser?.email) {
      setSbEmail(firebaseUser.email);
    }
  }, [firebaseUser?.email, sbEmail]);

  const handleSupabaseSignIn = async (mode: 'signin' | 'signup' | 'sync' | 'reset') => {
    const cleanEmail = sbEmail.trim().toLowerCase();
    if (mode === 'reset') {
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setErr('Enter your Supabase email address first to send a password reset link.');
        return;
      }
      setSbAuthBusy(true);
      setErr('');
      setSbAuthFeedback('');
      try {
        const res = await supabaseDirectResetPassword(cleanEmail);
        if (!res.ok) throw new Error(res.error || 'Could not send password reset email.');
        const msg = `Password reset email sent to ${cleanEmail}. Check your inbox or spam folder.`;
        setSbAuthFeedback(msg);
        onSuccess(msg);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not send password reset email.';
        setErr(msg);
        onError(e, msg);
      } finally {
        setSbAuthBusy(false);
      }
      return;
    }

    if (mode === 'sync') {
      if (!sbPassword || sbPassword.length < 8) {
        setErr('Enter a password with at least 8 characters to set up or sync your verified admin account in Supabase Auth.');
        return;
      }
      setSbAuthBusy(true);
      setErr('');
      setSbAuthFeedback('');
      try {
        const syncRes = await syncAdminSupabaseAuthAccount(sbPassword);
        if (!syncRes.ok || !syncRes.user?.email) {
          throw new Error(syncRes.error || 'Unable to sync administrator account to Supabase Auth.');
        }
        const loginRes = await supabaseDirectSignIn(syncRes.user.email, sbPassword);
        if (loginRes.ok && loginRes.user) {
          setSbUser(loginRes.user);
          setSbEmail(loginRes.user.email);
          setSbPassword('');
          const msg = `Supabase Auth account ${syncRes.action === 'created' ? 'created' : 'synced'} and signed in as ${loginRes.user.email}!`;
          setSbAuthFeedback(msg);
          onSuccess(msg);
        } else {
          setSbEmail(syncRes.user.email);
          const msg = `Supabase Auth account ${syncRes.action === 'created' ? 'created' : 'updated'} for ${syncRes.user.email}. Now click Sign In.`;
          setSbAuthFeedback(msg);
          onSuccess(msg);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Unable to sync administrator account.';
        setErr(msg);
        onError(e, msg);
      } finally {
        setSbAuthBusy(false);
      }
      return;
    }

    if (!cleanEmail || !sbPassword) {
      setErr('Enter your email and password to connect Supabase Auth.');
      return;
    }
    setSbAuthBusy(true);
    setErr('');
    setSbAuthFeedback('');
    try {
      if (mode === 'signin') {
        const res = await supabaseDirectSignIn(cleanEmail, sbPassword);
        if (!res.ok || !res.user) {
          throw new Error(res.error || 'Unable to sign in to Supabase.');
        }
        setSbUser(res.user);
        setSbEmail(res.user.email);
        setSbPassword('');
        const msg = `Connected directly to Supabase as ${res.user.email}. All edits, uploads, and settings now sync live.`;
        setSbAuthFeedback(msg);
        onSuccess(msg);
      } else {
        const res = await supabaseDirectSignUp(cleanEmail, sbPassword);
        if (!res.ok) throw new Error(res.error || 'Unable to create Supabase account.');
        if (res.needsEmailConfirm) {
          const msg = 'Verification email sent. Confirm your email in your inbox, then click Sign In — or tap "Set Up / Sync Password" if available to confirm right away.';
          setSbAuthFeedback(msg);
          onSuccess(msg);
        } else if (res.user) {
          setSbUser(res.user);
          setSbPassword('');
          const msg = `Supabase account connected as ${res.user.email}.`;
          setSbAuthFeedback(msg);
          onSuccess(msg);
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Supabase sign-in failed.';
      setErr(msg);
      onError(e, msg);
    } finally {
      setSbAuthBusy(false);
    }
  };

  const handleSupabaseSignOut = async () => {
    await supabaseDirectSignOut();
    setSbUser(null);
    setSbAuthFeedback('Signed out of direct Supabase Auth session.');
  };

  const handlePushAll = async () => {
    setPushing(true);
    setErr('');
    setPushResults(null);
    try {
      const freshSnapshot = buildSupabaseSnapshot();
      const res = await pushCollectionsToSupabase(freshSnapshot);
      setPushResults(res.results);
      if (res.ok) {
        onSuccess(`Pushed ${res.totalPushed} record(s) to Supabase across connected tables.`);
      } else {
        setErr(
          res.error ||
            'Some tables could not be written. Sign into your Supabase account below (after running the SQL once) to push directly with no Vercel key needed.'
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

  const handleMigrateMedia = async () => {
    setMigratingMedia(true);
    setErr('');
    try {
      const res = await migrateLocalMediaToSupabase();
      const msg = `Synced media to Supabase Storage (${res.uploaded.length} uploaded, ${res.skipped.length} already live${res.errors.length ? `, ${res.errors.length} failed` : ''}).`;
      onSuccess(msg);
      setKeyFeedback(msg);
      await loadStatus();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not sync media to Supabase Storage.';
      setErr(msg);
      onError(e, msg);
    } finally {
      setMigratingMedia(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(REALTIME_SQL_SNIPPET);
      setCopiedSql(true);
      onSuccess('Copied Realtime, Media Bucket & Direct-Write RLS SQL.');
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
      const result = await saveSupabaseWriteKey(trimmed, status?.url || publicCfg.url);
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
  const writeReady = Boolean(sbUser || status?.writeKeyValid);

  return (
    <div className="space-y-5">
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-lg text-[#071B3A] flex flex-wrap items-center gap-2">
              <Database className="w-5 h-5 text-[#1A73E8]" />
              Supabase Connected (Primary Live Database)
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                {effectiveTotalRows} live rows
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                Auto-Sync ON · Real Data &amp; Media Only
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                Firebase Catalog Disconnected
              </span>
            </h3>
            <p className="text-xs text-[#5A6B82]">
              Real user-added content, hero banners, images, and files sync automatically to Supabase in real time. App-generated/computed rankings are never pushed.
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
              onClick={() => void handleMigrateMedia()}
              disabled={migratingMedia || loading}
              className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE6F2] text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-1.5 disabled:opacity-50"
            >
              {migratingMedia ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
              {migratingMedia ? 'Syncing Media...' : 'Sync Media to Storage'}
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
            <p className="text-xs font-extrabold text-[#071B3A] truncate" title={publicCfg.url}>
              {publicCfg.url ? publicCfg.url.replace(/^https?:\/\//, '') : 'Not configured'}
            </p>
            <p className="text-[10px] text-emerald-700 font-semibold">
              {publicCfg.configured ? 'Live direct connection' : 'Pending config'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82] flex items-center gap-1">
              <Radio className="w-3 h-3" /> Real-Time Channel
            </p>
            <p className={`text-xs font-extrabold ${rtLive ? 'text-emerald-700' : 'text-amber-700'}`}>
              {rtLive ? 'LIVE (SUBSCRIBED)' : supabaseRealtimeStatus}
            </p>
            <p className="text-[10px] text-[#5A6B82]">17 tables via postgres_changes</p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82]">Write Access</p>
            <p className={`text-xs font-extrabold ${writeReady ? 'text-emerald-700' : 'text-[#071B3A]'}`}>
              {sbUser
                ? 'Supabase Auth Connected'
                : status?.writeKeyValid
                  ? 'Server Write Ready'
                  : 'Sign In Below to Write'}
            </p>
            <p className="text-[10px] text-[#5A6B82] truncate">
              {sbUser ? sbUser.email : status?.writeKeyValid ? 'Server key verified' : 'No Vercel setup required'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F5F7FA] border border-[#E2E9F3] space-y-1">
            <p className="text-[10px] font-bold uppercase text-[#5A6B82] flex items-center gap-1">
              <HardDrive className="w-3 h-3" /> Media Storage
            </p>
            <p className="text-xs font-extrabold text-[#071B3A]">
              {status?.storageBuckets?.length ? status.storageBuckets.join(', ') : 'zedvevo-media'}
            </p>
            <p className="text-[10px] text-[#5A6B82]">
              Total rows in Supabase: {effectiveTotalRows}
            </p>
          </div>
        </div>

        {err && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="break-words">{err}</span>
          </div>
        )}

        {(sbAuthFeedback || keyFeedback) && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="break-words">{sbAuthFeedback || keyFeedback}</span>
          </div>
        )}

        {status?.publicPrefixedSecretWarning && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span className="break-words">
              Security warning: A Supabase secret key was detected under a public client prefix (<code className="font-mono">VITE_</code> or <code className="font-mono">NEXT_PUBLIC_</code>). The server ignores it for safety. Rename it to <code className="font-mono">SUPABASE_SECRET_KEY</code> (no public prefix) in Vercel, rotate the exposed key in Supabase, and click Redeploy.
            </span>
          </div>
        )}

        {!writeReady && status && (
          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2 text-xs text-[#071B3A]">
            <p className="font-extrabold flex items-center gap-1.5 text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              Why saves are not persisting globally yet on this host
              {status.vercelEnv ? ` (${status.vercelEnv})` : ''}
            </p>
            <p className="text-[11px] text-[#43556D] leading-relaxed">
              This deployment does not currently have a verified server write key loaded
              {status.matchingEnvKeyNames && status.matchingEnvKeyNames.length > 0 ? (
                <>
                  . Detected Supabase variable names on this host:{' '}
                  <span className="font-mono font-bold text-[#071B3A]">
                    {status.matchingEnvKeyNames.join(', ')}
                  </span>
                  {status.writeKeyKind === 'publishable_key' || status.writeKeyKind === 'anon_jwt'
                    ? ' (the key set is publishable/anon, which cannot write past RLS).'
                    : '.'}
                </>
              ) : (
                '. No SUPABASE* environment variables were found in this running deployment.'
              )}
            </p>
            <ul className="list-disc pl-5 text-[11px] text-[#43556D] space-y-1">
              <li>
                <strong>Permanent fix for all users:</strong> In Vercel → Settings → Environment Variables, set{' '}
                <code className="font-mono font-bold">SUPABASE_SECRET_KEY</code> to your <code className="font-mono">sb_secret_...</code> key (not <code className="font-mono">sb_publishable_</code>), check <strong>Production</strong>, then open <strong>Deployments → Redeploy</strong>.
              </li>
              <li>
                <strong>Immediate admin writes (no Vercel needed):</strong> Run the One-Time SQL below in Supabase SQL Editor, then sign in right below with your Supabase email &amp; password.
              </li>
            </ul>
          </div>
        )}

        {/* Primary zero-Vercel-setup direct Supabase Auth panel */}
        <div className="p-4 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                <LogIn className="w-4 h-4 text-[#1A73E8]" />
                Connect Supabase Account (No Vercel Access Needed)
              </p>
              <p className="text-[11px] text-[#5A6B82] mt-0.5">
                Sign in with your Supabase Auth email &amp; password so edits, uploads, and deletes write straight from your browser via Row-Level Security on every host including <strong>zedvevo.xyz</strong>.
              </p>
            </div>
            {sbUser && (
              <button
                type="button"
                onClick={() => void handleSupabaseSignOut()}
                className="px-3 py-1.5 rounded-xl text-[11px] font-bold border border-[#DCE6F2] bg-white text-[#071B3A] hover:bg-slate-50 flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>

          {status?.writeKeyValid && !sbUser && (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Server write access is already active on this host — you can edit settings &amp; push data right now. Optionally click <strong>Set Up / Sync Password</strong> below to enable direct browser login for <strong>{firebaseUser?.email}</strong> on every host including <strong>zedvevo.xyz</strong>.
              </span>
            </div>
          )}

          {sbUser ? (
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              Connected directly to Supabase as <span className="font-mono">{sbUser.email}</span>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSupabaseSignIn('signin');
              }}
              className="space-y-2.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="email"
                  value={sbEmail}
                  onChange={(e) => setSbEmail(e.target.value)}
                  placeholder="Admin email (e.g. songiezkuchalo@gmail.com)"
                  autoComplete="email"
                  className="px-3 py-2.5 rounded-xl bg-white border border-[#DCE6F2] text-xs text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30"
                />
                <div className="relative">
                  <input
                    type={showSbPassword ? 'text' : 'password'}
                    value={sbPassword}
                    onChange={(e) => setSbPassword(e.target.value)}
                    placeholder="Supabase password (8+ chars to sync/set up)"
                    autoComplete="current-password"
                    className="w-full pr-10 px-3 py-2.5 rounded-xl bg-white border border-[#DCE6F2] text-xs text-[#071B3A] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSbPassword((prev) => !prev)}
                    aria-label={showSbPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A6B82] hover:text-[#071B3A]"
                  >
                    {showSbPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={sbAuthBusy}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1A73E8] hover:bg-[#1557B0] text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {sbAuthBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                  Sign In
                </button>
                {status?.writeKeyValid && (
                  <button
                    type="button"
                    disabled={sbAuthBusy}
                    onClick={() => void handleSupabaseSignIn('sync')}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Set Up / Sync Password
                  </button>
                )}
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleSupabaseSignIn('signup')}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE6F2] bg-white text-[#071B3A] hover:bg-slate-50 disabled:opacity-50"
                >
                  Create
                </button>
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleSupabaseSignIn('reset')}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE6F2] bg-white text-[#236BCE] hover:bg-slate-50 disabled:opacity-50"
                >
                  Reset Password
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Optional collapsed server write key panel for users who want to manage it here */}
        <div className="border-t border-[#E2E9F3] pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedServerKey((prev) => !prev)}
            className="text-[11px] font-bold text-[#5A6B82] hover:text-[#071B3A] flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {showAdvancedServerKey ? 'Hide' : 'Show'} Optional Server Write Key (Advanced)
          </button>
          {showAdvancedServerKey && (
            <form
              onSubmit={(e) => void handleSaveSecretKey(e)}
              className="mt-3 p-4 rounded-2xl bg-[#F5F7FA] border border-[#DCE6F2] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-[#5A6B82]">
                  Encrypted with AES-256-GCM on this server. Only needed for background server-side uploads/migrations — not required for browsing or direct Supabase Auth writes.
                </p>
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
                        ? `Active key ${status.maskedWriteKey} — paste to replace`
                        : 'Paste sb_secret_... or service_role JWT'
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-white border border-[#DCE6F2] text-xs font-mono text-[#071B3A]"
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
            </form>
          )}
        </div>
      </div>

      <div className="ios-card p-6 space-y-3">
        <h4 className="font-bold text-sm text-[#071B3A]">Connected Supabase Tables (17)</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {SUPABASE_TABLES.map((table) => {
            const localCount = Array.isArray(snapshot[table]) ? snapshot[table]!.length : 0;
            const remoteCount = effectiveCounts?.[table] ?? 0;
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
            <h4 className="font-bold text-sm text-[#071B3A]">One-Time SQL Setup (Realtime, Media Bucket &amp; RLS)</h4>
            <p className="text-xs text-[#5A6B82]">
              Run once in Supabase Dashboard → SQL Editor to enable live WebSocket updates, create the public{' '}
              <code className="font-mono text-[11px]">zedvevo-media</code> bucket, and allow direct admin writes without any Vercel secret key.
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
