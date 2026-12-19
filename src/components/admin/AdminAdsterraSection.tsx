import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Eye,
  Globe,
  Layers,
  Power,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import {
  AdvertisementFormat,
  AdNetworksConfig,
  AdsterraConfig,
  AdsterraPlacementConfig,
  AdsterraPlacementKey,
  SingleAdNetworkConfig,
} from '../../types';
import { resolveAdsterraSnippet, SandboxedAdCodeFrame } from '../AdSlot';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';

interface AdminAdsterraSectionProps {
  onSuccess: (message: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

const PLACEMENT_META: Array<{
  key: AdsterraPlacementKey;
  label: string;
  locationNote: string;
  defaultFormat: AdvertisementFormat;
}> = [
  {
    key: 'homepage_hero',
    label: 'Home Hero Banner',
    locationNote: 'Displays at the Hero Banner slot on the Home page.',
    defaultFormat: 'banner',
  },
  {
    key: 'music',
    label: 'Music',
    locationNote: 'Displays in the Music section without blocking audio playback.',
    defaultFormat: 'banner',
  },
  {
    key: 'videos',
    label: 'Videos',
    locationNote: 'Displays in the Videos feed without obstructing video playback.',
    defaultFormat: 'banner',
  },
  {
    key: 'podcasts',
    label: 'Podcasts',
    locationNote: 'Displays on the Podcasts directory and show pages.',
    defaultFormat: 'banner',
  },
  {
    key: 'between_listings',
    label: 'Between Content Listings',
    locationNote: 'Displays between sections, album rails, discovery grids, and feed listings.',
    defaultFormat: 'native_banner',
  },
];

const ADSTERRA_FORMATS: Array<{ value: AdvertisementFormat; label: string }> = [
  { value: 'banner', label: 'Banner (728x90 / 320x50 / 300x250)' },
  { value: 'native_banner', label: 'Native Banner (invoke.js + container)' },
  { value: 'display', label: 'Display Ad' },
  { value: 'responsive', label: 'Responsive Ad' },
  { value: 'direct_link', label: 'Direct Link / Smartlink' },
  { value: 'custom_html', label: 'Custom HTML / JS' },
];

function buildInitialConfig(
  cfg?: AdsterraConfig,
  legacyPubId?: string,
  legacyPopunderUrl?: string
): AdsterraConfig {
  const placements = cfg?.placements || {};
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
    popunderDownloadOnly: true,
    popunderFrequencySeconds:
      typeof cfg?.popunderFrequencySeconds === 'number' && Number.isFinite(cfg.popunderFrequencySeconds)
        ? Math.max(0, Math.min(3600, cfg.popunderFrequencySeconds))
        : 60,
    placements: {
      homepage_hero: {
        enabled: Boolean(placements.homepage_hero?.enabled),
        zoneId: placements.homepage_hero?.zoneId || '',
        format: placements.homepage_hero?.format || 'banner',
        adCode: placements.homepage_hero?.adCode || '',
      },
      music: {
        enabled: Boolean(placements.music?.enabled),
        zoneId: placements.music?.zoneId || '',
        format: placements.music?.format || 'banner',
        adCode: placements.music?.adCode || '',
      },
      videos: {
        enabled: Boolean(placements.videos?.enabled),
        zoneId: placements.videos?.zoneId || '',
        format: placements.videos?.format || 'banner',
        adCode: placements.videos?.adCode || '',
      },
      podcasts: {
        enabled: Boolean(placements.podcasts?.enabled),
        zoneId: placements.podcasts?.zoneId || '',
        format: placements.podcasts?.format || 'banner',
        adCode: placements.podcasts?.adCode || '',
      },
      between_listings: {
        enabled: Boolean(placements.between_listings?.enabled),
        zoneId: placements.between_listings?.zoneId || '',
        format: placements.between_listings?.format || 'native_banner',
        adCode: placements.between_listings?.adCode || '',
      },
    },
  };
}

export const AdminAdsterraSection: React.FC<AdminAdsterraSectionProps> = ({ onSuccess, onError }) => {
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
  const [previewKey, setPreviewKey] = useState<AdsterraPlacementKey | null>(null);
  const [saving, setSaving] = useState(false);

  const updateNetwork = (
    key: keyof AdNetworksConfig,
    patch: Partial<SingleAdNetworkConfig>
  ) => {
    setAdNetworks((prev) => ({
      ...prev,
      [key]: {
        enabled: false,
        ...(prev[key] || {}),
        ...patch,
      },
    }));
  };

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

  const updatePlacement = (key: AdsterraPlacementKey, patch: Partial<AdsterraPlacementConfig>) => {
    setConfig((prev) => {
      const current = prev.placements?.[key] || { enabled: false, zoneId: '', format: 'banner', adCode: '' };
      return {
        ...prev,
        enabled: patch.enabled ? true : prev.enabled,
        placements: {
          ...(prev.placements || {}),
          [key]: {
            ...current,
            ...patch,
          },
        },
      };
    });
  };

  const enabledPlacementsCount = PLACEMENT_META.filter(
    (item) => config.placements?.[item.key]?.enabled && (config.placements?.[item.key]?.adCode?.trim() || config.placements?.[item.key]?.zoneId?.trim())
  ).length;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanedPlacements: Partial<Record<AdsterraPlacementKey, AdsterraPlacementConfig>> = {};
      for (const item of PLACEMENT_META) {
        const entry = config.placements?.[item.key];
        cleanedPlacements[item.key] = {
          enabled: Boolean(entry?.enabled),
          zoneId: (entry?.zoneId || '').trim(),
          format: entry?.format || item.defaultFormat,
          adCode: (entry?.adCode || '').trim(),
        };
      }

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
        popunderDownloadOnly: true,
        popunderFrequencySeconds: Number.isFinite(Number(config.popunderFrequencySeconds))
          ? Math.max(0, Math.min(3600, Math.round(Number(config.popunderFrequencySeconds))))
          : 60,
        placements: cleanedPlacements,
      };

