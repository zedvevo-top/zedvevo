import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GRAPH_API_VERSION, GRAPH_BASE_URL } from './metaIntegration';

export type FacebookConnectionStatus = 'connected' | 'error' | 'untested' | 'disabled';

export interface StoredFacebookPage {
  id: string; // Internal Zedvevo doc id (fbp_...)
  pageId: string; // Official Meta numeric Page ID (or pending identifier before verify)
  pageInput: string; // Original URL, username, or ID entered by admin
  pageUrl: string;
  customDisplayName: string;
  pageName: string;
  username?: string;
  about?: string;
  pictureUrl?: string;
  followersCount?: number;
  pageAccessToken: string; // Encrypted on disk ONLY — never returned to clients
  tokenExpiresAt?: string;
  scopes?: string[];
  enabled: boolean;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  connectionStatus: FacebookConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  lastSyncedAt?: string;
  lastSyncAttemptAt?: string;
  lastSyncError?: string;
  oldestCursor?: string; // Graph API pagination cursor for older posts
  hasMoreOlder?: boolean;
  postsCount: number;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface FacebookPageAdminResponse {
  id: string;
  pageId: string;
  pageInput: string;
  pageUrl: string;
  customDisplayName: string;
  pageName: string;
  username?: string;
  about?: string;
  pictureUrl?: string;
  followersCount?: number;
  hasAccessToken: boolean;
  accessTokenMasked: string;
  tokenExpiresAt?: string;
  scopes?: string[];
  enabled: boolean;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  connectionStatus: FacebookConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  lastSyncedAt?: string;
  lastSyncAttemptAt?: string;
  lastSyncError?: string;
  hasMoreOlder?: boolean;
  postsCount: number;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface FacebookPagePublicResponse {
  id: string;
  pageId: string;
  displayName: string;
  pageName: string;
  pageUrl: string;
  pictureUrl?: string;
  about?: string;
  followersCount?: number;
  postsCount: number;
  lastSyncedAt?: string;
}

export interface FacebookPostAttachment {
  type: 'photo' | 'video' | 'link' | 'album';
  title?: string;
  description?: string;
  imageUrl?: string;
  videoUrl?: string;
  targetUrl?: string;
  width?: number;
  height?: number;
}

export interface StoredFacebookPost {
  id: string; // Deterministic doc id safe for Firestore (`fbpost_<hash>`)
  fbPostId: string; // Official Meta post ID (unique deduplication key)
  pageDocId: string;
  pageId: string;
  pageName: string;
  customDisplayName: string;
  pagePictureUrl?: string;
  pageUrl: string;
  message: string;
  story?: string;
  mediaType: 'text' | 'photo' | 'gallery' | 'video' | 'link';
  thumbnailUrl?: string;
  videoUrl?: string;
  attachments: FacebookPostAttachment[];
  permalinkUrl: string;
  likesCount?: number | null;
  reactionsCount?: number | null;
  commentsCount?: number | null;
  sharesCount?: number | null;
  publishedAt: string;
  publishedAtMs: number;
  syncedAt: string;
  updatedAt: string;
}

export interface FacebookSyncLog {
  id: string;
  pageDocId: string;
  pageName: string;
  action: 'connect' | 'test' | 'sync' | 'sync_older' | 'token_refresh' | 'update' | 'remove';
  status: 'success' | 'error';
  fetchedCount?: number;
  newCount?: number;
  updatedCount?: number;
  errorMessage?: string;
  createdAt: string;
}

export interface DiscoveredFacebookPage {
  pageId: string;
  pageName: string;
  username?: string;
  about?: string;
  pageUrl: string;
  pictureUrl?: string;
  followersCount?: number;
  pageAccessToken: string;
  alreadyConnected: boolean;
}

const ALLOWED_FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'mbasic.facebook.com',
  'fb.com',
  'www.fb.com',
]);

