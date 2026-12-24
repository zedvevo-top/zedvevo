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
      <div className="bg-gradient-to-r from-[#071B3A] via-[#102D52] to-[#1D5BB3] rounded-3xl p-6 text-white shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#93C5FD] flex items-center gap-1.5">
            <Smartphone className="w-4 h-4" /> AppCreator24 Android &amp; Phone APIs
          </p>
          <h3 className="font-display text-xl md:text-2xl font-extrabold">
            Connect Android APK Phones, Feeds, WebView Bridge &amp; Direct Downloads
          </h3>
          <p className="text-xs text-blue-100/90 max-w-2xl">
            Let AppCreator24 and mobile clients connect directly using live JSON/RSS feeds, WebView JS bridge{' '}
            <code className="bg-white/10 px-1.5 py-0.5 rounded text-[11px]">window.ZedvevoAppCreator</code>, phone heartbeat registration, and Android DownloadListener compatibility.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="bg-white/10 border border-white/15 rounded-2xl px-4 py-2.5 text-center min-w-[115px]">
            <p className="text-[10px] font-bold uppercase text-blue-200">Phones Online</p>
            <p className="text-2xl font-extrabold text-emerald-300 tabular-nums">{devicesInfo.onlineCount}</p>
          </div>
          <div className="bg-white/10 border border-white/15 rounded-2xl px-4 py-2.5 text-center min-w-[115px]">
            <p className="text-[10px] font-bold uppercase text-blue-200">Total Linked</p>
            <p className="text-2xl font-extrabold text-white tabular-nums">{devicesInfo.totalConnected}</p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchConfigAndDevices(false)}
            className="bg-white/15 hover:bg-white/25 border border-white/20 rounded-2xl px-3.5 py-3 text-xs font-bold text-white inline-flex items-center gap-1.5"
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
            <h4 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#236BCE]" /> AppCreator24 App &amp; Bridge Settings
            </h4>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                config.enabled ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {config.enabled ? 'APIs Active' : 'APIs Paused'}
            </span>
          </div>

          <label className="flex items-center justify-between gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3.5 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-[#071B3A]">Enable AppCreator24 Phone Connect &amp; APIs</p>
              <p className="text-[11px] text-[#5A6B82]">Allow phones &amp; AppCreator24 apps to call connect, manifest, and feed endpoints.</p>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 accent-[#236BCE]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">AppCreator24 App ID</label>
              <input
                type="text"
                value={config.appId}
                onChange={(e) => setConfig((prev) => ({ ...prev, appId: e.target.value }))}
                placeholder="e.g. 3456789"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#071B3A] mb-1">App Display Name</label>
              <input
                type="text"
                value={config.appName}
                onChange={(e) => setConfig((prev) => ({ ...prev, appName: e.target.value }))}
                placeholder="Zedvevo"
                className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#071B3A] mb-1">Android Package Name (Optional)</label>
            <input
              type="text"
              value={config.packageName}
              onChange={(e) => setConfig((prev) => ({ ...prev, packageName: e.target.value }))}
              placeholder="com.zedvevo.app"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
            />
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <Download className="w-4 h-4 text-[#236BCE] mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-[#071B3A]">Direct Android WebView Downloads</p>
                  <p className="text-[11px] text-[#5A6B82]">Serve direct HTTP file attachments instead of blob URLs inside Android APKs.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.allowWebViewDownloads}
                onChange={(e) => setConfig((prev) => ({ ...prev, allowWebViewDownloads: e.target.checked }))}
                className="w-4 h-4 accent-[#236BCE]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <Globe className="w-4 h-4 text-[#236BCE] mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-[#071B3A]">Public JSON &amp; RSS Feeds</p>
                  <p className="text-[11px] text-[#5A6B82]">Expose songs, videos, podcasts, and RSS XML feeds for AppCreator24 native lists.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.allowExternalFeeds}
                onChange={(e) => setConfig((prev) => ({ ...prev, allowExternalFeeds: e.target.checked }))}
                className="w-4 h-4 accent-[#236BCE]"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#071B3A] mb-1 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[#236BCE]" /> Push Notification Webhook Relay URL (HTTPS)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={config.pushWebhookUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, pushWebhookUrl: e.target.value }))}
                placeholder="https://your-relay.example.com/appcreator24-push"
                className="flex-1 bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
              />
              <button
                type="button"
                disabled={testingWebhook || !config.pushWebhookUrl.trim()}
                onClick={() => void handleTestWebhook()}
                className="px-3.5 py-2 rounded-xl border border-[#DCE6F2] bg-white hover:bg-[#F5F7FA] text-xs font-bold text-[#071B3A] inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#236BCE]" />
                {testingWebhook ? 'Testing...' : 'Test Ping'}
              </button>
            </div>
            <p className="text-[11px] text-[#5A6B82] mt-1">
              Optional HTTPS relay notified whenever new songs, videos, or announcements go live.
            </p>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold py-3 rounded-xl text-xs"
          >
            {saving ? 'Saving AppCreator24 Configuration...' : 'Save AppCreator24 Configuration'}
          </button>
        </form>

        {/* Optional API Key Security & Connected Phones */}
        <div className="space-y-6">
          <div className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#236BCE]" /> Optional Phone API Key (`X-AC24-Key`)
              </h4>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                  config.hasApiKey ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {config.hasApiKey ? `Key Active (${config.apiKeyHint})` : 'Open Public Access'}
              </span>
            </div>
            <p className="text-xs text-[#5A6B82]">
              Leave open so AppCreator24 RSS/JSON readers and phones work immediately without headers, or generate an{' '}
              <code className="bg-[#F5F7FA] px-1 rounded">X-AC24-Key</code> header / <code className="bg-[#F5F7FA] px-1 rounded">?key=</code> parameter if you want private phone access only.
            </p>

            {freshApiKey && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 space-y-1.5">
                <p className="text-[11px] font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> New API Key (copy and store safely now):
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-white border border-emerald-200 rounded-xl px-2.5 py-1.5 text-xs font-mono text-[#071B3A] break-all">
                    {freshApiKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyText('fresh_key', freshApiKey)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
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
                className="px-3.5 py-2 rounded-xl bg-[#236BCE] hover:bg-[#1D5BB3] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Shield className="w-3.5 h-3.5" />
                {config.hasApiKey ? 'Rotate API Key' : 'Generate API Key'}
              </button>
              {config.hasApiKey && (
                <button
                  type="button"
                  disabled={rotatingKey}
                  onClick={() => void handleRotateOrClearKey('clear')}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Key (Allow Open Access)
                </button>
              )}
            </div>
          </div>

          {/* Connected Phones List */}
          <div className="ios-card p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#236BCE]" /> Connected Phones ({devicesInfo.onlineCount} online)
              </h4>
              <span className="text-[11px] font-bold text-[#5A6B82]">Live 2-min window</span>
            </div>

            {devicesInfo.devices.length === 0 ? (
              <div className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-4 text-xs text-[#5A6B82] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p>
                  No AppCreator24 Android phones connected yet. Open{' '}
                  <span className="font-mono text-[#071B3A]">{origin}/?source=appcreator24</span> in your AppCreator24 APK Web section or POST to{' '}
                  <span className="font-mono text-[#071B3A]">/api/appcreator24/connect</span>.
                </p>
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#DCE6F2] pr-1">
                {devicesInfo.devices.map((dev) => (
                  <div key={dev.deviceId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#071B3A] flex items-center gap-1.5 truncate">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            dev.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                          }`}
                        />
                        <span className="truncate font-mono">{dev.deviceModel || dev.deviceId}</span>
                      </p>
                      <p className="text-[11px] text-[#5A6B82] truncate">
                        {dev.platform}
                        {dev.ac24UserId ? ` · idusu:${dev.ac24UserId}` : ''}
                        {dev.userEmail ? ` · ${dev.userEmail}` : ''}
                        {dev.currentTab ? ` · tab:${dev.currentTab}` : ''}
                      </p>
                    </div>
                    <span className="text-[10px] font-semibold text-[#5A6B82] shrink-0">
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
          <h4 className="font-display font-extrabold text-base text-[#071B3A] flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[#236BCE]" /> Copy-Ready AppCreator24 APIs &amp; Feed Links
          </h4>
          <p className="text-xs text-[#5A6B82]">
            Use these live URLs inside AppCreator24 (Web section, RSS section, Push integration, or Custom HTML/JS section).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {endpointRows.map((ep) => (
            <div
              key={ep.id}
              className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-3.5 flex flex-col justify-between gap-2"
            >
              <div>
                <p className="text-xs font-extrabold text-[#071B3A]">{ep.label}</p>
                <p className="text-[11px] text-[#5A6B82] mt-0.5">{ep.note}</p>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-white border border-[#DCE6F2] rounded-xl px-2.5 py-1.5 text-[11px] font-mono text-[#142238] truncate">
                  {ep.url}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(ep.id, ep.url)}
                  className="px-2.5 py-1.5 rounded-xl bg-[#071B3A] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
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
                    className="p-1.5 rounded-xl border border-[#DCE6F2] bg-white text-[#236BCE] hover:bg-[#EDF3FC] shrink-0"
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