      await adminSaveSettings({
        adsterraPublisherId: payload.publisherId,
        adsterraPopunderUrl: payload.popunderUrl,
        adsterraConfig: payload,
        adNetworksConfig: adNetworks,
        googleAdSenseClientId: googleAdSenseId.trim(),
      });
      onSuccess('Ad networks (Adsterra, AdMaven, HilltopAds, AdMob, Google Ads) saved to Firebase.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save Adsterra integration settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="adsterra-integration-settings" onSubmit={handleSave} className="ios-card p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DCE6F2] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-4 h-4 text-[#236BCE]" />
            <h3 className="font-display font-extrabold text-base text-[#071B3A]">
              Adsterra Integration Settings
            </h3>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                config.enabled
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-[#F5F7FA] text-[#5A6B82] border border-[#DCE6F2]'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              {config.enabled ? `Enabled · ${enabledPlacementsCount}/5 Zones` : 'Disabled'}
            </span>
          </div>
          <p className="text-xs text-[#5A6B82]">
            Paste your Adsterra HTML/JavaScript ad codes, Publisher ID, and Ad Unit / Zone IDs for production delivery on{' '}
            <span className="font-semibold text-[#071B3A]">zedvevo.xyz</span>. Scripts are deduplicated and never block video, music, or navigation.
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl border border-[#DCE6F2] bg-[#F5F7FA] cursor-pointer shrink-0">
          <Power className={`w-4 h-4 ${config.enabled ? 'text-emerald-600' : 'text-[#5A6B82]'}`} />
          <span className="text-xs font-bold text-[#071B3A]">
            {config.enabled ? 'Adsterra Active' : 'Enable Adsterra'}
          </span>
          <input
            type="checkbox"
            checked={Boolean(config.enabled)}
            onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
            className="accent-[#236BCE] w-4 h-4"
          />
        </label>
      </div>

      {/* Publisher ID & Google AdSense */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-4 space-y-1.5">
          <label className="block text-[11px] font-bold text-[#071B3A]">
            Adsterra Publisher ID
          </label>
          <input
            type="text"
            maxLength={64}
            value={config.publisherId || ''}
            onChange={(e) => setConfig((prev) => ({ ...prev, publisherId: e.target.value }))}
            placeholder="e.g. 3074779"
            className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] font-mono"
          />
          <p className="text-[11px] text-[#5A6B82]">
            Live revenue pulls via server-side <span className="font-mono">ADSTERRA_API_KEY</span> and appears in Overview &amp; Analytics.
          </p>
        </div>

        <div className="bg-[#F5F7FA] border border-[#DCE6F2] rounded-2xl p-4 space-y-1.5">
          <label className="block text-[11px] font-bold text-[#071B3A]">
            Google AdSense Client ID (Optional)
          </label>
          <input
            type="text"
            maxLength={64}
            value={googleAdSenseId}
            onChange={(e) => setGoogleAdSenseId(e.target.value)}
            placeholder="ca-pub-xxxxxxxxxxxxxxxx"
            className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238] font-mono"
          />
          <p className="text-[11px] text-[#5A6B82]">
            Preserved alongside Adsterra for Google AdSense campaigns.
          </p>
        </div>
      </div>

      {/* Global Non-Blocking Formats: Social Bar & Popunder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-[#DCE6F2] rounded-2xl p-4 space-y-3 bg-white">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#236BCE]" /> Social Bar Script (Global)
              </h4>
              <p className="text-[11px] text-[#5A6B82]">
                Loaded once per session outside admin pages.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071B3A] cursor-pointer">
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
                className="accent-[#236BCE]"
              />
              {config.socialBarEnabled ? 'Enabled' : 'Disabled'}
            </label>
          </div>
          <input
            type="text"
            maxLength={128}
            value={config.socialBarZoneId || ''}
            onChange={(e) => setConfig((prev) => ({ ...prev, socialBarZoneId: e.target.value }))}
            placeholder="Social Bar Ad Unit / Zone ID (optional)"
            className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
          />
          <textarea
            rows={3}
            value={config.socialBarCode || ''}
            onChange={(e) => setConfig((prev) => ({ ...prev, socialBarCode: e.target.value }))}
            placeholder={`Paste complete Adsterra Social Bar code (<script type="text/javascript" src="https://..."></script>)`}
            className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
          />
        </div>

        <div className="border border-[#DCE6F2] rounded-2xl p-4 space-y-3 bg-white">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-[#071B3A] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#236BCE]" /> Pop-under (Final Download Button Only)
              </h4>
              <p className="text-[11px] text-[#5A6B82]">
                Triggered ONLY when a listener clicks the final Download button — never on Play, navigation, or format selection. Blocked pop-ups never stop downloading.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071B3A] cursor-pointer">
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
                className="accent-[#236BCE]"
              />
              {config.popunderEnabled ? 'Enabled' : 'Disabled'}
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              maxLength={128}
              value={config.popunderZoneId || ''}
              onChange={(e) => {
                const val = e.target.value;
                setConfig((prev) => {
                  const hadAny = Boolean(
                    prev.popunderUrl?.trim() || prev.popunderCode?.trim() || prev.popunderZoneId?.trim()
                  );
                  const shouldAutoEnable = !hadAny && Boolean(val.trim());
                  return {
                    ...prev,
                    enabled: shouldAutoEnable ? true : prev.enabled,
                    popunderEnabled: shouldAutoEnable ? true : prev.popunderEnabled,
                    popunderZoneId: val,
                  };
                });
              }}
              placeholder="Popunder Zone / Unit ID"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
            />
            <input
              type="url"
              value={config.popunderUrl || ''}
              onChange={(e) => {
                const val = e.target.value;
                setConfig((prev) => {
                  const hadAny = Boolean(
                    prev.popunderUrl?.trim() || prev.popunderCode?.trim() || prev.popunderZoneId?.trim()
                  );
                  const shouldAutoEnable = !hadAny && Boolean(val.trim());
                  return {
                    ...prev,
                    enabled: shouldAutoEnable ? true : prev.enabled,
                    popunderEnabled: shouldAutoEnable ? true : prev.popunderEnabled,
                    popunderUrl: val,
                  };
                });
              }}
              placeholder="Direct Link / Popunder URL (https://...)"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
            />
            <input
              type="number"
              min={0}
              max={3600}
              value={config.popunderFrequencySeconds ?? 60}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                setConfig((prev) => ({
                  ...prev,
                  popunderFrequencySeconds: Number.isFinite(parsed)
                    ? Math.max(0, Math.min(3600, Math.round(parsed)))
                    : 60,
                }));
              }}
              placeholder="Cooldown (sec)"
              title="Minimum seconds between pop-under triggers per session (0 = every download)"
              className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs text-[#142238]"
            />
          </div>
          <textarea
            rows={2}
            value={config.popunderCode || ''}
            onChange={(e) => {
              const val = e.target.value;
              setConfig((prev) => {
                const hadAny = Boolean(
                  prev.popunderUrl?.trim() || prev.popunderCode?.trim() || prev.popunderZoneId?.trim()
                );
                const shouldAutoEnable = !hadAny && Boolean(val.trim());
                return {
                  ...prev,
                  enabled: shouldAutoEnable ? true : prev.enabled,
                  popunderEnabled: shouldAutoEnable ? true : prev.popunderEnabled,
                  popunderCode: val,
                };
              });
            }}
            placeholder="Optional Adsterra Popunder <script> URL or snippet (invoked strictly on final Download click)"
            className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
          />
          {!config.popunderEnabled &&
            Boolean(config.popunderCode?.trim() || config.popunderUrl?.trim()) && (
              <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Pop-under code/URL is entered, but the Pop-under toggle above is currently Disabled. Enable it and save to run pop-unders on Download buttons.
              </p>
            )}
        </div>
      </div>

      {/* Placement Controls */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display font-extrabold text-sm text-[#071B3A] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#236BCE]" />
            Placement Controls &amp; Adsterra Unit Codes
          </h4>
          <span className="text-[11px] font-semibold text-[#5A6B82]">
            Enable, edit, or pause each placement independently
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {PLACEMENT_META.map((item) => {
            const pCfg = config.placements?.[item.key] || {
              enabled: false,
              zoneId: '',
              format: item.defaultFormat,
              adCode: '',
            };
            const isPreviewOpen = previewKey === item.key;
            const resolvedPreview = resolveAdsterraSnippet(
              pCfg.adCode,
              pCfg.zoneId,
              pCfg.format || item.defaultFormat,
              false
            );
            const hasPreviewSource = Boolean(resolvedPreview.code.trim() || resolvedPreview.directLinkUrl);
            return (
              <div
                key={item.key}
                className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                  pCfg.enabled
                    ? 'border-[#236BCE]/40 bg-[#F9FBFF]'
                    : 'border-[#DCE6F2] bg-[#F5F7FA]/60'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-[#071B3A]">{item.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                          pCfg.enabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-white text-[#5A6B82] border border-[#DCE6F2]'
                        }`}
                      >
                        {pCfg.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A6B82] mt-0.5">{item.locationNote}</p>
                  </div>

                  <div className="flex items-center gap-3">
                    {hasPreviewSource && (
                      <button
                        type="button"
                        onClick={() => setPreviewKey(isPreviewOpen ? null : item.key)}
                        className="text-[11px] font-bold text-[#236BCE] hover:underline inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {isPreviewOpen ? 'Hide Preview' : 'Live Preview'}
                      </button>
                    )}
                    {(pCfg.adCode?.trim() || pCfg.zoneId?.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isPreviewOpen) setPreviewKey(null);
                          updatePlacement(item.key, { enabled: false, zoneId: '', adCode: '' });
                        }}
                        className="text-[11px] font-bold text-[#5A6B82] hover:text-[#071B3A]"
                      >
                        Clear
                      </button>
                    )}
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-[#DCE6F2] text-xs font-bold text-[#071B3A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pCfg.enabled)}
                        onChange={(e) => updatePlacement(item.key, { enabled: e.target.checked })}
                        className="accent-[#236BCE]"
                      />
                      {pCfg.enabled ? 'Active' : 'Enable'}
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-[#5A6B82] mb-1">
                      Ad Format
                    </label>
                    <select
                      value={pCfg.format || item.defaultFormat}
                      onChange={(e) =>
                        updatePlacement(item.key, { format: e.target.value as AdvertisementFormat })
                      }
                      className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-semibold text-[#142238]"
                    >
                      {ADSTERRA_FORMATS.map((fmt) => (
                        <option key={fmt.value} value={fmt.value}>
                          {fmt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-[#5A6B82] mb-1">
                      Ad Unit / Zone ID
                    </label>
                    <input
                      type="text"
                      maxLength={128}
                      value={pCfg.zoneId || ''}
                      onChange={(e) => updatePlacement(item.key, { zoneId: e.target.value })}
                      placeholder="e.g. a1b2c3d4e5f6... or Zone ID"
                      className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#5A6B82] mb-1 flex items-center gap-1">
                    <Code2 className="w-3 h-3 text-[#236BCE]" />
                    Complete Adsterra Ad Code (HTML / JavaScript)
                  </label>
                  <textarea
                    rows={3}
                    value={pCfg.adCode || ''}
                    onChange={(e) => updatePlacement(item.key, { adCode: e.target.value })}
                    placeholder={`Paste complete Adsterra ${item.label} HTML/JS snippet (atOptions + invoke.js, Native Banner container, or Direct Link)...`}
                    className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                  />
                </div>

                {isPreviewOpen && hasPreviewSource && (
                  <div className="border border-[#236BCE]/30 rounded-2xl overflow-hidden bg-white">
                    <div className="px-3 py-1.5 bg-[#EDF3FC] text-[10px] font-bold text-[#071B3A]">
                      Adsterra Preview — {item.label} ({pCfg.format || item.defaultFormat})
                    </div>
                    {resolvedPreview.code.trim() ? (
                      <SandboxedAdCodeFrame
                        adCode={resolvedPreview.code}
                        title={`Adsterra ${item.label}`}
                        adFormat={pCfg.format || item.defaultFormat}
                      />
                    ) : (
                      <div className="p-4 bg-[#071B3A] text-white flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#8FB8FF]">Adsterra Direct Link</p>
                          <p className="text-xs truncate text-blue-100">{resolvedPreview.directLinkUrl}</p>
                        </div>
                        <a
                          href={resolvedPreview.directLinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-[#236BCE] text-white text-xs font-bold shrink-0"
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
      </div>

      {/* Multi-Network Configuration: AdMaven, HilltopAds, AdMob, Google Ads */}
      <div className="space-y-3 pt-2 border-t border-[#DCE6F2]">
        <div className="space-y-0.5">
          <h4 className="font-display font-extrabold text-sm text-[#071B3A] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#236BCE]" />
            Additional Ad Networks (AdMaven, HilltopAds, AdMob &amp; Google Ads)
          </h4>
          <p className="text-[11px] text-[#5A6B82]">
            All pop-under ads across every network trigger strictly under Music &amp; Video Download buttons only.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(
            [
              {
                key: 'admaven' as const,
                name: 'AdMaven',
                subtitle: 'Pop-under (Music & Video Download buttons only) + optional banner snippet',
                idLabel: 'AdMaven Publisher ID / Tag ID',
                supportsPopunder: true,
              },
              {
                key: 'hilltopads' as const,
                name: 'HilltopAds',
                subtitle: 'Pop-under (Music & Video Download buttons only) + optional banner snippet',
                idLabel: 'HilltopAds Zone / Source ID',
                supportsPopunder: true,
              },
              {
                key: 'googleAds' as const,
                name: 'Google Ads',
                subtitle: 'Display / Responsive script & optional download-only direct link',
                idLabel: 'Google Ads / AdSense ID (ca-pub-... or AW-...)',
                supportsPopunder: true,
              },
              {
                key: 'admob' as const,
                name: 'AdMob',
                subtitle: 'Mobile App ID & Ad Unit IDs (used in native Android/iOS wrappers; web uses display networks above)',
                idLabel: 'AdMob App ID (ca-app-pub-xxxxxxxxxxxxxxxx~yyyyyyyyyy)',
                supportsPopunder: false,
              },
            ]
          ).map((net) => {
            const entry = adNetworks[net.key] || { enabled: false };
            return (
              <div
                key={net.key}
                className="border border-[#DCE6F2] rounded-2xl p-4 space-y-3 bg-[#F9FBFE]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h5 className="text-xs font-extrabold text-[#071B3A]">{net.name}</h5>
                    <p className="text-[11px] text-[#5A6B82]">{net.subtitle}</p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071B3A] cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={Boolean(entry.enabled)}
                      onChange={(e) => updateNetwork(net.key, { enabled: e.target.checked })}
                      className="accent-[#236BCE]"
                    />
                    {entry.enabled ? 'Active' : 'Off'}
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={net.key === 'admob' ? entry.appId || '' : entry.publisherId || ''}
                    onChange={(e) =>
                      updateNetwork(
                        net.key,
                        net.key === 'admob' ? { appId: e.target.value } : { publisherId: e.target.value }
                      )
                    }
                    placeholder={net.idLabel}
                    className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                  />
                  <input
                    type="text"
                    value={entry.unitId || ''}
                    onChange={(e) => updateNetwork(net.key, { unitId: e.target.value })}
                    placeholder={net.key === 'admob' ? 'Ad Unit ID (ca-app-pub-.../...)' : 'Zone / Slot / Unit ID'}
                    className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                  />
                </div>

                {net.supportsPopunder && (
                  <div className="space-y-2 bg-white border border-[#DCE6F2] rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#071B3A]">
                        Pop-under (Music &amp; Video Download Buttons Only)
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#142238] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(entry.popunderEnabled)}
                          onChange={(e) =>
                            updateNetwork(net.key, {
                              enabled: e.target.checked ? true : entry.enabled,
                              popunderEnabled: e.target.checked,
                            })
                          }
                          className="accent-[#236BCE]"
                        />
                        Enable
                      </label>
                    </div>
                    <input
                      type="url"
                      value={entry.popunderUrl || ''}
                      onChange={(e) => updateNetwork(net.key, { popunderUrl: e.target.value })}
                      placeholder={`${net.name} Pop-under / Direct Link URL (https://...)`}
                      className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs text-[#142238]"
                    />
                    <textarea
                      rows={2}
                      value={entry.popunderCode || ''}
                      onChange={(e) => updateNetwork(net.key, { popunderCode: e.target.value })}
                      placeholder={`Optional ${net.name} pop-under <script> snippet (runs only on Music/Video Download click)`}
                      className="w-full bg-[#F5F7FA] border border-[#DCE6F2] rounded-xl px-3 py-1.5 text-xs font-mono text-[#142238]"
                    />
                  </div>
                )}

                <textarea
                  rows={2}
                  value={entry.bannerCode || ''}
                  onChange={(e) => updateNetwork(net.key, { bannerCode: e.target.value })}
                  placeholder={
                    net.key === 'admob'
                      ? 'Optional web fallback AdSense / HTML code (optional)'
                      : `Optional ${net.name} banner / display HTML or <script> snippet`
                  }
                  className="w-full bg-white border border-[#DCE6F2] rounded-xl px-3 py-2 text-xs font-mono text-[#142238]"
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DCE6F2]">
        <p className="text-[11px] text-[#5A6B82]">
          Changes apply immediately across Zedvevo. All pop-under ads run strictly under Music &amp; Video Download buttons only.
        </p>
        <button
          type="submit"
          disabled={saving}
          className="bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-60 text-white font-bold px-6 py-2.5 rounded-xl text-xs transition-colors"
        >
          {saving ? 'Saving Ad Network Settings...' : 'Save All Ad Network Settings'}
        </button>
      </div>
    </form>
  );
};
