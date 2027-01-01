import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  RefreshCw,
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
  saveSupabaseWriteKey,
  syncAdminSupabaseAuthAccount,
  type SupabaseAdminStatusResponse,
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

-- Allow signed-in listeners, artists, creators, labels, and influencers (including Google OAuth accounts)
-- to create and update their own profile rows while blocking self-assignment of admin.
drop policy if exists "zedvevo_public_profiles_owner_insert" on public.public_profiles;
create policy "zedvevo_public_profiles_owner_insert"
  on public.public_profiles for insert to authenticated
  with check (
    auth.uid()::text = id
    and lower(coalesce(role, 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
    and lower(coalesce(payload ->> 'role', 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
  );

drop policy if exists "zedvevo_public_profiles_owner_update" on public.public_profiles;
create policy "zedvevo_public_profiles_owner_update"
  on public.public_profiles for update to authenticated
  using (auth.uid()::text = id)
  with check (
    auth.uid()::text = id
    and lower(coalesce(role, 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
    and lower(coalesce(payload ->> 'role', 'listener')) in ('listener', 'artist', 'creator', 'label', 'influencer')
  );

drop policy if exists "zedvevo_artist_profiles_owner_insert" on public.artist_profiles;
create policy "zedvevo_artist_profiles_owner_insert"
  on public.artist_profiles for insert to authenticated
  with check (auth.uid()::text = id);

drop policy if exists "zedvevo_artist_profiles_owner_update" on public.artist_profiles;
create policy "zedvevo_artist_profiles_owner_update"
  on public.artist_profiles for update to authenticated
  using (auth.uid()::text = id)
  with check (auth.uid()::text = id);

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
alter table public.server_config enable row level security;

-- All Zedvevo payment tables (tracks uploads, albums, RouteNote, memberships, contributions & award votes)
create table if not exists public.lipila_transactions (
  id text primary key,
  payment_reference text unique not null,
  provider_transaction_id text,
  user_id text,
  user_email text,
  upload_id text,
  upload_type text,
  title text,
  amount numeric(12,2) default 0,
  currency text default 'ZMW',
  payment_method text,
  phone_number text,
  status text not null default 'pending',
  workflow_status text not null default 'PENDING_PAYMENT',
  failure_reason text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.artist_memberships (
  user_id text primary key,
  email text,
  display_name text,
  plan_id text not null default 'artist_1y_250',
  status text not null default 'active',
  amount_paid_zmw numeric(12,2) not null default 0,
  currency text not null default 'ZMW',
  payment_reference text,
  provider_transaction_id text,
  free_uploads_enabled boolean not null default true,
  free_promotion_enabled boolean not null default true,
  free_artworks_total integer not null default 3,
  free_artworks_used integer not null default 0,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.membership_transactions (
  id uuid primary key default gen_random_uuid(),
  payment_reference text unique not null,
  user_id text not null,
  user_email text,
  display_name text,
  amount numeric(12,2) not null default 250,
  currency text not null default 'ZMW',
  payment_method text not null default 'Mobile Money',
  phone_number text,
  status text not null default 'pending',
  provider_transaction_id text,
  failure_reason text,
  status_message text,
  verified_at timestamptz,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.contribution_transactions (
  id uuid primary key default gen_random_uuid(),
  payment_reference text unique not null,
  user_id text,
  supporter_name text not null default 'Supporter',
  supporter_email text,
  message text,
  country_code text not null default 'ZM',
  country_name text not null default 'Zambia',
  currency text not null default 'ZMW',
  local_amount numeric(12,2) not null default 0,
  amount_zmw numeric(12,2) not null default 0,
  payment_method text not null default 'Mobile Money',
  phone_number text,
  status text not null default 'pending',
  provider_transaction_id text,
  failure_reason text,
  status_message text,
  verified_at timestamptz,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.award_vote_transactions (
  id uuid primary key default gen_random_uuid(),
  payment_reference text unique not null,
  user_id text,
  user_email text,
  campaign_id text,
  category_id text,
  nominee_id text,
  vote_quantity integer not null default 1,
  amount numeric(12,2) not null default 0,
  currency text not null default 'ZMW',
  payment_method text not null default 'Mobile Money',
  phone_number text,
  status text not null default 'pending',
  fulfilled boolean not null default false,
  provider_transaction_id text,
  failure_reason text,
  verified_at timestamptz,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $$
declare
  pt text;
  ptables text[] := array[
    'lipila_transactions','routenote_access','routenote_transactions',
    'album_payment_transactions','artist_memberships','membership_transactions',
    'contribution_transactions','award_vote_transactions'
  ];
begin
  foreach pt in array ptables loop
    execute format('alter table public.%I enable row level security;', pt);
    execute format('drop policy if exists "zedvevo_%s_select_own" on public.%I;', pt, pt);
    execute format('create policy "zedvevo_%s_select_own" on public.%I for select to authenticated using (auth.uid()::text = user_id);', pt, pt);
    execute format('drop policy if exists "zedvevo_%s_admin_all" on public.%I;', pt, pt);
    execute format('create policy "zedvevo_%s_admin_all" on public.%I for all to authenticated using (lower(auth.jwt() ->> ''email'') in (''songiezkuchalo@gmail.com'',''topkuchalo@gmail.com'',''aluyetaxizambia@gmail.com'',''bantuplayservice@gmail.com'',''zedvevopro@gmail.com'')) with check (lower(auth.jwt() ->> ''email'') in (''songiezkuchalo@gmail.com'',''topkuchalo@gmail.com'',''aluyetaxizambia@gmail.com'',''bantuplayservice@gmail.com'',''zedvevopro@gmail.com''));', pt, pt);
    begin
      execute format('alter publication supabase_realtime add table public.%I;', pt);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;`;

interface AdminSupabaseSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback?: string) => void;
}

export const AdminSupabaseSection: React.FC<AdminSupabaseSectionProps> = ({
  onSuccess,
  onError,
}) => {
  const { supabaseRealtimeStatus, supabaseAutoSyncStatus, buildSupabaseSnapshot, firebaseUser } = useZedvevo();
  const publicCfg = useMemo(() => getSupabaseConfig(), []);

  const [status, setStatus] = useState<SupabaseAdminStatusResponse | null>(null);
  const [liveCounts, setLiveCounts] = useState<Record<SupabaseTableName, number> | null>(null);
  const [loading, setLoading] = useState(true);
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
  }, [supabaseAutoSyncStatus.lastSyncedAt]);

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

  const rtLive = supabaseRealtimeStatus === 'SUBSCRIBED';
  const writeReady = Boolean(sbUser || status?.writeKeyValid);

  return (
    <div className="space-y-5">
      <div className="ios-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-bold text-lg text-white flex flex-wrap items-center gap-2">
              <Database className="w-5 h-5 text-[#C8F900]" />
              Supabase Connected (Automatic Real-Time Sync)
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                {effectiveTotalRows} live rows
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#D946EF]/15 text-[#F0ABFC] border border-[#D946EF]/35">
                Automatic Push ON · Real Data &amp; Media Only
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-300 border border-white/15">
                Firebase Catalog Disconnected
              </span>
            </h3>
            <p className="text-xs text-zinc-400">
              Every track, artwork cover, banner, profile, and setting pushes automatically to Supabase in real time with no manual push button needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3.5 py-2 rounded-full text-xs font-bold border border-emerald-400/35 bg-emerald-500/15 text-emerald-200 flex items-center gap-1.5">
              {supabaseAutoSyncStatus.state === 'syncing' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C8F900]" />
                  <span>Auto-syncing changes...</span>
                </>
              ) : supabaseAutoSyncStatus.state === 'error' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Auto-retrying sync...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    Auto-Synced
                    {supabaseAutoSyncStatus.lastPushedCount > 0
                      ? ` (${supabaseAutoSyncStatus.lastPushedCount} updated)`
                      : ''}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              className="px-4 py-2 rounded-full text-xs font-bold border border-white/15 bg-white/10 text-white hover:bg-white/15 flex items-center gap-1.5 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Refresh Status
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 space-y-1">
            <p className="text-[10px] font-bold uppercase text-zinc-400">Project Endpoint</p>
            <p className="text-xs font-extrabold text-white truncate" title={publicCfg.url}>
              {publicCfg.url ? publicCfg.url.replace(/^https?:\/\//, '') : 'Not configured'}
            </p>
            <p className="text-[10px] text-emerald-400 font-semibold">
              {publicCfg.configured ? 'Live direct connection' : 'Pending config'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 space-y-1">
            <p className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
              <Radio className="w-3 h-3 text-[#C8F900]" /> Real-Time Channel
            </p>
            <p className={`text-xs font-extrabold ${rtLive ? 'text-emerald-400' : 'text-amber-400'}`}>
              {rtLive ? 'LIVE (SUBSCRIBED)' : supabaseRealtimeStatus}
            </p>
            <p className="text-[10px] text-zinc-400">17 tables via postgres_changes</p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 space-y-1">
            <p className="text-[10px] font-bold uppercase text-zinc-400">Write Access</p>
            <p className={`text-xs font-extrabold ${writeReady ? 'text-emerald-400' : 'text-white'}`}>
              {status?.manuallyDisconnected
                ? 'Manually Disconnected'
                : status?.writeKeyValid
                  ? 'Connected (Protected)'
                  : sbUser
                    ? 'Supabase Auth Connected'
                    : 'Sign In Below to Write'}
            </p>
            <p className="text-[10px] text-zinc-400 truncate">
              {status?.manuallyDisconnected
                ? 'Reconnect with key below'
                : status?.writeKeyValid
                  ? status.secretSource === 'env'
                    ? `Env var${status.detectedSecretEnvName ? ` (${status.detectedSecretEnvName})` : ''} · Manual disconnect only`
                    : 'Saved server key · Manual disconnect only'
                  : sbUser
                    ? sbUser.email
                    : 'No Vercel setup required'}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 space-y-1">
            <p className="text-[10px] font-bold uppercase text-zinc-400 flex items-center gap-1">
              <HardDrive className="w-3 h-3 text-[#C8F900]" /> Media Storage
            </p>
            <p className="text-xs font-extrabold text-white">
              {status?.storageBuckets?.length ? status.storageBuckets.join(', ') : 'zedvevo-media'}
            </p>
            <p className="text-[10px] text-zinc-400">
              Total rows in Supabase: {effectiveTotalRows}
            </p>
          </div>
        </div>

        {err && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200 font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="break-words">{err}</span>
          </div>
        )}

        {(sbAuthFeedback || keyFeedback) && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="break-words">{sbAuthFeedback || keyFeedback}</span>
          </div>
        )}

        {status?.publicPrefixedSecretWarning && (
          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200 font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="break-words">
              Security warning: A Supabase secret key was detected under a public client prefix (<code className="font-mono">VITE_</code> or <code className="font-mono">NEXT_PUBLIC_</code>). The server ignores it for safety. Rename it to <code className="font-mono">SUPABASE_SECRET_KEY</code> (no public prefix) in Vercel, rotate the exposed key in Supabase, and click Redeploy.
            </span>
          </div>
        )}

        {!writeReady && status && (
          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/35 space-y-2 text-xs text-amber-100">
            <p className="font-extrabold flex items-center gap-1.5 text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              Why saves are not persisting globally yet on this host
              {status.vercelEnv ? ` (${status.vercelEnv})` : ''}
            </p>
            <p className="text-[11px] text-amber-100/85 leading-relaxed">
              This deployment does not currently have a verified server write key loaded
              {status.matchingEnvKeyNames && status.matchingEnvKeyNames.length > 0 ? (
                <>
                  . Detected Supabase variable names on this host:{' '}
                  <span className="font-mono font-bold text-white">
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
            <ul className="list-disc pl-5 text-[11px] text-amber-100/85 space-y-1">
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
        <div className="p-4 rounded-2xl bg-[#0B0B12] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <LogIn className="w-4 h-4 text-[#C8F900]" />
                Connect Supabase Account (No Vercel Access Needed)
              </p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Sign in with your Supabase Auth email &amp; password so edits, uploads, and deletes write straight from your browser via Row-Level Security on every host including <strong className="text-zinc-200">zedvevo.xyz</strong>.
              </p>
            </div>
            {sbUser && (
              <button
                type="button"
                onClick={() => void handleSupabaseSignOut()}
                className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-white/15 bg-white/10 text-white hover:bg-white/15 flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>

          {status?.writeKeyValid && !sbUser && (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 rounded-xl px-3.5 py-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Server write access is already active on this host — you can edit settings &amp; push data right now. Optionally click <strong>Set Up / Sync Password</strong> below to enable direct browser login for <strong>{firebaseUser?.email}</strong> on every host including <strong>zedvevo.xyz</strong>.
              </span>
            </div>
          )}

          {sbUser ? (
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 rounded-xl px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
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
                  className="px-3 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
                <div className="relative">
                  <input
                    type={showSbPassword ? 'text' : 'password'}
                    value={sbPassword}
                    onChange={(e) => setSbPassword(e.target.value)}
                    placeholder="Supabase password (8+ chars to sync/set up)"
                    autoComplete="current-password"
                    className="w-full pr-10 px-3 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSbPassword((prev) => !prev)}
                    aria-label={showSbPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                  >
                    {showSbPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={sbAuthBusy}
                  className="px-4 py-2 rounded-full text-xs font-extrabold bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {sbAuthBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                  Sign In
                </button>
                {status?.writeKeyValid && (
                  <button
                    type="button"
                    disabled={sbAuthBusy}
                    onClick={() => void handleSupabaseSignIn('sync')}
                    className="px-4 py-2 rounded-full text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Set Up / Sync Password
                  </button>
                )}
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleSupabaseSignIn('signup')}
                  className="px-3.5 py-2 rounded-full text-xs font-bold border border-white/15 bg-white/10 text-white hover:bg-white/15 disabled:opacity-50"
                >
                  Create
                </button>
                <button
                  type="button"
                  disabled={sbAuthBusy}
                  onClick={() => void handleSupabaseSignIn('reset')}
                  className="px-3.5 py-2 rounded-full text-xs font-bold border border-white/15 bg-white/10 text-[#C8F900] hover:bg-white/15 disabled:opacity-50"
                >
                  Reset Password
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Optional collapsed server write key panel for users who want to manage it here */}
        <div className="border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={() => setShowAdvancedServerKey((prev) => !prev)}
            className="text-[11px] font-bold text-zinc-400 hover:text-white flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#C8F900]" />
            {showAdvancedServerKey ? 'Hide' : 'Show'} Optional Server Write Key (Advanced)
          </button>
          {showAdvancedServerKey && (
            <form
              onSubmit={(e) => void handleSaveSecretKey(e)}
              className="mt-3 p-4 rounded-2xl bg-[#0B0B12] border border-white/10 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-zinc-400">
                  Encrypted with AES-256-GCM on this server and kept active permanently until an administrator clicks Disconnect. For persistence across every redeploy/cold start, set <code className="font-mono font-bold text-zinc-200">SUPABASE_SECRET_KEY</code> in Settings → Secrets / Vercel Environment Variables.
                </p>
                {(status?.hasSavedOverride || status?.writeKeyValid) && !status?.manuallyDisconnected && (
                  <button
                    type="button"
                    onClick={() => void handleClearSecretKey()}
                    disabled={clearingKey || savingKey}
                    className="px-3 py-1.5 rounded-full text-[11px] font-bold text-rose-300 border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 flex items-center gap-1 disabled:opacity-50"
                  >
                    {clearingKey ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                    Disconnect Key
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
                    className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-[#151520] border border-white/15 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyInput((prev) => !prev)}
                    aria-label={showKeyInput ? 'Hide secret key' : 'Show secret key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                  >
                    {showKeyInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={savingKey || !secretKeyInput.trim()}
                  className="px-4 py-2.5 rounded-full text-xs font-extrabold bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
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
        <h4 className="font-bold text-sm text-white">Connected Supabase Tables (17)</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {SUPABASE_TABLES.map((table) => {
            const localCount = Array.isArray(snapshot[table]) ? snapshot[table]!.length : 0;
            const remoteCount = effectiveCounts?.[table] ?? 0;
            return (
              <div
                key={table}
                className="p-3 rounded-xl bg-[#151520] border border-white/10 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{TABLE_LABELS[table]}</p>
                    <p className="text-[10px] font-mono text-zinc-400 truncate">{table}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-extrabold text-[#C8F900] tabular-nums">
                      {remoteCount} <span className="text-[10px] font-medium text-zinc-400">/ {localCount} local</span>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="ios-card p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-bold text-sm text-white">One-Time SQL Setup (Realtime, Media Bucket &amp; RLS)</h4>
            <p className="text-xs text-zinc-400">
              Run once in Supabase Dashboard → SQL Editor to enable live WebSocket updates, create the public{' '}
              <code className="font-mono text-[11px] text-zinc-200">zedvevo-media</code> bucket, and allow direct admin writes without any Vercel secret key.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopySql()}
            className="px-3.5 py-1.5 rounded-full text-xs font-bold border border-white/15 bg-white/10 text-white hover:bg-white/15 flex items-center gap-1.5"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5 text-[#C8F900]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? 'Copied' : 'Copy SQL'}
          </button>
        </div>
        <pre className="p-3.5 rounded-2xl bg-[#05050A] border border-white/10 text-emerald-200 text-[11px] font-mono overflow-x-auto leading-relaxed">
          {REALTIME_SQL_SNIPPET}
        </pre>
      </div>
    </div>
  );
};
