import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileCode2,
  Globe,
  History,
  KeyRound,
  Link2,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Unlink,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  createVercelTxtRecordApi,
  disconnectGoogleSeoApi,
  disconnectVercelSeoApi,
  fetchGoogleSeoAuthUrlApi,
  fetchGoogleSitemapsStatusApi,
  fetchSearchAnalyticsApi,
  fetchSeoOverviewApi,
  fetchVercelDnsRecordsApi,
  inspectGoogleUrlApi,
  lookupPublicDnsTxtApi,
  rebuildSitemapsApi,
  requestGoogleTxtTokenApi,
  runSeoAuditApi,
  saveSeoSettingsApi,
  saveVercelSeoConfigApi,
  submitSitemapToGoogleApi,
  testVercelSeoConnectionApi,
  verifyGoogleDomainApi,
} from '../../services/seoService';

type SeoSubTab =
  | 'overview'
  | 'google'
  | 'vercel'
  | 'verification'
  | 'sitemaps'
  | 'content_seo'
  | 'performance'
  | 'indexing'
  | 'audit'
  | 'logs'
  | 'settings';

interface AdminSeoCenterSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

const SUB_TABS: Array<{ id: SeoSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: Globe },
  { id: 'google', label: 'Google Connection', icon: KeyRound },
  { id: 'vercel', label: 'Vercel Connection', icon: Link2 },
  { id: 'verification', label: 'Domain Verification', icon: ShieldCheck },
  { id: 'sitemaps', label: 'Sitemap Management', icon: FileCode2 },
  { id: 'content_seo', label: 'Content SEO', icon: Sparkles },
  { id: 'performance', label: 'Search Performance', icon: BarChart3 },
  { id: 'indexing', label: 'Indexing Monitor', icon: Search },
  { id: 'audit', label: 'SEO Audit', icon: ClipboardList },
  { id: 'logs', label: 'Activity Logs', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AdminSeoCenterSection: React.FC<AdminSeoCenterSectionProps> = ({ onSuccess, onError }) => {
  const [subTab, setSubTab] = useState<SeoSubTab>('overview');
  const [overview, setOverview] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');

  // Vercel form state
  const [vercelToken, setVercelToken] = useState('');
  const [vercelTeamId, setVercelTeamId] = useState('');
  const [vercelProjectId, setVercelProjectId] = useState('');
  const [dnsRecords, setDnsRecords] = useState<Array<Record<string, any>>>([]);
  const [dnsConfirmChecked, setDnsConfirmChecked] = useState(false);
  const [dnsManualHelp, setDnsManualHelp] = useState('');

  // Analytics state
  const [analyticsDays, setAnalyticsDays] = useState(28);
  const [analyticsCountry, setAnalyticsCountry] = useState('');
  const [analyticsData, setAnalyticsData] = useState<Record<string, any> | null>(null);
  const [analyticsError, setAnalyticsError] = useState('');

  // URL Inspection state
  const [inspectUrl, setInspectUrl] = useState('https://zedvevo.xyz/');
  const [inspectType, setInspectType] = useState('page');

  // Settings state
  const [autoResubmit, setAutoResubmit] = useState(true);
  const [autoDiscovery, setAutoDiscovery] = useState(true);
  const [rateLimit, setRateLimit] = useState(10);

  const [googleSitemaps, setGoogleSitemaps] = useState<Array<Record<string, any>>>([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSeoOverviewApi();
      setOverview(data);
      setVercelTeamId(data.vercel?.teamId || '');
      setVercelProjectId(data.vercel?.projectId || '');
      setAutoResubmit(Boolean(data.config?.autoSitemapResubmit ?? true));
      setAutoDiscovery(Boolean(data.config?.autoDiscoveryEnabled ?? true));
      setRateLimit(Number(data.config?.inspectionRateLimitPerMin || 10));
    } catch (err) {
      onError(err, 'Failed to load SEO Center data.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Listen for Google OAuth popup postMessage (strict same-origin)
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'ZEDVEVO_GOOGLE_SEO_SUCCESS') {
        onSuccess(ev.data.message || 'Google Search Console connected!');
        void loadOverview();
      } else if (ev.data?.type === 'ZEDVEVO_GOOGLE_SEO_ERROR') {
        onError(new Error(ev.data.error || 'Google OAuth failed.'), 'Google OAuth failed.');
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [loadOverview, onError, onSuccess]);

  const handleConnectGoogle = async () => {
    setBusy('connect_google');
    try {
      const { url } = await fetchGoogleSeoAuthUrlApi();
      const popup = window.open(url, 'zedvevo_google_seo', 'width=600,height=720');
      if (!popup) {
        onError(new Error('Popup blocked. Please allow popups for this site.'), 'Popup blocked.');
        return;
      }
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          void loadOverview();
        }
      }, 600);
    } catch (err) {
      onError(err, 'Could not start Google OAuth.');
    } finally {
      setBusy('');
    }
  };

  const handleLoadAnalytics = async () => {
    setBusy('analytics');
    setAnalyticsError('');
    try {
      const data = await fetchSearchAnalyticsApi({ days: analyticsDays, country: analyticsCountry || undefined });
      setAnalyticsData(data);
    } catch (err) {
      setAnalyticsData(null);
      setAnalyticsError(err instanceof Error ? err.message : 'Search Analytics unavailable.');
    } finally {
      setBusy('');
    }
  };

  const cfg = overview?.config || {};
  const google = overview?.googleOAuth || {};
  const vercel = overview?.vercel || {};
  const sitemaps = overview?.sitemaps || { counts: {}, availableFiles: [], logs: [] };
  const audit = overview?.latestAudit;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#1D4E9E] text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-lg">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#93C5FD] flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5" /> Full Automation · Google + Vercel
          </p>
          <h3 className="font-display text-2xl font-extrabold mt-1">Zedvevo SEO Center</h3>
          <p className="text-xs text-blue-100/85 mt-0.5">
            Manage Google Search Console, Site Verification, Vercel DNS, dynamic XML sitemaps, structured data, URL inspection &amp; audits for <strong>https://zedvevo.xyz</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {SUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-[#071B3A] text-white shadow-sm'
                  : 'bg-white text-[#142238] border border-[#DCE6F2] hover:bg-[#EDF3FC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="ios-card p-4">
              <p className="text-[11px] font-semibold text-[#5A6B82]">Google OAuth</p>
              <p className={`text-sm font-extrabold mt-1 flex items-center gap-1.5 ${google.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                {google.connected ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                {google.connected ? 'Connected' : 'Not Connected'}
              </p>
              <p className="text-[11px] text-[#5A6B82] truncate mt-0.5">{google.accountEmail || 'Connect Google account'}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-semibold text-[#5A6B82]">Domain Verification</p>
              <p className={`text-sm font-extrabold mt-1 flex items-center gap-1.5 ${cfg.siteVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
                {cfg.siteVerified ? <ShieldCheck className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                {cfg.siteVerified ? 'Verified' : 'Pending'}
              </p>
              <p className="text-[11px] text-[#5A6B82] mt-0.5 font-mono truncate">{overview?.gscProperty || 'sc-domain:zedvevo.xyz'}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-semibold text-[#5A6B82]">Vercel DNS API</p>
              <p className={`text-sm font-extrabold mt-1 flex items-center gap-1.5 ${vercel.connected ? 'text-emerald-700' : 'text-slate-600'}`}>
                {vercel.connected ? <CheckCircle2 className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                {vercel.connected ? 'Connected' : vercel.configured ? 'Configured' : 'Not Connected'}
              </p>
              <p className="text-[11px] text-[#5A6B82] mt-0.5">{vercel.domain || 'zedvevo.xyz'}</p>
            </div>
            <div className="ios-card p-4">
              <p className="text-[11px] font-semibold text-[#5A6B82]">Sitemap URLs / Audit</p>
              <p className="text-lg font-extrabold text-[#071B3A] mt-0.5 tabular-nums">
                {sitemaps.counts?.total ?? 0} URLs
              </p>
              <p className="text-[11px] text-[#5A6B82]">
                {audit ? `Audit score: ${audit.score}/100` : 'No audit run yet'}
              </p>
            </div>
          </div>

          <div className="ios-card p-5 space-y-3">
            <h4 className="font-display text-sm font-extrabold text-[#071B3A]">Server Environment Checklist</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {(overview?.envChecklist || []).map((item: { name: string; set: boolean; optional?: boolean }) => (
                <div key={item.name} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] px-3 py-2 flex items-center justify-between text-xs">
                  <span className="font-mono text-[11px] text-[#071B3A]">{item.name}</span>
                  <span className={`font-bold text-[10px] uppercase ${item.set ? 'text-emerald-700' : item.optional ? 'text-slate-500' : 'text-amber-700'}`}>
                    {item.set ? 'Set' : item.optional ? 'Optional' : 'Missing'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. GOOGLE CONNECTION */}
      {subTab === 'google' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-extrabold text-[#071B3A]">Google Search Console &amp; Site Verification OAuth</h4>
              <p className="text-xs text-[#5A6B82] mt-0.5">
                Server-side Authorization Code flow with encrypted refresh-token storage (AES-256-GCM). Secrets never leave the server.
              </p>
            </div>
            {google.connected ? (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await disconnectGoogleSeoApi();
                    onSuccess('Google account disconnected and tokens revoked.');
                    await loadOverview();
                  } catch (err) {
                    onError(err, 'Failed to disconnect Google.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Unlink className="w-3.5 h-3.5" /> Disconnect Google
              </button>
            ) : (
              <button
                type="button"
                disabled={busy === 'connect_google'}
                onClick={() => void handleConnectGoogle()}
                className="px-5 py-2.5 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <KeyRound className="w-3.5 h-3.5" /> {busy === 'connect_google' ? 'Opening Google...' : 'Connect Google'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl bg-[#F8FAFD] border border-[#DCE6F2] p-4 space-y-1">
              <p className="font-bold text-[#071B3A]">Connection Status</p>
              <p>{google.connected ? `Connected as ${google.accountEmail || 'Authorized Google Account'}` : 'Not connected yet.'}</p>
              {google.expiresAt && <p className="text-[11px] text-[#5A6B82]">Access token expires: {new Date(google.expiresAt).toLocaleString()}</p>}
              {google.lastError && <p className="text-[11px] text-rose-700">{google.lastError}</p>}
            </div>
            <div className="rounded-2xl bg-[#F8FAFD] border border-[#DCE6F2] p-4 space-y-1">
              <p className="font-bold text-[#071B3A]">Authorized Redirect URI (Google Cloud Console)</p>
              <p className="font-mono text-[11px] break-all text-[#236BCE]">{google.redirectUri || `${window.location.origin}/auth/google-seo/callback`}</p>
              <p className="text-[11px] text-[#5A6B82]">
                Required scopes: <code>webmasters</code> &amp; <code>siteverification</code>
              </p>
            </div>
          </div>
          {!google.encryptionPersistent && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Set <code className="font-mono">SEO_TOKEN_ENCRYPTION_KEY</code> in your server environment so encrypted refresh tokens survive container restarts.
            </div>
          )}
        </div>
      )}

      {/* 3. VERCEL CONNECTION */}
      {subTab === 'vercel' && (
        <div className="ios-card p-6 space-y-4">
          <div>
            <h4 className="font-display text-base font-extrabold text-[#071B3A]">Vercel DNS API Connection</h4>
            <p className="text-xs text-[#5A6B82]">
              Never enter your Vercel password. Use a scoped Vercel Access Token stored encrypted on the server (or set <code className="font-mono">VERCEL_ACCESS_TOKEN</code> in Vercel environment settings).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="password"
              value={vercelToken}
              onChange={(e) => setVercelToken(e.target.value)}
              placeholder={vercel.tokenMasked ? `Saved (${vercel.tokenMasked}) — leave blank to keep` : 'Vercel Access Token'}
              className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2.5 text-xs"
            />
            <input
              type="text"
              value={vercelProjectId}
              onChange={(e) => setVercelProjectId(e.target.value)}
              placeholder="VERCEL_PROJECT_ID"
              className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2.5 text-xs font-mono"
            />
            <input
              type="text"
              value={vercelTeamId}
              onChange={(e) => setVercelTeamId(e.target.value)}
              placeholder="VERCEL_TEAM_ID (optional)"
              className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2.5 text-xs font-mono"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                setBusy('vercel_save');
                try {
                  const res = await saveVercelSeoConfigApi({
                    vercelAccessToken: vercelToken.trim() || undefined,
                    vercelTeamId,
                    vercelProjectId,
                  });
                  setVercelToken('');
                  onSuccess(res.connected ? `Vercel connected (${res.recordCount} DNS records found).` : `Saved. Connection test: ${res.testError || 'check token permissions'}.`);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'Could not save Vercel configuration.');
                } finally {
                  setBusy('');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold"
            >
              {busy === 'vercel_save' ? 'Saving...' : 'Save & Test Vercel'}
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await testVercelSeoConnectionApi();
                  onSuccess(`Vercel DNS connected! Found ${res.records?.length || 0} record(s).`);
                  setDnsRecords(res.records || []);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'Vercel DNS connection test failed.');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
            >
              Test DNS Connection
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await disconnectVercelSeoApi();
                  onSuccess('Stored Vercel token removed.');
                  await loadOverview();
                } catch (err) {
                  onError(err, 'Could not disconnect Vercel.');
                }
              }}
              className="px-4 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold"
            >
              Disconnect
            </button>
          </div>
          {vercel.lastTestError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{vercel.lastTestError}</div>
          )}
          {dnsRecords.length > 0 && (
            <div className="overflow-x-auto border border-[#DCE6F2] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFD] text-[#5A6B82]">
                  <tr><th className="p-2">Type</th><th className="p-2">Name</th><th className="p-2">Value</th></tr>
                </thead>
                <tbody className="divide-y divide-[#EDF3FC]">
                  {dnsRecords.slice(0, 30).map((r) => (
                    <tr key={r.id}>
                      <td className="p-2 font-mono font-bold">{r.type}</td>
                      <td className="p-2 font-mono">{r.name || '@'}</td>
                      <td className="p-2 font-mono text-[11px] break-all">{r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. DOMAIN VERIFICATION */}
      {subTab === 'verification' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-extrabold text-[#071B3A]">
                Automatic Domain Verification — <span className="font-mono">{cfg.siteDomain || 'zedvevo.xyz'}</span>
              </h4>
              <p className="text-xs text-[#5A6B82]">
                Step-by-step official Google Site Verification API + Vercel DNS TXT record automation. Existing DNS records are never modified or deleted.
              </p>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-extrabold ${cfg.siteVerified ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {cfg.siteVerified ? 'VERIFIED BY GOOGLE' : 'UNVERIFIED'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                setBusy('req_txt');
                try {
                  const res = await requestGoogleTxtTokenApi();
                  onSuccess(`Google returned DNS_TXT token for ${res.domain}.`);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'Could not request Google TXT token.');
                } finally {
                  setBusy('');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold"
            >
              1. Request Google TXT Token
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await fetchVercelDnsRecordsApi();
                  setDnsRecords(res.records || []);
                  onSuccess(`Checked Vercel DNS: ${res.records?.length || 0} existing records found.`);
                } catch (err) {
                  onError(err, 'Could not list Vercel DNS records.');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
            >
              2. Check Existing Vercel DNS
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await lookupPublicDnsTxtApi();
                onSuccess(res.matched ? 'Public DNS TXT record matches Google token!' : `Public DNS lookup found ${res.records?.length || 0} TXT record(s); waiting for propagation.`);
                await loadOverview();
              }}
              className="px-4 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
            >
              4. Lookup Public DNS
            </button>
            <button
              type="button"
              onClick={async () => {
                setBusy('verify_dom');
                try {
                  const res = await verifyGoogleDomainApi();
                  onSuccess(`Domain verified! Search Console property added: ${res.gscPropertyAdded ? 'Yes' : res.gscNote}.`);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'Google ownership verification failed.');
                } finally {
                  setBusy('');
                }
              }}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              5. Confirm Ownership with Google
            </button>
          </div>

          {cfg.verificationToken && (
            <div className="rounded-2xl border border-[#236BCE]/30 bg-[#EDF3FC] p-4 space-y-3">
              <p className="text-xs font-extrabold text-[#071B3A]">Google Verification TXT Token (Host: @, Type: TXT, TTL: 60)</p>
              <p className="font-mono text-xs bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 break-all text-[#071B3A]">
                {cfg.verificationToken}
              </p>
              <label className="flex items-start gap-2 text-xs text-[#142238] cursor-pointer">
                <input
                  type="checkbox"
                  checked={dnsConfirmChecked}
                  onChange={(e) => setDnsConfirmChecked(e.target.checked)}
                  className="mt-0.5 accent-[#236BCE]"
                />
                <span>
                  I approve creating this single TXT record on <strong>{cfg.siteDomain || 'zedvevo.xyz'}</strong> via the Vercel DNS API (existing A, AAAA, CNAME, MX, SPF, and DKIM records will not be touched).
                </span>
              </label>
              <button
                type="button"
                disabled={!dnsConfirmChecked || busy === 'create_txt'}
                onClick={async () => {
                  setBusy('create_txt');
                  setDnsManualHelp('');
                  try {
                    const res = await createVercelTxtRecordApi(cfg.verificationToken, dnsConfirmChecked);
                    onSuccess(res.message || 'TXT record created on Vercel DNS.');
                    await loadOverview();
                  } catch (err: any) {
                    if (err?.manualInstructions) setDnsManualHelp(err.manualInstructions);
                    onError(err, 'Could not create TXT record.');
                  } finally {
                    setBusy('');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold disabled:opacity-50"
              >
                3. Create TXT Record on Vercel DNS
              </button>
              {dnsManualHelp && (
                <p className="text-xs bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900">{dnsManualHelp}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. SITEMAPS */}
      {subTab === 'sitemaps' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-extrabold text-[#071B3A]">Dynamic XML Sitemaps &amp; robots.txt</h4>
              <p className="text-xs text-[#5A6B82]">Generated live from published Supabase database records. Submission does not guarantee immediate indexing.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await rebuildSitemapsApi();
                  onSuccess(`Rebuilt sitemaps with ${res.counts?.total || 0} published URLs.`);
                  await loadOverview();
                }}
                className="px-3.5 py-2 rounded-xl bg-[#EDF3FC] text-[#071B3A] text-xs font-bold"
              >
                Rebuild Cache
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await submitSitemapToGoogleApi();
                    onSuccess(res.message || 'Submitted sitemap to Google Search Console.');
                    await loadOverview();
                  } catch (err) {
                    onError(err, 'Could not submit sitemap.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] text-white text-xs font-bold"
              >
                Submit to Google Search Console
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetchGoogleSitemapsStatusApi();
                    setGoogleSitemaps(res.sitemaps || []);
                    onSuccess(`Loaded ${res.sitemaps?.length || 0} sitemap(s) from Google.`);
                  } catch (err) {
                    onError(err, 'Unable to read Google sitemap status.');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-[#071B3A] text-white text-xs font-bold"
              >
                Check Google Status
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {Object.entries(sitemaps.counts || {}).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] p-3">
                <p className="text-[11px] uppercase font-bold text-[#5A6B82]">{k}</p>
                <p className="text-lg font-extrabold text-[#071B3A] tabular-nums">{String(v)}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {['/robots.txt', '/sitemap.xml', '/sitemap-index.xml', '/sitemaps/songs.xml', '/sitemaps/albums.xml', '/sitemaps/videos.xml', '/sitemaps/artists.xml', '/sitemaps/podcasts.xml', '/sitemaps/public-posts.xml'].map((p) => (
              <a
                key={p}
                href={p}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-[#F5F7FA] hover:bg-[#EDF3FC] border border-[#DCE6F2] text-xs font-mono text-[#236BCE] inline-flex items-center gap-1"
              >
                {p} <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>

          {googleSitemaps.length > 0 && (
            <div className="rounded-xl border border-[#DCE6F2] p-3 text-xs space-y-1">
              <p className="font-bold text-[#071B3A]">Google Search Console Sitemap Reports:</p>
              {googleSitemaps.map((sm, i) => (
                <p key={i} className="font-mono text-[11px]">
                  {sm.path} — Last submitted: {sm.lastSubmitted || '—'} · Errors: {sm.errors || 0} · Warnings: {sm.warnings || 0}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. CONTENT SEO */}
      {subTab === 'content_seo' && (
        <div className="ios-card p-6 space-y-4">
          <h4 className="font-display text-base font-extrabold text-[#071B3A]">Automatic Content SEO &amp; Discovery Queue</h4>
          <p className="text-xs text-[#5A6B82]">
            Every newly published song, album, video, artist, podcast, and public post automatically gets canonical HTTPS URLs, unique titles/descriptions, OpenGraph/Twitter cards, JSON-LD structured data (<code className="font-mono">MusicRecording</code>, <code className="font-mono">MusicAlbum</code>, <code className="font-mono">VideoObject</code>, <code className="font-mono">ProfilePage</code>, <code className="font-mono">BreadcrumbList</code>, <code className="font-mono">Organization</code>, <code className="font-mono">WebSite</code>), and async sitemap cache invalidation without blocking uploads.
          </p>
          <div className="space-y-2">
            {(overview?.discoveryQueue || []).length === 0 ? (
              <p className="text-xs text-[#5A6B82] py-4 text-center">No new items queued yet. Newly published songs, albums, and videos appear here automatically.</p>
            ) : (
              (overview?.discoveryQueue || []).map((item: any, idx: number) => (
                <div key={idx} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-[#071B3A]">{item.title} <span className="text-[#236BCE] uppercase text-[10px]">({item.contentType})</span></p>
                    <p className="font-mono text-[11px] text-[#5A6B82]">{item.url}</p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold uppercase">{item.status}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 7. SEARCH PERFORMANCE */}
      {subTab === 'performance' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h4 className="font-display text-base font-extrabold text-[#071B3A]">Google Search Performance</h4>
            <div className="flex flex-wrap items-center gap-2">
              <select value={analyticsDays} onChange={(e) => setAnalyticsDays(Number(e.target.value))} className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs font-bold">
                <option value={7}>Last 7 days</option>
                <option value={28}>Last 28 days</option>
                <option value={90}>Last 90 days</option>
                <option value={180}>Last 6 months</option>
              </select>
              <select value={analyticsCountry} onChange={(e) => setAnalyticsCountry(e.target.value)} className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs font-bold">
                <option value="">All Countries</option>
                <option value="zmb">Zambia (ZMB)</option>
                <option value="zaf">South Africa (ZAF)</option>
                <option value="gbr">United Kingdom (GBR)</option>
                <option value="usa">United States (USA)</option>
              </select>
              <button type="button" onClick={() => void handleLoadAnalytics()} className="px-4 py-1.5 rounded-xl bg-[#236BCE] text-white text-xs font-bold">
                {busy === 'analytics' ? 'Loading...' : 'Load Google Data'}
              </button>
            </div>
          </div>

          {analyticsError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Data unavailable: {analyticsError}
            </div>
          )}

          {!analyticsData && !analyticsError && (
            <p className="text-xs text-[#5A6B82] py-6 text-center">Click <strong>Load Google Data</strong> to fetch live clicks, impressions, CTR, and positions from Google Search Console.</p>
          )}

          {analyticsData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Clicks</p><p className="text-xl font-extrabold text-[#071B3A] tabular-nums">{analyticsData.summary?.clicks ?? 0}</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Impressions</p><p className="text-xl font-extrabold text-[#071B3A] tabular-nums">{analyticsData.summary?.impressions ?? 0}</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">CTR</p><p className="text-xl font-extrabold text-[#236BCE] tabular-nums">{((analyticsData.summary?.ctr ?? 0) * 100).toFixed(2)}%</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Avg Position</p><p className="text-xl font-extrabold text-[#071B3A] tabular-nums">{(analyticsData.summary?.position ?? 0).toFixed(1)}</p></div>
              </div>
              {Array.isArray(analyticsData.trend) && analyticsData.trend.length > 0 && (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analyticsData.trend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="clicks" stroke="#236BCE" fill="#236BCE" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="impressions" stroke="#071B3A" fill="#071B3A" fillOpacity={0.08} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 8. INDEXING MONITOR */}
      {subTab === 'indexing' && (
        <div className="ios-card p-6 space-y-4">
          <h4 className="font-display text-base font-extrabold text-[#071B3A]">Google URL Inspection &amp; Indexing Monitor</h4>
          <p className="text-xs text-[#5A6B82]">
            Uses the official Search Console URL Inspection API to retrieve real indexing verdicts. Rate-limited per Google API quota. Does not promise immediate indexing.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={inspectUrl}
              onChange={(e) => setInspectUrl(e.target.value)}
              placeholder="https://zedvevo.xyz/song/..."
              className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono"
            />
            <select value={inspectType} onChange={(e) => setInspectType(e.target.value)} className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-bold">
              <option value="page">Page</option>
              <option value="song">Song</option>
              <option value="album">Album</option>
              <option value="video">Video</option>
              <option value="artist">Artist</option>
            </select>
            <button
              type="button"
              disabled={busy === 'inspect'}
              onClick={async () => {
                setBusy('inspect');
                try {
                  const res = await inspectGoogleUrlApi(inspectUrl, inspectType);
                  onSuccess(`Inspected URL: ${res.result?.verdict} — ${res.result?.coverageState}`);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'URL Inspection failed.');
                } finally {
                  setBusy('');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#236BCE] text-white text-xs font-bold whitespace-nowrap"
            >
              {busy === 'inspect' ? 'Inspecting...' : 'Inspect URL'}
            </button>
          </div>
          <div className="space-y-2">
            {(overview?.inspections || []).map((ins: any) => (
              <div key={ins.url} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-[#071B3A] break-all">{ins.url}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${ins.verdict === 'PASS' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{ins.verdict}</span>
                </div>
                <p className="text-[11px] text-[#5A6B82]">
                  Coverage: <strong>{ins.coverageState}</strong> · Robots: {ins.robotsTxtState || '—'} · Fetch: {ins.pageFetchState || '—'} · Indexing: {ins.indexingState || '—'}
                </p>
                {ins.error && <p className="text-[11px] text-rose-700">{ins.error}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 9. SEO AUDIT */}
      {subTab === 'audit' && (
        <div className="ios-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-base font-extrabold text-[#071B3A]">Automated Real SEO Audit</h4>
              <p className="text-xs text-[#5A6B82]">Checks missing/duplicate titles, descriptions, canonicals, artwork, internal links, Google/Vercel connections &amp; sitemap readiness.</p>
            </div>
            <button
              type="button"
              disabled={busy === 'audit'}
              onClick={async () => {
                setBusy('audit');
                try {
                  const res = await runSeoAuditApi();
                  onSuccess(`Audit complete! Score: ${res.report?.score}/100 (${res.report?.totalIssues} issue(s)).`);
                  await loadOverview();
                } catch (err) {
                  onError(err, 'SEO audit failed.');
                } finally {
                  setBusy('');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#071B3A] text-white text-xs font-bold"
            >
              {busy === 'audit' ? 'Auditing...' : 'Run Full SEO Audit'}
            </button>
          </div>
          {audit && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Score</p><p className="text-2xl font-extrabold text-[#236BCE] tabular-nums">{audit.score}/100</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Critical</p><p className="text-2xl font-extrabold text-rose-600 tabular-nums">{audit.criticalCount}</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Warnings</p><p className="text-2xl font-extrabold text-amber-600 tabular-nums">{audit.warningCount}</p></div>
                <div className="rounded-xl border border-[#DCE6F2] p-3"><p className="text-[11px] text-[#5A6B82]">Checked</p><p className="text-2xl font-extrabold text-[#071B3A] tabular-nums">{audit.totalUrlsChecked}</p></div>
              </div>
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {(audit.issues || []).map((iss: any) => (
                  <div key={iss.id} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] p-3 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#071B3A]">{iss.title}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${iss.severity === 'critical' ? 'bg-rose-100 text-rose-800' : iss.severity === 'warning' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>{iss.severity}</span>
                    </div>
                    <p className="text-[#5A6B82]">{iss.detail}</p>
                    <p className="text-[#236BCE] text-[11px]">Fix: {iss.recommendation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. ACTIVITY LOGS */}
      {subTab === 'logs' && (
        <div className="ios-card p-6 space-y-3">
          <h4 className="font-display text-base font-extrabold text-[#071B3A] flex items-center gap-2"><Activity className="w-4 h-4 text-[#236BCE]" /> SEO &amp; DNS Activity Logs</h4>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {(overview?.activityLogs || []).length === 0 ? (
              <p className="text-xs text-[#5A6B82] py-6 text-center">No SEO events logged yet.</p>
            ) : (
              (overview?.activityLogs || []).map((log: any) => (
                <div key={log.id} className="rounded-xl border border-[#DCE6F2] bg-[#F8FAFD] px-3.5 py-2.5 text-xs flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#071B3A]"><span className="uppercase text-[10px] text-[#236BCE] mr-1.5">[{log.category}]</span>{log.action}</p>
                    <p className="text-[11px] text-[#5A6B82]">{log.details}</p>
                  </div>
                  <span className="text-[10px] text-[#5A6B82] whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 11. SETTINGS */}
      {subTab === 'settings' && (
        <div className="ios-card p-6 space-y-4">
          <h4 className="font-display text-base font-extrabold text-[#071B3A]">SEO Automation Settings</h4>
          <label className="flex items-center gap-2.5 text-xs font-semibold text-[#071B3A] cursor-pointer">
            <input type="checkbox" checked={autoDiscovery} onChange={(e) => setAutoDiscovery(e.target.checked)} className="accent-[#236BCE]" />
            Automatically queue newly published songs, albums, videos, artists &amp; podcasts for SEO discovery
          </label>
          <label className="flex items-center gap-2.5 text-xs font-semibold text-[#071B3A] cursor-pointer">
            <input type="checkbox" checked={autoResubmit} onChange={(e) => setAutoResubmit(e.target.checked)} className="accent-[#236BCE]" />
            Automatically resubmit sitemap.xml to Google Search Console after new publishes (throttled every 15 min)
          </label>
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold text-[#071B3A]">URL Inspection Rate Limit (per minute):</span>
            <input
              type="number"
              min={1}
              max={60}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="w-20 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-2.5 py-1.5 text-xs font-bold"
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await saveSeoSettingsApi({
                  autoDiscoveryEnabled: autoDiscovery,
                  autoSitemapResubmit: autoResubmit,
                  inspectionRateLimitPerMin: rateLimit,
                });
                onSuccess('SEO automation settings saved.');
                await loadOverview();
              } catch (err) {
                onError(err, 'Failed to save settings.');
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] text-white text-xs font-bold"
          >
            Save SEO Settings
          </button>
        </div>
      )}
    </div>
  );
};
