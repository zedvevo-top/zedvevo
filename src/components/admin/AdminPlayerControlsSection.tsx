import React, { useEffect, useState } from 'react';
import { Tv, Upload, Download, Play, ThumbsUp, Eye, Sparkles } from 'lucide-react';
import { useZedvevo } from '../../context/ZedvevoContext';
import { uploadDeviceFile } from '../../services/uploadService';
import { SmartImage } from '../SmartImage';
import {
  formatCompactMetric,
  formatLikesMetric,
  formatViewsMetric,
} from '../../utils/formatMetrics';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';

interface AdminPlayerControlsSectionProps {
  onSuccess: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

const ALL_REC_CATEGORIES = ['Up Next', 'Related', 'Top Zambian', 'Trending', 'More Videos'];

export const AdminPlayerControlsSection: React.FC<AdminPlayerControlsSectionProps> = ({
  onSuccess,
  onError,
}) => {
  const { adminSettings, videos, adminSaveSettings, adminSetVideoFlags } = useZedvevo();

  const [brandName, setBrandName] = useState(adminSettings.playerBrandName || 'Zedvevo');
  const [logoUrl, setLogoUrl] = useState(adminSettings.playerLogoUrl || '');
  const [primaryColor, setPrimaryColor] = useState(adminSettings.playerPrimaryColor || '#071B3A');
  const [accentColor, setAccentColor] = useState(adminSettings.playerAccentColor || '#236BCE');
  const [autoplayDefault, setAutoplayDefault] = useState(adminSettings.playerAutoplayDefault !== false);
  const [showDownloadMenu, setShowDownloadMenu] = useState(adminSettings.playerShowDownloadMenu !== false);
  const [defaultDownloadsEnabled, setDefaultDownloadsEnabled] = useState(
    adminSettings.playerDefaultDownloadsEnabled !== false
  );
  const [showHomeSection, setShowHomeSection] = useState(adminSettings.playerShowHomeSection !== false);
  const [recCategories, setRecCategories] = useState<string[]>(
    adminSettings.playerRecommendationCategories?.length
      ? adminSettings.playerRecommendationCategories
      : ALL_REC_CATEGORIES
  );
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  useEffect(() => {
    setBrandName(adminSettings.playerBrandName || 'Zedvevo');
    setLogoUrl(adminSettings.playerLogoUrl || '');
    setPrimaryColor(adminSettings.playerPrimaryColor || '#071B3A');
    setAccentColor(adminSettings.playerAccentColor || '#236BCE');
    setAutoplayDefault(adminSettings.playerAutoplayDefault !== false);
    setShowDownloadMenu(adminSettings.playerShowDownloadMenu !== false);
    setDefaultDownloadsEnabled(adminSettings.playerDefaultDownloadsEnabled !== false);
    setShowHomeSection(adminSettings.playerShowHomeSection !== false);
    if (adminSettings.playerRecommendationCategories?.length) {
      setRecCategories(adminSettings.playerRecommendationCategories);
    }
  }, [adminSettings]);

  const handleToggleRecCategory = (cat: string) => {
    setRecCategories((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((c) => c !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const handleSavePlayerSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await adminSaveSettings({
        playerBrandName: brandName.trim() || 'Zedvevo',
        playerLogoUrl: logoUrl.trim(),
        playerPrimaryColor: primaryColor,
        playerAccentColor: accentColor,
        playerAutoplayDefault: autoplayDefault,
        playerShowDownloadMenu: showDownloadMenu,
        playerDefaultDownloadsEnabled: defaultDownloadsEnabled,
        playerShowHomeSection: showHomeSection,
        playerRecommendationCategories: recCategories,
      });
      onSuccess('Video player branding, colors, autoplay, download permissions, and recommendations saved.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (err) {
      onError(err, 'Failed to save video player settings.');
    } finally {
      setSaving(false);
    }
  };

  const totalViews = videos.reduce((sum, v) => sum + (v.views || 0), 0);
  const totalLikes = videos.reduce((sum, v) => sum + (v.likes || 0), 0);
  const downloadableCount = videos.filter((v) => v.sourceType === 'device' && v.downloadPermitted !== false).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="ios-card p-4">
          <p className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
            <Play className="w-3.5 h-3.5 text-[#C8F900]" /> Catalog Videos
          </p>
          <p className="text-2xl font-extrabold text-white mt-1 tabular-nums">{videos.length}</p>
        </div>
        <div className="ios-card p-4">
          <p className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#C8F900]" /> Total Video Views
          </p>
          <p className="text-2xl font-extrabold text-white mt-1 tabular-nums">{formatCompactMetric(totalViews)}</p>
        </div>
        <div className="ios-card p-4">
          <p className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
            <ThumbsUp className="w-3.5 h-3.5 text-[#C8F900]" /> Total Video Likes
          </p>
          <p className="text-2xl font-extrabold text-white mt-1 tabular-nums">{formatCompactMetric(totalLikes)}</p>
        </div>
        <div className="ios-card p-4">
          <p className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5 text-[#C8F900]" /> Downloadable Uploads
          </p>
          <p className="text-2xl font-extrabold text-[#C8F900] mt-1 tabular-nums">{downloadableCount}</p>
        </div>
      </div>

      <form onSubmit={handleSavePlayerSettings} className="ios-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-extrabold text-base text-white flex items-center gap-2">
              <Tv className="w-5 h-5 text-[#C8F900]" /> Video Player Branding, Colors &amp; Controls
            </h3>
            <p className="text-xs text-zinc-400">
              Customize Zedvevo Video Player theme colors, logo, default autoplay, download permissions, and Up Next categories in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPrimaryColor('#05050A');
              setAccentColor('#C8F900');
            }}
            className="text-xs font-bold text-[#C8F900] hover:underline"
          >
            Reset Obsidian &amp; Lime
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-200 mb-1">Player Brand Name</label>
            <input
              type="text"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="w-full bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#C8F900]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-200 mb-1">Player Logo URL</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://... or upload logo"
                className="flex-1 bg-[#151520] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8F900]"
              />
              <label className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1 shrink-0">
                <Upload className="w-3.5 h-3.5 text-[#C8F900]" /> {uploadingLogo ? 'Uploading...' : 'Upload'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setUploadingLogo(true);
                    try {
                      const up = await uploadDeviceFile(f);
                      setLogoUrl(up.url);
                      onSuccess('Player logo uploaded.');
                    } catch (err) {
                      onError(err, 'Failed to upload player logo.');
                    } finally {
                      setUploadingLogo(false);
                    }
                  }}
                />
              </label>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-200">Player Primary Surface</span>
            <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer bg-transparent border-0" />
          </div>
          <div className="bg-[#151520] rounded-2xl p-3 border border-white/10 flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-200">Player Electric Accent</span>
            <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-10 h-8 rounded cursor-pointer bg-transparent border-0" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              label: 'Default Autoplay Next Video',
              desc: 'Automatically play next recommended video when current playback finishes.',
              val: autoplayDefault,
              set: setAutoplayDefault,
            },
            {
              label: 'Show Floating Download Menu',
              desc: 'Display the glass Download button on the Zedvevo Video Player.',
              val: showDownloadMenu,
              set: setShowDownloadMenu,
            },
            {
              label: 'Allow Authorized Video Downloads',
              desc: 'Allow MP4 / MP3 downloads on permitted Zedvevo creator uploads.',
              val: defaultDownloadsEnabled,
              set: setDefaultDownloadsEnabled,
            },
            {
              label: 'Show Trending Videos on Homepage',
              desc: 'Toggle visibility of the Trending Videos showcase on the homepage.',
              val: showHomeSection,
              set: setShowHomeSection,
            },
          ].map((item) => (
            <div key={item.label} className="p-3.5 rounded-2xl bg-[#151520] border border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white">{item.label}</p>
                <p className="text-[11px] text-zinc-400">{item.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => item.set(!item.val)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0 ${
                  item.val ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-300' : 'bg-[#0B0B12] border border-white/15 text-zinc-400'
                }`}
              >
                {item.val ? 'ON' : 'OFF'}
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-bold text-zinc-200">Recommendation Carousel Categories</label>
          <div className="flex flex-wrap gap-2">
            {ALL_REC_CATEGORIES.map((cat) => {
              const active = recCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleToggleRecCategory(cat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                    active ? 'bg-[#C8F900] text-[#05050A] border-[#C8F900] font-extrabold' : 'bg-[#151520] text-zinc-300 border-white/15 hover:bg-white/10'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="bg-[#C8F900] hover:bg-[#D4FF26] disabled:opacity-60 text-[#05050A] font-extrabold px-6 py-2.5 rounded-full text-xs inline-flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {saving ? 'Saving Video Player Settings...' : 'Save Video Player Controls'}
        </button>
      </form>

      {/* Per-Video Download Permissions & Real-Time Engagement Table */}
      <div className="ios-card p-6 space-y-3">
        <h4 className="font-display font-extrabold text-base text-white">
          Catalog Video Permissions &amp; Live Statistics ({videos.length})
        </h4>
        <div className="divide-y divide-white/10 max-h-96 overflow-y-auto">
          {videos.map((v) => (
            <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <SmartImage
                  src={v.thumbnailUrl}
                  alt={v.title}
                  youtubeId={v.youtubeId}
                  fallbackType="video"
                  className="w-16 h-10 rounded-lg object-cover shrink-0 border border-white/10"
                />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">{v.title}</p>
                  <p className="text-[11px] text-zinc-400 tabular-nums">
                    {v.artistName} · {v.sourceType.toUpperCase()} · {formatViewsMetric(v.views)} · {formatLikesMetric(v.likes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminSetVideoFlags(v.id, { downloadPermitted: v.downloadPermitted === false });
                      onSuccess(`Updated download permission for "${v.title}".`);
                    } catch (err) {
                      onError(err, 'Failed to update download permission.');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    v.downloadPermitted !== false && v.sourceType === 'device'
                      ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-300'
                      : 'bg-[#151520] border border-white/10 text-zinc-400'
                  }`}
                >
                  {v.sourceType === 'youtube'
                    ? 'YouTube Stream'
                    : v.downloadPermitted !== false
                      ? 'Download Allowed'
                      : 'Stream Only'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminSetVideoFlags(v.id, { featured: !v.featured });
                      onSuccess(`Updated featured flag for "${v.title}".`);
                    } catch (err) {
                      onError(err, 'Failed to update featured flag.');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                    v.featured
                      ? 'bg-[#C8F900] text-[#05050A] font-extrabold'
                      : 'bg-[#151520] border border-white/10 text-zinc-300'
                  }`}
                >
                  Featured
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