function normalizeSafeHttpUrl(raw: string | undefined): string | undefined {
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

export function maskSecret(val?: string): string {
  const clean = (val || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function parseFacebookPageIdentifier(input: string): { identifier: string; normalizedUrl?: string } {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a Facebook Page URL, username, or numeric Page ID.');
  }

  // Raw numeric ID or simple username/handle
  if (/^[0-9]{5,32}$/.test(trimmed)) {
    return { identifier: trimmed, normalizedUrl: `https://www.facebook.com/${trimmed}` };
  }
  if (/^@?[a-zA-Z0-9._-]{2,120}$/.test(trimmed) && !trimmed.includes('/') && !trimmed.includes(':')) {
    const clean = trimmed.replace(/^@/, '');
    return { identifier: clean, normalizedUrl: `https://www.facebook.com/${clean}` };
  }

  // Must be a valid official Facebook URL
  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Enter a valid Facebook Page URL (https://www.facebook.com/...), username, or numeric Page ID.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTPS/HTTP Facebook Page URLs are accepted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_FACEBOOK_HOSTS.has(host)) {
    throw new Error('Only official Facebook Page URLs (facebook.com / fb.com) are allowed.');
  }

  // profile.php?id=123456789
  if (parsed.pathname.toLowerCase() === '/profile.php') {
    const idParam = parsed.searchParams.get('id')?.trim() || '';
    if (!/^[0-9]{5,32}$/.test(idParam)) {
      throw new Error('Facebook profile.php URL must include a valid numeric ?id= parameter.');
    }
    return { identifier: idParam, normalizedUrl: `https://www.facebook.com/profile.php?id=${idParam}` };
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Facebook URL must point to a specific Page (not the Facebook homepage).');
  }

  // Handle /pages/Name/123456789 or /p/Name-123456789
  if (segments[0].toLowerCase() === 'pages' && segments.length >= 2) {
    const lastSeg = segments[segments.length - 1];
    if (/^[0-9]{5,32}$/.test(lastSeg)) {
      return { identifier: lastSeg, normalizedUrl: `https://www.facebook.com/${lastSeg}` };
    }
  }
  if (segments[0].toLowerCase() === 'p' && segments[1]) {
    const trailingId = segments[1].match(/-([0-9]{6,32})$/)?.[1];
    if (trailingId) {
      return { identifier: trailingId, normalizedUrl: `https://www.facebook.com/${trailingId}` };
    }
  }
  if (segments[0].toLowerCase() === 'people' && segments.length >= 3 && /^[0-9]{5,32}$/.test(segments[2])) {
    return { identifier: segments[2], normalizedUrl: `https://www.facebook.com/${segments[2]}` };
  }

  const first = segments[0];
  if (!/^[a-zA-Z0-9._-]{2,120}$/.test(first)) {
    throw new Error('Unable to parse a valid Facebook Page username or ID from that URL.');
  }
  return {
    identifier: first,
    normalizedUrl: `https://www.facebook.com/${first}`,
  };
}

function deterministicPostDocId(fbPostId: string): string {
  const hash = crypto.createHash('sha256').update(fbPostId).digest('hex').slice(0, 24);
  return `fbpost_${hash}`;
}

function extractAttachmentsFromGraphPost(post: Record<string, unknown>): {
  attachments: FacebookPostAttachment[];
  mediaType: StoredFacebookPost['mediaType'];
  thumbnailUrl?: string;
  videoUrl?: string;
} {
  const attachments: FacebookPostAttachment[] = [];
  const rawAttWrapper = post.attachments as { data?: Array<Record<string, unknown>> } | undefined;
  const rawAtts = Array.isArray(rawAttWrapper?.data) ? rawAttWrapper!.data! : [];

  const pushNode = (node: Record<string, unknown>) => {
    const mediaTypeRaw = String(node.media_type || node.type || '').toLowerCase();
    const media = (node.media || {}) as {
      image?: { src?: string; width?: number; height?: number };
      source?: string;
    };
    const imgUrl = normalizeSafeHttpUrl(media.image?.src);
    const vidUrl = normalizeSafeHttpUrl(media.source);
    const targetUrl = normalizeSafeHttpUrl(typeof node.url === 'string' ? node.url : undefined);
    const title = typeof node.title === 'string' ? node.title.trim().slice(0, 240) : undefined;
    const description = typeof node.description === 'string' ? node.description.trim().slice(0, 600) : undefined;

    if (mediaTypeRaw.includes('video')) {
      attachments.push({
        type: 'video',
        title,
        description,
        imageUrl: imgUrl,
        videoUrl: vidUrl,
        targetUrl,
        width: typeof media.image?.width === 'number' ? media.image.width : undefined,
        height: typeof media.image?.height === 'number' ? media.image.height : undefined,
      });
    } else if (mediaTypeRaw.includes('photo') || mediaTypeRaw.includes('image') || (imgUrl && !mediaTypeRaw.includes('share'))) {
      if (imgUrl) {
        attachments.push({
          type: 'photo',
          title,
          description,
          imageUrl: imgUrl,
          targetUrl,
          width: typeof media.image?.width === 'number' ? media.image.width : undefined,
          height: typeof media.image?.height === 'number' ? media.image.height : undefined,
        });
      }
    } else if (targetUrl || imgUrl) {
      attachments.push({
        type: 'link',
        title,
        description,
        imageUrl: imgUrl,
        targetUrl,
      });
    }
  };

  for (const att of rawAtts) {
    const subWrapper = att.subattachments as { data?: Array<Record<string, unknown>> } | undefined;
    const subs = Array.isArray(subWrapper?.data) ? subWrapper!.data! : [];
    if (subs.length > 0) {
      for (const sub of subs) {
        pushNode(sub);
      }
    } else {
      pushNode(att);
    }
  }

  const fullPicture = normalizeSafeHttpUrl(typeof post.full_picture === 'string' ? post.full_picture : undefined);
  if (attachments.length === 0 && fullPicture) {
    attachments.push({
      type: 'photo',
      imageUrl: fullPicture,
    });
  }

  const photoAttachments = attachments.filter((a) => a.type === 'photo' && a.imageUrl);
  const videoAttachment = attachments.find((a) => a.type === 'video');
  const linkAttachment = attachments.find((a) => a.type === 'link');

  let mediaType: StoredFacebookPost['mediaType'] = 'text';
  if (videoAttachment) {
    mediaType = 'video';
  } else if (photoAttachments.length > 1) {
    mediaType = 'gallery';
  } else if (photoAttachments.length === 1) {
    mediaType = 'photo';
  } else if (linkAttachment) {
    mediaType = 'link';
  }

  const thumbnailUrl =
    videoAttachment?.imageUrl ||
    photoAttachments[0]?.imageUrl ||
    linkAttachment?.imageUrl ||
    fullPicture;

  return {
    attachments,
    mediaType,
    thumbnailUrl,
    videoUrl: videoAttachment?.videoUrl,
  };
}

function readSummaryCount(obj: unknown): number | null {
  if (!obj || typeof obj !== 'object') return null;
  const summary = (obj as { summary?: { total_count?: unknown } }).summary;
  if (summary && typeof summary.total_count === 'number' && Number.isFinite(summary.total_count)) {
    return Math.max(0, Math.round(summary.total_count));
  }
  return null;
}

function formatMetaApiError(data: { error?: { message?: string; code?: number; error_subcode?: number; type?: string } }, status: number): string {
  const err = data?.error;
  if (!err) return `Meta Graph API returned HTTP ${status}.`;
  const code = err.code;
  if (code === 190) {
    return `Access token expired or invalid (code 190): ${err.message || 'Please reconnect this Facebook Page with a valid Page Access Token.'}`;
  }
  if (code === 10 || code === 200 || code === 283) {
    return `Insufficient Meta permissions (code ${code}): ${err.message || 'Grant pages_read_engagement and pages_show_list permissions.'}`;
  }
  if (code === 4 || code === 17 || code === 32 || code === 613) {
    return `Meta API rate limit reached (code ${code}). Existing posts were preserved; please retry shortly.`;
  }
  return err.message || `Meta Graph API returned HTTP ${status}.`;
}

export function createFacebookPagesManager(options: {
  dataDir: string;
  encryptJson: (payload: unknown) => string;
  decryptJson: <T>(raw: string) => T | null;
  getGlobalMetaAppCredentials?: () => { appId: string; appSecret: string };
  getGlobalMetaAuth?: () => {
    appId: string;
    appSecret: string;
    userAccessToken?: string;
    pageId?: string;
    pageAccessToken?: string;
  };
}) {
  const pagesFile = path.resolve(options.dataDir, 'facebook-pages.enc.json');
  const postsFile = path.resolve(options.dataDir, 'facebook-posts.json');
  const logsFile = path.resolve(options.dataDir, 'facebook-sync-logs.json');

  let memoryPages: StoredFacebookPage[] | null = null;
  let memoryPosts: StoredFacebookPost[] | null = null;
  let memoryLogs: FacebookSyncLog[] | null = null;
  const activeSyncLocks = new Set<string>();
  let globalAutoSyncRunning = false;

  function ensureDataDir(): void {
    fs.mkdirSync(options.dataDir, { recursive: true, mode: 0o700 });
  }

  function readPages(): StoredFacebookPage[] {
    try {
      if (fs.existsSync(pagesFile)) {
        const dec = options.decryptJson<StoredFacebookPage[]>(fs.readFileSync(pagesFile, 'utf8'));
        if (Array.isArray(dec)) {
          memoryPages = dec;
          return dec;
        }
      }
    } catch {
      // Fall back to memory copy
    }
    return memoryPages ? [...memoryPages] : [];
  }

  function writePages(pages: StoredFacebookPage[]): void {
    memoryPages = [...pages];
    try {
      ensureDataDir();
      const tmp = `${pagesFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, options.encryptJson(pages), { mode: 0o600 });
      fs.renameSync(tmp, pagesFile);
    } catch {
      // Runtime fallback
    }
  }

  function readPosts(): StoredFacebookPost[] {
    try {
      if (fs.existsSync(postsFile)) {
        const parsed = JSON.parse(fs.readFileSync(postsFile, 'utf8')) as StoredFacebookPost[];
        if (Array.isArray(parsed)) {
          memoryPosts = parsed;
          return parsed;
        }
      }
    } catch {
      // Fall back to memory copy
    }
    return memoryPosts ? [...memoryPosts] : [];
  }

  function writePosts(posts: StoredFacebookPost[]): void {
    const sorted = [...posts].sort((a, b) => b.publishedAtMs - a.publishedAtMs);
    memoryPosts = sorted;
    try {
      ensureDataDir();
      const tmp = `${postsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(sorted), { mode: 0o600 });
      fs.renameSync(tmp, postsFile);
    } catch {
      // Runtime fallback
    }
  }

  function readLogs(): FacebookSyncLog[] {
    try {
      if (fs.existsSync(logsFile)) {
        const parsed = JSON.parse(fs.readFileSync(logsFile, 'utf8')) as FacebookSyncLog[];
        if (Array.isArray(parsed)) {
          memoryLogs = parsed;
          return parsed;
        }
      }
    } catch {
      // Fallback
    }
    return memoryLogs ? [...memoryLogs] : [];
  }

  function appendLog(entry: Omit<FacebookSyncLog, 'id' | 'createdAt'>): FacebookSyncLog {
    const log: FacebookSyncLog = {
      ...entry,
      id: `fblog_${crypto.randomBytes(6).toString('hex')}`,
      createdAt: new Date().toISOString(),
    };
    const list = readLogs();
    list.unshift(log);
    const trimmed = list.slice(0, 200);
    memoryLogs = trimmed;
    try {
      ensureDataDir();
      const tmp = `${logsFile}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, logsFile);
    } catch {
      // Non-fatal
    }
    return log;
  }

  function toAdminResponse(page: StoredFacebookPage): FacebookPageAdminResponse {
    return {
      id: page.id,
      pageId: page.pageId,
      pageInput: page.pageInput,
      pageUrl: page.pageUrl,
      customDisplayName: page.customDisplayName,
      pageName: page.pageName,
      username: page.username,
      about: page.about,
      pictureUrl: page.pictureUrl,
      followersCount: page.followersCount,
      hasAccessToken: Boolean(page.pageAccessToken),
      accessTokenMasked: maskSecret(page.pageAccessToken),
      tokenExpiresAt: page.tokenExpiresAt,
      scopes: page.scopes,
      enabled: page.enabled,
      autoSyncEnabled: page.autoSyncEnabled,
      syncIntervalMinutes: page.syncIntervalMinutes,
      connectionStatus: page.enabled ? page.connectionStatus : 'disabled',
      lastTestedAt: page.lastTestedAt,
      lastTestMessage: page.lastTestMessage,
      lastSyncedAt: page.lastSyncedAt,
      lastSyncAttemptAt: page.lastSyncAttemptAt,
      lastSyncError: page.lastSyncError,
      hasMoreOlder: page.hasMoreOlder,
      postsCount: page.postsCount,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
      updatedBy: page.updatedBy,
    };
  }

  function toPublicPageResponse(page: StoredFacebookPage): FacebookPagePublicResponse {
    return {
      id: page.id,
      pageId: page.pageId,
      displayName: page.customDisplayName || page.pageName,
      pageName: page.pageName,
      pageUrl: page.pageUrl,
      pictureUrl: page.pictureUrl,
      about: page.about,
      followersCount: page.followersCount,
      postsCount: page.postsCount,
      lastSyncedAt: page.lastSyncedAt,
    };
  }

  function listAdminPages(): FacebookPageAdminResponse[] {
    return readPages().map(toAdminResponse);
  }

  function listPublicPages(): FacebookPagePublicResponse[] {
    return readPages()
      .filter((p) => p.enabled)
      .map(toPublicPageResponse);
  }

  function getPageById(pageDocId: string): StoredFacebookPage | null {
    return readPages().find((p) => p.id === pageDocId) || null;
  }

  function getLogs(pageDocId?: string, limit = 80): FacebookSyncLog[] {
    const all = readLogs();
    const filtered = pageDocId ? all.filter((l) => l.pageDocId === pageDocId) : all;
    return filtered.slice(0, Math.max(1, Math.min(200, limit)));
  }

  function getPublicFeed(params: {
    pageDocId?: string;
    mediaType?: string;
    cursor?: number;
    limit?: number;
  }): {
    posts: StoredFacebookPost[];
    pages: FacebookPagePublicResponse[];
    total: number;
    nextCursor: number | null;
    hasMore: boolean;
    lastSyncedAt: string | null;
  } {
    const pages = readPages().filter((p) => p.enabled);
    const activePageIds = new Set(pages.map((p) => p.id));
    const pageLookup = new Map(pages.map((p) => [p.id, p]));

    const allPosts = readPosts()
      .filter((post) => activePageIds.has(post.pageDocId))
      .filter((post) => (!params.pageDocId || params.pageDocId === 'all' ? true : post.pageDocId === params.pageDocId))
      .filter((post) => {
        if (!params.mediaType || params.mediaType === 'all') return true;
        if (params.mediaType === 'photo') return post.mediaType === 'photo' || post.mediaType === 'gallery';
        return post.mediaType === params.mediaType;
      })
      .map((post) => {
        const p = pageLookup.get(post.pageDocId);
        return p
          ? {
              ...post,
              customDisplayName: p.customDisplayName || p.pageName,
              pageName: p.pageName,
              pagePictureUrl: p.pictureUrl || post.pagePictureUrl,
              pageUrl: p.pageUrl || post.pageUrl,
            }
          : post;
      });

    const total = allPosts.length;
    const offset = Math.max(0, Math.floor(Number(params.cursor || 0)));
    const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.limit || 15))));
    const slice = allPosts.slice(offset, offset + pageSize);
    const hasMore = offset + slice.length < total;

    let latestSync: string | null = null;
    for (const p of pages) {
      if (p.lastSyncedAt && (!latestSync || p.lastSyncedAt > latestSync)) {
        latestSync = p.lastSyncedAt;
      }
    }

    return {
      posts: slice,
      pages: pages.map(toPublicPageResponse),
      total,
      nextCursor: hasMore ? offset + slice.length : null,
      hasMore,
      lastSyncedAt: latestSync,
    };
  }

  async function tryExchangeLongLivedToken(token: string): Promise<{
    accessToken: string;
    expiresAt?: string;
    exchanged: boolean;
  }> {
    const creds = options.getGlobalMetaAppCredentials?.();
    if (!creds?.appId || !creds?.appSecret) {
      return { accessToken: token, exchanged: false };
    }
    try {
      const qs = new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: creds.appId,
        client_secret: creds.appSecret,
        fb_exchange_token: token,
      });
      const res = await fetch(`${GRAPH_BASE_URL}/oauth/access_token?${qs.toString()}`, {
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
      };
      if (res.ok && data.access_token) {
        const expiresAt =
          typeof data.expires_in === 'number' && data.expires_in > 0
            ? new Date(Date.now() + data.expires_in * 1000).toISOString()
            : 'Never (Long-lived)';
        return { accessToken: data.access_token, expiresAt, exchanged: true };
      }
    } catch {
      // Page tokens returned by /me/accounts are often already permanent; keep original cleanly
    }
    return { accessToken: token, exchanged: false };
  }

  async function inspectTokenMetadata(accessToken: string): Promise<{
    tokenExpiresAt?: string;
    scopes?: string[];
    isValid: boolean;
  }> {
    const creds = options.getGlobalMetaAppCredentials?.();
    if (!creds?.appId || !creds?.appSecret) {
      return { isValid: true };
    }
    try {
      const appToken = `${creds.appId}|${creds.appSecret}`;
      const res = await fetch(
        `${GRAPH_BASE_URL}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(appToken)}`,
        { signal: AbortSignal.timeout(10_000) }
      );
      if (!res.ok) return { isValid: true };
      const json = (await res.json().catch(() => ({}))) as {
        data?: { is_valid?: boolean; expires_at?: number; scopes?: string[] };
      };
      const d = json.data;
      if (!d) return { isValid: true };
      let tokenExpiresAt: string | undefined;
      if (typeof d.expires_at === 'number') {
        tokenExpiresAt = d.expires_at === 0 ? 'Never (Long-lived Page Token)' : new Date(d.expires_at * 1000).toISOString();
      }
      return {
        isValid: d.is_valid !== false,
        tokenExpiresAt,
        scopes: Array.isArray(d.scopes) ? d.scopes : undefined,
      };
    } catch {
      return { isValid: true };
    }
  }

  async function verifyPageWithMeta(params: {
    pageIdentifier: string;
    pageAccessToken: string;
  }): Promise<{
    ok: boolean;
    pageId?: string;
    pageName?: string;
    username?: string;
    about?: string;
    pageUrl?: string;
    pictureUrl?: string;
    followersCount?: number;
    tokenExpiresAt?: string;
    scopes?: string[];
    message: string;
  }> {
    const token = (params.pageAccessToken || '').trim();
    if (!token) {
      return {
        ok: false,
        message: 'A Facebook Page Access Token is required. Meta does not authorize reading page posts from a URL alone.',
      };
    }

    const fields = 'id,name,username,about,link,fan_count,followers_count,picture.type(large){url}';
    try {
      const res = await fetch(
        `${GRAPH_BASE_URL}/${encodeURIComponent(params.pageIdentifier)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(12_000) }
      );
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        username?: string;
        about?: string;
        link?: string;
        fan_count?: number;
        followers_count?: number;
        picture?: { data?: { url?: string } };
        error?: { message?: string; code?: number; error_subcode?: number; type?: string };
      };

      if (!res.ok || data.error || !data.id) {
        return {
          ok: false,
          message: formatMetaApiError(data, res.status),
        };
      }

      const tokenMeta = await inspectTokenMetadata(token);
      if (!tokenMeta.isValid) {
        return {
          ok: false,
          message: 'The supplied Page Access Token is marked invalid or revoked by Meta.',
        };
      }

      const followers =
        typeof data.followers_count === 'number'
          ? data.followers_count
          : typeof data.fan_count === 'number'
            ? data.fan_count
            : undefined;

      return {
        ok: true,
        pageId: String(data.id),
        pageName: (data.name || params.pageIdentifier).trim(),
        username: data.username ? String(data.username).trim() : undefined,
        about: data.about ? String(data.about).trim().slice(0, 500) : undefined,
        pageUrl:
          normalizeSafeHttpUrl(data.link) ||
          `https://www.facebook.com/${encodeURIComponent(String(data.id))}`,
        pictureUrl: normalizeSafeHttpUrl(data.picture?.data?.url),
        followersCount: followers,
        tokenExpiresAt: tokenMeta.tokenExpiresAt,
        scopes: tokenMeta.scopes,
        message: `Connected to "${data.name || data.id}" via Meta Graph API ${GRAPH_API_VERSION}.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Network error reaching Meta Graph API.',
      };
    }
  }

  async function discoverPagesFromUserToken(userAccessToken: string): Promise<{
    ok: boolean;
    pages: DiscoveredFacebookPage[];
    message: string;
  }> {
    const token = (userAccessToken || '').trim();
    if (!token) {
      return { ok: false, pages: [], message: 'Please provide a Meta User Access Token with pages_show_list permission.' };
    }

    const existingPageIds = new Set(readPages().map((p) => p.pageId));
    const discovered: DiscoveredFacebookPage[] = [];

    try {
      // Exchange short-lived user token if App ID + App Secret are configured
      const exchanged = await tryExchangeLongLivedToken(token);
      const activeToken = exchanged.accessToken;
      let nextUrl: string | null = `${GRAPH_BASE_URL}/me/accounts?fields=${encodeURIComponent(
        'id,name,username,about,link,fan_count,followers_count,picture.type(large){url},access_token'
      )}&limit=100&access_token=${encodeURIComponent(activeToken)}`;

      let guard = 0;
      while (nextUrl && guard < 15) {
        guard += 1;
        const parsedNext = new URL(nextUrl);
        if (parsedNext.hostname !== 'graph.facebook.com') break;

        const res = await fetch(nextUrl, { signal: AbortSignal.timeout(15_000) });
        const json = (await res.json().catch(() => ({}))) as {
          data?: Array<{
            id?: string;
            name?: string;
            username?: string;
            about?: string;
            link?: string;
            fan_count?: number;
            followers_count?: number;
            picture?: { data?: { url?: string } };
            access_token?: string;
          }>;
          paging?: { next?: string };
          error?: { message?: string; code?: number; error_subcode?: number; type?: string };
        };

        if (!res.ok || json.error) {
          return { ok: false, pages: discovered, message: formatMetaApiError(json, res.status) };
        }

        for (const item of json.data || []) {
          if (!item.id || !item.access_token) continue;
          discovered.push({
            pageId: String(item.id),
            pageName: (item.name || item.id).trim(),
            username: item.username,
            about: item.about ? item.about.slice(0, 400) : undefined,
            pageUrl: normalizeSafeHttpUrl(item.link) || `https://www.facebook.com/${item.id}`,
            pictureUrl: normalizeSafeHttpUrl(item.picture?.data?.url),
            followersCount:
              typeof item.followers_count === 'number'
                ? item.followers_count
                : typeof item.fan_count === 'number'
                  ? item.fan_count
                  : undefined,
            pageAccessToken: item.access_token,
            alreadyConnected: existingPageIds.has(String(item.id)),
          });
        }

        nextUrl = json.paging?.next || null;
      }

      if (discovered.length === 0) {
        return {
          ok: true,
          pages: [],
          message: 'No Facebook Pages were returned for that token. Ensure the account manages at least one Page and grants pages_show_list & pages_read_engagement.',
        };
      }

      return {
        ok: true,
        pages: discovered,
        message: `Found ${discovered.length} authorized Facebook Page${discovered.length === 1 ? '' : 's'} from Meta.`,
      };
    } catch (err) {
      return {
        ok: false,
        pages: discovered,
        message: err instanceof Error ? err.message : 'Unable to discover Facebook Pages from Meta.',
      };
    }
  }

  async function syncPagePosts(
    pageDocId: string,
    opts?: { loadOlder?: boolean; limit?: number }
  ): Promise<{
    ok: boolean;
    fetchedCount: number;
    newCount: number;
    updatedCount: number;
    hasMoreOlder: boolean;
    message: string;
    page?: FacebookPageAdminResponse;
  }> {
    if (activeSyncLocks.has(pageDocId)) {
      return {
        ok: false,
        fetchedCount: 0,
        newCount: 0,
        updatedCount: 0,
        hasMoreOlder: false,
        message: 'A sync is already running for this page. Please wait a moment.',
      };
    }

    const pages = readPages();
    const idx = pages.findIndex((p) => p.id === pageDocId);
    if (idx < 0) {
      return {
        ok: false,
        fetchedCount: 0,
        newCount: 0,
        updatedCount: 0,
        hasMoreOlder: false,
        message: 'Connected Facebook Page not found.',
      };
    }

    const page = pages[idx];
    if (!page.pageAccessToken) {
      return {
        ok: false,
        fetchedCount: 0,
        newCount: 0,
        updatedCount: 0,
        hasMoreOlder: false,
        message: 'Missing Page Access Token. Edit this page and add a valid token.',
      };
    }

    activeSyncLocks.add(pageDocId);
    const nowIso = new Date().toISOString();
    page.lastSyncAttemptAt = nowIso;

    const limit = Math.max(5, Math.min(50, Math.floor(Number(opts?.limit || 25))));
    const richFields =
      'id,message,story,created_time,permalink_url,full_picture,attachments{media_type,type,title,description,url,media{image{src,width,height},source},subattachments{media_type,type,title,description,url,media{image{src,width,height},source}}},likes.summary(true).limit(0),comments.summary(true).limit(0),reactions.summary(true).limit(0),shares';
    const basicFields =
      'id,message,story,created_time,permalink_url,full_picture,attachments{media_type,type,title,description,url,media{image{src,width,height},source},subattachments{media_type,type,title,description,url,media{image{src,width,height},source}}}';

    const buildUrl = (fields: string) => {
      const qs = new URLSearchParams({
        fields,
        limit: String(limit),
        access_token: page.pageAccessToken,
      });
      if (opts?.loadOlder && page.oldestCursor) {
        qs.set('after', page.oldestCursor);
      }
      return `${GRAPH_BASE_URL}/${encodeURIComponent(page.pageId)}/posts?${qs.toString()}`;
    };

    try {
      let res = await fetch(buildUrl(richFields), { signal: AbortSignal.timeout(18_000) });
      let json = (await res.json().catch(() => ({}))) as {
        data?: Array<Record<string, unknown>>;
        paging?: { cursors?: { after?: string }; next?: string };
        error?: { message?: string; code?: number; error_subcode?: number; type?: string };
      };

      // Graceful fallback if Meta restricts reactions/likes summary fields under current permissions
      if ((!res.ok || json.error) && json.error?.code && [10, 100, 200].includes(json.error.code)) {
        res = await fetch(buildUrl(basicFields), { signal: AbortSignal.timeout(18_000) });
        json = (await res.json().catch(() => ({}))) as typeof json;
      }

      if (!res.ok || json.error) {
        const msg = formatMetaApiError(json, res.status);
        page.connectionStatus = 'error';
        page.lastSyncError = msg.slice(0, 400);
        page.updatedAt = new Date().toISOString();
        pages[idx] = page;
        writePages(pages);
        appendLog({
          pageDocId: page.id,
          pageName: page.customDisplayName || page.pageName,
          action: opts?.loadOlder ? 'sync_older' : 'sync',
          status: 'error',
          errorMessage: msg.slice(0, 400),
        });
        return {
          ok: false,
          fetchedCount: 0,
          newCount: 0,
          updatedCount: 0,
          hasMoreOlder: Boolean(page.hasMoreOlder),
          message: msg,
          page: toAdminResponse(page),
        };
      }

      const rawPosts = Array.isArray(json.data) ? json.data : [];
      const existingPosts = readPosts();
      const postMap = new Map<string, StoredFacebookPost>(existingPosts.map((p) => [p.fbPostId, p]));

      let newCount = 0;
      let updatedCount = 0;

      for (const raw of rawPosts) {
        const fbPostId = typeof raw.id === 'string' ? raw.id.trim() : '';
        if (!fbPostId) continue;

        const message = typeof raw.message === 'string' ? raw.message.trim().slice(0, 5000) : '';
        const story = typeof raw.story === 'string' ? raw.story.trim().slice(0, 600) : undefined;
        const { attachments, mediaType, thumbnailUrl, videoUrl } = extractAttachmentsFromGraphPost(raw);

        // Skip completely empty internal event nodes with no text and no media
        if (!message && !story && attachments.length === 0) continue;

        const createdRaw = typeof raw.created_time === 'string' ? raw.created_time : nowIso;
        const parsedMs = Date.parse(createdRaw);
        const publishedAtMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();
        const publishedAt = new Date(publishedAtMs).toISOString();

        const permalinkUrl =
          normalizeSafeHttpUrl(typeof raw.permalink_url === 'string' ? raw.permalink_url : undefined) ||
          (fbPostId.includes('_')
            ? `https://www.facebook.com/${fbPostId.replace('_', '/posts/')}`
            : `https://www.facebook.com/${fbPostId}`);

        const likesCount = readSummaryCount(raw.likes);
        const reactionsCount = readSummaryCount(raw.reactions);
        const commentsCount = readSummaryCount(raw.comments);
        const sharesObj = raw.shares as { count?: unknown } | undefined;
        const sharesCount =
          sharesObj && typeof sharesObj.count === 'number' && Number.isFinite(sharesObj.count)
            ? Math.max(0, Math.round(sharesObj.count))
            : null;

        const existing = postMap.get(fbPostId);
        const nextPost: StoredFacebookPost = {
          id: existing?.id || deterministicPostDocId(fbPostId),
          fbPostId,
          pageDocId: page.id,
          pageId: page.pageId,
          pageName: page.pageName,
          customDisplayName: page.customDisplayName || page.pageName,
          pagePictureUrl: page.pictureUrl,
          pageUrl: page.pageUrl,
          message,
          story,
          mediaType,
          thumbnailUrl,
          videoUrl,
          attachments,
          permalinkUrl,
          likesCount: likesCount !== null ? likesCount : existing?.likesCount ?? null,
          reactionsCount: reactionsCount !== null ? reactionsCount : existing?.reactionsCount ?? null,
          commentsCount: commentsCount !== null ? commentsCount : existing?.commentsCount ?? null,
          sharesCount: sharesCount !== null ? sharesCount : existing?.sharesCount ?? null,
          publishedAt,
          publishedAtMs,
          syncedAt: existing?.syncedAt || nowIso,
          updatedAt: nowIso,
        };

        if (existing) updatedCount += 1;
        else newCount += 1;
        postMap.set(fbPostId, nextPost);
      }

      const mergedPosts = Array.from(postMap.values());
      writePosts(mergedPosts);

      // Update pagination cursor when fetching older posts or on initial sync
      const afterCursor = json.paging?.cursors?.after;
      const hasNext = Boolean(json.paging?.next && afterCursor);
      if (opts?.loadOlder || !page.oldestCursor) {
        page.oldestCursor = hasNext ? afterCursor : page.oldestCursor;
        page.hasMoreOlder = hasNext;
      }

      page.connectionStatus = 'connected';
      page.lastSyncedAt = nowIso;
      page.lastSyncError = '';
      page.postsCount = mergedPosts.filter((p) => p.pageDocId === page.id).length;
      page.updatedAt = nowIso;
      pages[idx] = page;
      writePages(pages);

      appendLog({
        pageDocId: page.id,
        pageName: page.customDisplayName || page.pageName,
        action: opts?.loadOlder ? 'sync_older' : 'sync',
        status: 'success',
        fetchedCount: rawPosts.length,
        newCount,
        updatedCount,
      });

      return {
        ok: true,
        fetchedCount: rawPosts.length,
        newCount,
        updatedCount,
        hasMoreOlder: Boolean(page.hasMoreOlder),
        message: `Synced ${rawPosts.length} post${rawPosts.length === 1 ? '' : 's'} (${newCount} new, ${updatedCount} updated).`,
        page: toAdminResponse(page),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error syncing Facebook Page posts.';
      page.connectionStatus = 'error';
      page.lastSyncError = msg.slice(0, 400);
      page.updatedAt = new Date().toISOString();
      pages[idx] = page;
      writePages(pages);
      appendLog({
        pageDocId: page.id,
        pageName: page.customDisplayName || page.pageName,
        action: opts?.loadOlder ? 'sync_older' : 'sync',
        status: 'error',
        errorMessage: msg.slice(0, 400),
      });
      return {
        ok: false,
        fetchedCount: 0,
        newCount: 0,
        updatedCount: 0,
        hasMoreOlder: Boolean(page.hasMoreOlder),
        message: msg,
        page: toAdminResponse(page),
      };
    } finally {
      activeSyncLocks.delete(pageDocId);
    }
  }

  async function resolveAuthorizedPageToken(pageIdentifier: string): Promise<{
    ok: boolean;
    token?: string;
    message?: string;
  }> {
    const authCfg = options.getGlobalMetaAuth?.();
    const userToken = (authCfg?.userAccessToken || '').trim();
    const cleanId = pageIdentifier.trim();
    const cleanLower = cleanId.toLowerCase();

    if (userToken) {
      let resolvedNumericId: string | undefined;
      try {
        const lookupRes = await fetch(
          `${GRAPH_BASE_URL}/${encodeURIComponent(cleanId)}?fields=id,username&access_token=${encodeURIComponent(userToken)}`,
          { signal: AbortSignal.timeout(10_000) }
        );
        const lookupJson = (await lookupRes.json().catch(() => ({}))) as { id?: string };
        if (lookupRes.ok && lookupJson.id) {
          resolvedNumericId = String(lookupJson.id);
        }
      } catch {
        // Ignore direct lookup error and still inspect /me/accounts
      }

      const discovered = await discoverPagesFromUserToken(userToken);
      if (discovered.ok) {
        const match = discovered.pages.find((p) => {
          if (resolvedNumericId && p.pageId === resolvedNumericId) return true;
          if (p.pageId === cleanId) return true;
          if (p.username && p.username.toLowerCase() === cleanLower) return true;
          try {
            const seg = new URL(p.pageUrl).pathname.split('/').filter(Boolean)[0];
            if (seg && seg.toLowerCase() === cleanLower) return true;
          } catch {
            // ignore URL parse error
          }
          return false;
        });
        if (match?.pageAccessToken) {
          const exchanged = await tryExchangeLongLivedToken(match.pageAccessToken);
          return { ok: true, token: exchanged.accessToken || match.pageAccessToken };
        }
      } else {
        return {
          ok: false,
          message: discovered.message,
        };
      }
    }

    const globalPageToken = (authCfg?.pageAccessToken || '').trim();
    const globalPageId = (authCfg?.pageId || '').trim();
    if (globalPageToken) {
      const check = await verifyPageWithMeta({
        pageIdentifier: cleanId,
        pageAccessToken: globalPageToken,
      });
      if (check.ok && check.pageId && (!globalPageId || check.pageId === globalPageId)) {
        return { ok: true, token: globalPageToken };
      }
    }

    return {
      ok: false,
      message: userToken
        ? `Your saved Meta User Access Token does not appear to manage "${pageIdentifier}" (or lacks pages_show_list permission). Paste this Page's Meta Page Access Token directly to connect.`
        : 'Enter a Meta Page Access Token, or save a Meta User Access Token in Admin > Meta Facebook Integration to connect your managed Facebook Pages by URL/ID.',
    };
  }

  async function connectPage(params: {
    pageInput: string;
    pageAccessToken?: string;
    customDisplayName?: string;
    autoSyncEnabled?: boolean;
    syncIntervalMinutes?: number;
    updatedBy?: string;
  }): Promise<{
    ok: boolean;
    page?: FacebookPageAdminResponse;
    syncResult?: { fetchedCount: number; newCount: number; updatedCount: number; message: string };
    message: string;
  }> {
    let parsed: { identifier: string; normalizedUrl?: string };
    try {
      parsed = parseFacebookPageIdentifier(params.pageInput);
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Invalid Facebook Page URL or ID.',
      };
    }

    let tokenInput = (params.pageAccessToken || '').trim();
    if (!tokenInput) {
      const resolved = await resolveAuthorizedPageToken(parsed.identifier);
      if (!resolved.ok || !resolved.token) {
        return {
          ok: false,
          message:
            resolved.message ||
            'A Meta Page Access Token is required to authorize reading this Facebook Page.',
        };
      }
      tokenInput = resolved.token;
    }

    const verified = await verifyPageWithMeta({
      pageIdentifier: parsed.identifier,
      pageAccessToken: tokenInput,
    });
    if (!verified.ok || !verified.pageId) {
      appendLog({
        pageDocId: 'pending',
        pageName: params.customDisplayName || parsed.identifier,
        action: 'connect',
        status: 'error',
        errorMessage: verified.message,
      });
      return { ok: false, message: verified.message };
    }

    const pages = readPages();
    const existingIdx = pages.findIndex((p) => p.pageId === verified.pageId);
    const nowIso = new Date().toISOString();
    const syncInterval = Math.max(5, Math.min(1440, Math.round(Number(params.syncIntervalMinutes || 15))));

    const savedPage: StoredFacebookPage = {
      id: existingIdx >= 0 ? pages[existingIdx].id : `fbp_${crypto.randomBytes(8).toString('hex')}`,
      pageId: verified.pageId,
      pageInput: params.pageInput.trim().slice(0, 300),
      pageUrl: verified.pageUrl || parsed.normalizedUrl || `https://www.facebook.com/${verified.pageId}`,
      customDisplayName: (params.customDisplayName || '').trim().slice(0, 120) || (existingIdx >= 0 ? pages[existingIdx].customDisplayName : ''),
      pageName: verified.pageName || parsed.identifier,
      username: verified.username,
      about: verified.about,
      pictureUrl: verified.pictureUrl,
      followersCount: verified.followersCount,
      pageAccessToken: tokenInput,
      tokenExpiresAt: verified.tokenExpiresAt,
      scopes: verified.scopes,
      enabled: true,
      autoSyncEnabled: params.autoSyncEnabled !== false,
      syncIntervalMinutes: syncInterval,
      connectionStatus: 'connected',
      lastTestedAt: nowIso,
      lastTestMessage: verified.message,
      lastSyncedAt: existingIdx >= 0 ? pages[existingIdx].lastSyncedAt : undefined,
      lastSyncError: '',
      oldestCursor: existingIdx >= 0 ? pages[existingIdx].oldestCursor : undefined,
      hasMoreOlder: existingIdx >= 0 ? pages[existingIdx].hasMoreOlder : false,
      postsCount: existingIdx >= 0 ? pages[existingIdx].postsCount : 0,
      createdAt: existingIdx >= 0 ? pages[existingIdx].createdAt : nowIso,
      updatedAt: nowIso,
      updatedBy: params.updatedBy || 'admin',
    };

    if (existingIdx >= 0) pages[existingIdx] = savedPage;
    else pages.unshift(savedPage);
    writePages(pages);

    appendLog({
      pageDocId: savedPage.id,
      pageName: savedPage.customDisplayName || savedPage.pageName,
      action: 'connect',
      status: 'success',
    });

    // Run initial post sync right after connecting
    const syncRes = await syncPagePosts(savedPage.id, { limit: 25 });
    return {
      ok: true,
      page: syncRes.page || toAdminResponse(savedPage),
      syncResult: {
        fetchedCount: syncRes.fetchedCount,
        newCount: syncRes.newCount,
        updatedCount: syncRes.updatedCount,
        message: syncRes.message,
      },
      message: `${verified.message} ${syncRes.ok ? syncRes.message : `Initial post sync warning: ${syncRes.message}`}`,
    };
  }

  async function updatePage(
    pageDocId: string,
    patch: {
      customDisplayName?: string;
      enabled?: boolean;
      autoSyncEnabled?: boolean;
      syncIntervalMinutes?: number;
      pageAccessToken?: string;
      updatedBy?: string;
    }
  ): Promise<{ ok: boolean; page?: FacebookPageAdminResponse; message: string }> {
    const pages = readPages();
    const idx = pages.findIndex((p) => p.id === pageDocId);
    if (idx < 0) return { ok: false, message: 'Connected Facebook Page not found.' };

    const page = pages[idx];
    const nowIso = new Date().toISOString();

    if (typeof patch.pageAccessToken === 'string' && patch.pageAccessToken.trim()) {
      const verified = await verifyPageWithMeta({
        pageIdentifier: page.pageId,
        pageAccessToken: patch.pageAccessToken.trim(),
      });
      if (!verified.ok) {
        return { ok: false, message: `Token verification failed: ${verified.message}` };
      }
      page.pageAccessToken = patch.pageAccessToken.trim();
      page.pageName = verified.pageName || page.pageName;
      page.pictureUrl = verified.pictureUrl || page.pictureUrl;
      page.about = verified.about ?? page.about;
      page.followersCount = verified.followersCount ?? page.followersCount;
      page.tokenExpiresAt = verified.tokenExpiresAt || page.tokenExpiresAt;
      page.scopes = verified.scopes || page.scopes;
      page.connectionStatus = 'connected';
      page.lastTestedAt = nowIso;
      page.lastTestMessage = verified.message;
      page.lastSyncError = '';
    }

    if (typeof patch.customDisplayName === 'string') {
      page.customDisplayName = patch.customDisplayName.trim().slice(0, 120);
    }
    if (typeof patch.enabled === 'boolean') {
      page.enabled = patch.enabled;
    }
    if (typeof patch.autoSyncEnabled === 'boolean') {
      page.autoSyncEnabled = patch.autoSyncEnabled;
    }
    if (typeof patch.syncIntervalMinutes === 'number' && Number.isFinite(patch.syncIntervalMinutes)) {
      page.syncIntervalMinutes = Math.max(5, Math.min(1440, Math.round(patch.syncIntervalMinutes)));
    }
    page.updatedAt = nowIso;
    page.updatedBy = patch.updatedBy || page.updatedBy;

    pages[idx] = page;
    writePages(pages);

    appendLog({
      pageDocId: page.id,
      pageName: page.customDisplayName || page.pageName,
      action: 'update',
      status: 'success',
    });

    return { ok: true, page: toAdminResponse(page), message: 'Facebook Page settings saved.' };
  }

  async function testPageConnection(pageDocId: string): Promise<{
    ok: boolean;
    page?: FacebookPageAdminResponse;
    message: string;
  }> {
    const pages = readPages();
    const idx = pages.findIndex((p) => p.id === pageDocId);
    if (idx < 0) return { ok: false, message: 'Connected Facebook Page not found.' };

    const page = pages[idx];
    const nowIso = new Date().toISOString();
    const result = await verifyPageWithMeta({
      pageIdentifier: page.pageId,
      pageAccessToken: page.pageAccessToken,
    });

    page.lastTestedAt = nowIso;
    page.lastTestMessage = result.message.slice(0, 400);
    if (result.ok) {
      page.connectionStatus = 'connected';
      page.pageName = result.pageName || page.pageName;
      page.username = result.username || page.username;
      page.about = result.about ?? page.about;
      page.pageUrl = result.pageUrl || page.pageUrl;
      page.pictureUrl = result.pictureUrl || page.pictureUrl;
      page.followersCount = result.followersCount ?? page.followersCount;
      page.tokenExpiresAt = result.tokenExpiresAt || page.tokenExpiresAt;
      page.scopes = result.scopes || page.scopes;
    } else {
      page.connectionStatus = 'error';
    }
    page.updatedAt = nowIso;
    pages[idx] = page;
    writePages(pages);

    appendLog({
      pageDocId: page.id,
      pageName: page.customDisplayName || page.pageName,
      action: 'test',
      status: result.ok ? 'success' : 'error',
      errorMessage: result.ok ? undefined : result.message.slice(0, 400),
    });

    return {
      ok: result.ok,
      page: toAdminResponse(page),
      message: result.message,
    };
  }

  function removePage(pageDocId: string, deletePosts = true): { ok: boolean; removedPosts: number; message: string } {
    const pages = readPages();
    const target = pages.find((p) => p.id === pageDocId);
    if (!target) {
      return { ok: false, removedPosts: 0, message: 'Connected Facebook Page not found.' };
    }
    const remaining = pages.filter((p) => p.id !== pageDocId);
    writePages(remaining);

    let removedPosts = 0;
    if (deletePosts) {
      const posts = readPosts();
      const kept = posts.filter((post) => post.pageDocId !== pageDocId);
      removedPosts = posts.length - kept.length;
      writePosts(kept);
    }

    appendLog({
      pageDocId,
      pageName: target.customDisplayName || target.pageName,
      action: 'remove',
      status: 'success',
    });

    return {
      ok: true,
      removedPosts,
      message: `Removed "${target.customDisplayName || target.pageName}"${removedPosts > 0 ? ` and ${removedPosts} synchronized post${removedPosts === 1 ? '' : 's'}` : ''}.`,
    };
  }

  async function syncAllActivePages(): Promise<{
    totalPages: number;
    succeeded: number;
    failed: number;
    newPosts: number;
    results: Array<{ pageDocId: string; pageName: string; ok: boolean; message: string; newCount: number }>;
  }> {
    const active = readPages().filter((p) => p.enabled);
    const results: Array<{ pageDocId: string; pageName: string; ok: boolean; message: string; newCount: number }> = [];
    let succeeded = 0;
    let failed = 0;
    let newPosts = 0;

    for (const page of active) {
      const r = await syncPagePosts(page.id, { limit: 25 });
      if (r.ok) {
        succeeded += 1;
        newPosts += r.newCount;
      } else {
        failed += 1;
      }
      results.push({
        pageDocId: page.id,
        pageName: page.customDisplayName || page.pageName,
        ok: r.ok,
        message: r.message,
        newCount: r.newCount,
      });
    }

    return { totalPages: active.length, succeeded, failed, newPosts, results };
  }

  async function runScheduledAutoSync(): Promise<void> {
    if (globalAutoSyncRunning) return;
    const nowMs = Date.now();
    const duePages = readPages().filter((p) => {
      if (!p.enabled || !p.autoSyncEnabled || !p.pageAccessToken) return false;
      const intervalMs = Math.max(5, p.syncIntervalMinutes || 15) * 60_000;
      const lastMs = p.lastSyncAttemptAt ? Date.parse(p.lastSyncAttemptAt) : 0;
      return !lastMs || nowMs - lastMs >= intervalMs;
    });
    if (duePages.length === 0) return;

    globalAutoSyncRunning = true;
    try {
      for (const page of duePages) {
        await syncPagePosts(page.id, { limit: 25 });
      }
    } finally {
      globalAutoSyncRunning = false;
    }
  }

  // Lightweight background sync loop (checks every 60s; unref'd so process exits cleanly)
  const autoSyncTimer = setInterval(() => {
    void runScheduledAutoSync();
  }, 60_000);
  if (typeof autoSyncTimer.unref === 'function') autoSyncTimer.unref();

  return {
    listAdminPages,
    listPublicPages,
    getPageById,
    readPagesRaw: readPages,
    readPostsRaw: readPosts,
    getLogs,
    getPublicFeed,
    discoverPagesFromUserToken,
    connectPage,
    updatePage,
    testPageConnection,
    syncPagePosts,
    syncAllActivePages,
    removePage,
  };
}
