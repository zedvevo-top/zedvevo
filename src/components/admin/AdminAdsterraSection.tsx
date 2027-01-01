import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import {
  AdvertisementFormat,
  AdNetworksConfig,
  AdsterraConfig,
  AdsterraLiveStatsPayload,
  AdsterraManagedFormat,
  AdsterraManagedPlacement,
  AdsterraPlacementConfig,
  AdsterraPlacementKey,
  DeviceTargeting,
  SingleAdNetworkConfig,
} from '../../types';
import {
  fetchAdminAdsterraConfig,
  fetchAdminAdsterraStats,
  saveAdminAdsterraConfig,
  testAdminAdsterraConnection,
  type AdsterraConnectionTestResult,
  type AdsterraServerConfigSummary,
} from '../../services/downloadMetaService';
import { resolveAdsterraSnippet, SandboxedAdCodeFrame } from '../AdSlot';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';
import { AdminAdsterraRevenueCard } from './AdminAdsterraRevenueCard';

interface AdminAdsterraSectionProps {
  onSuccess: (message: string) => void;
  onError: (err: unknown, fallback: string) => void;
  showRevenueDashboard?: boolean;
}

const POSITION_OPTIONS: Array<{
  key: AdsterraPlacementKey;
  label: string;
  locationNote: string;
  defaultFormat: AdvertisementFormat;
}> = [
  {
    key: 'homepage_hero',
    label: 'Home page',
    locationNote: 'Displays at the Hero Banner slot on the Home page.',
    defaultFormat: 'banner',
  },
  {
    key: 'music',
    label: 'Music pages',
    locationNote: 'Displays in the Music section without blocking audio playback.',
    defaultFormat: 'banner',
  },
  {
    key: 'videos',
    label: 'Video pages',
    locationNote: 'Displays in the Videos feed without obstructing video playback.',
    defaultFormat: 'banner',
  },
  {
    key: 'podcasts',
    label: 'Podcast pages',
    locationNote: 'Displays on the Podcasts directory and show pages.',
    defaultFormat: 'banner',
  },
  {
    key: 'feed',
    label: 'Feed',
    locationNote: 'Displays cleanly inside the Community Feed stream.',
    defaultFormat: 'native_banner',
  },
  {
    key: 'song_download',
    label: 'Song download actions',
    locationNote: 'Triggers strictly when a listener clicks the final Song Download button.',
    defaultFormat: 'popunder',
  },
  {
    key: 'video_download',
    label: 'Video download actions',
    locationNote: 'Triggers strictly when a listener clicks the final Video Download button.',
    defaultFormat: 'popunder',
  },
  {
    key: 'between_listings',
    label: 'Between content listings',
    locationNote: 'Displays between sections, album rails, discovery grids, and feed listings.',
    defaultFormat: 'native_banner',
  },
];

const QUICK_ZONE_KEYS: AdsterraPlacementKey[] = [
  'homepage_hero',
  'music',
  'videos',
  'podcasts',
  'feed',
  'between_listings',
];

const MANAGED_FORMATS: Array<{ value: AdsterraManagedFormat; label: string }> = [
  { value: 'popunder', label: 'Popunder (All Video Sections & Downloads)' },
  { value: 'social_bar', label: 'Social Bar' },
  { value: 'native_banner', label: 'Native Banner' },
  { value: 'display', label: 'Display Banner' },
  { value: 'direct_link', label: 'Smartlink / Direct Link' },
];

const ADSTERRA_FORMATS: Array<{ value: AdvertisementFormat; label: string }> = [
  { value: 'banner', label: 'Display Banner (728x90 / 320x50 / 300x250)' },
  { value: 'native_banner', label: 'Native Banner (invoke.js + container)' },
  { value: 'display', label: 'Display Ad' },
  { value: 'responsive', label: 'Responsive Ad' },
  { value: 'direct_link', label: 'Smartlink / Direct Link' },
  { value: 'custom_html', label: 'Custom HTML / JS' },
];

const PAGE_TARGET_OPTIONS = [
  { id: 'all', label: 'All Pages' },
  { id: 'homepage_hero', label: 'Home' },
  { id: 'music', label: 'Music' },
  { id: 'videos', label: 'Videos' },
  { id: 'podcasts', label: 'Podcasts' },
  { id: 'feed', label: 'Feed' },
  { id: 'song_download', label: 'Song Download' },
  { id: 'video_download', label: 'Video Download' },
];

function buildInitialConfig(
  cfg?: AdsterraConfig,
  legacyPubId?: string,
  legacyPopunderUrl?: string
): AdsterraConfig {
  const placements = cfg?.placements || {};
  const builtPlacements: Partial<Record<AdsterraPlacementKey, AdsterraPlacementConfig>> = {};
  for (const meta of POSITION_OPTIONS) {
    builtPlacements[meta.key] = {
      enabled: Boolean(placements[meta.key]?.enabled),
      name: placements[meta.key]?.name || meta.label,
      zoneId: placements[meta.key]?.zoneId || '',
      domainId: placements[meta.key]?.domainId || '',
      placementId: placements[meta.key]?.placementId || '',
      format: placements[meta.key]?.format || meta.defaultFormat,
      adCode: placements[meta.key]?.adCode || '',
      deviceTargeting: placements[meta.key]?.deviceTargeting || 'all',
      frequencySeconds: placements[meta.key]?.frequencySeconds ?? 60,
      maxPerSession: placements[meta.key]?.maxPerSession ?? 0,
    };
  }
  return {
    enabled: Boolean(cfg?.enabled),
    publisherId: (cfg?.publisherId || legacyPubId || '3074779').trim(),
    socialBarEnabled: Boolean(cfg?.socialBarEnabled),
    socialBarZoneId: cfg?.socialBarZoneId || '',
    socialBarCode: cfg?.socialBarCode || '',
    popunderEnabled: Boolean(cfg?.popunderEnabled),
    popunderZoneId: cfg?.popunderZoneId || '',
    popunderCode: cfg?.popunderCode || '',
    popunderUrl: cfg?.popunderUrl ?? legacyPopunderUrl ?? '',
    popunderDownloadOnly: false,
    popunderFrequencySeconds:
      typeof cfg?.popunderFrequencySeconds === 'number' && Number.isFinite(cfg.popunderFrequencySeconds)
        ? Math.max(0, Math.min(3600, cfg.popunderFrequencySeconds))
        : 60,
    placements: builtPlacements,
    managedPlacements: Array.isArray(cfg?.managedPlacements) ? cfg.managedPlacements : [],
    lastSyncedAt: cfg?.lastSyncedAt,
  };
}

