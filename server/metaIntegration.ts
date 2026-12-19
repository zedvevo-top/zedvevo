import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface StoredMetaConfig {
  enabled?: boolean;
  appId?: string;
  appSecret?: string;
  pageId?: string;
  pageName?: string;
  pageUrl?: string;
  pageAccessToken?: string;
  userAccessToken?: string;
  webhookVerifyToken?: string;
  sharingEnabled?: boolean;
  reelsEnabled?: boolean;
  storiesEnabled?: boolean;
  autoPromptPublish?: boolean;
  autoPublishSongs?: boolean;
  autoPublishVideos?: boolean;
  defaultCaptionTemplate?: string;
  permissions?: string[];
  tokenExpiresAt?: string;
  lastTestedAt?: string;
  lastTestStatus?: 'connected' | 'error' | 'untested';
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MetaPublishHistoryItem {
  id: string;
  mediaId: string;
  mediaType: 'song' | 'video';
  postType: 'feed' | 'photo' | 'video';
  title: string;
  artistName: string;
  caption: string;
  linkUrl: string;
  imageUrl?: string;
  videoUrl?: string;
  status: 'published' | 'failed' | 'scheduled';
  scheduledFor?: string;
  source?: 'auto' | 'manual' | 'scheduled';
  facebookPostId?: string;
  facebookPermalink?: string;
  errorMessage?: string;
  publishedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export const GRAPH_API_VERSION = 'v21.0';
export const GRAPH_BASE_URL = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

export const RECOMMENDED_META_PERMISSIONS = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'publish_video',
];

function normalizeSafeHttpsUrl(raw: string | undefined): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function createMetaManager(options: {
  dataDir: string;
  encryptJson: (payload: unknown) => string;
  decryptJson: <T>(raw: string) => T | null;
}) {
  const configFile = path.resolve(options.dataDir, 'meta-config.enc.json');
  const historyFile = path.resolve(options.dataDir, 'meta-publish-history.json');

  let memoryConfig: StoredMetaConfig | null = null;
  let memoryHistory: MetaPublishHistoryItem[] | null = null;

  function readStoredConfig(): StoredMetaConfig {
    try {
      if (fs.existsSync(configFile)) {
        const dec = options.decryptJson<StoredMetaConfig>(fs.readFileSync(configFile, 'utf8'));
        if (dec && typeof dec === 'object') {
          memoryConfig = dec;
          return dec;
        }
      }
    } catch {
      // Fallback
    }
    return memoryConfig ? { ...memoryConfig } : {};
  }

  function writeStoredConfig(cfg: StoredMetaConfig): void {
    memoryConfig = { ...cfg };
    try {
      fs.mkdirSync(options.dataDir, { recursive: true });
      const tmp = `${configFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, options.encryptJson(cfg), { mode: 0o600 });
      fs.renameSync(tmp, configFile);
    } catch {
      // Ephemeral runtime fallback
    }
  }

  function getEffectiveConfig(): Required<Pick<StoredMetaConfig, 'enabled' | 'sharingEnabled' | 'reelsEnabled' | 'storiesEnabled' | 'autoPromptPublish'>> & StoredMetaConfig {
    const stored = readStoredConfig();
    return {
      ...stored,
      enabled: stored.enabled !== false,
      appId: (stored.appId || process.env.META_APP_ID || '').trim(),
      appSecret: (stored.appSecret || process.env.META_APP_SECRET || '').trim(),
      pageId: (stored.pageId || process.env.META_PAGE_ID || '').trim(),
      pageAccessToken: (stored.pageAccessToken || process.env.META_PAGE_ACCESS_TOKEN || '').trim(),
      userAccessToken: (stored.userAccessToken || process.env.META_USER_ACCESS_TOKEN || '').trim(),
      webhookVerifyToken: (stored.webhookVerifyToken || process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim(),
      sharingEnabled: stored.sharingEnabled !== false,
      reelsEnabled: Boolean(stored.reelsEnabled),
      storiesEnabled: stored.storiesEnabled !== false,
      autoPromptPublish: stored.autoPromptPublish !== false,
      autoPublishSongs: Boolean(stored.autoPublishSongs),
      autoPublishVideos: Boolean(stored.autoPublishVideos),
      defaultCaptionTemplate:
        (stored.defaultCaptionTemplate || '').trim() ||
        'New release on Zedvevo! {title} by {artist}. Stream now:',
      permissions:
        Array.isArray(stored.permissions) && stored.permissions.length > 0
          ? stored.permissions
          : [...RECOMMENDED_META_PERMISSIONS],
    };
  }

  function readHistory(): MetaPublishHistoryItem[] {
    try {
      if (fs.existsSync(historyFile)) {
        const parsed = JSON.parse(fs.readFileSync(historyFile, 'utf8')) as MetaPublishHistoryItem[];
        if (Array.isArray(parsed)) {
          memoryHistory = parsed;
          return parsed;
        }
      }
    } catch {
      // Fallback
    }
    return memoryHistory ? [...memoryHistory] : [];
  }

  function writeHistory(items: MetaPublishHistoryItem[]): void {
    const trimmed = items.slice(0, 200);
    memoryHistory = trimmed;
    try {
      fs.mkdirSync(options.dataDir, { recursive: true });
      const tmp = `${historyFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, historyFile);
    } catch {
      // Non-fatal
    }
  }

  function appendHistory(item: MetaPublishHistoryItem): MetaPublishHistoryItem[] {
    const list = readHistory();
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    writeHistory(list);
    return list;
  }

  function maskSecret(val?: string): string {
    const clean = (val || '').trim();
    if (!clean) return '';
    if (clean.length <= 4) return '••••';
    return `••••${clean.slice(-4)}`;
  }

  function toAdminResponse(cfg: ReturnType<typeof getEffectiveConfig>) {
    return {
      enabled: cfg.enabled,
      appId: cfg.appId || '',
      pageId: cfg.pageId || '',
      pageName: cfg.pageName || '',
      pageUrl: cfg.pageUrl || (cfg.pageId ? `https://www.facebook.com/${cfg.pageId}` : ''),
      hasAppSecret: Boolean(cfg.appSecret),
      appSecretMasked: maskSecret(cfg.appSecret),
      hasPageAccessToken: Boolean(cfg.pageAccessToken),
      pageAccessTokenMasked: maskSecret(cfg.pageAccessToken),
      hasUserAccessToken: Boolean(cfg.userAccessToken),
      userAccessTokenMasked: maskSecret(cfg.userAccessToken),
      hasWebhookVerifyToken: Boolean(cfg.webhookVerifyToken),
      webhookVerifyTokenMasked: maskSecret(cfg.webhookVerifyToken),
      sharingEnabled: cfg.sharingEnabled,
      reelsEnabled: cfg.reelsEnabled,
      storiesEnabled: cfg.storiesEnabled,
      autoPromptPublish: cfg.autoPromptPublish,
      autoPublishSongs: Boolean(cfg.autoPublishSongs),
      autoPublishVideos: Boolean(cfg.autoPublishVideos),
      defaultCaptionTemplate: cfg.defaultCaptionTemplate || '',
      permissions: cfg.permissions || RECOMMENDED_META_PERMISSIONS,
      tokenExpiresAt: cfg.tokenExpiresAt || '',
      lastTestedAt: cfg.lastTestedAt || '',
      lastTestStatus: cfg.lastTestStatus || 'untested',
      lastTestMessage: cfg.lastTestMessage || '',
      graphApiVersion: GRAPH_API_VERSION,
      updatedAt: cfg.updatedAt || '',
      updatedBy: cfg.updatedBy || '',
    };
  }

  function toPublicResponse() {
    const cfg = getEffectiveConfig();
    return {
      enabled: cfg.enabled,
      appId: cfg.appId || '',
      pageName: cfg.pageName || '',
      pageUrl: cfg.pageUrl || (cfg.pageId ? `https://www.facebook.com/${cfg.pageId}` : ''),
      connected: Boolean(cfg.enabled && cfg.pageId && cfg.pageAccessToken && cfg.lastTestStatus === 'connected'),
      sharingEnabled: cfg.sharingEnabled,
      reelsEnabled: cfg.reelsEnabled,
      storiesEnabled: cfg.storiesEnabled,
      autoPromptPublish: cfg.autoPromptPublish,
      autoPublishSongs: Boolean(cfg.autoPublishSongs),
      autoPublishVideos: Boolean(cfg.autoPublishVideos),
    };
  }

  async function testConnection(cfgOverride?: ReturnType<typeof getEffectiveConfig>): Promise<{
    ok: boolean;
    pageName?: string;
    pageUrl?: string;
    fanCount?: number;
    tokenExpiresAt?: string;
    isTokenValid?: boolean;
    scopes?: string[];
    message: string;
  }> {
    const cfg = cfgOverride || getEffectiveConfig();
    if (!cfg.pageId || !cfg.pageAccessToken) {
      return {
        ok: false,
        message: 'Facebook Page ID and Page Access Token are required to verify the Meta connection.',
      };
    }

    try {
      const pageRes = await fetch(
        `${GRAPH_BASE_URL}/${encodeURIComponent(cfg.pageId)}?fields=id,name,username,fan_count,link&access_token=${encodeURIComponent(cfg.pageAccessToken)}`,
        { signal: AbortSignal.timeout(12_000) }
      );
      const pageJson = (await pageRes.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        link?: string;
        fan_count?: number;
        error?: { message?: string; code?: number };
      };

      if (!pageRes.ok || pageJson.error) {
        return {
          ok: false,
          message: pageJson.error?.message || `Meta Graph API returned HTTP ${pageRes.status}.`,
        };
      }

      let tokenExpiresAt: string | undefined;
      let isTokenValid = true;
      let scopes: string[] | undefined;

      if (cfg.appId && cfg.appSecret) {
        const appToken = `${cfg.appId}|${cfg.appSecret}`;
        const debugRes = await fetch(
          `${GRAPH_BASE_URL}/debug_token?input_token=${encodeURIComponent(cfg.pageAccessToken)}&access_token=${encodeURIComponent(appToken)}`,
          { signal: AbortSignal.timeout(10_000) }
        ).catch(() => null);
        if (debugRes?.ok) {
          const debugJson = (await debugRes.json().catch(() => ({}))) as {
            data?: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[] };
          };
          const d = debugJson.data;
          if (d) {
            isTokenValid = d.is_valid !== false;
            if (Array.isArray(d.scopes)) scopes = d.scopes;
            if (typeof d.expires_at === 'number' && d.expires_at > 0) {
              tokenExpiresAt = new Date(d.expires_at * 1000).toISOString();
            } else if (typeof d.expires_at === 'number' && d.expires_at === 0) {
              tokenExpiresAt = 'Never (Long-lived Page Token)';
            }
          }
        }
      }

      return {
        ok: true,
        pageName: pageJson.name || cfg.pageName || 'Connected Facebook Page',
        pageUrl: pageJson.link || `https://www.facebook.com/${pageJson.id || cfg.pageId}`,
        fanCount: typeof pageJson.fan_count === 'number' ? pageJson.fan_count : undefined,
        tokenExpiresAt,
        isTokenValid,
        scopes,
        message: `Connected to Facebook Page "${pageJson.name || cfg.pageId}" via Graph API ${GRAPH_API_VERSION}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to reach Meta Graph API.',
      };
    }
  }

  async function publishToPage(params: {
    mediaId: string;
    mediaType: 'song' | 'video';
    postType: 'feed' | 'photo' | 'video';
    title: string;
    artistName: string;
    caption: string;
    linkUrl: string;
    imageUrl?: string;
    videoUrl?: string;
    publishedBy?: string;
    retryId?: string;
    source?: 'auto' | 'manual' | 'scheduled';
  }): Promise<{ ok: boolean; record: MetaPublishHistoryItem; message: string }> {
    const cfg = getEffectiveConfig();
    const recordId = params.retryId || `fb_${crypto.randomBytes(8).toString('hex')}`;
    const now = new Date().toISOString();

    const baseRecord: MetaPublishHistoryItem = {
      id: recordId,
      mediaId: params.mediaId,
      mediaType: params.mediaType,
      postType: params.postType,
      title: params.title.slice(0, 180),
      artistName: params.artistName.slice(0, 120),
      caption: params.caption.slice(0, 2000),
      linkUrl: normalizeSafeHttpsUrl(params.linkUrl) || params.linkUrl,
      imageUrl: normalizeSafeHttpsUrl(params.imageUrl),
      videoUrl: normalizeSafeHttpsUrl(params.videoUrl),
      status: 'failed',
      source: params.source || 'manual',
      publishedBy: params.publishedBy,
      createdAt: now,
      updatedAt: now,
    };

    if (!cfg.enabled || !cfg.pageId || !cfg.pageAccessToken) {
      baseRecord.errorMessage = 'Meta Facebook Page connection is not configured yet. Add Page ID and Access Token in Admin > Meta Facebook.';
      appendHistory(baseRecord);
      return { ok: false, record: baseRecord, message: baseRecord.errorMessage };
    }

    try {
      let endpoint = `${GRAPH_BASE_URL}/${encodeURIComponent(cfg.pageId)}/feed`;
      const body = new URLSearchParams();
      body.set('access_token', cfg.pageAccessToken);

      if (params.postType === 'photo' && baseRecord.imageUrl) {
        endpoint = `${GRAPH_BASE_URL}/${encodeURIComponent(cfg.pageId)}/photos`;
        body.set('url', baseRecord.imageUrl);
        body.set('caption', `${params.caption}\n\nListen & stream on Zedvevo: ${baseRecord.linkUrl}`.slice(0, 2200));
        body.set('published', 'true');
      } else if (params.postType === 'video' && baseRecord.videoUrl) {
        endpoint = `${GRAPH_BASE_URL}/${encodeURIComponent(cfg.pageId)}/videos`;
        body.set('file_url', baseRecord.videoUrl);
        body.set('title', `${params.title} — ${params.artistName}`.slice(0, 200));
        body.set('description', `${params.caption}\n\nWatch on Zedvevo: ${baseRecord.linkUrl}`.slice(0, 2200));
        body.set('published', 'true');
      } else {
        body.set('message', params.caption.slice(0, 2200));
        if (baseRecord.linkUrl) body.set('link', baseRecord.linkUrl);
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(25_000),
      });

      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        post_id?: string;
        error?: { message?: string; code?: number; type?: string };
      };

      if (!res.ok || data.error || (!data.id && !data.post_id)) {
        baseRecord.status = 'failed';
        baseRecord.errorMessage = data.error?.message || `Meta rejected the publish request (HTTP ${res.status}).`;
        baseRecord.updatedAt = new Date().toISOString();
        appendHistory(baseRecord);
        return { ok: false, record: baseRecord, message: baseRecord.errorMessage };
      }

      const postId = data.post_id || data.id || '';
      baseRecord.status = 'published';
      baseRecord.facebookPostId = postId;
      baseRecord.facebookPermalink = postId.includes('_')
        ? `https://www.facebook.com/${postId.replace('_', '/posts/')}`
        : `https://www.facebook.com/${postId}`;
      baseRecord.errorMessage = undefined;
      baseRecord.updatedAt = new Date().toISOString();
      appendHistory(baseRecord);
      return {
        ok: true,
        record: baseRecord,
        message: 'Successfully published to your connected Facebook Page.',
      };
    } catch (err) {
      baseRecord.status = 'failed';
      baseRecord.errorMessage = err instanceof Error ? err.message : 'Network error calling Meta Graph API.';
      baseRecord.updatedAt = new Date().toISOString();
      appendHistory(baseRecord);
      return { ok: false, record: baseRecord, message: baseRecord.errorMessage };
    }
  }

  function verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
    const cfg = getEffectiveConfig();
    if (!cfg.appSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
      return false;
    }
    const providedHex = signatureHeader.slice('sha256='.length).trim();
    const expectedHex = crypto
      .createHmac('sha256', cfg.appSecret)
      .update(rawBody)
      .digest('hex');
    const a = Buffer.from(providedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function schedulePost(params: {
    mediaId: string;
    mediaType: 'song' | 'video';
    postType: 'feed' | 'photo' | 'video';
    title: string;
    artistName: string;
    caption: string;
    linkUrl: string;
    imageUrl?: string;
    videoUrl?: string;
    scheduledFor: string;
    publishedBy?: string;
  }): MetaPublishHistoryItem {
    const now = new Date().toISOString();
    const record: MetaPublishHistoryItem = {
      id: `fb_${crypto.randomBytes(8).toString('hex')}`,
      mediaId: params.mediaId,
      mediaType: params.mediaType,
      postType: params.postType,
      title: params.title.slice(0, 180),
      artistName: params.artistName.slice(0, 120),
      caption: params.caption.slice(0, 2000),
      linkUrl: normalizeSafeHttpsUrl(params.linkUrl) || params.linkUrl,
      imageUrl: normalizeSafeHttpsUrl(params.imageUrl),
      videoUrl: normalizeSafeHttpsUrl(params.videoUrl),
      status: 'scheduled',
      scheduledFor: params.scheduledFor,
      source: 'scheduled',
      publishedBy: params.publishedBy,
      createdAt: now,
      updatedAt: now,
    };
    appendHistory(record);
    return record;
  }

  let dispatchingScheduled = false;
  async function dispatchDueScheduledPosts(): Promise<void> {
    if (dispatchingScheduled) return;
    const due = readHistory().filter(
      (item) =>
        item.status === 'scheduled' &&
        item.scheduledFor &&
        Date.parse(item.scheduledFor) <= Date.now()
    );
    if (due.length === 0) return;
    dispatchingScheduled = true;
    try {
      for (const item of due) {
        await publishToPage({
          mediaId: item.mediaId,
          mediaType: item.mediaType,
          postType: item.postType,
          title: item.title,
          artistName: item.artistName,
          caption: item.caption,
          linkUrl: item.linkUrl,
          imageUrl: item.imageUrl,
          videoUrl: item.videoUrl,
          publishedBy: item.publishedBy || 'scheduler',
          retryId: item.id,
          source: 'scheduled',
        });
      }
    } finally {
      dispatchingScheduled = false;
    }
  }

  const schedulerTimer = setInterval(() => {
    void dispatchDueScheduledPosts();
  }, 30_000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();

  return {
    readStoredConfig,
    writeStoredConfig,
    getEffectiveConfig,
    toAdminResponse,
    toPublicResponse,
    readHistory,
    appendHistory,
    testConnection,
    publishToPage,
    schedulePost,
    dispatchDueScheduledPosts,
    verifyWebhookSignature,
  };
}
