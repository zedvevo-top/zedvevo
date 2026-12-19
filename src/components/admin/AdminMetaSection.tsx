import React, { useEffect, useState } from 'react';
import {
  Share2,
  Key,
  Save,
  Wifi,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  RotateCcw,
  Info,
} from 'lucide-react';
import { useZedvevo, buildPublicShareUrl, makeContentSlug } from '../../context/ZedvevoContext';
import { triggerPostSaveRefresh } from '../../utils/refreshHelper';
import {
  fetchAdminMetaConfig,
  fetchAdminMetaHistory,
  publishToMetaFacebookPage,
  retryAdminMetaPublish,
  saveAdminMetaConfig,
  scheduleMetaFacebookPost,
  testAdminMetaConnection,
} from '../../services/downloadMetaService';
import type { MetaAdminConfig, MetaPublishHistoryItem } from '../../types';

export const AdminMetaSection: React.FC = () => {
  const { tracks, videos } = useZedvevo();
  const [config, setConfig] = useState<MetaAdminConfig | null>(null);
  const [history, setHistory] = useState<MetaPublishHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [pageId, setPageId] = useState('');
  const [pageAccessToken, setPageAccessToken] = useState('');
  const [userAccessToken, setUserAccessToken] = useState('');
  const [webhookVerifyToken, setWebhookVerifyToken] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [sharingEnabled, setSharingEnabled] = useState(true);
  const [storiesEnabled, setStoriesEnabled] = useState(true);
  const [reelsEnabled, setReelsEnabled] = useState(false);
  const [autoPromptPublish, setAutoPromptPublish] = useState(true);
  const [autoPublishSongs, setAutoPublishSongs] = useState(false);
  const [autoPublishVideos, setAutoPublishVideos] = useState(false);
  const [defaultCaptionTemplate, setDefaultCaptionTemplate] = useState(
    'New release on Zedvevo! {title} by {artist}. Stream now:'
  );

  const [selectedMediaKey, setSelectedMediaKey] = useState('');
  const [postType, setPostType] = useState<'feed' | 'photo' | 'video'>('photo');
  const [caption, setCaption] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/meta/webhook` : 'https://zedvevo.xyz/api/meta/webhook';

  const loadAll = async () => {
    setLoading(true);
    setErr('');
    try {
      const [cfg, hist] = await Promise.all([
        fetchAdminMetaConfig(),
        fetchAdminMetaHistory(),
      ]);
      setConfig(cfg);
      setHistory(hist);
      setAppId(cfg.appId || '');
      setPageId(cfg.pageId || '');
      setEnabled(cfg.enabled !== false);
      setSharingEnabled(cfg.sharingEnabled !== false);
      setStoriesEnabled(cfg.storiesEnabled !== false);
      setReelsEnabled(Boolean(cfg.reelsEnabled));
      setAutoPromptPublish(cfg.autoPromptPublish !== false);
      setAutoPublishSongs(Boolean(cfg.autoPublishSongs));
      setAutoPublishVideos(Boolean(cfg.autoPublishVideos));
      if (cfg.defaultCaptionTemplate) setDefaultCaptionTemplate(cfg.defaultCaptionTemplate);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load Meta Facebook settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const res = await saveAdminMetaConfig({
        enabled,
        appId,
        ...(appSecret.trim() ? { appSecret } : {}),
        pageId,
        ...(pageAccessToken.trim() ? { pageAccessToken } : {}),
        ...(userAccessToken.trim() ? { userAccessToken } : {}),
        ...(webhookVerifyToken.trim() ? { webhookVerifyToken } : {}),
        sharingEnabled,
        storiesEnabled,
        reelsEnabled,
        autoPromptPublish,
        autoPublishSongs,
        autoPublishVideos,
        defaultCaptionTemplate,
      });
      setConfig(res.config);
      setAppSecret('');
      setPageAccessToken('');
      setUserAccessToken('');
      setWebhookVerifyToken('');
      setMsg(res.persistenceWarning || 'Meta Facebook settings encrypted and saved securely.');
      triggerPostSaveRefresh({ delayMs: 900 });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save Meta configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setMsg('');
    setErr('');
    try {
      const res = await testAdminMetaConnection();
      if (res.config) setConfig(res.config);
      if (res.ok) {
        setMsg(
          `${res.message}${typeof res.fanCount === 'number' ? ` (${res.fanCount.toLocaleString()} followers)` : ''}`
        );
      } else {
        setErr(res.message);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const selectableMedia = [
    ...tracks.slice(0, 40).map((t) => ({
      key: `song:${t.id}`,
      mediaType: 'song' as const,
      id: t.id,
      slug: t.slug || makeContentSlug(t.title, t.id),
      title: t.title,
      artistName: t.artistName,
      imageUrl: t.ogImageUrl || t.coverUrl,
      videoUrl: undefined as string | undefined,
    })),
    ...videos.slice(0, 40).map((v) => ({
      key: `video:${v.id}`,
      mediaType: 'video' as const,
      id: v.id,
      slug: v.slug || makeContentSlug(v.title, v.id),
      title: v.title,
      artistName: v.artistName,
      imageUrl: v.ogImageUrl || v.thumbnailUrl,
      videoUrl: v.videoUrl && v.videoUrl.startsWith('/uploads/') ? v.videoUrl : undefined,
    })),
  ];

  const handleSelectMedia = (key: string) => {
    setSelectedMediaKey(key);
    const item = selectableMedia.find((m) => m.key === key);
    if (!item) return;
    const shareUrl = buildPublicShareUrl(item.mediaType, item.slug);
    setCaption(
      `Out Now on Zedvevo! ${item.title} by ${item.artistName}\nStream now: ${shareUrl}`
    );
    setPostType(item.videoUrl ? 'video' : 'photo');
  };

  const handlePublishRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = selectableMedia.find((m) => m.key === selectedMediaKey);
    if (!item) {
      setErr('Choose a song or video to publish.');
      return;
    }
    setPublishing(true);
    setMsg('');
    setErr('');
    try {
      const shareUrl = buildPublicShareUrl(item.mediaType, item.slug);
      const absImg = item.imageUrl
        ? item.imageUrl.startsWith('http')
          ? item.imageUrl
          : `${window.location.origin}${item.imageUrl.startsWith('/') ? '' : '/'}${item.imageUrl}`
        : undefined;
      const absVid = item.videoUrl
        ? item.videoUrl.startsWith('http')
          ? item.videoUrl
          : `${window.location.origin}${item.videoUrl.startsWith('/') ? '' : '/'}${item.videoUrl}`
        : undefined;

      const payload = {
        mediaId: item.id,
        mediaType: item.mediaType,
        postType: postType === 'video' && !absVid ? 'photo' : postType,
        title: item.title,
        artistName: item.artistName,
        caption,
        linkUrl: shareUrl,
        imageUrl: absImg,
        videoUrl: absVid,
      };
      const res = scheduledFor.trim()
        ? await scheduleMetaFacebookPost({
            ...payload,
            scheduledFor: new Date(scheduledFor).toISOString(),
          })
        : await publishToMetaFacebookPage(payload);

      const hist = await fetchAdminMetaHistory();
      setHistory(hist);
      if (res.ok) {
        setMsg(res.message);
        if (scheduledFor.trim()) setScheduledFor('');
      } else {
        setErr(res.message);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Publishing failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRetryHistory = async (id: string) => {
    setRetryingId(id);
    setMsg('');
    setErr('');
    try {
      const res = await retryAdminMetaPublish(id);
      const hist = await fetchAdminMetaHistory();
      setHistory(hist);
      if (res.ok) setMsg(res.message);
      else setErr(res.message);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Retry failed.');
    } finally {
      setRetryingId(null);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold text-[#071B3A] flex items-center gap-2">
            <Share2 className="w-5 h-5 text-[#1877F2]" /> Meta Facebook Integration (Graph API v21.0)
          </h3>
          <p className="text-xs text-[#5A6B82] mt-0.5">
            Server-side App Secret &amp; Page Access Token configuration, webhook verification, live publishing, and history.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#1465D0] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
            Test Connection
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#DCE6F2] text-[#071B3A] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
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

      {/* Connection Status Summary */}
      {config && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82]">Connection Status</p>
            <p
              className={`text-sm font-extrabold ${
                config.lastTestStatus === 'connected'
                  ? 'text-emerald-700'
                  : config.lastTestStatus === 'error'
                    ? 'text-rose-700'
                    : 'text-[#5A6B82]'
              }`}
            >
              {config.lastTestStatus === 'connected'
                ? 'Connected'
                : config.lastTestStatus === 'error'
                  ? 'Error'
                  : 'Not Tested'}
            </p>
            <p className="text-[11px] text-[#5A6B82] truncate">
              {config.pageName || config.lastTestMessage || 'Configure credentials below'}
            </p>
          </div>
          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82]">Token Expiry</p>
            <p className="text-xs font-bold text-[#071B3A] truncate">
              {config.tokenExpiresAt || 'Run Test Connection to check'}
            </p>
            <p className="text-[11px] text-[#5A6B82]">
              Access Token: {config.hasPageAccessToken ? config.pageAccessTokenMasked : 'Not set'}
            </p>
          </div>
          <div className="ios-card p-4 space-y-1">
            <p className="text-[11px] font-bold text-[#5A6B82]">Required Permissions</p>
            <p className="text-[11px] text-[#071B3A] font-mono leading-relaxed break-words">
              {(config.permissions || []).join(', ')}
            </p>
          </div>
        </div>
      )}

      {/* Credentials Form */}
      <form onSubmit={handleSave} className="ios-card p-5 space-y-4">
        <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
          <Key className="w-4 h-4 text-[#236BCE]" /> Meta App &amp; Page Credentials (Server-Side Encrypted)
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">Meta App ID</span>
            <input
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="e.g. 123456789012345"
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">
              Meta App Secret {config?.hasAppSecret ? `(Saved: ${config.appSecretMasked})` : ''}
            </span>
            <input
              type="password"
              value={appSecret}
              onChange={(e) => setAppSecret(e.target.value)}
              placeholder={config?.hasAppSecret ? 'Leave blank to keep saved secret' : 'Enter Meta App Secret'}
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">Facebook Page ID</span>
            <input
              type="text"
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              placeholder="Numeric Page ID"
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">
              Page Access Token {config?.hasPageAccessToken ? `(Saved: ${config.pageAccessTokenMasked})` : ''}
            </span>
            <input
              type="password"
              value={pageAccessToken}
              onChange={(e) => setPageAccessToken(e.target.value)}
              placeholder={config?.hasPageAccessToken ? 'Leave blank to keep saved token' : 'Long-lived Page Access Token'}
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>

          <label className="space-y-1 text-xs md:col-span-2">
            <span className="font-bold text-[#071B3A] block">
              Meta User Access Token {config?.hasUserAccessToken ? `(Saved: ${config.userAccessTokenMasked})` : '(Optional — URL-only Page Auto-Connect)'}
            </span>
            <input
              type="password"
              value={userAccessToken}
              onChange={(e) => setUserAccessToken(e.target.value)}
              placeholder={
                config?.hasUserAccessToken
                  ? 'Leave blank to keep saved Meta User Access Token'
                  : 'User Access Token with pages_show_list & pages_read_engagement permissions'
              }
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
            <span className="block text-[10px] text-[#5A6B82]">
              When saved, Admin → Facebook Pages can connect any Page you manage from its URL, username, or ID without re-pasting tokens.
            </span>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">
              Webhook Verify Token {config?.hasWebhookVerifyToken ? `(Saved: ${config.webhookVerifyTokenMasked})` : ''}
            </span>
            <input
              type="password"
              value={webhookVerifyToken}
              onChange={(e) => setWebhookVerifyToken(e.target.value)}
              placeholder="Custom verify token for Meta Webhook"
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>

          <div className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">Webhook Callback URL</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={webhookUrl}
                className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-[#EDF3FC] border border-[#DCE6F2] px-3 text-[11px] font-mono text-[#071B3A]"
              />
              <button
                type="button"
                onClick={() => void handleCopyWebhook()}
                className="min-h-[42px] px-3 rounded-xl bg-[#071B3A] text-white font-bold inline-flex items-center gap-1 shrink-0"
              >
                {copiedWebhook ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedWebhook ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
          {[
            { label: 'Meta API Enabled', value: enabled, set: setEnabled },
            { label: 'Auto-Publish Songs', value: autoPublishSongs, set: setAutoPublishSongs },
            { label: 'Auto-Publish Videos', value: autoPublishVideos, set: setAutoPublishVideos },
            { label: 'User Share Buttons', value: sharingEnabled, set: setSharingEnabled },
            { label: 'Stories Share Kit', value: storiesEnabled, set: setStoriesEnabled },
            { label: 'Reels API Enabled', value: reelsEnabled, set: setReelsEnabled },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => t.set(!t.value)}
              className={`min-h-[44px] px-3 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
                t.value
                  ? 'bg-[#EDF3FC] border-[#236BCE]/45 text-[#071B3A]'
                  : 'bg-[#F5F7FA] border-[#DCE6F2] text-[#5A6B82]'
              }`}
            >
              <span className="truncate">{t.label}</span>
              <span className={t.value ? 'text-[#236BCE]' : 'text-[#5A6B82]'}>
                {t.value ? 'ON' : 'OFF'}
              </span>
            </button>
          ))}
        </div>

        <label className="space-y-1 text-xs block pt-1">
          <span className="font-bold text-[#071B3A] block">
            Default Auto-Publish Caption Template <span className="font-normal text-[#5A6B82]">(supports {'{title}'} and {'{artist}'})</span>
          </span>
          <input
            type="text"
            value={defaultCaptionTemplate}
            onChange={(e) => setDefaultCaptionTemplate(e.target.value)}
            maxLength={500}
            className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E9F3]">
          <p className="text-[11px] text-[#5A6B82] flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
            App Secret and Page Access Token are never sent to browser JavaScript.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 rounded-xl bg-[#071B3A] hover:bg-[#102D52] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Meta Settings
          </button>
        </div>
      </form>

      {/* Publish Promotional Post */}
      <form onSubmit={handlePublishRelease} className="ios-card p-5 space-y-4">
        <h4 className="font-bold text-sm text-[#071B3A] flex items-center gap-2">
          <Send className="w-4 h-4 text-[#1877F2]" /> Publish Release to Connected Facebook Page
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">Select Song or Video</span>
            <select
              value={selectedMediaKey}
              onChange={(e) => handleSelectMedia(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            >
              <option value="">Choose a published release...</option>
              {selectableMedia.map((m) => (
                <option key={m.key} value={m.key}>
                  [{m.mediaType.toUpperCase()}] {m.title} — {m.artistName}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-bold text-[#071B3A] block">Post Format</span>
            <select
              value={postType}
              onChange={(e) => setPostType(e.target.value as 'feed' | 'photo' | 'video')}
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            >
              <option value="photo">Artwork Photo Post (/photos)</option>
              <option value="feed">Link Promotional Post (/feed)</option>
              <option value="video">Authorized Video Post (/videos)</option>
            </select>
          </label>
        </div>

        <label className="space-y-1 text-xs block">
          <span className="font-bold text-[#071B3A] block">Promotional Caption</span>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            placeholder="Write your promotional post caption with artist name and Zedvevo link..."
            className="w-full rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] p-3 text-xs text-[#071B3A]"
          />
        </label>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="space-y-1 text-xs flex-1">
            <span className="font-bold text-[#071B3A] block">
              Schedule for Later <span className="font-normal text-[#5A6B82]">(optional — leave blank to publish now)</span>
            </span>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-[#F5F7FA] border border-[#DCE6F2] px-3 text-xs text-[#071B3A]"
            />
          </label>
          <button
            type="submit"
            disabled={publishing || !selectedMediaKey}
            className="min-h-[44px] px-5 rounded-xl bg-[#1877F2] hover:bg-[#1465D0] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0"
          >
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {scheduledFor.trim() ? 'Schedule Post' : 'Publish Now via Meta Graph API'}
          </button>
        </div>
      </form>

      {/* Publishing History */}
      <div className="ios-card p-5 space-y-3">
        <h4 className="font-bold text-sm text-[#071B3A]">Facebook Publishing History ({history.length})</h4>
        {history.length === 0 ? (
          <p className="text-xs text-[#5A6B82]">No Facebook posts published yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E9F3] text-[#5A6B82]">
                  <th className="py-2 pr-3 font-bold">Release</th>
                  <th className="py-2 pr-3 font-bold">Type</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 pr-3 font-bold">Date</th>
                  <th className="py-2 font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F4FA]">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3 font-semibold text-[#071B3A] max-w-[240px] truncate">
                      {item.title}
                      <span className="block text-[10px] text-[#5A6B82] truncate">{item.artistName}</span>
                    </td>
                    <td className="py-2.5 pr-3 uppercase font-bold text-[#1877F2]">{item.postType}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-bold capitalize ${
                          item.status === 'published'
                            ? 'text-emerald-700'
                            : item.status === 'scheduled'
                              ? 'text-[#236BCE]'
                              : 'text-rose-700'
                        }`}
                      >
                        {item.status}
                        {item.source ? ` (${item.source})` : ''}
                      </span>
                      {item.status === 'scheduled' && item.scheduledFor && (
                        <span className="block text-[10px] text-[#236BCE] tabular-nums">
                          Due: {new Date(item.scheduledFor).toLocaleString()}
                        </span>
                      )}
                      {item.errorMessage && (
                        <span className="block text-[10px] text-rose-600 max-w-[240px] truncate">
                          {item.errorMessage}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[#5A6B82] tabular-nums whitespace-nowrap">
                      {new Date(item.updatedAt).toLocaleString()}
                    </td>
                    <td className="py-2.5">
                      {item.status === 'published' && item.facebookPermalink ? (
                        <a
                          href={item.facebookPermalink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#1877F2] font-bold hover:underline inline-flex items-center gap-1"
                        >
                          View <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled={retryingId === item.id}
                          onClick={() => void handleRetryHistory(item.id)}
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
    </div>
  );
};