function makePlacementId(): string {
  return `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const AdminAdsterraSection: React.FC<AdminAdsterraSectionProps> = ({
  onSuccess,
  onError,
  showRevenueDashboard = false,
}) => {
  const { adminSettings, adminSaveSettings } = useZedvevo();
  const [config, setConfig] = useState<AdsterraConfig>(() =>
    buildInitialConfig(
      adminSettings.adsterraConfig,
      adminSettings.adsterraPublisherId,
      adminSettings.adsterraPopunderUrl
    )
  );
  const [googleAdSenseId, setGoogleAdSenseId] = useState(adminSettings.googleAdSenseClientId || '');
  const [adNetworks, setAdNetworks] = useState<AdNetworksConfig>(() => adminSettings.adNetworksConfig || {});
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [apiStatus, setApiStatus] = useState<AdsterraLiveStatsPayload | null>(null);
  const [serverConfig, setServerConfig] = useState<AdsterraServerConfigSummary | null>(null);
  const [apiTokenInput, setApiTokenInput] = useState('');
  const [showApiToken, setShowApiToken] = useState(false);
  const [savingApiToken, setSavingApiToken] = useState(false);
  const [revenueSyncTrigger, setRevenueSyncTrigger] = useState(0);
  const [testResult, setTestResult] = useState<AdsterraConnectionTestResult | null>(null);
  const [checkingApi, setCheckingApi] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [apiError, setApiError] = useState('');
  const [copiedVar, setCopiedVar] = useState<string | null>(null);
  const [portalBalanceInput, setPortalBalanceInput] = useState('');
  const [portalPendingInput, setPortalPendingInput] = useState('');
  const [portalPaidInput, setPortalPaidInput] = useState('');
  const [portalAsOfDate, setPortalAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingPortalBalance, setSavingPortalBalance] = useState(false);

  const [openPanels, setOpenPanels] = useState<Record<string, boolean>>({
    api: true,
    managed: true,
    quickZones: false,
    globalFormats: true,
    otherNetworks: false,
    revenue: showRevenueDashboard,
  });

  const togglePanel = (id: string) =>
    setOpenPanels((prev) => ({ ...prev, [id]: !prev[id] }));

  const loadServerApiConfig = useCallback(async () => {
    try {
      const cfg = await fetchAdminAdsterraConfig();
      setServerConfig(cfg);
      if (typeof cfg.confirmedBalanceUsd === 'number') {
        setPortalBalanceInput(String(cfg.confirmedBalanceUsd));
      } else {
        setPortalBalanceInput('');
      }
      if (typeof cfg.pendingPaymentsUsd === 'number') {
        setPortalPendingInput(String(cfg.pendingPaymentsUsd));
      } else {
        setPortalPendingInput('');
      }
      if (typeof cfg.paidWithdrawalsTotalUsd === 'number') {
        setPortalPaidInput(String(cfg.paidWithdrawalsTotalUsd));
      } else {
        setPortalPaidInput('');
      }
      setPortalAsOfDate(cfg.balanceAsOfDate || new Date().toISOString().slice(0, 10));
    } catch {
      // handled gracefully by stats status check
    }
  }, []);

  const checkAdsterraApiConnection = useCallback(async (forceRefresh = false) => {
    setCheckingApi(true);
    setApiError('');
    try {
      const res = await fetchAdminAdsterraStats({ refresh: forceRefresh });
      setApiStatus(res);
      if (res.error) setApiError(res.error);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to check Adsterra API connection.');
    } finally {
      setCheckingApi(false);
    }
  }, []);

  const handleSaveApiToken = async (clearToken = false) => {
    const trimmedToken = apiTokenInput.trim();
    if (!clearToken && !trimmedToken && !serverConfig?.configured) {
      setApiError('Enter your Adsterra Publisher API token before saving.');
      return;
    }
    setSavingApiToken(true);
    setApiError('');
    try {
      const res = await saveAdminAdsterraConfig({
        apiToken: clearToken ? undefined : trimmedToken || undefined,
        publisherId: (config.publisherId || '3074779').trim(),
        clearApiToken: clearToken,
        testConnection: !clearToken,
      });
      setServerConfig(res);
      setApiTokenInput('');
      setShowApiToken(false);
      if (res.testResult) {
        setTestResult(res.testResult);
      } else if (clearToken) {
        setTestResult(null);
      }

      if (clearToken) {
        onSuccess('Saved Adsterra API token removed from server.');
      } else if (res.testResult?.connected) {
        onSuccess(
          `${res.testResult.message}${res.persistenceWarning ? ` (${res.persistenceWarning})` : ''}`
        );
      } else if (res.testResult && !res.testResult.connected) {
        setApiError(res.testResult.message);
        onError(new Error(res.testResult.message), res.testResult.message);
      } else {
        onSuccess('Adsterra Publisher API settings updated.');
      }

      await checkAdsterraApiConnection(true);
      setRevenueSyncTrigger((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save Adsterra API token.';
      setApiError(msg);
      onError(err, msg);
    } finally {
      setSavingApiToken(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setApiError('');
    try {
      const result = await testAdminAdsterraConnection();
      setTestResult(result);
      if (result.connected) {
        onSuccess(result.message);
        await Promise.all([checkAdsterraApiConnection(true), loadServerApiConfig()]);
        setRevenueSyncTrigger((n) => n + 1);
      } else {
        setApiError(result.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setApiError(msg);
      onError(err, msg);
    } finally {
      setTestingConn(false);
    }
  };

  const handleSavePortalSnapshot = async (clearSnapshot = false) => {
    setSavingPortalBalance(true);
    setApiError('');
    try {
      if (clearSnapshot) {
        const res = await saveAdminAdsterraConfig({
          clearBalanceSnapshot: true,
          testConnection: false,
        });
        setServerConfig(res);
        setPortalBalanceInput('');
        setPortalPendingInput('');
        setPortalPaidInput('');
        setPortalAsOfDate(new Date().toISOString().slice(0, 10));
        onSuccess('Cleared saved Adsterra portal balance snapshot.');
      } else {
        const parsedBal = portalBalanceInput.trim() === '' ? NaN : Number(portalBalanceInput.trim());
        if (!Number.isFinite(parsedBal) || parsedBal < 0) {
          const msg = 'Enter the current USD account balance from your Adsterra Portal.';
          setApiError(msg);
          setSavingPortalBalance(false);
          return;
        }
        const parsedPending = portalPendingInput.trim() === '' ? null : Number(portalPendingInput.trim());
        if (parsedPending !== null && (!Number.isFinite(parsedPending) || parsedPending < 0)) {
          setApiError('Pending payments must be a valid non-negative USD number or blank.');
          setSavingPortalBalance(false);
          return;
        }
        const parsedPaid = portalPaidInput.trim() === '' ? null : Number(portalPaidInput.trim());
        if (parsedPaid !== null && (!Number.isFinite(parsedPaid) || parsedPaid < 0)) {
          setApiError('Paid withdrawals must be a valid non-negative USD number or blank.');
          setSavingPortalBalance(false);
          return;
        }
        const res = await saveAdminAdsterraConfig({
          confirmedBalanceUsd: parsedBal,
          pendingPaymentsUsd: parsedPending,
          paidWithdrawalsTotalUsd: parsedPaid,
          balanceAsOfDate: portalAsOfDate || new Date().toISOString().slice(0, 10),
          testConnection: false,
        });
        setServerConfig(res);
        onSuccess('Actual Adsterra account balance snapshot saved & synced.');
      }
      await checkAdsterraApiConnection(true);
      setRevenueSyncTrigger((n) => n + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save Adsterra account balance.';
      setApiError(msg);
      onError(err, msg);
    } finally {
      setSavingPortalBalance(false);
    }
  };

  useEffect(() => {
    void loadServerApiConfig();
    void checkAdsterraApiConnection(false);
  }, [loadServerApiConfig, checkAdsterraApiConnection]);

  useEffect(() => {
    setConfig(
      buildInitialConfig(
        adminSettings.adsterraConfig,
        adminSettings.adsterraPublisherId,
        adminSettings.adsterraPopunderUrl
      )
    );
    setGoogleAdSenseId(adminSettings.googleAdSenseClientId || '');
    setAdNetworks(adminSettings.adNetworksConfig || {});
  }, [
    adminSettings.adsterraConfig,
    adminSettings.adsterraPublisherId,
    adminSettings.adsterraPopunderUrl,
    adminSettings.googleAdSenseClientId,
    adminSettings.adNetworksConfig,
  ]);

  const handleCopyEnvVar = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedVar(label);
      window.setTimeout(() => setCopiedVar((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      onError(new Error('Clipboard unavailable'), `Copy ${label} manually.`);
    }
  };

  const updateNetwork = (key: keyof AdNetworksConfig, patch: Partial<SingleAdNetworkConfig>) => {
    setAdNetworks((prev) => ({
      ...prev,
      [key]: { enabled: false, ...(prev[key] || {}), ...patch },
    }));
  };

  const updatePlacement = (key: AdsterraPlacementKey, patch: Partial<AdsterraPlacementConfig>) => {
    setConfig((prev) => {
      const current = prev.placements?.[key] || { enabled: false, zoneId: '', format: 'banner', adCode: '' };
      return {
        ...prev,
        enabled: patch.enabled ? true : prev.enabled,
        placements: {
          ...(prev.placements || {}),
          [key]: { ...current, ...patch },
        },
      };
    });
  };

  const addManagedPlacement = () => {
    const firstDomain = availableDomains[0];
    const next: AdsterraManagedPlacement = {
      id: makePlacementId(),
      name: `Placement ${(config.managedPlacements?.length || 0) + 1}`,
      format: 'display',
      domainId: firstDomain ? String(firstDomain.id) : '',
      placementId: '',
      adCode: '',
      smartlinkUrl: '',
      position: 'between_listings',
      enabled: false,
      deviceTargeting: 'all',
      pageTargeting: ['all'],
      frequencySeconds: 60,
      maxPerSession: 0,
      updatedAt: new Date().toISOString(),
    };
    setConfig((prev) => ({
      ...prev,
      managedPlacements: [...(prev.managedPlacements || []), next],
    }));
  };

  const updateManagedPlacement = (id: string, patch: Partial<AdsterraManagedPlacement>) => {
    setConfig((prev) => ({
      ...prev,
      enabled: patch.enabled ? true : prev.enabled,
      managedPlacements: (prev.managedPlacements || []).map((mp) => {
        if (mp.id !== id) return mp;
        const next: AdsterraManagedPlacement = {
          ...mp,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        // Restrict popunder format to all video sections and download actions
        if (
          next.format === 'popunder' &&
          next.position !== 'videos' &&
          next.position !== 'song_download' &&
          next.position !== 'video_download'
        ) {
          next.position = 'videos';
        }
        return next;
      }),
    }));
  };

  const removeManagedPlacement = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      managedPlacements: (prev.managedPlacements || []).filter((mp) => mp.id !== id),
    }));
  };

  const toggleManagedPageTarget = (mp: AdsterraManagedPlacement, pageId: string) => {
    if (pageId === 'all') {
      updateManagedPlacement(mp.id, { pageTargeting: ['all'] });
      return;
    }
    const base = (mp.pageTargeting || []).filter((p) => p !== 'all');
    const exists = base.includes(pageId);
    const updated = exists ? base.filter((p) => p !== pageId) : [...base, pageId];
    updateManagedPlacement(mp.id, { pageTargeting: updated.length > 0 ? updated : ['all'] });
  };

  const availableDomains = testResult?.availableDomains?.length
    ? testResult.availableDomains
    : apiStatus?.availableDomains || [];

  const availablePlacements = testResult?.availablePlacements?.length
    ? testResult.availablePlacements
    : apiStatus?.availablePlacements || [];

  const connectionStatus =
    testResult?.connectionStatus ||
    apiStatus?.connectionStatus ||
    (apiStatus?.connected ? 'connected' : apiStatus?.configured ? 'failed' : 'not_configured');

  const activeManagedCount = (config.managedPlacements || []).filter((m) => m.enabled).length;
  const activeQuickCount = QUICK_ZONE_KEYS.filter(
    (k) => config.placements?.[k]?.enabled && (config.placements?.[k]?.adCode?.trim() || config.placements?.[k]?.zoneId?.trim())
  ).length;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanedPlacements: Partial<Record<AdsterraPlacementKey, AdsterraPlacementConfig>> = {};
      for (const item of POSITION_OPTIONS) {
        const entry = config.placements?.[item.key];
        cleanedPlacements[item.key] = {
          enabled: Boolean(entry?.enabled),
          name: (entry?.name || item.label).trim(),
          zoneId: (entry?.zoneId || '').trim(),
          domainId: String(entry?.domainId || '').trim(),
          placementId: String(entry?.placementId || '').trim(),
          format: entry?.format || item.defaultFormat,
          adCode: (entry?.adCode || '').trim(),
          deviceTargeting: entry?.deviceTargeting || 'all',
          frequencySeconds: Number.isFinite(Number(entry?.frequencySeconds))
            ? Math.max(0, Math.min(3600, Math.round(Number(entry?.frequencySeconds))))
            : 60,
          maxPerSession: Number.isFinite(Number(entry?.maxPerSession))
            ? Math.max(0, Math.min(100, Math.round(Number(entry?.maxPerSession))))
            : 0,
        };
      }

      const cleanedManaged: AdsterraManagedPlacement[] = (config.managedPlacements || []).map((mp) => ({
        ...mp,
        name: mp.name.trim() || 'Adsterra Placement',
        domainId: (mp.domainId || '').trim(),
        placementId: (mp.placementId || '').trim(),
        adCode: (mp.adCode || '').trim(),
        smartlinkUrl: (mp.smartlinkUrl || '').trim(),
        position:
          mp.format === 'popunder' &&
          mp.position !== 'videos' &&
          mp.position !== 'song_download' &&
          mp.position !== 'video_download'
            ? 'videos'
            : mp.position,
        frequencySeconds: Math.max(0, Math.min(3600, Math.round(Number(mp.frequencySeconds) || 0))),
        maxPerSession: Math.max(0, Math.min(100, Math.round(Number(mp.maxPerSession) || 0))),
        pageTargeting: Array.isArray(mp.pageTargeting) && mp.pageTargeting.length > 0 ? mp.pageTargeting : ['all'],
        updatedAt: new Date().toISOString(),
      }));

      const payload: AdsterraConfig = {
        enabled: Boolean(config.enabled),
        publisherId: (config.publisherId || '3074779').trim(),
        socialBarEnabled: Boolean(config.socialBarEnabled),
        socialBarZoneId: (config.socialBarZoneId || '').trim(),
        socialBarCode: (config.socialBarCode || '').trim(),
        popunderEnabled: Boolean(config.popunderEnabled),
        popunderZoneId: (config.popunderZoneId || '').trim(),
        popunderCode: (config.popunderCode || '').trim(),
        popunderUrl: (config.popunderUrl || '').trim(),
        popunderDownloadOnly: false,
        popunderFrequencySeconds: Number.isFinite(Number(config.popunderFrequencySeconds))
          ? Math.max(0, Math.min(3600, Math.round(Number(config.popunderFrequencySeconds))))
          : 60,
        placements: cleanedPlacements,
        managedPlacements: cleanedManaged,
        lastSyncedAt: testResult?.lastSyncedAt || apiStatus?.lastSyncedAt || config.lastSyncedAt,
      };

      await adminSaveSettings({
        adsterraPublisherId: payload.publisherId,
        adsterraPopunderUrl: payload.popunderUrl,
        adsterraConfig: payload,
        adNetworksConfig: adNetworks,
        googleAdSenseClientId: googleAdSenseId.trim(),
      });
      onSuccess('Adsterra Monetisation settings and ad placements saved live.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save Adsterra Monetisation settings.');
    } finally {
      setSaving(false);
    }
  };

  const statusBadge =
    connectionStatus === 'connected'
      ? { label: 'Connected', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35', dot: 'bg-emerald-400 animate-pulse' }
      : connectionStatus === 'failed'
        ? { label: 'Failed', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/35', dot: 'bg-rose-400' }
        : { label: 'Not Configured', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/35', dot: 'bg-amber-400' };

  return (
    <div className="space-y-6">
      <form id="adsterra-integration-settings" onSubmit={handleSave} className="ios-card p-5 md:p-6 space-y-5 border border-white/10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-5 h-5 text-[#C8F900] shrink-0" />
              <h3 className="font-display font-extrabold text-lg text-white">
                Adsterra Monetisation Centre
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  config.enabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                    : 'bg-[#151520] text-zinc-300 border-white/15'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {config.enabled ? `Active · ${activeManagedCount} Managed · ${activeQuickCount} Slot Zones` : 'Disabled'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Manage your official Adsterra Publisher API v3 connection (<span className="font-mono font-semibold text-white">GET-only</span>), ad placements, targeting, frequency caps, and verified live revenue for{' '}
              <span className="font-bold text-white">zedvevo.xyz</span>.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border border-white/15 bg-[#151520] cursor-pointer shrink-0">
            <Power className={`w-4 h-4 ${config.enabled ? 'text-emerald-400' : 'text-zinc-400'}`} />
            <span className="text-xs font-extrabold text-white">
              {config.enabled ? 'Monetisation ON' : 'Enable Adsterra'}
            </span>
            <input
              type="checkbox"
              checked={Boolean(config.enabled)}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="accent-[#C8F900] w-4 h-4"
            />
          </label>
        </div>

        {/* SECTION A: Publisher API Connection */}
        <section className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden">
          <button
            type="button"
            onClick={() => togglePanel('api')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <KeyRound className="w-4 h-4 text-[#C8F900] shrink-0" />
              <span className="text-sm font-extrabold text-white">A. Publisher API Connection</span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.cls}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                {statusBadge.label}
              </span>
            </div>
            {openPanels.api ? <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />}
          </button>

          {openPanels.api && (
            <div className="p-4 md:p-5 border-t border-white/10 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Authenticates strictly on the server with <span className="font-mono font-bold text-white">X-API-Key</span> against{' '}
                  <span className="font-mono text-zinc-200">https://api3.adsterratools.com/publisher</span>. The Publisher API is <strong className="text-white">GET-only</strong> — create or modify units in your Adsterra Publisher dashboard.
                </p>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingConn}
                    onClick={() => void handleTestConnection()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 disabled:opacity-60 text-white text-xs font-bold transition-colors"
                  >
                    {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5 text-[#C8F900]" />}
                    {testingConn ? 'Testing...' : 'Test Connection'}
                  </button>
                  <button
                    type="button"
                    disabled={checkingApi}
                    onClick={() => void checkAdsterraApiConnection(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingApi ? 'animate-spin' : ''}`} />
                    {checkingApi ? 'Syncing...' : 'Sync Stats'}
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-[#151520] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="adsterra-api-token-input" className="text-xs font-extrabold text-white">
                    Adsterra Publisher API Token (Encrypted Server-Side Storage)
                  </label>
                  {serverConfig?.configured ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
                      <CheckCircle2 className="w-3 h-3" />
                      {serverConfig.source === 'admin_settings'
                        ? `Saved in Admin Settings (${serverConfig.maskedToken})`
                        : `Active via Server Secret (${serverConfig.maskedToken})`}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/35">
                      Not Configured
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      id="adsterra-api-token-input"
                      type={showApiToken ? 'text' : 'password'}
                      value={apiTokenInput}
                      onChange={(e) => setApiTokenInput(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={
                        serverConfig?.configured
                          ? `Enter new token to replace (${serverConfig.maskedToken})`
                          : 'Paste your Adsterra Publisher API v3 X-API-Key token'
                      }
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-xl pl-3.5 pr-11 py-2.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiToken((v) => !v)}
                      aria-label={showApiToken ? 'Hide API token' : 'Show API token'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                    >
                      {showApiToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={savingApiToken || (!apiTokenInput.trim() && !serverConfig?.configured)}
                    onClick={() => void handleSaveApiToken(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-50 text-[#05050A] text-xs font-extrabold shrink-0 cursor-pointer"
                  >
                    {savingApiToken ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    {savingApiToken
                      ? 'Connecting...'
                      : serverConfig?.hasStoredToken
                        ? apiTokenInput.trim()
                          ? 'Update & Connect Token'
                          : 'Save Publisher ID & Reconnect'
                        : 'Save & Connect API Token'}
                  </button>

                  {serverConfig?.hasStoredToken && (
                    <button
                      type="button"
                      disabled={savingApiToken}
                      onClick={() => void handleSaveApiToken(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Token
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  One-time connect: tokens are encrypted (AES-256-GCM) on the server and synced to admin-only Supabase storage (<code className="font-mono text-zinc-200">server_config</code>)—never returned to browsers or public tables. Connects live immediately and streams real-time earnings automatically.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-[#151520] border border-white/10 p-3.5 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-zinc-400">Server Token Status</p>
                  <p className={`font-extrabold text-sm ${apiStatus?.configured || serverConfig?.configured ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {apiStatus?.configured || serverConfig?.configured ? 'Configured & Encrypted' : 'Not Configured'}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {serverConfig?.updatedAt
                      ? `Updated ${new Date(serverConfig.updatedAt).toLocaleString()}`
                      : 'Optional env fallback: ADSTERRA_API_KEY'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyEnvVar('ADSTERRA_API_KEY', 'ADSTERRA_API_KEY')}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#C8F900] hover:underline"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedVar === 'ADSTERRA_API_KEY' ? 'Copied ADSTERRA_API_KEY' : 'Copy ADSTERRA_API_KEY env name'}
                  </button>
                </div>

                <div className="rounded-xl bg-[#151520] border border-white/10 p-3.5 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-zinc-400">Publisher Account ID</p>
                  <p className="font-extrabold font-mono text-sm text-white">
                    #{apiStatus?.publisherId || serverConfig?.publisherId || config.publisherId || '3074779'}
                  </p>
                  <input
                    type="text"
                    maxLength={64}
                    value={config.publisherId || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, publisherId: e.target.value }))}
                    placeholder="3074779"
                    aria-label="Adsterra Publisher ID"
                    className="w-full bg-[#0B0B12] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#C8F900]"
                  />
                </div>

                <div className="rounded-xl bg-[#151520] border border-white/10 p-3.5 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase text-zinc-400">Last Successful Sync</p>
                  <p className="font-extrabold text-sm text-white tabular-nums">
                    {testResult?.lastSyncedAt || apiStatus?.lastSyncedAt || serverConfig?.lastSyncedAt
                      ? new Date(testResult?.lastSyncedAt || apiStatus?.lastSyncedAt || serverConfig?.lastSyncedAt || '').toLocaleString()
                      : 'Not synced yet'}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {availableDomains.length} domain(s) · {availablePlacements.length} placement(s)
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#151520] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-white">
                      Actual Adsterra Account Money &amp; Payout Snapshot
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Adsterra&apos;s GET-only Publisher API reports ad impressions &amp; revenue but not wallet withdrawals. Enter your portal balance once to combine it with live API revenue accrued since that date.
                    </p>
                  </div>
                  {typeof apiStatus?.accountFinancials?.currentBalance === 'number' && (
                    <span className="inline-flex items-center px-3 py-1 rounded-xl bg-[#C8F900] text-[#05050A] text-xs font-mono font-extrabold">
                      Current: ${apiStatus.accountFinancials.currentBalance.toFixed(4)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-zinc-200">
                      Current Portal Balance (USD)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={portalBalanceInput}
                      onChange={(e) => setPortalBalanceInput(e.target.value)}
                      placeholder="e.g. 124.50"
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-zinc-200">
                      As-Of Date
                    </label>
                    <input
                      type="date"
                      value={portalAsOfDate}
                      max={new Date().toISOString().slice(0, 10)}
                      onChange={(e) => setPortalAsOfDate(e.target.value)}
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-lg px-3 py-2 text-xs font-semibold text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-zinc-200">
                      Pending Payouts (USD, Opt.)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={portalPendingInput}
                      onChange={(e) => setPortalPendingInput(e.target.value)}
                      placeholder="e.g. 0.00"
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-zinc-200">
                      Paid Withdrawals Total (Opt.)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={portalPaidInput}
                      onChange={(e) => setPortalPaidInput(e.target.value)}
                      placeholder="e.g. 250.00"
                      className="w-full bg-[#0B0B12] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingPortalBalance}
                    onClick={() => void handleSavePortalSnapshot(false)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] text-xs font-extrabold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingPortalBalance ? 'Saving Balance...' : 'Save Actual Balance Snapshot'}
                  </button>
                  {typeof serverConfig?.confirmedBalanceUsd === 'number' && (
                    <button
                      type="button"
                      disabled={savingPortalBalance}
                      onClick={() => void handleSavePortalSnapshot(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Snapshot
                    </button>
                  )}
                </div>
              </div>

              {apiError && (
                <div className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span>{apiError}</span>
                </div>
              )}

              {testResult?.connected && (
                <div className="flex items-start gap-2 p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
                  <span>{testResult.message} ({testResult.latencyMs} ms)</span>
                </div>
              )}

              {/* Retrieved Websites & Placements (Read-Only from GET API) */}
              {(availableDomains.length > 0 || availablePlacements.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[#151520] border border-white/10 p-3.5 space-y-2">
                    <p className="text-xs font-extrabold text-white">
                      Registered Websites &amp; Domain IDs ({availableDomains.length})
                    </p>
                    <div className="max-h-40 overflow-y-auto divide-y divide-white/10">
                      {availableDomains.map((d) => (
                        <div key={d.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white truncate">{d.title}</span>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#C8F900]/15 text-[#C8F900] font-bold shrink-0">
                            ID #{d.id}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#151520] border border-white/10 p-3.5 space-y-2">
                    <p className="text-xs font-extrabold text-white">
                      Retrieved Adsterra Placements ({availablePlacements.length})
                    </p>
                    <div className="max-h-40 overflow-y-auto divide-y divide-white/10">
                      {availablePlacements.map((p) => (
                        <div key={p.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate">{p.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {p.domainTitle || `Domain #${p.domainId}`}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#0B0B12] border border-white/15 text-zinc-200 font-bold shrink-0">
                            #{p.id}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* SECTION B: Multi-Placement Manager */}
        <section className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden">
          <button
            type="button"
            onClick={() => togglePanel('managed')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition-colors"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="w-4 h-4 text-[#C8F900] shrink-0" />
              <span className="text-sm font-extrabold text-white">
                B. Ad Placement Management ({config.managedPlacements?.length || 0})
              </span>
              <span className="text-[11px] font-semibold text-zinc-400">
                Popunder · Social Bar · Native · Display · Smartlink
              </span>
            </div>
            {openPanels.managed ? <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />}
          </button>

          {openPanels.managed && (
            <div className="p-4 md:p-5 border-t border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-zinc-400 max-w-2xl">
                  Configure multiple placements with website/domain ID, placement ID, actual Adsterra script or Smartlink, page &amp; device targeting, and frequency caps. Popunder placements are strictly restricted to Download actions.
                </p>
                <button
                  type="button"
                  onClick={addManagedPlacement}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#C8F900] hover:bg-[#D4FF26] text-[#05050A] text-xs font-extrabold shrink-0 transition-colors"
                >
                  <Plus className="w-4 h-4" /> Add Placement
                </button>
              </div>

              {(config.managedPlacements || []).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-[#151520] p-6 text-center space-y-2">
                  <p className="text-xs font-bold text-white">No managed placements added yet</p>
                  <p className="text-xs text-zinc-400">
                    Click <strong className="text-white">Add Placement</strong> to configure a Popunder, Social Bar, Native Banner, Display Banner, or Smartlink with device, page, and frequency targeting.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {(config.managedPlacements || []).map((mp) => {
                    const isPreview = previewKey === mp.id;
                    const resolved = resolveAdsterraSnippet(
                      mp.adCode || (mp.format === 'direct_link' ? mp.smartlinkUrl : ''),
                      mp.placementId || '',
                      mp.format === 'social_bar' ? 'custom_html' : mp.format,
                      false
                    );
                    const hasPreview = Boolean(resolved.code.trim() || resolved.directLinkUrl);
                    return (
                      <div
                        key={mp.id}
                        className={`rounded-2xl border p-4 space-y-3 bg-[#151520] ${
                          mp.enabled ? 'border-[#C8F900]/45 shadow-sm' : 'border-white/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                            <input
                              type="text"
                              value={mp.name}
                              onChange={(e) => updateManagedPlacement(mp.id, { name: e.target.value })}
                              placeholder="Placement name"
                              className="bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-extrabold text-white min-w-[160px] flex-1 max-w-xs focus:outline-none focus:border-[#C8F900]"
                            />
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                mp.enabled
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                                  : 'bg-[#0B0B12] text-zinc-400 border border-white/10'
                              }`}
                            >
                              {mp.enabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {hasPreview && mp.format !== 'popunder' && mp.format !== 'social_bar' && (
                              <button
                                type="button"
                                onClick={() => setPreviewKey(isPreview ? null : mp.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 text-[#C8F900] text-[11px] font-bold"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                {isPreview ? 'Hide Test' : 'Test Preview'}
                              </button>
                            )}
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B0B12] border border-white/15 text-xs font-bold text-white cursor-pointer">
                              <input
                                type="checkbox"
                                checked={mp.enabled}
                                onChange={(e) => updateManagedPlacement(mp.id, { enabled: e.target.checked })}
                                className="accent-[#C8F900]"
                              />
                              {mp.enabled ? 'On' : 'Off'}
                            </label>
                            <button
                              type="button"
                              onClick={() => removeManagedPlacement(mp.id)}
                              title="Delete placement"
                              className="p-1.5 rounded-xl text-rose-400 hover:bg-rose-500/15 border border-transparent hover:border-rose-400/35"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Ad Format</label>
                            <select
                              value={mp.format}
                              onChange={(e) =>
                                updateManagedPlacement(mp.id, { format: e.target.value as AdsterraManagedFormat })
                              }
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                            >
                              {MANAGED_FORMATS.map((f) => (
                                <option key={f.value} value={f.value} className="bg-[#151520] text-white">
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Position</label>
                            <select
                              value={mp.position}
                              onChange={(e) =>
                                updateManagedPlacement(mp.id, { position: e.target.value as AdsterraPlacementKey })
                              }
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                            >
                              {POSITION_OPTIONS.filter((pos) =>
                                mp.format === 'popunder'
                                  ? pos.key === 'videos' || pos.key === 'song_download' || pos.key === 'video_download'
                                  : true
                              ).map((pos) => (
                                <option key={pos.key} value={pos.key} className="bg-[#151520] text-white">
                                  {pos.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Website / Domain ID</label>
                            {availableDomains.length > 0 ? (
                              <select
                                value={mp.domainId || ''}
                                onChange={(e) => updateManagedPlacement(mp.id, { domainId: e.target.value })}
                                className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white"
                              >
                                <option value="" className="bg-[#151520] text-white">Select domain...</option>
                                {availableDomains.map((d) => (
                                  <option key={d.id} value={String(d.id)} className="bg-[#151520] text-white">
                                    {d.title} (#{d.id})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={mp.domainId || ''}
                                onChange={(e) => updateManagedPlacement(mp.id, { domainId: e.target.value })}
                                placeholder="e.g. 123456"
                                className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500"
                              />
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Placement ID</label>
                            {availablePlacements.length > 0 ? (
                              <select
                                value={mp.placementId || ''}
                                onChange={(e) => {
                                  const selected = availablePlacements.find((p) => String(p.id) === e.target.value);
                                  updateManagedPlacement(mp.id, {
                                    placementId: e.target.value,
                                    ...(selected?.directUrl && !mp.smartlinkUrl ? { smartlinkUrl: selected.directUrl } : {}),
                                    ...(selected?.domainId ? { domainId: String(selected.domainId) } : {}),
                                  });
                                }}
                                className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white"
                              >
                                <option value="" className="bg-[#151520] text-white">Select or leave blank...</option>
                                {availablePlacements
                                  .filter((p) => !mp.domainId || String(p.domainId) === mp.domainId)
                                  .map((p) => (
                                    <option key={p.id} value={String(p.id)} className="bg-[#151520] text-white">
                                      {p.title} (#{p.id})
                                    </option>
                                  ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={mp.placementId || ''}
                                onChange={(e) => updateManagedPlacement(mp.id, { placementId: e.target.value })}
                                placeholder="Placement / Zone ID"
                                className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500"
                              />
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Device Targeting</label>
                            <select
                              value={mp.deviceTargeting}
                              onChange={(e) =>
                                updateManagedPlacement(mp.id, { deviceTargeting: e.target.value as DeviceTargeting })
                              }
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                            >
                              <option value="all" className="bg-[#151520] text-white">All Devices (Mobile &amp; Desktop)</option>
                              <option value="mobile" className="bg-[#151520] text-white">Mobile Only (Android / iPhone)</option>
                              <option value="desktop" className="bg-[#151520] text-white">Desktop Only</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Cooldown (Seconds)</label>
                            <input
                              type="number"
                              min={0}
                              max={3600}
                              value={mp.frequencySeconds}
                              onChange={(e) =>
                                updateManagedPlacement(mp.id, { frequencySeconds: Number(e.target.value) || 0 })
                              }
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">Max Per Session (0 = unlimited)</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={mp.maxPerSession}
                              onChange={(e) =>
                                updateManagedPlacement(mp.id, { maxPerSession: Number(e.target.value) || 0 })
                              }
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-zinc-200">Page Targeting</label>
                          <div className="flex flex-wrap gap-1.5">
                            {PAGE_TARGET_OPTIONS.map((pt) => {
                              const active = (mp.pageTargeting || ['all']).includes(pt.id);
                              return (
                                <button
                                  key={pt.id}
                                  type="button"
                                  onClick={() => toggleManagedPageTarget(mp, pt.id)}
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                                    active
                                      ? 'bg-[#C8F900] text-[#05050A] border-[#C8F900] font-extrabold'
                                      : 'bg-[#0B0B12] text-zinc-300 border-white/15 hover:bg-white/10'
                                  }`}
                                >
                                  {pt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">
                              Smartlink / Direct Link URL
                            </label>
                            <input
                              type="url"
                              value={mp.smartlinkUrl || ''}
                              onChange={(e) => updateManagedPlacement(mp.id, { smartlinkUrl: e.target.value })}
                              placeholder="https://..."
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-zinc-200 mb-1">
                              Actual Adsterra Script / HTML Code
                            </label>
                            <textarea
                              rows={2}
                              value={mp.adCode || ''}
                              onChange={(e) => updateManagedPlacement(mp.id, { adCode: e.target.value })}
                              placeholder="Paste Adsterra <script> snippet..."
                              className="w-full bg-[#0B0B12] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500"
                            />
                          </div>
                        </div>

                        {isPreview && hasPreview && (
                          <div className="border border-[#C8F900]/35 rounded-xl overflow-hidden bg-[#0B0B12]">
                            <div className="px-3 py-1.5 bg-[#151520] text-[11px] font-bold text-white border-b border-white/10">
                              Live Test Preview — {mp.name} ({mp.format})
                            </div>
                            {resolved.code.trim() ? (
                              <SandboxedAdCodeFrame
                                adCode={resolved.code}
                                title={`Preview ${mp.name}`}
                                adFormat={mp.format}
                              />
                            ) : (
                              <div className="p-3 bg-[#0B0B12] text-white flex items-center justify-between gap-3">
                                <span className="text-xs truncate text-zinc-300">{resolved.directLinkUrl}</span>
                                <a
                                  href={resolved.directLinkUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-3 py-1 rounded-full bg-[#C8F900] text-[#05050A] text-xs font-extrabold shrink-0"
                                >
                                  Open Link
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* SECTION C: Global Social Bar & Download-Only Popunder */}
        <section className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden">
          <button
            type="button"
            onClick={() => togglePanel('globalFormats')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition-colors"
          >
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#C8F900] shrink-0" />
              <span className="text-sm font-extrabold text-white">
                C. Global Social Bar, Download Popunder &amp; AdSense ID
              </span>
            </div>
            {openPanels.globalFormats ? <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />}
          </button>

          {openPanels.globalFormats && (
            <div className="p-4 md:p-5 border-t border-white/10 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-white/10 rounded-2xl p-4 space-y-3 bg-[#11111A]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-[#C8F900]" /> Social Bar Script
                      </h4>
                      <p className="text-[11px] text-zinc-400">Loaded once per session outside Admin and Profile pages.</p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-white cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(config.socialBarEnabled)}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            enabled: e.target.checked ? true : prev.enabled,
                            socialBarEnabled: e.target.checked,
                          }))
                        }
                        className="accent-[#C8F900]"
                      />
                      {config.socialBarEnabled ? 'Enabled' : 'Off'}
                    </label>
                  </div>
                  <input
                    type="text"
                    maxLength={128}
                    value={config.socialBarZoneId || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, socialBarZoneId: e.target.value }))}
                    placeholder="Social Bar Zone / Unit ID"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                  <textarea
                    rows={3}
                    value={config.socialBarCode || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, socialBarCode: e.target.value }))}
                    placeholder="Paste Adsterra Social Bar <script> snippet..."
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>

                <div className="border border-white/10 rounded-2xl p-4 space-y-3 bg-[#11111A]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#C8F900]" /> Popunder (All Video Sections &amp; Downloads)
                      </h4>
                      <p className="text-[11px] text-zinc-400">Runs across Videos, Video Download, Home/Feed/Artist/Podcast video cards, and download buttons. Never fires on Profile or Admin.</p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-white cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(config.popunderEnabled)}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            enabled: e.target.checked ? true : prev.enabled,
                            popunderEnabled: e.target.checked,
                          }))
                        }
                        className="accent-[#C8F900]"
                      />
                      {config.popunderEnabled ? 'Enabled' : 'Off'}
                    </label>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      maxLength={128}
                      value={config.popunderZoneId || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, popunderZoneId: e.target.value }))}
                      placeholder="Zone / Unit ID"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <input
                      type="url"
                      value={config.popunderUrl || ''}
                      onChange={(e) => setConfig((prev) => ({ ...prev, popunderUrl: e.target.value }))}
                      placeholder="Smartlink / Direct URL"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={config.popunderFrequencySeconds ?? 60}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          popunderFrequencySeconds: Math.max(0, Math.min(3600, Math.round(Number(e.target.value) || 0))),
                        }))
                      }
                      title="Cooldown in seconds"
                      placeholder="Cooldown (s)"
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={config.popunderCode || ''}
                    onChange={(e) => setConfig((prev) => ({ ...prev, popunderCode: e.target.value }))}
                    placeholder="Optional Popunder <script> snippet (download click only)"
                    className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                  />
                </div>
              </div>

              <div className="bg-[#11111A] border border-white/10 rounded-2xl p-4 space-y-1.5">
                <label className="block text-xs font-bold text-white">Google AdSense Client ID (Optional)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={googleAdSenseId}
                  onChange={(e) => setGoogleAdSenseId(e.target.value)}
                  placeholder="ca-pub-xxxxxxxxxxxxxxxx"
                  className="w-full max-w-md bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                />
              </div>
            </div>
          )}
        </section>

        {/* SECTION D: Quick Position Slots */}
        <section className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden">
          <button
            type="button"
            onClick={() => togglePanel('quickZones')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition-colors"
          >
            <span className="text-sm font-extrabold text-white flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#C8F900]" />
              D. Default Page Slot Overrides ({activeQuickCount}/{QUICK_ZONE_KEYS.length} Active)
            </span>
            {openPanels.quickZones ? <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />}
          </button>

          {openPanels.quickZones && (
            <div className="p-4 md:p-5 border-t border-white/10 grid grid-cols-1 gap-4">
              {POSITION_OPTIONS.filter((item) => QUICK_ZONE_KEYS.includes(item.key)).map((item) => {
                const pCfg = config.placements?.[item.key] || {
                  enabled: false,
                  zoneId: '',
                  format: item.defaultFormat,
                  adCode: '',
                  deviceTargeting: 'all' as DeviceTargeting,
                };
                const isPreviewOpen = previewKey === `quick_${item.key}`;
                const resolvedPreview = resolveAdsterraSnippet(
                  pCfg.adCode,
                  pCfg.zoneId,
                  pCfg.format || item.defaultFormat,
                  false
                );
                const hasPreviewSource = Boolean(resolvedPreview.code.trim() || resolvedPreview.directLinkUrl);
                return (
                  <div key={item.key} className="rounded-2xl border border-white/10 bg-[#11111A] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-extrabold text-white">{item.label}</p>
                        <p className="text-[11px] text-zinc-400">{item.locationNote}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {hasPreviewSource && (
                          <button
                            type="button"
                            onClick={() => setPreviewKey(isPreviewOpen ? null : `quick_${item.key}`)}
                            className="text-xs font-bold text-[#C8F900] hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> {isPreviewOpen ? 'Hide' : 'Preview'}
                          </button>
                        )}
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151520] border border-white/15 text-xs font-bold text-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(pCfg.enabled)}
                            onChange={(e) => updatePlacement(item.key, { enabled: e.target.checked })}
                            className="accent-[#C8F900]"
                          />
                          {pCfg.enabled ? 'Active' : 'Off'}
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <select
                        value={pCfg.format || item.defaultFormat}
                        onChange={(e) => updatePlacement(item.key, { format: e.target.value as AdvertisementFormat })}
                        className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      >
                        {ADSTERRA_FORMATS.map((fmt) => (
                          <option key={fmt.value} value={fmt.value} className="bg-[#151520] text-white">
                            {fmt.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={pCfg.zoneId || ''}
                        onChange={(e) => updatePlacement(item.key, { zoneId: e.target.value })}
                        placeholder="Zone / Placement ID"
                        className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                      <select
                        value={pCfg.deviceTargeting || 'all'}
                        onChange={(e) => updatePlacement(item.key, { deviceTargeting: e.target.value as DeviceTargeting })}
                        className="bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-[#C8F900]"
                      >
                        <option value="all" className="bg-[#151520] text-white">All Devices</option>
                        <option value="mobile" className="bg-[#151520] text-white">Mobile Only</option>
                        <option value="desktop" className="bg-[#151520] text-white">Desktop Only</option>
                      </select>
                    </div>

                    <textarea
                      rows={2}
                      value={pCfg.adCode || ''}
                      onChange={(e) => updatePlacement(item.key, { adCode: e.target.value })}
                      placeholder={`Paste Adsterra ${item.label} HTML/JS snippet...`}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />

                    {isPreviewOpen && hasPreviewSource && (
                      <div className="border border-[#C8F900]/30 rounded-xl overflow-hidden">
                        <SandboxedAdCodeFrame
                          adCode={resolvedPreview.code}
                          title={`Preview ${item.label}`}
                          adFormat={pCfg.format || item.defaultFormat}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* SECTION E: Other Ad Networks */}
        <section className="rounded-2xl border border-white/10 bg-[#0B0B12] overflow-hidden">
          <button
            type="button"
            onClick={() => togglePanel('otherNetworks')}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.04] transition-colors"
          >
            <span className="text-sm font-extrabold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#C8F900]" />
              E. Additional Ad Networks (AdMaven, HilltopAds, Google Ads &amp; AdMob)
            </span>
            {openPanels.otherNetworks ? <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />}
          </button>

          {openPanels.otherNetworks && (
            <div className="p-4 md:p-5 border-t border-white/10 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(
                [
                  { key: 'admaven' as const, name: 'AdMaven', subtitle: 'Pop-under (Download only) + banner', idLabel: 'Publisher / Tag ID', supportsPopunder: true },
                  { key: 'hilltopads' as const, name: 'HilltopAds', subtitle: 'Pop-under (Download only) + banner', idLabel: 'Zone / Source ID', supportsPopunder: true },
                  { key: 'googleAds' as const, name: 'Google Ads', subtitle: 'Display / Responsive script', idLabel: 'ca-pub-... or AW-...', supportsPopunder: true },
                  { key: 'admob' as const, name: 'AdMob', subtitle: 'Mobile app IDs', idLabel: 'ca-app-pub-...', supportsPopunder: false },
                ]
              ).map((net) => {
                const entry = adNetworks[net.key] || { enabled: false };
                return (
                  <div key={net.key} className="border border-white/10 rounded-2xl p-4 space-y-3 bg-[#11111A]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h5 className="text-xs font-extrabold text-white">{net.name}</h5>
                        <p className="text-[11px] text-zinc-400">{net.subtitle}</p>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-xs font-bold text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(entry.enabled)}
                          onChange={(e) => updateNetwork(net.key, { enabled: e.target.checked })}
                          className="accent-[#C8F900]"
                        />
                        {entry.enabled ? 'Active' : 'Off'}
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={net.key === 'admob' ? entry.appId || '' : entry.publisherId || ''}
                        onChange={(e) =>
                          updateNetwork(net.key, net.key === 'admob' ? { appId: e.target.value } : { publisherId: e.target.value })
                        }
                        placeholder={net.idLabel}
                        className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                      <input
                        type="text"
                        value={entry.unitId || ''}
                        onChange={(e) => updateNetwork(net.key, { unitId: e.target.value })}
                        placeholder="Unit / Zone ID"
                        className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                      />
                    </div>
                    {net.supportsPopunder && (
                      <div className="space-y-2 bg-[#0B0B12] border border-white/10 rounded-xl p-3">
                        <label className="inline-flex items-center gap-2 text-[11px] font-bold text-white cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(entry.popunderEnabled)}
                            onChange={(e) =>
                              updateNetwork(net.key, { enabled: e.target.checked ? true : entry.enabled, popunderEnabled: e.target.checked })
                            }
                            className="accent-[#C8F900]"
                          />
                          Download-only Popunder
                        </label>
                        <input
                          type="url"
                          value={entry.popunderUrl || ''}
                          onChange={(e) => updateNetwork(net.key, { popunderUrl: e.target.value })}
                          placeholder={`${net.name} Popunder / Direct URL`}
                          className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                        />
                        <textarea
                          rows={2}
                          value={entry.popunderCode || ''}
                          onChange={(e) => updateNetwork(net.key, { popunderCode: e.target.value })}
                          placeholder={`Optional ${net.name} popunder script`}
                          className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-1.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                        />
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={entry.bannerCode || ''}
                      onChange={(e) => updateNetwork(net.key, { bannerCode: e.target.value })}
                      placeholder={`Optional ${net.name} banner HTML/script`}
                      className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Save Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/10">
          <p className="text-xs text-zinc-400">
            Changes apply immediately across Zedvevo. All pop-under ads run strictly on Download buttons only.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold px-6 py-3 rounded-full text-xs shadow-md transition-colors shrink-0"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving Settings...' : 'Save Adsterra Monetisation'}
          </button>
        </div>
      </form>

      {showRevenueDashboard && <AdminAdsterraRevenueCard compact refreshTrigger={revenueSyncTrigger} />}
    </div>
  );
};
