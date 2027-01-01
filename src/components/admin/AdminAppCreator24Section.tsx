import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { getSupabaseSyncAuthHeaders } from '../../services/supabaseSyncService';

interface AppCreator24ConfigState {
  enabled: boolean;
  appId: string;
  appName: string;
  packageName: string;
  allowWebViewDownloads: boolean;
  allowExternalFeeds: boolean;
  pushWebhookUrl: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  updatedAt: string;
  updatedBy?: string;
}

interface ConnectedPhoneRow {
  deviceId: string;
  appId?: string;
  ac24UserId?: string;
  userId?: string;
  userEmail?: string;
  platform: string;
  deviceModel?: string;
  appVersion?: string;
  currentTab?: string;
  firstConnectedAt: string;
  lastSeenAt: string;
  isOnline: boolean;
}

interface DevicesPayload {
  devices: ConnectedPhoneRow[];
  totalConnected: number;
  onlineCount: number;
}

interface AdminAppCreator24SectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback?: string) => void;
}

export const AdminAppCreator24Section: React.FC<AdminAppCreator24SectionProps> = ({
  onSuccess,
  onError,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [freshApiKey, setFreshApiKey] = useState('');

  const [config, setConfig] = useState<AppCreator24ConfigState>({
    enabled: true,
    appId: '',
    appName: 'Zedvevo',
    packageName: '',
    allowWebViewDownloads: true,
    allowExternalFeeds: true,
    pushWebhookUrl: '',
    hasApiKey: false,
    apiKeyHint: '',
    updatedAt: '',
  });
  const [devicesInfo, setDevicesInfo] = useState<DevicesPayload>({
    devices: [],
    totalConnected: 0,
    onlineCount: 0,
  });

  const origin = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
    return '';
  }, []);

  const fetchConfigAndDevices = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/appcreator24/config', {
        headers,
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        config?: AppCreator24ConfigState;
        devices?: DevicesPayload;
      } | null;
      if (!res.ok || !data?.ok || !data.config) {
        if (!silent) {
          onError(new Error(data?.error || 'Could not load AppCreator24 settings.'));
        }
        return;
      }
      setConfig(data.config);
      if (data.devices) {
        setDevicesInfo(data.devices);
      }
    } catch (err) {
      if (!silent) onError(err, 'Failed to fetch AppCreator24 phone bridge status.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void fetchConfigAndDevices(false);
    const timer = window.setInterval(() => {
      void fetchConfigAndDevices(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [fetchConfigAndDevices]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      onError(new Error('Clipboard access denied. Copy the URL manually.'));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/appcreator24/config', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          enabled: config.enabled,
          appId: config.appId,
          appName: config.appName,
          packageName: config.packageName,
          allowWebViewDownloads: config.allowWebViewDownloads,
          allowExternalFeeds: config.allowExternalFeeds,
          pushWebhookUrl: config.pushWebhookUrl,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        config?: AppCreator24ConfigState;
      } | null;
      if (!res.ok || !data?.ok || !data.config) {
        throw new Error(data?.error || 'Failed to save AppCreator24 settings.');
      }
      setConfig(data.config);
      onSuccess('AppCreator24 phone API & WebView bridge settings saved.');
    } catch (err) {
      onError(err, 'Failed to save AppCreator24 settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateOrClearKey = async (mode: 'rotate' | 'clear') => {
    setRotatingKey(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/appcreator24/config', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(mode === 'rotate' ? { rotateApiKey: true } : { clearApiKey: true }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        config?: AppCreator24ConfigState;
        newApiKey?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.config) {
        throw new Error(data?.error || 'Failed to update AppCreator24 API key.');
      }
      setConfig(data.config);
      if (mode === 'rotate' && data.newApiKey) {
        setFreshApiKey(data.newApiKey);
        onSuccess('Generated new AppCreator24 API key. Copy it now — it is only shown once.');
      } else {
        setFreshApiKey('');
        onSuccess('Cleared optional API key. Public AppCreator24 phone feeds are now open.');
      }
    } catch (err) {
      onError(err, 'Could not update AppCreator24 API key.');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!config.pushWebhookUrl.trim()) {
      onError(new Error('Enter and save a valid https:// webhook URL first.'));
      return;
    }
    setTestingWebhook(true);
    try {
      const headers = await getSupabaseSyncAuthHeaders();
      const res = await fetch('/api/admin/appcreator24/test-webhook', {
        method: 'POST',
        headers,
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; sent?: boolean; error?: string } | null;
      if (!res.ok || !data?.sent) {
        throw new Error(data?.error || 'Webhook endpoint did not return a 2xx success status.');
      }
      onSuccess('AppCreator24 webhook test ping delivered successfully.');
    } catch (err) {
      onError(err, 'Failed to deliver AppCreator24 test webhook.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const endpointRows = useMemo(
    () => [
      {
        id: 'webview',
        label: 'Android WebView Entry URL (AppCreator24 Web Section)',
        url: `${origin}/?source=appcreator24`,
        note: 'Paste as your main AppCreator24 Web section URL. Auto-activates phone bridge & direct APK downloads.',
      },
      {
        id: 'manifest',
        label: 'AppCreator24 Manifest & Capabilities JSON',
        url: `${origin}/api/appcreator24/manifest`,
        note: 'Returns app ID, package name, and all live endpoint links in one JSON payload.',
      },
      {
        id: 'feed',
        label: 'Combined Media Feed JSON (Songs + Videos)',
        url: `${origin}/api/appcreator24/feed.json`,
        note: 'Standard JSON feed for AppCreator24 dynamic sections and external phone readers.',
      },
      {
        id: 'songs',
        label: 'Songs Catalog JSON API',
        url: `${origin}/api/appcreator24/songs.json`,
        note: 'Live streams, covers, direct MP3 URLs, and play counts.',
      },
      {
        id: 'videos',
        label: 'Videos Catalog JSON API',
        url: `${origin}/api/appcreator24/videos.json`,
        note: 'All Zedvevo music videos and streams with thumbnails.',
      },
      {
        id: 'podcasts',
        label: 'Podcasts & Episodes JSON API',
        url: `${origin}/api/appcreator24/podcasts.json`,
        note: 'Live Zedvevo podcast shows and episode streams.',
      },
      {
        id: 'rss',
        label: 'AppCreator24 RSS 2.0 XML Feed',
        url: `${origin}/api/appcreator24/rss.xml`,
        note: 'Paste directly into AppCreator24 "RSS / Blog / Podcast" sections.',
      },
      {
        id: 'notifications',
        label: 'Phone Notifications Poll JSON',
        url: `${origin}/api/appcreator24/notifications`,
        note: 'Latest songs, videos, and broadcast alerts for mobile apps.',
      },
      {
        id: 'connect',
        label: 'Phone Connect & Heartbeat Endpoint (POST)',
        url: `${origin}/api/appcreator24/connect`,
        note: 'Registers Android phones into Live Active Now & Connected Devices.',
      },
    ],
    [origin]
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="zed-discover-gradient rounded-3xl p-6 text-white shadow-lg border border-white/15 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8F900] flex items-center gap-1.5">
            <Smartphone className="w-4 h-4" /> AppCreator24 Android &amp; Phone APIs
          </p>
          <h3 className="font-display text-xl md:text-2xl font-extrabold">
            Connect Android APK Phones, Feeds, WebView Bridge &amp; Direct Downloads
          </h3>
          <p className="text-xs text-white/85 max-w-2xl">
            Let AppCreator24 and mobile clients connect directly using live JSON/RSS feeds, WebView JS bridge{' '}
            <code className="bg-black/30 px-1.5 py-0.5 rounded text-[11px] text-[#C8F900]">window.ZedvevoAppCreator</code>, phone heartbeat registration, and Android DownloadListener compatibility.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="bg-black/30 border border-white/15 rounded-2xl px-4 py-2.5 text-center min-w-[115px]">
            <p className="text-[10px] font-bold uppercase text-zinc-200">Phones Online</p>
            <p className="text-2xl font-extrabold text-[#C8F900] tabular-nums">{devicesInfo.onlineCount}</p>
          </div>
          <div className="bg-black/30 border border-white/15 rounded-2xl px-4 py-2.5 text-center min-w-[115px]">
            <p className="text-[10px] font-bold uppercase text-zinc-200">Total Linked</p>
            <p className="text-2xl font-extrabold text-white tabular-nums">{devicesInfo.totalConnected}</p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchConfigAndDevices(false)}
            className="bg-[#C8F900] hover:bg-[#D4FF26] rounded-full px-4 py-3 text-xs font-extrabold text-[#05050A] inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Configuration Form */}
        <form onSubmit={handleSave} className="ios-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#C8F900]" /> AppCreator24 App &amp; Bridge Settings
            </h4>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                config.enabled ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35' : 'bg-rose-500/15 text-rose-200 border border-rose-400/35'
              }`}
            >
              {config.enabled ? 'APIs Active' : 'APIs Paused'}
            </span>
          </div>

          <label className="flex items-center justify-between gap-3 bg-[#151520] border border-white/15 rounded-2xl p-3.5 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-white">Enable AppCreator24 Phone Connect &amp; APIs</p>
              <p className="text-[11px] text-zinc-400">Allow phones &amp; AppCreator24 apps to call connect, manifest, and feed endpoints.</p>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 accent-[#C8F900]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-white mb-1">AppCreator24 App ID</label>
              <input
                type="text"
                value={config.appId}
                onChange={(e) => setConfig((prev) => ({ ...prev, appId: e.target.value }))}
                placeholder="e.g. 3456789"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-white mb-1">App Display Name</label>
              <input
                type="text"
                value={config.appName}
                onChange={(e) => setConfig((prev) => ({ ...prev, appName: e.target.value }))}
                placeholder="Zedvevo"
                className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-white mb-1">Android Package Name (Optional)</label>
            <input
              type="text"
              value={config.packageName}
              onChange={(e) => setConfig((prev) => ({ ...prev, packageName: e.target.value }))}
              placeholder="com.zedvevo.app"
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
            />
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-3 bg-[#151520] border border-white/15 rounded-2xl p-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <Download className="w-4 h-4 text-[#C8F900] mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Direct Android WebView Downloads</p>
                  <p className="text-[11px] text-zinc-400">Serve direct HTTP file attachments instead of blob URLs inside Android APKs.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.allowWebViewDownloads}
                onChange={(e) => setConfig((prev) => ({ ...prev, allowWebViewDownloads: e.target.checked }))}
                className="w-4 h-4 accent-[#C8F900]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 bg-[#151520] border border-white/15 rounded-2xl p-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <Globe className="w-4 h-4 text-[#C8F900] mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Public JSON &amp; RSS Feeds</p>
                  <p className="text-[11px] text-zinc-400">Expose songs, videos, podcasts, and RSS XML feeds for AppCreator24 native lists.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.allowExternalFeeds}
                onChange={(e) => setConfig((prev) => ({ ...prev, allowExternalFeeds: e.target.checked }))}
                className="w-4 h-4 accent-[#C8F900]"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold text-white mb-1 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[#C8F900]" /> Push Notification Webhook Relay URL (HTTPS)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={config.pushWebhookUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, pushWebhookUrl: e.target.value }))}
                placeholder="https://your-relay.example.com/appcreator24-push"
                className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <button
                type="button"
                disabled={testingWebhook || !config.pushWebhookUrl.trim()}
                onClick={() => void handleTestWebhook()}
                className="px-3.5 py-2 rounded-xl border border-white/15 bg-[#151520] hover:bg-white/10 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#C8F900]" />
                {testingWebhook ? 'Testing...' : 'Test Ping'}
              </button>
            </div>
            <p className="text-[11px] text-zinc-400 mt-1">
              Optional HTTPS relay notified whenever new songs, videos, or announcements go live.
            </p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold py-3 rounded-full text-xs"
          >
            {saving ? 'Saving AppCreator24 Configuration...' : 'Save AppCreator24 Configuration'}
          </button>
        </form>

        {/* Optional API Key Security & Connected Phones */}
        <div className="space-y-6">
          <div className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#C8F900]" /> Optional Phone API Key (`X-AC24-Key`)
              </h4>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                  config.hasApiKey ? 'bg-amber-500/15 text-amber-200 border border-amber-400/35' : 'bg-[#151520] border border-white/15 text-zinc-300'
                }`}
              >
                {config.hasApiKey ? `Key Active (${config.apiKeyHint})` : 'Open Public Access'}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Leave open so AppCreator24 RSS/JSON readers and phones work immediately without headers, or generate an{' '}
              <code className="bg-[#151520] text-[#C8F900] px-1 rounded">X-AC24-Key</code> header / <code className="bg-[#151520] text-[#C8F900] px-1 rounded">?key=</code> parameter if you want private phone access only.
            </p>

            {freshApiKey && (
              <div className="bg-emerald-500/15 border border-emerald-400/35 rounded-2xl p-3 space-y-1.5">
                <p className="text-[11px] font-bold text-emerald-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> New API Key (copy and store safely now):
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-[#0B0B12] border border-emerald-400/35 rounded-xl px-2.5 py-1.5 text-xs font-mono text-white break-all">
                    {freshApiKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyText('fresh_key', freshApiKey)}
                    className="px-3 py-1.5 rounded-xl bg-[#C8F900] text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedId === 'fresh_key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={rotatingKey}
                onClick={() => void handleRotateOrClearKey('rotate')}
                className="px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Shield className="w-3.5 h-3.5" />
                {config.hasApiKey ? 'Rotate API Key' : 'Generate API Key'}
              </button>
              {config.hasApiKey && (
                <button
                  type="button"
                  disabled={rotatingKey}
                  onClick={() => void handleRotateOrClearKey('clear')}
                  className="px-3.5 py-2 rounded-full border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-60 text-rose-200 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Key (Allow Open Access)
                </button>
              )}
            </div>
          </div>

          {/* Connected Phones List */}
          <div className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#C8F900]" /> Connected Phones ({devicesInfo.onlineCount} online)
              </h4>
              <span className="text-[11px] font-bold text-zinc-400">Live 2-min window</span>
            </div>

            {devicesInfo.devices.length === 0 ? (
              <div className="bg-[#151520] border border-white/15 rounded-2xl p-4 text-xs text-zinc-400 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p>
                  No AppCreator24 Android phones connected yet. Open{' '}
                  <span className="font-mono text-[#C8F900]">{origin}/?source=appcreator24</span> in your AppCreator24 APK Web section or POST to{' '}
                  <span className="font-mono text-[#C8F900]">/api/appcreator24/connect</span>.
                </p>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-white/10 pr-1">
                {devicesInfo.devices.map((dev) => (
                  <div key={dev.deviceId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white flex items-center gap-1.5 truncate">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            dev.isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'
                          }`}
                        />
                        <span className="truncate font-mono">{dev.deviceModel || dev.deviceId}</span>
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {dev.platform}
                        {dev.ac24UserId ? ` · idusu:${dev.ac24UserId}` : ''}
                        {dev.userEmail ? ` · ${dev.userEmail}` : ''}
                        {dev.currentTab ? ` · tab:${dev.currentTab}` : ''}
                      </p>
                    </div>
                    <span className="text-[10px] font-semibold text-zinc-400 shrink-0">
                      {new Date(dev.lastSeenAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Endpoints Directory */}
      <div className="ios-card p-6 space-y-4">
        <div>
          <h4 className="font-display font-extrabold text-base text-white flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#C8F900]" /> Copy-Ready AppCreator24 APIs &amp; Feed Links
          </h4>
          <p className="text-xs text-zinc-400">
            Use these live URLs inside AppCreator24 (Web section, RSS section, Push integration, or Custom HTML/JS section).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {endpointRows.map((ep) => (
            <div
              key={ep.id}
              className="bg-[#151520] border border-white/15 rounded-2xl p-3.5 flex flex-col justify-between gap-2"
            >
              <div>
                <p className="text-xs font-extrabold text-white">{ep.label}</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">{ep.note}</p>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-[#0B0B12] border border-white/15 rounded-xl px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 truncate">
                  {ep.url}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(ep.id, ep.url)}
                  className="px-3 py-1.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
                >
                  {copiedId === ep.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedId === ep.id ? 'Copied' : 'Copy'}
                </button>
                {ep.id !== 'connect' && (
                  <a
                    href={ep.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open API URL"
                    className="p-1.5 rounded-xl border border-white/15 bg-[#0B0B12] text-[#C8F900] hover:bg-white/10 shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
